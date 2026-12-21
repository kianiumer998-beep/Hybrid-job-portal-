import React, { useMemo, useState } from 'react';
import {
  ALLOWED_IMAGE_ASPECT_RATIOS,
  Advertisement,
  CreativeImageAspectRatio,
  CreativeImageFit,
  CreativeImageMode,
  DEFAULT_PLACEMENT_IMAGE_LAYOUTS,
  PlacementDesktopGridColumns,
  PlacementImageLayoutConfig,
  PlacementImageLayoutKey,
  PlacementCardSettings,
  PlacementContentMode,
  PlacementViewport,
  ResponsiveImageLayoutOverride,
  resolvePlacementImageLayout,
  resolvePlacementCardSettings
} from '../../types/ad';
import { getCampaignImageSpec } from './campaignImageSpecs';
import {
  PlacementBackgroundLayer,
  PlacementImageBox,
  getPlacementContentRowClass,
  getSplitContainerVars
} from './PlacementImageFrame';
import {
  Check,
  Copy,
  Eye,
  Image as ImageIcon,
  Layers,
  Layout,
  LayoutGrid,
  Monitor,
  PanelLeft,
  PanelRight,
  PanelTop,
  RefreshCw,
  Sliders,
  Smartphone,
  Sparkles,
  Square
} from 'lucide-react';

interface PlacementMeta {
  id: PlacementImageLayoutKey;
  label: string;
  shortLabel: string;
  hint: string;
}

const PLACEMENTS: PlacementMeta[] = [
  {
    id: 'top-header',
    label: 'Top Header Announcement Banner',
    shortLabel: 'Top Header',
    hint: 'Sticky banner at top of portal — keep image compact (15–30%) or background so headline & CTA stay crisp.'
  },
  {
    id: 'feed-inline',
    label: 'Job Listings Feed Inline Card',
    shortLabel: 'Feed Inline',
    hint: 'Native sponsored card inside job search results — 25–40% left/right split or top showcase works best.'
  },
  {
    id: 'popup-modal',
    label: 'Centered Pop-up Lightbox Modal',
    shortLabel: 'Popup Modal',
    hint: 'Lightbox modal — use Full Image (Contain) on Top or 35–45% Left/Right split so posters are never cropped.'
  },
  {
    id: 'toast-float',
    label: 'Floating Toast Notification',
    shortLabel: 'Floating Toast',
    hint: 'Bottom-right compact card — 20–30% left/right thumbnail or dark-scrim background keeps alerts readable.'
  },
  {
    id: 'sidebar',
    label: 'Sidebar & Filter Widget Card',
    shortLabel: 'Sidebar Widget',
    hint: '300px sidebar column — Top showcase (Contain) or Background with overlay ensures vertical/square photos fit cleanly.'
  },
  {
    id: 'promo-discount-banner',
    label: 'Promotional Discount Banner',
    shortLabel: 'Promo Banner',
    hint: 'Landing promo strip — 20–30% side visual or subtle Background overlay pairs cleanly with promo codes & CTAs.'
  },
  {
    id: 'dynamic-announcement-card',
    label: 'Dynamic Announcement Card',
    shortLabel: 'Announcement Card',
    hint: 'Two-column landing announcements — 25–35% Left/Right split or Top Contain card keeps text & photo balanced.'
  }
];

const SAMPLE_WIDE_POSTER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 420">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#065f46"/><stop offset="55%" stop-color="#0f172a"/><stop offset="100%" stop-color="#312e81"/></linearGradient></defs>' +
      '<rect width="800" height="420" fill="url(#g)"/>' +
      '<circle cx="670" cy="110" r="95" fill="#10b981" fill-opacity="0.22"/>' +
      '<circle cx="130" cy="340" r="120" fill="#f59e0b" fill-opacity="0.16"/>' +
      '<rect x="44" y="46" width="190" height="36" rx="18" fill="#fbbf24"/>' +
      '<text x="139" y="70" font-family="sans-serif" font-size="16" font-weight="800" fill="#0f172a" text-anchor="middle">HIRING NOW 2026</text>' +
      '<text x="44" y="165" font-family="sans-serif" font-size="44" font-weight="900" fill="#ffffff">CAREER FAIR &amp; EXAMS</text>' +
      '<text x="44" y="218" font-family="sans-serif" font-size="24" font-weight="600" fill="#a7f3d0">1,200+ Verified Public &amp; Tech Openings</text>' +
      '<rect x="44" y="278" width="230" height="52" rx="14" fill="#10b981"/>' +
      '<text x="159" y="311" font-family="sans-serif" font-size="20" font-weight="800" fill="#022c22" text-anchor="middle">APPLY ONLINE</text>' +
    '</svg>'
  );

