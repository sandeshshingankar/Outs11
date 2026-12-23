export type PaymentGatewayMode = 'disabled' | 'payu_test' | 'payu_live';

export interface PaymentGatewayStatus {
  configured: boolean;
  mode: PaymentGatewayMode;
  payuConfigured: boolean;
  payuMode: 'disabled' | 'test' | 'live';
  payuActionUrl: string | null;
  testModeOnly: boolean;
  upiGatewayConfigured: boolean;
  upiGatewayBaseUrlConfigured: boolean;
  upiGatewayIsSandbox: boolean;
  devMockEnabled: boolean;
  livePaymentsEnabled: boolean;
  webhookConfigured: boolean;
  message: string;
}

export interface PayuServerCredentials {
  key: string;
  salt: string;
  mode: 'test' | 'live';
  isTest: boolean;
  actionUrl: string;
  verifyUrl: string;
}

export interface UpiGatewayServerCredentials {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
  sandboxWebhookSecret: string;
  isSandbox: boolean;
}

export const PAYU_TEST_ACTION_URL = 'https://test.payu.in/_payment';
export const PAYU_LIVE_ACTION_URL = 'https://secure.payu.in/_payment';
export const PAYU_TEST_VERIFY_URL = 'https://test.payu.in/merchant/postservice.php?form=2';
export const PAYU_LIVE_VERIFY_URL = 'https://info.payu.in/merchant/postservice.php?form=2';

export const ALLOWED_PAYU_ACTION_URLS = new Set<string>([
  PAYU_TEST_ACTION_URL,
  PAYU_LIVE_ACTION_URL,
]);

export const PAYMENTS_UNAVAILABLE_MESSAGE =
  'Payments are not configured yet. Add PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT in Secrets to enable PayU checkout. Free features remain open.';

export const PAYU_SETUP_INSTRUCTIONS: string[] = [
  '1. Get your Merchant Key and Salt from the PayU Dashboard (Developers → Key & Salt).',
  '2. Add PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT as server-side secrets in AI Studio Secrets.',
  '3. Set PAYU_MODE="test" for sandbox testing (or "live" together with OUTS11_ALLOW_LIVE_PAYMENTS="true").',
  '4. Optionally configure your PayU Webhook URL to /api/payments/payu/webhook.',
];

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
 * Validates and normalizes an external HTTPS gateway base URL on the server.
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
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.startsWith('169.254.')
    ) {
      return null;
    }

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

export function isLivePaymentsAllowed(): boolean {
  return cleanEnvSecret(process.env.OUTS11_ALLOW_LIVE_PAYMENTS).toLowerCase() === 'true';
}

export function getPayuCredentials(): {
  credentials: PayuServerCredentials | null;
  blockedReason: string | null;
} {
  const key = cleanEnvSecret(process.env.PAYU_MERCHANT_KEY);
  const salt = cleanEnvSecret(process.env.PAYU_MERCHANT_SALT);
  const rawMode = cleanEnvSecret(process.env.PAYU_MODE).toLowerCase();

  if (!key || !salt) {
    return {
      credentials: null,
      blockedReason: PAYMENTS_UNAVAILABLE_MESSAGE,
    };
  }

  const mode: 'test' | 'live' = rawMode === 'live' ? 'live' : 'test';
  if (mode === 'live' && !isLivePaymentsAllowed()) {
    return {
      credentials: null,
      blockedReason:
        'Live PayU payments are blocked until OUTS11_ALLOW_LIVE_PAYMENTS="true" is set. Use PAYU_MODE="test" for sandbox testing.',
    };
  }

  return {
    credentials: {
      key,
      salt,
      mode,
      isTest: mode === 'test',
      actionUrl: mode === 'live' ? PAYU_LIVE_ACTION_URL : PAYU_TEST_ACTION_URL,
      verifyUrl: mode === 'live' ? PAYU_LIVE_VERIFY_URL : PAYU_TEST_VERIFY_URL,
    },
    blockedReason: null,
  };
}

export function getPaymentGatewayConfig(): PaymentGatewayStatus {
  const { credentials, blockedReason } = getPayuCredentials();

  if (!credentials) {
    return {
      configured: false,
      mode: 'disabled',
      payuConfigured: false,
      payuMode: 'disabled',
      payuActionUrl: null,
      testModeOnly: true,
      upiGatewayConfigured: false,
      upiGatewayBaseUrlConfigured: false,
      upiGatewayIsSandbox: false,
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: false,
      message: blockedReason || PAYMENTS_UNAVAILABLE_MESSAGE,
    };
  }

  const isTest = credentials.mode === 'test';
  return {
    configured: true,
    mode: isTest ? 'payu_test' : 'payu_live',
    payuConfigured: true,
    payuMode: credentials.mode,
    payuActionUrl: credentials.actionUrl,
    testModeOnly: isTest,
    upiGatewayConfigured: false,
    upiGatewayBaseUrlConfigured: false,
    upiGatewayIsSandbox: false,
    devMockEnabled: false,
    livePaymentsEnabled: !isTest,
    webhookConfigured: true,
    message: isTest
      ? 'PayU Test Mode active (sandbox only — no real money charged).'
      : 'PayU Live Payments active.',
  };
}
