import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '@/firebase-applet-config.json';

export const ADMIN_EMAIL = 'sandeshshingankar8@gmail.com';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

declare global {
  var __outs11SigningSecret: string | undefined;
}

function resolveSigningKeyFilePath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, '.outs11-signing.key');
}

/**
 * Resolves the server-only HMAC signing secret:
 * 1. Explicit OUTS11_PRICING_SIGNING_SECRET env var if configured (recommended for multi-instance production).
 * 2. In-memory global cache (consistent across Next.js route handlers).
 * 3. Persisted mode-0600 private server key file generated with CSPRNG (ephemeral CSPRNG fallback if disk is read-only).
 */
export function getSigningSecret(): string {
  const rawEnv = (process.env.OUTS11_PRICING_SIGNING_SECRET || '').trim();
  const fromEnv =
    (rawEnv.startsWith('"') && rawEnv.endsWith('"') && rawEnv.length >= 2) ||
    (rawEnv.startsWith("'") && rawEnv.endsWith("'") && rawEnv.length >= 2)
      ? rawEnv.slice(1, -1).trim()
      : rawEnv;
  if (fromEnv.length >= 32) return fromEnv;

  if (globalThis.__outs11SigningSecret) {
    return globalThis.__outs11SigningSecret;
  }

  try {
    const keyPath = resolveSigningKeyFilePath();
    if (fs.existsSync(keyPath)) {
      const existing = fs.readFileSync(keyPath, 'utf8').trim();
      if (existing.length >= 32) {
        globalThis.__outs11SigningSecret = existing;
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(keyPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, `${generated}\n`, { mode: 0o600, encoding: 'utf8' });
    globalThis.__outs11SigningSecret = generated;
    return generated;
  } catch {
    const ephemeral = crypto.randomBytes(32).toString('hex');
    globalThis.__outs11SigningSecret = ephemeral;
    return ephemeral;
  }
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isAdmin: boolean;
  rawToken: string;
}

export async function verifyBearerFirebaseUser(
  authHeader: string | null
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const projectId = firebaseConfig.projectId;
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'auth_time', 'sub'],
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.iat !== 'number' || payload.iat > now + 60 ||
        typeof payload.auth_time !== 'number' || payload.auth_time > now + 60) return null;

    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;
    const name = typeof payload.name === 'string' ? payload.name : email.split('@')[0] || 'Student';
    const isAdmin = emailVerified && email.toLowerCase() === ADMIN_EMAIL;

    return {
      uid,
      email,
      emailVerified,
      name,
      isAdmin,
      rawToken: token,
    };
  } catch {
    return null;
  }
}

export function signHmacPayload(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyHmacToken<T extends Record<string, unknown>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSignedMediaToken(fileId: string, uid: string, ttlMs = 15 * 60 * 1000): string {
  return signHmacPayload({
    fileId,
    uid,
    exp: Date.now() + ttlMs,
  });
}

export function verifySignedMediaToken(token: string, fileId: string): { uid: string } | null {
  const decoded = verifyHmacToken<{ fileId?: string; uid?: string; exp?: number }>(token);
  if (!decoded || decoded.fileId !== fileId || !decoded.uid) return null;
  return { uid: decoded.uid };
}

function getFirestoreEmulatorHost(): string {
  return (process.env.FIRESTORE_EMULATOR_HOST || '').trim();
}

function getFirestoreApiOrigin(): string {
  const emulatorHost = getFirestoreEmulatorHost();
  if (emulatorHost) {
    return /^https?:\/\//i.test(emulatorHost)
      ? emulatorHost.replace(/\/+$/, '')
      : `http://${emulatorHost.replace(/\/+$/, '')}`;
  }
  return 'https://firestore.googleapis.com';
}

function getFirestoreDatabasePrefix(): string {
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

function getFirestoreDocumentsBaseUrl(): string {
  return `${getFirestoreApiOrigin()}/v1/${getFirestoreDatabasePrefix()}`;
}

export async function getBackendFirestoreToken(): Promise<{
  token: string | null;
  method: 'metadata_iam' | 'emulator' | 'unavailable';
  reason: string;
  statusCode?: number;
}> {
  if (getFirestoreEmulatorHost()) {
    return { token: 'owner', method: 'emulator', reason: 'OK' };
  }

  try {
    const metaCtrl = new AbortController();
    const metaTimer = setTimeout(() => metaCtrl.abort(), 1800);
    const metaRes = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        cache: 'no-store',
        signal: metaCtrl.signal,
      }
    ).finally(() => clearTimeout(metaTimer));

    if (!metaRes.ok) {
      return {
        token: null,
        method: 'unavailable',
        reason: 'RUNTIME_METADATA_TOKEN_UNAVAILABLE',
        statusCode: metaRes.status,
      };
    }

    const tokenJson = (await metaRes.json().catch(() => ({}))) as { access_token?: string };
    if (!tokenJson.access_token) {
      return {
        token: null,
        method: 'unavailable',
        reason: 'RUNTIME_METADATA_TOKEN_EMPTY',
        statusCode: metaRes.status,
      };
    }

    return {
      token: tokenJson.access_token,
      method: 'metadata_iam',
      reason: 'OK',
    };
  } catch {
    return {
      token: null,
      method: 'unavailable',
      reason: 'HOSTING_RUNTIME_METADATA_UNREACHABLE',
    };
  }
}

