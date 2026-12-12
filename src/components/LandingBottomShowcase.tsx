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

interface ItemAccentStyle {
  border: string;
  badge: string;
  button: string;
  icon: React.ReactNode;
  cta: string;
  card?: string;
  accentBar?: string;
  price?: string;
}

const getItemAccent = (item: ActivatedCommercialItem): ItemAccentStyle => {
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
    // Priority job tiers get distinct visual identities; pricing and purchase
    // behavior remain supplied by the existing authoritative catalog/handlers.
    if (item.kind === 'job_tier') {
      const tierStyles = {
        urgent: {
          border: 'border-rose-300/65 hover:border-rose-200',
          badge: 'bg-rose-500/15 text-rose-200 border-rose-400/40',
          button: 'bg-gradient-to-r from-rose-500 to-orange-500 hover:from-rose-400 hover:to-orange-400 text-white',
          icon: <Briefcase className="w-4 h-4 text-rose-300 shrink-0" />,
          card: 'bg-gradient-to-br from-rose-900/75 via-rose-950/55 to-slate-950 ring-1 ring-rose-300/20 shadow-rose-950/40',
          accentBar: 'from-rose-300 via-rose-500 to-orange-400',
          price: 'text-rose-200'
        },
        featured_top: {
          border: 'border-sky-400/45 hover:border-sky-300',
          badge: 'bg-sky-500/15 text-sky-200 border-sky-400/40',
          button: 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white',
          icon: <Briefcase className="w-4 h-4 text-sky-300 shrink-0" />,
          card: 'bg-gradient-to-br from-sky-900/75 via-blue-950/55 to-slate-950 ring-1 ring-sky-300/20 shadow-sky-950/40',
          accentBar: 'from-cyan-300 via-sky-500 to-blue-500',
          price: 'text-sky-200'
        },
        featured: {
          border: 'border-violet-400/45 hover:border-violet-300',
          badge: 'bg-violet-500/15 text-violet-200 border-violet-400/40',
          button: 'bg-gradient-to-r from-violet-500 to-fuchsia-600 hover:from-violet-400 hover:to-fuchsia-500 text-white',
          icon: <Briefcase className="w-4 h-4 text-violet-300 shrink-0" />,
          card: 'bg-gradient-to-br from-violet-900/75 via-violet-950/55 to-slate-950 ring-1 ring-violet-300/20 shadow-violet-950/40',
          accentBar: 'from-violet-300 via-violet-500 to-fuchsia-500',
          price: 'text-violet-200'
        },
        vip_bundle: {
          border: 'border-amber-400/55 hover:border-amber-300',
          badge: 'bg-amber-400/15 text-amber-200 border-amber-300/45',
          button: 'bg-gradient-to-r from-amber-400 via-yellow-500 to-orange-500 hover:from-amber-300 hover:to-yellow-400 text-slate-950',
          icon: <Briefcase className="w-4 h-4 text-amber-300 shrink-0" />,
          card: 'bg-gradient-to-br from-amber-800/75 via-amber-950/60 to-slate-950 ring-1 ring-amber-300/35 shadow-amber-950/50',
          accentBar: 'from-yellow-200 via-amber-400 to-orange-500',
          price: 'text-amber-200'
        },
        future_job: {
          border: 'border-indigo-400/45 hover:border-indigo-300',
          badge: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/40',
          button: 'bg-gradient-to-r from-indigo-500 to-cyan-600 hover:from-indigo-400 hover:to-cyan-500 text-white',
          icon: <Briefcase className="w-4 h-4 text-indigo-300 shrink-0" />,
          card: 'bg-gradient-to-br from-indigo-900/75 via-indigo-950/55 to-slate-950 ring-1 ring-indigo-300/20 shadow-indigo-950/40',
          accentBar: 'from-indigo-300 via-indigo-500 to-cyan-400',
          price: 'text-indigo-200'
        },
        standard: {
          border: 'border-emerald-400/40 hover:border-emerald-300',
          badge: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
          button: 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950',
          icon: <Briefcase className="w-4 h-4 text-emerald-300 shrink-0" />,
          card: 'bg-gradient-to-br from-emerald-900/75 via-emerald-950/55 to-slate-950 ring-1 ring-emerald-300/20 shadow-emerald-950/40',
          accentBar: 'from-emerald-300 via-emerald-500 to-teal-400',
          price: 'text-emerald-200'
        }
      } as const;
      const tier = item.priorityTier || 'standard';
      const selected = tierStyles[tier] || tierStyles.standard;
      return { ...selected, cta: 'Choose & Post Job →' };
    }
    return {
      border: 'border-sky-500/30 hover:border-sky-400/70',
      badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      button: 'bg-sky-500 hover:bg-sky-400 text-slate-950',
      icon: <Briefcase className="w-4 h-4 text-sky-400 shrink-0" />,
      cta: 'Buy Plan →'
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
          // Apply the enhanced contrast treatment only to priority job-tier cards.
          const isJobTier = item.categoryId === 'job_posting' && item.kind === 'job_tier';
          return (
            <div
              key={item.key}
              className={`relative overflow-hidden rounded-2xl ${style.card || 'bg-slate-900/80'} border ${style.border} p-4 flex flex-col justify-between gap-3 transition-all duration-200 shadow-xl hover:-translate-y-1 hover:shadow-2xl`}
            >
              {isJobTier && <div className={`-mx-4 -mt-4 mb-1 h-1.5 bg-gradient-to-r ${style.accentBar || 'from-emerald-400 to-cyan-400'}`} />}
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {style.icon}
                    <h4 className={`text-sm font-black truncate ${isJobTier ? 'text-white drop-shadow-sm' : 'text-white'}`}>{item.title}</h4>
                  </div>
                  {item.badge && (
                    <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wide ${style.badge}`}>
                      {item.badge}
                    </span>
                  )}
                </div>

                {item.subtitle && (
                  <p className={`text-[11px] leading-snug line-clamp-2 ${isJobTier ? 'text-slate-200' : 'text-slate-400'}`}>
                    {item.subtitle}
                  </p>
                )}
              </div>

              <div className={`pt-2.5 border-t ${isJobTier ? 'border-white/15' : 'border-slate-800/80'} space-y-2.5`}>
                <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                  <span className={`text-sm font-black ${style.price || 'text-emerald-400'}`}>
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
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-lg hover:-translate-y-0.5 hover:brightness-110 ${style.button} ${isJobTier ? 'ring-1 ring-white/20' : ''}`}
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
