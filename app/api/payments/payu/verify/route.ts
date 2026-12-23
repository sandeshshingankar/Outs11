import { NextRequest, NextResponse } from 'next/server';
import {
  applyVerifiedPayuOrderToRecord,
  createPayuSettlementProof,
  findPayuOrdersForRecord,
  getTrackedPayuOrder,
  PayuOrderPurpose,
  saveTrackedPayuOrder,
  verifyPayuTransactionByTxnId,
} from '@/lib/payu-server';
import { readObject, throttle } from '@/lib/request-guard';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

const VALID_PURPOSES = new Set<PayuOrderPurpose>(['listing', 'transaction', 'ad']);

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified sign-in is required.' },
      { status: 401 }
    );
  }

  const limited = throttle(user.uid, 'payu_verify', 30);
  if (limited) return limited;

  const input = await readObject(req);
  if (input instanceof Response) return input;

  const purpose = String(input.purpose || '') as PayuOrderPurpose;
  const recordId = String(input.recordId || '').trim();
  const txnid = typeof input.txnid === 'string' ? input.txnid.trim() : '';

  if (!VALID_PURPOSES.has(purpose) || !/^[a-zA-Z0-9_-]{1,128}$/.test(recordId)) {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Valid purpose and recordId are required.' },
      { status: 400 }
    );
  }

  let order = txnid ? await getTrackedPayuOrder(txnid) : null;
  if (!order) {
    const matches = await findPayuOrdersForRecord(purpose, recordId);
    order = matches[0] || null;
  }

  if (!order || order.purpose !== purpose || order.recordId !== recordId) {
    return NextResponse.json({
      status: 'unpaid',
      message: 'No PayU payment attempt found for this record yet.',
    });
  }

  if (order.payerUid !== user.uid && !user.isAdmin) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: 'Access denied to this payment record.' },
      { status: 403 }
    );
  }

  const isTestMode = order.environment === 'payu_test';
  const fundingStatus = isTestMode ? 'sandbox_paid' : 'verified';

  if (order.status === 'paid' || order.status === 'refunded' || order.status === 'refund_processing') {
    const committedOnServer = await applyVerifiedPayuOrderToRecord(order);
    return NextResponse.json({
      status: 'verified',
      message: isTestMode
        ? 'PayU Test Mode payment verified (isolated sandbox — no real money charged).'
        : 'PayU payment verified.',
      data: {
        orderId: order.orderId,
        paymentId: order.paymentId || '',
        mode: order.environment,
        isTestMode,
        fundingStatus,
        amountPaise: order.expectedAmountPaise,
        committedOnServer,
        settlementProofToken: createPayuSettlementProof(order),
        alreadyVerified: true,
      },
    });
  }

  const s2s = await verifyPayuTransactionByTxnId(order.orderId);
  const nowIso = new Date().toISOString();

  if (s2s.ok && s2s.status === 'success') {
    if (s2s.amountPaise !== order.expectedAmountPaise) {
      return NextResponse.json(
        {
          status: 'failed',
          message: 'Payment amount mismatch detected. Contact support with your transaction ID.',
        },
        { status: 400 }
      );
    }

    const updated = {
      ...order,
      status: 'paid' as const,
      orderState: 'PAID' as const,
      paymentId: s2s.mihpayid || order.paymentId,
      bankRefNum: s2s.bankRefNum || order.bankRefNum,
      paymentMode: s2s.mode || order.paymentMode,
      verifiedBy: 'verify_api' as const,
      verifiedAt: nowIso,
      updatedAt: nowIso,
    };
    await saveTrackedPayuOrder(updated);
    const committedOnServer = await applyVerifiedPayuOrderToRecord(updated);

    return NextResponse.json({
      status: 'verified',
      message: isTestMode
        ? 'PayU Test Mode payment verified (isolated sandbox — no real money charged).'
        : 'PayU payment verified.',
      data: {
        orderId: updated.orderId,
        paymentId: updated.paymentId || '',
        mode: updated.environment,
        isTestMode,
        fundingStatus,
        amountPaise: updated.expectedAmountPaise,
        committedOnServer,
        settlementProofToken: createPayuSettlementProof(updated),
      },
    });
  }

  if (s2s.ok && s2s.status === 'failure') {
    await saveTrackedPayuOrder({
      ...order,
      status: 'failed',
      orderState: 'FAILED',
      lastErrorDescription: s2s.errorMessage || 'Payment failed at PayU.',
      updatedAt: nowIso,
    });
    return NextResponse.json({
      status: 'failed',
      message: s2s.errorMessage || 'Payment was not completed. Your draft is saved and you can retry safely.',
    });
  }

  return NextResponse.json({
    status: 'pending',
    message: 'Payment verification pending. Allow up to 8 working hours. Do not pay again. Check Payments & History or contact Support.',
  });
}
