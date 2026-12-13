'use client';

import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Crop,
  FileArchive,
  FileText,
  Film,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { CropAspectRatio, ImageCropModal } from '@/components/ImageCropModal';
import {
  CLIENT_LIMITS,
  compressImageIfNeeded,
  formatBytes,
  inferKindFromMimeOrName,
  UploadedAttachment,
  UploadModuleKey,
} from '@/lib/media-client';

interface UploadQueueItem {
  localId: string;
  file: File;
  name: string;
  sizeBytes: number;
  kind: 'image' | 'video' | 'document' | 'archive';
  progress: number;
  status: 'uploading' | 'failed' | 'cancelled';
  error?: string;
  xhr?: XMLHttpRequest;
  replaceTargetId?: string;
}

interface MediaUploaderProps {
  module: UploadModuleKey;
  attachments: UploadedAttachment[];
  onChange: (next: UploadedAttachment[]) => void;
  coverFileId?: string;
  onCoverChange?: (fileId: string) => void;
  allowedKinds?: ('image' | 'video' | 'document' | 'archive')[];
  maxFiles?: number;
  maxImages?: number;
  visibility?: 'public' | 'private';
  contextId?: string;
  authorizedUserIds?: string[];
  enableCoverSelect?: boolean;
  enableReorder?: boolean;
  enableCrop?: boolean;
  defaultCropRatio?: CropAspectRatio;
  compact?: boolean;
  label?: string;
  helperText?: string;
}

