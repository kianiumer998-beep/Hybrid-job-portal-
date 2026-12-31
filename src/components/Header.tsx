import React from 'react';
import { UserAccount } from '../types/job';
import { API_BASE } from '../services/api';
import { MapPin, Briefcase, FileText, Bell, Sparkles, ShieldCheck, CheckCircle2, Bookmark, Menu, X, User, LogIn, LayoutDashboard } from 'lucide-react';

interface HeaderProps {
  activeTab: 'jobs' | 'cv' | 'alerts' | 'dashboard';
  setActiveTab: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  isSubscribed: boolean;
  onOpenSubscriptionModal: () => void;
  savedJobsCount: number;
  totalJobsCount?: number;
  isBackgroundSyncingJobs?: boolean;
  currentUser: UserAccount | null;
  onOpenAuthModal: () => void;
  isAdminLoggedIn: boolean;
  onToggleAdminView: () => void;
  showAdminView: boolean;
  activeAdsCount?: number;
  unreadNotificationsCount?: number;
  onOpenAdDrawer?: () => void;
  selectedCountryName?: string;
  selectedCountryFlag?: string;
  onOpenCountryModal?: () => void;
  dashboardMenuOpen?: boolean;
  onToggleDashboardMenu?: () => void;
  belowHeaderSlot?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  isSubscribed,
  onOpenSubscriptionModal,
  savedJobsCount,
  totalJobsCount,
  isBackgroundSyncingJobs = false,
  currentUser,
  onOpenAuthModal,
  isAdminLoggedIn,
  onToggleAdminView,
  showAdminView,
  activeAdsCount = 0,
  unreadNotificationsCount = 0,
  onOpenAdDrawer,
  selectedCountryName,
  selectedCountryFlag,
  onOpenCountryModal,
  dashboardMenuOpen = false,
  onToggleDashboardMenu,
  belowHeaderSlot
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [seoDirectory, setSeoDirectory] = React.useState<{ totals?: { jobs?: number; categories?: number; cities?: number; provinces?: number; districts?: number; employers?: number }; categories: Array<{ label: string; href: string; count: number }>; cities: Array<{ label: string; href: string; count: number }>; provinces: Array<{ label: string; href: string; count: number }>; districts: Array<{ label: string; href: string; count: number }>; employers: Array<{ label: string; href: string; count: number }> } | null>(null);
  const headerRef = React.useRef<HTMLElement | null>(null);
  const isAuthenticatedForNotifications = Boolean(currentUser || isAdminLoggedIn);
  const effectiveUnreadCount = isAuthenticatedForNotifications ? Math.max(0, unreadNotificationsCount) : 0;
  const bellBadgeCount = effectiveUnreadCount;
  const bellBadgeClass = 'bg-rose-500 text-white shadow-md shadow-rose-500/40';

