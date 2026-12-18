import { readObject, throttle } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  commitPaidRazorpayOrderAtomically,
  computeExpectedRazorpayAmountPaise,
  ensureDurableLedgerAvailable,
  findTrackedRazorpayOrdersForRecord,
  getTrackedRazorpayOrder,
  inferOrderState,
  razorpayApiRequest,
  RazorpayPurpose,
  upsertTrackedRazorpayOrder,
  verifyRazorpayCheckoutSignature,
} from '@/lib/razorpay-server';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';

interface RazorpayOrderResponse {
  id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  notes?: Record<string, string>;
}

interface RazorpayPaymentResponse {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  captured?: boolean;
  error_code?: string;
  error_description?: string;
}

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', verified: false, message: 'Verified student sign-in required.' },
      { status: 401 }
    );
  }

  const limited = throttle(user.uid, 'verify', 40);
  if (limited) return limited;
  const input = await readObject(req);
  if (input instanceof Response) return input;

  const auth = assertRazorpayModeAllowed();
  if (!auth.ok) {
    return NextResponse.json(
      {
        error: auth.error,
        verified: false,
        mode: auth.mode,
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
        verified: false,
        committedOnServer: false,
        reason: durableCheck.reason,
        message: durableCheck.message,
        remediation: durableCheck.remediation,
      },
      { status: 503 }
    );
  }

  try {
    const body = input as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
      recordId?: string;
      transactionId?: string;
      purpose?: RazorpayPurpose;
    };

    const orderId = (body.razorpay_order_id || '').trim();
    const paymentId = (body.razorpay_payment_id || '').trim();
    const signature = (body.razorpay_signature || '').trim();

    if (!orderId || !paymentId || !signature) {
      return NextResponse.json(
        {
          error: 'MISSING_FIELDS',
          verified: false,
          message: 'Missing Razorpay verification details.',
        },
        { status: 400 }
      );
    }

    if (
      !/^order_[A-Za-z0-9]+$/.test(orderId) ||
      !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
      !/^[a-fA-F0-9]{64}$/.test(signature)
    ) {
      return NextResponse.json(
        {
          error: 'INVALID_FORMAT',
          verified: false,
          message: 'Invalid Razorpay payment or signature format.',
        },
        { status: 400 }
      );
    }

    // 1. Timing-safe HMAC-SHA256 verification of `${orderId}|${paymentId}`
    const sigValid = verifyRazorpayCheckoutSignature({
      orderId,
      paymentId,
      signature,
      keySecret: auth.keySecret,
    });
    if (!sigValid) {
      return NextResponse.json(
        {
          error: 'INVALID_SIGNATURE',
          verified: false,
          message: 'Razorpay payment signature verification failed.',
        },
        { status: 400 }
      );
    }

    // 2. Fetch authoritative Razorpay order & payment + durable tracked order
    const [orderRes, paymentRes, trackedRes] = await Promise.all([
      razorpayApiRequest<RazorpayOrderResponse>({
        keyId: auth.keyId,
        keySecret: auth.keySecret,
        path: `/orders/${encodeURIComponent(orderId)}`,
        method: 'GET',
      }),
      razorpayApiRequest<RazorpayPaymentResponse>({
        keyId: auth.keyId,
        keySecret: auth.keySecret,
        path: `/payments/${encodeURIComponent(paymentId)}`,
        method: 'GET',
      }),
      getTrackedRazorpayOrder(orderId),
    ]);

    if (!trackedRes.ok) {
      return NextResponse.json(
        {
          error: trackedRes.error || 'DURABLE_LEDGER_UNAVAILABLE',
          verified: false,
          committedOnServer: false,
          message: 'Could not read durable payment ledger.',
        },
        { status: trackedRes.status || 503 }
      );
    }

    if (!orderRes.ok || !orderRes.data.id || !paymentRes.ok || !paymentRes.data.id) {
      return NextResponse.json(
        {
          error: 'RAZORPAY_LOOKUP_FAILED',
          verified: false,
          message:
            paymentRes.data.error?.description ||
            orderRes.data.error?.description ||
            'Could not verify payment status directly with Razorpay.',
        },
        { status: 502 }
      );
    }

    const rzpOrder = orderRes.data;
    let rzpPayment = paymentRes.data;

    if (rzpPayment.order_id !== orderId) {
      return NextResponse.json(
        {
          error: 'ORDER_PAYMENT_MISMATCH',
          verified: false,
          message: 'Payment does not belong to the specified Razorpay order.',
        },
        { status: 400 }
      );
    }

    // Resolve target OUTS11 recordId & purpose strictly from body + tracked order + Razorpay order notes
    const trackedOrder = trackedRes.order;
    const notesRecordId = rzpOrder.notes?.outs11RecordId?.trim() || '';
    const notesPurpose = rzpOrder.notes?.purpose?.trim() || '';
    const notesPayerUid = rzpOrder.notes?.payerUid?.trim() || '';
    const notesEnvironment = rzpOrder.notes?.environment?.trim() || '';

    if (notesEnvironment && notesEnvironment !== auth.mode) {
      return NextResponse.json(
        {
          error: 'ENVIRONMENT_MISMATCH',
          verified: false,
          message: 'Order environment does not match active Razorpay mode.',
        },
        { status: 400 }
      );
    }

    const requestedRecordId = (body.recordId || body.transactionId || '').trim();
    const recordId = requestedRecordId || trackedOrder?.recordId || notesRecordId;
    const purpose: RazorpayPurpose =
      body.purpose === 'ad' || body.purpose === 'listing' || body.purpose === 'transaction'
        ? body.purpose
        : trackedOrder?.purpose ||
          (notesPurpose === 'ad' || notesPurpose === 'listing' ? notesPurpose : 'transaction');

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json(
        { error: 'MISSING_RECORD_ID', verified: false, message: 'Missing OUTS11 record reference.' },
        { status: 400 }
      );
    }

    if (
      (trackedOrder && (trackedOrder.recordId !== recordId || trackedOrder.purpose !== purpose)) ||
      (notesRecordId && notesRecordId !== recordId) ||
      (notesPurpose && notesPurpose !== purpose)
    ) {
      return NextResponse.json(
        {
          error: 'RECORD_MISMATCH',
          verified: false,
          message: 'Payment order does not match this OUTS11 task or campaign.',
        },
        { status: 400 }
      );
    }

    if (
      (trackedOrder?.payerUid && trackedOrder.payerUid !== user.uid && !user.isAdmin) ||
      (notesPayerUid && notesPayerUid !== user.uid && !user.isAdmin)
    ) {
      return NextResponse.json(
        { error: 'FORBIDDEN', verified: false, message: 'Payment order belongs to a different user.' },
        { status: 403 }
      );
    }

    // 3. Fetch Firestore record & verify payer ownership + authoritative amount
    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, recordId, user.rawToken);
    if (!record) {
      return NextResponse.json(
        { error: 'NOT_FOUND', verified: false, message: 'Record not found or access denied.' },
        { status: 404 }
      );
    }

    const expectedPayer =
      purpose === 'ad' || purpose === 'listing'
        ? String(record.ownerId || '')
        : String(record.customerId || '');
    if (expectedPayer !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', verified: false, message: 'Only the paying owner can verify this payment.' },
        { status: 403 }
      );
    }

    const amountCheck = computeExpectedRazorpayAmountPaise(purpose, record);
    if (!amountCheck.ok) {
      return NextResponse.json(
        { error: 'INVALID_AMOUNT', verified: false, message: amountCheck.message },
        { status: 400 }
      );
    }
    const expectedAmountPaise = amountCheck.amountPaise;

    if (
      String(rzpPayment.currency || '').toUpperCase() !== 'INR' ||
      Number(rzpPayment.amount) !== expectedAmountPaise ||
      Number(rzpOrder.amount) !== expectedAmountPaise
    ) {
      return NextResponse.json(
        {
          error: 'AMOUNT_MISMATCH',
          verified: false,
          message: 'Paid amount does not match the server-calculated OUTS11 total.',
        },
        { status: 400 }
      );
    }

    // 4. Duplicate payment guard
    const existingForRecordRes = await findTrackedRazorpayOrdersForRecord(purpose, recordId);
    if (!existingForRecordRes.ok) {
      return NextResponse.json(
        {
          error: existingForRecordRes.error || 'DURABLE_LEDGER_UNAVAILABLE',
          verified: false,
          committedOnServer: false,
          message: 'Could not query durable payment ledger.',
        },
        { status: existingForRecordRes.status || 503 }
      );
    }

    const conflictingPaid = existingForRecordRes.orders.find((o) => {
      const s = inferOrderState(o);
      return (
        (s === 'PAID' ||
          s === 'REFUND_PENDING' ||
          s === 'PARTIALLY_REFUNDED' ||
          s === 'REFUNDED') &&
        o.paymentId &&
        o.paymentId !== paymentId
      );
    });
    if (conflictingPaid) {
      return NextResponse.json(
        {
          error: 'DUPLICATE_PAYMENT_BLOCKED',
          verified: false,
          message: 'This record already has a verified payment.',
        },
        { status: 409 }
      );
    }

    const alreadyRecordedPaymentId =
      purpose === 'listing'
        ? String(record.fundingPaymentId || '')
        : purpose === 'transaction'
          ? String(record.razorpayPaymentId || '')
          : '';
    const recordPaidStatus =
      purpose === 'listing' ? String(record.fundingStatus || '') : String(record.paymentStatus || '');
    if (
      alreadyRecordedPaymentId &&
      alreadyRecordedPaymentId !== paymentId &&
      (recordPaidStatus === 'verified' ||
        recordPaidStatus === 'sandbox_paid' ||
        recordPaidStatus === 'dev_mock_paid')
    ) {
      return NextResponse.json(
        {
          error: 'ALREADY_PAID',
          verified: false,
          message: 'This listing or order is already paid and published.',
        },
        { status: 409 }
      );
    }

    // 5. Verify Razorpay payment status and auto-capture if authorized
    if (rzpPayment.status === 'failed') {
      const nowIso = new Date().toISOString();
      await upsertTrackedRazorpayOrder({
        orderId,
        purpose,
        recordId,
        payerUid: expectedPayer || user.uid,
        expectedAmountPaise,
        currency: 'INR',
        environment: auth.mode,
        orderState: 'FAILED',
        status: 'failed',
        paymentId,
        lastErrorCode: rzpPayment.error_code,
        lastErrorDescription: rzpPayment.error_description || 'Payment failed.',
        createdAt: trackedOrder?.createdAt || nowIso,
        updatedAt: nowIso,
      });
      return NextResponse.json(
        {
          error: 'PAYMENT_FAILED',
          verified: false,
          orderState: 'FAILED',
          message: rzpPayment.error_description || 'Payment failed. Your task stays saved as a draft.',
        },
        { status: 400 }
      );
    }

    if (rzpPayment.status === 'refunded') {
      return NextResponse.json(
        {
          error: 'PAYMENT_REFUNDED',
          verified: false,
          orderState: 'REFUNDED',
          message: 'This payment has already been refunded.',
        },
        { status: 409 }
      );
    }

    if (rzpPayment.status === 'authorized') {
      const captureRes = await razorpayApiRequest<RazorpayPaymentResponse>({
        keyId: auth.keyId,
        keySecret: auth.keySecret,
        path: `/payments/${encodeURIComponent(paymentId)}/capture`,
        method: 'POST',
        body: { amount: expectedAmountPaise, currency: 'INR' },
      });
      if (captureRes.ok && captureRes.data.id) {
        rzpPayment = captureRes.data;
      } else {
        const recheck = await razorpayApiRequest<RazorpayPaymentResponse>({
          keyId: auth.keyId,
          keySecret: auth.keySecret,
          path: `/payments/${encodeURIComponent(paymentId)}`,
          method: 'GET',
        });
        if (recheck.ok && recheck.data.status === 'captured') {
          rzpPayment = recheck.data;
        } else {
          const nowIso = new Date().toISOString();
          await upsertTrackedRazorpayOrder({
            orderId,
            purpose,
            recordId,
            payerUid: expectedPayer || user.uid,
            expectedAmountPaise,
            currency: 'INR',
            environment: auth.mode,
            orderState: 'PENDING',
            status: 'pending',
            paymentId,
            createdAt: trackedOrder?.createdAt || nowIso,
            updatedAt: nowIso,
          });
          return NextResponse.json(
            {
              error: 'VERIFICATION_PENDING',
              verified: false,
              pendingVerification: true,
              orderState: 'PENDING',
              orderId,
              paymentId,
              message:
                captureRes.data.error?.description ||
                'Verification pending — payment is authorized and awaiting Razorpay capture confirmation.',
            },
            { status: 202 }
          );
        }
      }
    }

    if (rzpPayment.status === 'created') {
      const nowIso = new Date().toISOString();
      await upsertTrackedRazorpayOrder({
        orderId,
        purpose,
        recordId,
        payerUid: expectedPayer || user.uid,
        expectedAmountPaise,
        currency: 'INR',
        environment: auth.mode,
        orderState: 'PENDING',
        status: 'pending',
        paymentId,
        createdAt: trackedOrder?.createdAt || nowIso,
        updatedAt: nowIso,
      });
      return NextResponse.json(
        {
          error: 'VERIFICATION_PENDING',
          verified: false,
          pendingVerification: true,
          orderState: 'PENDING',
          orderId,
          paymentId,
          message:
            'Verification pending — awaiting Razorpay capture confirmation before publishing.',
        },
        { status: 202 }
      );
    }

    if (rzpPayment.status !== 'captured' && rzpPayment.captured !== true) {
      return NextResponse.json(
        {
          error: 'PAYMENT_NOT_CAPTURED',
          verified: false,
          orderState: 'PENDING',
          message: `Payment status is "${rzpPayment.status || 'unknown'}" and cannot publish the task yet.`,
        },
        { status: 400 }
      );
    }

    // 6. Atomically commit durable order ledger + target record in a single server transaction
    const commitRes = await commitPaidRazorpayOrderAtomically({
      orderId,
      paymentId,
      purpose,
      recordId,
      payerUid: expectedPayer || user.uid,
      expectedAmountPaise,
      environment: auth.mode,
      verifiedBy: 'checkout_verify',
      actorUid: user.uid,
      actorName: user.name || 'Student',
    });

    if (!commitRes.ok) {
      return NextResponse.json(
        {
          error: commitRes.error || 'DURABLE_LEDGER_COMMIT_FAILED',
          verified: false,
          committedOnServer: false,
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          purpose,
          recordId,
          orderId,
          paymentId,
          message: commitRes.message,
        },
        { status: commitRes.status || 503 }
      );
    }

    return NextResponse.json({
      verified: true,
      alreadyVerified: commitRes.alreadyPaid,
      committedOnServer: true,
      orderState: commitRes.order.orderState,
      mode: auth.mode,
      isTestMode: auth.isTestMode,
      isolatedTestRecord: auth.isTestMode,
      purpose,
      recordId,
      orderId,
      paymentId,
      amountPaise: expectedAmountPaise,
      fundingStatus: commitRes.nextFundingOrPayStatus,
      fundingGateway: auth.mode,
      verifiedBy: user.uid,
      verifiedAt: commitRes.order.verifiedAt || new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: 'VERIFY_ERROR', verified: false, message: 'Could not verify payment signature.' },
      { status: 500 }
    );
  }
}
