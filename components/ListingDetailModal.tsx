'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Edit3,
  Flag,
  Loader2,
  MoreVertical,
  PauseCircle,
  PlayCircle,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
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
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { CampusImage } from '@/components/CampusImage';
import { MediaUploader } from '@/components/MediaUploader';
import { UpiPaymentPanel, UpiPaymentSuccessResult } from '@/components/UpiPaymentPanel';
import { checkActionRateLimit } from '@/lib/safety';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import {
  ApplicationRecord,
  OpportunityItem,
  resolveListingVisual,
  TransactionRecord,
} from '@/lib/marketplace-data';
import { TransactionState } from '@/lib/transactions';
import {
  RazorpayUxStage,
  reconcileRazorpayPayment,
  startRazorpayCheckoutFlow,
} from '@/lib/razorpay-client';

interface ListingDetailModalProps {
  item: OpportunityItem | null;
  onClose: () => void;
  onEditListing: (item: OpportunityItem) => void;
  onListingUpdated: () => void;
  onTransactionCreated: (tx: TransactionRecord) => void;
  onOpenOrderForListing?: (listingId: string) => void;
  onToast: (msg: string) => void;
}

export function ListingDetailModal({
  item,
  onClose,
  onEditListing,
  onListingUpdated,
  onTransactionCreated,
  onOpenOrderForListing,
  onToast,
}: ListingDetailModalProps) {
  const { user, firstName, profile, signInGoogle } = useFirebase();

  const [menuOpen, setMenuOpen] = useState(false);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [myApplication, setMyApplication] = useState<ApplicationRecord | null>(null);
  const [showApplicantsPanel, setShowApplicantsPanel] = useState(false);
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);
  const [showUpiCheckout, setShowUpiCheckout] = useState(false);

  const [proposal, setProposal] = useState('');
  const [proposedInr, setProposedInr] = useState('');
  const [appAttachments, setAppAttachments] = useState<UploadedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [paymentStage, setPaymentStage] = useState<{
    stage: RazorpayUxStage | 'refund_processing' | 'refund_completed' | 'idle';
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
    upiGatewayConfigured: boolean;
    razorpayConfigured: boolean;
    devMockEnabled: boolean;
    mode: string;
    message?: string;
    setupInstructions?: string[];
  }>({
    configured: false,
    upiGatewayConfigured: false,
    razorpayConfigured: false,
    devMockEnabled: false,
    mode: 'disabled',
  });
  const [gatewayLoaded, setGatewayLoaded] = useState(false);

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
      setShowUpiCheckout(false);
      setCancelModalOpen(false);
      setCancelReason('');
      setReportOpen(false);
      setReportDetails('');
      setProposedInr(String(Math.round((item.baseAmountPaise || 0) / 100)));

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
          upiGatewayConfigured?: boolean;
          razorpayConfigured?: boolean;
          devMockEnabled?: boolean;
          mode?: string;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayInfo({
              configured: Boolean(data.configured),
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              razorpayConfigured: Boolean(data.razorpayConfigured),
              devMockEnabled: Boolean(data.devMockEnabled),
              mode: data.mode || 'disabled',
              message: data.message,
              setupInstructions: Array.isArray(data.setupInstructions)
                ? data.setupInstructions
                : undefined,
            });
            setGatewayLoaded(true);
          }
        }
      )
      .catch(() => {
        if (active) setGatewayLoaded(true);
      });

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

  useEffect(() => {
    if (
      !item ||
      !user ||
      item.isSample ||
      item.ownerId !== user.uid ||
      item.cat !== 'Tasks' ||
      item.baseAmountPaise <= 0 ||
      item.fundingStatus === 'verified' ||
      item.fundingStatus === 'sandbox_paid' ||
      item.fundingStatus === 'dev_mock_paid' ||
      item.status === 'cancelled' ||
      item.status === 'completed' ||
      item.status === 'closed' ||
      !gatewayInfo.razorpayConfigured
    ) {
      return;
    }

    let active = true;
    const checkStatus = async () => {
      if (!active || submitting) return;
      const rec = await reconcileRazorpayPayment({
        recordId: item.id,
        purpose: 'listing',
        orderId: item.fundingOrderId || undefined,
        getIdToken: () => user.getIdToken(),
      });
      if (!active) return;
      if (rec.status === 'verified') {
        setPaymentStage({ stage: 'succeeded', message: rec.message });
        onListingUpdated();
        onToast(
          rec.data.isTestMode
            ? 'Test payment recovered ✓ Task saved in isolated Test Mode.'
            : 'Task payment verified ✓'
        );
        onClose();
      } else if (rec.status === 'pending_verification') {
        setPaymentStage({ stage: 'pending_verification', message: rec.message });
      }
    };

    void checkStatus();
    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkStatus();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [item, user, gatewayInfo.razorpayConfigured, submitting, onListingUpdated, onToast, onClose]);

  if (!item) return null;

  const basePaise =
    item.cat === 'Partner' && item.baseAmountPaise === 0
      ? 0
      : inrToPaise(Number(proposedInr || item.baseAmountPaise / 100));
  const quote = calculateCommissionQuote({ module: item.cat, baseAmountPaise: basePaise });

  const coverVisual = resolveListingVisual(item);
  const extraAttachments = (item.attachments || []).filter(
    (a) => a.fileId !== coverVisual.coverAttachmentId
  );

  const isOfferListing = item.listingMode === 'offer';
  const viewerIsCustomer = isOwner ? !isOfferListing : isOfferListing;
  const needsOwnerTaskFunding =
    isOwner &&
    item.cat === 'Tasks' &&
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

  const handleUpiTaskPaid = async (result: UpiPaymentSuccessResult) => {
    if (!user || !isOwner) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const paymentRef = (result.utr || result.txnId || result.orderId).slice(0, 128);
      await updateDoc(doc(db, 'listings', item.id), {
        status: 'open',
        isPublic: true,
        fundingStatus: result.fundingStatus,
        fundingGateway: result.fundingGateway,
        fundingOrderId: result.orderId.slice(0, 128),
        fundingPaymentId: paymentRef,
        updatedAt: serverTimestamp(),
      });

      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      await addDoc(collection(db, 'activities'), {
        userId: uid,
        listingId: item.id,
        title: item.title.slice(0, 120),
        category: item.cat,
        priceLabel: (item.price || '₹0').slice(0, 30),
        netLabel: (item.net || item.price || '₹0').slice(0, 30),
        actionType: 'task_published',
        status: 'active',
        note: `Funded via ${result.fundingGateway} (${result.orderId})`.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      onListingUpdated();
      onToast(
        result.isSimulation
          ? 'Task published (Dev UPI Simulation) ✓'
          : result.sandboxPaid
            ? 'Task published (UPI Sandbox) ✓'
            : 'UPI payment verified & task published ✓'
      );
      onClose();
    } catch (err) {
      console.error('[OUTS11 Task Publish]', err);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayUnpaidTask = async () => {
    if (!user || !isOwner || submitting) return;
    setSubmitting(true);
    setErrorMsg('');

    try {
      let activeGateway = gatewayInfo;
      if (!gatewayLoaded || gatewayInfo.mode === 'disabled') {
        try {
          const cfgRes = await fetch('/api/payments/config', { cache: 'no-store' });
          if (cfgRes.ok) {
            const cfgData = (await cfgRes.json()) as Partial<typeof gatewayInfo>;
            activeGateway = {
              configured: Boolean(cfgData.configured),
              upiGatewayConfigured: Boolean(cfgData.upiGatewayConfigured),
              razorpayConfigured: Boolean(cfgData.razorpayConfigured),
              devMockEnabled: Boolean(cfgData.devMockEnabled),
              mode: cfgData.mode || 'disabled',
              message: cfgData.message,
              setupInstructions: Array.isArray(cfgData.setupInstructions)
                ? cfgData.setupInstructions
                : undefined,
            };
            setGatewayInfo(activeGateway);
            setGatewayLoaded(true);
          }
        } catch {
          // Proceed with loaded state
        }
      }

      if (activeGateway.upiGatewayConfigured || activeGateway.devMockEnabled) {
        setShowUpiCheckout(true);
        return;
      }

      if (!activeGateway.razorpayConfigured) {
        setShowUpiCheckout(true);
        setErrorMsg(
          activeGateway.message ||
            'Payments are currently unavailable. Your task stays saved as a draft.'
        );
        return;
      }

      setPaymentStage({
        stage: 'processing',
        message: 'Payment processing — preparing Razorpay Test Mode checkout...',
      });
      const outcome = await startRazorpayCheckoutFlow({
        recordId: item.id,
        purpose: 'listing',
        name: 'OUTS11',
        description: item.title,
        prefill: { name: firstName, email: user.email || '' },
        getIdToken: () => user.getIdToken(),
        onAttemptFailed: (msg) => setErrorMsg(msg),
        onStatusChange: (stage, message) => setPaymentStage({ stage, message }),
      });

      if (outcome.status !== 'verified') {
        setErrorMsg(outcome.message);
        return;
      }

      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      await addDoc(collection(db, 'activities'), {
        userId: uid,
        listingId: item.id,
        title: item.title.slice(0, 120),
        category: item.cat,
        priceLabel: (item.price || '₹0').slice(0, 30),
        netLabel: (item.net || item.price || '₹0').slice(0, 30),
        actionType: 'task_published',
        status: 'active',
        note: `Funded via ${outcome.data.mode} (${outcome.data.paymentId})${
          outcome.data.isTestMode ? ' [TEST MODE]' : ''
        }`.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      onListingUpdated();
      onToast(
        outcome.data.isTestMode
          ? 'Test payment successful ✓ Task saved in isolated Test Mode.'
          : 'Task paid and published ✓'
      );
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `listings/${item.id}`);
      setErrorMsg('Payment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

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
      const ref = await addDoc(collection(db, 'applications'), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
    if (!myApplication || !user) return;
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
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (app: ApplicationRecord, decision: 'accepted' | 'rejected') => {
    if (!user || !isOwner) return;
    setSubmitting(true);
    try {
      await updateDoc(doc(db, 'applications', app.id), {
        status: decision,
        updatedAt: serverTimestamp(),
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === app.id ? { ...a, status: decision } : a))
      );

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

        const isFreePartner = item.cat === 'Partner' && txQuote.baseAmountPaise === 0;
        const isPreFundedTask =
          item.cat === 'Tasks' &&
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

        const txRef = await addDoc(collection(db, 'transactions'), {
          ...txPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'listings', item.id), {
          status: 'in_progress',
          isPublic: false,
          updatedAt: serverTimestamp(),
        });

        onTransactionCreated({ id: txRef.id, ...txPayload });
        onListingUpdated();
        onToast(
          isPreFundedTask
            ? 'Performer selected! Work is now in progress ✓'
            : 'Performer selected ✓'
        );
      } else {
        onToast('Application declined.');
      }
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

  const handleCancelListing = async () => {
    if (!isOwner || !user || submitting) return;
    if (item.status === 'cancelled') {
      setErrorMsg('This task is already cancelled.');
      return;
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
        setPaymentStage({ stage: 'failed', message: cancelJson.message || 'Refund failed.' });
        setErrorMsg(cancelJson.message || 'Could not cancel this task.');
        return;
      }

      if (cancelJson.wasFunded) {
        setPaymentStage({
          stage: cancelJson.orderState === 'REFUNDED' ? 'refund_completed' : 'refund_processing',
          message:
            cancelJson.orderState === 'REFUNDED'
              ? 'Refund completed ✓ Full ₹0-fee refund issued.'
              : 'Refund processing — Razorpay will finalize shortly.',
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

      onListingUpdated();
      onToast(cancelJson.message || 'Task cancelled (₹0 fee) ✓');
      setCancelModalOpen(false);
      onClose();
    } catch (err) {
      console.error('[OUTS11 Task Cancel]', err);
      const isNet = err instanceof TypeError;
      setPaymentStage({
        stage: isNet ? 'network_error' : 'failed',
        message: isNet
          ? 'Network error while requesting cancellation refund.'
          : getFriendlyFirestoreMessage(err),
      });
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!isOwner || submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await deleteDoc(doc(db, 'listings', item.id));
      onListingUpdated();
      onToast('Draft deleted.');
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `listings/${item.id}`);
      setErrorMsg('Could not delete draft.');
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

  return (
    <div
      className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-5 sm:p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-brand-purple">
              <span>{item.cat}</span>
              {item.status === 'awaiting_payment' && (
                <span className="text-brand-orange">· Awaiting Payment</span>
              )}
              {item.status === 'draft' && <span>· Draft</span>}
              {item.status === 'cancelled' && <span className="text-error">· Cancelled</span>}
              {item.isPaused && <span className="text-warning">· Paused</span>}
            </div>
            <h3 className="font-headline text-[22px] font-bold mt-0.5">{item.title}</h3>
            <p className="text-xs font-medium text-light-on-surface-variant">
              {item.ownerName || 'Student'} · {item.avail}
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
                className="min-h-[40px] px-3.5 py-1.5 rounded-full border border-error/50 text-error text-xs font-bold hover:bg-error-soft/40 cursor-pointer"
              >
                Cancel Task
              </button>
            )}

            {isOwner && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Manage listing"
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-light-surface grid place-items-center cursor-pointer"
                >
                  <MoreVertical className="w-5 h-5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 mt-1 w-48 rounded-2xl bg-light-surface-container border border-light-outline shadow-xl p-1.5 z-20 flex flex-col gap-0.5 text-xs font-bold">
                    {item.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onEditListing(item);
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowApplicantsPanel(true);
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Applicants ({applications.length})</span>
                    </button>
                    {item.status === 'open' || item.status === 'paused' ? (
                      <button
                        type="button"
                        onClick={() => void handleTogglePause()}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                      >
                        {item.isPaused ? (
                          <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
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
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-error-soft text-error text-left flex items-center gap-2 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cancel Task (₹0 fee)</span>
                      </button>
                    )}
                    {(item.status === 'draft' || item.status === 'awaiting_payment') && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft()}
                        className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-error-soft text-error text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete Permanently</span>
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
                className="min-w-[44px] min-h-[44px] rounded-full hover:bg-light-surface text-light-on-surface-variant hover:text-error grid place-items-center cursor-pointer"
              >
                <Flag className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-light-surface grid place-items-center cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl overflow-hidden border border-light-outline-variant bg-light-surface">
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

        <p className="text-sm text-light-on-surface">{item.description}</p>

        {extraAttachments.length > 0 && (
          <AttachmentGallery attachments={extraAttachments} contextId={item.id} />
        )}

        {/* Simple Role-Based Pricing Box */}
        <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-light-on-surface-variant block">
                {item.baseAmountPaise === 0
                  ? 'Free collaboration'
                  : viewerIsCustomer
                    ? 'Total to pay'
                    : 'You earn'}
              </span>
              <span className="font-mono text-xl font-extrabold text-brand-purple tabular-nums">
                {item.baseAmountPaise === 0
                  ? 'Free'
                  : viewerIsCustomer
                    ? formatInrFromPaise(item.customerTotalPaise)
                    : item.net}
              </span>
            </div>
            {item.baseAmountPaise > 0 && (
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

          {priceDetailsOpen && item.baseAmountPaise > 0 && (
            <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-1 text-xs text-light-on-surface-variant">
              <div className="flex justify-between">
                <span>Listed price</span>
                <span className="font-mono font-bold text-light-on-surface">{item.price}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer fee (5%)</span>
                <span className="font-mono">+{formatInrFromPaise(item.customerFeePaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>Performer fee (5%)</span>
                <span className="font-mono">-{formatInrFromPaise(item.providerFeePaise)}</span>
              </div>
              <p className="text-[11px] pt-1">
                Cancel before selecting a performer for a full refund (₹0 fee).
              </p>
            </div>
          )}
        </div>

        {item.fundingGateway === 'razorpay_test' && item.status !== 'cancelled' && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between gap-2">
            <span className="font-bold">
              <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] mr-1.5 uppercase">
                TEST MODE
              </span>
              Isolated Razorpay Test Mode task (not visible on public marketplace).
            </span>
          </div>
        )}

        {item.status === 'cancelled' && (
          <div className="p-4 rounded-2xl bg-error-soft/50 border border-error/40 text-xs font-bold text-on-error-soft flex flex-col gap-1">
            <span>
              {item.fundingStatus === 'dev_mock_refunded'
                ? 'Task Cancelled · Development Simulation Refunded (₹0 fee; Not real money)'
                : item.fundingStatus === 'sandbox_refunded'
                  ? item.fundingGateway === 'razorpay_test'
                    ? 'Task Cancelled · TEST MODE Refund Completed (₹0 fee)'
                    : 'Task Cancelled · Sandbox Refund Completed (₹0 fee)'
                  : item.fundingStatus === 'refund_processing'
                    ? 'Task Cancelled · Refund Processing (₹0 cancellation fee)'
                    : item.fundingStatus === 'refunded'
                      ? 'Task Cancelled · Refund Completed (₹0 cancellation fee)'
                      : 'Task Cancelled · Removed from marketplace (₹0 fee)'}
            </span>
            <span className="text-[11px] font-medium text-light-on-surface-variant">
              Cancelled listings stay saved in your Activity History for reference.
            </span>
          </div>
        )}

        {paymentStage.stage !== 'idle' && (
          <div className="p-3 rounded-xl bg-brand-lavender/50 border border-brand-purple/30 text-xs font-bold text-light-on-surface flex items-center gap-2">
            {(paymentStage.stage === 'processing' ||
              paymentStage.stage === 'pending_verification' ||
              paymentStage.stage === 'refund_processing') && (
              <Loader2 className="w-4 h-4 animate-spin text-brand-purple shrink-0" aria-hidden="true" />
            )}
            <span>{paymentStage.message}</span>
          </div>
        )}

        {/* Resume Unpaid Paid Task */}
        {needsOwnerTaskFunding && (
          <div className="p-4 rounded-2xl bg-brand-lavender/50 border border-brand-purple/40 flex flex-col gap-3">
            {gatewayInfo.mode === 'razorpay_test' && (
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
                <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] uppercase">
                  TEST MODE
                </span>
                <span>Razorpay Sandbox active — non-financial test payment only.</span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-light-on-surface">
                  {gatewayInfo.razorpayConfigured
                    ? gatewayInfo.mode === 'razorpay_test'
                      ? 'Pay via Razorpay (Test Mode) to publish this task'
                      : 'Pay via Razorpay to publish this task'
                    : 'Pay via UPI to publish this task'}
                </p>
                <p className="text-xs text-light-on-surface-variant">
                  Total to pay: {formatInrFromPaise(item.customerTotalPaise)}
                </p>
              </div>
              {!showUpiCheckout && (
                <button
                  type="button"
                  disabled={submitting || paymentStage.stage === 'pending_verification'}
                  onClick={() => void handlePayUnpaidTask()}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep disabled:opacity-50"
                >
                  {submitting || paymentStage.stage === 'pending_verification' ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CreditCard className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {paymentStage.stage === 'pending_verification'
                      ? 'Verification Pending...'
                      : `Pay & Post Task (${formatInrFromPaise(item.customerTotalPaise)})`}
                  </span>
                </button>
              )}
            </div>

            {showUpiCheckout && (
              <UpiPaymentPanel
                purpose="listing"
                recordId={item.id}
                amountPaise={item.customerTotalPaise}
                title={item.title}
                setupInstructions={gatewayInfo.setupInstructions}
                onPaid={handleUpiTaskPaid}
                onError={setErrorMsg}
              />
            )}
          </div>
        )}

        {reportOpen && (
          <form
            onSubmit={handleSubmitReport}
            className="p-4 rounded-2xl bg-error-soft/50 border border-error/30 flex flex-col gap-2.5"
          >
            <span className="text-xs font-bold text-error">Report Listing</span>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
              className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs font-bold"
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
              className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-full bg-error text-on-error text-xs font-bold w-fit cursor-pointer"
            >
              Submit Report
            </button>
          </form>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Owner Applicants View */}
        {isOwner && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Applicants ({applications.length})</span>
              {applications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowApplicantsPanel((v) => !v)}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  {showApplicantsPanel ? 'Hide' : 'Show'}
                </button>
              )}
            </div>
            {(showApplicantsPanel || applications.length > 0) && (
              <div className="flex flex-col gap-2.5">
                {applications.length === 0 ? (
                  <p className="text-xs text-light-on-surface-variant">
                    No applications yet.
                  </p>
                ) : (
                  applications.map((app) => (
                    <div
                      key={app.id}
                      className="p-3.5 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold">{app.applicantName}</span>
                          <span className="text-xs text-light-on-surface-variant ml-2 font-mono">
                            {formatInrFromPaise(app.proposedAmountPaise)}
                          </span>
                        </div>
                        <span className="text-xs font-bold uppercase text-brand-purple">
                          {app.status}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface">{app.proposal}</p>
                      {app.attachments.length > 0 && (
                        <AttachmentGallery attachments={app.attachments} contextId={app.id} compact />
                      )}
                      {app.status === 'pending' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecision(app, 'accepted')}
                            className="min-h-[44px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                          >
                            Select Performer
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecision(app, 'rejected')}
                            className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
                          >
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

        {/* Simplified Applicant Form */}
        {!isOwner && (
          <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-3">
            {myApplication ? (
              <div className="p-4 rounded-2xl bg-success-soft/60 border border-success/40 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-on-success-soft flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Applied ({myApplication.status})</span>
                  </span>
                  {myApplication.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleWithdraw()}
                      className="min-h-[40px] px-3 py-1 rounded-full bg-light-surface border border-light-outline text-xs font-bold text-error cursor-pointer"
                    >
                      Withdraw
                    </button>
                  )}
                </div>
                <p className="text-xs text-light-on-surface">{myApplication.proposal}</p>
              </div>
            ) : !user ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-light-on-surface-variant">
                  Sign in to apply.
                </span>
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            ) : (
              <form onSubmit={handleApply} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>Message</span>
                  <textarea
                    rows={2}
                    required
                    value={proposal}
                    onChange={(e) => setProposal(e.target.value)}
                    placeholder="Introduce yourself or share your availability..."
                    className="rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                {!(item.cat === 'Partner' && item.baseAmountPaise === 0) && (
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>
                      Your quote (₹) · You earn {formatInrFromPaise(quote.providerPayoutPaise)}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={proposedInr}
                      onChange={(e) => setProposedInr(e.target.value)}
                      className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-mono font-bold"
                    />
                  </label>
                )}

                <MediaUploader
                  module={item.cat.toLowerCase() as 'tasks' | 'learn' | 'rent' | 'partner'}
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
                    className="min-h-[44px] px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs hover:bg-brand-purple-deep transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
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
          <div className="p-4 rounded-2xl bg-error-soft/40 border border-error/40 flex flex-col gap-3">
            {item.status === 'in_progress' ? (
              <>
                <span className="text-xs font-bold text-error">
                  Performer Already Assigned
                </span>
                <p className="text-xs text-light-on-surface">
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
                      className="min-h-[44px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                    >
                      Open Order Cancellation / Dispute
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
                  >
                    Keep Open
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-xs font-bold text-error">
                  {item.fundingStatus === 'verified' ||
                  item.fundingStatus === 'sandbox_paid' ||
                  item.fundingStatus === 'dev_mock_paid'
                    ? `Cancel Task & Full Refund (${formatInrFromPaise(item.customerTotalPaise)}, ₹0 fee)`
                    : 'Confirm Task Cancellation (₹0 fee)'}
                </span>
                <p className="text-xs text-light-on-surface-variant">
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
                  className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCancelListing()}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-error text-on-error text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Confirm Cancel Task</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
                  >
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
