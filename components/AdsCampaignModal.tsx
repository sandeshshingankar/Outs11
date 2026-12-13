'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Megaphone,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  validateMarketplaceCompliance,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';

export interface AdCampaignRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  businessName: string;
  title: string;
  offerText: string;
  destinationUrl: string;
  dailyBudgetInr: number;
  days: number;
  baseAmountPaise: number;
  gstPaise: number;
  totalPaise: number;
  aspectRatio: '1:1' | '16:9' | '9:16';
  logoAttachment: UploadedAttachment[];
  mediaAttachments: UploadedAttachment[];
  paymentMode?: 'none' | 'dev_mock' | 'razorpay_test' | 'razorpay_live';
  paymentStatus?: 'unpaid' | 'dev_mock_paid' | 'verified' | 'refunded';
  moderationStatus: 'pending' | 'approved' | 'rejected';
  moderationNote?: string;
  status: 'pending_review' | 'active' | 'paused' | 'rejected' | 'completed';
}

interface AdsCampaignModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitted: (campaign: AdCampaignRecord) => void;
}

export function AdsCampaignModal({ open, onClose, onSubmitted }: AdsCampaignModalProps) {
  const { user, firstName, signInGoogle } = useFirebase();

  const [businessName, setBusinessName] = useState('');
  const [adTitle, setAdTitle] = useState('');
  const [offerText, setOfferText] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('https://');
  const [days, setDays] = useState(5);
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16'>('16:9');
  const [logoAttachment, setLogoAttachment] = useState<UploadedAttachment[]>([]);
  const [mediaAttachments, setMediaAttachments] = useState<UploadedAttachment[]>([]);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const quote = calculateCommissionQuote({ module: 'Ads', days });
  const primaryMedia = mediaAttachments[0];
  const logoMedia = logoAttachment[0];

  const aspectClass =
    aspectRatio === '1:1'
      ? 'aspect-square max-w-[240px]'
      : aspectRatio === '9:16'
        ? 'aspect-[9/16] max-w-[180px]'
        : 'aspect-video w-full';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in with a verified account to submit an advertisement.');
      return;
    }
    if (businessName.trim().length < 2 || adTitle.trim().length < 2 || offerText.trim().length < 4) {
      setErrorMsg('Please enter your business name, ad title, and description.');
      return;
    }
    try {
      const parsed = new URL(destinationUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      setErrorMsg('Please enter a valid destination URL (starting with https:// or http://).');
      return;
    }
    if (mediaAttachments.length === 0) {
      setErrorMsg('Please upload at least one advertisement image or promotional video.');
      return;
    }

    const compliance = validateMarketplaceCompliance(
      `${businessName} ${adTitle} ${offerText} ${destinationUrl}`
    );
    if (!compliance.allowed) {
      setErrorMsg(compliance.reason || 'Advertisement violates OUTS11 ad policy.');
      return;
    }

    setSaving(true);
    try {
      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      const ownerNameClean = (firstName || 'Advertiser').slice(0, 60);
      const cleanLogo = logoAttachment.slice(0, 1);
      const cleanMedia = mediaAttachments.slice(0, 3);

      let serverQuote = quote;
      try {
        const quoteRes = await fetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ module: 'Ads', days }),
        });
        if (quoteRes.ok) {
          const quoteJson = (await quoteRes.json()) as { quote?: typeof quote };
          if (quoteJson.quote) serverQuote = quoteJson.quote;
        }
      } catch {
        // Fallback to deterministic formula
      }

      const payload = {
        ownerId: uid,
        ownerName: ownerNameClean,
        businessName: businessName.trim().slice(0, 80),
        title: adTitle.trim().slice(0, 100),
        offerText: offerText.trim().slice(0, 260),
        destinationUrl: destinationUrl.trim().slice(0, 300),
        dailyBudgetInr: 100,
        days: Math.min(60, Math.max(1, days)),
        baseAmountPaise: serverQuote.baseAmountPaise,
        gstPaise: serverQuote.gstPaise,
        totalPaise: serverQuote.customerTotalPaise,
        aspectRatio,
        logoAttachment: cleanLogo,
        mediaAttachments: cleanMedia,
        paymentMode: 'none' as const,
        paymentStatus: 'unpaid' as const,
        moderationStatus: 'pending' as const,
        status: 'pending_review' as const,
      };

      const ref = await addDoc(collection(db, 'adCampaigns'), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const idToken = await user.getIdToken();
      await markAttachmentsAttached([...cleanLogo, ...cleanMedia], idToken, ref.id);

      onSubmitted({ id: ref.id, ...payload });
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'adCampaigns');
      setErrorMsg('Could not submit ad campaign.');
    } finally {
      setSaving(false);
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
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-4xl w-full my-auto max-h-[94vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold text-brand-orange uppercase">
              OUTS11 Ads · ₹100/day + GST · Moderated
            </span>
            <h3 className="font-headline text-[22px] font-bold flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-brand-orange" aria-hidden="true" />
              <span>Create Campus Advertisement</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ads creator"
            className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {!user && (
          <div className="p-3 rounded-xl bg-brand-lavender text-on-brand-lavender flex items-center justify-between gap-2 text-xs font-bold">
            <span>Sign in to upload ad creatives and submit your campaign for moderation.</span>
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="px-3 py-1.5 rounded-full bg-brand-purple text-on-brand-purple cursor-pointer"
            >
              Sign in
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Form */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Business Name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g., Campus Chai Co."
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Advertisement Title</span>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={adTitle}
                  onChange={(e) => setAdTitle(e.target.value)}
                  placeholder="e.g., 20% Student Filter Coffee Offer"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Description &amp; Offer</span>
              <textarea
                rows={2}
                required
                maxLength={260}
                value={offerText}
                onChange={(e) => setOfferText(e.target.value)}
                placeholder="Show your valid college ID at our Main Gate cafe..."
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 flex flex-col gap-1 text-xs font-bold">
                <span>Destination Website Link</span>
                <input
                  type="url"
                  required
                  maxLength={300}
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  placeholder="https://yourbusiness.in"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Duration (days)</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={days}
                  onChange={(e) => setDays(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold">Placement Aspect Ratio:</span>
              {(['1:1', '16:9', '9:16'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setAspectRatio(r)}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                    aspectRatio === r
                      ? 'bg-brand-purple text-on-brand-purple'
                      : 'bg-light-surface border border-light-outline'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <MediaUploader
              module="ads"
              attachments={logoAttachment}
              onChange={setLogoAttachment}
              allowedKinds={['image']}
              maxFiles={1}
              maxImages={1}
              defaultCropRatio="1:1"
              compact
              label="Business Logo (Optional, 1:1)"
            />

            <MediaUploader
              module="ads"
              attachments={mediaAttachments}
              onChange={setMediaAttachments}
              allowedKinds={['image', 'video']}
              maxFiles={3}
              maxImages={3}
              defaultCropRatio={aspectRatio}
              label={`Ad Image, Banner, or Promotional Video (${aspectRatio})`}
              helperText="All uploaded ads undergo safety & copyright moderation before going live."
            />
          </div>

          {/* Right Live Preview & Pricing Breakdown */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-brand-purple">
                Live Ad Preview ({aspectRatio})
              </span>
              <div className="flex items-center gap-1 p-1 rounded-full bg-light-surface border border-light-outline">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'desktop' ? 'bg-brand-midnight text-on-brand-midnight' : ''
                  }`}
                >
                  <Monitor className="w-3 h-3" aria-hidden="true" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'mobile' ? 'bg-brand-midnight text-on-brand-midnight' : ''
                  }`}
                >
                  <Smartphone className="w-3 h-3" aria-hidden="true" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            <div
              className={`rounded-3xl bg-light-surface border-2 border-light-outline p-4 flex flex-col gap-3 mx-auto w-full ${
                previewDevice === 'mobile' ? 'max-w-[300px]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {logoMedia ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoMedia.url}
                      alt={businessName || 'Logo'}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover border border-light-outline shrink-0"
                    />
                  ) : (
                    <span className="w-8 h-8 rounded-full bg-brand-orange text-on-brand-orange font-bold text-xs grid place-items-center shrink-0">
                      {(businessName || 'AD').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span className="text-xs font-bold truncate">
                    {businessName || 'Your Business Name'}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-brand-orange/20 border border-brand-orange font-bold text-[10px] shrink-0">
                  Sponsored
                </span>
              </div>

              {primaryMedia ? (
                <div className={`rounded-2xl overflow-hidden bg-brand-midnight mx-auto ${aspectClass}`}>
                  {primaryMedia.kind === 'video' ? (
                    <video
                      src={primaryMedia.url}
                      controls
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={primaryMedia.url}
                      alt={adTitle || 'Advertisement media'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
              ) : (
                <div
                  className={`rounded-2xl bg-brand-lavender/40 border border-dashed border-light-outline flex items-center justify-center p-4 text-center text-xs font-bold text-light-on-surface-variant mx-auto ${aspectClass}`}
                >
                  Upload {aspectRatio} image or video to preview
                </div>
              )}

              <div className="flex flex-col gap-1">
                <p className="text-sm font-bold">{adTitle || 'Advertisement Title'}</p>
                <p className="text-xs text-light-on-surface-variant">
                  {offerText || 'Your student offer description will appear here.'}
                </p>
                <span className="text-[11px] font-bold text-brand-purple inline-flex items-center gap-1 pt-1 truncate">
                  <span>{destinationUrl || 'https://yourbusiness.in'}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </span>
              </div>
            </div>

            {/* Pricing & Tax Disclosure */}
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-1.5 text-xs">
              <div className="flex justify-between">
                <span>
                  Base Price ({days} day{days === 1 ? '' : 's'} × ₹100/day)
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatInrFromPaise(quote.baseAmountPaise)}
                </span>
              </div>
              <div className="flex justify-between text-light-on-surface-variant">
                <span>Applicable GST (18%)</span>
                <span className="font-mono tabular-nums">
                  +{formatInrFromPaise(quote.gstPaise)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-light-outline-variant text-brand-purple">
                <span>Total Payable After Approval</span>
                <span className="font-mono tabular-nums">
                  {formatInrFromPaise(quote.customerTotalPaise)}
                </span>
              </div>
              <p className="text-[11px] text-light-on-surface-variant pt-1">
                Ads require admin moderation approval before publication. Prohibited, misleading, or
                unlicensed content will be rejected. Payments only trigger after approval (or via
                dev-only mock checkout while Razorpay is disconnected).
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 rounded-full bg-brand-orange text-on-brand-orange font-bold text-sm hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {saving ? 'Submitting for Moderation...' : 'Submit Ad for Moderation Review'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
