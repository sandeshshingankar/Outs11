'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  ArrowRight,
  Banknote,
  Wrench,
  BookOpen,
  Presentation,
  Users,
  Package,
  X,
  CheckCircle2,
  Menu,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { FeedbackWidget } from '@/components/FeedbackWidget';
import { useFirebase } from '@/components/FirebaseProvider';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
} from '@/lib/commission';
import {
  STITCH_IMAGES,
  GOAL_DETAILS,
  GoalKey,
  POLICY_SUMMARIES,
} from '@/lib/marketplace-data';

type LandingIntentKey = GoalKey | 'rent';

const LANDING_RENT_DETAIL = {
  eyebrow: 'OUTS11 • Rent',
  title: 'Borrow or lend campus gear',
  desc: 'Reserve free loans or enquire about paid calculators, kits, cameras and study gear.',
  cta: 'Explore Rent',
  targetFilter: 'Rent',
} as const;

const ECOSYSTEM_MODULES: {
  id: string;
  badge: string;
  heading: string;
  desc: string;
  cta: string;
  href: string;
  image: string;
  alt: string;
  cardClass: string;
  badgeClass: string;
  descClass: string;
  metaTag?: string;
}[] = [
  {
    id: 'tasks',
    badge: 'OUTS11 Tasks',
    heading: 'Good at something? Get paid for it.',
    desc: 'Pick up student gigs or post a task with clear upfront ₹ pricing.',
    cta: 'Explore Tasks →',
    href: '/dashboard?module=Tasks',
    image: STITCH_IMAGES.videoEditing,
    alt: 'Student editing video and graphics on campus',
    cardClass: 'bg-[#D6F64A] text-[#191522]',
    badgeClass: 'bg-[#191522] text-[#D6F64A]',
    descClass: 'text-[#191522]/80',
  },
  {
    id: 'learn',
    badge: 'OUTS11 Learn',
    heading: 'Your next tutor could be sitting beside you.',
    desc: 'Book or teach 1:1 peer sessions with students who know the syllabus.',
    cta: 'Explore Learn →',
    href: '/dashboard?module=Learn',
    image: STITCH_IMAGES.pythonStudy,
    alt: 'Student studying Python and algorithms with laptop and textbook in library',
    cardClass: 'bg-[#75D5FF] text-[#191522]',
    badgeClass: 'bg-[#191522] text-[#75D5FF]',
    descClass: 'text-[#191522]/80',
  },
  {
    id: 'partner',
    badge: 'OUTS11 Partner',
    heading: 'Great things happen with the right people.',
    desc: 'Find people who share your interests for projects, trips and campus life.',
    cta: 'Explore Partner →',
    href: '/dashboard?module=Partner',
    image: STITCH_IMAGES.partnerMeetup,
    alt: 'College students teaming up for a campus hackathon',
    cardClass: 'bg-[#FF91C8] text-[#191522]',
    badgeClass: 'bg-[#191522] text-[#FF91C8]',
    descClass: 'text-[#191522]/80',
  },
  {
    id: 'rent',
    badge: 'OUTS11 Rent',
    heading: 'Borrow campus gear or offer yours.',
    desc: 'Reserve free loans or enquire about calculators, kits and study gear.',
    cta: 'Explore Rent →',
    href: '/dashboard?module=Rent',
    image: STITCH_IMAGES.rentGear,
    alt: 'Campus study gear and scientific equipment ready to borrow or lend',
    cardClass: 'bg-[#FFF9EE] text-[#191522]',
    badgeClass: 'bg-[#191522] text-[#FFF9EE]',
    descClass: 'text-[#191522]/80',
  },
  {
    id: 'ads',
    badge: 'OUTS11 Ads • Sponsored',
    heading: 'Bring your business closer to campus.',
    desc: 'Promote student startups, events and local cafes right in the header.',
    cta: 'Explore Ads →',
    href: '/dashboard?ads=1',
    image: STITCH_IMAGES.adsCafe,
    alt: 'Campus coffee shop and student workspace',
    cardClass: 'bg-[#FF8500] text-[#191522]',
    badgeClass: 'bg-[#191522] text-[#FF8500]',
    descClass: 'text-[#191522]/80',
    metaTag: '₹100 / day',
  },
];

