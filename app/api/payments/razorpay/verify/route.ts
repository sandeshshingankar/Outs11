import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  computeExpectedRazorpayAmountPaise,
  findTrackedRazorpayOrdersForRecord,
  getTrackedRazorpayOrder,
  inferOrderState,
  razorpayApiRequest,
  RazorpayPurpose,
  upsertTrackedRazorpayOrder,
  verifyRazorpayCheckoutSignature,
} from '@/lib/razorpay-server';
import {
  commitFirestoreDocWriteDetailed,
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import { TransactionState } from '@/lib/transactions';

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

  try {
    const body = (await req.json()) as {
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

    // 2. Fetch authoritative Razorpay order & payment from Razorpay API
    const [orderRes, paymentRes] = await Promise.all([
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
    ]);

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
    const trackedOrder = getTrackedRazorpayOrder(orderId);
    const notesRecordId = rzpOrder.notes?.outs11RecordId?.trim() || '';
    const notesPurpose = rzpOrder.notes?.purpose?.trim() || '';
    const notesPayerUid = rzpOrder.notes?.payerUid?.trim() || '';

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

    if (notesPayerUid && notesPayerUid !== user.uid && !user.isAdmin) {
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
    const existingForRecord = findTrackedRazorpayOrdersForRecord(purpose, recordId);
    const conflictingPaid = existingForRecord.find((o) => {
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

    if (rzpPayment.status !== 'captured') {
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

    const nowIso = new Date().toISOString();
    const alreadyIdempotent =
      trackedOrder && inferOrderState(trackedOrder) === 'PAID' && trackedOrder.paymentId === paymentId;

    await upsertTrackedRazorpayOrder({
      orderId,
      purpose,
      recordId,
      payerUid: expectedPayer || user.uid,
      expectedAmountPaise,
      currency: 'INR',
      environment: auth.mode,
      orderState: 'PAID',
      status: 'paid',
      paymentId,
      verifiedBy: 'checkout_verify',
      verifiedAt: trackedOrder?.verifiedAt || nowIso,
      refundStatus: trackedOrder?.refundStatus || 'none',
      createdAt: trackedOrder?.createdAt || nowIso,
      updatedAt: nowIso,
    });

    // 6. Isolate test-mode records from public marketplace activity & persist on server
    const nextFundingOrPayStatus = auth.isTestMode ? 'sandbox_paid' : 'verified';
    let commitOutcome = { ok: false, status: 500, errorStatus: 'UNKNOWN', message: '' } as {
      ok: boolean;
      status: number;
      errorStatus?: string;
      message?: string;
    };

    if (purpose === 'listing') {
      commitOutcome = await commitFirestoreDocWriteDetailed({
        docPath: `listings/${recordId}`,
        mode: 'update',
        idToken: user.rawToken,
        fields: {
          status: 'open',
          isPublic: !auth.isTestMode,
          fundingStatus: nextFundingOrPayStatus,
          fundingGateway: auth.mode,
          fundingOrderId: orderId,
          fundingPaymentId: paymentId,
        },
        updateMaskFields: [
          'status',
          'isPublic',
          'fundingStatus',
          'fundingGateway',
          'fundingOrderId',
          'fundingPaymentId',
          'updatedAt',
        ],
        serverTimestampFields: ['updatedAt'],
      }).catch(() => ({ ok: false, status: 502, errorStatus: 'FIRESTORE_COMMIT_FAILED' }));
    } else if (purpose === 'transaction') {
      const existingHistory = Array.isArray(record.history)
        ? (record.history as Array<Record<string, unknown>>)
        : [];
      const alreadyVerifiedInTx =
        String(record.state || '') === 'In Progress' &&
        String(record.razorpayPaymentId || '') === paymentId;

      if (alreadyVerifiedInTx) {
        commitOutcome = { ok: true, status: 200 };
      } else {
        const nextHistory = [
          ...existingHistory,
          {
            state: 'Payment Verified' as TransactionState,
            actorId: user.uid,
            actorName: user.name || 'Student',
            note: `Razorpay payment verified (${paymentId})`,
            timestamp: nowIso,
          },
          {
            state: 'In Progress' as TransactionState,
            actorId: user.uid,
            actorName: user.name || 'Student',
            note: auth.isTestMode
              ? 'Razorpay Test Mode verified (isolated) — work started'
              : 'Escrow verified — work started',
            timestamp: nowIso,
          },
        ].slice(-32);

        commitOutcome = await commitFirestoreDocWriteDetailed({
          docPath: `transactions/${recordId}`,
          mode: 'update',
          idToken: user.rawToken,
          fields: {
            state: 'In Progress',
            paymentGateway: auth.mode,
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
            paymentStatus: nextFundingOrPayStatus,
            history: nextHistory,
          },
          updateMaskFields: [
            'state',
            'paymentGateway',
            'razorpayOrderId',
            'razorpayPaymentId',
            'paymentStatus',
            'history',
            'updatedAt',
          ],
          serverTimestampFields: ['updatedAt'],
        }).catch(() => ({ ok: false, status: 502, errorStatus: 'FIRESTORE_COMMIT_FAILED' }));
      }
    } else if (purpose === 'ad') {
      commitOutcome = await commitFirestoreDocWriteDetailed({
        docPath: `adCampaigns/${recordId}`,
        mode: 'update',
        idToken: user.rawToken,
        fields: {
          paymentMode: auth.mode,
          paymentStatus: nextFundingOrPayStatus,
          status: auth.isTestMode ? 'paused' : 'active',
        },
        updateMaskFields: ['paymentMode', 'paymentStatus', 'status', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
      }).catch(() => ({ ok: false, status: 502, errorStatus: 'FIRESTORE_COMMIT_FAILED' }));
    }

    if (!commitOutcome.ok) {
      return NextResponse.json(
        {
          error: 'DATABASE_PERSISTENCE_FAILED',
          verified: true,
          committedOnServer: false,
          orderState: 'PAID',
          firestoreStatus: commitOutcome.errorStatus || 'COMMIT_FAILED',
          mode: auth.mode,
          isTestMode: auth.isTestMode,
          purpose,
          recordId,
          orderId,
          paymentId,
          message:
            'Razorpay Test payment was verified, but saving the update to Firestore failed. We never fake persistence — please retry.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      verified: true,
      alreadyVerified: Boolean(alreadyIdempotent),
      committedOnServer: true,
      orderState: 'PAID',
      mode: auth.mode,
      isTestMode: auth.isTestMode,
      isolatedTestRecord: auth.isTestMode,
      purpose,
      recordId,
      orderId,
      paymentId,
      amountPaise: expectedAmountPaise,
      fundingStatus: nextFundingOrPayStatus,
      fundingGateway: auth.mode,
      verifiedBy: user.uid,
      verifiedAt: nowIso,
    });
  } catch {
    return NextResponse.json(
      { error: 'VERIFY_ERROR', verified: false, message: 'Could not verify payment signature.' },
      { status: 500 }
    );
  }
}
