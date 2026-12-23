import { NextRequest, NextResponse } from 'next/server';
import { calculateCommissionQuote, PricingModule } from '@/lib/commission';
import {
  getPayuCredentials,
  PAYU_SETUP_INSTRUCTIONS,
} from '@/lib/payment-config';
import {
  buildPayuFormFields,
  findPayuOrdersForRecord,
  generatePayuTxnId,
  PayuOrderPurpose,
  resolveSafeAppOrigin,
  sanitizePayuField,
  PAYU_ORDERS_COLLECTION,
} from '@/lib/payu-server';
import { readObject, throttle } from '@/lib/request-guard';
import { runFirestoreServerTransaction, fetchFirestoreDocAsUser, verifyBearerFirebaseUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

const PAID_STATUSES = new Set(['verified', 'sandbox_paid', 'dev_mock_paid']);
const VALID_PURPOSES = new Set<PayuOrderPurpose>(['listing', 'transaction', 'ad']);

function normalizePricingModule(rawCategory: unknown): PricingModule {
  const cat = String(rawCategory || 'Tasks');
  if (cat === 'Learn') return 'Learn';
  if (cat === 'Partner') return 'Partner';
  if (cat === 'Ads') return 'Ads';
  return 'Tasks';
}

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required to pay.' },
      { status: 401 }
    );
  }

  const limited = throttle(user.uid, 'payu_initiate', 15);
  if (limited) return limited;

  const { credentials, blockedReason } = getPayuCredentials();
  if (!credentials) {
    return NextResponse.json(
      {
        error: 'PAYU_NOT_CONFIGURED',
        message: blockedReason || 'PayU is not configured on this server.',
        setupInstructions: PAYU_SETUP_INSTRUCTIONS,
      },
      { status: 503 }
    );
  }

  const input = await readObject(req);
  if (input instanceof Response) return input;

  const purpose = String(input.purpose || '') as PayuOrderPurpose;
  const recordId = String(input.recordId || '').trim();
  const phone = typeof input.phone === 'string' ? input.phone : undefined;

  if (!VALID_PURPOSES.has(purpose)) {
    return NextResponse.json(
      { error: 'INVALID_PURPOSE', message: 'Valid payment purpose is required.' },
      { status: 400 }
    );
  }

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(recordId)) {
    return NextResponse.json(
      { error: 'INVALID_RECORD_ID', message: 'Valid record identifier is required.' },
      { status: 400 }
    );
  }

  if (!user.email || !user.email.includes('@')) {
    return NextResponse.json(
      { error: 'MISSING_EMAIL', message: 'A verified email address is required for PayU checkout.' },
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

  let amountPaise = 0;
  let productInfo = 'OUTS11 Order';

  if (purpose === 'listing') {
    const ownerId = String(record.ownerId || '');
    if (ownerId !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the listing owner can fund this post.' },
        { status: 403 }
      );
    }
    const status = String(record.status || '');
    if (status === 'cancelled' || status === 'closed' || status === 'completed') {
      return NextResponse.json(
        { error: 'INVALID_STATUS', message: 'Cancelled or closed listings cannot be paid.' },
        { status: 409 }
      );
    }
    const fundingStatus = String(record.fundingStatus || 'unpaid');
    if (PAID_STATUSES.has(fundingStatus)) {
      return NextResponse.json(
        { error: 'ALREADY_PAID', message: 'This listing is already paid.' },
        { status: 409 }
      );
    }
    const pricingModule = normalizePricingModule(record.category);
    const baseAmountPaise = Number(record.baseAmountPaise || 0);
    const quote = calculateCommissionQuote({ module: pricingModule, baseAmountPaise });
    if (quote.isFree || quote.customerTotalPaise <= 0) {
      return NextResponse.json(
        { error: 'ZERO_AMOUNT', message: 'Free listings do not require checkout.' },
        { status: 400 }
      );
    }
    amountPaise = quote.customerTotalPaise;
    productInfo = `OUTS11 ${pricingModule}: ${sanitizePayuField(record.title || 'Post', 60)}`;
  } else if (purpose === 'ad') {
    const ownerId = String(record.ownerId || '');
    if (ownerId !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the campaign owner can pay for this ad.' },
        { status: 403 }
      );
    }
    if (String(record.moderationStatus || '') !== 'approved') {
      return NextResponse.json(
        {
          error: 'AD_NOT_APPROVED',
          message: 'Your ad campaign must be approved by an admin before payment.',
        },
        { status: 409 }
      );
    }
    const adStatus = String(record.status || '');
    const adPaymentStatus = String(record.paymentStatus || 'unpaid');
    if (PAID_STATUSES.has(adPaymentStatus)) {
      return NextResponse.json(
        { error: 'ALREADY_PAID', message: 'This ad campaign has already been paid.' },
        { status: 409 }
      );
    }
    if (adStatus !== 'approved_unpaid') {
      return NextResponse.json(
        {
          error: 'INVALID_AD_STATUS',
          message: 'Only approved unpaid campaigns can proceed to checkout.',
        },
        { status: 409 }
      );
    }
    const days = Number(record.days || record.durationDays || 1);
    const quote = calculateCommissionQuote({ module: 'Ads', days });
    amountPaise = quote.customerTotalPaise;
    productInfo = `OUTS11 Ad (${quote.days}d): ${sanitizePayuField(record.title || 'Campaign', 55)}`;
  } else {
    // transaction
    const customerId = String(record.customerId || '');
    if (customerId !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the buyer can complete payment for this order.' },
        { status: 403 }
      );
    }
    const txState = String(record.state || '');
    if (txState !== 'Awaiting Payment') {
      return NextResponse.json(
        { error: 'INVALID_STATE', message: 'This order is not awaiting payment.' },
        { status: 409 }
      );
    }
    const paymentStatus = String(record.paymentStatus || 'unpaid');
    if (PAID_STATUSES.has(paymentStatus)) {
      return NextResponse.json(
        { error: 'ALREADY_PAID', message: 'This order has already been paid.' },
        { status: 409 }
      );
    }
    const pricingModule = normalizePricingModule(record.category);
    const baseAmountPaise = Number(record.baseAmountPaise || 0);
    const quote = calculateCommissionQuote({ module: pricingModule, baseAmountPaise });
    if (quote.isFree || quote.customerTotalPaise <= 0) {
      return NextResponse.json(
        { error: 'ZERO_AMOUNT', message: 'Free orders do not require checkout.' },
        { status: 400 }
      );
    }
    amountPaise = quote.customerTotalPaise;
    productInfo = `OUTS11 Order: ${sanitizePayuField(record.listingTitle || record.title || 'Task', 60)}`;
  }

  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    return NextResponse.json(
      { error: 'INVALID_AMOUNT', message: 'Payable amount must be at least ₹1.00.' },
      { status: 400 }
    );
  }

  // Duplicate-charge protection: block new checkout if a verified paid order already exists.
  const existingOrders = await findPayuOrdersForRecord(purpose, recordId);
  const alreadyPaid = existingOrders.find(
    (o) =>
      o.status === 'paid' ||
      o.status === 'refund_processing' ||
      o.orderState === 'PAID'
  );
  if (alreadyPaid) {
    return NextResponse.json(
      {
        error: 'ALREADY_PAID',
        message: 'A verified PayU payment already exists for this item. Please refresh to view status.',
        txnid: alreadyPaid.orderId,
      },
      { status: 409 }
    );
  }

  const txnid = generatePayuTxnId();
  const origin = resolveSafeAppOrigin(req);
  const callbackUrl = `${origin}/api/payments/payu/callback`;
  const environment = credentials.isTest ? 'payu_test' : 'payu_live';

  const { actionUrl, fields, amountFormatted } = buildPayuFormFields({
    credentials,
    txnid,
    amountPaise,
    productinfo: productInfo,
    firstname: user.name || 'Student',
    email: user.email,
    phone,
    purpose,
    recordId,
    payerUid: user.uid,
    callbackUrl,
  });

  const nowIso = new Date().toISOString();
  const stored = await runFirestoreServerTransaction(async tx => {
    tx.create(PAYU_ORDERS_COLLECTION + '/' + txnid, {
    orderId: txnid,
    purpose,
    recordId,
    payerUid: user.uid,
    expectedAmountPaise: amountPaise,
    amountFormatted,
    currency: 'INR',
    environment,
    orderState: 'CREATED',
    status: 'created',
    productInfo: fields.productinfo,
    firstName: fields.firstname,
    email: fields.email,
    createdAt: nowIso,
    updatedAt: nowIso,
    });
    return true;
  });
  if (!stored.ok || !stored.committed) {
    return NextResponse.json({error:'PAYMENT_STORAGE_UNAVAILABLE',message:'Checkout could not be saved. No payment was started.'},{status:503});
  }

  return NextResponse.json(
    {
      actionUrl,
      fields,
      mode: environment,
      isTestMode: credentials.isTest,
      txnid,
      amountPaise,
      amountFormatted,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
