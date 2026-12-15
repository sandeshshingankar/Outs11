'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { formatInrFromPaise } from '@/lib/commission';

export interface UpiPaymentSuccessResult {
  orderId: string;
  clientOrderId: string;
  amountPaise: number;
  environment: 'live' | 'sandbox' | 'dev_simulation';
  isSimulation: boolean;
  verified: boolean;
  sandboxPaid: boolean;
  simulationPaid: boolean;
  fundingStatus: 'verified' | 'sandbox_paid' | 'dev_mock_paid';
  fundingGateway: 'upi_gateway' | 'upi_gateway_sandbox' | 'dev_mock';
  utr?: string;
  txnId?: string;
  settlementProofToken: string;
}

interface UpiOrderState {
  orderId: string;
  clientOrderId: string;
  amountPaise: number;
  status: 'pending' | 'paid' | 'expired' | 'under_review' | 'failed';
  environment: 'live' | 'sandbox' | 'dev_simulation';
  isTest: boolean;
  isSimulation: boolean;
  paymentUrl?: string;
  upiIntent?: string;
  expiresAt?: string;
  utr?: string;
  txnId?: string;
  settlementProofToken?: string;
  warning?: string;
}

interface UpiPaymentPanelProps {
  purpose: 'listing' | 'transaction' | 'ad';
  recordId: string;
  amountPaise: number;
  title: string;
  setupInstructions?: readonly string[];
  onPaid: (result: UpiPaymentSuccessResult) => Promise<void> | void;
  onError?: (msg: string) => void;
}

function buildAppSpecificUpiHref(
  upiIntent: string | undefined,
  scheme: 'phonepe' | 'gpay' | 'paytm' | 'bhim'
): string | undefined {
  if (!upiIntent) return undefined;
  const trimmed = upiIntent.trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay?')) return undefined;
  const queryPart = trimmed.slice('upi://pay?'.length);
  if (scheme === 'phonepe') return `phonepe://pay?${queryPart}`;
  if (scheme === 'gpay') return `tez://upi/pay?${queryPart}`;
  if (scheme === 'paytm') return `paytmmp://pay?${queryPart}`;
  return trimmed;
}

function mapSuccessResult(data: {
  orderId: string;
  clientOrderId: string;
  amountPaise: number;
  environment: 'live' | 'sandbox' | 'dev_simulation';
  isSimulation: boolean;
  utr?: string;
  txnId?: string;
  settlementProofToken: string;
}): UpiPaymentSuccessResult {
  const isLive = data.environment === 'live';
  const isSandbox = data.environment === 'sandbox';
  return {
    orderId: data.orderId,
    clientOrderId: data.clientOrderId,
    amountPaise: data.amountPaise,
    environment: data.environment,
    isSimulation: data.isSimulation,
    verified: isLive,
    sandboxPaid: isSandbox,
    simulationPaid: data.isSimulation,
    fundingStatus: isLive ? 'verified' : isSandbox ? 'sandbox_paid' : 'dev_mock_paid',
    fundingGateway: isLive ? 'upi_gateway' : isSandbox ? 'upi_gateway_sandbox' : 'dev_mock',
    utr: data.utr,
    txnId: data.txnId,
    settlementProofToken: data.settlementProofToken,
  };
}

