import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { 
  LayoutDashboard, 
  Search, 
  Building2, 
  Megaphone, 
  User, 
  ChevronRight, 
  ChevronDown, 
  X,
  FileText,
  Sparkles,
  History,
  Bookmark,
  Plus,
  Wallet,
  Crown,
  ShieldCheck,
  Bell,
  Lock,
  MessageSquare,
  Zap,
} from 'lucide-react';

type DashboardTab = 'overview' | 'profile' | 'applications' | 'post-job' | 'my-jobs' | 'chat' | 'campaigns' | 'wallet';
type OverviewSubView = 'metrics' | 'recommendations' | 'history' | 'packages' | 'membership' | 'alerts-hub';
type AppSubTab = 'submitted' | 'saved' | 'alerts' | 'documents';
type CampaignSubTab = 'my-campaigns' | 'create' | 'wallet';
type GlobalTab = 'jobs' | 'cv' | 'alerts' | 'dashboard';
const QUICK_ACTION_ICONS: Record<string, LucideIcon> = { LayoutDashboard, Search, Building2, Megaphone, User, FileText, Sparkles, History, Bookmark, Plus, Wallet, Crown, ShieldCheck, Bell, Lock, MessageSquare, Zap };

interface NavSubItem {
  id: string;
  label: string;
  description?: string;
  icon?: LucideIcon;
  tab?: DashboardTab;
  subView?: OverviewSubView;
  subTab?: AppSubTab | CampaignSubTab;
  accountSubTab?: 'profile' | 'security';
  isGlobal?: boolean;
  globalTab?: GlobalTab;
  isLogout?: boolean;
  action?: 'notifications' | 'deposit' | 'subscription';
  employerOnly?: boolean;
  countKey?: keyof UserDashboardNavigationCounts;
}

interface UserDashboardNavigationCounts {
  applications: number;
  recommendedJobs: number;
  savedJobs: number;
  jobAlerts: number;
  documents: number;
  jobListings: number;
  campaigns: number;
  paymentTransactions: number;
  unreadNotifications: number;
}

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  subItems: NavSubItem[];
}

interface UserDashboardNavigationProps {
  activeTab: DashboardTab;
  overviewSubView: OverviewSubView;
  appSubTab: AppSubTab;
  campaignSubTab: CampaignSubTab;
  accountSubTab: 'profile' | 'security';
  activeNavId: string | null;
  onNavigate: (params: {
    id: string;
    tab?: DashboardTab;
    subView?: OverviewSubView;
    subTab?: AppSubTab | CampaignSubTab;
    accountSubTab?: 'profile' | 'security';
    isGlobal?: boolean;
    globalTab?: GlobalTab;
    isLogout?: boolean;
  }) => void;
  onLogout: () => void;
  userRole: string;
  counts: UserDashboardNavigationCounts;
  onOpenNotifications: () => void;
  onOpenDeposit: () => void;
  onOpenSubscription: () => void;
  isOpen: boolean;
  onClose: () => void;
  variant?: 'professional' | 'new' | 'classic-new';
  quickActions?: Array<{ id: string; label: string; icon: string; destination: string; enabled: boolean; mobile: boolean; desktop: boolean }>;
  userIdentity?: string;
  quickActionsOnly?: boolean;
  showLogout?: boolean;
}

