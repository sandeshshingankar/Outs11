import crypto from 'node:crypto';
import { calculateCommissionQuote, PricingModule } from '@/lib/commission';
import {
  cleanEnvSecret,
  getPaymentGatewayConfig,
  getRazorpayCredentials,
} from '@/lib/payment-config';
import {
  getFirestoreDocAsServer,
  probeBackendFirestoreAccess,
  queryFirestoreCollectionAsServer,
  runFirestoreServerTransaction,
} from '@/lib/server-auth';

export type RazorpayPurpose = 'listing' | 'transaction' | 'ad';
export type RazorpayEnvironment = 'razorpay_test' | 'razorpay_live';

/**
 * Canonical 9-state order payment & refund lifecycle required across OUTS11.
 */
export type RazorpayOrderState =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'REFUND_FAILED';

export type TrackedRazorpayOrderStatus =
  | 'created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refund_processing'
  | 'partially_refunded'
  | 'refunded'
  | 'refund_failed';

export interface TrackedRefundEntry {
  refundId: string;
  amountPaise: number;
  status: 'created' | 'processed' | 'failed';
  reason?: string;
  errorCode?: string;
  errorDescription?: string;
  createdAt?: number;
  updatedAt: string;
}

export interface TrackedRazorpayOrder {
  orderId: string;
  purpose: RazorpayPurpose;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  currency: 'INR';
  environment: RazorpayEnvironment;
  orderState: RazorpayOrderState;
  status: TrackedRazorpayOrderStatus;
  paymentId?: string;
  lastErrorCode?: string;
  lastErrorDescription?: string;
  verifiedBy?: 'checkout_verify' | 'webhook' | 'reconcile';
  verifiedAt?: string;
  refundStatus?: 'none' | 'refund_processing' | 'partially_refunded' | 'refunded' | 'refund_failed';
  refundId?: string;
  refundAmountPaise?: number;
  refundedAmountPaise?: number;
  refundReason?: string;
  refundRequestedAt?: string;
  refundsById?: Record<string, TrackedRefundEntry>;
  lastEventOccurredAt?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessedWebhookEventRecord {
  eventId: string;
  event: string;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  outcome: string;
  createdAt?: number;
  receivedAt: string;
}

export interface DurableLedgerAvailability {
  ok: boolean;
  status: number;
  error?: string;
  reason: string;
  statusCode?: number | null;
  message?: string;
  remediation?: string[];
}

const DURABLE_LEDGER_ORDERS_COLLECTION = 'serverRazorpayOrders';
const DURABLE_LEDGER_WEBHOOKS_COLLECTION = 'serverRazorpayWebhookEvents';

export const DURABLE_LEDGER_REMEDIATION = [
  'If your Firebase project is user-owned, grant Google Cloud IAM role roles/datastore.user to the hosting runtime service account on project perceptive-rhino-kc43l.',
  'If this project runs on Google-hosted Starter Tier (Spark), upgrade to a billing-enabled Google Cloud project so server IAM credentials can be attached without weakening firestore.rules.',
];

export async function ensureDurableLedgerAvailable(
  forceRefresh = false
): Promise<DurableLedgerAvailability> {
  const access = await probeBackendFirestoreAccess(forceRefresh);
  if (access.available) {
    return { ok: true, status: 200, reason: access.reason, statusCode: access.statusCode ?? 200 };
  }
  return {
    ok: false,
    status: 503,
    error: 'DURABLE_LEDGER_UNAVAILABLE',
    reason: access.reason,
    statusCode: access.statusCode ?? null,
    message:
      'Durable server payment ledger is unavailable in this hosting runtime (server Firestore access denied). Payment mutations failed closed rather than relying on non-durable local storage.',
    remediation: DURABLE_LEDGER_REMEDIATION,
  };
}

export function toSafeWebhookEventDocId(eventId: string): string {
  return Buffer.from(eventId.trim(), 'utf8').toString('base64url').slice(0, 128);
}

export function mapOrderStateToLegacyStatus(
  orderState: RazorpayOrderState,
  existingStatus?: TrackedRazorpayOrderStatus
): TrackedRazorpayOrderStatus {
  switch (orderState) {
    case 'CREATED':
      return existingStatus === 'cancelled' ? 'cancelled' : 'created';
    case 'PENDING':
      return 'pending';
    case 'PAID':
      return 'paid';
    case 'FAILED':
      return existingStatus === 'cancelled' ? 'cancelled' : 'failed';
    case 'CANCELLED':
      return 'cancelled';
    case 'REFUND_PENDING':
      return 'refund_processing';
    case 'PARTIALLY_REFUNDED':
      return 'partially_refunded';
    case 'REFUNDED':
      return 'refunded';
    case 'REFUND_FAILED':
      return 'refund_failed';
  }
}

export function inferOrderState(order: Partial<TrackedRazorpayOrder>): RazorpayOrderState {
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
    case 'partially_refunded':
      return 'PARTIALLY_REFUNDED';
    case 'refunded':
      return 'REFUNDED';
    case 'refund_failed':
      return 'REFUND_FAILED';
    default:
      return 'CREATED';
  }
}

function isPostPaidState(state: RazorpayOrderState): boolean {
  return (
    state === 'PAID' ||
    state === 'REFUND_PENDING' ||
    state === 'PARTIALLY_REFUNDED' ||
    state === 'REFUNDED' ||
    state === 'REFUND_FAILED'
  );
}

function isRefundStartedOrComplete(state: RazorpayOrderState): boolean {
  return (
    state === 'REFUND_PENDING' ||
    state === 'PARTIALLY_REFUNDED' ||
    state === 'REFUNDED'
  );
}

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (val && typeof val === 'object' && !(val instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

function hydrateTrackedOrder(
  docId: string,
  raw: Record<string, unknown> | null | undefined
): TrackedRazorpayOrder | null {
  if (!raw || typeof raw !== 'object') return null;
  const orderId = String(raw.orderId || docId || '').trim();
  const recordId = String(raw.recordId || '').trim();
  const payerUid = String(raw.payerUid || '').trim();
  const purposeRaw = String(raw.purpose || 'transaction');
  const purpose: RazorpayPurpose =
    purposeRaw === 'ad' ? 'ad' : purposeRaw === 'listing' ? 'listing' : 'transaction';
  const environmentRaw = String(raw.environment || 'razorpay_test');
  const environment: RazorpayEnvironment =
    environmentRaw === 'razorpay_live' ? 'razorpay_live' : 'razorpay_test';

  if (!orderId || !recordId) return null;

  const partial = raw as Partial<TrackedRazorpayOrder>;
  const orderState = inferOrderState(partial);
  const status = mapOrderStateToLegacyStatus(orderState, partial.status);

  const refundsById: Record<string, TrackedRefundEntry> = {};
  if (raw.refundsById && typeof raw.refundsById === 'object' && !Array.isArray(raw.refundsById)) {
    for (const [rId, entry] of Object.entries(raw.refundsById as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const st = String(e.status || 'created');
      refundsById[rId] = {
        refundId: String(e.refundId || rId),
        amountPaise: Number(e.amountPaise || 0),
        status: st === 'processed' || st === 'failed' ? st : 'created',
        ...(e.reason ? { reason: String(e.reason) } : {}),
        ...(e.errorCode ? { errorCode: String(e.errorCode) } : {}),
        ...(e.errorDescription ? { errorDescription: String(e.errorDescription) } : {}),
        ...(typeof e.createdAt === 'number' ? { createdAt: e.createdAt } : {}),
        updatedAt: String(e.updatedAt || raw.updatedAt || new Date().toISOString()),
      };
    }
  }

  return {
    orderId,
    purpose,
    recordId,
    payerUid,
    expectedAmountPaise: Number(raw.expectedAmountPaise || 0),
    currency: 'INR',
    environment,
    orderState,
    status,
    ...(raw.paymentId ? { paymentId: String(raw.paymentId) } : {}),
    ...(raw.lastErrorCode ? { lastErrorCode: String(raw.lastErrorCode) } : {}),
    ...(raw.lastErrorDescription ? { lastErrorDescription: String(raw.lastErrorDescription) } : {}),
    ...(raw.verifiedBy
      ? {
          verifiedBy:
            raw.verifiedBy === 'webhook'
              ? 'webhook'
              : raw.verifiedBy === 'reconcile'
                ? 'reconcile'
                : 'checkout_verify',
        }
      : {}),
    ...(raw.verifiedAt ? { verifiedAt: String(raw.verifiedAt) } : {}),
    ...(raw.refundStatus
      ? { refundStatus: raw.refundStatus as TrackedRazorpayOrder['refundStatus'] }
      : {}),
    ...(raw.refundId ? { refundId: String(raw.refundId) } : {}),
    ...(typeof raw.refundAmountPaise === 'number'
      ? { refundAmountPaise: Number(raw.refundAmountPaise) }
      : {}),
    ...(typeof raw.refundedAmountPaise === 'number'
      ? { refundedAmountPaise: Number(raw.refundedAmountPaise) }
      : {}),
    ...(raw.refundReason ? { refundReason: String(raw.refundReason) } : {}),
    ...(raw.refundRequestedAt ? { refundRequestedAt: String(raw.refundRequestedAt) } : {}),
    ...(Object.keys(refundsById).length > 0 ? { refundsById } : {}),
    ...(typeof raw.lastEventOccurredAt === 'number'
      ? { lastEventOccurredAt: Number(raw.lastEventOccurredAt) }
      : {}),
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || raw.createdAt || new Date().toISOString()),
  };
}

export async function getTrackedRazorpayOrder(orderId: string): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  order: TrackedRazorpayOrder | null;
}> {
  const res = await getFirestoreDocAsServer(`${DURABLE_LEDGER_ORDERS_COLLECTION}/${orderId}`);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 403 || res.status === 401 ? 503 : res.status,
      error: res.status === 403 || res.status === 401 ? 'DURABLE_LEDGER_UNAVAILABLE' : res.error,
      order: null,
    };
  }
  if (!res.snapshot?.exists) {
    return { ok: true, status: 200, order: null };
  }
  return {
    ok: true,
    status: 200,
    order: hydrateTrackedOrder(orderId, res.snapshot.data),
  };
}

