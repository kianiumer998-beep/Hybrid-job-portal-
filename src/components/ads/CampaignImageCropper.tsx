import React, { useEffect, useRef, useState } from 'react';

interface CampaignImageCropperProps {
  source: string;
  aspectRatio: number;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}

export const CampaignImageCropper: React.FC<CampaignImageCropperProps> = ({
  source,
  aspectRatio,
  onCancel,
  onApply
}) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 640, height: 360 });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(1, entry.contentRect.width);
      setFrameSize({ width, height: width / Math.max(0.2, aspectRatio) });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [aspectRatio]);

  const baseScale = imageSize.width && imageSize.height
    ? Math.max(frameSize.width / imageSize.width, frameSize.height / imageSize.height)
    : 1;
  const scale = baseScale * zoom;
  const renderedWidth = imageSize.width * scale;
  const renderedHeight = imageSize.height * scale;
  const maxX = Math.max(0, (renderedWidth - frameSize.width) / 2);
  const maxY = Math.max(0, (renderedHeight - frameSize.height) / 2);
  const safeOffset = {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y))
  };

  const applyCrop = () => {
    const image = imageRef.current;
    if (!image || !image.naturalWidth || !image.naturalHeight || !scale) return;
    setBusy(true);
    try {
      const outputWidth = Math.min(1920, Math.max(640, Math.round(1200)));
      const outputHeight = Math.max(1, Math.round(outputWidth / aspectRatio));
      const left = (frameSize.width - renderedWidth) / 2 + safeOffset.x;
      const top = (frameSize.height - renderedHeight) / 2 + safeOffset.y;
      const sx = Math.max(0, -left / scale);
      const sy = Math.max(0, -top / scale);
      const sw = Math.min(image.naturalWidth - sx, frameSize.width / scale);
      const sh = Math.min(image.naturalHeight - sy, frameSize.height / scale);
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx || sw <= 0 || sh <= 0) throw new Error('Unable to crop this image.');
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, outputWidth, outputHeight);
      onApply(canvas.toDataURL('image/webp', 0.84));
    } catch {
      onCancel();
    } finally {
      setBusy(false);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, offsetX: safeOffset.x, offsetY: safeOffset.y };
  };
  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.offsetX + event.clientX - dragRef.current.x,
      y: dragRef.current.offsetY + event.clientY - dragRef.current.y
    });
  };
  const stopDrag = () => { dragRef.current = null; };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Crop campaign image">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-950 p-4 sm:p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white">Adjust your campaign image</h3>
            <p className="text-xs text-slate-400">Drag image to reposition and use zoom to frame the important area.</p>
          </div>
          <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800">Close</button>
        </div>
        <div
          ref={frameRef}
          className="relative mx-auto max-h-[55vh] w-full overflow-hidden rounded-xl border border-emerald-400/50 bg-slate-900 touch-none cursor-grab active:cursor-grabbing"
          style={{ aspectRatio: String(aspectRatio), maxHeight: '55vh' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
        >
          <img
            ref={imageRef}
            src={source}
            alt="Campaign crop preview"
            draggable={false}
            onLoad={(event) => setImageSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
            className="pointer-events-none absolute max-w-none select-none"
            style={{
              width: renderedWidth,
              height: renderedHeight,
              left: '50%',
              top: '50%',
              transform: `translate(calc(-50% + ${safeOffset.x}px), calc(-50% + ${safeOffset.y}px))`
            }}
          />
          <div className="pointer-events-none absolute inset-0 border border-white/30" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-black/55 px-3 py-1 text-[10px] font-bold text-white">Preview crop area</span>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <span className="text-xs font-bold text-slate-300">Zoom</span>
          <input aria-label="Image zoom" type="range" min="1" max="3" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className="min-w-0 flex-1 accent-emerald-400" />
          <span className="w-12 text-right text-xs font-mono text-slate-300">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }); }} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-300">Reset</button>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-300">Cancel</button>
          <button type="button" disabled={busy || !imageSize.width} onClick={applyCrop} className="rounded-xl bg-emerald-400 px-5 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">{busy ? 'Applying...' : 'Apply Crop'}</button>
        </div>
      </div>
    </div>
  );
};
