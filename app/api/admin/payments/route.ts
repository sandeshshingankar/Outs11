import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import {
  getRazorpayLedgerSnapshot,
  inferOrderState,
  RazorpayOrderState,
} from '@/lib/razorpay-server';
import { probeBackendFirestoreAccess, verifyBearerFirebaseUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

const ALL_STATES: RazorpayOrderState[] = [
  'CREATED',
  'PENDING',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUND_PENDING',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'REFUND_FAILED',
];

export async function GET(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  const gw = getPaymentGatewayConfig();
  const [snapshot, backendDbAccess] = await Promise.all([
    getRazorpayLedgerSnapshot(),
    probeBackendFirestoreAccess(),
  ]);

  const countsByState: Record<RazorpayOrderState, number> = {
    CREATED: 0,
    PENDING: 0,
    PAID: 0,
    FAILED: 0,
    CANCELLED: 0,
    REFUND_PENDING: 0,
    PARTIALLY_REFUNDED: 0,
    REFUNDED: 0,
    REFUND_FAILED: 0,
  };

  let testPaidVolumePaise = 0;
  let testRefundedPaise = 0;
  let testOrdersCount = 0;

  let livePaidVolumePaise = 0;
  let liveRefundedPaise = 0;
  let liveOrdersCount = 0;

  const orders = snapshot.orders.map((o) => {
    const state = inferOrderState(o);
    if (ALL_STATES.includes(state)) {
      countsByState[state] += 1;
    }

    const isPaidOrRefunded =
      state === 'PAID' ||
      state === 'REFUND_PENDING' ||
      state === 'PARTIALLY_REFUNDED' ||
      state === 'REFUNDED' ||
      state === 'REFUND_FAILED';

    if (o.environment === 'razorpay_test') {
      testOrdersCount += 1;
      if (isPaidOrRefunded) testPaidVolumePaise += Number(o.expectedAmountPaise || 0);
      testRefundedPaise += Number(o.refundedAmountPaise || 0);
    } else {
      liveOrdersCount += 1;
      if (isPaidOrRefunded) livePaidVolumePaise += Number(o.expectedAmountPaise || 0);
      liveRefundedPaise += Number(o.refundedAmountPaise || 0);
    }

    return {
      orderId: o.orderId,
      purpose: o.purpose,
      recordId: o.recordId,
      payerUid: o.payerUid,
      expectedAmountPaise: o.expectedAmountPaise,
      currency: o.currency,
      environment: o.environment,
      orderState: state,
      status: o.status,
      paymentId: o.paymentId || null,
      refundId: o.refundId || null,
      refundedAmountPaise: o.refundedAmountPaise || 0,
      refundReason: o.refundReason || null,
      verifiedBy: o.verifiedBy || null,
      verifiedAt: o.verifiedAt || null,
      lastErrorDescription: o.lastErrorDescription || null,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  });

  return NextResponse.json(
    {
      gateway: {
        mode: gw.mode,
        configured: gw.configured,
        razorpayConfigured: gw.razorpayConfigured,
        razorpayMode: gw.mode,
        livePaymentsEnabled: gw.livePaymentsEnabled,
      },
      backendDbAccess,
      durableLedgerAvailable: snapshot.durableLedgerAvailable,
      durableLedgerBlocker: snapshot.blocker,
      countsByState,
      testSummary: {
        ordersCount: testOrdersCount,
        paidVolumePaise: testPaidVolumePaise,
        refundedPaise: testRefundedPaise,
      },
      liveSummary: {
        ordersCount: liveOrdersCount,
        paidVolumePaise: livePaidVolumePaise,
        refundedPaise: liveRefundedPaise,
      },
      totalWebhookEventsCount: snapshot.totalWebhookEventsCount,
      recentWebhookEvents: snapshot.recentWebhookEvents,
      orders,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
