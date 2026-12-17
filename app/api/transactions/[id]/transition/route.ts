import { NextRequest, NextResponse } from 'next/server';
import {
  ActorRole,
  canTransitionTransaction,
  TransactionState,
} from '@/lib/transactions';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import { findTrackedRazorpayOrdersForRecord, inferOrderState } from '@/lib/razorpay-server';
import { verifySettlementProofToken } from '@/lib/upi-gateway';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || !/^[a-zA-Z0-9_\-]+$/.test(id)) {
    return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 });
  }

  try {
    const body = (await req.json()) as {
      nextState?: TransactionState;
      note?: string;
      isDevMock?: boolean;
      settlementProofToken?: string;
    };
    const nextState = body.nextState;
    if (!nextState) {
      return NextResponse.json({ error: 'MISSING_STATE' }, { status: 400 });
    }

    const tx = await fetchFirestoreDocAsUser('transactions', id, user.rawToken);
    if (!tx) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    const currentState = tx.state as TransactionState;
    const customerId = String(tx.customerId || '');
    const providerId = String(tx.providerId || '');
    const isFreePartner =
      tx.category === 'Partner' && Number(tx.baseAmountPaise || 0) === 0;

    let actorRole: ActorRole | null = null;
    if (user.isAdmin) actorRole = 'admin';
    else if (user.uid === customerId) actorRole = 'customer';
    else if (user.uid === providerId) actorRole = 'provider';

    if (!actorRole) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const verifiedProof = body.settlementProofToken
      ? verifySettlementProofToken(body.settlementProofToken, {
          recordId: id,
          purpose: 'transaction',
          payerUid: customerId,
        })
      : null;

    const isLiveProofValid = Boolean(
      verifiedProof &&
        verifiedProof.environment === 'live' &&
        !verifiedProof.isTest &&
        verifiedProof.amountPaise === Number(tx.customerTotalPaise || 0)
    );

    const isTestOrMockProofValid = Boolean(
      verifiedProof &&
        (verifiedProof.isTest || verifiedProof.environment !== 'live') &&
        verifiedProof.amountPaise === Number(tx.customerTotalPaise || 0)
    );

    const txGateway = String(tx.paymentGateway || '');
    const isPaymentOrRefundState =
      nextState === 'Payment Verified' ||
      (currentState === 'Awaiting Payment' && nextState === 'In Progress') ||
      nextState === 'Refund Processing' ||
      nextState === 'Refunded';

    let hasVerifiedTestOrder = false;
    let hasRefundedTestOrder = false;

    if (isPaymentOrRefundState && txGateway === 'razorpay_test') {
      const trackedRes = await findTrackedRazorpayOrdersForRecord('transaction', id);
      if (!trackedRes.ok) {
        return NextResponse.json(
          { error: trackedRes.error || 'DURABLE_LEDGER_UNAVAILABLE' },
          { status: trackedRes.status || 503 }
        );
      }
      hasVerifiedTestOrder = trackedRes.orders.some(
        (o) => o.environment === 'razorpay_test' && inferOrderState(o) === 'PAID'
      );
      hasRefundedTestOrder = trackedRes.orders.some(
        (o) => o.environment === 'razorpay_test' && inferOrderState(o) === 'REFUNDED'
      );
    }

    const isSandboxOrTestRefundCompletion =
      body.isDevMock === true &&
      nextState === 'Refunded' &&
      ((txGateway === 'razorpay_test' &&
        (hasRefundedTestOrder || String(tx.paymentStatus || '') === 'sandbox_refunded')) ||
        txGateway === 'upi_gateway_sandbox' ||
        txGateway === 'dev_mock');

    const isDevMockAllowed =
      (process.env.NODE_ENV !== 'production' &&
        body.isDevMock === true &&
        (txGateway === 'dev_mock' ||
          (currentState === 'Awaiting Payment' && nextState === 'In Progress'))) ||
      (txGateway === 'razorpay_test' &&
        hasVerifiedTestOrder &&
        currentState === 'Awaiting Payment' &&
        nextState === 'In Progress') ||
      isSandboxOrTestRefundCompletion ||
      isTestOrMockProofValid;

    const verdict = canTransitionTransaction({
      from: currentState,
      to: nextState,
      role: actorRole,
      isFreePartner,
      isDevMock: isDevMockAllowed,
      hasVerifiedPaymentProof: isLiveProofValid,
    });

    if (!verdict.ok) {
      return NextResponse.json(
        { error: 'INVALID_TRANSITION', message: verdict.reason },
        { status: 400 }
      );
    }

    return NextResponse.json({
      allowed: true,
      from: currentState,
      to: nextState,
      actorRole,
      historyEntry: {
        state: nextState,
        actorId: user.uid,
        actorName: user.name,
        note: (body.note || `Moved to ${nextState}`).slice(0, 240),
        timestamp: new Date().toISOString(),
      },
    });
  } catch {
    return NextResponse.json({ error: 'TRANSITION_ERROR' }, { status: 500 });
  }
}
