import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import {
  commitFirestoreDocWrite,
  fetchFirestoreDocAsUser,
  getBackendFirestoreToken,
  getFirestoreDocAsServer,
  queryFirestoreCollectionAsServer,
  runFirestoreServerTransaction,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import { findHistoricalPaymentsForRecord, inferHistoricalOrderState } from '@/lib/payment-history';
import { readObject, throttle } from '@/lib/request-guard';

const kinds = ['listings', 'adCampaigns', 'officialAds'];
const valid = (s: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const retention = 30 * 86400000;
const error = (message: string, status = 409) => NextResponse.json({ message }, { status });
const protectedMsg = 'A payment, refund or order still needs attention. This item was kept.';

function protectedItem(d: Record<string, unknown>) {
  return (
    ['in_progress', 'completed', 'closed'].includes(String(d.status)) ||
    ![
      'unpaid',
      'none',
      'not_required',
      'expired',
      'refunded',
      'sandbox_refunded',
      'dev_mock_refunded',
    ].includes(String(d.paymentStatus ?? d.fundingStatus ?? 'none'))
  );
}

interface FallbackTrashEntry {
  key: string;
  kind: string;
  id: string;
  title: string;
  until: number;
  purged?: boolean;
}

function getFallbackTrashPath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, 'trash-fallback.json');
}

async function readFallbackEntries(): Promise<FallbackTrashEntry[]> {
  try {
    const raw = await fs.readFile(getFallbackTrashPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FallbackTrashEntry[]) : [];
  } catch {
    return [];
  }
}

async function writeFallbackEntries(entries: FallbackTrashEntry[]): Promise<void> {
  const filePath = getFallbackTrashPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(entries, null, 2), 'utf8');
}

async function change(
  kind: string,
  id: string,
  action: string,
  key: string,
  admin: boolean,
  expiry?: number
) {
  if (!kinds.includes(kind) || !valid(id)) return 'Invalid item.';
  const pathStr = kind + '/' + id;
  if (action === 'purge' && kind !== 'officialAds') {
    const ledger = await findHistoricalPaymentsForRecord(kind === 'listings' ? 'listing' : 'ad', id);
    if (
      !ledger.ok ||
      ledger.orders.some((o) => !['FAILED', 'CANCELLED', 'REFUNDED', 'EXPIRED'].includes(inferHistoricalOrderState(o)))
    )
      return protectedMsg;
  }
  const out = await runFirestoreServerTransaction(async (tx) => {
    const snap = await tx.get(pathStr),
      d = snap.data;
    if (!d || !snap.updateTime) return 'Item unavailable.';
    if (action === 'move') {
      if (!admin && (d.ownerId !== key || kind === 'officialAds')) return 'Access denied.';
      if (d.trashKey) return d.trashKey === key ? '' : 'Already removed.';
      if (
        !admin &&
        !['cancelled', 'draft', 'awaiting_payment', 'rejected'].includes(String(d.status)) &&
        d.moderationStatus !== 'rejected'
      )
        return 'Cancel this post first.';
    } else if (!d.trashKey || d.trashKey !== key || typeof d.trashUntil !== 'number')
      return 'Trash item unavailable.';
    if (expiry !== undefined && (d.trashUntil !== expiry || expiry > Date.now())) return 'Expiry changed.';
    if (action === 'restore' && Number(d.trashUntil) <= Date.now())
      return 'The 30-day restore period has ended.';
    if (action !== 'restore' && protectedItem(d)) return protectedMsg;
    if (kind === 'listings' && action !== 'restore') {
      const linked = await tx.get('transactions/' + id);
      if (linked.exists && !['Cancelled', 'Refunded'].includes(String(linked.data?.state)))
        return protectedMsg;
    }
    if (action === 'purge') {
      tx.remove(pathStr, snap.updateTime);
    } else if (action === 'restore') {
      if (kind === 'officialAds') {
        if (!admin) return 'Administrator access required.';
        tx.update(
          pathStr,
          { status: 'active' },
          ['status', 'moderationStatus', 'trashKey', 'trashUntil'],
          ['updatedAt'],
          snap.updateTime
        );
        return '';
      }
      tx.update(pathStr, {}, ['trashKey', 'trashUntil'], ['updatedAt'], snap.updateTime);
    } else {
      const hidden =
        kind === 'listings'
          ? { isPublic: false, ...(admin ? { moderationStatus: 'rejected' } : {}) }
          : { status: 'rejected', moderationStatus: 'rejected' };
      const data = { ...hidden, trashKey: key, trashUntil: Date.now() + retention };
      tx.update(pathStr, data, Object.keys(data), ['updatedAt'], snap.updateTime);
    }
    return '';
  });
  return out.ok ? out.result : 'Could not save the change. Refresh and retry.';
}

