import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified sign-in required.' },
      { status: 401 }
    );
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET || '';
  if (!keySecret) {
    return NextResponse.json(
      {
        error: 'RAZORPAY_NOT_CONFIGURED',
        verified: false,
        message: 'Razorpay key secret is not configured. Payment cannot be verified.',
      },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };

    const orderId = (body.razorpay_order_id || '').trim();
    const paymentId = (body.razorpay_payment_id || '').trim();
    const signature = (body.razorpay_signature || '').trim();

    if (!orderId || !paymentId || !signature) {
      return NextResponse.json(
        { error: 'MISSING_FIELDS', verified: false, message: 'Missing Razorpay signature fields.' },
        { status: 400 }
      );
    }

    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    const isValid =
      sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    if (!isValid) {
      return NextResponse.json(
        { error: 'INVALID_SIGNATURE', verified: false, message: 'Razorpay payment signature verification failed.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      verified: true,
      orderId,
      paymentId,
      verifiedBy: user.uid,
      verifiedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: 'VERIFY_ERROR', verified: false, message: 'Could not verify payment signature.' },
      { status: 500 }
    );
  }
}
