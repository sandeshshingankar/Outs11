'use client';
import {ActionIcon} from './ActionIcon';
import PartnerPayment from './PartnerPayment';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Info,
  Loader2,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { MediaUploader } from '@/components/MediaUploader';
import {
  CancellationScenario,
  formatInrFromPaise,
  simulateTestCancellationFee,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import { TransactionRecord } from '@/lib/marketplace-data';
import {
  TransactionState,
} from '@/lib/transactions';
import { usePopup } from '@/components/PopupProvider';
import { startPayuCheckoutFlow } from '@/lib/payu-client';

interface TransactionWorkspaceModalProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
  onUpdated: (updated: TransactionRecord) => void;
  onOpenChatWith: (tx: TransactionRecord) => void;
  onToast: (msg: string) => void;
}



export function TransactionWorkspaceModal({
  transaction,
  onClose,
  onUpdated,
  onOpenChatWith,
  onToast,
}: TransactionWorkspaceModalProps) {
  const { user, firstName, isAdmin } = useFirebase();
  const { confirm, alert } = usePopup();

  const [workFiles, setWorkFiles] = useState<UploadedAttachment[]>([]);
  const [sessionFiles, setSessionFiles] = useState<UploadedAttachment[]>([]);
  const [revisionNotes, setRevisionNotes] = useState('');
  const [revisionFiles, setRevisionFiles] = useState<UploadedAttachment[]>([]);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeCat, setDisputeCat] = useState<
    'Quality' | 'Non-delivery' | 'Payment' | 'Condition' | 'Safety' | 'Copyright'
  >('Quality');
  const [disputeDesc, setDisputeDesc] = useState('');
  const [disputeFiles, setDisputeFiles] = useState<UploadedAttachment[]>([]);

  const [gatewayInfo, setGatewayInfo] = useState<{
    configured: boolean;
    payuConfigured?: boolean;
    payuMode?: string;
    upiGatewayConfigured: boolean;
    mode: string;
    devMockEnabled: boolean;
    message?: string;
    setupInstructions?: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [paymentStage, setPaymentStage] = useState<{
    stage:
      | 'idle'
      | 'processing'
      | 'pending_verification'
      | 'succeeded'
      | 'failed'
      | 'refund_processing'
      | 'refund_completed';
    message: string;
  }>({ stage: 'idle', message: '' });
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [simScenario, setSimScenario] = useState<CancellationScenario>(
    'customer_unilateral_post_acceptance'
  );

  useEffect(() => {
    if (!transaction) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setWorkFiles(transaction.workAttachments || []);
      setSessionFiles(transaction.sessionMaterials || []);
      setRevisionNotes('');
      setRevisionFiles([]);
      setCancelOpen(false);
      setCancelReason('');
      setDisputeOpen(false);
      setDisputeDesc('');
      setDisputeFiles([]);
      setErrorMsg('');
      setPaymentStage({ stage: 'idle', message: '' });
    });

    fetch('/api/payments/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          payuConfigured?: boolean;
          payuMode?: string;
          upiGatewayConfigured?: boolean;
          mode?: string;
          devMockEnabled?: boolean;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayInfo({
              configured: Boolean(data.configured),
              payuConfigured: Boolean(data.payuConfigured),
              payuMode: data.payuMode || 'disabled',
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              mode: data.mode || 'disabled',
              devMockEnabled: Boolean(data.devMockEnabled),
              message: data.message,
              setupInstructions: Array.isArray(data.setupInstructions)
                ? data.setupInstructions
                : undefined,
            });
          }
        }
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [transaction]);

  if (!transaction || !user) return null;

  const isCustomer = user.uid === transaction.customerId;
  const isProvider = user.uid === transaction.providerId;
  const isTerminal =
    transaction.state === 'Settled' ||
    transaction.state === 'Refunded' ||
    transaction.state === 'Cancelled';
  const isFreePartner =
    transaction.baseAmountPaise === 0;


  const performStateTransition = async (
    nextState: TransactionState,
    note: string,
    extraPatch: Record<string, unknown> = {},
    attachedToMark: UploadedAttachment[] = []
  ) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const checkRes = await fetch(`/api/transactions/${transaction.id}/transition`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ nextState, note }),
      });

      const checkJson = (await checkRes.json()) as {
        allowed?: boolean;
        message?: string;
        historyEntry?: TransactionRecord['history'][number];
      };

      if (!checkRes.ok || !checkJson.allowed) {
        setErrorMsg(checkJson.message || 'Transition is not permitted.');
        return;
      }

      const historyEntry = checkJson.historyEntry || {
        state: nextState,
        actorId: user.uid,
        actorName: firstName || 'Student',
        note,
        timestamp: new Date().toISOString(),
      };
      const nextHistory = [...(transaction.history || []), historyEntry].slice(-32);

      const updatePayload: Record<string, unknown> = {
        ...extraPatch,
        state: nextState,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      };

      await updateDoc(doc(db, 'transactions', transaction.id), updatePayload);

      if (attachedToMark.length > 0) {
        await markAttachmentsAttached(
          attachedToMark,
          idToken,
          transaction.id,
          transaction.participantIds
        );
      }

      const updated: TransactionRecord = {
        ...transaction,
        ...(extraPatch as Partial<TransactionRecord>),
        state: nextState,
        history: nextHistory,
      };
      onUpdated(updated);
      onToast(`Transaction moved to "${nextState}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Could not update transaction state.');
    } finally {
      setBusy(false);
    }
  };

  const isLegacyGatewayTx =
    transaction.paymentGateway === 'razorpay_test' ||
    transaction.paymentGateway === 'razorpay_live' ||
    Boolean(transaction.razorpayPaymentId) ||
    Boolean(transaction.razorpayOrderId);

  const handleCompleteTestRefund = async () => {
    setErrorMsg('Payments and refunds are temporarily unavailable. Historical records remain preserved.');
    setPaymentStage({
      stage: 'failed',
      message: 'Payments and refunds are temporarily unavailable.',
    });
    return;
  };

  const handleSaveLearnMaterials = async () => {
    if (sessionFiles.length === 0) {
      setErrorMsg('Upload at least one session PDF, note, or slide deck first.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      await updateDoc(doc(db, 'transactions', transaction.id), {
        sessionMaterials: sessionFiles.slice(0, 8),
        updatedAt: serverTimestamp(),
      });
      await markAttachmentsAttached(
        sessionFiles,
        idToken,
        transaction.id,
        transaction.participantIds
      );
      onUpdated({ ...transaction, sessionMaterials: sessionFiles.slice(0, 8) });
      onToast('Private session materials saved for participants ✓');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Could not save session materials.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitWork = async () => {
    if (workFiles.length === 0) {
      setErrorMsg('Please attach at least one completed deliverable or proof file.');
      return;
    }
    await performStateTransition(
      'Work Submitted',
      `Submitted ${workFiles.length} deliverable attachment(s)`,
      { workAttachments: workFiles.slice(0, 8) },
      workFiles
    );
  };

  const handleRequestRevision = async () => {
    if (revisionNotes.trim().length < 5) {
      setErrorMsg('Please explain what needs to be revised (at least 5 characters).');
      return;
    }
    await performStateTransition(
      'Revision Requested',
      revisionNotes.trim().slice(0, 200),
      {
        revisionNotes: revisionNotes.trim().slice(0, 600),
        revisionAttachments: revisionFiles.slice(0, 6),
      },
      revisionFiles
    );
  };

  const handleCancelTransaction = async () => {
    if (isTerminal) return;
    const isPostAcceptancePaid =
      (transaction.state === 'Payment Verified' ||
        transaction.state === 'In Progress' ||
        transaction.state === 'Disputed') &&
      !isFreePartner &&
      transaction.customerTotalPaise > 0;
    if (isPostAcceptancePaid && cancelReason.trim().length < 5) {
      const msg = 'Please enter a short cancellation reason (at least 5 characters) before cancelling.';
      setErrorMsg(msg);
      void alert({ title: 'Reason Required', message: msg, tone: 'warning' });
      return;
    }
    const reasonText = (cancelReason.trim() || 'Cancelled before work completion').slice(0, 300);
    const needsRefund =
      (transaction.paymentStatus === 'verified' ||
        transaction.paymentStatus === 'dev_mock_paid' ||
        transaction.paymentStatus === 'sandbox_paid') &&
      !isFreePartner &&
      transaction.customerTotalPaise > 0;

    const ok = await confirm({
      title: needsRefund ? 'Cancel Order & Refund?' : 'Cancel Order?',
      message: needsRefund
        ? `Cancel "${transaction.title}" and initiate a full ${formatInrFromPaise(transaction.customerTotalPaise)} refund (₹0 cancellation fee)?`
        : `Cancel "${transaction.title}" now with ₹0 fee?`,
      confirmLabel: 'Confirm Cancellation',
      cancelLabel: 'Keep Order',
      tone: 'danger',
    });
    if (!ok) return;

    if (!needsRefund) {
      await performStateTransition('Cancelled', reasonText, {
        cancellationReason: reasonText,
        cancellationFeePaise: 0,
      });
      setCancelOpen(false);
      return;
    }

    const isPayuTx =
      transaction.paymentGateway === 'payu_test' || transaction.paymentGateway === 'payu_live';
    if (isPayuTx) {
      setBusy(true);
      setPaymentStage({ stage: 'refund_processing', message: 'Submitting PayU refund request...' });
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/payments/payu/refund', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            purpose: 'transaction',
            recordId: transaction.id,
            reason: reasonText,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          refundStatus?: string;
          message?: string;
        };
        if (!res.ok) {
          const msg = data.message || 'Could not initiate PayU refund.';
          setErrorMsg(msg);
          setPaymentStage({ stage: 'failed', message: msg });
          return;
        }
        const isRefunded = data.refundStatus === 'sandbox_refunded' || data.refundStatus === 'refunded';
        setPaymentStage({
          stage: 'refund_completed',
          message: data.message || 'PayU refund submitted.',
        });
        await performStateTransition(isRefunded ? 'Refunded' : 'Refund Processing', data.message || reasonText, {
          cancellationReason: reasonText,
          cancellationFeePaise: 0,
        });
        setCancelOpen(false);
      } catch {
        setErrorMsg('Network error submitting PayU refund.');
        setPaymentStage({ stage: 'failed', message: 'Network error submitting PayU refund.' });
      } finally {
        setBusy(false);
      }
      return;
    }

    setErrorMsg(
      isLegacyGatewayTx
        ? 'This older payment needs manual review. Contact Support with the transaction ID. Allow up to 8 working hours for payment verification. Refund timing is separate.'
        : 'Payments and refunds are temporarily unavailable.'
    );
    setPaymentStage({
      stage: 'failed',
      message: 'Payments and refunds are temporarily unavailable.',
    });
    return;
  };

  const handleRaiseDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disputeDesc.trim().length < 5) {
      setErrorMsg('Please describe the dispute clearly (at least 5 characters).');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const againstId =
        user.uid === transaction.customerId ? transaction.providerId : transaction.customerId;
      const cleanEvidence = disputeFiles.slice(0, 8);
      const disputeRef = await addDoc(collection(db, 'disputes'), {
        transactionId: transaction.id,
        listingId: transaction.listingId,
        raisedById: user.uid,
        raisedByName: (firstName || 'Student').slice(0, 60),
        againstId,
        participantIds: transaction.participantIds,
        category: disputeCat,
        description: disputeDesc.trim().slice(0, 1500),
        evidenceAttachments: cleanEvidence,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (cleanEvidence.length > 0) {
        await markAttachmentsAttached(
          cleanEvidence,
          idToken,
          disputeRef.id,
          transaction.participantIds
        );
      }
      await performStateTransition('Disputed', `Dispute raised: ${disputeCat}`);
      setDisputeOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'disputes');
      setErrorMsg('Could not submit dispute.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-5 sm:p-6 max-w-3xl w-full my-auto max-h-[94vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#D6F64A] border border-[#191522] text-[#191522] text-xs font-extrabold">
                {transaction.state}
              </span>
              <span className="text-xs font-bold text-[#191522]/70">
                {transaction.category} · Payment:{' '}
                {transaction.paymentGateway === 'dev_mock'
                  ? transaction.paymentStatus === 'dev_mock_refunded'
                    ? 'DEV MOCK REFUNDED (Not Real Money)'
                    : 'DEV MOCK PAID (Not Real Money)'
                  : transaction.paymentGateway === 'razorpay_test'
                    ? `LEGACY TEST (${transaction.paymentStatus})`
                    : transaction.paymentStatus}
              </span>
            </div>
            <h3 className="font-headline text-[22px] font-extrabold mt-1 text-[#191522]">{transaction.title}</h3>
            <p className="text-xs font-medium text-[#191522]/75">
              Customer: <strong className="text-[#191522]">{transaction.customerName}</strong> · Provider:{' '}
              <strong className="text-[#191522]">{transaction.providerName}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenChatWith(transaction)}
              className="min-h-[40px] px-3.5 py-2 rounded-full bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] hover:bg-[#6025E8] hover:text-white transition-colors text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Message</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace"
              className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#191522] bg-white p-3 text-sm font-bold">
          <span>Order status</span>
          <span className="rounded-full bg-[#6025E8] px-3 py-1 text-white">{transaction.state}</span>
        </div>

        {/* Simplified Role-Aware Price Summary + Expandable Details */}
        <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-[#191522]/65 block">
                {isFreePartner
                  ? 'Free collaboration'
                  : isProvider && !isCustomer
                    ? 'You earn'
                    : 'Total to pay'}
              </span>
              <span className="font-mono text-xl font-extrabold text-[#191522] tabular-nums">
                {isFreePartner
                  ? '₹0'
                  : isProvider && !isCustomer
                    ? formatInrFromPaise(transaction.providerPayoutPaise)
                    : formatInrFromPaise(transaction.customerTotalPaise)}
              </span>
            </div>

            {!isFreePartner && (
              <button
                type="button"
                onClick={() => setPriceDetailsOpen((v) => !v)}
                className="min-h-[36px] px-3.5 rounded-full bg-[#EDE2FF] border-2 border-[#191522] text-xs font-extrabold text-[#191522] inline-flex items-center gap-1 cursor-pointer hover:bg-[#6025E8] hover:text-white transition-colors"
              >
                <span>Price details</span>
                {priceDetailsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {priceDetailsOpen && !isFreePartner && (
            <div className="pt-2 border-t border-[#191522]/15 flex flex-col gap-1 text-xs text-[#191522]/85">
              <div className="flex justify-between">
                <span>Base amount</span>
                <span className="font-mono font-bold text-[#191522] tabular-nums">
                  {formatInrFromPaise(transaction.baseAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Customer fee (5%)</span>
                <span className="font-mono tabular-nums">
                  +{formatInrFromPaise(transaction.customerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total to pay</span>
                <span className="font-mono font-bold text-[#191522] tabular-nums">
                  {formatInrFromPaise(transaction.customerTotalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Performer fee (5%)</span>
                <span className="font-mono tabular-nums">
                  -{formatInrFromPaise(transaction.providerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between font-extrabold text-[#166534]">
                <span>Performer earns</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(transaction.providerPayoutPaise)}
                </span>
              </div>
              <p className="text-[11px] pt-1 text-[#191522]/65">
                Cancel before work starts for a full refund (₹0 fee). Standard payment gateway charges &amp; applicable taxes, if any, are separate from OUTS11&apos;s 5% platform fee.
              </p>
              {(transaction.legacyOrderId ||
                transaction.legacyPaymentId ||
                transaction.razorpayOrderId ||
                transaction.razorpayPaymentId) && (
                <div className="mt-1 pt-1.5 border-t border-[#191522]/15 flex flex-wrap gap-3 text-[11px] font-mono text-[#191522]/75">
                  {(transaction.legacyOrderId || transaction.razorpayOrderId) && (
                    <span>Order: {transaction.legacyOrderId || transaction.razorpayOrderId}</span>
                  )}
                  {(transaction.legacyPaymentId || transaction.razorpayPaymentId) && (
                    <span>Payment: {transaction.legacyPaymentId || transaction.razorpayPaymentId}</span>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setSimOpen((v) => !v)}
                className="text-[11px] font-extrabold text-[#6025E8] underline w-fit pt-1 cursor-pointer"
              >
                {simOpen
                  ? 'Hide TEST-ONLY Cancellation Fee Simulator'
                  : 'Open TEST-ONLY Cancellation Fee Simulator'}
              </button>
              {simOpen && (() => {
                const sim = simulateTestCancellationFee({
                  baseAmountPaise: transaction.baseAmountPaise,
                  paidAmountPaise: transaction.customerTotalPaise,
                  scenario: simScenario,
                });
                return (
                  <div className="mt-1 p-3 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold uppercase text-[10px] px-2 py-0.5 rounded bg-[#D97706] text-white">
                        TEST-ONLY SIMULATOR — REAL FEES REMAIN ₹0
                      </span>
                      <span className="text-[10px] font-bold">Rule: 2% of base, max ₹30</span>
                    </div>
                    <select
                      aria-label="Cancellation simulator scenario"
                      value={simScenario}
                      onChange={(e) => setSimScenario(e.target.value as CancellationScenario)}
                      className="rounded-lg border-2 border-[#191522]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#191522]"
                    >
                      <option value="customer_unilateral_post_acceptance">
                        Customer unilateral cancellation (after acceptance)
                      </option>
                      <option value="pre_selection">Pre-selection cancellation (Exempt ₹0)</option>
                      <option value="provider_initiated">Provider-initiated cancellation (Exempt ₹0)</option>
                      <option value="mutual_agreement">Mutual agreement (Exempt ₹0)</option>
                      <option value="provider_non_performance">Provider non-performance (Exempt ₹0)</option>
                      <option value="safety_concern">Safety concern (Exempt ₹0)</option>
                      <option value="fraud_suspected">Fraud concern (Exempt ₹0)</option>
                      <option value="technical_failure">Technical failure (Exempt ₹0)</option>
                      <option value="dispute_resolution">Dispute resolution (Exempt ₹0)</option>
                    </select>
                    <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span>Simulated fee: {formatInrFromPaise(sim.simulatedFeePaise)}</span>
                      <span>Simulated refund: {formatInrFromPaise(sim.simulatedRefundPaise)}</span>
                      <span>Real active fee: ₹0</span>
                    </div>
                    <p className="text-[11px] font-medium">{sim.explanation}</p>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {paymentStage.stage !== 'idle' && (
          <div className="p-3 rounded-xl bg-[#EDE2FF] border-2 border-[#6025E8] text-xs font-bold text-[#191522] flex items-center gap-2">
            {(paymentStage.stage === 'processing' ||
              paymentStage.stage === 'pending_verification' ||
              paymentStage.stage === 'refund_processing') && (
              <Loader2 className="w-4 h-4 animate-spin text-[#6025E8] shrink-0" aria-hidden="true" />
            )}
            <span>{paymentStage.message}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {transaction.category === 'Partner' && isFreePartner && transaction.state === 'In Progress' && (isCustomer || isProvider) && (
          <PartnerPayment id={transaction.id} key={transaction.id} user={user} payer={isCustomer}/>
        )}

        {/* Payment Checkout Box (Awaiting Payment) */}
        {transaction.state === 'Awaiting Payment' && !isFreePartner && (
          <div className="p-4 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] flex flex-col gap-2">
            <h4 className="text-sm font-extrabold flex items-center gap-1.5 tabular-nums">
              <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Total payable: {formatInrFromPaise(transaction.customerTotalPaise)}</span>
            </h4>
            <p className="text-xs font-medium">
              {gatewayInfo?.message ||
                'Complete checkout via PayU to verify payment and start work.'}
            </p>
            {gatewayInfo?.payuConfigured && isCustomer && (
              <div className="pt-1">
                <button
                  type="button"
                  disabled={paymentStage.stage === 'processing' || busy}
                  onClick={() => {
                    void startPayuCheckoutFlow({
                      purpose: 'transaction',
                      recordId: transaction.id,
                      getIdToken: () => user.getIdToken(),
                      onStatusChange: (stage, message) => setPaymentStage({ stage, message }),
                    });
                  }}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center gap-2 hover:bg-[#4F1CC7] disabled:opacity-60 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {paymentStage.stage === 'processing'
                      ? 'Redirecting to PayU...'
                      : gatewayInfo.mode === 'payu_test'
                        ? 'Pay via PayU (Test Mode)'
                        : 'Pay via PayU'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {(transaction.paymentGateway === 'dev_mock' ||
          transaction.paymentGateway === 'upi_gateway_sandbox' ||
          transaction.paymentGateway === 'razorpay_test' ||
          transaction.paymentGateway === 'payu_test') &&
          transaction.state !== 'Awaiting Payment' && (
            <div className="p-3 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>
                  {transaction.paymentGateway === 'payu_test'
                    ? 'PAYU TEST MODE:'
                    : transaction.paymentGateway === 'razorpay_test'
                      ? 'HISTORICAL TEST RECORD:'
                      : transaction.paymentGateway === 'upi_gateway_sandbox'
                        ? 'SANDBOX RECORD:'
                        : 'DEV SIMULATION RECORD:'}
                </strong>{' '}
                Non-financial test transaction (<code>{transaction.legacyPaymentId || transaction.razorpayPaymentId || 'test'}</code>).
              </span>
              {transaction.state === 'Refund Processing' &&
                (isCustomer || isAdmin) && (
                  <button
                    type="button"
                    disabled
                    onClick={() => void handleCompleteTestRefund()}
                    className="px-3.5 py-1.5 rounded-full bg-[#FF8500]/50 text-[#191522] border-2 border-[#191522]/40 font-extrabold cursor-not-allowed"
                  ><ActionIcon label={"Refunds Unavailable"}/>
                    Refunds Unavailable
                  </button>
                )}
            </div>
          )}

        {/* Learn Module: Session-Specific Private Materials */}
        {transaction.category === 'Learn' && (
          <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] flex flex-col gap-3">
            {!isTerminal && transaction.state === 'In Progress' && (
              <section className="rounded-2xl bg-[#DCF4FF] border-2 border-[#191522] p-4 text-[#191522]">
                <h4 className="font-extrabold text-[#191522]">Online peer learning</h4>
                <p className="text-sm my-2 text-[#191522]/85">Start a meeting in Google Meet. Copy its link and paste it into your chat. Google may require sign-in.</p>
                <div className="flex gap-3 flex-wrap items-center">
                  <a className="rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] font-extrabold px-4 py-2 text-xs" href="https://meet.google.com/new" target="_blank" rel="noreferrer noopener">Start Google Meet ↗</a>
                  <button type="button" className="font-extrabold text-xs text-[#6025E8] underline cursor-pointer" onClick={() => onOpenChatWith(transaction)}><ActionIcon label={"Open chat"}/>Open chat</button>
                </div>
              </section>
            )}
            <h4 className="text-sm font-extrabold text-[#191522]">Private Session Study Materials</h4>
            <p className="text-xs text-[#191522]/70">
              Accessible only to the enrolled student, tutor, and OUTS11 admins.
            </p>
            <AttachmentGallery attachments={transaction.sessionMaterials || []} contextId={transaction.id} />
            {!isTerminal && (
              <>
                <MediaUploader
                  module="learn"
                  attachments={sessionFiles}
                  onChange={setSessionFiles}
                  allowedKinds={['document', 'image', 'video']}
                  visibility="private"
                  contextId={transaction.id}
                  authorizedUserIds={transaction.participantIds}
                  maxFiles={6}
                  compact
                  label="Upload Session PDFs, Slides, Notes, or Recordings"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveLearnMaterials()}
                  className="px-4 py-2 rounded-full bg-[#75D5FF] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold w-fit cursor-pointer"
                ><ActionIcon label={"Save Session Materials"}/>
                  Save Session Materials
                </button>
              </>
            )}
          </div>
        )}

        {/* Work Deliverables & Review */}
        {(transaction.state === 'In Progress' ||
          transaction.state === 'Revision Requested' ||
          transaction.state === 'Work Submitted' ||
          transaction.state === 'Under Review' ||
          (transaction.workAttachments && transaction.workAttachments.length > 0)) && (
          <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] flex flex-col gap-3">
            <h4 className="text-sm font-extrabold text-[#191522]">Deliverables &amp; Completed Work</h4>
            {transaction.revisionNotes && (
              <div className="p-3 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs font-medium">
                <strong>Latest Revision Request:</strong> {transaction.revisionNotes}
              </div>
            )}
            <AttachmentGallery attachments={transaction.workAttachments || []} contextId={transaction.id} />
            {transaction.revisionAttachments && transaction.revisionAttachments.length > 0 && (
              <div>
                <p className="text-xs font-bold mb-1 text-[#191522]">Revision Reference Files:</p>
                <AttachmentGallery attachments={transaction.revisionAttachments} contextId={transaction.id} compact />
              </div>
            )}

            {isProvider &&
              (transaction.state === 'In Progress' ||
                transaction.state === 'Revision Requested') && (
                <div className="flex flex-col gap-2.5 pt-2 border-t border-[#191522]/15">
                  <MediaUploader
                    module={transaction.category.toLowerCase() as 'tasks' | 'learn' | 'partner'}
                    attachments={workFiles}
                    onChange={setWorkFiles}
                    allowedKinds={['image', 'video', 'document', 'archive']}
                    visibility="private"
                    contextId={transaction.id}
                    authorizedUserIds={transaction.participantIds}
                    maxFiles={6}
                    label="Add photos or files"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSubmitWork()}
                    className="px-5 py-2.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold w-fit inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Submit Work for Review</span>
                  </button>
                </div>
              )}

            {isCustomer &&
              (transaction.state === 'Work Submitted' || transaction.state === 'Under Review') && (
                <div className="flex flex-col gap-3 pt-2 border-t border-[#191522]/15">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void performStateTransition(
                          'Completed',
                          'Customer reviewed deliverables and approved completion'
                        )
                      }
                      className="px-5 py-2.5 rounded-full bg-[#16A34A] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Approve &amp; Mark Completed</span>
                    </button>
                  </div>

                  <div className="p-3 rounded-2xl bg-[#FFF9EE] border-2 border-[#191522]/30 flex flex-col gap-2">
                    <span className="text-xs font-extrabold flex items-center gap-1 text-[#191522]">
                      <RotateCcw className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                      <span>Or Request Revision</span>
                    </span>
                    <textarea
                      rows={2}
                      value={revisionNotes}
                      onChange={(e) => setRevisionNotes(e.target.value)}
                      placeholder="Specify changes needed..."
                      className="rounded-lg border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 p-2 text-xs focus:border-[#6025E8] focus:outline-none"
                    />
                    <MediaUploader
                      module="tasks"
                      attachments={revisionFiles}
                      onChange={setRevisionFiles}
                      allowedKinds={['image', 'document', 'archive']}
                      visibility="private"
                      contextId={transaction.id}
                      authorizedUserIds={transaction.participantIds}
                      maxFiles={4}
                      compact
                      label="Attach Revision Markups (Optional)"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRequestRevision()}
                      className="px-4 py-1.5 rounded-full bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#EDE2FF] text-xs font-extrabold w-fit cursor-pointer"
                    ><ActionIcon label={"Send Revision Request"}/>
                      Send Revision Request
                    </button>
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Admin Operations Transitions */}
        {isAdmin && !isTerminal && (
          <div className="p-3.5 rounded-2xl bg-[#FFE8CC] border-2 border-[#191522] text-[#191522] flex flex-wrap items-center gap-2 text-xs">
            <span className="font-extrabold text-[#191522] mr-2">Admin Ops:</span>
            {transaction.state === 'Completed' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void performStateTransition('Payout Processing', 'Admin initiated payout')
                }
                className="px-3 py-1.5 rounded-full bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] font-extrabold cursor-pointer"
              ><ActionIcon label={"Start Payout Processing"}/>
                Start Payout Processing
              </button>
            )}
            {(transaction.state === 'Completed' || transaction.state === 'Payout Processing') && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void performStateTransition('Settled', 'Admin confirmed payout settlement')
                }
                className="px-3 py-1.5 rounded-full bg-[#D6F64A] border-2 border-[#191522] text-[#191522] font-extrabold cursor-pointer"
              ><ActionIcon label={"Mark Settled"}/>
                Mark Settled
              </button>
            )}
            {transaction.state === 'Refund Processing' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void performStateTransition('Refunded', 'Admin confirmed refund', {
                    paymentStatus: 'refunded',
                  })
                }
                className="px-3 py-1.5 rounded-full bg-[#FF8500] border-2 border-[#191522] text-[#191522] font-extrabold cursor-pointer"
              ><ActionIcon label={"Mark Refunded"}/>
                Mark Refunded
              </button>
            )}
          </div>
        )}

        {/* History Log */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-extrabold text-[#191522]/75">State Audit Trail</span>
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto text-xs">
            {(transaction.history || []).map((h, i) => (
              <div
                key={`${h.timestamp}-${i}`}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#191522]/25 text-[#191522]/85 flex items-center justify-between gap-2"
              >
                <span>
                  <strong className="text-[#191522]">{h.state}</strong> — {h.note} ({h.actorName})
                </span>
                <span className="text-[10px] text-[#191522]/55 shrink-0">
                  {new Date(h.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Cancel / Dispute Footer Actions */}
        {!isTerminal && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t-2 border-[#191522]/15">
            <div className="flex flex-wrap gap-2">
              {(transaction.state === 'Awaiting Payment' ||
                transaction.state === 'Performer Selected' ||
                transaction.state === 'Payment Verified' ||
                (transaction.state === 'In Progress' && (transaction.workAttachments || []).length === 0) ||
                isAdmin) && (
                <button
                  type="button"
                  onClick={() => setCancelOpen((v) => !v)}
                  className="min-h-[40px] px-3.5 py-2 rounded-full bg-white border-2 border-[#DC2626] text-xs font-extrabold text-[#991B1B] cursor-pointer hover:bg-[#FEE2E2]"
                ><ActionIcon label={'Cancel Order (₹0 fee)'}/>
                  {transaction.state === 'In Progress'
                    ? 'Cancel Before Work / Refund'
                    : 'Cancel Order (₹0 fee)'}
                </button>
              )}
              {transaction.state !== 'Disputed' && (
                <button
                  type="button"
                  onClick={() => setDisputeOpen((v) => !v)}
                  className="min-h-[40px] px-3.5 py-2 rounded-full bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer hover:bg-[#FECACA]"
                >
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Raise Private Dispute</span>
                </button>
              )}
            </div>
          </div>
        )}

        {cancelOpen && (
          <div className="p-4 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] flex flex-col gap-2.5">
            <span className="text-xs font-extrabold text-[#991B1B]">
              Confirm Order Cancellation (₹0 fee)
            </span>
            <p className="text-xs text-[#7F1D1D]">
              {(transaction.paymentStatus === 'verified' ||
                transaction.paymentStatus === 'sandbox_paid' ||
                transaction.paymentStatus === 'dev_mock_paid') &&
              !isFreePartner
                ? `Cancelling now initiates a full ${formatInrFromPaise(transaction.customerTotalPaise)} refund with ₹0 fee.`
                : 'No payment was captured yet. Cancelling closes this order immediately at ₹0 fee.'}
            </p>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={
                transaction.state === 'In Progress' || transaction.state === 'Payment Verified'
                  ? 'Required reason for cancellation (at least 5 characters)...'
                  : 'Optional cancellation note...'
              }
              className="min-h-[40px] rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-xs focus:border-[#6025E8] focus:outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelTransaction()}
                className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#DC2626] text-white border-2 border-[#191522] text-xs font-extrabold w-fit cursor-pointer"
              ><ActionIcon label={"Confirm Cancellation"}/>
                Confirm Cancellation
              </button>
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                className="min-h-[40px] px-4 py-1.5 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-bold cursor-pointer"
              ><ActionIcon label={"Keep Order"}/>
                Keep Order
              </button>
            </div>
          </div>
        )}

        {disputeOpen && (
          <form
            onSubmit={handleRaiseDispute}
            className="p-4 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] flex flex-col gap-3"
          >
            <div>
              <h4 className="text-xs font-extrabold text-[#991B1B] flex items-center gap-1">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Private Dispute &amp; Evidence Submission</span>
              </h4>
              <p className="text-[11px] text-[#7F1D1D]">
                Evidence is private and accessible only to you, the counterparty, and OUTS11 admins.
              </p>
            </div>
            <select
              value={disputeCat}
              onChange={(e) => setDisputeCat(e.target.value as typeof disputeCat)}
              className="rounded-lg border-2 border-[#191522]/30 bg-white text-[#191522] p-2 text-xs font-bold focus:border-[#6025E8] focus:outline-none"
            >
              <option value="Quality">Quality / Incomplete Work</option>
              <option value="Non-delivery">Non-delivery / No-show</option>
              <option value="Payment">Payment / Refund Issue</option>
              <option value="Safety">Safety Concern</option>
              <option value="Copyright">Copyright / Ownership</option>
            </select>
            <textarea
              rows={3}
              required
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              placeholder="Explain what happened clearly..."
              className="rounded-lg border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 p-2 text-xs focus:border-[#6025E8] focus:outline-none"
            />
            <MediaUploader
              module="disputes"
              attachments={disputeFiles}
              onChange={setDisputeFiles}
              allowedKinds={['image', 'video', 'document', 'archive']}
              visibility="private"
              contextId={transaction.id}
              authorizedUserIds={transaction.participantIds}
              maxFiles={5}
              compact
              label="Private Dispute Evidence (Screenshots, Screen Recordings, Docs)"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-full bg-[#DC2626] text-white border-2 border-[#191522] text-xs font-extrabold w-fit cursor-pointer"
            ><ActionIcon label={"Submit Private Dispute"}/>
              Submit Private Dispute
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
