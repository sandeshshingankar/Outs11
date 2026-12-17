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
  Camera,
  Users,
  X,
  CheckCircle2,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { FeedbackWidget } from '@/components/FeedbackWidget';
import { useFirebase } from '@/components/FirebaseProvider';
import {
  STITCH_IMAGES,
  GOAL_DETAILS,
  GoalKey,
  POLICY_SUMMARIES,
} from '@/lib/marketplace-data';

const INTENT_ITEMS: {
  key: GoalKey;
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
    cardClass: 'bg-brand-purple-deep text-on-brand-purple-deep',
    iconBoxClass: 'bg-light-surface-container text-brand-purple-deep',
    descClass: 'text-brand-lavender',
    ctaClass: 'text-on-brand-purple-deep',
    icon: Banknote,
  },
  {
    key: 'hire',
    title: 'I need help with a task.',
    desc: 'Post a brief and compare student applicants.',
    cta: 'Post a task →',
    cardClass: 'bg-brand-lavender text-on-brand-lavender',
    iconBoxClass: 'bg-brand-midnight text-on-brand-midnight',
    descClass: 'text-light-on-surface-variant',
    ctaClass: 'text-brand-purple-deep',
    icon: Wrench,
  },
  {
    key: 'learn',
    title: 'I want to learn.',
    desc: "Learn from someone who gets it.",
    cta: 'Find a peer tutor →',
    cardClass: 'bg-brand-orange text-on-brand-orange',
    iconBoxClass: 'bg-brand-midnight text-brand-orange',
    descClass: 'text-on-brand-orange',
    ctaClass: 'text-on-brand-orange',
    icon: BookOpen,
  },
  {
    key: 'teach',
    title: 'I want to teach.',
    desc: 'Host 1:1 student peer sessions.',
    cta: 'Become a peer tutor →',
    cardClass: 'bg-light-surface-container text-light-on-surface',
    iconBoxClass: 'bg-brand-lavender text-brand-purple-deep',
    descClass: 'text-light-on-surface-variant',
    ctaClass: 'text-brand-purple-deep',
    icon: Presentation,
  },
  {
    key: 'rent',
    title: 'Rent or list gear.',
    desc: "Need it for a day? Don't buy it.",
    cta: 'Rent or list an item →',
    cardClass: 'bg-brand-midnight text-on-brand-midnight',
    iconBoxClass: 'bg-brand-orange text-on-brand-orange',
    descClass: 'text-brand-lavender',
    ctaClass: 'text-brand-orange',
    icon: Camera,
  },
  {
    key: 'partner',
    title: 'Find my people.',
    desc: 'Hackathons, clubs & campus meetups.',
    cta: 'Find activity partners →',
    cardClass: 'bg-brand-lavender text-on-brand-lavender',
    iconBoxClass: 'bg-brand-purple-deep text-on-brand-purple-deep',
    descClass: 'text-light-on-surface-variant',
    ctaClass: 'text-brand-purple-deep',
    icon: Users,
  },
];

const DISCOVER_EXAMPLES = [
  {
    id: 'ex1',
    category: 'Video Editing',
    module: 'Tasks',
    title: 'Aftermovie 60s Edit',
    price: '₹800',
    fee: '₹40 platform fee',
    net: '₹760',
    avail: 'Open • 2 days turnaround',
    image: STITCH_IMAGES.premiereTimeline,
    alt: 'Campus aftermovie timeline with live stage clips',
  },
  {
    id: 'ex2',
    category: 'Peer Tutoring',
    module: 'Learn',
    title: 'Python Basics 1:1',
    price: '₹200',
    fee: '₹20 platform fee',
    net: '₹180',
    avail: 'Slots this week • Library or Online',
    image: STITCH_IMAGES.tasksCoding,
    alt: 'Student practicing Python coding on laptop',
  },
  {
    id: 'ex3',
    category: 'Electronics',
    module: 'Rent',
    title: 'DSLR + Tripod',
    price: '₹250/d',
    fee: '₹0 hidden fees',
    net: '₹250/day',
    avail: 'Available Fri–Sun • Main Gate',
    image: STITCH_IMAGES.rentGear,
    alt: 'DSLR camera, lens, and tripod rental kit',
  },
  {
    id: 'ex4',
    category: 'Coding',
    module: 'Tasks',
    title: 'React Bug Fix',
    price: '₹900',
    fee: '₹45 platform fee',
    net: '₹855',
    avail: 'Open • Due in 48 hours',
    image: STITCH_IMAGES.reactWorkspace,
    alt: 'React component code open in VS Code editor',
  },
];

