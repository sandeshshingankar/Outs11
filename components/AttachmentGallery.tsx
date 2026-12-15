'use client';

import React, { useEffect, useState } from 'react';
import { Download, FileArchive, FileText, Film, Flag } from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { formatBytes, getFreshAttachmentUrl, UploadedAttachment } from '@/lib/media-client';

interface AttachmentGalleryProps {
  attachments: UploadedAttachment[];
  contextId?: string;
  onReportMedia?: (att: UploadedAttachment) => void;
  compact?: boolean;
}

export function AttachmentGallery({
  attachments,
  contextId,
  onReportMedia,
  compact = false,
}: AttachmentGalleryProps) {
  const { user } = useFirebase();
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const resolveAll = async () => {
      const privateOnes = attachments.filter((a) => a.visibility === 'private');
      if (privateOnes.length === 0 || !user) return;
      const token = await user.getIdToken().catch(() => '');
      if (!token || !active) return;

      const entries = await Promise.all(
        privateOnes.map(async (att) => {
          const url = await getFreshAttachmentUrl(att, token, contextId);
          return [att.fileId, url] as const;
        })
      );
      if (!active) return;
      setResolvedUrls((prev) => {
        const next = { ...prev };
        for (const [id, u] of entries) next[id] = u;
        return next;
      });
    };
    void resolveAll();
    return () => {
      active = false;
    };
  }, [attachments, user, contextId]);

  if (!attachments || attachments.length === 0) return null;

  return (
    <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
      {attachments.map((att) => {
        const mediaUrl = resolvedUrls[att.fileId] || att.url;
        return (
          <div
            key={att.fileId}
            className="rounded-2xl bg-light-surface border border-light-outline-variant p-2.5 flex flex-col gap-2"
          >
            {att.kind === 'image' && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={mediaUrl}
                alt={att.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-44 object-cover rounded-xl bg-light-surface-container"
              />
            )}
            {att.kind === 'video' && (
              <video
                src={mediaUrl}
                controls
                playsInline
                className="w-full max-h-48 rounded-xl bg-brand-midnight"
              />
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {att.kind === 'archive' ? (
                  <FileArchive className="w-4 h-4 text-brand-purple shrink-0" aria-hidden="true" />
                ) : att.kind === 'video' ? (
                  <Film className="w-4 h-4 text-brand-purple shrink-0" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4 text-brand-purple shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{att.name}</p>
                  <p className="text-[10px] font-medium text-light-on-surface-variant tabular-nums">
                    {formatBytes(att.sizeBytes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={`${mediaUrl}${mediaUrl.includes('?') ? '&' : '?'}download=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-full bg-brand-lavender text-on-brand-lavender text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  <span>Open</span>
                </a>
                {onReportMedia && (
                  <button
                    type="button"
                    onClick={() => onReportMedia(att)}
                    aria-label={`Report ${att.name}`}
                    className="p-1.5 rounded-full text-light-on-surface-variant hover:text-error cursor-pointer"
                  >
                    <Flag className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
