import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import firebaseConfig from '@/firebase-applet-config.json';
import { throttle } from '@/lib/request-guard';
import { getBackendFirestoreToken, verifyBearerFirebaseUser } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const RFC3339_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

const DAY_SECONDS = 86_400;
const SEVEN_DAYS_SECONDS = 7 * DAY_SECONDS;

const SHARED_COOLDOWN_SECONDS = 60;
const LEASE_DURATION_SECONDS = 30;
const ROOMS_PER_SWEEP = 3;
const RECEIPTS_PER_ROOM_LIMIT = 10;
const MAX_DELETE_ATTEMPTS_PER_SWEEP = 10;
const FETCH_TIMEOUT_MS = 5_000;

const STATE_COLLECTION = 'serverChatRetentionState';
const STATE_DOC_ID = 'cursor';
const ROOM_CURSOR_COLLECTION = 'serverChatRetentionRoomCursors';

const RECEIPT_FIELDS = new Set(['sender', 'sentAt', 'seenAt']);
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

interface ParsedTimestamp {
  sec: number;
  nanos: number;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  referenceValue?: string;
}

interface FirestoreDoc {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  updateTime?: string;
}

interface SweepCounts {
  scannedRooms: number;
  scannedReceipts: number;
  deleted: number;
  skippedFresh: number;
  skippedMalformed: number;
  conflicts: number;
  hasMore: boolean;
}

interface FirestoreConfig {
  baseUrl: string;
  dbPrefix: string;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...extraHeaders },
  });
}

