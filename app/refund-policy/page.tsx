import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  Mail,
  RefreshCcw,
  ShieldAlert,
} from 'lucide-react';
import { PublicHeader } from '@/components/PublicHeader';

export const metadata: Metadata = {
  title: 'Refund & Fee Policy — OUTS11',
  description:
    'OUTS11 sandbox-only payment notice, proposed 5% fee structure, cancellation rules, and dispute support.',
};

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      <PublicHeader currentRoute="refund-policy" />

      <main className="flex-1 px-4 md:px-6 py-8 md:py-12">
        <div className="max-w-[960px] mx-auto flex flex-col gap-6 md:gap-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand-purple-deep hover:underline"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/terms"
                className="inline-flex items-center px-3.5 py-2 rounded-full bg-light-surface-container border border-light-outline text-xs font-bold hover:border-brand-purple transition-colors"
              >
                Terms &amp; Conditions
              </Link>
              <Link
                href="/contact#support"
                className="inline-flex items-center px-3.5 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold hover:bg-brand-purple hover:text-on-brand-purple transition-colors"
              >
                Support Desk →
              </Link>
            </div>
          </div>

          <section className="rounded-3xl bg-brand-purple-deep text-on-brand-purple-deep p-6 sm:p-8 md:p-10 border-2 border-light-outline flex flex-col gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold uppercase tracking-wider w-fit">
              <RefreshCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fees &amp; Cancellations</span>
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight">
              Refund &amp; Fee Policy
            </h1>
            <p className="text-sm sm:text-base font-medium text-brand-lavender max-w-2xl">
              Clear rules for platform fees, task cancellations, and dispute handling during
              sandbox development and proposed marketplace pricing.
            </p>
          </section>

          <section className="rounded-3xl bg-brand-orange/15 border-2 border-brand-orange p-6 sm:p-7 flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-brand-purple-deep shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1.5">
              <h2 className="font-headline text-lg sm:text-xl font-bold">
                Live Payments Currently Disabled (Sandbox Mode Only)
              </h2>
              <p className="text-sm text-light-on-surface leading-relaxed">
                OUTS11 is in early development. Real payment processing is{' '}
                <strong>disabled</strong>, sandbox test checkouts never charge real money or
                settle real payouts, and no personal UPI accounts are used to hold user funds.
              </p>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5">
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <Coins className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  1. Proposed Platform Fee Structure
                </h2>
              </div>
              <p className="text-sm text-light-on-surface-variant leading-relaxed">
                Paid marketplace listings across Tasks, Learn, and paid Partner gigs display a
                proposed <strong>5% customer fee and 5% performer fee</strong> upfront before
                confirmation:
              </p>
              <div className="rounded-2xl bg-brand-midnight text-on-brand-midnight p-5 flex flex-col gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-brand-orange">
                  Worked Example • ₹1,000 Task
                </span>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Base Task Amount</span>
                  <span className="font-mono font-bold tabular-nums">₹1,000</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Proposed Customer Fee (5%)</span>
                  <span className="font-mono font-bold tabular-nums">₹50 (Buyer Total: ₹1,050)</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Proposed Performer Fee (5%)</span>
                  <span className="font-mono font-bold tabular-nums text-brand-orange">
                    ₹50 (Performer Net: ₹950)
                  </span>
                </div>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Free campus Partner meetups carry a <strong>₹0 fee</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    OUTS11 Ads start at proposed <strong>₹100/day</strong> (+ applicable taxes
                    once live) and only activate after moderation approval.
                  </span>
                </li>
              </ul>
            </section>

            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <RefreshCcw className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  2. Cancellations &amp; Refunds
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Cancelling a task before selecting a performer triggers a full cancellation /
                    sandbox refund with a <strong>₹0 cancellation fee</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    After work begins, buyers and performers can request revisions or open a
                    dispute with attached evidence inside the task workspace.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Paid drafts prepared via Ask OUTS11 AI remain private in{' '}
                    <code className="font-mono text-xs">awaiting_payment</code> status with{' '}
                    <strong>₹0 charged</strong> unless you complete verified checkout—and unpaid
                    drafts can be deleted anytime before payment.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Rejected or unapproved ad campaigns do not go live.
                  </span>
                </li>
              </ul>
            </section>

            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  3. Refund &amp; Dispute Support
                </h2>
              </div>
              <p className="text-sm text-light-on-surface-variant leading-relaxed">
                For questions about cancellations, disputes, or test-mode transactions, reach our
                team (<strong>Sandesh Shinganakar</strong> and <strong>Tejas Nikenaware</strong>)
                on our{' '}
                <Link href="/contact#support" className="font-bold text-brand-purple hover:underline">
                  Support Desk (/contact#support)
                </Link>{' '}
                page or at{' '}
                <a
                  href="mailto:sandesh.shingakar@nmiet.edu.in"
                  className="inline-flex items-center gap-1 font-bold text-brand-purple hover:underline break-all"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>sandesh.shingakar@nmiet.edu.in</span>
                </a>
                .
              </p>
            </section>
          </div>
        </div>
      </main>

      <footer className="bg-brand-midnight text-on-brand-midnight px-6 py-8 text-xs">
        <div className="max-w-[960px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span className="font-bold">OUTS11 • CyphrWeb</span>
          <div className="flex flex-wrap items-center gap-5 text-brand-lavender">
            <Link href="/" className="hover:text-brand-orange transition-colors">
              Home
            </Link>
            <Link href="/terms" className="hover:text-brand-orange transition-colors">
              Terms &amp; Conditions
            </Link>
            <Link href="/privacy" className="hover:text-brand-orange transition-colors">
              Privacy Policy
            </Link>
            <Link href="/refund-policy" className="font-bold text-on-brand-midnight">
              Refund Policy
            </Link>
            <Link href="/contact#support" className="hover:text-brand-orange transition-colors">
              Support Desk
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
