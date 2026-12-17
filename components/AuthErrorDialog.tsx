'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, LifeBuoy, RefreshCw, X } from 'lucide-react';
import { AuthErrorInfo } from '@/lib/auth-errors';

interface AuthErrorDialogProps {
  error: AuthErrorInfo | null;
  onClose: () => void;
  onTryRedirect?: () => void;
}

export function AuthErrorDialog({ error, onClose, onTryRedirect }: AuthErrorDialogProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!error) return;
    previousFocusRef.current =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [error, onClose]);

  if (!error) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="auth-error-dialog-title"
      aria-describedby="auth-error-dialog-desc"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-light-surface-container text-light-on-surface border-2 border-light-outline shadow-2xl p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-error-soft text-error grid place-items-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-error">
                Action needed
              </span>
              <h2
                id="auth-error-dialog-title"
                className="font-headline text-xl font-bold text-light-on-surface leading-snug"
              >
                {error.title}
              </h2>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close error dialog"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full hover:bg-light-surface text-light-on-surface-variant hover:text-light-on-surface grid place-items-center cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <p
          id="auth-error-dialog-desc"
          className="text-sm font-medium text-light-on-surface leading-relaxed"
        >
          {error.message}
        </p>

        {error.nextSteps.length > 0 && (
          <div className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-brand-purple-deep">
              What to try next
            </span>
            <ul className="flex flex-col gap-1.5 text-xs sm:text-sm font-medium text-light-on-surface-variant list-disc pl-4">
              {error.nextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </div>
        )}

        {error.actionKinds.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {error.actionKinds.includes('try_redirect') && onTryRedirect && (
              <button
                type="button"
                onClick={onTryRedirect}
                className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand-purple-deep transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Try Redirect Sign-In</span>
              </button>
            )}
            {error.actionKinds.includes('reset_password') && (
              <Link
                href="/login?mode=forgot"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1.5 hover:border-brand-purple border border-light-outline transition-colors"
              >
                <span>Reset Password</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
            {error.actionKinds.includes('signup') && (
              <Link
                href="/register"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand-purple-deep transition-colors"
              >
                <span>Sign Up</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
            {error.actionKinds.includes('login') && (
              <Link
                href="/login"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-full bg-light-surface border border-light-outline text-light-on-surface text-xs font-bold inline-flex items-center gap-1.5 hover:border-brand-purple transition-colors"
              >
                <span>Log In</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/contact"
            onClick={onClose}
            className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-bold text-brand-purple-deep hover:underline"
          >
            <LifeBuoy className="w-4 h-4" aria-hidden="true" />
            <span>Contact Us</span>
          </Link>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 py-2 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold hover:bg-brand-purple-deep transition-colors cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
