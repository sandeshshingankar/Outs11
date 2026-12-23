'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { useFirebase } from '@/components/FirebaseProvider';
import { AuthFlowError } from '@/lib/auth-errors';
import { POLICY_SUMMARIES, STITCH_IMAGES } from '@/lib/marketplace-data';

function getSafeRedirect(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  const pathOnly = raw.split('?')[0];
  if (pathOnly === '/login' || pathOnly === '/register') return null;
  return raw;
}

function RegisterFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath =
    getSafeRedirect(searchParams.get('next')) ||
    getSafeRedirect(searchParams.get('redirect'));

  const {
    user,
    authReady,
    isEmailVerified,
    profile,
    signInGoogle,
    registerEmail,
    reloadCurrentUser,
    resendVerificationEmail,
    logOut,
    reportAuthError,
    clearAuthError,
  } = useFirebase();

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
  const [verifyNotice, setVerifyNotice] = useState('');
  const [verifyBusy, setVerifyBusy] = useState<'idle' | 'checking' | 'resending'>('idle');
  const [loadingState, setLoadingState] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [slowNetworkHint, setSlowNetworkHint] = useState(false);
  const [policyModal, setPolicyModal] = useState<keyof typeof POLICY_SUMMARIES | null>(null);

  const hasNavigatedRef = useRef(false);

  const getStrength = (val: string) => {
    if (!val) return { label: 'Min 8 characters', cls: 'text-light-on-surface-variant' };
    if (val.length >= 10) return { label: 'Strong', cls: 'text-success' };
    if (val.length >= 8) return { label: 'Good', cls: 'text-brand-purple' };
    return { label: `${8 - val.length} more needed`, cls: 'text-warning' };
  };

  const strength = getStrength(password);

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

  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || !profile) return;
    routeAfterAuth(profile.goals.length === 0 || !profile.verified18Plus);
  }, [authReady, user, isEmailVerified, profile, routeAfterAuth]);

  const isAnyBusy =
    loadingState === 'submitting' || googleLoading || verifyBusy !== 'idle';

  useEffect(() => {
    if (!isAnyBusy) {
      const clearTimer = window.setTimeout(() => setSlowNetworkHint(false), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const slowTimer = window.setTimeout(() => setSlowNetworkHint(true), 4000);
    return () => window.clearTimeout(slowTimer);
  }, [isAnyBusy]);

  const handleGoogleSignup = async () => {
    clearAuthError();
    setVerifyNotice('');
    setGoogleLoading(true);
    try {
      const res = await signInGoogle({
        confirm18Plus: agreed,
        preferRedirectOnBlock: false,
      });
      routeAfterAuth(res.isNewUser);
    } catch {
      // AuthErrorDialog already triggered by signInGoogle
      setGoogleLoading(false);
    }
  };

  const handleCheckVerified = async () => {
    clearAuthError();
    setVerifyBusy('checking');
    try {
      const ok = await reloadCurrentUser();
      if (ok) {
        routeAfterAuth(true);
      } else {
        reportAuthError(new AuthFlowError('email_unverified'), 'verify');
      }
    } catch (err) {
      reportAuthError(err, 'verify');
    } finally {
      setVerifyBusy('idle');
    }
  };

  const handleResendVerification = async () => {
    clearAuthError();
    setVerifyBusy('resending');
    try {
      await resendVerificationEmail();
      setVerifyNotice(
        `Verification link resent to ${user?.email || email.trim() || 'your email'}. Check spam or promotions too.`
      );
    } catch (err) {
      reportAuthError(err, 'resend');
    } finally {
      setVerifyBusy('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setVerifyNotice('');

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
    try {
      const { user: createdUser, verificationSent } = await registerEmail({
        fullName,
        email,
        password,
        confirm18Plus: agreed,
      });
      setLoadingState('done');
      if (createdUser.emailVerified) {
        routeAfterAuth(true);
      } else {
        setVerifyNotice(
          verificationSent
            ? `Verification link sent to ${email.trim()}. Click the link in your inbox, then tap "I Verified — Continue" below. Note: Google Sign-In works immediately without waiting for email links.`
            : 'Account created. Please verify your email before continuing.'
        );
      }
    } catch (err) {
      setLoadingState('idle');
      reportAuthError(err, 'register');
    }
  };

  const hasUnverifiedSession = Boolean(authReady && user && !isEmailVerified);
  const showVerificationBox = Boolean(verifyNotice || hasUnverifiedSession);
  const verificationEmailLabel = user?.email || email.trim();

  return (
    <>
      <div className="w-full max-w-md bg-white border-2 border-[#191522] rounded-3xl shadow-[6px_6px_0_#191522] p-7 lg:p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-[24px] font-extrabold text-[#191522]">
            Create your student account
          </h2>
          <p className="text-sm font-medium text-[#191522]/75">
            Google sign-in authenticates your account. Separate college ID verification happens before transacting.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGoogleSignup}
          disabled={googleLoading}
          className="w-full py-3 px-5 rounded-full bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-[#191522] font-bold text-sm hover:bg-[#EDE2FF] transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
        >
          {googleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-brand-purple" aria-hidden="true" />
          ) : (
            <GoogleMark />
          )}
          <span>{googleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
        </button>

        <div className="flex items-center gap-3 text-xs text-light-on-surface-variant">
          <span className="h-px flex-1 bg-light-outline-variant" />
          <span>or create with email</span>
          <span className="h-px flex-1 bg-light-outline-variant" />
        </div>

        {showVerificationBox && (
          <div className="p-3.5 rounded-xl bg-brand-lavender text-on-brand-lavender text-xs font-bold flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <MailCheck className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {verifyNotice ||
                  `Your account${verificationEmailLabel ? ` (${verificationEmailLabel})` : ''} is waiting for email verification. Click the verification link in your inbox, then tap Continue below.`}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={verifyBusy !== 'idle'}
                onClick={handleCheckVerified}
                className="min-h-[36px] px-3 py-1 rounded-full bg-brand-purple text-on-brand-purple text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {verifyBusy === 'checking' ? 'Checking...' : 'I Verified — Continue'}
              </button>
              <button
                type="button"
                disabled={verifyBusy !== 'idle'}
                onClick={handleResendVerification}
                className="min-h-[36px] px-3 py-1 rounded-full bg-light-surface border border-light-outline text-[11px] font-bold cursor-pointer disabled:opacity-60"
              >
                {verifyBusy === 'resending' ? 'Sending...' : 'Resend Link'}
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
              <Link
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-brand-purple font-semibold hover:underline"
              >
                Terms
              </Link>
              ,{' '}
              <Link
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-brand-purple font-semibold hover:underline"
              >
                Privacy Policy
              </Link>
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
            disabled={loadingState === 'submitting'}
            className="group mt-1 w-full py-3.5 px-5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] font-bold text-sm hover:-translate-y-0.5 hover:shadow-[4px_4px_0_#191522] active:translate-y-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6025E8] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80"
          >
            <span>
              {loadingState === 'submitting'
                ? 'Creating account...'
                : loadingState === 'done'
                  ? 'Account created'
                  : 'Sign Up'}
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

          {slowNetworkHint && isAnyBusy && (
            <p className="text-xs font-medium text-light-on-surface-variant text-center">
              Taking longer than usual — slow connections can take a few extra seconds.
            </p>
          )}
        </form>

        <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between text-sm">
          <span className="text-light-on-surface-variant">Already have an account?</span>
          <Link
            href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'}
            className="font-bold text-brand-purple hover:underline inline-flex items-center gap-1"
          >
            <span>Log In</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="text-center text-xs text-light-on-surface-variant">
          Need help?{' '}
          <Link href="/contact#support" className="font-bold text-brand-purple hover:underline">
            Contact Support
          </Link>
        </div>
      </div>

      {policyModal && (
        <div
          className="fixed inset-0 z-50 bg-[#191522]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-6 max-w-md w-full flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-xl font-extrabold">
                {POLICY_SUMMARIES[policyModal].title}
              </h3>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl border-2 border-[#191522] bg-white hover:bg-[#EDE2FF] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <ul className="flex flex-col gap-2.5 text-sm text-[#191522]/85">
              {POLICY_SUMMARIES[policyModal].points.map((pt) => (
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
              onClick={() => setPolicyModal(null)}
              className="py-2.5 rounded-full bg-[#191522] text-white border-2 border-[#191522] font-bold text-sm cursor-pointer hover:bg-[#6025E8] transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function RegisterPage() {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#FFF9EE]">
      <aside className="lg:col-span-6 bg-[#6025E8] text-white border-b-2 lg:border-b-0 lg:border-r-2 border-[#191522] p-8 lg:p-12 flex flex-col justify-between gap-8 relative overflow-hidden">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo href="/" size="md" variant="register" />
          <span className="px-3 py-1 rounded-full bg-[#D6F64A] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522] font-extrabold text-xs whitespace-nowrap">
            Takes under 60s
          </span>
        </div>

        <div className="flex flex-col gap-6 max-w-xl">
          <div className="flex flex-col gap-2">
            <span className="font-extrabold text-xs uppercase tracking-wider text-[#D6F64A]">
              Earn. Learn. Connect.
            </span>
            <h1 className="font-display text-3xl lg:text-[44px] leading-tight font-extrabold">
              Your campus era starts here.
            </h1>
            <p className="text-sm font-semibold text-white/85 text-balance">
              Explore tasks, peer tutoring, and campus partners with one account.
              Verify your college ID before applying or tutoring.
            </p>
          </div>

          <div className="grid grid-cols-12 gap-4 items-center pt-1">
            <div className="col-span-7 relative">
              <div className="rounded-3xl overflow-hidden border-2 border-[#191522] shadow-[4px_4px_0_#191522] bg-white">
                <CampusImage
                  src={STITCH_IMAGES.campusCollab}
                  alt="Adult Indian college students collaborating on campus quad with camera and laptop"
                  className="w-full h-56"
                  priority
                />
              </div>
              <div className="float-slow absolute -bottom-3 -right-3 bg-[#75D5FF] text-[#191522] border-2 border-[#191522] shadow-[4px_4px_0_#191522] rounded-2xl p-3 max-w-[200px]">
                <span className="font-extrabold text-[10px] bg-[#191522] text-[#75D5FF] px-2 py-0.5 rounded-md uppercase inline-block">
                  Sample • Learn
                </span>
                <p className="text-sm font-extrabold mt-1">Python tutoring</p>
                <span className="font-mono text-sm font-extrabold tabular-nums text-[#191522]">
                  ₹250/hr
                </span>
              </div>
            </div>

            <div className="col-span-5 flex flex-col gap-3">
              <div className="bg-[#FF91C8] text-[#191522] border-2 border-[#191522] shadow-[4px_4px_0_#191522] rounded-2xl p-3.5">
                <span className="font-extrabold text-[10px] uppercase">
                  What happens next?
                </span>
                <p className="text-sm font-extrabold mt-1">
                  Pick your campus goals in 10 seconds.
                </p>
              </div>
              <div className="rounded-3xl overflow-hidden border-2 border-[#191522] shadow-[4px_4px_0_#191522] bg-white">
                <CampusImage
                  src={STITCH_IMAGES.creativeStudio}
                  alt="Student designer working at campus studio"
                  className="w-full h-32"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-sm font-semibold text-white/85 border-t-2 border-white/25 pt-4">
          <span>Minimal data collected</span>
          <span className="font-extrabold text-xs text-[#D6F64A]">Verified student access</span>
        </div>
      </aside>

      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-[#FFF9EE]">
        <Suspense fallback={<div className="text-sm font-bold">Loading registration...</div>}>
          <RegisterFormContent />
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
