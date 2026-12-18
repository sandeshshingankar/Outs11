'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  aspectRatio: '4:1' | '1:1' | '16:9' | '9:16';
  logoAttachment: UploadedAttachment[];
  official?: boolean;
  mediaAttachments: UploadedAttachment[];
  paymentMode?:
    | 'none'
    | 'dev_mock'
    | 'upi_gateway'
    | 'upi_gateway_sandbox'
    | 'razorpay_test'
    | 'razorpay_live';
  paymentStatus?:
    | 'unpaid'
    | 'order_created'
    | 'under_review'
    | 'expired'
    | 'dev_mock_paid'
    | 'sandbox_paid'
    | 'verified'
    | 'refunded';
  moderationStatus: 'pending' | 'approved' | 'rejected';
  moderationNote?: string;
  status: 'pending_review' | 'approved_unpaid' | 'active' | 'paused' | 'rejected' | 'completed';
}

interface AdsCampaignModalProps {
  official?: boolean;
  open: boolean;
  onClose: () => void;
  onSubmitted: (campaign: AdCampaignRecord) => void;
}

export function AdsCampaignModal({ official=false, open, onClose, onSubmitted }: AdsCampaignModalProps) {
  const { user, firstName, signInGoogle } = useFirebase();

  const [adTitle, setAdTitle] = useState('');
  const [offerText, setOfferText] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [days, setDays] = useState(5);
  const aspectRatio = '4:1' as const;
  const [mediaAttachments, setMediaAttachments] = useState<UploadedAttachment[]>([]);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const quote = calculateCommissionQuote({ module: 'Ads', days });
  const primaryMedia = mediaAttachments[0];
  const derivedPartnerName = (firstName ? `${firstName} Campus Ad` : 'Campus Partner').slice(0, 80);

  const aspectClass = 'aspect-[4/1] w-full';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user || !user.emailVerified) {
      setErrorMsg('Please sign in first to submit an ad.');
      return;
    }
    if (adTitle.trim().length < 2 || offerText.trim().length < 4) {
      setErrorMsg('Please enter an advertisement title and short description.');
      return;
    }

    const cleanUrl = destinationUrl.trim();
    if (cleanUrl) {
      try {
        const parsed = new URL(cleanUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('Invalid protocol');
        }
      } catch {
        setErrorMsg('Destination link must start with https:// or http://');
        return;
      }
    }

    if (mediaAttachments.length !== 1) {
      setErrorMsg('Please add an advertisement image or video.');
      return;
    }

    const compliance = validateMarketplaceCompliance(`${adTitle} ${offerText} ${cleanUrl}`);
    if (!compliance.allowed) {
      setErrorMsg(compliance.reason || 'This ad is not allowed on OUTS11.');
      return;
    }

    setSaving(true);
    try {
      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      const ownerNameClean = (firstName || 'Advertiser').slice(0, 60);
      const cleanMedia = mediaAttachments.slice(0, 1);

      if (official) {
        const data={ownerId:uid,businessName:'OUTS11',title:adTitle.trim().slice(0,100),offerText:offerText.trim().slice(0,260),destinationUrl:cleanUrl.slice(0,300),mediaAttachments:cleanMedia,status:'active' as const};
        const ref=await addDoc(collection(db,'officialAds'),{...data,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
        await markAttachmentsAttached(cleanMedia,await user.getIdToken(),ref.id).catch(()=>{});
        onSubmitted({...data,id:ref.id,official:true,ownerName:ownerNameClean,dailyBudgetInr:0,days:0,baseAmountPaise:0,gstPaise:0,totalPaise:0,aspectRatio,logoAttachment:[],moderationStatus:'approved'});
        onClose();return;
      }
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
        // Fallback matches backend integer math
      }

      const payload = {
        ownerId: uid,
        ownerName: ownerNameClean,
        businessName: derivedPartnerName,
        title: adTitle.trim().slice(0, 100),
        offerText: offerText.trim().slice(0, 260),
        destinationUrl: cleanUrl.slice(0, 300),
        dailyBudgetInr: 100,
        days: Math.min(60, Math.max(1, days)),
        baseAmountPaise: serverQuote.baseAmountPaise,
        gstPaise: serverQuote.gstPaise,
        totalPaise: serverQuote.customerTotalPaise,
        aspectRatio,
        logoAttachment: [] as UploadedAttachment[],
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
      await markAttachmentsAttached(cleanMedia, idToken, ref.id);

      onSubmitted({ id: ref.id, ...payload });
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'adCampaigns');
      setErrorMsg('Could not submit ad. Please try again.');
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
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-5 sm:p-6 max-w-4xl w-full my-auto max-h-[94vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold text-brand-orange uppercase">
              {official?'OUTS11 announcement · Free':'OUTS11 Ads · ₹100/day'}
            </span>
            <h3 className="font-headline text-[22px] font-bold flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-brand-orange" aria-hidden="true" />
              <span>Create Ad</span>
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

        {!user && (
          <div className="p-3 rounded-xl bg-brand-lavender text-on-brand-lavender flex items-center justify-between gap-2 text-xs font-bold">
            <span>Sign in to upload ad media and submit.</span>
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="min-h-[44px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple cursor-pointer"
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
          {/* Simplified Form */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Advertisement title</span>
              <input
                type="text"
                required
                maxLength={100}
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="e.g., 20% Student Filter Coffee Offer"
                className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold">
              <span>Short description</span>
              <textarea
                rows={2}
                required
                maxLength={260}
                value={offerText}
                onChange={(e) => setOfferText(e.target.value)}
                placeholder="Show your college ID at Main Gate cafe..."
                className="rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 flex flex-col gap-1 text-xs font-bold">
                <span>Destination link (Optional)</span>
                <input
                  type="url"
                  maxLength={300}
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  placeholder="https://yourlink.in"
                  className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>

              {!official && <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Campaign duration (days)</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={days}
                  onChange={(e) => setDays(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                  className="min-h-[44px] rounded-xl border border-light-outline bg-light-surface px-3.5 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none"
                />
              </label>}
            </div>

            <div className="rounded-2xl bg-brand-lavender/40 p-4 text-sm">
              <strong>Dashboard header · 4:1 landscape</strong>
              <p>Upload one wide image or video, such as 1600 × 400 px. Videos play muted. Keep your message visible without sound.</p>
            </div>

            <MediaUploader
              module="ads"
              attachments={mediaAttachments}
              onChange={setMediaAttachments}
              allowedKinds={['image', 'video']}
              maxFiles={1}
              maxImages={1}
              enableCrop={false}
              label="Upload header artwork"
              helperText="4:1 only · Image up to 5 MB or video up to 25 MB."
            />
          </div>

          {/* Live Preview + Clean Price Summary */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-brand-purple">
                Preview
              </span>
              <div className="flex items-center gap-1 p-1 rounded-full bg-light-surface border border-light-outline">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'desktop' ? 'bg-brand-midnight text-on-brand-midnight' : ''
                  }`}
                >
                  <Monitor className="w-3 h-3" aria-hidden="true" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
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
                previewDevice === 'mobile' ? 'max-w-[290px]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold truncate">{adTitle || 'Advertisement Title'}</span>
                <span className="px-2 py-0.5 rounded bg-brand-orange/20 border border-brand-orange font-bold text-[10px] shrink-0">
                  {official?'OUTS11 · Official':'Ad · Sponsored'}
                </span>
              </div>

              {primaryMedia ? (
                <div className={`rounded-2xl overflow-hidden bg-brand-midnight mx-auto ${aspectClass}`}>
                  {primaryMedia.kind === 'video' ? (
                    <video
                      src={primaryMedia.url}
                      autoPlay loop
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={primaryMedia.url}
                      alt={adTitle || 'Ad creative'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
              ) : (
                <div
                  className={`rounded-2xl bg-brand-lavender/40 border border-dashed border-light-outline flex items-center justify-center p-4 text-center text-xs font-bold text-light-on-surface-variant mx-auto ${aspectClass}`}
                >
                  {aspectRatio} ad preview
                </div>
              )}

              <div className="flex flex-col gap-1">
                <p className="text-xs text-light-on-surface-variant">
                  {offerText || 'Your short description appears here.'}
                </p>
                {destinationUrl.trim() && (
                  <span className="text-[11px] font-bold text-brand-purple inline-flex items-center gap-1 pt-0.5 truncate">
                    <span>{destinationUrl.trim()}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </span>
                )}
              </div>
            </div>

            {official ? <p className="font-bold text-sm">Free official header · Visible until removed by an admin.</p> : (
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-light-on-surface-variant block">
                    Total ({days} day{days === 1 ? '' : 's'})
                  </span>
                  <span className="font-mono text-xl font-extrabold text-brand-purple tabular-nums">
                    {formatInrFromPaise(quote.baseAmountPaise)}
                  </span>
                </div>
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
              </div>

              {priceDetailsOpen && (
                <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-1 text-xs text-light-on-surface-variant">
                  <div className="flex justify-between">
                    <span>Ad rate ({days} × ₹100/day)</span>
                    <span className="font-mono font-bold text-light-on-surface">
                      {formatInrFromPaise(quote.baseAmountPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>GST (18%)</span>
                    <span className="font-mono">+{formatInrFromPaise(quote.gstPaise)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-brand-purple pt-1 border-t border-light-outline-variant">
                    <span>Total with GST (paid after approval)</span>
                    <span className="font-mono">{formatInrFromPaise(quote.customerTotalPaise)}</span>
                  </div>
                  <p className="text-[11px] pt-1">
                    Approval alone does not publish your ad. After approval, pay from My Posts. A test payment shows a private preview in Discover. Only a verified live payment makes your ad public.
                  </p>
                </div>
              )}
            </div>)}

            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] w-full py-3 rounded-full bg-brand-orange text-on-brand-orange font-bold text-sm hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{saving ? 'Submitting...' : official?'Publish free announcement':'Submit for Review'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
