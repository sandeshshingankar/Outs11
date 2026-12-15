import { NextRequest, NextResponse } from 'next/server';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import { recordTrackedOrderRefund, UpiOrderPurpose } from '@/lib/upi-gateway';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      recordId?: string;
      purpose?: UpiOrderPurpose;
      reason?: string;
    };
    const recordId = (body.recordId || '').trim();
    const purpose: UpiOrderPurpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';
    const reason = (body.reason || 'Cancelled before completion').trim().slice(0, 300);

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 });
    }

    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, recordId, user.rawToken);
    if (!record) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    const allowedParticipant =
      purpose === 'transaction'
        ? Array.isArray(record.participantIds) && record.participantIds.includes(user.uid)
        : String(record.ownerId || '') === user.uid;

    if (!allowedParticipant && !user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const orderId =
      purpose === 'listing'
        ? record.fundingOrderId
          ? String(record.fundingOrderId)
          : undefined
        : record.razorpayOrderId
          ? String(record.razorpayOrderId)
          : undefined;

    const fallbackAmountPaise =
      purpose === 'ad'
        ? Number(record.totalPaise || 0)
        : Number(record.customerTotalPaise || 0);

    const outcome = await recordTrackedOrderRefund({
      purpose,
      recordId,
      orderId,
      fallbackFundingGateway: String(record.paymentGateway || record.fundingGateway || ''),
      fallbackAmountPaise,
      reason,
    });

    if (outcome.alreadyRefunded) {
      return NextResponse.json(
        {
          error: 'DUPLICATE_REFUND_BLOCKED',
          message: outcome.message,
          refundStatus: outcome.refundStatus,
          refundId: outcome.refundId,
        },
        { status: 409 }
      );
    }

    return NextResponse.json(outcome);
  } catch {
    return NextResponse.json(
      { error: 'REFUND_ERROR', message: 'Could not process refund request.' },
      { status: 500 }
    );
  }
}
