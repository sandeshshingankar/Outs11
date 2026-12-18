import { readObject, throttle } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  ensureDurableLedgerAvailable,
  findTrackedRazorpayOrdersForRecord,
  getTrackedRazorpayOrder,
  inferOrderState,
  RazorpayPurpose,
  reconcileRazorpayOrderWithProvider,
} from '@/lib/razorpay-server';
import { fetchFirestoreDocAsUser, verifyBearerFirebaseUser } from '@/lib/server-auth';

/**
 * Reconciles pending, dismissed, failed, or interrupted Razorpay orders against Razorpay's API
 * when returning from Checkout, reloading, or refocusing the page.
 */
export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in required.' },
      { status: 401 }
    );
  }

  const limited = throttle(user.uid, 'reconcile', 60);
  if (limited) return limited;
  const input = await readObject(req);
  if (input instanceof Response) return input;

  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, mode: auth.mode, message: auth.message },
      { status: auth.status }
    );
  }

  const durableCheck = await ensureDurableLedgerAvailable();
  if (!durableCheck.ok) {
    return NextResponse.json(
      {
        error: durableCheck.error || 'DURABLE_LEDGER_UNAVAILABLE',
        reason: durableCheck.reason,
        message: durableCheck.message,
      },
      { status: 503 }
    );
  }

  try {
    const body = input as {
      orderId?: string;
      recordId?: string;
      purpose?: RazorpayPurpose;
    };

    const orderId = (body.orderId || '').trim();
    const recordId = (body.recordId || '').trim();
    const purpose: RazorpayPurpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';

    if (orderId) {
      if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
        return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 });
      }
      const trackedRes = await getTrackedRazorpayOrder(orderId);
      if (!trackedRes.ok) {
        return NextResponse.json({ error: trackedRes.error }, { status: trackedRes.status || 503 });
      }
      const tracked = trackedRes.order;
      if (!tracked) {
        return NextResponse.json({ found: false, verified: false, pendingVerification: false });
      }
      if (tracked.payerUid !== user.uid && !user.isAdmin) {
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      }

      const rec = await reconcileRazorpayOrderWithProvider({
        orderId,
        auth,
        trackedOrder: tracked,
        actorUid: user.uid,
        actorName: user.name,
      });

      return NextResponse.json(
        {
          found: true,
          orderId: rec.orderId,
          paymentId: rec.paymentId || null,
          orderState: rec.orderState,
          verified: rec.outcome === 'paid',
          pendingVerification: rec.outcome === 'pending',
          committedOnServer: rec.committedOnServer,
          fundingStatus: rec.fundingStatus,
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          message: rec.message,
        },
        { status: rec.outcome === 'pending' ? 202 : rec.ok ? 200 : rec.status }
      );
    }

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 });
    }

    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, recordId, user.rawToken);
    if (!record) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    const expectedPayer =
      purpose === 'ad' || purpose === 'listing'
        ? String(record.ownerId || '')
        : String(record.customerId || '');
    if (expectedPayer !== user.uid && !user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const ordersRes = await findTrackedRazorpayOrdersForRecord(purpose, recordId);
    if (!ordersRes.ok) {
      return NextResponse.json({ error: ordersRes.error }, { status: ordersRes.status || 503 });
    }

    const orders = ordersRes.orders.filter(
      (o) => (o.payerUid === user.uid || user.isAdmin) && o.environment === auth.mode
    );
    if (orders.length === 0) {
      return NextResponse.json({
        found: false,
        verified: false,
        pendingVerification: false,
        committedOnServer: false,
      });
    }

    const paid = orders.find((o) => {
      const s = inferOrderState(o);
      return s === 'PAID' || s === 'REFUND_PENDING' || s === 'PARTIALLY_REFUNDED' || s === 'REFUNDED';
    });

    if (paid) {
      const syncPaid = await reconcileRazorpayOrderWithProvider({
        orderId: paid.orderId,
        auth,
        trackedOrder: paid,
        expectedRecordId: recordId,
        expectedPurpose: purpose,
        expectedPayerUid: expectedPayer || user.uid,
        actorUid: user.uid,
        actorName: user.name,
      });
      return NextResponse.json({
        found: true,
        orderId: paid.orderId,
        paymentId: paid.paymentId || syncPaid.paymentId || null,
        orderState: inferOrderState(paid),
        verified: true,
        pendingVerification: false,
        committedOnServer: true,
        fundingStatus: auth.isTestMode ? 'sandbox_paid' : 'verified',
        mode: auth.mode,
        isTestMode: auth.isTestMode,
        message: 'Payment already verified on server.',
      });
    }

    let pendingCandidate: { orderId: string; paymentId?: string; message: string } | null = null;
    for (const candidate of orders.slice(0, 4)) {
      const rec = await reconcileRazorpayOrderWithProvider({
        orderId: candidate.orderId,
        auth,
        trackedOrder: candidate,
        expectedRecordId: recordId,
        expectedPurpose: purpose,
        expectedPayerUid: expectedPayer || user.uid,
        actorUid: user.uid,
        actorName: user.name,
      });
      if (rec.outcome === 'paid') {
        return NextResponse.json({
          found: true,
          orderId: rec.orderId,
          paymentId: rec.paymentId || null,
          orderState: rec.orderState,
          verified: true,
          pendingVerification: false,
          committedOnServer: rec.committedOnServer,
          fundingStatus: rec.fundingStatus,
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          message: rec.message,
        });
      }
      if (rec.outcome === 'pending' && !pendingCandidate) {
        pendingCandidate = {
          orderId: rec.orderId,
          paymentId: rec.paymentId,
          message: rec.message,
        };
      }
    }

    if (pendingCandidate) {
      return NextResponse.json(
        {
          found: true,
          orderId: pendingCandidate.orderId,
          paymentId: pendingCandidate.paymentId || null,
          orderState: 'PENDING',
          verified: false,
          pendingVerification: true,
          committedOnServer: false,
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          message: pendingCandidate.message,
        },
        { status: 202 }
      );
    }

    return NextResponse.json({
      found: true,
      orderId: orders[0].orderId,
      orderState: inferOrderState(orders[0]),
      verified: false,
      pendingVerification: false,
      committedOnServer: false,
      mode: auth.mode,
      isTestMode: auth.isTestMode,
      message: 'No captured or pending payment found on Razorpay yet.',
    });
  } catch {
    return NextResponse.json(
      { error: 'RECONCILE_ERROR', message: 'Could not reconcile payment status.' },
      { status: 500 }
    );
  }
}
