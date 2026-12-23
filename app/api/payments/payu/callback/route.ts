import { NextRequest, NextResponse } from 'next/server';
import { getPayuCredentials } from '@/lib/payment-config';
import {
  applyVerifiedPayuOrderToRecord,
  getTrackedPayuOrder,
  parsePayuAmountToPaise,
  resolveSafeAppOrigin,
  saveTrackedPayuOrder,
  verifyPayuResponseHash,
  verifyPayuTransactionByTxnId,
} from '@/lib/payu-server';
import { boundedBody } from '@/lib/request-guard';

export const dynamic = 'force-dynamic';

function redirectToDashboard(
  origin: string,
  params: { status: string; purpose?: string; recordId?: string; txnid?: string }
) {
  const url = new URL('/dashboard', origin);
  url.searchParams.set('payu_status', params.status);
  if (params.purpose) url.searchParams.set('purpose', params.purpose);
  if (params.recordId) url.searchParams.set('recordId', params.recordId);
  if (params.txnid) url.searchParams.set('txnid', params.txnid);
  return NextResponse.redirect(url, 303);
}

async function parsePayuCallbackFields(req: NextRequest): Promise<Record<string, string>> {
  const blob = await boundedBody(req, 64 * 1024);
  if (blob instanceof Response) return {};
  const rawText = await blob.text();
  const contentType = (req.headers.get('content-type') || '').toLowerCase();

  const out: Record<string, string> = {};
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
      }
    } catch {
      return {};
    }
    return out;
  }

  if (contentType.includes('multipart/form-data')) {
    try {
      const reconstructed = new Response(rawText, {
        headers: { 'Content-Type': req.headers.get('content-type') || '' },
      });
      const fd = await reconstructed.formData();
      fd.forEach((v, k) => {
        if (typeof v === 'string') out[k] = v;
      });
      return out;
    } catch {
      return {};
    }
  }

  const sp = new URLSearchParams(rawText);
  sp.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

export async function GET(req: NextRequest) {
  const origin = resolveSafeAppOrigin(req);
  const txnid = req.nextUrl.searchParams.get('txnid') || undefined;
  return redirectToDashboard(origin, { status: 'pending', txnid });
}

/**
 * Receives cross-site HTML form POST callback directly from PayU (surl / furl).
 * Verifies merchant key, reverse SHA-512 hash, order amount, and S2S verify_payment
 * before marking any order paid.
 */
export async function POST(req: NextRequest) {
  const origin = resolveSafeAppOrigin(req);
  const { credentials } = getPayuCredentials();
  if (!credentials) {
    return redirectToDashboard(origin, { status: 'unconfigured' });
  }

  const fields = await parsePayuCallbackFields(req);
  const txnid = (fields.txnid || '').trim();
  const receivedKey = (fields.key || '').trim();
  const receivedStatus = (fields.status || '').trim().toLowerCase();
  const receivedHash = (fields.hash || '').trim();
  const amount = (fields.amount || '').trim();
  const productinfo = fields.productinfo || '';
  const firstname = fields.firstname || '';
  const email = fields.email || '';
  const udf1 = fields.udf1 || '';
  const udf2 = fields.udf2 || '';
  const udf3 = fields.udf3 || '';
  const udf4 = fields.udf4 || '';
  const udf5 = fields.udf5 || '';
  const additionalCharges = fields.additionalCharges || '';

  if (!txnid || !/^[a-zA-Z0-9_-]{4,64}$/.test(txnid)) {
    return redirectToDashboard(origin, { status: 'failed' });
  }

  if (receivedKey !== credentials.key) {
    return redirectToDashboard(origin, { status: 'failed', txnid });
  }

  const hashValid = verifyPayuResponseHash({
    receivedHash,
    salt: credentials.salt,
    key: credentials.key,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    status: receivedStatus,
    udf1,
    udf2,
    udf3,
    udf4,
    udf5,
    additionalCharges,
  });

  if (!hashValid) {
    return redirectToDashboard(origin, { status: 'failed', txnid });
  }

  const order = await getTrackedPayuOrder(txnid);
  if (!order) {
    return redirectToDashboard(origin, { status: 'failed', txnid });
  }

  if (order.purpose !== udf1 || order.recordId !== udf2) {
    return redirectToDashboard(origin, {
      status: 'failed',
      purpose: order.purpose,
      recordId: order.recordId,
      txnid,
    });
  }

  const amountPaise = parsePayuAmountToPaise(amount);
  if (amountPaise === null || amountPaise !== order.expectedAmountPaise) {
    return redirectToDashboard(origin, {
      status: 'failed',
      purpose: order.purpose,
      recordId: order.recordId,
      txnid,
    });
  }

  // Idempotency: if already finalized as paid/refunded, just redirect back safely.
  if (order.status === 'paid' || order.status === 'refunded' || order.status === 'refund_processing') {
    return redirectToDashboard(origin, {
      status: 'success',
      purpose: order.purpose,
      recordId: order.recordId,
      txnid,
    });
  }

  const nowIso = new Date().toISOString();

  if (receivedStatus === 'success') {
    const s2s = await verifyPayuTransactionByTxnId(txnid);
    if (s2s.ok && s2s.status === 'success' && s2s.amountPaise === order.expectedAmountPaise) {
      const updated = {
        ...order,
        status: 'paid' as const,
        orderState: 'PAID' as const,
        paymentId: s2s.mihpayid || fields.mihpayid || order.paymentId,
        bankRefNum: s2s.bankRefNum || fields.bank_ref_num || order.bankRefNum,
        paymentMode: s2s.mode || fields.mode || order.paymentMode,
        verifiedBy: 'callback' as const,
        verifiedAt: nowIso,
        updatedAt: nowIso,
      };
      await saveTrackedPayuOrder(updated);
      await applyVerifiedPayuOrderToRecord(updated);
      return redirectToDashboard(origin, {
        status: 'success',
        purpose: order.purpose,
        recordId: order.recordId,
        txnid,
      });
    }

    // Hash passed but S2S did not yet confirm success — mark pending for safe re-verification.
    await saveTrackedPayuOrder({
      ...order,
      status: 'pending',
      orderState: 'PENDING',
      paymentId: fields.mihpayid || order.paymentId,
      bankRefNum: fields.bank_ref_num || order.bankRefNum,
      paymentMode: fields.mode || order.paymentMode,
      lastErrorDescription: s2s.errorMessage || 'Awaiting PayU server confirmation.',
      updatedAt: nowIso,
    });
    return redirectToDashboard(origin, {
      status: 'pending',
      purpose: order.purpose,
      recordId: order.recordId,
      txnid,
    });
  }

  const mappedStatus = receivedStatus === 'pending' ? 'pending' : 'failed';
  await saveTrackedPayuOrder({
    ...order,
    status: mappedStatus,
    orderState: mappedStatus === 'pending' ? 'PENDING' : 'FAILED',
    paymentId: fields.mihpayid || order.paymentId,
    bankRefNum: fields.bank_ref_num || order.bankRefNum,
    paymentMode: fields.mode || order.paymentMode,
    lastErrorDescription: String(fields.error_Message || fields.field9 || receivedStatus).slice(0, 240),
    updatedAt: nowIso,
  });

  return redirectToDashboard(origin, {
    status: mappedStatus,
    purpose: order.purpose,
    recordId: order.recordId,
    txnid,
  });
}
