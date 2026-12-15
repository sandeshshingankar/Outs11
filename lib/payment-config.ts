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

/**
 * Validates and normalizes UPI_GATEWAY_BASE_URL on the server.
 * Blocks metadata/link-local addresses and requires HTTPS in production.
 */
export function resolveSafeUpiGatewayBaseUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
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
  const apiKey = (process.env.UPI_GATEWAY_API_KEY || '').trim();
  const apiSecret = (process.env.UPI_GATEWAY_API_SECRET || '').trim();
  const webhookSecret = (process.env.UPI_GATEWAY_WEBHOOK_SECRET || '').trim();
  const sandboxWebhookSecret = (process.env.UPI_GATEWAY_SANDBOX_WEBHOOK_SECRET || '').trim();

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

/**
 * Resolves the active OUTS11 payment gateway configuration cleanly on the server.
 * Prioritizes mynkdev-21/upi-gateway (UPI_GATEWAY_*), keeps Razorpay optional,
 * and falls back to isolated non-financial dev simulations in non-production.
 */
export function getPaymentGatewayConfig(): PaymentGatewayStatus {
  const upi = getUpiGatewayCredentials();
  const allowLive = process.env.OUTS11_ALLOW_LIVE_PAYMENTS === 'true';
  const isProduction = process.env.NODE_ENV === 'production';
  const rawBaseUrl = (process.env.UPI_GATEWAY_BASE_URL || '').trim();

  if (upi) {
    if (upi.isSandbox) {
      return {
        configured: true,
        mode: 'upi_gateway_sandbox',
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

    return {
      configured: false,
      mode: 'disabled',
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

  // Optional Razorpay adapter (non-mandatory; omitted by default)
  const rzpKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const rzpKeySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const rzpWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (rzpKeyId && rzpKeySecret) {
    if (rzpKeyId.startsWith('rzp_live_')) {
      if (allowLive && rzpWebhookSecret) {
        return {
          configured: true,
          mode: 'razorpay_live',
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
        upiGatewayConfigured: false,
        upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
        upiGatewayIsSandbox: false,
        razorpayConfigured: false,
        devMockEnabled: false,
        livePaymentsEnabled: false,
        webhookConfigured: Boolean(rzpWebhookSecret),
        message:
          'Live Razorpay keys detected, but live payments are disabled until OUTS11_ALLOW_LIVE_PAYMENTS="true" and RAZORPAY_WEBHOOK_SECRET are set.',
      };
    }

    return {
      configured: true,
      mode: 'razorpay_test',
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: true,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(rzpWebhookSecret),
      message: 'Optional Razorpay Test Mode credentials configured.',
    };
  }

  if (!isProduction) {
    return {
      configured: false,
      mode: 'dev_mock',
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
      upiGatewayIsSandbox: false,
      razorpayConfigured: false,
      devMockEnabled: true,
      livePaymentsEnabled: false,
      webhookConfigured: false,
      message:
        'Development UPI simulation active (no deployed UPI Gateway server configured yet). Simulated payments never represent real financial transactions.',
    };
  }

  return {
    configured: false,
    mode: 'disabled',
    upiGatewayConfigured: false,
    upiGatewayBaseUrlConfigured: Boolean(rawBaseUrl),
    upiGatewayIsSandbox: false,
    razorpayConfigured: false,
    devMockEnabled: false,
    livePaymentsEnabled: false,
    webhookConfigured: false,
    message:
      'Production payments are disabled until UPI_GATEWAY_BASE_URL, UPI_GATEWAY_API_KEY, UPI_GATEWAY_API_SECRET, UPI_GATEWAY_WEBHOOK_SECRET, and OUTS11_ALLOW_LIVE_PAYMENTS="true" are configured.',
  };
}

export const UPI_GATEWAY_SETUP_INSTRUCTIONS = [
  '1. Host https://github.com/mynkdev-21/upi-gateway (Laravel 12, PHP 8.2+, MySQL) over HTTPS and configure at least one active UPI account.',
  '2. Add server environment variables: UPI_GATEWAY_BASE_URL, UPI_GATEWAY_API_KEY, UPI_GATEWAY_API_SECRET, and UPI_GATEWAY_WEBHOOK_SECRET.',
  '3. Use test_key_* / test_sec_* for isolated UPI Sandbox mode, or set OUTS11_ALLOW_LIVE_PAYMENTS="true" with live key_* / sec_* credentials to enable live checkouts.',
] as const;

