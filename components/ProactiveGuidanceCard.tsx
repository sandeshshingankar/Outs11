'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, CreditCard, ShieldAlert, Sparkles } from 'lucide-react';

interface ProactiveGuidanceCardProps {
  signedIn: boolean;
  emailVerified: boolean;
  isStudentVerified: boolean;
  unpaidDraftCount: number;
  activeOrderCount: number;
  onAction: (action: 'verify_id' | 'my_posts' | 'orders' | 'create_task' | 'sign_in') => void;
}

export function ProactiveGuidanceCard({
  signedIn,
  emailVerified,
  isStudentVerified,
  unpaidDraftCount,
  activeOrderCount,
  onAction,
}: ProactiveGuidanceCardProps) {
  if (!signedIn) {
    return (
      <div className="rounded-3xl bg-gradient-to-r from-brand-lavender/70 via-light-surface-container to-brand-cream border border-light-outline p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-brand-purple text-white grid place-items-center shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-headline text-sm font-extrabold">Welcome to OUTS11 Campus</h3>
            <p className="text-xs text-light-on-surface-variant font-medium">
              Sign in with a verified student email to post paid tasks, apply to gigs, or chat 1:1.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAction('sign_in')}
          className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand-purple-deep cursor-pointer"
        >
          <span>Sign In</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (unpaidDraftCount > 0) {
    return (
      <div className="rounded-3xl bg-brand-orange/15 border border-brand-orange p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-brand-orange text-brand-midnight grid place-items-center shrink-0">
            <CreditCard className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-headline text-sm font-extrabold">
              You have {unpaidDraftCount} unpaid draft{unpaidDraftCount === 1 ? '' : 's'}
            </h3>
            <p className="text-xs text-light-on-surface-variant font-medium">
              Open My Posts to review saved drafts and complete checkout via PayU once enabled. Unpaid drafts stay private.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAction('my_posts')}
          className="min-h-[40px] px-4 py-2 rounded-full bg-brand-midnight text-white text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
        >
          <span>Review Drafts</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!isStudentVerified || !emailVerified) {
    return (
      <div className="rounded-3xl bg-brand-lavender/60 border border-brand-purple/30 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-brand-purple text-white grid place-items-center shrink-0">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-headline text-sm font-extrabold">Complete your student verification</h3>
            <p className="text-xs text-light-on-surface-variant font-medium">
              Verify your college ID privately inside Profile to unlock full peer marketplace trust.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAction('verify_id')}
          className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand-purple-deep cursor-pointer"
        >
          <span>Verify Student ID</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-light-surface-container border border-light-outline p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-2xl bg-success-soft text-success grid place-items-center shrink-0">
          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
        </span>
        <div>
          <h3 className="font-headline text-sm font-extrabold">
            {activeOrderCount > 0
              ? `${activeOrderCount} active workspace order${activeOrderCount === 1 ? '' : 's'}`
              : 'Ready to collaborate on campus'}
          </h3>
          <p className="text-xs text-light-on-surface-variant font-medium">
            {activeOrderCount > 0
              ? 'Track milestones, deliverables, and payments inside Orders.'
              : 'Post a task, offer tutoring or skills, or apply to an open student gig.'}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onAction(activeOrderCount > 0 ? 'orders' : 'create_task')}
        className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand-purple-deep cursor-pointer"
      >
        <span>{activeOrderCount > 0 ? 'Open Orders' : 'Post a Task'}</span>
        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
