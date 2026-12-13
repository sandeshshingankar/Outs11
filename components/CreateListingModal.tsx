'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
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
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
  validateMarketplaceCompliance,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import { ImageKey, ModuleCategory, OpportunityItem } from '@/lib/marketplace-data';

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

const MODE_META: Record<
  CreateActionMode,
  {
    title: string;
    category: ModuleCategory;
    listingMode: 'offer' | 'request';
    subTagDefault: string;
    imageKey: ImageKey;
    ctaLabel: string;
    uploadModule: 'tasks' | 'learn' | 'rent' | 'partner';
    allowedKinds: ('image' | 'video' | 'document' | 'archive')[];
  }
> = {
  post_task: {
    title: 'Post a Task',
    category: 'Tasks',
    listingMode: 'request',
    subTagDefault: 'Design & Dev',
    imageKey: 'coding',
    ctaLabel: 'Apply for Task',
    uploadModule: 'tasks',
    allowedKinds: ['image', 'video', 'document', 'archive'],
  },
  offer_tutoring: {
    title: 'Offer Peer Tutoring',
    category: 'Learn',
    listingMode: 'offer',
    subTagDefault: 'Peer Tutoring',
    imageKey: 'tutoring',
    ctaLabel: 'Book a Session',
    uploadModule: 'learn',
    allowedKinds: ['image', 'video', 'document'],
  },
  request_learn: {
    title: 'Request a Learning Session',
    category: 'Learn',
    listingMode: 'request',
    subTagDefault: 'Study Help',
    imageKey: 'tutoring',
    ctaLabel: 'Offer to Tutor',
    uploadModule: 'learn',
    allowedKinds: ['image', 'document'],
  },
  list_rent: {
    title: 'List an Item for Rent',
    category: 'Rent',
    listingMode: 'offer',
    subTagDefault: 'Campus Gear',
    imageKey: 'rent_gear',
    ctaLabel: 'Request Rental',
    uploadModule: 'rent',
    allowedKinds: ['image', 'video'],
  },
  request_rent: {
    title: 'Request a Rental Item',
    category: 'Rent',
    listingMode: 'request',
    subTagDefault: 'Gear Needed',
    imageKey: 'rent_gear',
    ctaLabel: 'Offer Item',
    uploadModule: 'rent',
    allowedKinds: ['image'],
  },
  find_partner: {
    title: 'Find a Campus Partner',
    category: 'Partner',
    listingMode: 'request',
    subTagDefault: 'Hackathon / Meetup',
    imageKey: 'partner',
    ctaLabel: 'Join Partner Request',
    uploadModule: 'partner',
    allowedKinds: ['image', 'video', 'document'],
  },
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
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [title, setTitle] = useState('');
  const [subTag, setSubTag] = useState('');
  const [description, setDescription] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [deliverables, setDeliverables] = useState('');
  const [budgetInr, setBudgetInr] = useState('1000');
  const [isFreePartner, setIsFreePartner] = useState(true);
  const [deadline, setDeadline] = useState('In 3 days');
  const [deliveryMethod, setDeliveryMethod] = useState<'Online' | 'On-Campus' | 'Hybrid'>('Hybrid');
  const [availability, setAvailability] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [coverFileId, setCoverFileId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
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
        setStep(1);
        setTitle(editItem.title);
        setSubTag(editItem.subTag);
        setDescription(editItem.description);
        setSkillsInput((editItem.requiredSkills || []).join(', '));
        setDeliverables(editItem.deliverables || '');
        setBudgetInr(String(Math.round((editItem.baseAmountPaise || 0) / 100)));
        setIsFreePartner(editItem.cat === 'Partner' && editItem.baseAmountPaise === 0);
        setDeadline(editItem.deadline || 'In 3 days');
        setDeliveryMethod(editItem.deliveryMethod || 'Hybrid');
        setAvailability(editItem.avail);
        setAttachments(editItem.attachments || []);
        setCoverFileId(editItem.coverFileId || '');
        setErrorMsg('');
      } else {
        setMode(initialMode);
        setStep(1);
        setTitle('');
        setSubTag(MODE_META[initialMode].subTagDefault);
        setDescription('');
        setSkillsInput('');
        setDeliverables('');
        setBudgetInr(
          initialMode === 'post_task'
            ? '1000'
            : initialMode === 'offer_tutoring' || initialMode === 'request_learn'
              ? '250'
              : initialMode === 'list_rent' || initialMode === 'request_rent'
                ? '300'
                : '0'
        );
        setIsFreePartner(initialMode === 'find_partner');
        setDeadline('In 3 days');
        setDeliveryMethod('Hybrid');
        setAvailability('');
        setAttachments([]);
        setCoverFileId('');
        setErrorMsg('');
      }
    });
    return () => {
      active = false;
    };
  }, [open, initialMode, editItem]);

  if (!open) return null;

  const meta = MODE_META[mode];
  const effectiveBasePaise =
    meta.category === 'Partner' && isFreePartner
      ? 0
      : inrToPaise(Math.max(0, Number(budgetInr) || 0));

  const quote = calculateCommissionQuote({
    module: meta.category,
    baseAmountPaise: effectiveBasePaise,
  });

  const priceUnit =
    meta.category === 'Learn' ? '/hr' : meta.category === 'Rent' ? '/day' : '';

  const validateStep1 = (): boolean => {
    setErrorMsg('');
    if (title.trim().length < 2) {
      setErrorMsg('Please enter a clear title (at least 2 characters).');
      return false;
    }
    const compliance = validateMarketplaceCompliance(
      `${title} ${description} ${deliverables} ${subTag}`
    );
    if (!compliance.allowed) {
      setErrorMsg(compliance.reason || 'Listing violates OUTS11 community safety rules.');
      return false;
    }
    if (mode === 'list_rent') {
      const uploadedImages = attachments.filter((a) => a.kind === 'image');
      if (uploadedImages.length < 1) {
        setErrorMsg(
          'Rent listings require at least 1 actual user-uploaded photo of the item. Stock images cannot be used as proof of condition.'
        );
        return false;
      }
    }
    return true;
  };

  const handleNext = async () => {
    if (step === 1 && !validateStep1()) return;
    if (step === 2) {
      if (!(meta.category === 'Partner' && isFreePartner) && effectiveBasePaise < 1000) {
        setErrorMsg('Minimum paid amount is ₹10.');
        return;
      }
      setErrorMsg('');
      // Verify server-side pricing quote before Step 3 review
      try {
        const res = await fetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: meta.category,
            baseAmountPaise: effectiveBasePaise,
            textForComplianceCheck: `${title} ${description} ${deliverables}`,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json()) as { message?: string };
          setErrorMsg(errJson.message || 'Could not verify pricing quote.');
          return;
        }
      } catch {
        // Offline/network fallback still uses identical integer paise math
      }
    }
    setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4);
  };

  const handlePublishOrDraft = async (asDraft: boolean) => {
    if (submitting) return;
    if (!validateStep1()) return;
    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in with a verified student account to publish listings.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    try {
      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      const ownerNameClean = (firstName || 'Student').slice(0, 60);
      const parsedSkills = skillsInput
        .split(',')
        .map((s) => s.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 10);

      const priceLabel = quote.isFree
        ? 'Free'
        : `${formatInrFromPaise(quote.baseAmountPaise)}${priceUnit}`;
      const feeLabel = quote.isFree
        ? '₹0 fee'
        : `5% + 5% (${formatInrFromPaise(quote.customerFeePaise)} buyer / ${formatInrFromPaise(quote.providerFeePaise)} provider)`;
      const netLabel = quote.isFree
        ? 'Campus Meetup'
        : `${formatInrFromPaise(quote.providerPayoutPaise)}${priceUnit}`;
      const availText = (
        availability.trim() || `${deliveryMethod} • ${deadline.trim() || 'Flexible'}`
      ).slice(0, 100);

      const cleanAttachments = attachments.slice(0, 8);
      const finalCover =
        coverFileId ||
        cleanAttachments.find((a) => a.kind === 'image')?.fileId ||
        '';

      const docPayload = {
        ownerId: uid,
        ownerName: ownerNameClean,
        category: meta.category,
        listingMode: meta.listingMode,
        subTag: (subTag.trim() || meta.subTagDefault).slice(0, 50),
        title: title.trim().slice(0, 120),
        description: description.trim().slice(0, 1500),
        requiredSkills: parsedSkills,
        deliverables: deliverables.trim().slice(0, 500),
        deadline: deadline.trim().slice(0, 60),
        deliveryMethod,
        baseAmountPaise: quote.baseAmountPaise,
        customerFeePaise: quote.customerFeePaise,
        providerFeePaise: quote.providerFeePaise,
        customerTotalPaise: quote.customerTotalPaise,
        providerPayoutPaise: quote.providerPayoutPaise,
        platformRevenuePaise: quote.platformRevenuePaise,
        priceLabel,
        feeLabel,
        netLabel,
        availability: availText,
        ctaLabel: meta.ctaLabel,
        imageKey: meta.imageKey,
        attachments: cleanAttachments,
        coverFileId: finalCover,
        isPublic: !asDraft,
        isPaused: false,
        moderationStatus: 'approved',
        status: asDraft ? 'draft' : 'open',
      };

      let listingId = editItem?.id || '';
      if (editItem) {
        await updateDoc(doc(db, 'listings', editItem.id), {
          ...docPayload,
          updatedAt: serverTimestamp(),
        });
      } else {
        const ref = await addDoc(collection(db, 'listings'), {
          ...docPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        listingId = ref.id;
      }

      if (cleanAttachments.length > 0 && listingId) {
        const idToken = await user.getIdToken();
        await markAttachmentsAttached(cleanAttachments, idToken, listingId);
      }

      const resultItem: OpportunityItem = {
        id: listingId,
        ownerId: uid,
        ownerName: ownerNameClean,
        cat: meta.category,
        listingMode: meta.listingMode,
        badgeLabel: asDraft ? `Draft • ${meta.category}` : `Campus • ${meta.category}`,
        subTag: docPayload.subTag,
        title: docPayload.title,
        description: docPayload.description,
        requiredSkills: parsedSkills,
        deliverables: docPayload.deliverables,
        deadline: docPayload.deadline,
        deliveryMethod,
        baseAmountPaise: quote.baseAmountPaise,
        customerFeePaise: quote.customerFeePaise,
        providerFeePaise: quote.providerFeePaise,
        customerTotalPaise: quote.customerTotalPaise,
        providerPayoutPaise: quote.providerPayoutPaise,
        platformRevenuePaise: quote.platformRevenuePaise,
        price: priceLabel,
        fee: feeLabel,
        net: netLabel,
        avail: availText,
        subtitle: `${availText} • Payout ${netLabel}`,
        cta: meta.ctaLabel,
        imageKey: meta.imageKey,
        attachments: cleanAttachments,
        coverFileId: finalCover,
        isPublic: !asDraft,
        isPaused: false,
        status: asDraft ? 'draft' : 'open',
        isSample: false,
      };

      onPublished(resultItem, asDraft);
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'listings');
      setErrorMsg('Could not save listing. Please try again.');
    } finally {
      setSubmitting(false);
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
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold text-brand-purple uppercase">
              {editItem ? 'Edit Listing' : meta.title} · Step {step} of 4
            </span>
            <h3 className="font-headline text-[22px] font-bold">
              {step === 1
                ? '1. Details & Media Attachments'
                : step === 2
                  ? '2. Budget, Deadline & Delivery'
                  : step === 3
                    ? '3. Transparent Fee & Payout Review'
                    : '4. Confirm & Publish'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create dialog"
            className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { n: 1, label: 'Details' },
            { n: 2, label: 'Budget' },
            { n: 3, label: 'Fees' },
            { n: 4, label: 'Publish' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => s.n < step && setStep(s.n as 1 | 2 | 3 | 4)}
              className={`py-1.5 px-2 rounded-full text-xs font-bold transition-colors ${
                step === s.n
                  ? 'bg-brand-purple text-on-brand-purple'
                  : step > s.n
                    ? 'bg-brand-lavender text-on-brand-lavender cursor-pointer'
                    : 'bg-light-surface border border-light-outline-variant text-light-on-surface-variant'
              }`}
            >
              {s.n}. {s.label}
            </button>
          ))}
        </div>

        {!editItem && step === 1 && (
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MODE_META) as CreateActionMode[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setMode(k);
                  setSubTag(MODE_META[k].subTagDefault);
                  setIsFreePartner(k === 'find_partner');
                  if (k === 'find_partner') setBudgetInr('0');
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  mode === k
                    ? 'bg-brand-midnight text-on-brand-midnight'
                    : 'bg-light-surface border border-light-outline text-light-on-surface'
                }`}
              >
                {MODE_META[k].title}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 flex flex-col gap-1 text-xs font-bold">
                <span>Listing Title</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  placeholder={
                    mode === 'list_rent'
                      ? 'e.g., Canon EOS 200D + 50mm Kit'
                      : mode === 'offer_tutoring'
                        ? 'e.g., Linear Algebra & Matrix 1:1 Prep'
                        : mode === 'find_partner'
                          ? 'e.g., Smart India Hackathon Backend Partner'
                          : 'e.g., Club Fest Motion Reel + Poster Kit'
                  }
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Category Tag</span>
                <input
                  type="text"
                  value={subTag}
                  onChange={(e) => setSubTag(e.target.value)}
                  maxLength={50}
                  placeholder={meta.subTagDefault}
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Description &amp; Scope</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1500}
                placeholder="Explain expectations, condition/syllabus, and campus logistics clearly..."
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Skills / Topics (comma separated)</span>
                <input
                  type="text"
                  value={skillsInput}
                  onChange={(e) => setSkillsInput(e.target.value)}
                  placeholder="e.g., Figma, React, Premiere Pro"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Expected Deliverables / Materials</span>
                <input
                  type="text"
                  value={deliverables}
                  onChange={(e) => setDeliverables(e.target.value)}
                  maxLength={500}
                  placeholder="e.g., Source ZIP + 1080p MP4 export"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
            </div>

            <MediaUploader
              module={meta.uploadModule}
              attachments={attachments}
              onChange={setAttachments}
              coverFileId={coverFileId}
              onCoverChange={setCoverFileId}
              allowedKinds={meta.allowedKinds}
              maxFiles={6}
              maxImages={5}
              enableCoverSelect={mode === 'list_rent' || meta.category === 'Tasks' || meta.category === 'Partner'}
              enableReorder
              enableCrop
              label={
                mode === 'list_rent'
                  ? 'Actual Product Photos (Required: min 1 real photo) & Demo Video'
                  : mode === 'offer_tutoring'
                    ? 'Tutor Intro Media, Study Notes, PDFs & Presentations'
                    : mode === 'find_partner'
                      ? 'Hackathon Posters, Event Images & Project Docs'
                      : 'Reference Images, Brief PDFs, Videos & Project ZIPs'
              }
              helperText={
                mode === 'list_rent'
                  ? 'Do not upload stock photos. Select your main cover photo with Set Cover.'
                  : 'EXIF/location metadata is stripped automatically from public images.'
              }
            />
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-3">
            {meta.category === 'Partner' && (
              <label className="flex items-center gap-2 p-3 rounded-2xl bg-brand-lavender/50 border border-light-outline text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFreePartner}
                  onChange={(e) => {
                    setIsFreePartner(e.target.checked);
                    if (e.target.checked) setBudgetInr('0');
                  }}
                  className="rounded border-light-outline text-brand-purple"
                />
                <span>Free Campus Meetup / Hackathon Team-Up (₹0 platform fee)</span>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>
                  Base Budget (₹{priceUnit})
                </span>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  disabled={meta.category === 'Partner' && isFreePartner}
                  value={meta.category === 'Partner' && isFreePartner ? '0' : budgetInr}
                  onChange={(e) => setBudgetInr(e.target.value)}
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none disabled:opacity-50"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Deadline / Schedule</span>
                <input
                  type="text"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  maxLength={60}
                  placeholder="e.g., Fri 6 PM / 3 days"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Delivery Mode</span>
                <select
                  value={deliveryMethod}
                  onChange={(e) =>
                    setDeliveryMethod(e.target.value as 'Online' | 'On-Campus' | 'Hybrid')
                  }
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                >
                  <option value="Online">Online</option>
                  <option value="On-Campus">On-Campus (Public Spot)</option>
                  <option value="Hybrid">Hybrid</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Pickup / Slot Availability</span>
              <input
                type="text"
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
                maxLength={100}
                placeholder="e.g., Main Gate / Central Library 4–7 PM"
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-3">
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2">
              <div className="flex justify-between text-sm">
                <span>Base Listed Amount</span>
                <span className="font-mono font-bold tabular-nums">
                  {quote.isFree ? 'Free (₹0)' : `${formatInrFromPaise(quote.baseAmountPaise)}${priceUnit}`}
                </span>
              </div>
              <div className="flex justify-between text-sm text-light-on-surface-variant">
                <span>Customer Service Fee (5%)</span>
                <span className="font-mono tabular-nums">
                  +{formatInrFromPaise(quote.customerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold">
                <span>Customer Total Payable</span>
                <span className="font-mono tabular-nums text-brand-midnight">
                  {formatInrFromPaise(quote.customerTotalPaise)}{priceUnit}
                </span>
              </div>
              <div className="border-t border-light-outline-variant my-1" />
              <div className="flex justify-between text-sm text-light-on-surface-variant">
                <span>Provider Platform Fee (5%)</span>
                <span className="font-mono tabular-nums">
                  -{formatInrFromPaise(quote.providerFeePaise)}
                </span>
              </div>
              <div className="flex justify-between text-base font-bold text-brand-purple">
                <span>Provider Estimated Net Payout</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(quote.providerPayoutPaise)}{priceUnit}
                </span>
              </div>
              <div className="flex justify-between text-xs text-light-on-surface-variant pt-1">
                <span>OUTS11 Gross Commission (5% + 5%)</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(quote.platformRevenuePaise)}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-brand-lavender/60 text-on-brand-lavender text-xs font-medium">
              Payment is only collected after you review and select a performer/provider, and normal cancellations before selection carry a ₹0 fee.
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="flex flex-col gap-3">
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2">
              <span className="text-xs font-bold text-brand-purple uppercase">
                {meta.category} · {subTag || meta.subTagDefault}
              </span>
              <h4 className="font-headline text-lg font-bold">{title}</h4>
              <p className="text-sm text-light-on-surface-variant">{description || 'No additional notes.'}</p>
              <div className="flex flex-wrap gap-3 text-xs font-bold pt-2 border-t border-light-outline-variant">
                <span>Price: {quote.isFree ? 'Free' : `${formatInrFromPaise(quote.baseAmountPaise)}${priceUnit}`}</span>
                <span>Mode: {deliveryMethod}</span>
                <span>Attachments: {attachments.length}</span>
              </div>
            </div>

            {!user && (
              <div className="p-3 rounded-xl bg-warning-soft text-on-warning-soft flex items-center justify-between gap-2 text-xs font-bold">
                <span>Sign in with Google to save and publish this listing.</span>
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="px-3 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-light-outline-variant">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
              className="px-4 py-2.5 rounded-full border border-light-outline text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
          ) : (
            <span className="text-xs font-medium text-light-on-surface-variant">
              ₹0 cancellation before performer selection
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => void handleNext()}
                className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePublishOrDraft(true)}
                  className="px-4 py-2.5 rounded-full border border-light-outline text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePublishOrDraft(false)}
                  className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{editItem ? 'Save Changes' : 'Publish Listing'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
