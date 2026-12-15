'use client';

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
import { UpiPaymentPanel, UpiPaymentSuccessResult } from '@/components/UpiPaymentPanel';
import { formatInrFromPaise } from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import { TransactionRecord } from '@/lib/marketplace-data';
import {
  getStateStepIndex,
  TRANSACTION_STATES,
  TransactionState,
} from '@/lib/transactions';
import { loadRazorpayScript, RazorpayCheckoutResponse } from '@/lib/razorpay-client';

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

  const [workFiles, setWorkFiles] = useState<UploadedAttachment[]>([]);
  const [sessionFiles, setSessionFiles] = useState<UploadedAttachment[]>([]);
  const [handoverFiles, setHandoverFiles] = useState<UploadedAttachment[]>([]);
  const [returnFiles, setReturnFiles] = useState<UploadedAttachment[]>([]);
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
    upiGatewayConfigured: boolean;
    razorpayConfigured: boolean;
    mode: string;
    devMockEnabled: boolean;
    message?: string;
    setupInstructions?: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);

  useEffect(() => {
    if (!transaction) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setWorkFiles(transaction.workAttachments || []);
      setSessionFiles(transaction.sessionMaterials || []);
      setHandoverFiles(transaction.handoverPhotos || []);
      setReturnFiles(transaction.returnPhotos || []);
      setRevisionNotes('');
      setRevisionFiles([]);
      setCancelOpen(false);
      setCancelReason('');
      setDisputeOpen(false);
      setDisputeDesc('');
      setDisputeFiles([]);
      setErrorMsg('');
    });

    fetch('/api/payments/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          upiGatewayConfigured?: boolean;
          razorpayConfigured?: boolean;
          mode?: string;
          devMockEnabled?: boolean;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayInfo({
              configured: Boolean(data.configured),
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              razorpayConfigured: Boolean(data.razorpayConfigured),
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
    transaction.category === 'Partner' && transaction.baseAmountPaise === 0;
  const stepIdx = getStateStepIndex(transaction.state);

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

  const handleRazorpayCheckout = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const orderRes = await fetch('/api/payments/razorpay/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          transactionId: transaction.id,
          purpose: 'transaction',
        }),
      });
      const orderJson = (await orderRes.json()) as {
        error?: string;
        message?: string;
        keyId?: string;
        orderId?: string;
        amountPaise?: number;
        mode?: 'razorpay_test' | 'razorpay_live';
      };

      if (!orderRes.ok || !orderJson.orderId || !orderJson.keyId) {
        setErrorMsg(
          orderJson.message ||
            'Razorpay server credentials are not configured yet. Checkout cannot proceed.'
        );
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setErrorMsg('Could not load Razorpay Checkout script.');
        return;
      }

      const rzp = new window.Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amountPaise,
        currency: 'INR',
        name: 'OUTS11 Student Marketplace',
        description: transaction.title,
        order_id: orderJson.orderId,
        prefill: {
          name: firstName,
          email: user.email || '',
        },
        handler: async (resp: RazorpayCheckoutResponse) => {
          try {
            const verifyRes = await fetch('/api/payments/razorpay/verify', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify(resp),
            });
            const verifyJson = (await verifyRes.json()) as { verified?: boolean; message?: string };
            if (!verifyRes.ok || !verifyJson.verified) {
              setErrorMsg(verifyJson.message || 'Payment signature verification failed.');
              return;
            }

            const nowIso = new Date().toISOString();
            const nextHistory = [
              ...(transaction.history || []),
              {
                state: 'Payment Verified' as TransactionState,
                actorId: user.uid,
                actorName: firstName,
                note: `Razorpay payment verified (${resp.razorpay_payment_id})`,
                timestamp: nowIso,
              },
              {
                state: 'In Progress' as TransactionState,
                actorId: user.uid,
                actorName: firstName,
                note: 'Escrow verified — work started',
                timestamp: nowIso,
              },
            ].slice(-32);

            await updateDoc(doc(db, 'transactions', transaction.id), {
              state: 'In Progress',
              paymentGateway: orderJson.mode || 'razorpay_test',
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              paymentStatus: 'verified',
              history: nextHistory,
              updatedAt: serverTimestamp(),
            });

            onUpdated({
              ...transaction,
              state: 'In Progress',
              paymentGateway: orderJson.mode || 'razorpay_test',
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              paymentStatus: 'verified',
              history: nextHistory,
            });
            onToast('Payment verified via Razorpay! Work is now In Progress ✓');
          } catch {
            setErrorMsg('Failed updating verified payment status.');
          }
        },
      });
      rzp.open();
    } catch {
      setErrorMsg('Unexpected error initiating Razorpay checkout.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpiTransactionPaid = async (result: UpiPaymentSuccessResult) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const paymentRef = (result.utr || result.txnId || result.orderId).slice(0, 128);
      const isLive = result.verified && !result.isSimulation;

      const checkRes = await fetch(`/api/transactions/${transaction.id}/transition`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          nextState: isLive ? 'Payment Verified' : 'In Progress',
          note: isLive
            ? `UPI payment verified (${paymentRef})`
            : result.sandboxPaid
              ? `UPI Sandbox payment completed (${paymentRef})`
              : `DEV SIMULATION UPI paid (${paymentRef}; non-financial)`,
          isDevMock: !isLive,
          settlementProofToken: result.settlementProofToken,
        }),
      });

      const checkJson = (await checkRes.json()) as {
        allowed?: boolean;
        message?: string;
        historyEntry?: TransactionRecord['history'][number];
      };
      if (!checkRes.ok || !checkJson.allowed) {
        setErrorMsg(checkJson.message || 'Could not confirm UPI payment transition.');
        return;
      }

      const nowIso = new Date().toISOString();
      const verifiedEntry = checkJson.historyEntry || {
        state: (isLive ? 'Payment Verified' : 'In Progress') as TransactionState,
        actorId: user.uid,
        actorName: firstName || 'Student',
        note: `UPI payment confirmed (${paymentRef})`,
        timestamp: nowIso,
      };
      const nextHistory = isLive
        ? [
            ...(transaction.history || []),
            verifiedEntry,
            {
              state: 'In Progress' as TransactionState,
              actorId: user.uid,
              actorName: firstName || 'Student',
              note: 'UPI payment verified — work started',
              timestamp: nowIso,
            },
          ].slice(-32)
        : [...(transaction.history || []), verifiedEntry].slice(-32);

      const patchPayload = {
        state: 'In Progress' as TransactionState,
        paymentGateway: result.fundingGateway,
        razorpayOrderId: result.orderId.slice(0, 128),
        razorpayPaymentId: paymentRef,
        paymentStatus: result.fundingStatus,
        history: nextHistory,
      };

      await updateDoc(doc(db, 'transactions', transaction.id), {
        ...patchPayload,
        updatedAt: serverTimestamp(),
      });

      onUpdated({
        ...transaction,
        ...patchPayload,
      });
      onToast(
        isLive
          ? 'UPI payment verified! Work is now In Progress ✓'
          : result.sandboxPaid
            ? 'UPI Sandbox payment confirmed! Work started ✓'
            : 'Dev UPI simulation paid (non-financial test). Work started ✓'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Failed updating transaction after UPI payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteTestRefund = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/payments/upi-gateway/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recordId: transaction.id,
          purpose: 'transaction',
          reason: transaction.cancellationReason || 'Refund completed',
        }),
      });
      const json = (await res.json()) as {
        refundStatus?: TransactionRecord['paymentStatus'];
        refundId?: string;
        message?: string;
      };
      const nextPayStatus: TransactionRecord['paymentStatus'] =
        json.refundStatus ||
        (transaction.paymentGateway === 'upi_gateway_sandbox'
          ? 'refunded'
          : 'dev_mock_refunded');

      const checkRes = await fetch(`/api/transactions/${transaction.id}/transition`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          nextState: 'Refunded',
          note: `Test refund completed (${json.refundId || nextPayStatus})`,
          isDevMock: true,
        }),
      });
      const checkJson = (await checkRes.json()) as {
        allowed?: boolean;
        message?: string;
        historyEntry?: TransactionRecord['history'][number];
      };
      if (!checkRes.ok || !checkJson.allowed) {
        setErrorMsg(checkJson.message || 'Could not complete refund.');
        return;
      }

      const historyEntry = checkJson.historyEntry || {
        state: 'Refunded' as TransactionState,
        actorId: user.uid,
        actorName: firstName || 'Student',
        note: 'Test refund completed (non-financial)',
        timestamp: new Date().toISOString(),
      };
      const nextHistory = [...(transaction.history || []), historyEntry].slice(-32);
      await updateDoc(doc(db, 'transactions', transaction.id), {
        state: 'Refunded',
        paymentStatus: nextPayStatus,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      });
      onUpdated({
        ...transaction,
        state: 'Refunded',
        paymentStatus: nextPayStatus,
        history: nextHistory,
      });
      onToast(json.message || 'Refund completed ✓');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Could not complete refund.');
    } finally {
      setBusy(false);
    }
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

  const handleSaveRentCondition = async (kind: 'handover' | 'return') => {
    const files = kind === 'handover' ? handoverFiles : returnFiles;
    if (files.length === 0) {
      setErrorMsg(`Please upload at least 1 real ${kind} condition photo.`);
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const field = kind === 'handover' ? 'handoverPhotos' : 'returnPhotos';
      await updateDoc(doc(db, 'transactions', transaction.id), {
        [field]: files.slice(0, 5),
        updatedAt: serverTimestamp(),
      });
      await markAttachmentsAttached(files, idToken, transaction.id, transaction.participantIds);
      onUpdated({ ...transaction, [field]: files.slice(0, 5) });
      onToast(
        kind === 'handover'
          ? 'Handover condition photos saved ✓'
          : 'Return condition photos saved ✓'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Could not save condition photos.');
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
    const reasonText = (cancelReason.trim() || 'Cancelled before work completion').slice(0, 300);
    const needsRefund =
      (transaction.paymentStatus === 'verified' ||
        transaction.paymentStatus === 'dev_mock_paid' ||
        transaction.paymentStatus === 'sandbox_paid') &&
      !isFreePartner &&
      transaction.customerTotalPaise > 0;

    if (!needsRefund) {
      await performStateTransition('Cancelled', reasonText, {
        cancellationReason: reasonText,
        cancellationFeePaise: 0,
      });
      setCancelOpen(false);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const refundRes = await fetch('/api/payments/upi-gateway/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recordId: transaction.id,
          purpose: 'transaction',
          reason: reasonText,
        }),
      });
      const refundJson = (await refundRes.json()) as {
        refundStatus?: TransactionRecord['paymentStatus'];
        refundId?: string;
        message?: string;
      };
      const nextPayStatus: TransactionRecord['paymentStatus'] =
        refundJson.refundStatus || 'refund_processing';

      const immediateTestRefund =
        nextPayStatus === 'dev_mock_refunded' || nextPayStatus === 'sandbox_refunded' || nextPayStatus === 'refunded';

      const targetState: TransactionState = immediateTestRefund ? 'Refunded' : 'Refund Processing';
      const firestorePayStatus: TransactionRecord['paymentStatus'] =
        nextPayStatus === 'sandbox_refunded' ? 'sandbox_refunded' : nextPayStatus;

      if (immediateTestRefund) {
        const checkRes = await fetch(`/api/transactions/${transaction.id}/transition`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            nextState: 'Refund Processing',
            note: `${reasonText} — Initiating refund`,
          }),
        });
        if (!checkRes.ok) {
          setErrorMsg('Cancellation is not permitted in the current state.');
          return;
        }
        const checkRefundRes = await fetch(`/api/transactions/${transaction.id}/transition`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            nextState: 'Refunded',
            note: refundJson.message || `Full ₹0-fee refund recorded (${refundJson.refundId || 'test'})`,
            isDevMock: true,
          }),
        });
        const checkRefundJson = (await checkRefundRes.json()) as {
          allowed?: boolean;
          message?: string;
          historyEntry?: TransactionRecord['history'][number];
        };
        if (!checkRefundRes.ok || !checkRefundJson.allowed) {
          setErrorMsg(checkRefundJson.message || 'Could not finalize refund.');
          return;
        }

        const nowIso = new Date().toISOString();
        const nextHistory = [
          ...(transaction.history || []),
          {
            state: 'Refund Processing' as TransactionState,
            actorId: user.uid,
            actorName: firstName || 'Student',
            note: `${reasonText} (₹0 cancellation fee)`,
            timestamp: nowIso,
          },
          checkRefundJson.historyEntry || {
            state: 'Refunded' as TransactionState,
            actorId: user.uid,
            actorName: firstName || 'Student',
            note: refundJson.message || 'Refund recorded',
            timestamp: nowIso,
          },
        ].slice(-32);

        await updateDoc(doc(db, 'transactions', transaction.id), {
          state: 'Refunded',
          paymentStatus: firestorePayStatus,
          cancellationReason: reasonText,
          cancellationFeePaise: 0,
          history: nextHistory,
          updatedAt: serverTimestamp(),
        });
        onUpdated({
          ...transaction,
          state: 'Refunded',
          paymentStatus: firestorePayStatus,
          cancellationReason: reasonText,
          cancellationFeePaise: 0,
          history: nextHistory,
        });
        onToast(refundJson.message || 'Order cancelled & full refund recorded ✓');
      } else {
        await performStateTransition(targetState, reasonText, {
          cancellationReason: reasonText,
          cancellationFeePaise: 0,
          paymentStatus: firestorePayStatus,
        });
      }
      setCancelOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaction.id}`);
      setErrorMsg('Could not cancel transaction.');
    } finally {
      setBusy(false);
    }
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
      className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-3xl w-full my-auto max-h-[94vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold">
                {transaction.state}
              </span>
              <span className="text-xs font-bold text-light-on-surface-variant">
                {transaction.category} · Payment:{' '}
                {transaction.paymentGateway === 'dev_mock'
                  ? transaction.paymentStatus === 'dev_mock_refunded'
                    ? 'DEV MOCK REFUNDED (Not Real Money)'
                    : 'DEV MOCK PAID (Not Real Money)'
                  : transaction.paymentStatus}
              </span>
            </div>
            <h3 className="font-headline text-[22px] font-bold mt-1">{transaction.title}</h3>
            <p className="text-xs font-medium text-light-on-surface-variant">
              Customer: <strong>{transaction.customerName}</strong> · Provider:{' '}
              <strong>{transaction.providerName}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenChatWith(transaction)}
              className="px-3.5 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>1:1 Chat</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace"
              className="p-2 rounded-full hover:bg-light-surface cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 16-State Lifecycle Strip */}
        <div className="p-3.5 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>16-State Transaction Lifecycle</span>
            <span className="text-brand-purple">
              {stepIdx >= 0 ? `Stage ${stepIdx + 1} of 11` : transaction.state}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TRANSACTION_STATES.map((st) => {
              const isCurrent = transaction.state === st;
              return (
                <span
                  key={st}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    isCurrent
                      ? 'bg-brand-purple text-on-brand-purple'
                      : 'bg-light-surface-container border border-light-outline-variant text-light-on-surface-variant'
                  }`}
                >
                  {st}
                </span>
              );
            })}
          </div>
        </div>

        {/* Simplified Role-Aware Price Summary + Expandable Details */}
        <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-light-on-surface-variant block">
                {isFreePartner
                  ? 'Free collaboration'
                  : isProvider && !isCustomer
                    ? 'You earn'
                    : 'Total to pay'}
              </span>
              <span className="font-mono text-xl font-extrabold text-brand-purple tabular-nums">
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
                className="min-h-[36px] px-3 rounded-full bg-light-surface-container border border-light-outline text-xs font-bold text-brand-purple inline-flex items-center gap-1 cursor-pointer"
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
            <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-1 text-xs text-light-on-surface-variant">
              <div className="flex justify-between">
                <span>Base amount</span>
                <span className="font-mono font-bold text-light-on-surface">
                  {formatInrFromPaise(transaction.baseAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Customer fee (5%)</span>
                <span className="font-mono">
                  +{formatInrFromPaise(transaction.customerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total to pay</span>
                <span className="font-mono font-bold text-light-on-surface">
                  {formatInrFromPaise(transaction.customerTotalPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Performer fee (5%)</span>
                <span className="font-mono">
                  -{formatInrFromPaise(transaction.providerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-brand-purple">
                <span>Performer earns</span>
                <span className="font-mono">
                  {formatInrFromPaise(transaction.providerPayoutPaise)}
                </span>
              </div>
              <p className="text-[11px] pt-1">
                Cancel before work starts for a full refund (₹0 fee).
              </p>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Payment Checkout Box (Awaiting Payment) */}
        {transaction.state === 'Awaiting Payment' && !isFreePartner && (
          <div className="p-4 rounded-2xl bg-brand-lavender/50 border border-brand-purple/30 flex flex-col gap-3">
            <div>
              <h4 className="text-sm font-bold flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-brand-purple" aria-hidden="true" />
                <span>Total to pay: {formatInrFromPaise(transaction.customerTotalPaise)}</span>
              </h4>
              <p className="text-xs text-light-on-surface-variant mt-0.5">
                Pay via UPI to begin work. Cancel before completion if needed per refund rules.
              </p>
            </div>

            {isCustomer && (gatewayInfo?.upiGatewayConfigured || gatewayInfo?.devMockEnabled) ? (
              <UpiPaymentPanel
                purpose="transaction"
                recordId={transaction.id}
                amountPaise={transaction.customerTotalPaise}
                title={transaction.title}
                setupInstructions={gatewayInfo.setupInstructions}
                onPaid={handleUpiTransactionPaid}
                onError={setErrorMsg}
              />
            ) : isCustomer && gatewayInfo?.razorpayConfigured ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRazorpayCheckout()}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? 'Opening Checkout...'
                  : `Pay ${formatInrFromPaise(transaction.customerTotalPaise)}`}
              </button>
            ) : isCustomer && gatewayInfo ? (
              <div className="p-3 rounded-xl bg-warning-soft text-on-warning-soft text-xs font-medium flex flex-col gap-1.5">
                <div className="flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {gatewayInfo.message ||
                      'Live UPI Gateway credentials are not configured yet on this server.'}
                  </span>
                </div>
                {gatewayInfo.setupInstructions?.map((step) => (
                  <span key={step} className="text-[11px] pl-6">
                    {step}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs font-medium text-light-on-surface-variant">
                Waiting for customer ({transaction.customerName}) to complete UPI payment.
              </p>
            )}
          </div>
        )}

        {(transaction.paymentGateway === 'dev_mock' || transaction.paymentGateway === 'upi_gateway_sandbox') &&
          transaction.state !== 'Awaiting Payment' && (
            <div className="p-3 rounded-2xl bg-warning-soft/70 border border-warning/40 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>
                  {transaction.paymentGateway === 'upi_gateway_sandbox'
                    ? 'UPI SANDBOX RECORD:'
                    : 'DEV UPI SIMULATION RECORD:'}
                </strong>{' '}
                Non-financial test transaction (<code>{transaction.razorpayPaymentId || 'test'}</code>).
              </span>
              {transaction.state === 'Refund Processing' &&
                (gatewayInfo?.devMockEnabled || gatewayInfo?.upiGatewayConfigured) &&
                (isCustomer || isAdmin) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCompleteTestRefund()}
                    className="px-3.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold cursor-pointer"
                  >
                    Complete Test Refund
                  </button>
                )}
            </div>
          )}

        {/* Learn Module: Session-Specific Private Materials */}
        {transaction.category === 'Learn' && (
          <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-3">
            <h4 className="text-sm font-bold">Private Session Study Materials</h4>
            <p className="text-xs text-light-on-surface-variant">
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
                  className="px-4 py-2 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold w-fit cursor-pointer"
                >
                  Save Session Materials
                </button>
              </>
            )}
          </div>
        )}

        {/* Rent Module: Handover & Return Condition Photos */}
        {transaction.category === 'Rent' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2">
              <h4 className="text-xs font-bold uppercase text-brand-purple">
                Handover Condition Photos
              </h4>
              <AttachmentGallery attachments={transaction.handoverPhotos || []} contextId={transaction.id} compact />
              {!isTerminal && (
                <>
                  <MediaUploader
                    module="rent"
                    attachments={handoverFiles}
                    onChange={setHandoverFiles}
                    allowedKinds={['image']}
                    visibility="private"
                    contextId={transaction.id}
                    authorizedUserIds={transaction.participantIds}
                    maxFiles={5}
                    compact
                    label="Capture Handover Photos"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveRentCondition('handover')}
                    className="px-3.5 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit cursor-pointer"
                  >
                    Save Handover Photos
                  </button>
                </>
              )}
            </div>

            <div className="p-3.5 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2">
              <h4 className="text-xs font-bold uppercase text-brand-orange">
                Return Condition Photos
              </h4>
              <AttachmentGallery attachments={transaction.returnPhotos || []} contextId={transaction.id} compact />
              {!isTerminal && (
                <>
                  <MediaUploader
                    module="rent"
                    attachments={returnFiles}
                    onChange={setReturnFiles}
                    allowedKinds={['image']}
                    visibility="private"
                    contextId={transaction.id}
                    authorizedUserIds={transaction.participantIds}
                    maxFiles={5}
                    compact
                    label="Capture Return Photos"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveRentCondition('return')}
                    className="px-3.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold w-fit cursor-pointer"
                  >
                    Save Return Photos
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Work Deliverables & Review */}
        {(transaction.state === 'In Progress' ||
          transaction.state === 'Revision Requested' ||
          transaction.state === 'Work Submitted' ||
          transaction.state === 'Under Review' ||
          (transaction.workAttachments && transaction.workAttachments.length > 0)) && (
          <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-3">
            <h4 className="text-sm font-bold">Deliverables &amp; Completed Work</h4>
            {transaction.revisionNotes && (
              <div className="p-3 rounded-xl bg-warning-soft text-on-warning-soft text-xs font-medium">
                <strong>Latest Revision Request:</strong> {transaction.revisionNotes}
              </div>
            )}
            <AttachmentGallery attachments={transaction.workAttachments || []} contextId={transaction.id} />
            {transaction.revisionAttachments && transaction.revisionAttachments.length > 0 && (
              <div>
                <p className="text-xs font-bold mb-1">Revision Reference Files:</p>
                <AttachmentGallery attachments={transaction.revisionAttachments} contextId={transaction.id} compact />
              </div>
            )}

            {isProvider &&
              (transaction.state === 'In Progress' ||
                transaction.state === 'Revision Requested') && (
                <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant">
                  <MediaUploader
                    module={transaction.category.toLowerCase() as 'tasks' | 'learn' | 'rent' | 'partner'}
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
                    className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit inline-flex items-center gap-1.5 cursor-pointer"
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
                <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant">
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
                      className="px-5 py-2.5 rounded-full bg-success text-on-success text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Approve &amp; Mark Completed</span>
                    </button>
                  </div>

                  <div className="p-3 rounded-2xl bg-light-surface-container border border-light-outline-variant flex flex-col gap-2">
                    <span className="text-xs font-bold flex items-center gap-1">
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Or Request Revision</span>
                    </span>
                    <textarea
                      rows={2}
                      value={revisionNotes}
                      onChange={(e) => setRevisionNotes(e.target.value)}
                      placeholder="Specify changes needed..."
                      className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs"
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
                      className="px-4 py-1.5 rounded-full border border-light-outline text-xs font-bold w-fit cursor-pointer"
                    >
                      Send Revision Request
                    </button>
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Admin Operations Transitions */}
        {isAdmin && !isTerminal && (
          <div className="p-3.5 rounded-2xl bg-brand-midnight text-on-brand-midnight flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-brand-orange mr-2">Admin Ops:</span>
            {transaction.state === 'Completed' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void performStateTransition('Payout Processing', 'Admin initiated payout')
                }
                className="px-3 py-1.5 rounded-full bg-brand-purple font-bold cursor-pointer"
              >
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
                className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
              >
                Mark Settled
              </button>
            )}
            {transaction.state === 'Refund Processing' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void performStateTransition('Refunded', 'Admin confirmed Razorpay refund', {
                    paymentStatus: 'refunded',
                  })
                }
                className="px-3 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold cursor-pointer"
              >
                Mark Refunded
              </button>
            )}
          </div>
        )}

        {/* History Log */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-bold text-light-on-surface-variant">State Audit Trail</span>
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto text-xs">
            {(transaction.history || []).map((h, i) => (
              <div
                key={`${h.timestamp}-${i}`}
                className="px-3 py-1.5 rounded-xl bg-light-surface border border-light-outline-variant flex items-center justify-between gap-2"
              >
                <span>
                  <strong>{h.state}</strong> — {h.note} ({h.actorName})
                </span>
                <span className="text-[10px] text-light-on-surface-variant shrink-0">
                  {new Date(h.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Cancel / Dispute Footer Actions */}
        {!isTerminal && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
            <div className="flex flex-wrap gap-2">
              {(transaction.state === 'Awaiting Payment' ||
                transaction.state === 'Performer Selected' ||
                transaction.state === 'Payment Verified' ||
                (transaction.state === 'In Progress' && (transaction.workAttachments || []).length === 0) ||
                isAdmin) && (
                <button
                  type="button"
                  onClick={() => setCancelOpen((v) => !v)}
                  className="min-h-[40px] px-3.5 py-2 rounded-full border border-light-outline text-xs font-bold text-error cursor-pointer hover:bg-error-soft/40"
                >
                  {transaction.state === 'In Progress'
                    ? 'Cancel Before Work / Refund'
                    : 'Cancel Order (₹0 fee)'}
                </button>
              )}
              {transaction.state !== 'Disputed' && (
                <button
                  type="button"
                  onClick={() => setDisputeOpen((v) => !v)}
                  className="min-h-[40px] px-3.5 py-2 rounded-full bg-error-soft text-on-error-soft text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Raise Private Dispute</span>
                </button>
              )}
            </div>
          </div>
        )}

        {cancelOpen && (
          <div className="p-4 rounded-2xl bg-error-soft/40 border border-error/40 flex flex-col gap-2.5">
            <span className="text-xs font-bold text-error">
              Confirm Order Cancellation (₹0 fee)
            </span>
            <p className="text-xs text-light-on-surface-variant">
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
              placeholder="Optional cancellation note..."
              className="min-h-[40px] rounded-xl border border-light-outline bg-light-surface px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelTransaction()}
                className="min-h-[40px] px-4 py-1.5 rounded-full bg-error text-on-error text-xs font-bold w-fit cursor-pointer"
              >
                Confirm Cancellation
              </button>
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                className="min-h-[40px] px-4 py-1.5 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
              >
                Keep Order
              </button>
            </div>
          </div>
        )}

        {disputeOpen && (
          <form
            onSubmit={handleRaiseDispute}
            className="p-4 rounded-2xl bg-error-soft/40 border border-error/40 flex flex-col gap-3"
          >
            <div>
              <h4 className="text-xs font-bold text-error flex items-center gap-1">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Private Dispute &amp; Evidence Submission</span>
              </h4>
              <p className="text-[11px] text-light-on-surface-variant">
                Evidence is private and accessible only to you, the counterparty, and OUTS11 admins.
              </p>
            </div>
            <select
              value={disputeCat}
              onChange={(e) => setDisputeCat(e.target.value as typeof disputeCat)}
              className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs font-bold"
            >
              <option value="Quality">Quality / Incomplete Work</option>
              <option value="Non-delivery">Non-delivery / No-show</option>
              <option value="Condition">Rental Condition Damage</option>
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
              className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs"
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
              className="px-5 py-2 rounded-full bg-error text-on-error text-xs font-bold w-fit cursor-pointer"
            >
              Submit Private Dispute
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