/**
 * Fetch a Firestore document via v1 REST API, optionally forwarding the user's ID token
 * so firestore.rules are enforced without needing Firebase Admin SDK IAM privileges.
 */
export async function fetchFirestoreDocAsUser(
  collectionPath: string,
  docId: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  const safeCollection = collectionPath.replace(/^\/+|\/+$/g, '');
  const safeId = encodeURIComponent(docId);
  const url = `${getFirestoreDocumentsBaseUrl()}/${safeCollection}/${safeId}`;

  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  const res = await fetch(url, {
    headers,
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  if (!json.fields) return null;
  return decodeFirestoreFields(json.fields);
}

export interface FirestoreCommitOutcome {
  ok: boolean;
  status: number;
  errorStatus?: string;
  message?: string;
}

export interface BackendFirestoreAccessStatus {
  available: boolean;
  checkedAt: string;
  method: 'metadata_iam' | 'emulator' | 'unavailable';
  statusCode?: number;
  reason: string;
}

declare global {
  var __outs11BackendFirestoreProbe:
    | { origin: string; expiresAt: number; status: BackendFirestoreAccessStatus }
    | undefined;
}

/**
 * Probes whether the hosting runtime holds trusted Google Cloud IAM credentials
 * (or Firestore Emulator owner access during isolated tests) able to read/write
 * server-only collections (`serverRazorpayOrders`).
 * Never logs or exposes service account metadata emails.
 */
export async function probeBackendFirestoreAccess(
  forceRefresh = false
): Promise<BackendFirestoreAccessStatus> {
  const origin = getFirestoreApiOrigin();
  if (
    !forceRefresh &&
    globalThis.__outs11BackendFirestoreProbe &&
    globalThis.__outs11BackendFirestoreProbe.origin === origin &&
    Date.now() < globalThis.__outs11BackendFirestoreProbe.expiresAt
  ) {
    return globalThis.__outs11BackendFirestoreProbe.status;
  }

  const checkedAt = new Date().toISOString();
  const fail = (reason: string, statusCode?: number): BackendFirestoreAccessStatus => {
    const out: BackendFirestoreAccessStatus = {
      available: false,
      checkedAt,
      method: 'unavailable',
      statusCode,
      reason,
    };
    globalThis.__outs11BackendFirestoreProbe = {
      origin,
      expiresAt: Date.now() + 60 * 1000,
      status: out,
    };
    return out;
  };

  try {
    const tok = await getBackendFirestoreToken();
    if (!tok.token) {
      return fail(tok.reason, tok.statusCode);
    }

    const fsCtrl = new AbortController();
    const fsTimer = setTimeout(() => fsCtrl.abort(), 2200);
    const fsRes = await fetch(
      `${getFirestoreDocumentsBaseUrl()}/serverRazorpayOrders?pageSize=1`,
      {
        headers: { Authorization: `Bearer ${tok.token}` },
        cache: 'no-store',
        signal: fsCtrl.signal,
      }
    ).finally(() => clearTimeout(fsTimer));

    if (!fsRes.ok) {
      return fail(
        fsRes.status === 403 || fsRes.status === 401
          ? 'HOSTING_RUNTIME_LACKS_FIRESTORE_IAM'
          : `FIRESTORE_PROBE_HTTP_${fsRes.status}`,
        fsRes.status
      );
    }

    const okStatus: BackendFirestoreAccessStatus = {
      available: true,
      checkedAt,
      method: tok.method === 'emulator' ? 'emulator' : 'metadata_iam',
      statusCode: fsRes.status,
      reason: 'OK',
    };
    globalThis.__outs11BackendFirestoreProbe = {
      origin,
      expiresAt: Date.now() + 60 * 1000,
      status: okStatus,
    };
    return okStatus;
  } catch {
    return fail('HOSTING_RUNTIME_METADATA_UNREACHABLE');
  }
}

export interface ServerDocSnapshot {
  exists: boolean;
  id: string;
  docPath: string;
  data: Record<string, unknown> | null;
  updateTime?: string;
}

export async function getFirestoreDocAsServer(docPath: string): Promise<{
  ok: boolean;
  status: number;
  snapshot?: ServerDocSnapshot;
  error?: string;
}> {
  const tok = await getBackendFirestoreToken();
  if (!tok.token) {
    return { ok: false, status: 503, error: tok.reason };
  }
  const safePath = docPath.replace(/^\/+|\/+$/g, '');
  const parts = safePath.split('/');
  const id = parts[parts.length - 1] || '';
  const url = `${getFirestoreDocumentsBaseUrl()}/${safePath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${tok.token}` },
    cache: 'no-store',
  });
  if (res.status === 404) {
    return {
      ok: true,
      status: 404,
      snapshot: { exists: false, id, docPath: safePath, data: null },
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.status === 403 || res.status === 401 ? 'HOSTING_RUNTIME_LACKS_FIRESTORE_IAM' : `HTTP_${res.status}`,
    };
  }
  const json = (await res.json().catch(() => ({}))) as {
    fields?: Record<string, unknown>;
    updateTime?: string;
  };
  return {
    ok: true,
    status: 200,
    snapshot: {
      exists: true,
      id,
      docPath: safePath,
      data: json.fields ? decodeFirestoreFields(json.fields) : {},
      updateTime: json.updateTime,
    },
  };
}

