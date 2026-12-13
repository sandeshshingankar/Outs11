import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { calculateCommissionQuote, PricingModule } from '@/lib/commission';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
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

  const gw = getPaymentGatewayConfig();
  if (process.env.NODE_ENV === 'production' || !gw.devMockEnabled) {
    return NextResponse.json(
      {
        error: 'DEV_MOCK_DISABLED',
        message:
          'Development mock payment mode is only available in non-production environments when live/test Razorpay credentials are not configured.',
      },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      transactionId?: string;
      purpose?: 'transaction' | 'ad' | 'listing';
      action?: 'pay' | 'refund';
    };

    const recordId = (body.transactionId || '').trim();
    const purpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';
    const action = body.action === 'refund' ? 'refund' : 'pay';

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json(
        { error: 'INVALID_ID', message: 'Valid listing, transaction, or campaign ID is required.' },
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

    const expectedPayer =
      purpose === 'ad' || purpose === 'listing'
        ? String(record.ownerId || '')
        : String(record.customerId || '');
    if (expectedPayer !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the paying user or an admin can simulate dev mock payment.' },
        { status: 403 }
      );
    }

    const quote =
      purpose === 'ad'
        ? calculateCommissionQuote({
            module: 'Ads',
            days: Number(record.days || 1),
          })
        : calculateCommissionQuote({
            module: (String(record.category || 'Tasks') as PricingModule) || 'Tasks',
            baseAmountPaise: Number(record.baseAmountPaise || 0),
          });

    const mockOrderId = `dev_mock_order_${crypto.randomBytes(6).toString('hex')}`;
    const mockPaymentId = `dev_mock_pay_${crypto.randomBytes(6).toString('hex')}`;
    const paymentStatus = action === 'refund' ? 'dev_mock_refunded' : 'dev_mock_paid';

    return NextResponse.json({
      isMock: true,
      isRealFinancialTransaction: false,
      paymentGateway: 'dev_mock',
      paymentStatus,
      mockOrderId,
      mockPaymentId,
      quote,
      warning:
        'DEV MOCK PAYMENT ONLY — No real money was charged, escrowed, or verified through a regulated payment gateway.',
      simulatedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: 'DEV_MOCK_ERROR', message: 'Could not simulate development mock checkout.' },
      { status: 500 }
    );
  }
}
