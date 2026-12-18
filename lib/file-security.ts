import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type MediaKind = 'image' | 'video' | 'document' | 'archive';
export type MediaModule =
  | 'tasks'
  | 'learn'
 
  | 'partner'
  | 'ads'
  | 'chat'
  | 'disputes'
  | 'feedback'
  | 'verification';

export const UPLOAD_LIMITS_BYTES: Record<MediaKind, number> = {
  image: 5 * 1024 * 1024, // 5 MB
  video: 25 * 1024 * 1024, // 25 MB
  document: 10 * 1024 * 1024, // 10 MB
  archive: 25 * 1024 * 1024, // 25 MB
};

export const MAX_LISTING_IMAGES = 5;

export const ACCEPTED_MIME_MAP: Record<
  string,
  { kind: MediaKind; extensions: string[]; label: string }
> = {
  'image/jpeg': { kind: 'image', extensions: ['.jpg', '.jpeg'], label: 'JPEG' },
  'image/png': { kind: 'image', extensions: ['.png'], label: 'PNG' },
  'image/webp': { kind: 'image', extensions: ['.webp'], label: 'WebP' },
  'video/mp4': { kind: 'video', extensions: ['.mp4'], label: 'MP4' },
  'video/webm': { kind: 'video', extensions: ['.webm'], label: 'WebM' },
  'video/quicktime': { kind: 'video', extensions: ['.mov'], label: 'MOV' },
  'application/pdf': { kind: 'document', extensions: ['.pdf'], label: 'PDF' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    kind: 'document',
    extensions: ['.docx'],
    label: 'DOCX',
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    kind: 'document',
    extensions: ['.pptx'],
    label: 'PPTX',
  },
  'text/plain': { kind: 'document', extensions: ['.txt', '.md'], label: 'TXT' },
  'application/zip': { kind: 'archive', extensions: ['.zip'], label: 'ZIP' },
  'application/x-zip-compressed': { kind: 'archive', extensions: ['.zip'], label: 'ZIP' },
};

const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.msi',
  '.bat',
  '.cmd',
  '.sh',
  '.bash',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.jsx',
  '.tsx',
  '.jar',
  '.apk',
  '.dmg',
  '.pkg',
  '.iso',
  '.scr',
  '.com',
  '.pif',
  '.hta',
  '.html',
  '.htm',
  '.svg',
  '.php',
  '.py',
  '.rb',
  '.pl',
  '.cgi',
  '.elf',
  '.so',
  '.dylib',
]);

export type StorageDriverName = 'firestore_durable' | 's3_compatible' | 'local_dev';

export interface StoredFileMeta {
  fileId: string;
  ownerId: string;
  ownerName: string;
  module: MediaModule;
  contextId?: string;
  originalName: string;
  mimeType: string;
  kind: MediaKind;
  sizeBytes: number;
  sha256: string;
  visibility: 'public' | 'private';
  authorizedUserIds: string[];
  rightsConfirmed: boolean;
  moderationStatus: 'clean' | 'flagged' | 'quarantined' | 'removed';
  status: 'staging' | 'attached' | 'deleted';
  storageDriver?: StorageDriverName;
  chunkCount?: number;
  createdAt: string;
  updatedAt: string;
  storageFileName: string;
  exifStripped: boolean;
  scanSummary: string;
}

export function getStorageRoot(): string {
  const custom = process.env.OUTS11_STORAGE_DIR;
  return custom
    ? path.resolve(custom)
    : path.resolve(process.cwd(), '.outs11-storage');
}