export async function queryFirestoreCollectionAsServer(params: {
  collectionId: string;
  filters?: Array<{ fieldPath: string; value: string | number | boolean }>;
  orderByField?: string;
  orderDirection?: 'ASCENDING' | 'DESCENDING';
  limitCount?: number;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  docs: Array<{ id: string; data: Record<string, unknown>; updateTime?: string }>;
}> {
  const tok = await getBackendFirestoreToken();
  if (!tok.token) {
    return { ok: false, status: 503, error: tok.reason, docs: [] };
  }

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: params.collectionId }],
    limit: params.limitCount || 100,
  };

  if (params.filters && params.filters.length === 1) {
    const f = params.filters[0];
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: f.fieldPath },
        op: 'EQUAL',
        value: encodeFirestoreValue(f.value),
      },
    };
  } else if (params.filters && params.filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: params.filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.fieldPath },
            op: 'EQUAL',
            value: encodeFirestoreValue(f.value),
          },
        })),
      },
    };
  }

  if (params.orderByField) {
    structuredQuery.orderBy = [
      {
        field: { fieldPath: params.orderByField },
        direction: params.orderDirection || 'DESCENDING',
      },
    ];
  }

  const res = await fetch(`${getFirestoreDocumentsBaseUrl()}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tok.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.status === 403 || res.status === 401 ? 'HOSTING_RUNTIME_LACKS_FIRESTORE_IAM' : `HTTP_${res.status}`,
      docs: [],
    };
  }

  const rows = (await res.json().catch(() => [])) as Array<{
    document?: { name?: string; fields?: Record<string, unknown>; updateTime?: string };
  }>;
  const docs: Array<{ id: string; data: Record<string, unknown>; updateTime?: string }> = [];
  for (const row of rows) {
    if (row.document?.fields) {
      const nameParts = String(row.document.name || '').split('/');
      const id = nameParts[nameParts.length - 1] || '';
      docs.push({
        id,
        data: decodeFirestoreFields(row.document.fields),
        updateTime: row.document.updateTime,
      });
    }
  }
  return { ok: true, status: 200, docs };
}

export interface FirestoreServerTransactionContext {
  remove: (docPath: string, updateTime: string) => void;
  get: (docPath: string) => Promise<ServerDocSnapshot>;
  create: (
    docPath: string,
    fields: Record<string, unknown>,
    serverTimestampFields?: string[]
  ) => void;
  set: (
    docPath: string,
    fields: Record<string, unknown>,
    serverTimestampFields?: string[]
  ) => void;
  update: (
    docPath: string,
    fields: Record<string, unknown>,
    updateMaskFields: string[],
    serverTimestampFields?: string[],
    preconditionUpdateTime?: string
  ) => void;
}

class FirestoreTransactionHttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function runFirestoreServerTransaction<T>(
  fn: (tx: FirestoreServerTransactionContext) => Promise<T>,
  maxRetries = 3
): Promise<
  | { ok: true; status: number; committed: boolean; result: T }
  | { ok: false; status: number; error: string; message: string }
> {
  const tok = await getBackendFirestoreToken();
  if (!tok.token) {
    return {
      ok: false,
      status: 503,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
      message: `Server database credentials unavailable (${tok.reason}).`,
    };
  }

  const baseUrl = getFirestoreDocumentsBaseUrl();
  const dbPrefix = getFirestoreDatabasePrefix();

  const rollbackTx = async (txId: string) => {
    await fetch(`${baseUrl}:rollback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction: txId }),
      cache: 'no-store',
    }).catch(() => {});
  };

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    let txId = '';
    try {
      const beginRes = await fetch(`${baseUrl}:beginTransaction`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ options: { readWrite: {} } }),
        cache: 'no-store',
      });

      if (!beginRes.ok) {
        const errJson = (await beginRes.json().catch(() => ({}))) as {
          error?: { status?: string; message?: string };
        };
        const isPerm = beginRes.status === 401 || beginRes.status === 403;
        return {
          ok: false,
          status: isPerm ? 503 : beginRes.status,
          error: isPerm
            ? 'DURABLE_LEDGER_UNAVAILABLE'
            : errJson.error?.status || `HTTP_${beginRes.status}`,
          message:
            errJson.error?.message ||
            'Could not start durable Firestore server transaction.',
        };
      }

      const beginJson = (await beginRes.json().catch(() => ({}))) as { transaction?: string };
      if (!beginJson.transaction) {
        return {
          ok: false,
          status: 503,
          error: 'DURABLE_LEDGER_UNAVAILABLE',
          message: 'Firestore did not return a transaction handle.',
        };
      }
      txId = beginJson.transaction;

      const stagedWrites: Array<Record<string, unknown>> = [];

      const buildWrite = (
        docPath: string,
        fields: Record<string, unknown>,
        currentDocument?: Record<string, unknown>,
        updateMaskFields?: string[],
        serverTimestampFields?: string[]
      ) => {
        const safePath = docPath.replace(/^\/+|\/+$/g, '');
        const encodedFields: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(fields)) {
          if (v === undefined) continue;
          encodedFields[k] = encodeFirestoreValue(v);
        }
        const w: Record<string, unknown> = {
          update: {
            name: `${dbPrefix}/${safePath}`,
            fields: encodedFields,
          },
        };
        if (currentDocument) {
          w.currentDocument = currentDocument;
        }
        if (updateMaskFields && updateMaskFields.length > 0) {
          w.updateMask = { fieldPaths: updateMaskFields };
        }
        if (serverTimestampFields && serverTimestampFields.length > 0) {
          w.updateTransforms = serverTimestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME',
          }));
        }
        return w;
      };

      const txCtx: FirestoreServerTransactionContext = {
        remove(path, updateTime) {
          if (!/^(listings|adCampaigns|officialAds)\/[a-zA-Z0-9_-]{1,128}$/.test(path) || !updateTime) throw Error('Invalid trash path');
          stagedWrites.push({delete: dbPrefix+'/'+path, currentDocument:{updateTime}});
        },
        async get(docPath: string): Promise<ServerDocSnapshot> {
          const safePath = docPath.replace(/^\/+|\/+$/g, '');
          const parts = safePath.split('/');
          const id = parts[parts.length - 1] || '';
          const res = await fetch(
            `${baseUrl}/${safePath}?transaction=${encodeURIComponent(txId)}`,
            {
              headers: { Authorization: `Bearer ${tok.token}` },
              cache: 'no-store',
            }
          );
          if (res.status === 404) {
            return { exists: false, id, docPath: safePath, data: null };
          }
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: { status?: string; message?: string };
            };
            throw new FirestoreTransactionHttpError(
              res.status,
              errJson.error?.status || `HTTP_${res.status}`,
              errJson.error?.message || `Firestore transactional read failed (${res.status}).`
            );
          }
          const json = (await res.json().catch(() => ({}))) as {
            fields?: Record<string, unknown>;
            updateTime?: string;
          };
          return {
            exists: true,
            id,
            docPath: safePath,
            data: json.fields ? decodeFirestoreFields(json.fields) : {},
            updateTime: json.updateTime,
          };
        },
        create(docPath, fields, serverTimestampFields) {
          stagedWrites.push(
            buildWrite(docPath, fields, { exists: false }, undefined, serverTimestampFields)
          );
        },
        set(docPath, fields, serverTimestampFields) {
          stagedWrites.push(
            buildWrite(docPath, fields, undefined, undefined, serverTimestampFields)
          );
        },
        update(docPath, fields, updateMaskFields, serverTimestampFields, preconditionUpdateTime) {
          stagedWrites.push(
            buildWrite(
              docPath,
              fields,
              preconditionUpdateTime ? { updateTime: preconditionUpdateTime } : { exists: true },
              updateMaskFields,
              serverTimestampFields
            )
          );
        },
      };

      const result = await fn(txCtx);

      if (stagedWrites.length === 0) {
        await rollbackTx(txId);
        return { ok: true, status: 200, committed: false, result };
      }

      const commitRes = await fetch(`${baseUrl}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transaction: txId,
          writes: stagedWrites,
        }),
        cache: 'no-store',
      });

      if (commitRes.ok) {
        return { ok: true, status: 200, committed: true, result };
      }

      const errJson = (await commitRes.json().catch(() => ({}))) as {
        error?: { status?: string; message?: string };
      };
      const errCode = errJson.error?.status || `HTTP_${commitRes.status}`;

      if (
        (commitRes.status === 409 || errCode === 'ABORTED' || errCode === 'FAILED_PRECONDITION') &&
        attempt < maxRetries - 1
      ) {
        await rollbackTx(txId);
        await new Promise((r) => setTimeout(r, 20 + attempt * 35));
        continue;
      }

      await rollbackTx(txId);
      const isPerm = commitRes.status === 401 || commitRes.status === 403;
      return {
        ok: false,
        status: isPerm ? 503 : commitRes.status >= 400 ? commitRes.status : 503,
        error: isPerm ? 'DURABLE_LEDGER_UNAVAILABLE' : errCode,
        message:
          errJson.error?.message ||
          'Durable Firestore server commit failed; all writes rolled back.',
      };
    } catch (err) {
      if (txId) await rollbackTx(txId);
      if (err instanceof FirestoreTransactionHttpError) {
        if (
          (err.status === 409 || err.code === 'ABORTED') &&
          attempt < maxRetries - 1
        ) {
          await new Promise((r) => setTimeout(r, 20 + attempt * 35));
          continue;
        }
        const isPerm = err.status === 401 || err.status === 403;
        return {
          ok: false,
          status: isPerm ? 503 : err.status,
          error: isPerm ? 'DURABLE_LEDGER_UNAVAILABLE' : err.code,
          message: err.message,
        };
      }
      return {
        ok: false,
        status: 503,
        error: 'DURABLE_LEDGER_COMMIT_FAILED',
        message:
          err instanceof Error
            ? err.message
            : 'Unexpected transaction failure; all writes rolled back.',
      };
    }
  }

  return {
    ok: false,
    status: 409,
    error: 'TRANSACTION_CONTENTION',
    message: 'Concurrent update conflict could not be resolved after retries.',
  };
}

/**
 * Commit a single Firestore document create or update with REQUEST_TIME server timestamps,
 * returning HTTP status & error details on failure.
 */
export async function commitFirestoreDocWriteDetailed(params: {
  docPath: string;
  fields: Record<string, unknown>;
  idToken: string;
  mode: 'create' | 'update';
  serverTimestampFields?: string[];
  updateMaskFields?: string[];
}): Promise<FirestoreCommitOutcome> {
  const safePath = params.docPath.replace(/^\/+|\/+$/g, '');
  const docName = `${getFirestoreDatabasePrefix()}/${safePath}`;
  const commitUrl = `${getFirestoreDocumentsBaseUrl()}:commit`;

  const encodedFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params.fields)) {
    if (v === undefined) continue;
    encodedFields[k] = encodeFirestoreValue(v);
  }

  const writeObj: Record<string, unknown> = {
    update: {
      name: docName,
      fields: encodedFields,
    },
    currentDocument: { exists: params.mode === 'update' },
  };

  if (params.mode === 'update' && params.updateMaskFields && params.updateMaskFields.length > 0) {
    writeObj.updateMask = { fieldPaths: params.updateMaskFields };
  }

  if (params.serverTimestampFields && params.serverTimestampFields.length > 0) {
    writeObj.updateTransforms = params.serverTimestampFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: [writeObj] }),
    cache: 'no-store',
  });

  if (res.ok) {
    return { ok: true, status: res.status };
  }

  const errJson = (await res.json().catch(() => ({}))) as {
    error?: { status?: string; message?: string };
  };
  return {
    ok: false,
    status: res.status,
    errorStatus: errJson.error?.status || `HTTP_${res.status}`,
    message: errJson.error?.message || 'Firestore document commit failed.',
  };
}

/**
 * Commit a single Firestore document create or update with REQUEST_TIME server timestamps.
 */
export async function commitFirestoreDocWrite(params: {
  docPath: string;
  fields: Record<string, unknown>;
  idToken: string;
  mode: 'create' | 'update';
  serverTimestampFields?: string[];
  updateMaskFields?: string[];
}): Promise<boolean> {
  const outcome = await commitFirestoreDocWriteDetailed(params);
  return outcome.ok;
}

export async function deleteFirestoreDocAsUser(
  docPath: string,
  idToken: string
): Promise<boolean> {
  const safePath = docPath.replace(/^\/+|\/+$/g, '');
  const url = `${getFirestoreDocumentsBaseUrl()}/${safePath}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  return res.ok;
}

export async function queryFirestoreCollectionAsUser(params: {
  collectionId: string;
  idToken: string;
  ownerIdFilter?: string;
  limitCount?: number;
}): Promise<Record<string, unknown>[]> {
  const url = `${getFirestoreDocumentsBaseUrl()}:runQuery`;
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: params.collectionId }],
    limit: params.limitCount || 100,
  };

  if (params.ownerIdFilter) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: 'ownerId' },
        op: 'EQUAL',
        value: { stringValue: params.ownerIdFilter },
      },
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
  });

  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, unknown> } }>;
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    if (r.document?.fields) {
      out.push(decodeFirestoreFields(r.document.fields));
    }
  }
  return out;
}

function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (Buffer.isBuffer(val)) return { bytesValue: val.toString('base64') };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const obj = val as { __type?: string; value?: string };
    if (obj.__type === 'timestamp' && obj.value) {
      return { timestampValue: obj.value };
    }
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('bytesValue' in v && typeof v.bytesValue === 'string') {
    return Buffer.from(v.bytesValue, 'base64');
  }
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map(decodeFirestoreValue);
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    return decodeFirestoreFields(fields);
  }
  return null;
}

function decodeFirestoreFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}
