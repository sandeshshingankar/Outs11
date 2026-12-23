'use client';

import React from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  ExternalLink,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

interface TrustModalProps {
  open: boolean;
  onClose: () => void;
  isSignedIn: boolean;
  isStudentVerified: boolean;
  verificationStatus?: string;
  onOpenVerify: () => void;
}

export function TrustModal({
  open,
  onClose,
  isSignedIn,
  isStudentVerified,
  verificationStatus = 'unverified',
  onOpenVerify,
}: TrustModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trust-modal-title"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-2xl w-full my-auto max-h-[92vh] overflow-y-auto flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] grid place-items-center shrink-0">
              <ShieldCheck className="w-6 h-6" aria-hidden="true" />
            </span>
            <div>
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#6025E8]">
                OUTS11 Trust &amp; Safety
              </span>
              <h2 id="trust-modal-title" className="font-display text-2xl font-extrabold text-[#191522]">
                Campus Safeguards
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Trust modal"
            className="min-w-[44px] min-h-[44px] rounded-full bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#EDE2FF] grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#D6F64A] border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <BadgeCheck className="w-5 h-5 text-[#191522] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-extrabold text-[#191522]">
                Student ID Verification:{' '}
                <span className="px-2 py-0.5 rounded-full bg-white border border-[#191522] text-[11px] uppercase ml-1">
                  {verificationStatus}
                </span>
              </p>
              <p className="text-xs font-medium text-[#191522]/85 mt-1">
                Email verification lets you save drafts and try Test Mode. College ID is reviewed separately. Real payments and payouts are disabled for everyone.
              </p>
            </div>
          </div>
          {isSignedIn && !isStudentVerified && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVerify();
              }}
              className="min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold hover:bg-[#4F1CC4] cursor-pointer shrink-0"
            >
              Verify Student ID →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[#DCF4FF] border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-[#191522] text-xs font-extrabold uppercase">
              <Lock className="w-4 h-4 text-[#0284C7]" aria-hidden="true" />
              <span>Payments Temporarily Unavailable</span>
            </div>
            <p className="text-xs text-[#191522]/85 leading-relaxed">
              Live and test payments are currently disabled. Fee rules remain 5% buyer + 5% performer, and zero personal UPI accounts hold funds.
            </p>
          </div>

          <div className="rounded-2xl bg-[#FFE0EF] border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-[#191522] text-xs font-extrabold uppercase">
              <Sparkles className="w-4 h-4 text-[#BE185D]" aria-hidden="true" />
              <span>18+ &amp; Academic Integrity</span>
            </div>
            <p className="text-xs text-[#191522]/85 leading-relaxed">
              Strictly 18+ college peers. Exam proxies, live quiz cheating, and graded assignment ghostwriting are blocked.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] p-4 flex flex-col gap-2.5 text-xs">
          <p className="font-extrabold text-[#6025E8] uppercase tracking-wider">
            Grievance Officer &amp; Support Desk
          </p>
          <p className="text-[#191522]/85">
            Grievance Officer: <strong className="text-[#191522]">Sandesh Shinganakar</strong>
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="mailto:sandesh.shingakar@nmiet.edu.in"
              className="inline-flex items-center gap-1.5 font-extrabold text-[#6025E8] hover:underline break-all"
            >
              <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>sandesh.shingakar@nmiet.edu.in</span>
            </a>
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[#191522]">
              <Phone className="w-3.5 h-3.5 text-[#6025E8] shrink-0" aria-hidden="true" />
              <span>+91 86689 16936</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/contact#support"
              onClick={onClose}
              className="inline-flex items-center gap-1 font-extrabold text-[#6025E8] hover:underline"
            >
              <span>Open Support Desk</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link href="/terms" onClick={onClose} className="text-[#191522]/75 hover:text-[#191522] font-semibold underline">
              Terms
            </Link>
            <Link href="/privacy" onClick={onClose} className="text-[#191522]/75 hover:text-[#191522] font-semibold underline">
              Privacy
            </Link>
            <Link href="/refund-policy" onClick={onClose} className="text-[#191522]/75 hover:text-[#191522] font-semibold underline">
              Refund Policy
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
