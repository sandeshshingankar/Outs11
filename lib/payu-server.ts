import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanEnvSecret, getPayuCredentials, PayuServerCredentials } from '@/lib/payment-config';
import {
  getBackendFirestoreToken,
  getFirestoreDocAsServer,
  probeBackendFirestoreAccess,
  queryFirestoreCollectionAsServer,
  runFirestoreServerTransaction,
  signHmacPayload,
  verifyHmacToken,
} from '@/lib/server-auth';

export type PayuOrderPurpose = 'listing' | 'transaction' | 'ad';
export type PayuOrderStatus =
  | 'created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refund_processing'
  | 'refunded'
  | 'refund_failed';

export type PayuOrderState =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'REFUND_FAILED';

export type PayuEnvironment = 'payu_test' | 'payu_live';

export interface TrackedPayuOrder {
  orderId: string; // txnid
  purpose: PayuOrderPurpose;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  amountFormatted: string;
  currency: 'INR';
  environment: PayuEnvironment;
  orderState: PayuOrderState;
  status: PayuOrderStatus;
  paymentId?: string; // mihpayid
  bankRefNum?: string;
  paymentMode?: string; // CC, DC, NB, UPI, etc.
  productInfo: string;
  firstName: string;
  email: string;
  refundId?: string;
  refundAmountPaise?: number;
  refundedAmountPaise?: number;
  refundReason?: string;
  verifiedBy?: 'callback' | 'webhook' | 'verify_api';
  verifiedAt?: string;
  lastErrorDescription?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PayuWebhookRecord {
  eventId: string;
  event: string;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  outcome: string;
  receivedAt: string;
}

export interface PayuCheckoutFormFields {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  surl: string;
  furl: string;
  udf1: string;
  udf2: string;
  udf3: string;
  udf4: string;
  udf5: string;
  hash: string;
}

export interface PayuVerifyApiResult {
  ok: boolean;
  status: 'success' | 'failure' | 'pending' | 'unknown';
  mihpayid?: string;
  bankRefNum?: string;
  mode?: string;
  amount?: string;
  amountPaise?: number;
  errorMessage?: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  rawStatus?: string;
}

export const PAYU_ORDERS_COLLECTION = 'serverPayuOrders';
export const PAYU_WEBHOOKS_COLLECTION = 'serverPayuWebhookEvents';

interface LocalPayuLedger {
  ordersById: Record<string, TrackedPayuOrder>;
  eventsById: Record<string, PayuWebhookRecord>;
}

declare global {
  var __outs11PayuLedgerCache: LocalPayuLedger | undefined;
}

function getLocalLedgerPath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, 'payu-ledger.json');
}

function loadLocalLedger(): LocalPayuLedger {
  if (globalThis.__outs11PayuLedgerCache) return globalThis.__outs11PayuLedgerCache;
  try {
    const filePath = getLocalLedgerPath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LocalPayuLedger>;
      const cache: LocalPayuLedger = {
        ordersById: parsed.ordersById && typeof parsed.ordersById === 'object' ? parsed.ordersById : {},
        eventsById: parsed.eventsById && typeof parsed.eventsById === 'object' ? parsed.eventsById : {},
      };
      globalThis.__outs11PayuLedgerCache = cache;
      return cache;
    }
  } catch {
    // Fall back to empty cache
  }
  const empty: LocalPayuLedger = { ordersById: {}, eventsById: {} };
  globalThis.__outs11PayuLedgerCache = empty;
  return empty;
}

function persistLocalLedger(ledger: LocalPayuLedger): void {
  globalThis.__outs11PayuLedgerCache = ledger;
  try {
    const filePath = getLocalLedgerPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(ledger, null, 2), { mode: 0o600, encoding: 'utf8' });
  } catch {
    // Keep in-memory cache if disk is read-only
  }
}

export function formatPaiseForPayu(paise: number): string {
  return (Math.max(0, Math.round(paise)) / 100).toFixed(2);
}

