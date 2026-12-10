import React, { useEffect, useMemo, useState } from 'react';
import { Save, Plus, Trash2, ArrowUp, ArrowDown, Eye, Settings2, Smartphone, Monitor, Crown, Wallet, Megaphone } from 'lucide-react';
import { api } from '../../services/api';

type MenuMode = 'classic' | 'professional' | 'new' | 'classic-new';
type ShowcaseStyle = 'showcase_1' | 'showcase_2' | 'showcase_3' | 'showcase_4' | 'showcase_3_refined';
type OverviewDesktopStyle = 'saas_clean' | 'saas_forest' | 'saas_card_grid' | 'classic_default' | 'default' | ShowcaseStyle;
type OverviewMobileStyle = 'classic_default' | 'mobile_app_profile' | 'mobile_app_packages' | 'mobile_compact_feed' | 'responsive' | ShowcaseStyle;
type QuickAction = { id: string; label: string; icon: string; destination: string; enabled: boolean; mobile: boolean; desktop: boolean };
type Config = {
  enabledModes: MenuMode[];
  defaultMode: MenuMode;
  allowModeSwitching: boolean;
  overviewStyle: OverviewDesktopStyle;
  mobileOverviewStyle: OverviewMobileStyle;
  quickActions: QuickAction[];
  showMembershipHub?: boolean;
  showAutoRenewCard?: boolean;
  showPromoBannerCard?: boolean;
};

const SHOWCASE_DESIGNS: Array<{ id: ShowcaseStyle; title: string; description: string }> = [
  { id: 'showcase_1', title: 'Example 1 — Clean SaaS', description: 'Soft sage and white, spacious cards, calm wallet and billing presentation.' },
  { id: 'showcase_2', title: 'Example 2 — Elegant Dark', description: 'Charcoal and restrained gold accents for a compact premium dashboard.' },
  { id: 'showcase_3', title: 'Example 3 — Soft Delicate', description: 'Blush and cream palette, rose accents and rounded pill actions.' },
  { id: 'showcase_4', title: 'Example 4 — Modern Managed', description: 'Organized KPI grid and structured, responsive content sections.' },
  { id: 'showcase_3_refined', title: 'Example 3 — Refined Edition', description: 'An improved soft rose and warm cream variation with more refined contrast and spacing.' }
];

const DEFAULT_CONFIG: Config = {
  enabledModes: ['classic', 'professional', 'new', 'classic-new'],
  defaultMode: 'professional',
  allowModeSwitching: true,
  overviewStyle: 'saas_clean',
  mobileOverviewStyle: 'mobile_app_profile',
  showMembershipHub: true,
  showAutoRenewCard: true,
  showPromoBannerCard: true,
  quickActions: [
    { id: 'dash-overview', label: 'Home', icon: 'LayoutDashboard', destination: '/user/dashboard/dash-overview', enabled: true, mobile: true, desktop: false },
    { id: 'jobs-explore', label: 'Jobs', icon: 'Search', destination: '/jobs', enabled: true, mobile: true, desktop: false },
    { id: 'career-cv', label: 'CV', icon: 'FileText', destination: '/cv', enabled: true, mobile: true, desktop: false },
    { id: 'mem-whatsapp', label: 'Alerts', icon: 'Bell', destination: '/user/dashboard/mem-whatsapp', enabled: true, mobile: true, desktop: false },
    { id: 'acc-profile', label: 'Account', icon: 'User', destination: '/user/dashboard/acc-profile', enabled: true, mobile: true, desktop: false }
  ]
};

const DESTINATIONS = [
  ['dash-overview','Dashboard Overview','/user/dashboard/dash-overview'],['jobs-recommended','Recommended Jobs','/user/dashboard/jobs-recommended'],
  ['jobs-explore','Explore All Jobs','/jobs'],['jobs-applications','My Applications','/user/dashboard/jobs-applications'],
  ['jobs-saved','Saved Jobs','/user/dashboard/jobs-saved'],['jobs-alerts','Job Alerts','/user/dashboard/jobs-alerts'],
  ['career-cv','CV Builder','/cv'],['career-docs','My Documents','/user/dashboard/career-docs'],
  ['emp-post','Post a Job','/user/dashboard/emp-post'],['emp-listings','My Job Listings','/user/dashboard/emp-listings'],
  ['emp-verification','Business Verification','/user/dashboard/emp-verification'],['ads-list','My Campaigns','/user/dashboard/ads-list'],
  ['ads-create','Create Campaign','/user/dashboard/ads-create'],['mem-wallet','Wallet & Balance','/user/dashboard/mem-wallet'],
  ['membership-plan','Membership & Plans','/user/dashboard/membership-plan'],['wallet-deposit','Add Funds / Deposit','/user/dashboard/wallet-deposit'],
  ['mem-packages','My Packages & Subscriptions','/user/dashboard/mem-packages'],
  ['mem-history','Payment History','/user/dashboard/mem-history'],['mem-whatsapp','Subscription & SMS Alerts','/user/dashboard/mem-whatsapp'],
  ['notifications-center','Notifications Center','/user/dashboard/notifications-center'],['acc-chat','Support Inbox','/user/dashboard/acc-chat'],
  ['acc-profile','Profile & Preferences','/user/dashboard/acc-profile'],['acc-security','Security & Password','/user/dashboard/acc-security']
] as const;

