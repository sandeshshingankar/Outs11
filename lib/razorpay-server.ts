import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { calculateCommissionQuote, PricingModule } from '@/lib/commission';
import {
  cleanEnvSecret,
  getPaymentGatewayConfig,
  getRazorpayCredentials,
} from '@/lib/payment-config';

export type RazorpayPurpose = 'listing' | 'transaction' | 'ad';
export type RazorpayEnvironment = 'razorpay_test' | 'razorpay_live';

/**
 * Canonical 8-state order payment & refund lifecycle required across OUTS11.
 */
export type RazorpayOrderState =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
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
  verifiedBy?: 'checkout_verify' | 'webhook';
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

interface RazorpayLedgerData {
  ordersById: Record<string, TrackedRazorpayOrder>;
  processedWebhookIds: string[];
  processedWebhookEvents: Record<string, ProcessedWebhookEventRecord>;
}

declare global {
  var __outs11RazorpayLedgerCache: RazorpayLedgerData | undefined;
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

function getLedgerFilePath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, 'razorpay-ledger.json');
}

function normalizeLedger(raw: Partial<RazorpayLedgerData> | null | undefined): RazorpayLedgerData {
  const ordersById: Record<string, TrackedRazorpayOrder> = {};
  if (raw?.ordersById && typeof raw.ordersById === 'object') {
    for (const [id, order] of Object.entries(raw.ordersById)) {
      if (!order || typeof order !== 'object') continue;
      const orderState = inferOrderState(order);
      ordersById[id] = {
        ...order,
        orderState,
        status: mapOrderStateToLegacyStatus(orderState, order.status),
      };
    }
  }

  const processedWebhookEvents: Record<string, ProcessedWebhookEventRecord> = {};
  if (raw?.processedWebhookEvents && typeof raw.processedWebhookEvents === 'object') {
    const entries = Object.entries(raw.processedWebhookEvents).slice(-5000);
    for (const [k, v] of entries) {
      if (v && typeof v === 'object') {
        processedWebhookEvents[k] = v;
      }
    }
  }

  const processedWebhookIds = Array.isArray(raw?.processedWebhookIds)
    ? raw.processedWebhookIds.slice(-5000)
    : Object.keys(processedWebhookEvents).slice(-5000);

  return {
    ordersById,
    processedWebhookIds,
    processedWebhookEvents,
  };
}

function readFreshLedgerFromDisk(): RazorpayLedgerData {
  try {
    const filePath = getLedgerFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<RazorpayLedgerData>;
      const normalized = normalizeLedger(parsed);
      globalThis.__outs11RazorpayLedgerCache = normalized;
      return normalized;
    }
  } catch {
    if (globalThis.__outs11RazorpayLedgerCache) {
      return normalizeLedger(globalThis.__outs11RazorpayLedgerCache);
    }
  }

  const fresh: RazorpayLedgerData = {
    ordersById: {},
    processedWebhookIds: [],
    processedWebhookEvents: {},
  };
  globalThis.__outs11RazorpayLedgerCache = fresh;
  return fresh;
}

function writeLedgerAtomically(data: RazorpayLedgerData): void {
  const normalized = normalizeLedger(data);
  globalThis.__outs11RazorpayLedgerCache = normalized;
  const filePath = getLedgerFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(normalized, null, 2), {
    mode: 0o600,
    encoding: 'utf8',
  });
  fs.renameSync(tmpPath, filePath);
}

/**
 * Serializes ledger reads & writes across workers/requests using an atomic exclusive lockfile.
 * Prevents lost updates on concurrent or duplicate Razorpay webhooks.
 */
