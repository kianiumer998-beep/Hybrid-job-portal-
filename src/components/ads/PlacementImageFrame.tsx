import React from 'react';
import {
  CreativeImageAspectRatio,
  CreativeImageMode,
  PlacementImageLayoutConfig,
  PlacementImageLayoutKey,
  PlacementViewport,
  ResolvedPlacementImageLayout,
  resolvePlacementImageLayout
} from '../../types/ad';

export function usePlacementViewport(previewViewport?: PlacementViewport): PlacementViewport {
  const [viewport, setViewport] = React.useState<PlacementViewport>(() => {
    if (previewViewport) return previewViewport;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop';
    }
    return 'desktop';
  });

  React.useEffect(() => {
    if (previewViewport) {
      setViewport(previewViewport);
      return;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setViewport(mq.matches ? 'mobile' : 'desktop');
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, [previewViewport]);

  return previewViewport || viewport;
}

export function getImageAspectRatioStyle(ratio?: CreativeImageAspectRatio): string | undefined {
  if (!ratio || ratio === 'auto') return undefined;
  const parts = ratio.split('/');
  if (parts.length !== 2) return undefined;
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return undefined;
  return `${w} / ${h}`;
}

export function getEffectiveImageLayout(
  placement: PlacementImageLayoutKey,
  imageLayout?: PlacementImageLayoutConfig,
  viewport?: PlacementViewport
): ResolvedPlacementImageLayout {
  return resolvePlacementImageLayout(
    imageLayout ? { [placement]: imageLayout } : undefined,
    placement,
    viewport
  );
}

export function getSplitContainerVars(imagePercent: number): React.CSSProperties {
  const clamped = Math.min(70, Math.max(15, Math.round(Number(imagePercent) || 25)));
  return {
    ['--ad-img-pct' as any]: `${clamped}%`,
    ['--ad-txt-pct' as any]: `${100 - clamped}%`
  };
}

export function getPlacementContentRowClass(
  layoutMode: CreativeImageMode,
  gapClass = 'gap-3',
  alignClass = 'items-center'
): string {
  if (layoutMode === 'left') return `flex flex-row ${alignClass} ${gapClass}`;
  if (layoutMode === 'right') return `flex flex-row-reverse ${alignClass} ${gapClass}`;
  return `flex flex-col ${gapClass}`;
}

export function getMediaHeightClass(
  placement: PlacementImageLayoutKey,
  layout: ResolvedPlacementImageLayout
): string {
  const aspect = layout.imageAspectPreset || 'balanced';
  const isTop = layout.layoutMode === 'top';
  const pct = layout.imagePercent;

  if (placement === 'top-header') {
    if (isTop) {
      return aspect === 'compact' ? 'h-16 sm:h-20' : aspect === 'tall' ? 'h-24 sm:h-28' : 'h-20 sm:h-24';
    }
    return aspect === 'compact' ? 'h-14 sm:h-16' : aspect === 'tall' ? 'h-20 sm:h-24' : 'h-16 sm:h-20';
  }

  if (placement === 'toast-float') {
    if (isTop) {
      return aspect === 'compact' ? 'h-24' : aspect === 'tall' ? 'h-36' : 'h-28';
    }
    return aspect === 'compact' ? 'h-16 sm:h-20' : aspect === 'tall' ? 'h-24 sm:h-28' : 'h-20 sm:h-24';
  }

  if (placement === 'promo-discount-banner') {
    if (isTop) {
      return aspect === 'compact' ? 'h-28 sm:h-32' : aspect === 'tall' ? 'h-44 sm:h-52' : 'h-32 sm:h-40';
    }
    return aspect === 'compact' ? 'h-24 sm:h-28' : aspect === 'tall' ? 'h-36 sm:h-44' : 'h-28 sm:h-36';
  }

  if (placement === 'sidebar') {
    if (isTop) {
      if (aspect === 'auto') return pct >= 45 ? 'h-44' : 'h-36';
      return aspect === 'compact' ? 'h-28' : aspect === 'tall' ? 'h-52' : 'h-36';
    }
    return aspect === 'compact' ? 'h-24' : aspect === 'tall' ? 'h-36' : 'h-28';
  }

  if (placement === 'dynamic-announcement-card') {
    if (isTop) {
      return aspect === 'compact' ? 'h-28 sm:h-32' : aspect === 'tall' ? 'h-44 sm:h-52' : 'h-36 sm:h-40';
    }
    return aspect === 'compact' ? 'h-28 sm:h-32' : aspect === 'tall' ? 'h-40 sm:h-48' : 'h-32 sm:h-40';
  }

  if (placement === 'popup-modal') {
    if (isTop) {
      if (aspect === 'auto') return pct >= 45 ? 'h-48 sm:h-64' : 'h-36 sm:h-52';
      return aspect === 'compact' ? 'h-32 sm:h-40' : aspect === 'tall' ? 'h-52 sm:h-72' : 'h-40 sm:h-56';
    }
    return aspect === 'compact' ? 'h-44 sm:h-56' : aspect === 'tall' ? 'h-56 sm:h-80' : 'h-48 sm:h-68';
  }

  // feed-inline
  if (isTop) {
    return aspect === 'compact' ? 'h-36 sm:h-44' : aspect === 'tall' ? 'h-52 sm:h-64' : 'h-44 sm:h-52';
  }
  return aspect === 'compact' ? 'h-32 sm:h-36' : aspect === 'tall' ? 'h-48 sm:h-56' : 'h-36 sm:h-48';
}

export function getFrameStyleClasses(frameStyle?: 'clean' | 'glass' | 'bordered'): string {
  if (frameStyle === 'clean') {
    return 'bg-slate-950/35';
  }
  if (frameStyle === 'bordered') {
    return 'bg-slate-950/85 border border-white/20 shadow-lg';
  }
  return 'bg-slate-950/65 backdrop-blur-sm border border-white/15 shadow-md';
}

export function getObjectPositionClass(focal?: 'center' | 'top' | 'bottom'): string {
  if (focal === 'top') return 'object-top';
  if (focal === 'bottom') return 'object-bottom';
  return 'object-center';
}

interface PlacementBackgroundLayerProps {
  imageUrl?: string;
  alt?: string;
  layout: ResolvedPlacementImageLayout;
}

export const PlacementBackgroundLayer: React.FC<PlacementBackgroundLayerProps> = ({
  imageUrl,
  alt = '',
  layout
}) => {
  if (!imageUrl || !layout.enabled || layout.layoutMode !== 'background') return null;
  const opacityFraction = Math.min(0.95, Math.max(0.2, (layout.backgroundOverlayOpacity ?? 68) / 100));
  const softOpacity = Math.max(0.15, opacityFraction - 0.18);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-[inherit]">
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`w-full h-full ${
          layout.imageFit === 'contain' ? 'object-contain bg-slate-950' : 'object-cover'
        } ${getObjectPositionClass(layout.imageFocalPosition)}`}
      />
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(105deg, rgba(2,6,23,${opacityFraction.toFixed(2)}) 0%, rgba(2,6,23,${softOpacity.toFixed(2)}) 55%, rgba(2,6,23,${opacityFraction.toFixed(2)}) 100%)`
        }}
      />
    </div>
  );
};

export interface PlacementImageBoxProps {
  imageUrl?: string;
  alt: string;
  placement: PlacementImageLayoutKey;
  layout: ResolvedPlacementImageLayout;
  roundedClass?: string;
  className?: string;
  maxHeight?: number | string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  frameMode?: 'inset' | 'full-bleed';
  bleedInsetPx?: number;
}

export const PlacementImageBox: React.FC<PlacementImageBoxProps> = ({
  imageUrl,
  alt,
  placement,
  layout,
  roundedClass = 'rounded-xl',
  className = '',
  maxHeight,
  style,
  children,
  frameMode = 'inset',
  bleedInsetPx = 16
}) => {
  if (!imageUrl || !layout.enabled || layout.layoutMode === 'hidden' || layout.layoutMode === 'background') {
    return null;
  }

  const formattedMaxHeight = typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight;
  const aspectRatioStyle = formattedMaxHeight ? undefined : getImageAspectRatioStyle(layout.imageAspectRatio);
  const explicitHeightPx =
    !formattedMaxHeight && typeof layout.imageHeightPx === 'number' && layout.imageHeightPx >= 60
      ? `${Math.min(600, Math.round(layout.imageHeightPx))}px`
      : undefined;
  const heightClass = formattedMaxHeight || explicitHeightPx || aspectRatioStyle ? '' : getMediaHeightClass(placement, layout);
  const frameClass = getFrameStyleClasses(layout.frameStyle);
  const isSideSplit = layout.layoutMode === 'left' || layout.layoutMode === 'right';
  const clampedPct = Math.min(70, Math.max(15, Math.round(Number(layout.imagePercent) || 25)));

  const sideSplitStyle: React.CSSProperties = {
    ...(isSideSplit
      ? {
          width: formattedMaxHeight ? 'auto' : `${clampedPct}%`,
          maxWidth: `${clampedPct}%`,
          flexBasis: formattedMaxHeight ? 'auto' : `${clampedPct}%`,
          flexGrow: 0,
          flexShrink: 0,
          minWidth: 0
        }
      : {
          maxWidth: '100%'
        }),
    ...(aspectRatioStyle ? { aspectRatio: aspectRatioStyle } : {}),
    ...(explicitHeightPx ? { height: explicitHeightPx } : {}),
    ...(formattedMaxHeight
      ? {
          height: formattedMaxHeight,
          maxHeight: formattedMaxHeight
        }
      : {}),
    ...style
  };

  const isContained = layout.imageFit === 'contain' || Boolean(formattedMaxHeight);
  const isFullBleed = frameMode === 'full-bleed';
  const effectiveFrameClass = isFullBleed || isContained ? 'bg-transparent border-0 shadow-none backdrop-blur-0' : frameClass;
  const bleed = Math.max(0, Math.min(40, Number(bleedInsetPx) || 0));
  const fullBleedStyle: React.CSSProperties = isFullBleed && layout.layoutMode === 'top' && bleed > 0
    ? { width: `calc(100% + ${bleed * 2}px)`, maxWidth: 'none', marginLeft: `-${bleed}px`, marginRight: `-${bleed}px`, marginTop: `-${bleed}px`, borderRadius: 0 }
    : isFullBleed ? { borderRadius: 0 } : {};

  return (
    <div
      style={{ ...sideSplitStyle, ...fullBleedStyle }}
      className={`relative overflow-hidden ${isFullBleed ? 'rounded-none' : roundedClass} ${effectiveFrameClass} ${isSideSplit ? 'shrink-0' : 'w-full'} ${heightClass} ${className}`}
    >
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`block w-full h-full transition-transform duration-300 ${
          isContained ? 'object-contain' : 'object-cover group-hover:scale-[1.02]'
        } ${getObjectPositionClass(layout.imageFocalPosition)}`}
      />
      {children}
    </div>
  );
};