const SAMPLE_PORTRAIT_POSTER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 600">' +
      '<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e1b4b"/><stop offset="100%" stop-color="#064e3b"/></linearGradient></defs>' +
      '<rect width="420" height="600" fill="url(#p)"/>' +
      '<rect x="30" y="32" width="360" height="536" rx="22" fill="none" stroke="#fbbf24" stroke-width="4" stroke-opacity="0.65"/>' +
      '<text x="210" y="110" font-family="sans-serif" font-size="26" font-weight="900" fill="#fde68a" text-anchor="middle">SCHOLARSHIP NOTICE</text>' +
      '<text x="210" y="250" font-family="sans-serif" font-size="46" font-weight="900" fill="#ffffff" text-anchor="middle">100%</text>' +
      '<text x="210" y="305" font-family="sans-serif" font-size="28" font-weight="800" fill="#34d399" text-anchor="middle">MERIT GRANT</text>' +
      '<text x="210" y="410" font-family="sans-serif" font-size="18" font-weight="600" fill="#e2e8f0" text-anchor="middle">Full Poster Text Always Visible</text>' +
      '<rect x="90" y="470" width="240" height="48" rx="12" fill="#f59e0b"/>' +
      '<text x="210" y="501" font-family="sans-serif" font-size="18" font-weight="900" fill="#0f172a" text-anchor="middle">REGISTER TODAY</text>' +
    '</svg>'
  );

interface AdminPlacementImageStudioProps {
  layouts?: Partial<Record<PlacementImageLayoutKey, PlacementImageLayoutConfig>>;
  cardSettings?: Partial<Record<PlacementImageLayoutKey, PlacementCardSettings>>;
  onChangeCardSettings: (placement: PlacementImageLayoutKey, updates: Partial<PlacementCardSettings>) => void;
  ads?: Advertisement[];
  onChangeLayout: (placement: PlacementImageLayoutKey, updates: Partial<PlacementImageLayoutConfig>) => void;
  onReplaceAllLayouts: (nextLayouts: Record<PlacementImageLayoutKey, PlacementImageLayoutConfig>) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  isSaved?: boolean;
}

const SPLIT_PRESETS = [20, 25, 30, 40, 50] as const;
const GRID_SUPPORTED_PLACEMENTS: ReadonlyArray<PlacementImageLayoutKey> = [
  'promo-discount-banner',
  'dynamic-announcement-card'
];
const ASPECT_RATIO_LABELS: Record<CreativeImageAspectRatio, string> = {
  auto: 'Auto (Natural)',
  '16/9': '16:9 (Wide Banner)',
  '4/3': '4:3 (Standard)',
  '3/2': '3:2 (Landscape)',
  '1/1': '1:1 (Square)',
  '4/5': '4:5 (Portrait)',
  '21/9': '21:9 (Ultrawide)'
};

function formatCompactSummary(cfg: ReturnType<typeof resolvePlacementImageLayout>): string {
  if (!cfg.enabled || cfg.layoutMode === 'hidden') return 'Hidden';
  const mode =
    cfg.layoutMode === 'left'
      ? `Left ${cfg.imagePercent}%`
      : cfg.layoutMode === 'right'
      ? `Right ${cfg.imagePercent}%`
      : cfg.layoutMode === 'top'
      ? 'Top'
      : `BG ${cfg.backgroundOverlayOpacity}%`;
  const ratio = cfg.imageAspectRatio !== 'auto' ? ` · ${cfg.imageAspectRatio}` : '';
  const height = cfg.imageHeightPx ? ` · ${cfg.imageHeightPx}px` : '';
  return `${mode} · ${cfg.imageFit}${ratio}${height}`;
}

