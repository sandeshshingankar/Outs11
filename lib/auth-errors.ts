export type AuthErrorCategory =
  | 'invalid_credentials'
  | 'disabled_method'
  | 'quota_exceeded'
  | 'offline'
  | 'slow_network'
  | 'popup_blocked'
  | 'popup_closed'
  | 'profile_error'
  | 'email_in_use'
  | 'weak_password'
  | 'invalid_email'
  | 'email_unverified'
  | 'session_expired'
  | 'account_disabled'
  | 'terms_required'
  | 'generic';

export type AuthErrorContext =
  | 'login'
  | 'register'
  | 'reset'
  | 'verify'
  | 'resend'
  | 'google'
  | 'profile'
  | 'general';

export type AuthErrorActionKind = 'signup' | 'login' | 'reset_password' | 'try_redirect';

export interface AuthErrorInfo {
  category: AuthErrorCategory;
  title: string;
  message: string;
  nextSteps: string[];
  actionKinds: AuthErrorActionKind[];
}

export class AuthFlowError extends Error {
  readonly category: AuthErrorCategory;

  constructor(category: AuthErrorCategory, message?: string) {
    super(message || category);
    this.name = 'AuthFlowError';
    this.category = category;
  }
}

function getErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '').trim().toLowerCase();
  }
  return '';
}

function getRawLower(err: unknown): string {
  if (err instanceof Error) return err.message.toLowerCase();
  return String(err || '').toLowerCase();
}

