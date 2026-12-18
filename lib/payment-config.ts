export type PaymentGatewayMode =
  | 'upi_gateway'
  | 'upi_gateway_sandbox'
  | 'razorpay_test'
  | 'razorpay_live'
  | 'dev_mock'
  | 'disabled';

export interface PaymentGatewayStatus {
  configured: boolean;
  mode: PaymentGatewayMode;
  testModeOnly: boolean;
  upiGatewayConfigured: boolean;
  upiGatewayBaseUrlConfigured: boolean;
  upiGatewayIsSandbox: boolean;
  razorpayConfigured: boolean;
  devMockEnabled: boolean;
  livePaymentsEnabled: boolean;
  webhookConfigured: boolean;
  message: string;
}

export interface UpiGatewayServerCredentials {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
  sandboxWebhookSecret: string;
  isSandbox: boolean;
}

export interface RazorpayServerCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  isLive: boolean;
  isTest: boolean;
}

export function cleanEnvSecret(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Validates and normalizes UPI_GATEWAY_BASE_URL on the server.
 * Blocks metadata/link-local addresses and requires HTTPS in production.
 */
export function resolveSafeUpiGatewayBaseUrl(rawUrl: string | undefined): string | null {
  const trimmed = cleanEnvSecret(rawUrl).replace(/\/+$/, '');
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const isProduction = process.env.NODE_ENV === 'production';

    if (parsed.protocol !== 'https:' && (isProduction || parsed.protocol !== 'http:')) {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    // Always block cloud link-local metadata endpoints
    if (host === '169.254.169.254' || host === 'metadata.google.internal' || host.startsWith('169.254.')) {
      return null;
    }

    // In production, block loopback / RFC1918 private addresses
    if (
      isProduction &&
      (host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '0.0.0.0' ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host))
    ) {
      return null;
    }

    return `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    return null;
  }
}

export function getUpiGatewayCredentials(): UpiGatewayServerCredentials | null {
  return null;
}

export function getRazorpayCredentials(): RazorpayServerCredentials | null {
  const keyId = cleanEnvSecret(process.env.RAZORPAY_KEY_ID);
  const keySecret = cleanEnvSecret(process.env.RAZORPAY_KEY_SECRET);
  const webhookSecret = cleanEnvSecret(process.env.RAZORPAY_WEBHOOK_SECRET);

  if (!keyId || !keySecret) {
    return null;
  }

  const isLive = keyId.startsWith('rzp_live_');
  const isTest = keyId.startsWith('rzp_test_');
  if (!isTest || isLive) {
    return null;
  }

  return {
    keyId,
    keySecret,
    webhookSecret,
    isLive,
    isTest,
  };
}

// This distribution accepts sandbox keys only, even if live flags are accidentally enabled.
export function getPaymentGatewayConfig(): PaymentGatewayStatus {
  const rzp = getRazorpayCredentials();
  if (rzp?.isTest) {
    return {
      configured: true,
      mode: 'razorpay_test',
      testModeOnly: true,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: false,
      upiGatewayIsSandbox: false,
      razorpayConfigured: true,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(rzp.webhookSecret),
      message:
        'Razorpay Test Mode is active (rzp_test_*). Supports UPI apps, cards & netbanking in isolated sandbox without charging real money.',
    };
  }

  return {
    configured: false,
    mode: 'disabled',
    testModeOnly: true,
    upiGatewayConfigured: false,
    upiGatewayBaseUrlConfigured: false,
    upiGatewayIsSandbox: false,
    razorpayConfigured: false,
    devMockEnabled: false,
    livePaymentsEnabled: false,
    webhookConfigured: false,
    message:
      'Payments are disabled on this server until Razorpay Test Mode credentials are configured.',
  };
}

export const RAZORPAY_SETUP_INSTRUCTIONS = [
  '1. Set RAZORPAY_KEY_ID (starting with rzp_test_...) and RAZORPAY_KEY_SECRET in server Secrets.',
  '2. Keep OUTS11_ALLOW_LIVE_PAYMENTS="false" to ensure real live transactions stay blocked.',
  '3. Restart or redeploy the backend service after updating Secrets so the server loads the latest environment variables.',
] as const;

