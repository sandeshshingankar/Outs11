import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { calculateCommissionQuote, PricingModule } from '@/lib/commission';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import {
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import {
  createUpstreamUpiOrder,
  findExistingOrderForRecord,
  normalizeGatewayStatus,
  sanitizePaymentUrl,
  sanitizeUpiIntentUri,
  TrackedUpiOrder,
  UpiOrderPurpose,
  upsertTrackedOrder,
} from '@/lib/upi-gateway';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }

  const gw = getPaymentGatewayConfig();
  if (!gw.upiGatewayConfigured && !gw.devMockEnabled) {
    return NextResponse.json(
      {
        error: 'UPI_GATEWAY_NOT_CONFIGURED',
        configured: false,
        mode: gw.mode,
        message: gw.message,
      },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      recordId?: string;
      transactionId?: string;
      purpose?: UpiOrderPurpose;
      paymentAccountId?: string | number;
    };

    const recordId = (body.recordId || body.transactionId || '').trim();
    const purpose: UpiOrderPurpose =
      body.purpose === 'ad' ? 'ad' : body.purpose === 'listing' ? 'listing' : 'transaction';

    if (!recordId || !/^[a-zA-Z0-9_\-]+$/.test(recordId)) {
      return NextResponse.json(
        { error: 'INVALID_ID', message: 'Valid listing, transaction, or campaign ID is required.' },
        { status: 400 }
      );
    }

    const collectionName =
      purpose === 'ad' ? 'adCampaigns' : purpose === 'listing' ? 'listings' : 'transactions';
    const record = await fetchFirestoreDocAsUser(collectionName, recordId, user.rawToken);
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
        { error: 'FORBIDDEN', message: 'Only the paying customer or owner can initiate UPI payment.' },
        { status: 403 }
      );
    }

    // Prevent duplicate payments and duplicate publication
    const alreadyPaidStatuses = new Set(['verified', 'dev_mock_paid', 'sandbox_paid']);
    const currentPayStatus =
      purpose === 'listing'
        ? String(record.fundingStatus || 'unpaid')
        : String(record.paymentStatus || 'unpaid');

    if (
      alreadyPaidStatuses.has(currentPayStatus) ||
      (purpose === 'listing' && String(record.status || '') === 'open')
    ) {
      return NextResponse.json(
        {
          error: 'ALREADY_PAID',
          message: 'This item has already been paid and published.',
        },
        { status: 409 }
      );
    }

    if (purpose === 'ad' && String(record.moderationStatus || '') !== 'approved') {
      return NextResponse.json(
        {
          error: 'AD_PENDING_MODERATION',
          message: 'Ads must be approved by moderation before payment.',
        },
        { status: 400 }
      );
    }

    const existing = findExistingOrderForRecord(purpose, recordId);
    if (existing.paidOrder) {
      return NextResponse.json(
        {
          error: 'ALREADY_PAID',
          orderId: existing.paidOrder.orderId,
          message: 'Payment for this record was already verified.',
        },
        { status: 409 }
      );
    }

    // Authoritative backend commission & total computation
    const quote =
      purpose === 'ad'
        ? calculateCommissionQuote({
            module: 'Ads',
            days: Number(record.days || 1),
          })
        : calculateCommissionQuote({
            module: (String(record.category || 'Tasks') as PricingModule) || 'Tasks',
            baseAmountPaise: Number(record.baseAmountPaise || 0),
          });

    const expectedAmountPaise = quote.customerTotalPaise;
    if (!Number.isFinite(expectedAmountPaise) || expectedAmountPaise < 100) {
      return NextResponse.json(
        { error: 'INVALID_AMOUNT', message: 'Payable total must be at least ₹1 (100 paise).' },
        { status: 400 }
      );
    }

    // Idempotent reuse of an active, unexpired pending order for the exact same amount
    if (
      existing.pendingOrder &&
      existing.pendingOrder.expectedAmountPaise === expectedAmountPaise &&
      existing.pendingOrder.payerUid === user.uid
    ) {
      const p = existing.pendingOrder;
      return NextResponse.json({
        reused: true,
        orderId: p.orderId,
        clientOrderId: p.clientOrderId,
        amountPaise: p.expectedAmountPaise,
        currency: 'INR',
        status: p.status,
        environment: p.environment,
        isTest: p.isTest,
        isSimulation: p.environment === 'dev_simulation',
        paymentUrl: p.paymentUrl,
        upiIntent: p.upiIntent,
        expiresAt: p.expiresAt,
        quote,
      });
    }

    const shortPrefix = purpose === 'ad' ? 'AD' : purpose === 'listing' ? 'TSK' : 'TXN';
    const attemptSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const clientOrderId = `OUTS11_${shortPrefix}_${recordId.slice(0, 24)}_${attemptSuffix}`;
    const nowIso = new Date().toISOString();

    if (gw.upiGatewayConfigured) {
      const upstream = await createUpstreamUpiOrder({
        amountPaise: expectedAmountPaise,
        clientOrderId,
        paymentAccountId: body.paymentAccountId,
      });

      if (!upstream.ok) {
        return NextResponse.json(
          { error: 'UPI_GATEWAY_ORDER_FAILED', message: upstream.message },
          { status: upstream.status }
        );
      }

      const d = upstream.data;
      const environment = upstream.isSandbox ? 'sandbox' : 'live';
      const tracked: TrackedUpiOrder = {
        orderId: d.order_id,
        clientOrderId: d.client_order_id || clientOrderId,
        purpose,
        recordId,
        payerUid: user.uid,
        expectedAmountPaise,
        currency: 'INR',
        status: normalizeGatewayStatus(d.status),
        environment,
        isTest: upstream.isSandbox,
        paymentUrl: sanitizePaymentUrl(d.payment_url, upstream.baseUrl),
        upiIntent: sanitizeUpiIntentUri(d.upi_intent),
        expiresAt: d.expires_at,
        lastEventSequence: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      upsertTrackedOrder(tracked);

      return NextResponse.json({
        reused: false,
        orderId: tracked.orderId,
        clientOrderId: tracked.clientOrderId,
        amountPaise: tracked.expectedAmountPaise,
        currency: 'INR',
        status: tracked.status,
        environment: tracked.environment,
        isTest: tracked.isTest,
        isSimulation: false,
        paymentUrl: tracked.paymentUrl,
        upiIntent: tracked.upiIntent,
        expiresAt: tracked.expiresAt,
        quote,
      });
    }

    // Isolated development-only simulation (non-production ONLY; never represents real money)
    if (process.env.NODE_ENV === 'production' || !gw.devMockEnabled) {
      return NextResponse.json(
        { error: 'PAYMENTS_DISABLED', message: 'Production payments are disabled.' },
        { status: 503 }
      );
    }

    const simOrderId = `SIM_ORD_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const amountRupeesStr = (expectedAmountPaise / 100).toFixed(2);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const simIntent = `upi://pay?pa=sandbox-test@outs11.invalid&pn=${encodeURIComponent(
      'OUTS11 Dev Simulation'
    )}&am=${amountRupeesStr}&cu=INR&tr=${encodeURIComponent(simOrderId)}&tn=${encodeURIComponent(
      `OUTS11 Dev Test ${clientOrderId}`
    )}`;

    const simOrder: TrackedUpiOrder = {
      orderId: simOrderId,
      clientOrderId,
      purpose,
      recordId,
      payerUid: user.uid,
      expectedAmountPaise,
      currency: 'INR',
      status: 'pending',
      environment: 'dev_simulation',
      isTest: true,
      upiIntent: simIntent,
      expiresAt,
      lastEventSequence: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    upsertTrackedOrder(simOrder);

    return NextResponse.json({
      reused: false,
      orderId: simOrder.orderId,
      clientOrderId: simOrder.clientOrderId,
      amountPaise: simOrder.expectedAmountPaise,
      currency: 'INR',
      status: simOrder.status,
      environment: 'dev_simulation',
      isTest: true,
      isSimulation: true,
      upiIntent: simOrder.upiIntent,
      expiresAt: simOrder.expiresAt,
      quote,
      warning:
        'DEVELOPMENT SIMULATION ONLY — No UPI Gateway server is connected. Simulated payments never represent real financial transactions.',
    });
  } catch {
    return NextResponse.json(
      { error: 'UPI_ORDER_ERROR', message: 'Unexpected error creating UPI order.' },
      { status: 500 }
    );
  }
}
