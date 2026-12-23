import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { PublicHeader } from '@/components/PublicHeader';

export const metadata: Metadata = {
  title: 'Privacy Policy — OUTS11',
  description:
    'How OUTS11 collects, protects, and manages minimal student account, media, and support ticket data.',
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      <PublicHeader currentRoute="privacy" />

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

          <section className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-6 sm:p-8 md:p-10 border-2 border-light-outline flex flex-col gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold uppercase tracking-wider w-fit">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Minimal Data Practices</span>
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight">
              Privacy Policy
            </h1>
            <p className="text-sm sm:text-base font-medium text-dark-on-surface-variant max-w-2xl">
              Clear data practices for 18+ college students using OUTS11 across campus tasks, peer
              learning, meetups, and support requests.
            </p>
          </section>

          <div className="grid grid-cols-1 gap-5">
            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <Database className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  1. Information We Collect
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Account &amp; Profile Details:</strong> Your name, email address,
                    18+ eligibility confirmation, selected campus goals, and optional bio or skills.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Student Verification Records:</strong> College name, college email,
                    and student ID upload submitted separately when requesting verified status.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Workspace Activity:</strong> Listings, applications, messages,
                    reports, disputes, and sandbox-mode test transaction records created by you.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Support &amp; Callback Tickets:</strong> Verified account ID, generated
                    ticket ID (<code className="font-mono text-xs">OUT-...</code>), support
                    message, creation and update timestamps, staff reply, and—only if you request a
                    callback with explicit consent—your Indian mobile number and preferred IST time
                    slot (subject to availability). Never submit passwords, OTPs, PAN, identity
                    documents, or bank details in support tickets.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Ask OUTS11 AI Chats &amp; In-App Notifications:</strong> For signed-in
                    users, Ask OUTS11 conversation messages are saved privately in your{' '}
                    <code className="font-mono text-xs">users/{'{uid}'}/aiChats</code> workspace
                    history so you can resume or clear threads anytime, and in-app activity
                    notifications are scoped strictly to the relevant participant IDs. Optional AI
                    chat attachments (PNG/JPEG/WebP/PDF/TXT) are processed only for campus listing
                    or help context and must never contain OTPs, passwords, PAN, Aadhaar, or card
                    numbers.
                  </span>
                </li>
              </ul>
            </section>

            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  2. How We Use Your Data
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    To authenticate your account via Google Sign-In or verified email/password and
                    remember your campus preferences.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    To review student ID eligibility, moderate ads/listings, investigate abuse
                    reports, and resolve transaction disputes.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    OUTS11 does <strong>not</strong> sell student personal data to third-party data
                    brokers or external advertisers.
                  </span>
                </li>
              </ul>
            </section>

            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <EyeOff className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  3. Media Privacy &amp; Access Controls
                </h2>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-light-on-surface-variant">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Public listing and ad photos automatically strip EXIF location metadata before
                    display.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Student ID files, 1:1 chat attachments, deliverables, and dispute evidence are
                    stored privately and accessible only to authorized participants and reviewers.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Firestore profiles are not created until your email address is verified.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Support Ticket Access &amp; Callback Number Clearing:</strong> Support
                    tickets are accessible only to the submitting requester (via their verified
                    account ID) and authorised support staff. If you consent to a callback, your
                    phone number and preferred time slot are used solely for that callback and both
                    the phone number and time slot fields are cleared when the ticket is marked{' '}
                    <strong>Resolved</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>AI Chat History &amp; Notification Isolation:</strong> Your Ask OUTS11
                    chat threads under <code className="font-mono text-xs">aiChats</code> are
                    readable, editable, and deletable solely by your authenticated UID, while in-app
                    notifications are validated relationally so users cannot push unsolicited
                    alerts across unrelated accounts.
                  </span>
                </li>
              </ul>
            </section>

            <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <h2 className="font-headline text-xl font-bold">
                  4. Your Choices, Deletion &amp; Grievance Contact (DPDP Act 2023 Aligned)
                </h2>
              </div>
              <p className="text-sm text-light-on-surface-variant leading-relaxed">
                In line with India&apos;s Digital Personal Data Protection (DPDP) Act 2023
                principles of purpose limitation and minimal collection, you can update your profile
                details anytime in your dashboard, clear your Ask OUTS11 chat history directly, or
                request access, corrections, consent withdrawal, or deletion of your account and
                support data via college email at{' '}
                <a
                  href="mailto:sandesh.shingakar@nmiet.edu.in"
                  className="inline-flex items-center gap-1 font-bold text-brand-purple hover:underline break-all"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>sandesh.shingakar@nmiet.edu.in</span>
                </a>{' '}
                (Grievance Officer: <strong>Sandesh Shinganakar</strong>; team:{' '}
                <strong>Sandesh Shinganakar</strong> and <strong>Tejas Nikenaware</strong>), or by
                submitting a request through our{' '}
                <Link href="/contact#support" className="font-bold text-brand-purple hover:underline">
                  Support Desk (/contact#support)
                </Link>
                .
              </p>
              <p className="text-xs text-light-on-surface-variant leading-relaxed">
                Operational response targets are 24 hours for acknowledgment and 7 days for
                resolution; urgent safety or legal matters should be reported immediately and may
                carry shorter legal deadlines.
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
            <Link href="/privacy" className="font-bold text-on-brand-midnight">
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
