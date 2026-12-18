'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { AuthErrorDialog } from '@/components/AuthErrorDialog';
import {
  AuthErrorCategory,
  AuthErrorContext,
  AuthErrorInfo,
  AuthFlowError,
  classifyAuthError,
  formatFirebaseAuthError,
} from '@/lib/auth-errors';
import { auth, db, googleProvider } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { GoalKey, VALID_GOAL_KEYS } from '@/lib/marketplace-data';

export { formatFirebaseAuthError };

export type StudentVerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface UserProfileData {
  uid: string;
  firstName: string;
  fullName: string;
  email?: string;
  collegeName?: string;
  collegeEmail?: string;
  bio?: string;
  skills?: string[];
  goals: GoalKey[];
  verified18Plus: boolean;
  studentVerificationStatus: StudentVerificationStatus;
  collegeIdFileId?: string;
  role: 'student' | 'admin';
  isSuspended: boolean;
  blockedUsers?: string[];
}

export interface AuthActionResult {
  user: User;
  isNewUser: boolean;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isEmailVerified: boolean;
  profile: UserProfileData | null;
  firstName: string;
  goals: GoalKey[];
  isAdmin: boolean;
  isStudentVerified: boolean;
  activeAuthError: AuthErrorInfo | null;
  reportAuthError: (err: unknown, context?: AuthErrorContext) => AuthErrorInfo;
  clearAuthError: () => void;
  signInGoogle: (options?: {
    confirm18Plus?: boolean;
    preferRedirectOnBlock?: boolean;
  }) => Promise<AuthActionResult>;
  signInEmail: (email: string, password: string) => Promise<AuthActionResult>;
  registerEmail: (params: {
    fullName: string;
    email: string;
    password: string;
    confirm18Plus: boolean;
  }) => Promise<{ user: User; verificationSent: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  reloadCurrentUser: () => Promise<boolean>;
  logOut: () => Promise<void>;
  saveGoals: (selectedGoals: GoalKey[], confirm18Plus?: boolean) => Promise<void>;
  updateProfileDetails: (patch: {
    fullName?: string;
    bio?: string;
    skills?: string[];
    verified18Plus?: boolean;
  }) => Promise<void>;
  submitStudentVerification: (params: {
    collegeName: string;
    collegeEmail: string;
    collegeIdFileId: string;
    verified18Plus: boolean;
  }) => Promise<void>;
  toggleBlockUser: (targetUid: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

const ADMIN_EMAIL = 'sandeshshingankar8@gmail.com';
const PENDING_18_KEY = 'outs11_pending_18plus';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

function withNetworkTimeout<T>(
  promise: Promise<T>,
  ms: number,
  category: AuthErrorCategory = 'slow_network'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AuthFlowError(category));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function normalizeUserProfile(
  safeUid: string,
  raw: Partial<UserProfileData>,
  fallbackEmail?: string | null
): UserProfileData {
  return {
    uid: safeUid,
    firstName: raw.firstName || 'Student',
    fullName: raw.fullName || 'Student Member',
    email: raw.email || fallbackEmail || undefined,
    collegeName: raw.collegeName,
    collegeEmail: raw.collegeEmail,
    bio: raw.bio,
    skills: Array.isArray(raw.skills) ? raw.skills : [],
    goals: Array.isArray(raw.goals)
      ? raw.goals.filter((g): g is GoalKey => VALID_GOAL_KEYS.includes(g as GoalKey))
      : [],
    verified18Plus: Boolean(raw.verified18Plus),
    studentVerificationStatus: raw.studentVerificationStatus || 'unverified',
    collegeIdFileId: raw.collegeIdFileId,
    role: raw.role === 'admin' ? 'admin' : 'student',
    isSuspended: Boolean(raw.isSuspended),
    blockedUsers: Array.isArray(raw.blockedUsers) ? raw.blockedUsers : [],
  };
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [activeAuthError, setActiveAuthError] = useState<AuthErrorInfo | null>(null);

  const inFlightProfileRef = useRef<
    Map<string, Promise<{ data: UserProfileData; isNewUser: boolean }>>
  >(new Map());

  const reportAuthError = useCallback(
    (err: unknown, context: AuthErrorContext = 'general'): AuthErrorInfo => {
      const info = classifyAuthError(err, context);
      setActiveAuthError(info);
      return info;
    },
    []
  );

  const clearAuthError = useCallback(() => {
    setActiveAuthError(null);
  }, []);

  const ensureUserProfile = useCallback(
    async (
      firebaseUser: User,
      options?: { confirm18Plus?: boolean; fullNameOverride?: string }
    ): Promise<{ data: UserProfileData; isNewUser: boolean }> => {
      const safeUid = sanitizeId(firebaseUser.uid);

      // Skip all Firestore profile reads/writes while email is unverified
      if (!firebaseUser.emailVerified) {
        const fallbackFull = (
          options?.fullNameOverride ||
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          'Student Member'
        )
          .trim()
          .slice(0, 120);
        const fallbackFirst = (fallbackFull.split(/\s+/)[0] || 'Student').slice(0, 60);
        const tempProfile: UserProfileData = {
          uid: safeUid,
          firstName: fallbackFirst,
          fullName: fallbackFull,
          email: firebaseUser.email || undefined,
          goals: [],
          verified18Plus: Boolean(options?.confirm18Plus),
          studentVerificationStatus: 'unverified',
          role: 'student',
          isSuspended: false,
          blockedUsers: [],
        };
        setProfile(tempProfile);
        return { data: tempProfile, isNewUser: true };
      }

      const flightKey = `${safeUid}:verified`;
      const existingFlight = inFlightProfileRef.current.get(flightKey);
      if (existingFlight) {
        return existingFlight;
      }

      const run = (async (): Promise<{ data: UserProfileData; isNewUser: boolean }> => {
        const userRef = doc(db, 'users', safeUid);
        try {
          const snap = await withNetworkTimeout(getDoc(userRef), 15000);
          if (snap.exists()) {
            const normalized = normalizeUserProfile(
              safeUid,
              snap.data() as Partial<UserProfileData>,
              firebaseUser.email
            );
            setProfile(normalized);
            return { data: normalized, isNewUser: false };
          }

          let pending18Plus = Boolean(options?.confirm18Plus);
          try {
            if (localStorage.getItem(PENDING_18_KEY) === '1') {
              pending18Plus = true;
              localStorage.removeItem(PENDING_18_KEY);
            }
          } catch {
            // ignore storage access issues
          }

          const fullName = (
            options?.fullNameOverride ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Student Member'
          )
            .trim()
            .slice(0, 120);
          const firstName = (fullName.split(/\s+/)[0] || 'Student').slice(0, 60);

          const payload: Record<string, unknown> = {
            uid: safeUid,
            firstName,
            fullName,
            goals: [],
            verified18Plus: pending18Plus,
            studentVerificationStatus: 'unverified',
            role: 'student',
            isSuspended: false,
            blockedUsers: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (firebaseUser.email) {
            payload.email = firebaseUser.email.slice(0, 150);
          }

          // Atomic check-and-create inside a transaction so concurrent flows never overwrite an existing profile
          const txResult = await withNetworkTimeout(
            runTransaction(db, async (tx) => {
              const txSnap = await tx.get(userRef);
              if (txSnap.exists()) {
                return {
                  existing: txSnap.data() as Partial<UserProfileData>,
                  created: false,
                };
              }
              tx.set(userRef, payload);
              return { existing: null, created: true };
            }),
            15000
          );

          if (txResult.existing) {
            const normalized = normalizeUserProfile(
              safeUid,
              txResult.existing,
              firebaseUser.email
            );
            setProfile(normalized);
            return { data: normalized, isNewUser: false };
          }

          const created: UserProfileData = {
            uid: safeUid,
            firstName,
            fullName,
            email: firebaseUser.email || undefined,
            goals: [],
            verified18Plus: pending18Plus,
            studentVerificationStatus: 'unverified',
            role: 'student',
            isSuspended: false,
            blockedUsers: [],
          };
          setProfile(created);
          return { data: created, isNewUser: true };
        } catch (error) {
          const classified = classifyAuthError(error, 'profile');
          if (
            classified.category === 'offline' ||
            classified.category === 'slow_network' ||
            classified.category === 'quota_exceeded'
          ) {
            throw new AuthFlowError(classified.category);
          }
          throw new AuthFlowError('profile_error');
        }
      })().finally(() => {
        inFlightProfileRef.current.delete(flightKey);
      });

      inFlightProfileRef.current.set(flightKey, run);
      return run;
    },
    []
  );

  useEffect(() => {
    let active = true;

    getRedirectResult(auth)
      .then(async (res) => {
        if (res?.user && active) {
          if (res.user.emailVerified) {
            await res.user.getIdToken(true);
          }
          await ensureUserProfile(res.user);
        }
      })
      .catch((err) => {
        if (active) {
          reportAuthError(err, 'google');
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      if (firebaseUser) {
        try {
          await ensureUserProfile(firebaseUser);
        } catch (err) {
          if (active) {
            reportAuthError(err, 'profile');
          }
        }
        if (active) {
          setUser(firebaseUser);
          setIsEmailVerified(Boolean(firebaseUser.emailVerified));
          setAuthReady(true);
        }
      } else {
        setUser(null);
        setIsEmailVerified(false);
        setProfile(null);
        setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [ensureUserProfile, reportAuthError]);

  const signInGoogle = useCallback(
    async (options?: { confirm18Plus?: boolean; preferRedirectOnBlock?: boolean }) => {
      if (options?.confirm18Plus) {
        try {
          localStorage.setItem(PENDING_18_KEY, '1');
        } catch {
          // ignore
        }
      }
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        if (cred.user.emailVerified) {
          await withNetworkTimeout(cred.user.getIdToken(true), 15000);
        }
        setUser(cred.user);
        setIsEmailVerified(Boolean(cred.user.emailVerified));
        const { data, isNewUser } = await ensureUserProfile(cred.user, {
          confirm18Plus: options?.confirm18Plus,
        });
        return {
          user: cred.user,
          isNewUser: isNewUser || data.goals.length === 0 || !data.verified18Plus,
        };
      } catch (err) {
        reportAuthError(err, 'google');
        throw err;
      }
    },
    [ensureUserProfile, reportAuthError]
  );

  const signInEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const cred = await withNetworkTimeout(
        signInWithEmailAndPassword(auth, email.trim(), password),
        20000
      );
      if (cred.user.emailVerified) {
        await withNetworkTimeout(cred.user.getIdToken(true), 15000);
      }
      setUser(cred.user);
      setIsEmailVerified(Boolean(cred.user.emailVerified));
      const { data, isNewUser } = await ensureUserProfile(cred.user);
      return {
        user: cred.user,
        isNewUser: isNewUser || data.goals.length === 0 || !data.verified18Plus,
      };
    },
    [ensureUserProfile]
  );

  const registerEmail = useCallback(
    async (params: {
      fullName: string;
      email: string;
      password: string;
      confirm18Plus: boolean;
    }) => {
      if (!params.confirm18Plus) {
        throw new AuthFlowError('terms_required');
      }
      const cred = await withNetworkTimeout(
        createUserWithEmailAndPassword(auth, params.email.trim(), params.password),
        20000
      );
      await withNetworkTimeout(
        updateProfile(cred.user, { displayName: params.fullName.trim().slice(0, 120) }),
        12000
      );
      let verificationSent = false;
      try {
        await withNetworkTimeout(sendEmailVerification(cred.user), 12000);
        verificationSent = true;
      } catch {
        verificationSent = false;
      }
      setUser(cred.user);
      setIsEmailVerified(Boolean(cred.user.emailVerified));
      await ensureUserProfile(cred.user, {
        confirm18Plus: true,
        fullNameOverride: params.fullName.trim(),
      });
      return { user: cred.user, verificationSent };
    },
    [ensureUserProfile]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new AuthFlowError('invalid_email');
    }
    const actionCodeSettings =
      typeof window !== 'undefined'
        ? { url: `${window.location.origin}/login`, handleCodeInApp: false }
        : undefined;
    try {
      await withNetworkTimeout(
        sendPasswordResetEmail(auth, cleanEmail, actionCodeSettings),
        15000
      );
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      // Anti-enumeration: treat unknown email smoothly as if dispatched
      if (code === 'auth/user-not-found') {
        return;
      }
      throw err;
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new AuthFlowError('generic');
    await withNetworkTimeout(sendEmailVerification(auth.currentUser), 15000);
  }, []);

  const reloadCurrentUser = useCallback(async () => {
    if (!auth.currentUser) return false;
    await withNetworkTimeout(auth.currentUser.reload(), 15000);
    const verifiedNow = Boolean(auth.currentUser.emailVerified);
    setUser(auth.currentUser);
    setIsEmailVerified(verifiedNow);
    if (verifiedNow) {
      await withNetworkTimeout(auth.currentUser.getIdToken(true), 15000);
      await ensureUserProfile(auth.currentUser);
      return true;
    }
    return false;
  }, [ensureUserProfile]);

  const logOut = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setIsEmailVerified(false);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    if (auth.currentUser.emailVerified) {
      await auth.currentUser.getIdToken(true);
    }
    await ensureUserProfile(auth.currentUser);
  }, [ensureUserProfile]);

  const handleTryGoogleRedirect = useCallback(async () => {
    clearAuthError();
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      reportAuthError(err, 'google');
    }
  }, [clearAuthError, reportAuthError]);

  const saveGoals = useCallback(
    async (selectedGoals: GoalKey[], confirm18Plus?: boolean) => {
      const bounded = selectedGoals
        .filter((g): g is GoalKey => VALID_GOAL_KEYS.includes(g))
        .slice(0, 6);
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;

      const safeUid = sanitizeId(auth.currentUser.uid);
      const userRef = doc(db, 'users', safeUid);
      const userPath = `users/${safeUid}`;
      try {
        await ensureUserProfile(auth.currentUser, { confirm18Plus });
        const patch: Record<string, unknown> = {
          goals: bounded,
          updatedAt: serverTimestamp(),
        };
        if (typeof confirm18Plus === 'boolean') {
          patch.verified18Plus = confirm18Plus;
        }
        await updateDoc(userRef, patch);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                goals: bounded,
                verified18Plus:
                  typeof confirm18Plus === 'boolean' ? confirm18Plus : prev.verified18Plus,
              }
            : prev
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    },
    [ensureUserProfile]
  );

  const updateProfileDetails = useCallback(
    async (patch: {
      fullName?: string;
      bio?: string;
      skills?: string[];
      verified18Plus?: boolean;
    }) => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        throw new Error('Verified sign-in required.');
      }
      const safeUid = sanitizeId(auth.currentUser.uid);
      const userRef = doc(db, 'users', safeUid);
      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.fullName !== undefined) {
        const cleanFull = patch.fullName.trim().slice(0, 120) || 'Student Member';
        payload.fullName = cleanFull;
        payload.firstName = (cleanFull.split(/\s+/)[0] || 'Student').slice(0, 60);
      }
      if (patch.bio !== undefined) payload.bio = patch.bio.trim().slice(0, 400);
      if (patch.skills !== undefined) {
        payload.skills = patch.skills.map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
      }
      if (patch.verified18Plus !== undefined) payload.verified18Plus = patch.verified18Plus;

      await updateDoc(userRef, payload);
      await refreshProfile();
    },
    [refreshProfile]
  );

  const submitStudentVerification = useCallback(
    async (params: {
      collegeName: string;
      collegeEmail: string;
      collegeIdFileId: string;
      verified18Plus: boolean;
    }) => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        throw new Error('Verified email sign-in required.');
      }
      const safeUid = sanitizeId(auth.currentUser.uid);
      const userRef = doc(db, 'users', safeUid);
      await updateDoc(userRef, {
        collegeName: params.collegeName.trim().slice(0, 120),
        collegeEmail: params.collegeEmail.trim().slice(0, 150),
        collegeIdFileId: params.collegeIdFileId.slice(0, 128),
        studentVerificationStatus: 'pending',
        verified18Plus: params.verified18Plus,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
    },
    [refreshProfile]
  );

  const toggleBlockUser = useCallback(
    async (targetUid: string) => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;
      const safeUid = sanitizeId(auth.currentUser.uid);
      const cleanTarget = sanitizeId(targetUid);
      const existing = profile?.blockedUsers || [];
      const next = existing.includes(cleanTarget)
        ? existing.filter((u) => u !== cleanTarget)
        : [...existing, cleanTarget].slice(0, 50);
      await updateDoc(doc(db, 'users', safeUid), {
        blockedUsers: next,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) => (prev ? { ...prev, blockedUsers: next } : prev));
    },
    [profile?.blockedUsers]
  );

  const firstName =
    profile?.firstName ||
    user?.displayName?.split(/\s+/)[0] ||
    'friend';
  const goals = profile?.goals || [];
  const isAdmin = Boolean(
    isEmailVerified &&
      (user?.email?.toLowerCase() === ADMIN_EMAIL || profile?.role === 'admin')
  );
  const isStudentVerified = profile?.studentVerificationStatus === 'verified';

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        isEmailVerified,
        profile,
        firstName,
        goals,
        isAdmin,
        isStudentVerified,
        activeAuthError,
        reportAuthError,
        clearAuthError,
        signInGoogle,
        signInEmail,
        registerEmail,
        sendPasswordReset,
        resendVerificationEmail,
        reloadCurrentUser,
        logOut,
        saveGoals,
        updateProfileDetails,
        submitStudentVerification,
        toggleBlockUser,
        refreshProfile,
      }}
    >
      {children}
      <AuthErrorDialog
        error={activeAuthError}
        onClose={clearAuthError}
        onTryRedirect={handleTryGoogleRedirect}
      />
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within a FirebaseProvider');
  }
  return ctx;
}
