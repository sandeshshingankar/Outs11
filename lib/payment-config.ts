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
  const baseUrl = resolveSafeUpiGatewayBaseUrl(process.env.UPI_GATEWAY_BASE_URL);
  const apiKey = cleanEnvSecret(process.env.UPI_GATEWAY_API_KEY);
  const apiSecret = cleanEnvSecret(process.env.UPI_GATEWAY_API_SECRET);
  const webhookSecret = cleanEnvSecret(process.env.UPI_GATEWAY_WEBHOOK_SECRET);
  const sandboxWebhookSecret = cleanEnvSecret(process.env.UPI_GATEWAY_SANDBOX_WEBHOOK_SECRET);

  if (!baseUrl || !apiKey || !apiSecret) {
    return null;
  }

  const isSandbox = apiKey.startsWith('test_key_') || apiSecret.startsWith('test_sec_');
  return {
    baseUrl,
    apiKey,
    apiSecret,
    webhookSecret,
    sandboxWebhookSecret,
    isSandbox,
  };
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
  if (!isLive && !isTest) {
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

/**
 * Resolves the active OUTS11 payment gateway configuration cleanly on the server.
 * - Live gateways ALWAYS stay blocked unless OUTS11_ALLOW_LIVE_PAYMENTS === 'true' + webhook secret.
 * - Blocking live payments never blocks Razorpay Test Mode (rzp_test_*) or UPI Sandbox (test_key_*).
 * - Unrelated optional env vars (RAZORPAY_WEBHOOK_SECRET, UPI_GATEWAY_*) are never required for Razorpay Test Mode.
 */
export function getPaymentGatewayConfig(): PaymentGatewayStatus {
  const upi = getUpiGatewayCredentials();
  const rzp = getRazorpayCredentials();
  const allowLive = cleanEnvSecret(process.env.OUTS11_ALLOW_LIVE_PAYMENTS) === 'true';
  const isProduction = process.env.NODE_ENV === 'production';
  const rawBaseUrl = cleanEnvSecret(process.env.UPI_GATEWAY_BASE_URL);

  // 1. Active UPI Gateway Sandbox or explicitly enabled Live UPI Gateway
  if (upi) {
    if (upi.isSandbox) {
      return {
        configured: true,
        mode: 'upi_gateway_sandbox',
        testModeOnly: true,
        upiGatewayConfigured: true,
        upiGatewayBaseUrlConfigured: true,
        upiGatewayIsSandbox: true,
        razorpayConfigured: false,
        devMockEnabled: false,
        livePaymentsEnabled: false,
        webhookConfigured: Boolean(upi.sandboxWebhookSecret || upi.webhookSecret),
        message:
          'UPI Gateway Sandbox mode is active (test_key_*). Sandbox transactions are isolated test payments and never settle real money.',
      };
    }

    if (allowLive && upi.webhookSecret) {
      return {
        configured: true,
        mode: 'upi_gateway',
        testModeOnly: false,
        upiGatewayConfigured: true,
        upiGatewayBaseUrlConfigured: true,
        upiGatewayIsSandbox: false,
        razorpayConfigured: false,
        devMockEnabled: false,
        livePaymentsEnabled: true,
        webhookConfigured: true,
        message: 'Live UPI Gateway integration is active with signed webhook verification.',
      };
    }
  }

  // 2. Razorpay Test Mode (allowed even when OUTS11_ALLOW_LIVE_PAYMENTS="false" or live UPI is disabled)
  if (rzp?.isTest) {
    return {
      configured: true,
      mode: 'razorpay_test',
      testModeOnly: !allowLive,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: true,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(rzp.webhookSecret),
      message:
        'Razorpay Test Mode is active (rzp_test_*). Supports UPI apps, cards & netbanking in isolated sandbox without charging real money.',
    };
  }

  // 3. Razorpay Live Mode (strictly gated by OUTS11_ALLOW_LIVE_PAYMENTS="true" + webhook secret)
  if (rzp?.isLive) {
    if (allowLive && rzp.webhookSecret) {
      return {
        configured: true,
        mode: 'razorpay_live',
        testModeOnly: false,
        upiGatewayConfigured: false,
        upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
        upiGatewayIsSandbox: false,
        razorpayConfigured: true,
        devMockEnabled: false,
        livePaymentsEnabled: true,
        webhookConfigured: true,
        message: 'Live Razorpay checkout is active.',
      };
    }
    return {
      configured: false,
      mode: 'disabled',
      testModeOnly: true,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: false,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(rzp.webhookSecret),
      message:
        'Live Razorpay keys detected, but live payments are strictly disabled (OUTS11_ALLOW_LIVE_PAYMENTS="false"). Configure rzp_test_* credentials for Test Mode.',
    };
  }

  // 4. Blocked live UPI Gateway with no test/sandbox fallback
  if (upi && !upi.isSandbox) {
    return {
      configured: false,
      mode: 'disabled',
      testModeOnly: true,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: true,
      upiGatewayIsSandbox: false,
      razorpayConfigured: false,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(upi.webhookSecret),
      message:
        'Live UPI Gateway credentials detected, but live payments stay disabled until OUTS11_ALLOW_LIVE_PAYMENTS="true" and UPI_GATEWAY_WEBHOOK_SECRET are configured.',
    };
  }

  // 5. Raw Razorpay keys present with unrecognized prefix
  const rawRzpId = cleanEnvSecret(process.env.RAZORPAY_KEY_ID);
  const rawRzpSec = cleanEnvSecret(process.env.RAZORPAY_KEY_SECRET);
  if (rawRzpId || rawRzpSec) {
    return {
      configured: false,
      mode: 'disabled',
      testModeOnly: !allowLive,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: false,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: false,
      message:
        'Razorpay configuration is incomplete or invalid. Ensure both RAZORPAY_KEY_ID (rzp_test_*) and RAZORPAY_KEY_SECRET are set.',
    };
  }

  if (!isProduction) {
    return {
      configured: false,
      mode: 'dev_mock',
      testModeOnly: true,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: false,
      devMockEnabled: true,
      livePaymentsEnabled: false,
      webhookConfigured: false,
      message:
        'Development UPI simulation active (no deployed payment gateway configured yet). Simulated payments never represent real financial transactions.',
    };
  }

  return {
    configured: false,
    mode: 'disabled',
    testModeOnly: !allowLive,
    upiGatewayConfigured: false,
    upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
    upiGatewayIsSandbox: false,
    razorpayConfigured: false,
    devMockEnabled: false,
    livePaymentsEnabled: false,
    webhookConfigured: false,
    message:
      'Payments are disabled on this server until Razorpay Test Mode credentials are configured.',
  };
}

export const UPI_GATEWAY_SETUP_INSTRUCTIONS = [
  '1. Host https://github.com/mynkdev-21/upi-gateway (Laravel 12, PHP 8.2+, MySQL) over HTTPS and configure at least one active UPI account.',
  '2. Add server environment variables: UPI_GATEWAY_BASE_URL, UPI_GATEWAY_API_KEY, UPI_GATEWAY_API_SECRET, and UPI_GATEWAY_WEBHOOK_SECRET.',
  '3. Use test_key_* / test_sec_* for isolated UPI Sandbox mode, or set OUTS11_ALLOW_LIVE_PAYMENTS="true" with live key_* / sec_* credentials to enable live checkouts.',
] as const;

export const RAZORPAY_SETUP_INSTRUCTIONS = [
  '1. Set RAZORPAY_KEY_ID (starting with rzp_test_...) and RAZORPAY_KEY_SECRET in server Secrets.',
  '2. Keep OUTS11_ALLOW_LIVE_PAYMENTS="false" to ensure real live transactions stay blocked.',
  '3. Restart or redeploy the backend service after updating Secrets so the server loads the latest environment variables.',
] as const;

