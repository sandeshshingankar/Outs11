'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { useFirebase } from '@/components/FirebaseProvider';
import { STITCH_IMAGES } from '@/lib/marketplace-data';

export default function LoginPage() {
  const router = useRouter();
  const { signInGoogle, setGuestProfile } = useFirebase();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showResetHint, setShowResetHint] = useState(false);
  const [emailError, setEmailError] = useState(false);
  const [pwdError, setPwdError] = useState(false);
  const [authError, setAuthError] = useState('');
  const [loadingState, setLoadingState] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setAuthError('');
    setGoogleLoading(true);
    try {
      await signInGoogle();
      router.push('/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled.';
      setAuthError(
        msg.includes('popup-closed')
          ? 'Sign-in window closed. Please try again.'
          : 'Could not complete Google sign-in. You can also continue with email below.'
      );
      setGoogleLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const isEmailValid = Boolean(email.trim() && email.includes('@'));
    const isPwdValid = password.length >= 6;
    setEmailError(!isEmailValid);
    setPwdError(!isPwdValid);
    if (!isEmailValid || !isPwdValid) return;

    setLoadingState('submitting');
    const derivedName = email.split('@')[0].replace(/[._-]+/g, ' ');
    const prettyName = derivedName.charAt(0).toUpperCase() + derivedName.slice(1);
    setGuestProfile(prettyName, email.trim());

    setTimeout(() => {
      setLoadingState('done');
      setTimeout(() => {
        router.push('/dashboard');
      }, 500);
    }, 350);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      {/* Left Visual Showcase: Expressive Student Collage + Floating Marketplace Previews */}
      <aside className="lg:col-span-6 bg-brand-midnight text-on-brand-midnight p-8 lg:p-12 flex flex-col justify-between gap-8 relative overflow-hidden">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo href="/" size="md" variant="dark" />
          <span className="px-3 py-1 rounded-full bg-dark-surface-container border border-dark-outline font-bold text-xs text-brand-lavender whitespace-nowrap">
            Campus Economy
          </span>
        </div>

        {/* Compact Headline + Layered Student Collage */}
        <div className="flex flex-col gap-6 max-w-xl">
          <div className="flex flex-col gap-2">
            <span className="font-bold text-xs uppercase tracking-wider text-brand-orange">
              Earn. Learn. Rent. Connect.
            </span>
            <h1 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
              Your campus is waiting.
            </h1>
            <p className="text-sm font-medium text-dark-on-surface-variant text-balance">
              Pick up where you left off across student tasks, peer tutoring, gear rentals,
              and campus meetups.
            </p>
          </div>

          <div className="grid grid-cols-12 gap-4 items-end pt-2">
            <div className="col-span-7 relative">
              <div className="rounded-3xl overflow-hidden border border-dark-outline shadow-lg">
                <CampusImage
                  src={STITCH_IMAGES.studentCreator}
                  alt="Indian college student creator working on campus"
                  className="w-full h-56 sm:h-60"
                  priority
                />
              </div>
              <div className="float-slow absolute -bottom-3 -right-3 bg-light-surface-container text-light-on-surface rounded-2xl p-3 shadow-lg border border-light-outline max-w-[210px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-[11px]">
                    Sample • Tasks
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-brand-purple">
                    ₹1,000
                  </span>
                </div>
                <p className="text-sm font-bold mt-1.5">UI Wireframe Sprint</p>
              </div>
            </div>

            <div className="col-span-5 flex flex-col gap-3">
              <div className="float-delay bg-brand-purple text-on-brand-purple rounded-2xl p-3.5 shadow-md">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-[11px] uppercase">Sample • Learn</span>
                  <span className="font-mono text-xs font-bold tabular-nums">₹250/hr</span>
                </div>
                <p className="text-sm sm:text-base font-bold mt-1">Python 1:1 Peer Help</p>
              </div>
              <div className="rounded-3xl overflow-hidden border border-dark-outline shadow-md">
                <CampusImage
                  src={STITCH_IMAGES.designerPortrait}
                  alt="Indian student designer portrait"
                  className="w-full h-32"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-sm text-dark-on-surface-variant border-t border-dark-outline pt-4">
          <span>18+ verified student community</span>
          <span className="font-bold text-xs text-brand-lavender">DPDP 2023 aligned</span>
        </div>
      </aside>

      {/* Right Balanced Authentication Card */}
      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-light-surface">
        <div className="w-full max-w-md bg-light-surface-container border border-light-outline rounded-3xl shadow-lg p-7 lg:p-8 flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
              Log in to your account
            </h2>
            <p className="text-sm font-medium text-light-on-surface-variant text-balance">
              Access your saved opportunities, active bookings, and campus messages.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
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
            <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-light-on-surface-variant">
            <span className="h-px flex-1 bg-light-outline-variant" />
            <span>or sign in with email</span>
            <span className="h-px flex-1 bg-light-outline-variant" />
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold">
              {authError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
              <span>College or personal email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu.in"
                className="rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 text-sm font-medium bg-light-surface transition-colors"
              />
              {emailError && (
                <span className="text-error text-xs font-medium">
                  Please enter a valid email address.
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
              <span className="flex items-center justify-between">
                <span>Password</span>
                <button
                  type="button"
                  onClick={() => setShowResetHint((v) => !v)}
                  className="text-brand-purple hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple rounded cursor-pointer"
                >
                  Forgot password?
                </button>
              </span>
              <div className="relative flex items-center">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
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
              {pwdError && (
                <span className="text-error text-xs font-medium">
                  Password must be at least 6 characters.
                </span>
              )}
            </label>

            {showResetHint && (
              <div className="p-3 rounded-xl bg-brand-lavender text-on-brand-lavender text-xs font-medium">
                Use Continue with Google for cloud-synced student accounts, or enter any valid
                email and 6+ character password to explore your campus dashboard.
              </div>
            )}

            <button
              type="submit"
              disabled={loadingState !== 'idle'}
              className="group mt-1 w-full py-3.5 px-5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep hover:-translate-y-0.5 active:translate-y-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-purple transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80"
            >
              <span>
                {loadingState === 'submitting'
                  ? 'Unlocking...'
                  : loadingState === 'done'
                    ? 'Unlocked!'
                    : 'Unlock My Campus'}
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
                <span>Signed in. Opening your campus dashboard...</span>
              </div>
            )}
          </form>

          <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between text-sm">
            <span className="text-light-on-surface-variant">New to OUTS11?</span>
            <Link
              href="/register"
              className="font-bold text-brand-purple hover:underline inline-flex items-center gap-1"
            >
              <span>Start My Campus Journey</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