export const UserDashboardNavigation: React.FC<UserDashboardNavigationProps> = ({
  activeTab,
  overviewSubView,
  appSubTab,
  campaignSubTab,
  accountSubTab,
  activeNavId,
  onNavigate,
  onLogout,
  userRole,
  counts,
  onOpenNotifications,
  onOpenDeposit,
  onOpenSubscription,
  isOpen,
  onClose,
  variant = 'professional',
  quickActions = [],
  userIdentity = '',
  quickActionsOnly = false,
  showLogout = false
}) => {
  const [expandedCategory, setExpandedCategory] = useState<string | null>('dashboard');
  const drawerContentRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  // Prevent background scrolling while the mobile drawer is open.
  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [isOpen]);

  // Keep focus inside the mobile drawer, close it with Escape, and restore
  // focus to the control that opened it. The closed drawer is inert so keyboard
  // users cannot tab into hidden navigation controls.
  useEffect(() => {
    const drawer = drawerContentRef.current;
    if (drawer) drawer.inert = !isOpen;

    if (!isOpen) {
      previousFocusRef.current?.focus();
      return;
    }

    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusFirst = () => drawerContentRef.current?.querySelector<HTMLElement>(focusableSelector)?.focus();
    window.requestAnimationFrame(focusFirst);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(drawerContentRef.current?.querySelectorAll<HTMLElement>(focusableSelector) || [])
        .filter((element) => !element.hasAttribute('disabled') && element.offsetParent !== null);
      if (!focusable.length) {
        event.preventDefault();
        drawerContentRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawerContentRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawerContentRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const menuStructure: NavItem[] = ([
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, subItems: [
      { id: 'dash-overview', label: 'Dashboard Overview', description: 'Your plan, balance and quick summary', tab: 'overview', subView: 'metrics', icon: LayoutDashboard },
      { id: 'jobs-recommended', label: 'Recommended Jobs', description: 'Jobs picked for your skills and activity', tab: 'overview', subView: 'recommendations', icon: Sparkles, countKey: 'recommendedJobs' },

    ]},
    { id: 'jobs', label: 'Find Jobs', icon: Search, subItems: [
      { id: 'jobs-explore', label: 'Explore All Jobs', description: 'Search open jobs and apply', isGlobal: true, globalTab: 'jobs', icon: Search },
      { id: 'jobs-applications', label: 'My Applications', description: 'See jobs you applied to and their status', tab: 'applications', subTab: 'submitted', icon: FileText, countKey: 'applications' },
      { id: 'jobs-saved', label: 'Saved Jobs', description: 'Jobs you bookmarked for later', tab: 'applications', subTab: 'saved', icon: Bookmark, countKey: 'savedJobs' },
      { id: 'jobs-alerts', label: 'Job Alerts', description: 'Manage your custom job alerts', tab: 'applications', subTab: 'alerts', icon: Bell, countKey: 'jobAlerts' },
    ]},
    { id: 'career-center', label: 'Career & CV', icon: FileText, subItems: [
      { id: 'career-cv', label: 'CV Builder', description: 'Create or update your CV', isGlobal: true, globalTab: 'cv', icon: Zap },
      { id: 'career-docs', label: 'My Documents', description: 'Your saved CVs, letters and files', tab: 'applications', subTab: 'documents', icon: FileText, countKey: 'documents' },
    ]},
    { id: 'employer-center', label: 'Employer Center', icon: Building2, subItems: [
      { id: 'emp-post', label: 'Post a Job', description: 'Create and post a new job opening', tab: 'post-job', icon: Plus },
      { id: 'emp-listings', label: 'My Job Listings & Applicants', description: 'Manage your posted jobs and view applicants', tab: 'my-jobs', icon: Building2, countKey: 'jobListings' },
      { id: 'emp-verification', label: 'Business Verification', description: 'Verify your company profile', tab: 'profile', accountSubTab: 'profile', icon: ShieldCheck, employerOnly: true },
    ]},
    { id: 'ads-campaigns', label: 'Ads & Campaigns', icon: Megaphone, subItems: [
      { id: 'ads-list', label: 'My Campaigns', description: 'View your ad campaigns and results', tab: 'campaigns', subTab: 'my-campaigns', icon: Megaphone, countKey: 'campaigns' },
      { id: 'ads-create', label: 'Create Campaign', description: 'Launch a new ad or announcement', tab: 'campaigns', subTab: 'create', icon: Plus },
    ]},
    { id: 'membership-payments', label: 'Wallet & Payments', icon: Wallet, subItems: [
      { id: 'mem-wallet', label: 'Wallet & Balance', description: 'View available money, held funds and top-ups', tab: 'wallet', icon: Wallet },
      { id: 'membership-plan', label: 'Membership & Plans', description: 'See all plans, packages and features', tab: 'overview', subView: 'membership', action: 'subscription', icon: Crown },
      { id: 'mem-packages', label: 'My Packages', description: 'Active packages, renewals and purchase history', tab: 'overview', subView: 'packages', icon: Crown },
      { id: 'wallet-deposit', label: 'Add Funds / Deposit', description: 'Add money to your wallet', action: 'deposit', icon: Plus },
      { id: 'mem-history', label: 'Payment History', description: 'See all payments, dates, methods and receipts', tab: 'overview', subView: 'history', icon: History, countKey: 'paymentTransactions' },
    ]},
    { id: 'communication', label: 'Alerts & Communication', icon: Bell, subItems: [
      { id: 'mem-whatsapp', label: 'Subscription & SMS Alerts', description: 'Manage admin-enabled job alerts, subscriptions and auto-renewal', tab: 'overview', subView: 'alerts-hub', icon: Zap },
      { id: 'notifications-center', label: 'Notifications Center', description: 'Read your latest account alerts', action: 'notifications', icon: Bell, countKey: 'unreadNotifications' },
    ]},
    { id: 'help-support', label: 'Help & Support', icon: MessageSquare, subItems: [
      { id: 'acc-chat', label: 'Support Inbox', description: 'Message admin support and read replies', tab: 'chat', icon: MessageSquare },
    ]},
    { id: 'account-support', label: 'My Account', icon: User, subItems: [
      { id: 'acc-profile', label: 'Profile & Preferences', description: 'Update your name, contact and bio', tab: 'profile', accountSubTab: 'profile', icon: User },
      { id: 'acc-security', label: 'Security & Password', description: 'Change your account password', tab: 'profile', accountSubTab: 'security', icon: Lock },
    ]},
  ] as NavItem[]).map((category) => ({
    ...category,
    subItems: category.subItems.filter((item) => !item.employerOnly || userRole === 'Employer/Job Poster')
  }));
  
  // Keep the active destination visible when returning to the dashboard or
  // switching between legacy and professional navigation modes.
  useEffect(() => {
    if (!activeNavId) return;
    const legacyNavIdMap: Record<string, string> = {
      'dash-recs': 'jobs-recommended',
      'dash-history': 'mem-history',
      'find-explore': 'jobs-explore',
      'career-apps': 'jobs-applications',
      'career-saved': 'jobs-saved',
      'career-alerts': 'jobs-alerts',
      'mem-status': 'dash-overview',
      'mem-plans': 'dash-overview',
      'ads-wallet': 'mem-wallet',
    };
    const effectiveActiveNavId = legacyNavIdMap[activeNavId] || activeNavId;
    const activeCategory = menuStructure.find((category) =>
      category.subItems.some((item) => item.id === effectiveActiveNavId)
    );
    if (activeCategory) setExpandedCategory(activeCategory.id);
  }, [activeNavId]);

  // Open the correct section when the dashboard is entered from a deep link,
  // a global page, or the Classic menu (where no Professional item is selected).
  useEffect(() => {
    if (activeNavId) return;
    const categoryByTab: Record<DashboardTab, string> = {
      overview:
        overviewSubView === 'alerts-hub'
          ? 'communication'
          : overviewSubView === 'history' || overviewSubView === 'packages' || overviewSubView === 'membership'
            ? 'membership-payments'
            : 'dashboard',
      profile: 'account-support',
      applications: appSubTab === 'documents' ? 'career-center' : 'jobs',
      'post-job': 'employer-center',
      'my-jobs': 'employer-center',
      chat: 'help-support',
      campaigns: campaignSubTab === 'wallet' ? 'membership-payments' : 'ads-campaigns',
      wallet: 'membership-payments'
    };
    setExpandedCategory(categoryByTab[activeTab]);
  }, [activeNavId, activeTab, overviewSubView, appSubTab, campaignSubTab]);

  const handleCategoryClick = (id: string) => {
    setExpandedCategory(expandedCategory === '__all__' ? id : expandedCategory === id ? null : id);
  };

  const isActive = (item: NavSubItem) => {
    if (item.isLogout) return false;
    
    // Translate IDs saved by the previous Professional Menu before checking active state.
    const legacyNavIdMap: Record<string, string> = {
      'dash-recs': 'jobs-recommended',
      'dash-history': 'mem-history',
      'find-explore': 'jobs-explore',
      'career-apps': 'jobs-applications',
      'career-saved': 'jobs-saved',
      'career-alerts': 'jobs-alerts',
      'mem-status': 'dash-overview',
      'mem-plans': 'dash-overview',
      'ads-wallet': 'mem-wallet',
    };
    const effectiveActiveNavId = activeNavId ? (legacyNavIdMap[activeNavId] || activeNavId) : null;
    const activeMenuItem = effectiveActiveNavId
      ? menuStructure.flatMap((category) => category.subItems).find((subItem) => subItem.id === effectiveActiveNavId)
      : undefined;
    // Global destinations unmount the dashboard; when the user returns, highlight the actual dashboard tab instead of a stale global link.
    if (activeMenuItem && !activeMenuItem.isGlobal) {
      return effectiveActiveNavId === item.id;
    }

    // Fallback: Check if the current dashboard state matches this item.
    // This handles the initial state when switching from Classic to Pro.
    if (activeTab !== item.tab) return false;
    if (item.subView && overviewSubView !== item.subView) return false;
    if (item.accountSubTab && accountSubTab !== item.accountSubTab) return false;
    if (item.subTab) {
        if (activeTab === 'applications' && appSubTab !== item.subTab) return false;
        if (activeTab === 'campaigns' && campaignSubTab !== item.subTab) return false;
    }
    
    return true;
  };

  // Classic New keeps the complete New Menu structure and navigation actions.
  // Responsive category grid guarantees 4, 5, or 6 visible icon tabs per row.
  // but presents its main categories as Classic-style icon tabs across the top.
  if (variant === 'classic-new') {
    const expandedMenu = menuStructure.find((category) => category.id === expandedCategory);
    return (
      <div className="relative z-30 w-full border-b border-slate-800 bg-slate-950/95 shadow-lg shadow-slate-950/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-3 py-1">
          <span className="text-[10px] font-extrabold tracking-wider text-slate-300">MENU</span>
          <span className="max-w-[65%] truncate text-[10px] text-slate-500">{userIdentity}</span>
        </div>
        <nav aria-label="Classic New top icon menu" className="mx-auto grid max-w-7xl grid-cols-5 gap-1 px-2 pb-1.5 sm:grid-cols-6 lg:grid-cols-9 sm:gap-1.5 sm:px-4">
          {menuStructure.map((category) => {
            const isExpanded = expandedCategory === '__all__' || expandedCategory === category.id;
            const categoryHasActiveItem = category.subItems.some(isActive);
            const CategoryIcon = category.icon;
            return (
              <button key={category.id} type="button" onClick={() => handleCategoryClick(category.id)}
                aria-expanded={isExpanded} aria-controls={isExpanded ? 'classic-new-submenu' : undefined}
                className={'relative flex min-w-0 w-full min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ' +
                  (isExpanded || categoryHasActiveItem ? 'bg-emerald-500/12 text-emerald-300' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100')}>
                <CategoryIcon aria-hidden="true" className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span className="flex w-full items-center justify-center gap-0.5 truncate text-[9px] font-bold leading-tight sm:text-[10px]">{category.label}</span>
                {categoryHasActiveItem && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>
        {expandedMenu && (
          <div id="classic-new-submenu" className="mx-auto max-w-7xl px-2 pb-2 sm:px-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-2">
              <div className="mb-1.5 flex items-center gap-1.5 border-b border-slate-800 px-1.5 pb-1.5">
                <expandedMenu.icon aria-hidden="true" className="h-3.5 w-3.5 text-emerald-300" />
                <h3 className="text-[11px] font-extrabold text-white">{expandedMenu.label}</h3>
                <button type="button" onClick={() => setExpandedCategory(null)} className="ml-auto rounded-md px-2 py-0.5 text-[10px] font-bold text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer">Close</button>
              </div>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-4">
                {expandedMenu.subItems.map((subItem) => {
                  const active = isActive(subItem);
                  return (
                    <button key={subItem.id} type="button" onClick={() => {
                      if (subItem.isLogout) onLogout();
                      else if (subItem.action) {
                        onNavigate({ id: subItem.id, tab: subItem.tab, subView: subItem.subView, subTab: subItem.subTab, accountSubTab: subItem.accountSubTab });
                        if (subItem.action === 'notifications') onOpenNotifications();
                        if (subItem.action === 'deposit') onOpenDeposit();
                        if (subItem.action === 'subscription') onOpenSubscription();
                      } else {
                        onNavigate({ id: subItem.id, tab: subItem.tab, subView: subItem.subView, subTab: subItem.subTab, accountSubTab: subItem.accountSubTab, isGlobal: subItem.isGlobal, globalTab: subItem.globalTab });
                      }
                      setExpandedCategory(null);
                      onClose();
                    }} aria-current={active ? 'page' : undefined} title={subItem.description || subItem.label}
                    className={'flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ' +
                      (active ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200' : 'border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-800')}>
                      {subItem.icon && <subItem.icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-emerald-300" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold">{subItem.label}</span>
                      </span>
                      {subItem.countKey && counts[subItem.countKey] > 0 && <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-300">{counts[subItem.countKey] > 99 ? '99+' : counts[subItem.countKey]}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        {showLogout && (
          <div className="mx-auto max-w-7xl px-2 pb-2 sm:px-4">
            <button type="button" onClick={onLogout}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Out</span>
            </button>
          </div>
        )}
      {/* Admin-configured fixed quick actions. */}
      <nav aria-label="Classic New mobile quick navigation" className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800 bg-slate-950/95 backdrop-blur supports-[backdrop-filter]:bg-slate-950/85 pb-[env(safe-area-inset-bottom)]">
        <div className={"mx-auto grid max-w-xl px-1 " + (quickActions.filter(item => item.enabled && item.mobile).length >= 4 ? "grid-cols-5" : "grid-cols-3")}>
          {quickActions.filter(item => item.enabled && item.mobile).slice(0,5).map((item) => {
            const target = menuStructure.flatMap(category => category.subItems).find(subItem => subItem.id === item.id);
            if (!target || (target.employerOnly && userRole !== 'Employer/Job Poster')) return null;
            const active = isActive(target);
            const ActionIcon = QUICK_ACTION_ICONS[item.icon] || target.icon;
            return <button key={item.id} type="button" aria-current={active ? "page" : undefined}
              onClick={() => {
                if (target.action) {
                  onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab });
                  if (target.action === 'notifications') onOpenNotifications();
                  if (target.action === 'deposit') onOpenDeposit();
                  if (target.action === 'subscription') onOpenSubscription();
                } else {
                  onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab, isGlobal: target.isGlobal, globalTab: target.globalTab });
                }
                onClose();
              }}
              className={"relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[9px] font-semibold " + (active ? "text-emerald-300 bg-emerald-500/10" : "text-slate-400 hover:text-slate-200")}>
              {active && <span className="absolute top-1 h-0.5 w-4 rounded-full bg-emerald-400" aria-hidden="true" />}
              {ActionIcon && <ActionIcon className="h-4 w-4" aria-hidden="true" />}<span className="max-w-full truncate">{item.label}</span>
            </button>;
          })}
        </div>
      </nav>
      {quickActions.some(item => item.enabled && item.desktop) && <nav aria-label="Desktop quick actions" className="hidden lg:flex fixed bottom-4 left-1/2 z-40 -translate-x-1/2 items-center gap-1 rounded-xl border border-slate-700 bg-slate-950/95 p-1.5 shadow-2xl backdrop-blur">
        {quickActions.filter(item => item.enabled && item.desktop).slice(0,5).map(item => {
          const target = menuStructure.flatMap(category => category.subItems).find(subItem => subItem.id === item.id);
          if (!target || (target.employerOnly && userRole !== 'Employer/Job Poster')) return null;
          const ActionIcon = QUICK_ACTION_ICONS[item.icon] || target.icon;
          const active = isActive(target);
          return <button key={item.id} type="button" onClick={() => {
            if (target.action) {
              onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab });
              if (target.action === 'notifications') onOpenNotifications();
              if (target.action === 'deposit') onOpenDeposit();
              if (target.action === 'subscription') onOpenSubscription();
            } else {
              onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab, isGlobal: target.isGlobal, globalTab: target.globalTab });
            }
          }} className={"flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold " + (active ? "bg-emerald-500/15 text-emerald-300" : "text-slate-300 hover:bg-slate-800")}>
            {ActionIcon && <ActionIcon className="h-4 w-4"/>}<span>{item.label}</span>
          </button>;
        })}
      </nav>}
      </div>
    );
  }

  const NavContent = (
    <div className={`flex h-full min-h-0 flex-col overflow-hidden border-r w-[264px] sm:w-[276px] lg:w-64 rounded-r-2xl lg:rounded-none shadow-2xl lg:shadow-none ${variant === 'new' ? 'bg-slate-900 border-indigo-500/30' : 'bg-slate-950 border-slate-800'}`}>
      <div className="px-3 py-2.5 border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shrink-0 shadow-sm shadow-emerald-950/40">
            <LayoutDashboard className="w-4 h-4 text-slate-950" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block font-extrabold text-white tracking-tight text-xs leading-tight">MENU</span>
            <span className="block truncate text-[10px] text-slate-400 leading-tight">{userIdentity || (userRole === 'Employer/Job Poster' ? 'Employer Workspace' : 'Candidate Workspace')}</span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpandedCategory(expandedCategory === '__all__' ? null : '__all__')}
            aria-expanded={expandedCategory === '__all__'}
            className={`rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 text-[10px] font-semibold hover:bg-slate-800 cursor-pointer ${variant === 'new' ? 'text-indigo-300' : 'text-emerald-300'}`}
          >
            {expandedCategory === '__all__' ? 'Collapse' : 'All'}
          </button>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={onClose}
            className="lg:hidden w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 hover:text-white flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav aria-label={variant === 'new' ? 'New dashboard menu' : 'Dashboard sections'} className="min-h-0 flex-1 px-2 py-2 space-y-0.5 overflow-y-auto overscroll-contain">
        {variant === 'new' ? (
          <div className="space-y-0.5">
            {menuStructure.map((category) => {
              const isExpanded = expandedCategory === '__all__' || expandedCategory === category.id;
              const categoryHasActiveItem = category.subItems.some(isActive);
              const CategoryIcon = category.icon;
              return (
                <div key={category.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => handleCategoryClick(category.id)}
                    aria-expanded={isExpanded}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 min-h-[34px] text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isExpanded || categoryHasActiveItem ? 'bg-indigo-500/12 text-indigo-200' : 'text-slate-300 hover:bg-slate-800/70'}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CategoryIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                      <span className="truncate text-[11px] font-bold">{category.label}</span>
                    </span>
                    {isExpanded ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-indigo-300" /> : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-500" />}
                  </button>
                  {isExpanded && (
                    <div className="ml-2.5 pl-2.5 border-l border-indigo-500/20 space-y-0.5 py-0.5">
                      {category.subItems.map((subItem) => {
                        const active = isActive(subItem);
                        return (
                          <button key={subItem.id} type="button" onClick={() => {
                            if (subItem.isLogout) onLogout();
                            else if (subItem.action) {
                              onNavigate({ id: subItem.id, tab: subItem.tab, subView: subItem.subView, subTab: subItem.subTab, accountSubTab: subItem.accountSubTab });
                              if (subItem.action === 'notifications') onOpenNotifications();
                              if (subItem.action === 'deposit') onOpenDeposit();
                              if (subItem.action === 'subscription') onOpenSubscription();
                              onClose();
                            } else {
                              onNavigate({ id: subItem.id, tab: subItem.tab, subView: subItem.subView, subTab: subItem.subTab, accountSubTab: subItem.accountSubTab, isGlobal: subItem.isGlobal, globalTab: subItem.globalTab });
                              if (window.innerWidth < 1024) onClose();
                            }
                          }} aria-current={active ? 'page' : undefined} title={subItem.description || subItem.label}
                          className={'flex min-h-[32px] w-full items-center gap-2 rounded-md px-2 py-1 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ' + (active ? 'bg-indigo-500/15 text-indigo-200 font-semibold' : 'text-slate-400 hover:bg-slate-800/70 hover:text-white')}>
                            {subItem.icon && <subItem.icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                            <span className="min-w-0 flex-1 truncate text-[11px]">{subItem.label}</span>
                            {subItem.countKey && counts[subItem.countKey] > 0 && <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-300">{counts[subItem.countKey] > 99 ? '99+' : counts[subItem.countKey]}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          menuStructure.map((category) => {
          const isExpanded = expandedCategory === '__all__' || expandedCategory === category.id;
          const categoryHasActiveItem = category.subItems.some(isActive);
          return (
            <div key={category.id} className="space-y-0.5">
              <button
                type="button"
                onClick={() => handleCategoryClick(category.id)}
                aria-expanded={isExpanded}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 min-h-[34px] rounded-lg text-[11px] font-bold transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                  isExpanded ? 'bg-slate-900 text-emerald-400' : categoryHasActiveItem ? 'text-slate-200 bg-slate-900/50' : 'text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <category.icon aria-hidden="true" className={`w-3.5 h-3.5 shrink-0 ${isExpanded || categoryHasActiveItem ? 'text-emerald-400' : 'text-slate-500 group-hover:text-slate-400'}`} />
                  <span className="truncate">{category.label}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {categoryHasActiveItem && !isExpanded && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />}
                  {isExpanded ? <ChevronDown aria-hidden="true" className="w-3.5 h-3.5" /> : <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />}
                </div>
              </button>

              {isExpanded && (
                <div id={`user-nav-${category.id}`} className="ml-2.5 pl-2.5 border-l border-slate-800/80 space-y-0.5 py-0.5">
                  {category.subItems.map((subItem) => {
                    const active = isActive(subItem);
                    return (
                      <button
                        key={subItem.id}
                        type="button"
                        onClick={() => {
                          if (subItem.isLogout) {
                            onLogout();
                          } else if (subItem.action) {
                            // Keep the selected shortcut highlighted and switch underlying subView if configured.
                            onNavigate({
                              id: subItem.id,
                              tab: subItem.tab,
                              subView: subItem.subView,
                              subTab: subItem.subTab,
                              accountSubTab: subItem.accountSubTab
                            });
                            if (subItem.action === 'notifications') onOpenNotifications();
                            if (subItem.action === 'deposit') onOpenDeposit();
                            if (subItem.action === 'subscription') onOpenSubscription();
                            onClose();
                          } else {
                            onNavigate({
                              id: subItem.id,
                              tab: subItem.tab,
                              subView: subItem.subView,
                              subTab: subItem.subTab,
                              accountSubTab: subItem.accountSubTab,
                              isGlobal: subItem.isGlobal,
                              globalTab: subItem.globalTab
                            });
                          }
                          if (window.innerWidth < 1024) onClose();
                        }}
                        aria-current={active ? "page" : undefined}
                        title={subItem.description || subItem.label}
                        className={`w-full flex items-center gap-2 px-2 py-1 min-h-[32px] rounded-md text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                          active 
                            ? 'text-emerald-300 bg-emerald-500/12 font-semibold' 
                            : subItem.isLogout
                            ? 'text-rose-400 hover:bg-rose-500/10 font-medium'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 font-medium'
                        }`}
                      >
                        {subItem.icon && <subItem.icon className={`w-3.5 h-3.5 shrink-0 ${subItem.isLogout ? 'text-rose-400' : ''}`} />}
                        <span className="min-w-0 flex-1 text-left truncate">{subItem.label}</span>
                        {subItem.countKey && counts[subItem.countKey] > 0 && (
                          <span className={`shrink-0 min-w-5 rounded px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums ${active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`} aria-label={`${counts[subItem.countKey]} ${subItem.label.toLowerCase()}`}>
                            {counts[subItem.countKey] > 99 ? '99+' : counts[subItem.countKey]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })
        )}
      </nav>

      <div className="shrink-0 border-t border-slate-800 bg-slate-950 p-2.5">
        <button type="button" onClick={onLogout} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer">
          <X className="w-3.5 h-3.5" />
          <span>Log Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {!quickActionsOnly && <>
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block fixed left-0 top-0 bottom-0 z-20">
          {NavContent}
        </aside>
        {/* Mobile Drawer is portaled to body so CV Builder and other page wrappers
            cannot clip its bottom action/footer through overflow or stacking contexts. */}
        {typeof document !== 'undefined' && createPortal(
          <div role="dialog" aria-modal="true" aria-label="Dashboard navigation" aria-hidden={!isOpen} className={`lg:hidden fixed inset-0 z-[100] transition-all duration-200 ${isOpen ? 'visible' : 'invisible pointer-events-none'}`}>
            <button type="button" aria-label="Close dashboard navigation" tabIndex={isOpen ? 0 : -1}
              className={`absolute inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0'}`} onClick={onClose} />
            <div ref={drawerContentRef} tabIndex={-1} className={`absolute left-0 top-0 bottom-0 h-[100dvh] max-h-[100dvh] transition-transform duration-300 transform ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}>
              {NavContent}
            </div>
          </div>,
          document.body
        )}
      </>}

      {quickActionsOnly && showLogout && (
        <button type="button" onClick={onLogout}
          className="fixed right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-500/30 bg-slate-950/95 px-3 py-2 text-xs font-bold text-rose-300 shadow-xl backdrop-blur transition-colors hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 lg:bottom-4">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Log Out</span>
        </button>
      )}
      {/* Mobile quick navigation: frequent destinations only; full menu remains in the drawer. */}
      <nav aria-label="Mobile quick navigation" className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800 bg-slate-950/95 backdrop-blur supports-[backdrop-filter]:bg-slate-950/85 pb-[env(safe-area-inset-bottom)]">
        <div className={"mx-auto grid max-w-xl px-1 " + (quickActions.filter(item => item.enabled && item.mobile).length >= 4 ? "grid-cols-5" : "grid-cols-3")}>
          {quickActions.filter(item => item.enabled && item.mobile).slice(0,5).map((item) => {
            const target = menuStructure.flatMap(category => category.subItems).find(subItem => subItem.id === item.id);
            if (!target || (target.employerOnly && userRole !== 'Employer/Job Poster')) return null;
            const active = isActive(target);
            const ActionIcon = QUICK_ACTION_ICONS[item.icon] || target.icon;
            return (
              <button key={item.id} type="button" aria-current={active ? "page" : undefined}
                onClick={() => {
                  if (target.action === 'notifications') onOpenNotifications();
                  else if (target.action === 'deposit') onOpenDeposit();
                  else if (target.action === 'subscription') onOpenSubscription();
                  else onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab, isGlobal: target.isGlobal, globalTab: target.globalTab });
                  onClose();
                }}
                className={"relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[9px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 " + (active ? "text-emerald-300 bg-emerald-500/10" : "text-slate-400 hover:text-slate-200")}>
                {active && <span className="absolute top-1 h-0.5 w-4 rounded-full bg-emerald-400" aria-hidden="true" />}
                {ActionIcon && <ActionIcon className="h-4 w-4" aria-hidden="true" />}
                <span className="max-w-full truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      {quickActions.some(item => item.enabled && item.desktop) && <nav aria-label="Desktop quick actions" className="hidden lg:flex fixed bottom-4 left-1/2 z-40 -translate-x-1/2 items-center gap-1 rounded-xl border border-slate-700 bg-slate-950/95 p-1.5 shadow-2xl backdrop-blur">
        {quickActions.filter(item => item.enabled && item.desktop).slice(0,5).map(item => {
          const target = menuStructure.flatMap(category => category.subItems).find(subItem => subItem.id === item.id);
          if (!target || (target.employerOnly && userRole !== 'Employer/Job Poster')) return null;
          const ActionIcon = QUICK_ACTION_ICONS[item.icon] || target.icon;
          const active = isActive(target);
          return <button key={item.id} type="button" onClick={() => {
            if (target.action === 'notifications') onOpenNotifications();
            else if (target.action === 'deposit') onOpenDeposit();
            else if (target.action === 'subscription') onOpenSubscription();
            else onNavigate({ id: target.id, tab: target.tab, subView: target.subView, subTab: target.subTab, accountSubTab: target.accountSubTab, isGlobal: target.isGlobal, globalTab: target.globalTab });
          }} className={"flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold " + (active ? "bg-emerald-500/15 text-emerald-300" : "text-slate-300 hover:bg-slate-800")}>
            {ActionIcon && <ActionIcon className="h-4 w-4"/>}<span>{item.label}</span>
          </button>;
        })}
      </nav>}
    </>
  );
};
