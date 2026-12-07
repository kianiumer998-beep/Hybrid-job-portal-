import React from 'react';
import './DashboardShowcaseOverview.css';
import { ArrowRight, BriefcaseBusiness, Crown, Megaphone, ShieldCheck, Wallet, UserRound, Sparkles } from 'lucide-react';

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
    shell: 'ds-theme-clean bg-slate-950 text-slate-100',
    hero: 'bg-slate-900 border-slate-800',
    accent: 'bg-emerald-500 text-slate-950',
    card: 'bg-slate-900 border-slate-800',
    muted: 'text-slate-400'
  },
  showcase_2: {
    name: 'Elegant Dark',
    shell: 'ds-theme-dark bg-[#080d18] text-slate-100',
    hero: 'bg-gradient-to-br from-[#111827] via-[#101827] to-[#17251f] border-amber-500/25',
    accent: 'bg-amber-400 text-slate-950',
    card: 'bg-[#111827] border-slate-700/80',
    muted: 'text-slate-400'
  },
  showcase_3: {
    name: 'Soft Delicate',
    shell: 'ds-theme-soft bg-[#f2f6f3] text-slate-800',
    hero: 'bg-gradient-to-r from-white to-[#e8f2eb] border-[#d5e5d9]',
    accent: 'bg-emerald-700 text-white',
    card: 'bg-white border-[#dbe7de] shadow-sm',
    muted: 'text-slate-500'
  },
  showcase_4: {
    name: 'Modern Managed',
    shell: 'ds-theme-managed bg-[#0c1725] text-slate-100',
    hero: 'bg-gradient-to-r from-[#14283a] to-[#10251f] border-emerald-500/25',
    accent: 'bg-emerald-400 text-[#07130f]',
    card: 'bg-[#132235] border-[#294052]',
    muted: 'text-slate-400'
  },
  showcase_3_refined: {
    name: 'Soft Delicate — Refined',
    shell: 'ds-theme-refined bg-[#f5f3ed] text-[#24342d]',
    hero: 'bg-gradient-to-br from-white via-[#f1f5ee] to-[#e8eee5] border-[#d7e2d4]',
    accent: 'bg-[#286247] text-white',
    card: 'bg-white border-[#dce5d9] shadow-sm',
    muted: 'text-[#65766b]'
  }
};

const isShowcase = (value: string): value is DashboardShowcaseDesign =>
  Object.prototype.hasOwnProperty.call(DESIGNS, value);

const money = (value: number) => `PKR ${Math.max(0, Number(value) || 0).toLocaleString()}`;
export const isDashboardShowcaseDesign = isShowcase;

