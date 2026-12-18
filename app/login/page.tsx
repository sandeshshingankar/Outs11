'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { useFirebase } from '@/components/FirebaseProvider';
import { AuthFlowError } from '@/lib/auth-errors';
import { STITCH_IMAGES } from '@/lib/marketplace-data';

function getSafeRedirect(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  const pathOnly = raw.split('?')[0];
  if (pathOnly === '/login' || pathOnly === '/register') return null;
  return raw;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath =
    getSafeRedirect(searchParams.get('next')) ||
    getSafeRedirect(searchParams.get('redirect'));
  const urlMode = searchParams.get('mode') === 'forgot' ? 'forgot' : 'login';

  const {
    user,
    authReady,
    isEmailVerified,
    profile,
    signInGoogle,
    signInEmail,
    sendPasswordReset,
    resendVerificationEmail,
    reloadCurrentUser,
    logOut,
    reportAuthError,
    clearAuthError,
  } = useFirebase();

  const [modeOverride, setModeOverride] = useState<'login' | 'forgot' | null>(null);
  const mode = modeOverride ?? urlMode;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [emailError, setEmailError] = useState(false);
  const [pwdError, setPwdError] = useState(false);
  const [infoMsg, setInfoMsg] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState<'idle' | 'checking' | 'resending'>('idle');
  const [loadingState, setLoadingState] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);

  // Forgot-password state
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [slowNetworkHint, setSlowNetworkHint] = useState(false);

  const hasNavigatedRef = useRef(false);

  const routeAfterAuth = useCallback(
    (needsOnboarding: boolean) => {
      if (hasNavigatedRef.current) return;
      hasNavigatedRef.current = true;
      if (needsOnboarding) {
        router.push(nextPath ? `/onboarding?next=${encodeURIComponent(nextPath)}` : '/onboarding');
      } else {
        router.push(nextPath || '/dashboard');
      }
    },
    [nextPath, router]
  );

  // Seamless session & Google redirect completion
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || !profile) return;
    const needsOnboarding = profile.goals.length === 0 || !profile.verified18Plus;
    routeAfterAuth(needsOnboarding);
  }, [authReady, user, isEmailVerified, profile, routeAfterAuth]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const isAnyBusy =
    loadingState === 'submitting' ||
    googleLoading ||
    resetLoading ||
    verifyBusy !== 'idle';

  useEffect(() => {
    if (!isAnyBusy) {
      const clearTimer = window.setTimeout(() => setSlowNetworkHint(false), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const slowTimer = window.setTimeout(() => setSlowNetworkHint(true), 4000);
    return () => window.clearTimeout(slowTimer);
  }, [isAnyBusy]);

  const handleGoogleLogin = async () => {
    clearAuthError();
    setInfoMsg('');
    setGoogleLoading(true);
    try {
      const res = await signInGoogle({ preferRedirectOnBlock: false });
      routeAfterAuth(res.isNewUser);
    } catch {
      // AuthErrorDialog already triggered by signInGoogle
      setGoogleLoading(false);
    }
  };

  const handleSendResetLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    clearAuthError();
    setInfoMsg('');
    const clean = email.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setEmailError(true);
      reportAuthError(new AuthFlowError('invalid_email'), 'reset');
      return;
    }
    setEmailError(false);
    setResetLoading(true);
    try {
      await sendPasswordReset(clean);
      setResetSent(true);
      setResendCooldown(60);
      setInfoMsg(
        'If an account exists for that email, a reset link is on the way. Check spam too. Used Google before? Sign in with Continue with Google.'
      );
    } catch (err) {
      reportAuthError(err, 'reset');
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendVerification = async () => {
    clearAuthError();
    setVerifyBusy('resending');
    try {
      await resendVerificationEmail();
      setInfoMsg(
        `Verification link sent to ${user?.email || email.trim() || 'your email'}. Check spam or promotions too.`
      );
    } catch (err) {
      reportAuthError(err, 'resend');
    } finally {
      setVerifyBusy('idle');
    }
  };

  const handleCheckVerified = async () => {
    clearAuthError();
    setVerifyBusy('checking');
    try {
      const ok = await reloadCurrentUser();
      if (ok) {
        routeAfterAuth(!profile?.verified18Plus || (profile?.goals?.length || 0) === 0);
      } else {
        reportAuthError(new AuthFlowError('email_unverified'), 'verify');
      }
    } catch (err) {
      reportAuthError(err, 'verify');
    } finally {
      setVerifyBusy('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setInfoMsg('');
    setNeedsVerification(false);

    const isEmailValid = Boolean(email.trim() && email.includes('@'));
    const isPwdValid = password.length >= 6;
    setEmailError(!isEmailValid);
    setPwdError(!isPwdValid);
    if (!isEmailValid || !isPwdValid) return;

    setLoadingState('submitting');
    try {
      const res = await signInEmail(email, password);
      if (!res.user.emailVerified) {
        setLoadingState('idle');
        setNeedsVerification(true);
        setInfoMsg(
          'Your email is not verified yet. Please click the verification link in your inbox before continuing.'
        );
        return;
      }
      setLoadingState('done');
      routeAfterAuth(res.isNewUser);
    } catch (err) {
      setLoadingState('idle');
      reportAuthError(err, 'login');
    }
  };

  const hasUnverifiedSession = Boolean(authReady && user && !isEmailVerified);
  const showVerificationBox = needsVerification || hasUnverifiedSession;
  const verificationEmailLabel = user?.email || email.trim();

  if (mode === 'forgot') {
    return (
      <div className="w-full max-w-md bg-light-surface-container border border-light-outline rounded-3xl shadow-lg p-7 lg:p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => {
              setModeOverride('login');
              clearAuthError();
              setInfoMsg('');
              setResetSent(false);
            }}
            className="self-start inline-flex items-center gap-1.5 min-h-[44px] text-xs font-bold text-brand-purple hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Return to Log In</span>
          </button>
          <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
            Reset your password
          </h2>
          <p className="text-sm font-medium text-light-on-surface-variant">
            Enter your account email to receive a reset link. Originally signed in with Google? Use Continue with Google instead.
          </p>
        </div>

        {infoMsg && (
          <div className="p-3.5 rounded-xl bg-brand-lavender text-on-brand-lavender text-xs font-bold flex items-start gap-2">
            <MailCheck className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
            <span>{infoMsg}</span>
          </div>
        )}

        <form onSubmit={handleSendResetLink} className="flex flex-col gap-4" noValidate>
          <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
            <span>Email address</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@college.edu.in"
              className="min-h-[44px] rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 text-sm font-medium bg-light-surface transition-colors"
            />
            {emailError && (
              <span className="text-error text-xs font-medium">
                Please enter a valid email address.
              </span>
            )}
          </label>

          <button
            type="submit"
            disabled={resetLoading || (resetSent && resendCooldown > 0)}
            className="w-full min-h-[44px] py-3 px-5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {resetLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>
              {resetLoading
                ? 'Sending link...'
                : resetSent
                  ? resendCooldown > 0
                    ? `Resend Reset Link (${resendCooldown}s)`
                    : 'Resend Reset Link'
                  : 'Send Reset Link'}
            </span>
          </button>
        </form>

        <div className="flex items-center gap-3 text-xs text-light-on-surface-variant">
          <span className="h-px flex-1 bg-light-outline-variant" />
          <span>or</span>
          <span className="h-px flex-1 bg-light-outline-variant" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={googleLoading}
          className="w-full min-h-[44px] py-3 px-5 rounded-full bg-light-surface border-2 border-light-outline text-light-on-surface font-bold text-sm hover:border-brand-purple hover:bg-brand-lavender/30 transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
        >
          {googleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-brand-purple" aria-hidden="true" />
          ) : (
            <GoogleMark />
          )}
          <span>Continue with Google</span>
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md bg-light-surface-container border border-light-outline rounded-3xl shadow-lg p-7 lg:p-8 flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
          Log in to your account
        </h2>
        <p className="text-sm font-medium text-light-on-surface-variant text-balance">
          Access your campus tasks, bookings, and messages.
        </p>
      </div>

      <button
        type="button"
        onClick={handleGoogleLogin}
        disabled={googleLoading}
        className="w-full min-h-[44px] py-3 px-5 rounded-full bg-light-surface border-2 border-light-outline text-light-on-surface font-bold text-sm hover:border-brand-purple hover:bg-brand-lavender/30 transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
      >
        {googleLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-brand-purple" aria-hidden="true" />
        ) : (
          <GoogleMark />
        )}
        <span>{googleLoading ? 'Signing in with Google...' : 'Continue with Google'}</span>
      </button>

      <div className="flex items-center gap-3 text-xs text-light-on-surface-variant">
        <span className="h-px flex-1 bg-light-outline-variant" />
        <span>or sign in with email</span>
        <span className="h-px flex-1 bg-light-outline-variant" />
      </div>

      {(showVerificationBox || infoMsg) && (
        <div className="p-3.5 rounded-xl bg-brand-lavender text-on-brand-lavender text-xs font-bold flex flex-col gap-2.5">
          <div className="flex items-start gap-2">
            <MailCheck className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {infoMsg ||
                `Your email${verificationEmailLabel ? ` (${verificationEmailLabel})` : ''} is not verified yet. Open the verification link in your inbox, then continue below.`}
            </span>
          </div>
          {showVerificationBox && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              <button
                type="button"
                disabled={verifyBusy !== 'idle'}
                onClick={handleResendVerification}
                className="min-h-[36px] px-3 py-1 rounded-full bg-brand-purple text-on-brand-purple text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {verifyBusy === 'resending' ? 'Sending...' : 'Resend Verification Email'}
              </button>
              <button
                type="button"
                disabled={verifyBusy !== 'idle'}
                onClick={handleCheckVerified}
                className="min-h-[36px] px-3 py-1 rounded-full bg-light-surface border border-light-outline text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {verifyBusy === 'checking' ? 'Checking...' : 'I Verified — Continue'}
              </button>
              {hasUnverifiedSession && (
                <button
                  type="button"
                  onClick={() => void logOut()}
                  className="min-h-[36px] px-3 py-1 rounded-full text-[11px] font-bold text-light-on-surface-variant hover:underline cursor-pointer"
                >
                  Use different email
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-1.5 text-xs font-bold text-light-on-surface">
          <span>Email address</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@college.edu.in"
            className="min-h-[44px] rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 text-sm font-medium bg-light-surface transition-colors"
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
              onClick={() => {
                setModeOverride('forgot');
                clearAuthError();
                setInfoMsg('');
                setEmailError(false);
                setResetSent(false);
              }}
              className="py-1 text-brand-purple hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple rounded cursor-pointer"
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
              className="w-full min-h-[44px] rounded-lg border border-light-outline focus:border-brand-purple focus:ring-2 focus:ring-brand-lavender focus:outline-none px-3.5 py-2.5 pr-11 text-sm font-medium bg-light-surface transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
              className="absolute right-2 p-2 text-light-on-surface-variant hover:text-light-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple rounded cursor-pointer"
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

        <button
          type="submit"
          disabled={loadingState !== 'idle'}
          className="group mt-1 w-full min-h-[44px] py-3.5 px-5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80"
        >
          <span>
            {loadingState === 'submitting'
              ? 'Logging in...'
              : loadingState === 'done'
                ? 'Logged in!'
                : 'Log In'}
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
            <span>Authenticated. Redirecting...</span>
          </div>
        )}

        {slowNetworkHint && isAnyBusy && (
          <p className="text-xs font-medium text-light-on-surface-variant text-center">
            Taking longer than usual — slow connections can take a few extra seconds.
          </p>
        )}
      </form>

      <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between text-sm">
        <span className="text-light-on-surface-variant">New to OUTS11?</span>
        <Link
          href={nextPath ? `/register?next=${encodeURIComponent(nextPath)}` : '/register'}
          className="font-bold text-brand-purple hover:underline inline-flex items-center gap-1"
        >
          <span>Sign Up</span>
          <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      <aside className="lg:col-span-6 bg-brand-midnight text-on-brand-midnight p-8 lg:p-12 flex flex-col justify-between gap-8 relative overflow-hidden">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo href="/" size="md" variant="dark" />
          <span className="px-3 py-1 rounded-full bg-dark-surface-container border border-dark-outline font-bold text-xs text-brand-lavender whitespace-nowrap">
            Campus Economy
          </span>
        </div>

        <div className="flex flex-col gap-6 max-w-xl">
          <div className="flex flex-col gap-2">
            <span className="font-bold text-xs uppercase tracking-wider text-brand-orange">
              Earn. Learn. Connect.
            </span>
            <h1 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
              Your campus is waiting.
            </h1>
            <p className="text-sm font-medium text-dark-on-surface-variant text-balance">
              Pick up where you left off across student tasks, peer tutoring, 
              and campus meetups.
            </p>
          </div>

          <div className="grid grid-cols-12 gap-4 items-end pt-2">
            <div className="col-span-7 relative">
              <div className="rounded-3xl overflow-hidden border border-dark-outline shadow-lg">
                <CampusImage
                  src={STITCH_IMAGES.figmaWireframe}
                  alt="Student designers reviewing UI wireframe sprints on laptop and paper"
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
                  src={STITCH_IMAGES.pythonStudy}
                  alt="Student studying Python algorithms with laptop and spiral notebook"
                  className="w-full h-32"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-sm text-dark-on-surface-variant border-t border-dark-outline pt-4">
          <span>18+ verified student community</span>
          <span className="font-bold text-xs text-brand-lavender">Minimal data practices</span>
        </div>
      </aside>

      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-light-surface">
        <Suspense fallback={<div className="text-sm font-bold">Loading sign-in...</div>}>
          <LoginFormContent />
        </Suspense>
      </main>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.78 24c0-1.6.27-3.14.76-4.59l-7.98-6.19A23.97 23.97 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}
