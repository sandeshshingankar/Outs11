import { NextResponse } from 'next/server';
import { getPaymentGatewayConfig, PAYU_SETUP_INSTRUCTIONS } from '@/lib/payment-config';
import { probeBackendFirestoreAccess } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [config, backendDbAccess] = await Promise.all([
    Promise.resolve(getPaymentGatewayConfig()),
    probeBackendFirestoreAccess(),
  ]);

  return NextResponse.json(
    {
      ...config,
      setupInstructions: config.payuConfigured ? [] : PAYU_SETUP_INSTRUCTIONS,
      databasePersistence: {
        durableLedgerAvailable: backendDbAccess.available,
        serverLedgerActive: backendDbAccess.available,
        webhookFirestoreSyncAvailable: config.payuConfigured && backendDbAccess.available,
        webhookFirestoreBlocker: !config.payuConfigured
          ? config.message
          : backendDbAccess.available
            ? null
            : 'PayU webhook uses local preview ledger until backend Firestore IAM is available.',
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
