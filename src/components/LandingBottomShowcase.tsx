import React from 'react';
import {
  ArrowRight,
  Bell,
  Briefcase,
  FileText,
  Layers,
  Megaphone,
  Sparkles
} from 'lucide-react';
import { ActivatedCommercialItem } from '../utils/commercialCatalog';

interface LandingBottomShowcaseProps {
  heading: string;
  subtitle: string;
  items: ActivatedCommercialItem[];
  onBuyItem: (item: ActivatedCommercialItem) => void;
  onViewAllPlans: () => void;
}

const getItemAccent = (item: ActivatedCommercialItem) => {
  if (item.categoryId === 'ads_campaigns') {
    return {
      border: 'border-amber-500/30 hover:border-amber-400/70',
      badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      button: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
      icon: <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />,
      cta: 'Select & Launch →'
    };
  }
  if (item.categoryId === 'job_posting') {
    return {
      border: 'border-sky-500/30 hover:border-sky-400/70',
      badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      button: 'bg-sky-500 hover:bg-sky-400 text-slate-950',
      icon: <Briefcase className="w-4 h-4 text-sky-400 shrink-0" />,
      cta: item.kind === 'job_tier' ? 'Buy Tier & Post →' : 'Buy Plan →'
    };
  }
  if (item.categoryId === 'alerts_early_access') {
    return {
      border: 'border-teal-500/30 hover:border-teal-400/70',
      badge: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
      button: 'bg-teal-500 hover:bg-teal-400 text-slate-950',
      icon: <Bell className="w-4 h-4 text-teal-400 shrink-0" />,
      cta: 'Subscribe & Buy →'
    };
  }
  if (item.categoryId === 'cv_career') {
    return {
      border: 'border-indigo-500/30 hover:border-indigo-400/70',
      badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
      button: 'bg-indigo-500 hover:bg-indigo-400 text-white',
      icon: <FileText className="w-4 h-4 text-indigo-400 shrink-0" />,
      cta: 'Buy CV Plan →'
    };
  }
  return {
    border: 'border-emerald-500/35 hover:border-emerald-400/70',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    button: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    icon: <Layers className="w-4 h-4 text-emerald-400 shrink-0" />,
    cta: 'Buy Package →'
  };
};

export const LandingBottomShowcase: React.FC<LandingBottomShowcaseProps> = ({
  heading,
  subtitle,
  items,
  onBuyItem,
  onViewAllPlans
}) => {
  if (!items || items.length === 0) return null;

  return (
    <section aria-label={heading} className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
            <Sparkles className="w-3 h-3" />
            <span>Instant Subscribe &amp; Direct Checkout</span>
          </div>
          <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
            {heading}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onViewAllPlans}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 transition-colors shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <span>All Membership Plans</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {items.map((item) => {
          const style = getItemAccent(item);
          return (
            <div
              key={item.key}
              className={`rounded-2xl bg-slate-900/80 border ${style.border} p-4 flex flex-col justify-between gap-3 transition-all shadow-lg`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {style.icon}
                    <h4 className="text-sm font-black text-white truncate">{item.title}</h4>
                  </div>
                  {item.badge && (
                    <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wide ${style.badge}`}>
                      {item.badge}
                    </span>
                  )}
                </div>

                {item.subtitle && (
                  <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                    {item.subtitle}
                  </p>
                )}
              </div>

              <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                  <span className="text-sm font-black text-emerald-400">
                    {item.isFree
                      ? item.hasMultiplePlans
                        ? 'From Free'
                        : 'Free'
                      : `${item.hasMultiplePlans ? 'From ' : ''}PKR ${Number(item.pricePkr || 0).toLocaleString()}`}
                  </span>
                  {item.durationLabel && (
                    <span className="text-[10px] font-semibold text-slate-400">
                      {item.durationLabel}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onBuyItem(item)}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm ${style.button}`}
                >
                  <span>{style.cta}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
