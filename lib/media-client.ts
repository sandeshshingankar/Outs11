export interface UploadedAttachment {
  fileId: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video' | 'document' | 'archive';
  sizeBytes: number;
  sha256?: string;
  visibility: 'public' | 'private';
  url: string;
  exifStripped?: boolean;
  scanSummary?: string;
}

export type UploadModuleKey =
  | 'tasks'
  | 'learn'
 
  | 'partner'
  | 'ads'
  | 'chat'
  | 'disputes'
  | 'feedback'
  | 'verification';

export const CLIENT_LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  videoBytes: 25 * 1024 * 1024,
  documentBytes: 10 * 1024 * 1024,
  archiveBytes: 25 * 1024 * 1024,
  maxListingImages: 5,
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function inferKindFromMimeOrName(mime: string, name: string): UploadedAttachment['kind'] | null {
  const m = mime.toLowerCase();
  const lowerName = name.toLowerCase();
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/.test(lowerName)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|webm|mov)$/.test(lowerName)) return 'video';
  if (
    m === 'application/pdf' ||
    m.includes('wordprocessingml') ||
    m.includes('presentationml') ||
    m === 'text/plain' ||
    /\.(pdf|docx|pptx|txt|md)$/.test(lowerName)
  ) {
    return 'document';
  }
  if (m.includes('zip') || lowerName.endsWith('.zip')) return 'archive';
  return null;
}

/**
 * Compress oversized images client-side using HTML5 Canvas (also strips EXIF).
 */
export async function compressImageIfNeeded(
  file: File,
  maxDimension = 1800,
  quality = 0.86
): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 450 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const targetType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const ext = targetType === 'image/png' ? '.png' : '.jpg';
            const base = file.name.replace(/\.[^.]+$/, '');
            resolve(new File([blob], `${base}${ext}`, { type: targetType }));
          },
          targetType,
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export async function markAttachmentsAttached(
  attachments: UploadedAttachment[],
  idToken: string,
  contextId: string,
  authorizedUserIds: string[] = []
): Promise<void> {
  await Promise.all(
    attachments.map((att) =>
      fetch(`/api/uploads/${encodeURIComponent(att.fileId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          status: 'attached',
          contextId,
          addAuthorizedUserIds: authorizedUserIds,
        }),
      }).catch(() => {})
    )
  );
}

export async function getFreshAttachmentUrl(
  att: UploadedAttachment,
  idToken?: string,
  contextId?: string
): Promise<string> {
  if (att.visibility === 'public') return `/api/uploads/${att.fileId}`;
  if (!idToken) return att.url;
  const qs = new URLSearchParams({ fileId: att.fileId });
  if (contextId) qs.set('contextId', contextId);
  const res = await fetch(`/api/uploads/token?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return att.url;
  const data = (await res.json()) as { url?: string };
  return data.url || att.url;
}
