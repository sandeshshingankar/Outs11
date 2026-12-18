import { boundedBody } from '@/lib/request-guard';
import { allowBurst } from '@/lib/burst';
import crypto from 'node:crypto';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  ACCEPTED_MIME_MAP,
  computeStorageUsageSummary,
  hashBufferSha256,
  inspectZipArchiveSafety,
  isDangerousFilename,
  MediaModule,
  sanitizeFilename,
  StoredFileMeta,
  stripImageMetadata,
  UPLOAD_LIMITS_BYTES,
  validateMagicBytes,
} from '@/lib/file-security';
import {
  createSignedMediaToken,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import {
  listDurableFileMeta,
  persistMediaAsset,
} from '@/lib/storage-driver';

const VALID_MODULES = new Set<MediaModule>([
  'tasks',
  'learn',
  
  'partner',
  'ads',
  'chat',
  'disputes',
  'feedback',
  'verification',
]);

const ALWAYS_PRIVATE_MODULES = new Set<MediaModule>([
  'chat',
  'disputes',
  'feedback',
  'verification',
]);

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Please sign in with a verified account to upload files.' },
      { status: 401 }
    );
  }
  if (!allowBurst(user.uid, 'uploads', 12)) {
    return NextResponse.json({ error: 'RATE_LIMITED', message: 'Too many requests. Wait one minute and check status before retrying.' },
      { status: 429, headers: { 'Retry-After': '60' } });
  }

  try {
    const data = await boundedBody(req, Math.max(...Object.values(UPLOAD_LIMITS_BYTES)) + 65536);
    if (data instanceof Response) return data;
    const formData = await new Response(data, {headers: {'content-type': req.headers.get('content-type') || ''}}).formData();
    const file = formData.get('file');
    const modRaw = String(formData.get('module') || 'tasks').toLowerCase() as MediaModule;
    if (!VALID_MODULES.has(modRaw)) {
      return NextResponse.json({ error: 'INVALID_MODULE' }, { status: 400 });
    }
    const mod = modRaw;
    const rightsConfirmed = String(formData.get('rightsConfirmed') || '') === 'true';
    const requestedVis = String(formData.get('visibility') || 'public');
    const contextId = String(formData.get('contextId') || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
    const authorizedRaw = String(formData.get('authorizedUserIds') || '');

    if (!rightsConfirmed) {
      return NextResponse.json(
        {
          error: 'RIGHTS_CONFIRMATION_REQUIRED',
          message: 'Please confirm that you own or have permission to upload this content.',
        },
        { status: 400 }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'MISSING_FILE', message: 'No file received in upload request.' },
        { status: 400 }
      );
    }

    const safeOriginalName = sanitizeFilename(file.name);
    if (isDangerousFilename(safeOriginalName)) {
      return NextResponse.json(
        {
          error: 'BLOCKED_EXECUTABLE',
          message: `Blocked potentially unsafe file type: ${safeOriginalName}. Executables, scripts, and HTML/SVG files are not permitted.`,
        },
        { status: 400 }
      );
    }

    const mimeType = (file.type || '').toLowerCase();
    const mimeMeta = ACCEPTED_MIME_MAP[mimeType];
    if (!mimeMeta) {
      return NextResponse.json(
        {
          error: 'UNSUPPORTED_FORMAT',
          message: `Unsupported format (${mimeType || path.extname(safeOriginalName) || 'unknown'}). Allowed: JPEG, PNG, WebP, MP4, WebM, MOV, PDF, DOCX, PPTX, TXT, ZIP.`,
        },
        { status: 400 }
      );
    }

    const ext = path.extname(safeOriginalName).toLowerCase() || mimeMeta.extensions[0];
    if (!mimeMeta.extensions.includes(ext)) {
      return NextResponse.json(
        {
          error: 'EXTENSION_MISMATCH',
          message: `File extension (${ext}) does not match declared ${mimeMeta.label} format.`,
        },
        { status: 400 }
      );
    }

    const maxAllowed = UPLOAD_LIMITS_BYTES[mimeMeta.kind];
    if (file.size <= 0 || file.size > maxAllowed) {
      const limitMb = Math.round(maxAllowed / (1024 * 1024));
      return NextResponse.json(
        {
          error: 'FILE_TOO_LARGE',
          message: `${mimeMeta.kind.toUpperCase()} exceeds the ${limitMb} MB upload limit.`,
        },
        { status: 400 }
      );
    }

    const arrayBuf = await file.arrayBuffer();
    let buffer: Buffer = Buffer.from(arrayBuf);
    const sha256 = await hashBufferSha256(buffer);
    const fileId = `f_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const nowIso = new Date().toISOString();

    const magicCheck = validateMagicBytes(buffer, mimeType, ext);
    if (!magicCheck.valid) {
      const qMeta: StoredFileMeta = {
        fileId,
        ownerId: user.uid,
        ownerName: user.name,
        module: mod,
        contextId: contextId || undefined,
        originalName: safeOriginalName,
        mimeType,
        kind: mimeMeta.kind,
        sizeBytes: buffer.length,
        sha256,
        visibility: 'private',
        authorizedUserIds: [user.uid],
        rightsConfirmed: true,
        moderationStatus: 'quarantined',
        status: 'deleted',
        createdAt: nowIso,
        updatedAt: nowIso,
        storageFileName: `${fileId}.bin`,
        exifStripped: false,
        scanSummary: magicCheck.reason || 'Magic byte validation failed.',
      };
      await persistMediaAsset({
        meta: qMeta,
        buffer,
        idToken: user.rawToken,
        quarantine: true,
      });
      return NextResponse.json(
        {
          error: 'MALICIOUS_OR_INVALID_CONTENT',
          quarantined: true,
          message: magicCheck.reason || 'File failed server content verification and was quarantined.',
        },
        { status: 400 }
      );
    }

    let scanSummary = 'Passed magic-byte verification';
    if (mimeMeta.kind === 'archive') {
      const zipScan = inspectZipArchiveSafety(buffer);
      if (!zipScan.safe) {
        const qMeta: StoredFileMeta = {
          fileId,
          ownerId: user.uid,
          ownerName: user.name,
          module: mod,
          contextId: contextId || undefined,
          originalName: safeOriginalName,
          mimeType,
          kind: mimeMeta.kind,
          sizeBytes: buffer.length,
          sha256,
          visibility: 'private',
          authorizedUserIds: [user.uid],
          rightsConfirmed: true,
          moderationStatus: 'quarantined',
          status: 'deleted',
          createdAt: nowIso,
          updatedAt: nowIso,
          storageFileName: `${fileId}.bin`,
          exifStripped: false,
          scanSummary: zipScan.reason || 'Unsafe ZIP archive quarantined.',
        };
        await persistMediaAsset({
          meta: qMeta,
          buffer,
          idToken: user.rawToken,
          quarantine: true,
        });
        return NextResponse.json(
          {
            error: 'UNSAFE_ZIP_ARCHIVE',
            quarantined: true,
            message: zipScan.reason || 'ZIP archive failed safety scan and was quarantined.',
          },
          { status: 400 }
        );
      }
      scanSummary = `ZIP scanned (${zipScan.entryCount} safe entries)`;
    }

    const visibility: 'public' | 'private' =
      ALWAYS_PRIVATE_MODULES.has(mod) || requestedVis === 'private' ? 'private' : 'public';

    let exifStripped = false;
    if (mimeMeta.kind === 'image' && visibility === 'public') {
      const stripped = stripImageMetadata(buffer, mimeType);
      buffer = stripped.buffer;
      exifStripped = stripped.stripped;
    }

    const storageFileName = `${fileId}${ext}`;
    const extraAuthorized = mod === 'verification' ? [] : authorizedRaw
      .split(',')
      .map((s) => s.trim().replace(/[^a-zA-Z0-9_\-]/g, ''))
      .filter(Boolean);
    const authorizedUserIds = Array.from(new Set([user.uid, ...extraAuthorized])).slice(0, 10);

    const baseMeta: StoredFileMeta = {
      fileId,
      ownerId: user.uid,
      ownerName: user.name,
      module: mod,
      contextId: contextId || undefined,
      originalName: safeOriginalName,
      mimeType,
      kind: mimeMeta.kind,
      sizeBytes: buffer.length,
      sha256,
      visibility,
      authorizedUserIds,
      rightsConfirmed: true,
      moderationStatus: 'clean',
      status: 'staging',
      createdAt: nowIso,
      updatedAt: nowIso,
      storageFileName,
      exifStripped,
      scanSummary,
    };

    const persisted = await persistMediaAsset({
      meta: baseMeta,
      buffer,
      idToken: user.rawToken,
    });

    const signedToken =
      visibility === 'private' ? createSignedMediaToken(fileId, user.uid, 30 * 60 * 1000) : '';
    const url =
      visibility === 'private'
        ? `/api/uploads/${fileId}?st=${encodeURIComponent(signedToken)}`
        : `/api/uploads/${fileId}`;

    return NextResponse.json({
      attachment: {
        fileId,
        name: safeOriginalName,
        mimeType,
        kind: mimeMeta.kind,
        sizeBytes: buffer.length,
        sha256,
        visibility,
        storageDriver: persisted.storageDriver,
        url,
        exifStripped,
        scanSummary,
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'UPLOAD_FAILED', message: 'Unexpected server error while storing attachment.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const scope = req.nextUrl.searchParams.get('scope') || 'mine';
  const all = await listDurableFileMeta({
    idToken: user.rawToken,
    uid: user.uid,
    isAdmin: user.isAdmin,
  });

  if (scope === 'admin') {
    if (!user.isAdmin) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }
    const usage = await computeStorageUsageSummary(all);
    return NextResponse.json({
      usage,
      files: all.slice(0, 150),
    });
  }

  const mine = all.filter((f) => f.ownerId === user.uid && f.status !== 'deleted');
  const myBytes = mine.reduce((acc, item) => acc + item.sizeBytes, 0);
  return NextResponse.json({
    totalFiles: mine.length,
    totalBytes: myBytes,
    files: mine.slice(0, 80),
  });
}
