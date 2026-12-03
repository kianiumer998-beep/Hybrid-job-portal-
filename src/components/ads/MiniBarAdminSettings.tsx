import React from 'react';
import {
  AdPricingConfig,
  CampaignPlacementOption,
  PlacementRotationConfig,
  PlacementSequenceMode,
  DEFAULT_PLACEMENT_ROTATION_CONFIG,
  DEFAULT_PORTAL_PAGES_CONFIG,
  MiniBarDisplayLocation,
  MiniBarYourAdHereSyncLocation,
  AdOpportunityPlacementRule,
  getAllowedPageIdsForPlacement
} from '../../types/ad';
import MiniBarTicker from './MiniBarTicker';

interface MiniBarAdminSettingsProps {
  placement: CampaignPlacementOption;
  pricing: AdPricingConfig;
  showYourAdHere?: boolean;
  adPlacements?: Record<string, AdOpportunityPlacementRule>;
  onUpdatePlacement: (updates: Partial<CampaignPlacementOption>) => void;
  onUpdatePlacementRule?: (placementKey: string, updates: Partial<AdOpportunityPlacementRule>) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onToggleYourAdHere?: (enabled: boolean) => void;
  onUpdateMultiplier: (value: number) => void;
  onUpdateRotation: (updates: Partial<PlacementRotationConfig>) => void;
  onSave: () => void;
  isSaving: boolean;
  isSaved: boolean;
}

