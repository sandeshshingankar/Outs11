'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Loader2,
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
import {
  getFriendlyFirestoreMessage,
  handleFirestoreError,
  OperationType,
} from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import { UpiPaymentPanel, UpiPaymentSuccessResult } from '@/components/UpiPaymentPanel';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
  validateMarketplaceCompliance,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import {
  inferListingMetadata,
  ModuleCategory,
  OpportunityItem,
} from '@/lib/marketplace-data';
import {
  RazorpayUxStage,
  reconcileRazorpayPayment,
  startRazorpayCheckoutFlow,
} from '@/lib/razorpay-client';
import { checkActionRateLimit } from '@/lib/safety';

export type CreateActionMode =
  | 'post_task'
  | 'offer_tutoring'
  | 'request_learn'
  | 'list_rent'
  | 'request_rent'
  | 'find_partner';

interface CreateListingModalProps {
  open: boolean;
  initialMode?: CreateActionMode;
  editItem?: OpportunityItem | null;
  onClose: () => void;
  onPublished: (item: OpportunityItem, isDraft: boolean) => void;
}

const CTA_BY_MODE: Record<CreateActionMode, string> = {
  post_task: 'Apply',
  offer_tutoring: 'Book Session',
  request_learn: 'Offer to Tutor',
  list_rent: 'Rent Item',
  request_rent: 'Offer Item',
  find_partner: 'Join Team',
};

