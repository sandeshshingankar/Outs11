import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPayuCredentials } from '@/lib/payment-config';
import {
  applyVerifiedPayuOrderToRecord,
  getTrackedPayuOrder,
  parsePayuAmountToPaise,
  recordPayuWebhookEvent,
  saveTrackedPayuOrder,
  verifyPayuResponseHash,
  verifyPayuTransactionByTxnId,
} from '@/lib/payu-server';
import { boundedBody } from '@/lib/request-guard';

export const dynamic = 'force-dynamic';

async function parseWebhookBody(req: NextRequest): Promise<Record<string, string> | null> {
  const blob = await boundedBody(req, 64 * 1024);
  if (blob instanceof Response) return null;
  const rawText = await blob.text();
  if (!rawText.trim()) return null;

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  const out: Record<string, string> = {};

  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          out[k] = String(v);
        }
      }
      return out;
    } catch {
      return null;
    }
  }

  const sp = new URLSearchParams(rawText);
  sp.forEach((v, k) => {
    out[k] = v;
  });
  return Object.keys(out).length > 0 ? out : null;
}

export async function POST(req: NextRequest) {
  const { credentials } = getPayuCredentials();
  if (!credentials) {
    return NextResponse.json(
      { error: 'PAYU_NOT_CONFIGURED', message: 'PayU credentials are not configured.' },
      { status: 503 }
    );
  }

  const fields = await parseWebhookBody(req);
  if (!fields) {
    return NextResponse.json({ error: 'INVALID_WEBHOOK_BODY' }, { status: 400 });
  }

  const txnid = (fields.txnid || '').trim();
  const receivedKey = (fields.key || '').trim();
  const receivedStatus = (fields.status || '').trim().toLowerCase();
  const receivedHash = (fields.hash || '').trim();
  const amount = (fields.amount || '').trim();

  if (!txnid || !receivedHash || !receivedStatus || receivedKey !== credentials.key) {
    return NextResponse.json({ error: 'INVALID_SIGNATURE' }, { status: 401 });
  }

  const validHash = verifyPayuResponseHash({
    receivedHash,
    salt: credentials.salt,
    key: credentials.key,
    txnid,
    amount,
    productinfo: fields.productinfo || '',
    firstname: fields.firstname || '',
    email: fields.email || '',
    status: receivedStatus,
    udf1: fields.udf1 || '',
    udf2: fields.udf2 || '',
    udf3: fields.udf3 || '',
    udf4: fields.udf4 || '',
    udf5: fields.udf5 || '',
    additionalCharges: fields.additionalCharges || '',
  });

  if (!validHash) {
    return NextResponse.json({ error: 'INVALID_SIGNATURE' }, { status: 401 });
  }

  const order = await getTrackedPayuOrder(txnid);
  if (!order) {
    return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
  }

  const amountPaise = parsePayuAmountToPaise(amount);
  if (amountPaise === null || amountPaise !== order.expectedAmountPaise) {
    return NextResponse.json({ error: 'AMOUNT_MISMATCH' }, { status: 400 });
  }

  const eventId = `payu_${crypto
    .createHash('sha256')
    .update(`${txnid}|${fields.mihpayid || ''}|${receivedStatus}|${fields.addedon || ''}`)
    .digest('hex')
    .slice(0, 24)}`;

  const nowIso = new Date().toISOString();
  const isNew = await recordPayuWebhookEvent({
    eventId,
    event: `payu.${receivedStatus}`,
    orderId: txnid,
    paymentId: fields.mihpayid || undefined,
    outcome: receivedStatus,
    receivedAt: nowIso,
  });

  if (!isNew) {
    return NextResponse.json({ ok: true, duplicate: true, eventId });
  }

  if (order.status === 'paid' || order.status === 'refunded' || order.status === 'refund_processing') {
    return NextResponse.json({ ok: true, alreadyFinalized: true, eventId });
  }

  if (receivedStatus === 'success') {
    const s2s = await verifyPayuTransactionByTxnId(txnid);
    if (!s2s.ok || s2s.status !== 'success' || s2s.amountPaise !== order.expectedAmountPaise) {
      await saveTrackedPayuOrder({
        ...order,
        status: 'pending',
        orderState: 'PENDING',
        paymentId: fields.mihpayid || order.paymentId,
        lastErrorDescription: s2s.errorMessage || 'Webhook received; awaiting S2S confirmation.',
        updatedAt: nowIso,
      });
      return NextResponse.json({ ok: true, status: 'pending', eventId });
    }

    const updated = {
      ...order,
      status: 'paid' as const,
      orderState: 'PAID' as const,
      paymentId: s2s.mihpayid || fields.mihpayid || order.paymentId,
      bankRefNum: s2s.bankRefNum || fields.bank_ref_num || order.bankRefNum,
      paymentMode: s2s.mode || fields.mode || order.paymentMode,
      verifiedBy: 'webhook' as const,
      verifiedAt: nowIso,
      updatedAt: nowIso,
    };
    await saveTrackedPayuOrder(updated);
    const synced = await applyVerifiedPayuOrderToRecord(updated);
    return NextResponse.json({ ok: true, status: 'paid', synced, eventId });
  }

  const nextStatus = receivedStatus === 'pending' ? 'pending' : 'failed';
  await saveTrackedPayuOrder({
    ...order,
    status: nextStatus,
    orderState: nextStatus === 'pending' ? 'PENDING' : 'FAILED',
    paymentId: fields.mihpayid || order.paymentId,
    lastErrorDescription: String(fields.error_Message || receivedStatus).slice(0, 240),
    updatedAt: nowIso,
  });

  return NextResponse.json({ ok: true, status: nextStatus, eventId });
}