export function MediaUploader({
  module,
  attachments,
  onChange,
  coverFileId,
  onCoverChange,
  allowedKinds = ['image', 'video', 'document', 'archive'],
  maxFiles = 5,
  maxImages = CLIENT_LIMITS.maxListingImages,
  visibility = 'public',
  contextId,
  authorizedUserIds = [],
  enableCoverSelect = false,
  enableReorder = false,
  enableCrop = true,
  defaultCropRatio = '4:3',
  compact = false,
  label = 'Attachments & Media',
  helperText,
}: MediaUploaderProps) {
  const { user, signInGoogle } = useFirebase();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(true);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [globalError, setGlobalError] = useState('');
  const [cropState, setCropState] = useState<{
    file: File;
    replaceTargetId?: string;
  } | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  const acceptAttribute = [
    allowedKinds.includes('image') ? 'image/jpeg,image/png,image/webp' : '',
    allowedKinds.includes('video') ? 'video/mp4,video/webm,video/quicktime' : '',
    allowedKinds.includes('document') ? '.pdf,.docx,.pptx,.txt' : '',
    allowedKinds.includes('archive') ? '.zip,application/zip' : '',
  ]
    .filter(Boolean)
    .join(',');

  const uploadSingleFile = async (
    rawFile: File,
    replaceId?: string,
    skipCropPrompt = false
  ) => {
    setGlobalError('');
    if (!user) {
      setGlobalError('Please sign in first to upload files.');
      return;
    }
    if (!user.emailVerified) {
      setGlobalError('Please verify your email address before uploading files.');
      return;
    }
    if (!rightsConfirmed) {
      setGlobalError('Please confirm ownership/permission before uploading.');
      return;
    }

    const kind = inferKindFromMimeOrName(rawFile.type, rawFile.name);
    if (!kind || !allowedKinds.includes(kind)) {
      setGlobalError(
        `Unsupported or disallowed file "${rawFile.name}". Allowed: ${allowedKinds.join(', ')}.`
      );
      return;
    }

    if (!replaceId && attachments.length >= maxFiles) {
      setGlobalError(`Maximum ${maxFiles} files allowed here.`);
      return;
    }

    const currentImages = attachments.filter((a) => a.kind === 'image').length;
    if (!replaceId && kind === 'image' && currentImages >= maxImages) {
      setGlobalError(`Maximum ${maxImages} listing images allowed.`);
      return;
    }

    const processedFile =
      kind === 'image' ? await compressImageIfNeeded(rawFile) : rawFile;

    const maxBytes =
      kind === 'image'
        ? CLIENT_LIMITS.imageBytes
        : kind === 'video'
          ? CLIENT_LIMITS.videoBytes
          : kind === 'document'
            ? CLIENT_LIMITS.documentBytes
            : CLIENT_LIMITS.archiveBytes;

    if (processedFile.size > maxBytes) {
      setGlobalError(
        `"${processedFile.name}" (${formatBytes(processedFile.size)}) exceeds the ${formatBytes(maxBytes)} limit for ${kind}s.`
      );
      return;
    }

    // Offer crop when user drops/picks single image if crop enabled and not skipped
    if (kind === 'image' && enableCrop && !skipCropPrompt && defaultCropRatio !== 'free') {
      // Non-blocking: let user upload immediately, plus offer crop button before/via Replace+Crop!
    }

    const localId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const idToken = await user.getIdToken();

    const formData = new FormData();
    formData.append('file', processedFile);
    formData.append('module', module);
    formData.append('rightsConfirmed', 'true');
    formData.append('visibility', visibility);
    if (contextId) formData.append('contextId', contextId);
    if (authorizedUserIds.length) {
      formData.append('authorizedUserIds', authorizedUserIds.join(','));
    }

    const xhr = new XMLHttpRequest();
    const queueEntry: UploadQueueItem = {
      localId,
      file: processedFile,
      name: processedFile.name,
      sizeBytes: processedFile.size,
      kind,
      progress: 5,
      status: 'uploading',
      xhr,
      replaceTargetId: replaceId,
    };

    setQueue((prev) => [queueEntry, ...prev]);

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable) return;
      const pct = Math.min(96, Math.max(8, Math.round((evt.loaded / evt.total) * 100)));
      setQueue((prev) =>
        prev.map((item) => (item.localId === localId ? { ...item, progress: pct } : item))
      );
    };

    xhr.onload = () => {
      try {
        const resJson = JSON.parse(xhr.responseText || '{}') as {
          attachment?: UploadedAttachment;
          message?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && resJson.attachment) {
          const newAtt = resJson.attachment;
          setQueue((prev) => prev.filter((item) => item.localId !== localId));

          if (replaceId) {
            onChange(attachments.map((a) => (a.fileId === replaceId ? newAtt : a)));
            if (coverFileId === replaceId && newAtt.kind === 'image') {
              onCoverChange?.(newAtt.fileId);
            }
          } else {
            const nextList = [...attachments, newAtt];
            onChange(nextList);
            if (!coverFileId && newAtt.kind === 'image') {
              onCoverChange?.(newAtt.fileId);
            }
          }
        } else {
          setQueue((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: 'failed',
                    error: resJson.message || `Upload rejected (${xhr.status})`,
                  }
                : item
            )
          );
        }
      } catch {
        setQueue((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? { ...item, status: 'failed', error: 'Unexpected upload response.' }
              : item
          )
        );
      }
    };

    xhr.onerror = () => {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'failed', error: 'Network interruption during upload.' }
            : item
        )
      );
    };

    xhr.onabort = () => {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'cancelled', error: 'Upload cancelled.' }
            : item
        )
      );
    };

    xhr.open('POST', '/api/uploads');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.send(formData);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const file of files) {
      await uploadSingleFile(file);
    }
  };

  const handleCancelQueueItem = (item: UploadQueueItem) => {
    if (item.status === 'uploading' && item.xhr) {
      item.xhr.abort();
    } else {
      setQueue((prev) => prev.filter((q) => q.localId !== item.localId));
    }
  };

  const handleRetryQueueItem = async (item: UploadQueueItem) => {
    setQueue((prev) => prev.filter((q) => q.localId !== item.localId));
    await uploadSingleFile(item.file, item.replaceTargetId, true);
  };

  const handleRemoveAttachment = async (att: UploadedAttachment) => {
    onChange(attachments.filter((a) => a.fileId !== att.fileId));
    if (coverFileId === att.fileId) {
      const remainingImg = attachments.find(
        (a) => a.fileId !== att.fileId && a.kind === 'image'
      );
      onCoverChange?.(remainingImg?.fileId || '');
    }
    if (user) {
      const token = await user.getIdToken().catch(() => '');
      if (token) {
        fetch(`/api/uploads/${encodeURIComponent(att.fileId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      }
    }
  };

  const moveAttachment = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= attachments.length) return;
    const copy = [...attachments];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const formatLegendParts = [
    allowedKinds.includes('image') ? 'Images (JPG/PNG/WebP, max 5 MB)' : '',
    allowedKinds.includes('video') ? 'Videos (MP4/WebM/MOV, max 25 MB)' : '',
    allowedKinds.includes('document') ? 'Docs (PDF/DOCX/PPTX/TXT, max 10 MB)' : '',
    allowedKinds.includes('archive') ? 'Project ZIP (max 25 MB)' : '',
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-light-on-surface">{label}</span>
        <span className="text-[11px] font-medium text-light-on-surface-variant tabular-nums">
          {attachments.length}/{maxFiles} attached
        </span>
      </div>

      {helperText && (
        <p className="text-xs font-medium text-light-on-surface-variant">{helperText}</p>
      )}

      {!user ? (
        <div className="p-3.5 rounded-2xl bg-brand-lavender/50 border border-light-outline flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-light-on-surface">
            Sign in with your OUTS11 account to upload verified media files.
          </span>
          <button
            type="button"
            onClick={() => signInGoogle().catch(() => {})}
            className="px-3.5 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
          >
            Sign in to Upload
          </button>
        </div>
      ) : (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFilesSelected(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed transition-colors ${
              compact ? 'p-3' : 'p-4'
            } ${
              dragActive
                ? 'border-brand-purple bg-brand-lavender/50'
                : 'border-light-outline bg-light-surface'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple={maxFiles > 1}
              accept={acceptAttribute}
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*,video/*"
              capture="environment"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={replaceInputRef}
              type="file"
              accept={acceptAttribute}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && replaceTargetId) {
                  void uploadSingleFile(file, replaceTargetId, true);
                }
                setReplaceTargetId(null);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-brand-lavender text-brand-purple grid place-items-center shrink-0">
                  <UploadCloud className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold text-light-on-surface">
                    Drag &amp; drop files here or browse from your device
                  </span>
                  <span className="text-[11px] font-medium text-light-on-surface-variant">
                    {formatLegendParts.join(' · ')}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-brand-purple-deep transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Browse Files</span>
                </button>
                {(allowedKinds.includes('image') || allowedKinds.includes('video')) && (
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="px-3 py-2 rounded-full bg-light-surface-container border border-light-outline text-light-on-surface text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-brand-purple transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Camera</span>
                  </button>
                )}
              </div>
            </div>

            {enableCrop && allowedKinds.includes('image') && (
              <div className="mt-2.5 pt-2 border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] font-medium text-light-on-surface-variant cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rightsConfirmed}
                    onChange={(e) => setRightsConfirmed(e.target.checked)}
                    className="rounded border-light-outline text-brand-purple focus:ring-brand-purple"
                  />
                  <span>I own or have permission to upload these files</span>
                </label>
                <label className="text-[11px] font-bold text-brand-purple hover:underline cursor-pointer inline-flex items-center gap-1">
                  <Crop className="w-3 h-3" aria-hidden="true" />
                  <span>Crop &amp; upload photo</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setCropState({ file: f });
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {(!enableCrop || !allowedKinds.includes('image')) && (
              <label className="mt-2.5 pt-2 border-t border-light-outline-variant flex items-center gap-2 text-[11px] font-medium text-light-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  className="rounded border-light-outline text-brand-purple focus:ring-brand-purple"
                />
                <span>I own or have permission to upload these files</span>
              </label>
            )}
          </div>
        </>
      )}

      {globalError && (
        <div className="p-2.5 rounded-xl bg-error-soft text-on-error-soft text-xs font-bold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{globalError}</span>
        </div>
      )}

      {/* Active Upload Progress & Retry Queue */}
      {queue.length > 0 && (
        <div className="flex flex-col gap-2">
          {queue.map((item) => (
            <div
              key={item.localId}
              className="p-2.5 rounded-xl bg-light-surface-container border border-light-outline flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold truncate">{item.name}</span>
                <span className="font-mono text-[11px] text-light-on-surface-variant shrink-0">
                  {formatBytes(item.sizeBytes)}
                </span>
              </div>
              {item.status === 'uploading' && (
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 rounded-full bg-brand-lavender overflow-hidden">
                    <div
                      className="h-full bg-brand-purple transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] font-bold tabular-nums">
                    {item.progress}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCancelQueueItem(item)}
                    className="p-1 text-light-on-surface-variant hover:text-error cursor-pointer"
                    aria-label="Cancel upload"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              {(item.status === 'failed' || item.status === 'cancelled') && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-error font-semibold">{item.error}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRetryQueueItem(item)}
                      className="px-2.5 py-1 rounded-full bg-brand-lavender text-on-brand-lavender font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelQueueItem(item)}
                      className="p-1 text-light-on-surface-variant hover:text-error cursor-pointer"
                      aria-label="Dismiss failed upload"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Uploaded Attachment Cards with Previews, Cover Select, Reorder, Replace, Remove */}
      {attachments.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {attachments.map((att, idx) => {
            const isCover = coverFileId === att.fileId;
            return (
              <div
                key={att.fileId}
                className={`p-2.5 rounded-2xl bg-light-surface-container border flex flex-col gap-2 ${
                  isCover ? 'border-brand-purple ring-2 ring-brand-lavender' : 'border-light-outline'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-light-surface border border-light-outline-variant shrink-0 flex items-center justify-center">
                    {att.kind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={att.url}
                        alt={att.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : att.kind === 'video' ? (
                      <video
                        src={att.url}
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : att.kind === 'archive' ? (
                      <FileArchive className="w-6 h-6 text-brand-purple" aria-hidden="true" />
                    ) : (
                      <FileText className="w-6 h-6 text-brand-purple" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate text-light-on-surface">
                      {att.name}
                    </p>
                    <p className="text-[11px] font-medium text-light-on-surface-variant tabular-nums">
                      {att.kind.toUpperCase()} · {formatBytes(att.sizeBytes)}
                      {att.visibility === 'private' ? ' · Private' : ''}
                    </p>
                    <div className="flex items-center gap-1 mt-1 text-[10px] font-bold text-success">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      <span>Stored{att.exifStripped ? ' · EXIF stripped' : ''}</span>
                    </div>
                  </div>
                </div>

                {att.kind === 'video' && (
                  <video
                    src={att.url}
                    controls
                    playsInline
                    className="w-full max-h-36 rounded-xl bg-brand-midnight"
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-light-outline-variant">
                  <div className="flex items-center gap-1">
                    {enableCoverSelect && att.kind === 'image' && (
                      <button
                        type="button"
                        onClick={() => onCoverChange?.(att.fileId)}
                        className={`px-2 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          isCover
                            ? 'bg-brand-purple text-on-brand-purple'
                            : 'bg-brand-lavender text-on-brand-lavender'
                        }`}
                      >
                        <Star className="w-3 h-3" aria-hidden="true" />
                        <span>{isCover ? 'Cover' : 'Set Cover'}</span>
                      </button>
                    )}

                    {enableReorder && attachments.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveAttachment(idx, -1)}
                          aria-label="Move earlier"
                          className="p-1 rounded-full hover:bg-light-surface disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === attachments.length - 1}
                          onClick={() => moveAttachment(idx, 1)}
                          aria-label="Move later"
                          className="p-1 rounded-full hover:bg-light-surface disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setReplaceTargetId(att.fileId);
                        replaceInputRef.current?.click();
                      }}
                      className="px-2 py-1 rounded-full bg-light-surface border border-light-outline text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:border-brand-purple"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Replace</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveAttachment(att)}
                      aria-label={`Remove ${att.name}`}
                      className="p-1.5 rounded-full text-light-on-surface-variant hover:text-error cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {cropState && (
        <ImageCropModal
          file={cropState.file}
          defaultRatio={defaultCropRatio}
          onCancel={() => setCropState(null)}
          onApply={(croppedFile) => {
            const target = cropState.replaceTargetId;
            setCropState(null);
            void uploadSingleFile(croppedFile, target, true);
          }}
        />
      )}
    </div>
  );
}