export function parsePayuAmountToPaise(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) return null;
  const parsed = Number(str);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function sanitizePayuField(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[|\r\n\t<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function generatePayuTxnId(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `O11_${ts}_${rand}`.slice(0, 25);
}

export function sha512Hex(input: string): string {
  return crypto.createHash('sha512').update(input, 'utf8').digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right || left.length !== right.length) return false;
  if (!/^[0-9a-f]+$/.test(left) || !/^[0-9a-f]+$/.test(right)) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

/**
 * Official PayU Hosted Checkout request hash:
 * sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT)
 */
export function computePayuRequestHash(params: {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
  salt: string;
}): string {
  const raw = [
    params.key,
    params.txnid,
    params.amount,
    params.productinfo,
    params.firstname,
    params.email,
    params.udf1 || '',
    params.udf2 || '',
    params.udf3 || '',
    params.udf4 || '',
    params.udf5 || '',
    '',
    '',
    '',
    '',
    '',
    params.salt,
  ].join('|');
  return sha512Hex(raw);
}

/**
 * Official PayU Hosted Checkout reverse hash verification (constant-time):
 * Standard: sha512(SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
 * With additionalCharges: sha512(additionalCharges|SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
 */
export function verifyPayuResponseHash(params: {
  receivedHash: string;
  salt: string;
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  status: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
  additionalCharges?: string;
}): boolean {
  if (!params.receivedHash || !params.salt || !params.key || !params.txnid || !params.status) {
    return false;
  }
  const core = [
    params.salt,
    params.status,
    '',
    '',
    '',
    '',
    '',
    params.udf5 || '',
    params.udf4 || '',
    params.udf3 || '',
    params.udf2 || '',
    params.udf1 || '',
    params.email,
    params.firstname,
    params.productinfo,
    params.amount,
    params.txnid,
    params.key,
  ];
  const withAdditional =
    params.additionalCharges && params.additionalCharges.trim().length > 0
      ? [params.additionalCharges.trim(), ...core].join('|')
      : core.join('|');
  return safeEqualHex(params.receivedHash, sha512Hex(withAdditional));
}

export function computePayuCommandHash(params: {
  key: string;
  command: string;
  var1: string;
  salt: string;
}): string {
  return sha512Hex(`${params.key}|${params.command}|${params.var1}|${params.salt}`);
}

export function resolveSafeAppOrigin(req: Request): string {
  const configured = cleanEnvSecret(process.env.APP_URL).replace(/\/+$/, '');
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:')) {
        return parsed.origin;
      }
    } catch {
      // Fall through to request headers
    }
  }

  const forwardedHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim();
  const forwardedProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim();

  if (forwardedHost && /^[a-zA-Z0-9.\-:]+$/.test(forwardedHost)) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(forwardedHost);
    const proto = forwardedProto === 'http' && isLocal ? 'http' : 'https';
    return `${proto}://${forwardedHost}`;
  }

  try {
    return new URL(req.url).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function buildPayuFormFields(params: {
  credentials: PayuServerCredentials;
  txnid: string;
  amountPaise: number;
  productinfo: string;
  firstname: string;
  email: string;
  phone?: string;
  purpose: PayuOrderPurpose;
  recordId: string;
  payerUid: string;
  callbackUrl: string;
}): { actionUrl: string; fields: PayuCheckoutFormFields; amountFormatted: string } {
  const amountFormatted = formatPaiseForPayu(params.amountPaise);
  const productinfo = sanitizePayuField(params.productinfo || 'OUTS11 Order', 95) || 'OUTS11 Order';
  const firstname = sanitizePayuField(params.firstname || 'Student', 55) || 'Student';
  const email = sanitizePayuField(params.email, 50);
  const phoneRaw = String(params.phone || '').replace(/[^\d]/g, '').slice(-10);
  const phone = phoneRaw.length === 10 ? phoneRaw : '9999999999';
  const udf1 = params.purpose;
  const udf2 = sanitizePayuField(params.recordId, 128);
  const udf3 = sanitizePayuField(params.payerUid, 128);
  const udf4 = params.credentials.mode;
  const udf5 = 'OUTS11';

  const hash = computePayuRequestHash({
    key: params.credentials.key,
    txnid: params.txnid,
    amount: amountFormatted,
    productinfo,
    firstname,
    email,
    udf1,
    udf2,
    udf3,
    udf4,
    udf5,
    salt: params.credentials.salt,
  });

  return {
    actionUrl: params.credentials.actionUrl,
    amountFormatted,
    fields: {
      key: params.credentials.key,
      txnid: params.txnid,
      amount: amountFormatted,
      productinfo,
      firstname,
      email,
      phone,
      surl: params.callbackUrl,
      furl: params.callbackUrl,
      udf1,
      udf2,
      udf3,
      udf4,
      udf5,
      hash,
    },
  };
}

export function inferPayuOrderState(order: Partial<TrackedPayuOrder>): PayuOrderState {
  if (order.orderState) return order.orderState;
  switch (order.status) {
    case 'pending':
      return 'PENDING';
    case 'paid':
      return 'PAID';
    case 'failed':
      return 'FAILED';
    case 'cancelled':
      return 'CANCELLED';
    case 'refund_processing':
      return 'REFUND_PENDING';
    case 'refunded':
      return 'REFUNDED';
    case 'refund_failed':
      return 'REFUND_FAILED';
    default:
      return 'CREATED';
  }
}

export async function saveTrackedPayuOrder(order: TrackedPayuOrder): Promise<void> {
  const ledger = loadLocalLedger();
  ledger.ordersById[order.orderId] = order;
  persistLocalLedger(ledger);

  const tok = await getBackendFirestoreToken();
  if (!tok.token) return;

  await runFirestoreServerTransaction(async (tx) => {
    tx.set(`${PAYU_ORDERS_COLLECTION}/${order.orderId}`, {
      orderId: order.orderId,
      purpose: order.purpose,
      recordId: order.recordId,
      payerUid: order.payerUid,
      expectedAmountPaise: order.expectedAmountPaise,
      amountFormatted: order.amountFormatted,
      currency: order.currency,
      environment: order.environment,
      orderState: order.orderState,
      status: order.status,
      productInfo: order.productInfo,
      firstName: order.firstName,
      email: order.email,
      ...(order.paymentId ? { paymentId: order.paymentId } : {}),
      ...(order.bankRefNum ? { bankRefNum: order.bankRefNum } : {}),
      ...(order.paymentMode ? { paymentMode: order.paymentMode } : {}),
      ...(order.refundId ? { refundId: order.refundId } : {}),
      ...(typeof order.refundAmountPaise === 'number' ? { refundAmountPaise: order.refundAmountPaise } : {}),
      ...(typeof order.refundedAmountPaise === 'number'
        ? { refundedAmountPaise: order.refundedAmountPaise }
        : {}),
      ...(order.refundReason ? { refundReason: order.refundReason } : {}),
      ...(order.verifiedBy ? { verifiedBy: order.verifiedBy } : {}),
      ...(order.verifiedAt ? { verifiedAt: order.verifiedAt } : {}),
      ...(order.lastErrorDescription ? { lastErrorDescription: order.lastErrorDescription } : {}),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    });
  }).catch(() => {});
}

export async function getTrackedPayuOrder(orderId: string): Promise<TrackedPayuOrder | null> {
  if (!orderId || !/^[a-zA-Z0-9_\-]{4,64}$/.test(orderId)) return null;

  const access = await probeBackendFirestoreAccess();
  if (access.available) {
    const remote = await getFirestoreDocAsServer(`${PAYU_ORDERS_COLLECTION}/${orderId}`).catch(
      () => null
    );
    if (remote?.ok && remote.snapshot?.exists && remote.snapshot.data) {
      const data = remote.snapshot.data as unknown as TrackedPayuOrder;
      return {
        ...data,
        orderId: String(data.orderId || orderId),
        orderState: inferPayuOrderState(data),
      };
    }
  }

  const local = loadLocalLedger().ordersById[orderId];
  return local ? { ...local, orderState: inferPayuOrderState(local) } : null;
}

export async function findPayuOrdersForRecord(
  purpose: PayuOrderPurpose,
  recordId: string
): Promise<TrackedPayuOrder[]> {
  const byId = new Map<string, TrackedPayuOrder>();

  const local = loadLocalLedger().ordersById;
  for (const order of Object.values(local)) {
    if (order.purpose === purpose && order.recordId === recordId) {
      byId.set(order.orderId, { ...order, orderState: inferPayuOrderState(order) });
    }
  }

  const access = await probeBackendFirestoreAccess();
  if (access.available) {
    const remote = await queryFirestoreCollectionAsServer({
      collectionId: PAYU_ORDERS_COLLECTION,
      filters: [{ fieldPath: 'recordId', value: recordId }],
      limitCount: 40,
    }).catch(() => null);
    if (remote?.ok) {
      for (const d of remote.docs) {
        const raw = d.data as unknown as TrackedPayuOrder;
        if (raw.purpose === purpose && raw.recordId === recordId) {
          byId.set(raw.orderId || d.id, {
            ...raw,
            orderId: String(raw.orderId || d.id),
            orderState: inferPayuOrderState(raw),
          });
        }
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function recordPayuWebhookEvent(event: PayuWebhookRecord): Promise<boolean> {
  const ledger = loadLocalLedger();
  if (ledger.eventsById[event.eventId]) return false;
  ledger.eventsById[event.eventId] = event;
  persistLocalLedger(ledger);

  const access = await probeBackendFirestoreAccess();
  if (access.available) {
    const existing = await getFirestoreDocAsServer(`${PAYU_WEBHOOKS_COLLECTION}/${event.eventId}`).catch(
      () => null
    );
    if (existing?.ok && existing.snapshot?.exists) return false;
    await runFirestoreServerTransaction(async (tx) => {
      tx.set(`${PAYU_WEBHOOKS_COLLECTION}/${event.eventId}`, {
        eventId: event.eventId,
        event: event.event,
        outcome: event.outcome,
        receivedAt: event.receivedAt,
        ...(event.orderId ? { orderId: event.orderId } : {}),
        ...(event.paymentId ? { paymentId: event.paymentId } : {}),
        ...(event.refundId ? { refundId: event.refundId } : {}),
      });
    }).catch(() => {});
  }
  return true;
}

export async function getAllPayuOrdersAndEvents(): Promise<{
  orders: TrackedPayuOrder[];
  events: PayuWebhookRecord[];
}> {
  const ordersById = new Map<string, TrackedPayuOrder>();
  const eventsById = new Map<string, PayuWebhookRecord>();

  const local = loadLocalLedger();
  for (const o of Object.values(local.ordersById)) {
    ordersById.set(o.orderId, { ...o, orderState: inferPayuOrderState(o) });
  }
  for (const e of Object.values(local.eventsById)) {
    eventsById.set(e.eventId, e);
  }

  const access = await probeBackendFirestoreAccess();
  if (access.available) {
    const [ordersRes, eventsRes] = await Promise.all([
      queryFirestoreCollectionAsServer({
        collectionId: PAYU_ORDERS_COLLECTION,
        limitCount: 250,
      }).catch(() => null),
      queryFirestoreCollectionAsServer({
        collectionId: PAYU_WEBHOOKS_COLLECTION,
        limitCount: 200,
      }).catch(() => null),
    ]);
    if (ordersRes?.ok) {
      for (const d of ordersRes.docs) {
        const raw = d.data as unknown as TrackedPayuOrder;
        const oid = String(raw.orderId || d.id);
        ordersById.set(oid, { ...raw, orderId: oid, orderState: inferPayuOrderState(raw) });
      }
    }
    if (eventsRes?.ok) {
      for (const d of eventsRes.docs) {
        const raw = d.data as unknown as PayuWebhookRecord;
        const eid = String(raw.eventId || d.id);
        eventsById.set(eid, { ...raw, eventId: eid });
      }
    }
  }

  return {
    orders: Array.from(ordersById.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    ),
    events: Array.from(eventsById.values()).sort((a, b) =>
      (b.receivedAt || '').localeCompare(a.receivedAt || '')
    ),
  };
}

/**
 * Calls PayU's official server-to-server verify_payment API.
 * Strictly posts to the hardcoded PayU HTTPS endpoint (test.payu.in or info.payu.in).
 */
export async function verifyPayuTransactionByTxnId(txnid: string): Promise<PayuVerifyApiResult> {
  const { credentials } = getPayuCredentials();
  if (!credentials) {
    return { ok: false, status: 'unknown', errorMessage: 'PayU credentials are not configured.' };
  }
  const command = 'verify_payment';
  const hash = computePayuCommandHash({
    key: credentials.key,
    command,
    var1: txnid,
    salt: credentials.salt,
  });

  const body = new URLSearchParams({
    key: credentials.key,
    command,
    var1: txnid,
    hash,
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(credentials.verifyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 'unknown',
        errorMessage: `PayU verification returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json().catch(() => null)) as {
      status?: number;
      transaction_details?: Record<string, Record<string, unknown>>;
    } | null;

    const details = json?.transaction_details?.[txnid];
    if (!details || typeof details !== 'object') {
      return {
        ok: true,
        status: 'pending',
        errorMessage: 'Transaction not finalized on PayU yet.',
      };
    }

    const rawStatus = String(details.status || '').toLowerCase();
    const mappedStatus: PayuVerifyApiResult['status'] =
      rawStatus === 'success'
        ? 'success'
        : rawStatus === 'failure' || rawStatus === 'failed'
          ? 'failure'
          : rawStatus === 'pending' || rawStatus === 'in progress'
            ? 'pending'
            : 'unknown';

    const amountStr = String(details.amt ?? details.transaction_amount ?? '');
    return {
      ok: true,
      status: mappedStatus,
      rawStatus,
      mihpayid: details.mihpayid ? String(details.mihpayid) : undefined,
      bankRefNum: details.bank_ref_num ? String(details.bank_ref_num) : undefined,
      mode: details.mode ? String(details.mode) : undefined,
      amount: amountStr,
      amountPaise: parsePayuAmountToPaise(amountStr) ?? undefined,
      udf1: details.udf1 ? String(details.udf1) : undefined,
      udf2: details.udf2 ? String(details.udf2) : undefined,
      udf3: details.udf3 ? String(details.udf3) : undefined,
      errorMessage: details.error_Message ? String(details.error_Message) : undefined,
    };
  } catch {
    return {
      ok: false,
      status: 'unknown',
      errorMessage: 'Could not reach PayU verification service.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls PayU's official cancel_refund_transaction API on the server.
 */
export async function refundPayuTransaction(params: {
  order: TrackedPayuOrder;
  amountPaise?: number;
  reason: string;
}): Promise<{
  ok: boolean;
  alreadyRefunded?: boolean;
  refundStatus: 'refund_processing' | 'sandbox_refunded' | 'refunded' | 'refund_failed';
  refundId?: string;
  refundAmountPaise: number;
  message: string;
}> {
  const { order, reason } = params;
  const isTest = order.environment === 'payu_test';
  const refundAmountPaise = Math.min(
    order.expectedAmountPaise,
    Math.max(1, Math.round(params.amountPaise || order.expectedAmountPaise))
  );

  if (order.status === 'refunded' || order.status === 'refund_processing') {
    return {
      ok: true,
      alreadyRefunded: true,
      refundStatus: order.status === 'refunded' ? (isTest ? 'sandbox_refunded' : 'refunded') : 'refund_processing',
      refundId: order.refundId,
      refundAmountPaise: order.refundedAmountPaise || refundAmountPaise,
      message: 'A refund has already been requested or completed for this order.',
    };
  }

  const { credentials } = getPayuCredentials();
  if (!credentials) {
    return {
      ok: false,
      refundStatus: 'refund_failed',
      refundAmountPaise,
      message: 'PayU credentials are not configured on this server.',
    };
  }

  if (!order.paymentId) {
    return {
      ok: false,
      refundStatus: 'refund_failed',
      refundAmountPaise,
      message: 'Missing PayU payment ID (mihpayid) for refund.',
    };
  }

  const refundToken = `RF_${order.orderId}_${crypto.randomBytes(3).toString('hex')}`.slice(0, 32);
  const hash = computePayuCommandHash({
    key: credentials.key,
    command: 'cancel_refund_transaction',
    var1: order.paymentId,
    salt: credentials.salt,
  });

  const body = new URLSearchParams({
    key: credentials.key,
    command: 'cancel_refund_transaction',
    var1: order.paymentId,
    var2: refundToken,
    var3: formatPaiseForPayu(refundAmountPaise),
    var9: JSON.stringify({ refundDetails: { remarks: reason.slice(0, 120) } }),
    hash,
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(credentials.verifyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => null)) as {
      status?: number | string;
      msg?: string;
      request_id?: string;
      error_code?: string | number;
    } | null;

    const accepted = Number(json?.status) === 1;
    const nowIso = new Date().toISOString();
    if (!res.ok || !accepted) {
      await saveTrackedPayuOrder({
        ...order,
        status: 'refund_failed',
        orderState: 'REFUND_FAILED',
        refundReason: reason.slice(0, 300),
        lastErrorDescription: String(json?.msg || `PayU refund HTTP ${res.status}`).slice(0, 300),
        updatedAt: nowIso,
      });
      return {
        ok: false,
        refundStatus: 'refund_failed',
        refundAmountPaise,
        message: String(json?.msg || 'PayU could not initiate the refund right now.'),
      };
    }

    const requestId = String(json?.request_id || refundToken);
    const refundStatus = isTest ? 'sandbox_refunded' : 'refund_processing';
    await saveTrackedPayuOrder({
      ...order,
      status: isTest ? 'refunded' : 'refund_processing',
      orderState: isTest ? 'REFUNDED' : 'REFUND_PENDING',
      refundId: requestId,
      refundAmountPaise,
      refundedAmountPaise: refundAmountPaise,
      refundReason: reason.slice(0, 300),
      updatedAt: nowIso,
    });

    return {
      ok: true,
      refundStatus,
      refundId: requestId,
      refundAmountPaise,
      message: isTest
        ? `PayU Test Mode refund submitted (${requestId}).`
        : `PayU refund initiated (${requestId}).`,
    };
  } catch {
    return {
      ok: false,
      refundStatus: 'refund_failed',
      refundAmountPaise,
      message: 'Could not reach PayU refund service.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface PayuSettlementProof extends Record<string, unknown> {
  kind: 'payu_settlement_proof';
  orderId: string;
  paymentId: string;
  purpose: PayuOrderPurpose;
  recordId: string;
  amountPaise: number;
  payerUid: string;
  environment: PayuEnvironment;
  isTest: boolean;
  exp: number;
}

export function createPayuSettlementProof(order: TrackedPayuOrder): string {
  return signHmacPayload({
    kind: 'payu_settlement_proof',
    orderId: order.orderId,
    paymentId: order.paymentId || '',
    purpose: order.purpose,
    recordId: order.recordId,
    amountPaise: order.expectedAmountPaise,
    payerUid: order.payerUid,
    environment: order.environment,
    isTest: order.environment === 'payu_test',
    exp: Date.now() + 15 * 60 * 1000,
  });
}

export function verifyPayuSettlementProof(
  token: string,
  expected: { recordId: string; purpose: PayuOrderPurpose; payerUid: string }
): PayuSettlementProof | null {
  const payload = verifyHmacToken<PayuSettlementProof>(token);
  if (!payload || payload.kind !== 'payu_settlement_proof') return null;
  if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
  if (payload.recordId !== expected.recordId) return null;
  if (payload.purpose !== expected.purpose) return null;
  if (payload.payerUid !== expected.payerUid) return null;
  return payload;
}

/**
 * Updates the target Firestore document (`listings`, `transactions`, or `adCampaigns`)
 * when backend server IAM credentials are available. Never exposes payu_test publicly
 * and never activates unapproved ad campaigns.
 */
export async function applyVerifiedPayuOrderToRecord(order: TrackedPayuOrder): Promise<boolean> {
  const access = await probeBackendFirestoreAccess();
  if (!access.available) return false;

  const isTest = order.environment === 'payu_test';
  const fundingStatus = isTest ? 'sandbox_paid' : 'verified';

  if (order.purpose === 'listing') {
    const res = await runFirestoreServerTransaction(async (tx) => {
      const snap = await tx.get(`listings/${order.recordId}`);
      if (!snap.exists || !snap.updateTime) return false;
      tx.update(
        `listings/${order.recordId}`,
        {
          status: 'open',
          isPublic: !isTest,
          fundingStatus,
          fundingGateway: order.environment,
          fundingOrderId: order.orderId,
          fundingPaymentId: order.paymentId || '',
        },
        [
          'status',
          'isPublic',
          'fundingStatus',
          'fundingGateway',
          'fundingOrderId',
          'fundingPaymentId',
          'updatedAt',
        ],
        ['updatedAt'],
        snap.updateTime
      );
      return true;
    }).catch(() => ({ ok: false, result: false }));
    return Boolean(res.ok && res.result);
  }

  if (order.purpose === 'ad') {
    const res = await runFirestoreServerTransaction(async (tx) => {
      const snap = await tx.get(`adCampaigns/${order.recordId}`);
      if (!snap.exists || !snap.data || !snap.updateTime) return false;
      const approved = String(snap.data.moderationStatus || '') === 'approved';
      if (!approved) return false;
      tx.update(
        `adCampaigns/${order.recordId}`,
        {
          paymentMode: order.environment,
          paymentStatus: fundingStatus,
          status: isTest ? 'paused' : 'active',
        },
        ['paymentMode', 'paymentStatus', 'status', 'updatedAt'],
        ['updatedAt'],
        snap.updateTime
      );
      return true;
    }).catch(() => ({ ok: false, result: false }));
    return Boolean(res.ok && res.result);
  }

  // transaction
  const res = await runFirestoreServerTransaction(async (tx) => {
    const snap = await tx.get(`transactions/${order.recordId}`);
    if (!snap.exists || !snap.data || !snap.updateTime) return false;
    const existingHistory = Array.isArray(snap.data.history)
      ? (snap.data.history as Array<Record<string, unknown>>)
      : [];
    const nowIso = new Date().toISOString();
    const nextHistory = [
      ...existingHistory,
      {
        state: 'Payment Verified',
        actorId: order.payerUid,
        actorName: order.firstName || 'Student',
        note: `PayU payment verified (${order.paymentId || order.orderId})${isTest ? ' [TEST MODE]' : ''}`,
        timestamp: nowIso,
      },
      {
        state: 'In Progress',
        actorId: order.payerUid,
        actorName: order.firstName || 'Student',
        note: isTest ? 'PayU Test Mode verified (isolated) — work started' : 'Payment verified — work started',
        timestamp: nowIso,
      },
    ].slice(-32);

    tx.update(
      `transactions/${order.recordId}`,
      {
        state: 'In Progress',
        paymentGateway: order.environment,
        paymentStatus: fundingStatus,
        razorpayOrderId: order.orderId,
        razorpayPaymentId: order.paymentId || '',
        history: nextHistory,
      },
      [
        'state',
        'paymentGateway',
        'paymentStatus',
        'razorpayOrderId',
        'razorpayPaymentId',
        'history',
        'updatedAt',
      ],
      ['updatedAt'],
      snap.updateTime
    );
    return true;
  }).catch(() => ({ ok: false, result: false }));
  return Boolean(res.ok && res.result);
}
