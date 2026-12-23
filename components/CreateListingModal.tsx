'use client';
import {ActionIcon} from './ActionIcon';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  handleFirestoreError,
  OperationType,
} from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
  validateMarketplaceCompliance,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import {
  formatParticipantsDeliverable,
  inferListingMetadata,
  isPartnerPaidEligibleCategory,
  ModuleCategory,
  OpportunityItem,
  parseParticipantsFromDeliverables,
  PARTNER_CATEGORIES,
  PARTNER_EXAMPLE_REQUESTS,
  type PartnerCategory,
} from './partner-data';
import { checkActionRateLimit } from '@/lib/safety';
import { usePopup } from '@/components/PopupProvider';
import { startPayuCheckoutFlow } from '@/lib/payu-client';

export type CreateActionMode =
  | 'post_task'
  | 'offer_tutoring'
  | 'request_learn'
  | 'offer_skills'
  | 'find_partner';

export interface CreateDraftPrefill {
  mode?: CreateActionMode;
  title?: string;
  description?: string;
  budgetInr?: number;
}

interface CreateListingModalProps {
  adminFree?: boolean;
  draftText?: string;
  draftPrefill?: CreateDraftPrefill | null;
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
  find_partner: 'Connect',
  offer_skills: 'Request Service',
};

export function CreateListingModal({
  open,
  initialMode = 'post_task',
  adminFree=false, draftText='', draftPrefill=null,
  editItem,
  onClose,
  onPublished,
}: CreateListingModalProps) {
  const { user, firstName, signInGoogle, isAdmin, isStudentVerified } = useFirebase();
  const { alert } = usePopup();

  const [mode, setMode] = useState<CreateActionMode>(initialMode);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [budgetInr, setBudgetInr] = useState('1000');
  const [isFreeCollab, setIsFreeCollab] = useState(true);
  const [isFreeLearn, setIsFreeLearn] = useState(false);
  const [deadline, setDeadline] = useState('In 3 days');
  const [availability, setAvailability] = useState('');
  const [campusArea, setCampusArea] = useState('');
  const [partnerCategory, setPartnerCategory] = useState<PartnerCategory>('Movies and Entertainment');
  const [participantsNeeded, setParticipantsNeeded] = useState('1');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [coverFileId, setCoverFileId] = useState('');
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);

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
  const [gatewayLoaded, setGatewayLoaded] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [paymentStatusBanner, setPaymentStatusBanner] = useState<{
    stage: 'idle' | 'processing' | 'pending_verification' | 'succeeded' | 'failed';
    message: string;
  }>({ stage: 'idle', message: '' });
  const [, setRecheck] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setRecheck(0);
      setPriceDetailsOpen(false);
      setErrorMsg('');
      setPaymentStatusBanner({ stage: 'idle', message: '' });

      if (editItem) {
        const derivedMode: CreateActionMode =
          editItem.cat === 'Learn'
            ? editItem.listingMode === 'request'
              ? 'request_learn'
              : 'offer_tutoring'
              : editItem.cat === 'Partner'
                ? editItem.listingMode === 'offer' ? 'offer_skills' : 'find_partner'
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
        const matchedPartnerCat = PARTNER_CATEGORIES.find(
          (c) => c.toLowerCase() === (editItem.subTag || '').toLowerCase()
        );
        setPartnerCategory(
          matchedPartnerCat ||
            (editItem.cat === 'Partner' && editItem.listingMode === 'offer'
              ? 'Skill Exchange'
              : 'Other')
        );
        const parsedCount = parseParticipantsFromDeliverables(editItem.deliverables);
        setParticipantsNeeded(String(parsedCount || 1));
        setAttachments(editItem.attachments || []);
        setCoverFileId(editItem.coverFileId || '');
      } else if (draftPrefill) {
        const targetMode = draftPrefill.mode || initialMode;
        const defaultBudget =
          targetMode === 'post_task'
            ? 1000
            : targetMode === 'offer_tutoring' || targetMode === 'request_learn'
              ? 250
              : 0;
        const prefillBudget =
          typeof draftPrefill.budgetInr === 'number' && Number.isFinite(draftPrefill.budgetInr)
            ? Math.max(0, Math.round(draftPrefill.budgetInr))
            : defaultBudget;
        setMode(targetMode);
        setTitle((draftPrefill.title || '').slice(0, 120));
        setDescription((draftPrefill.description || '').slice(0, 1500));
        setBudgetInr(targetMode === 'post_task' && !prefillBudget ? '' : String(prefillBudget));
        setIsFreeCollab((targetMode === 'find_partner' || targetMode === 'offer_skills') && prefillBudget === 0);
        setIsFreeLearn((targetMode === 'offer_tutoring' || targetMode === 'request_learn') && prefillBudget === 0);
        setDeadline('In 3 days');
        setAvailability('');
        setCampusArea('');
        setPartnerCategory(
          targetMode === 'offer_skills' || (targetMode === 'find_partner' && prefillBudget > 0) ? 'Skill Exchange' : 'Movies and Entertainment'
        );
        setParticipantsNeeded('1');
        setAttachments([]);
        setCoverFileId('');
      } else {
        setMode(initialMode);
        setTitle(draftText.slice(0,70));
        setDescription(draftText);
        setBudgetInr(
          initialMode === 'post_task'
            ? '1000'
            : initialMode === 'offer_tutoring' || initialMode === 'request_learn'
              ? '250'
                : '0'
        );
        setIsFreeCollab(initialMode === 'find_partner' || initialMode === 'offer_skills');
        setIsFreeLearn(false);
        setDeadline('In 3 days');
        setAvailability('');
        setCampusArea('');
        setPartnerCategory(
          initialMode === 'offer_skills' ? 'Skill Exchange' : 'Movies and Entertainment'
        );
        setParticipantsNeeded('1');
        setAttachments([]);
        setCoverFileId('');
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
  }, [open, initialMode, editItem, draftText, draftPrefill]);

  if (!open) return null;

  const activeCategory: ModuleCategory =
    mode === 'offer_tutoring' || mode === 'request_learn'
      ? 'Learn'
        : mode === 'find_partner' || mode === 'offer_skills'
          ? 'Partner'
          : 'Tasks';

  const listingMode: 'offer' | 'request' =
    mode === 'offer_tutoring' || mode === 'offer_skills' ? 'offer' : 'request';

  const partnerAllowsPaid =
    activeCategory !== 'Partner' ||
    isPartnerPaidEligibleCategory(partnerCategory);

  const isFree = (adminFree && isAdmin && !editItem) ||
    (activeCategory === 'Partner' && (isFreeCollab || !partnerAllowsPaid)) ||
    (activeCategory === 'Learn' && isFreeLearn);

  const effectiveBasePaise = isFree
    ? 0
    : inrToPaise(Math.max(0, Number(budgetInr) || 0));

  const quote = calculateCommissionQuote({
    module: activeCategory,
    baseAmountPaise: effectiveBasePaise,
  });

  const priceUnit =
    activeCategory === 'Learn' ? '/hr' : mode === 'offer_skills' ? ' per job' : '';

  const requiresPrePublicationPayment =
    listingMode === 'request' &&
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
    } else {
      setMode('find_partner');
      setIsFreeCollab(true);
      setBudgetInr('0');
    }
  };

  const reportError = (msg: string, popup = false, titleLabel = 'Check Listing') => {
    setErrorMsg(msg);
    if (popup) void alert({ title: titleLabel, message: msg, tone: 'error' });
  };

  const validateForm = (): boolean => {
    setErrorMsg('');
    if (title.trim().length < 2) {
      reportError('Please enter a title.', true);
      return false;
    }
    if (mode === 'offer_skills' && description.trim().length < 10) {
      reportError('Describe the work you can deliver and what your price includes.', true);
      return false;
    }
    if (!isFree && effectiveBasePaise < 1000) {
      reportError('Minimum paid amount is ₹10.', true);
      return false;
    }
    if (!isFree && effectiveBasePaise > 10000000) {
      reportError('Maximum paid amount is ₹1,00,000.', true);
      return false;
    }
    const compliance = validateMarketplaceCompliance(`${title} ${description}`);
    if (!compliance.allowed) {
      reportError(compliance.reason || 'This listing is not allowed on OUTS11.', true, 'Not Allowed');
      return false;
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
    if (mode === 'find_partner' && (!Number.isInteger(Number(participantsNeeded)) || Number(participantsNeeded) < 1 || Number(participantsNeeded) > 50)) {
      setErrorMsg('Choose a whole number from 1 to 50 for participants.');
      return null;
    }
    const inferred = inferListingMetadata(
      activeCategory,
      title,
      description
    );
    if (activeCategory === 'Partner') inferred.subTag = partnerCategory;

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
      setErrorMsg('Price verification unavailable. Please try again.');
      return null;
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
      : listingMode === 'request' && finalQuote.baseAmountPaise > 0
        ? 'unpaid'
        : 'not_required';
    const fundingGateway = alreadyFunded ? editItem!.fundingGateway || 'dev_mock' : 'none';

    const deliverablesValue =
      activeCategory === 'Partner' && mode === 'find_partner'
        ? formatParticipantsDeliverable(Number(participantsNeeded) || 1)
        : editItem?.deliverables;

    const previousDetails = editItem?.deliverables?.replace(/^Participants needed: (?:50|[1-4][0-9]|[1-9])(?:\r?\n|$)/i, '') || '';
    const mergedDetails = mode === 'find_partner' && previousDetails
      ? [deliverablesValue, previousDetails].join('\n')
      : deliverablesValue;
    if (mergedDetails && mergedDetails.length > 500) {
      setErrorMsg('The participant count and existing details exceed the limit. Your original post is unchanged.');
      return null;
    }
    const updateFields = {
      subTag: inferred.subTag.slice(0, 50),
      title: title.trim().slice(0, 120),
      description: description.trim().slice(0, 1500),
      requiredSkills: inferred.requiredSkills,
      ...(mergedDetails ? { deliverables: mergedDetails } : {}),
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
        fundingStatus,
        fundingGateway,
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

  const handlePrimarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validateForm()) return;
    if (!user || !user.emailVerified) {
      reportError('Please sign in with a verified student email first.', true, 'Sign In Required');
      return;
    }

    if (!editItem) {
      const rl = checkActionRateLimit(`listing_create_${user.uid}`, 60000, 4);
      if (!rl.allowed) {
        reportError(`Too many listings submitted quickly. Please wait ${rl.waitSeconds}s before posting again.`, true, 'Slow Down');
        return;
      }
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      let checkoutReady = Boolean(gatewayInfo.payuConfigured);
      if (!gatewayLoaded || gatewayInfo.mode === 'disabled') {
        try {
          const cfgRes = await fetch('/api/payments/config', { cache: 'no-store' });
          if (cfgRes.ok) {
            const cfgData = (await cfgRes.json()) as Partial<typeof gatewayInfo>;
            checkoutReady = Boolean(cfgData.payuConfigured);
            setGatewayInfo({
              configured: Boolean(cfgData.configured),
              payuConfigured: Boolean(cfgData.payuConfigured),
              payuMode: cfgData.payuMode || 'disabled',
              upiGatewayConfigured: Boolean(cfgData.upiGatewayConfigured),
              devMockEnabled: Boolean(cfgData.devMockEnabled),
              mode: cfgData.mode || 'disabled',
              message: cfgData.message,
              setupInstructions: Array.isArray(cfgData.setupInstructions)
                ? cfgData.setupInstructions
                : undefined,
            });
            setGatewayLoaded(true);
          }
        } catch {
          // Proceed with current state
        }
      }

      const saved = await persistListingRecord({
        asDraft: requiresPrePublicationPayment && !checkoutReady,
        awaitingPayment: requiresPrePublicationPayment && checkoutReady,
      });
      if (!saved) return;

      if (requiresPrePublicationPayment) {
        if (!checkoutReady) {
          onPublished(saved, true);
          onClose();
          return;
        }
        const result = await startPayuCheckoutFlow({
          purpose: 'listing', recordId: saved.id,
          getIdToken: () => user.getIdToken(),
          onStatusChange: (stage, message) => setPaymentStatusBanner({ stage, message }),
        });
        if (!result.ok) {
          onPublished(saved, true);
          onClose();
          void alert({ title: 'Checkout unavailable', message: result.message + ' Your post is private. Check Payments & History before retrying from My Posts.', tone: 'error' });
        }
      } else {
        onPublished(saved, false);
        onClose();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'listings');
      reportError('Could not save your listing. Please try again.', true, 'Save Failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (submitting) return;
    if (title.trim().length < 2) {
      reportError('Please enter a title before saving a draft.', true);
      return;
    }
    if (!user || !user.emailVerified) {
      reportError('Please sign in with a verified student email first.', true, 'Sign In Required');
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
      reportError('Could not save draft. Please try again.', true, 'Draft Failed');
    } finally {
      setSubmitting(false);
    }
  };

  const titleLabel =
    activeCategory === 'Tasks'
      ? 'Task Title'
      : activeCategory === 'Learn'
        ? 'What do you want to teach or learn?'
          : mode === 'offer_skills' ? 'What skill or service do you offer?' : 'What do you want to do?';

  const titlePlaceholder =
    activeCategory === 'Tasks'
      ? 'e.g., Design fest poster & reel'
      : activeCategory === 'Learn'
        ? 'e.g., Python & DSA 1:1 prep'
          : mode === 'offer_skills' ? 'e.g., I design posters for college events' : 'e.g., Looking for someone to watch a movie this weekend.';

  const attachmentLabel =
    'Add photos or files (Optional)';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-5 sm:p-6 max-w-xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EDE2FF] border border-[#191522] text-[11px] font-extrabold text-[#191522] uppercase tracking-wider mb-1">
              {editItem ? 'Edit Listing' : activeCategory}
            </span>
            <h3 className="font-headline text-[22px] font-extrabold text-[#191522]">
              {activeCategory === 'Tasks'
                  ? 'Post a Task'
                  : activeCategory === 'Learn'
                    ? 'Learn or Teach'
                      : mode === 'offer_skills' ? 'Offer My Skills' : 'Find a Partner'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Simple Module Selector */}
        {!editItem && (
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522]">
            {(['Tasks', 'Learn', 'Partner'] as ModuleCategory[]).map((cat) => {
              const active = activeCategory === cat;
              const activeClass =
                cat === 'Tasks'
                  ? 'bg-[#D6F64A] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]'
                  : cat === 'Learn'
                    ? 'bg-[#75D5FF] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]'
                    : 'bg-[#FF91C8] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]';
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => selectCategoryTab(cat)}
                  className={`min-h-[44px] px-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    active
                      ? activeClass
                      : 'text-[#191522]/75 hover:text-[#191522] hover:bg-white/70 border-2 border-transparent'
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
            className={`p-3 rounded-xl text-xs font-bold flex items-start gap-2 border-2 ${
              paymentStatusBanner.stage === 'succeeded'
                ? 'bg-[#DCFCE7] text-[#166534] border-[#16A34A]'
                : paymentStatusBanner.stage === 'pending_verification'
                  ? 'bg-[#FEF3C7] text-[#92400E] border-[#D97706]'
                  : paymentStatusBanner.stage === 'processing'
                    ? 'bg-[#EDE2FF] text-[#4F1CC4] border-[#6025E8]'
                    : 'bg-[#FEE2E2] text-[#991B1B] border-[#DC2626]'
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
          <div className="p-3 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

          <form onSubmit={handlePrimarySubmit} className="flex flex-col gap-3.5">
            {activeCategory === 'Learn' && !editItem && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('offer_tutoring')}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border-2 cursor-pointer transition-all ${
                    mode === 'offer_tutoring'
                      ? 'bg-[#75D5FF] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                      : 'bg-white border-[#191522]/30 text-[#191522] hover:border-[#191522] hover:bg-[#DCF4FF]'
                  }`}
                ><ActionIcon label={"I want to teach"}/>
                  I want to teach
                </button>
                <button
                  type="button"
                  onClick={() => setMode('request_learn')}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border-2 cursor-pointer transition-all ${
                    mode === 'request_learn'
                      ? 'bg-[#75D5FF] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                      : 'bg-white border-[#191522]/30 text-[#191522] hover:border-[#191522] hover:bg-[#DCF4FF]'
                  }`}
                ><ActionIcon label={"I want to learn"}/>
                  I want to learn
                </button>
              </div>
            )}

             {activeCategory === 'Partner' && !editItem && (
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Partner listing type">
                {(['find_partner','offer_skills'] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={mode === option}
                    onClick={() => {
                      setMode(option);
                      if (option === 'offer_skills' && !isPartnerPaidEligibleCategory(partnerCategory)) {
                        setPartnerCategory('Skill Exchange');
                      }
                      if (option === 'find_partner' && !isPartnerPaidEligibleCategory(partnerCategory)) {
                        setIsFreeCollab(true);
                        setBudgetInr('0');
                      }
                    }}
                    className={`rounded-xl min-h-[44px] px-3 border-2 text-sm font-extrabold cursor-pointer transition-all ${mode === option ? 'bg-[#FF91C8] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]' : 'bg-white border-[#191522]/30 text-[#191522] hover:border-[#191522] hover:bg-[#FFE0EF]'}`}
                  ><ActionIcon label={'Find a Partner'}/>
                    {option === 'offer_skills' ? 'Offer My Skills' : 'Find a Partner'}
                  </button>
                ))}
              </div>
            )}

            {activeCategory === 'Partner' && (
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>Category</span>
                  <select
                    value={partnerCategory}
                    onChange={(e) => {
                      const next = e.target.value as PartnerCategory;
                      setPartnerCategory(next);
                      if (!isPartnerPaidEligibleCategory(next)) {
                        setIsFreeCollab(true);
                        setBudgetInr('0');
                      }
                    }}
                    className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-semibold text-[#191522] focus:border-[#6025E8] focus:outline-none"
                  >
                    {PARTNER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                {mode === 'find_partner' && !editItem && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#4E465F]">
                      Quick examples
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {PARTNER_EXAMPLE_REQUESTS.map((ex) => (
                        <button
                          key={ex.title}
                          type="button"
                          onClick={() => {
                            setTitle(ex.title);
                            setPartnerCategory(ex.category);
                            setParticipantsNeeded(String(ex.participants));
                            setAvailability(ex.availability);
                            if (!isPartnerPaidEligibleCategory(ex.category)) {
                              setIsFreeCollab(true);
                              setBudgetInr('0');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#191522]/25 hover:border-[#191522] hover:bg-[#FFE0EF] text-[11px] font-bold text-[#191522] text-left cursor-pointer transition-colors"
                        >
                          {ex.category}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>{titleLabel}</span>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={titlePlaceholder}
                className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
              <span>{mode === 'offer_skills' ? 'Skills, deliverables and turnaround time' : 'Details'}</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1500}
                placeholder={
                  mode === 'offer_skills'
                    ? 'Example: I use Canva and Illustrator. I will deliver one poster and two revisions within 48 hours.'
                    : activeCategory === 'Partner'
                      ? 'Share what you plan to do, preferences, and timing. Keep private phone numbers or addresses out of public posts.'
                      : 'Include details, format, or campus location...'
                }
                className="rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2.5 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
              />
            </label>

            {activeCategory === 'Partner' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>Availability</span>
                  <input
                    type="text"
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value)}
                    maxLength={100}
                    placeholder="e.g., This weekend"
                    className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>General location</span>
                  <input
                    type="text"
                    value={campusArea}
                    onChange={(e) => setCampusArea(e.target.value)}
                    maxLength={100}
                    placeholder="e.g., Main Campus / Baner"
                    className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
                  />
                </label>
                {mode === 'find_partner' && (
                  <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                    <span>Participants needed</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={participantsNeeded}
                      onChange={(e) => setParticipantsNeeded(e.target.value)}
                      className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-mono font-bold text-[#191522] focus:border-[#6025E8] focus:outline-none tabular-nums"
                    />
                  </label>
                )}
              </div>
            )}

            {activeCategory === 'Partner' && (
              <p className="text-[11px] font-semibold text-[#4E465F] bg-[#FFE0EF]/60 border border-[#191522]/20 rounded-xl px-3 py-2">
                {partnerAllowsPaid
                  ? 'Keep private addresses and phone numbers out of public listings. Ordinary social activities stay free; paid rates apply only to eligible skill services (5% customer + 5% provider fee).'
                  : 'Social activities stay free (₹0). Paid companionship, dating, travel booking, ticket sales, and pooled money collection are not supported. Never post phone numbers or exact private locations publicly.'}
              </p>
            )}

            {activeCategory === 'Partner' && partnerAllowsPaid && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsFreeCollab(true);
                    setBudgetInr('0');
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border-2 cursor-pointer transition-all ${
                    isFreeCollab
                      ? 'bg-[#D6F64A] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                      : 'bg-white border-[#191522]/30 text-[#191522] hover:border-[#191522]'
                  }`}
                ><ActionIcon label={"Free collaboration"}/>
                  Free collaboration
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsFreeCollab(false);
                    if (Number(budgetInr) <= 0) setBudgetInr('500');
                  }}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold border-2 cursor-pointer transition-all ${
                    !isFreeCollab
                      ? 'bg-[#FF91C8] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                      : 'bg-white border-[#191522]/30 text-[#191522] hover:border-[#191522]'
                  }`}
                ><ActionIcon label={"Paid skill service"}/>
                  Paid skill service
                </button>
              </div>
            )}

            {(activeCategory === 'Tasks' ||
              activeCategory === 'Learn' ||
              (activeCategory === 'Partner' && partnerAllowsPaid && !isFreeCollab)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <div className="flex items-center justify-between">
                    <span>
                      {activeCategory === 'Tasks'
                        ? 'Budget (₹)'
                          : activeCategory === 'Learn'
                            ? 'Price (₹/hr)'
                            : mode === 'offer_skills' ? 'Your rate (₹ per job)' : 'Budget (₹)'}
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
                        className="text-[11px] font-extrabold text-[#6025E8] hover:underline cursor-pointer"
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
                    className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-mono font-bold text-[#191522] focus:border-[#6025E8] focus:outline-none disabled:opacity-50 tabular-nums"
                  />
                </label>

                {activeCategory === 'Tasks' ? (
                  <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                    <span>Deadline</span>
                    <input
                      type="text"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      maxLength={60}
                      placeholder="e.g., Friday 6 PM"
                      className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
                    />
                  </label>
                ) : activeCategory === 'Learn' ? (
                  <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                    <span>Availability</span>
                    <input
                      type="text"
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value)}
                      maxLength={100}
                      placeholder="e.g., Evenings · Main Gate"
                      className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:border-[#6025E8] focus:outline-none"
                    />
                  </label>
                ) : null}
              </div>
            )}

            <MediaUploader
              module={activeCategory.toLowerCase() as 'tasks' | 'learn' | 'partner'}
              attachments={attachments}
              onChange={setAttachments}
              coverFileId={coverFileId}
              onCoverChange={setCoverFileId}
              allowedKinds={
                  activeCategory === 'Tasks'
                    ? ['image', 'video', 'document', 'archive']
                    : ['image', 'video', 'document']
              }
              maxFiles={5}
              maxImages={5}
              enableCrop
              compact
              label={attachmentLabel}
            />

            {adminFree && isAdmin && <p className="text-xs font-extrabold text-[#166534] bg-[#DCFCE7] border border-[#16A34A] rounded-xl px-3 py-2">Official free post · ₹0 · No paid work or payout</p>}
            
            {!isFree && quote.baseAmountPaise > 0 && (
              <p className="text-xs font-semibold text-[#191522]/80" role="status">
                {listingMode === 'offer'
                  ? mode === 'offer_skills' ? 'You pay nothing to post. After you accept a request, the customer pays in Orders. Post each service separately if prices differ.' : 'The learner pays in Orders after you accept their request. You pay nothing to post.'
                  : 'You pay the quoted total at checkout. Test payments stay private and cannot be assigned to another student.'}
              </p>
            )}
            {!isFree && quote.baseAmountPaise > 0 && (
              <div className="p-3 rounded-2xl bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] flex items-center justify-between text-xs">
                <span className="font-extrabold text-[#191522] tabular-nums">
                  {activeCategory === 'Tasks'
                    ? `Total to pay: ${formatInrFromPaise(quote.customerTotalPaise)}`
                    : mode === 'offer_tutoring' || mode === 'offer_skills'
                      ? `Customer pays ${formatInrFromPaise(quote.customerTotalPaise)}${priceUnit} · You receive ${formatInrFromPaise(quote.providerPayoutPaise)}${priceUnit} · Fee per person ${formatInrFromPaise(quote.customerFeePaise)}${priceUnit}`
                      : `Total: ${formatInrFromPaise(quote.customerTotalPaise)}${priceUnit}`}
                </span>
                <button
                  type="button"
                  onClick={() => setPriceDetailsOpen((v) => !v)}
                  className="font-extrabold text-[#6025E8] inline-flex items-center gap-1 cursor-pointer hover:underline"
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
              <div className="p-3.5 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] flex flex-col gap-1 text-xs text-[#191522]">
                <div className="flex justify-between">
                  <span>Base amount</span>
                  <span className="font-mono font-bold text-[#191522] tabular-nums">
                    {formatInrFromPaise(quote.baseAmountPaise)}
                    {priceUnit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Customer service fee (5%)</span>
                  <span className="font-mono tabular-nums">
                    +{formatInrFromPaise(quote.customerFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Performer platform fee (5%)</span>
                  <span className="font-mono tabular-nums">
                    -{formatInrFromPaise(quote.providerFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between font-extrabold text-[#166534] pt-1 border-t border-[#191522]/20">
                  <span>Performer earns</span>
                  <span className="font-mono tabular-nums">
                    {formatInrFromPaise(quote.providerPayoutPaise)}
                    {priceUnit}
                  </span>
                </div>
                <p className="text-[11px] pt-1 text-[#191522]/75">
                  Cancel before selecting a performer for a full refund (₹0 fee). Standard payment gateway charges &amp; applicable taxes, if any, are shown before final checkout.
                </p>
              </div>
            )}

            {user && <p className="text-xs font-bold rounded-xl bg-[#EDE2FF] p-3" role="note">
              {isStudentVerified ? 'College ID verified.' : 'College ID not verified. Verify your ID to unlock full publishing and payouts.'}
              {' '}
              {gatewayInfo.payuConfigured
                ? gatewayInfo.mode === 'payu_test'
                  ? 'PayU Test Mode · No real charge. Test posts stay private.'
                  : 'Paid requests publish after verified PayU payment.'
                : 'Free listings publish normally. Paid listings save as private drafts until PayU checkout is configured.'}
            </p>}
            {!user && (
              <div className="p-3 rounded-xl bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] flex items-center justify-between gap-2 text-xs font-bold">
                <span>Sign in to save and publish.</span>
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] font-extrabold cursor-pointer"
                ><ActionIcon label={"Sign in"}/>
                  Sign in
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t-2 border-[#191522]/15">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveDraft()}
                className="min-h-[44px] px-4 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#EDE2FF] text-xs font-extrabold cursor-pointer disabled:opacity-50 transition-colors"
              ><ActionIcon label={"Save Draft"}/>
                Save Draft
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#4F1CC4] active:translate-y-0.5 disabled:opacity-50 transition-all"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {activeCategory === 'Tasks'
                    ? requiresPrePublicationPayment
                      ? gatewayInfo.payuConfigured
                        ? gatewayInfo.mode === 'payu_test'
                          ? 'Continue to PayU (Test Mode)'
                          : 'Continue to PayU Checkout'
                        : 'Save Private Draft'
                      : editItem
                        ? 'Save Changes'
                        : 'Post Task'
                    : activeCategory === 'Learn'
                      ? requiresPrePublicationPayment
                        ? gatewayInfo.payuConfigured
                          ? gatewayInfo.mode === 'payu_test'
                            ? 'Continue to PayU (Test Mode)'
                            : 'Continue to PayU Checkout'
                          : 'Save Private Draft'
                        : editItem
                          ? 'Save Changes'
                          : 'Post Learn Listing'
                      : mode === 'offer_skills'
                        ? editItem
                          ? 'Save Changes'
                          : 'Offer My Skills'
                        : requiresPrePublicationPayment
                          ? gatewayInfo.payuConfigured
                            ? gatewayInfo.mode === 'payu_test'
                              ? 'Continue to PayU (Test Mode)'
                              : 'Continue to PayU Checkout'
                            : 'Save Private Draft'
                          : editItem
                            ? 'Save Changes'
                            : 'Post Partner Request'}
                </span>
              </button>
            </div>
          </form>

      </div>
    </div>
  );
}