export async function ensureStorageDirs() {
  const root = getStorageRoot();
  const filesDir = path.join(root, 'files');
  const metaDir = path.join(root, 'meta');
  const quarantineDir = path.join(root, 'quarantine');
  await fs.mkdir(filesDir, { recursive: true });
  await fs.mkdir(metaDir, { recursive: true });
  await fs.mkdir(quarantineDir, { recursive: true });
  return { root, filesDir, metaDir, quarantineDir };
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[\r\n\0<>:"/\\|?*]+/g, '_').trim();
  return (base || 'attachment').slice(0, 160);
}

/**
 * Inspect actual magic bytes of uploaded buffer to prevent MIME spoofing or disguised executables.
 */
export function validateMagicBytes(
  buf: Buffer,
  declaredMime: string,
  ext: string
): { valid: boolean; reason?: string } {
  if (buf.length < 4 && declaredMime !== 'text/plain') {
    return { valid: false, reason: 'File is empty or truncated.' };
  }

  // Always block PE (MZ), ELF, Mach-O, and shebang scripts regardless of extension
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    return { valid: false, reason: 'Executable Windows binary detected and blocked.' };
  }
  if (
    buf.length >= 4 &&
    buf[0] === 0x7f &&
    buf[1] === 0x45 &&
    buf[2] === 0x4c &&
    buf[3] === 0x46
  ) {
    return { valid: false, reason: 'Executable ELF binary detected and blocked.' };
  }
  if (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21) {
    return { valid: false, reason: 'Executable shell script header detected and blocked.' };
  }

  switch (declaredMime) {
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
        ? { valid: true }
        : { valid: false, reason: 'File header does not match JPEG format.' };

    case 'image/png':
      return buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
        ? { valid: true }
        : { valid: false, reason: 'File header does not match PNG format.' };

    case 'image/webp':
      return buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
        ? { valid: true }
        : { valid: false, reason: 'File header does not match WebP format.' };

    case 'video/mp4':
    case 'video/quicktime':
      return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp'
        ? { valid: true }
        : { valid: false, reason: 'Video file header does not match MP4/MOV container.' };

    case 'video/webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
        ? { valid: true }
        : { valid: false, reason: 'Video file header does not match WebM EBML signature.' };

    case 'application/pdf':
      return buf.subarray(0, 5).toString('ascii') === '%PDF-'
        ? { valid: true }
        : { valid: false, reason: 'Document header does not match valid PDF signature.' };

    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    case 'application/zip':
    case 'application/x-zip-compressed':
      return buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)
        ? { valid: true }
        : { valid: false, reason: `Archive/Office header does not match valid ${ext} ZIP signature.` };

    case 'text/plain': {
      const sample = buf.subarray(0, Math.min(buf.length, 4096));
      if (sample.includes(0x00)) {
        return { valid: false, reason: 'Binary data is not allowed inside plain text documents.' };
      }
      const lower = sample.toString('utf8').toLowerCase();
      if (lower.includes('<script') || lower.includes('<?php')) {
        return { valid: false, reason: 'Script tags are blocked in uploaded text documents.' };
      }
      return { valid: true };
    }

    default:
      return { valid: false, reason: 'Unsupported file type.' };
  }
}

/**
 * Inspect ZIP central directory entries to block path traversal, executables, scripts, and zip bombs.
 */
export function inspectZipArchiveSafety(buf: Buffer): {
  safe: boolean;
  entryCount: number;
  reason?: string;
} {
  // Locate End of Central Directory (PK\x05\x06) searching backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    return { safe: false, entryCount: 0, reason: 'Malformed or corrupted ZIP directory.' };
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > 500) {
    return { safe: false, entryCount: totalEntries, reason: 'ZIP archive contains too many entries (max 500).' };
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buf.length) {
      return { safe: false, entryCount: idx, reason: 'Corrupted ZIP central directory entry.' };
    }
    if (
      buf[cursor] !== 0x50 ||
      buf[cursor + 1] !== 0x4b ||
      buf[cursor + 2] !== 0x01 ||
      buf[cursor + 3] !== 0x02
    ) {
      return { safe: false, entryCount: idx, reason: 'Invalid ZIP central directory header.' };
    }

    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > 120 * 1024 * 1024) {
      return { safe: false, entryCount: idx, reason: 'ZIP archive exceeds safe uncompressed size limit (120 MB).' };
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > 100 && uncompressedSize > 1024 * 1024) {
      return { safe: false, entryCount: idx, reason: 'Suspicious compression ratio (possible zip bomb) blocked.' };
    }

    const entryName = buf
      .subarray(cursor + 46, Math.min(buf.length, cursor + 46 + nameLen))
      .toString('utf8');

    if (entryName.includes('..') || entryName.startsWith('/') || entryName.startsWith('\\')) {
      return { safe: false, entryCount: idx, reason: `Unsafe path traversal entry (${entryName}) blocked.` };
    }

    const entryExt = path.extname(entryName).toLowerCase();
    if (entryExt && DANGEROUS_EXTENSIONS.has(entryExt)) {
      return {
        safe: false,
        entryCount: idx,
        reason: `Blocked unsafe file inside ZIP archive: ${path.basename(entryName)}`,
      };
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return { safe: true, entryCount: totalEntries };
}

/**
 * Strip EXIF, GPS, XMP, and comment metadata segments from JPEG/PNG images for privacy.
 */
