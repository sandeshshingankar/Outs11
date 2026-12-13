'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { useFirebase } from '@/components/FirebaseProvider';
import { POLICY_SUMMARIES, STITCH_IMAGES } from '@/lib/marketplace-data';

export default function RegisterPage() {
  const router = useRouter();
  const { signInGoogle, setGuestProfile } = useFirebase();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState({
    name: false,
    email: false,
    pwd: false,
    agree: false,
  });
  const [authError, setAuthError] = useState('');
  const [loadingState, setLoadingState] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [policyModal, setPolicyModal] = useState<keyof typeof POLICY_SUMMARIES | null>(null);

  const getStrength = (val: string) => {
    if (!val) return { label: 'Min 8 characters', cls: 'text-light-on-surface-variant' };
    if (val.length >= 10) return { label: 'Strong', cls: 'text-success' };
    if (val.length >= 8) return { label: 'Good', cls: 'text-brand-purple' };
    return { label: `${8 - val.length} more needed`, cls: 'text-warning' };
  };

  const strength = getStrength(password);

  const handleGoogleSignup = async () => {
    setAuthError('');
    setGoogleLoading(true);
    try {
      await signInGoogle();
      router.push('/onboarding');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-up was cancelled.';
      setAuthError(
        msg.includes('popup-closed')
          ? 'Sign-up window closed. Please try again.'
          : 'Could not complete Google sign-up. You can also register below.'
      );
      setGoogleLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const nextErrors = {
      name: !fullName.trim(),
      email: !email.trim() || !email.includes('@'),
      pwd: password.length < 8,
      agree: !agreed,
    };
    setErrors(nextErrors);

    if (nextErrors.name || nextErrors.email || nextErrors.pwd || nextErrors.agree) {
      return;
    }

    setLoadingState('submitting');
    setGuestProfile(fullName.trim(), email.trim());

    setTimeout(() => {
      setLoadingState('done');
      setTimeout(() => {
        router.push('/onboarding');
      }, 500);
    }, 350);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      {/* Left Visual Showcase */}
      <aside className="lg:col-span-6 bg-brand-purple text-on-brand-purple p-8 lg:p-12 flex flex-col justify-between gap-8 relative overflow-hidden">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo href="/" size="md" variant="register" />
          <span className="px-3 py-1 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs whitespace-nowrap">
            Takes under 60s
          </span>
        </div>

        <div className="flex flex-col gap-6 max-w-xl">
          <div className="flex flex-col gap-2">
            <span className="font-bold text-xs uppercase tracking-wider text-brand-lavender">
              Earn. Learn. Rent. Connect.
            </span>
            <h1 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
              Your campus era starts here.
            </h1>
            <p className="text-sm font-medium text-brand-lavender text-balance">
              Explore tasks, peer tutoring, gear rentals, and campus partners with one account.
              Verify your college ID only when you are ready to transact.
            </p>
          </div>

          <div className="grid grid-cols-12 gap-4 items-center pt-1">
            <div className="col-span-7 relative">
              <div className="rounded-3xl overflow-hidden shadow-lg border border-brand-lavender/40">
                <CampusImage
                  src={STITCH_IMAGES.campusCollab}
                  alt="Adult Indian college students collaborating on campus"
                  className="w-full h-56"
                  priority
                />
              </div>
              <div className="float-slow absolute -bottom-3 -right-3 bg-brand-midnight text-on-brand-midnight rounded-2xl p-3 shadow-lg max-w-[200px]">
                <span className="font-bold text-[11px] text-brand-orange uppercase">
                  Sample • Rent Pilot
                </span>
                <p className="text-sm font-bold mt-0.5">Sony Mirrorless + 50mm</p>
                <span className="font-mono text-sm font-bold tabular-nums text-brand-lavender">
                  ₹250/day
                </span>
              </div>
            </div>

            <div className="col-span-5 flex flex-col gap-3">
              <div className="bg-light-surface-container text-light-on-surface rounded-2xl p-3.5 shadow-md">
                <span className="font-bold text-[11px] text-brand-purple uppercase">
                  What happens next?
                </span>
                <p className="text-sm font-bold mt-1">
                  Pick your campus goals in 10 seconds.
                </p>
              </div>
              <div className="rounded-3xl overflow-hidden shadow-md border border-brand-lavender/40">
                <CampusImage
                  src={STITCH_IMAGES.partnerMeetup}
                  alt="Indian students connecting for a campus meetup"
                  className="w-full h-32"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-sm text-brand-lavender border-t border-brand-lavender/30 pt-4">
          <span>Minimal data collected</span>
          <span className="font-bold text-xs">DPDP 2023 aligned privacy</span>
        </div>
      </aside>

      {/* Right Registration Form */}
      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-light-surface">
        <div className="w-full max-w-md bg-light-surface-container border border-light-outline rounded-3xl shadow-lg p-7 lg:p-8 flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
              Create your student account
            </h2>
            <p className="text-sm font-medium text-light-on-surface-variant">
              No unnecessary permissions. Free to explore.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignup}
            disabled={googleLoading}
            className="w-full py-3 px-5 rounded-full bg-light-surface border-2 border-light-outline text-light-on-surface font-bold text-sm hover:border-brand-purple hover:bg-brand-lavender/30 transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-brand-purple" aria-hidden="true" />
            ) : (
              <span className="w-5 h-5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-extrabold grid place-items-center">
                G
              </span>
            )}
            <span>{googleLoading ? 'Creating account...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-light-on-surface-variant">
            <span className="h-px flex-1 bg-light-outline-variant" />
            <span>or create with email</span>
            <span className="h-px flex-1 bg-light-outline-variant" />
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold">
              {authError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
              <span>Full name</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className="rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 text-sm font-medium bg-light-surface transition-colors"
              />
              {errors.name && (
                <span className="text-error text-xs font-medium">Please enter your name.</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
              <span>Email address</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu.in"
                className="rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 text-sm font-medium bg-light-surface transition-colors"
              />
              {errors.email && (
                <span className="text-error text-xs font-medium">
                  Please enter a valid email address.
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
              <span className="flex items-center justify-between">
                <span>Create password</span>
                <span className={`text-xs font-bold ${strength.cls}`}>{strength.label}</span>
              </span>
              <div className="relative flex items-center">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 pr-11 text-sm font-medium bg-light-surface transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 text-light-on-surface-variant hover:text-light-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple rounded cursor-pointer"
                >
                  {showPwd ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.pwd && (
                <span className="text-error text-xs font-medium">
                  Password must be at least 8 characters.
                </span>
              )}
            </label>

            <label className="flex items-start gap-2.5 text-sm text-light-on-surface-variant pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5 rounded border border-light-outline text-brand-purple focus:ring-brand-purple shrink-0"
              />
              <span>
                I confirm I am 18+ and agree to the{' '}
                <button
                  type="button"
                  onClick={() => setPolicyModal('fees')}
                  className="text-brand-purple font-semibold hover:underline cursor-pointer"
                >
                  Terms
                </button>
                ,{' '}
                <button
                  type="button"
                  onClick={() => setPolicyModal('privacy')}
                  className="text-brand-purple font-semibold hover:underline cursor-pointer"
                >
                  Privacy Policy
                </button>
                , and{' '}
                <button
                  type="button"
                  onClick={() => setPolicyModal('safety')}
                  className="text-brand-purple font-semibold hover:underline cursor-pointer"
                >
                  Guidelines
                </button>
                .
              </span>
            </label>
            {errors.agree && (
              <span className="text-error text-xs font-medium">
                Please confirm you are 18+ and accept the terms.
              </span>
            )}

            <button
              type="submit"
              disabled={loadingState !== 'idle'}
              className="group mt-1 w-full py-3.5 px-5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm shadow-sm hover:bg-brand-purple hover:-translate-y-0.5 active:translate-y-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-purple transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80"
            >
              <span>
                {loadingState === 'submitting'
                  ? 'Creating account...'
                  : loadingState === 'done'
                    ? 'Ready!'
                    : 'Start My Campus Journey'}
              </span>
              {loadingState === 'submitting' ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight
                  className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              )}
            </button>

            {loadingState === 'done' && (
              <div className="p-3 rounded-xl bg-success-soft text-on-success-soft font-bold text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Account created. Personalizing your campus...</span>
              </div>
            )}
          </form>

          <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between text-sm">
            <span className="text-light-on-surface-variant">Already have an account?</span>
            <Link
              href="/login"
              className="font-bold text-brand-purple hover:underline inline-flex items-center gap-1"
            >
              <span>Unlock My Campus</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </main>

      {policyModal && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border-2 border-light-outline shadow-xl p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-xl font-bold">
                {POLICY_SUMMARIES[policyModal].title}
              </h3>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                aria-label="Close"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex flex-col gap-2.5 text-sm text-light-on-surface-variant">
              {POLICY_SUMMARIES[policyModal].points.map((pt) => (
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
              onClick={() => setPolicyModal(null)}
              className="py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
