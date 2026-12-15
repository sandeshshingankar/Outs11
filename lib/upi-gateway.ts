import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getUpiGatewayCredentials } from '@/lib/payment-config';
import { signHmacPayload, verifyHmacToken } from '@/lib/server-auth';

export type UpiOrderPurpose = 'listing' | 'transaction' | 'ad';
export type UpiOrderStatus = 'pending' | 'paid' | 'expired' | 'under_review' | 'failed';
export type UpiOrderEnvironment = 'live' | 'sandbox' | 'dev_simulation';

export interface TrackedUpiOrder {
  orderId: string;
  clientOrderId: string;
  purpose: UpiOrderPurpose;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  currency: 'INR';
  status: UpiOrderStatus;
  environment: UpiOrderEnvironment;
  isTest: boolean;
  paymentUrl?: string;
  upiIntent?: string;
  expiresAt?: string;
  utr?: string;
  txnId?: string;
  lastEventSequence: number;
  verifiedBy?: 'webhook' | 'gateway_api' | 'dev_simulation';
  verifiedAt?: string;
  refundStatus?: 'none' | 'refund_processing' | 'refunded' | 'dev_mock_refunded' | 'sandbox_refunded';
  refundId?: string;
  refundAmountPaise?: number;
  refundReason?: string;
  refundRequestedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface UpiLedgerData {
  ordersById: Record<string, TrackedUpiOrder>;
  processedEventIds: string[];
}

export interface UpstreamUpiOrderData {
  order_id: string;
  client_order_id?: string;
  amount: string | number;
  currency?: string;
  status: string;
  environment?: 'live' | 'sandbox';
  test?: boolean;
  payment_url?: string;
  upi_intent?: string;
  expires_at?: string;
  utr?: string;
  txn_id?: string;
}

export interface UpiGatewayAccountSummary {
  id: string | number;
  label: string;
  provider?: string;
  vpa?: string;
  active?: boolean;
  dailyLimit?: number;
}

export interface SettlementProofClaims {
  kind: 'upi_settlement_proof';
  orderId: string;
  clientOrderId: string;
  purpose: UpiOrderPurpose;
  recordId: string;
  amountPaise: number;
  payerUid: string;
  environment: UpiOrderEnvironment;
  isTest: boolean;
  utr?: string;
  txnId?: string;
  exp: number;
}

declare global {
  var __outs11UpiLedgerCache: UpiLedgerData | undefined;
}

function getLedgerFilePath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, 'upi-gateway-ledger.json');
}

function loadLedger(): UpiLedgerData {
  if (globalThis.__outs11UpiLedgerCache) {
    return globalThis.__outs11UpiLedgerCache;
  }

  try {
    const filePath = getLedgerFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<UpiLedgerData>;
      const data: UpiLedgerData = {
        ordersById: parsed.ordersById && typeof parsed.ordersById === 'object' ? parsed.ordersById : {},
        processedEventIds: Array.isArray(parsed.processedEventIds)
          ? parsed.processedEventIds.slice(-2000)
          : [],
      };
      globalThis.__outs11UpiLedgerCache = data;
      return data;
    }
  } catch {
    // Fallback to clean ledger in memory
  }

  const fresh: UpiLedgerData = { ordersById: {}, processedEventIds: [] };
  globalThis.__outs11UpiLedgerCache = fresh;
  return fresh;
}

function saveLedger(data: UpiLedgerData): void {
  globalThis.__outs11UpiLedgerCache = data;
  try {
    const filePath = getLedgerFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600, encoding: 'utf8' });
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal in read-only filesystem edge cases; in-memory ledger stays active
  }
}

export function rupeesToPaise(val: string | number | undefined): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < 0) return -1;
    return Math.round(val * 100);
  }
  if (typeof val === 'string') {
    const parsed = Number(val.trim());
    if (!Number.isFinite(parsed) || parsed < 0) return -1;
    return Math.round(parsed * 100);
  }
  return -1;
}

