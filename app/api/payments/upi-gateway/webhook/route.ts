import { NextRequest, NextResponse } from 'next/server';
import { getUpiGatewayCredentials } from '@/lib/payment-config';
import {
  applyVerifiedWebhookEvent,
  verifyUpiGatewayWebhookSignature,
  WebhookEventPayload,
} from '@/lib/upi-gateway';

export async function POST(req: NextRequest) {
  const creds = getUpiGatewayCredentials();
  const liveWebhookSecret = (
    creds?.webhookSecret ||
    process.env.UPI_GATEWAY_WEBHOOK_SECRET ||
    ''
  ).trim();
  const sandboxWebhookSecret = (
    creds?.sandboxWebhookSecret ||
    process.env.UPI_GATEWAY_SANDBOX_WEBHOOK_SECRET ||
    ''
  ).trim();

  if (!liveWebhookSecret && !sandboxWebhookSecret) {
    return NextResponse.json(
      {
        error: 'WEBHOOK_NOT_CONFIGURED',
        message: 'UPI_GATEWAY_WEBHOOK_SECRET is not configured on the server.',
      },
      { status: 503 }
    );
  }

  const signatureHeader = req.headers.get('x-signature');
  const rawBody = await req.text();

  const liveSigCheck = liveWebhookSecret
    ? verifyUpiGatewayWebhookSignature({
        signatureHeader,
        rawBody,
        secret: liveWebhookSecret,
      })
    : { ok: false, reason: 'Live secret not configured.' };

  const sandboxSigCheck =
    !liveSigCheck.ok && sandboxWebhookSecret
      ? verifyUpiGatewayWebhookSignature({
          signatureHeader,
          rawBody,
          secret: sandboxWebhookSecret,
        })
      : { ok: false, reason: liveSigCheck.reason };

  if (!liveSigCheck.ok && !sandboxSigCheck.ok) {
    return NextResponse.json(
      { error: 'INVALID_WEBHOOK_SIGNATURE', message: liveSigCheck.reason || sandboxSigCheck.reason },
      { status: 401 }
    );
  }

  let payload: WebhookEventPayload;
  try {
    payload = JSON.parse(rawBody) as WebhookEventPayload;
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  // Prevent sandbox webhook secret from mutating live production orders
  if (!liveSigCheck.ok && sandboxSigCheck.ok) {
    const isPayloadSandbox = payload.test === true || payload.environment === 'sandbox';
    if (!isPayloadSandbox) {
      return NextResponse.json(
        {
          error: 'WEBHOOK_ENVIRONMENT_MISMATCH',
          message: 'Sandbox webhook secret cannot authorize non-sandbox payment events.',
        },
        { status: 403 }
      );
    }
  }

  const result = applyVerifiedWebhookEvent({
    payload,
    headerEventName: req.headers.get('x-event'),
    headerEventId: req.headers.get('x-event-id'),
  });

  if (result.outcome === 'missing_event_id') {
    return NextResponse.json(
      { error: 'MISSING_EVENT_ID', message: 'Webhook event_id is required for idempotency.' },
      { status: 400 }
    );
  }

  if (result.outcome === 'already_processed') {
    return NextResponse.json({
      status: 'already_processed',
      event: result.eventName,
      event_id: result.eventId,
    });
  }

  if (result.outcome === 'order_not_found') {
    return NextResponse.json(
      { error: 'ORDER_NOT_FOUND', event_id: result.eventId },
      { status: 404 }
    );
  }

  if (result.outcome === 'amount_mismatch' || result.outcome === 'reference_mismatch') {
    return NextResponse.json(
      {
        error: result.outcome.toUpperCase(),
        message: 'Webhook amount or client_order_id did not match the server order record.',
      },
      { status: 400 }
    );
  }

  if (result.outcome === 'stale_sequence') {
    return NextResponse.json({
      status: 'ignored_out_of_order',
      event: result.eventName,
      event_id: result.eventId,
      order_id: result.order?.orderId,
    });
  }

  return NextResponse.json({
    status: 'processed',
    event: result.eventName,
    event_id: result.eventId,
    order_id: result.order?.orderId,
    order_status: result.order?.status,
  });
}
