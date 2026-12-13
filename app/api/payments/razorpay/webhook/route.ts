import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

const processedWebhookIds = new Set<string>();

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  if (!webhookSecret) {
    return NextResponse.json(
      {
        error: 'WEBHOOK_NOT_CONFIGURED',
        message: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
      },
      { status: 503 }
    );
  }

  const signature = req.headers.get('x-razorpay-signature') || '';
  const rawBody = await req.text();

  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return NextResponse.json({ error: 'INVALID_WEBHOOK_SIGNATURE' }, { status: 400 });
  }

  try {
    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; status?: string } };
        refund?: { entity?: { id?: string; payment_id?: string; status?: string } };
      };
    };

    const eventKey = `${event.event || 'unknown'}:${
      event.payload?.payment?.entity?.id || event.payload?.refund?.entity?.id || ''
    }`;

    if (processedWebhookIds.has(eventKey)) {
      return NextResponse.json({ status: 'already_processed', eventKey });
    }
    processedWebhookIds.add(eventKey);

    return NextResponse.json({
      status: 'accepted',
      event: event.event,
      eventKey,
    });
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }
}