  React.useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/seo/directory`, { headers: { Accept: 'application/json' } })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        if (active && payload?.success) setSeoDirectory({
          totals: payload.totals || {},
          categories: Array.isArray(payload.categories) ? payload.categories : [],
          cities: Array.isArray(payload.cities) ? payload.cities : [],
          provinces: Array.isArray(payload.provinces) ? payload.provinces : [],
          districts: Array.isArray(payload.districts) ? payload.districts : [],
          employers: Array.isArray(payload.employers) ? payload.employers : []
        });
      })
      .catch(() => { /* Keep navigation usable if the optional live directory is temporarily unavailable. */ });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [mobileMenuOpen]);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 text-white shadow-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14 sm:h-16">
          
          {/* Logo */}
          <a href="/" aria-label="Job Markaz home" className="flex items-center space-x-2 sm:space-x-3 cursor-pointer shrink-0 no-underline">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-indigo-600 p-0.5 shadow-lg shadow-emerald-500/20 shrink-0">
              <div className="w-full h-full bg-slate-950 rounded-[9px] sm:rounded-[10px] flex items-center justify-center">
                <Briefcase className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-1.5 sm:space-x-2">
                <span className="font-extrabold text-base sm:text-xl tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text text-transparent">
                  Job Markaz
                </span>
                <span className="hidden min-[420px]:inline-flex text-[9px] sm:text-[10px] uppercase tracking-wider font-semibold px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Global & PK
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-400 hidden sm:block">Pakistan Jobs & Career Platform</p>
            </div>
          </a>

          {/* Desktop Navigation - Active on xl (1280px+) screens to prevent intermediate collision */}
          <nav className="hidden xl:flex items-center space-x-1">
            <button
              onClick={() => { setActiveTab('jobs'); }}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-200 flex items-center space-x-2 ${
                activeTab === 'jobs' && !showAdminView
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Briefcase className="w-4 h-4" />
              <span>Explore Jobs</span>
              {totalJobsCount !== undefined && totalJobsCount > 0 && (
                <span
                  className="ml-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 tabular-nums flex items-center gap-1"
                  title={`${totalJobsCount} verified jobs available${isBackgroundSyncingJobs ? ' (syncing all jobs in background...)' : ''}`}
                >
                  <span>{totalJobsCount}+</span>
                  {isBackgroundSyncingJobs && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  )}
                </span>
              )}
              {savedJobsCount > 0 && (
                <span className="ml-1 bg-indigo-500/20 text-indigo-300 text-xs px-2 py-0.5 rounded-full font-bold" title={`${savedJobsCount} saved jobs`}>
                  {savedJobsCount} saved
                </span>
              )}
            </button>

            <details className="relative group">
              <summary className="list-none px-3.5 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 cursor-pointer flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-400" />
                <span>Career Resources</span>
                <span className="text-[10px]">▾</span>
              </summary>
              <div className="absolute right-0 top-full mt-2 w-80 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl z-50">
                <a href="/job-discovery" className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-800 hover:text-emerald-300"><span>Explore Job Directory</span><span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300 tabular-nums">{seoDirectory?.totals?.jobs ?? totalJobsCount ?? 0}</span></a>
                {([{ key: 'categories', label: 'Jobs by Category', items: seoDirectory?.categories || [] }, { key: 'cities', label: 'Jobs by City', items: seoDirectory?.cities || [] }, { key: 'provinces', label: 'Jobs by Province', items: seoDirectory?.provinces || [] }, { key: 'districts', label: 'Jobs by District', items: seoDirectory?.districts || [] }, { key: 'employers', label: 'Employers', items: seoDirectory?.employers || [] }] as const).map(group => (
                  <details key={group.key} className="group/dir rounded-lg border-t border-slate-800">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"><span>{group.label}</span><span className="flex items-center gap-2 text-[10px] text-emerald-300"><span>{seoDirectory?.totals?.[group.key] ?? group.items.length}</span><span aria-hidden>▾</span></span></summary>
                    <div className="max-h-52 overflow-y-auto pb-1 pl-2">
                      {group.items.length ? group.items.map(item => <a key={item.href} href={item.href} className="flex items-center justify-between gap-3 rounded-md px-3 py-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-emerald-300"><span className="min-w-0 truncate">{item.label}</span><span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-slate-400 tabular-nums">{item.count}</span></a>) : <p className="px-3 py-2 text-[11px] text-slate-500">Loading available options…</p>}
                    </div>
                  </details>
                ))}
                <a href="/career-guidance" className="block rounded-lg px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 hover:text-emerald-300">Career Guidance &amp; Free Guides</a>
              </div>
            </details>

            <button
              onClick={() => { setActiveTab('cv'); }}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-200 flex items-center space-x-2 ${
                activeTab === 'cv' && !showAdminView
                  ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <FileText className="w-4 h-4 text-indigo-400" />
              <span>ATS CV Builder</span>
              <span className="bg-indigo-500/20 text-indigo-300 text-[10px] px-1.5 py-0.5 rounded uppercase font-bold tracking-wider">
                Pro
              </span>
            </button>

            <button
              onClick={() => { setActiveTab('alerts'); }}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-200 flex items-center space-x-2 ${
                activeTab === 'alerts' && !showAdminView
                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Bell className="w-4 h-4 text-amber-400" />
              <span>Job Alerts</span>
            </button>

            {currentUser && (
              <button
                onClick={() => { setActiveTab('dashboard'); }}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-200 flex items-center space-x-2 ${
                  activeTab === 'dashboard' && !showAdminView
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 text-emerald-400" />
                <span>User Dashboard</span>
              </button>
            )}
          </nav>

          {/* Desktop Right Action Controls - Active on xl (1280px+) */}
          <div className="hidden xl:flex items-center space-x-2.5">
            {/* Selected Country Indicator & Switcher Button */}
            {onOpenCountryModal && (
              <button
                type="button"
                onClick={onOpenCountryModal}
                className="flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 hover:border-emerald-500/40 text-xs font-bold transition-all shadow-sm cursor-pointer group"
                title={`Change Country (Current: ${selectedCountryName || 'Global'})`}
                aria-label={`Current country: ${selectedCountryName || 'Global'}. Click to change country`}
              >
                <span className="text-base">{selectedCountryFlag || '🌐'}</span>
                <span className="text-[10px] text-slate-400 group-hover:text-emerald-400 font-medium">▼</span>
              </button>
            )}

            {/* Notifications & Live Announcements Bell */}
            <button
              type="button"
              onClick={onOpenAdDrawer}
              className="relative p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 hover:border-amber-500/40 transition-all cursor-pointer"
              title={
                isAuthenticatedForNotifications
                  ? (effectiveUnreadCount > 0
                      ? `${effectiveUnreadCount} unread notifications`
                      : 'View Notifications & Live Announcements')
                  : 'View Live Announcements'
              }
              aria-label={
                isAuthenticatedForNotifications
                  ? `Notifications (${effectiveUnreadCount} unread)`
                  : 'View Live Announcements'
              }
            >
              <Bell className="w-4 h-4" />
              {bellBadgeCount > 0 && (
                <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black font-mono tabular-nums flex items-center justify-center ring-2 ring-slate-900 ${bellBadgeClass}`}>
                  {bellBadgeCount > 99 ? '99+' : bellBadgeCount}
                </span>
              )}
            </button>

            {currentUser && activeTab === 'cv' && onToggleDashboardMenu && (
              <button type="button" onClick={onToggleDashboardMenu} aria-label="Toggle user navigation" aria-expanded={dashboardMenuOpen}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${dashboardMenuOpen ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-500/50'}`}>
                <LayoutDashboard className="h-4 w-4" /><span>Menu</span>
              </button>
            )}
            {currentUser && activeTab === 'dashboard' && onToggleDashboardMenu && (
              <button type="button" onClick={onToggleDashboardMenu} aria-label="Toggle dashboard navigation" aria-expanded={dashboardMenuOpen}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${dashboardMenuOpen ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-500/50'}`}>
                <LayoutDashboard className="h-4 w-4" /><span>Dashboard Menu</span>
              </button>
            )}
            {/* User Login/Account Button */}
            {currentUser ? (
              <button
                onClick={() => setActiveTab('dashboard')}
                className="flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-white text-xs font-bold transition-all"
              >
                <div className="w-6 h-6 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center font-black">
                  {currentUser.name.charAt(0).toUpperCase()}
                </div>
                <span>{currentUser.name}</span>
              </button>
            ) : (
              <button
                onClick={onOpenAuthModal}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 text-xs font-bold flex items-center space-x-1.5 transition-all"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Login / Register</span>
              </button>
            )}

            {/* Admin Switcher if Admin Logged In */}
            {isAdminLoggedIn && (
              <button
                onClick={onToggleAdminView}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                  showAdminView
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400 shadow-md shadow-amber-500/20'
                    : 'bg-slate-800 text-amber-400 border border-amber-500/40 hover:bg-slate-700'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{showAdminView ? 'Exit Admin' : 'Admin Panel'}</span>
              </button>
            )}

            {/* Subscriber Status Badge or Subscription Action */}
            {isSubscribed ? (
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold shadow-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Pro Subscriber</span>
              </div>
            ) : (
              <button
                onClick={onOpenSubscriptionModal}
                className="relative group overflow-hidden rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 p-[1px] font-semibold text-xs transition-all duration-300 hover:shadow-lg hover:shadow-emerald-500/25 active:scale-95"
              >
                <div className="flex items-center space-x-2 rounded-[11px] bg-slate-950 px-3 py-1.5 transition-all group-hover:bg-opacity-0">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                  <span className="text-white group-hover:text-slate-950 transition-colors">
                    Job Alerts (PKR 300)
                  </span>
                </div>
              </button>
            )}
          </div>

          {/* Mobile & Tablet (Under xl: 1280px) Quick Action Buttons */}
          <div className="xl:hidden flex items-center space-x-1 sm:space-x-2 shrink-0">
            {/* Country Selector Flag Button */}
            {onOpenCountryModal && (
              <button
                type="button"
                onClick={onOpenCountryModal}
                className="flex items-center space-x-1 px-1.5 sm:px-2 py-1.5 rounded-xl bg-slate-800/90 text-slate-200 border border-slate-700 hover:border-emerald-500/40 text-xs font-bold transition-all shadow-sm cursor-pointer shrink-0"
                title={`Change Country (Current: ${selectedCountryName || 'Global'})`}
                aria-label={`Current country: ${selectedCountryName || 'Global'}. Tap to change country`}
              >
                <span className="text-sm">{selectedCountryFlag || '🌐'}</span>
                <span className="text-[8px] text-slate-400">▼</span>
              </button>
            )}

            {/* Mobile / Tablet Notifications & Announcement Bell */}
            {onOpenAdDrawer && (
              <button
                type="button"
                onClick={onOpenAdDrawer}
                className="relative p-1.5 sm:p-2 rounded-xl bg-slate-800 text-amber-400 border border-slate-700 hover:border-amber-500/40 transition-all cursor-pointer shrink-0"
                title={
                  isAuthenticatedForNotifications
                    ? (effectiveUnreadCount > 0
                        ? `${effectiveUnreadCount} unread notifications`
                        : 'View Notifications & Live Announcements')
                    : 'View Live Announcements'
                }
                aria-label={
                  isAuthenticatedForNotifications
                    ? `Notifications (${effectiveUnreadCount} unread)`
                    : 'View Live Announcements'
                }
              >
                <Bell className="w-4 h-4" />
                {bellBadgeCount > 0 && (
                  <span className={`absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-black font-mono tabular-nums flex items-center justify-center ring-2 ring-slate-900 ${bellBadgeClass}`}>
                    {bellBadgeCount > 99 ? '99+' : bellBadgeCount}
                  </span>
                )}
              </button>
            )}

            {/* Prominent Quick Subscribe Button on tablet / intermediate widths (sm to xl) */}
            {!isSubscribed && (
              <button
                onClick={onOpenSubscriptionModal}
                className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-slate-950 font-bold text-xs shadow-md shadow-emerald-500/20 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="Subscribe for Job Alerts (PKR 300)"
              >
                <Sparkles className="w-3.5 h-3.5 text-slate-950" />
                <span>Job Alerts (PKR 300)</span>
              </button>
            )}

            {/* User Account or Login Button */}
            {currentUser ? (
              <button
                onClick={() => setActiveTab('dashboard')}
                className="flex items-center space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-white text-xs font-bold transition-all shrink-0"
                title={`User Dashboard (${currentUser.name})`}
              >
                <div className="w-5 h-5 rounded-md bg-emerald-500 text-slate-950 flex items-center justify-center font-black text-[10px]">
                  {currentUser.name.charAt(0).toUpperCase()}
                </div>
                <span className="hidden md:inline max-w-[80px] truncate">{currentUser.name}</span>
              </button>
            ) : (
              <button
                onClick={onOpenAuthModal}
                className="px-2 sm:px-2.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold shrink-0"
              >
                Login
              </button>
            )}

            {currentUser && activeTab === 'cv' && onToggleDashboardMenu && (
              <button type="button" onClick={() => { setMobileMenuOpen(false); onToggleDashboardMenu(); }} aria-label="Toggle user navigation" aria-expanded={dashboardMenuOpen}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer ${dashboardMenuOpen ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-800 text-emerald-400 hover:border-emerald-500/50'}`}>
                {dashboardMenuOpen ? <X className="w-3.5 h-3.5" /> : <Menu className="w-3.5 h-3.5" />}
                <span>Menu</span>
              </button>
            )}
            {currentUser && activeTab === 'dashboard' && onToggleDashboardMenu && (
              <button type="button" onClick={onToggleDashboardMenu} aria-label="Toggle dashboard navigation" aria-expanded={dashboardMenuOpen}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer ${dashboardMenuOpen ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-800 text-emerald-400 hover:border-emerald-500/50'}`}>
                {dashboardMenuOpen ? <X className="w-3.5 h-3.5" /> : <Menu className="w-3.5 h-3.5" />}
                <span>Menu</span>
              </button>
            )}
            {/* Public site menu is hidden inside the authenticated dashboard; that view has its own single navigation toggle. */}
            {activeTab !== 'dashboard' && !(currentUser && activeTab === 'cv') && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className={`px-2 sm:px-2.5 py-1.5 rounded-xl border flex items-center gap-1 text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                  mobileMenuOpen
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700/80 bg-slate-800/80 text-slate-200 hover:text-white hover:bg-slate-800'
                }`}
                aria-label="Toggle site navigation"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                <span className="hidden min-[360px]:inline">Menu</span>
              </button>
            )}
          </div>

        </div>
      </div>

      {/* Flush below-navbar bar (Mini Bar / Your Ad Here) stays attached to sticky header with zero gap */}
      {belowHeaderSlot}

      {/* Compact Mobile & Tablet Navigation Panel */}
      {mobileMenuOpen && (
        <div className="xl:hidden border-b sm:border border-slate-800 bg-slate-900/98 backdrop-blur-xl px-3 py-2.5 sm:max-w-sm sm:ml-auto sm:mr-4 sm:mt-1.5 sm:rounded-2xl sm:shadow-2xl max-h-[calc(100dvh-4rem)] overflow-y-auto space-y-2">
          {/* Compact Top Strip: User / Guest + Country Switcher + Close */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="flex items-center gap-2 min-w-0">
              {currentUser ? (
                <>
                  <div className="w-6 h-6 rounded-md bg-emerald-500 text-slate-950 flex items-center justify-center font-black text-[11px] shrink-0">
                    {currentUser.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate leading-tight">{currentUser.name}</p>
                    <p className="text-[10px] text-slate-400 truncate leading-tight">{currentUser.role || 'Member'}</p>
                  </div>
                </>
              ) : (
                <span className="text-xs font-bold text-slate-300">Quick Navigation</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenCountryModal && (
                <button
                  type="button"
                  onClick={() => { onOpenCountryModal(); setMobileMenuOpen(false); }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                  title="Change Country"
                >
                  <span>{selectedCountryFlag || '🌐'}</span>
                  <span className="max-w-[78px] truncate">{selectedCountryName || 'Global'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Compact 2-Column Primary Destinations */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => { setActiveTab('jobs'); setMobileMenuOpen(false); }}
              className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'jobs'
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold truncate">Explore Jobs</span>
                {totalJobsCount !== undefined && totalJobsCount > 0 && (
                  <span className="block text-[10px] text-slate-400 tabular-nums truncate">
                    {totalJobsCount}+ live{savedJobsCount > 0 ? ` · ${savedJobsCount} saved` : ''}
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('cv'); setMobileMenuOpen(false); }}
              className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'cv'
                  ? 'bg-indigo-500/12 border-indigo-500/35 text-indigo-300'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4 text-indigo-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold truncate">CV Builder</span>
                <span className="block text-[10px] text-slate-400 truncate">ATS Templates</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('alerts'); setMobileMenuOpen(false); }}
              className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'alerts'
                  ? 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                  : 'bg-slate-950/60 border-slate-800/80 text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <Bell className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold truncate">Job Alerts</span>
                <span className="block text-[10px] text-slate-400 truncate">WhatsApp &amp; SMS</span>
              </div>
            </button>

            {currentUser ? (
              <button
                type="button"
                onClick={() => { setActiveTab('dashboard'); setMobileMenuOpen(false); }}
                className={`px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                    : 'bg-slate-950/60 border-slate-800/80 text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-bold truncate">Dashboard</span>
                  <span className="block text-[10px] text-slate-400 truncate">Account &amp; Wallet</span>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { onOpenAuthModal(); setMobileMenuOpen(false); }}
                className="px-2.5 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-left transition-colors flex items-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-bold truncate">Login / Join</span>
                  <span className="block text-[10px] text-emerald-400/80 truncate">Free Account</span>
                </div>
              </button>
            )}
          </div>

          {/* Guest-friendly career and job discovery links */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-2.5 space-y-1.5">
            <h3 className="px-2 text-[10px] font-black uppercase tracking-wider text-emerald-400">Career Resources</h3>
            <a href="/job-discovery" onClick={() => setMobileMenuOpen(false)} className="flex items-center justify-between rounded-lg px-2 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"><span>Explore Job Directory</span><span className="text-emerald-300 tabular-nums">{seoDirectory?.totals?.jobs ?? totalJobsCount ?? 0}</span></a>
            {([{ key: 'categories', label: 'Jobs by Category', items: seoDirectory?.categories || [] }, { key: 'cities', label: 'Jobs by City', items: seoDirectory?.cities || [] }, { key: 'provinces', label: 'Jobs by Province', items: seoDirectory?.provinces || [] }, { key: 'districts', label: 'Jobs by District', items: seoDirectory?.districts || [] }, { key: 'employers', label: 'Employers', items: seoDirectory?.employers || [] }] as const).map(group => (
              <details key={group.key} className="rounded-lg border-t border-slate-800">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-2 py-2 text-xs font-semibold text-slate-200"><span>{group.label}</span><span className="flex items-center gap-2 text-emerald-300 tabular-nums">{seoDirectory?.totals?.[group.key] ?? group.items.length}　▾</span></summary>
                <div className="max-h-48 overflow-y-auto pl-2">
                  {group.items.map(item => <a key={item.href} href={item.href} onClick={() => setMobileMenuOpen(false)} className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-[11px] text-slate-300 hover:bg-slate-800"><span className="truncate">{item.label}</span><span className="shrink-0 text-emerald-300 tabular-nums">{item.count}</span></a>)}
                  {!group.items.length && <p className="px-2 py-2 text-[11px] text-slate-500">Loading available options…</p>}
                </div>
              </details>
            ))}
            <a href="/career-guidance" onClick={() => setMobileMenuOpen(false)} className="block rounded-lg px-2 py-2 text-xs text-slate-300 hover:bg-slate-800">Career Guidance &amp; Free Guides</a>
          </section>

          {/* Compact Action Strip */}
          {(!isSubscribed || isAdminLoggedIn) && (
            <div className="flex items-center gap-1.5 pt-0.5">
              {!isSubscribed && (
                <button
                  type="button"
                  onClick={() => { onOpenSubscriptionModal(); setMobileMenuOpen(false); }}
                  className="flex-1 h-9 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-slate-950 shrink-0" />
                  <span className="truncate">Job Alerts (PKR 300)</span>
                </button>
              )}

              {isAdminLoggedIn && (
                <button
                  type="button"
                  onClick={() => { onToggleAdminView(); setMobileMenuOpen(false); }}
                  className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{showAdminView ? 'Exit Admin' : 'Admin'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
};
