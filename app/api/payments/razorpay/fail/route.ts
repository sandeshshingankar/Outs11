import { readObject, throttle } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  ensureDurableLedgerAvailable,
  getTrackedRazorpayOrder,
  inferOrderState,
  reconcileRazorpayOrderWithProvider,
  upsertTrackedRazorpayOrder,
} from '@/lib/razorpay-server';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';

/**
 * Checks Razorpay first (`GET /orders/{id}/payments`) before recording a failed or dismissed
 * checkout attempt. Prevents a lost Checkout callback from cancelling an already captured or
 * authorized payment.
 */
export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const limited = throttle(user.uid, 'fail', 30);
  if (limited) return limited;
  const input = await readObject(req);
  if (input instanceof Response) return input;

  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const durableCheck = await ensureDurableLedgerAvailable();
  if (!durableCheck.ok) {
    return NextResponse.json(
      {
        error: durableCheck.error || 'DURABLE_LEDGER_UNAVAILABLE',
        message: durableCheck.message,
      },
      { status: 503 }
    );
  }

  try {
    const body = input as {
      orderId?: string;
      status?: 'failed' | 'cancelled';
      errorCode?: string;
      errorDescription?: string;
    };

    const orderId = (body.orderId || '').trim();
    if (!orderId || !/^order_[A-Za-z0-9]+$/.test(orderId)) {
      return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 });
    }

    const trackedRes = await getTrackedRazorpayOrder(orderId);
    if (!trackedRes.ok) {
      return NextResponse.json({ error: trackedRes.error || 'DURABLE_LEDGER_UNAVAILABLE' }, { status: trackedRes.status || 503 });
    }
    const tracked = trackedRes.order;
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
        reconciledPaid: true,
        committedOnServer: true,
        orderId,
        paymentId: tracked.paymentId || null,
        orderState: currentState,
        status: tracked.status,
        fundingStatus: tracked.environment === 'razorpay_test' ? 'sandbox_paid' : 'verified',
        mode: tracked.environment,
        isTestMode: tracked.environment === 'razorpay_test',
      });
    }

    // Reconcile against Razorpay before marking FAILED / CANCELLED
    const reconcile = await reconcileRazorpayOrderWithProvider({
      orderId,
      auth,
      trackedOrder: tracked,
      actorUid: user.uid,
      actorName: user.name,
    });

    if (reconcile.outcome === 'paid') {
      return NextResponse.json({
        recorded: false,
        reconciledPaid: true,
        committedOnServer: reconcile.committedOnServer,
        orderId,
        paymentId: reconcile.paymentId || null,
        orderState: reconcile.orderState,
        status: 'paid',
        fundingStatus: reconcile.fundingStatus,
        mode: auth.mode,
        isTestMode: auth.isTestMode,
        message: reconcile.message,
      });
    }

    if (reconcile.outcome === 'pending') {
      return NextResponse.json(
        {
          recorded: false,
          pendingVerification: true,
          orderId,
          paymentId: reconcile.paymentId || null,
          orderState: 'PENDING',
          status: 'pending',
          message: reconcile.message,
        },
        { status: 202 }
      );
    }

    const isFail = body.status === 'failed' || reconcile.outcome === 'failed';
    const nextOrderState = isFail ? 'FAILED' : 'CANCELLED';
    const nextLegacyStatus = isFail ? 'failed' : 'cancelled';

    const saveRes = await upsertTrackedRazorpayOrder({
      ...tracked,
      orderState: nextOrderState,
      status: nextLegacyStatus,
      lastErrorCode: body.errorCode ? String(body.errorCode).slice(0, 64) : tracked.lastErrorCode,
      lastErrorDescription: body.errorDescription
        ? String(body.errorDescription).slice(0, 240)
        : !isFail
          ? 'Checkout closed before completing payment.'
          : reconcile.message || 'Payment failed.',
      updatedAt: new Date().toISOString(),
    });

    if (!saveRes.ok) {
      return NextResponse.json(
        { error: saveRes.error, message: saveRes.message },
        { status: saveRes.status || 503 }
      );
    }

    return NextResponse.json({
      recorded: true,
      reconciledPaid: false,
      orderId,
      orderState: nextOrderState,
      status: nextLegacyStatus,
    });
  } catch {
    return NextResponse.json({ error: 'RECORD_FAILED_ERROR' }, { status: 500 });
  }
}