export async function withLedgerLock<T>(
  fn: (ledger: RazorpayLedgerData) => T | Promise<T>,
  mutate = true
): Promise<T> {
  const filePath = getLedgerFilePath();
  const lockPath = `${filePath}.lock`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const deadline = Date.now() + 4000;
  let lockFd: number | null = null;

  while (lockFd === null) {
    try {
      lockFd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeSync(lockFd, `${process.pid}:${Date.now()}`);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') {
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > 10000) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {
          // Lock disappeared; retry immediately
        }
        if (Date.now() >= deadline) {
          throw new Error('Could not acquire payment ledger lock in time.');
        }
        await new Promise((r) => setTimeout(r, 8 + Math.floor(Math.random() * 12)));
        continue;
      }
      throw err;
    }
  }

  try {
    const ledger = readFreshLedgerFromDisk();
    const result = await fn(ledger);
    if (mutate) {
      writeLedgerAtomically(ledger);
    }
    return result;
  } finally {
    try {
      if (lockFd !== null) fs.closeSync(lockFd);
    } catch {
      // ignore close error
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore unlink error
    }
  }
}

export function getTrackedRazorpayOrder(orderId: string): TrackedRazorpayOrder | null {
  const ledger = readFreshLedgerFromDisk();
  return ledger.ordersById[orderId] || null;
}