export function UpiPaymentPanel({
  purpose,
  recordId,
  amountPaise,
  title,
  setupInstructions,
  onPaid,
  onError,
}: UpiPaymentPanelProps) {
  const { user } = useFirebase();
  const [order, setOrder] = useState<UpiOrderState | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [disabledMessage, setDisabledMessage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const onPaidRef = useRef(onPaid);
  const onErrorRef = useRef(onError);
  const notifiedOrderRef = useRef<string | null>(null);

  useEffect(() => {
    onPaidRef.current = onPaid;
    onErrorRef.current = onError;
  }, [onPaid, onError]);

  const notifyPaidOnce = useCallback((payload: UpiOrderState) => {
    if (!payload.settlementProofToken) return;
    if (notifiedOrderRef.current === payload.orderId) return;
    notifiedOrderRef.current = payload.orderId;
    void onPaidRef.current(
      mapSuccessResult({
        orderId: payload.orderId,
        clientOrderId: payload.clientOrderId,
        amountPaise: payload.amountPaise,
        environment: payload.environment,
        isSimulation: payload.isSimulation,
        utr: payload.utr,
        txnId: payload.txnId,
        settlementProofToken: payload.settlementProofToken,
      })
    );
  }, []);

  const checkOrderStatus = useCallback(
    async (orderId: string, silent = false) => {
      if (!user) return;
      if (!silent) setVerifying(true);
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(
          `/api/payments/upi-gateway/status?orderId=${encodeURIComponent(orderId)}`,
          {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: 'no-store',
          }
        );
        const json = (await res.json()) as Partial<UpiOrderState> & { message?: string };
        if (!res.ok || !json.orderId || !json.status) {
          if (!silent) {
            setErrorMsg(json.message || 'Could not verify payment status right now.');
          }
          return;
        }

        const nextOrder: UpiOrderState = {
          orderId: json.orderId,
          clientOrderId: json.clientOrderId || '',
          amountPaise: json.amountPaise || amountPaise,
          status: json.status,
          environment: json.environment || 'dev_simulation',
          isTest: Boolean(json.isTest),
          isSimulation: Boolean(json.isSimulation),
          paymentUrl: json.paymentUrl,
          upiIntent: json.upiIntent,
          expiresAt: json.expiresAt,
          utr: json.utr,
          txnId: json.txnId,
          settlementProofToken: json.settlementProofToken,
        };
        setOrder(nextOrder);

        if (nextOrder.status === 'paid' && nextOrder.settlementProofToken) {
          notifyPaidOnce(nextOrder);
        }
      } catch {
        if (!silent) {
          setErrorMsg('Network issue while checking payment status.');
        }
      } finally {
        if (!silent) setVerifying(false);
      }
    },
    [user, amountPaise, notifyPaidOnce]
  );

  const createOrReuseOrder = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setErrorMsg('Please sign in first to pay.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    setDisabledMessage('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/upi-gateway/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recordId,
          purpose,
        }),
      });

      const json = (await res.json()) as Partial<UpiOrderState> & {
        error?: string;
        message?: string;
      };

      if (res.status === 409 && json.orderId) {
        // Already paid in ledger — immediately recover settlement proof & verify
        await checkOrderStatus(json.orderId, true);
        return;
      }

      if (res.status === 503) {
        setDisabledMessage(
          json.message ||
            'UPI Gateway hosting or merchant credentials are not configured for production yet.'
        );
        return;
      }

      if (!res.ok || !json.orderId) {
        const msg = json.message || 'Could not start UPI payment checkout.';
        setErrorMsg(msg);
        onErrorRef.current?.(msg);
        return;
      }

      const nextOrder: UpiOrderState = {
        orderId: json.orderId,
        clientOrderId: json.clientOrderId || '',
        amountPaise: json.amountPaise || amountPaise,
        status: json.status || 'pending',
        environment: json.environment || 'dev_simulation',
        isTest: Boolean(json.isTest),
        isSimulation: Boolean(json.isSimulation),
        paymentUrl: json.paymentUrl,
        upiIntent: json.upiIntent,
        expiresAt: json.expiresAt,
        utr: json.utr,
        txnId: json.txnId,
        settlementProofToken: json.settlementProofToken,
        warning: json.warning,
      };
      setOrder(nextOrder);

      if (nextOrder.status === 'paid' && nextOrder.settlementProofToken) {
        notifyPaidOnce(nextOrder);
      }
    } catch {
      setErrorMsg('Could not reach UPI checkout service.');
    } finally {
      setLoading(false);
    }
  }, [user, recordId, purpose, amountPaise, checkOrderStatus, notifyPaidOnce]);

  useEffect(() => {
    const t = setTimeout(() => {
      notifiedOrderRef.current = null;
      void createOrReuseOrder();
    }, 0);
    return () => clearTimeout(t);
  }, [createOrReuseOrder]);

  useEffect(() => {
    const intent = order?.upiIntent;
    if (!intent) return;
    let active = true;
    QRCode.toDataURL(intent, { width: 220, margin: 2 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [order?.upiIntent]);

  // Poll upstream/ledger automatically while awaiting UPI confirmation
  useEffect(() => {
    if (!order?.orderId) return;
    if (order.status !== 'pending' && order.status !== 'under_review') return;

    const interval = setInterval(() => {
      void checkOrderStatus(order.orderId, true);
    }, 3000);

    return () => clearInterval(interval);
  }, [order?.orderId, order?.status, checkOrderStatus]);

  const handleSimulateOutcome = async (event: 'order.paid' | 'order.expired') => {
    if (!user || !order || simulating) return;
    setSimulating(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/upi-gateway/simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ orderId: order.orderId, event }),
      });

      const json = (await res.json()) as {
        orderId?: string;
        status?: UpiOrderState['status'];
        utr?: string;
        txnId?: string;
        settlementProofToken?: string;
        message?: string;
      };

      if (!res.ok || !json.status) {
        setErrorMsg(json.message || 'Could not simulate UPI payment outcome.');
        return;
      }

      const updated: UpiOrderState = {
        ...order,
        status: json.status,
        utr: json.utr,
        txnId: json.txnId,
        settlementProofToken: json.settlementProofToken,
      };
      setOrder(updated);

      if (updated.status === 'paid' && updated.settlementProofToken) {
        notifyPaidOnce(updated);
      }
    } catch {
      setErrorMsg('Simulation request failed.');
    } finally {
      setSimulating(false);
    }
  };

  if (loading) {
    return (
      <div className="p-5 rounded-2xl bg-light-surface border border-light-outline flex items-center justify-center gap-2.5 text-sm font-bold text-brand-purple">
        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
        <span>Opening UPI Checkout...</span>
      </div>
    );
  }

  if (disabledMessage) {
    return (
      <div className="p-4 rounded-2xl bg-warning-soft text-on-warning-soft border border-warning/40 flex flex-col gap-2.5 text-xs">
        <div className="flex items-start gap-2 font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{disabledMessage}</span>
        </div>
        <div className="p-3 rounded-xl bg-light-surface-container text-light-on-surface border border-light-outline-variant flex flex-col gap-1">
          <span className="font-bold">How to connect live or sandbox UPI Gateway:</span>
          {(
            setupInstructions || [
              '1. Host https://github.com/mynkdev-21/upi-gateway (Laravel 12, PHP 8.2+, MySQL) over HTTPS.',
              '2. Set UPI_GATEWAY_BASE_URL, UPI_GATEWAY_API_KEY, UPI_GATEWAY_API_SECRET, and UPI_GATEWAY_WEBHOOK_SECRET on the server.',
              '3. Set OUTS11_ALLOW_LIVE_PAYMENTS="true" when live merchant keys are active.',
            ]
          ).map((step) => (
            <span key={step} className="text-[11px] text-light-on-surface-variant">
              {step}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (errorMsg && !order) {
    return (
      <div className="p-4 rounded-2xl bg-error-soft text-on-error-soft flex flex-col gap-3 text-xs">
        <div className="flex items-start gap-2 font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => void createOrReuseOrder()}
          className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold w-fit inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry Checkout</span>
        </button>
      </div>
    );
  }

  if (!order) return null;

  const isFailedOrExpired = order.status === 'expired' || order.status === 'failed';
  const isPaid = order.status === 'paid';
  const phonePeHref = buildAppSpecificUpiHref(order.upiIntent, 'phonepe');
  const gpayHref = buildAppSpecificUpiHref(order.upiIntent, 'gpay');
  const paytmHref = buildAppSpecificUpiHref(order.upiIntent, 'paytm');
  const bhimHref = buildAppSpecificUpiHref(order.upiIntent, 'bhim');

  return (
    <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-brand-purple" aria-hidden="true" />
          <span className="text-sm font-bold text-light-on-surface">
            UPI Checkout · {formatInrFromPaise(order.amountPaise)}
          </span>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
            order.environment === 'live'
              ? 'bg-success-soft text-on-success-soft'
              : 'bg-warning-soft text-on-warning-soft'
          }`}
        >
          {order.environment === 'live'
            ? 'Verified UPI Gateway'
            : order.environment === 'sandbox'
              ? 'UPI Sandbox (Test Mode)'
              : 'Dev UPI Simulation (Test Only)'}
        </span>
      </div>

      {order.environment !== 'live' && (
        <div className="p-3 rounded-xl bg-warning-soft/75 text-on-warning-soft text-xs font-medium border border-warning/40">
          {order.environment === 'sandbox'
            ? 'UPI Gateway Sandbox mode: test payments use test_key_* credentials and never move real funds.'
            : 'Development simulation only: no external UPI Gateway server is connected yet and no real money is charged.'}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isPaid ? (
        <div className="p-4 rounded-2xl bg-success-soft text-on-success-soft flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <div className="text-xs font-bold">
            <p>
              {order.isSimulation
                ? 'Simulation paid — publishing automatically...'
                : order.isTest
                  ? 'Sandbox payment verified — publishing automatically...'
                  : 'UPI payment verified — publishing automatically...'}
            </p>
            {order.utr && <p className="font-mono text-[11px] mt-0.5">UTR: {order.utr}</p>}
          </div>
        </div>
      ) : isFailedOrExpired ? (
        <div className="p-4 rounded-2xl bg-error-soft text-on-error-soft flex flex-col gap-3">
          <div className="flex items-start gap-2 text-xs font-bold">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              UPI order {order.status} for &ldquo;{title}&rdquo;. No money was captured and your
              draft was not published.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void createOrReuseOrder()}
            className="min-h-[44px] px-5 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Generate Fresh UPI QR</span>
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-center">
            <div className="rounded-2xl bg-white p-3 border border-light-outline-variant flex flex-col items-center justify-center gap-1.5 mx-auto sm:mx-0">
              {order.upiIntent && qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt={`UPI QR code for ${formatInrFromPaise(order.amountPaise)}`}
                  className="w-40 h-40 object-contain"
                />
              ) : (
                <div className="w-40 h-40 grid place-items-center text-xs text-light-on-surface-variant">
                  Preparing QR...
                </div>
              )}
              <span className="text-[11px] font-mono font-bold text-brand-midnight">
                Scan with any UPI app
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              <span className="text-xs font-bold text-light-on-surface flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-brand-purple" aria-hidden="true" />
                <span>Pay directly using a UPI app:</span>
              </span>

              <div className="grid grid-cols-2 gap-2">
                {phonePeHref && (
                  <a
                    href={phonePeHref}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-brand-purple text-on-brand-purple text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-brand-purple-deep"
                  >
                    <span>PhonePe</span>
                  </a>
                )}
                {gpayHref && (
                  <a
                    href={gpayHref}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-brand-midnight text-on-brand-midnight text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <span>Google Pay</span>
                  </a>
                )}
                {paytmHref && (
                  <a
                    href={paytmHref}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-brand-orange text-on-brand-orange text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <span>Paytm</span>
                  </a>
                )}
                {bhimHref && (
                  <a
                    href={bhimHref}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-light-outline bg-light-surface-container text-light-on-surface text-xs font-bold flex items-center justify-center gap-1.5 hover:border-brand-purple"
                  >
                    <span>BHIM / Any UPI</span>
                  </a>
                )}
              </div>

              {order.paymentUrl && (
                <a
                  href={order.paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center justify-center gap-1.5 w-fit"
                >
                  <span>Open Gateway Checkout Page</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void checkOrderStatus(order.orderId, false)}
                  className="min-h-[40px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-brand-purple disabled:opacity-50"
                >
                  {verifying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-brand-purple" aria-hidden="true" />
                  )}
                  <span>
                    {order.status === 'under_review'
                      ? 'Payment Under Review — Recheck'
                      : 'Verify Payment Status'}
                  </span>
                </button>
              </div>

              <span className="text-[11px] font-mono text-light-on-surface-variant">
                Order ID: {order.orderId}
              </span>
            </div>
          </div>

          {order.isSimulation && (
            <div className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={simulating}
                onClick={() => void handleSimulateOutcome('order.paid')}
                className="min-h-[44px] px-5 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep disabled:opacity-50"
              >
                {simulating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>Simulate Paid ({formatInrFromPaise(order.amountPaise)} Test)</span>
              </button>

              <button
                type="button"
                disabled={simulating}
                onClick={() => void handleSimulateOutcome('order.expired')}
                className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold text-error inline-flex items-center gap-1.5 cursor-pointer hover:bg-error-soft/40 disabled:opacity-50"
              >
                <span>Simulate Expired / Failed</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
