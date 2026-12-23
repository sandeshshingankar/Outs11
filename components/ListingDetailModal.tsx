'use client';
import {ActionIcon} from './ActionIcon';

import {trashAction} from './TrashBin';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Edit3,
  Flag,
  Loader2,
  MessageSquare,
  MoreVertical,
  PauseCircle,
  PlayCircle,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  writeBatch,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  getFriendlyFirestoreMessage,
  handleFirestoreError,
  OperationType,
} from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { usePopup } from '@/components/PopupProvider';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { CampusImage } from '@/components/CampusImage';
import { MediaUploader } from '@/components/MediaUploader';
import { checkActionRateLimit } from '@/lib/safety';
import {
  calculateCommissionQuote,
  formatInrFromPaise,

} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import {
  ApplicationRecord,
  OpportunityItem,
  parseParticipantsFromDeliverables,
  resolveListingVisual,
  TransactionRecord,
} from './partner-data';
import { TransactionState } from '@/lib/transactions';
import { startPayuCheckoutFlow } from '@/lib/payu-client';

interface ListingDetailModalProps {
  item: OpportunityItem | null;
  onClose: () => void;
  onEditListing: (item: OpportunityItem) => void;
  onListingUpdated: () => void;
  onTransactionCreated: (tx: TransactionRecord) => void;
  onDiscuss?: (app:ApplicationRecord)=>void;
  onOpenOrderForListing?: (listingId: string) => void;
  onToast: (msg: string) => void;
}