export const AdminPlacementImageStudio: React.FC<AdminPlacementImageStudioProps> = ({
  layouts,
  cardSettings,
  onChangeCardSettings,
  ads = [],
  onChangeLayout,
  onReplaceAllLayouts,
  onSave,
  isSaving = false,
  isSaved = false
}) => {
  const [selectedPlacement, setSelectedPlacement] = useState<PlacementImageLayoutKey>('feed-inline');
  const [previewSampleKind, setPreviewSampleKind] = useState<'wide' | 'portrait' | 'live'>('wide');
  const [previewViewport, setPreviewViewport] = useState<PlacementViewport>('desktop');
  const [editingViewport, setEditingViewport] = useState<PlacementViewport>('desktop');

  const currentMeta = PLACEMENTS.find((p) => p.id === selectedPlacement) || PLACEMENTS[0];
  const desktopConfig = resolvePlacementImageLayout(layouts, selectedPlacement, 'desktop');
  const mobileConfig = resolvePlacementImageLayout(layouts, selectedPlacement, 'mobile');
  const currentConfig = editingViewport === 'mobile' ? mobileConfig : desktopConfig;
  const previewConfig = previewViewport === 'mobile' ? mobileConfig : desktopConfig;
  const currentCardSettings = resolvePlacementCardSettings(cardSettings, selectedPlacement);
  const textPercent = 100 - currentConfig.imagePercent;
  const previewTextPercent = 100 - previewConfig.imagePercent;
  const imageSpec = getCampaignImageSpec(selectedPlacement);
  const supportsDesktopGrid = GRID_SUPPORTED_PLACEMENTS.includes(selectedPlacement);
  const currentDesktopGridCols: PlacementDesktopGridColumns =
    currentCardSettings.desktopGridColumns === 1 ? 1 : 2;

  const setViewportBoth = (vp: PlacementViewport) => {
    setEditingViewport(vp);
    setPreviewViewport(vp);
  };

  const updateViewportLayout = (patch: ResponsiveImageLayoutOverride) => {
    onChangeLayout(selectedPlacement, {
      [editingViewport]: patch
    });
  };

  const handleCopyOppositeViewport = () => {
    const sourceCfg = editingViewport === 'desktop' ? desktopConfig : mobileConfig;
    const targetVp: PlacementViewport = editingViewport === 'desktop' ? 'mobile' : 'desktop';
    onChangeLayout(selectedPlacement, {
      [targetVp]: {
        enabled: sourceCfg.enabled,
        layoutMode: sourceCfg.layoutMode,
        imagePercent: sourceCfg.imagePercent,
        imageFit: sourceCfg.imageFit,
        imageAspectPreset: sourceCfg.imageAspectPreset,
        imageAspectRatio: sourceCfg.imageAspectRatio,
        imageHeightPx: sourceCfg.imageHeightPx,
        backgroundOverlayOpacity: sourceCfg.backgroundOverlayOpacity,
        imageFocalPosition: sourceCfg.imageFocalPosition,
        frameStyle: sourceCfg.frameStyle
      }
    });
  };

  const liveSampleAd = useMemo(
    () =>
      ads.find((a) => a.placement === selectedPlacement && Boolean(a.imageUrl)) ||
      ads.find((a) => Boolean(a.imageUrl)),
    [ads, selectedPlacement]
  );

  const previewImageUrl =
    previewSampleKind === 'live' && liveSampleAd?.imageUrl
      ? liveSampleAd.imageUrl
      : previewSampleKind === 'portrait'
      ? SAMPLE_PORTRAIT_POSTER
      : SAMPLE_WIDE_POSTER;

  const handleApplyCurrentToAll = () => {
    const next: Record<PlacementImageLayoutKey, PlacementImageLayoutConfig> = {
      ...DEFAULT_PLACEMENT_IMAGE_LAYOUTS
    };
    const desktopSnapshot: ResponsiveImageLayoutOverride = {
      enabled: desktopConfig.enabled,
      layoutMode: desktopConfig.layoutMode,
      imagePercent: desktopConfig.imagePercent,
      imageFit: desktopConfig.imageFit,
      imageAspectPreset: desktopConfig.imageAspectPreset,
      imageAspectRatio: desktopConfig.imageAspectRatio,
      imageHeightPx: desktopConfig.imageHeightPx,
      backgroundOverlayOpacity: desktopConfig.backgroundOverlayOpacity,
      imageFocalPosition: desktopConfig.imageFocalPosition,
      frameStyle: desktopConfig.frameStyle
    };
    const mobileSnapshot: ResponsiveImageLayoutOverride = {
      enabled: mobileConfig.enabled,
      layoutMode: mobileConfig.layoutMode,
      imagePercent: mobileConfig.imagePercent,
      imageFit: mobileConfig.imageFit,
      imageAspectPreset: mobileConfig.imageAspectPreset,
      imageAspectRatio: mobileConfig.imageAspectRatio,
      imageHeightPx: mobileConfig.imageHeightPx,
      backgroundOverlayOpacity: mobileConfig.backgroundOverlayOpacity,
      imageFocalPosition: mobileConfig.imageFocalPosition,
      frameStyle: mobileConfig.frameStyle
    };
    for (const p of PLACEMENTS) {
      next[p.id] = {
        ...desktopConfig,
        desktop: { ...desktopSnapshot },
        mobile: { ...mobileSnapshot }
      };
    }
    onReplaceAllLayouts(next);
  };

  const handleRestoreAllRecommended = () => {
    const next: Record<PlacementImageLayoutKey, PlacementImageLayoutConfig> = {
      ...DEFAULT_PLACEMENT_IMAGE_LAYOUTS
    };
    for (const p of PLACEMENTS) {
      next[p.id] = { ...DEFAULT_PLACEMENT_IMAGE_LAYOUTS[p.id] };
    }
    onReplaceAllLayouts(next);
  };

  const layoutModeOptions: Array<{
    id: CreativeImageMode;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'left',
      label: 'Left Side',
      desc: `${currentConfig.imagePercent}% Image Left · ${textPercent}% Text Right`,
      icon: <PanelLeft className="w-4 h-4" />
    },
    {
      id: 'right',
      label: 'Right Side',
      desc: `${textPercent}% Text Left · ${currentConfig.imagePercent}% Image Right`,
      icon: <PanelRight className="w-4 h-4" />
    },
    {
      id: 'top',
      label: 'Top Showcase',
      desc: 'Full-width image band above text',
      icon: <PanelTop className="w-4 h-4" />
    },
    {
      id: 'background',
      label: 'Background',
      desc: `Full card photo + ${currentConfig.backgroundOverlayOpacity}% dark overlay`,
      icon: <Layers className="w-4 h-4" />
    },
    {
      id: 'hidden',
      label: 'Hide Image',
      desc: 'Text-only card (clean & minimal)',
      icon: <Square className="w-4 h-4" />
    }
  ];

  const isPreviewSideSplit = previewConfig.layoutMode === 'left' || previewConfig.layoutMode === 'right';
  const showPreviewMedia = previewConfig.enabled && previewConfig.layoutMode !== 'hidden';
  const previewUsesTwoColGrid = supportsDesktopGrid && previewViewport === 'desktop' && currentDesktopGridCols === 2;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl space-y-5 text-white">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-black uppercase tracking-wider text-indigo-300">
              Card Creative &amp; Image Display Engine
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-indigo-400 shrink-0" />
            <span>Placement Image Position, Split Ratio (%) &amp; Framing Controls</span>
          </h3>
          <p className="text-xs text-slate-400">
            Configure how user-uploaded ad images display on every placement card (Left, Right, Top, Full Background, or Hidden) and set exact Image vs. Written Content percentages so uploaded posters are always crisp and fully visible.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRestoreAllRecommended}
            className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
            <span>Recommended Defaults</span>
          </button>
          <button
            type="button"
            onClick={() => void onSave()}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 stroke-[3]" />}
            <span>{isSaving ? 'Saving...' : isSaved ? 'Layouts Saved ✓' : 'Save Image Layouts'}</span>
          </button>
        </div>
      </div>

      {/* Placement Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {PLACEMENTS.map((p) => {
          const cfg = resolvePlacementImageLayout(layouts, p.id, editingViewport);
          const isActive = selectedPlacement === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPlacement(p.id)}
              className={`text-left rounded-2xl p-2.5 border transition-all cursor-pointer ${
                isActive
                  ? 'bg-indigo-500/20 border-indigo-400 shadow-lg shadow-indigo-500/15'
                  : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className={`text-[11px] font-black truncate ${isActive ? 'text-white' : 'text-slate-200'}`}>
                {p.shortLabel}
              </div>
              <div className="mt-1 text-[10px] font-mono text-slate-400 truncate">
                {!cfg.enabled || cfg.layoutMode === 'hidden'
                  ? 'Text Only'
                  : cfg.layoutMode === 'background'
                  ? `BG · ${cfg.backgroundOverlayOpacity}%`
                  : cfg.layoutMode === 'top'
                  ? `Top · ${cfg.imageFit}`
                  : `${cfg.layoutMode === 'left' ? 'Left' : 'Right'} ${cfg.imagePercent}/${100 - cfg.imagePercent}%`}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Editor + Live Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left Controls (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
              <div>
                <h4 className="text-sm font-black text-white">{currentMeta.label}</h4>
                <p className="text-[11px] text-slate-400 mt-0.5">{currentMeta.hint}</p>
              </div>
              <label className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentConfig.enabled && currentConfig.layoutMode !== 'hidden'}
                  onChange={(e) =>
                    updateViewportLayout({
                      enabled: e.target.checked,
                      layoutMode: e.target.checked
                        ? currentConfig.layoutMode === 'hidden'
                          ? DEFAULT_PLACEMENT_IMAGE_LAYOUTS[selectedPlacement].layoutMode
                          : currentConfig.layoutMode
                        : 'hidden'
                    })
                  }
                  className="w-4 h-4 accent-indigo-400 cursor-pointer"
                />
                <span>
                  {editingViewport === 'mobile' ? 'Mobile ' : 'Desktop '}
                  {currentConfig.enabled && currentConfig.layoutMode !== 'hidden' ? 'Image Enabled' : 'Image Hidden'}
                </span>
              </label>
            </div>

            {/* Independent Desktop & Mobile Viewport Switcher */}
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setViewportBoth('desktop')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer ${
                      editingViewport === 'desktop'
                        ? 'bg-indigo-500 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewportBoth('mobile')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer ${
                      editingViewport === 'mobile'
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile Settings</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopyOppositeViewport}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-indigo-300" />
                  <span>Copy {editingViewport === 'desktop' ? 'Desktop → Mobile' : 'Mobile → Desktop'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px]">
                <div className={`rounded-lg px-2.5 py-1.5 border font-mono ${editingViewport === 'desktop' ? 'border-indigo-400/50 bg-indigo-500/10 text-indigo-100' : 'border-slate-800 bg-slate-900/60 text-slate-400'}`}>
                  <strong className="text-white">Desktop:</strong> {formatCompactSummary(desktopConfig)}
                </div>
                <div className={`rounded-lg px-2.5 py-1.5 border font-mono ${editingViewport === 'mobile' ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-100' : 'border-slate-800 bg-slate-900/60 text-slate-400'}`}>
                  <strong className="text-white">Mobile:</strong> {formatCompactSummary(mobileConfig)}
                </div>
              </div>
              <p className="text-[10px] text-slate-400">
                Editing <strong className={editingViewport === 'mobile' ? 'text-emerald-300' : 'text-indigo-300'}>{editingViewport === 'mobile' ? 'Mobile (< 768px)' : 'Desktop / Tablet (≥ 768px)'}</strong> only — changing one device never overwrites the other.
              </p>
            </div>

            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-3">
              <div>
                <h5 className="text-xs font-black text-emerald-200">Placement Content &amp; Card Height</h5>
                <p className="text-[10px] text-slate-400 mt-0.5">Per-placement controls. Auto preserves the current layout; minimum height expands naturally when content needs more room.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1 text-[11px] font-semibold text-slate-300"><span>Content Requirement</span>
                  <select value={currentCardSettings.contentMode} onChange={(e) => onChangeCardSettings(selectedPlacement, { contentMode: e.target.value as PlacementContentMode })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white">
                    <option value="image-only">Image Only</option><option value="text-only">Text Only</option><option value="image-text">Image + Text</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-semibold text-slate-300"><span>Image Frame / Spacing</span>
                  <select value={currentCardSettings.imageFrameMode} onChange={(e) => onChangeCardSettings(selectedPlacement, { imageFrameMode: e.target.value as 'inset' | 'full-bleed' })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white">
                    <option value="inset">Card Inside Card (Padding)</option><option value="full-bleed">Full Card Width (No Image Padding)</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-semibold text-slate-300"><span>Desktop Min Height</span>
                  <select value={currentCardSettings.desktopMinHeightPx ?? ''} onChange={(e) => onChangeCardSettings(selectedPlacement, { desktopMinHeightPx: e.target.value ? Number(e.target.value) : null })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white">
                    <option value="">Auto (Existing)</option>{[120,160,180,200,240,280,320,360,420].map((v) => <option key={v} value={v}>{v}px minimum</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-semibold text-slate-300"><span>Mobile Min Height</span>
                  <select value={currentCardSettings.mobileMinHeightPx ?? ''} onChange={(e) => onChangeCardSettings(selectedPlacement, { mobileMinHeightPx: e.target.value ? Number(e.target.value) : null })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white">
                    <option value="">Auto (Existing)</option>{[100,120,140,160,180,200,220,240,280,320].map((v) => <option key={v} value={v}>{v}px minimum</option>)}
                  </select>
                </label>
              </div>
              <p className="text-[10px] text-slate-400">Existing placements default to Image + Text. Text Only disables image use. Image Frame / Spacing independently controls inset (padded) or full-bleed image display for Image Only and Image + Text.</p>

              {supportsDesktopGrid && (
                <div className="pt-2.5 border-t border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <div className="text-[11px] font-black text-emerald-200 flex items-center gap-1.5">
                      <LayoutGrid className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Desktop Grid Layout</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Choose 1 or 2 columns on desktop. Mobile always renders 1 column for clean readability.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1 gap-1 shrink-0">
                    {([1, 2] as const).map((cols) => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => onChangeCardSettings(selectedPlacement, { desktopGridColumns: cols })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors cursor-pointer ${
                          currentDesktopGridCols === cols
                            ? 'bg-emerald-500 text-slate-950 shadow'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {cols === 1 ? '1 Column' : '2 Columns'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 1. Layout Mode */}
            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Layout className="w-3.5 h-3.5 text-indigo-400" />
                <span>1. Where Image Appears on Card</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {layoutModeOptions.map((opt) => {
                  const selected = currentConfig.layoutMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateViewportLayout({
                          layoutMode: opt.id,
                          enabled: opt.id !== 'hidden'
                        })
                      }
                      className={`rounded-xl p-2.5 border text-left transition-all cursor-pointer space-y-1 ${
                        selected
                          ? 'bg-indigo-500/20 border-indigo-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-black">
                        <span className={selected ? 'text-indigo-300' : 'text-slate-400'}>{opt.icon}</span>
                        <span>{opt.label}</span>
                      </div>
                      <div className="text-[9px] text-slate-400 leading-tight">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Image vs Text Split Percentage */}
            {currentConfig.layoutMode !== 'hidden' && (
              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      2. {currentConfig.layoutMode === 'background' ? 'Background Overlay Darkness' : 'Image vs. Written Content Split (%)'}
                    </span>
                  </div>
                  {currentConfig.layoutMode !== 'background' ? (
                    <span className="text-xs font-mono font-black text-emerald-300">
                      {currentConfig.imagePercent}% Image / {textPercent}% Written
                    </span>
                  ) : (
                    <span className="text-xs font-mono font-black text-amber-300">
                      {currentConfig.backgroundOverlayOpacity}% Dark Readability Scrim
                    </span>
                  )}
                </div>

                {currentConfig.layoutMode !== 'background' ? (
                  <>
                    {/* Dual Color Split Visual Bar */}
                    <div className="h-6 rounded-xl overflow-hidden border border-slate-700 flex text-[10px] font-black">
                      <div
                        style={{ width: `${currentConfig.imagePercent}%` }}
                        className="bg-indigo-500/40 border-r border-indigo-400/50 text-indigo-100 flex items-center justify-center truncate px-1"
                      >
                        {currentConfig.imagePercent}% Image
                      </div>
                      <div
                        style={{ width: `${textPercent}%` }}
                        className="bg-emerald-500/25 text-emerald-100 flex items-center justify-center truncate px-1"
                      >
                        {textPercent}% Written Content
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="range"
                        min={15}
                        max={70}
                        step={5}
                        value={currentConfig.imagePercent}
                        onChange={(e) =>
                          updateViewportLayout({
                            imagePercent: Math.min(70, Math.max(15, Number(e.target.value) || 25))
                          })
                        }
                        aria-label="Image split percentage"
                        className="flex-1 min-w-[160px] accent-indigo-400 cursor-pointer"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={15}
                          max={70}
                          value={currentConfig.imagePercent}
                          onChange={(e) =>
                            updateViewportLayout({
                              imagePercent: Math.min(70, Math.max(15, Math.round(Number(e.target.value) || 25)))
                            })
                          }
                          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center text-xs font-mono font-black text-white"
                        />
                        <span className="text-xs text-slate-400 font-bold">%</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {SPLIT_PRESETS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => updateViewportLayout({ imagePercent: pct })}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition-colors ${
                            currentConfig.imagePercent === pct
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          {pct}% Img / {100 - pct}% Text
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="range"
                      min={20}
                      max={95}
                      step={5}
                      value={currentConfig.backgroundOverlayOpacity}
                      onChange={(e) =>
                        updateViewportLayout({
                          backgroundOverlayOpacity: Math.min(95, Math.max(20, Number(e.target.value) || 70))
                        })
                      }
                      aria-label="Background dark overlay opacity"
                      className="flex-1 min-w-[160px] accent-amber-400 cursor-pointer"
                    />
                    <span className="w-14 text-center rounded-lg border border-slate-700 bg-slate-900 py-1 text-xs font-mono font-black text-amber-300">
                      {currentConfig.backgroundOverlayOpacity}%
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* 3. Image Framing, Aspect Ratio, Height & Fit */}
            {currentConfig.layoutMode !== 'hidden' && (
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300 block">Image Crop / Fit Mode</label>
                    <select
                      value={currentConfig.imageFit}
                      onChange={(e) =>
                        updateViewportLayout({ imageFit: e.target.value as CreativeImageFit })
                      }
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <option value="contain">Full Image (No Crop — Recommended)</option>
                      <option value="cover">Fill Frame (Edge-to-Edge Cover)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300 block">Media Frame Height</label>
                    <select
                      value={currentConfig.imageAspectPreset}
                      onChange={(e) =>
                        updateViewportLayout({ imageAspectPreset: e.target.value as 'auto' | 'compact' | 'balanced' | 'tall' })
                      }
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <option value="compact">Compact</option>
                      <option value="balanced">Balanced (Default)</option>
                      <option value="tall">Tall Showcase</option>
                      <option value="auto">Auto</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300 block">Image Aspect Ratio</label>
                    <select
                      value={currentConfig.imageAspectRatio}
                      onChange={(e) =>
                        updateViewportLayout({ imageAspectRatio: e.target.value as CreativeImageAspectRatio })
                      }
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      {ALLOWED_IMAGE_ASPECT_RATIOS.map((ratio) => (
                        <option key={ratio} value={ratio}>{ASPECT_RATIO_LABELS[ratio]}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-slate-300">Image Height (px)</label>
                      <label className="inline-flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={currentConfig.imageHeightPx === null}
                          onChange={(e) =>
                            updateViewportLayout({ imageHeightPx: e.target.checked ? null : 180 })
                          }
                          className="accent-indigo-400"
                        />
                        <span>Auto</span>
                      </label>
                    </div>
                    {currentConfig.imageHeightPx === null ? (
                      <div className="rounded-xl bg-slate-900/70 border border-slate-800 px-3 py-2 text-xs text-slate-400">
                        Auto (uses preset / aspect ratio)
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={60}
                          max={600}
                          step={10}
                          value={currentConfig.imageHeightPx}
                          onChange={(e) =>
                            updateViewportLayout({
                              imageHeightPx: Math.min(600, Math.max(60, Math.round(Number(e.target.value) || 180)))
                            })
                          }
                          aria-label="Image explicit height in pixels"
                          className="flex-1 min-w-0 accent-indigo-400 cursor-pointer"
                        />
                        <input
                          type="number"
                          min={60}
                          max={600}
                          value={currentConfig.imageHeightPx}
                          onChange={(e) =>
                            updateViewportLayout({
                              imageHeightPx: Math.min(600, Math.max(60, Math.round(Number(e.target.value) || 180)))
                            })
                          }
                          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center text-xs font-mono font-black text-white"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-300 block">Media Frame Style</label>
                    <select
                      value={currentConfig.frameStyle}
                      onChange={(e) =>
                        updateViewportLayout({ frameStyle: e.target.value as 'clean' | 'glass' | 'bordered' })
                      }
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <option value="glass">Glass Dark Backdrop (Recommended)</option>
                      <option value="bordered">Solid Bordered Frame</option>
                      <option value="clean">Clean Minimal Frame</option>
                    </select>
                  </div>

                  {currentConfig.imageFit === 'cover' && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-300 block">Cover Focal Point</label>
                      <select
                        value={currentConfig.imageFocalPosition}
                        onChange={(e) =>
                          updateViewportLayout({ imageFocalPosition: e.target.value as 'center' | 'top' | 'bottom' })
                        }
                        className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <option value="center">Center</option>
                        <option value="top">Top (Preserve Heads/Logos)</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <span className="text-[10px] text-slate-400">
                Tip: Using <strong className="text-emerald-300">Full Image (No Crop)</strong> ensures user-uploaded flyers &amp; banners never get cut off.
              </span>
              <button
                type="button"
                onClick={handleApplyCurrentToAll}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-indigo-300 cursor-pointer"
              >
                Apply This Layout to All 7 Placements
              </button>
            </div>
          </div>
        </div>

        {/* Right Live Preview (5 cols) */}
        <div className="xl:col-span-5 space-y-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-white">
                <Eye className="w-4 h-4 text-emerald-400" />
                <span>Live Card Preview · {currentMeta.shortLabel}</span>
              </div>
              <div className="flex items-center gap-1">
                {(['wide', 'portrait'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setPreviewSampleKind(kind)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer border ${
                      previewSampleKind === kind
                        ? 'bg-indigo-500 text-white border-indigo-400'
                        : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    {kind === 'wide' ? 'Wide Banner' : 'Portrait Poster'}
                  </button>
                ))}
                {liveSampleAd?.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewSampleKind('live')}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer border ${
                      previewSampleKind === 'live'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-900 text-emerald-300 border-slate-800'
                    }`}
                  >
                    Live Ad Image
                  </button>
                )}
              </div>
            </div>

            {/* Simulated Card Preview matching real component layout */}
            {imageSpec && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-100">
                <strong>{imageSpec.label} recommended upload:</strong> {imageSpec.width} × {imageSpec.height} px ({imageSpec.aspectRatio}).
                <span className="block text-indigo-200/80 mt-0.5">{imageSpec.guidance} The same artwork scales for desktop and mobile.</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-400 font-semibold">
                {supportsDesktopGrid
                  ? previewViewport === 'mobile'
                    ? 'Grid: 1 Column (Mobile always stacked)'
                    : `Grid: ${currentDesktopGridCols} ${currentDesktopGridCols === 1 ? 'Column' : 'Columns'} (Desktop)`
                  : `Showing ${previewViewport} layout`}
              </span>
              <div className="flex items-center justify-end gap-1">
                {(['desktop', 'mobile'] as const).map((viewport) => (
                  <button
                    key={viewport}
                    type="button"
                    onClick={() => setViewportBoth(viewport)}
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                      previewViewport === viewport
                        ? viewport === 'mobile'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-indigo-500 text-white border-indigo-400'
                        : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    {viewport === 'desktop' ? 'Desktop Preview' : 'Mobile Preview'}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{ maxWidth: previewViewport === 'mobile' ? 360 : '100%', marginInline: 'auto' }}
              className={`grid gap-2.5 ${previewUsesTwoColGrid ? 'grid-cols-2' : 'grid-cols-1'}`}
            >
              {(supportsDesktopGrid ? [0, 1] : [0]).map((cardIdx) => (
                <div
                  key={cardIdx}
                  style={{
                    ...getSplitContainerVars(previewConfig.imagePercent),
                    minHeight: (previewViewport === 'mobile' ? currentCardSettings.mobileMinHeightPx : currentCardSettings.desktopMinHeightPx) || undefined
                  }}
                  className={`group relative overflow-hidden rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/90 via-slate-900 to-indigo-950/80 ${currentCardSettings.contentMode === 'image-only' && currentCardSettings.imageFrameMode === 'full-bleed' ? 'p-0' : previewUsesTwoColGrid ? 'p-3' : 'p-4'} shadow-xl`}
                >
                  {showPreviewMedia && currentCardSettings.contentMode !== 'text-only' && (
                    <PlacementBackgroundLayer
                      imageUrl={previewImageUrl}
                      alt="Preview creative"
                      layout={previewConfig}
                    />
                  )}

                  <div
                    className={`relative z-10 ${getPlacementContentRowClass(
                      previewConfig.layoutMode,
                      isPreviewSideSplit ? 'gap-3 sm:gap-4' : 'gap-3'
                    )}`}
                  >
                    {showPreviewMedia && currentCardSettings.contentMode !== 'text-only' && previewConfig.layoutMode !== 'background' && (
                      <PlacementImageBox
                        imageUrl={previewImageUrl}
                        alt="Sample advertiser creative"
                        placement={selectedPlacement}
                        layout={previewConfig}
                        frameMode={currentCardSettings.imageFrameMode}
                        bleedInsetPx={currentCardSettings.contentMode === 'image-only' ? 0 : 16}
                        roundedClass="rounded-xl"
                      />
                    )}

                    <div className={`${isPreviewSideSplit ? 'flex-1 min-w-0' : 'flex-1 min-w-0 w-full'} space-y-2 text-left`}>
                      {currentCardSettings.contentMode !== 'image-only' && (
                      <>
                      <span className="inline-flex items-center gap-1 text-[9px] uppercase tracking-wider font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>{cardIdx === 0 ? (liveSampleAd?.badgeText || 'Sponsored Campaign') : 'Featured Notice'}</span>
                      </span>
                      <h5 className={`${previewUsesTwoColGrid ? 'text-xs' : 'text-sm sm:text-base'} font-black text-white leading-snug`}>
                        {cardIdx === 0
                          ? (liveSampleAd?.headline || 'Senior Software & Govt Recruitment Drive 2026')
                          : 'Verified Partner Campaign Slot 2'}
                      </h5>
                      <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-2">
                        {cardIdx === 0
                          ? (liveSampleAd?.bodyText || 'Full-width or split creative renders cleanly with crisp typography and balanced visual proportion.')
                          : 'Matches exact desktop/mobile grid & image layout rules configured above.'}
                      </p>
                      <div className="pt-1">
                        <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-[10px] font-black text-slate-950 shadow">
                          {cardIdx === 0 ? (liveSampleAd?.ctaText || 'Apply / Explore') : 'Learn More'} →
                        </span>
                      </div>
                      </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-white uppercase">{previewViewport}</strong> · Mode: <strong className="text-white uppercase">{previewConfig.layoutMode}</strong> · Fit:{' '}
                <strong className="text-emerald-300">{previewConfig.imageFit === 'contain' ? 'Contain (Full)' : 'Cover (Fill)'}</strong>
                {previewConfig.imageAspectRatio !== 'auto' && <> · Ratio: <strong className="text-amber-300">{previewConfig.imageAspectRatio}</strong></>}
                {previewConfig.imageHeightPx && <> · H: <strong className="text-sky-300">{previewConfig.imageHeightPx}px</strong></>}
              </span>
              <span className="font-mono text-indigo-300">
                {previewConfig.layoutMode === 'left' || previewConfig.layoutMode === 'right'
                  ? `${previewConfig.imagePercent}% / ${previewTextPercent}%`
                  : previewConfig.layoutMode === 'background'
                  ? `Scrim ${previewConfig.backgroundOverlayOpacity}%`
                  : previewConfig.layoutMode === 'top'
                  ? 'Top Band'
                  : 'Hidden'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPlacementImageStudio;