export function findTrackedRazorpayOrdersForRecord(
  purpose: RazorpayPurpose,
  recordId: string
): TrackedRazorpayOrder[] {
  const ledger = readFreshLedgerFromDisk();
  return Object.values(ledger.ordersById)
    .filter((o) => o.purpose === purpose && o.recordId === recordId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getProcessedWebhookEventRecord(
  eventId: string
): ProcessedWebhookEventRecord | null {
  const ledger = readFreshLedgerFromDisk();
  return ledger.processedWebhookEvents[eventId] || null;
}

export async function upsertTrackedRazorpayOrder(
  order: TrackedRazorpayOrder
): Promise<TrackedRazorpayOrder> {
  return withLedgerLock((ledger) => {
    const orderState = inferOrderState(order);
    const normalized: TrackedRazorpayOrder = {
      ...order,
      orderState,
      status: mapOrderStateToLegacyStatus(orderState, order.status),
    };
    ledger.ordersById[order.orderId] = normalized;
    return normalized;
  }, true);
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
    if (!Number.isFinite(days) || days < 1 || days > 60) {
      return { ok: false, message: 'Ad campaign duration is invalid.' };
    }
    const quote = calculateCommissionQuote({ module: 'Ads', days });
    const storedTotal = Number(record.totalPaise || 0);
    if (storedTotal > 0 && storedTotal !== quote.customerTotalPaise) {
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

  const category = String(record.category || 'Tasks') as PricingModule;
  const baseAmountPaise = Number(record.baseAmountPaise || 0);
  if (!Number.isFinite(baseAmountPaise) || baseAmountPaise < 100) {
    return { ok: false, message: 'Paid amount must be at least ₹1.' };
  }
  const quote = calculateCommissionQuote({ module: category, baseAmountPaise });
  const storedTotal = Number(record.customerTotalPaise || 0);
  if (storedTotal > 0 && storedTotal !== quote.customerTotalPaise) {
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
 * with full protection against duplicate, delayed, and out-of-order deliveries.
 */
export async function applyRazorpayWebhookEvent(params: {
  eventId: string;
  parsed: RazorpayWebhookPayload;
  allowLive: boolean;
}): Promise<WebhookApplyResult> {
  const eventId = params.eventId.trim();
  const eventName = String(params.parsed.event || 'unknown').trim();
  const paymentEntity = params.parsed.payload?.payment?.entity;
  const refundEntity = params.parsed.payload?.refund?.entity;
  const eventCreatedAt =
    typeof params.parsed.created_at === 'number' && Number.isFinite(params.parsed.created_at)
      ? params.parsed.created_at
      : undefined;

  if (!SUPPORTED_WEBHOOK_EVENTS.has(eventName)) {
    return withLedgerLock((ledger) => {
      if (ledger.processedWebhookEvents[eventId]) {
        return {
          httpStatus: 200,
          status: 'already_processed',
          duplicate: true,
          eventId,
          event: eventName,
          message: 'Webhook event already processed.',
        };
      }
      ledger.processedWebhookEvents[eventId] = {
        eventId,
        event: eventName,
        receivedAt: new Date().toISOString(),
        createdAt: eventCreatedAt,
        outcome: 'ignored_unhandled_event',
      };
      ledger.processedWebhookIds = [...ledger.processedWebhookIds.slice(-4999), eventId];
      return {
        httpStatus: 200,
        status: 'ignored',
        duplicate: false,
        eventId,
        event: eventName,
        message: `Ignored unhandled Razorpay event "${eventName}".`,
      };
    }, true);
  }

  return withLedgerLock((ledger) => {
    // 1. Persistent x-razorpay-event-id deduplication check inside atomic lock
    const prior = ledger.processedWebhookEvents[eventId];
    if (prior) {
      const existingOrder = prior.orderId ? ledger.ordersById[prior.orderId] : undefined;
      return {
        httpStatus: 200,
        status: 'already_processed',
        duplicate: true,
        eventId,
        event: eventName,
        orderId: prior.orderId,
        orderState: existingOrder?.orderState,
        refundedAmountPaise: existingOrder?.refundedAmountPaise,
        message: 'Duplicate webhook delivery ignored safely (already processed).',
      };
    }

    const nowIso = new Date().toISOString();

    const recordProcessed = (
      outcome: string,
      order?: TrackedRazorpayOrder
    ) => {
      ledger.processedWebhookEvents[eventId] = {
        eventId,
        event: eventName,
        orderId: order?.orderId || paymentEntity?.order_id,
        paymentId: paymentEntity?.id || refundEntity?.payment_id,
        refundId: refundEntity?.id,
        createdAt: eventCreatedAt,
        receivedAt: nowIso,
        outcome,
      };
      ledger.processedWebhookIds = [...ledger.processedWebhookIds.slice(-4999), eventId];
    };

    // 2. Locate target tracked order (by order_id, or for refund.* by payment_id / notes)
    let tracked: TrackedRazorpayOrder | undefined;
    if (paymentEntity?.order_id) {
      tracked = ledger.ordersById[paymentEntity.order_id];
    }
    if (!tracked && refundEntity?.payment_id) {
      tracked = Object.values(ledger.ordersById).find(
        (o) => o.paymentId === refundEntity.payment_id
      );
    }
    if (!tracked && refundEntity?.notes?.outs11OrderId) {
      tracked = ledger.ordersById[refundEntity.notes.outs11OrderId];
    }

    if (!tracked) {
      recordProcessed('ignored_untracked_order');
      return {
        httpStatus: 200,
        status: 'ignored',
        duplicate: false,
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
        eventId,
        event: eventName,
        orderId: tracked.orderId,
        error: 'LIVE_PAYMENTS_BLOCKED',
        message: 'Live Razorpay webhook rejected while OUTS11_ALLOW_LIVE_PAYMENTS=false.',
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
          eventId,
          event: eventName,
          error: 'ORDER_MISMATCH',
          message: 'Payment order_id does not match tracked order.',
        };
      }

      const currencyUpper = String(paymentEntity.currency || '').toUpperCase();
      if (currencyUpper && currencyUpper !== 'INR') {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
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
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'AMOUNT_MISMATCH',
            message: 'Captured amount does not match server-calculated order total.',
          };
        }

        if (paymentEntity.status && paymentEntity.status !== 'captured') {
          const nextOrderState: RazorpayOrderState =
            paymentEntity.status === 'authorized' ? 'PENDING' : currentState;
          tracked.orderState = nextOrderState;
          tracked.status = mapOrderStateToLegacyStatus(nextOrderState, tracked.status);
          tracked.paymentId = paymentEntity.id;
          tracked.updatedAt = nowIso;
          ledger.ordersById[tracked.orderId] = tracked;
          recordProcessed(`payment_status_${paymentEntity.status}`, tracked);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            orderState: tracked.orderState,
            message: 'Payment is authorized/pending capture; order stays PENDING.',
          };
        }

        // Delayed capture arriving after refund started/completed must NEVER downgrade refund state
        if (
          currentState === 'REFUND_PENDING' ||
          currentState === 'PARTIALLY_REFUNDED' ||
          currentState === 'REFUNDED'
        ) {
          if (!tracked.paymentId) tracked.paymentId = paymentEntity.id;
          tracked.updatedAt = nowIso;
          ledger.ordersById[tracked.orderId] = tracked;
          recordProcessed('ignored_late_capture_after_refund', tracked);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            orderState: tracked.orderState,
            message: 'Preserved existing refund state over delayed payment.captured event.',
          };
        }

        tracked.orderState = 'PAID';
        tracked.status = 'paid';
        tracked.paymentId = paymentEntity.id;
        tracked.verifiedBy = tracked.verifiedBy || 'webhook';
        tracked.verifiedAt = tracked.verifiedAt || nowIso;
        tracked.lastErrorCode = undefined;
        tracked.lastErrorDescription = undefined;
        tracked.lastEventOccurredAt = Math.max(
          tracked.lastEventOccurredAt || 0,
          eventCreatedAt || 0
        );
        tracked.updatedAt = nowIso;
        ledger.ordersById[tracked.orderId] = tracked;
        recordProcessed('marked_paid', tracked);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          orderState: 'PAID',
          message: 'Payment capture verified and order marked PAID.',
        };
      }

      if (eventName === 'payment.authorized') {
        if (currentState === 'CREATED' || currentState === 'FAILED') {
          tracked.orderState = 'PENDING';
          tracked.status = 'pending';
          tracked.paymentId = paymentEntity.id;
          tracked.updatedAt = nowIso;
          ledger.ordersById[tracked.orderId] = tracked;
          recordProcessed('marked_pending', tracked);
        } else {
          recordProcessed('ignored_out_of_order_authorized', tracked);
        }
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          orderState: tracked.orderState,
          message: `Processed payment.authorized cleanly (orderState=${tracked.orderState}).`,
        };
      }

      if (eventName === 'payment.failed') {
        // Delayed payment.failed from an earlier retry MUST NOT overwrite a PAID or REFUND* order
        if (
          currentState === 'PAID' ||
          currentState === 'REFUND_PENDING' ||
          currentState === 'PARTIALLY_REFUNDED' ||
          currentState === 'REFUNDED' ||
          currentState === 'REFUND_FAILED'
        ) {
          recordProcessed('ignored_late_failed_after_paid', tracked);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            orderState: tracked.orderState,
            message: `Ignored stale payment.failed; order stays ${tracked.orderState}.`,
          };
        }

        tracked.orderState = 'FAILED';
        tracked.status = 'failed';
        tracked.paymentId = tracked.paymentId || paymentEntity.id;
        tracked.lastErrorCode = paymentEntity.error_code;
        tracked.lastErrorDescription = paymentEntity.error_description || 'Payment failed.';
        tracked.lastEventOccurredAt = Math.max(
          tracked.lastEventOccurredAt || 0,
          eventCreatedAt || 0
        );
        tracked.updatedAt = nowIso;
        ledger.ordersById[tracked.orderId] = tracked;
        recordProcessed('marked_failed', tracked);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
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
          eventId,
          event: eventName,
          error: 'MISSING_REFUND_ENTITY',
          message: 'Webhook missing refund entity or payment_id.',
        };
      }

      const refCurrency = String(refundEntity.currency || '').toUpperCase();
      if (refCurrency && refCurrency !== 'INR') {
        return {
          httpStatus: 400,
          status: 'rejected',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          error: 'CURRENCY_MISMATCH',
          message: 'Only INR refunds are supported.',
        };
      }

      const refundId = refundEntity.id;
      const refundAmountPaise = Number(refundEntity.amount || 0);
      tracked.refundsById = tracked.refundsById || {};
      const existingRefund = tracked.refundsById[refundId];

      if (eventName === 'refund.created') {
        // Guard out-of-order: if refund.processed already arrived for this refundId, keep 'processed'
        if (!existingRefund) {
          tracked.refundsById[refundId] = {
            refundId,
            amountPaise: refundAmountPaise,
            status: 'created',
            createdAt: eventCreatedAt,
            updatedAt: nowIso,
          };
        }

        if (currentState === 'PAID' || currentState === 'REFUND_FAILED') {
          tracked.orderState = 'REFUND_PENDING';
          tracked.status = 'refund_processing';
          tracked.refundStatus = 'refund_processing';
          tracked.refundId = refundId;
          tracked.refundRequestedAt = tracked.refundRequestedAt || nowIso;
          recordProcessed('marked_refund_pending', tracked);
        } else {
          // Already PARTIALLY_REFUNDED or REFUNDED — preserve terminal/newer state
          recordProcessed('ignored_out_of_order_refund_created', tracked);
        }

        tracked.updatedAt = nowIso;
        ledger.ordersById[tracked.orderId] = tracked;
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          orderState: tracked.orderState,
          refundedAmountPaise: tracked.refundedAmountPaise || 0,
          message: `Refund ${refundId} tracked (orderState=${tracked.orderState}).`,
        };
      }

      if (eventName === 'refund.processed') {
        if (!Number.isFinite(refundAmountPaise) || refundAmountPaise <= 0) {
          return {
            httpStatus: 400,
            status: 'rejected',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'INVALID_REFUND_AMOUNT',
            message: 'Refund amount must be positive.',
          };
        }

        if (currentState === 'CREATED' || currentState === 'PENDING' || currentState === 'FAILED') {
          return {
            httpStatus: 409,
            status: 'rejected',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'REFUND_FOR_UNPAID_ORDER',
            message: 'Cannot process refund for an unpaid order.',
          };
        }

        tracked.refundsById[refundId] = {
          refundId,
          amountPaise: refundAmountPaise,
          status: 'processed',
          reason: existingRefund?.reason || tracked.refundReason,
          createdAt: eventCreatedAt || existingRefund?.createdAt,
          updatedAt: nowIso,
        };

        const cumulativeRefunded = recomputeRefundedPaise(tracked);
        if (cumulativeRefunded > tracked.expectedAmountPaise) {
          // Roll back mutation before saving & reject invalid cumulative amount
          if (existingRefund) tracked.refundsById[refundId] = existingRefund;
          else delete tracked.refundsById[refundId];
          return {
            httpStatus: 400,
            status: 'rejected',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            error: 'REFUND_AMOUNT_EXCEEDS_ORDER',
            message: 'Cumulative refund amount cannot exceed the original paid amount.',
          };
        }

        const isFullRefund = cumulativeRefunded >= tracked.expectedAmountPaise;
        tracked.refundId = refundId;
        tracked.refundAmountPaise = cumulativeRefunded;
        tracked.refundedAmountPaise = cumulativeRefunded;
        tracked.orderState = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        tracked.status = isFullRefund ? 'refunded' : 'partially_refunded';
        tracked.refundStatus = isFullRefund ? 'refunded' : 'partially_refunded';
        tracked.updatedAt = nowIso;
        ledger.ordersById[tracked.orderId] = tracked;
        recordProcessed(isFullRefund ? 'marked_refunded' : 'marked_partially_refunded', tracked);

        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          orderState: tracked.orderState,
          refundedAmountPaise: cumulativeRefunded,
          message: isFullRefund
            ? `Full refund completed (${refundId}).`
            : `Partial refund completed (${cumulativeRefunded}/${tracked.expectedAmountPaise} paise).`,
        };
      }

      if (eventName === 'refund.failed') {
        if (existingRefund?.status !== 'processed') {
          tracked.refundsById[refundId] = {
            refundId,
            amountPaise: refundAmountPaise,
            status: 'failed',
            createdAt: eventCreatedAt || existingRefund?.createdAt,
            updatedAt: nowIso,
          };
        }

        const cumulativeRefunded = recomputeRefundedPaise(tracked);
        if (
          currentState === 'REFUNDED' ||
          currentState === 'PARTIALLY_REFUNDED' ||
          cumulativeRefunded > 0
        ) {
          recordProcessed('ignored_refund_failed_with_existing_refund', tracked);
          return {
            httpStatus: 200,
            status: 'accepted',
            duplicate: false,
            eventId,
            event: eventName,
            orderId: tracked.orderId,
            orderState: tracked.orderState,
            refundedAmountPaise: cumulativeRefunded,
            message: `Preserved existing refund state ${tracked.orderState}.`,
          };
        }

        tracked.orderState = 'REFUND_FAILED';
        tracked.status = 'refund_failed';
        tracked.refundStatus = 'refund_failed';
        tracked.refundId = refundId;
        tracked.updatedAt = nowIso;
        ledger.ordersById[tracked.orderId] = tracked;
        recordProcessed('marked_refund_failed', tracked);
        return {
          httpStatus: 200,
          status: 'accepted',
          duplicate: false,
          eventId,
          event: eventName,
          orderId: tracked.orderId,
          orderState: 'REFUND_FAILED',
          refundedAmountPaise: 0,
          message: `Refund ${refundId} failed.`,
        };
      }
    }

    recordProcessed('ignored_unhandled', tracked);
    return {
      httpStatus: 200,
      status: 'ignored',
      duplicate: false,
      eventId,
      event: eventName,
      orderId: tracked.orderId,
      orderState: tracked.orderState,
      message: 'Event acknowledged.',
    };
  }, true);
}

