import { NextResponse } from 'next/server';
import {
  getPaymentGatewayConfig,
  RAZORPAY_SETUP_INSTRUCTIONS,

} from '@/lib/payment-config';
import { DURABLE_LEDGER_REMEDIATION } from '@/lib/razorpay-server';
import { probeBackendFirestoreAccess } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [config, backendDbAccess] = await Promise.all([
    Promise.resolve(getPaymentGatewayConfig()),
    probeBackendFirestoreAccess(),
  ]);

  const setupInstructions = config.razorpayConfigured
    ? backendDbAccess.available
      ? RAZORPAY_SETUP_INSTRUCTIONS
      : [...RAZORPAY_SETUP_INSTRUCTIONS, ...DURABLE_LEDGER_REMEDIATION]
    : config.mode === 'disabled' && (process.env.RAZORPAY_KEY_ID || '').trim()
      ? RAZORPAY_SETUP_INSTRUCTIONS
      : RAZORPAY_SETUP_INSTRUCTIONS;

  return NextResponse.json(
    {
      ...config,
      setupInstructions,
      databasePersistence: {
        durableLedgerAvailable: backendDbAccess.available,
        serverLedgerActive: backendDbAccess.available,
        webhookFirestoreSyncAvailable: backendDbAccess.available,
        webhookFirestoreBlocker: backendDbAccess.available ? null : 'Ledger unavailable',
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
