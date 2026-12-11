import React, { useEffect, useMemo, useRef, useState } from 'react';

interface CampaignImageCropperProps {
  source: string;
  placementLabel: string;
  outputWidth: number;
  outputHeight: number;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}

type DragState = {
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  cropScale: number;
  resizeDirection: number;
};

export const CampaignImageCropper: React.FC<CampaignImageCropperProps> = ({
  source,
  placementLabel,
  outputWidth,
  outputHeight,
  onCancel,
  onApply
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [stageSize, setStageSize] = useState({ width: 640, height: 360 });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [cropScale, setCropScale] = useState(0.88);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [quality, setQuality] = useState(0.84);
  const [fitMode, setFitMode] = useState<'cover' | 'smart-fill'>('smart-fill');
  const [imageError, setImageError] = useState('');
  const [busy, setBusy] = useState(false);

  const aspectRatio = outputWidth / outputHeight;
  const cropSize = useMemo(() => {
    const width = stageSize.width * (fitMode === 'smart-fill' ? 1 : cropScale);
    return { width, height: width / aspectRatio };
  }, [stageSize.width, cropScale, aspectRatio, fitMode]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(1, entry.contentRect.width);
      setStageSize({ width, height: width / aspectRatio });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [aspectRatio]);

  const baseScale = imageSize.width && imageSize.height
    ? (fitMode === 'smart-fill'
      ? Math.min(cropSize.width / imageSize.width, cropSize.height / imageSize.height)
      : Math.max(cropSize.width / imageSize.width, cropSize.height / imageSize.height))
    : 1;
  const scale = baseScale * zoom;
  const renderedWidth = imageSize.width * scale;
  const renderedHeight = imageSize.height * scale;
  const maxX = Math.max(0, (renderedWidth - cropSize.width) / 2);
  const maxY = Math.max(0, (renderedHeight - cropSize.height) / 2);
  const safeOffset = {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y))
  };

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, mode: 'move' | 'resize', resizeDirection = 1) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: safeOffset.x,
      offsetY: safeOffset.y,
      cropScale,
      resizeDirection
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'move') {
      setOffset({
        x: drag.offsetX + event.clientX - drag.startX,
        y: drag.offsetY + event.clientY - drag.startY
      });
      return;
    }
    const delta = (event.clientX - drag.startX) / Math.max(1, stageSize.width);
    const nextScale = Math.max(0.55, Math.min(1, drag.cropScale + delta * 2 * drag.resizeDirection));
    setCropScale(nextScale);
  };

  const stopDrag = () => { dragRef.current = null; };

  const applyCrop = () => {
    const image = imageRef.current;
    if (!image || !image.naturalWidth || !image.naturalHeight || !scale) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to prepare the image editor.');
      if (fitMode === 'smart-fill') {
        // Fill any aspect-ratio difference with a blurred, enlarged copy of the same artwork.
        // The full, undistorted image is then drawn on top, so no blank bars appear and no content is lost.
        const coverScale = Math.max(outputWidth / image.naturalWidth, outputHeight / image.naturalHeight);
        const coverWidth = image.naturalWidth * coverScale;
        const coverHeight = image.naturalHeight * coverScale;
        ctx.save();
        ctx.filter = 'blur(28px)';
        ctx.drawImage(image, (outputWidth - coverWidth) / 2 - 36, (outputHeight - coverHeight) / 2 - 36, coverWidth + 72, coverHeight + 72);
        ctx.restore();
        // Match the editor preview: preserve the full-image blurred background,
        // then apply the same zoom and drag offset to the foreground artwork.
        const outputScale = outputWidth / cropSize.width;
        const drawWidth = renderedWidth * outputScale;
        const drawHeight = renderedHeight * outputScale;
        const outputOffsetX = safeOffset.x * outputScale;
        const outputOffsetY = safeOffset.y * outputScale;
        ctx.drawImage(
          image,
          (outputWidth - drawWidth) / 2 + outputOffsetX,
          (outputHeight - drawHeight) / 2 + outputOffsetY,
          drawWidth,
          drawHeight
        );
      } else {
        const left = (cropSize.width - renderedWidth) / 2 + safeOffset.x;
        const top = (cropSize.height - renderedHeight) / 2 + safeOffset.y;
        const sx = Math.max(0, -left / scale);
        const sy = Math.max(0, -top / scale);
        const sw = Math.min(image.naturalWidth - sx, cropSize.width / scale);
        const sh = Math.min(image.naturalHeight - sy, cropSize.height / scale);
        if (sw <= 0 || sh <= 0) throw new Error('The selected crop is outside the image.');
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, outputWidth, outputHeight);
      }
      onApply(canvas.toDataURL('image/webp', quality));
    } catch {
      setImageError('This image could not be exported. If it is an external URL, please re-upload the original image to enable editing.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Crop image for ${placementLabel}`}>
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-2xl sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-black text-white">Crop image · {placementLabel}</h3>
            <p className="mt-1 text-xs text-slate-400">Target: {outputWidth} × {outputHeight}px · {outputWidth === outputHeight ? 'Square' : outputWidth > outputHeight ? 'Landscape / Horizontal' : 'Portrait / Vertical'}</p>
            <p className="mt-1 text-xs text-slate-400">Image ko drag karein. Side handles se crop frame chhota/bara karein.</p>
          </div>
          <button type="button" onClick={onCancel} className="shrink-0 rounded-lg px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800">Close</button>
        </div>

        <div
          ref={stageRef}
          className="relative mx-auto w-full overflow-hidden rounded-xl border border-dashed border-slate-600 bg-slate-900"
          style={{ aspectRatio: String(aspectRatio) }}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
        >
          <div
            className="absolute left-1/2 top-1/2 overflow-hidden rounded-lg border-2 border-emerald-400 bg-slate-950 shadow-[0_0_0_999px_rgba(0,0,0,0.48)]"
            style={{ width: cropSize.width, height: cropSize.height, maxWidth: '100%', transform: 'translate(-50%, -50%)' }}
            onPointerDown={(event) => startDrag(event, 'move')}
          >
            {fitMode === 'smart-fill' && (
              <img
                src={source}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-90 blur-xl"
              />
            )}
            <img
              ref={imageRef}
              src={source}
              crossOrigin="anonymous"
              alt={`${placementLabel} crop preview`}
              draggable={false}
              onLoad={(event) => { setImageError(''); setImageSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); }}
              onError={() => setImageError('This image cannot be loaded for editing. Please re-upload the original image file.')} 
              className="pointer-events-none absolute max-w-none select-none"
              style={{
                width: renderedWidth,
                height: renderedHeight,
                left: '50%',
                top: '50%',
                transform: `translate(calc(-50% + ${safeOffset.x}px), calc(-50% + ${safeOffset.y}px))`
              }}
            />
            <div className="pointer-events-none absolute inset-0 border border-white/25" />
            {fitMode === 'cover' && (
              <>
            <div
              role="slider"
              aria-label="Resize crop area from left"
              aria-valuemin={55}
              aria-valuemax={100}
              aria-valuenow={Math.round(cropScale * 100)}
              className="absolute inset-y-0 left-0 z-20 flex w-5 cursor-ew-resize items-center justify-center bg-emerald-400/25 touch-none"
              onPointerDown={(event) => startDrag(event, 'resize', -1)}
            >
              <span className="h-10 w-1 rounded-full bg-white shadow" />
            </div>
            <div
              role="slider"
              aria-label="Resize crop area from right"
              aria-valuemin={55}
              aria-valuemax={100}
              aria-valuenow={Math.round(cropScale * 100)}
              className="absolute inset-y-0 right-0 z-20 flex w-5 cursor-ew-resize items-center justify-center bg-emerald-400/25 touch-none"
              onPointerDown={(event) => startDrag(event, 'resize', 1)}
            >
              <span className="h-10 w-1 rounded-full bg-white shadow" />
            </div>
              </>
            )}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="rounded-full bg-black/55 px-3 py-1 text-[10px] font-bold text-white">Selected crop</span>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-bold text-slate-300">Image display:</span>
          <button type="button" onClick={() => { setFitMode('smart-fill'); setZoom(1); setOffset({ x: 0, y: 0 }); }} className={`rounded-lg border px-3 py-2 text-xs font-bold ${fitMode === 'smart-fill' ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300' : 'border-slate-700 text-slate-300'}`}>Smart Fit · Full Image · No Gaps</button>
          <button type="button" onClick={() => { setFitMode('cover'); setZoom(1); setOffset({ x: 0, y: 0 }); }} className={`rounded-lg border px-3 py-2 text-xs font-bold ${fitMode === 'cover' ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300' : 'border-slate-700 text-slate-300'}`}>Crop to Fill</button>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="mb-1 flex justify-between text-xs font-bold text-slate-300"><span>Zoom</span><span>{Math.round(zoom * 100)}%</span></span>
            <input aria-label="Image zoom" type="range" min="1" max="3" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className="w-full accent-emerald-400" />
          </label>
          {fitMode === 'cover' && <label className="block min-w-0">
            <span className="mb-1 flex justify-between text-xs font-bold text-slate-300"><span>Crop frame width</span><span>{Math.round(cropScale * 100)}%</span></span>
            <input aria-label="Crop frame width" type="range" min="0.55" max="1" step="0.01" value={cropScale} onChange={(event) => setCropScale(Number(event.target.value))} className="w-full accent-emerald-400" />
          </label>}
          <label className="block min-w-0 sm:col-span-2">
            <span className="mb-1 flex justify-between text-xs font-bold text-slate-300"><span>Image compression / quality</span><span>{Math.round(quality * 100)}%</span></span>
            <input aria-label="Image output quality" type="range" min="0.55" max="0.95" step="0.05" value={quality} onChange={(event) => setQuality(Number(event.target.value))} className="w-full accent-emerald-400" />
            <span className="mt-1 block text-[10px] text-slate-500">Lower quality = smaller file. Smart Fit keeps the complete image visible and fills extra space with a soft blurred copy of the same image.</span>
          </label>
        </div>

        {imageError && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{imageError}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => { setZoom(1); setCropScale(0.88); setOffset({ x: 0, y: 0 }); setQuality(0.84); setFitMode('smart-fill'); setImageError(''); }} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-300">Reset adjustments</button>
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-300">Cancel</button>
            <button type="button" disabled={busy || !imageSize.width} onClick={applyCrop} className="rounded-xl bg-emerald-400 px-5 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">{busy ? 'Applying...' : 'Apply Crop'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};
