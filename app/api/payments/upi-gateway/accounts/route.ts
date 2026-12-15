import { NextRequest, NextResponse } from 'next/server';
import { getPaymentGatewayConfig } from '@/lib/payment-config';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';
import { fetchUpstreamUpiAccounts } from '@/lib/upi-gateway';

export async function GET(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const gw = getPaymentGatewayConfig();
  if (!gw.upiGatewayConfigured) {
    return NextResponse.json({
      configured: false,
      mode: gw.mode,
      accounts: [],
      message: gw.message,
    });
  }

  const res = await fetchUpstreamUpiAccounts();
  if (!res.ok) {
    return NextResponse.json(
      { error: 'ACCOUNTS_FETCH_FAILED', message: res.message },
      { status: res.status }
    );
  }

  return NextResponse.json({
    configured: true,
    mode: gw.mode,
    environment: res.environment,
    accounts: res.accounts,
  });
}
