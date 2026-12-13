import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const gw = getPaymentGatewayConfig();
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!gw.configured || !keyId || !keySecret) {
    return NextResponse.json(
      {
        error: 'RAZORPAY_NOT_CONFIGURED',
        mode: gw.mode,
        message: gw.message,
      },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      paymentId?: string;
      amountPaise?: number;
      reason?: string;
    };
    const paymentId = (body.paymentId || '').trim();
    if (!paymentId) {
      return NextResponse.json({ error: 'MISSING_PAYMENT_ID' }, { status: 400 });
    }

    const authBasic = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authBasic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: body.amountPaise ? Math.round(body.amountPaise) : undefined,
        notes: {
          reason: (body.reason || 'Requested cancellation/dispute refund').slice(0, 200),
          initiatedBy: user.uid,
        },
      }),
    });

    const data = (await rzpRes.json()) as { id?: string; status?: string; error?: { description?: string } };
    if (!rzpRes.ok || !data.id) {
      return NextResponse.json(
        { error: 'REFUND_FAILED', message: data.error?.description || 'Razorpay refund failed.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      refundId: data.id,
      status: data.status || 'processed',
    });
  } catch {
    return NextResponse.json({ error: 'REFUND_ERROR' }, { status: 500 });
  }
}
