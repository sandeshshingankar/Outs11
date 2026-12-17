import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, LifeBuoy, Mail, ShieldCheck, Users } from 'lucide-react';
import { PublicHeader } from '@/components/PublicHeader';
import SupportDesk from '@/components/SupportDesk';

export const metadata: Metadata = {
  title: 'Contact Us — OUTS11',
  description:
    'Reach the OUTS11 student support team for account help, safety reports, privacy requests, and platform feedback.',
};

const TEAM_MEMBERS = [
  {
    name: 'Sandesh Shinganakar',
    role: 'Grievance Officer • OUTS11 Platform & Support Contact',
  },
  {
    name: 'Tejas Nikenaware',
    role: 'OUTS11 Team • Product & Campus Operations',
  },
];

export default function ContactPage() {
  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      <PublicHeader currentRoute="contact" />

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
              href="/terms"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold hover:bg-brand-purple hover:text-on-brand-purple transition-colors"
            >
              <span>Read Terms &amp; Conditions →</span>
            </Link>
          </div>

          <section className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-6 sm:p-8 md:p-10 border-2 border-light-outline flex flex-col gap-3">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold uppercase tracking-wider w-fit">
              <LifeBuoy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Support &amp; Grievances</span>
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight">
              Contact Us
            </h1>
            <p className="text-sm sm:text-base font-medium text-dark-on-surface-variant max-w-2xl">
              Need help signing in, reporting a listing or chat issue, or sending a privacy request?
              Reach the OUTS11 student team using our official support email below.
            </p>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Primary Support Email */}
            <section className="md:col-span-7 rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-10 h-10 rounded-2xl bg-brand-lavender text-brand-purple-deep grid place-items-center shrink-0">
                    <Mail className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-brand-purple-deep">
                      Public Support Email
                    </span>
                    <h2 className="font-headline text-xl font-bold">
                      Email OUTS11 Support
                    </h2>
                  </div>
                </div>

                <p className="text-sm text-light-on-surface-variant leading-relaxed">
                  For account access, student verification questions, academic integrity reports,
                  privacy requests, or sandbox testing feedback, email us directly:
                </p>

                <a
                  href="mailto:sandesh.shingakar@nmiet.edu.in"
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-brand-lavender/70 border border-light-outline font-bold text-sm sm:text-base text-brand-purple-deep hover:border-brand-purple transition-colors break-all w-fit"
                >
                  <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>sandesh.shingakar@nmiet.edu.in</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-light-outline-variant">
                <a
                  href="mailto:sandesh.shingakar@nmiet.edu.in?subject=OUTS11%20Support%20Request"
                  className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold hover:bg-brand-purple-deep transition-colors inline-flex items-center gap-2"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send Support Email</span>
                </a>
                <Link
                  href="/terms"
                  className="px-4 py-2.5 rounded-full border border-light-outline text-xs font-bold text-light-on-surface hover:border-brand-purple transition-colors"
                >
                  Review Terms &amp; Conditions
                </Link>
              </div>
            </section>

            {/* Team Names */}
            <section className="md:col-span-5 rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-brand-orange/20 text-brand-midnight grid place-items-center shrink-0">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-brand-purple-deep">
                    Student Team
                  </span>
                  <h2 className="font-headline text-xl font-bold">Contact Team</h2>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                {TEAM_MEMBERS.map((member) => (
                  <div
                    key={member.name}
                    className="rounded-2xl bg-light-surface border border-light-outline-variant p-4 flex flex-col gap-0.5"
                  >
                    <span className="font-headline text-base font-bold text-light-on-surface">
                      {member.name}
                    </span>
                    <span className="text-xs font-medium text-light-on-surface-variant">
                      {member.role}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="rounded-3xl bg-light-surface-container border border-light-outline p-6 sm:p-7 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1.5 text-sm text-light-on-surface-variant">
              <h2 className="font-headline text-base font-bold text-light-on-surface">
                Helpful Tips When Reaching Out
              </h2>
              <p>
                Include the email address on your OUTS11 account, what page you were on, and any
                relevant listing or report details. For your safety, never share passwords, OTPs,
                or payment credentials in an email.
              </p>
            </div>
          </section>

          <SupportDesk />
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
            <Link href="/refund-policy" className="hover:text-brand-orange transition-colors">
              Refund Policy
            </Link>
            <Link href="/contact" className="font-bold text-on-brand-midnight">
              Contact Us
            </Link>
            <Link href="/contact#support" className="hover:text-brand-orange transition-colors">
              Complaints &amp; Callbacks
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
