'use client';

import React, { useState } from 'react';
import { MessageSquarePlus, X, CheckCircle2 } from 'lucide-react';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useFirebase } from '@/components/FirebaseProvider';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';

interface FeedbackWidgetProps {
  openExternal?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideFloatingButton?: boolean;
  onSubmitted?: (message: string) => void;
}

const FEEDBACK_CATEGORIES = [
  'UI/UX problem',
  'Payment problem',
  'Safety concern',
  'Feature request',
] as const;

export function FeedbackWidget({
  openExternal,
  onOpenChange,
  hideFloatingButton = false,
  onSubmitted,
}: FeedbackWidgetProps) {
  const { user } = useFirebase();
  const [internalOpen, setInternalOpen] = useState(false);
  const [category, setCategory] =
    useState<(typeof FEEDBACK_CATEGORIES)[number]>('UI/UX problem');
  const [message, setMessage] = useState('');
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
        try {
          await addDoc(collection(db, 'feedback'), {
            userId: uid,
            category,
            message: trimmed.slice(0, 500),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'feedback');
        }
      } else {
        try {
          const existing = JSON.parse(localStorage.getItem('outs11_feedback') || '[]');
          existing.push({
            category,
            message: trimmed.slice(0, 500),
            createdAt: new Date().toISOString(),
          });
          localStorage.setItem('outs11_feedback', JSON.stringify(existing.slice(-20)));
        } catch {
          // ignore
        }
      }

      setSubmittedNotice(true);
      setMessage('');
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
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          onClick={() => setOpen(false)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border-2 border-light-outline shadow-xl p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="feedback-modal-title" className="font-headline text-[22px] font-bold">
                Share Feedback
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close feedback modal"
                className="p-2 rounded-full hover:bg-light-surface text-light-on-surface-variant cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {submittedNotice ? (
              <div className="p-4 rounded-xl bg-success-soft text-on-success-soft flex items-center gap-2.5 text-sm font-bold">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Feedback recorded. Thank you for helping improve OUTS11!</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-light-on-surface">
                  <span>Topic</span>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as (typeof FEEDBACK_CATEGORIES)[number])
                    }
                    className="rounded-lg border border-light-outline bg-light-surface p-2.5 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  >
                    {FEEDBACK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs font-bold text-light-on-surface">
                  <span>Details</span>
                  <textarea
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Tell us what happened..."
                    maxLength={500}
                    className="rounded-lg border border-light-outline bg-light-surface p-2.5 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                {errorMsg && (
                  <p className="text-xs font-semibold text-error">{errorMsg}</p>
                )}

                <p className="p-2.5 rounded-lg bg-warning-soft text-on-warning-soft text-xs font-bold">
                  Do not include passwords, OTPs, or card numbers.
                </p>

                <button
                  type="submit"
                  disabled={submitting}
                  className="py-3 px-5 rounded-full bg-brand-purple-deep text-on-brand-purple-deep font-bold text-sm hover:bg-brand-purple transition-colors disabled:opacity-60 cursor-pointer"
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
