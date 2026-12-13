import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '@/firebase-applet-config.json';

export const ADMIN_EMAIL = 'sandeshshingankar8@gmail.com';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

declare global {
  var __outs11SigningSecret: string | undefined;
}

function resolveSigningKeyFilePath(): string {
  const customDir = process.env.OUTS11_STORAGE_DIR;
  const root = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.outs11-storage');
  return path.join(root, '.outs11-signing.key');
}

/**
 * Resolves the server-only HMAC signing secret:
 * 1. Explicit OUTS11_PRICING_SIGNING_SECRET env var if configured.
 * 2. In-memory global cache (consistent across Next.js route handlers).
 * 3. Persisted mode-0600 private server key file generated with CSPRNG.
 */
export function getSigningSecret(): string {
  const fromEnv = (process.env.OUTS11_PRICING_SIGNING_SECRET || '').trim();
  if (fromEnv) return fromEnv;

  if (globalThis.__outs11SigningSecret) {
    return globalThis.__outs11SigningSecret;
  }

  try {
    const keyPath = resolveSigningKeyFilePath();
    if (fs.existsSync(keyPath)) {
      const existing = fs.readFileSync(keyPath, 'utf8').trim();
      if (existing.length >= 32) {
        globalThis.__outs11SigningSecret = existing;
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(keyPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, `${generated}\n`, { mode: 0o600, encoding: 'utf8' });
    globalThis.__outs11SigningSecret = generated;
    return generated;
  } catch {
    const ephemeral = crypto.randomBytes(32).toString('hex');
    globalThis.__outs11SigningSecret = ephemeral;
    return ephemeral;
  }
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isAdmin: boolean;
  rawToken: string;
}

export async function verifyBearerFirebaseUser(
  authHeader: string | null
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const projectId = firebaseConfig.projectId;
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) return null;

    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;
    const name = typeof payload.name === 'string' ? payload.name : email.split('@')[0] || 'Student';
    const isAdmin = emailVerified && email.toLowerCase() === ADMIN_EMAIL;

    return {
      uid: uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128),
      email,
      emailVerified,
      name,
      isAdmin,
      rawToken: token,
    };
  } catch {
    return null;
  }
}

export function signHmacPayload(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyHmacToken<T extends Record<string, unknown>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSignedMediaToken(fileId: string, uid: string, ttlMs = 15 * 60 * 1000): string {
  return signHmacPayload({
    fileId,
    uid,
    exp: Date.now() + ttlMs,
  });
}

export function verifySignedMediaToken(token: string, fileId: string): { uid: string } | null {
  const decoded = verifyHmacToken<{ fileId?: string; uid?: string; exp?: number }>(token);
  if (!decoded || decoded.fileId !== fileId || !decoded.uid) return null;
  return { uid: decoded.uid };
}

function getFirestoreDocumentsBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

function getFirestoreDatabasePrefix(): string {
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

/**
 * Fetch a Firestore document via v1 REST API, optionally forwarding the user's ID token
 * so firestore.rules are enforced without needing Firebase Admin SDK IAM privileges.
 */
export async function fetchFirestoreDocAsUser(
  collectionPath: string,
  docId: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  const safeCollection = collectionPath.replace(/^\/+|\/+$/g, '');
  const safeId = encodeURIComponent(docId);
  const url = `${getFirestoreDocumentsBaseUrl()}/${safeCollection}/${safeId}`;

  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  const res = await fetch(url, {
    headers,
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  if (!json.fields) return null;
  return decodeFirestoreFields(json.fields);
}

/**
 * Commit a single Firestore document create or update with REQUEST_TIME server timestamps.
 */
export async function commitFirestoreDocWrite(params: {
  docPath: string;
  fields: Record<string, unknown>;
  idToken: string;
  mode: 'create' | 'update';
  serverTimestampFields?: string[];
  updateMaskFields?: string[];
}): Promise<boolean> {
  const safePath = params.docPath.replace(/^\/+|\/+$/g, '');
  const docName = `${getFirestoreDatabasePrefix()}/${safePath}`;
  const commitUrl = `${getFirestoreDocumentsBaseUrl()}:commit`;

  const encodedFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params.fields)) {
    if (v === undefined) continue;
    encodedFields[k] = encodeFirestoreValue(v);
  }

  const writeObj: Record<string, unknown> = {
    update: {
      name: docName,
      fields: encodedFields,
    },
    currentDocument: { exists: params.mode === 'update' },
  };

  if (params.mode === 'update' && params.updateMaskFields && params.updateMaskFields.length > 0) {
    writeObj.updateMask = { fieldPaths: params.updateMaskFields };
  }

  if (params.serverTimestampFields && params.serverTimestampFields.length > 0) {
    writeObj.updateTransforms = params.serverTimestampFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: [writeObj] }),
    cache: 'no-store',
  });

  return res.ok;
}

export async function deleteFirestoreDocAsUser(
  docPath: string,
  idToken: string
): Promise<boolean> {
  const safePath = docPath.replace(/^\/+|\/+$/g, '');
  const url = `${getFirestoreDocumentsBaseUrl()}/${safePath}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  return res.ok;
}

export async function queryFirestoreCollectionAsUser(params: {
  collectionId: string;
  idToken: string;
  ownerIdFilter?: string;
  limitCount?: number;
}): Promise<Record<string, unknown>[]> {
  const url = `${getFirestoreDocumentsBaseUrl()}:runQuery`;
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: params.collectionId }],
    limit: params.limitCount || 100,
  };

  if (params.ownerIdFilter) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: 'ownerId' },
        op: 'EQUAL',
        value: { stringValue: params.ownerIdFilter },
      },
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
  });

  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, unknown> } }>;
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    if (r.document?.fields) {
      out.push(decodeFirestoreFields(r.document.fields));
    }
  }
  return out;
}

function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (Buffer.isBuffer(val)) return { bytesValue: val.toString('base64') };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const obj = val as { __type?: string; value?: string };
    if (obj.__type === 'timestamp' && obj.value) {
      return { timestampValue: obj.value };
    }
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('bytesValue' in v && typeof v.bytesValue === 'string') {
    return Buffer.from(v.bytesValue, 'base64');
  }
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map(decodeFirestoreValue);
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    return decodeFirestoreFields(fields);
  }
  return null;
}

function decodeFirestoreFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}
