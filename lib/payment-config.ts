export type PaymentGatewayMode =
  | 'dev_mock'
  | 'razorpay_test'
  | 'razorpay_live'
  | 'disabled';

export interface PaymentGatewayStatus {
  configured: boolean;
  mode: PaymentGatewayMode;
  devMockEnabled: boolean;
  livePaymentsEnabled: boolean;
  webhookConfigured: boolean;
  message: string;
}

/**
 * Inspects server environment variables to determine whether live/test Razorpay
 * is active or whether OUTS11 should run in clearly-labelled development mock mode.
 * Never activates live payments unless explicit approval env flags and webhook secret exist.
 */
export function getPaymentGatewayConfig(): PaymentGatewayStatus {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const allowLive = process.env.OUTS11_ALLOW_LIVE_PAYMENTS === 'true';
  const isProduction = process.env.NODE_ENV === 'production';

  const hasRazorpayPair = Boolean(keyId && keySecret);

  if (hasRazorpayPair) {
    if (keyId.startsWith('rzp_live_')) {
      if (allowLive && webhookSecret) {
        return {
          configured: true,
          mode: 'razorpay_live',
          devMockEnabled: false,
          livePaymentsEnabled: true,
          webhookConfigured: true,
          message: 'Live Razorpay marketplace payments are active.',
        };
      }
      return {
        configured: false,
        mode: 'disabled',
        devMockEnabled: false,
        livePaymentsEnabled: false,
        webhookConfigured: Boolean(webhookSecret),
        message:
          'Live Razorpay keys detected, but live payments are disabled until OUTS11_ALLOW_LIVE_PAYMENTS="true" and RAZORPAY_WEBHOOK_SECRET are set after marketplace approval.',
      };
    }

    return {
      configured: true,
      mode: 'razorpay_test',
      devMockEnabled: false,
      livePaymentsEnabled: false,
      webhookConfigured: Boolean(webhookSecret),
      message: 'Razorpay Test Mode credentials configured.',
    };
  }

  if (!isProduction) {
    return {
      configured: false,
      mode: 'dev_mock',
      devMockEnabled: true,
      livePaymentsEnabled: false,
      webhookConfigured: false,
      message:
        'Development-only mock payment mode active (Razorpay credentials optional in dev). Mock payments are never treated as real verified transactions.',
    };
  }

  return {
    configured: false,
    mode: 'disabled',
    devMockEnabled: false,
    livePaymentsEnabled: false,
    webhookConfigured: false,
    message:
      'Live payments are disabled until valid Razorpay credentials and marketplace approvals are configured.',
  };
}
