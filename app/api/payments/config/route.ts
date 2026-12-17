import { NextResponse } from 'next/server';
import {
  getPaymentGatewayConfig,
  RAZORPAY_SETUP_INSTRUCTIONS,
  UPI_GATEWAY_SETUP_INSTRUCTIONS,
} from '@/lib/payment-config';
import { probeBackendFirestoreAccess } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [config, backendDbAccess] = await Promise.all([
    Promise.resolve(getPaymentGatewayConfig()),
    probeBackendFirestoreAccess(),
  ]);

  const setupInstructions = config.razorpayConfigured
    ? RAZORPAY_SETUP_INSTRUCTIONS
    : config.mode === 'disabled' && (process.env.RAZORPAY_KEY_ID || '').trim()
      ? RAZORPAY_SETUP_INSTRUCTIONS
      : UPI_GATEWAY_SETUP_INSTRUCTIONS;

  return NextResponse.json(
    {
      ...config,
      setupInstructions,
      databasePersistence: {
        serverLedgerActive: true,
        userAuthenticatedSyncAvailable: true,
        webhookFirestoreSyncAvailable: backendDbAccess.available,
        webhookFirestoreBlocker: backendDbAccess.available ? null : backendDbAccess.reason,
        webhookFirestoreStatusCode: backendDbAccess.statusCode ?? null,
      },
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}
