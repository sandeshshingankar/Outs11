'use client';
import {ActionIcon} from './ActionIcon';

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
import { usePopup } from '@/components/PopupProvider';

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
    | 'razorpay_live'
    | 'payu_test'
    | 'payu_live';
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
  const { alert } = usePopup();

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

  const fail = (msg: string, title = 'Check Ad Details') => {
    setErrorMsg(msg);
    void alert({ title, message: msg, tone: 'error' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user || !user.emailVerified) {
      fail('Please sign in first to submit an ad.', 'Sign In Required');
      return;
    }
    if (adTitle.trim().length < 2 || offerText.trim().length < 4) {
      fail('Please enter an advertisement title and short description.');
      return;
    }

    const cleanUrl = destinationUrl.trim();
    if (cleanUrl) {
      try {
        const parsed = new URL(cleanUrl);
        if (parsed.protocol !== 'https:' || /\s/.test(cleanUrl)) {
          throw new Error('Invalid protocol');
        }
      } catch {
        fail('Destination link must start with https:// and contain no spaces.');
        return;
      }
    }

    if (mediaAttachments.length !== 1) {
      fail('Please add an advertisement image or video.');
      return;
    }

    const compliance = validateMarketplaceCompliance(`${adTitle} ${offerText} ${cleanUrl}`);
    if (!compliance.allowed) {
      fail(compliance.reason || 'This ad is not allowed on OUTS11.', 'Not Allowed');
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
      fail('Could not submit ad. Please try again.', 'Submission Failed');
    } finally {
      setSaving(false);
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
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-5 sm:p-6 max-w-4xl w-full my-auto max-h-[94vh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#FF8500] border border-[#191522] text-[11px] font-extrabold text-[#191522] uppercase tracking-wider mb-1">
              {official ? 'OUTS11 announcement · Free' : 'OUTS11 Ads · ₹100/day'}
            </span>
            <h3 className="font-headline text-[22px] font-extrabold flex items-center gap-2 text-[#191522]">
              <Megaphone className="w-5 h-5 text-[#FF8500]" aria-hidden="true" />
              <span>Create Ad</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white border-2 border-[#191522] hover:bg-[#FF8500] text-[#191522] grid place-items-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {!user && (
          <div className="p-3 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] flex items-center justify-between gap-2 text-xs font-bold">
            <span>Sign in to upload ad media and submit.</span>
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] font-extrabold cursor-pointer"
            ><ActionIcon label={"Sign in"}/>
              Sign in
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Simplified Form */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-extrabold text-[#191522]">
              <span>Advertisement title</span>
              <input
                type="text"
                required
                maxLength={100}
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="e.g., 20% Student Filter Coffee Offer"
                className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/40 focus:border-[#6025E8] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-extrabold text-[#191522]">
              <span>Short description</span>
              <textarea
                rows={2}
                required
                maxLength={260}
                value={offerText}
                onChange={(e) => setOfferText(e.target.value)}
                placeholder="Show your college ID at Main Gate cafe..."
                className="rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/40 focus:border-[#6025E8] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 flex flex-col gap-1 text-xs font-extrabold text-[#191522]">
                <span>Destination link (Optional)</span>
                <input
                  type="url"
                  maxLength={300}
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  placeholder="https://yourlink.in"
                  className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#191522] placeholder:text-[#191522]/40 focus:border-[#6025E8] focus:outline-none"
                />
              </label>

              {!official && (
                <label className="flex flex-col gap-1 text-xs font-extrabold text-[#191522]">
                  <span>Campaign duration (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={days}
                    onChange={(e) => setDays(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                    className="min-h-[44px] rounded-xl border-2 border-[#191522]/30 bg-white px-3.5 py-2 text-sm font-mono font-bold text-[#191522] focus:border-[#6025E8] focus:outline-none"
                  />
                </label>
              )}
            </div>

            <div className="rounded-2xl bg-[#FFE8CC] border-2 border-[#191522] p-4 text-xs text-[#191522]/85 font-medium">
              <strong className="text-[#191522] font-extrabold block mb-0.5">Dashboard header · 4:1 landscape</strong>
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
              <span className="text-xs font-extrabold uppercase text-[#191522]">
                Preview
              </span>
              <div className="flex items-center gap-1 p-1 rounded-full bg-white border-2 border-[#191522]">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'desktop' ? 'bg-[#FF8500] text-[#191522]' : 'text-[#191522]/65'
                  }`}
                >
                  <Monitor className="w-3 h-3" aria-hidden="true" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'mobile' ? 'bg-[#FF8500] text-[#191522]' : 'text-[#191522]/65'
                  }`}
                >
                  <Smartphone className="w-3 h-3" aria-hidden="true" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            <div
              className={`rounded-3xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-4 flex flex-col gap-3 mx-auto w-full ${
                previewDevice === 'mobile' ? 'max-w-[290px]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold truncate text-[#191522]">{adTitle || 'Advertisement Title'}</span>
                <span className="px-2 py-0.5 rounded-md bg-[#FFE8CC] border border-[#191522] text-[#191522] font-extrabold text-[10px] shrink-0">
                  {official ? 'OUTS11 · Official' : 'Ad · Sponsored'}
                </span>
              </div>

              {primaryMedia ? (
                <div className={`rounded-2xl overflow-hidden bg-[#EDE2FF] border-2 border-[#191522] mx-auto ${aspectClass}`}>
                  {primaryMedia.kind === 'video' ? (
                    <video
                      src={primaryMedia.url}
                      autoPlay
                      loop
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
                  className={`rounded-2xl bg-[#FFF9EE] border-2 border-dashed border-[#191522]/40 flex items-center justify-center p-4 text-center text-xs font-bold text-[#191522]/55 mx-auto ${aspectClass}`}
                >
                  {aspectRatio} ad preview
                </div>
              )}

              <div className="flex flex-col gap-1">
                <p className="text-xs font-medium text-[#191522]/75">
                  {offerText || 'Your short description appears here.'}
                </p>
                {destinationUrl.trim() && (
                  <span className="text-[11px] font-bold text-[#6025E8] inline-flex items-center gap-1 pt-0.5 truncate">
                    <span>{destinationUrl.trim()}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </span>
                )}
              </div>
            </div>

            
            {official ? (
              <p className="font-extrabold text-sm text-[#16A34A]">
                Free official header · Visible until removed by an admin.
              </p>
            ) : (
              <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-[#191522]/70 block">
                      Total payable ({days} day{days === 1 ? '' : 's'}, incl. 18% GST)
                    </span>
                    <span className="font-mono text-xl font-extrabold text-[#191522] tabular-nums">
                      {formatInrFromPaise(quote.customerTotalPaise)}
                    </span>
                    <span className="block text-[11px] font-medium text-[#191522]/65 mt-0.5 tabular-nums">
                      Base {formatInrFromPaise(quote.baseAmountPaise)} + GST (18%) {formatInrFromPaise(quote.gstPaise)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPriceDetailsOpen((v) => !v)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#FFE8CC] border-2 border-[#191522] text-xs font-extrabold text-[#191522] inline-flex items-center gap-1 cursor-pointer shrink-0"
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
                  <div className="pt-2 border-t-2 border-[#191522]/15 flex flex-col gap-1 text-xs text-[#191522]/80">
                    <div className="flex justify-between">
                      <span>Ad rate ({days} × ₹100/day)</span>
                      <span className="font-mono font-bold text-[#191522]">
                        {formatInrFromPaise(quote.baseAmountPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST (18%)</span>
                      <span className="font-mono">+{formatInrFromPaise(quote.gstPaise)}</span>
                    </div>
                    <div className="flex justify-between font-extrabold text-[#191522] pt-1 border-t border-[#191522]/15">
                      <span>Total with GST (paid after approval)</span>
                      <span className="font-mono">{formatInrFromPaise(quote.customerTotalPaise)}</span>
                    </div>
                    <p className="text-[11px] pt-1 text-[#191522]/65">
                      Approval alone does not publish your ad. After approval, pay from My Posts. A test payment shows a private preview. Only a verified live payment makes your ad public.
                    </p>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] w-full py-3 rounded-full bg-[#FF8500] text-[#191522] border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-extrabold text-sm hover:-translate-y-0.5 transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {saving
                  ? 'Submitting...'
                  : official
                    ? 'Publish free announcement'
                    : 'Submit for Review'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