const INTENT_ITEMS: {
  key: LandingIntentKey;
  title: string;
  desc: string;
  cta: string;
  cardClass: string;
  iconBoxClass: string;
  descClass: string;
  ctaClass: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    key: 'earn',
    title: 'I want to earn.',
    desc: 'Design, coding, editing, or campus tasks.',
    cta: 'Explore gigs →',
    cardClass: 'bg-[#D6F64A] text-[#191522] shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#191522] text-[#D6F64A]',
    descClass: 'text-[#191522]/80',
    ctaClass: 'text-[#191522]',
    icon: Banknote,
  },
  {
    key: 'hire',
    title: 'I need help with a task.',
    desc: 'Post a brief and compare student applicants.',
    cta: 'Post a task →',
    cardClass: 'bg-[#6025E8] text-white shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#FF8500] text-[#191522]',
    descClass: 'text-white/85',
    ctaClass: 'text-[#D6F64A]',
    icon: Wrench,
  },
  {
    key: 'learn',
    title: 'I want to learn.',
    desc: 'Learn from someone who gets it.',
    cta: 'Find a peer tutor →',
    cardClass: 'bg-[#75D5FF] text-[#191522] shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#191522] text-[#75D5FF]',
    descClass: 'text-[#191522]/80',
    ctaClass: 'text-[#191522]',
    icon: BookOpen,
  },
  {
    key: 'teach',
    title: 'I want to teach.',
    desc: 'Host 1:1 student peer sessions.',
    cta: 'Become a peer tutor →',
    cardClass: 'bg-[#FF8500] text-[#191522] shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#191522] text-[#FF8500]',
    descClass: 'text-[#191522]/80',
    ctaClass: 'text-[#191522]',
    icon: Presentation,
  },
  {
    key: 'partner',
    title: 'Find my people.',
    desc: 'Hackathons, clubs & campus meetups.',
    cta: 'Find activity partners →',
    cardClass: 'bg-[#FF91C8] text-[#191522] shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#191522] text-[#FF91C8]',
    descClass: 'text-[#191522]/80',
    ctaClass: 'text-[#191522]',
    icon: Users,
  },
  {
    key: 'rent',
    title: 'I need campus gear.',
    desc: 'Borrow or lend calculators, kits & more.',
    cta: 'Explore rentals →',
    cardClass: 'bg-[#EDE2FF] text-[#191522] shadow-[4px_4px_0_#191522]',
    iconBoxClass: 'bg-[#191522] text-[#EDE2FF]',
    descClass: 'text-[#191522]/80',
    ctaClass: 'text-[#6025E8]',
    icon: Package,
  },
];

const buildDiscoverExample = (cfg: {
  id: string;
  category: string;
  module: 'Tasks' | 'Learn';
  title: string;
  baseAmountPaise: number;
  avail: string;
  image: string;
  alt: string;
}) => {
  const quote = calculateCommissionQuote({
    module: cfg.module,
    baseAmountPaise: cfg.baseAmountPaise,
  });
  return {
    id: cfg.id,
    category: cfg.category,
    module: cfg.module,
    title: cfg.title,
    price: formatInrFromPaise(quote.baseAmountPaise),
    fee: `${formatInrFromPaise(quote.providerFeePaise)} performer fee (5%)`,
    customerTotal: formatInrFromPaise(quote.customerTotalPaise),
    net: formatInrFromPaise(quote.providerPayoutPaise),
    avail: cfg.avail,
    image: cfg.image,
    alt: cfg.alt,
  };
};

