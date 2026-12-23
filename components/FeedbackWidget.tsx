'use client';

import React, { useState } from 'react';
import { CheckCircle2, MessageSquarePlus, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { MediaUploader } from '@/components/MediaUploader';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';

interface FeedbackWidgetProps {
  openExternal?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideFloatingButton?: boolean;
  sourceContext?: string;
  onSubmitted?: (message: string) => void;
}

const FEEDBACK_CATEGORIES = [
  'UI/UX problem',
  'Payment problem',
  'Safety concern',
  'Feature request',
  'Smooth experience',
] as const;

export function FeedbackWidget({
  openExternal,
  onOpenChange,
  hideFloatingButton = false,
  sourceContext = 'dashboard',
  onSubmitted,
}: FeedbackWidgetProps) {
  const { user } = useFirebase();
  const [internalOpen, setInternalOpen] = useState(false);
  const [category, setCategory] =
    useState<(typeof FEEDBACK_CATEGORIES)[number]>('UI/UX problem');
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isOpen = openExternal !== undefined ? openExternal : internalOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setErrorMsg('Please enter at least 3 characters.');
      return;
    }
    setErrorMsg('');
    setSubmitting(true);

    try {
      if (user && user.emailVerified) {
        const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
        const cleanFiles = attachments.slice(0, 4);
        try {
          const ref = await addDoc(collection(db, 'feedback'), {
            userId: uid,
            category,
            message: trimmed.slice(0, 800),
            attachments: cleanFiles,
            sourceContext: sourceContext.slice(0, 120),
            status: 'new',
            createdAt: serverTimestamp(),
          });
          if (cleanFiles.length > 0) {
            const idToken = await user.getIdToken();
            await markAttachmentsAttached(cleanFiles, idToken, ref.id);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'feedback');
        }
      } else {
        try {
          const existing = JSON.parse(localStorage.getItem('outs11_feedback') || '[]');
          existing.push({
            category,
            message: trimmed.slice(0, 800),
            sourceContext,
            createdAt: new Date().toISOString(),
          });
          localStorage.setItem('outs11_feedback', JSON.stringify(existing.slice(-20)));
        } catch {
          // ignore
        }
      }

      setSubmittedNotice(true);
      setMessage('');
      setAttachments([]);
      onSubmitted?.('Feedback recorded. Thank you!');
      setTimeout(() => {
        setSubmittedNotice(false);
        setOpen(false);
      }, 900);
    } catch {
      setErrorMsg('Could not submit feedback right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {!hideFloatingButton && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Share Feedback"
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-brand-midnight text-on-brand-midnight border-2 border-brand-orange font-bold text-xs shadow-lg hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4 text-brand-orange" aria-hidden="true" />
          <span>Feedback</span>
        </button>
      )}

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          onClick={() => setOpen(false)}
        >
          <div
            className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-lg w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="feedback-modal-title" className="font-display text-[22px] font-extrabold text-[#191522]">
                Share Feedback or Bug Report
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close feedback modal"
                className="min-w-[40px] min-h-[40px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {submittedNotice ? (
              <div className="p-4 rounded-xl bg-[#DCFCE7] border-2 border-[#16A34A] text-[#166534] flex items-center gap-2.5 text-sm font-bold">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Feedback recorded. Thank you for helping improve OUTS11!</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>Topic</span>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as (typeof FEEDBACK_CATEGORIES)[number])
                    }
                    className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] p-2.5 text-sm font-medium focus:border-[#6025E8] focus:outline-none"
                  >
                    {FEEDBACK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-bold text-[#191522]">
                  <span>Details</span>
                  <textarea
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Tell us what happened or suggest an improvement..."
                    maxLength={800}
                    className="rounded-xl border-2 border-[#191522]/30 bg-white text-[#191522] placeholder:text-[#191522]/45 p-2.5 text-sm font-medium focus:border-[#6025E8] focus:outline-none"
                  />
                </label>

                {user && user.emailVerified && (
                  <MediaUploader
                    module="feedback"
                    attachments={attachments}
                    onChange={setAttachments}
                    allowedKinds={['image', 'video', 'document']}
                    visibility="private"
                    maxFiles={3}
                    compact
                    label="Attach Screenshots or Screen Recording (Private)"
                  />
                )}

                {errorMsg && <p className="text-xs font-bold text-[#DC2626]">{errorMsg}</p>}

                <p className="p-2.5 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs font-bold">
                  Do not include passwords, OTPs, or card numbers.
                </p>

                <button
                  type="submit"
                  disabled={submitting}
                  className="py-3 px-5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-extrabold text-sm hover:bg-[#4F1CC4] transition-all disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Submitting...' : 'Submit Feedback'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

interface ContextualFeedbackToastProps {
  visible: boolean;
  label?: string;
  onSmooth: () => void;
  onReportProblem: () => void;
  onDismiss: () => void;
}

export function ContextualFeedbackToast({
  visible,
  label = 'Completed! How was your experience?',
  onSmooth,
  onReportProblem,
  onDismiss,
}: ContextualFeedbackToastProps) {
  if (!visible) return null;
  return (
    <div className="fixed top-20 right-5 z-50 w-80 rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[5px_5px_0_#191522] p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-extrabold text-[#191522]">{label}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss feedback prompt"
          className="text-[#191522]/65 hover:text-[#191522] cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSmooth}
          className="px-3 py-1.5 rounded-full bg-[#D6F64A] text-[#191522] border-2 border-[#191522] font-extrabold text-xs cursor-pointer"
        >
          Everything was smooth
        </button>
        <button
          type="button"
          onClick={onReportProblem}
          className="px-3 py-1.5 rounded-full bg-white border-2 border-[#FF8500] text-[#191522] font-extrabold text-xs cursor-pointer hover:bg-[#FFE8CC]"
        >
          I faced a problem
        </button>
      </div>
    </div>
  );
}