export async function findTrackedRazorpayOrdersForRecord(
  purpose: RazorpayPurpose,
  recordId: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  orders: TrackedRazorpayOrder[];
}> {
  const res = await queryFirestoreCollectionAsServer({
    collectionId: DURABLE_LEDGER_ORDERS_COLLECTION,
    filters: [{ fieldPath: 'recordId', value: recordId }],
    limitCount: 40,
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 403 || res.status === 401 ? 503 : res.status,
      error: res.status === 403 || res.status === 401 ? 'DURABLE_LEDGER_UNAVAILABLE' : res.error,
      orders: [],
    };
  }

  const orders = res.docs
    .map((d) => hydrateTrackedOrder(d.id, d.data))
    .filter((o): o is TrackedRazorpayOrder => o !== null)
    .filter((o) => o.purpose === purpose)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { ok: true, status: 200, orders };
}

export async function getRazorpayLedgerSnapshot(): Promise<{
  durableLedgerAvailable: boolean;
  blocker: string | null;
  orders: TrackedRazorpayOrder[];
  recentWebhookEvents: ProcessedWebhookEventRecord[];
  totalWebhookEventsCount: number;
}> {
  const avail = await ensureDurableLedgerAvailable();
  if (!avail.ok) {
    return {
      durableLedgerAvailable: false,
      blocker: avail.reason,
      orders: [],
      recentWebhookEvents: [],
      totalWebhookEventsCount: 0,
    };
  }

  const [ordersRes, eventsRes] = await Promise.all([
    queryFirestoreCollectionAsServer({
      collectionId: DURABLE_LEDGER_ORDERS_COLLECTION,
      limitCount: 250,
    }),
    queryFirestoreCollectionAsServer({
      collectionId: DURABLE_LEDGER_WEBHOOKS_COLLECTION,
      limitCount: 200,
    }),
  ]);

  if (!ordersRes.ok || !eventsRes.ok) {
    return {
      durableLedgerAvailable: false,
      blocker: ordersRes.error || eventsRes.error || 'DURABLE_LEDGER_READ_FAILED',
      orders: [],
      recentWebhookEvents: [],
      totalWebhookEventsCount: 0,
    };
  }

  const orders = ordersRes.docs
    .map((d) => hydrateTrackedOrder(d.id, d.data))
    .filter((o): o is TrackedRazorpayOrder => Boolean(o))
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));

  const events = eventsRes.docs
    .map((d) => d.data as unknown as ProcessedWebhookEventRecord)
    .filter((e) => Boolean(e && e.eventId))
    .sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));

  return {
    durableLedgerAvailable: true,
    blocker: null,
    orders,
    recentWebhookEvents: events.slice(0, 60),
    totalWebhookEventsCount: events.length,
  };
}

export async function upsertTrackedRazorpayOrder(
  order: TrackedRazorpayOrder
): Promise<
  | { ok: true; order: TrackedRazorpayOrder }
  | { ok: false; status: number; error: string; message: string }
> {
  const avail = await ensureDurableLedgerAvailable();
  if (!avail.ok) {
    return {
      ok: false,
      status: 503,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
      message: avail.message || 'Durable server ledger unavailable.',
    };
  }

  const orderState = inferOrderState(order);
  const normalized = stripUndefinedDeep<TrackedRazorpayOrder>({
    ...order,
    orderState,
    status: mapOrderStateToLegacyStatus(orderState, order.status),
  });

  const txOutcome = await runFirestoreServerTransaction(async (tx) => {
    const existingSnap = await tx.get(`${DURABLE_LEDGER_ORDERS_COLLECTION}/${normalized.orderId}`);
    if (existingSnap.exists) {
      const existing = hydrateTrackedOrder(normalized.orderId, existingSnap.data);
      const existingState = existing ? inferOrderState(existing) : 'CREATED';
      // Guard monotonic state transitions: never regress PAID or REFUND* back to CREATED/PENDING/FAILED/CANCELLED
      if (isPostPaidState(existingState) && !isPostPaidState(normalized.orderState)) {
        return existing!;
      }
      if (existing) {
        tx.set(
          `${DURABLE_LEDGER_ORDERS_COLLECTION}/${normalized.orderId}`,
          normalized as unknown as Record<string, unknown>
        );
        return normalized;
      }
    }
    tx.create(
      `${DURABLE_LEDGER_ORDERS_COLLECTION}/${normalized.orderId}`,
      normalized as unknown as Record<string, unknown>
    );
    return normalized;
  });

  if (!txOutcome.ok) {
    return {
      ok: false,
      status: txOutcome.status,
      error: txOutcome.error,
      message: txOutcome.message,
    };
  }

  return { ok: true, order: txOutcome.result };
}

export type RazorpayAuthCheck =
  | {
      ok: true;
      keyId: string;
      keySecret: string;
      webhookSecret: string;
      isTestMode: boolean;
      mode: RazorpayEnvironment;
    }
  | {
      ok: false;
      status: number;
      error: string;
      message: string;
      mode: string;
    };

/**
 * Ensures Razorpay credentials are valid and strictly enforces
 * OUTS11_ALLOW_LIVE_PAYMENTS=false (rejecting live keys while permitting rzp_test_* Test Mode).
 */
export function assertRazorpayModeAllowed(): RazorpayAuthCheck {
  const gw = getPaymentGatewayConfig();
  const creds = getRazorpayCredentials();
  const allowLive = cleanEnvSecret(process.env.OUTS11_ALLOW_LIVE_PAYMENTS) === 'true';

  if (!creds) {
    return {
      ok: false,
      status: 503,
      error: 'RAZORPAY_NOT_CONFIGURED',
      message: gw.message || 'Razorpay API credentials are not configured on the server.',
      mode: gw.mode,
    };
  }

  if (creds.isLive) {
    if (!allowLive) {
      return {
        ok: false,
        status: 403,
        error: 'LIVE_PAYMENTS_BLOCKED',
        message:
          'Live Razorpay transactions are disabled (OUTS11_ALLOW_LIVE_PAYMENTS=false). Use rzp_test_* keys for Test Mode.',
        mode: 'disabled',
      };
    }
    if (!creds.webhookSecret) {
      return {
        ok: false,
        status: 503,
        error: 'WEBHOOK_SECRET_REQUIRED_FOR_LIVE',
        message: 'Live Razorpay payments require RAZORPAY_WEBHOOK_SECRET on the server.',
        mode: 'disabled',
      };
    }
    return {
      ok: true,
      keyId: creds.keyId,
      keySecret: creds.keySecret,
      webhookSecret: creds.webhookSecret,
      isTestMode: false,
      mode: 'razorpay_live',
    };
  }

  if (!gw.razorpayConfigured || gw.mode !== 'razorpay_test') {
    return {
      ok: false,
      status: 503,
      error: 'RAZORPAY_NOT_ACTIVE',
      message: gw.message || 'Razorpay Test Mode is not active on this server.',
      mode: gw.mode,
    };
  }

  return {
    ok: true,
    keyId: creds.keyId,
    keySecret: creds.keySecret,
    webhookSecret: creds.webhookSecret,
    isTestMode: true,
    mode: 'razorpay_test',
  };
}