function resolveFirestoreConfig(): FirestoreConfig | null {
  const projectId =
    typeof firebaseConfig.projectId === 'string' ? firebaseConfig.projectId.trim() : '';
  const databaseId =
    typeof firebaseConfig.firestoreDatabaseId === 'string'
      ? firebaseConfig.firestoreDatabaseId.trim()
      : '';

  if (
    !projectId ||
    !databaseId ||
    projectId === 'remixed-project-id' ||
    databaseId === 'remixed-firestore-database-id' ||
    !ID_RE.test(projectId) ||
    !ID_RE.test(databaseId)
  ) {
    return null;
  }

  const emulatorHost = (process.env.FIRESTORE_EMULATOR_HOST || '').trim();
  const origin = emulatorHost
    ? /^https?:\/\//i.test(emulatorHost)
      ? emulatorHost.replace(/\/+$/, '')
      : `http://${emulatorHost.replace(/\/+$/, '')}`
    : 'https://firestore.googleapis.com';

  const dbPrefix = `projects/${projectId}/databases/${databaseId}/documents`;
  return {
    baseUrl: `${origin}/v1/${dbPrefix}`,
    dbPrefix,
  };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function parseRfc3339(raw: unknown): ParsedTimestamp | null {
  if (typeof raw !== 'string') return null;
  const m = RFC3339_RE.exec(raw);
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const frac = m[7] || '';
  const tz = m[8];

  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  let offsetSec = 0;
  if (tz !== 'Z') {
    const sign = tz[0] === '+' ? 1 : -1;
    const tzHour = Number(tz.slice(1, 3));
    const tzMin = Number(tz.slice(4, 6));
    if (tzHour > 23 || tzMin > 59) return null;
    offsetSec = sign * (tzHour * 3600 + tzMin * 60);
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(utcMs)) return null;

  const sec = Math.floor(utcMs / 1000) - offsetSec;
  const nanos = Number(frac.padEnd(9, '0'));
  if (!Number.isSafeInteger(sec) || !Number.isInteger(nanos) || nanos < 0 || nanos >= 1e9) {
    return null;
  }

  return { sec, nanos };
}

function compareTs(a: ParsedTimestamp, b: ParsedTimestamp): number {
  if (a.sec !== b.sec) return a.sec < b.sec ? -1 : 1;
  if (a.nanos !== b.nanos) return a.nanos < b.nanos ? -1 : 1;
  return 0;
}

function addSeconds(ts: ParsedTimestamp, deltaSec: number): ParsedTimestamp {
  return { sec: ts.sec + deltaSec, nanos: ts.nanos };
}

function formatLeaseTimestamp(ts: ParsedTimestamp): string {
  // Round up to the next millisecond so sub-millisecond truncation never shortens a lease.
  const extraMs = ts.nanos > 0 ? Math.ceil(ts.nanos / 1e6) : 0;
  return new Date(ts.sec * 1000 + extraMs).toISOString();
}

function retryAfterSecondsUntil(untilTs: ParsedTimestamp, serverNow: ParsedTimestamp): number {
  const diff = untilTs.sec - serverNow.sec + (untilTs.nanos - serverNow.nanos) / 1e9;
  return Math.max(1, Math.min(SHARED_COOLDOWN_SECONDS, Math.ceil(diff)));
}

function parseErrorStatus(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const err = (payload as { error?: { status?: unknown } }).error;
  return typeof err?.status === 'string' ? err.status : '';
}

function isPreconditionConflict(httpStatus: number, errorStatus: string): boolean {
  return (
    httpStatus === 409 ||
    httpStatus === 404 ||
    httpStatus === 412 ||
    errorStatus === 'ABORTED' ||
    errorStatus === 'FAILED_PRECONDITION' ||
    errorStatus === 'NOT_FOUND'
  );
}

function isAuthOrUnavailableStatus(httpStatus: number): boolean {
  return httpStatus === 401 || httpStatus === 403 || httpStatus >= 500;
}

function extractDirectChildId(docName: unknown, expectedParentPrefix: string): string | null {
  if (typeof docName !== 'string') return null;
  const prefix = `${expectedParentPrefix}/`;
  if (!docName.startsWith(prefix)) return null;
  const id = docName.slice(prefix.length);
  if (id.includes('/') || !ID_RE.test(id)) return null;
  return id;
}

type ReceiptEvaluation = 'expired' | 'fresh' | 'malformed';

function evaluateReceiptFields(
  fields: Record<string, FirestoreValue> | undefined,
  serverNow: ParsedTimestamp
): ReceiptEvaluation {
  if (!fields || typeof fields !== 'object') return 'malformed';
  const keys = Object.keys(fields);
  if (keys.length !== RECEIPT_FIELDS.size) return 'malformed';
  for (const key of keys) {
    if (!RECEIPT_FIELDS.has(key)) return 'malformed';
  }

  const senderVal = fields.sender;
  const sentAtVal = fields.sentAt;
  const seenAtVal = fields.seenAt;
  if (!senderVal || !sentAtVal || !seenAtVal) return 'malformed';

  // Require exact Firestore scalar types with no unrelated extra typed keys.
  if (
    Object.keys(senderVal).length !== 1 ||
    typeof senderVal.stringValue !== 'string' ||
    !ID_RE.test(senderVal.stringValue)
  ) {
    return 'malformed';
  }

  if (Object.keys(sentAtVal).length !== 1 || !('timestampValue' in sentAtVal)) {
    return 'malformed';
  }
  const sentAt = parseRfc3339(sentAtVal.timestampValue);
  if (!sentAt) return 'malformed';

  let seenAt: ParsedTimestamp | null = null;
  const seenKeys = Object.keys(seenAtVal);
  if (seenKeys.length !== 1) return 'malformed';
  if ('nullValue' in seenAtVal && seenAtVal.nullValue === null) {
    seenAt = null;
  } else if ('timestampValue' in seenAtVal) {
    seenAt = parseRfc3339(seenAtVal.timestampValue);
    if (!seenAt) return 'malformed';
  } else {
    return 'malformed';
  }

  if (seenAt && compareTs(seenAt, sentAt) < 0) return 'malformed';

  const expiredBySent = compareTs(addSeconds(sentAt, SEVEN_DAYS_SECONDS), serverNow) <= 0;
  const expiredBySeen =
    seenAt !== null && compareTs(addSeconds(seenAt, DAY_SECONDS), serverNow) <= 0;

  return expiredBySent || expiredBySeen ? 'expired' : 'fresh';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  backendToken: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        Authorization: `Bearer ${backendToken}`,
      },
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function beginTx(config: FirestoreConfig, backendToken: string): Promise<
  | { ok: true; txId: string }
  | { ok: false; status: number }
> {
  const res = await fetchWithTimeout(
    `${config.baseUrl}:beginTransaction`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ options: { readWrite: {} } }),
    },
    backendToken
  );
  if (!res.ok) return { ok: false, status: res.status };
  const json = (await res.json().catch(() => ({}))) as { transaction?: unknown };
  if (typeof json.transaction !== 'string' || !json.transaction) {
    return { ok: false, status: 503 };
  }
  return { ok: true, txId: json.transaction };
}