export function stripImageMetadata(buf: Buffer, mimeType: string): {
  buffer: Buffer;
  stripped: boolean;
} {
  if (mimeType === 'image/jpeg' && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    const outChunks: Buffer[] = [buf.subarray(0, 2)];
    let offset = 2;
    let stripped = false;

    while (offset + 4 <= buf.length) {
      if (buf[offset] !== 0xff) {
        outChunks.push(buf.subarray(offset));
        break;
      }
      const marker = buf[offset + 1];
      // Start of Scan (SOS) or EOI -> copy remainder verbatim
      if (marker === 0xda || marker === 0xd9) {
        outChunks.push(buf.subarray(offset));
        break;
      }
      // Standalone markers without length
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
        outChunks.push(buf.subarray(offset, offset + 2));
        offset += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buf.length) {
        outChunks.push(buf.subarray(offset));
        break;
      }
      // Strip APP1 (EXIF/XMP/GPS), APP2/APP12/APP13/APP14 metadata, COM (0xFE)
      const isMetadataMarker =
        marker === 0xe1 ||
        marker === 0xec ||
        marker === 0xed ||
        marker === 0xfe;

      if (isMetadataMarker) {
        stripped = true;
      } else {
        outChunks.push(buf.subarray(offset, offset + 2 + segLen));
      }
      offset += 2 + segLen;
    }

    return { buffer: Buffer.concat(outChunks), stripped };
  }

  if (
    mimeType === 'image/png' &&
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50
  ) {
    const outChunks: Buffer[] = [buf.subarray(0, 8)];
    let offset = 8;
    let stripped = false;
    const stripChunks = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);

    while (offset + 12 <= buf.length) {
      const length = buf.readUInt32BE(offset);
      const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
      const totalChunkLen = 12 + length;
      if (offset + totalChunkLen > buf.length) break;

      if (stripChunks.has(chunkType)) {
        stripped = true;
      } else {
        outChunks.push(buf.subarray(offset, offset + totalChunkLen));
      }
      offset += totalChunkLen;
      if (chunkType === 'IEND') break;
    }

    return { buffer: Buffer.concat(outChunks), stripped };
  }

  return { buffer: buf, stripped: false };
}

export function isDangerousFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  const ext = path.extname(lower);
  if (DANGEROUS_EXTENSIONS.has(ext)) return true;
  // Double extension trick e.g. report.pdf.exe
  const parts = lower.split('.');
  if (parts.length > 2) {
    for (let i = 1; i < parts.length; i++) {
      if (DANGEROUS_EXTENSIONS.has(`.${parts[i]}`)) return true;
    }
  }
  return false;
}

export async function saveStoredFileMeta(meta: StoredFileMeta): Promise<void> {
  const { metaDir } = await ensureStorageDirs();
  const metaPath = path.join(metaDir, `${meta.fileId}.json`);
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');
}

export async function getStoredFileMeta(fileId: string): Promise<StoredFileMeta | null> {
  const safeId = fileId.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeId || safeId !== fileId) return null;
  try {
    const { metaDir } = await ensureStorageDirs();
    const raw = await fs.readFile(path.join(metaDir, `${safeId}.json`), 'utf8');
    return JSON.parse(raw) as StoredFileMeta;
  } catch {
    return null;
  }
}

export async function listAllStoredFileMeta(): Promise<StoredFileMeta[]> {
  const { metaDir } = await ensureStorageDirs();
  const names = await fs.readdir(metaDir);
  const items: StoredFileMeta[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = await fs.readFile(path.join(metaDir, name), 'utf8');
      items.push(JSON.parse(raw) as StoredFileMeta);
    } catch {
      // ignore corrupted entry
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function computeStorageUsageSummary(sourceItems?: StoredFileMeta[]) {
  const all = sourceItems || (await listAllStoredFileMeta());
  let activeBytes = 0;
  let stagingBytes = 0;
  let quarantinedBytes = 0;
  let activeCount = 0;
  let stagingCount = 0;
  let quarantinedCount = 0;
  const byModule: Record<string, { count: number; bytes: number }> = {};
  const byModuleBytes: Record<string, number> = {};

  for (const item of all) {
    if (item.status === 'deleted' && item.moderationStatus !== 'quarantined') continue;
    if (item.moderationStatus === 'quarantined') {
      quarantinedCount += 1;
      quarantinedBytes += item.sizeBytes;
      continue;
    }
    if (item.status === 'staging') {
      stagingCount += 1;
      stagingBytes += item.sizeBytes;
    } else {
      activeCount += 1;
      activeBytes += item.sizeBytes;
    }
    if (!byModule[item.module]) byModule[item.module] = { count: 0, bytes: 0 };
    byModule[item.module].count += 1;
    byModule[item.module].bytes += item.sizeBytes;
    byModuleBytes[item.module] = (byModuleBytes[item.module] || 0) + item.sizeBytes;
  }

  return {
    totalFiles: activeCount + stagingCount,
    totalBytes: activeBytes + stagingBytes,
    totalActiveFiles: activeCount + stagingCount,
    totalActiveBytes: activeBytes + stagingBytes,
    totalQuarantinedFiles: quarantinedCount,
    totalStagingFiles: stagingCount,
    activeCount,
    activeBytes,
    stagingCount,
    stagingBytes,
    quarantinedCount,
    quarantinedBytes,
    byModule,
    byModuleBytes,
  };
}

export async function hashBufferSha256(buf: Buffer): Promise<string> {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
