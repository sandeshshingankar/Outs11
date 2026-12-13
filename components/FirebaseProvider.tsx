'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { GoalKey } from '@/lib/marketplace-data';

export interface UserProfileData {
  uid: string;
  firstName: string;
  fullName: string;
  email?: string;
  goals: GoalKey[];
  verified18Plus: boolean;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  profile: UserProfileData | null;
  firstName: string;
  goals: GoalKey[];
  signInGoogle: () => Promise<User>;
  logOut: () => Promise<void>;
  saveGoals: (selectedGoals: GoalKey[]) => Promise<void>;
  setGuestProfile: (fullName: string, email?: string) => void;
  refreshProfile: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

const GUEST_NAME_KEY = 'outs11_first_name';
const GUEST_FULLNAME_KEY = 'outs11_full_name';
const GUEST_GOALS_KEY = 'outs11_goals';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [guestFirstName, setGuestFirstName] = useState<string>('friend');
  const [guestGoals, setGuestGoals] = useState<GoalKey[]>([]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const savedName = localStorage.getItem(GUEST_NAME_KEY);
        if (savedName) setGuestFirstName(savedName);
        const savedGoalsRaw = localStorage.getItem(GUEST_GOALS_KEY);
        if (savedGoalsRaw) {
          const parsed = JSON.parse(savedGoalsRaw);
          if (Array.isArray(parsed)) setGuestGoals(parsed);
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const ensureUserProfile = useCallback(async (firebaseUser: User) => {
    const safeUid = sanitizeId(firebaseUser.uid);
    const userPath = `users/${safeUid}`;
    const userRef = doc(db, 'users', safeUid);

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfileData;
        setProfile(data);
        try {
          localStorage.setItem(GUEST_NAME_KEY, data.firstName);
        } catch {
          // ignore
        }
        return data;
      }

      let storedFullName = '';
      let storedFirst = '';
      let storedGoals: GoalKey[] = [];
      try {
        storedFullName = localStorage.getItem(GUEST_FULLNAME_KEY) || '';
        storedFirst = localStorage.getItem(GUEST_NAME_KEY) || '';
        const g = localStorage.getItem(GUEST_GOALS_KEY);
        if (g) storedGoals = JSON.parse(g);
      } catch {
        // ignore
      }

      const fullName = (
        firebaseUser.displayName ||
        storedFullName ||
        storedFirst ||
        'Student Member'
      )
        .trim()
        .slice(0, 120);
      const firstName = (fullName.split(/\s+/)[0] || 'friend').slice(0, 60);

      const payload: Record<string, unknown> = {
        uid: safeUid,
        firstName,
        fullName,
        goals: Array.isArray(storedGoals) ? storedGoals.slice(0, 6) : [],
        verified18Plus: true,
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
        goals: Array.isArray(storedGoals) ? storedGoals.slice(0, 6) : [],
        verified18Plus: true,
      };
      setProfile(created);
      return created;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await ensureUserProfile(firebaseUser);
        } catch (err) {
          console.error('Failed loading profile:', err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [ensureUserProfile]);

  const signInGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await ensureUserProfile(cred.user);
    return cred.user;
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
    async (selectedGoals: GoalKey[]) => {
      const bounded = selectedGoals.slice(0, 6);
      setGuestGoals(bounded);
      try {
        localStorage.setItem(GUEST_GOALS_KEY, JSON.stringify(bounded));
      } catch {
        // ignore
      }

      if (auth.currentUser) {
        const safeUid = sanitizeId(auth.currentUser.uid);
        const userRef = doc(db, 'users', safeUid);
        const userPath = `users/${safeUid}`;
        try {
          await updateDoc(userRef, {
            goals: bounded,
            updatedAt: serverTimestamp(),
          });
          setProfile((prev) => (prev ? { ...prev, goals: bounded } : prev));
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, userPath);
        }
      }
    },
    []
  );

  const setGuestProfile = useCallback((fullName: string) => {
    const cleanFull = fullName.trim().slice(0, 120) || 'Student Member';
    const first = (cleanFull.split(/\s+/)[0] || 'friend').slice(0, 60);
    setGuestFirstName(first);
    try {
      localStorage.setItem(GUEST_NAME_KEY, first);
      localStorage.setItem(GUEST_FULLNAME_KEY, cleanFull);
    } catch {
      // ignore
    }
  }, []);

  const firstName = profile?.firstName || guestFirstName || 'friend';
  const goals = profile?.goals?.length ? profile.goals : guestGoals;

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        profile,
        firstName,
        goals,
        signInGoogle,
        logOut,
        saveGoals,
        setGuestProfile,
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