async function rollbackTx(
  config: FirestoreConfig,
  backendToken: string,
  txId: string
): Promise<void> {
  await fetchWithTimeout(
    `${config.baseUrl}:rollback`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction: txId }),
    },
    backendToken
  ).catch(() => {});
}

async function batchGetSingleDoc(
  config: FirestoreConfig,
  backendToken: string,
  docPath: string,
  txId: string
): Promise<
  | { ok: true; exists: boolean; doc?: FirestoreDoc; readTime: ParsedTimestamp }
  | { ok: false; status: number }
> {
  const res = await fetchWithTimeout(
    `${config.baseUrl}:batchGet`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documents: [`${config.dbPrefix}/${docPath}`],
        transaction: txId,
      }),
    },
    backendToken
  );
  if (!res.ok) return { ok: false, status: res.status };
  const rows = (await res.json().catch(() => null)) as
    | Array<{ found?: FirestoreDoc; missing?: string; readTime?: string }>
    | null;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, status: 503 };
  }
  const row = rows[0];
  const readTime = parseRfc3339(row.readTime);
  if (!readTime) return { ok: false, status: 503 };

  if (row.found) {
    return { ok: true, exists: true, doc: row.found, readTime };
  }
  if (typeof row.missing === 'string') {
    return { ok: true, exists: false, readTime };
  }
  return { ok: false, status: 503 };
}

type LeaseAcquireResult =
  | {
      kind: 'acquired';
      leaseToken: string;
      serverNow: ParsedTimestamp;
      startAfterRoomId: string;
    }
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  | { kind: 'unavailable' };

