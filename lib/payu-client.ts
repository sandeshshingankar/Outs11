export type PayuPurpose = 'listing' | 'transaction' | 'ad';

const ALLOWED_PAYU_ACTIONS = new Set<string>([
  'https://test.payu.in/_payment',
  'https://secure.payu.in/_payment',
]);

export interface PayuInitiateResponse {
  actionUrl: string;
  fields: Record<string, string>;
  mode: 'payu_test' | 'payu_live';
  isTestMode: boolean;
  txnid: string;
  amountPaise: number;
  amountFormatted: string;
}

export interface PayuVerifyResponse {
  status: 'verified' | 'pending' | 'failed' | 'unpaid' | 'error';
  message: string;
  data?: {
    orderId: string;
    paymentId: string;
    mode: 'payu_test' | 'payu_live';
    isTestMode: boolean;
    fundingStatus: 'sandbox_paid' | 'verified';
    amountPaise: number;
    committedOnServer: boolean;
    settlementProofToken?: string;
    alreadyVerified?: boolean;
  };
}

/**
 * Initiates a server-signed PayU Hosted Checkout session and safely posts
 * the signed form parameters to PayU's official HTTPS endpoint.
 */
export async function startPayuCheckoutFlow(params: {
  purpose: PayuPurpose;
  recordId: string;
  phone?: string;
  getIdToken: () => Promise<string>;
  onStatusChange?: (stage: 'processing' | 'pending_verification' | 'failed', message: string) => void;
}): Promise<{ ok: true; txnid: string; isTestMode: boolean } | { ok: false; message: string }> {
  try {
    params.onStatusChange?.('processing', 'Preparing secure PayU checkout...');
    const idToken = await params.getIdToken();
    const res = await fetch('/api/payments/payu/initiate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        purpose: params.purpose,
        recordId: params.recordId,
        ...(params.phone ? { phone: params.phone } : {}),
      }),
    });

    const json = (await res.json().catch(() => ({}))) as Partial<PayuInitiateResponse> & {
      message?: string;
      error?: string;
    };

    if (!res.ok || !json.actionUrl || !json.fields) {
      const msg = json.message || 'Could not start PayU checkout. Please try again.';
      params.onStatusChange?.('failed', msg);
      return { ok: false, message: msg };
    }

    if (!ALLOWED_PAYU_ACTIONS.has(json.actionUrl)) {
      const msg = 'Blocked untrusted payment destination URL.';
      params.onStatusChange?.('failed', msg);
      return { ok: false, message: msg };
    }

    // Build and submit a standard HTML POST form using safe DOM APIs (no raw HTML injection).
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = json.actionUrl;
    form.style.display = 'none';

    for (const [name, value] of Object.entries(json.fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = String(value ?? '');
      form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();

    return {
      ok: true,
      txnid: String(json.txnid || ''),
      isTestMode: Boolean(json.isTestMode),
    };
  } catch {
    const msg = 'Network error starting PayU checkout. Please try again.';
    params.onStatusChange?.('failed', msg);
    return { ok: false, message: msg };
  }
}

export async function verifyPayuPayment(params: {
  purpose: PayuPurpose;
  recordId: string;
  txnid?: string;
  getIdToken: () => Promise<string>;
}): Promise<PayuVerifyResponse> {
  try {
    const idToken = await params.getIdToken();
    const res = await fetch('/api/payments/payu/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        purpose: params.purpose,
        recordId: params.recordId,
        ...(params.txnid ? { txnid: params.txnid } : {}),
      }),
    });

    const json = (await res.json().catch(() => ({}))) as PayuVerifyResponse;
    if (!res.ok) {
      return {
        status: 'error',
        message: json.message || 'Could not verify PayU payment status.',
      };
    }
    return json;
  } catch {
    return {
      status: 'error',
      message: 'Network error while verifying PayU payment status.',
    };
  }
}
