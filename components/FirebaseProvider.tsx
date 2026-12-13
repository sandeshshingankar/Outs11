'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { GoalKey } from '@/lib/marketplace-data';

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
  profile: UserProfileData | null;
  firstName: string;
  goals: GoalKey[];
  isAdmin: boolean;
  isStudentVerified: boolean;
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

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Sign-in is blocked because "${host}" is not listed in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed')) {
    return 'Google sign-in window was closed before completing login. Please try again.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up was blocked by your browser. Allow pop-ups or continue with redirect sign-in.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in window is already open. Complete or close it and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in method is disabled in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Incorrect email or password. If you joined with Google, tap Continue with Google.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try logging in or resetting your password.';
  }
  if (code === 'auth/weak-password') {
    return 'Password is too weak. Please choose at least 8 characters.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting. Check your internet connection and try again.';
  }
  return 'Authentication could not be completed. Please try again.';
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfileData | null>(null);

  const ensureUserProfile = useCallback(
    async (
      firebaseUser: User,
      options?: { confirm18Plus?: boolean; fullNameOverride?: string }
    ): Promise<{ data: UserProfileData; isNewUser: boolean }> => {
      const safeUid = sanitizeId(firebaseUser.uid);
      const userPath = `users/${safeUid}`;
      const userRef = doc(db, 'users', safeUid);

      try {
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          const raw = snap.data() as Partial<UserProfileData>;
          const normalized: UserProfileData = {
            uid: safeUid,
            firstName: raw.firstName || 'Student',
            fullName: raw.fullName || 'Student Member',
            email: raw.email || firebaseUser.email || undefined,
            collegeName: raw.collegeName,
            collegeEmail: raw.collegeEmail,
            bio: raw.bio,
            skills: Array.isArray(raw.skills) ? raw.skills : [],
            goals: Array.isArray(raw.goals) ? raw.goals : [],
            verified18Plus: Boolean(raw.verified18Plus),
            studentVerificationStatus: raw.studentVerificationStatus || 'unverified',
            collegeIdFileId: raw.collegeIdFileId,
            role: raw.role === 'admin' ? 'admin' : 'student',
            isSuspended: Boolean(raw.isSuspended),
            blockedUsers: Array.isArray(raw.blockedUsers) ? raw.blockedUsers : [],
          };
          setProfile(normalized);
          return { data: normalized, isNewUser: false };
        }

        // Only create Firestore profile once email is verified (enforced by firestore.rules)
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

        let pending18Plus = Boolean(options?.confirm18Plus);
        try {
          if (localStorage.getItem(PENDING_18_KEY) === '1') {
            pending18Plus = true;
            localStorage.removeItem(PENDING_18_KEY);
          }
        } catch {
          // ignore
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

        await setDoc(userRef, payload);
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
        handleFirestoreError(error, OperationType.WRITE, userPath);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;

    getRedirectResult(auth)
      .then(async (res) => {
        if (res?.user && active) {
          await ensureUserProfile(res.user);
        }
      })
      .catch((err) => {
        console.error('Redirect sign-in note:', err);
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      if (firebaseUser) {
        try {
          await ensureUserProfile(firebaseUser);
        } catch (err) {
          console.error('Failed loading profile:', err);
        }
        if (active) {
          setUser(firebaseUser);
          setAuthReady(true);
        }
      } else {
        setUser(null);
        setProfile(null);
        setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [ensureUserProfile]);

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
        const { data, isNewUser } = await ensureUserProfile(cred.user, {
          confirm18Plus: options?.confirm18Plus,
        });
        return {
          user: cred.user,
          isNewUser: isNewUser || data.goals.length === 0 || !data.verified18Plus,
        };
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/popup-blocked' && options?.preferRedirectOnBlock !== false) {
          await signInWithRedirect(auth, googleProvider);
          throw new Error('Redirecting to Google sign-in...');
        }
        throw err;
      }
    },
    [ensureUserProfile]
  );

  const signInEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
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
        throw new Error('You must confirm you are 18+ and accept the terms.');
      }
      const cred = await createUserWithEmailAndPassword(
        auth,
        params.email.trim(),
        params.password
      );
      await updateProfile(cred.user, { displayName: params.fullName.trim().slice(0, 120) });
      let verificationSent = false;
      try {
        await sendEmailVerification(cred.user);
        verificationSent = true;
      } catch {
        verificationSent = false;
      }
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
      throw new Error('Please enter a valid email address.');
    }
    const actionCodeSettings =
      typeof window !== 'undefined'
        ? { url: `${window.location.origin}/login`, handleCodeInApp: false }
        : undefined;
    try {
      await sendPasswordResetEmail(auth, cleanEmail, actionCodeSettings);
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
    if (!auth.currentUser) throw new Error('Not signed in.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const reloadCurrentUser = useCallback(async () => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    setUser(auth.currentUser);
    if (auth.currentUser.emailVerified) {
      await ensureUserProfile(auth.currentUser);
      return true;
    }
    return false;
  }, [ensureUserProfile]);

  const logOut = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await ensureUserProfile(auth.currentUser);
  }, [ensureUserProfile]);

  const saveGoals = useCallback(
    async (selectedGoals: GoalKey[], confirm18Plus?: boolean) => {
      const bounded = selectedGoals.slice(0, 6);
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
    user?.emailVerified &&
      (user.email?.toLowerCase() === ADMIN_EMAIL || profile?.role === 'admin')
  );
  const isStudentVerified = profile?.studentVerificationStatus === 'verified';

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        profile,
        firstName,
        goals,
        isAdmin,
        isStudentVerified,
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