export function ListingDetailModal({
  item,
  onClose,
  onEditListing,
  onListingUpdated,
  onTransactionCreated,
  onDiscuss,
  onOpenOrderForListing,
  onToast,
}: ListingDetailModalProps) {
  const { user, firstName, profile } = useFirebase();
  const { confirm, alert } = usePopup();

  const [menuOpen, setMenuOpen] = useState(false);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [myApplication, setMyApplication] = useState<ApplicationRecord | null>(null);
  const [showApplicantsPanel, setShowApplicantsPanel] = useState(false);
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);

  const [proposal, setProposal] = useState('');
  const [appAttachments, setAppAttachments] = useState<UploadedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [paymentStage, setPaymentStage] = useState<{
    stage:
      | 'idle'
      | 'processing'
      | 'pending_verification'
      | 'succeeded'
      | 'failed'
      | 'network_error'
      | 'refund_processing'
      | 'refund_completed';
    message: string;
  }>({ stage: 'idle', message: '' });

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<
    'Copyright' | 'Academic Cheating' | 'Prohibited Item' | 'Spam' | 'Misleading'
  >('Misleading');
  const [reportDetails, setReportDetails] = useState('');

  const [gatewayInfo, setGatewayInfo] = useState<{
    configured: boolean;
    payuConfigured?: boolean;
    payuMode?: string;
    upiGatewayConfigured: boolean;
    devMockEnabled: boolean;
    mode: string;
    message?: string;
    setupInstructions?: string[];
  }>({
    configured: false,
    payuConfigured: false,
    payuMode: 'disabled',
    upiGatewayConfigured: false,
    devMockEnabled: false,
    mode: 'disabled',
  });

  const isOwner = Boolean(user && item && !item.isSample && item.ownerId === user.uid);

  useEffect(() => {
    if (!item) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setMenuOpen(false);
      setErrorMsg('');
      setProposal('');
      setAppAttachments([]);
      setShowApplicantsPanel(false);
      setPriceDetailsOpen(false);
      setCancelModalOpen(false);
      setCancelReason('');
      setReportOpen(false);
      setReportDetails('');

      if (!user || item.isSample) {
        setApplications([]);
        setMyApplication(null);
      }
    });

    fetch('/api/payments/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          payuConfigured?: boolean;
          payuMode?: string;
          upiGatewayConfigured?: boolean;
          devMockEnabled?: boolean;
          mode?: string;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayInfo({
              configured: Boolean(data.configured),
              payuConfigured: Boolean(data.payuConfigured),
              payuMode: data.payuMode || 'disabled',
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              devMockEnabled: Boolean(data.devMockEnabled),
              mode: data.mode || 'disabled',
              message: data.message,
              setupInstructions: Array.isArray(data.setupInstructions)
                ? data.setupInstructions
                : undefined,
            });
          }
        }
      )
      .catch(() => {});

    if (!user || item.isSample) {
      return () => {
        active = false;
      };
    }

    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const loadApps = async () => {
      try {
        if (item.ownerId === uid) {
          const snap = await getDocs(
            query(
              collection(db, 'applications'),
              where('listingId', '==', item.id),
              where('listingOwnerId', '==', uid),
              limit(30)
            )
          );
          if (!active) return;
          setApplications(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ApplicationRecord, 'id'>) }))
          );
          setMyApplication(null);
        } else {
          const snap = await getDocs(
            query(
              collection(db, 'applications'),
              where('listingId', '==', item.id),
              where('applicantId', '==', uid),
              limit(5)
            )
          );
          if (!active) return;
          const mine = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ApplicationRecord, 'id'>) }))
            .find((a) => a.status !== 'withdrawn');
          setMyApplication(mine || null);
          setApplications([]);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'applications');
      }
    };

    void loadApps();
    return () => {
      active = false;
    };
  }, [item, user]);

  if (!item) return null;

  const basePaise = item.baseAmountPaise;
  const quote = calculateCommissionQuote({ module: item.cat, baseAmountPaise: basePaise });

  const coverVisual = resolveListingVisual(item);
  const extraAttachments = (item.attachments || []).filter(
    (a) => a.fileId !== coverVisual.coverAttachmentId
  );

  const isOfferListing = item.listingMode === 'offer';
  const viewerIsCustomer = isOwner ? !isOfferListing : isOfferListing;
  const needsOwnerTaskFunding =
    isOwner &&
    item.listingMode !== 'offer' &&
    item.baseAmountPaise > 0 &&
    item.fundingStatus !== 'verified' &&
    item.fundingStatus !== 'sandbox_paid' &&
    item.fundingStatus !== 'dev_mock_paid' &&
    item.status !== 'cancelled' &&
    item.status !== 'completed' &&
    item.status !== 'closed';

  const canOwnerCancel =
    isOwner &&
    !item.isSample &&
    item.status !== 'cancelled' &&
    item.status !== 'completed' &&
    item.status !== 'closed';

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!user) {
      setErrorMsg('Please sign in first to apply.');
      return;
    }
    if (!user.emailVerified) {
      setErrorMsg('Please verify your email address before applying.');
      return;
    }
    if (profile?.isSuspended) {
      setErrorMsg('Your account is currently paused from applying.');
      return;
    }
    if (item.isSample) {
      setErrorMsg('This is a sample listing. Pick a live campus listing to apply.');
      return;
    }
    if (isOwner) {
      setErrorMsg('You cannot apply to your own listing.');
      return;
    }
    if (item.isPaused || item.status !== 'open') {
      setErrorMsg('This listing is not accepting applications right now.');
      return;
    }
    if (myApplication) {
      setErrorMsg('You already applied to this listing.');
      return;
    }
    if (proposal.trim().length < 5) {
      setErrorMsg('Please write a short message (at least 5 characters).');
      return;
    }

    const rl = checkActionRateLimit(`apply_${user.uid}`, 60000, 6);
    if (!rl.allowed) {
      setErrorMsg(`Please wait ${rl.waitSeconds}s before sending another application.`);
      return;
    }

    setSubmitting(true);
    try {
      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      const cleanAttachments = appAttachments.slice(0, 5);
      const payload = {
        listingId: item.id,
        listingTitle: item.title.slice(0, 120),
        listingOwnerId: item.ownerId || uid,
        applicantId: uid,
        applicantName: (firstName || 'Student').slice(0, 60),
        category: item.cat,
        proposal: proposal.trim().slice(0, 1000),
        estimatedDays: 3,
        proposedAmountPaise: quote.baseAmountPaise,
        netPayoutPaise: quote.providerPayoutPaise,
        attachments: cleanAttachments,
        status: 'pending' as const,
      };
      const ref = doc(collection(db,'applications'));
      const batch=writeBatch(db);
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db,'conversations','apply_'+ref.id),{
        applicationId:ref.id,participantIds:[payload.listingOwnerId,uid],participantNames:[(item.ownerName||'Owner').slice(0,60),payload.applicantName],
        listingId:item.id,title:payload.listingTitle,lastMessageText:'Conversation opened',blockedBy:[],
        createdAt:serverTimestamp(),updatedAt:serverTimestamp()
      });
      await batch.commit();
      if (cleanAttachments.length > 0) {
        const token = await user.getIdToken();
        await markAttachmentsAttached(cleanAttachments, token, ref.id, [
          uid,
          item.ownerId || uid,
        ]);
      }
      setMyApplication({ id: ref.id, ...payload });
      onToast('Application sent ✓');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'applications');
      setErrorMsg('Could not send application. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!myApplication || !user || submitting) return;
    const ok = await confirm({
      title: 'Withdraw application?',
      message: 'Your proposal will be withdrawn at ₹0 fee. You can apply again if the post stays open.',
      confirmLabel: 'Withdraw',
      cancelLabel: 'Keep Application',
      tone: 'danger',
    });
    if (!ok) return;

    setSubmitting(true);
    try {
      await updateDoc(doc(db, 'applications', myApplication.id), {
        status: 'withdrawn',
        updatedAt: serverTimestamp(),
      });
      setMyApplication(null);
      onToast('Application withdrawn (₹0 fee)');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `applications/${myApplication.id}`);
      void alert({
        title: 'Could not withdraw',
        message: getFriendlyFirestoreMessage(err),
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (app: ApplicationRecord, decision: 'accepted' | 'rejected') => {
    if (!user || !isOwner) return;
    setSubmitting(true);
    try {
      if (decision === 'accepted' && app.proposedAmountPaise !== item.baseAmountPaise) {
        onToast('Price changed. Please request a new application.');
        return;
      }
      const batch = writeBatch(db);
      batch.update(doc(db, 'applications', app.id), { status: decision, updatedAt: serverTimestamp() });
      if (decision === 'accepted') {
        const customerId = isOfferListing ? app.applicantId : item.ownerId!;
        const customerName = isOfferListing ? app.applicantName : item.ownerName || 'Owner';
        const providerId = isOfferListing ? item.ownerId! : app.applicantId;
        const providerName = isOfferListing ? item.ownerName || 'Provider' : app.applicantName;

        let txQuote = calculateCommissionQuote({
          module: item.cat,
          baseAmountPaise: app.proposedAmountPaise,
        });
        try {
          const quoteRes = await fetch('/api/pricing/quote', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              module: item.cat,
              baseAmountPaise: app.proposedAmountPaise,
            }),
          });
          if (quoteRes.ok) {
            const quoteJson = (await quoteRes.json()) as { quote?: typeof txQuote };
            if (quoteJson.quote) txQuote = quoteJson.quote;
          }
        } catch {
          // Local deterministic fallback already computed
        }

        const isFreePartner = txQuote.baseAmountPaise === 0;
        const isPreFundedTask =
          item.listingMode !== 'offer' &&
          item.baseAmountPaise > 0 &&
          (item.fundingStatus === 'verified' ||
            item.fundingStatus === 'sandbox_paid' ||
            item.fundingStatus === 'dev_mock_paid');

        const initialState: TransactionState =
          isFreePartner || isPreFundedTask ? 'In Progress' : 'Awaiting Payment';
        const nowIso = new Date().toISOString();

        const txPayload = {
          listingId: item.id,
          applicationId: app.id,
          title: item.title.slice(0, 120),
          category: item.cat,
          customerId,
          customerName,
          providerId,
          providerName,
          participantIds: [customerId, providerId],
          state: initialState,
          baseAmountPaise: txQuote.baseAmountPaise,
          customerFeePaise: txQuote.customerFeePaise,
          providerFeePaise: txQuote.providerFeePaise,
          customerTotalPaise: txQuote.customerTotalPaise,
          providerPayoutPaise: txQuote.providerPayoutPaise,
          platformRevenuePaise: txQuote.platformRevenuePaise,
          paymentGateway: isPreFundedTask
            ? item.fundingGateway || ('dev_mock' as const)
            : ('none' as const),
          ...(isPreFundedTask && item.fundingOrderId
            ? { razorpayOrderId: item.fundingOrderId }
            : {}),
          ...(isPreFundedTask && item.fundingPaymentId
            ? { razorpayPaymentId: item.fundingPaymentId }
            : {}),
          paymentStatus: isPreFundedTask
            ? item.fundingStatus === 'verified'
              ? ('verified' as const)
              : item.fundingStatus === 'sandbox_paid'
                ? ('sandbox_paid' as const)
                : ('dev_mock_paid' as const)
            : isFreePartner
              ? ('not_required' as const)
              : ('unpaid' as const),
          workAttachments: [],
          revisionAttachments: [],
          handoverPhotos: [],
          returnPhotos: [],
          sessionMaterials: [],
          history: [
            {
              state: 'Performer Selected' as TransactionState,
              actorId: user.uid,
              actorName: firstName,
              note: `Selected ${app.applicantName}`,
              timestamp: nowIso,
            },
            {
              state: initialState,
              actorId: user.uid,
              actorName: firstName,
              note: isPreFundedTask
                ? 'Task funded upfront — work started'
                : isFreePartner
                  ? 'Free collaboration started'
                  : 'Waiting for payment before starting',
              timestamp: nowIso,
            },
          ],
        };

        const txRef = doc(db, 'transactions', item.id);
        batch.set(txRef, {
          ...txPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'listings', item.id), {
          status: 'in_progress',
          isPublic: false,
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        onTransactionCreated({ id: txRef.id, ...txPayload });
        onListingUpdated();
        onToast(
          isPreFundedTask
            ? 'Performer selected! Work is now in progress ✓'
            : 'Performer selected ✓'
        );
      } else {
        await batch.commit();
        onToast('Application declined.');
      }
      setApplications((prev) =>
        prev.map((a) => (a.id === app.id ? { ...a, status: decision } : a))
      );


    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `applications/${app.id}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePause = async () => {
    if (!isOwner) return;
    const nextPaused = !item.isPaused;
    await updateDoc(doc(db, 'listings', item.id), {
      isPaused: nextPaused,
      status: nextPaused ? 'paused' : 'open',
      updatedAt: serverTimestamp(),
    });
    onListingUpdated();
    onToast(nextPaused ? 'Applications paused.' : 'Applications resumed.');
    onClose();
  };

  const handleCancelListing = async (remove = false) => {
    if (!isOwner || !user || submitting) return;
    if (item.status === 'cancelled') {
      const msg = 'This task is already cancelled.';
      setErrorMsg(msg);
      void alert({ title: 'Already cancelled', message: msg, tone: 'info' });
      return;
    }

    if (remove) {
      const ok = await confirm({
        title: 'Cancel and move to Trash?',
        message:
          'This will cancel the task (with a full ₹0-fee refund if funded) and move it to Trash for 30 days.',
        confirmLabel: 'Cancel & Move to Trash',
        cancelLabel: 'Keep Open',
        tone: 'danger',
      });
      if (!ok) return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setPaymentStage({
      stage: 'refund_processing',
      message: 'Refund processing — contacting OUTS11 payment server...',
    });
    const effectiveReason = (cancelReason.trim() || 'Cancelled by task owner').slice(0, 300);

    try {
      const token = await user.getIdToken();
      const cancelRes = await fetch(`/api/listings/${encodeURIComponent(item.id)}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: effectiveReason }),
      });

      const cancelJson = (await cancelRes.json()) as {
        allowed?: boolean;
        committedOnServer?: boolean;
        error?: string;
        message?: string;
        wasFunded?: boolean;
        orderState?: string;
        nextFundingStatus?: OpportunityItem['fundingStatus'];
      };

      if (!cancelRes.ok || !cancelJson.allowed) {
        const msg = cancelJson.message || 'Could not cancel this task.';
        setPaymentStage({ stage: 'failed', message: cancelJson.message || 'Refund failed.' });
        setErrorMsg(msg);
        void alert({ title: 'Cancellation blocked', message: msg, tone: 'error' });
        return;
      }

      if (cancelJson.wasFunded) {
        setPaymentStage({
          stage: cancelJson.orderState === 'REFUNDED' ? 'refund_completed' : 'refund_processing',
          message:
            cancelJson.orderState === 'REFUNDED'
              ? 'Refund completed ✓ Full ₹0-fee refund issued.'
              : 'Refund processing — please check payment history for updates.',
        });
      }

      if (!cancelJson.committedOnServer && !cancelJson.wasFunded) {
        await updateDoc(doc(db, 'listings', item.id), {
          status: 'cancelled',
          isPublic: false,
          isPaused: false,
          updatedAt: serverTimestamp(),
        });
      }

      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      await addDoc(collection(db, 'activities'), {
        userId: uid,
        listingId: item.id,
        title: item.title.slice(0, 120),
        category: item.cat,
        priceLabel: (item.price || '₹0').slice(0, 30),
        netLabel: (item.net || item.price || '₹0').slice(0, 30),
        actionType: 'task_cancelled',
        status: 'cancelled',
        note: (cancelJson.message || effectiveReason).slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      if (remove) {
        try {
          await trashAction('move', false, 'listings', item.id);
          onToast('Cancelled and moved to Trash.');
        } catch (err) {
          void alert({
            title: 'Cancelled, but Trash failed',
            message: (err as Error).message,
            tone: 'warning',
          });
        }
      }
      onListingUpdated();
      if (!remove) onToast(cancelJson.message || 'Task cancelled (₹0 fee) ✓');
      setCancelModalOpen(false);
      onClose();
    } catch (err) {
      console.error('[OUTS11 Task Cancel]', err);
      const isNet = err instanceof TypeError;
      const friendly = isNet
        ? 'Network error while requesting cancellation refund.'
        : getFriendlyFirestoreMessage(err);
      setPaymentStage({
        stage: isNet ? 'network_error' : 'failed',
        message: friendly,
      });
      setErrorMsg(friendly);
      void alert({ title: 'Cancellation error', message: friendly, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!isOwner || submitting) return;
    const ok = await confirm({
      title: 'Move listing to Trash?',
      message: 'It will stay in Trash for 30 days so you can restore it anytime.',
      confirmLabel: 'Move to Trash',
      cancelLabel: 'Keep Listing',
      tone: 'danger',
    });
    if (!ok) return;

    setSubmitting(true);
    setErrorMsg('');
    try {
      await trashAction('move', false, 'listings', item.id);
      onListingUpdated();
      onToast('Moved to Trash for 30 days.');
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `listings/${item.id}`);
      const msg = (err as Error).message;
      setErrorMsg(msg);
      void alert({ title: 'Could not delete listing', message: msg, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || reportDetails.trim().length < 5) return;
    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    await addDoc(collection(db, 'reports'), {
      reporterId: uid,
      targetType: 'listing',
      targetId: item.id,
      reason: reportReason,
      details: reportDetails.trim().slice(0, 1000),
      evidenceAttachments: [],
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setReportOpen(false);
    setReportDetails('');
    onToast('Report sent.');
  };

  const catChipClass =
    item.cat === 'Tasks'
      ? 'bg-[#D6F64A] text-[#191522]'
      : item.cat === 'Learn'
        ? 'bg-[#75D5FF] text-[#191522]'
        : 'bg-[#FF91C8] text-[#191522]';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-5 sm:p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {item.isSample && (
                <span className="px-2 py-0.5 rounded-full bg-[#EDE2FF] border border-[#191522] text-[#191522] text-[11px] font-extrabold">
                  Example
                </span>
              )}
              <span className={`px-2.5 py-0.5 rounded-full border border-[#191522] text-[11px] font-extrabold ${catChipClass}`}>
                {item.cat}
              </span>
              {item.cat === 'Partner' && item.subTag && (
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#191522]/40 text-[#191522] text-[11px] font-bold">
                  {item.subTag}
                </span>
              )}
              {item.status === 'awaiting_payment' && (
                <span className="text-[#92400E] font-extrabold">· Awaiting Payment</span>
              )}
              {item.status === 'draft' && <span className="text-[#6025E8] font-extrabold">· Draft</span>}
              {item.status === 'cancelled' && <span className="text-[#DC2626] font-extrabold">· Cancelled</span>}
              {item.isPaused && <span className="text-[#D97706] font-extrabold">· Paused</span>}
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-extrabold mt-1.5 text-[#191522]">{item.title}</h3>
            <p className="text-xs font-semibold text-[#191522]/70 mt-0.5">
              {item.ownerName || 'Student'} · {item.avail}
              {item.campusArea ? ` · ${item.campusArea}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 relative">
            {canOwnerCancel && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCancelModalOpen(true);
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-extrabold hover:bg-[#FECACA] cursor-pointer"
              ><ActionIcon label={"Cancel Task"}/>
                Cancel Task
              </button>
            )}

            {isOwner && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Manage listing"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer"
                >
                  <MoreVertical className="w-5 h-5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-1.5 z-20 flex flex-col gap-0.5 text-xs font-bold text-[#191522]">
                    {item.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onEditListing(item);
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#EDE2FF] text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#6025E8]" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowApplicantsPanel(true);
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#EDE2FF] text-left flex items-center gap-2 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5 text-[#6025E8]" aria-hidden="true" />
                      <span>Applicants ({applications.length})</span>
                    </button>
                    {item.status === 'open' || item.status === 'paused' ? (
                      <button
                        type="button"
                        onClick={() => void handleTogglePause()}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#EDE2FF] text-left flex items-center gap-2 cursor-pointer"
                      >
                        {item.isPaused ? (
                          <PlayCircle className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                        ) : (
                          <PauseCircle className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                        )}
                        <span>{item.isPaused ? 'Resume' : 'Pause'}</span>
                      </button>
                    ) : null}
                    {canOwnerCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setCancelModalOpen(true);
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#FEE2E2] text-[#991B1B] text-left flex items-center gap-2 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cancel Task (₹0 fee)</span>
                      </button>
                    )}
                    {(item.status === 'draft' || item.status === 'awaiting_payment' || item.status === 'cancelled') && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft()}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-[#FEE2E2] text-[#991B1B] text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Move to Trash</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {user && !isOwner && !item.isSample && (
              <button
                type="button"
                onClick={() => setReportOpen((v) => !v)}
                aria-label="Report"
                className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#FEE2E2] text-[#191522] hover:text-[#DC2626] grid place-items-center cursor-pointer"
              >
                <Flag className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl overflow-hidden border-2 border-[#191522] bg-white">
          {coverVisual.isUserUploaded ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverVisual.src}
              alt={coverVisual.alt}
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-52 sm:h-60 object-cover"
            />
          ) : (
            <CampusImage
              src={coverVisual.src}
              alt={coverVisual.alt}
              className="w-full h-52 sm:h-60"
              sizes="(max-width: 768px) 100vw, 640px"
            />
          )}
        </div>

        <p className="text-sm text-[#191522]/90 leading-relaxed">{item.description}</p>

        {item.cat === 'Partner' && (parseParticipantsFromDeliverables(item.deliverables) || item.campusArea) && (
          <div className="flex flex-wrap gap-2 text-xs font-bold text-[#191522]">
            {parseParticipantsFromDeliverables(item.deliverables) && (
              <span className="px-3 py-1 rounded-xl bg-[#FFE0EF] border border-[#191522]/30">
                Looking for {parseParticipantsFromDeliverables(item.deliverables)}{' '}
                {parseParticipantsFromDeliverables(item.deliverables) === 1 ? 'person' : 'people'}
              </span>
            )}
            {item.campusArea && (
              <span className="px-3 py-1 rounded-xl bg-white border border-[#191522]/30">
                General area: {item.campusArea}
              </span>
            )}
          </div>
        )}

        {extraAttachments.length > 0 && (
          <AttachmentGallery attachments={extraAttachments} contextId={item.id} />
        )}

        {/* Role-Based Pricing Box (authoritative calculateCommissionQuote) */}
        <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-[#191522]/65 block">
                {quote.isFree
                  ? 'Free collaboration'
                  : viewerIsCustomer
                    ? 'Customer pays'
                    : 'You earn'}
              </span>
              <span className="font-mono text-xl font-extrabold text-[#191522] tabular-nums">
                {quote.isFree
                  ? 'Free'
                  : viewerIsCustomer
                    ? formatInrFromPaise(quote.customerTotalPaise)
                    : formatInrFromPaise(quote.providerPayoutPaise)}
              </span>
              {!quote.isFree && (
                <span className="text-[11px] font-medium text-[#191522]/65 block mt-0.5 tabular-nums">
                  {viewerIsCustomer
                    ? `Listed ${formatInrFromPaise(quote.baseAmountPaise)} + 5% fee`
                    : `Listed ${formatInrFromPaise(quote.baseAmountPaise)} − 5% performer fee`}
                </span>
              )}
            </div>
            {!quote.isFree && (
              <button
                type="button"
                onClick={() => setPriceDetailsOpen((v) => !v)}
                className="min-h-[38px] px-3.5 rounded-full bg-[#EDE2FF] border-2 border-[#191522] text-xs font-extrabold text-[#191522] inline-flex items-center gap-1 cursor-pointer hover:bg-[#6025E8] hover:text-white transition-colors"
              >
                <span>Price Details</span>
                {priceDetailsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {priceDetailsOpen && !quote.isFree && (
            <div className="pt-2.5 mt-1 border-t border-[#191522]/15 flex flex-col gap-1.5 text-xs text-[#191522]/85">
              <div className="flex justify-between">
                <span>Listed amount</span>
                <span className="font-mono font-bold text-[#191522] tabular-nums">
                  {formatInrFromPaise(quote.baseAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Customer fee (5%)</span>
                <span className="font-mono tabular-nums">
                  +{formatInrFromPaise(quote.customerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Performer fee (5%)</span>
                <span className="font-mono tabular-nums">
                  −{formatInrFromPaise(quote.providerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-[#191522]/15 font-extrabold text-[#191522]">
                <span>Customer pays</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(quote.customerTotalPaise)}
                </span>
              </div>
              <div className="flex justify-between font-extrabold text-[#166534]">
                <span>Performer receives</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(quote.providerPayoutPaise)}
                </span>
              </div>
              <p className="text-[11px] text-[#191522]/65 pt-1">
                Cancel before selecting a performer for a full refund (₹0 fee).
              </p>
            </div>
          )}
        </div>

        {(item.fundingStatus === 'sandbox_paid' || item.fundingGateway === 'razorpay_test' || item.fundingGateway === 'payu_test') && item.status !== 'cancelled' && (
          <div className="p-3 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs flex items-center justify-between gap-2">
            <span className="font-bold">
              <span className="px-2 py-0.5 rounded bg-[#D97706] text-white text-[10px] mr-1.5 uppercase font-extrabold">
                {item.fundingGateway === 'payu_test' ? 'PAYU TEST MODE' : 'LEGACY TEST'}
              </span>
              {item.fundingGateway === 'payu_test'
                ? 'PayU sandbox payment verified (isolated — not visible on public marketplace).'
                : 'Historical test-mode task record (not visible on public marketplace).'}
            </span>
          </div>
        )}

        {item.status === 'cancelled' && (
          <div className="p-4 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] text-xs font-bold text-[#991B1B] flex flex-col gap-1">
            <span>
              {item.fundingStatus === 'dev_mock_refunded'
                ? 'Task Cancelled · Development Simulation Refunded (₹0 fee; Not real money)'
                : item.fundingStatus === 'sandbox_refunded'
                  ? 'Task Cancelled · Legacy Test Refund Completed (₹0 fee)'
                  : item.fundingStatus === 'refund_processing'
                    ? 'Task Cancelled · Refund Processing (₹0 cancellation fee)'
                    : item.fundingStatus === 'refunded'
                      ? 'Task Cancelled · Refund Completed (₹0 cancellation fee)'
                      : 'Task Cancelled · Removed from marketplace (₹0 fee)'}
            </span>
            <span className="text-[11px] font-medium text-[#7F1D1D]">
              Cancelled listings stay saved in your Activity History for reference.
            </span>
          </div>
        )}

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

        {/* Unpaid Paid Task Checkout / Notice */}
        {needsOwnerTaskFunding && (
          <div className="p-4 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] flex flex-col gap-2">
            <p className="text-sm font-extrabold">
              {gatewayInfo.payuConfigured
                ? gatewayInfo.mode === 'payu_test'
                  ? 'Complete PayU Checkout (Test Mode)'
                  : 'Complete PayU Checkout to Publish'
                : 'Payments are not configured yet'}
            </p>
            <p className="text-xs font-medium">
              {gatewayInfo.message ||
                'Your task remains saved as a private draft until payment is verified.'}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs font-bold tabular-nums">
                Total payable: {formatInrFromPaise(item.customerTotalPaise)}
              </p>
              {gatewayInfo.payuConfigured && user && (
                <button
                  type="button"
                  disabled={paymentStage.stage === 'processing'}
                  onClick={() => {
                    void startPayuCheckoutFlow({
                      purpose: 'listing',
                      recordId: item.id,
                      getIdToken: () => user.getIdToken(),
                      onStatusChange: (stage, message) => setPaymentStage({ stage, message }),
                    });
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[#4F1CC7] disabled:opacity-60 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {paymentStage.stage === 'processing'
                      ? 'Redirecting...'
                      : gatewayInfo.mode === 'payu_test'
                        ? 'Pay & Post via PayU (Test)'
                        : 'Pay & Post via PayU'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {reportOpen && (
          <form
            onSubmit={handleSubmitReport}
            className="p-4 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] flex flex-col gap-2.5"
          >
            <span className="text-xs font-extrabold text-[#991B1B]">Report Listing</span>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
              className="rounded-lg border-2 border-[#191522]/30 bg-white text-[#191522] p-2 text-xs font-bold focus:border-[#6025E8] focus:outline-none"
            >
              <option value="Misleading">Misleading</option>
              <option value="Copyright">Copyright</option>
              <option value="Academic Cheating">Academic Cheating</option>
              <option value="Prohibited Item">Prohibited Item</option>
              <option value="Spam">Spam</option>
            </select>
            <textarea
              rows={2}
              required
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain the issue..."
              className="rounded-lg border-2 border-[#191522]/30 bg-white text-[#191522] p-2 text-xs placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 py-2 rounded-full bg-[#DC2626] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold w-fit cursor-pointer"
            ><ActionIcon label={"Submit Report"}/>
              Submit Report
            </button>
          </form>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Owner Applicants View */}
        {isOwner && (
          <div className="flex flex-col gap-2.5 pt-3 border-t-2 border-[#191522]/15">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#191522]">Applicants ({applications.length})</span>
              {applications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowApplicantsPanel((v) => !v)}
                  className="text-xs font-extrabold text-[#6025E8] hover:underline cursor-pointer"
                >
                  {showApplicantsPanel ? 'Hide' : 'Show'}
                </button>
              )}
            </div>
            {(showApplicantsPanel || applications.length > 0) && (
              <div className="flex flex-col gap-2.5">
                {applications.length === 0 ? (
                  <p className="text-xs font-medium text-[#191522]/65">No applications yet.</p>
                ) : (
                  applications.map((app) => (
                    <div
                      key={app.id}
                      className="p-3.5 rounded-2xl bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-extrabold text-[#191522]">{app.applicantName}</span>
                          <span className="text-xs text-[#191522]/70 ml-2 font-mono tabular-nums">
                            {formatInrFromPaise(app.proposedAmountPaise)}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[#EDE2FF] border border-[#191522] text-[10px] font-extrabold uppercase text-[#191522]">
                          {app.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#191522]/85">{app.proposal}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {onDiscuss && ['pending', 'accepted'].includes(app.status) && (
                          <button
                            type="button"
                            className="min-h-[38px] rounded-full bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] hover:bg-[#6025E8] hover:text-white text-xs font-extrabold px-4 py-1.5 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            onClick={() => onDiscuss(app)}
                          >
                            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Message</span>
                          </button>
                        )}
                      </div>
                      {app.attachments.length > 0 && (
                        <AttachmentGallery attachments={app.attachments} contextId={app.id} compact />
                      )}
                      {app.status === 'pending' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecision(app, 'accepted')}
                            className="min-h-[40px] px-4 py-2 rounded-full bg-[#D6F64A] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold cursor-pointer"
                          ><ActionIcon label={"Select Performer"}/>
                            Select Performer
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecision(app, 'rejected')}
                            className="min-h-[40px] px-4 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-bold cursor-pointer hover:bg-[#EDE2FF]"
                          ><ActionIcon label={"Decline"}/>
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Applicant / Demo / Guest Section */}
        {!isOwner && (
          <div className="pt-3 border-t-2 border-[#191522]/15 flex flex-col gap-3">
            {item.isSample ? (
              <div className="p-4 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-extrabold text-[#191522]">Example listing preview</span>
                  <span className="text-xs text-[#191522]/75">
                    This is a sample to show how listings and fees work. You cannot apply to an example.
                  </span>
                </div>
                <button
                  type="button"
                  disabled
                  className="min-h-[40px] px-4 py-2 rounded-full bg-white border-2 border-[#191522]/30 text-[#191522]/55 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-not-allowed"
                ><ActionIcon label={"Preview Only"}/>
                  Preview Only
                </button>
              </div>
            ) : myApplication ? (
              <div className="p-4 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-[#191522] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#6025E8]" aria-hidden="true" />
                    <span>Applied ({myApplication.status})</span>
                  </span>
                  {myApplication.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleWithdraw()}
                      className="min-h-[38px] px-3.5 py-1 rounded-full bg-[#FEE2E2] border-2 border-[#DC2626] text-xs font-extrabold text-[#991B1B] cursor-pointer"
                    ><ActionIcon label={"Withdraw"}/>
                      Withdraw
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#191522]/85">{myApplication.proposal}</p>
                {onDiscuss && ['pending', 'accepted'].includes(myApplication.status) && (
                  <button
                    type="button"
                    className="min-h-[40px] w-fit rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold px-4 py-2 inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#4F1CC4]"
                    onClick={() => onDiscuss(myApplication)}
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Message</span>
                  </button>
                )}
              </div>
            ) : !user ? (
              <div className="p-4 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-extrabold text-[#191522]">
                    Sign in to {isOfferListing ? 'book this session' : 'apply'}
                  </span>
                  <span className="text-[11px] text-[#191522]/75">
                    You will return right back to this listing after signing in.
                  </span>
                </div>
                <Link
                  href={`/login?next=${encodeURIComponent(
                    `/dashboard?module=${item.cat}&listing=${item.id}`
                  )}`}
                  className="min-h-[42px] px-5 py-2.5 rounded-full bg-[#6025E8] hover:bg-[#4F1CC4] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  {isOfferListing ? 'Sign in to book' : 'Sign in to apply'}
                </Link>
              </div>
            ) : (
              <form onSubmit={handleApply} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>Proposal Message</span>
                  <textarea
                    rows={2}
                    required
                    value={proposal}
                    onChange={(e) => setProposal(e.target.value)}
                    placeholder="Introduce yourself or share your availability..."
                    className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3.5 py-2 text-sm font-medium focus:border-[#6025E8] focus:outline-none"
                  />
                </label>

                <p className="text-xs font-extrabold text-[#166534] tabular-nums">
                  {quote.isFree
                    ? 'Free · No payment required'
                    : viewerIsCustomer
                      ? `Customer pays ${formatInrFromPaise(quote.customerTotalPaise)} (includes 5% fee)`
                      : `You earn ${formatInrFromPaise(quote.providerPayoutPaise)} after 5% performer fee`}
                </p>

                <MediaUploader
                  module={item.cat.toLowerCase() as 'tasks' | 'learn' | 'partner'}
                  attachments={appAttachments}
                  onChange={setAppAttachments}
                  allowedKinds={['image', 'video', 'document', 'archive']}
                  maxFiles={4}
                  compact
                  label="Add photos or files (Optional)"
                />

                <div className="flex items-center justify-end pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#6025E8] hover:bg-[#4F1CC4] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-extrabold text-xs transition-all cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>{item.cta}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {cancelModalOpen && canOwnerCancel && (
          <div className="p-4 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] flex flex-col gap-3">
            {item.status === 'in_progress' ? (
              <>
                <span className="text-xs font-extrabold text-[#991B1B]">
                  Performer Already Assigned
                </span>
                <p className="text-xs text-[#7F1D1D]">
                  This task has an active order with a selected performer. Use Orders to cancel
                  before work starts or raise a private dispute.
                </p>
                <div className="flex flex-wrap gap-2">
                  {onOpenOrderForListing && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelModalOpen(false);
                        onClose();
                        onOpenOrderForListing(item.id);
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-full bg-[#D6F64A] text-[#191522] border-2 border-[#191522] text-xs font-extrabold cursor-pointer"
                    >
                      Open Order Cancellation / Dispute
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(false)}
                    className="min-h-[42px] px-4 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-bold cursor-pointer"
                  ><ActionIcon label={"Keep Open"}/>
                    Keep Open
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-xs font-extrabold text-[#991B1B]">
                  {item.fundingStatus === 'verified' ||
                  item.fundingStatus === 'sandbox_paid' ||
                  item.fundingStatus === 'dev_mock_paid'
                    ? `Cancel Task & Full Refund (${formatInrFromPaise(item.customerTotalPaise)}, ₹0 fee)`
                    : 'Confirm Task Cancellation (₹0 fee)'}
                </span>
                <p className="text-xs text-[#7F1D1D]">
                  {item.fundingStatus === 'verified' ||
                  item.fundingStatus === 'sandbox_paid' ||
                  item.fundingStatus === 'dev_mock_paid'
                    ? 'This removes your task from active listings, initiates a full ₹0-fee refund, and keeps it in your Activity History.'
                    : 'Your draft or unpaid task will be cancelled immediately with ₹0 fee and kept in your Activity History.'}
                </p>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Optional reason for cancellation..."
                  className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 px-3 py-2 text-xs focus:border-[#6025E8] focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCancelListing()}
                    className="min-h-[42px] px-4 py-2 rounded-full bg-[#DC2626] text-white border-2 border-[#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Cancel only</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    className="outs-action outs-remove"
                    onClick={() => void handleCancelListing(true)}
                  >
                    <Trash2 size={15} />
                    Cancel and delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(false)}
                    className="min-h-[42px] px-4 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-bold cursor-pointer"
                  ><ActionIcon label={"Keep Open"}/>
                    Keep Open
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
