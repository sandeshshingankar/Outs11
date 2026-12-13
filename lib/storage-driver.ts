import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ensureStorageDirs,
  getStoredFileMeta,
  listAllStoredFileMeta,
  saveStoredFileMeta,
  StorageDriverName,
  StoredFileMeta,
} from '@/lib/file-security';
import {
  commitFirestoreDocWrite,
  deleteFirestoreDocAsUser,
  fetchFirestoreDocAsUser,
  queryFirestoreCollectionAsUser,
} from '@/lib/server-auth';

const CHUNK_SIZE_BYTES = 480 * 1024; // 480 KB raw binary -> safely <= 700 KB in Firestore

interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function getS3Config(): S3Config | null {
  const endpoint = (process.env.OUTS11_S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.OUTS11_S3_BUCKET || '').trim();
  const region = (process.env.OUTS11_S3_REGION || 'auto').trim();
  const accessKeyId = (process.env.OUTS11_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.OUTS11_S3_SECRET_ACCESS_KEY || '').trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { endpoint, bucket, region, accessKeyId, secretAccessKey };
}

export function getActiveStorageDriver(): StorageDriverName {
  return getS3Config() ? 's3_compatible' : 'firestore_durable';
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

async function signedS3Request(params: {
  cfg: S3Config;
  method: 'PUT' | 'GET' | 'DELETE';
  objectKey: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const { cfg, method, objectKey, body, contentType } = params;
  const targetUrl = new URL(`${cfg.endpoint}/${cfg.bucket}/${objectKey.replace(/^\/+/, '')}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body || Buffer.alloc(0));

  const headers: Record<string, string> = {
    host: targetUrl.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    targetUrl.pathname,
    targetUrl.search ? targetUrl.search.slice(1) : '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(targetUrl.toString(), {
    method,
    headers: {
      ...headers,
      Authorization: authorization,
    },
    body: body ? new Uint8Array(body) : undefined,
    cache: 'no-store',
  });
}

function mapDocToStoredMeta(doc: Record<string, unknown>): StoredFileMeta | null {
  const fileId = String(doc.fileId || '');
  const ownerId = String(doc.ownerId || '');
  if (!fileId || !ownerId) return null;

  return {
    fileId,
    ownerId,
    ownerName: String(doc.ownerName || 'Student'),
    module: String(doc.module || 'tasks') as StoredFileMeta['module'],
    contextId: doc.contextId ? String(doc.contextId) : undefined,
    originalName: String(doc.originalName || 'attachment'),
    mimeType: String(doc.mimeType || 'application/octet-stream'),
    kind: String(doc.kind || 'document') as StoredFileMeta['kind'],
    sizeBytes: Number(doc.sizeBytes || 0),
    sha256: String(doc.sha256 || ''),
    visibility: (doc.visibility === 'private' ? 'private' : 'public') as 'public' | 'private',
    authorizedUserIds: Array.isArray(doc.authorizedUserIds)
      ? doc.authorizedUserIds.map((x) => String(x))
      : [ownerId],
    rightsConfirmed: Boolean(doc.rightsConfirmed),
    moderationStatus: String(
      doc.moderationStatus || 'clean'
    ) as StoredFileMeta['moderationStatus'],
    status: String(doc.status || 'staging') as StoredFileMeta['status'],
    storageDriver: (doc.storageDriver as StorageDriverName) || 'firestore_durable',
    chunkCount: typeof doc.chunkCount === 'number' ? doc.chunkCount : 0,
    createdAt: String(doc.createdAt || new Date().toISOString()),
    updatedAt: String(doc.updatedAt || new Date().toISOString()),
    storageFileName: String(doc.storageFileName || `${fileId}.bin`),
    exifStripped: Boolean(doc.exifStripped),
    scanSummary: String(doc.scanSummary || ''),
  };
}

/**
 * Persists an uploaded attachment both to local fast cache AND durable cloud persistence
 * (S3/R2 when configured, or Firestore binary chunk subcollection at $0 Spark billing).
 */
export async function persistMediaAsset(params: {
  meta: StoredFileMeta;
  buffer: Buffer;
  idToken?: string;
  quarantine?: boolean;
}): Promise<StoredFileMeta> {
  const { meta, buffer, idToken, quarantine } = params;
  const { filesDir, quarantineDir } = await ensureStorageDirs();

  if (quarantine) {
    await fs.writeFile(path.join(quarantineDir, meta.storageFileName), buffer);
    const qMeta: StoredFileMeta = {
      ...meta,
      storageDriver: getActiveStorageDriver(),
      chunkCount: 0,
    };
    await saveStoredFileMeta(qMeta);
    if (idToken) {
      await commitFirestoreDocWrite({
        docPath: `mediaAssets/${qMeta.fileId}`,
        mode: 'create',
        idToken,
        fields: {
          fileId: qMeta.fileId,
          ownerId: qMeta.ownerId,
          ownerName: qMeta.ownerName,
          module: qMeta.module,
          ...(qMeta.contextId ? { contextId: qMeta.contextId } : {}),
          originalName: qMeta.originalName,
          mimeType: qMeta.mimeType,
          kind: qMeta.kind,
          sizeBytes: qMeta.sizeBytes,
          sha256: qMeta.sha256,
          visibility: 'private',
          authorizedUserIds: qMeta.authorizedUserIds,
          rightsConfirmed: qMeta.rightsConfirmed,
          moderationStatus: qMeta.moderationStatus,
          status: qMeta.status,
          storageDriver: qMeta.storageDriver,
          chunkCount: 0,
          storageFileName: qMeta.storageFileName,
          exifStripped: qMeta.exifStripped,
          scanSummary: qMeta.scanSummary,
        },
        serverTimestampFields: ['createdAt', 'updatedAt'],
      }).catch(() => false);
    }
    return qMeta;
  }

  // Always save fast local cache copy
  await fs.writeFile(path.join(filesDir, meta.storageFileName), buffer);

  const s3Cfg = getS3Config();
  let finalDriver: StorageDriverName = 'local_dev';
  let chunkCount = 0;

  if (s3Cfg) {
    const res = await signedS3Request({
      cfg: s3Cfg,
      method: 'PUT',
      objectKey: `${meta.module}/${meta.storageFileName}`,
      body: buffer,
      contentType: meta.mimeType,
    });
    if (res.ok) {
      finalDriver = 's3_compatible';
    }
  }

  if (finalDriver !== 's3_compatible' && idToken) {
    chunkCount = Math.max(1, Math.ceil(buffer.length / CHUNK_SIZE_BYTES));
    const docCreated = await commitFirestoreDocWrite({
      docPath: `mediaAssets/${meta.fileId}`,
      mode: 'create',
      idToken,
      fields: {
        fileId: meta.fileId,
        ownerId: meta.ownerId,
        ownerName: meta.ownerName,
        module: meta.module,
        ...(meta.contextId ? { contextId: meta.contextId } : {}),
        originalName: meta.originalName,
        mimeType: meta.mimeType,
        kind: meta.kind,
        sizeBytes: meta.sizeBytes,
        sha256: meta.sha256,
        visibility: meta.visibility,
        authorizedUserIds: meta.authorizedUserIds,
        rightsConfirmed: meta.rightsConfirmed,
        moderationStatus: meta.moderationStatus,
        status: meta.status,
        storageDriver: 'firestore_durable',
        chunkCount,
        storageFileName: meta.storageFileName,
        exifStripped: meta.exifStripped,
        scanSummary: meta.scanSummary,
      },
      serverTimestampFields: ['createdAt', 'updatedAt'],
    });

    if (docCreated) {
      let allChunksOk = true;
      const batchSize = 5;
      for (let start = 0; start < chunkCount; start += batchSize) {
        const batchIndexes = Array.from(
          { length: Math.min(batchSize, chunkCount - start) },
          (_, idx) => start + idx
        );
        const results = await Promise.all(
          batchIndexes.map((idx) => {
            const slice = buffer.subarray(idx * CHUNK_SIZE_BYTES, (idx + 1) * CHUNK_SIZE_BYTES);
            return commitFirestoreDocWrite({
              docPath: `mediaAssets/${meta.fileId}/chunks/c_${idx}`,
              mode: 'create',
              idToken,
              fields: {
                ownerId: meta.ownerId,
                index: idx,
                data: slice,
              },
            });
          })
        );
        if (results.some((ok) => !ok)) {
          allChunksOk = false;
          break;
        }
      }
      if (allChunksOk) {
        finalDriver = 'firestore_durable';
      }
    }
  } else if (finalDriver === 's3_compatible' && idToken) {
    await commitFirestoreDocWrite({
      docPath: `mediaAssets/${meta.fileId}`,
      mode: 'create',
      idToken,
      fields: {
        fileId: meta.fileId,
        ownerId: meta.ownerId,
        ownerName: meta.ownerName,
        module: meta.module,
        ...(meta.contextId ? { contextId: meta.contextId } : {}),
        originalName: meta.originalName,
        mimeType: meta.mimeType,
        kind: meta.kind,
        sizeBytes: meta.sizeBytes,
        sha256: meta.sha256,
        visibility: meta.visibility,
        authorizedUserIds: meta.authorizedUserIds,
        rightsConfirmed: meta.rightsConfirmed,
        moderationStatus: meta.moderationStatus,
        status: meta.status,
        storageDriver: 's3_compatible',
        chunkCount: 0,
        storageFileName: meta.storageFileName,
        exifStripped: meta.exifStripped,
        scanSummary: meta.scanSummary,
      },
      serverTimestampFields: ['createdAt', 'updatedAt'],
    }).catch(() => false);
  }

  const persistedMeta: StoredFileMeta = {
    ...meta,
    storageDriver: finalDriver,
    chunkCount,
  };
  await saveStoredFileMeta(persistedMeta);
  return persistedMeta;
}

/**
 * Fetches metadata from local cache first, falling back to durable Firestore metadata
 * so files survive container restarts or cross-device access.
 */
export async function resolveDurableFileMeta(
  fileId: string,
  idToken?: string
): Promise<StoredFileMeta | null> {
  const safeId = fileId.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeId || safeId !== fileId) return null;

  const local = await getStoredFileMeta(safeId);
  if (local) return local;

  const remote = await fetchFirestoreDocAsUser('mediaAssets', safeId, idToken);
  if (!remote) return null;

  const mapped = mapDocToStoredMeta(remote);
  if (mapped) {
    await saveStoredFileMeta(mapped).catch(() => {});
  }
  return mapped;
}

/**
 * Reads binary attachment bytes from local cache or reconstructs them cleanly from S3/R2
 * or Firestore binary chunks on cold starts.
 */
export async function readDurableMediaBytes(
  meta: StoredFileMeta,
  idToken?: string
): Promise<Buffer | null> {
  const { filesDir } = await ensureStorageDirs();
  const localPath = path.join(filesDir, meta.storageFileName);

  try {
    return await fs.readFile(localPath);
  } catch {
    // Cache miss — restore from durable backend
  }

  if (meta.storageDriver === 's3_compatible') {
    const s3Cfg = getS3Config();
    if (s3Cfg) {
      const res = await signedS3Request({
        cfg: s3Cfg,
        method: 'GET',
        objectKey: `${meta.module}/${meta.storageFileName}`,
      });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const buf = Buffer.from(arr);
        await fs.writeFile(localPath, buf).catch(() => {});
        return buf;
      }
    }
  }

  const chunkCount = meta.chunkCount || 0;
  if (chunkCount > 0) {
    const parts: Buffer[] = [];
    for (let i = 0; i < chunkCount; i++) {
      const chunkDoc = await fetchFirestoreDocAsUser(
        `mediaAssets/${meta.fileId}/chunks`,
        `c_${i}`,
        idToken
      );
      if (!chunkDoc || !Buffer.isBuffer(chunkDoc.data)) {
        return null;
      }
      parts.push(chunkDoc.data);
    }
    const restored = Buffer.concat(parts);
    await fs.writeFile(localPath, restored).catch(() => {});
    return restored;
  }

  return null;
}

export async function updateDurableFileMeta(params: {
  meta: StoredFileMeta;
  idToken: string;
  isAdmin?: boolean;
}): Promise<void> {
  const { meta, idToken, isAdmin } = params;
  await saveStoredFileMeta(meta);

  const maskFields = isAdmin
    ? ['authorizedUserIds', 'status', 'contextId', 'moderationStatus', 'updatedAt']
    : ['authorizedUserIds', 'status', 'contextId', 'updatedAt'];

  const fields: Record<string, unknown> = {
    fileId: meta.fileId,
    ownerId: meta.ownerId,
    ownerName: meta.ownerName,
    module: meta.module,
    ...(meta.contextId ? { contextId: meta.contextId } : {}),
    originalName: meta.originalName,
    mimeType: meta.mimeType,
    kind: meta.kind,
    sizeBytes: meta.sizeBytes,
    sha256: meta.sha256,
    visibility: meta.visibility,
    authorizedUserIds: meta.authorizedUserIds,
    rightsConfirmed: meta.rightsConfirmed,
    moderationStatus: meta.moderationStatus,
    status: meta.status,
    storageDriver: meta.storageDriver || 'firestore_durable',
    chunkCount: meta.chunkCount || 0,
    storageFileName: meta.storageFileName,
    exifStripped: meta.exifStripped,
    scanSummary: meta.scanSummary,
  };

  await commitFirestoreDocWrite({
    docPath: `mediaAssets/${meta.fileId}`,
    mode: 'update',
    idToken,
    fields,
    updateMaskFields: maskFields,
    serverTimestampFields: ['updatedAt'],
  }).catch(() => false);
}

export async function deleteDurableMediaAsset(params: {
  meta: StoredFileMeta;
  idToken: string;
}): Promise<void> {
  const { meta, idToken } = params;
  const { filesDir } = await ensureStorageDirs();
  await fs.unlink(path.join(filesDir, meta.storageFileName)).catch(() => {});

  const s3Cfg = getS3Config();
  if (s3Cfg && meta.storageDriver === 's3_compatible') {
    await signedS3Request({
      cfg: s3Cfg,
      method: 'DELETE',
      objectKey: `${meta.module}/${meta.storageFileName}`,
    }).catch(() => null);
  }

  if (meta.chunkCount && meta.chunkCount > 0) {
    const indexes = Array.from({ length: meta.chunkCount }, (_, i) => i);
    await Promise.all(
      indexes.map((i) =>
        deleteFirestoreDocAsUser(`mediaAssets/${meta.fileId}/chunks/c_${i}`, idToken).catch(
          () => false
        )
      )
    );
  }

  meta.status = 'deleted';
  meta.updatedAt = new Date().toISOString();
  await updateDurableFileMeta({ meta, idToken });
}

export async function listDurableFileMeta(params: {
  idToken: string;
  uid: string;
  isAdmin: boolean;
}): Promise<StoredFileMeta[]> {
  const localItems = await listAllStoredFileMeta();
  const byId = new Map<string, StoredFileMeta>();
  for (const item of localItems) {
    byId.set(item.fileId, item);
  }

  const remoteDocs = await queryFirestoreCollectionAsUser({
    collectionId: 'mediaAssets',
    idToken: params.idToken,
    ownerIdFilter: params.isAdmin ? undefined : params.uid,
    limitCount: params.isAdmin ? 150 : 80,
  });

  for (const doc of remoteDocs) {
    const mapped = mapDocToStoredMeta(doc);
    if (mapped) {
      byId.set(mapped.fileId, mapped);
    }
  }

  return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
