import {
  findPayuOrdersForRecord,
  getAllPayuOrdersAndEvents,
  TrackedPayuOrder,
} from '@/lib/payu-server';
import {
  probeBackendFirestoreAccess,
  queryFirestoreCollectionAsServer,
} from '@/lib/server-auth';

export type HistoricalOrderPurpose = 'listing' | 'transaction' | 'ad';

export type HistoricalOrderState =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'REFUND_FAILED';

export interface HistoricalPaymentRecord {
  orderId: string;
  purpose: HistoricalOrderPurpose;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  currency: string;
  environment: string;
  orderState: HistoricalOrderState;
  status: string;
  paymentId?: string;
  refundId?: string;
  refundAmountPaise?: number;
  refundedAmountPaise?: number;
  refundReason?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  lastErrorDescription?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HistoricalWebhookEvent {
  eventId: string;
  event: string;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  outcome: string;
  receivedAt: string;
}

// Existing Firestore collection names retained read-only so no historical records are lost or deleted.
const HISTORICAL_ORDERS_COLLECTION = 'serverRazorpayOrders';
const HISTORICAL_WEBHOOKS_COLLECTION = 'serverRazorpayWebhookEvents';

export function inferHistoricalOrderState(
  order: Partial<HistoricalPaymentRecord>
): HistoricalOrderState {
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

function hydrateHistoricalOrder(
  docId: string,
  data: Record<string, unknown>
): HistoricalPaymentRecord | null {
  if (!data || typeof data !== 'object') return null;
  const orderId = String(data.orderId || docId || '').trim();
  const recordId = String(data.recordId || '').trim();
  if (!orderId || !recordId) return null;

  const rawPurpose = String(data.purpose || 'listing');
  const purpose: HistoricalOrderPurpose =
    rawPurpose === 'transaction' || rawPurpose === 'ad' ? rawPurpose : 'listing';
  const status = String(data.status || 'created');
  const rawOrderState = typeof data.orderState === 'string' ? data.orderState : undefined;

  const record: HistoricalPaymentRecord = {
    orderId,
    purpose,
    recordId,
    payerUid: String(data.payerUid || ''),
    expectedAmountPaise: Number(data.expectedAmountPaise || 0),
    currency: String(data.currency || 'INR'),
    environment: String(data.environment || 'legacy_test'),
    orderState: inferHistoricalOrderState({
      orderState: rawOrderState as HistoricalOrderState | undefined,
      status,
    }),
    status,
    paymentId: typeof data.paymentId === 'string' ? data.paymentId : undefined,
    refundId: typeof data.refundId === 'string' ? data.refundId : undefined,
    refundAmountPaise:
      typeof data.refundAmountPaise === 'number' ? data.refundAmountPaise : undefined,
    refundedAmountPaise:
      typeof data.refundedAmountPaise === 'number' ? data.refundedAmountPaise : undefined,
    refundReason: typeof data.refundReason === 'string' ? data.refundReason : undefined,
    verifiedBy: typeof data.verifiedBy === 'string' ? data.verifiedBy : undefined,
    verifiedAt: typeof data.verifiedAt === 'string' ? data.verifiedAt : undefined,
    lastErrorDescription:
      typeof data.lastErrorDescription === 'string' ? data.lastErrorDescription : undefined,
    createdAt: String(data.createdAt || ''),
    updatedAt: String(data.updatedAt || data.createdAt || ''),
  };

  return record;
}

function mapPayuOrderToHistorical(o: TrackedPayuOrder): HistoricalPaymentRecord {
  return {
    orderId: o.orderId,
    purpose: o.purpose,
    recordId: o.recordId,
    payerUid: o.payerUid,
    expectedAmountPaise: o.expectedAmountPaise,
    currency: o.currency,
    environment: o.environment,
    orderState: inferHistoricalOrderState({
      orderState: o.orderState as HistoricalOrderState,
      status: o.status,
    }),
    status: o.status,
    paymentId: o.paymentId,
    refundId: o.refundId,
    refundAmountPaise: o.refundAmountPaise,
    refundedAmountPaise: o.refundedAmountPaise,
    refundReason: o.refundReason,
    verifiedBy: o.verifiedBy,
    verifiedAt: o.verifiedAt,
    lastErrorDescription: o.lastErrorDescription,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

export async function findHistoricalPaymentsForRecord(
  purpose: HistoricalOrderPurpose,
  recordId: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  orders: HistoricalPaymentRecord[];
}> {
  const byId = new Map<string, HistoricalPaymentRecord>();

  const payuOrders = await findPayuOrdersForRecord(purpose, recordId).catch(() => []);
  for (const po of payuOrders) {
    byId.set(po.orderId, mapPayuOrderToHistorical(po));
  }

  const access = await probeBackendFirestoreAccess();
  if (access.available) {
    const res = await queryFirestoreCollectionAsServer({
      collectionId: HISTORICAL_ORDERS_COLLECTION,
      filters: [{ fieldPath: 'recordId', value: recordId }],
      limitCount: 40,
    });
    if (res.ok) {
      for (const d of res.docs) {
        const h = hydrateHistoricalOrder(d.id, d.data);
        if (h && h.purpose === purpose) {
          byId.set(h.orderId, h);
        }
      }
    }
  }

  const orders = Array.from(byId.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );

  return { ok: true, status: 200, orders };
}

export async function getPaymentHistorySnapshot(): Promise<{
  durableLedgerAvailable: boolean;
  blocker: string | null;
  orders: HistoricalPaymentRecord[];
  recentWebhookEvents: HistoricalWebhookEvent[];
  totalWebhookEventsCount: number;
}> {
  const [access, payuSnap] = await Promise.all([
    probeBackendFirestoreAccess(),
    getAllPayuOrdersAndEvents().catch(() => ({ orders: [], events: [] })),
  ]);

  const ordersById = new Map<string, HistoricalPaymentRecord>();
  const eventsById = new Map<string, HistoricalWebhookEvent>();

  for (const po of payuSnap.orders) {
    ordersById.set(po.orderId, mapPayuOrderToHistorical(po));
  }
  for (const pe of payuSnap.events) {
    eventsById.set(pe.eventId, pe);
  }

  if (access.available) {
    const [ordersRes, eventsRes] = await Promise.all([
      queryFirestoreCollectionAsServer({
        collectionId: HISTORICAL_ORDERS_COLLECTION,
        limitCount: 250,
      }).catch(() => ({ ok: false, docs: [] })),
      queryFirestoreCollectionAsServer({
        collectionId: HISTORICAL_WEBHOOKS_COLLECTION,
        limitCount: 200,
      }).catch(() => ({ ok: false, docs: [] })),
    ]);

    if (ordersRes.ok) {
      for (const d of ordersRes.docs) {
        const h = hydrateHistoricalOrder(d.id, d.data);
        if (h) ordersById.set(h.orderId, h);
      }
    }
    if (eventsRes.ok) {
      for (const d of eventsRes.docs) {
        const ev = d.data as unknown as HistoricalWebhookEvent;
        if (ev && ev.eventId) eventsById.set(ev.eventId, ev);
      }
    }
  }

  const orders = Array.from(ordersById.values()).sort((a, b) =>
    (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
  );
  const events = Array.from(eventsById.values()).sort((a, b) =>
    (b.receivedAt || '').localeCompare(a.receivedAt || '')
  );

  return {
    durableLedgerAvailable: access.available,
    blocker: access.available ? null : access.reason,
    orders,
    recentWebhookEvents: events.slice(0, 60),
    totalWebhookEventsCount: events.length,
  };
}