export interface RazorpayRefundResult {
  ok: boolean;
  alreadyRefunded: boolean;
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
}): Promise<RazorpayRefundResult> {
  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return {
      ok: false,
      alreadyRefunded: false,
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

  const matchingOrders = findTrackedRazorpayOrdersForRecord(params.purpose, params.recordId);
  const trackedById = params.orderId ? getTrackedRazorpayOrder(params.orderId) : null;
  const paidOrder =
    trackedById ||
    matchingOrders.find((o) => {
      const s = inferOrderState(o);
      return (
        s === 'PAID' ||
        s === 'REFUND_PENDING' ||
        s === 'PARTIALLY_REFUNDED' ||
        s === 'REFUNDED' ||
        s === 'REFUND_FAILED'
      );
    }) ||
    null;

  if (paidOrder) {
    const s = inferOrderState(paidOrder);
    if (s === 'REFUNDED' || s === 'REFUND_PENDING') {
      return {
        ok: false,
        alreadyRefunded: true,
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
  const maxOrderPaise = paidOrder?.expectedAmountPaise || Math.max(100, Math.round(params.amountPaise || 0));
  const remainingPaise = Math.max(0, maxOrderPaise - alreadyRefundedPaise);
  const requestedPaise =
    params.amountPaise && Number.isFinite(params.amountPaise) && params.amountPaise > 0
      ? Math.round(params.amountPaise)
      : remainingPaise;

  if (remainingPaise <= 0 || requestedPaise > remainingPaise || requestedPaise < 100) {
    return {
      ok: false,
      alreadyRefunded: remainingPaise <= 0,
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

  if (paidOrder) {
    await withLedgerLock((ledger) => {
      const current = ledger.ordersById[paidOrder.orderId] || paidOrder;
      const refundsById = { ...(current.refundsById || {}) };
      refundsById[rzpRes.data.id!] = {
        refundId: rzpRes.data.id!,
        amountPaise: actualRefundPaise,
        status: rawStatus === 'processed' ? 'processed' : 'created',
        reason: params.reason.slice(0, 250),
        updatedAt: nowIso,
      };
      ledger.ordersById[current.orderId] = {
        ...current,
        paymentId: resolvedPaymentId,
        orderState: nextOrderState,
        status: mapOrderStateToLegacyStatus(nextOrderState, current.status),
        refundStatus: nextRefundStatus,
        refundId: rzpRes.data.id,
        refundAmountPaise: cumulativeRefunded,
        refundedAmountPaise: cumulativeRefunded,
        refundReason: params.reason.slice(0, 250),
        refundRequestedAt: current.refundRequestedAt || nowIso,
        refundsById,
        updatedAt: nowIso,
      };
    }, true);
  }

  const modeLabel = auth.isTestMode ? 'Razorpay Test Mode' : 'Razorpay';
  return {
    ok: true,
    alreadyRefunded: false,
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
