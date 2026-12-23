import { NextRequest, NextResponse } from 'next/server';
import {
  findPayuOrdersForRecord,
  PayuOrderPurpose,
  refundPayuTransaction,
} from '@/lib/payu-server';
import { readObject, throttle } from '@/lib/request-guard';
import { fetchFirestoreDocAsUser, verifyBearerFirebaseUser } from '@/lib/server-auth';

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

  const limited = throttle(user.uid, 'payu_refund', 10);
  if (limited) return limited;

  const input = await readObject(req);
  if (input instanceof Response) return input;

  const purpose = String(input.purpose || '') as PayuOrderPurpose;
  const recordId = String(input.recordId || '').trim();
  const reason = String(input.reason || 'Refund requested by owner').trim().slice(0, 240);

  if (!VALID_PURPOSES.has(purpose) || !/^[a-zA-Z0-9_-]{1,128}$/.test(recordId)) {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Valid purpose and recordId are required.' },
      { status: 400 }
    );
  }

  const collection =
    purpose === 'listing' ? 'listings' : purpose === 'ad' ? 'adCampaigns' : 'transactions';
  const record = await fetchFirestoreDocAsUser(collection, recordId, user.rawToken);
  if (!record) {
    return NextResponse.json(
      { error: 'NOT_FOUND', message: 'Record not found or access denied.' },
      { status: 404 }
    );
  }

  const isAuthorized =
    user.isAdmin ||
    String(record.ownerId || '') === user.uid ||
    String(record.customerId || '') === user.uid;

  if (!isAuthorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: 'You are not authorized to refund this record.' },
      { status: 403 }
    );
  }

  const orders = await findPayuOrdersForRecord(purpose, recordId);
  const target = orders.find(
    (o) => o.status === 'paid' || o.status === 'refund_processing' || o.status === 'refunded'
  );

  if (!target) {
    return NextResponse.json(
      { error: 'NO_PAID_ORDER', message: 'No paid PayU order was found for this record.' },
      { status: 404 }
    );
  }

  const result = await refundPayuTransaction({ order: target, reason });
  return NextResponse.json(
    {
      ok: result.ok,
      alreadyRefunded: Boolean(result.alreadyRefunded),
      refundStatus: result.refundStatus,
      refundId: result.refundId,
      refundAmountPaise: result.refundAmountPaise,
      message: result.message,
    },
    { status: result.ok ? 200 : result.alreadyRefunded ? 409 : 502 }
  );
}
