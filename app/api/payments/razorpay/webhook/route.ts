import { NextRequest, NextResponse } from 'next/server';
import { cleanEnvSecret } from '@/lib/payment-config';
import {
  applyRazorpayWebhookEvent,
  RazorpayWebhookPayload,
  verifyRazorpayWebhookSignature,
} from '@/lib/razorpay-server';
import { probeBackendFirestoreAccess } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const webhookSecret = cleanEnvSecret(process.env.RAZORPAY_WEBHOOK_SECRET);
  if (!webhookSecret) {
    return NextResponse.json(
      {
        error: 'WEBHOOK_NOT_CONFIGURED',
        message: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
      },
      { status: 503 }
    );
  }

  const signature = (req.headers.get('x-razorpay-signature') || '').trim();
  const eventId = (req.headers.get('x-razorpay-event-id') || '').trim();
  const rawBody = await req.text();

  if (!verifyRazorpayWebhookSignature({ signature, rawBody, webhookSecret })) {
    return NextResponse.json(
      {
        error: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Razorpay webhook signature validation failed.',
      },
      { status: 400 }
    );
  }

  if (!eventId || eventId.length < 4 || eventId.length > 128 || !/^[a-zA-Z0-9_\-.:]+$/.test(eventId)) {
    return NextResponse.json(
      {
        error: 'MISSING_EVENT_ID',
        message: 'Valid x-razorpay-event-id header is required for persistent idempotency.',
      },
      { status: 400 }
    );
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    return NextResponse.json(
      { error: 'INVALID_JSON', message: 'Webhook body must be valid JSON.' },
      { status: 400 }
    );
  }

  const allowLive = cleanEnvSecret(process.env.OUTS11_ALLOW_LIVE_PAYMENTS) === 'true';

  try {
    const result = await applyRazorpayWebhookEvent({
      eventId,
      parsed,
      allowLive,
    });

    const backendDbAccess = await probeBackendFirestoreAccess();

    return NextResponse.json(
      {
        status: result.status,
        duplicate: result.duplicate,
        eventId: result.eventId,
        event: result.event,
        orderId: result.orderId,
        orderState: result.orderState,
        refundedAmountPaise: result.refundedAmountPaise,
        ledgerPersisted: result.status === 'accepted' || result.status === 'already_processed',
        firestoreSynced: false,
        firestoreSyncBlocked: !backendDbAccess.available,
        firestoreBlocker: backendDbAccess.available
          ? 'ADMIN_SDK_UNCONFIGURED'
          : backendDbAccess.reason,
        error: result.error,
        message: result.message,
      },
      { status: result.httpStatus }
    );
  } catch {
    return NextResponse.json(
      {
        error: 'WEBHOOK_PROCESSING_ERROR',
        message: 'Could not atomically process webhook event.',
      },
      { status: 500 }
    );
  }
}