export function CreateListingModal({
  open,
  initialMode = 'post_task',
  editItem,
  onClose,
  onPublished,
}: CreateListingModalProps) {
  const { user, firstName, signInGoogle } = useFirebase();

  const [mode, setMode] = useState<CreateActionMode>(initialMode);
  const [view, setView] = useState<'form' | 'checkout'>('form');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [budgetInr, setBudgetInr] = useState('1000');
  const [isFreeCollab, setIsFreeCollab] = useState(true);
  const [isFreeLearn, setIsFreeLearn] = useState(false);
  const [deadline, setDeadline] = useState('In 3 days');
  const [availability, setAvailability] = useState('');
  const [campusArea, setCampusArea] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [coverFileId, setCoverFileId] = useState('');
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);

  const [pendingListing, setPendingListing] = useState<OpportunityItem | null>(null);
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

  const [errorMsg, setErrorMsg] = useState('');
  const [paymentStatusBanner, setPaymentStatusBanner] = useState<{
    stage: RazorpayUxStage | 'idle';
    message: string;
  }>({ stage: 'idle', message: '' });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || view !== 'checkout' || !pendingListing || !user || !gatewayInfo.razorpayConfigured) {
      return;
    }
    let active = true;
    const runReconcile = async () => {
      if (!active || submitting) return;
      const rec = await reconcileRazorpayPayment({
        recordId: pendingListing.id,
        purpose: 'listing',
        getIdToken: () => user.getIdToken(),
      });
      if (!active) return;
      if (rec.status === 'verified') {
        setPaymentStatusBanner({ stage: 'succeeded', message: rec.message });
        onPublished(
          {
            ...pendingListing,
            badgeLabel: rec.data.isTestMode ? 'Test Mode • Tasks' : 'Campus • Tasks',
            status: 'open',
            isPublic: !rec.data.isTestMode,
            fundingStatus: rec.data.fundingStatus,
            fundingGateway: rec.data.mode,
            fundingOrderId: rec.data.orderId,
            fundingPaymentId: rec.data.paymentId,
          },
          false
        );
        onClose();
      } else if (rec.status === 'pending_verification') {
        setPaymentStatusBanner({ stage: 'pending_verification', message: rec.message });
      }
    };

    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void runReconcile();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [open, view, pendingListing, user, gatewayInfo.razorpayConfigured, submitting, onPublished, onClose]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setView('form');
      setPendingListing(null);
      setPriceDetailsOpen(false);
      setErrorMsg('');
      setPaymentStatusBanner({ stage: 'idle', message: '' });

      if (editItem) {
        const derivedMode: CreateActionMode =
          editItem.cat === 'Learn'
            ? editItem.listingMode === 'request'
              ? 'request_learn'
              : 'offer_tutoring'
            : editItem.cat === 'Rent'
              ? editItem.listingMode === 'request'
                ? 'request_rent'
                : 'list_rent'
              : editItem.cat === 'Partner'
                ? 'find_partner'
                : 'post_task';
        setMode(derivedMode);
        setTitle(editItem.title);
        setDescription(editItem.description);
        setBudgetInr(String(Math.round((editItem.baseAmountPaise || 0) / 100)));
        setIsFreeCollab(editItem.cat === 'Partner' && editItem.baseAmountPaise === 0);
        setIsFreeLearn(editItem.cat === 'Learn' && editItem.baseAmountPaise === 0);
        setDeadline(editItem.deadline || 'In 3 days');
        setAvailability(editItem.avail || '');
        setCampusArea(editItem.campusArea || '');
        setAttachments(editItem.attachments || []);
        setCoverFileId(editItem.coverFileId || '');
      } else {
        setMode(initialMode);
        setTitle('');
        setDescription('');
        setBudgetInr(
          initialMode === 'post_task'
            ? '1000'
            : initialMode === 'offer_tutoring' || initialMode === 'request_learn'
              ? '250'
              : initialMode === 'list_rent' || initialMode === 'request_rent'
                ? '300'
                : '0'
        );
        setIsFreeCollab(initialMode === 'find_partner');
        setIsFreeLearn(false);
        setDeadline('In 3 days');
        setAvailability('');
        setCampusArea('');
        setAttachments([]);
        setCoverFileId('');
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

    return () => {
      active = false;
    };
  }, [open, initialMode, editItem]);

  if (!open) return null;

  const activeCategory: ModuleCategory =
    mode === 'offer_tutoring' || mode === 'request_learn'
      ? 'Learn'
      : mode === 'list_rent' || mode === 'request_rent'
        ? 'Rent'
        : mode === 'find_partner'
          ? 'Partner'
          : 'Tasks';

  const listingMode: 'offer' | 'request' =
    mode === 'offer_tutoring' || mode === 'list_rent' ? 'offer' : 'request';

  const isFree =
    (activeCategory === 'Partner' && isFreeCollab) ||
    (activeCategory === 'Learn' && isFreeLearn);

  const effectiveBasePaise = isFree
    ? 0
    : inrToPaise(Math.max(0, Number(budgetInr) || 0));

  const quote = calculateCommissionQuote({
    module: activeCategory,
    baseAmountPaise: effectiveBasePaise,
  });

  const priceUnit =
    activeCategory === 'Learn' ? '/hr' : activeCategory === 'Rent' ? '/day' : '';

  const requiresPrePublicationPayment =
    activeCategory === 'Tasks' &&
    quote.baseAmountPaise > 0 &&
    editItem?.fundingStatus !== 'verified' &&
    editItem?.fundingStatus !== 'sandbox_paid' &&
    editItem?.fundingStatus !== 'dev_mock_paid';

  const selectCategoryTab = (cat: ModuleCategory) => {
    setErrorMsg('');
    if (cat === 'Tasks') {
      setMode('post_task');
      setBudgetInr('1000');
      setIsFreeCollab(false);
      setIsFreeLearn(false);
    } else if (cat === 'Learn') {
      setMode('offer_tutoring');
      setBudgetInr('250');
      setIsFreeLearn(false);
    } else if (cat === 'Rent') {
      setMode('list_rent');
      setBudgetInr('300');
    } else {
      setMode('find_partner');
      setIsFreeCollab(true);
      setBudgetInr('0');
    }
  };

  const validateForm = (): boolean => {
    setErrorMsg('');
    if (title.trim().length < 2) {
      setErrorMsg('Please enter a title.');
      return false;
    }
    if (!isFree && effectiveBasePaise < 1000) {
      setErrorMsg('Minimum paid amount is ₹10.');
      return false;
    }
    const compliance = validateMarketplaceCompliance(`${title} ${description}`);
    if (!compliance.allowed) {
      setErrorMsg(compliance.reason || 'This listing is not allowed on OUTS11.');
      return false;
    }
    if (mode === 'list_rent') {
      const realPhotos = attachments.filter((a) => a.kind === 'image');
      if (realPhotos.length < 1) {
        setErrorMsg('Please upload at least 1 real photo of your item.');
        return false;
      }
    }
    return true;
  };

  const persistListingRecord = async (opts: {
    asDraft: boolean;
    awaitingPayment: boolean;
  }): Promise<OpportunityItem | null> => {
    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in with a verified student account first.');
      return null;
    }

    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const ownerNameClean = (firstName || 'Student').slice(0, 60);
    const inferred = inferListingMetadata(activeCategory, title, description);

    // Confirm quote via backend pricing route
    let finalQuote = quote;
    try {
      const res = await fetch('/api/pricing/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module: activeCategory,
          baseAmountPaise: effectiveBasePaise,
          textForComplianceCheck: `${title} ${description}`,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json()) as { message?: string };
        setErrorMsg(errJson.message || 'Please check your listing details.');
        return null;
      }
      const resJson = (await res.json()) as { quote?: typeof quote };
      if (resJson.quote) finalQuote = resJson.quote;
    } catch {
      // Deterministic fallback matches server integer paise math
    }

    const priceLabel = finalQuote.isFree
      ? 'Free'
      : `${formatInrFromPaise(finalQuote.baseAmountPaise)}${priceUnit}`;
    const feeLabel = finalQuote.isFree
      ? '₹0 fee'
      : `5% customer + 5% provider`;
    const netLabel = finalQuote.isFree
      ? 'Free'
      : `${formatInrFromPaise(finalQuote.providerPayoutPaise)}${priceUnit}`;

    const availText =
      activeCategory === 'Tasks'
        ? (deadline.trim() || 'Flexible').slice(0, 100)
        : (availability.trim() || 'Flexible').slice(0, 100);

    const cleanAttachments = attachments.slice(0, 8);
    const finalCover =
      coverFileId || cleanAttachments.find((a) => a.kind === 'image')?.fileId || '';

    const nextStatus = opts.asDraft
      ? 'draft'
      : opts.awaitingPayment
        ? 'awaiting_payment'
        : 'open';
    const isPublic = !opts.asDraft && !opts.awaitingPayment;

    const alreadyFunded =
      editItem?.fundingStatus === 'verified' ||
      editItem?.fundingStatus === 'sandbox_paid' ||
      editItem?.fundingStatus === 'dev_mock_paid';
    const fundingStatus = alreadyFunded
      ? editItem!.fundingStatus!
      : activeCategory === 'Tasks' && finalQuote.baseAmountPaise > 0
        ? 'unpaid'
        : 'not_required';
    const fundingGateway = alreadyFunded ? editItem!.fundingGateway || 'dev_mock' : 'none';

    const updateFields = {
      subTag: inferred.subTag.slice(0, 50),
      title: title.trim().slice(0, 120),
      description: description.trim().slice(0, 1500),
      requiredSkills: inferred.requiredSkills,
      deadline: deadline.trim().slice(0, 60),
      deliveryMethod: 'Hybrid' as const,
      baseAmountPaise: finalQuote.baseAmountPaise,
      customerFeePaise: finalQuote.customerFeePaise,
      providerFeePaise: finalQuote.providerFeePaise,
      customerTotalPaise: finalQuote.customerTotalPaise,
      providerPayoutPaise: finalQuote.providerPayoutPaise,
      platformRevenuePaise: finalQuote.platformRevenuePaise,
      priceLabel,
      feeLabel,
      netLabel,
      availability: availText,
      attachments: cleanAttachments,
      coverFileId: finalCover,
      ...(campusArea.trim() ? { campusArea: campusArea.trim().slice(0, 100) } : {}),
      fundingStatus,
      fundingGateway,
      isPublic,
      isPaused: false,
      status: nextStatus,
    };

    let listingId = editItem?.id || '';
    if (editItem && !editItem.isSample) {
      await updateDoc(doc(db, 'listings', editItem.id), {
        ...updateFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      const ref = await addDoc(collection(db, 'listings'), {
        ...updateFields,
        ownerId: uid,
        ownerName: ownerNameClean,
        category: activeCategory,
        listingMode,
        ctaLabel: CTA_BY_MODE[mode],
        imageKey: inferred.imageKey,
        moderationStatus: 'approved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      listingId = ref.id;
    }

    if (cleanAttachments.length > 0 && listingId) {
      const idToken = await user.getIdToken();
      await markAttachmentsAttached(cleanAttachments, idToken, listingId);
    }

    return {
      id: listingId,
      ownerId: uid,
      ownerName: ownerNameClean,
      cat: activeCategory,
      listingMode,
      badgeLabel: opts.asDraft
        ? `Draft • ${activeCategory}`
        : opts.awaitingPayment
          ? `Awaiting Payment • ${activeCategory}`
          : `Campus • ${activeCategory}`,
      subTag: updateFields.subTag,
      title: updateFields.title,
      description: updateFields.description,
      deadline: updateFields.deadline,
      deliveryMethod: 'Hybrid',
      baseAmountPaise: finalQuote.baseAmountPaise,
      customerFeePaise: finalQuote.customerFeePaise,
      providerFeePaise: finalQuote.providerFeePaise,
      customerTotalPaise: finalQuote.customerTotalPaise,
      providerPayoutPaise: finalQuote.providerPayoutPaise,
      platformRevenuePaise: finalQuote.platformRevenuePaise,
      price: priceLabel,
      fee: feeLabel,
      net: netLabel,
      avail: availText,
      subtitle: `${availText} · You earn ${netLabel}`,
      cta: CTA_BY_MODE[mode],
      imageKey: inferred.imageKey,
      attachments: cleanAttachments,
      coverFileId: finalCover,
      campusArea: campusArea.trim() || undefined,
      fundingStatus,
      fundingGateway,
      isPublic,
      isPaused: false,
      status: nextStatus,
      isSample: false,
    };
  };

  const launchRazorpayCheckout = async (targetListing: OpportunityItem) => {
    if (!user) return;
    setErrorMsg('');
    setPaymentStatusBanner({
      stage: 'processing',
      message: 'Payment processing — preparing Razorpay Test Mode checkout...',
    });
    try {
      const outcome = await startRazorpayCheckoutFlow({
        recordId: targetListing.id,
        purpose: 'listing',
        name: 'OUTS11',
        description: targetListing.title,
        prefill: { name: firstName, email: user.email || '' },
        getIdToken: () => user.getIdToken(),
        onAttemptFailed: (msg) => setErrorMsg(msg),
        onStatusChange: (stage, message) => setPaymentStatusBanner({ stage, message }),
      });

      if (outcome.status !== 'verified') {
        setErrorMsg(outcome.message);
        return;
      }

      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      await addDoc(collection(db, 'activities'), {
        userId: uid,
        listingId: targetListing.id,
        title: targetListing.title.slice(0, 120),
        category: targetListing.cat,
        priceLabel: (targetListing.price || '₹0').slice(0, 30),
        netLabel: (targetListing.net || targetListing.price || '₹0').slice(0, 30),
        actionType: 'task_published',
        status: 'active',
        note: `Funded via ${outcome.data.mode} (${outcome.data.paymentId})${
          outcome.data.isTestMode ? ' [TEST MODE]' : ''
        }`.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      onPublished(
        {
          ...targetListing,
          badgeLabel: outcome.data.isTestMode ? 'Test Mode • Tasks' : 'Campus • Tasks',
          status: 'open',
          isPublic: !outcome.data.isTestMode,
          fundingStatus: outcome.data.fundingStatus,
          fundingGateway: outcome.data.mode,
          fundingOrderId: outcome.data.orderId,
          fundingPaymentId: outcome.data.paymentId,
        },
        false
      );
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `listings/${targetListing.id}`);
      setErrorMsg('Could not publish task after payment. Your task is saved as a draft.');
    }
  };

  const handlePrimarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validateForm()) return;
    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in first.');
      return;
    }

    if (!editItem) {
      const rl = checkActionRateLimit(`listing_create_${user.uid}`, 60000, 4);
      if (!rl.allowed) {
        setErrorMsg(`Too many listings submitted quickly. Please wait ${rl.waitSeconds}s before posting again.`);
        return;
      }
    }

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
          // Proceed with current state
        }
      }

      const saved = await persistListingRecord({
        asDraft: false,
        awaitingPayment: requiresPrePublicationPayment,
      });
      if (!saved) return;

      if (requiresPrePublicationPayment) {
        setPendingListing(saved);
        setView('checkout');
        if (activeGateway.razorpayConfigured) {
          await launchRazorpayCheckout(saved);
        }
      } else {
        onPublished(saved, false);
        onClose();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'listings');
      setErrorMsg('Could not save your listing. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (submitting) return;
    if (title.trim().length < 2) {
      setErrorMsg('Please enter a title before saving a draft.');
      return;
    }
    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in first.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const saved = await persistListingRecord({
        asDraft: true,
        awaitingPayment: false,
      });
      if (!saved) return;
      onPublished(saved, true);
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'listings');
      setErrorMsg('Could not save draft. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpiListingPaid = async (result: UpiPaymentSuccessResult) => {
    if (!pendingListing || !user) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const paymentRef = (result.utr || result.txnId || result.orderId).slice(0, 128);
      await updateDoc(doc(db, 'listings', pendingListing.id), {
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
        listingId: pendingListing.id,
        title: pendingListing.title.slice(0, 120),
        category: pendingListing.cat,
        priceLabel: (pendingListing.price || '₹0').slice(0, 30),
        netLabel: (pendingListing.net || pendingListing.price || '₹0').slice(0, 30),
        actionType: 'task_published',
        status: 'active',
        note: `Funded via ${result.fundingGateway} (${result.orderId})`.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      onPublished(
        {
          ...pendingListing,
          badgeLabel: 'Campus • Tasks',
          status: 'open',
          isPublic: true,
          fundingStatus: result.fundingStatus,
          fundingGateway: result.fundingGateway,
          fundingOrderId: result.orderId,
          fundingPaymentId: paymentRef,
        },
        false
      );
      onClose();
    } catch (err) {
      console.error('[OUTS11 CreateListing Publish]', err);
      setErrorMsg(getFriendlyFirestoreMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRazorpayRetryCheckout = async () => {
    if (!pendingListing || !user || submitting || !gatewayInfo.razorpayConfigured) return;
    setSubmitting(true);
    try {
      await launchRazorpayCheckout(pendingListing);
    } finally {
      setSubmitting(false);
    }
  };

  const titleLabel =
    activeCategory === 'Tasks'
      ? 'Task Title'
      : activeCategory === 'Learn'
        ? 'What do you want to teach or learn?'
        : activeCategory === 'Rent'
          ? 'Item name'
          : 'Title';

  const titlePlaceholder =
    activeCategory === 'Tasks'
      ? 'e.g., Design fest poster & reel'
      : activeCategory === 'Learn'
        ? 'e.g., Python & DSA 1:1 prep'
        : activeCategory === 'Rent'
          ? 'e.g., Sony Mirrorless Camera + 50mm'
          : 'e.g., Hackathon Frontend Teammate';

  const attachmentLabel =
    mode === 'list_rent' ? 'Add photos or files' : 'Add photos or files (Optional)';

  return (
    <div
      className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-5 sm:p-6 max-w-xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold text-brand-purple uppercase">
              {view === 'checkout' ? 'Review & Pay' : editItem ? 'Edit Listing' : activeCategory}
            </span>
            <h3 className="font-headline text-[22px] font-bold">
              {view === 'checkout'
                ? 'Confirm Task Payment'
                : activeCategory === 'Tasks'
                  ? 'Post a Task'
                  : activeCategory === 'Learn'
                    ? 'Learn or Teach'
                    : activeCategory === 'Rent'
                      ? 'Rent on Campus'
                      : 'Find a Partner'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-light-surface grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Simple Module Selector */}
        {!editItem && view === 'form' && (
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-light-surface border border-light-outline-variant">
            {(['Tasks', 'Learn', 'Rent', 'Partner'] as ModuleCategory[]).map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => selectCategoryTab(cat)}
                  className={`min-h-[44px] px-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-brand-purple text-on-brand-purple'
                      : 'text-light-on-surface hover:bg-brand-lavender/40'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}

        {paymentStatusBanner.stage !== 'idle' && (
          <div
            className={`p-3 rounded-xl text-xs font-bold flex items-start gap-2 ${
              paymentStatusBanner.stage === 'succeeded'
                ? 'bg-emerald-50 text-emerald-900 border border-emerald-300'
                : paymentStatusBanner.stage === 'pending_verification'
                  ? 'bg-amber-50 text-amber-900 border border-amber-300'
                  : paymentStatusBanner.stage === 'processing'
                    ? 'bg-brand-lavender/60 text-on-brand-lavender border border-brand-purple/30'
                    : 'bg-warning-soft text-on-warning-soft border border-warning/40'
            }`}
          >
            {paymentStatusBanner.stage === 'processing' ? (
              <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{paymentStatusBanner.message}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {view === 'form' ? (
          <form onSubmit={handlePrimarySubmit} className="flex flex-col gap-3.5">
            {activeCategory === 'Learn' && !editItem && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('offer_tutoring')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    mode === 'offer_tutoring'
                      ? 'bg-brand-orange text-on-brand-orange border-brand-orange'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  I want to teach
                </button>
                <button
                  type="button"
                  onClick={() => setMode('request_learn')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    mode === 'request_learn'
                      ? 'bg-brand-orange text-on-brand-orange border-brand-orange'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  I want to learn
                </button>
              </div>
            )}

            {activeCategory === 'Rent' && !editItem && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('list_rent')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    mode === 'list_rent'
                      ? 'bg-brand-purple text-on-brand-purple border-brand-purple'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  List item for rent
                </button>
                <button
                  type="button"
                  onClick={() => setMode('request_rent')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    mode === 'request_rent'
                      ? 'bg-brand-purple text-on-brand-purple border-brand-purple'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  Request an item
                </button>
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>{titleLabel}</span>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={titlePlaceholder}
                className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Description</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1500}
                placeholder="Include details, format, or campus location..."
                className="rounded-xl border border-light-outline bg-light-surface px-3.5 py-2.5 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            {activeCategory === 'Partner' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsFreeCollab(true);
                    setBudgetInr('0');
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    isFreeCollab
                      ? 'bg-brand-midnight text-on-brand-midnight border-brand-midnight'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  Free collaboration
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsFreeCollab(false);
                    if (Number(budgetInr) <= 0) setBudgetInr('500');
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                    !isFreeCollab
                      ? 'bg-brand-purple text-on-brand-purple border-brand-purple'
                      : 'bg-light-surface border-light-outline text-light-on-surface'
                  }`}
                >
                  Paid collaboration
                </button>
              </div>
            )}

            {(activeCategory === 'Tasks' ||
              activeCategory === 'Learn' ||
              activeCategory === 'Rent' ||
              (activeCategory === 'Partner' && !isFreeCollab)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold">
                  <div className="flex items-center justify-between">
                    <span>
                      {activeCategory === 'Tasks'
                        ? 'Budget (₹)'
                        : activeCategory === 'Rent'
                          ? 'Rental price (₹/day)'
                          : activeCategory === 'Learn'
                            ? 'Price (₹/hr)'
                            : 'Budget (₹)'}
                    </span>
                    {activeCategory === 'Learn' && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isFreeLearn;
                          setIsFreeLearn(next);
                          if (next) setBudgetInr('0');
                          else if (Number(budgetInr) <= 0) setBudgetInr('250');
                        }}
                        className="text-[11px] font-bold text-brand-purple hover:underline cursor-pointer"
                      >
                        {isFreeLearn ? 'Set a price' : 'Make free'}
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={isFree ? 0 : 10}
                    max={100000}
                    disabled={isFree}
                    value={isFree ? '0' : budgetInr}
                    onChange={(e) => setBudgetInr(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none disabled:opacity-50"
                  />
                </label>

                {activeCategory === 'Tasks' ? (
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>Deadline</span>
                    <input
                      type="text"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      maxLength={60}
                      placeholder="e.g., Friday 6 PM"
                      className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>Availability</span>
                    <input
                      type="text"
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value)}
                      maxLength={100}
                      placeholder="e.g., Evenings · Main Gate"
                      className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                    />
                  </label>
                )}
              </div>
            )}

            <MediaUploader
              module={activeCategory.toLowerCase() as 'tasks' | 'learn' | 'rent' | 'partner'}
              attachments={attachments}
              onChange={setAttachments}
              coverFileId={coverFileId}
              onCoverChange={setCoverFileId}
              allowedKinds={
                activeCategory === 'Rent'
                  ? mode === 'list_rent'
                    ? ['image', 'video']
                    : ['image']
                  : activeCategory === 'Tasks'
                    ? ['image', 'video', 'document', 'archive']
                    : ['image', 'video', 'document']
              }
              maxFiles={5}
              maxImages={5}
              enableCoverSelect={mode === 'list_rent'}
              enableReorder={mode === 'list_rent'}
              enableCrop
              compact
              label={attachmentLabel}
              helperText={
                mode === 'list_rent'
                  ? 'Upload at least 1 real photo of your item.'
                  : undefined
              }
            />

            {!isFree && quote.baseAmountPaise > 0 && (
              <div className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex items-center justify-between text-xs">
                <span className="font-bold text-light-on-surface">
                  {activeCategory === 'Tasks'
                    ? `Total to pay: ${formatInrFromPaise(quote.customerTotalPaise)}`
                    : mode === 'offer_tutoring' || mode === 'list_rent'
                      ? `You earn: ${formatInrFromPaise(quote.providerPayoutPaise)}${priceUnit}`
                      : `Total: ${formatInrFromPaise(quote.customerTotalPaise)}${priceUnit}`}
                </span>
                <button
                  type="button"
                  onClick={() => setPriceDetailsOpen((v) => !v)}
                  className="font-bold text-brand-purple inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Price details</span>
                  {priceDetailsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}

            {priceDetailsOpen && !isFree && (
              <div className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-1 text-xs text-light-on-surface-variant">
                <div className="flex justify-between">
                  <span>Base amount</span>
                  <span className="font-mono font-bold text-light-on-surface">
                    {formatInrFromPaise(quote.baseAmountPaise)}
                    {priceUnit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Customer service fee (5%)</span>
                  <span className="font-mono">
                    +{formatInrFromPaise(quote.customerFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Performer platform fee (5%)</span>
                  <span className="font-mono">
                    -{formatInrFromPaise(quote.providerFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-brand-purple pt-1 border-t border-light-outline-variant">
                  <span>Performer earns</span>
                  <span className="font-mono">
                    {formatInrFromPaise(quote.providerPayoutPaise)}
                    {priceUnit}
                  </span>
                </div>
                <p className="text-[11px] pt-1">
                  Cancel before selecting a performer for a full refund (₹0 fee). Standard payment gateway charges &amp; applicable taxes, if any, are shown before final checkout.
                </p>
              </div>
            )}

            {!user && (
              <div className="p-3 rounded-xl bg-brand-lavender text-on-brand-lavender flex items-center justify-between gap-2 text-xs font-bold">
                <span>Sign in to save and publish.</span>
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveDraft()}
                className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Save Draft
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {activeCategory === 'Tasks'
                    ? requiresPrePublicationPayment
                      ? 'Pay & Post Task'
                      : editItem
                        ? 'Save Changes'
                        : 'Post Task'
                    : activeCategory === 'Learn'
                      ? 'Post Learn Listing'
                      : activeCategory === 'Rent'
                        ? 'Publish Rental'
                        : 'Find Partner'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          /* Conditional Checkout Step for Paid Tasks */
          pendingListing && (
            <div className="flex flex-col gap-4">
              <div className="p-4 rounded-2xl bg-brand-lavender/50 border border-brand-purple/30 flex flex-col gap-2">
                <span className="text-xs font-bold text-brand-purple uppercase">
                  {pendingListing.title}
                </span>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-bold text-light-on-surface">
                    Total to pay:
                  </span>
                  <span className="font-mono text-2xl font-extrabold text-brand-midnight tabular-nums">
                    {formatInrFromPaise(pendingListing.customerTotalPaise)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPriceDetailsOpen((v) => !v)}
                  className="text-xs font-bold text-brand-purple inline-flex items-center gap-1 w-fit cursor-pointer"
                >
                  <span>Price details</span>
                  {priceDetailsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>

                {priceDetailsOpen && (
                  <div className="mt-1 pt-2 border-t border-light-outline-variant flex flex-col gap-1 text-xs text-light-on-surface-variant">
                    <div className="flex justify-between">
                      <span>Task budget</span>
                      <span className="font-mono font-bold text-light-on-surface">
                        {formatInrFromPaise(pendingListing.baseAmountPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Service fee (5%)</span>
                      <span className="font-mono">
                        +{formatInrFromPaise(pendingListing.customerFeePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Performer earns (after 5% fee)</span>
                      <span className="font-mono font-bold text-brand-purple">
                        {formatInrFromPaise(pendingListing.providerPayoutPaise)}
                      </span>
                    </div>
                    <p className="text-[11px] pt-1">
                      Full refund (₹0 fee) if cancelled before selecting a performer. External gateway &amp; applicable tax rules are disclosed on checkout.
                    </p>
                  </div>
                )}
              </div>

              {(gatewayInfo.upiGatewayConfigured || gatewayInfo.devMockEnabled) ? (
                <UpiPaymentPanel
                  purpose="listing"
                  recordId={pendingListing.id}
                  amountPaise={pendingListing.customerTotalPaise}
                  title={pendingListing.title}
                  setupInstructions={gatewayInfo.setupInstructions}
                  onPaid={handleUpiListingPaid}
                  onError={setErrorMsg}
                />
              ) : gatewayInfo.razorpayConfigured ? (
                <div className="flex flex-col gap-2.5">
                  {gatewayInfo.mode === 'razorpay_test' && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-col gap-1">
                      <span className="inline-flex items-center gap-1.5 font-extrabold uppercase tracking-wide">
                        <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px]">
                          TEST MODE
                        </span>
                        <span>Razorpay Test Mode Checkout</span>
                      </span>
                      <span className="text-[11px] font-medium">
                        No real money is charged. Verified test tasks stay isolated from the public marketplace under My Posts.
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-light-on-surface-variant">
                    {gatewayInfo.mode === 'razorpay_test'
                      ? 'Supports PhonePe, Google Pay, Paytm, BHIM UPI, cards & netbanking in Razorpay Test Mode.'
                      : 'Complete checkout via Razorpay (supports PhonePe, Google Pay, Paytm, BHIM UPI, cards & netbanking).'}
                  </p>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={submitting || paymentStatusBanner.stage === 'pending_verification'}
                      onClick={() => void handleRazorpayRetryCheckout()}
                      className="min-h-[44px] px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep disabled:opacity-50"
                    >
                      {submitting || paymentStatusBanner.stage === 'pending_verification' ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <CreditCard className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {paymentStatusBanner.stage === 'pending_verification'
                          ? 'Verification Pending...'
                          : gatewayInfo.mode === 'razorpay_test'
                            ? `Pay via Razorpay Test Mode (${formatInrFromPaise(pendingListing.customerTotalPaise)})`
                            : `Pay via Razorpay (${formatInrFromPaise(pendingListing.customerTotalPaise)})`}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-warning-soft text-on-warning-soft text-xs flex flex-col gap-2 border border-warning/40">
                  <span className="font-bold">
                    {gatewayInfo.message ||
                      'Payments are currently unavailable. Your task is saved as a draft.'}
                  </span>
                  {gatewayInfo.setupInstructions && (
                    <div className="p-3 rounded-xl bg-light-surface-container text-light-on-surface border border-light-outline-variant flex flex-col gap-1">
                      {gatewayInfo.setupInstructions.map((step) => (
                        <span key={step} className="text-[11px] text-light-on-surface-variant">
                          {step}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => setView('form')}
                  className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onPublished(pendingListing, true);
                    onClose();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
                >
                  Keep as Draft
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