export async function razorpayApiRequest<T>(params: {
  keyId: string;
  keySecret: string;
  path: string;
  method?: 'GET' | 'POST';
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  status: number;
  data: T & { error?: { code?: string; description?: string } };
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs || 12000);
  const authBasic = Buffer.from(`${params.keyId}:${params.keySecret}`).toString('base64');

  try {
    const res = await fetch(`https://api.razorpay.com/v1${params.path}`, {
      method: params.method || 'GET',
      headers: {
        Authorization: `Basic ${authBasic}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(params.body ? { body: JSON.stringify(params.body) } : {}),
      cache: 'no-store',
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as T & {
      error?: { code?: string; description?: string };
    };
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export function verifyRazorpayCheckoutSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!params.keySecret || !params.orderId || !params.paymentId || !params.signature) {
    return false;
  }
  const expectedHex = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');

  const sigNormalized = params.signature.trim().toLowerCase();
  const sigBuf = Buffer.from(sigNormalized, 'utf8');
  const expBuf = Buffer.from(expectedHex, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

export function verifyRazorpayWebhookSignature(params: {
  signature: string;
  rawBody: string;
  webhookSecret: string;
}): boolean {
  if (!params.webhookSecret || !params.signature) return false;
  const expectedHex = crypto
    .createHmac('sha256', params.webhookSecret)
    .update(params.rawBody)
    .digest('hex');
  const sigNormalized = params.signature.trim().toLowerCase();
  const sigBuf = Buffer.from(sigNormalized, 'utf8');
  const expBuf = Buffer.from(expectedHex, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

export function computeExpectedRazorpayAmountPaise(
  purpose: RazorpayPurpose,
  record: Record<string, unknown>
): { ok: true; amountPaise: number } | { ok: false; message: string } {
  if (purpose === 'ad') {
    const days = Number(record.days || 0);
    if (!Number.isSafeInteger(days) || days < 1 || days > 60) {
      return { ok: false, message: 'Ad campaign duration is invalid.' };
    }
    const quote = calculateCommissionQuote({ module: 'Ads', days });
    const storedTotal = Number(record.totalPaise || 0);
    if (storedTotal !== quote.customerTotalPaise) {
      return {
        ok: false,
        message: 'Stored ad campaign amount does not match server pricing rules.',
      };
    }
    if (quote.customerTotalPaise < 100) {
      return { ok: false, message: 'Order amount must be at least ₹1 (100 paise).' };
    }
    return { ok: true, amountPaise: quote.customerTotalPaise };
  }

  const category = String(record.category || '') as PricingModule;
  if (!['Tasks', 'Learn', 'Partner'].includes(category) || (purpose === 'listing' && record.listingMode === 'offer')) {
    return { ok: false, message: 'This listing is not payable by its publisher.' };
  }
  const baseAmountPaise = Number(record.baseAmountPaise || 0);
  if (!Number.isSafeInteger(baseAmountPaise) || baseAmountPaise < 1000 || baseAmountPaise > 10000000) {
    return { ok: false, message: 'Choose a valid paid amount from ₹10 to ₹100000.' };
  }
  const quote = calculateCommissionQuote({ module: category, baseAmountPaise });
  const storedTotal = Number(record.customerTotalPaise || 0);
  if (storedTotal !== quote.customerTotalPaise) {
    return {
      ok: false,
      message: 'Stored total does not match server 5% commission calculation.',
    };
  }
  if (quote.customerTotalPaise < 100) {
    return { ok: false, message: 'Order amount must be at least ₹1 (100 paise).' };
  }
  return { ok: true, amountPaise: quote.customerTotalPaise };
}

export function getCollectionForPurpose(purpose: RazorpayPurpose): string {
  return purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
}

function buildTargetRecordPatchForPaidOrder(params: {
  purpose: RazorpayPurpose;
  record: Record<string, unknown>;
  order: TrackedRazorpayOrder;
  paymentId: string;
  actorUid?: string;
  actorName?: string;
  nowIso: string;
}):
  | {
      ok: true;
      skipWrite?: boolean;
      fields?: Record<string, unknown>;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
    }
  | { ok: false; status: number; error: string; message: string } {
  const { purpose, record, order, paymentId, nowIso } = params;

  const expectedPayer =
    purpose === 'ad' || purpose === 'listing'
      ? String(record.ownerId || '')
      : String(record.customerId || '');
  if (!order.payerUid || !expectedPayer || order.payerUid !== expectedPayer) {
    return {
      ok: false,
      status: 403,
      error: 'PAYER_MISMATCH',
      message: 'Order payer does not match the record owner.',
    };
  }

  const amountCheck = computeExpectedRazorpayAmountPaise(purpose, record);
  if (!amountCheck.ok || amountCheck.amountPaise !== order.expectedAmountPaise) {
    return {
      ok: false,
      status: 400,
      error: 'AMOUNT_MISMATCH',
      message: amountCheck.ok
        ? 'Tracked order amount does not match authoritative record total.'
        : amountCheck.message,
    };
  }

  const isTest = order.environment === 'razorpay_test';
  const nextPayStatus = isTest ? 'sandbox_paid' : 'verified';

  if (purpose === 'listing') {
    const existingPayId = String(record.fundingPaymentId || '');
    const existingFundingStatus = String(record.fundingStatus || '');
    if (
      existingPayId &&
      existingPayId !== paymentId &&
      ['verified', 'sandbox_paid', 'dev_mock_paid'].includes(existingFundingStatus)
    ) {
      return {
        ok: false,
        status: 409,
        error: 'DUPLICATE_PAYMENT_BLOCKED',
        message: 'Listing is already funded by a different payment.',
      };
    }

    if (
      String(record.status || '') === 'open' &&
      existingFundingStatus === nextPayStatus &&
      String(record.fundingOrderId || '') === order.orderId &&
      existingPayId === paymentId
    ) {
      return { ok: true, skipWrite: true };
    }

    return {
      ok: true,
      fields: {
        status: 'open',
        isPublic: !isTest,
        fundingStatus: nextPayStatus,
        fundingGateway: order.environment,
        fundingOrderId: order.orderId,
        fundingPaymentId: paymentId,
      },
      updateMaskFields: [
        'status',
        'isPublic',
        'fundingStatus',
        'fundingGateway',
        'fundingOrderId',
        'fundingPaymentId',
        'updatedAt',
      ],
      serverTimestampFields: ['updatedAt'],
    };
  }

  if (purpose === 'transaction') {
    const existingPayId = String(record.razorpayPaymentId || '');
    const existingPayStatus = String(record.paymentStatus || '');
    if (
      existingPayId &&
      existingPayId !== paymentId &&
      ['verified', 'sandbox_paid', 'dev_mock_paid'].includes(existingPayStatus)
    ) {
      return {
        ok: false,
        status: 409,
        error: 'DUPLICATE_PAYMENT_BLOCKED',
        message: 'Transaction is already paid with a different payment.',
      };
    }

    if (
      String(record.state || '') === 'In Progress' &&
      existingPayStatus === nextPayStatus &&
      existingPayId === paymentId
    ) {
      return { ok: true, skipWrite: true };
    }

    const existingHistory = Array.isArray(record.history)
      ? (record.history as Array<Record<string, unknown>>)
      : [];
    const actorId = params.actorUid || order.payerUid || expectedPayer;
    const actorName = params.actorName || (isTest ? 'Student' : 'Payment Server');
    const nextHistory = [
      ...existingHistory,
      {
        state: 'Payment Verified',
        actorId,
        actorName,
        note: `Razorpay payment verified (${paymentId})`,
        timestamp: nowIso,
      },
      {
        state: 'In Progress',
        actorId,
        actorName,
        note: isTest
          ? 'Razorpay Test Mode verified (isolated) — work started'
          : 'Escrow verified — work started',
        timestamp: nowIso,
      },
    ].slice(-32);

    return {
      ok: true,
      fields: {
        state: 'In Progress',
        paymentGateway: order.environment,
        razorpayOrderId: order.orderId,
        razorpayPaymentId: paymentId,
        paymentStatus: nextPayStatus,
        history: nextHistory,
      },
      updateMaskFields: [
        'state',
        'paymentGateway',
        'razorpayOrderId',
        'razorpayPaymentId',
        'paymentStatus',
        'history',
        'updatedAt',
      ],
      serverTimestampFields: ['updatedAt'],
    };
  }

  // purpose === 'ad'
  if (
    String(record.paymentStatus || '') === nextPayStatus &&
    String(record.paymentMode || '') === order.environment
  ) {
    return { ok: true, skipWrite: true };
  }

  return {
    ok: true,
    fields: {
      paymentMode: order.environment,
      paymentStatus: nextPayStatus,
      status: !isTest && record.moderationStatus === 'approved' ? 'active' : 'paused',
    },
    updateMaskFields: ['paymentMode', 'paymentStatus', 'status', 'updatedAt'],
    serverTimestampFields: ['updatedAt'],
  };
}

function buildTargetRecordPatchForRefundState(params: {
  purpose: RazorpayPurpose;
  record: Record<string, unknown>;
  order: TrackedRazorpayOrder;
  nextOrderState: RazorpayOrderState;
  actorUid?: string;
  actorName?: string;
  reason?: string;
  refundId?: string;
  nowIso: string;
}):
  | {
      skipWrite: true;
    }
  | {
      skipWrite: false;
      fields: Record<string, unknown>;
      updateMaskFields: string[];
      serverTimestampFields: string[];
    } {
  const { purpose, record, order, nextOrderState, nowIso } = params;
  const isTest = order.environment === 'razorpay_test';

  if (nextOrderState === 'REFUND_FAILED') {
    return { skipWrite: true };
  }

  const isTerminalRefund =
    nextOrderState === 'REFUNDED' || nextOrderState === 'PARTIALLY_REFUNDED';
  const firestorePayStatus = isTerminalRefund
    ? nextOrderState === 'REFUNDED'
      ? isTest
        ? 'sandbox_refunded'
        : 'refunded'
      : 'refund_processing'
    : 'refund_processing';

  if (purpose === 'listing') {
    if (
      String(record.status || '') === 'cancelled' &&
      String(record.fundingStatus || '') === firestorePayStatus
    ) {
      return { skipWrite: true };
    }
    return {
      skipWrite: false,
      fields: {
        status: 'cancelled',
        isPublic: false,
        isPaused: false,
        fundingStatus: firestorePayStatus,
      },
      updateMaskFields: ['status', 'isPublic', 'isPaused', 'fundingStatus', 'updatedAt'],
      serverTimestampFields: ['updatedAt'],
    };
  }

  if (purpose === 'transaction') {
    const targetTxState = nextOrderState === 'REFUNDED' ? 'Refunded' : 'Refund Processing';
    if (
      String(record.state || '') === targetTxState &&
      String(record.paymentStatus || '') === firestorePayStatus
    ) {
      return { skipWrite: true };
    }
    const existingHistory = Array.isArray(record.history)
      ? (record.history as Array<Record<string, unknown>>)
      : [];
    const actorId = params.actorUid || order.payerUid || String(record.customerId || '');
    const actorName = params.actorName || 'Student';
    const noteBase =
      params.reason ||
      (targetTxState === 'Refunded'
        ? `Full ₹0-fee refund completed (${params.refundId || order.refundId || 'razorpay'})`
        : `Refund initiated (${params.refundId || order.refundId || 'razorpay'})`);
    const nextHistory = [
      ...existingHistory,
      {
        state: targetTxState,
        actorId,
        actorName,
        note: noteBase.slice(0, 240),
        timestamp: nowIso,
      },
    ].slice(-32);

    const fields: Record<string, unknown> = {
      state: targetTxState,
      paymentStatus: firestorePayStatus,
      history: nextHistory,
    };
    const updateMaskFields = ['state', 'paymentStatus', 'history', 'updatedAt'];

    if (params.reason) {
      fields.cancellationReason = params.reason.slice(0, 300);
      fields.cancellationFeePaise = 0;
      updateMaskFields.push('cancellationReason', 'cancellationFeePaise');
    }

    return {
      skipWrite: false,
      fields,
      updateMaskFields,
      serverTimestampFields: ['updatedAt'],
    };
  }

  // purpose === 'ad'
  if (nextOrderState === 'REFUNDED') {
    return {
      skipWrite: false,
      fields: {
        paymentStatus: 'refunded',
        status: 'paused',
      },
      updateMaskFields: ['paymentStatus', 'status', 'updatedAt'],
      serverTimestampFields: ['updatedAt'],
    };
  }

  return { skipWrite: true };
}

export async function commitPaidRazorpayOrderAtomically(params: {
  orderId: string;
  paymentId: string;
  purpose: RazorpayPurpose;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  environment: RazorpayEnvironment;
  verifiedBy: 'checkout_verify' | 'webhook' | 'reconcile';
  actorUid?: string;
  actorName?: string;
  eventOccurredAt?: number;
}): Promise<
  | {
      ok: true;
      alreadyPaid: boolean;
      order: TrackedRazorpayOrder;
      nextFundingOrPayStatus: 'verified' | 'sandbox_paid';
    }
  | {
      ok: false;
      status: number;
      error: string;
      message: string;
    }
> {
  const avail = await ensureDurableLedgerAvailable();
  if (!avail.ok) {
    return {
      ok: false,
      status: 503,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
      message: avail.message || 'Durable server ledger is unavailable.',
    };
  }

  const nowIso = new Date().toISOString();
  const collectionName = getCollectionForPurpose(params.purpose);
  const targetDocPath = `${collectionName}/${params.recordId}`;
  const orderDocPath = `${DURABLE_LEDGER_ORDERS_COLLECTION}/${params.orderId}`;

  const txRes = await runFirestoreServerTransaction(async (tx) => {
    const [orderSnap, targetSnap] = await Promise.all([
      tx.get(orderDocPath),
      tx.get(targetDocPath),
    ]);

    if (!targetSnap.exists || !targetSnap.data) {
      return {
        ok: false as const,
        status: 404,
        error: 'NOT_FOUND',
        message: 'Target OUTS11 record not found.',
      };
    }

    const existingOrder = orderSnap.exists
      ? hydrateTrackedOrder(params.orderId, orderSnap.data)
      : null;
    const existingState = existingOrder ? inferOrderState(existingOrder) : null;

    if (
      existingOrder &&
      (existingOrder.recordId !== params.recordId || existingOrder.purpose !== params.purpose)
    ) {
      return {
        ok: false as const,
        status: 400,
        error: 'RECORD_MISMATCH',
        message: 'Payment order belongs to a different record or purpose.',
      };
    }

    if (existingOrder && existingOrder.environment !== params.environment) {
      return {
        ok: false as const,
        status: 400,
        error: 'ENVIRONMENT_MISMATCH',
        message: 'Payment environment does not match order environment.',
      };
    }

    if (existingOrder && existingState && isRefundStartedOrComplete(existingState)) {
      return {
        ok: true as const,
        alreadyPaid: true,
        order: existingOrder,
        nextFundingOrPayStatus: (
          existingOrder.environment === 'razorpay_test' ? 'sandbox_paid' : 'verified'
        ) as 'verified' | 'sandbox_paid',
      };
    }

    const effectiveOrder: TrackedRazorpayOrder = stripUndefinedDeep<TrackedRazorpayOrder>({
      ...(existingOrder || {
        orderId: params.orderId,
        purpose: params.purpose,
        recordId: params.recordId,
        payerUid: params.payerUid,
        expectedAmountPaise: params.expectedAmountPaise,
        currency: 'INR',
        environment: params.environment,
        createdAt: nowIso,
      }),
      orderState: 'PAID',
      status: 'paid',
      paymentId: params.paymentId,
      verifiedBy: existingOrder?.verifiedBy || params.verifiedBy,
      verifiedAt: existingOrder?.verifiedAt || nowIso,
      refundStatus: existingOrder?.refundStatus || 'none',
      lastErrorCode: undefined,
      lastErrorDescription: undefined,
      lastEventOccurredAt: Math.max(
        existingOrder?.lastEventOccurredAt || 0,
        params.eventOccurredAt || 0
      ),
      updatedAt: nowIso,
    });

    const patchResult = buildTargetRecordPatchForPaidOrder({
      purpose: params.purpose,
      record: targetSnap.data,
      order: effectiveOrder,
      paymentId: params.paymentId,
      actorUid: params.actorUid,
      actorName: params.actorName,
      nowIso,
    });

    if (!patchResult.ok) {
      return patchResult;
    }

    if (orderSnap.exists) {
      tx.set(orderDocPath, effectiveOrder as unknown as Record<string, unknown>);
    } else {
      tx.create(orderDocPath, effectiveOrder as unknown as Record<string, unknown>);
    }

    if (!patchResult.skipWrite && patchResult.fields && patchResult.updateMaskFields) {
      tx.update(
        targetDocPath,
        patchResult.fields,
        patchResult.updateMaskFields,
        patchResult.serverTimestampFields,
        targetSnap.updateTime
      );
    }

    return {
      ok: true as const,
      alreadyPaid: Boolean(existingState === 'PAID' && existingOrder?.paymentId === params.paymentId),
      order: effectiveOrder,
      nextFundingOrPayStatus: (
        effectiveOrder.environment === 'razorpay_test' ? 'sandbox_paid' : 'verified'
      ) as 'verified' | 'sandbox_paid',
    };
  });

  if (!txRes.ok) {
    return {
      ok: false,
      status: txRes.status,
      error: txRes.error,
      message: txRes.message,
    };
  }

  return txRes.result;
}

export interface ReconcileProviderResult {
  ok: boolean;
  status: number;
  outcome: 'paid' | 'pending' | 'failed' | 'unpaid' | 'error';
  orderId: string;
  paymentId?: string;
  orderState: RazorpayOrderState;
  committedOnServer: boolean;
  fundingStatus?: 'verified' | 'sandbox_paid';
  message: string;
  error?: string;
}

interface RazorpayOrderApiShape {
  id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  notes?: Record<string, string>;
}

interface RazorpayPaymentApiShape {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  captured?: boolean;
  error_code?: string;
  error_description?: string;
  notes?: Record<string, string>;
}

/**
 * Checks Razorpay (`GET /orders/{id}` and `GET /orders/{id}/payments`) to recover any
 * payment that already captured or authorized on Razorpay before allowing cancellation or re-ordering.
 */
export async function reconcileRazorpayOrderWithProvider(params: {
  orderId: string;
  auth: Extract<RazorpayAuthCheck, { ok: true }>;
  trackedOrder?: TrackedRazorpayOrder | null;
  expectedRecordId?: string;
  expectedPurpose?: RazorpayPurpose;
  expectedPayerUid?: string;
  actorUid?: string;
  actorName?: string;
}): Promise<ReconcileProviderResult> {
  const trackedRes = params.trackedOrder
    ? { ok: true, status: 200, order: params.trackedOrder }
    : await getTrackedRazorpayOrder(params.orderId);

  if (!trackedRes.ok) {
    return {
      ok: false,
      status: trackedRes.status,
      outcome: 'error',
      orderId: params.orderId,
      orderState: 'PENDING',
      committedOnServer: false,
      error: trackedRes.error || 'DURABLE_LEDGER_UNAVAILABLE',
      message: 'Durable payment ledger is unavailable.',
    };
  }

  const tracked = trackedRes.order;
  if (tracked) {
    const existingState = inferOrderState(tracked);
    if (isPostPaidState(existingState)) {
      return {
        ok: true,
        status: 200,
        outcome: 'paid',
        orderId: tracked.orderId,
        paymentId: tracked.paymentId,
        orderState: existingState,
        committedOnServer: true,
        fundingStatus: tracked.environment === 'razorpay_test' ? 'sandbox_paid' : 'verified',
        message: 'Payment is already verified on the server.',
      };
    }
  }

  const [orderRes, paymentsRes] = await Promise.all([
    razorpayApiRequest<RazorpayOrderApiShape>({
      keyId: params.auth.keyId,
      keySecret: params.auth.keySecret,
      path: `/orders/${encodeURIComponent(params.orderId)}`,
      method: 'GET',
    }),
    razorpayApiRequest<{ items?: RazorpayPaymentApiShape[] }>({
      keyId: params.auth.keyId,
      keySecret: params.auth.keySecret,
      path: `/orders/${encodeURIComponent(params.orderId)}/payments`,
      method: 'GET',
    }),
  ]);

  if (!orderRes.ok || !orderRes.data.id) {
    return {
      ok: false,
      status: 502,
      outcome: 'error',
      orderId: params.orderId,
      orderState: tracked ? inferOrderState(tracked) : 'CREATED',
      committedOnServer: false,
      error: 'RAZORPAY_LOOKUP_FAILED',
      message:
        orderRes.data.error?.description ||
        'Could not check payment status directly with Razorpay.',
    };
  }

  const rzpOrder = orderRes.data;
  const notesRecordId = rzpOrder.notes?.outs11RecordId?.trim() || '';
  const notesPurpose = rzpOrder.notes?.purpose?.trim() || '';
  const notesPayerUid = rzpOrder.notes?.payerUid?.trim() || '';

  const recordId = params.expectedRecordId || tracked?.recordId || notesRecordId;
  const purpose: RazorpayPurpose =
    params.expectedPurpose ||
    tracked?.purpose ||
    (notesPurpose === 'ad' || notesPurpose === 'listing' ? notesPurpose : 'transaction');
  const payerUid = params.expectedPayerUid || tracked?.payerUid || notesPayerUid;
  const expectedAmountPaise = tracked?.expectedAmountPaise || Number(rzpOrder.amount || 0);

  if (
    !recordId ||
    (tracked && (tracked.recordId !== recordId || tracked.purpose !== purpose)) ||
    (notesRecordId && notesRecordId !== recordId) ||
    (notesPurpose && notesPurpose !== purpose)
  ) {
    return {
      ok: false,
      status: 400,
      outcome: 'error',
      orderId: params.orderId,
      orderState: tracked ? inferOrderState(tracked) : 'CREATED',
      committedOnServer: false,
      error: 'RECORD_MISMATCH',
      message: 'Razorpay order metadata does not match this OUTS11 record.',
    };
  }

  if (String(rzpOrder.currency || 'INR').toUpperCase() !== 'INR') {
    return {
      ok: false,
      status: 400,
      outcome: 'error',
      orderId: params.orderId,
      orderState: tracked ? inferOrderState(tracked) : 'CREATED',
      committedOnServer: false,
      error: 'CURRENCY_MISMATCH',
      message: 'Only INR orders are supported.',
    };
  }

  const payments = Array.isArray(paymentsRes.data?.items) ? paymentsRes.data.items : [];
  const validCurrencyAndAmount = (p: RazorpayPaymentApiShape) =>
    p.id &&
    (!p.order_id || p.order_id === params.orderId) &&
    String(p.currency || 'INR').toUpperCase() === 'INR' &&
    Number(p.amount) === expectedAmountPaise;

  const capturedPayment = payments.find(
    (p) => validCurrencyAndAmount(p) && (p.status === 'captured' || p.captured === true)
  );

  if (capturedPayment && capturedPayment.id) {
    const commitRes = await commitPaidRazorpayOrderAtomically({
      orderId: params.orderId,
      paymentId: capturedPayment.id,
      purpose,
      recordId,
      payerUid,
      expectedAmountPaise,
      environment: tracked?.environment || params.auth.mode,
      verifiedBy: 'reconcile',
      actorUid: params.actorUid,
      actorName: params.actorName,
    });

    if (!commitRes.ok) {
      return {
        ok: false,
        status: commitRes.status,
        outcome: 'error',
        orderId: params.orderId,
        paymentId: capturedPayment.id,
        orderState: 'PAID',
        committedOnServer: false,
        error: commitRes.error,
        message: commitRes.message,
      };
    }

    return {
      ok: true,
      status: 200,
      outcome: 'paid',
      orderId: params.orderId,
      paymentId: capturedPayment.id,
      orderState: commitRes.order.orderState,
      committedOnServer: true,
      fundingStatus: commitRes.nextFundingOrPayStatus,
      message: params.auth.isTestMode
        ? 'Recovered captured Test Mode payment from Razorpay ✓'
        : 'Recovered captured Razorpay payment ✓',
    };
  }

  const authorizedOrCreated = payments.find(
    (p) =>
      validCurrencyAndAmount(p) &&
      (p.status === 'authorized' || p.status === 'created')
  );

  if (authorizedOrCreated || rzpOrder.status === 'paid') {
    const nowIso = new Date().toISOString();
    const pendingRes = await upsertTrackedRazorpayOrder({
      ...(tracked || {
        orderId: params.orderId,
        purpose,
        recordId,
        payerUid,
        expectedAmountPaise,
        currency: 'INR',
        environment: params.auth.mode,
        createdAt: nowIso,
      }),
      orderState: 'PENDING',
      status: 'pending',
      ...(authorizedOrCreated?.id ? { paymentId: authorizedOrCreated.id } : {}),
      updatedAt: nowIso,
    });

    if (!pendingRes.ok) {
      return {
        ok: false,
        status: pendingRes.status,
        outcome: 'error',
        orderId: params.orderId,
        orderState: 'PENDING',
        committedOnServer: false,
        error: pendingRes.error,
        message: pendingRes.message,
      };
    }

    return {
      ok: true,
      status: 202,
      outcome: 'pending',
      orderId: params.orderId,
      paymentId: authorizedOrCreated?.id,
      orderState: 'PENDING',
      committedOnServer: false,
      message:
        'Verification pending — payment is authorized on Razorpay and awaiting capture confirmation.',
    };
  }

  const failedPayment = payments.find((p) => p.status === 'failed');
  if (failedPayment) {
    return {
      ok: true,
      status: 200,
      outcome: 'failed',
      orderId: params.orderId,
      paymentId: failedPayment.id,
      orderState: tracked ? inferOrderState(tracked) : 'FAILED',
      committedOnServer: false,
      message:
        failedPayment.error_description || 'Previous Razorpay payment attempt failed.',
    };
  }

  return {
    ok: true,
    status: 200,
    outcome: 'unpaid',
    orderId: params.orderId,
    orderState: tracked ? inferOrderState(tracked) : 'CREATED',
    committedOnServer: false,
    message: 'No captured or pending payment exists on Razorpay for this order.',
  };
}

export interface RazorpayWebhookPayload {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        status?: string;
        captured?: boolean;
        amount?: number;
        currency?: string;
        error_code?: string;
        error_description?: string;
        notes?: Record<string, string>;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        status?: string;
        amount?: number;
        currency?: string;
        notes?: Record<string, string>;
        created_at?: number;
      };
    };
  };
}

export interface WebhookApplyResult {
  httpStatus: number;
  status: 'accepted' | 'already_processed' | 'ignored' | 'rejected';
  duplicate: boolean;
  durableCommitted: boolean;
  eventId: string;
  event: string;
  orderId?: string;
  orderState?: RazorpayOrderState;
  refundedAmountPaise?: number;
  error?: string;
  message: string;
}

const SUPPORTED_WEBHOOK_EVENTS = new Set([
  'payment.captured',
  'payment.failed',
  'payment.authorized',
  'refund.created',
  'refund.processed',
  'refund.failed',
]);

function recomputeRefundedPaise(order: TrackedRazorpayOrder): number {
  if (!order.refundsById) return order.refundedAmountPaise || 0;
  let total = 0;
  for (const r of Object.values(order.refundsById)) {
    if (r.status === 'processed' && r.amountPaise > 0) {
      total += r.amountPaise;
    }
  }
  return total;
}

/**
 * Atomically deduplicates (`x-razorpay-event-id`) and applies Razorpay webhook transitions
 * inside a single Firestore transaction covering `serverRazorpayWebhookEvents`,
 * `serverRazorpayOrders`, and the target OUTS11 record (`listings`/`transactions`/`adCampaigns`).
 * Fails closed cleanly (`503 DURABLE_LEDGER_UNAVAILABLE`) if durable storage cannot commit.
 */
export async function applyRazorpayWebhookEvent(params: {
  eventId: string;
  parsed: RazorpayWebhookPayload;
  allowLive: boolean;
}): Promise<WebhookApplyResult> {
  const eventId = params.eventId.trim();
  const safeEventDocId = toSafeWebhookEventDocId(eventId);
  const eventName = String(params.parsed.event || 'unknown').trim();
  const paymentEntity = params.parsed.payload?.payment?.entity;
  const refundEntity = params.parsed.payload?.refund?.entity;
  const eventCreatedAt =
    typeof params.parsed.created_at === 'number' && Number.isFinite(params.parsed.created_at)
      ? params.parsed.created_at
      : undefined;

  const avail = await ensureDurableLedgerAvailable();
  if (!avail.ok) {
    return {
      httpStatus: 503,
      status: 'rejected',
      duplicate: false,
      durableCommitted: false,
      eventId,
      event: eventName,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
      message:
        avail.message ||
        'Durable server payment ledger is unavailable; webhook was not marked processed.',
    };
  }

  // Reject live-mode events indicated by notes when OUTS11_ALLOW_LIVE_PAYMENTS=false
  const entityModeHint =
    paymentEntity?.notes?.environment || refundEntity?.notes?.environment || '';
  if (entityModeHint === 'razorpay_live' && !params.allowLive) {
    return {
      httpStatus: 403,
      status: 'rejected',
      duplicate: false,
      durableCommitted: false,
      eventId,
      event: eventName,
      orderId: paymentEntity?.order_id,
      error: 'LIVE_PAYMENTS_BLOCKED',
      message: 'Live Razorpay webhook rejected while OUTS11_ALLOW_LIVE_PAYMENTS=false.',
    };
  }

  if (!SUPPORTED_WEBHOOK_EVENTS.has(eventName)) {
    const unhandledTx = await runFirestoreServerTransaction<WebhookApplyResult>(async (tx) => {
      const eventPath = `${DURABLE_LEDGER_WEBHOOKS_COLLECTION}/${safeEventDocId}`;
      const existingEventSnap = await tx.get(eventPath);
      if (existingEventSnap.exists) {
        return {
          httpStatus: 200,
          status: 'already_processed',
          duplicate: true,
          durableCommitted: false,
          eventId,
          event: eventName,
          message: 'Webhook event already processed.',
        };
      }
      const eventDoc: ProcessedWebhookEventRecord = stripUndefinedDeep({
        eventId,
        event: eventName,
        receivedAt: new Date().toISOString(),
        createdAt: eventCreatedAt,
        outcome: 'ignored_unhandled_event',
      });
      tx.create(eventPath, eventDoc as unknown as Record<string, unknown>);
      return {
        httpStatus: 200,
        status: 'ignored',
        duplicate: false,
        durableCommitted: true,
        eventId,
        event: eventName,
        message: `Ignored unhandled Razorpay event "${eventName}".`,
      };
    });

    if (!unhandledTx.ok) {
      return {
        httpStatus: unhandledTx.status === 409 ? 409 : 503,
        status: 'rejected',
        duplicate: false,
        durableCommitted: false,
        eventId,
        event: eventName,
        error: unhandledTx.error,
        message: unhandledTx.message,
      };
    }
    return unhandledTx.result;
  }

  // Locate orderId for lookup inside transaction
  let candidateOrderId = paymentEntity?.order_id?.trim() || refundEntity?.notes?.outs11OrderId?.trim() || '';
  if (!candidateOrderId && refundEntity?.payment_id) {
    const byPay = await queryFirestoreCollectionAsServer({
      collectionId: DURABLE_LEDGER_ORDERS_COLLECTION,
      filters: [{ fieldPath: 'paymentId', value: refundEntity.payment_id }],
      limitCount: 3,
    });
    if (!byPay.ok) {
      return {
        httpStatus: 503,
        status: 'rejected',
        duplicate: false,
        durableCommitted: false,
        eventId,
        event: eventName,
        error: 'DURABLE_LEDGER_UNAVAILABLE',
        message: 'Could not query payment ledger for refund matching.',
      };
    }
    if (byPay.docs[0]) {
      candidateOrderId = byPay.docs[0].id;
    }
  }

  const txRes = await runFirestoreServerTransaction<WebhookApplyResult>(async (tx) => {
    const eventDocPath = `${DURABLE_LEDGER_WEBHOOKS_COLLECTION}/${safeEventDocId}`;
    const existingEventSnap = await tx.get(eventDocPath);

    if (existingEventSnap.exists && existingEventSnap.data) {
      const priorOrderId = existingEventSnap.data.orderId
        ? String(existingEventSnap.data.orderId)
        : undefined;
      let existingOrderState: RazorpayOrderState | undefined;
      let existingRefundedAmountPaise: number | undefined;
      if (priorOrderId) {
        const oSnap = await tx.get(`${DURABLE_LEDGER_ORDERS_COLLECTION}/${priorOrderId}`);
        const hydrated = hydrateTrackedOrder(priorOrderId, oSnap.data);
        if (hydrated) {
          existingOrderState = inferOrderState(hydrated);
          existingRefundedAmountPaise = hydrated.refundedAmountPaise;
        }
      }
      return {
        httpStatus: 200,
        status: 'already_processed',
        duplicate: true,
        durableCommitted: false,
        eventId,
        event: eventName,
        orderId: priorOrderId,
        orderState: existingOrderState,
        refundedAmountPaise: existingRefundedAmountPaise,
        message: 'Duplicate webhook delivery ignored safely (already processed).',
      };
    }

    const nowIso = new Date().toISOString();
    const stageProcessedEvent = (outcome: string, order?: TrackedRazorpayOrder) => {
      const record: ProcessedWebhookEventRecord = stripUndefinedDeep({
        eventId,
        event: eventName,
        orderId: order?.orderId || paymentEntity?.order_id || candidateOrderId || undefined,
        paymentId: paymentEntity?.id || refundEntity?.payment_id,
        refundId: refundEntity?.id,
        createdAt: eventCreatedAt,
        receivedAt: nowIso,
        outcome,
      });
      tx.create(eventDocPath, record as unknown as Record<string, unknown>);
    };

    const orderDocPath = candidateOrderId
      ? `${DURABLE_LEDGER_ORDERS_COLLECTION}/${candidateOrderId}`
      : '';
    const orderSnap = orderDocPath ? await tx.get(orderDocPath) : null;
    const tracked = orderSnap?.exists
      ? hydrateTrackedOrder(candidateOrderId, orderSnap.data)
      : null;

    if (!tracked) {
      stageProcessedEvent('ignored_untracked_order');
      return {
        httpStatus: 200,
        status: 'ignored',
        duplicate: false,
        durableCommitted: true,
        eventId,
        event: eventName,
        message: 'Webhook signature verified; no matching tracked OUTS11 order in ledger.',
      };
    }

    if (tracked.environment === 'razorpay_live' && !params.allowLive) {
      return {
        httpStatus: 403,
        status: 'rejected',
        duplicate: false,
        durableCommitted: false,
        eventId,
        event: eventName,
        orderId: tracked.orderId,
        error: 'LIVE_PAYMENTS_BLOCKED',
        message: 'Live Razorpay webhook rejected while OUTS11_ALLOW_LIVE_PAYMENTS=false.',
      };
    }

    const targetCollection = getCollectionForPurpose(tracked.purpose);
    const targetDocPath = `${targetCollection}/${tracked.recordId}`;
    const targetSnap = await tx.get(targetDocPath);
    if (!targetSnap.exists || !targetSnap.data) {
      return {
        httpStatus: 404,
        status: 'rejected',
        duplicate: false,
        durableCommitted: false,
        eventId,
        event: eventName,
        orderId: tracked.orderId,
        error: 'TARGET_RECORD_NOT_FOUND',
        message: 'Tracked target listing, transaction, or campaign does not exist.',
      };
    }

    const currentState = inferOrderState(tracked);

    // 3. Payment events: payment.captured, payment.authorized, payment.failed
    if (eventName.startsWith('payment.')) {
      if (!paymentEntity?.id || !paymentEntity?.order_id) {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          error: 'MISSING_PAYMENT_ENTITY',
          message: 'Webhook missing payment entity or order_id.',
        };
      }

      if (paymentEntity.order_id !== tracked.orderId) {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          error: 'ORDER_MISMATCH',
          message: 'Payment order_id does not match tracked order.',
        };
      }

      // Cross-check payment notes against trusted stored order if notes were provided
      if (
        (paymentEntity.notes?.outs11RecordId &&
          paymentEntity.notes.outs11RecordId !== tracked.recordId) ||
        (paymentEntity.notes?.purpose && paymentEntity.notes.purpose !== tracked.purpose) ||
        (paymentEntity.notes?.payerUid &&
          tracked.payerUid &&
          paymentEntity.notes.payerUid !== tracked.payerUid)
      ) {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          error: 'RECORD_MISMATCH',
          message: 'Payment notes metadata does not match the tracked OUTS11 order.',
        };
      }

      const currencyUpper = String(paymentEntity.currency || '').toUpperCase();
      if (currencyUpper && currencyUpper !== 'INR') {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          error: 'CURRENCY_MISMATCH',
          message: 'Only INR currency is supported.',
        };
      }

      if (eventName === 'payment.captured') {
        if (
          paymentEntity.amount === undefined ||
          Number(paymentEntity.amount) !== tracked.expectedAmountPaise
        ) {
          return {
            httpStatus: 400,
            status: 'rejected',
            duplicate: false,
            durableCommitted: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'AMOUNT_MISMATCH',
            message: 'Captured amount does not match server-calculated order total.',
          };
        }

        if (paymentEntity.status && paymentEntity.status !== 'captured') {
          const nextOrderState: RazorpayOrderState =
            paymentEntity.status === 'authorized' && !isPostPaidState(currentState)
              ? 'PENDING'
              : currentState;
          const updated = stripUndefinedDeep<TrackedRazorpayOrder>({
            ...tracked,
            orderState: nextOrderState,
            status: mapOrderStateToLegacyStatus(nextOrderState, tracked.status),
            paymentId: tracked.paymentId || paymentEntity.id,
            updatedAt: nowIso,
          });
          tx.set(orderDocPath, updated as unknown as Record<string, unknown>);
          stageProcessedEvent(`payment_status_${paymentEntity.status}`, updated);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            durableCommitted: true,
            eventId,
            event: eventName,
            orderId: updated.orderId,
            orderState: updated.orderState,
            message: 'Payment is authorized/pending capture; order stays PENDING.',
          };
        }

        // Delayed capture arriving after refund started/completed must NEVER downgrade refund state
        if (isRefundStartedOrComplete(currentState)) {
          const preserved = stripUndefinedDeep<TrackedRazorpayOrder>({
            ...tracked,
            paymentId: tracked.paymentId || paymentEntity.id,
            updatedAt: nowIso,
          });
          tx.set(orderDocPath, preserved as unknown as Record<string, unknown>);
          stageProcessedEvent('ignored_late_capture_after_refund', preserved);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            durableCommitted: true,
            eventId,
            event: eventName,
            orderId: preserved.orderId,
            orderState: preserved.orderState,
            message: 'Preserved existing refund state over delayed payment.captured event.',
          };
        }

        const updatedPaid = stripUndefinedDeep<TrackedRazorpayOrder>({
          ...tracked,
          orderState: 'PAID',
          status: 'paid',
          paymentId: paymentEntity.id,
          verifiedBy: tracked.verifiedBy || 'webhook',
          verifiedAt: tracked.verifiedAt || nowIso,
          lastErrorCode: undefined,
          lastErrorDescription: undefined,
          lastEventOccurredAt: Math.max(
            tracked.lastEventOccurredAt || 0,
            eventCreatedAt || 0
          ),
          updatedAt: nowIso,
        });

        const patchRes = buildTargetRecordPatchForPaidOrder({
          purpose: tracked.purpose,
          record: targetSnap.data,
          order: updatedPaid,
          paymentId: paymentEntity.id,
          nowIso,
        });

        if (!patchRes.ok) {
          return {
            httpStatus: patchRes.status,
            status: 'rejected',
            duplicate: false,
            durableCommitted: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: patchRes.error,
            message: patchRes.message,
          };
        }

        tx.set(orderDocPath, updatedPaid as unknown as Record<string, unknown>);
        if (!patchRes.skipWrite && patchRes.fields && patchRes.updateMaskFields) {
          tx.update(
            targetDocPath,
            patchRes.fields,
            patchRes.updateMaskFields,
            patchRes.serverTimestampFields,
            targetSnap.updateTime
          );
        }
        stageProcessedEvent('marked_paid', updatedPaid);

        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: updatedPaid.orderId,
          orderState: 'PAID',
          message: 'Payment capture verified, order marked PAID, and record synced atomically.',
        };
      }

      if (eventName === 'payment.authorized') {
        let updated = tracked;
        if (currentState === 'CREATED' || currentState === 'FAILED' || currentState === 'CANCELLED') {
          updated = stripUndefinedDeep<TrackedRazorpayOrder>({
            ...tracked,
            orderState: 'PENDING',
            status: 'pending',
            paymentId: paymentEntity.id,
            updatedAt: nowIso,
          });
          tx.set(orderDocPath, updated as unknown as Record<string, unknown>);
          stageProcessedEvent('marked_pending', updated);
        } else {
          stageProcessedEvent('ignored_out_of_order_authorized', updated);
        }
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: updated.orderId,
          orderState: updated.orderState,
          message: `Processed payment.authorized cleanly (orderState=${updated.orderState}).`,
        };
      }

      if (eventName === 'payment.failed') {
        if (isPostPaidState(currentState)) {
          stageProcessedEvent('ignored_late_failed_after_paid', tracked);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            durableCommitted: true,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            orderState: tracked.orderState,
            message: `Ignored stale payment.failed; order stays ${tracked.orderState}.`,
          };
        }

        const updatedFailed = stripUndefinedDeep<TrackedRazorpayOrder>({
          ...tracked,
          orderState: 'FAILED',
          status: 'failed',
          paymentId: tracked.paymentId || paymentEntity.id,
          lastErrorCode: paymentEntity.error_code,
          lastErrorDescription: paymentEntity.error_description || 'Payment failed.',
          lastEventOccurredAt: Math.max(
            tracked.lastEventOccurredAt || 0,
            eventCreatedAt || 0
          ),
          updatedAt: nowIso,
        });
        tx.set(orderDocPath, updatedFailed as unknown as Record<string, unknown>);
        stageProcessedEvent('marked_failed', updatedFailed);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: updatedFailed.orderId,
          orderState: 'FAILED',
          message: 'Payment failure recorded safely; no task was published.',
        };
      }
    }

    // 4. Refund events: refund.created, refund.processed, refund.failed
    if (eventName.startsWith('refund.')) {
      if (!refundEntity?.id || !refundEntity?.payment_id) {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          error: 'MISSING_REFUND_ENTITY',
          message: 'Webhook missing refund entity or payment_id.',
        };
      }

      if (tracked.paymentId && refundEntity.payment_id !== tracked.paymentId) {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          error: 'PAYMENT_MISMATCH',
          message: 'Refund payment_id does not match the tracked order payment.',
        };
      }

      const refCurrency = String(refundEntity.currency || '').toUpperCase();
      if (refCurrency && refCurrency !== 'INR') {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          durableCommitted: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          error: 'CURRENCY_MISMATCH',
          message: 'Only INR refunds are supported.',
        };
      }

      const refundId = refundEntity.id;
      const refundAmountPaise = Number(refundEntity.amount || 0);
      const nextOrder: TrackedRazorpayOrder = {
        ...tracked,
        refundsById: { ...(tracked.refundsById || {}) },
      };
      const existingRefund = nextOrder.refundsById![refundId];

      if (eventName === 'refund.created') {
        if (!existingRefund) {
          nextOrder.refundsById![refundId] = {
            refundId,
            amountPaise: refundAmountPaise,
            status: 'created',
            ...(eventCreatedAt !== undefined ? { createdAt: eventCreatedAt } : {}),
            updatedAt: nowIso,
          };
        }

        if (currentState === 'PAID' || currentState === 'REFUND_FAILED') {
          nextOrder.orderState = 'REFUND_PENDING';
          nextOrder.status = 'refund_processing';
          nextOrder.refundStatus = 'refund_processing';
          nextOrder.refundId = refundId;
          nextOrder.refundRequestedAt = nextOrder.refundRequestedAt || nowIso;
          const targetPatch = buildTargetRecordPatchForRefundState({
            purpose: nextOrder.purpose,
            record: targetSnap.data,
            order: nextOrder,
            nextOrderState: 'REFUND_PENDING',
            refundId,
            nowIso,
          });
          if (!targetPatch.skipWrite) {
            tx.update(
              targetDocPath,
              targetPatch.fields,
              targetPatch.updateMaskFields,
              targetPatch.serverTimestampFields,
              targetSnap.updateTime
            );
          }
          stageProcessedEvent('marked_refund_pending', nextOrder);
        } else {
          stageProcessedEvent('ignored_out_of_order_refund_created', nextOrder);
        }

        nextOrder.updatedAt = nowIso;
        tx.set(orderDocPath, stripUndefinedDeep(nextOrder) as unknown as Record<string, unknown>);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: nextOrder.orderId,
          orderState: nextOrder.orderState,
          refundedAmountPaise: nextOrder.refundedAmountPaise || 0,
          message: `Refund ${refundId} tracked (orderState=${nextOrder.orderState}).`,
        };
      }

      if (eventName === 'refund.processed') {
        if (!Number.isFinite(refundAmountPaise) || refundAmountPaise <= 0) {
          return {
            httpStatus: 400,
            status: 'rejected',
            duplicate: false,
            durableCommitted: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'INVALID_REFUND_AMOUNT',
            message: 'Refund amount must be positive.',
          };
        }

        if (
          currentState === 'CREATED' ||
          currentState === 'PENDING' ||
          currentState === 'FAILED' ||
          currentState === 'CANCELLED'
        ) {
          return {
            httpStatus: 409,
            status: 'rejected',
            duplicate: false,
            durableCommitted: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'REFUND_FOR_UNPAID_ORDER',
            message: 'Cannot process refund for an unpaid order.',
          };
        }

        nextOrder.refundsById![refundId] = {
          refundId,
          amountPaise: refundAmountPaise,
          status: 'processed',
          ...(existingRefund?.reason || nextOrder.refundReason
            ? { reason: existingRefund?.reason || nextOrder.refundReason }
            : {}),
          ...(eventCreatedAt || existingRefund?.createdAt
            ? { createdAt: eventCreatedAt || existingRefund?.createdAt }
            : {}),
          updatedAt: nowIso,
        };

        const cumulativeRefunded = recomputeRefundedPaise(nextOrder);
        if (cumulativeRefunded > nextOrder.expectedAmountPaise) {
          return {
            httpStatus: 400,
            status: 'rejected',
            duplicate: false,
            durableCommitted: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'REFUND_AMOUNT_EXCEEDS_ORDER',
            message: 'Cumulative refund amount cannot exceed the original paid amount.',
          };
        }

        const isFullRefund = cumulativeRefunded >= nextOrder.expectedAmountPaise;
        nextOrder.refundId = refundId;
        nextOrder.refundAmountPaise = cumulativeRefunded;
        nextOrder.refundedAmountPaise = cumulativeRefunded;
        nextOrder.orderState = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        nextOrder.status = isFullRefund ? 'refunded' : 'partially_refunded';
        nextOrder.refundStatus = isFullRefund ? 'refunded' : 'partially_refunded';
        nextOrder.updatedAt = nowIso;

        const targetPatch = buildTargetRecordPatchForRefundState({
          purpose: nextOrder.purpose,
          record: targetSnap.data,
          order: nextOrder,
          nextOrderState: nextOrder.orderState,
          refundId,
          nowIso,
        });
        if (!targetPatch.skipWrite) {
          tx.update(
            targetDocPath,
            targetPatch.fields,
            targetPatch.updateMaskFields,
            targetPatch.serverTimestampFields,
            targetSnap.updateTime
          );
        }
        tx.set(orderDocPath, stripUndefinedDeep(nextOrder) as unknown as Record<string, unknown>);
        stageProcessedEvent(
          isFullRefund ? 'marked_refunded' : 'marked_partially_refunded',
          nextOrder
        );

        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: nextOrder.orderId,
          orderState: nextOrder.orderState,
          refundedAmountPaise: cumulativeRefunded,
          message: isFullRefund
            ? `Full refund completed (${refundId}).`
            : `Partial refund completed (${cumulativeRefunded}/${nextOrder.expectedAmountPaise} paise).`,
        };
      }

      if (eventName === 'refund.failed') {
        if (existingRefund?.status !== 'processed') {
          nextOrder.refundsById![refundId] = {
            refundId,
            amountPaise: refundAmountPaise,
            status: 'failed',
            ...(eventCreatedAt || existingRefund?.createdAt
              ? { createdAt: eventCreatedAt || existingRefund?.createdAt }
              : {}),
            updatedAt: nowIso,
          };
        }

        const cumulativeRefunded = recomputeRefundedPaise(nextOrder);
        if (
          currentState === 'REFUNDED' ||
          currentState === 'PARTIALLY_REFUNDED' ||
          cumulativeRefunded > 0
        ) {
          nextOrder.updatedAt = nowIso;
          tx.set(orderDocPath, stripUndefinedDeep(nextOrder) as unknown as Record<string, unknown>);
          stageProcessedEvent('ignored_refund_failed_with_existing_refund', nextOrder);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            durableCommitted: true,
            eventId,
            event: eventName,
            orderId: nextOrder.orderId,
            orderState: nextOrder.orderState,
            refundedAmountPaise: cumulativeRefunded,
            message: `Preserved existing refund state ${nextOrder.orderState}.`,
          };
        }

        nextOrder.orderState = 'REFUND_FAILED';
        nextOrder.status = 'refund_failed';
        nextOrder.refundStatus = 'refund_failed';
        nextOrder.refundId = refundId;
        nextOrder.updatedAt = nowIso;
        tx.set(orderDocPath, stripUndefinedDeep(nextOrder) as unknown as Record<string, unknown>);
        stageProcessedEvent('marked_refund_failed', nextOrder);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          durableCommitted: true,
          eventId,
          event: eventName,
          orderId: nextOrder.orderId,
          orderState: 'REFUND_FAILED',
          refundedAmountPaise: 0,
          message: `Refund ${refundId} failed.`,
        };
      }
    }

    stageProcessedEvent('ignored_unhandled', tracked);
    return {
      httpStatus: 200,
      status: 'ignored',
      duplicate: false,
      durableCommitted: true,
      eventId,
      event: eventName,
      orderId: tracked.orderId,
      orderState: tracked.orderState,
      message: 'Event acknowledged.',
    };
  });

  if (!txRes.ok) {
    return {
      httpStatus: txRes.status === 409 ? 409 : 503,
      status: 'rejected',
      duplicate: false,
      durableCommitted: false,
      eventId,
      event: eventName,
      error: txRes.error,
      message: txRes.message,
    };
  }

  return txRes.result;
}

export interface RazorpayRefundResult {
  ok: boolean;
  alreadyRefunded: boolean;
  committedOnServer: boolean;
  refundId: string;
  orderState: RazorpayOrderState;
  refundStatus: 'refunded' | 'partially_refunded' | 'refund_processing' | 'refund_failed';
  refundAmountPaise: number;
  totalRefundedPaise: number;
  message: string;
  httpStatus?: number;
  error?: string;
}

export async function processRazorpayRefund(params: {
  purpose: RazorpayPurpose;
  recordId: string;
  paymentId?: string;
  orderId?: string;
  amountPaise?: number;
  reason: string;
  actorUid: string;
  actorName?: string;
}): Promise<RazorpayRefundResult> {
  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: '',
      orderState: 'REFUND_FAILED',
      refundStatus: 'refund_failed',
      refundAmountPaise: params.amountPaise || 0,
      totalRefundedPaise: 0,
      message: auth.message,
      httpStatus: auth.status,
      error: auth.error,
    };
  }

  const avail = await ensureDurableLedgerAvailable();
  if (!avail.ok) {
    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: '',
      orderState: 'REFUND_FAILED',
      refundStatus: 'refund_failed',
      refundAmountPaise: params.amountPaise || 0,
      totalRefundedPaise: 0,
      message: avail.message || 'Durable server ledger is unavailable.',
      httpStatus: 503,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
    };
  }

  const [matchingRes, byIdRes] = await Promise.all([
    findTrackedRazorpayOrdersForRecord(params.purpose, params.recordId),
    params.orderId ? getTrackedRazorpayOrder(params.orderId) : Promise.resolve(null),
  ]);

  if (!matchingRes.ok || (byIdRes && !byIdRes.ok)) {
    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: '',
      orderState: 'REFUND_FAILED',
      refundStatus: 'refund_failed',
      refundAmountPaise: params.amountPaise || 0,
      totalRefundedPaise: 0,
      message: 'Could not query durable payment ledger.',
      httpStatus: 503,
      error: 'DURABLE_LEDGER_UNAVAILABLE',
    };
  }

  const paidOrder =
    byIdRes?.order ||
    matchingRes.orders.find((o) => isPostPaidState(inferOrderState(o))) ||
    null;

  if (paidOrder) {
    const s = inferOrderState(paidOrder);
    if (s === 'REFUNDED' || s === 'REFUND_PENDING') {
      return {
        ok: false,
        alreadyRefunded: true,
        committedOnServer: false,
        refundId: paidOrder.refundId || '',
        orderState: s,
        refundStatus: s === 'REFUNDED' ? 'refunded' : 'refund_processing',
        refundAmountPaise: paidOrder.refundAmountPaise || params.amountPaise || 0,
        totalRefundedPaise: paidOrder.refundedAmountPaise || paidOrder.expectedAmountPaise,
        message: 'A Razorpay refund has already been processed or initiated for this payment.',
        httpStatus: 409,
        error: 'DUPLICATE_REFUND_BLOCKED',
      };
    }
  }

  let resolvedPaymentId = (params.paymentId || paidOrder?.paymentId || '').trim();
  const resolvedOrderId = (params.orderId || paidOrder?.orderId || '').trim();

  if (!resolvedPaymentId && resolvedOrderId) {
    const orderPayments = await razorpayApiRequest<{
      items?: Array<{ id?: string; status?: string; amount?: number }>;
    }>({
      keyId: auth.keyId,
      keySecret: auth.keySecret,
      path: `/orders/${encodeURIComponent(resolvedOrderId)}/payments`,
      method: 'GET',
    });
    if (orderPayments.ok && Array.isArray(orderPayments.data.items)) {
      const captured = orderPayments.data.items.find(
        (p) => p.id && (p.status === 'captured' || p.status === 'authorized')
      );
      if (captured?.id) resolvedPaymentId = captured.id;
    }
  }

  if (!resolvedPaymentId || !/^pay_[A-Za-z0-9]+$/.test(resolvedPaymentId)) {
    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: '',
      orderState: 'REFUND_FAILED',
      refundStatus: 'refund_failed',
      refundAmountPaise: params.amountPaise || 0,
      totalRefundedPaise: 0,
      message: 'Valid Razorpay payment ID not found for refund.',
      httpStatus: 400,
      error: 'MISSING_PAYMENT_ID',
    };
  }

  const alreadyRefundedPaise = paidOrder?.refundedAmountPaise || 0;
  const maxOrderPaise =
    paidOrder?.expectedAmountPaise || Math.max(100, Math.round(params.amountPaise || 0));
  const remainingPaise = Math.max(0, maxOrderPaise - alreadyRefundedPaise);
  const requestedPaise =
    params.amountPaise && Number.isFinite(params.amountPaise) && params.amountPaise > 0
      ? Math.round(params.amountPaise)
      : remainingPaise;

  if (remainingPaise <= 0 || requestedPaise > remainingPaise || requestedPaise < 100) {
    return {
      ok: false,
      alreadyRefunded: remainingPaise <= 0,
      committedOnServer: false,
      refundId: paidOrder?.refundId || '',
      orderState: remainingPaise <= 0 ? 'REFUNDED' : 'REFUND_FAILED',
      refundStatus: remainingPaise <= 0 ? 'refunded' : 'refund_failed',
      refundAmountPaise: requestedPaise,
      totalRefundedPaise: alreadyRefundedPaise,
      message:
        remainingPaise <= 0
          ? 'The full order amount has already been refunded.'
          : 'Invalid refund amount requested (must be between ₹1 and the remaining paid balance).',
      httpStatus: remainingPaise <= 0 ? 409 : 400,
      error: remainingPaise <= 0 ? 'DUPLICATE_REFUND_BLOCKED' : 'INVALID_REFUND_AMOUNT',
    };
  }

  const rzpRes = await razorpayApiRequest<{
    id?: string;
    status?: string;
    amount?: number;
  }>({
    keyId: auth.keyId,
    keySecret: auth.keySecret,
    path: `/payments/${encodeURIComponent(resolvedPaymentId)}/refund`,
    method: 'POST',
    body: {
      amount: requestedPaise,
      speed: 'normal',
      notes: {
        outs11RecordId: params.recordId,
        outs11OrderId: resolvedOrderId,
        purpose: params.purpose,
        reason: params.reason.slice(0, 200),
        initiatedBy: params.actorUid,
      },
    },
  });

  if (!rzpRes.ok || !rzpRes.data.id) {
    const desc = rzpRes.data.error?.description || 'Razorpay refund request failed.';
    if (/already.*refund/i.test(desc)) {
      return {
        ok: false,
        alreadyRefunded: true,
        committedOnServer: false,
        refundId: paidOrder?.refundId || '',
        orderState: 'REFUNDED',
        refundStatus: 'refunded',
        refundAmountPaise: requestedPaise,
        totalRefundedPaise: maxOrderPaise,
        message: 'This Razorpay payment was already refunded.',
        httpStatus: 409,
        error: 'DUPLICATE_REFUND_BLOCKED',
      };
    }

    if (paidOrder && alreadyRefundedPaise === 0) {
      await upsertTrackedRazorpayOrder({
        ...paidOrder,
        paymentId: resolvedPaymentId,
        orderState: 'REFUND_FAILED',
        status: 'refund_failed',
        refundStatus: 'refund_failed',
        lastErrorDescription: desc.slice(0, 240),
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: '',
      orderState: 'REFUND_FAILED',
      refundStatus: 'refund_failed',
      refundAmountPaise: requestedPaise,
      totalRefundedPaise: alreadyRefundedPaise,
      message: desc,
      httpStatus: 502,
      error: 'REFUND_FAILED',
    };
  }

  const rawStatus = String(rzpRes.data.status || 'processed').toLowerCase();
  const actualRefundPaise = Number(rzpRes.data.amount || requestedPaise);
  const nowIso = new Date().toISOString();

  let nextOrderState: RazorpayOrderState;
  let nextRefundStatus: 'refunded' | 'partially_refunded' | 'refund_processing';
  let cumulativeRefunded = alreadyRefundedPaise;

  if (rawStatus === 'processed') {
    cumulativeRefunded = Math.min(maxOrderPaise, alreadyRefundedPaise + actualRefundPaise);
    if (cumulativeRefunded >= maxOrderPaise) {
      nextOrderState = 'REFUNDED';
      nextRefundStatus = 'refunded';
    } else {
      nextOrderState = 'PARTIALLY_REFUNDED';
      nextRefundStatus = 'partially_refunded';
    }
  } else {
    nextOrderState = 'REFUND_PENDING';
    nextRefundStatus = 'refund_processing';
  }

  const targetCollection = getCollectionForPurpose(params.purpose);
  const targetDocPath = `${targetCollection}/${params.recordId}`;
  const commitTx = await runFirestoreServerTransaction(async (tx) => {
    const targetSnap = await tx.get(targetDocPath);
    const orderKey = resolvedOrderId || `refund_${rzpRes.data.id}`;
    const orderDocPath = `${DURABLE_LEDGER_ORDERS_COLLECTION}/${orderKey}`;
    const orderSnap = paidOrder ? await tx.get(orderDocPath) : null;
    const baseOrder: TrackedRazorpayOrder =
      (orderSnap?.exists ? hydrateTrackedOrder(orderKey, orderSnap.data) : null) ||
      paidOrder || {
        orderId: orderKey,
        purpose: params.purpose,
        recordId: params.recordId,
        payerUid: params.actorUid,
        expectedAmountPaise: maxOrderPaise,
        currency: 'INR',
        environment: auth.mode,
        orderState: nextOrderState,
        status: mapOrderStateToLegacyStatus(nextOrderState),
        paymentId: resolvedPaymentId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

    const refundsById = { ...(baseOrder.refundsById || {}) };
    refundsById[rzpRes.data.id!] = {
      refundId: rzpRes.data.id!,
      amountPaise: actualRefundPaise,
      status: rawStatus === 'processed' ? 'processed' : 'created',
      reason: params.reason.slice(0, 250),
      updatedAt: nowIso,
    };

    const nextOrder = stripUndefinedDeep<TrackedRazorpayOrder>({
      ...baseOrder,
      paymentId: resolvedPaymentId,
      orderState: nextOrderState,
      status: mapOrderStateToLegacyStatus(nextOrderState, baseOrder.status),
      refundStatus: nextRefundStatus,
      refundId: rzpRes.data.id,
      refundAmountPaise: cumulativeRefunded,
      refundedAmountPaise: cumulativeRefunded,
      refundReason: params.reason.slice(0, 250),
      refundRequestedAt: baseOrder.refundRequestedAt || nowIso,
      refundsById,
      updatedAt: nowIso,
    });

    if (orderSnap?.exists) {
      tx.set(orderDocPath, nextOrder as unknown as Record<string, unknown>);
    } else {
      tx.create(orderDocPath, nextOrder as unknown as Record<string, unknown>);
    }

    if (targetSnap.exists && targetSnap.data) {
      const targetPatch = buildTargetRecordPatchForRefundState({
        purpose: params.purpose,
        record: targetSnap.data,
        order: nextOrder,
        nextOrderState,
        actorUid: params.actorUid,
        actorName: params.actorName,
        reason: params.reason,
        refundId: rzpRes.data.id,
        nowIso,
      });
      if (!targetPatch.skipWrite) {
        tx.update(
          targetDocPath,
          targetPatch.fields,
          targetPatch.updateMaskFields,
          targetPatch.serverTimestampFields,
          targetSnap.updateTime
        );
      }
    }
    return true;
  });

  if (!commitTx.ok) {
    return {
      ok: false,
      alreadyRefunded: false,
      committedOnServer: false,
      refundId: rzpRes.data.id,
      orderState: nextOrderState,
      refundStatus: nextRefundStatus,
      refundAmountPaise: actualRefundPaise,
      totalRefundedPaise: cumulativeRefunded,
      httpStatus: commitTx.status,
      error: commitTx.error,
      message:
        'Razorpay issued the refund, but persisting the refund state to Firestore failed cleanly.',
    };
  }

  const modeLabel = auth.isTestMode ? 'Razorpay Test Mode' : 'Razorpay';
  return {
    ok: true,
    alreadyRefunded: false,
    committedOnServer: true,
    refundId: rzpRes.data.id,
    orderState: nextOrderState,
    refundStatus: nextRefundStatus,
    refundAmountPaise: actualRefundPaise,
    totalRefundedPaise: cumulativeRefunded,
    message:
      nextOrderState === 'REFUNDED'
        ? `Full ₹0-fee refund completed via ${modeLabel}.`
        : nextOrderState === 'PARTIALLY_REFUNDED'
          ? `Partial refund completed via ${modeLabel}.`
          : `Refund initiated via ${modeLabel} (processing).`,
  };
}
