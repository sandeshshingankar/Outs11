'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, PlayCircle, Presentation, ShieldCheck, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { useFirebase } from '@/components/FirebaseProvider';
import {
  GOAL_DETAILS,
  GoalKey,
  STITCH_IMAGES,
  TOUR_STEPS,
} from '@/lib/marketplace-data';

const ONBOARDING_CARDS: {
  key: GoalKey;
  pill: string;
  pillHighlight?: boolean;
  title: string;
  desc: string;
  cta: string;
  image?: string;
  imageAlt?: string;
}[] = [
  {
    key: 'earn',
    pill: 'Tasks',
    title: 'I want to earn.',
    desc: 'Complete design, coding, or campus tasks for clear rupee payouts.',
    cta: 'Find Paid Tasks',
    image: STITCH_IMAGES.videoEditing,
    imageAlt: 'Student editing video for a campus task',
  },
  {
    key: 'hire',
    pill: 'Post Task',
    title: 'I need something done.',
    desc: 'Post a 4-step task brief and compare verified student applicants.',
    cta: 'Post a Task',
    image: STITCH_IMAGES.reactDarkCode,
    imageAlt: 'Web application code on a developer laptop',
  },
  {
    key: 'learn',
    pill: 'Learn',
    title: 'I want to learn.',
    desc: 'Book 1:1 sessions with fellow students who aced the subject.',
    cta: 'Learn Something New',
    image: STITCH_IMAGES.learnTutoring,
    imageAlt: 'Peer tutoring session on campus',
  },
  {
    key: 'teach',
    pill: 'Peer Tutor',
    title: 'I want to teach.',
    desc: 'Host 1:1 peer sessions, set your hourly rate, and build your profile.',
    cta: 'Teach & Earn',
  },
  {
    key: 'partner',
    pill: 'Partner',
    title: 'I want to find my people.',
    desc: 'Find people who share your interests — movies, trips, sports, study, or projects.',
    cta: 'Find My People',
    image: STITCH_IMAGES.partnerMeetup,
    imageAlt: 'Students collaborating at a campus event',
  },
];

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextRaw = searchParams.get('next');
  const nextPathOnly = nextRaw ? nextRaw.split('?')[0] : '';
  const nextSafe =
    nextRaw &&
    nextRaw.startsWith('/') &&
    !nextRaw.startsWith('//') &&
    nextPathOnly !== '/login' &&
    nextPathOnly !== '/register' &&
    nextPathOnly !== '/onboarding'
      ? nextRaw
      : null;

  const { authReady, user, isEmailVerified, firstName, goals: savedGoals, profile, saveGoals } = useFirebase();
  const [selected, setSelected] = useState<GoalKey[] | null>(null);
  const [lastPicked, setLastPicked] = useState<GoalKey | null>(null);
  const [confirm18Plus, setConfirm18Plus] = useState<boolean | null>(null);
  const [consentError, setConsentError] = useState('');
  const [saving, setSaving] = useState(false);

  const [tourOpen, setTourOpen] = useState(false);
  const [tourIdx, setTourIdx] = useState(0);

  const activeSelected = selected ?? savedGoals;
  const effective18Plus = confirm18Plus ?? Boolean(profile?.verified18Plus);
  const effectiveLastPicked =
    lastPicked ?? (activeSelected.length ? activeSelected[activeSelected.length - 1] : null);

  const toggleGoal = (key: GoalKey) => {
    const base = selected ?? savedGoals;
    if (base.includes(key)) {
      const next = base.filter((item) => item !== key);
      setSelected(next);
      setLastPicked(next.length ? next[next.length - 1] : null);
    } else {
      const next = [...base, key];
      setSelected(next);
      setLastPicked(key);
    }
  };

  const handleContinue = async () => {
    if (!effective18Plus) {
      setConsentError('Please confirm you are 18+ and agree to OUTS11 community rules before continuing.');
      return;
    }
    setConsentError('');
    setSaving(true);
    try {
      await saveGoals(activeSelected, effective18Plus);
      if (nextSafe) {
        router.push(nextSafe);
        return;
      }
      const targetModule = effectiveLastPicked
        ? GOAL_DETAILS[effectiveLastPicked].targetFilter
        : 'All';
      router.push(`/dashboard?module=${targetModule}`);
    } catch (err) {
      setConsentError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save your preferences. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const activeDetail = effectiveLastPicked ? GOAL_DETAILS[effectiveLastPicked] : null;

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm font-bold text-light-on-surface-variant">
        Loading your campus onboarding...
      </div>
    );
  }

  if (!user || !isEmailVerified) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-light-surface text-light-on-surface">
        <div className="max-w-md w-full rounded-3xl bg-light-surface-container border border-light-outline p-6 shadow-md flex flex-col gap-4 text-center">
          <div className="mx-auto">
            <BrandLogo href="/" size="md" />
          </div>
          <h1 className="font-headline text-xl font-bold">
            {user ? 'Verify your email to continue' : 'Log in to save your campus goals'}
          </h1>
          <p className="text-sm text-light-on-surface-variant">
            {user
              ? 'Please finish verifying your email before saving your 18+ confirmation and campus feed preferences.'
              : 'Sign up or log in with a verified student account to personalize your OUTS11 feed.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/login?next=%2Fonboarding"
              className="min-h-[44px] px-5 py-2.5 rounded-full border border-light-outline font-bold text-sm inline-flex items-center justify-center hover:border-brand-purple"
            >
              Log In
            </Link>
            <Link
              href="/register?next=%2Fonboarding"
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm inline-flex items-center justify-center hover:bg-brand-purple-deep"
            >
              Sign Up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between gap-8 p-6 lg:p-10 max-w-[1200px] mx-auto">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <BrandLogo href="/" size="md" />

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setTourIdx(0);
              setTourOpen(true);
            }}
            className="px-4 py-2 rounded-full bg-light-surface-container border border-light-outline shadow-sm font-bold text-xs text-light-on-surface hover:border-brand-purple transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <PlayCircle className="w-4 h-4 text-brand-purple" aria-hidden="true" />
            <span>30s Interactive Tour</span>
          </button>
          <Link
            href={nextSafe || '/dashboard'}
            className="px-4 py-2 rounded-full font-bold text-xs text-light-on-surface-variant hover:text-brand-purple transition-colors whitespace-nowrap"
          >
            Skip for now →
          </Link>
        </div>
      </header>

      <main className="flex flex-col gap-6">
        <div className="flex flex-col gap-2 max-w-2xl">
          <span className="px-3 py-1 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs w-fit">
            Step 1 of 1 • Personalize your feed
          </span>
          <h1 className="font-display text-3xl md:text-[32px] font-bold text-light-on-surface">
            Hey, <span>{firstName}</span>! Pick your next move.
          </h1>
          <p className="text-sm font-medium text-light-on-surface-variant">
            Select one or more goals to tailor your campus marketplace. You can verify your
            college ID anytime inside your profile before applying or publishing paid work.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {ONBOARDING_CARDS.map((card) => {
            const isSelected = activeSelected.includes(card.key);
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleGoal(card.key)}
                className={`group text-left rounded-3xl p-5 flex flex-col justify-between gap-4 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-brand-lavender ring-2 ring-brand-purple border border-brand-purple shadow-md'
                    : 'bg-light-surface-container border border-light-outline shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-3 w-full">
                  {card.image ? (
                    <div className="w-16 h-16 rounded-2xl overflow-hidden border border-light-outline-variant shrink-0">
                      <CampusImage
                        src={card.image}
                        alt={card.imageAlt || card.title}
                        className="w-16 h-16"
                        sizes="64px"
                      />
                    </div>
                  ) : (
                    <span className="w-16 h-16 rounded-2xl bg-brand-orange text-on-brand-orange grid place-items-center shrink-0">
                      <Presentation className="w-7 h-7" aria-hidden="true" />
                    </span>
                  )}

                  <span
                    className={`px-2.5 py-1 rounded-full font-bold text-xs whitespace-nowrap ${
                      card.pillHighlight && !isSelected
                        ? 'bg-brand-orange text-on-brand-orange'
                        : isSelected
                          ? 'bg-brand-purple text-on-brand-purple'
                          : 'bg-brand-lavender text-on-brand-lavender'
                    }`}
                  >
                    {isSelected ? 'Selected ✓' : card.pill}
                  </span>
                </div>

                <div>
                  <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
                    {card.title}
                  </h2>
                  <p className="text-sm font-medium text-light-on-surface-variant mt-1">
                    {card.desc}
                  </p>
                </div>

                <span className="font-bold text-sm text-brand-purple inline-flex items-center gap-1">
                  <span>{card.cta}</span>
                  <ArrowRight
                    className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </button>
            );
          })}
        </div>

        {/* 18+ Explicit Eligibility Gate (separate from college ID verification) */}
        <section className="rounded-3xl bg-light-surface-container border border-light-outline p-5 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <span className="text-sm font-bold text-light-on-surface">
                18+ Eligibility &amp; Student Verification Policy
              </span>
              <p className="text-xs font-medium text-light-on-surface-variant">
                Google login only authenticates your account—it does not verify your college student
                status. Submit your College ID in Profile Verification when ready to transact.
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-sm font-semibold text-light-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={effective18Plus}
              onChange={(e) => {
                setConfirm18Plus(e.target.checked);
                if (e.target.checked) setConsentError('');
              }}
              className="mt-0.5 rounded border-light-outline text-brand-purple focus:ring-brand-purple shrink-0"
            />
            <span>
              I confirm I am 18+ years old and agree to OUTS11&apos;s community safety, anti-cheating,
              and Privacy Policy.
            </span>
          </label>
          {consentError && <p className="text-xs font-bold text-error">{consentError}</p>}
        </section>

        <section className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex flex-col gap-1.5">
            <span className="font-bold text-xs text-brand-orange uppercase">
              {activeDetail ? activeDetail.eyebrow : 'Tap any card above to preview'}
            </span>
            <h3 className="font-headline text-[22px] font-bold">
              {activeDetail
                ? activeDetail.title
                : 'Your personalized campus feed is one tap away.'}
            </h3>
            <p className="text-sm font-medium text-dark-on-surface-variant">
              {activeDetail
                ? activeDetail.desc
                : 'We will tailor your dashboard recommendations, quick actions, and live listings based on what you pick.'}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleContinue}
            className="shrink-0 px-6 py-3.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm hover:bg-brand-purple-deep transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 whitespace-nowrap"
          >
            <span>
              {saving
                ? 'Saving goals...'
                : activeDetail
                  ? activeDetail.cta
                  : 'Discover Opportunities'}
            </span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-light-outline-variant">
        <span className="text-sm font-medium text-light-on-surface-variant tabular-nums">
          {activeSelected.length} goal{activeSelected.length === 1 ? '' : 's'} selected • Status:{' '}
          {profile?.studentVerificationStatus || 'unverified'} student
        </span>
        <button
          type="button"
          onClick={handleContinue}
          className="font-bold text-sm text-brand-purple hover:underline cursor-pointer"
        >
          Go to Student Dashboard →
        </button>
      </footer>

      {tourOpen && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setTourOpen(false)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs tabular-nums">
                Step {tourIdx + 1} of {TOUR_STEPS.length}
              </span>
              <button
                type="button"
                onClick={() => setTourOpen(false)}
                aria-label="Close tour"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <h3 className="font-headline text-[22px] font-bold">
              {TOUR_STEPS[tourIdx].title}
            </h3>
            <p className="text-sm font-medium text-light-on-surface-variant mt-2">
              {TOUR_STEPS[tourIdx].body}
            </p>
            <div className="flex items-center justify-between mt-6 pt-4 border-t border-light-outline-variant">
              <button
                type="button"
                onClick={() => tourIdx > 0 && setTourIdx((i) => i - 1)}
                disabled={tourIdx === 0}
                className="font-bold text-xs text-light-on-surface-variant hover:text-light-on-surface disabled:opacity-40 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (tourIdx < TOUR_STEPS.length - 1) setTourIdx((i) => i + 1);
                  else setTourOpen(false);
                }}
                className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs hover:bg-brand-purple-deep transition-colors cursor-pointer"
              >
                {tourIdx === TOUR_STEPS.length - 1 ? 'Done ✓' : 'Next →'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm font-bold">Loading onboarding...</div>}>
      <OnboardingContent />
    </Suspense>
  );
}