async function acquireSweepLease(
  config: FirestoreConfig,
  backendToken: string
): Promise<LeaseAcquireResult> {
  const statePath = `${STATE_COLLECTION}/${STATE_DOC_ID}`;
  const stateName = `${config.dbPrefix}/${statePath}`;

  const started = await beginTx(config, backendToken);
  if (!started.ok) return { kind: 'unavailable' };
  const { txId } = started;

  try {
    const snap = await batchGetSingleDoc(config, backendToken, statePath, txId);
    if (!snap.ok) {
      await rollbackTx(config, backendToken, txId);
      return { kind: 'unavailable' };
    }

    const serverNow = snap.readTime;
    const fields = snap.doc?.fields;
    let startAfterRoomId = '';

    if (snap.exists && fields) {
      const savedRoom = fields.nextAfterRoomId?.stringValue;
      if (typeof savedRoom === 'string' && ID_RE.test(savedRoom)) {
        startAfterRoomId = savedRoom;
      }

      const leaseExpiresAt = parseRfc3339(fields.leaseExpiresAt?.timestampValue);
      if (leaseExpiresAt && compareTs(leaseExpiresAt, serverNow) > 0) {
        await rollbackTx(config, backendToken, txId);
        return {
          kind: 'rate_limited',
          retryAfterSeconds: retryAfterSecondsUntil(leaseExpiresAt, serverNow),
        };
      }

      const lastSweepAt = parseRfc3339(fields.lastSweepAt?.timestampValue);
      if (lastSweepAt) {
        const nextAllowedAt = addSeconds(lastSweepAt, SHARED_COOLDOWN_SECONDS);
        if (compareTs(nextAllowedAt, serverNow) > 0) {
          await rollbackTx(config, backendToken, txId);
          return {
            kind: 'rate_limited',
            retryAfterSeconds: retryAfterSecondsUntil(nextAllowedAt, serverNow),
          };
        }
      }
    }

    const leaseToken = crypto.randomBytes(16).toString('hex');
    const leaseExpiresIso = formatLeaseTimestamp(addSeconds(serverNow, LEASE_DURATION_SECONDS));

    const write: Record<string, unknown> = {
      update: {
        name: stateName,
        fields: {
          nextAfterRoomId: { stringValue: startAfterRoomId },
          leaseToken: { stringValue: leaseToken },
          leaseExpiresAt: { timestampValue: leaseExpiresIso },
        },
      },
      updateMask: {
        fieldPaths: ['nextAfterRoomId', 'leaseToken', 'leaseExpiresAt'],
      },
      updateTransforms: [
        { fieldPath: 'lastSweepAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument:
        snap.exists && snap.doc?.updateTime
          ? { updateTime: snap.doc.updateTime }
          : { exists: false },
    };

    const commitRes = await fetchWithTimeout(
      `${config.baseUrl}:commit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction: txId, writes: [write] }),
      },
      backendToken
    );

    if (!commitRes.ok) {
      const errBody = await commitRes.json().catch(() => null);
      const errStatus = parseErrorStatus(errBody);
      await rollbackTx(config, backendToken, txId);
      if (isPreconditionConflict(commitRes.status, errStatus)) {
        return { kind: 'rate_limited', retryAfterSeconds: SHARED_COOLDOWN_SECONDS };
      }
      return { kind: 'unavailable' };
    }

    const commitJson = (await commitRes.json().catch(() => ({}))) as { commitTime?: string };
    const authoritativeNow = parseRfc3339(commitJson.commitTime) || serverNow;
    return {
      kind: 'acquired',
      leaseToken,
      serverNow: authoritativeNow,
      startAfterRoomId,
    };
  } catch {
    await rollbackTx(config, backendToken, txId);
    return { kind: 'unavailable' };
  }
}

async function releaseSweepLease(
  config: FirestoreConfig,
  backendToken: string,
  leaseToken: string,
  nextAfterRoomId: string
): Promise<void> {
  const statePath = `${STATE_COLLECTION}/${STATE_DOC_ID}`;
  const stateName = `${config.dbPrefix}/${statePath}`;

  const started = await beginTx(config, backendToken);
  if (!started.ok) return;
  const { txId } = started;

  try {
    const snap = await batchGetSingleDoc(config, backendToken, statePath, txId);
    if (!snap.ok || !snap.exists || !snap.doc?.updateTime) {
      await rollbackTx(config, backendToken, txId);
      return;
    }

    if (snap.doc.fields?.leaseToken?.stringValue !== leaseToken) {
      await rollbackTx(config, backendToken, txId);
      return;
    }

    const safeNextRoomId = ID_RE.test(nextAfterRoomId) ? nextAfterRoomId : '';
    const write: Record<string, unknown> = {
      update: {
        name: stateName,
        fields: {
          nextAfterRoomId: { stringValue: safeNextRoomId },
          leaseToken: { stringValue: '' },
          leaseExpiresAt: { nullValue: null },
        },
      },
      updateMask: {
        fieldPaths: ['nextAfterRoomId', 'leaseToken', 'leaseExpiresAt'],
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { updateTime: snap.doc.updateTime },
    };

    const commitRes = await fetchWithTimeout(
      `${config.baseUrl}:commit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction: txId, writes: [write] }),
      },
      backendToken
    );

    if (!commitRes.ok) {
      await rollbackTx(config, backendToken, txId);
    }
  } catch {
    await rollbackTx(config, backendToken, txId);
  }
}

async function listRoomIdsPage(
  config: FirestoreConfig,
  backendToken: string,
  startAfterRoomId: string
): Promise<
  | { ok: true; roomIds: string[]; fetchedCount: number; skippedMalformed: number }
  | { ok: false; status: number }
> {
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'conversations' }],
    // Projection to document name only: avoids reading conversation metadata or message previews.
    select: { fields: [{ fieldPath: '__name__' }] },
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: ROOMS_PER_SWEEP,
  };

  if (startAfterRoomId && ID_RE.test(startAfterRoomId)) {
    structuredQuery.startAt = {
      values: [{ referenceValue: `${config.dbPrefix}/conversations/${startAfterRoomId}` }],
      before: false,
    };
  }

  const res = await fetchWithTimeout(
    `${config.baseUrl}:runQuery`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
    },
    backendToken
  );

  if (!res.ok) return { ok: false, status: res.status };
  const rows = (await res.json().catch(() => null)) as Array<{ document?: FirestoreDoc }> | null;
  if (!Array.isArray(rows)) return { ok: false, status: 503 };

  const expectedParent = `${config.dbPrefix}/conversations`;
  const roomIds: string[] = [];
  let fetchedCount = 0;
  let skippedMalformed = 0;

  for (const row of rows) {
    if (!row || !row.document) continue;
    fetchedCount += 1;
    const roomId = extractDirectChildId(row.document.name, expectedParent);
    if (!roomId) {
      skippedMalformed += 1;
      continue;
    }
    roomIds.push(roomId);
  }

  return { ok: true, roomIds, fetchedCount, skippedMalformed };
}

