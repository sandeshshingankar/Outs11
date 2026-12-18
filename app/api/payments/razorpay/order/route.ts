import { readObject } from '@/lib/request-guard';
import { allowBurst } from '@/lib/burst';
import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import {
  assertRazorpayModeAllowed,
  computeExpectedRazorpayAmountPaise,
  ensureDurableLedgerAvailable,
  findTrackedRazorpayOrdersForRecord,
  getTrackedRazorpayOrder,
  inferOrderState,
  razorpayApiRequest,
  RazorpayPurpose,
  reconcileRazorpayOrderWithProvider,
  upsertTrackedRazorpayOrder,
} from '@/lib/razorpay-server';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';

const ALREADY_PAID_STATUSES = new Set(['verified', 'dev_mock_paid', 'sandbox_paid']);
const NON_PAYABLE_LISTING_STATUSES = new Set(['open', 'in_progress', 'completed', 'cancelled', 'closed']);
const ORDER_REUSE_WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }
  if (!allowBurst(user.uid, 'payments/razorpay/order', 20)) {
    return NextResponse.json({ error: 'RATE_LIMITED', message: 'Too many requests. Wait one minute and check status before retrying.' },
      { status: 429, headers: { 'Retry-After': '60' } });
  }

  const input = await readObject(req);
  if (input instanceof Response) return input;

  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return NextResponse.json(
      {
        error: auth.error,
        configured: false,
        mode: auth.mode,
        devMockEnabled: false,
        livePaymentsEnabled: false,
        message: auth.message,
      },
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
        remediation: durableCheck.remediation,
      },
      { status: 503 }
    );
  }

  try {
    const body = input as {
      transactionId?: string;
      recordId?: string;
      purpose?: RazorpayPurpose;
    };
    const txId = (body.recordId || body.transactionId || '').trim();
    const purpose: RazorpayPurpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';
    if (!txId || !/^[a-zA-Z0-9_\-]+$/.test(txId)) {
      return NextResponse.json(
        { error: 'INVALID_ID', message: 'Valid record ID is required.' },
        { status: 400 }
      );
    }

    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, txId, user.rawToken);
    if (!record) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Record not found or access denied.' },
        { status: 404 }
      );
    }

    if (record.trashKey || record.status === 'cancelled' || record.moderationStatus === 'rejected') {
      return NextResponse.json({error:'ITEM_UNAVAILABLE'}, {status:409});
    }
    const expectedPayer =
      purpose === 'ad' || purpose === 'listing'
        ? String(record.ownerId || '')
        : String(record.customerId || '');
    if (expectedPayer !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the paying customer or advertiser can create an order.' },
        { status: 403 }
      );
    }

    // Prevent duplicate payments & invalid record states
    if (purpose === 'listing') {
      const fundingStatus = String(record.fundingStatus || 'unpaid');
      const status = String(record.status || 'draft');
      if (ALREADY_PAID_STATUSES.has(fundingStatus)) {
        return NextResponse.json(
          { error: 'ALREADY_PAID', message: 'This task payment has already been verified.' },
          { status: 409 }
        );
      }
      if (NON_PAYABLE_LISTING_STATUSES.has(status)) {
        return NextResponse.json(
          {
            error: 'LISTING_NOT_PAYABLE',
            message: `Cannot initiate payment when task status is "${status}".`,
          },
          { status: 409 }
        );
      }
    } else if (purpose === 'transaction') {
      const paymentStatus = String(record.paymentStatus || 'unpaid');
      const state = String(record.state || '');
      if (ALREADY_PAID_STATUSES.has(paymentStatus)) {
        return NextResponse.json(
          { error: 'ALREADY_PAID', message: 'This order payment has already been verified.' },
          { status: 409 }
        );
      }
      if (state !== 'Awaiting Payment') {
        return NextResponse.json(
          {
            error: 'TRANSACTION_NOT_PAYABLE',
            message: `Order payment can only start in "Awaiting Payment" state (current: "${state}").`,
          },
          { status: 409 }
        );
      }
    } else if (purpose === 'ad') {
      const paymentStatus = String(record.paymentStatus || 'unpaid');
      const modStatus = String(record.moderationStatus || 'pending');
      if (modStatus !== 'approved' || record.status !== 'approved_unpaid' || paymentStatus !== 'unpaid') {
        return NextResponse.json(
          {
            error: 'AD_NOT_APPROVED',
            message: 'Your ad campaign must be approved by an admin before payment.',
          },
          { status: 400 }
        );
      }
      if (ALREADY_PAID_STATUSES.has(paymentStatus)) {
        return NextResponse.json(
          { error: 'ALREADY_PAID', message: 'This ad campaign has already been paid.' },
          { status: 409 }
        );
      }
    }

    // Recompute authoritative total paise on server (5% commission / 18% GST)
    const amountCheck = computeExpectedRazorpayAmountPaise(purpose, record);
    if (!amountCheck.ok) {
      return NextResponse.json(
        { error: 'INVALID_AMOUNT', message: amountCheck.message },
        { status: 400 }
      );
    }
    const amountPaise = amountCheck.amountPaise;

    // Duplicate & idempotency check in durable server ledger
    const existingRes = await findTrackedRazorpayOrdersForRecord(purpose, txId);
    if (!existingRes.ok) {
      return NextResponse.json(
        {
          error: existingRes.error || 'DURABLE_LEDGER_UNAVAILABLE',
          message: 'Could not query durable payment ledger.',
        },
        { status: existingRes.status || 503 }
      );
    }
    const existingOrders = existingRes.orders;

    const paidOrder = existingOrders.find((o) => {
      const s = inferOrderState(o);
      return (
        s === 'PAID' ||
        s === 'REFUND_PENDING' ||
        s === 'PARTIALLY_REFUNDED' ||
        s === 'REFUNDED'
      );
    });
    if (paidOrder) {
      return NextResponse.json(
        {
          error: 'ALREADY_PAID',
          orderState: inferOrderState(paidOrder),
          message: 'Payment for this record was already verified on the server.',
          orderId: paidOrder.orderId,
          paymentId: paidOrder.paymentId || null,
        },
        { status: 409 }
      );
    }

    // Check recent prior orders (including CREATED, PENDING, CANCELLED, FAILED) with Razorpay
    // so a lost Checkout callback never issues a second order against a captured/authorized payment.
    const ordersToReconcile = existingOrders
      .filter((o) => {
        const s = inferOrderState(o);
        return (
          (s === 'CREATED' || s === 'PENDING' || s === 'CANCELLED' || s === 'FAILED') &&
          o.environment === auth.mode
        );
      })
      .slice(0, 4);

    for (const candidate of ordersToReconcile) {
      const rec = await reconcileRazorpayOrderWithProvider({
        orderId: candidate.orderId,
        auth,
        trackedOrder: candidate,
        expectedRecordId: txId,
        expectedPurpose: purpose,
        expectedPayerUid: expectedPayer || user.uid,
        actorUid: user.uid,
        actorName: user.name,
      });

      if (rec.outcome === 'paid') {
        return NextResponse.json(
          {
            error: 'ALREADY_PAID',
            reconciled: true,
            orderState: rec.orderState,
            orderId: rec.orderId,
            paymentId: rec.paymentId || null,
            fundingStatus: rec.fundingStatus,
            message:
              'Your previous Razorpay payment was already captured and has now been verified cleanly.',
          },
          { status: 409 }
        );
      }

      if (rec.outcome === 'pending') {
        return NextResponse.json(
          {
            error: 'VERIFICATION_PENDING',
            pendingVerification: true,
            orderState: 'PENDING',
            orderId: rec.orderId,
            paymentId: rec.paymentId || null,
            message: rec.message,
          },
          { status: 202 }
        );
      }
    }

    const recentCreated = existingOrders.find((o) => {
      const s = inferOrderState(o);
      return (
        s === 'CREATED' &&
        o.environment === auth.mode &&
        o.payerUid === user.uid &&
        o.expectedAmountPaise === amountPaise &&
        Date.now() - Date.parse(o.createdAt) < ORDER_REUSE_WINDOW_MS
      );
    });

    if (recentCreated) {
      const upstreamCheck = await razorpayApiRequest<{
        id?: string;
        status?: string;
        amount?: number;
      }>({
        keyId: auth.keyId,
        keySecret: auth.keySecret,
        path: `/orders/${encodeURIComponent(recentCreated.orderId)}`,
        method: 'GET',
      });

      if (
        upstreamCheck.ok &&
        upstreamCheck.data.id &&
        (upstreamCheck.data.status === 'created' || upstreamCheck.data.status === 'attempted') &&
        Number(upstreamCheck.data.amount) === amountPaise
      ) {
        return NextResponse.json({
          configured: true,
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          keyId: auth.keyId,
          orderId: recentCreated.orderId,
          orderState: inferOrderState(recentCreated),
          amountPaise,
          currency: 'INR',
          reused: true,
        });
      }
    }

    const shortReceipt = `o11_${txId.slice(0, 20)}_${Date.now().toString(36)}`.slice(0, 40);
    const rzpRes = await razorpayApiRequest<{
      id?: string;
      amount?: number;
      currency?: string;
      status?: string;
    }>({
      keyId: auth.keyId,
      keySecret: auth.keySecret,
      path: '/orders',
      method: 'POST',
      body: {
        amount: amountPaise,
        currency: 'INR',
        receipt: shortReceipt,
        notes: {
          outs11RecordId: txId,
          purpose,
          payerUid: user.uid,
          environment: auth.mode,
          expectedAmountPaise: String(amountPaise),
        },
      },
    });

    if (!rzpRes.ok || !rzpRes.data.id) {
      return NextResponse.json(
        {
          error: 'RAZORPAY_ORDER_FAILED',
          message:
            rzpRes.data.error?.description ||
            'Could not create Razorpay payment order. Please try again.',
        },
        { status: rzpRes.status >= 400 && rzpRes.status < 500 ? rzpRes.status : 502 }
      );
    }

    const nowIso = new Date().toISOString();
    const saveRes = await upsertTrackedRazorpayOrder({
      orderId: rzpRes.data.id,
      purpose,
      recordId: txId,
      payerUid: user.uid,
      expectedAmountPaise: amountPaise,
      currency: 'INR',
      environment: auth.mode,
      orderState: 'CREATED',
      status: 'created',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    if (!saveRes.ok) {
      return NextResponse.json(
        {
          error: saveRes.error,
          message: saveRes.message,
        },
        { status: saveRes.status || 503 }
      );
    }

    return NextResponse.json({
      configured: true,
      mode: auth.mode,
      isTestMode: auth.isTestMode,
      keyId: auth.keyId,
      orderId: rzpRes.data.id,
      orderState: 'CREATED',
      amountPaise,
      currency: 'INR',
      reused: false,
    });
  } catch {
    return NextResponse.json(
      { error: 'ORDER_ERROR', message: 'Unexpected error creating payment order.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const orderIdParam = (req.nextUrl.searchParams.get('orderId') || '').trim();
  const recordIdParam = (req.nextUrl.searchParams.get('recordId') || '').trim();
  const purposeParam = (req.nextUrl.searchParams.get('purpose') || '').trim() as RazorpayPurpose;

  if (!orderIdParam && !recordIdParam) {
    return NextResponse.json(getPaymentGatewayConfig(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in required.' },
      { status: 401 }
    );
  }

  const durableCheck = await ensureDurableLedgerAvailable();
  if (!durableCheck.ok) {
    return NextResponse.json(
      { error: 'DURABLE_LEDGER_UNAVAILABLE', message: durableCheck.message },
      { status: 503 }
    );
  }

  if (orderIdParam) {
    if (!/^order_[A-Za-z0-9]+$/.test(orderIdParam)) {
      return NextResponse.json({ error: 'INVALID_ORDER_ID' }, { status: 400 });
    }
    const orderRes = await getTrackedRazorpayOrder(orderIdParam);
    if (!orderRes.ok) {
      return NextResponse.json({ error: orderRes.error || 'DURABLE_LEDGER_UNAVAILABLE' }, { status: orderRes.status || 503 });
    }
    const order = orderRes.order;
    if (!order) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }
    if (order.payerUid !== user.uid && !user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }
    return NextResponse.json(
      {
        orderId: order.orderId,
        orderState: inferOrderState(order),
        status: order.status,
        environment: order.environment,
        expectedAmountPaise: order.expectedAmountPaise,
        refundedAmountPaise: order.refundedAmountPaise || 0,
        verifiedAt: order.verifiedAt || null,
        lastErrorDescription: order.lastErrorDescription || null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!/^[a-zA-Z0-9_\-]+$/.test(recordIdParam)) {
    return NextResponse.json({ error: 'INVALID_RECORD_ID' }, { status: 400 });
  }
  const purpose: RazorpayPurpose =
    purposeParam === 'ad' ? 'ad' : purposeParam === 'listing' ? 'listing' : 'transaction';
  const ordersRes = await findTrackedRazorpayOrdersForRecord(purpose, recordIdParam);
  if (!ordersRes.ok) {
    return NextResponse.json({ error: ordersRes.error || 'DURABLE_LEDGER_UNAVAILABLE' }, { status: ordersRes.status || 503 });
  }
  const orders = ordersRes.orders.filter(
    (o) => o.payerUid === user.uid || user.isAdmin
  );
  const latest = orders[0];
  if (!latest) {
    return NextResponse.json({ found: false, orderState: null }, { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json(
    {
      found: true,
      orderId: latest.orderId,
      orderState: inferOrderState(latest),
      status: latest.status,
      environment: latest.environment,
      expectedAmountPaise: latest.expectedAmountPaise,
      refundedAmountPaise: latest.refundedAmountPaise || 0,
      verifiedAt: latest.verifiedAt || null,
      lastErrorDescription: latest.lastErrorDescription || null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
