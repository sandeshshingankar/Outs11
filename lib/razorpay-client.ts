'use client';

export interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailedEvent {
  error?: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', callback: (resp: RazorpayFailedEvent) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

export type RazorpayUxStage =
  | 'processing'
  | 'pending_verification'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'network_error';

let razorpayScriptPromise: Promise<boolean> | null = null;
const activeCheckoutLocks = new Set<string>();

function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /network|failed to fetch|load failed|net::|timeout|aborted/i.test(msg);
}

export async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener(
        'error',
        () => {
          razorpayScriptPromise = null;
          resolve(false);
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

export interface RazorpayFlowVerifiedData {
  verified: true;
  alreadyVerified?: boolean;
  committedOnServer: boolean;
  mode: 'razorpay_test' | 'razorpay_live';
  isTestMode: boolean;
  isolatedTestRecord: boolean;
  orderId: string;
  paymentId: string;
  amountPaise?: number;
  fundingStatus: 'verified' | 'sandbox_paid';
  fundingGateway: 'razorpay_test' | 'razorpay_live';
  orderState: 'PAID';
}

export type RazorpayFlowOutcome =
  | { status: 'verified'; data: RazorpayFlowVerifiedData; message: string }
  | { status: 'pending_verification'; message: string; orderId: string }
  | { status: 'cancelled'; message: string; orderId?: string }
  | { status: 'failed'; message: string; orderId?: string }
  | { status: 'network_error'; message: string; orderId?: string }
  | { status: 'error'; message: string; orderId?: string };

export async function reconcileRazorpayPayment(params: {
  recordId: string;
  purpose: 'listing' | 'transaction' | 'ad';
  orderId?: string;
  getIdToken: () => Promise<string>;
}): Promise<
  | { status: 'verified'; data: RazorpayFlowVerifiedData; message: string }
  | { status: 'pending_verification'; orderId: string; message: string }
  | { status: 'unpaid'; message: string }
  | { status: 'error'; message: string }
> {
  try {
    const idToken = await params.getIdToken();
    const res = await fetch('/api/payments/razorpay/reconcile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
      body: JSON.stringify({
        recordId: params.recordId,
        purpose: params.purpose,
        ...(params.orderId ? { orderId: params.orderId } : {}),
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      found?: boolean;
      verified?: boolean;
      pendingVerification?: boolean;
      committedOnServer?: boolean;
      orderId?: string;
      paymentId?: string;
      fundingStatus?: 'verified' | 'sandbox_paid';
      mode?: 'razorpay_test' | 'razorpay_live';
      isTestMode?: boolean;
      message?: string;
    };

    if (json.verified && json.committedOnServer && json.orderId) {
      const mode: 'razorpay_test' | 'razorpay_live' =
        json.mode === 'razorpay_live' ? 'razorpay_live' : 'razorpay_test';
      const isTest = mode === 'razorpay_test';
      return {
        status: 'verified',
        message:
          json.message ||
          (isTest
            ? 'Recovered Test Mode payment ✓ (Isolated Test Mode).'
            : 'Recovered verified Razorpay payment ✓'),
        data: {
          verified: true,
          alreadyVerified: true,
          committedOnServer: true,
          mode,
          isTestMode: isTest,
          isolatedTestRecord: isTest,
          orderId: json.orderId,
          paymentId: json.paymentId || '',
          fundingStatus: json.fundingStatus || (isTest ? 'sandbox_paid' : 'verified'),
          fundingGateway: mode,
          orderState: 'PAID',
        },
      };
    }

    if (res.status === 202 || json.pendingVerification) {
      return {
        status: 'pending_verification',
        orderId: json.orderId || params.orderId || '',
        message:
          json.message ||
          'Verification pending — waiting for Razorpay capture confirmation.',
      };
    }

    return {
      status: 'unpaid',
      message: json.message || 'No pending or captured Razorpay payment found.',
    };
  } catch (err) {
    return {
      status: 'error',
      message: isLikelyNetworkError(err)
        ? 'Network error while checking payment status.'
        : 'Could not check payment status.',
    };
  }
}

export async function startRazorpayCheckoutFlow(params: {
  recordId: string;
  purpose: 'listing' | 'transaction' | 'ad';
  name: string;
  description: string;
  prefill: { name: string; email: string };
  getIdToken: () => Promise<string>;
  onAttemptFailed?: (message: string) => void;
  onStatusChange?: (stage: RazorpayUxStage, message: string) => void;
}): Promise<RazorpayFlowOutcome> {
  const lockKey = `${params.purpose}:${params.recordId}`;
  if (activeCheckoutLocks.has(lockKey)) {
    return {
      status: 'error',
      message: 'Payment processing is already in progress for this item. Please wait.',
    };
  }
  activeCheckoutLocks.add(lockKey);

  let idToken = '';
  let orderId = '';

  const emit = (stage: RazorpayUxStage, msg: string) => {
    params.onStatusChange?.(stage, msg);
  };

  try {
    emit('processing', 'Payment processing — creating Razorpay Test Mode order...');

    try {
      idToken = await params.getIdToken();
    } catch (err) {
      const msg = isLikelyNetworkError(err)
        ? 'Network error: unable to verify your session. Check your connection and retry.'
        : 'Could not authenticate your session for payment.';
      emit(isLikelyNetworkError(err) ? 'network_error' : 'failed', msg);
      return {
        status: isLikelyNetworkError(err) ? 'network_error' : 'error',
        message: msg,
      };
    }

    let orderRes: Response;
    try {
      orderRes = await fetch('/api/payments/razorpay/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
        body: JSON.stringify({
          recordId: params.recordId,
          transactionId: params.recordId,
          purpose: params.purpose,
        }),
      });
    } catch (err) {
      const msg =
        'Network error: could not reach the OUTS11 payment server. Check your internet connection and retry.';
      emit('network_error', msg);
      return { status: isLikelyNetworkError(err) ? 'network_error' : 'error', message: msg };
    }

    const orderJson = (await orderRes.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      keyId?: string;
      orderId?: string;
      paymentId?: string;
      reconciled?: boolean;
      pendingVerification?: boolean;
      fundingStatus?: 'verified' | 'sandbox_paid';
      amountPaise?: number;
      mode?: 'razorpay_test' | 'razorpay_live';
    };

    if (orderRes.status === 409 && orderJson.reconciled && orderJson.orderId) {
      const mode: 'razorpay_test' | 'razorpay_live' =
        orderJson.mode === 'razorpay_live' ? 'razorpay_live' : 'razorpay_test';
      const isTest = mode === 'razorpay_test';
      const successMsg =
        orderJson.message ||
        (isTest
          ? 'Recovered Test Mode payment ✓ (Isolated Test Mode).'
          : 'Payment verified successfully ✓');
      emit('succeeded', successMsg);
      return {
        status: 'verified',
        message: successMsg,
        data: {
          verified: true,
          alreadyVerified: true,
          committedOnServer: true,
          mode,
          isTestMode: isTest,
          isolatedTestRecord: isTest,
          orderId: orderJson.orderId,
          paymentId: orderJson.paymentId || '',
          fundingStatus: orderJson.fundingStatus || (isTest ? 'sandbox_paid' : 'verified'),
          fundingGateway: mode,
          orderState: 'PAID',
        },
      };
    }

    if (orderRes.status === 202 || orderJson.pendingVerification) {
      const pendingMsg =
        orderJson.message ||
        'Verification pending — awaiting Razorpay confirmation before allowing a new payment.';
      emit('pending_verification', pendingMsg);
      return {
        status: 'pending_verification',
        orderId: orderJson.orderId || '',
        message: pendingMsg,
      };
    }

    if (!orderRes.ok || !orderJson.orderId || !orderJson.keyId) {
      const msg = orderJson.message || 'Could not start Razorpay payment order.';
      emit('failed', msg);
      return {
        status: 'error',
        message: msg,
      };
    }

    orderId = orderJson.orderId;

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      const msg =
        'Network error: could not load Razorpay Checkout script. Please check your connection and retry.';
      emit('network_error', msg);
      return {
        status: 'network_error',
        orderId,
        message: msg,
      };
    }

    const RazorpayCtor = window.Razorpay;

    return await new Promise<RazorpayFlowOutcome>((resolve) => {
      let finished = false;
      let lastFailureMessage = '';

      const settle = (outcome: RazorpayFlowOutcome) => {
        if (finished) return;
        finished = true;
        resolve(outcome);
      };

      try {
        emit('processing', 'Payment processing — complete payment in Razorpay Test Mode window...');
        const rzp = new RazorpayCtor({
          key: orderJson.keyId,
          amount: orderJson.amountPaise,
          currency: 'INR',
          name: orderJson.mode === 'razorpay_test' ? `${params.name} (TEST MODE)` : params.name,
          description: params.description.slice(0, 200),
          order_id: orderId,
          prefill: {
            name: params.prefill.name,
            email: params.prefill.email,
          },
          notes: {
            outs11RecordId: params.recordId,
            purpose: params.purpose,
            environment: orderJson.mode || 'razorpay_test',
          },
          theme: {
            color: '#635BFF',
          },
          modal: {
            confirm_close: true,
            ondismiss: async () => {
              if (finished) return;

              emit(
                'pending_verification',
                'Verification pending — checking Razorpay payment status before cancelling...'
              );

              try {
                const freshToken = await params.getIdToken().catch(() => idToken);
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 5000);
                const failRes = await fetch('/api/payments/razorpay/fail', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${freshToken}`,
                  },
                  keepalive: true,
                  signal: ctrl.signal,
                  body: JSON.stringify({
                    orderId,
                    status: lastFailureMessage ? 'failed' : 'cancelled',
                    ...(lastFailureMessage ? { errorDescription: lastFailureMessage } : {}),
                  }),
                }).finally(() => clearTimeout(timer));

                const failJson = (await failRes.json().catch(() => ({}))) as {
                  reconciledPaid?: boolean;
                  pendingVerification?: boolean;
                  committedOnServer?: boolean;
                  paymentId?: string;
                  mode?: 'razorpay_test' | 'razorpay_live';
                  isTestMode?: boolean;
                  fundingStatus?: 'verified' | 'sandbox_paid';
                  message?: string;
                };

                if (failJson.reconciledPaid && failJson.committedOnServer) {
                  const finalMode: 'razorpay_test' | 'razorpay_live' =
                    failJson.mode === 'razorpay_live' ? 'razorpay_live' : 'razorpay_test';
                  const isTest = finalMode === 'razorpay_test';
                  const recMsg =
                    failJson.message ||
                    (isTest
                      ? 'Test payment recovered & verified ✓ (Isolated Test Mode).'
                      : 'Payment recovered & verified ✓');
                  emit('succeeded', recMsg);
                  settle({
                    status: 'verified',
                    message: recMsg,
                    data: {
                      verified: true,
                      alreadyVerified: true,
                      committedOnServer: true,
                      mode: finalMode,
                      isTestMode: isTest,
                      isolatedTestRecord: isTest,
                      orderId,
                      paymentId: failJson.paymentId || '',
                      fundingStatus: failJson.fundingStatus || (isTest ? 'sandbox_paid' : 'verified'),
                      fundingGateway: finalMode,
                      orderState: 'PAID',
                    },
                  });
                  return;
                }

                if (failRes.status === 202 || failJson.pendingVerification) {
                  const pendingMsg =
                    failJson.message ||
                    'Verification pending — awaiting Razorpay confirmation before allowing a retry.';
                  emit('pending_verification', pendingMsg);
                  settle({
                    status: 'pending_verification',
                    orderId,
                    message: pendingMsg,
                  });
                  return;
                }
              } catch {
                // Fall back to regular failure/cancelled reporting if offline
              }

              if (lastFailureMessage) {
                emit('failed', lastFailureMessage);
                settle({
                  status: 'failed',
                  orderId,
                  message: lastFailureMessage,
                });
                return;
              }

              const cancelMsg =
                params.purpose === 'listing'
                  ? 'Payment cancelled — no amount was charged and your task remains saved as a draft.'
                  : 'Payment cancelled — checkout was closed before completing payment.';
              emit('cancelled', cancelMsg);
              settle({
                status: 'cancelled',
                orderId,
                message: cancelMsg,
              });
            },
          },
          handler: async (resp: RazorpayCheckoutResponse) => {
            emit('processing', 'Payment processing — verifying Razorpay signature on server...');
            try {
              const freshToken = await params.getIdToken().catch(() => idToken);
              const verifyRes = await fetch('/api/payments/razorpay/verify', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${freshToken}`,
                },
                cache: 'no-store',
                body: JSON.stringify({
                  ...resp,
                  recordId: params.recordId,
                  purpose: params.purpose,
                }),
              });

              const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
                verified?: boolean;
                pendingVerification?: boolean;
                alreadyVerified?: boolean;
                committedOnServer?: boolean;
                isolatedTestRecord?: boolean;
                mode?: 'razorpay_test' | 'razorpay_live';
                isTestMode?: boolean;
                orderId?: string;
                paymentId?: string;
                amountPaise?: number;
                fundingStatus?: 'verified' | 'sandbox_paid';
                message?: string;
                error?: string;
              };

              if (verifyRes.status >= 500 || verifyRes.status === 408 || verifyRes.status === 429) {
                const pendingMsg = 'Verification pending. Do not pay again. Reopen this item to check payment status.';
                emit('pending_verification', pendingMsg);
                settle({ status: 'pending_verification', orderId, message: pendingMsg });
                return;
              }
              if (verifyRes.status === 202 || verifyJson.pendingVerification) {
                const pendingMsg =
                  verifyJson.message ||
                  'Verification pending — awaiting Razorpay confirmation before publishing.';
                emit('pending_verification', pendingMsg);
                settle({
                  status: 'pending_verification',
                  orderId,
                  message: pendingMsg,
                });
                return;
              }

              if (!verifyRes.ok || !verifyJson.verified || !verifyJson.committedOnServer) {
                const failMsg =
                  verifyJson.message ||
                  'Payment failed or could not be persisted on server. Your task was not published.';
                emit('failed', failMsg);
                settle({
                  status: 'failed',
                  orderId,
                  message: failMsg,
                });
                return;
              }

              const finalMode: 'razorpay_test' | 'razorpay_live' =
                verifyJson.mode === 'razorpay_live' ? 'razorpay_live' : 'razorpay_test';
              const isTest = finalMode === 'razorpay_test';
              const successMsg = isTest
                ? 'Test payment successful ✓ (Isolated Test Mode — no real charge).'
                : 'Payment verified successfully ✓';

              emit('succeeded', successMsg);
              settle({
                status: 'verified',
                message: successMsg,
                data: {
                  verified: true,
                  alreadyVerified: Boolean(verifyJson.alreadyVerified),
                  committedOnServer: true,
                  mode: finalMode,
                  isTestMode: isTest,
                  isolatedTestRecord: Boolean(verifyJson.isolatedTestRecord ?? isTest),
                  orderId: verifyJson.orderId || resp.razorpay_order_id,
                  paymentId: verifyJson.paymentId || resp.razorpay_payment_id,
                  amountPaise: verifyJson.amountPaise,
                  fundingStatus:
                    verifyJson.fundingStatus === 'sandbox_paid' || isTest
                      ? 'sandbox_paid'
                      : 'verified',
                  fundingGateway: finalMode,
                  orderState: 'PAID',
                },
              });
            } catch {
              const pendingMsg = 'Verification pending. Do not pay again. Reopen this item to check payment status.';
              emit('pending_verification', pendingMsg);
              settle({ status: 'pending_verification', orderId, message: pendingMsg });
            }
          },
        });

        rzp.on('payment.failed', (evt: RazorpayFailedEvent) => {
          const reason =
            evt?.error?.description ||
            evt?.error?.reason ||
            'Payment failed at the bank or UPI app.';
          lastFailureMessage = `Payment failed: ${reason} Your draft stays saved — please retry checkout.`;
          emit('failed', lastFailureMessage);
          params.onAttemptFailed?.(lastFailureMessage);
          void fetch('/api/payments/razorpay/fail', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            keepalive: true,
            body: JSON.stringify({
              orderId,
              status: 'failed',
              errorCode: evt?.error?.code,
              errorDescription: reason,
            }),
          }).catch(() => {});
        });

        rzp.open();
      } catch {
        const msg = 'Could not open Razorpay Checkout modal. Please retry.';
        emit('failed', msg);
        settle({
          status: 'error',
          orderId,
          message: msg,
        });
      }
    });
  } catch (err) {
    const netMsg = isLikelyNetworkError(err)
      ? 'Network error: unable to connect to payment service.'
      : 'Unexpected error preparing payment checkout.';
    emit(isLikelyNetworkError(err) ? 'network_error' : 'failed', netMsg);
    return {
      status: isLikelyNetworkError(err) ? 'network_error' : 'error',
      orderId,
      message: netMsg,
    };
  } finally {
    activeCheckoutLocks.delete(lockKey);
  }
}
