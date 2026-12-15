import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';
import {
  createSettlementProofToken,
  fetchUpstreamUpiOrder,
  getTrackedOrder,
  normalizeGatewayStatus,
  rupeesToPaise,
  sanitizePaymentUrl,
  sanitizeUpiIntentUri,
  upsertTrackedOrder,
} from '@/lib/upi-gateway';

export async function GET(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }

  const orderId = (req.nextUrl.searchParams.get('orderId') || '').trim();
  if (!orderId || !/^[a-zA-Z0-9_\-]+$/.test(orderId)) {
    return NextResponse.json(
      { error: 'INVALID_ORDER_ID', message: 'Valid orderId is required.' },
      { status: 400 }
    );
  }

  let order = getTrackedOrder(orderId);
  if (!order) {
    return NextResponse.json(
      { error: 'ORDER_NOT_FOUND', message: 'UPI order was not found on this server.' },
      { status: 404 }
    );
  }

  if (order.payerUid !== user.uid && !user.isAdmin) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: 'Only the paying user or an admin can inspect order status.' },
      { status: 403 }
    );
  }

  const gw = getPaymentGatewayConfig();

  // If external UPI Gateway is active and order is not yet paid, poll GET /api/v1/orders/{id}
  if (
    order.environment !== 'dev_simulation' &&
    gw.upiGatewayConfigured &&
    order.status !== 'paid'
  ) {
    const upstream = await fetchUpstreamUpiOrder(order.orderId);
    if (upstream.ok) {
      const d = upstream.data;
      const amountPaise = rupeesToPaise(d.amount);
      const currencyOk = !d.currency || d.currency.toUpperCase() === 'INR';
      const refOk = !d.client_order_id || d.client_order_id === order.clientOrderId;

      if (amountPaise === order.expectedAmountPaise && currencyOk && refOk) {
        const nextStatus = normalizeGatewayStatus(d.status);
        const nowIso = new Date().toISOString();
        order = upsertTrackedOrder({
          ...order,
          status: nextStatus,
          utr: d.utr ? String(d.utr) : order.utr,
          txnId: d.txn_id ? String(d.txn_id) : order.txnId,
          paymentUrl: sanitizePaymentUrl(d.payment_url, upstream.baseUrl) || order.paymentUrl,
          upiIntent: sanitizeUpiIntentUri(d.upi_intent) || order.upiIntent,
          expiresAt: d.expires_at || order.expiresAt,
          ...(nextStatus === 'paid' && !order.verifiedAt
            ? { verifiedAt: nowIso, verifiedBy: 'gateway_api' }
            : {}),
          updatedAt: nowIso,
        });
      }
    }
  } else if (
    order.status === 'pending' &&
    order.expiresAt &&
    Date.parse(order.expiresAt) <= Date.now()
  ) {
    order = upsertTrackedOrder({
      ...order,
      status: 'expired',
      updatedAt: new Date().toISOString(),
    });
  }

  const isPaid = order.status === 'paid';
  const isLiveVerified = isPaid && !order.isTest && order.environment === 'live';
  const isSandboxPaid = isPaid && order.environment === 'sandbox';
  const isSimulationPaid = isPaid && order.environment === 'dev_simulation';

  const settlementProofToken = isPaid ? createSettlementProofToken(order) : undefined;

  return NextResponse.json({
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    purpose: order.purpose,
    recordId: order.recordId,
    amountPaise: order.expectedAmountPaise,
    currency: order.currency,
    status: order.status,
    environment: order.environment,
    isTest: order.isTest,
    isSimulation: order.environment === 'dev_simulation',
    verified: isLiveVerified,
    sandboxPaid: isSandboxPaid,
    simulationPaid: isSimulationPaid,
    paymentUrl: order.paymentUrl,
    upiIntent: order.upiIntent,
    expiresAt: order.expiresAt,
    utr: order.utr,
    txnId: order.txnId,
    verifiedBy: order.verifiedBy,
    verifiedAt: order.verifiedAt,
    settlementProofToken,
  });
}