export function LandingView() {
  const { user } = useFirebase();
  const [selectedIntent, setSelectedIntent] = useState<GoalKey | null>(null);
  const [previewListing, setPreviewListing] = useState<(typeof DISCOVER_EXAMPLES)[number] | null>(
    null
  );
  const [activePolicy, setActivePolicy] = useState<keyof typeof POLICY_SUMMARIES | null>(null);

  const activeIntentDetail = selectedIntent ? GOAL_DETAILS[selectedIntent] : null;

  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      {/* Bold Pill Nav */}
      <header className="sticky top-0 z-40 bg-light-surface/95 backdrop-blur-xs border-b border-light-outline-variant">
        <div className="max-w-[1280px] mx-auto px-2.5 sm:px-4 md:px-6 h-16 md:h-20 flex items-center justify-between gap-2 md:gap-8">
          <BrandLogo href="#top" size="lg" />

          <nav
            className="hidden lg:flex items-center gap-2 bg-brand-lavender p-1.5 rounded-full border border-light-outline-variant"
            aria-label="Primary"
          >
            <a
              href="#intent"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0"
            >
              What&apos;s Your Goal?
            </a>
            <a
              href="#ecosystem"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0"
            >
              5 Modules
            </a>
            <a
              href="#discover"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0"
            >
              Discover
            </a>
            <a
              href="#how"
              className="px-4 py-1.5 rounded-full text-sm font-bold text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 md:gap-3 shrink-0">
            {user ? (
              <Link
                href="/dashboard"
                className="px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs sm:text-sm font-bold hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-light-outline sm:border-transparent text-xs sm:text-sm font-bold text-light-on-surface hover:bg-brand-lavender transition-colors whitespace-nowrap shrink-0"
                >
                  Log In
                </Link>
                <Link
                  href="/register"
                  className="px-3 sm:px-5 py-1.5 sm:py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs sm:text-sm font-bold hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* 1. Bold Gen Z Hero with 4-Student Editorial Collage */}
        <section className="px-4 md:px-6 pt-8 pb-12 md:pt-12 md:pb-16 bg-gradient-to-b from-brand-lavender to-light-surface border-b border-light-outline-variant">
          <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-6 flex flex-col gap-5 md:gap-6">
              <span className="inline-flex items-center gap-2 px-3.5 md:px-4 py-1.5 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold uppercase tracking-wider w-fit border-2 border-light-outline">
                <span>Earn. Learn. Rent. Connect. Repeat.</span>
              </span>

              <h1 className="font-display text-[32px] sm:text-[44px] leading-[1.14] tracking-[-0.02em] font-extrabold text-light-on-surface text-balance">
                COLLEGE LIFE.{' '}
                <span className="inline-block min-w-0 max-w-full bg-brand-purple-deep text-on-brand-purple-deep px-3 py-1 rounded-lg">
                  UPGRADED.
                </span>
              </h1>

              <p className="text-[15px] md:text-base leading-relaxed font-medium text-light-on-surface-variant max-w-xl text-pretty">
                Your college has more to offer than just a degree. Discover campus gigs,
                learn from fellow students, rent gear for a day, and meet your crew.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 md:gap-4 pt-1">
                <Link
                  href={user ? '/dashboard' : '/register'}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 md:py-4 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Dashboard' : 'Sign Up'}</span>
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <a
                  href="#ecosystem"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 md:py-4 rounded-full bg-light-surface-container border-2 border-light-outline text-light-on-surface font-bold text-sm hover:bg-brand-lavender transition-colors whitespace-nowrap shrink-0"
                >
                  <span>See What&apos;s Possible</span>
                </a>
              </div>
            </div>

            {/* Desktop 4-Student Editorial Collage + Floating Example Cards */}
            <div className="hidden md:grid lg:col-span-6 grid-cols-12 gap-3.5 items-stretch">
              <div className="col-span-6 flex flex-col gap-3.5">
                <div className="relative rounded-3xl overflow-hidden border-2 border-light-outline bg-light-surface-container">
                  <CampusImage
                    src={STITCH_IMAGES.studentCreator}
                    alt="Adult Indian college student photographer and creator"
                    className="w-full h-56"
                    priority
                  />
                </div>
                <div className="float-slow bg-brand-midnight text-on-brand-midnight rounded-2xl p-4 border-2 border-light-outline flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-brand-orange uppercase">
                      Example • Tasks
                    </span>
                    <p className="text-base font-bold">Poster Design</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-brand-orange tabular-nums">
                    ₹500
                  </span>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-light-outline bg-light-surface-container">
                  <CampusImage
                    src={STITCH_IMAGES.campusCollab}
                    alt="Indian college students collaborating around a laptop"
                    className="w-full h-40"
                  />
                </div>
              </div>

              <div className="col-span-6 flex flex-col gap-3.5">
                <div className="float-delay bg-brand-purple-deep text-on-brand-purple-deep rounded-2xl p-4 border-2 border-light-outline">
                  <span className="text-xs font-bold text-brand-lavender uppercase">
                    Example • Learn
                  </span>
                  <div className="flex items-center justify-between mt-1">
                    <p className="text-base font-bold">Learn Python</p>
                    <span className="font-mono text-sm font-bold tabular-nums">₹200</span>
                  </div>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-light-outline bg-light-surface-container">
                  <CampusImage
                    src={STITCH_IMAGES.designerPortrait}
                    alt="Indian female college student designing on a tablet"
                    className="w-full h-52"
                    priority
                  />
                </div>
                <div className="bg-brand-orange text-on-brand-orange rounded-2xl p-4 border-2 border-light-outline flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase">Example • Rent</span>
                    <p className="text-base font-bold">Rent a Camera</p>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums">₹250/d</span>
                </div>
                <div className="relative rounded-3xl overflow-hidden border-2 border-light-outline bg-light-surface-container">
                  <CampusImage
                    src={STITCH_IMAGES.learnTutoring}
                    alt="Peer tutoring session on campus"
                    className="w-full h-28"
                  />
                </div>
              </div>
            </div>

            {/* Mobile 3-Student Collage (faithful to mobile Stitch export) */}
            <div className="grid md:hidden grid-cols-2 gap-2.5 mt-1">
              <div className="rounded-2xl overflow-hidden border border-light-outline bg-light-surface-container">
                <CampusImage
                  src={STITCH_IMAGES.studentCreator}
                  alt="Indian student creator"
                  className="w-full h-36"
                  priority
                />
              </div>
              <div className="rounded-2xl overflow-hidden border border-light-outline bg-light-surface-container">
                <CampusImage
                  src={STITCH_IMAGES.designerPortrait}
                  alt="Indian student designer"
                  className="w-full h-36"
                  priority
                />
              </div>
              <div className="col-span-2 rounded-2xl overflow-hidden border border-light-outline bg-light-surface-container">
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
        <section id="intent" className="px-4 md:px-6 py-12 md:py-16 bg-light-surface">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-6 md:gap-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-brand-purple-deep uppercase tracking-wider">
                  Pick your path
                </span>
                <h2 className="font-headline text-2xl md:text-[32px] font-bold text-light-on-surface mt-1">
                  What brings you here today?
                </h2>
              </div>
              <p className="text-sm font-medium text-light-on-surface-variant">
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
                    className={`text-left rounded-2xl md:rounded-3xl p-4 md:p-6 flex flex-col justify-between gap-4 md:gap-5 border-2 transition-transform duration-150 hover:-translate-y-1 cursor-pointer ${
                      item.cardClass
                    } ${
                      isSelected
                        ? 'border-brand-purple ring-2 ring-brand-purple'
                        : 'border-light-outline'
                    }`}
                  >
                    <span
                      className={`w-10 h-10 md:w-11 md:h-11 rounded-lg grid place-items-center ${item.iconBoxClass}`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-bold leading-snug">
                        {item.title}
                      </h3>
                      <p
                        className={`hidden sm:block text-sm font-medium mt-1 ${item.descClass}`}
                      >
                        {item.desc}
                      </p>
                    </div>
                    <span className={`text-xs md:text-sm font-bold ${item.ctaClass}`}>
                      {item.cta}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeIntentDetail && (
              <div className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-6 border-2 border-brand-purple flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-brand-orange uppercase">
                    {activeIntentDetail.eyebrow}
                  </span>
                  <h3 className="font-headline text-xl font-bold">
                    {activeIntentDetail.title}
                  </h3>
                  <p className="text-sm text-dark-on-surface-variant">
                    {activeIntentDetail.desc}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Link
                    href={`/dashboard?module=${activeIntentDetail.targetFilter}`}
                    className="px-6 py-3 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm hover:bg-brand-purple-deep transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <span>{activeIntentDetail.cta}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3. Bento-Grid Ecosystem (All 5 Modules) */}
        <section
          id="ecosystem"
          className="px-4 md:px-6 py-12 md:py-16 bg-brand-midnight text-on-brand-midnight"
        >
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8 md:gap-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-brand-orange uppercase tracking-wider">
                  Five Modules. One Campus.
                </span>
                <h2 className="font-headline text-2xl md:text-[32px] font-bold mt-1">
                  One campus. Endless opportunities.
                </h2>
              </div>
              <span className="text-sm font-medium text-dark-on-surface-variant">
                Tasks, Learn, Partner, Rent &amp; Ads unified in one account.
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Tasks */}
              <div className="lg:col-span-6 rounded-3xl bg-brand-purple-deep text-on-brand-purple-deep p-6 md:p-7 flex flex-col justify-between gap-5">
                <div>
                  <span className="px-3 py-1 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs">
                    OUTS11 Tasks
                  </span>
                  <h3 className="font-headline text-2xl md:text-[32px] font-bold mt-3 leading-tight">
                    Good at something? Get paid for it.
                  </h3>
                </div>
                <CampusImage
                  src={STITCH_IMAGES.videoEditing}
                  alt="Student editing video and graphics on campus"
                  className="w-full h-44 md:h-56 rounded-2xl"
                />
              </div>

              {/* Learn */}
              <div className="lg:col-span-6 rounded-3xl bg-brand-orange text-on-brand-orange p-6 md:p-7 flex flex-col justify-between gap-5">
                <div>
                  <span className="px-3 py-1 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs">
                    OUTS11 Learn
                  </span>
                  <h3 className="font-headline text-2xl md:text-[32px] font-bold mt-3 leading-tight">
                    Your next tutor could be sitting beside you.
                  </h3>
                </div>
                <CampusImage
                  src={STITCH_IMAGES.pythonStudy}
                  alt="Student studying Python and algorithms with laptop and textbook in library"
                  className="w-full h-44 md:h-56 rounded-2xl"
                />
              </div>

              {/* Partner */}
              <div className="lg:col-span-4 rounded-3xl bg-light-surface-container text-light-on-surface p-6 flex flex-col justify-between gap-4">
                <div>
                  <span className="font-bold text-xs uppercase text-brand-purple-deep">
                    OUTS11 Partner
                  </span>
                  <h3 className="font-headline text-xl md:text-[22px] font-bold mt-2 leading-snug">
                    Great things happen with the right people.
                  </h3>
                </div>
                <CampusImage
                  src={STITCH_IMAGES.partnerMeetup}
                  alt="College students teaming up for a campus hackathon"
                  className="w-full h-44 rounded-xl"
                />
              </div>

              {/* Rent (with BOTH Rent an Item & List Your Item) */}
              <div className="lg:col-span-4 rounded-3xl bg-brand-lavender text-on-brand-lavender p-6 flex flex-col justify-between gap-4">
                <div>
                  <span className="font-bold text-xs uppercase text-brand-purple-deep">
                    OUTS11 Rent • Pilot
                  </span>
                  <h3 className="font-headline text-xl md:text-[22px] font-bold mt-2 leading-snug">
                    Need it for a day? Don&apos;t buy it.
                  </h3>
                </div>
                <CampusImage
                  src={STITCH_IMAGES.podcastAudioKit}
                  alt="Studio podcast mic, headphones, ring light, and calculator gear for rent"
                  className="w-full h-36 rounded-xl"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href="/dashboard?module=Rent"
                    className="px-3.5 py-2 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs hover:bg-brand-purple-deep transition-colors whitespace-nowrap"
                  >
                    Rent an Item
                  </Link>
                  <Link
                    href="/dashboard?create=Rent"
                    className="px-3.5 py-2 rounded-full bg-light-surface-container border border-light-outline text-light-on-surface font-bold text-xs hover:border-brand-purple transition-colors whitespace-nowrap"
                  >
                    List Your Item
                  </Link>
                </div>
              </div>

              {/* Ads */}
              <div className="lg:col-span-4 rounded-3xl bg-dark-surface-container border border-dark-outline text-dark-on-surface p-6 flex flex-col justify-between gap-4">
                <div>
                  <span className="font-bold text-xs uppercase text-brand-orange">
                    OUTS11 Ads • Sponsored
                  </span>
                  <h3 className="font-headline text-xl md:text-[22px] font-bold mt-2 leading-snug">
                    Bring your business closer to campus.
                  </h3>
                </div>
                <CampusImage
                  src={STITCH_IMAGES.adsCafe}
                  alt="Campus coffee shop and student workspace"
                  className="w-full h-36 rounded-xl"
                />
                <div className="flex items-center justify-between">
                  <span className="font-mono text-lg font-bold text-brand-orange tabular-nums">
                    ₹100 / day
                  </span>
                  <Link
                    href="/dashboard?ads=1"
                    className="text-xs font-bold text-brand-lavender hover:text-brand-orange transition-colors"
                  >
                    Promote on campus →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Opportunity Discovery */}
        <section id="discover" className="px-4 md:px-6 py-12 md:py-16 bg-light-surface">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-headline text-2xl md:text-[32px] font-bold text-light-on-surface">
                  Your next opportunity might be two benches away.
                </h2>
                <p className="text-sm font-medium text-light-on-surface-variant mt-1">
                  Example listings across categories. Transparent rupee pricing shown upfront.
                </p>
              </div>
              <span className="px-3.5 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs border border-light-outline">
                Example Previews
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {DISCOVER_EXAMPLES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreviewListing(item)}
                  className="text-left rounded-2xl border-2 border-light-outline bg-light-surface-container overflow-hidden flex flex-col justify-between hover:-translate-y-1 transition-transform cursor-pointer"
                >
                  <CampusImage src={item.image} alt={item.alt} className="w-full h-44" />
                  <div className="p-4 w-full flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-brand-purple-deep block truncate">
                        Example • {item.category}
                      </span>
                      <h3 className="text-base font-bold text-light-on-surface truncate">
                        {item.title}
                      </h3>
                    </div>
                    <span className="font-mono text-sm font-bold text-light-on-surface tabular-nums shrink-0">
                      {item.price}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Simple 3-Step & Compact Trust */}
        <section
          id="how"
          className="px-4 md:px-6 py-12 bg-brand-lavender border-y border-light-outline-variant"
        >
          <div className="max-w-[1280px] mx-auto grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-5 rounded-2xl bg-light-surface-container border-2 border-light-outline">
              <span className="font-mono text-xs font-bold text-brand-purple-deep">
                01 • EXPLORE
              </span>
              <h3 className="text-lg font-bold mt-1">Pick what you need</h3>
              <p className="text-sm font-medium text-light-on-surface-variant mt-1">
                Browse tasks, tutors, gear, or partners across your campus.
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-light-surface-container border-2 border-light-outline">
              <span className="font-mono text-xs font-bold text-brand-purple-deep">
                02 • VERIFY (18+)
              </span>
              <h3 className="text-lg font-bold mt-1">Connect safely</h3>
              <p className="text-sm font-medium text-light-on-surface-variant mt-1">
                College verification &amp; report/block tools keep every chat accountable.
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-light-surface-container border-2 border-light-outline">
              <span className="font-mono text-xs font-bold text-brand-purple-deep">
                03 • COMPLETE
              </span>
              <h3 className="text-lg font-bold mt-1">Transparent ₹ totals</h3>
              <p className="text-sm font-medium text-light-on-surface-variant mt-1">
                See exact fees before confirmation, with ₹0 fee on normal cancellations.
              </p>
            </div>
          </div>
        </section>

        {/* 6. Final CTA */}
        <section id="join" className="px-4 md:px-6 py-14 md:py-16 bg-brand-orange text-on-brand-orange">
          <div className="max-w-[1280px] mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
            <div>
              <h2 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
                College won&apos;t last forever. Make it count.
              </h2>
              <p className="text-base font-medium mt-2">
                Discover what your campus has to offer.
              </p>
            </div>
            <div className="flex flex-wrap gap-4 shrink-0">
              <Link
                href={user ? '/dashboard' : '/register'}
                className="px-7 py-4 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm hover:bg-brand-purple-deep transition-colors whitespace-nowrap"
              >
                {user ? 'Dashboard' : 'Sign Up'}
              </Link>
              <Link
                href="/dashboard"
                className="px-7 py-4 rounded-full bg-light-surface-container border-2 border-light-outline text-light-on-surface font-bold text-sm hover:bg-brand-lavender transition-colors whitespace-nowrap"
              >
                Explore Opportunities
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-brand-midnight text-on-brand-midnight px-6 pt-8 pb-24 text-xs">
        <div className="max-w-[1280px] mx-auto flex flex-wrap justify-between items-center gap-4">
          <span className="font-bold">OUTS11 • CyphrWeb</span>
          <div className="flex flex-wrap gap-5 text-brand-lavender">
            <Link
              href="/terms"
              className="font-bold text-on-brand-midnight hover:text-brand-orange transition-colors"
            >
              Terms &amp; Conditions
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
              Refund Policy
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
              Support Desk
            </Link>
            <button
              type="button"
              onClick={() => setActivePolicy('safety')}
              className="hover:text-brand-orange transition-colors cursor-pointer"
            >
              Safety &amp; Guidelines
            </button>
            <button
              type="button"
              onClick={() => setActivePolicy('grievance')}
              className="hover:text-brand-orange transition-colors cursor-pointer"
            >
              Grievance Support
            </button>
          </div>
        </div>
      </footer>

      {/* Sample Opportunity Preview Modal */}
      {previewListing && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewListing(null)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border-2 border-light-outline shadow-xl p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs">
                  Example • {previewListing.module}
                </span>
                <h3 className="font-headline text-[22px] font-bold mt-2">
                  {previewListing.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewListing(null)}
                aria-label="Close preview"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-light-on-surface-variant">{previewListing.avail}</p>
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2">
              <div className="flex justify-between text-sm">
                <span>Listed Price</span>
                <span className="font-mono font-bold tabular-nums">{previewListing.price}</span>
              </div>
              <div className="flex justify-between text-sm text-light-on-surface-variant">
                <span>Transparent Fee</span>
                <span className="font-mono tabular-nums">{previewListing.fee}</span>
              </div>
              <div className="flex justify-between text-base font-bold pt-2 border-t border-light-outline-variant">
                <span>Estimated Net</span>
                <span className="font-mono text-brand-purple tabular-nums">
                  {previewListing.net}
                </span>
              </div>
            </div>
            <Link
              href={`/dashboard?module=${previewListing.module}`}
              className="w-full py-3 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm text-center hover:bg-brand-purple-deep transition-colors"
            >
              Explore in Marketplace →
            </Link>
          </div>
        </div>
      )}

      {/* Policy Info Modal */}
      {activePolicy && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActivePolicy(null)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border-2 border-light-outline shadow-xl p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-xl font-bold">
                {POLICY_SUMMARIES[activePolicy].title}
              </h3>
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                aria-label="Close policy"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex flex-col gap-2.5 text-sm text-light-on-surface-variant">
              {POLICY_SUMMARIES[activePolicy].points.map((pt) => (
                <li key={pt} className="flex items-start gap-2">
                  <CheckCircle2
                    className="w-4 h-4 text-brand-purple shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setActivePolicy(null)}
              className="py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      <FeedbackWidget />
    </div>
  );
}