const DISCOVER_EXAMPLES = [
  buildDiscoverExample({
    id: 'ex1',
    category: 'Video Editing',
    module: 'Tasks',
    title: 'Aftermovie 60s Edit',
    baseAmountPaise: 80000,
    avail: 'Open • 2 days turnaround',
    image: STITCH_IMAGES.premiereTimeline,
    alt: 'Campus aftermovie timeline with live stage clips',
  }),
  buildDiscoverExample({
    id: 'ex2',
    category: 'Peer Tutoring',
    module: 'Learn',
    title: 'Python Basics 1:1',
    baseAmountPaise: 20000,
    avail: 'Slots this week • Library or Online',
    image: STITCH_IMAGES.tasksCoding,
    alt: 'Student practicing Python coding on laptop',
  }),
  buildDiscoverExample({
    id: 'ex4',
    category: 'Coding',
    module: 'Tasks',
    title: 'React Bug Fix',
    baseAmountPaise: 90000,
    avail: 'Open • Due in 48 hours',
    image: STITCH_IMAGES.reactWorkspace,
    alt: 'React component code open in VS Code editor',
  }),
];

export function LandingView() {
  const { user } = useFirebase();
  const [selectedIntent, setSelectedIntent] = useState<LandingIntentKey | null>(null);
  const [previewListing, setPreviewListing] = useState<(typeof DISCOVER_EXAMPLES)[number] | null>(
    null
  );
  const [activePolicy, setActivePolicy] = useState<keyof typeof POLICY_SUMMARIES | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const activeIntentDetail =
    selectedIntent === 'rent'
      ? LANDING_RENT_DETAIL
      : selectedIntent
        ? GOAL_DETAILS[selectedIntent]
        : null;

  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      {/* Clean Responsive Navbar */}
      <header className="sticky top-0 z-40 bg-[#FFF9EE]/95 backdrop-blur-xs border-b-2 border-[#191522]">
        <div className="max-w-[1280px] mx-auto px-2.5 sm:px-4 md:px-6 h-16 md:h-20 flex items-center justify-between gap-1.5 sm:gap-2 md:gap-6">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl border-2 border-[#191522] bg-white shadow-[2px_2px_0_#191522] grid place-items-center cursor-pointer shrink-0 active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
            >
              {mobileNavOpen ? (
                <X className="w-4 h-4 sm:w-5 sm:h-5 text-[#191522]" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4 sm:w-5 sm:h-5 text-[#191522]" aria-hidden="true" />
              )}
            </button>
            <div className="min-w-0 shrink">
              <span className="hidden min-[380px]:inline-flex">
                <BrandLogo href="#top" size="lg" />
              </span>
              <span className="inline-flex min-[380px]:hidden">
                <BrandLogo href="#top" size="sm" />
              </span>
            </div>
          </div>

          <nav
            className="hidden lg:flex items-center gap-1 bg-[#EDE2FF] p-1.5 rounded-full border-2 border-[#191522] shadow-[3px_3px_0_#191522]"
            aria-label="Primary"
          >
            <Link
              href="/dashboard?module=Tasks"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-[#D6F64A] transition-colors whitespace-nowrap shrink-0"
            >
              Tasks
            </Link>
            <Link
              href="/dashboard?module=Learn"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-[#75D5FF] transition-colors whitespace-nowrap shrink-0"
            >
              Learn
            </Link>
            <Link
              href="/dashboard?module=Partner"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-[#FF91C8] transition-colors whitespace-nowrap shrink-0"
            >
              Partner
            </Link>
            <Link
              href="/dashboard?module=Rent"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              Rent
            </Link>
            <Link
              href="/dashboard?ads=1"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-[#FF8500] transition-colors whitespace-nowrap shrink-0"
            >
              Advertise
            </Link>
            <a
              href="#how"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-[#191522] hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
          </nav>

          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {user ? (
              <Link
                href="/dashboard"
                className="min-h-[38px] sm:min-h-[40px] inline-flex items-center px-3.5 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-xs sm:text-sm font-bold hover:-translate-y-0.5 hover:shadow-[4px_4px_0_#191522] transition-all whitespace-nowrap shrink-0"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="min-h-[36px] sm:min-h-[40px] inline-flex items-center px-2.5 sm:px-4 py-1.5 rounded-full border-2 border-[#191522] bg-white text-[11px] min-[380px]:text-xs sm:text-sm font-bold text-[#191522] hover:bg-[#EDE2FF] transition-colors whitespace-nowrap shrink-0"
                >
                  Log In
                </Link>
                <Link
                  href="/register"
                  className="min-h-[36px] sm:min-h-[40px] inline-flex items-center px-2.5 min-[380px]:px-3.5 sm:px-5 py-1.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-[11px] min-[380px]:text-xs sm:text-sm font-bold hover:-translate-y-0.5 hover:shadow-[4px_4px_0_#191522] transition-all whitespace-nowrap shrink-0"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-light-outline-variant bg-light-surface-container px-4 py-3 flex flex-col gap-1"
          >
            {[
              { href: '/dashboard?module=Tasks', label: 'Tasks' },
              { href: '/dashboard?module=Learn', label: 'Learn' },
              { href: '/dashboard?module=Partner', label: 'Partner' },
              { href: '/dashboard?module=Rent', label: 'Rent' },
              { href: '/dashboard?ads=1', label: 'Advertise' },
              { href: '#how', label: 'How It Works' },
            ].map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[44px] px-3 rounded-xl flex items-center text-sm font-bold text-light-on-surface hover:bg-brand-lavender"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* 1. Bold Gen Z Hero with 4-Student Editorial Collage */}
        <section className="px-4 md:px-6 pt-8 pb-12 md:pt-12 md:pb-16 bg-[#EDE2FF] border-b-2 border-[#191522] relative overflow-hidden">
          <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-6 flex flex-col gap-5 md:gap-6">
              <span className="inline-flex items-center gap-2 px-3.5 md:px-4 py-1.5 rounded-full bg-[#FF8500] text-[#191522] text-xs font-extrabold uppercase tracking-wider w-fit border-2 border-[#191522] shadow-[2px_2px_0_#191522]">
                <span>Earn. Learn. Connect. Repeat.</span>
              </span>

              <h1 className="font-display text-[32px] sm:text-[46px] leading-[1.12] tracking-[-0.025em] font-extrabold text-[#191522] text-balance">
                COLLEGE LIFE.{' '}
                <span className="inline-block min-w-0 max-w-full bg-[#6025E8] text-white px-3.5 py-1 rounded-xl border-2 border-[#191522] shadow-[4px_4px_0_#191522]">
                  UPGRADED.
                </span>
              </h1>

              <p className="text-[15px] md:text-base leading-relaxed font-semibold text-[#191522]/80 max-w-xl text-pretty">
                Your college has more to offer than just a degree. Discover campus gigs,
                learn from fellow students, and meet your crew.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 md:gap-4 pt-1">
                <Link
                  href={user ? '/dashboard' : '/register'}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 md:py-4 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] font-bold text-sm hover:-translate-y-0.5 hover:shadow-[5px_5px_0_#191522] active:translate-x-[1px] active:translate-y-[1px] transition-all whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Dashboard' : 'Sign Up'}</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/dashboard?module=Tasks"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 md:py-4 rounded-full bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] text-[#191522] font-bold text-sm hover:bg-[#D6F64A] hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0"
                >
                  <span>Explore Opportunities</span>
                </Link>
              </div>
              <p className="text-xs font-semibold text-[#191522]/75">
                Free Tasks, Learn, Partner, and Rent stay ₹0 upfront. Paid posts &amp; approved ads use secure PayU Hosted Checkout.
              </p>
            </div>

            {/* Desktop 4-Student Editorial Collage + Floating Example Cards */}
            <div className="hidden md:grid lg:col-span-6 grid-cols-12 gap-3.5 items-stretch">
              <div className="col-span-6 flex flex-col gap-3.5">
                <div className="relative rounded-3xl overflow-hidden border-2 border-[#191522] bg-white shadow-[4px_4px_0_#191522]">
                  <CampusImage
                    src={STITCH_IMAGES.studentCreator}
                    alt="Adult Indian college student photographer and creator"
                    className="w-full h-56"
                    priority
                  />
                </div>
                <div className="float-slow bg-[#D6F64A] text-[#191522] rounded-2xl p-4 border-2 border-[#191522] shadow-[4px_4px_0_#191522] flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold uppercase tracking-wide text-[#191522]/75">
                      Example • Tasks
                    </span>
                    <p className="text-base font-extrabold">Poster Design</p>
                  </div>
                  <span className="font-mono text-sm font-extrabold bg-[#191522] text-[#D6F64A] px-2.5 py-1 rounded-lg tabular-nums">
                    ₹500
                  </span>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-[#191522] bg-white shadow-[4px_4px_0_#191522]">
                  <CampusImage
                    src={STITCH_IMAGES.campusCollab}
                    alt="Indian college students collaborating around a laptop"
                    className="w-full h-40"
                  />
                </div>
              </div>

              <div className="col-span-6 flex flex-col gap-3.5">
                <div className="float-delay bg-[#75D5FF] text-[#191522] rounded-2xl p-4 border-2 border-[#191522] shadow-[4px_4px_0_#191522]">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-[#191522]/75">
                    Example • Learn
                  </span>
                  <div className="flex items-center justify-between mt-1">
                    <p className="text-base font-extrabold">Learn Python</p>
                    <span className="font-mono text-sm font-extrabold bg-[#191522] text-[#75D5FF] px-2.5 py-1 rounded-lg tabular-nums">₹200</span>
                  </div>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-[#191522] bg-white shadow-[4px_4px_0_#191522]">
                  <CampusImage
                    src={STITCH_IMAGES.designerPortrait}
                    alt="Indian female college student designing on a tablet"
                    className="w-full h-52"
                    priority
                  />
                </div>
                <div className="bg-[#FF91C8] text-[#191522] rounded-2xl p-4 border-2 border-[#191522] shadow-[4px_4px_0_#191522] flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold uppercase tracking-wide text-[#191522]/75">Example • Partner</span>
                    <p className="text-base font-extrabold">Find a teammate</p>
                  </div>
                  <span className="font-mono text-sm font-extrabold bg-white text-[#191522] border-2 border-[#191522] px-2.5 py-0.5 rounded-lg tabular-nums">Free</span>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-[#191522] bg-white shadow-[4px_4px_0_#191522]">
                  <CampusImage
                    src={STITCH_IMAGES.learnTutoring}
                    alt="Peer tutoring session on campus"
                    className="w-full h-28"
                  />
                </div>
              </div>
            </div>

            {/* Mobile 3-Student Collage */}
            <div className="grid md:hidden grid-cols-2 gap-2.5 mt-1">
              <div className="rounded-2xl overflow-hidden border-2 border-[#191522] bg-white shadow-[3px_3px_0_#191522]">
                <CampusImage
                  src={STITCH_IMAGES.studentCreator}
                  alt="Indian student creator"
                  className="w-full h-36"
                  priority
                />
              </div>
              <div className="rounded-2xl overflow-hidden border-2 border-[#191522] bg-white shadow-[3px_3px_0_#191522]">
                <CampusImage
                  src={STITCH_IMAGES.designerPortrait}
                  alt="Indian student designer"
                  className="w-full h-36"
                  priority
                />
              </div>
              <div className="col-span-2 rounded-2xl overflow-hidden border-2 border-[#191522] bg-white shadow-[3px_3px_0_#191522]">
                <CampusImage
                  src={STITCH_IMAGES.campusCollab}
                  alt="Students collaborating"
                  className="w-full h-32"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Interactive Intent-Based Discovery */}
        <section id="intent" className="px-4 md:px-6 py-12 md:py-16 bg-[#FFF9EE]">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-6 md:gap-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <span className="text-xs font-extrabold text-[#6025E8] uppercase tracking-wider">
                  Pick your path
                </span>
                <h2 className="font-headline text-2xl md:text-[32px] font-extrabold text-[#191522] mt-1">
                  What brings you here today?
                </h2>
              </div>
              <p className="text-sm font-semibold text-[#191522]/75">
                Select a card to preview opportunities. Sign in only when you&apos;re ready to act.
              </p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-5">
              {INTENT_ITEMS.map((item) => {
                const Icon = item.icon;
                const isSelected = selectedIntent === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelectedIntent(isSelected ? null : item.key)}
                    aria-pressed={isSelected}
                    className={`text-left rounded-2xl md:rounded-3xl p-4 md:p-6 flex flex-col justify-between gap-4 md:gap-5 border-2 border-[#191522] transition-all duration-150 hover:-translate-y-1 active:translate-y-0 cursor-pointer ${
                      item.cardClass
                    } ${
                      isSelected
                        ? 'ring-4 ring-[#6025E8]/40 -translate-y-1'
                        : ''
                    }`}
                  >
                    <span
                      className={`w-10 h-10 md:w-11 md:h-11 rounded-xl border-2 border-[#191522] grid place-items-center ${item.iconBoxClass}`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-extrabold leading-snug">
                        {item.title}
                      </h3>
                      <p
                        className={`hidden sm:block text-sm font-semibold mt-1 ${item.descClass}`}
                      >
                        {item.desc}
                      </p>
                    </div>
                    <span className={`text-xs md:text-sm font-extrabold ${item.ctaClass}`}>
                      {item.cta}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeIntentDetail && (
              <div className="rounded-3xl bg-white text-[#191522] p-6 border-2 border-[#191522] shadow-[5px_5px_0_#6025E8] flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-extrabold text-[#6025E8] uppercase">
                    {activeIntentDetail.eyebrow}
                  </span>
                  <h3 className="font-headline text-xl font-extrabold">
                    {activeIntentDetail.title}
                  </h3>
                  <p className="text-sm font-medium text-[#191522]/75">
                    {activeIntentDetail.desc}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Link
                    href={`/dashboard?module=${activeIntentDetail.targetFilter}`}
                    className="px-6 py-3 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-bold text-sm hover:-translate-y-0.5 transition-all inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <span>{activeIntentDetail.cta}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3. Equal-Weight Ecosystem Grid (All 5 Modules) */}
        <section
          id="ecosystem"
          className="px-4 md:px-6 py-12 md:py-16 bg-[#EDE2FF] text-[#191522] border-y-2 border-[#191522]"
        >
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8 md:gap-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-[#191522] text-[#D6F64A] text-xs font-extrabold uppercase tracking-wider">
                  One campus. Five ways to connect.
                </span>
                <h2 className="font-headline text-2xl md:text-[34px] font-extrabold mt-2">
                  One campus. Endless opportunities.
                </h2>
              </div>
              <span className="text-sm font-semibold text-[#191522]/75">
                Tasks, Learn, Partner, Rent and Ads.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {ECOSYSTEM_MODULES.map((mod) => (
                <div
                  key={mod.id}
                  className={`rounded-3xl border-2 border-[#191522] shadow-[5px_5px_0_#191522] p-6 md:p-7 flex flex-col justify-between gap-4 ${mod.cardClass}`}
                >
                  <div>
                    <span className={`inline-block px-3 py-1 rounded-full font-extrabold text-xs uppercase ${mod.badgeClass}`}>
                      {mod.badge}
                    </span>
                    <h3 className="font-headline text-xl md:text-[24px] font-extrabold mt-3 leading-snug">
                      {mod.heading}
                    </h3>
                    <p className={`text-sm font-semibold mt-1.5 ${mod.descClass}`}>
                      {mod.desc}
                    </p>
                  </div>
                  <CampusImage
                    src={mod.image}
                    alt={mod.alt}
                    className="w-full h-44 rounded-2xl border-2 border-[#191522]"
                  />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {mod.metaTag ? (
                      <span className="font-mono text-sm font-extrabold bg-[#191522] text-white px-3 py-1 rounded-lg tabular-nums">
                        {mod.metaTag}
                      </span>
                    ) : (
                      <span />
                    )}
                    <Link
                      href={mod.href}
                      className="text-sm font-extrabold text-[#191522] underline underline-offset-4 hover:text-[#6025E8] transition-colors whitespace-nowrap"
                    >
                      {mod.cta}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Opportunity Discovery */}
        <section id="discover" className="px-4 md:px-6 py-12 md:py-16 bg-[#FFF9EE]">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-headline text-2xl md:text-[32px] font-extrabold text-[#191522]">
                  Your next opportunity might be two benches away.
                </h2>
                <p className="text-sm font-semibold text-[#191522]/75 mt-1">
                  Example listings across categories. Transparent rupee pricing shown upfront.
                </p>
              </div>
              <span className="px-3.5 py-1.5 rounded-full bg-[#EDE2FF] text-[#6025E8] font-extrabold text-xs border-2 border-[#191522]">
                Example Previews
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {DISCOVER_EXAMPLES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreviewListing(item)}
                  className="text-left rounded-2xl border-2 border-[#191522] shadow-[4px_4px_0_#191522] bg-white overflow-hidden flex flex-col justify-between hover:-translate-y-1 hover:shadow-[6px_6px_0_#191522] transition-all cursor-pointer"
                >
                  <CampusImage src={item.image} alt={item.alt} className="w-full h-44 border-b-2 border-[#191522]" />
                  <div className="p-4 w-full flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-extrabold border border-[#191522] mb-1 ${
                          item.module === 'Learn'
                            ? 'bg-[#75D5FF] text-[#191522]'
                            : 'bg-[#D6F64A] text-[#191522]'
                        }`}
                      >
                        Example • {item.category}
                      </span>
                      <h3 className="text-base font-extrabold text-[#191522] truncate">
                        {item.title}
                      </h3>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-[#6025E8] tabular-nums shrink-0">
                      {item.price}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Simple 5-Step How It Works */}
        <section
          id="how"
          className="px-4 md:px-6 py-12 bg-[#EDE2FF] border-y-2 border-[#191522]"
        >
          <div className="max-w-[1280px] mx-auto flex flex-col gap-6">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
              How It Works
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                { step: '01', title: 'Create an account', desc: 'Sign up with email or Google Sign-In.', chip: 'bg-[#6025E8] text-white' },
                { step: '02', title: 'Verify your student identity', desc: 'Confirm 18+ eligibility and college ID.', chip: 'bg-[#D6F64A] text-[#191522]' },
                { step: '03', title: 'Find or post an opportunity', desc: 'Browse Tasks, Learn, Partner, Rent or Ads.', chip: 'bg-[#75D5FF] text-[#191522]' },
                { step: '04', title: 'Collaborate securely', desc: 'Chat privately with report and block tools.', chip: 'bg-[#FF91C8] text-[#191522]' },
                { step: '05', title: 'Complete the transaction', desc: 'Transparent ₹ fees shown before secure PayU Hosted Checkout.', chip: 'bg-[#FF8500] text-[#191522]' },
              ].map((s) => (
                <div
                  key={s.step}
                  className="p-4 rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522]"
                >
                  <span className={`inline-block font-mono text-xs font-extrabold px-2 py-0.5 rounded-md border border-[#191522] ${s.chip}`}>
                    STEP {s.step}
                  </span>
                  <h3 className="text-base font-extrabold text-[#191522] mt-2">{s.title}</h3>
                  <p className="text-xs font-medium text-[#191522]/75 mt-1">
                    {s.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Final CTA */}
        <section id="join" className="px-4 md:px-6 py-14 md:py-16 bg-[#FF8500] text-[#191522]">
          <div className="max-w-[1280px] mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div>
              <h2 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
                College won&apos;t last forever. Make it count.
              </h2>
              <p className="text-base font-semibold mt-2 text-[#191522]/85">
                Discover what your campus has to offer.
              </p>
            </div>
            <div className="flex flex-wrap gap-4 shrink-0">
              <Link
                href={user ? '/dashboard' : '/register'}
                className="px-7 py-4 rounded-full bg-[#191522] text-white border-2 border-[#191522] shadow-[4px_4px_0_#6025E8] font-bold text-sm hover:-translate-y-0.5 transition-all whitespace-nowrap"
              >
                {user ? 'Dashboard' : 'Sign Up'}
              </Link>
              <Link
                href="/dashboard?module=Tasks"
                className="px-7 py-4 rounded-full bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] text-[#191522] font-bold text-sm hover:bg-[#D6F64A] hover:-translate-y-0.5 transition-all whitespace-nowrap"
              >
                Explore Opportunities
              </Link>
            </div>
          </div>
        </section>

      </main>

      <footer className="bg-brand-midnight text-on-brand-midnight px-6 pt-8 pb-24 text-xs">
        <div className="max-w-[1280px] mx-auto flex flex-wrap justify-between items-center gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-bold">OUTS11 • CyphrWeb</span>
            <span className="text-dark-on-surface-variant">
              Student marketplace in Test Mode — no real transactions or payouts.
            </span>
          </div>
          <div className="flex flex-wrap gap-4 text-brand-lavender">
            <Link
              href="/contact#about"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              About OUTS11
            </Link>
            <Link
              href="/contact"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Contact Us
            </Link>
            <Link
              href="/contact#support"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Help Centre
            </Link>
            <Link
              href="/terms"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Terms and Conditions
            </Link>
            <Link
              href="/privacy"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              href="/refund-policy"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Refund and Cancellation Policy
            </Link>
            <button
              type="button"
              onClick={() => setActivePolicy('safety')}
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors cursor-pointer"
            >
              Safety Guidelines
            </button>
            <button
              type="button"
              onClick={() => setActivePolicy('grievance')}
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors cursor-pointer"
            >
              Grievance Support
            </button>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors cursor-pointer"
            >
              Feedback
            </button>
          </div>
        </div>
      </footer>

      {/* Sample Opportunity Preview Modal */}
      {previewListing && (
        <div
          className="fixed inset-0 z-50 bg-[#191522]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewListing(null)}
        >
          <div
            className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-xs border border-[#191522] ${previewListing.module === 'Learn' ? 'bg-[#75D5FF] text-[#191522]' : 'bg-[#D6F64A] text-[#191522]'}`}>
                  Example • {previewListing.module}
                </span>
                <h3 className="font-headline text-[22px] font-extrabold mt-2">
                  {previewListing.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewListing(null)}
                aria-label="Close preview"
                className="p-1.5 rounded-xl border-2 border-[#191522] bg-white hover:bg-[#EDE2FF] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm font-medium text-[#191522]/75">{previewListing.avail}</p>
            <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] flex flex-col gap-2">
              <div className="flex justify-between text-sm">
                <span>Listed Amount</span>
                <span className="font-mono font-bold tabular-nums">{previewListing.price}</span>
              </div>
              <div className="flex justify-between text-sm text-[#191522]/75">
                <span>Performer Fee</span>
                <span className="font-mono tabular-nums">{previewListing.fee}</span>
              </div>
              <div className="flex justify-between text-sm text-[#191522]/75">
                <span>Customer Pays</span>
                <span className="font-mono tabular-nums">{previewListing.customerTotal}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t-2 border-[#191522]/15">
                <span>You Earn</span>
                <span className="font-mono text-[#6025E8] tabular-nums">
                  {previewListing.net}
                </span>
              </div>
            </div>
            <Link
              href={`/dashboard?module=${previewListing.module}`}
              className="w-full py-3 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-bold text-sm text-center hover:-translate-y-0.5 transition-all"
            >
              Explore in Marketplace →
            </Link>
          </div>
        </div>
      )}

      {/* Policy Info Modal */}
      {activePolicy && (
        <div
          className="fixed inset-0 z-50 bg-[#191522]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActivePolicy(null)}
        >
          <div
            className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-xl font-extrabold">
                {POLICY_SUMMARIES[activePolicy].title}
              </h3>
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                aria-label="Close policy"
                className="p-1.5 rounded-xl border-2 border-[#191522] bg-white hover:bg-[#EDE2FF] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex flex-col gap-2.5 text-sm text-[#191522]/85">
              {POLICY_SUMMARIES[activePolicy].points.map((pt) => (
                <li key={pt} className="flex items-start gap-2">
                  <CheckCircle2
                    className="w-4 h-4 text-[#6025E8] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setActivePolicy(null)}
              className="py-2.5 rounded-full bg-[#191522] text-white border-2 border-[#191522] font-bold text-sm cursor-pointer hover:bg-[#6025E8] transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      <FeedbackWidget
        hideFloatingButton
        openExternal={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        sourceContext="landing_footer"
      />
    </div>
  );
}