async function handleNonIamTrash(params: {
  action: string;
  kind?: string;
  id?: string;
  key: string;
  admin: boolean;
  uid: string;
  idToken: string;
}) {
  const { action, kind = '', id = '', key, admin, uid, idToken } = params;
  const now = Date.now();
  const entries = (await readFallbackEntries()).filter((e) => e.purged || e.until > now);

  if (action === 'list') {
    const mine = entries.filter((e) => e.key === key && !e.purged && e.until > now);
    const hiddenIds = entries
      .filter((e) => e.key === key && (e.purged || e.until > now))
      .map((e) => `${e.kind}:${e.id}`);
    return NextResponse.json({
      items: mine.map((e) => ({ kind: e.kind, id: e.id, title: e.title, until: e.until })),
      hiddenIds,
    });
  }

  if (!kinds.includes(kind) || !valid(id) || !['move', 'restore', 'purge'].includes(action)) {
    return error('Invalid action.', 400);
  }

  const docData = await fetchFirestoreDocAsUser(kind, id, idToken);
  if (!docData) {
    // Allow purging or restoring fallback entry if doc was already closed
    if (action === 'purge') {
      const next = entries.map((e) =>
        e.key === key && e.kind === kind && e.id === id ? { ...e, purged: true } : e
      );
      await writeFallbackEntries(next);
      return NextResponse.json({ ok: true });
    }
    return error('Item unavailable.', 404);
  }

  if (action === 'move') {
    if (!admin && (docData.ownerId !== uid || kind === 'officialAds')) {
      return error('Access denied.', 403);
    }
    if (
      !admin &&
      !['cancelled', 'draft', 'awaiting_payment', 'rejected'].includes(String(docData.status)) &&
      docData.moderationStatus !== 'rejected'
    ) {
      return error('Cancel this post first.', 409);
    }
    if (protectedItem(docData)) {
      return error(protectedMsg, 409);
    }
    if (kind === 'listings') {
      const linkedTx = await fetchFirestoreDocAsUser('transactions', id, idToken).catch(() => null);
      if (linkedTx && !['Cancelled', 'Refunded'].includes(String(linkedTx.state))) {
        return error(protectedMsg, 409);
      }
      // Pause editable drafts directly in Firestore so they leave active workspace immediately
      if (['draft', 'awaiting_payment'].includes(String(docData.status))) {
        await commitFirestoreDocWrite({
          docPath: `listings/${id}`,
          mode: 'update',
          idToken,
          fields: { isPaused: true, isPublic: false },
          updateMaskFields: ['isPaused', 'isPublic', 'updatedAt'],
          serverTimestampFields: ['updatedAt'],
        }).catch(() => false);
      }
    }

    const filtered = entries.filter((e) => !(e.key === key && e.kind === kind && e.id === id));
    filtered.push({
      key,
      kind,
      id,
      title: String(docData.title || 'Post').slice(0, 120),
      until: now + retention,
    });
    await writeFallbackEntries(filtered);
    return NextResponse.json({ ok: true, mode: 'preview_trash' });
  }

  if (action === 'restore') {
    if (kind === 'listings' && ['draft', 'awaiting_payment'].includes(String(docData.status))) {
      await commitFirestoreDocWrite({
        docPath: `listings/${id}`,
        mode: 'update',
        idToken,
        fields: { isPaused: false, isPublic: false },
        updateMaskFields: ['isPaused', 'isPublic', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
      }).catch(() => false);
    }
    const next = entries.filter((e) => !(e.key === key && e.kind === kind && e.id === id));
    await writeFallbackEntries(next);
    return NextResponse.json({ ok: true, mode: 'preview_trash' });
  }

  // purge
  if (protectedItem(docData)) {
    return error(protectedMsg, 409);
  }
  if (kind !== 'officialAds') {
    const ledger = await findHistoricalPaymentsForRecord(kind === 'listings' ? 'listing' : 'ad', id);
    if (
      !ledger.ok ||
      ledger.orders.some((o) => !['FAILED', 'CANCELLED', 'REFUNDED', 'EXPIRED'].includes(inferHistoricalOrderState(o)))
    ) {
      return error(protectedMsg, 409);
    }
  }
  if (kind === 'listings' && ['draft', 'awaiting_payment'].includes(String(docData.status))) {
    await commitFirestoreDocWrite({
      docPath: `listings/${id}`,
      mode: 'update',
      idToken,
      fields: { status: 'closed', isPaused: true, isPublic: false },
      updateMaskFields: ['status', 'isPaused', 'isPublic', 'updatedAt'],
      serverTimestampFields: ['updatedAt'],
    }).catch(() => false);
  }
  const next = entries.map((e) =>
    e.key === key && e.kind === kind && e.id === id ? { ...e, purged: true } : e
  );
  if (!next.some((e) => e.key === key && e.kind === kind && e.id === id)) {
    next.push({
      key,
      kind,
      id,
      title: String(docData.title || 'Post').slice(0, 120),
      until: now,
      purged: true,
    });
  }
  await writeFallbackEntries(next);
  return NextResponse.json({ ok: true, mode: 'preview_trash' });
}

let nextSweep = 0;
async function sweep() {
  if (Date.now() < nextSweep) return;
  nextSweep = Date.now() + 3600000;
  for (const kind of kinds) {
    const rows = await queryFirestoreCollectionAsServer({
      collectionId: kind,
      orderByField: 'trashUntil',
      orderDirection: 'ASCENDING',
      limitCount: 20,
    });
    if (!rows.ok) {
      nextSweep = 0;
      continue;
    }
    for (const { id, data } of rows.docs) {
      if (
        typeof data.trashUntil === 'number' &&
        data.trashUntil <= Date.now() &&
        typeof data.trashKey === 'string'
      ) {
        await change(kind, id, 'purge', data.trashKey, false, data.trashUntil);
      }
    }
  }
}

export async function POST(req: Request) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user?.emailVerified) return error('Sign in with a verified account.', 401);
  const limitRes = throttle(user.uid, 'trash', 45);
  if (limitRes) return limitRes;
  const input = await readObject(req);
  if (input instanceof Response) return input;
  const { action, kind, id } = input;
  try {
    if (action === 'sweep') {
      await sweep();
      return NextResponse.json({ ok: true });
    }
    const admin = input.admin === true;
    if (admin && !user.isAdmin) {
      const role = await getFirestoreDocAsServer('admins/' + user.uid);
      if (!role.ok || !role.snapshot?.exists) return error('Administrator access required.', 403);
    }
    const key = admin ? 'admin:' + user.uid : user.uid;

    // Detect if server IAM Firestore access is available; if not (preview/local), use verified-token trash handler
    const backendToken = await getBackendFirestoreToken();
    if (!backendToken.token) {
      return await handleNonIamTrash({
        action: String(action || ''),
        kind: typeof kind === 'string' ? kind : '',
        id: typeof id === 'string' ? id : '',
        key,
        admin,
        uid: user.uid,
        idToken: user.rawToken,
      });
    }

    if (action === 'list') {
      const rows = await Promise.all(
        kinds.map(async (collectionId) => {
          const res = await queryFirestoreCollectionAsServer({
            collectionId,
            filters: [{ fieldPath: 'trashKey', value: key }],
            limitCount: 500,
          });
          if (!res.ok) throw Error();
          return res.docs
            .filter((x) => x.data.trashKey === key && Number(x.data.trashUntil) > Date.now())
            .map((x) => ({
              kind: collectionId,
              id: x.id,
              title: String(x.data.title || 'Post').slice(0, 120),
              until: Number(x.data.trashUntil),
            }));
        })
      );
      return NextResponse.json({ items: rows.flat().sort((a, b) => a.until - b.until), hiddenIds: [] });
    }
    if (
      typeof id !== 'string' ||
      typeof kind !== 'string' ||
      typeof action !== 'string' ||
      !['move', 'restore', 'purge'].includes(action) ||
      !kinds.includes(kind) ||
      !valid(id)
    )
      return error('Invalid action.', 400);
    if (action === 'purge') {
      const item = await getFirestoreDocAsServer(kind + '/' + id);
      if (item.snapshot?.data?.trashKey !== key) return error('Trash item unavailable.', 403);
    }
    const reason = await change(kind, id, action, key, admin);
    return reason ? error(reason) : NextResponse.json({ ok: true });
  } catch {
    return error('Trash unavailable. Please refresh and retry.', 503);
  }
}
