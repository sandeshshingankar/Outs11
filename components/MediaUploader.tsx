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
  Loader2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { usePopup } from '@/components/PopupProvider';
import { checkHeaderFile } from './HeaderAds';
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
  label = 'Add photos or files',
  helperText,
}: MediaUploaderProps) {
  const { user, signInGoogle } = useFirebase();
  const { confirm, alert } = usePopup();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(true);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [globalError, setGlobalError] = useState('');
  const [removingFileId, setRemovingFileId] = useState<string | null>(null);
  const [cropState, setCropState] = useState<{
    file: File;
    replaceTargetId?: string;
  } | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  const showUploadError = (msg: string) => {
    setGlobalError(msg);
    void alert({
      title: 'Upload notice',
      message: msg,
      tone: 'error',
    });
  };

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
      showUploadError('Please sign in first to upload files.');
      return;
    }
    if (!user.emailVerified) {
      showUploadError('Please verify your email address before uploading.');
      return;
    }
    if (!rightsConfirmed) {
      showUploadError('Please confirm permission to upload.');
      return;
    }

    const kind = inferKindFromMimeOrName(rawFile.type, rawFile.name);
    if (!kind || !allowedKinds.includes(kind)) {
      showUploadError(`Unsupported file "${rawFile.name}".`);
      return;
    }

    if (!replaceId && attachments.length >= maxFiles) {
      showUploadError(`Max ${maxFiles} files allowed.`);
      return;
    }

    const currentImages = attachments.filter((a) => a.kind === 'image').length;
    if (!replaceId && kind === 'image' && currentImages >= maxImages) {
      showUploadError(`Max ${maxImages} images allowed.`);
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
      showUploadError(
        `"${processedFile.name}" (${formatBytes(processedFile.size)}) exceeds the ${formatBytes(maxBytes)} limit.`
      );
      return;
    }

    if (module === 'ads') {
      const issue = await checkHeaderFile(processedFile, kind === 'video');
      if (issue) {
        showUploadError(issue);
        return;
      }
    }

    if (kind === 'image' && enableCrop && !skipCropPrompt && defaultCropRatio !== 'free') {
      // Immediate upload enabled; optional crop picker stays available below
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
                    error: resJson.message || 'Upload failed.',
                  }
                : item
            )
          );
        }
      } catch {
        setQueue((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? { ...item, status: 'failed', error: 'Upload failed.' }
              : item
          )
        );
      }
    };

    xhr.onerror = () => {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'failed', error: 'Network error during upload.' }
            : item
        )
      );
    };

    xhr.onabort = () => {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'cancelled', error: 'Cancelled.' }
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
    if (module === 'ads' && fileList.length !== 1) {
      showUploadError('Choose a single header image or video.');
      return;
    }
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
    if (removingFileId) return;
    const confirmed = await confirm({
      title: 'Remove file?',
      message: `Remove "${att.name}" from this post?`,
      confirmLabel: 'Remove',
      cancelLabel: 'Keep File',
      tone: 'danger',
    });
    if (!confirmed) return;

    setRemovingFileId(att.fileId);
    setGlobalError('');
    try {
      if (user) {
        const token = await user.getIdToken();
        const res = await fetch(`/api/uploads/${encodeURIComponent(att.fileId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok && res.status !== 404) {
          const data = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(data.message || 'Could not remove this file from storage.');
        }
      }

      onChange(attachments.filter((a) => a.fileId !== att.fileId));
      if (coverFileId === att.fileId) {
        const remainingImg = attachments.find(
          (a) => a.fileId !== att.fileId && a.kind === 'image'
        );
        onCoverChange?.(remainingImg?.fileId || '');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete file.';
      setGlobalError(msg);
      void alert({
        title: 'File delete failed',
        message: msg,
        tone: 'error',
      });
    } finally {
      setRemovingFileId(null);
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

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[#191522] inline-flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-[#6025E8]" aria-hidden="true" />
          <span>{label}</span>
        </span>
        {attachments.length > 0 && (
          <span className="text-[11px] font-bold text-[#191522]/65 tabular-nums">
            {attachments.length}/{maxFiles}
          </span>
        )}
      </div>

      {helperText && (
        <p className="text-[11px] font-medium text-[#191522]/65">{helperText}</p>
      )}

      {!user ? (
        <div className="p-3 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#191522]">
            Sign in to add photos or files.
          </span>
          <button
            type="button"
            onClick={() => signInGoogle().catch(() => {})}
            className="min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold cursor-pointer"
          >
            Sign in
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
              compact ? 'p-3' : 'p-3.5'
            } ${
              dragActive
                ? 'border-[#6025E8] bg-[#EDE2FF]'
                : 'border-[#191522]/35 bg-white'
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

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#EDE2FF] border-2 border-[#191522] text-[#6025E8] grid place-items-center shrink-0">
                  <UploadCloud className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-[#191522]/75">
                  Drag &amp; drop or choose files
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#4F1CC4] transition-all whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Choose Files</span>
                </button>
                {(allowedKinds.includes('image') || allowedKinds.includes('video')) && (
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#EDE2FF] transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Camera</span>
                  </button>
                )}
              </div>
            </div>

            {enableCrop && allowedKinds.includes('image') && (
              <div className="mt-2 pt-2 border-t border-[#191522]/15 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] font-semibold text-[#191522]/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rightsConfirmed}
                    onChange={(e) => setRightsConfirmed(e.target.checked)}
                    className="rounded border-[#191522]/40 accent-[#6025E8]"
                  />
                  <span>I have permission to upload</span>
                </label>
                <label className="text-[11px] font-extrabold text-[#6025E8] hover:underline cursor-pointer inline-flex items-center gap-1">
                  <Crop className="w-3 h-3" aria-hidden="true" />
                  <span>Crop photo</span>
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
              <label className="mt-2 pt-2 border-t border-[#191522]/15 flex items-center gap-2 text-[11px] font-semibold text-[#191522]/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  className="rounded border-[#191522]/40 accent-[#6025E8]"
                />
                <span>I have permission to upload</span>
              </label>
            )}
          </div>
        </>
      )}

      {globalError && (
        <div className="p-2.5 rounded-xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#991B1B] text-xs font-bold flex items-start gap-2">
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
              className="p-2.5 rounded-xl bg-white border-2 border-[#191522] flex flex-col gap-1.5 text-[#191522]"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold truncate">{item.name}</span>
                <span className="font-mono text-[11px] text-[#191522]/65 shrink-0 tabular-nums">
                  {formatBytes(item.sizeBytes)}
                </span>
              </div>
              {item.status === 'uploading' && (
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 rounded-full bg-[#EDE2FF] overflow-hidden border border-[#191522]/20">
                    <div
                      className="h-full bg-[#6025E8] transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-[#6025E8]">
                    {item.progress}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCancelQueueItem(item)}
                    className="p-1 text-[#191522]/65 hover:text-[#DC2626] cursor-pointer"
                    aria-label="Cancel upload"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              {(item.status === 'failed' || item.status === 'cancelled') && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#DC2626] font-semibold">{item.error}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRetryQueueItem(item)}
                      className="px-2.5 py-1 rounded-full bg-[#6025E8] text-white border border-[#191522] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelQueueItem(item)}
                      className="p-1 text-[#191522]/65 hover:text-[#DC2626] cursor-pointer"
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
            const isDeleting = removingFileId === att.fileId;
            return (
              <div
                key={att.fileId}
                className={`p-2.5 rounded-2xl bg-white border-2 flex flex-col gap-2 text-[#191522] ${
                  isCover ? 'border-[#6025E8] shadow-[2px_2px_0_#6025E8]' : 'border-[#191522]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#EDE2FF] border-2 border-[#191522] shrink-0 flex items-center justify-center">
                    {att.kind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={att.url}
                        alt={att.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : att.kind === 'video' ? (
                      <Film className="w-6 h-6 text-[#0284C7]" aria-hidden="true" />
                    ) : att.kind === 'archive' ? (
                      <FileArchive className="w-6 h-6 text-[#6025E8]" aria-hidden="true" />
                    ) : (
                      <FileText className="w-6 h-6 text-[#191522]" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold truncate text-[#191522]">{att.name}</p>
                    <p className="text-[11px] font-medium text-[#191522]/65 tabular-nums">
                      {att.kind.toUpperCase()} · {formatBytes(att.sizeBytes)}
                      {att.visibility === 'private' ? ' · Private' : ''}
                    </p>
                    <div className="flex items-center gap-1 mt-1 text-[10px] font-extrabold text-[#166534]">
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
                    className="w-full max-h-36 rounded-xl bg-[#191522]"
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#191522]/15">
                  <div className="flex items-center gap-1">
                    {enableCoverSelect && att.kind === 'image' && (
                      <button
                        type="button"
                        onClick={() => onCoverChange?.(att.fileId)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer border ${
                          isCover
                            ? 'bg-[#D6F64A] text-[#191522] border-[#191522]'
                            : 'bg-[#FFF9EE] border-[#191522]/30 text-[#191522] hover:border-[#191522]'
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
                          className="p-1 rounded-full hover:bg-[#EDE2FF] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === attachments.length - 1}
                          onClick={() => moveAttachment(idx, 1)}
                          aria-label="Move later"
                          className="p-1 rounded-full hover:bg-[#EDE2FF] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => {
                        setReplaceTargetId(att.fileId);
                        replaceInputRef.current?.click();
                      }}
                      className="px-2.5 py-1 rounded-full bg-[#FFF9EE] border border-[#191522]/30 text-[11px] font-bold text-[#191522] inline-flex items-center gap-1 cursor-pointer hover:border-[#6025E8]"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Replace</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleRemoveAttachment(att)}
                      aria-label={`Remove ${att.name}`}
                      className="p-1.5 rounded-full text-[#191522]/65 hover:text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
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
