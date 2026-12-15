import { NextResponse } from 'next/server';
import { getPaymentGatewayConfig, UPI_GATEWAY_SETUP_INSTRUCTIONS } from '@/lib/payment-config';

export async function GET() {
  return NextResponse.json({
    ...getPaymentGatewayConfig(),
    setupInstructions: UPI_GATEWAY_SETUP_INSTRUCTIONS,
  });
}