async function getRoomCursor(
  config: FirestoreConfig,
  backendToken: string,
  roomId: string
): Promise<
  | { ok: true; exists: boolean; lastReceiptId: string; updateTime?: string }
  | { ok: false; status: number }
> {
  const res = await fetchWithTimeout(
    `${config.baseUrl}/${ROOM_CURSOR_COLLECTION}/${encodeURIComponent(roomId)}`,
    { method: 'GET' },
    backendToken
  );
  if (res.status === 404) {
    return { ok: true, exists: false, lastReceiptId: '' };
  }
  if (!res.ok) return { ok: false, status: res.status };
  const doc = (await res.json().catch(() => ({}))) as FirestoreDoc;
  const raw = doc.fields?.lastReceiptId?.stringValue;
  const lastReceiptId = typeof raw === 'string' && ID_RE.test(raw) ? raw : '';
  return {
    ok: true,
    exists: true,
    lastReceiptId,
    updateTime: typeof doc.updateTime === 'string' ? doc.updateTime : undefined,
  };
}

async function saveRoomCursor(
  config: FirestoreConfig,
  backendToken: string,
  roomId: string,
  lastReceiptId: string,
  cursorState: { exists: boolean; updateTime?: string }
): Promise<'ok' | 'conflict' | 'error'> {
  if (!ID_RE.test(roomId) || !ID_RE.test(lastReceiptId)) return 'error';
  const docName = `${config.dbPrefix}/${ROOM_CURSOR_COLLECTION}/${roomId}`;
  const write: Record<string, unknown> = {
    update: {
      name: docName,
      fields: {
        lastReceiptId: { stringValue: lastReceiptId },
      },
    },
    updateMask: { fieldPaths: ['lastReceiptId'] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument:
      cursorState.exists && cursorState.updateTime
        ? { updateTime: cursorState.updateTime }
        : { exists: false },
  };

  const res = await fetchWithTimeout(
    `${config.baseUrl}:commit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [write] }),
    },
    backendToken
  );

  if (res.ok) return 'ok';
  const errBody = await res.json().catch(() => null);
  return isPreconditionConflict(res.status, parseErrorStatus(errBody)) ? 'conflict' : 'error';
}

async function clearRoomCursor(
  config: FirestoreConfig,
  backendToken: string,
  roomId: string,
  updateTime?: string
): Promise<'ok' | 'conflict' | 'error'> {
  if (!ID_RE.test(roomId)) return 'error';
  const write: Record<string, unknown> = {
    delete: `${config.dbPrefix}/${ROOM_CURSOR_COLLECTION}/${roomId}`,
    ...(updateTime ? { currentDocument: { updateTime } } : {}),
  };

  const res = await fetchWithTimeout(
    `${config.baseUrl}:commit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [write] }),
    },
    backendToken
  );

  if (res.ok) return 'ok';
  const errBody = await res.json().catch(() => null);
  return isPreconditionConflict(res.status, parseErrorStatus(errBody)) ? 'conflict' : 'error';
}

async function listRoomReceiptsPage(
  config: FirestoreConfig,
  backendToken: string,
  roomId: string,
  startAfterReceiptId: string
): Promise<{ ok: true; docs: FirestoreDoc[] } | { ok: false; status: number }> {
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: 'receipts' }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: RECEIPTS_PER_ROOM_LIMIT,
  };

  if (startAfterReceiptId && ID_RE.test(startAfterReceiptId)) {
    structuredQuery.startAt = {
      values: [
        {
          referenceValue: `${config.dbPrefix}/conversations/${roomId}/receipts/${startAfterReceiptId}`,
        },
      ],
      before: false,
    };
  }

  const res = await fetchWithTimeout(
    `${config.baseUrl}/conversations/${encodeURIComponent(roomId)}:runQuery`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
    },
    backendToken
  );

  if (!res.ok) return { ok: false, status: res.status };
  const rows = (await res.json().catch(() => null)) as Array<{ document?: FirestoreDoc }> | null;
  if (!Array.isArray(rows)) return { ok: false, status: 503 };

  const docs: FirestoreDoc[] = [];
  for (const row of rows) {
    if (row && row.document) docs.push(row.document);
  }
  return { ok: true, docs };
}

