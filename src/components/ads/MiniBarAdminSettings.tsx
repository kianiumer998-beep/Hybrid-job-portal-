import React from 'react';
import {
  AdPricingConfig,
  CampaignPlacementOption,
  PlacementRotationConfig,
  PlacementSequenceMode,
  DEFAULT_PLACEMENT_ROTATION_CONFIG,
  MiniBarDisplayLocation
} from '../../types/ad';

interface MiniBarAdminSettingsProps {
  placement: CampaignPlacementOption;
  pricing: AdPricingConfig;
  onUpdatePlacement: (updates: Partial<CampaignPlacementOption>) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onUpdateMultiplier: (value: number) => void;
  onUpdateRotation: (updates: Partial<PlacementRotationConfig>) => void;
  onSave: () => void;
  isSaving: boolean;
  isSaved: boolean;
}

const MiniBarAdminSettings: React.FC<MiniBarAdminSettingsProps> = ({
  placement,
  pricing,
  onUpdatePlacement,
  onToggleEnabled,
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
    { id: 'top-header', label: 'Top / Your Ad Here area', description: 'Compact ticker in the top commercial area; existing Top Header Banner remains untouched.' },
    { id: 'below-announcement', label: 'Below site announcement', description: 'Immediately after the site-wide announcement message.' },
    { id: 'below-announcement-campaign', label: 'Below announcement campaign cards', description: 'After the landing page announcement / promotional card block.' },
    { id: 'below-promo-banner', label: 'Below promotional banner', description: 'After the landing page promotional banner section.' },
    { id: 'before-job-feed', label: 'Future jobs / before job feed', description: 'At the start of the jobs area, before the job cards.' },
    { id: 'inline-job-feed', label: 'Inline job feed', description: 'Within the jobs area, between filters / premium access and job cards.' }
  ];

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

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3 cursor-pointer">
          <span><span className="block text-xs font-bold text-white">Enable Mini Bar</span><span className="block text-[10px] text-slate-500">User campaign placement aur header display ko enable/disable karta hai.</span></span>
          <input type="checkbox" checked={placement.isEnabled === true}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-emerald-400" />
        </label>
        <label className={labelClass}>
          <span>Maximum active Mini Bar campaigns (slots)</span>
          <input type="number" min={1} max={20} step={1} value={placement.maxConcurrentSlots ?? 1}
            onChange={(e) => onUpdatePlacement({ maxConcurrentSlots: Math.min(20, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
            className={fieldClass} />
        </label>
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
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300 cursor-pointer">
          <input type="checkbox" checked={placement.miniBarShowSponsoredLabel !== false}
            onChange={(e) => onUpdatePlacement({ miniBarShowSponsoredLabel: e.target.checked })} className="accent-emerald-400" />
          Show “Sponsored” label
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <label className={labelClass}>
            <span>Text scroll direction</span>
            <select value={placement.miniBarScrollDirection || 'right-to-left'}
              onChange={(e) => onUpdatePlacement({ miniBarScrollDirection: e.target.value as 'left-to-right' | 'right-to-left' })}
              className={fieldClass}>
              <option value="right-to-left">Right to left</option>
              <option value="left-to-right">Left to right</option>
            </select>
          </label>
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
