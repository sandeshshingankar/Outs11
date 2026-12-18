import { readObject } from '@/lib/request-guard';
import { allowBurst } from '@/lib/burst';
import { NextRequest, NextResponse } from 'next/server';
import {
  assertRazorpayModeAllowed,
  ensureDurableLedgerAvailable,
  processRazorpayRefund,
  RazorpayPurpose,
} from '@/lib/razorpay-server';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }
  if (!allowBurst(user.uid, 'payments/razorpay/refund', 6)) {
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
        reason: durableCheck.reason,
        message: durableCheck.message,
        remediation: durableCheck.remediation,
      },
      { status: 503 }
    );
  }

  try {
    const body = input as {
      recordId?: string;
      purpose?: RazorpayPurpose;
      paymentId?: string;
      orderId?: string;
      amountPaise?: number;
      reason?: string;
    };

    const recordId = (body.recordId || '').trim();
    const purpose: RazorpayPurpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';
    const reason = (body.reason || 'Requested cancellation/dispute refund').trim().slice(0, 300);

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json(
        { error: 'INVALID_ID', message: 'Valid record ID is required for refund.' },
        { status: 400 }
      );
    }

    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, recordId, user.rawToken);
    if (!record) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Record not found or access denied.' },
        { status: 404 }
      );
    }

    const allowedParticipant =
      purpose === 'transaction'
        ? Array.isArray(record.participantIds) && record.participantIds.includes(user.uid)
        : String(record.ownerId || '') === user.uid;
    if (!allowedParticipant && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'You are not authorized to refund this record.' },
        { status: 403 }
      );
    }

    const paymentId =
      (body.paymentId || '').trim() ||
      (purpose === 'listing'
        ? String(record.fundingPaymentId || '')
        : String(record.razorpayPaymentId || ''));
    const orderId =
      (body.orderId || '').trim() ||
      (purpose === 'listing'
        ? String(record.fundingOrderId || '')
        : String(record.razorpayOrderId || ''));

    const maxRecordPaise =
      purpose === 'ad'
        ? Number(record.totalPaise || 0)
        : Number(record.customerTotalPaise || 0);
    const requestedPartial =
      typeof body.amountPaise === 'number' && Number.isFinite(body.amountPaise) && body.amountPaise > 0
        ? Math.round(body.amountPaise)
        : undefined;

    const outcome = await processRazorpayRefund({
      purpose,
      recordId,
      paymentId: paymentId || undefined,
      orderId: orderId || undefined,
      amountPaise: requestedPartial || maxRecordPaise,
      reason,
      actorUid: user.uid,
      actorName: user.name,
    });

    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: outcome.error || 'REFUND_FAILED',
          orderState: outcome.orderState,
          refundId: outcome.refundId,
          refundStatus: outcome.refundStatus,
          committedOnServer: outcome.committedOnServer,
          message: outcome.message,
        },
        { status: outcome.httpStatus || 502 }
      );
    }

    const firestoreStatus =
      outcome.orderState === 'REFUNDED'
        ? auth.isTestMode
          ? 'sandbox_refunded'
          : 'refunded'
        : 'refund_processing';

    return NextResponse.json({
      ok: true,
      committedOnServer: outcome.committedOnServer,
      refundId: outcome.refundId,
      orderState: outcome.orderState,
      status: firestoreStatus,
      refundStatus: firestoreStatus,
      refundAmountPaise: outcome.refundAmountPaise,
      totalRefundedPaise: outcome.totalRefundedPaise,
      mode: auth.mode,
      isTestMode: auth.isTestMode,
      message: outcome.message,
    });
  } catch {
    return NextResponse.json(
      { error: 'REFUND_ERROR', message: 'Could not process Razorpay refund.' },
      { status: 500 }
    );
  }
}
