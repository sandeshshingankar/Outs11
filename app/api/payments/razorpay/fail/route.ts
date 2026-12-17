import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  getTrackedRazorpayOrder,
  inferOrderState,
  upsertTrackedRazorpayOrder,
} from '@/lib/razorpay-server';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';

/**
 * Records a failed or user-dismissed Razorpay checkout attempt in the server ledger
 * without publishing any task or charging any payment.
 */
export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await req.json()) as {
      orderId?: string;
      status?: 'failed' | 'cancelled';
      errorCode?: string;
      errorDescription?: string;
    };

    const orderId = (body.orderId || '').trim();
    if (!orderId || !/^order_[A-Za-z0-9]+$/.test(orderId)) {
      return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 });
    }

    const tracked = getTrackedRazorpayOrder(orderId);
    if (!tracked) {
      return NextResponse.json({ recorded: false, reason: 'order_not_tracked' });
    }

    if (tracked.payerUid !== user.uid && !user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const currentState = inferOrderState(tracked);
    if (
      currentState === 'PAID' ||
      currentState === 'REFUND_PENDING' ||
      currentState === 'PARTIALLY_REFUNDED' ||
      currentState === 'REFUNDED'
    ) {
      return NextResponse.json({
        recorded: false,
        orderState: currentState,
        status: tracked.status,
      });
    }

    const isFail = body.status === 'failed';
    const nextOrderState = isFail ? 'FAILED' : 'CREATED';
    const nextLegacyStatus = isFail ? 'failed' : 'cancelled';

    await upsertTrackedRazorpayOrder({
      ...tracked,
      orderState: nextOrderState,
      status: nextLegacyStatus,
      lastErrorCode: body.errorCode ? String(body.errorCode).slice(0, 64) : tracked.lastErrorCode,
      lastErrorDescription: body.errorDescription
        ? String(body.errorDescription).slice(0, 240)
        : !isFail
          ? 'Checkout closed before completing payment.'
          : 'Payment failed.',
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      recorded: true,
      orderId,
      orderState: nextOrderState,
      status: nextLegacyStatus,
    });
  } catch {
    return NextResponse.json({ error: 'RECORD_FAILED_ERROR' }, { status: 500 });
  }
}
