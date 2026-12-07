import React from 'react';
import { ArrowRight, BriefcaseBusiness, Crown, Megaphone, ShieldCheck, Wallet } from 'lucide-react';

export type DashboardShowcaseDesign =
  | 'showcase_1'
  | 'showcase_2'
  | 'showcase_3'
  | 'showcase_4'
  | 'showcase_3_refined';

interface DashboardShowcaseOverviewProps {
  desktopDesign: string;
  mobileDesign: string;
  userName: string;
  userEmail: string;
  planName: string;
  walletBalance: number;
  escrowBalance: number;
  jobsCount: number;
  campaignsCount: number;
  summaryContent: React.ReactNode;
  membershipContent: React.ReactNode;
  escrowContent: React.ReactNode;
  promoContent: React.ReactNode;
  recommendationsContent: React.ReactNode;
  historyContent: React.ReactNode;
  onAddFunds: () => void;
  onPostJob: () => void;
  onLaunchCampaign: () => void;
  onMyAds: () => void;
}

const DESIGNS: Record<DashboardShowcaseDesign, { name: string; shell: string; hero: string; accent: string; card: string; muted: string }> = {
  showcase_1: {
    name: 'Clean SaaS',
    shell: 'bg-[#f4f7f4] text-slate-800',
    hero: 'bg-gradient-to-r from-[#e2eee5] to-white border-[#d7e5da]',
    accent: 'bg-[#426b55] text-white',
    card: 'bg-white border-[#dce7df] shadow-sm',
    muted: 'text-slate-500'
  },
  showcase_2: {
    name: 'Elegant Dark',
    shell: 'bg-[#171719] text-[#f7f1e3]',
    hero: 'bg-gradient-to-r from-[#29251e] to-[#1c1b1a] border-[#6e5930]',
    accent: 'bg-[#d8b45a] text-[#211c12]',
    card: 'bg-[#242326] border-[#51452e]',
    muted: 'text-[#b8ad98]'
  },
  showcase_3: {
    name: 'Soft Delicate',
    shell: 'bg-[#fff8f5] text-[#493c3b]',
    hero: 'bg-gradient-to-r from-[#fbe8e3] to-[#fffaf6] border-[#f1d5ce]',
    accent: 'bg-[#e9807c] text-white',
    card: 'bg-[#fffdfb] border-[#f0ddd7] shadow-sm',
    muted: 'text-[#927d79]'
  },
  showcase_4: {
    name: 'Modern Managed',
    shell: 'bg-[#f1f5f9] text-slate-800',
    hero: 'bg-gradient-to-r from-[#e0eaf7] to-white border-[#cbd9e9]',
    accent: 'bg-[#315f91] text-white',
    card: 'bg-white border-[#d8e1eb] shadow-sm',
    muted: 'text-slate-500'
  },
  showcase_3_refined: {
    name: 'Soft Delicate — Refined',
    shell: 'bg-[#fbf5f1] text-[#433536]',
    hero: 'bg-gradient-to-r from-[#f6e6df] via-[#fffaf6] to-[#f8eee8] border-[#e9cfc5]',
    accent: 'bg-[#a95e68] text-white',
    card: 'bg-[#fffdfa] border-[#ead9d0] shadow-sm',
    muted: 'text-[#8b7776]'
  }
};

const isShowcase = (value: string): value is DashboardShowcaseDesign =>
  Object.prototype.hasOwnProperty.call(DESIGNS, value);

const money = (value: number) => `PKR ${Math.max(0, Number(value) || 0).toLocaleString()}`;

export const isDashboardShowcaseDesign = isShowcase;