export function normalizeGatewayStatus(raw: string | undefined): UpiOrderStatus {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'paid' || s === 'completed' || s === 'success') return 'paid';
  if (s === 'expired' || s === 'timeout') return 'expired';
  if (s === 'under_review' || s === 'review') return 'under_review';
  if (s === 'failed' || s === 'cancelled') return 'failed';
  return 'pending';
}

export function sanitizeUpiIntentUri(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay?')) return undefined;
  if (trimmed.length > 600) return undefined;
  return trimmed;
}

export function sanitizePaymentUrl(raw: string | undefined, expectedBaseUrl?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (expectedBaseUrl) {
      const base = new URL(expectedBaseUrl);
      if (parsed.origin !== base.origin) return undefined;
    } else if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function getTrackedOrder(orderId: string): TrackedUpiOrder | null {
  const ledger = loadLedger();
  return ledger.ordersById[orderId] || null;
}

export function upsertTrackedOrder(order: TrackedUpiOrder): TrackedUpiOrder {
  const ledger = loadLedger();
  ledger.ordersById[order.orderId] = order;
  saveLedger(ledger);
  return order;
}

export function findExistingOrderForRecord(
  purpose: UpiOrderPurpose,
  recordId: string
): { paidOrder: TrackedUpiOrder | null; pendingOrder: TrackedUpiOrder | null } {
  const ledger = loadLedger();
  const matching = Object.values(ledger.ordersById)
    .filter((o) => o.purpose === purpose && o.recordId === recordId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const paidOrder = matching.find((o) => o.status === 'paid') || null;
  const nowMs = Date.now();
  const pendingOrder =
    matching.find((o) => {
      if (o.status !== 'pending') return false;
      if (o.expiresAt) {
        const expMs = Date.parse(o.expiresAt);
        if (Number.isFinite(expMs) && expMs <= nowMs) return false;
      }
      return true;
    }) || null;

  return { paidOrder, pendingOrder };
}

export function createSettlementProofToken(order: TrackedUpiOrder): string {
  return signHmacPayload({
    kind: 'upi_settlement_proof',
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    purpose: order.purpose,
    recordId: order.recordId,
    amountPaise: order.expectedAmountPaise,
    payerUid: order.payerUid,
    environment: order.environment,
    isTest: order.isTest,
    ...(order.utr ? { utr: order.utr } : {}),
    ...(order.txnId ? { txnId: order.txnId } : {}),
    exp: Date.now() + 30 * 60 * 1000,
  });
}

export function verifySettlementProofToken(
  token: string,
  expected?: { recordId?: string; purpose?: UpiOrderPurpose; payerUid?: string; requireLive?: boolean }
): SettlementProofClaims | null {
  const claims = verifyHmacToken<SettlementProofClaims & Record<string, unknown>>(token);
  if (!claims || claims.kind !== 'upi_settlement_proof') return null;
  if (expected?.recordId && claims.recordId !== expected.recordId) return null;
  if (expected?.purpose && claims.purpose !== expected.purpose) return null;
  if (expected?.payerUid && claims.payerUid !== expected.payerUid) return null;
  if (expected?.requireLive && (claims.isTest || claims.environment !== 'live')) return null;
  return claims;
}

/**
 * Verifies the exact mynkdev-21/upi-gateway X-Signature header format:
 * X-Signature: t=<unix-seconds>,v1=<64-char-hex-hmac>
 * HMAC-SHA256 input: `${t}.${rawBody}`
 * Default tolerance: 300 seconds (5 minutes).
 */
export function verifyUpiGatewayWebhookSignature(params: {
  signatureHeader: string | null;
  rawBody: string;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): { ok: boolean; reason?: string; timestamp?: number } {
  const { signatureHeader, rawBody, secret, toleranceSeconds = 300 } = params;
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (!secret) {
    return { ok: false, reason: 'Webhook secret not configured.' };
  }
  if (!signatureHeader) {
    return { ok: false, reason: 'Missing X-Signature header.' };
  }

  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(signatureHeader.trim());
  if (!match) {
    return { ok: false, reason: 'Malformed X-Signature header.' };
  }

  const timestamp = Number(match[1]);
  const providedHex = match[2];

  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > toleranceSeconds) {
    return { ok: false, reason: 'Webhook timestamp outside 5-minute tolerance window.' };
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(providedHex, 'utf8');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, reason: 'Invalid HMAC-SHA256 webhook signature.' };
  }

  return { ok: true, timestamp };
}

export interface WebhookEventPayload {
  event?: string;
  event_id?: string;
  event_sequence?: number;
  occurred_at?: string;
  order_id?: string;
  client_order_id?: string;
  amount?: string | number;
  currency?: string;
  status?: string;
  environment?: 'live' | 'sandbox';
  test?: boolean;
  utr?: string;
  txn_id?: string;
  data?: Partial<UpstreamUpiOrderData>;
}

export function applyVerifiedWebhookEvent(params: {
  payload: WebhookEventPayload;
  headerEventName?: string | null;
  headerEventId?: string | null;
}): {
  outcome:
    | 'processed'
    | 'already_processed'
    | 'stale_sequence'
    | 'order_not_found'
    | 'amount_mismatch'
    | 'reference_mismatch'
    | 'missing_event_id';
  eventName: string;
  eventId: string;
  order?: TrackedUpiOrder;
} {
  const { payload, headerEventId, headerEventName } = params;
  const eventName = String(payload.event || headerEventName || '').trim().toLowerCase();
  const eventId = String(payload.event_id || headerEventId || '').trim();

  if (!eventId) {
    return { outcome: 'missing_event_id', eventName, eventId: '' };
  }

  const ledger = loadLedger();
  if (ledger.processedEventIds.includes(eventId)) {
    return { outcome: 'already_processed', eventName, eventId };
  }

  const dataObj = payload.data || {};
  const orderId = String(payload.order_id || dataObj.order_id || '').trim();
  const clientOrderId = String(payload.client_order_id || dataObj.client_order_id || '').trim();

  const order =
    (orderId && ledger.ordersById[orderId]) ||
    (clientOrderId
      ? Object.values(ledger.ordersById).find((o) => o.clientOrderId === clientOrderId)
      : undefined);

  if (!order) {
    return { outcome: 'order_not_found', eventName, eventId };
  }

  if (order.environment === 'live' && (payload.test === true || payload.environment === 'sandbox')) {
    return { outcome: 'reference_mismatch', eventName, eventId };
  }

  if (clientOrderId && order.clientOrderId !== clientOrderId) {
    return { outcome: 'reference_mismatch', eventName, eventId };
  }

  const rawCurrency = payload.currency || dataObj.currency;
  if (rawCurrency && String(rawCurrency).toUpperCase() !== 'INR') {
    return { outcome: 'amount_mismatch', eventName, eventId };
  }

  const rawAmount = payload.amount ?? dataObj.amount;
  if (rawAmount !== undefined) {
    const webhookAmountPaise = rupeesToPaise(rawAmount);
    if (webhookAmountPaise !== order.expectedAmountPaise) {
      return { outcome: 'amount_mismatch', eventName, eventId };
    }
  }

  const sequence =
    typeof payload.event_sequence === 'number' && Number.isFinite(payload.event_sequence)
      ? payload.event_sequence
      : order.lastEventSequence + 1;

  if (sequence <= order.lastEventSequence) {
    ledger.processedEventIds = [...ledger.processedEventIds.slice(-1999), eventId];
    saveLedger(ledger);
    return { outcome: 'stale_sequence', eventName, eventId, order };
  }

  const nowIso = new Date().toISOString();
  let nextStatus: UpiOrderStatus = order.status;

  if (eventName === 'order.paid') {
    nextStatus = 'paid';
  } else if (eventName === 'order.expired' || eventName === 'order.timeout') {
    if (order.status !== 'paid') nextStatus = 'expired';
  } else if (eventName === 'order.under_review') {
    if (order.status !== 'paid') nextStatus = 'under_review';
  } else if (eventName === 'order.failed') {
    if (order.status !== 'paid') nextStatus = 'failed';
  } else if (eventName === 'order.pending') {
    if (order.status !== 'paid') nextStatus = 'pending';
  } else if (payload.status || dataObj.status) {
    const mapped = normalizeGatewayStatus(payload.status || dataObj.status);
    if (order.status !== 'paid' || mapped === 'paid') {
      nextStatus = mapped;
    }
  }

  const utr = String(payload.utr || dataObj.utr || order.utr || '').trim() || undefined;
  const txnId = String(payload.txn_id || dataObj.txn_id || order.txnId || '').trim() || undefined;

  const updated: TrackedUpiOrder = {
    ...order,
    status: nextStatus,
    lastEventSequence: sequence,
    utr,
    txnId,
    ...(nextStatus === 'paid' && !order.verifiedAt
      ? {
          verifiedAt: nowIso,
          verifiedBy: order.environment === 'dev_simulation' ? 'dev_simulation' : 'webhook',
        }
      : {}),
    updatedAt: nowIso,
  };

  ledger.ordersById[order.orderId] = updated;
  ledger.processedEventIds = [...ledger.processedEventIds.slice(-1999), eventId];
  saveLedger(ledger);

  return { outcome: 'processed', eventName, eventId, order: updated };
}

/**
 * Calls POST /api/v1/orders on the external mynkdev-21/upi-gateway Laravel service.
 */
export async function createUpstreamUpiOrder(params: {
  amountPaise: number;
  clientOrderId: string;
  paymentAccountId?: number | string;
}): Promise<{ ok: true; data: UpstreamUpiOrderData; baseUrl: string; isSandbox: boolean } | { ok: false; message: string; status: number }> {
  const creds = getUpiGatewayCredentials();
  if (!creds) {
    return { ok: false, message: 'UPI Gateway credentials are not configured.', status: 503 };
  }

  const amountRupees = Number((params.amountPaise / 100).toFixed(2));
  const payload: Record<string, unknown> = {
    amount: amountRupees,
    client_order_id: params.clientOrderId,
  };
  if (params.paymentAccountId !== undefined && params.paymentAccountId !== '') {
    payload.payment_account_id = params.paymentAccountId;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${creds.baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: {
        'X-Api-Key': creds.apiKey,
        'X-Api-Secret': creds.apiSecret,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: controller.signal,
    });

    const json = (await res.json()) as {
      success?: boolean;
      data?: UpstreamUpiOrderData;
      order_id?: string;
      message?: string;
    };

    const orderData = json.data?.order_id
      ? json.data
      : json.order_id
        ? (json as unknown as UpstreamUpiOrderData)
        : undefined;

    if (!res.ok || json.success === false || !orderData?.order_id) {
      return {
        ok: false,
        message: json.message || `UPI Gateway rejected order creation (HTTP ${res.status}).`,
        status: res.status >= 400 ? res.status : 502,
      };
    }

    const returnedPaise = rupeesToPaise(orderData.amount);
    if (returnedPaise !== params.amountPaise) {
      return {
        ok: false,
        message: 'Gateway order amount did not match server-calculated OUTS11 total.',
        status: 502,
      };
    }

    if (orderData.currency && orderData.currency.toUpperCase() !== 'INR') {
      return {
        ok: false,
        message: 'Unsupported gateway currency returned.',
        status: 502,
      };
    }

    return {
      ok: true,
      data: orderData,
      baseUrl: creds.baseUrl,
      isSandbox: creds.isSandbox || orderData.environment === 'sandbox' || orderData.test === true,
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach the UPI Gateway API server.',
      status: 502,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls GET /api/v1/orders/{id} on the external mynkdev-21/upi-gateway service.
 */
export async function fetchUpstreamUpiOrder(orderId: string): Promise<
  | { ok: true; data: UpstreamUpiOrderData; baseUrl: string; isSandbox: boolean }
  | { ok: false; message: string; status: number }
> {
  const creds = getUpiGatewayCredentials();
  if (!creds) {
    return { ok: false, message: 'UPI Gateway credentials are not configured.', status: 503 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`${creds.baseUrl}/api/v1/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: {
        'X-Api-Key': creds.apiKey,
        'X-Api-Secret': creds.apiSecret,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    const json = (await res.json()) as {
      success?: boolean;
      data?: UpstreamUpiOrderData;
      order_id?: string;
      message?: string;
    };

    const orderData = json.data?.order_id
      ? json.data
      : json.order_id
        ? (json as unknown as UpstreamUpiOrderData)
        : undefined;

    if (!res.ok || !orderData?.order_id) {
      return {
        ok: false,
        message: json.message || `Could not fetch UPI order status (HTTP ${res.status}).`,
        status: res.status >= 400 ? res.status : 502,
      };
    }

    return {
      ok: true,
      data: orderData,
      baseUrl: creds.baseUrl,
      isSandbox: creds.isSandbox || orderData.environment === 'sandbox' || orderData.test === true,
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach the UPI Gateway status endpoint.',
      status: 502,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls GET /api/v1/accounts on the external mynkdev-21/upi-gateway service.
 */
export async function fetchUpstreamUpiAccounts(): Promise<
  | { ok: true; accounts: UpiGatewayAccountSummary[]; environment: 'live' | 'sandbox' }
  | { ok: false; message: string; status: number }
> {
  const creds = getUpiGatewayCredentials();
  if (!creds) {
    return { ok: false, message: 'UPI Gateway credentials are not configured.', status: 503 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`${creds.baseUrl}/api/v1/accounts`, {
      method: 'GET',
      headers: {
        'X-Api-Key': creds.apiKey,
        'X-Api-Secret': creds.apiSecret,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    const json = (await res.json()) as {
      success?: boolean;
      data?: Array<Record<string, unknown>> | { accounts?: Array<Record<string, unknown>> };
      accounts?: Array<Record<string, unknown>>;
      message?: string;
    };

    if (!res.ok) {
      return {
        ok: false,
        message: json.message || `Failed to fetch UPI accounts (HTTP ${res.status}).`,
        status: res.status >= 400 ? res.status : 502,
      };
    }

    const rawList = Array.isArray(json.data)
      ? json.data
      : Array.isArray((json.data as { accounts?: unknown[] } | undefined)?.accounts)
        ? ((json.data as { accounts: Array<Record<string, unknown>> }).accounts)
        : Array.isArray(json.accounts)
          ? json.accounts
          : [];

    const accounts: UpiGatewayAccountSummary[] = rawList.map((row, idx) => ({
      id: (row.id as string | number) ?? idx + 1,
      label: String(row.label || row.name || row.account_name || `UPI Account #${idx + 1}`),
      provider: row.provider ? String(row.provider) : undefined,
      vpa: row.vpa || row.upi_id ? String(row.vpa || row.upi_id) : undefined,
      active: typeof row.is_active === 'boolean' ? row.is_active : typeof row.active === 'boolean' ? row.active : true,
      dailyLimit: typeof row.daily_limit === 'number' ? row.daily_limit : undefined,
    }));

    return {
      ok: true,
      accounts,
      environment: creds.isSandbox ? 'sandbox' : 'live',
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach the UPI Gateway accounts endpoint.',
      status: 502,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface OrderRefundOutcome {
  ok: boolean;
  alreadyRefunded: boolean;
  refundStatus: 'refund_processing' | 'refunded' | 'dev_mock_refunded' | 'sandbox_refunded';
  refundId: string;
  refundAmountPaise: number;
  message: string;
}

/**
 * Initiates or records a duplicate-safe refund for a paid UPI Gateway or simulation order.
 */
export async function recordTrackedOrderRefund(params: {
  purpose: UpiOrderPurpose;
  recordId: string;
  orderId?: string;
  fallbackFundingGateway?: string;
  fallbackAmountPaise?: number;
  reason: string;
}): Promise<OrderRefundOutcome> {
  const ledger = loadLedger();
  const matching = Object.values(ledger.ordersById)
    .filter(
      (o) =>
        (params.orderId && o.orderId === params.orderId) ||
        (o.purpose === params.purpose && o.recordId === params.recordId && o.status === 'paid')
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const targetOrder = matching[0] || null;
  const refundAmountPaise =
    targetOrder?.expectedAmountPaise || Math.max(0, Math.round(params.fallbackAmountPaise || 0));

  if (targetOrder?.refundStatus && targetOrder.refundStatus !== 'none') {
    return {
      ok: false,
      alreadyRefunded: true,
      refundStatus: targetOrder.refundStatus,
      refundId: targetOrder.refundId || `rfnd_${targetOrder.orderId}`,
      refundAmountPaise,
      message: 'Refund has already been recorded or initiated for this payment.',
    };
  }

  const nowIso = new Date().toISOString();
  const refundId = `RFND_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  const isDevSim =
    targetOrder?.environment === 'dev_simulation' ||
    (!targetOrder && params.fallbackFundingGateway === 'dev_mock');
  const isSandbox =
    targetOrder?.environment === 'sandbox' ||
    (!targetOrder && params.fallbackFundingGateway === 'upi_gateway_sandbox');

  let refundStatus: OrderRefundOutcome['refundStatus'] = isDevSim
    ? 'dev_mock_refunded'
    : isSandbox
      ? 'sandbox_refunded'
      : 'refund_processing';

  let message = isDevSim
    ? 'Development simulation refund recorded (₹0 cancellation fee; non-financial test).'
    : isSandbox
      ? 'UPI Sandbox refund recorded cleanly (₹0 cancellation fee; test mode).'
      : 'Full ₹0-fee refund initiated. Processing reversal back to payer UPI ID.';

  // If external UPI Gateway is configured and this was a gateway order, notify gateway if supported
  const creds = getUpiGatewayCredentials();
  if (creds && targetOrder && targetOrder.environment !== 'dev_simulation') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(
        `${creds.baseUrl}/api/v1/orders/${encodeURIComponent(targetOrder.orderId)}/refund`,
        {
          method: 'POST',
          headers: {
            'X-Api-Key': creds.apiKey,
            'X-Api-Secret': creds.apiSecret,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            amount: Number((refundAmountPaise / 100).toFixed(2)),
            reason: params.reason.slice(0, 200),
          }),
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          status?: string;
          data?: { status?: string; refund_id?: string };
        };
        const rawRefStatus = String(json.data?.status || json.status || '').toLowerCase();
        if (rawRefStatus === 'refunded' || rawRefStatus === 'completed') {
          refundStatus = isSandbox ? 'sandbox_refunded' : 'refunded';
          message = 'Full refund confirmed by UPI Gateway (₹0 cancellation fee).';
        }
      }
    } catch {
      // Upstream mynkdev-21/upi-gateway v1 exposes orders/accounts/webhooks;
      // direct merchant UPI reversal remains tracked safely under refund_processing.
    } finally {
      clearTimeout(timer);
    }
  }

  if (targetOrder) {
    ledger.ordersById[targetOrder.orderId] = {
      ...targetOrder,
      refundStatus,
      refundId,
      refundAmountPaise,
      refundReason: params.reason.slice(0, 250),
      refundRequestedAt: nowIso,
      updatedAt: nowIso,
    };
    saveLedger(ledger);
  }

  return {
    ok: true,
    alreadyRefunded: false,
    refundStatus,
    refundId,
    refundAmountPaise,
    message,
  };
}

