import React, { useState } from 'react';
import {
  Globe,
  Search,
  CheckCircle2,
  Save,
  AlertTriangle,
  FileCode,
  Megaphone,
  Power,
  Shield,
  ExternalLink,
  Code,
  RefreshCw
} from 'lucide-react';
import { SiteSeoConfig } from '../../types/adminSuite';
import { API_BASE } from '../../services/api';

interface AdminSeoSettingsProps {
  seoConfig: SiteSeoConfig;
  onUpdateSeoConfig: (updated: SiteSeoConfig) => Promise<any> | void;
  isLoading?: boolean;
  loadError?: string | null;
  isReady?: boolean;
  onReload?: () => Promise<void> | void;
}

export const AdminSeoSettings: React.FC<AdminSeoSettingsProps> = ({
  seoConfig,
  onUpdateSeoConfig,
  isLoading = false,
  loadError = null,
  isReady = true,
  onReload
}) => {
  const [config, setConfig] = useState<SiteSeoConfig>(seoConfig);
  const [keywordInput, setKeywordInput] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [sitemapGenerated, setSitemapGenerated] = useState(false);
  const [indexingStatus, setIndexingStatus] = useState<any>(null);
  const [indexingBusy, setIndexingBusy] = useState(false);
  const [indexingError, setIndexingError] = useState('');
  const [indexingQueueOffset, setIndexingQueueOffset] = useState(0);

  React.useEffect(() => {
    if (seoConfig) {
      setConfig(seoConfig);
    }
  }, [seoConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !isReady || loadError) {
      alert('Cannot save: Authoritative backend configuration has not finished loading or encountered an error.');
      return;
    }
    setIsSaving(true);
    setSaveSuccess(false);
    setSaveError(null);
    try {
      const res = await onUpdateSeoConfig(config);
      if (res && typeof res === 'object' && res.success === false) {
        throw new Error(res.message || 'Failed to update SEO configuration.');
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      console.error('[AdminSeoSettings] Failed to save SEO config:', err);
      setSaveError(err?.message || 'Failed to update SEO configuration. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddKeyword = () => {
    if (!keywordInput.trim()) return;
    if (!config.metaKeywords.includes(keywordInput.trim())) {
      setConfig({
        ...config,
        metaKeywords: [...config.metaKeywords, keywordInput.trim()]
      });
    }
    setKeywordInput('');
  };

  const handleRemoveKeyword = (kw: string) => {
    setConfig({
      ...config,
      metaKeywords: config.metaKeywords.filter(k => k !== kw)
    });
  };

  const loadGoogleIndexingStatus = async () => {
    setIndexingBusy(true);
    setIndexingError('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') || '' : '';
      const response = await fetch(`${API_BASE}/seo/indexing/status`, { headers: { Authorization: token ? `Bearer ${token}` : '' } });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || 'Google Indexing status could not be loaded.');
      setIndexingStatus(payload.status || null);
    } catch (error: any) {
      setIndexingError(error?.message || 'Google Indexing status could not be loaded.');
    } finally {
      setIndexingBusy(false);
    }
  };


  const queueActiveJobUrls = async () => {
    setIndexingBusy(true);
    setIndexingError('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') || '' : '';
      const response = await fetch(`${API_BASE}/seo/indexing/queue-active`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token ? `Bearer ${token}` : '' }, body: JSON.stringify({ offset: indexingQueueOffset }) });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || 'Active job URLs could not be queued.');
      setIndexingQueueOffset(payload.hasMore ? Number(payload.nextOffset || 0) : 0);
      const reasonSummary = Object.entries(payload.reasonCounts || {})
        .sort((a: any, b: any) => Number(b[1]) - Number(a[1]))
        .slice(0, 5)
        .map(([reason, count]) => `• ${reason}: ${count}`)
        .join('\\n');
      alert(
        `Batch check complete\\n\\nPublic approved active jobs: ${payload.publicActiveApproved ?? 0}\\nChecked in this batch: ${payload.checked ?? 0}\\nSchema-eligible: ${payload.schemaEligible ?? 0}\\nAdded to queue: ${payload.queued ?? 0}\\nSkipped/not queued: ${payload.notQueued ?? 0}` +
        (reasonSummary ? `\\n\\nSkip details:\\n${reasonSummary}` : '') +
        (payload.hasMore ? '\\n\\nMore jobs remain. Press the next-batch button to continue.' : '\\n\\nAll public approved active jobs have been checked.')
      );
      await loadGoogleIndexingStatus();
    } catch (error: any) {
      setIndexingError(error?.message || 'Active job URLs could not be queued.');
      setIndexingBusy(false);
    }
  };

  const retryGoogleIndexingFailures = async () => {
    setIndexingBusy(true);
    setIndexingError('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('hybrid_auth_token') || '' : '';
      const response = await fetch(`${API_BASE}/seo/indexing/retry-failed`, { method: 'POST', headers: { Authorization: token ? `Bearer ${token}` : '' } });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || 'Failed notifications could not be retried.');
      await loadGoogleIndexingStatus();
    } catch (error: any) {
      setIndexingError(error?.message || 'Failed notifications could not be retried.');
      setIndexingBusy(false);
    }
  };

  React.useEffect(() => { void loadGoogleIndexingStatus(); }, []);

  const handleGenerateSitemap = async () => {
    setSitemapGenerated(true);
    try {
      const sitemapEndpoint = `${API_BASE}/seo/sitemap.xml`;
      const res = await fetch(sitemapEndpoint, {
        method: 'GET',
        headers: {
          'Accept': 'application/xml, text/xml, */*'
        }
      });

      if (!res.ok) {
        throw new Error(`Endpoint returned HTTP ${res.status} (${res.statusText || 'Error'})`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('xml')) {
        throw new Error(`Expected XML content type but received "${contentType}". Endpoint may not be reachable or returned HTML.`);
      }

      const text = await res.text();
      if (!text.includes('<urlset') || !text.includes('</urlset>')) {
        throw new Error('Response did not contain a valid XML <urlset> sitemap structure.');
      }

      const urlCount = (text.match(/<url>/g) || []).length;

      alert(
        `✅ Dynamic XML sitemap endpoint verified successfully!\n\n` +
        `• Endpoint: ${sitemapEndpoint}\n` +
        `• Status: HTTP ${res.status} (OK)\n` +
        `• Content-Type: ${contentType}\n` +
        `• Active Entries: ${urlCount} dynamic routes (including static portal pages, city landing pages, and approved active jobs)\n\n` +
        `Note: This is an on-demand dynamic backend route, not a static file.`
      );
    } catch (err: any) {
      console.error('[AdminSeoSettings] Failed to verify sitemap endpoint:', err);
      alert(`❌ Sitemap endpoint verification failed:\n\n${err?.message || 'Server error'}`);
    } finally {
      setSitemapGenerated(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="admin-settings-mobile-compact space-y-6 text-white">
      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-amber-400 text-xs font-bold uppercase tracking-wider mb-1">
            <Globe className="w-4 h-4" />
            <span>International SEO & Meta Engine</span>
          </div>
          <h2 className="text-xl font-black text-white">Site Branding, Search Indexing & Telemetry</h2>
          <p className="text-xs text-slate-400 mt-1">
            Manage search engine rankings (Google, Bing, Yahoo), OpenGraph social preview cards, verification tokens, and live announcement banners.
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={handleGenerateSitemap}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl border border-slate-700 flex items-center space-x-2 cursor-pointer transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-400 ${sitemapGenerated ? 'animate-spin' : ''}`} />
            <span>Verify Sitemap.xml</span>
          </button>

          <button
            type="submit"
            disabled={isSaving || isLoading || !isReady || Boolean(loadError)}
            className={`px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-amber-500/20 flex items-center space-x-2 cursor-pointer transition-all active:scale-95 ${
              isSaving || isLoading || !isReady || Boolean(loadError) ? 'opacity-60 cursor-not-allowed' : ''
            }`}
            title={
              isLoading
                ? 'Loading authoritative backend configuration...'
                : loadError
                ? 'Saving is disabled due to backend loading failure'
                : !isReady
                ? 'Authoritative configuration is not ready'
                : 'Save SEO Settings'
            }
          >
            {isSaving || isLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isLoading ? 'Loading Server Config...' : isSaving ? 'Saving...' : 'Save SEO Settings'}</span>
          </button>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white">Google Job Indexing API</h3>
            <p className="text-[11px] text-slate-400 mt-1">Sirf eligible JobPosting detail URLs ke liye. Google Search Console ownership aur server service-account setup complete hone tak API disabled rahegi.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void loadGoogleIndexingStatus()} disabled={indexingBusy} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold disabled:opacity-50"><RefreshCw className={`inline w-3 h-3 mr-1 ${indexingBusy ? 'animate-spin' : ''}`} />Refresh</button>
            <button type="button" onClick={() => void queueActiveJobUrls()} disabled={indexingBusy || !indexingStatus?.enabled} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold disabled:opacity-40">{indexingQueueOffset ? 'Queue Next 50' : 'Check Active Jobs (50)'}</button>
            <button type="button" onClick={() => void retryGoogleIndexingFailures()} disabled={indexingBusy || !indexingStatus?.enabled || !indexingStatus?.failed} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold disabled:opacity-40">Retry Failed</button>
          </div>
        </div>
        {indexingError && <p className="text-xs text-rose-300">{indexingError}</p>}
        {indexingStatus ? <>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center text-xs">
          <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">API</div><strong className={indexingStatus.enabled ? 'text-emerald-300' : 'text-amber-300'}>{indexingStatus.enabled ? 'Enabled' : 'On Hold'}</strong></div>
          {(['queued', 'processing', 'submitted', 'failed'] as const).map(key => <div key={key} className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500 capitalize">{key}</div><strong className="text-white">{indexingStatus[key] ?? 0}</strong></div>)}
          <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">Service Account</div><strong className={indexingStatus.serviceAccountValid ? 'text-emerald-300' : 'text-amber-300'}>{indexingStatus.serviceAccountValid ? 'Valid' : indexingStatus.serviceAccountPresent ? 'Invalid' : 'Missing'}</strong></div>
        </div>
        <p className="text-[10px] text-slate-500">Render runtime check: API switch {indexingStatus.apiSwitchEnabled ? 'ON' : 'OFF'} · Service JSON {indexingStatus.serviceAccountPresent ? 'found' : 'missing'} · Database {indexingStatus.databaseAvailable ? 'connected' : 'not connected'}.</p>
        </> : <p className="text-[11px] text-slate-500">{indexingBusy ? 'Status load ho raha hai...' : 'Indexing status abhi available nahi.'}</p>}
      </div>

      {isLoading && (
        <div className="p-4 bg-indigo-500/10 border border-indigo-500/30 rounded-xl text-indigo-300 font-bold text-xs flex items-center space-x-2 animate-fade-in">
          <RefreshCw className="w-4 h-4 animate-spin text-indigo-400 shrink-0" />
          <span>Loading authoritative SEO configuration from server...</span>
        </div>
      )}

      {loadError && (
        <div className="p-4 bg-rose-500/20 border border-rose-500/40 rounded-xl text-rose-300 font-bold text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <div>
              <span className="font-bold">Authoritative backend SEO configuration failed to load:</span>{' '}
              <span>{loadError}</span>
              <p className="text-[11px] text-rose-400/90 font-normal mt-0.5">
                Save is disabled to prevent overwriting server configuration with unverified or stale cached data.
              </p>
            </div>
          </div>
          {onReload && (
            <button
              type="button"
              onClick={onReload}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-bold text-xs shrink-0 cursor-pointer flex items-center space-x-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry Load</span>
            </button>
          )}
        </div>
      )}

      {saveSuccess && (
        <div className="p-4 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-emerald-300 font-bold text-xs flex items-center space-x-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>SEO and Site Configuration updated successfully! Global metadata tags have been synchronized.</span>
        </div>
      )}

      {saveError && (
        <div className="p-4 bg-rose-500/20 border border-rose-500/40 rounded-xl text-rose-300 font-bold text-xs flex items-center space-x-2 animate-fade-in">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Grid Layout: Left & Right Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* SECTION 1: CORE META & BRANDING */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <h3 className="text-sm font-bold border-b border-slate-800 pb-2 flex items-center space-x-2 text-white">
            <Search className="w-4 h-4 text-amber-400" />
            <span>Primary Search Engine Meta Tags</span>
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-300 mb-1">Portal Title Tag (&lt;title&gt;)</label>
              <input
                type="text"
                value={config.siteTitle}
                onChange={(e) => setConfig({ ...config, siteTitle: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium"
              />
              <span className="text-[10px] text-slate-500">{config.siteTitle.length}/70 characters recommended</span>
            </div>

            <div>
              <label className="block font-bold text-slate-300 mb-1">Tagline / Subheader</label>
              <input
                type="text"
                value={config.tagline}
                onChange={(e) => setConfig({ ...config, tagline: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-300 mb-1">Meta Description (&lt;meta name="description"&gt;)</label>
              <textarea
                rows={3}
                value={config.metaDescription}
                onChange={(e) => setConfig({ ...config, metaDescription: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium"
              />
              <span className="text-[10px] text-slate-500">{config.metaDescription.length}/160 characters recommended</span>
            </div>

            <div>
              <label className="block font-bold text-slate-300 mb-1">Canonical Base URL</label>
              <input
                type="url"
                value={config.canonicalUrl}
                onChange={(e) => setConfig({ ...config, canonicalUrl: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono"
              />
            </div>

            {/* Keyword Tags Manager */}
            <div>
              <label className="block font-bold text-slate-300 mb-1">Target SEO Meta Keywords</label>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKeyword();
                    }
                  }}
                  placeholder="e.g. FPSC Jobs 2026, Dubai Driver Vacancies"
                  className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddKeyword}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold rounded-xl border border-slate-700 cursor-pointer"
                >
                  + Add
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-slate-950 rounded-xl border border-slate-800/80">
                {config.metaKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-800 text-slate-200 rounded-lg text-[11px] font-semibold border border-slate-700"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveKeyword(kw)}
                      className="text-slate-400 hover:text-rose-400 ml-1 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: SOCIAL OPENGRAPH & VERIFICATIONS */}
        <div className="space-y-6">
          
          {/* Social OpenGraph Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold border-b border-slate-800 pb-2 flex items-center space-x-2 text-white">
              <Code className="w-4 h-4 text-indigo-400" />
              <span>Social Media & OpenGraph Preview</span>
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">OpenGraph Banner Image URL (og:image 1200x630)</label>
                <input
                  type="url"
                  value={config.ogImageUrl}
                  onChange={(e) => setConfig({ ...config, ogImageUrl: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Official Twitter / X Handle</label>
                <input
                  type="text"
                  value={config.twitterHandle}
                  onChange={(e) => setConfig({ ...config, twitterHandle: e.target.value })}
                  placeholder="@OfficialTwitterHandle"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white"
                />
              </div>
            </div>
          </div>

          {/* Webmaster Verification & Analytics IDs */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold border-b border-slate-800 pb-2 flex items-center space-x-2 text-white">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Webmaster Verifications & Analytics Telemetry</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">Google Search Console Token</label>
                <input
                  type="text"
                  value={config.googleSearchConsoleVerification}
                  onChange={(e) => setConfig({ ...config, googleSearchConsoleVerification: e.target.value })}
                  placeholder="google-site-verification=..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Bing Webmaster Token</label>
                <input
                  type="text"
                  value={config.bingWebmasterVerification}
                  onChange={(e) => setConfig({ ...config, bingWebmasterVerification: e.target.value })}
                  placeholder="bing-verification=..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Google Analytics 4 (GA4 ID)</label>
                <input
                  type="text"
                  value={config.googleAnalyticsId}
                  onChange={(e) => setConfig({ ...config, googleAnalyticsId: e.target.value })}
                  placeholder="G-XXXXXXXXXX"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Google Tag Manager (GTM ID)</label>
                <input
                  type="text"
                  value={config.googleTagManagerId}
                  onChange={(e) => setConfig({ ...config, googleTagManagerId: e.target.value })}
                  placeholder="GTM-XXXXXX"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-[11px]"
                />
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* SECTION 3: LIVE ANNOUNCEMENT BANNER & MAINTENANCE SWITCH */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Announcement Banner Box */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="text-sm font-bold flex items-center space-x-2 text-white">
              <Megaphone className="w-4 h-4 text-amber-400" />
              <span>Live Public Header Announcement Banner</span>
            </h3>
            <button
              type="button"
              onClick={() => setConfig({
                ...config,
                announcementBanner: {
                  ...config.announcementBanner,
                  enabled: !config.announcementBanner.enabled
                }
              })}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                config.announcementBanner.enabled
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {config.announcementBanner.enabled ? 'ACTIVE' : 'OFF'}
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-300 mb-1">Announcement Message Text</label>
              <textarea
                rows={2}
                value={config.announcementBanner.text}
                onChange={(e) => setConfig({
                  ...config,
                  announcementBanner: { ...config.announcementBanner, text: e.target.value }
                })}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-300 mb-1">Call to Action Link (URL)</label>
                <input
                  type="text"
                  value={config.announcementBanner.linkUrl || ''}
                  onChange={(e) => setConfig({
                    ...config,
                    announcementBanner: { ...config.announcementBanner, linkUrl: e.target.value }
                  })}
                  placeholder="#jobs or https://..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Button / Link Label</label>
                <input
                  type="text"
                  value={config.announcementBanner.linkText || ''}
                  onChange={(e) => setConfig({
                    ...config,
                    announcementBanner: { ...config.announcementBanner, linkText: e.target.value }
                  })}
                  placeholder="View Details"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Maintenance Mode & Robots.txt */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="text-sm font-bold flex items-center space-x-2 text-white">
              <Power className="w-4 h-4 text-rose-400" />
              <span>Platform Maintenance Mode & Crawl Directives</span>
            </h3>
            <button
              type="button"
              onClick={() => setConfig({ ...config, maintenanceMode: !config.maintenanceMode })}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                config.maintenanceMode
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {config.maintenanceMode ? '🚨 MAINTENANCE ON' : 'NORMAL (ONLINE)'}
            </button>
          </div>

          <div className="space-y-3 text-xs">
            {config.maintenanceMode && (
              <div>
                <label className="block font-bold text-rose-400 mb-1">Visitor Maintenance Notice Message</label>
                <input
                  type="text"
                  value={config.maintenanceNotice}
                  onChange={(e) => setConfig({ ...config, maintenanceNotice: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-rose-500/50 rounded-xl text-white"
                />
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-300 mb-1 flex items-center space-x-1">
                <FileCode className="w-3.5 h-3.5 text-slate-400" />
                <span>Robots.txt Crawler Configuration</span>
              </label>
              <textarea
                rows={4}
                value={config.robotsTxtContent}
                onChange={(e) => setConfig({ ...config, robotsTxtContent: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-emerald-400 font-mono text-[11px]"
              />
            </div>
          </div>
        </div>

      </div>
    </form>
  );
};