async function deleteExpiredPairAtomically(
  config: FirestoreConfig,
  backendToken: string,
  roomId: string,
  receiptId: string,
  receiptUpdateTime: string
): Promise<'deleted' | 'conflict' | 'unavailable'> {
  if (!ID_RE.test(roomId) || !ID_RE.test(receiptId) || !receiptUpdateTime) {
    return 'conflict';
  }

  const receiptName = `${config.dbPrefix}/conversations/${roomId}/receipts/${receiptId}`;
  const contentName = `${config.dbPrefix}/conversations/${roomId}/contents/${receiptId}`;

  // Atomic Firestore commit: precondition on receipt updateTime ensures neither doc is removed
  // if the receipt was modified or removed concurrently. Message body is never read.
  const res = await fetchWithTimeout(
    `${config.baseUrl}:commit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            delete: receiptName,
            currentDocument: { updateTime: receiptUpdateTime },
          },
          {
            delete: contentName,
          },
        ],
      }),
    },
    backendToken
  );

  if (res.ok) return 'deleted';
  const errBody = await res.json().catch(() => null);
  const errStatus = parseErrorStatus(errBody);
  if (isPreconditionConflict(res.status, errStatus)) return 'conflict';
  if (isAuthOrUnavailableStatus(res.status)) return 'unavailable';
  return 'conflict';
}

export async function POST(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return jsonResponse({ ok: false, error: 'CROSS_SITE_REQUEST' }, 403);
  }

  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user?.emailVerified) {
    return jsonResponse(
      { ok: false, error: 'UNAUTHORIZED', message: 'Sign in with a verified email account.' },
      401
    );
  }

  const burstLimited = throttle(user.uid, 'chat_retention', 6);
  if (burstLimited) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', rateLimited: true },
      429,
      { 'Retry-After': '60' }
    );
  }

  // Client body and query parameters are intentionally ignored so callers cannot supply
  // document paths, room identifiers, cursors, or timestamps.
  const config = resolveFirestoreConfig();
  if (!config) {
    return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
  }

  const backendAuth = await getBackendFirestoreToken();
  if (!backendAuth.token) {
    return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
  }
  const backendToken = backendAuth.token;

  const lease = await acquireSweepLease(config, backendToken);
  if (lease.kind === 'rate_limited') {
    return jsonResponse(
      {
        ok: false,
        error: 'RATE_LIMITED',
        rateLimited: true,
        retryAfterSeconds: lease.retryAfterSeconds,
      },
      429,
      { 'Retry-After': String(lease.retryAfterSeconds) }
    );
  }
  if (lease.kind === 'unavailable') {
    return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
  }

  const counts: SweepCounts = {
    scannedRooms: 0,
    scannedReceipts: 0,
    deleted: 0,
    skippedFresh: 0,
    skippedMalformed: 0,
    conflicts: 0,
    hasMore: false,
  };

  let nextAfterRoomId = lease.startAfterRoomId;
  let anyRoomHasMore = false;
  let fatalUnavailable = false;
  let deleteAttempts = 0;

  try {
    const roomsPage = await listRoomIdsPage(config, backendToken, lease.startAfterRoomId);
    if (!roomsPage.ok) {
      fatalUnavailable = true;
      return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
    }

    counts.skippedMalformed += roomsPage.skippedMalformed;

    if (roomsPage.fetchedCount === 0) {
      // End of conversations reached; reset round-robin cursor to start on next sweep.
      nextAfterRoomId = '';
      counts.hasMore = false;
      return jsonResponse({ ok: true, ...counts }, 200);
    }

    let hitSweepBudget = false;
    let processedAllRoomsInPage = true;

    for (let i = 0; i < roomsPage.roomIds.length; i++) {
      if (deleteAttempts >= MAX_DELETE_ATTEMPTS_PER_SWEEP) {
        hitSweepBudget = true;
        processedAllRoomsInPage = false;
        break;
      }

      const roomId = roomsPage.roomIds[i];
      counts.scannedRooms += 1;
      // Advance round-robin cursor immediately to this room so large rooms cannot starve others.
      nextAfterRoomId = roomId;

      const roomCursor = await getRoomCursor(config, backendToken, roomId);
      if (!roomCursor.ok) {
        if (isAuthOrUnavailableStatus(roomCursor.status)) {
          fatalUnavailable = true;
          break;
        }
        counts.conflicts += 1;
        continue;
      }

      const receiptsPage = await listRoomReceiptsPage(
        config,
        backendToken,
        roomId,
        roomCursor.lastReceiptId
      );
      if (!receiptsPage.ok) {
        if (isAuthOrUnavailableStatus(receiptsPage.status)) {
          fatalUnavailable = true;
          break;
        }
        counts.conflicts += 1;
        continue;
      }

      const expectedReceiptParent = `${config.dbPrefix}/conversations/${roomId}/receipts`;
      let processedCount = 0;
      let lastProcessedReceiptId = '';

      for (const doc of receiptsPage.docs) {
        if (deleteAttempts >= MAX_DELETE_ATTEMPTS_PER_SWEEP) {
          hitSweepBudget = true;
          break;
        }

        processedCount += 1;
        counts.scannedReceipts += 1;

        const receiptId = extractDirectChildId(doc.name, expectedReceiptParent);
        if (!receiptId) {
          counts.skippedMalformed += 1;
          continue;
        }
        lastProcessedReceiptId = receiptId;

        const evaluation = evaluateReceiptFields(doc.fields, lease.serverNow);
        if (evaluation === 'malformed') {
          counts.skippedMalformed += 1;
          continue;
        }
        if (evaluation === 'fresh') {
          counts.skippedFresh += 1;
          continue;
        }

        if (typeof doc.updateTime !== 'string' || !doc.updateTime) {
          counts.skippedMalformed += 1;
          continue;
        }

        deleteAttempts += 1;
        const outcome = await deleteExpiredPairAtomically(
          config,
          backendToken,
          roomId,
          receiptId,
          doc.updateTime
        );
        if (outcome === 'deleted') {
          counts.deleted += 1;
        } else if (outcome === 'conflict') {
          counts.conflicts += 1;
        } else {
          fatalUnavailable = true;
          break;
        }
      }

      if (fatalUnavailable) break;

      const stoppedMidRoom = processedCount < receiptsPage.docs.length;
      const roomReturnedFullPage = receiptsPage.docs.length === RECEIPTS_PER_ROOM_LIMIT;

      if ((stoppedMidRoom || roomReturnedFullPage) && lastProcessedReceiptId) {
        anyRoomHasMore = true;
        const saved = await saveRoomCursor(
          config,
          backendToken,
          roomId,
          lastProcessedReceiptId,
          roomCursor
        );
        if (saved === 'conflict') counts.conflicts += 1;
        if (saved === 'error') {
          fatalUnavailable = true;
          break;
        }
      } else if (roomCursor.exists) {
        const cleared = await clearRoomCursor(config, backendToken, roomId, roomCursor.updateTime);
        if (cleared === 'conflict') counts.conflicts += 1;
        if (cleared === 'error') {
          fatalUnavailable = true;
          break;
        }
      }

      if (stoppedMidRoom) {
        processedAllRoomsInPage = false;
        break;
      }
    }

    if (fatalUnavailable) {
      return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
    }

    const reachedEndOfRoomsPage =
      processedAllRoomsInPage && roomsPage.fetchedCount < ROOMS_PER_SWEEP;
    if (reachedEndOfRoomsPage) {
      nextAfterRoomId = '';
    }

    counts.hasMore = !reachedEndOfRoomsPage || anyRoomHasMore || hitSweepBudget;
    return jsonResponse({ ok: true, ...counts }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'RETENTION_UNAVAILABLE' }, 503);
  } finally {
    await releaseSweepLease(config, backendToken, lease.leaseToken, nextAfterRoomId);
  }
}
