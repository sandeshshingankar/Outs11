import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';
import {
  applyVerifiedWebhookEvent,
  createSettlementProofToken,
  getTrackedOrder,
} from '@/lib/upi-gateway';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const gw = getPaymentGatewayConfig();
  if (process.env.NODE_ENV === 'production' || !gw.devMockEnabled) {
    return NextResponse.json(
      {
        error: 'SIMULATION_DISABLED',
        message:
          'Development UPI simulations are disabled in production and when live/sandbox gateway credentials are active.',
      },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      orderId?: string;
      event?: 'order.paid' | 'order.expired' | 'order.failed';
    };

    const orderId = (body.orderId || '').trim();
    const eventName: 'order.paid' | 'order.expired' | 'order.failed' =
      body.event === 'order.expired'
        ? 'order.expired'
        : body.event === 'order.failed'
          ? 'order.failed'
          : 'order.paid';
    if (!orderId || !/^[a-zA-Z0-9_\-]+$/.test(orderId)) {
      return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 });
    }

    const order = getTrackedOrder(orderId);
    if (!order || order.environment !== 'dev_simulation') {
      return NextResponse.json(
        { error: 'SIMULATION_ORDER_NOT_FOUND', message: 'Simulation order not found.' },
        { status: 404 }
      );
    }

    if (order.payerUid !== user.uid && !user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const simEventId = `sim_evt_${crypto.randomBytes(6).toString('hex')}`;
    const simUtr =
      eventName === 'order.paid'
        ? `SIM${Math.floor(100000000 + Math.random() * 900000000)}`
        : undefined;

    const result = applyVerifiedWebhookEvent({
      payload: {
        event: eventName,
        event_id: simEventId,
        event_sequence: order.lastEventSequence + 1,
        occurred_at: new Date().toISOString(),
        order_id: order.orderId,
        client_order_id: order.clientOrderId,
        amount: (order.expectedAmountPaise / 100).toFixed(2),
        currency: 'INR',
        status:
          eventName === 'order.paid'
            ? 'paid'
            : eventName === 'order.failed'
              ? 'failed'
              : 'expired',
        environment: 'sandbox',
        test: true,
        utr: simUtr,
        txn_id: eventName === 'order.paid' ? `sim_txn_${order.orderId}` : undefined,
      },
    });

    if (!result.order) {
      return NextResponse.json(
        { error: 'SIMULATION_FAILED', message: `Simulation outcome: ${result.outcome}` },
        { status: 400 }
      );
    }

    const settlementProofToken =
      result.order.status === 'paid' ? createSettlementProofToken(result.order) : undefined;

    return NextResponse.json({
      isSimulation: true,
      isRealFinancialTransaction: false,
      event: eventName,
      eventId: simEventId,
      orderId: result.order.orderId,
      status: result.order.status,
      utr: result.order.utr,
      txnId: result.order.txnId,
      settlementProofToken,
      warning:
        'DEVELOPMENT SIMULATION ONLY — No real UPI transfer or gateway verification occurred.',
    });
  } catch {
    return NextResponse.json({ error: 'SIMULATION_ERROR' }, { status: 500 });
  }
}
