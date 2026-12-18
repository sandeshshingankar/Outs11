'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Register the exact production origin before supplying the public site key.
// Keep enforcement off during rollout until genuine clients show verified metrics.
const siteKey = process.env.NEXT_PUBLIC_OUTS11_APPCHECK_SITE_KEY?.trim();
if (typeof window !== 'undefined' && window.location.hostname === 'outs11.ai.studio' && siteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn('Network offline detected.');
    return false;
  }
  return Boolean(app && db);
}
