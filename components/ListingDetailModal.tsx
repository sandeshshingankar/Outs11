'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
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
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { MediaUploader } from '@/components/MediaUploader';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
} from '@/lib/commission';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';
import {
  ApplicationRecord,
  OpportunityItem,
  TransactionRecord,
} from '@/lib/marketplace-data';
import { TransactionState } from '@/lib/transactions';

interface ListingDetailModalProps {
  item: OpportunityItem | null;
  onClose: () => void;
  onEditListing: (item: OpportunityItem) => void;
  onListingUpdated: () => void;
  onTransactionCreated: (tx: TransactionRecord) => void;
  onToast: (msg: string) => void;
}

export function ListingDetailModal({
  item,
  onClose,
  onEditListing,
  onListingUpdated,
  onTransactionCreated,
  onToast,
}: ListingDetailModalProps) {
  const { user, firstName, profile, signInGoogle } = useFirebase();

  const [menuOpen, setMenuOpen] = useState(false);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [myApplication, setMyApplication] = useState<ApplicationRecord | null>(null);
  const [showApplicantsPanel, setShowApplicantsPanel] = useState(false);

  const [proposal, setProposal] = useState('');
  const [estimatedDays, setEstimatedDays] = useState(3);
  const [proposedInr, setProposedInr] = useState('');
  const [appAttachments, setAppAttachments] = useState<UploadedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<
    'Copyright' | 'Academic Cheating' | 'Prohibited Item' | 'Spam' | 'Misleading'
  >('Misleading');
  const [reportDetails, setReportDetails] = useState('');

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
      setProposedInr(String(Math.round((item.baseAmountPaise || 0) / 100)));

      if (!user || item.isSample) {
        setApplications([]);
        setMyApplication(null);
      }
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

  if (!item) return null;

  const basePaise =
    item.cat === 'Partner' && item.baseAmountPaise === 0
      ? 0
      : inrToPaise(Number(proposedInr || item.baseAmountPaise / 100));
  const quote = calculateCommissionQuote({ module: item.cat, baseAmountPaise: basePaise });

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
      setErrorMsg('Your account is currently suspended from applying.');
      return;
    }
    if (item.isSample) {
      setErrorMsg(
        'This is a sample preview listing. Create or select a live campus listing to submit a real application.'
      );
      return;
    }
    if (isOwner) {
      setErrorMsg('You cannot apply to your own listing.');
      return;
    }
    if (item.isPaused || item.status !== 'open') {
      setErrorMsg('Applications are currently paused or closed for this listing.');
      return;
    }
    if (myApplication) {
      setErrorMsg('You already have an active application for this listing.');
      return;
    }
    if (proposal.trim().length < 5) {
      setErrorMsg('Please write a short proposal (at least 5 characters).');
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
        estimatedDays: Math.max(1, Math.min(180, Number(estimatedDays) || 1)),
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
      onToast('Application submitted ✓');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'applications');
      setErrorMsg('Could not submit application.');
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
        const isOfferListing = item.listingMode === 'offer';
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
        const initialState: TransactionState = isFreePartner
          ? 'In Progress'
          : 'Awaiting Payment';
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
          paymentGateway: 'none' as const,
          paymentStatus: isFreePartner ? ('not_required' as const) : ('unpaid' as const),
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
              note: isFreePartner
                ? 'Free partner meetup started'
                : 'Awaiting Razorpay checkout before work starts',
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
        onToast('Performer selected! Transaction moved to Awaiting Payment ✓');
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
    if (!isOwner || cancelReason.trim().length < 3) return;
    await updateDoc(doc(db, 'listings', item.id), {
      status: 'cancelled',
      isPublic: false,
      updatedAt: serverTimestamp(),
    });
    onListingUpdated();
    onToast('Listing cancelled (₹0 cancellation fee).');
    setCancelModalOpen(false);
    onClose();
  };

  const handleDeleteDraft = async () => {
    if (!isOwner) return;
    await deleteDoc(doc(db, 'listings', item.id));
    onListingUpdated();
    onToast('Draft deleted.');
    onClose();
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
    onToast('Report submitted to OUTS11 moderation.');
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
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-brand-purple">
              <span>{item.badgeLabel}</span>
              <span>·</span>
              <span>{item.subTag}</span>
              {item.isPaused && (
                <span className="text-warning">· Applications Paused</span>
              )}
            </div>
            <h3 className="font-headline text-[22px] font-bold mt-1">{item.title}</h3>
            <p className="text-xs font-medium text-light-on-surface-variant">
              Posted by {item.ownerName || 'Student'} · {item.avail}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0 relative">
            {isOwner && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Manage listing menu"
                  className="p-2 rounded-full hover:bg-light-surface cursor-pointer"
                >
                  <MoreVertical className="w-5 h-5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 mt-1 w-48 rounded-2xl bg-light-surface-container border border-light-outline shadow-xl p-1.5 z-20 flex flex-col gap-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onClose();
                        onEditListing(item);
                      }}
                      className="px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit Listing</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowApplicantsPanel(true);
                      }}
                      className="px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>View Applicants ({applications.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTogglePause()}
                      className="px-3 py-2 rounded-xl hover:bg-light-surface text-left flex items-center gap-2 cursor-pointer"
                    >
                      {item.isPaused ? (
                        <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{item.isPaused ? 'Resume Applications' : 'Pause Applications'}</span>
                    </button>
                    {item.status === 'draft' ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft()}
                        className="px-3 py-2 rounded-xl hover:bg-error-soft text-error text-left flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete Draft</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setCancelModalOpen(true);
                        }}
                        className="px-3 py-2 rounded-xl hover:bg-error-soft text-error text-left flex items-center gap-2 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cancel Listing (₹0 fee)</span>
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
                aria-label="Report listing"
                className="p-2 rounded-full hover:bg-light-surface text-light-on-surface-variant hover:text-error cursor-pointer"
              >
                <Flag className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="p-2 rounded-full hover:bg-light-surface cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="text-sm text-light-on-surface">{item.description}</p>

        {item.deliverables && (
          <p className="text-xs font-bold text-light-on-surface-variant">
            Deliverables: {item.deliverables}
          </p>
        )}

        {item.attachments && item.attachments.length > 0 && (
          <AttachmentGallery attachments={item.attachments} contextId={item.id} />
        )}

        {/* Transparent Commission Breakdown */}
        <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-1.5 text-sm">
          <div className="flex justify-between">
            <span>Listed Base Price</span>
            <span className="font-mono tabular-nums font-bold">{item.price}</span>
          </div>
          <div className="flex justify-between text-xs text-light-on-surface-variant">
            <span>Customer Fee (5%)</span>
            <span className="font-mono tabular-nums">
              +{formatInrFromPaise(item.customerFeePaise)}
            </span>
          </div>
          <div className="flex justify-between text-xs font-bold">
            <span>Customer Total</span>
            <span className="font-mono tabular-nums">
              {item.baseAmountPaise === 0
                ? 'Free (₹0)'
                : formatInrFromPaise(item.customerTotalPaise)}
            </span>
          </div>
          <div className="flex justify-between text-xs text-light-on-surface-variant pt-1 border-t border-light-outline-variant">
            <span>Provider Fee (5%)</span>
            <span className="font-mono tabular-nums">
              -{formatInrFromPaise(item.providerFeePaise)}
            </span>
          </div>
          <div className="flex justify-between text-base font-bold text-brand-purple">
            <span>Provider Net Payout</span>
            <span className="font-mono tabular-nums">{item.net}</span>
          </div>
        </div>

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
              <option value="Misleading">Misleading / Fake Condition</option>
              <option value="Copyright">Copyright Infringement</option>
              <option value="Academic Cheating">Academic Cheating / Exam Proxy</option>
              <option value="Prohibited Item">Prohibited / Illegal Item</option>
              <option value="Spam">Spam</option>
            </select>
            <textarea
              rows={2}
              required
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain why you are reporting this..."
              className="rounded-lg border border-light-outline bg-light-surface p-2 text-xs"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-full bg-error text-on-error text-xs font-bold w-fit cursor-pointer"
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

        {/* Owner Applicant Comparison View */}
        {isOwner && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">
                Applicants ({applications.length})
              </span>
              <button
                type="button"
                onClick={() => setShowApplicantsPanel((v) => !v)}
                className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
              >
                {showApplicantsPanel ? 'Hide Applicants' : 'Compare Applicants'}
              </button>
            </div>
            {(showApplicantsPanel || applications.length > 0) && (
              <div className="flex flex-col gap-2.5">
                {applications.length === 0 ? (
                  <p className="text-xs text-light-on-surface-variant">
                    No applications received yet.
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
                          <span className="text-xs text-light-on-surface-variant ml-2">
                            {app.estimatedDays} day{app.estimatedDays === 1 ? '' : 's'} · Bid{' '}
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
                            className="px-4 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                          >
                            Select Performer
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecision(app, 'rejected')}
                            className="px-4 py-1.5 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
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

        {/* Applicant Action View */}
        {!isOwner && (
          <div className="pt-2 border-t border-light-outline-variant flex flex-col gap-3">
            {myApplication ? (
              <div className="p-4 rounded-2xl bg-success-soft/60 border border-success/40 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-on-success-soft flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Application Submitted ({myApplication.status})</span>
                  </span>
                  {myApplication.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleWithdraw()}
                      className="px-3 py-1 rounded-full bg-light-surface border border-light-outline text-xs font-bold text-error cursor-pointer"
                    >
                      Withdraw Application
                    </button>
                  )}
                </div>
                <p className="text-xs text-light-on-surface">{myApplication.proposal}</p>
              </div>
            ) : !user ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-light-on-surface-variant">
                  Sign in with Google to apply, book, or message.
                </span>
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                >
                  Sign in to Continue
                </button>
              </div>
            ) : (
              <form onSubmit={handleApply} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>Your Proposal / Message</span>
                  <textarea
                    rows={2}
                    required
                    value={proposal}
                    onChange={(e) => setProposal(e.target.value)}
                    placeholder="Share relevant experience, proposed schedule, or campus handover spot..."
                    className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>Estimated Delivery (days)</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={estimatedDays}
                      onChange={(e) => setEstimatedDays(Math.max(1, Number(e.target.value) || 1))}
                      className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>
                      Bid Amount (₹) · Est. Net {formatInrFromPaise(quote.providerPayoutPaise)}
                    </span>
                    <input
                      type="number"
                      min={0}
                      disabled={item.cat === 'Partner' && item.baseAmountPaise === 0}
                      value={proposedInr}
                      onChange={(e) => setProposedInr(e.target.value)}
                      className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold disabled:opacity-50"
                    />
                  </label>
                </div>

                <MediaUploader
                  module={item.cat.toLowerCase() as 'tasks' | 'learn' | 'rent' | 'partner'}
                  attachments={appAttachments}
                  onChange={setAppAttachments}
                  allowedKinds={['image', 'video', 'document', 'archive']}
                  maxFiles={4}
                  compact
                  label="Portfolio / Proof Attachments (Optional)"
                />

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-xs font-bold text-light-on-surface-variant">
                    Withdraw anytime before selection (₹0 fee)
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs hover:bg-brand-purple-deep transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>{item.cta}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {cancelModalOpen && (
          <div className="p-4 rounded-2xl bg-error-soft/40 border border-error/40 flex flex-col gap-2">
            <span className="text-xs font-bold text-error">Cancel Listing (₹0 Fee)</span>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation (required)..."
              className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleCancelListing()}
                className="px-4 py-1.5 rounded-full bg-error text-on-error text-xs font-bold cursor-pointer"
              >
                Confirm Cancel
              </button>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="px-4 py-1.5 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
              >
                Keep Open
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
