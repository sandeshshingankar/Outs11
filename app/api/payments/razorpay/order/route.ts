import { NextRequest, NextResponse } from 'next/server';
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
  if (!gw.configured) {
    return NextResponse.json(
      {
        error: 'RAZORPAY_NOT_CONFIGURED',
        configured: false,
        mode: gw.mode,
        devMockEnabled: gw.devMockEnabled,
        livePaymentsEnabled: gw.livePaymentsEnabled,
        message: gw.message,
      },
      { status: 503 }
    );
  }

  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

  try {
    const body = (await req.json()) as {
      transactionId?: string;
      purpose?: 'transaction' | 'ad' | 'listing';
    };
    const txId = (body.transactionId || '').trim();
    const purpose =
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

    const amountPaise =
      purpose === 'ad'
        ? Number(record.totalPaise || 0)
        : Number(record.customerTotalPaise || 0);

    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return NextResponse.json(
        { error: 'INVALID_AMOUNT', message: 'Order amount must be at least ₹1 (100 paise).' },
        { status: 400 }
      );
    }

    const authBasic = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authBasic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(amountPaise),
        currency: 'INR',
        receipt: `outs11_${txId.slice(0, 32)}`,
        notes: {
          outs11RecordId: txId,
          purpose: body.purpose || 'transaction',
          payerUid: user.uid,
        },
      }),
    });

    const rzpJson = (await rzpRes.json()) as { id?: string; error?: { description?: string } };
    if (!rzpRes.ok || !rzpJson.id) {
      return NextResponse.json(
        {
          error: 'RAZORPAY_ORDER_FAILED',
          message: rzpJson.error?.description || 'Failed to create Razorpay order.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      configured: true,
      mode: gw.mode,
      keyId,
      orderId: rzpJson.id,
      amountPaise: Math.round(amountPaise),
      currency: 'INR',
    });
  } catch {
    return NextResponse.json(
      { error: 'ORDER_ERROR', message: 'Unexpected error creating payment order.' },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json(getPaymentGatewayConfig());
}
