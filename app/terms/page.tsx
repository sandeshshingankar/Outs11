import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  FileText,
  Lock,
  MessageSquareWarning,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { PublicHeader } from '@/components/PublicHeader';

export const metadata: Metadata = {
  title: 'Terms & Conditions — OUTS11',
  description:
    'OUTS11 Terms & Conditions covering accounts, 18+ student verification, academic integrity, listings, sandbox-only payments, proposed fees, privacy, and complaints.',
};

export default function TermsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      <PublicHeader currentRoute="terms" />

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
            <Link
              href="/contact#support"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold hover:bg-brand-purple hover:text-on-brand-purple transition-colors"
            >
              <span>Questions? Support Desk →</span>
            </Link>
          </div>

          <section className="rounded-3xl bg-brand-purple-deep text-on-brand-purple-deep p-6 sm:p-8 md:p-10 border-2 border-light-outline flex flex-col gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold uppercase tracking-wider w-fit">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>OUTS11 • Campus Policy</span>
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight">
              Terms &amp; Conditions
            </h1>
            <p className="text-sm sm:text-base font-medium text-brand-lavender max-w-2xl">
              Clear rules for using OUTS11 across campus tasks, peer learning, 
              partner meetups, and campus ads.
            </p>
          </section>

          {/* Sandbox Payment Disclosure Banner */}
          <section className="rounded-3xl bg-brand-orange/15 border-2 border-brand-orange p-6 sm:p-7 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-6 h-6 text-brand-purple-deep shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1.5">
                <h2 className="font-headline text-lg sm:text-xl font-bold text-light-on-surface">
                  Sandbox Test Mode Only — No Real Payments
                </h2>
                <p className="text-sm font-medium text-light-on-surface leading-relaxed">
                  OUTS11 is currently in early student development and operates in{' '}
                  <strong>sandbox / development test mode only</strong>. No real payments, live
                  financial processing, approved payment gateway settlements, or real payouts are
                  active or claimed on this platform right now.
                </p>
                <p className="text-sm font-medium text-light-on-surface leading-relaxed">
                  OUTS11 does <strong>not</strong> use any personal UPI accounts to collect, hold,
                  or route marketplace funds between users.
                </p>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5">
            {/* 1. Accounts & 18+ Eligibility */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  1. Accounts &amp; 18+ Eligibility
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    OUTS11 is strictly for users who are <strong>18 years or older</strong>. By
                    creating an account, you confirm you meet the 18+ age requirement.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    You may sign in using Google Sign-In or email/password after confirming your
                    email address. Keep your account credentials confidential and accurate.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    We may restrict or suspend accounts involved in impersonation, spam, abuse, or
                    repeated policy breaches.
                  </span>
                </li>
              </ul>
            </section>

            {/* 2. Student Verification */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <BadgeCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  2. Student ID Verification
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Google or email sign-in only authenticates your login—it does not verify your
                    college student status.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    College ID verification is submitted and reviewed separately before transacting
                    across paid campus tasks and tutoring sessions.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Student ID uploads remain private to you and authorized platform reviewers and
                    are never shown on public listings.
                  </span>
                </li>
              </ul>
            </section>

            {/* 3. Academic Integrity */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <BookOpen className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  3. Academic Integrity
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Exam proxy work, live quiz or test taking on behalf of another student, graded
                    assignment cheating, and plagiarism-for-hire are strictly prohibited.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    OUTS11 Learn is intended for genuine peer tutoring, concept explanations, code
                    reviews, and study guidance.
                  </span>
                </li>
              </ul>
            </section>

            {/* 4. Listings & Prohibited Activity */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  4. Listings &amp; Campus Conduct
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Post accurate titles, descriptions, deadlines, and rupee pricing across Tasks,
                    Learn, Partner, and Ads.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Money lending, unlawful items, hazardous equipment, harassment, hate speech, and
                    deceptive promotions are prohibited.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Moderators may hide or reject listings or ads that violate community safety or
                    clarity rules.
                  </span>
                </li>
              </ul>
            </section>

            {/* 5. Proposed Fees & Cancellations */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-4">
              <h2 className="font-headline text-xl font-bold">
                5. Proposed Platform Fees &amp; Cancellation Rules
              </h2>
              <p className="text-sm text-light-on-surface-variant leading-relaxed">
                For paid marketplace transactions, OUTS11 proposes a transparent{' '}
                <strong>5% customer fee and 5% performer/provider fee</strong> (tested currently in
                sandbox mode only with no real money movement):
              </p>

              <div className="rounded-2xl bg-brand-midnight text-on-brand-midnight p-5 flex flex-col gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-brand-orange">
                  Example Breakdown • ₹1,000 Task
                </span>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Base Task Amount</span>
                  <span className="font-mono font-bold tabular-nums">₹1,000</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Proposed Customer Fee (5%)</span>
                  <span className="font-mono font-bold tabular-nums">+₹50 → ₹1,050 Buyer Total</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-brand-lavender">Proposed Performer Fee (5%)</span>
                  <span className="font-mono font-bold tabular-nums text-brand-orange">
                    −₹50 → ₹950 Performer Net
                  </span>
                </div>
              </div>

              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Free Partner meetups have <strong>₹0 fee</strong>. Campus Ads are planned at
                    ₹100/day (+ applicable GST when live) after moderation approval.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Normal task cancellations before selecting a performer carry a{' '}
                    <strong>₹0 cancellation fee</strong>.
                  </span>
                </li>
              </ul>
            </section>

            {/* 6. Privacy & Data Practices */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <Lock className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  6. Privacy &amp; Support Data Practices
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    We store only the profile, listing, and verification data required to operate
                    the campus workspace with your 18+ consent.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Public images automatically strip EXIF location metadata; private chat files,
                    ID documents, and dispute uploads remain restricted to authorized participants.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Support tickets record your verified account ID, ticket ID, support message,
                    creation/update timestamps, and staff reply, with access restricted to you (the
                    requester) and authorised support staff. Optional callback requests require your
                    explicit consent for a phone number and preferred IST time slot (subject to
                    availability), and both fields are cleared when marked{' '}
                    <strong>Resolved</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    You may update your profile or request data deletion via college email (
                    <a
                      href="mailto:sandesh.shingakar@nmiet.edu.in"
                      className="font-bold text-brand-purple hover:underline break-all"
                    >
                      sandesh.shingakar@nmiet.edu.in
                    </a>
                    ) or through our{' '}
                    <Link
                      href="/contact#support"
                      className="font-bold text-brand-purple hover:underline"
                    >
                      Support Desk (/contact#support)
                    </Link>
                    .
                  </span>
                </li>
              </ul>
            </section>

            {/* 7. Complaints & Reporting */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <MessageSquareWarning className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  7. Complaints, Reports &amp; Support
                </h2>
              </div>
              <p className="text-sm text-light-on-surface-variant leading-relaxed">
                You can report suspicious listings, chats, or ads directly in the dashboard, raise a
                dispute inside an active workspace, or file a complaint or callback request on our{' '}
                <Link href="/contact#support" className="font-bold text-brand-purple hover:underline">
                  Support Desk (/contact#support)
                </Link>{' '}
                or by writing to Grievance Officer <strong>Sandesh Shinganakar</strong> at{' '}
                <a
                  href="mailto:sandesh.shingakar@nmiet.edu.in"
                  className="font-bold text-brand-purple hover:underline break-all"
                >
                  sandesh.shingakar@nmiet.edu.in
                </a>
                . Stated 24-hour acknowledgment and 7-day resolution timeframes are operational
                targets; urgent matters may carry shorter legal deadlines. Never include sensitive
                documents (passwords, OTPs, PAN, identity documents, or bank details) in support
                tickets or emails.
              </p>
            </section>

            {/* 8. Ask OUTS11 AI Assistant & Payment Safeguards */}
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  8. Ask OUTS11 AI Assistant &amp; No-Bypass Payment Rules
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Platform Scope &amp; Languages:</strong> Ask OUTS11 helps 18+ users
                    search opportunities, estimate transparent 5% + 5% fees, prepare draft listings,
                    manage applications or orders, and navigate OUTS11 across English, Marathi
                    (मराठी), Hindi (हिन्दी), and Roman Marathi.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Strict No-Bypass Payment Rule:</strong> Ask OUTS11 can never publish a
                    paid Task, paid Learn request, or paid Partner request without checkout. Paid
                    drafts created with AI assistance are saved privately as{' '}
                    <code className="font-mono text-xs">awaiting_payment</code> and only become
                    public after verified checkout and server-side confirmation
                    confirm the fee-inclusive total.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>User Confirmation Before Escalation or Deletion:</strong> Ask OUTS11
                    only prepares draft previews, cancellation cards, or Support Desk escalation
                    cards—tickets, deletions, and checkout actions execute only after your explicit
                    confirmation click.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>No Sensitive Credentials:</strong> Never submit OTPs, passwords, PINs,
                    PAN, Aadhaar, or card numbers into Ask OUTS11 chat or file uploads; automated
                    filters block sensitive credential patterns.
                  </span>
                </li>
              </ul>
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
            <Link href="/terms" className="font-bold text-on-brand-midnight">
              Terms &amp; Conditions
            </Link>
            <Link href="/privacy" className="hover:text-brand-orange transition-colors">
              Privacy Policy
            </Link>
            <Link href="/refund-policy" className="hover:text-brand-orange transition-colors">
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
