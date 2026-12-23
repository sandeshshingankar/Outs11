'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Crop, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';

export type CropAspectRatio = 'free' | '1:1' | '4:3' | '16:9' | '9:16';

interface ImageCropModalProps {
  file: File;
  defaultRatio?: CropAspectRatio;
  onCancel: () => void;
  onApply: (croppedFile: File) => void;
}

const RATIO_VALUE: Record<CropAspectRatio, number | null> = {
  free: null,
  '1:1': 1,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};

export function ImageCropModal({
  file,
  defaultRatio = '4:3',
  onCancel,
  onApply,
}: ImageCropModalProps) {
  const [ratio, setRatio] = useState<CropAspectRatio>(defaultRatio);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0); // -100 to 100 %
  const [offsetY, setOffsetY] = useState(0); // -100 to 100 %
  const [rotation, setRotation] = useState(0);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState({ w: 800, h: 600 });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(file);
    Promise.resolve().then(() => {
      if (active) setImgSrc(url);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!imgSrc || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
      const targetAspect = RATIO_VALUE[ratio] || img.naturalWidth / img.naturalHeight;
      const previewW = 460;
      const previewH = Math.min(340, Math.round(previewW / targetAspect));
      canvas.width = previewW;
      canvas.height = previewH;

      ctx.fillStyle = '#17131F';
      ctx.fillRect(0, 0, previewW, previewH);

      ctx.save();
      ctx.translate(previewW / 2, previewH / 2);
      ctx.rotate((rotation * Math.PI) / 180);

      const baseScale = Math.max(previewW / img.naturalWidth, previewH / img.naturalHeight);
      const scale = baseScale * zoom;
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const maxShiftX = Math.max(0, (drawW - previewW) / 2);
      const maxShiftY = Math.max(0, (drawH - previewH) / 2);
      const dx = (offsetX / 100) * maxShiftX;
      const dy = (offsetY / 100) * maxShiftY;

      ctx.drawImage(img, -drawW / 2 + dx, -drawH / 2 + dy, drawW, drawH);
      ctx.restore();
    };
    img.src = imgSrc;
  }, [imgSrc, ratio, zoom, offsetX, offsetY, rotation]);

  const handleConfirm = () => {
    if (!imgSrc) return;
    const img = new Image();
    img.onload = () => {
      const targetAspect = RATIO_VALUE[ratio] || naturalSize.w / naturalSize.h;
      const outW = Math.min(1600, Math.max(800, Math.round(naturalSize.w)));
      const outH = Math.round(outW / targetAspect);
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#17131F';
      ctx.fillRect(0, 0, outW, outH);
      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((rotation * Math.PI) / 180);

      const baseScale = Math.max(outW / img.naturalWidth, outH / img.naturalHeight);
      const scale = baseScale * zoom;
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const maxShiftX = Math.max(0, (drawW - outW) / 2);
      const maxShiftY = Math.max(0, (drawH - outH) / 2);
      const dx = (offsetX / 100) * maxShiftX;
      const dy = (offsetY / 100) * maxShiftY;

      ctx.drawImage(img, -drawW / 2 + dx, -drawH / 2 + dy, drawW, drawH);
      ctx.restore();

      outCanvas.toBlob(
        (blob) => {
          if (!blob) return;
          const baseName = file.name.replace(/\.[^.]+$/, '');
          const cropped = new File([blob], `${baseName}_cropped.jpg`, {
            type: 'image/jpeg',
          });
          onApply(cropped);
        },
        'image/jpeg',
        0.88
      );
    };
    img.src = imgSrc;
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-5 max-w-lg w-full flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crop className="w-5 h-5 text-[#6025E8]" aria-hidden="true" />
            <h3 className="font-headline text-lg font-extrabold text-[#191522]">Crop &amp; Adjust Image</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close cropper"
            className="p-2 rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-2xl overflow-hidden bg-[#191522] flex items-center justify-center p-2 border-2 border-[#191522]">
          <canvas ref={canvasRef} className="max-w-full max-h-[300px] rounded-xl" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['free', '1:1', '4:3', '16:9', '9:16'] as CropAspectRatio[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRatio(r)}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                ratio === r
                  ? 'bg-brand-purple text-on-brand-purple'
                  : 'bg-light-surface border border-light-outline text-light-on-surface'
              }`}
            >
              {r === 'free' ? 'Original' : r}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRotation((rot) => (rot + 90) % 360)}
            className="ml-auto px-3 py-1 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Rotate</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-bold">
          <label className="flex flex-col gap-1">
            <span className="flex items-center justify-between">
              <span>Zoom</span>
              <span className="font-mono tabular-nums">{zoom.toFixed(1)}x</span>
            </span>
            <div className="flex items-center gap-1.5">
              <ZoomOut className="w-3.5 h-3.5 text-light-on-surface-variant" aria-hidden="true" />
              <input
                type="range"
                min={1}
                max={2.5}
                step={0.1}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-full accent-brand-purple"
              />
              <ZoomIn className="w-3.5 h-3.5 text-light-on-surface-variant" aria-hidden="true" />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span>Horizontal Pan</span>
            <input
              type="range"
              min={-100}
              max={100}
              value={offsetX}
              onChange={(e) => setOffsetX(Number(e.target.value))}
              className="w-full accent-brand-purple"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span>Vertical Pan</span>
            <input
              type="range"
              min={-100}
              max={100}
              value={offsetY}
              onChange={(e) => setOffsetY(Number(e.target.value))}
              className="w-full accent-brand-purple"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-light-outline-variant">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-full border border-light-outline text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
          >
            Crop &amp; Upload
          </button>
        </div>
      </div>
    </div>
  );
}