export function classifyAuthError(
  err: unknown,
  context: AuthErrorContext = 'general'
): AuthErrorInfo {
  if (err instanceof AuthFlowError) {
    switch (err.category) {
      case 'email_unverified':
        return {
          category: 'email_unverified',
          title: 'Email verification still pending',
          message: 'Your email address has not been confirmed yet.',
          nextSteps: [
            'Open the verification link sent to your inbox (check spam or promotions too).',
            'Return here and tap I Verified — Continue, or resend the verification email.',
            'You can also use Continue with Google if that matches your account.',
          ],
          actionKinds: [],
        };
      case 'terms_required':
        return {
          category: 'terms_required',
          title: '18+ confirmation and terms required',
          message:
            'Please confirm you are 18+ and accept our Terms & Conditions before creating an account.',
          nextSteps: [
            'Tick the 18+ and Terms checkbox in the form, then tap Sign Up again.',
          ],
          actionKinds: [],
        };
      case 'profile_error':
        return {
          category: 'profile_error',
          title: 'Could not load your student profile',
          message:
            'We verified your sign-in, but could not finish loading or creating your campus profile.',
          nextSteps: [
            'Refresh the page or close this dialog and try again in a few seconds.',
            'If this happens after verifying your email, reach out via Contact Us.',
          ],
          actionKinds: [],
        };
      case 'offline':
        return {
          category: 'offline',
          title: 'You appear to be offline',
          message:
            'We could not reach the sign-in service because your internet connection is unavailable.',
          nextSteps: [
            'Check your Wi-Fi or mobile data connection.',
            'Close this dialog and try again once you are back online.',
          ],
          actionKinds: [],
        };
      case 'slow_network':
        return {
          category: 'slow_network',
          title: 'Connection is taking too long',
          message:
            'Your internet connection responded too slowly to finish this step safely.',
          nextSteps: [
            'Check your Wi-Fi or mobile signal and try the action again.',
            'No partial changes were lost. If it keeps timing out, reach out via Contact Us.',
          ],
          actionKinds: [],
        };
      case 'quota_exceeded':
        return {
          category: 'quota_exceeded',
          title: 'Too many attempts right now',
          message:
            'Too many requests happened in a short time or the sign-in service is temporarily busy.',
          nextSteps: [
            'Wait a few minutes before retrying or requesting another email.',
            'If this continues, contact our team via Contact Us.',
          ],
          actionKinds: [],
        };
      default:
        break;
    }
  }

  const code = getErrorCode(err);
  const rawLower = getRawLower(err);
  const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (
    browserOffline ||
    code === 'auth/network-request-failed' ||
    code === 'unavailable' ||
    rawLower.includes('network-request-failed') ||
    rawLower.includes('offline') ||
    rawLower.includes('failed to fetch')
  ) {
    return {
      category: 'offline',
      title: 'You appear to be offline',
      message:
        'We could not connect because your internet connection appears to be offline or interrupted.',
      nextSteps: [
        'Check your Wi-Fi or mobile data connection.',
        'Once reconnected, close this dialog and try again.',
      ],
      actionKinds: [],
    };
  }

  if (
    code === 'auth/too-many-requests' ||
    code === 'auth/quota-exceeded' ||
    code === 'resource-exhausted' ||
    rawLower.includes('too-many-requests') ||
    rawLower.includes('quota') ||
    rawLower.includes('resource-exhausted')
  ) {
    return {
      category: 'quota_exceeded',
      title: 'Too many attempts right now',
      message:
        'Too many sign-in or email verification attempts were made recently, or usage limits were reached.',
      nextSteps: [
        'Wait a few minutes before trying again or requesting a new email link.',
        'If urgent, reach out to our team via Contact Us.',
      ],
      actionKinds: [],
    };
  }

  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/unauthorized-domain' ||
    rawLower.includes('operation-not-allowed') ||
    rawLower.includes('unauthorized-domain')
  ) {
    return {
      category: 'disabled_method',
      title: 'Sign-in option unavailable',
      message:
        'This sign-in method is currently unavailable here right now.',
      nextSteps: [
        'Try another sign-in method such as Continue with Google or Email & Password.',
        'If you still cannot access your account, reach out via Contact Us.',
      ],
      actionKinds: [],
    };
  }

  if (code === 'auth/popup-blocked' || rawLower.includes('popup-blocked')) {
    return {
      category: 'popup_blocked',
      title: 'Google pop-up was blocked',
      message:
        'Your browser blocked the Google sign-in pop-up window before it could open.',
      nextSteps: [
        'Allow pop-ups for OUTS11 in your browser address bar, then try Continue with Google again.',
        'Or use Try Redirect Sign-In below, or Log In with your email and password.',
      ],
      actionKinds: ['try_redirect', 'login'],
    };
  }

  if (code === 'auth/cancelled-popup-request' || rawLower.includes('cancelled-popup-request')) {
    return {
      category: 'popup_closed',
      title: 'Sign-in window already open',
      message: 'Another Google sign-in pop-up window is already open or was interrupted.',
      nextSteps: [
        'Finish or close any open Google pop-up window, then tap Continue with Google again.',
      ],
      actionKinds: [],
    };
  }

  if (
    code === 'auth/popup-closed-by-user' ||
    rawLower.includes('popup-closed-by-user') ||
    rawLower.includes('popup-closed')
  ) {
    return {
      category: 'popup_closed',
      title: 'Google sign-in was closed',
      message: 'The Google sign-in window closed before connecting your account.',
      nextSteps: [
        'Tap Continue with Google again and finish choosing your account inside the window.',
        'Or sign in using your email and password.',
      ],
      actionKinds: [],
    };
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-login-credentials' ||
    rawLower.includes('invalid-credential') ||
    rawLower.includes('wrong-password') ||
    rawLower.includes('user-not-found')
  ) {
    return {
      category: 'invalid_credentials',
      title: 'Check your sign-in details',
      message: 'We could not match that email and password combination.',
      nextSteps: [
        'Check for typos in your email or password, or choose Reset Password.',
        'If you joined with Google, tap Continue with Google instead.',
        'New to OUTS11? Choose Sign Up to create your account.',
      ],
      actionKinds: ['reset_password', 'signup'],
    };
  }

  if (code === 'auth/email-already-in-use' || rawLower.includes('email-already-in-use')) {
    return {
      category: 'email_in_use',
      title: 'Account already exists',
      message: 'This email address is already linked to an existing OUTS11 account.',
      nextSteps: [
        'Use Log In with your password or Continue with Google.',
        'Forgot your password? Use Reset Password to receive a recovery link.',
      ],
      actionKinds: ['login', 'reset_password'],
    };
  }

  if (code === 'auth/weak-password' || rawLower.includes('weak-password')) {
    return {
      category: 'weak_password',
      title: 'Password needs to be stronger',
      message: 'Please choose a password with at least 8 characters.',
      nextSteps: ['Enter an 8+ character password with letters and numbers, then try again.'],
      actionKinds: [],
    };
  }

  if (code === 'auth/invalid-email' || rawLower.includes('invalid-email')) {
    return {
      category: 'invalid_email',
      title: 'Check your email address',
      message: 'Please enter a valid email address before continuing.',
      nextSteps: ['Check for missing @ or domain characters (for example, you@college.edu.in).'],
      actionKinds: [],
    };
  }

  if (
    code === 'auth/user-token-expired' ||
    code === 'auth/id-token-expired' ||
    code === 'auth/requires-recent-login' ||
    rawLower.includes('user-token-expired') ||
    rawLower.includes('requires-recent-login')
  ) {
    return {
      category: 'session_expired',
      title: 'Your session expired',
      message: 'For your security, please log in again to refresh your account session.',
      nextSteps: [
        'Tap Log In below to sign back in and continue where you left off.',
      ],
      actionKinds: ['login'],
    };
  }

  if (code === 'auth/user-disabled' || rawLower.includes('user-disabled')) {
    return {
      category: 'account_disabled',
      title: 'Account access restricted',
      message: 'This account is currently disabled and cannot sign in.',
      nextSteps: [
        'If you believe this is a mistake, reach out to our team via Contact Us to submit an appeal.',
      ],
      actionKinds: [],
    };
  }

  if (
    context === 'profile' ||
    code === 'permission-denied' ||
    code === 'failed-precondition' ||
    code === 'aborted'
  ) {
    return {
      category: 'profile_error',
      title: 'Could not load your student profile',
      message:
        'Your account is signed in, but we could not finish loading or syncing your campus profile.',
      nextSteps: [
        'Confirm your email is verified and refresh the page to try again.',
        'If this keeps happening, reach out via Contact Us.',
      ],
      actionKinds: [],
    };
  }

  const contextTitle: Record<AuthErrorContext, string> = {
    login: 'Could not log in',
    register: 'Could not complete sign up',
    reset: 'Could not send reset email',
    verify: 'Could not check verification',
    resend: 'Could not resend verification email',
    google: 'Google sign-in did not finish',
    profile: 'Could not load your profile',
    general: 'Authentication did not complete',
  };

  return {
    category: 'generic',
    title: contextTitle[context],
    message: 'Something interrupted this step before it could finish.',
    nextSteps: [
      'Close this dialog and try the action again.',
      'If the problem continues, reach out to our team via Contact Us.',
    ],
    actionKinds: [],
  };
}

export function formatFirebaseAuthError(
  err: unknown,
  context: AuthErrorContext = 'general'
): string {
  const info = classifyAuthError(err, context);
  return `${info.message} ${info.nextSteps[0] || ''}`.trim();
}