export const DashboardShowcaseOverview: React.FC<DashboardShowcaseOverviewProps> = (props) => {
  const renderDesign = (designId: string, device: 'desktop' | 'mobile') => {
    if (!isShowcase(designId)) return null;
    const design = DESIGNS[designId];
    const isDark = designId === 'showcase_2';
    const sections = device === 'mobile'
      ? [props.escrowContent, props.membershipContent, props.summaryContent, props.promoContent, props.recommendationsContent, props.historyContent]
      : designId === 'showcase_4'
        ? [props.summaryContent, props.escrowContent, props.membershipContent, props.recommendationsContent, props.promoContent, props.historyContent]
        : designId === 'showcase_3' || designId === 'showcase_3_refined'
          ? [props.membershipContent, props.summaryContent, props.escrowContent, props.promoContent, props.recommendationsContent, props.historyContent]
          : [props.summaryContent, props.membershipContent, props.escrowContent, props.promoContent, props.recommendationsContent, props.historyContent];

    return (
      <section className={`dashboard-showcase-${designId} ${design.shell} rounded-2xl p-2.5 sm:p-4 space-y-3 sm:space-y-4`} aria-label={`${design.name} user dashboard`}>
        <header className={`rounded-2xl border p-3 sm:p-5 ${design.hero}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className={`text-[10px] sm:text-xs font-bold uppercase tracking-[0.16em] ${design.muted}`}>Welcome back</p>
              <h2 className="mt-1 text-lg sm:text-2xl font-black truncate">{props.userName || 'User'}</h2>
              <p className={`mt-0.5 text-[10px] sm:text-xs truncate ${design.muted}`}>{props.userEmail}</p>
              <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black ${design.accent}`}><Crown className="h-3 w-3"/>{props.planName}</span>
            </div>
            <div className={`hidden sm:flex h-12 w-12 items-center justify-center rounded-2xl ${design.accent}`}><Wallet className="h-6 w-6"/></div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className={`rounded-xl border p-2.5 ${design.card}`}><div className={`text-[9px] uppercase font-bold ${design.muted}`}>Available wallet</div><div className="mt-1 text-sm sm:text-base font-black tabular-nums">{money(props.walletBalance)}</div></div>
            <div className={`rounded-xl border p-2.5 ${design.card}`}><div className={`text-[9px] uppercase font-bold ${design.muted}`}>Escrow held</div><div className="mt-1 text-sm sm:text-base font-black tabular-nums">{money(props.escrowBalance)}</div></div>
            <div className={`rounded-xl border p-2.5 ${design.card}`}><div className={`text-[9px] uppercase font-bold ${design.muted}`}>Job posts</div><div className="mt-1 text-sm sm:text-base font-black tabular-nums">{props.jobsCount.toLocaleString()}</div></div>
            <div className={`rounded-xl border p-2.5 ${design.card}`}><div className={`text-[9px] uppercase font-bold ${design.muted}`}>Campaigns</div><div className="mt-1 text-sm sm:text-base font-black tabular-nums">{props.campaignsCount.toLocaleString()}</div></div>
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button type="button" onClick={props.onAddFunds} className={`rounded-full px-3 py-2 text-[11px] font-black ${design.accent}`}><Wallet className="inline h-3.5 w-3.5 mr-1"/>Add Funds</button>
            <button type="button" onClick={props.onPostJob} className={`rounded-full border px-3 py-2 text-[11px] font-bold ${design.card}`}><BriefcaseBusiness className="inline h-3.5 w-3.5 mr-1"/>Post Job</button>
            <button type="button" onClick={props.onLaunchCampaign} className={`rounded-full border px-3 py-2 text-[11px] font-bold ${design.card}`}><Megaphone className="inline h-3.5 w-3.5 mr-1"/>Launch Ad</button>
            <button type="button" onClick={props.onMyAds} className={`rounded-full border px-3 py-2 text-[11px] font-bold ${design.card}`}>My Ads <ArrowRight className="inline h-3 w-3 ml-1"/></button>
          </div>
        </header>
        <div className={device === 'desktop' && designId === 'showcase_2' ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(260px,0.8fr)] gap-3' : 'space-y-3'}>
          {device === 'desktop' && designId === 'showcase_2' ? (
            <>
              <div className="min-w-0 space-y-3">{sections.slice(0, 4).map((section, index) => <div key={index} className="min-w-0">{section}</div>)}</div>
              <aside className="min-w-0 space-y-3">{sections.slice(4).map((section, index) => <div key={index} className="min-w-0">{section}</div>)}</aside>
            </>
          ) : (
            <div className={device === 'desktop' && designId === 'showcase_4' ? 'grid grid-cols-1 xl:grid-cols-2 gap-3' : 'space-y-3'}>
              {sections.map((section, index) => <div key={index} className="min-w-0">{section}</div>)}
            </div>
          )}
        </div>
        <div className={`flex items-center gap-2 text-[10px] ${design.muted}`}><ShieldCheck className="h-3.5 w-3.5 shrink-0"/><span>Live account information · Existing wallet, escrow and campaign controls</span></div>
      </section>
    );
  };

  const desktop = isShowcase(props.desktopDesign);
  const mobileDesign = props.mobileDesign === 'responsive' && desktop ? props.desktopDesign : props.mobileDesign;
  const mobile = isShowcase(mobileDesign);
  return (
    <>
      {desktop && <div className="hidden md:block">{renderDesign(props.desktopDesign, 'desktop')}</div>}
      {mobile && <div className="md:hidden">{renderDesign(mobileDesign, 'mobile')}</div>}
    </>
  );
};