const MiniBarAdminSettings: React.FC<MiniBarAdminSettingsProps> = ({
  placement,
  pricing,
  showYourAdHere = true,
  adPlacements,
  onUpdatePlacement,
  onUpdatePlacementRule,
  onToggleEnabled,
  onToggleYourAdHere,
  onUpdateMultiplier,
  onUpdateRotation,
  onSave,
  isSaving,
  isSaved
}) => {
  const rotation: PlacementRotationConfig = {
    ...DEFAULT_PLACEMENT_ROTATION_CONFIG,
    intervalSeconds: 8,
    ...(placement.rotationSettings || {})
  };
  const isFree = placement.isFreeOverride === true;
  const hasManualRates = Object.values(placement.timeframeFixedRatesPkr || {}).some((rate) => Number(rate) > 0);
  const isManual = placement.rateEditMode === 'manual' || (!placement.rateEditMode && hasManualRates);
  const multiplier = Number(pricing.placementMultipliers?.['top-header-mini-bar'] ?? placement.multiplier ?? 0.85);
  const timeframeRates = placement.timeframeFixedRatesPkr || {};

  const updateManualRate = (unit: 'hourly' | 'daily' | 'weekly' | 'monthly', rawValue: string) => {
    const parsed = rawValue === '' ? undefined : Math.max(0, Math.min(10000000, Math.floor(Number(rawValue) || 0)));
    const nextRates = { ...timeframeRates };
    if (parsed && parsed > 0) nextRates[unit] = parsed;
    else delete nextRates[unit];
    onUpdatePlacement({
      rateEditMode: 'manual',
      timeframeFixedRatesPkr: Object.keys(nextRates).length ? nextRates : undefined
    });
  };

  const fieldClass = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white';
  const labelClass = 'space-y-1 text-[11px] font-semibold text-slate-400';
  const selectedLocations: MiniBarDisplayLocation[] = placement.miniBarLocations?.length
    ? placement.miniBarLocations
    : ['top-header'];
  const locations: { id: MiniBarDisplayLocation; label: string; description: string }[] = [
    { id: 'top-header', label: 'Top of Top Header Banner', description: 'Runs above the Top Header Banner at the very top of the page.' },
    { id: 'below-top-header', label: 'Bottom of Top Header Banner', description: 'Runs immediately below the Top Header Banner.' },
    { id: 'below-navbar', label: 'Below Sticky Navigation Bar (Header)', description: 'Sticks flush directly underneath the desktop & mobile navigation bar with zero gap.' },
    { id: 'below-announcement', label: 'Below site announcement', description: 'Immediately after the site-wide announcement message.' },
    { id: 'above-promo-banner', label: 'Above promotional banner', description: 'Appears right above the Promotional Discount Banner section.' },
    { id: 'below-promo-banner', label: 'Below promotional banner', description: 'After the landing page promotional banner section.' },
    { id: 'above-announcement-campaign', label: 'Above announcement campaign cards', description: 'Appears right above the Dynamic Announcement Cards block.' },
    { id: 'below-announcement-campaign', label: 'Below announcement campaign cards', description: 'After the landing page announcement / promotional card block.' },
    { id: 'before-job-feed', label: 'Future jobs / before job feed', description: 'At the start of the jobs area, before the job cards.' },
    { id: 'inline-job-feed', label: 'Inline job feed', description: 'Within the jobs area, between filters / premium access and job cards.' }
  ];
  const syncLocationsConfig: { id: MiniBarYourAdHereSyncLocation; label: string }[] = [
    { id: 'top-header', label: 'Top Header Banner' },
    { id: 'below-navbar', label: 'Below Sticky Navigation Bar (Flush)' },
    { id: 'promo-discount-banner', label: 'Promotional Discount Banner' },
    { id: 'dynamic-announcement-card', label: 'Dynamic Announcement Cards' },
    { id: 'feed-inline', label: 'Inline Job Feed' }
  ];
  const selectedSyncLocations: MiniBarYourAdHereSyncLocation[] = Array.isArray(placement.miniBarYourAdHereSyncLocations)
    ? placement.miniBarYourAdHereSyncLocations
    : ['top-header', 'promo-discount-banner', 'dynamic-announcement-card', 'feed-inline'];
  const effectiveAllowedPages = getAllowedPageIdsForPlacement('top-header-mini-bar', placement) || ['all', 'jobs', 'alerts', 'cv', 'dashboard'];

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-slate-900 p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-base font-black text-white">Mini Bar — Dedicated Settings</h3>
          <p className="mt-1 text-xs text-slate-400">Sirf Top Header Mini Bar ki global availability, rate, slot, rotation aur responsive appearance settings. Campaign ki start/end dates aur expiry reminders yahan configure nahi hotay.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-[10px] font-black ${placement.isEnabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
            {placement.isEnabled ? 'Mini Bar Enabled' : 'Mini Bar Disabled'}
          </span>
          <button type="button" onClick={onSave} disabled={isSaving}
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-50">
            {isSaving ? 'Saving…' : isSaved ? 'Saved ✓' : 'Save Mini Bar Settings'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3 cursor-pointer">
          <span><span className="block text-xs font-bold text-white">Enable Mini Bar</span><span className="block text-[10px] text-slate-500">Enables or disables the scrolling Mini Bar placement.</span></span>
          <input type="checkbox" checked={placement.isEnabled === true}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-emerald-400" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-slate-950 p-3 cursor-pointer">
          <span><span className="block text-xs font-bold text-amber-200">Show “Your Ad Here” Tab</span><span className="block text-[10px] text-slate-500">Attaches the compact “Your Ad Here” tab back-to-back beside the Mini Bar ticker.</span></span>
          <input type="checkbox" checked={showYourAdHere !== false}
            onChange={(e) => onToggleYourAdHere?.(e.target.checked)}
            className="h-4 w-4 accent-amber-400" />
        </label>
        <label className={labelClass}>
          <span>Maximum active Mini Bar campaigns (slots)</span>
          <input type="number" min={1} max={20} step={1} value={placement.maxConcurrentSlots ?? 1}
            onChange={(e) => onUpdatePlacement({ maxConcurrentSlots: Math.min(20, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
            className={fieldClass} />
        </label>
      </div>

      {/* Advertiser-Facing Label, Description & Allowed Target Pages */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 space-y-3">
        <div className="text-[11px] font-black uppercase tracking-wide text-slate-300">
          Advertiser Campaign Wizard Label &amp; Allowed Pages
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={labelClass}>
            <span>Placement Display Name (Shown to Users)</span>
            <input
              type="text"
              maxLength={80}
              value={placement.name || ''}
              onChange={(e) => onUpdatePlacement({ name: e.target.value })}
              placeholder="Mini Scrolling Bar (Top / Sticky Header)"
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            <span>Short Description (Shown to Users)</span>
            <input
              type="text"
              maxLength={180}
              value={placement.description || ''}
              onChange={(e) => onUpdatePlacement({ description: e.target.value })}
              placeholder="Slim scrolling text bar beside or below the header..."
              className={fieldClass}
            />
          </label>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold text-slate-400">Allowed Target Pages for Mini Bar Campaigns</div>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_PORTAL_PAGES_CONFIG.map((pg) => {
              const checked = effectiveAllowedPages.includes(pg.id);
              return (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => {
                    const next = checked
                      ? effectiveAllowedPages.filter((id) => id !== pg.id)
                      : [...effectiveAllowedPages, pg.id];
                    onUpdatePlacement({ allowedPageIds: next.length > 0 ? next : ['jobs'] });
                  }}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                    checked
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
                  }`}
                >
                  {pg.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Preview of Attached Single-Row Mini Bar + Your Ad Here Tab */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Live Single-Row Preview (Attached Back-to-Back)</span>
          <span className="text-emerald-400 font-mono">
            {placement.miniBarYourAdHerePosition === 'left' ? 'Your Ad Here (Left) + Ticker' : 'Ticker + Your Ad Here (Right)'}
          </span>
        </div>
        <div className="rounded-lg overflow-hidden border border-slate-800">
          <MiniBarTicker
            ads={[]}
            currentPage="jobs"
            onAdClick={() => {}}
            enabled={true}
            showYourAdHere={showYourAdHere !== false}
            onYourAdHereClick={() => {}}
            yourAdHerePosition={placement.miniBarYourAdHerePosition || 'right'}
            yourAdHereLabel={placement.miniBarYourAdHereText || 'Your Ad Here'}
            theme={placement.miniBarTheme || 'emerald'}
            showFallbackTicker={placement.miniBarShowFallbackTicker !== false}
            scrollDirection={placement.miniBarScrollDirection || 'right-to-left'}
            scrollDurationSeconds={placement.miniBarScrollDurationSeconds ?? 18}
            showSponsoredLabel={placement.miniBarShowSponsoredLabel !== false}
            desktopFontSize={placement.miniBarDesktopFontSize || 'compact'}
            mobileFontSize={placement.miniBarMobileFontSize || 'compact'}
            heightPx={placement.miniBarHeightPx ?? 28}
          />
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-xs font-black uppercase tracking-wide text-slate-300">Mini Bar Placement Rate</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className={labelClass}>
            <span>Billing</span>
            <select value={isFree ? 'free' : 'paid'} onChange={(e) => onUpdatePlacement({ isFreeOverride: e.target.value === 'free' })}
              className={fieldClass}>
              <option value="paid">Paid</option><option value="free">Free</option>
            </select>
          </label>
          {!isFree && <label className={labelClass}>
            <span>Rate method</span>
            <select value={isManual ? 'manual' : 'multiplier'} onChange={(e) => onUpdatePlacement({ rateEditMode: e.target.value as 'manual' | 'multiplier' })}
              className={fieldClass}>
              <option value="multiplier">Base Rate × Multiplier</option><option value="manual">Manual PKR rates</option>
            </select>
          </label>}
          {!isFree && !isManual && <label className={labelClass}>
            <span>Mini Bar multiplier (×)</span>
            <input type="number" min={0.05} max={10} step={0.05} value={multiplier}
              onChange={(e) => onUpdateMultiplier(Math.min(10, Math.max(0.05, Number(e.target.value) || 0.85)))}
              className={fieldClass} />
          </label>}
        </div>
        {!isFree && isManual && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {([
            ['hourly', 'Hourly PKR'],
            ['daily', '24-hour PKR'],
            ['weekly', 'Weekly PKR'],
            ['monthly', 'Monthly PKR']
          ] as const).map(([unit, label]) => (
            <label key={unit} className={labelClass}>
              <span>{label}</span>
              <input type="number" min={0} step={1} value={timeframeRates[unit] ?? ''}
                onChange={(e) => updateManualRate(unit, e.target.value)} className={fieldClass} />
            </label>
          ))}
        </div>}
        <label className={labelClass}>
          <span>Minimum campaign duration (hours)</span>
          <input type="number" min={1} max={2160} step={1} value={placement.minDurationHours ?? 6}
            onChange={(e) => onUpdatePlacement({ minDurationHours: Math.min(2160, Math.max(1, Math.floor(Number(e.target.value) || 6))) })}
            className={fieldClass} />
        </label>
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-4">
        <h4 className="text-xs font-black uppercase tracking-wide text-slate-300">Mini Bar Rotation</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">
            <input type="checkbox" checked={rotation.enabled} onChange={(e) => onUpdateRotation({ enabled: e.target.checked })} className="accent-emerald-400" />
            Rotation enabled
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">
            <input type="checkbox" checked={rotation.autoRotateTimed} onChange={(e) => onUpdateRotation({ autoRotateTimed: e.target.checked })} className="accent-emerald-400" />
            Auto-rotate by timer
          </label>
          <label className={labelClass}>
            <span>Rotation interval (seconds)</span>
            <input type="number" min={2} max={120} step={1} value={rotation.intervalSeconds}
              onChange={(e) => onUpdateRotation({ intervalSeconds: Math.min(120, Math.max(2, Math.floor(Number(e.target.value) || 8))) })}
              className={fieldClass} />
          </label>
          <label className={labelClass}>
            <span>Campaign sequence</span>
            <select value={rotation.sequenceMode} onChange={(e) => onUpdateRotation({ sequenceMode: e.target.value as PlacementSequenceMode })} className={fieldClass}>
              <option value="sequential_per_visit">Sequential</option><option value="shuffle_per_visit">Shuffle</option><option value="fixed">Fixed campaign</option>
            </select>
          </label>
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-4">
        <h4 className="text-xs font-black uppercase tracking-wide text-slate-300">Mini Bar Responsive Appearance</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className={labelClass}>
            <span>Bar height (px)</span>
            <input type="number" min={20} max={64} step={1}
              value={placement.miniBarHeightPx ?? 28}
              onChange={(e) => onUpdatePlacement({ miniBarHeightPx: Math.min(64, Math.max(20, Math.floor(Number(e.target.value) || 28))) })}
              className={fieldClass} />
            <span className="text-[10px] text-slate-500">Default 28px — matches the compact Your Ad Here control area.</span>
          </label>
          <div className="col-span-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-[10px] text-slate-500">Width remains full mobile viewport and responsive desktop row. Height can be adjusted independently.</div>
          <label className={labelClass}>
            <span>Desktop text size</span>
            <select value={placement.miniBarDesktopFontSize || 'compact'} onChange={(e) => onUpdatePlacement({ miniBarDesktopFontSize: e.target.value as 'compact' | 'standard' })} className={fieldClass}>
              <option value="compact">Compact</option><option value="standard">Standard</option>
            </select>
          </label>
          <label className={labelClass}>
            <span>Mobile text size</span>
            <select value={placement.miniBarMobileFontSize || 'compact'} onChange={(e) => onUpdatePlacement({ miniBarMobileFontSize: e.target.value as 'compact' | 'standard' })} className={fieldClass}>
              <option value="compact">Compact</option><option value="standard">Standard</option>
            </select>
          </label>
        </div>
        <div className="space-y-2 border-t border-slate-800 pt-4">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wide text-slate-300">Mini Bar Display Locations</h4>
            <p className="mt-1 text-[10px] text-slate-500">Select where this same placement can appear. Top Header Banner and its existing controls are not changed.</p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[520px] text-left text-[11px]">
              <thead className="bg-slate-950 text-slate-400"><tr><th className="p-3">Enable</th><th className="p-3">Placement</th><th className="p-3">Description</th></tr></thead>
              <tbody>
                {locations.map((location) => (
                  <tr key={location.id} className="border-t border-slate-800">
                    <td className="p-3"><input type="checkbox" checked={selectedLocations.includes(location.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? Array.from(new Set([...selectedLocations, location.id]))
                          : selectedLocations.filter((id) => id !== location.id);
                        onUpdatePlacement({ miniBarLocations: next.length ? next : ['top-header'] });
                      }} className="accent-emerald-400" /></td>
                    <td className="p-3 font-bold text-white">{location.label}</td>
                    <td className="p-3 text-slate-400">{location.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Single Side-by-Side Sync with "Your Ad Here" */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wide text-amber-200">Side-by-Side Sync with “Your Ad Here”</h4>
              <p className="mt-0.5 text-[11px] text-slate-400">Run Mini Bar horizontally in the exact same row next to enabled “Your Ad Here” placements without hiding the “Your Ad Here” button.</p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-lg border border-amber-500/35 bg-slate-950 px-3 py-2 text-xs font-bold text-amber-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={placement.miniBarSyncWithYourAdHere === true}
                onChange={(e) => onUpdatePlacement({ miniBarSyncWithYourAdHere: e.target.checked })}
                className="h-4 w-4 accent-amber-400"
              />
              <span>Enable Side-by-Side Sync</span>
            </label>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[540px] text-left text-[11px]">
              <thead className="bg-slate-950 text-slate-400">
                <tr>
                  <th className="p-3">Placement</th>
                  <th className="p-3">“Your Ad Here” Status</th>
                  <th className="p-3">CTA Position</th>
                  <th className="p-3">Pair Mini Bar Side-by-Side</th>
                </tr>
              </thead>
              <tbody>
                {syncLocationsConfig.map((item) => {
                  const rule = adPlacements?.[item.id];
                  const ctaEnabled = rule ? rule.enabled !== false : true;
                  const modeLabel = rule?.displayMode === 'each_card'
                    ? 'Inside each card'
                    : rule?.displayMode === 'manual'
                      ? 'Manual'
                      : rule?.displayMode === 'placement_level'
                        ? 'At placement'
                        : 'Category';
                  const isSynced = selectedSyncLocations.includes(item.id);
                  return (
                    <tr key={item.id} className="border-t border-slate-800">
                      <td className="p-3 font-bold text-white">{item.label}</td>
                      <td className="p-3">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ctaEnabled}
                            onChange={(e) => onUpdatePlacementRule?.(item.id, { enabled: e.target.checked })}
                            className="accent-amber-400"
                          />
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ctaEnabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                            {ctaEnabled ? `Enabled · ${modeLabel}` : 'Disabled'}
                          </span>
                        </label>
                      </td>
                      <td className="p-3">
                        <select
                          value={rule?.ctaPosition || 'top'}
                          onChange={(e) => onUpdatePlacementRule?.(item.id, { ctaPosition: e.target.value as 'top' | 'bottom' })}
                          className="rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-[11px] text-white"
                        >
                          <option value="top">Top</option>
                          <option value="bottom">Bottom</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!placement.miniBarSyncWithYourAdHere}
                            checked={isSynced}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? Array.from(new Set([...selectedSyncLocations, item.id]))
                                : selectedSyncLocations.filter((id) => id !== item.id);
                              onUpdatePlacement({ miniBarYourAdHereSyncLocations: next });
                            }}
                            className="accent-emerald-400 disabled:opacity-40"
                          />
                          <span className="text-slate-300">{isSynced ? 'Inline Row' : 'Off'}</span>
                        </label>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300 cursor-pointer">
            <input type="checkbox" checked={placement.miniBarShowSponsoredLabel !== false}
              onChange={(e) => onUpdatePlacement({ miniBarShowSponsoredLabel: e.target.checked })} className="accent-emerald-400" />
            Show “Sponsored” label
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300 cursor-pointer">
            <input type="checkbox" checked={placement.miniBarShowFallbackTicker !== false}
              onChange={(e) => onUpdatePlacement({ miniBarShowFallbackTicker: e.target.checked })} className="accent-emerald-400" />
            Show promo ticker when no paid campaign is active
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
          <label className={labelClass}>
            <span>“Your Ad Here” Tab Side</span>
            <select value={placement.miniBarYourAdHerePosition || 'right'}
              onChange={(e) => onUpdatePlacement({ miniBarYourAdHerePosition: e.target.value as 'right' | 'left' })}
              className={fieldClass}>
              <option value="right">Right (back-to-back, recommended)</option>
              <option value="left">Left side</option>
            </select>
          </label>
          <label className={labelClass}>
            <span>“Your Ad Here” Badge Label</span>
            <input type="text" maxLength={32}
              value={placement.miniBarYourAdHereText ?? 'Your Ad Here'}
              onChange={(e) => onUpdatePlacement({ miniBarYourAdHereText: e.target.value })}
              placeholder="Your Ad Here"
              className={fieldClass} />
          </label>
          <label className={labelClass}>
            <span>Mini Bar Theme</span>
            <select value={placement.miniBarTheme || 'emerald'}
              onChange={(e) => onUpdatePlacement({ miniBarTheme: e.target.value as 'emerald' | 'amber' | 'indigo' | 'slate' })}
              className={fieldClass}>
              <option value="emerald">Emerald (Portal Default)</option>
              <option value="amber">Amber Gold</option>
              <option value="indigo">Indigo Dark</option>
              <option value="slate">Slate Neutral</option>
            </select>
          </label>
          <label className={labelClass}>
            <span>Text scroll direction</span>
            <select value={placement.miniBarScrollDirection || 'right-to-left'}
              onChange={(e) => onUpdatePlacement({ miniBarScrollDirection: e.target.value as 'left-to-right' | 'right-to-left' })}
              className={fieldClass}>
              <option value="right-to-left">Right to left</option>
              <option value="left-to-right">Left to right</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          <label className={labelClass}>
            <span>Text scroll duration (seconds)</span>
            <input type="number" min={8} max={60} step={1}
              value={placement.miniBarScrollDurationSeconds ?? 18}
              onChange={(e) => onUpdatePlacement({ miniBarScrollDurationSeconds: Math.min(60, Math.max(8, Math.floor(Number(e.target.value) || 18))) })}
              className={fieldClass} />
          </label>
        </div>
      </div>
    </section>
  );
};

export default MiniBarAdminSettings;