export const AdminUserDashboardNavigationSettings: React.FC = () => {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [newDestination, setNewDestination] = useState<string>(DESTINATIONS[0][0]);

  useEffect(() => {
    let mounted = true;
    api.settings.getUserDashboardNavigation().then((result: any) => {
      if (mounted && result?.success && result.config) {
        setConfig({
          ...DEFAULT_CONFIG,
          ...result.config,
          showMembershipHub: result.config?.showMembershipHub !== false,
          showAutoRenewCard: result.config?.showAutoRenewCard !== false,
          showPromoBannerCard: result.config?.showPromoBannerCard !== false
        });
      }
    }).catch(() => {}).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const selectedIds = useMemo(() => new Set(config.quickActions.map(item => item.id)), [config.quickActions]);
  const updateAction = (index: number, patch: Partial<QuickAction>) => setConfig(prev => ({
    ...prev, quickActions: prev.quickActions.map((item, i) => i === index ? { ...item, ...patch } : item)
  }));
  const moveAction = (index: number, direction: -1 | 1) => setConfig(prev => {
    const next = [...prev.quickActions], target = index + direction;
    if (target < 0 || target >= next.length) return prev;
    [next[index], next[target]] = [next[target], next[index]];
    return { ...prev, quickActions: next };
  });
  const addAction = () => {
    const def = DESTINATIONS.find(item => item[0] === newDestination);
    if (!def || selectedIds.has(def[0]) || config.quickActions.length >= 5) return;
    setConfig(prev => ({ ...prev, quickActions: [...prev.quickActions, {
      id: def[0], label: def[1], icon: 'LayoutDashboard', destination: def[2], enabled: true, mobile: true, desktop: false
    }] }));
  };
  const save = async () => {
    setSaving(true); setMessage('');
    try {
      const result: any = await api.settings.updateUserDashboardNavigation(config);
      if (!result?.success || !result.config) {
        setMessage(result?.message || 'Save failed. Server did not confirm the update.');
        return;
      }

      // Independently reload from the server with cache bypass. A successful PUT
      // response alone is not enough to claim that the selected configuration persists.
      const readback: any = await api.settings.getUserDashboardNavigation();
      if (!readback?.success || !readback.config) {
        setMessage(readback?.message || 'Save response received, but fresh server readback failed. Please retry.');
        return;
      }

      const expected = {
        overviewStyle: config.overviewStyle,
        mobileOverviewStyle: config.mobileOverviewStyle,
        defaultMode: config.defaultMode,
        allowModeSwitching: config.allowModeSwitching,
        enabledModes: [...config.enabledModes].sort(),
        quickActions: config.quickActions,
        showMembershipHub: config.showMembershipHub !== false,
        showAutoRenewCard: config.showAutoRenewCard !== false,
        showPromoBannerCard: config.showPromoBannerCard !== false
      };
      const actual = {
        overviewStyle: readback.config.overviewStyle,
        mobileOverviewStyle: readback.config.mobileOverviewStyle,
        defaultMode: readback.config.defaultMode,
        allowModeSwitching: readback.config.allowModeSwitching,
        enabledModes: [...(readback.config.enabledModes || [])].sort(),
        quickActions: readback.config.quickActions,
        showMembershipHub: readback.config.showMembershipHub !== false,
        showAutoRenewCard: readback.config.showAutoRenewCard !== false,
        showPromoBannerCard: readback.config.showPromoBannerCard !== false
      };
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        setConfig({ ...DEFAULT_CONFIG, ...readback.config });
        setMessage('Save verification failed: server returned different settings. The loaded server selection is shown; please check backend/database deployment.');
        return;
      }

      setConfig({ ...DEFAULT_CONFIG, ...readback.config });
      setMessage('Settings saved and independently verified from the server.');

    } catch { setMessage('Unable to save settings. Please try again.'); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs text-slate-400">Loading user dashboard settings…</div>;

  return <section className="rounded-2xl border border-emerald-500/20 bg-slate-900 p-3 sm:p-5 space-y-4">
    <div className="flex items-center gap-2"><Settings2 className="h-5 w-5 text-emerald-400"/><div><h3 className="text-sm font-black text-white">User Dashboard — Navigation & Quick Actions</h3><p className="text-[11px] text-slate-400">Enable the four menu styles, set the default and switching rules, and manage the fixed Quick Actions bar.</p></div></div>
    <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-slate-900/95 p-3 shadow-lg backdrop-blur">
      <p className="text-[11px] text-slate-300">Selection tabdeel karne ke baad yahan <strong className="text-emerald-300">Save Settings</strong> dabayein. Save hone ke baad hi changes users ko apply hongi.</p>
      <button type="button" onClick={save} disabled={saving || !config.enabledModes.length} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"><Save className="h-4 w-4"/>{saving?'Saving…':'Save Settings'}</button>
    </div>
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <h4 className="text-xs font-bold text-emerald-300">Menu Style Control</h4>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(['classic','professional','new','classic-new'] as MenuMode[]).map(mode => <label key={mode} className="flex items-center gap-2 rounded-lg border border-slate-800 p-2 text-[11px] text-slate-200">
          <input type="checkbox" checked={config.enabledModes.includes(mode)} onChange={e => setConfig(prev => {
            const enabledModes = e.target.checked ? [...prev.enabledModes, mode] : prev.enabledModes.filter(x => x !== mode);
            if (!enabledModes.length) return prev;
            return { ...prev, enabledModes, defaultMode: enabledModes.includes(prev.defaultMode) ? prev.defaultMode : enabledModes[0] };
          })}/>{mode === 'classic' ? 'Classic' : mode === 'professional' ? 'Professional' : mode === 'new' ? 'New Menu' : 'Classic New'}
        </label>)}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1 text-slate-300">Default menu<select className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-white" value={config.defaultMode} onChange={e => setConfig(p => ({...p, defaultMode:e.target.value as MenuMode}))}>{config.enabledModes.map(mode => <option key={mode} value={mode}>{mode}</option>)}</select></label>
        <label className="flex items-center gap-2 self-end text-slate-300"><input type="checkbox" checked={config.allowModeSwitching} onChange={e => setConfig(p => ({...p, allowModeSwitching:e.target.checked}))}/> Allow users to switch enabled menu styles</label>
      </div>
      <p className="text-[10px] text-slate-500">When only one style is enabled, users will use it directly without a style comparison switcher.</p>
    </div>
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-emerald-300">Desktop Overview Style (Login View)</h4>
        <span className="text-[10px] text-slate-400">Controls what logged-in users see on desktop</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.overviewStyle === 'saas_clean' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
          <input type="radio" name="overviewStyle" checked={config.overviewStyle === 'saas_clean'} onChange={() => setConfig(p => ({ ...p, overviewStyle: 'saas_clean' }))} className="mt-0.5 accent-emerald-500" />
          <div>
            <div className="font-bold text-white flex items-center gap-1.5">
              <span>Clean SaaS Pro</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300">Default Recommended</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">Top emerald hero banner with Golden Ribbon, 4 quick metric stat cards, Membership status with renewal &amp; upgrade, 2-column available packages &amp; alert channels, job recommendations &amp; recent transactions.</div>
          </div>
        </label>

        <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.overviewStyle === 'saas_forest' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
          <input type="radio" name="overviewStyle" checked={config.overviewStyle === 'saas_forest'} onChange={() => setConfig(p => ({ ...p, overviewStyle: 'saas_forest' }))} className="mt-0.5 accent-emerald-500" />
          <div>
            <div className="font-bold text-white">SaaS Emerald Forest</div>
            <div className="text-[10px] text-slate-400 mt-0.5">Deep forest glowing theme with "Dashboard Overview", top metrics strip, prominent membership card, "Your Account" sidebar widget, and streamlined packages &amp; jobs feed.</div>
          </div>
        </label>

        <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.overviewStyle === 'saas_card_grid' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
          <input type="radio" name="overviewStyle" checked={config.overviewStyle === 'saas_card_grid'} onChange={() => setConfig(p => ({ ...p, overviewStyle: 'saas_card_grid' }))} className="mt-0.5 accent-emerald-500" />
          <div>
            <div className="font-bold text-white">Modern Card Grid</div>
            <div className="text-[10px] text-slate-400 mt-0.5">"Welcome, [User]! Your dashboard at a glance" with Side-by-Side Premium Membership + Wallet Balance hero cards, Quick Stats 4-card row, and timeline activity.</div>
          </div>
        </label>

        <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${(config.overviewStyle === 'classic_default' || config.overviewStyle === 'default') ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
          <input type="radio" name="overviewStyle" checked={config.overviewStyle === 'classic_default' || config.overviewStyle === 'default'} onChange={() => setConfig(p => ({ ...p, overviewStyle: 'classic_default' }))} className="mt-0.5 accent-emerald-500" />
          <div>
            <div className="font-bold text-white flex items-center gap-1.5">
              <span>Classic Default (क्लासिक डिफ़ॉल्ट)</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-slate-800 text-slate-300 border border-slate-700">Original Layout</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">पहले वाला मूल क्लासिक लेआउट: सदस्यता कार्ड, 4 त्वरित मेट्रिक्स, पैकेज कैटलॉग, अलर्ट चैनल्स, अनुशंसित नौकरियां और बिलिंग ट्रांजेक्शन तालिका।</div>
          </div>
        </label>
        {SHOWCASE_DESIGNS.map((design) => (
          <label key={design.id} className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.overviewStyle === design.id ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="overviewStyle" checked={config.overviewStyle === design.id} onChange={() => setConfig(p => ({ ...p, overviewStyle: design.id }))} className="mt-0.5 accent-emerald-500" />
            <div><div className="font-bold text-white">{design.title}</div><div className="text-[10px] text-slate-400 mt-0.5">{design.description}</div></div>
          </label>
        ))}
      </div>

      <div className="pt-2 border-t border-slate-800/80">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-bold text-emerald-300">Mobile Overview Style (App View)</h4>
          <span className="text-[10px] text-slate-400">Controls what mobile &amp; tablet users see</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === 'classic_default' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === 'classic_default'} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: 'classic_default' }))} className="mt-0.5 accent-emerald-500" />
            <div>
              <div className="font-bold text-white flex items-center gap-1.5">
                <span>Classic Default (क्लासिक डिफ़ॉल्ट)</span>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-slate-800 text-slate-300 border border-slate-700">Original Layout</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">मोबाइल के लिए पहले वाला मूल लेआउट जिसमें सदस्यता कार्ड, त्वरित मेट्रिक्स, पैकेज कैटलॉग, अलर्ट टॉगल, अनुशंसित नौकरियां और ट्रांजेक्शन सभी उपलब्ध हैं।</div>
            </div>
          </label>

          <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === 'mobile_app_profile' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === 'mobile_app_profile'} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: 'mobile_app_profile' }))} className="mt-0.5 accent-emerald-500" />
            <div>
              <div className="font-bold text-white flex items-center gap-1.5">
                <span>App Style 1: Profile &amp; Wallet Action</span>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300">Modern App</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Mobile app user banner with avatar, large clickable green Wallet Balance card, Premium Membership card with crown badge, 4-icon Quick Stats row, and recommended jobs.</div>
            </div>
          </label>

          <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === 'mobile_app_packages' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === 'mobile_app_packages'} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: 'mobile_app_packages' }))} className="mt-0.5 accent-emerald-500" />
            <div>
              <div className="font-bold text-white">App Style 2: Welcome &amp; Instant Packages</div>
              <div className="text-[10px] text-slate-400 mt-0.5">Welcome Back greeting, big green wallet card, prominent membership renew card, and 2-column available packages with instant "Subscribe" buttons.</div>
            </div>
          </label>

          <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === 'mobile_compact_feed' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === 'mobile_compact_feed'} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: 'mobile_compact_feed' }))} className="mt-0.5 accent-emerald-500" />
            <div>
              <div className="font-bold text-white">App Style 3: Compact Native App &amp; Latest Jobs</div>
              <div className="text-[10px] text-slate-400 mt-0.5">Top active plan status banner with arrow, 4 square Quick Stats buttons (Jobs, Ads, Alerts, Premium), and latest job stream cards with quick "View Details".</div>
            </div>
          </label>

          <label className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === 'responsive' ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
            <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === 'responsive'} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: 'responsive' }))} className="mt-0.5 accent-emerald-500" />
            <div>
              <div className="font-bold text-white">Responsive Desktop Layout</div>
              <div className="text-[10px] text-slate-400 mt-0.5">Adapts the desktop layout to mobile screens automatically using standard responsive columns.</div>
            </div>
          </label>
          {SHOWCASE_DESIGNS.map((design) => (
            <label key={design.id} className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${config.mobileOverviewStyle === design.id ? 'border-emerald-500/60 bg-emerald-950/20 text-white' : 'border-slate-800 text-slate-300 hover:border-slate-700'}`}>
              <input type="radio" name="mobileOverviewStyle" checked={config.mobileOverviewStyle === design.id} onChange={() => setConfig(p => ({ ...p, mobileOverviewStyle: design.id }))} className="mt-0.5 accent-emerald-500" />
              <div><div className="font-bold text-white">{design.title}</div><div className="text-[10px] text-slate-400 mt-0.5">{design.description}</div></div>
            </label>
          ))}
        </div>
      </div>
    </div>

    {/* Section: Dashboard Bottom Cards & Feature Visibility (ڈیش بورڈ باٹم سیکشنز اور کارڈز ڈسپلے) */}
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-emerald-300">
          Dashboard Bottom Cards Visibility (ڈیش بورڈ باٹم سیکشنز اور کارڈز ڈسپلے)
        </h4>
        <span className="text-[10px] text-slate-400">Controls 3 bottom cards below Recent Transactions</span>
      </div>
      <p className="text-[11px] text-slate-300">
        یوزر ڈیش بورڈ میں ریسنٹ ٹرانزیکشن کے نیچے آنے والے کارڈز (پریمیم ممبرشپ، والٹ آٹو رینیول اور پروموشنل ایڈز فلیک کارڈ) کو انیبل یا ڈس ایبل کریں۔ جب ڈس ایبل کیا جائے گا تو یہ کارڈز یوزر کو نظر نہیں آئیں گے۔
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
        {/* Toggle 1: Premium Membership Cards */}
        <div className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${config.showMembershipHub !== false ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-900/60'}`}>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                <span>1. Premium Membership</span>
              </div>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${config.showMembershipHub !== false ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}`}>
                {config.showMembershipHub !== false ? 'Visible (آن)' : 'Hidden (آف)'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed">
              پریمیم ممبرشپ کارڈز اور ممبرشپ ہب سیکشن۔ اس میں فری / پیڈ پلان تفصیلات اور پیکجز شامل ہیں۔
            </div>
          </div>
          <label className="mt-3 inline-flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer pt-2 border-t border-slate-800/80">
            <input
              type="checkbox"
              checked={config.showMembershipHub !== false}
              onChange={(e) => setConfig((p) => ({ ...p, showMembershipHub: e.target.checked }))}
              className="accent-emerald-500 w-4 h-4 rounded"
            />
            <span>Show Membership Card</span>
          </label>
        </div>

        {/* Toggle 2: Wallet Auto-Renewal Card */}
        <div className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${config.showAutoRenewCard !== false ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-900/60'}`}>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>2. Wallet Auto-Renewal</span>
              </div>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${config.showAutoRenewCard !== false ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}`}>
                {config.showAutoRenewCard !== false ? 'Visible (آن)' : 'Hidden (آف)'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed">
              والٹ آٹو رینیول کارڈ اور سائیکل کوریج پلانر۔ خودکار تجدید اور بیلنس کوریج کا حساب۔
            </div>
          </div>
          <label className="mt-3 inline-flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer pt-2 border-t border-slate-800/80">
            <input
              type="checkbox"
              checked={config.showAutoRenewCard !== false}
              onChange={(e) => setConfig((p) => ({ ...p, showAutoRenewCard: e.target.checked }))}
              className="accent-emerald-500 w-4 h-4 rounded"
            />
            <span>Show Auto-Renewal Card</span>
          </label>
        </div>

        {/* Toggle 3: Promotional Ads Fleek Card */}
        <div className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${config.showPromoBannerCard !== false ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-900/60'}`}>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Megaphone className="w-4 h-4 text-sky-400 shrink-0" />
                <span>3. Promotional Ads (Fleek)</span>
              </div>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${config.showPromoBannerCard !== false ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}`}>
                {config.showPromoBannerCard !== false ? 'Visible (آن)' : 'Hidden (آف)'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 leading-relaxed">
              پروموشنل ایڈز لانچ بینر اور مہمات کا کارڈ۔ ٹاپ بینر اشتہارات اور جاب پروموشن۔
            </div>
          </div>
          <label className="mt-3 inline-flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer pt-2 border-t border-slate-800/80">
            <input
              type="checkbox"
              checked={config.showPromoBannerCard !== false}
              onChange={(e) => setConfig((p) => ({ ...p, showPromoBannerCard: e.target.checked }))}
              className="accent-emerald-500 w-4 h-4 rounded"
            />
            <span>Show Promotional Ads Card</span>
          </label>
        </div>
      </div>
    </div>

    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-bold text-emerald-300">Quick Actions Manager</h4><span className="text-[10px] text-slate-500">{config.quickActions.length}/5</span></div>
      <div className="flex flex-col sm:flex-row gap-2"><select value={newDestination} onChange={e => setNewDestination(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs text-white">{DESTINATIONS.filter(item => !selectedIds.has(item[0])).map(item => <option key={item[0]} value={item[0]}>{item[1]}</option>)}</select><button type="button" onClick={addAction} disabled={config.quickActions.length>=5 || selectedIds.has(newDestination)} className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-40"><Plus className="h-3.5 w-3.5"/> Add Destination</button></div>
      {config.quickActions.map((item,index) => <div key={item.id} className="rounded-lg border border-slate-800 bg-slate-900 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-bold text-white">{index+1}. {item.id}</span><div className="flex gap-1"><button type="button" title="Move up" onClick={()=>moveAction(index,-1)} disabled={index===0} className="rounded p-1 text-slate-300 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5"/></button><button type="button" title="Move down" onClick={()=>moveAction(index,1)} disabled={index===config.quickActions.length-1} className="rounded p-1 text-slate-300 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5"/></button><button type="button" title="Remove" onClick={()=>setConfig(p=>({...p,quickActions:p.quickActions.filter((_,i)=>i!==index)}))} className="rounded p-1 text-rose-400"><Trash2 className="h-3.5 w-3.5"/></button></div></div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2"><label className="text-[10px] text-slate-400">Display label<input maxLength={24} value={item.label} onChange={e=>updateAction(index,{label:e.target.value})} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label><label className="text-[10px] text-slate-400">Icon<select value={item.icon} onChange={e=>updateAction(index,{icon:e.target.value})} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-white">{['LayoutDashboard','Search','Building2','Megaphone','User','FileText','Sparkles','History','Bookmark','Plus','Wallet','Crown','ShieldCheck','Bell','Lock','MessageSquare','Zap'].map(icon=><option key={icon}>{icon}</option>)}</select></label><label className="text-[10px] text-slate-400">Internal route reference (destination ID controls the page)<input maxLength={160} value={item.destination} onChange={e=>updateAction(index,{destination:e.target.value})} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-white"/></label></div>
        <div className="text-[10px]">{item.destination.startsWith('/') && !item.destination.startsWith('//') ? <a href={item.destination} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">Preview address in new tab</a> : <span className="text-amber-300">Enter a valid internal address to preview</span>}</div>
        <div className="flex flex-wrap gap-3 text-[10px] text-slate-300"><label className="flex items-center gap-1"><input type="checkbox" checked={item.enabled} onChange={e=>updateAction(index,{enabled:e.target.checked})}/> Enabled</label><label className="flex items-center gap-1"><Smartphone className="h-3 w-3"/><input type="checkbox" checked={item.mobile} onChange={e=>updateAction(index,{mobile:e.target.checked})}/> Mobile</label><label className="flex items-center gap-1"><Monitor className="h-3 w-3"/><input type="checkbox" checked={item.desktop} onChange={e=>updateAction(index,{desktop:e.target.checked})}/> Desktop</label><span className="flex items-center gap-1 text-slate-500"><Eye className="h-3 w-3"/> ID maps to existing authorized dashboard action</span></div>
      </div>)}
      <p className="text-[10px] text-amber-300/80">Address preview/reference is an internal path. The actual dashboard action is resolved by its existing menu destination ID and permission checks; editing a path cannot grant access to another page.</p>
    </div>
    {message && <p role={message.startsWith('Settings successfully saved') ? 'status' : 'alert'} className={`rounded-lg border p-3 text-xs ${message.startsWith('Settings successfully saved') ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300' : 'border-rose-500/30 bg-rose-950/30 text-rose-300'}`}>{message}</p>}
    <div className="flex justify-end"><button type="button" onClick={save} disabled={saving || !config.enabledModes.length} className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50"><Save className="h-4 w-4"/>{saving?'Saving…':'Save Navigation Settings'}</button></div>
  </section>;
};