export const DashboardShowcaseOverview: React.FC<DashboardShowcaseOverviewProps> = (props) => {
  const renderActions = (compact = false) => (
    <div className={compact ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-2'}>
      <button type="button" onClick={props.onAddFunds} className="ds-action-primary"><Wallet className="h-4 w-4"/>Add Funds</button>
      <button type="button" onClick={props.onPostJob} className="ds-action"><BriefcaseBusiness className="h-4 w-4"/>Post Job</button>
      <button type="button" onClick={props.onLaunchCampaign} className="ds-action"><Megaphone className="h-4 w-4"/>Launch Ad</button>
      <button type="button" onClick={props.onMyAds} className="ds-action">My Ads <ArrowRight className="h-4 w-4"/></button>
    </div>
  );

  const renderMetrics = (layout: 'row' | 'grid' | 'stack' = 'row') => {
    const items = [
      { label: 'Available wallet', value: money(props.walletBalance), icon: Wallet },
      { label: 'Escrow held', value: money(props.escrowBalance), icon: ShieldCheck },
      { label: 'Job posts', value: props.jobsCount.toLocaleString(), icon: BriefcaseBusiness },
      { label: 'Campaigns', value: props.campaignsCount.toLocaleString(), icon: Megaphone }
    ];
    return (
      <div className={layout === 'row' ? 'grid grid-cols-2 xl:grid-cols-4 gap-2.5' : layout === 'stack' ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'grid grid-cols-2 gap-2.5'}>
        {items.map(({label,value,icon:Icon}) => (
          <div key={label} className="ds-metric">
            <div className="flex items-center justify-between gap-2"><span className="ds-label">{label}</span><Icon className="h-4 w-4 shrink-0 ds-icon"/></div>
            <div className="mt-2 text-base sm:text-lg font-black tabular-nums tracking-tight">{value}</div>
          </div>
        ))}
      </div>
    );
  };

  const renderWelcome = (design: typeof DESIGNS[DashboardShowcaseDesign], compact = false) => (
    <header className={`ds-hero ${design.hero} ${compact ? 'ds-hero-compact' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`ds-label uppercase tracking-[0.16em]`}>Welcome back</p>
          <h2 className="mt-1 text-xl sm:text-2xl font-black tracking-tight truncate">{props.userName || 'User'}</h2>
          <p className={`mt-1 text-xs truncate ${design.muted}`}>{props.userEmail}</p>
          <span className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold ${design.accent}`}><Crown className="h-3.5 w-3.5"/>{props.planName || 'Free Plan'}</span>
        </div>
        <div className={`ds-profile-mark ${design.accent}`}><UserRound className="h-6 w-6"/></div>
      </div>
    </header>
  );

  const renderDesign = (designId: string, device: 'desktop' | 'mobile') => {
    if (!isShowcase(designId)) return null;
    const design = DESIGNS[designId];
    const mobile = device === 'mobile';
    const sections = mobile
      ? [props.membershipContent, props.summaryContent, props.escrowContent, props.promoContent, props.recommendationsContent, props.historyContent]
      : [props.summaryContent, props.membershipContent, props.escrowContent, props.promoContent, props.recommendationsContent, props.historyContent];

    let body: React.ReactNode;

    if (designId === 'showcase_1') {
      // Clean SaaS: simple hierarchy, compact metrics, then two balanced content columns.
      body = <>
        {renderWelcome(design)}
        {renderMetrics('row')}
        {renderActions(mobile)}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div className="space-y-3">{props.membershipContent}{props.escrowContent}{props.recommendationsContent}</div>
          <div className="space-y-3">{props.promoContent}{props.historyContent}</div>
        </div>
      </>;
    } else if (designId === 'showcase_2') {
      // Elegant Dark: asymmetric command layout with a prominent account panel and right rail.
      body = <>
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.5fr)_minmax(260px,0.85fr)] gap-3">
          <div className="space-y-3">
            {renderWelcome(design)}
            <div className="ds-feature-metric"><span className="ds-label">AVAILABLE WALLET</span><div className="mt-2 text-2xl sm:text-3xl font-black">{money(props.walletBalance)}</div><p className={`mt-1 text-xs ${design.muted}`}>Your spendable account balance</p>{renderActions(mobile)}</div>
            {props.summaryContent}
            {props.historyContent}
          </div>
          <aside className="space-y-3">
            {renderMetrics('stack')}
            {props.membershipContent}
            {props.escrowContent}
            {props.promoContent}
            {props.recommendationsContent}
          </aside>
        </div>
      </>;
    } else if (designId === 'showcase_3') {
      // Soft Delicate: light, airy profile-first design with generous breathing room.
      body = <>
        {renderWelcome(design, true)}
        <div className="ds-soft-intro"><Sparkles className="h-5 w-5"/><div><strong>Your account, made simple</strong><p>Membership, balance and activity in one friendly space.</p></div></div>
        {renderMetrics('grid')}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="space-y-3">{props.membershipContent}{props.promoContent}{props.recommendationsContent}</div>
          <div className="space-y-3">{props.escrowContent}{props.summaryContent}{props.historyContent}</div>
        </div>
        {renderActions(mobile)}
      </>;
    } else if (designId === 'showcase_4') {
      // Modern Managed: operational overview with status strip and modular dashboard grid.
      body = <>
        <div className="ds-managed-heading"><div><p className="ds-label uppercase tracking-widest">WORKSPACE / OVERVIEW</p><h2 className="mt-1 text-xl sm:text-2xl font-black">Dashboard Command Center</h2><p className={`mt-1 text-xs ${design.muted}`}>Your jobs, campaigns and account activity at a glance.</p></div><span className="ds-live-pill"><span/>Account overview</span></div>
        {renderMetrics('row')}
        <div className="ds-managed-actions">{renderActions(mobile)}</div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="lg:col-span-2 space-y-3">{props.summaryContent}{props.recommendationsContent}{props.historyContent}</div>
          <aside className="space-y-3">{renderWelcome(design, true)}{props.membershipContent}{props.escrowContent}{props.promoContent}</aside>
        </div>
      </>;
    } else {
      // Refined Design 3: warm neutral surfaces, compact account ribbon, editorial two-column flow.
      body = <>
        <div className="ds-refined-top">
          <div className="min-w-0"><p className="ds-label uppercase tracking-[0.15em]">PERSONAL WORKSPACE</p><h2 className="mt-1 text-xl sm:text-2xl font-black truncate">Hello, {props.userName || 'there'}</h2><p className={`mt-1 text-xs ${design.muted}`}>{props.userEmail}</p></div>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold ${design.accent}`}><Crown className="h-3.5 w-3.5"/>{props.planName || 'Free Plan'}</span>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.9fr)] gap-3">
          <div className="space-y-3"><div className="ds-refined-wallet"><span className="ds-label">AVAILABLE WALLET</span><div className="mt-2 text-2xl font-black">{money(props.walletBalance)}</div>{renderActions(mobile)}</div>{props.membershipContent}{props.escrowContent}</div>
          <div className="space-y-3">{renderMetrics('row')}{props.summaryContent}{props.promoContent}{props.recommendationsContent}{props.historyContent}</div>
        </div>
      </>;
    }

    return (
      <section className={`dashboard-showcase-${designId} ${design.shell} rounded-2xl p-2.5 sm:p-4 space-y-3 sm:space-y-4`} aria-label={`${design.name} user dashboard`}>
        {body}
        <div className={`flex items-center gap-2 text-[10px] ${design.muted}`}><ShieldCheck className="h-3.5 w-3.5 shrink-0"/><span>Live account information · Existing wallet, escrow and campaign controls</span></div>
      </section>
    );
  };

  const desktop = isShowcase(props.desktopDesign);
  const mobileDesign = props.mobileDesign === 'responsive' && desktop ? props.desktopDesign : props.mobileDesign;
  const mobile = isShowcase(mobileDesign);
  return <>
    {desktop && <div className="hidden md:block">{renderDesign(props.desktopDesign, 'desktop')}</div>}
    {mobile && <div className="md:hidden">{renderDesign(mobileDesign, 'mobile')}</div>}
  </>;
};
