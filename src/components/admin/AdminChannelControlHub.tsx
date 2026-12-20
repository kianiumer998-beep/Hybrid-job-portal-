import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  Layers,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { api, safeFetchJson, getResolvedApiBase } from '../../services/api';
import { AdminFeatureFlags, Job, Subscriber, UserAccount } from '../../types/job';
import {
  Advertisement,
  AdPricingConfig,
  CampaignCustomizationConfig,
  DEFAULT_AD_PRICING_CONFIG,
  DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG,
  DEFAULT_PLACEMENT_OPTIONS,
  CampaignPlacementOption
} from '../../types/ad';
import {
  BroadcastCampaign,
  CommunicationProviderConfig,
  EmailProviderType,
  SafeCommunicationProviderConfig,
  UpdateCommunicationProviderPayload,
  WhatsAppProviderType
} from '../../types/adminSuite';
import { WhatsAppSupportConfig } from '../WhatsAppStickyButton';
import { AdminWhatsAppManager } from './AdminWhatsAppManager';
import { AdminBroadcastCenter } from './AdminBroadcastCenter';
import { AdminMasterRuleEngine } from './AdminMasterRuleEngine';

export type AdminChannelKey = 'whatsapp' | 'email' | 'sms' | 'combined';
type SingleChannelKey = 'whatsapp' | 'email' | 'sms';
type ChannelSubTab = 'pricing' | 'broadcast' | 'widget' | 'gateway' | 'rule-engine' | 'phone-otp' | 'sms-history';

interface AdminChannelControlHubProps {
  activeChannel: AdminChannelKey;
  featureFlags: AdminFeatureFlags;
  onToggleFeatureFlag: (flagKey: keyof AdminFeatureFlags) => Promise<void> | void;
  whatsAppConfig: WhatsAppSupportConfig;
  onUpdateWhatsAppConfig: (updated: WhatsAppSupportConfig) => Promise<any> | boolean | void;
  subscribersCount?: number;
  adPricingConfig?: AdPricingConfig;
  onUpdatePricingConfig?: (config: AdPricingConfig) => void | Promise<unknown>;
  campaignConfig?: CampaignCustomizationConfig;
  onUpdateCampaignConfig?: (config: CampaignCustomizationConfig) => void | Promise<unknown>;
  onUpdatePricingAndCampaignConfig?: (
    pricing: AdPricingConfig,
    campaign: CampaignCustomizationConfig
  ) => void | Promise<unknown>;
  onSyncAuthoritativePricing?: (pricing: any) => void;
  onUpdateCommConfig?: (updated: CommunicationProviderConfig) => void;
  canManagePricing: boolean;
  canManageSettings: boolean;
  canManageAds: boolean;
  broadcastCampaigns?: BroadcastCampaign[];
  users?: UserAccount[];
  subscribers?: Subscriber[];
  jobs?: Job[];
  ads?: Advertisement[];
  commConfig?: CommunicationProviderConfig;
  isBroadcastLoading?: boolean;
  broadcastLoadError?: string | null;
  broadcastMigrationError?: string | null;
  onSendBroadcastCampaign?: (newCampaign: Partial<BroadcastCampaign>) => Promise<{ success: boolean; campaign?: BroadcastCampaign; error?: string } | boolean | void> | void;
  onCampaignUpdated?: (campaign: BroadcastCampaign) => void;
  onRefreshBroadcastCampaigns?: () => void;
  onOpenBroadcast?: (subTab: 'compose' | 'history') => void;
}

const CHANNEL_CATALOG_ID: Record<SingleChannelKey, 'whatsapp_alerts' | 'email_alerts' | 'sms_alerts'> = {
  whatsapp: 'whatsapp_alerts',
  email: 'email_alerts',
  sms: 'sms_alerts'
};

const CHANNEL_FLAG_KEY: Record<SingleChannelKey, keyof AdminFeatureFlags> = {
  whatsapp: 'enableWhatsAppAlerts',
  email: 'enableEmailAlerts',
  sms: 'enableSmsAlerts'
};

const isWholeNumberInRange = (val: unknown, min: number, max: number) => {
  if (typeof val === 'string' && val.trim() === '') return false;
  const parsed = Number(val);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max;
};

const isFiniteNumberInRange = (val: unknown, min: number, max: number) => {
  if (typeof val === 'string' && val.trim() === '') return false;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max;
};

const buildDefaultSmsPlacement = (): CampaignPlacementOption =>
  DEFAULT_PLACEMENT_OPTIONS.find((item) => item.id === 'sms-broadcast') || {
    id: 'sms-broadcast',
    name: 'Direct SMS Text Message Broadcast',
    description: 'Targeted plain-text SMS broadcast sent directly to opt-in subscriber phones.',
    type: 'sms',
    multiplier: 1.1,
    iconName: 'Smartphone',
    badge: 'Direct Blast',
    isEnabled: true,
    maxConcurrentSlots: 3,
    allowedPageIds: ['all']
  };

export const AdminChannelControlHub: React.FC<AdminChannelControlHubProps> = ({
  activeChannel,
  featureFlags,
  onToggleFeatureFlag,
  whatsAppConfig,
  onUpdateWhatsAppConfig,
  subscribersCount = 0,
  adPricingConfig,
  onUpdatePricingConfig,
  campaignConfig,
  onUpdateCampaignConfig,
  onUpdatePricingAndCampaignConfig,
  onSyncAuthoritativePricing,
  onUpdateCommConfig,
  canManagePricing,
  canManageSettings,
  canManageAds,
  broadcastCampaigns = [],
  users = [],
  subscribers = [],
  jobs = [],
  ads = [],
  commConfig,
  isBroadcastLoading = false,
  broadcastLoadError = null,
  broadcastMigrationError = null,
  onSendBroadcastCampaign,
  onCampaignUpdated,
  onRefreshBroadcastCampaigns
}) => {
  const [subTab, setSubTab] = useState<ChannelSubTab>(activeChannel === 'combined' ? 'rule-engine' : 'pricing');
  const [broadcastInitialTab, setBroadcastInitialTab] = useState<'compose' | 'history'>('compose');
  const [isTogglingFlag, setIsTogglingFlag] = useState(false);
  const [gatewayChannelChoice, setGatewayChannelChoice] = useState<SingleChannelKey>('whatsapp');
  const [simGatewayStatus, setSimGatewayStatus] = useState<any>(null);
  const [simPairingCode, setSimPairingCode] = useState('');
  const [simGatewayError, setSimGatewayError] = useState('');
  const [simGatewayBusy, setSimGatewayBusy] = useState(false);
  const [simQueueItems, setSimQueueItems] = useState<any[]>([]);
  const [simGatewayPaused, setSimGatewayPaused] = useState(false);
  const [simManualPhone, setSimManualPhone] = useState('');
  const [simManualMessage, setSimManualMessage] = useState('');
  const [simQueueNotice, setSimQueueNotice] = useState('');
  const [smsAllowedCallingCodes, setSmsAllowedCallingCodes] = useState('+92');
  const [smsCountryCounts, setSmsCountryCounts] = useState({ total: 0, allowed: 0, disallowed: 0, invalid: 0 });
  const [gatewaySection, setGatewaySection] = useState<'config' | 'sim' | 'logs'>('config');
  const [showAllGatewayKeys, setShowAllGatewayKeys] = useState(false);
  const [showSimApkDetails, setShowSimApkDetails] = useState(false);
  const [simQueueStatusFilter, setSimQueueStatusFilter] = useState('ALL');
  const [simQueueSearch, setSimQueueSearch] = useState('');
  const [simQueuePage, setSimQueuePage] = useState(1);
  const [simQueuePageSize, setSimQueuePageSize] = useState(10);
  const [detailSimQueueItem, setDetailSimQueueItem] = useState<any | null>(null);
  const simGatewayRequest = async (path: string, method = 'GET', body?: any) => {
    const token = localStorage.getItem('hybrid_auth_token') || '';
    return safeFetchJson<any>(getResolvedApiBase() + '/android-sim-gateway' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  };
  const refreshSimGateway = async () => {
    setSimGatewayBusy(true); setSimGatewayError('');
    try { const result = await simGatewayRequest('/status'); if (!result?.success) throw new Error(result?.message || 'Gateway status unavailable.'); setSimGatewayStatus(result); setSimGatewayPaused(result.paused === true); const q = await simGatewayRequest('/queue?limit=100'); if (q?.success) setSimQueueItems(Array.isArray(q.items) ? q.items : []); const country = await simGatewayRequest('/country-allowlist'); if (country?.success) { setSmsAllowedCallingCodes((country.allowlist?.allowedCallingCodes || ['+92']).join(', ')); setSmsCountryCounts(country.counts || { total: 0, allowed: 0, disallowed: 0, invalid: 0 }); } }
    catch (error: any) { setSimGatewayError(error?.message || 'Gateway request failed.'); }
    finally { setSimGatewayBusy(false); }
  };
  const saveSmsCountryAllowlist = async () => {
    setSimGatewayBusy(true); setSimGatewayError(''); setSimQueueNotice('');
    try {
      const allowedCallingCodes = smsAllowedCallingCodes.split(',').map(code => code.trim()).filter(Boolean);
      const result = await simGatewayRequest('/country-allowlist', 'POST', { allowedCallingCodes });
      if (!result?.success) throw new Error(result?.message || 'Could not save SMS country allowlist.');
      setSmsAllowedCallingCodes((result.allowlist?.allowedCallingCodes || []).join(', '));
      setSimQueueNotice('SMS country allowlist saved. New and queued SMS are checked before delivery.');
      await refreshSimGateway();
    } catch (error: any) { setSimGatewayError(error?.message || 'Could not save SMS country allowlist.'); }
    finally { setSimGatewayBusy(false); }
  };

  const createSimPairingCode = async () => {
    setSimGatewayBusy(true); setSimGatewayError(''); setSimPairingCode('');
    try { const result = await simGatewayRequest('/pairing', 'POST', { label: 'Hybrid Portal Android SIM' }); if (!result?.success) throw new Error(result?.message || 'Pairing code failed.'); setSimPairingCode(result.pairingCode); await refreshSimGateway(); }
    catch (error: any) { setSimGatewayError(error?.message || 'Pairing code request failed.'); }
    finally { setSimGatewayBusy(false); }
  };

  const setSimGatewayControl = async (paused: boolean) => {
    setSimGatewayBusy(true); setSimGatewayError(''); setSimQueueNotice('');
    try { const result = await simGatewayRequest('/control', 'POST', { paused }); if (!result?.success) throw new Error(result?.message || 'Gateway control update failed.'); setSimGatewayPaused(result.paused === true); await refreshSimGateway(); }
    catch (error: any) { setSimGatewayError(error?.message || 'Gateway control update failed.'); }
    finally { setSimGatewayBusy(false); }
  };
  const updateSimQueueItem = async (id: string, action: 'retry' | 'resend' | 'cancel') => {
    if (action === 'resend' && !window.confirm('This SMS was already sent. Resending may deliver a duplicate message. Continue?')) return;
    setSimGatewayBusy(true); setSimGatewayError(''); setSimQueueNotice('');
    try {
      const endpoint = action === 'cancel'
        ? '/queue/' + encodeURIComponent(id) + '/cancel'
        : '/queue/' + encodeURIComponent(id) + '/retry-manual';
      const payload = action === 'resend'
        ? { confirmPossibleDuplicate: true }
        : action === 'retry'
        ? { confirmPossibleDuplicate: false }
        : {};
      const result = await simGatewayRequest(endpoint, 'POST', payload);
      if (!result?.success) throw new Error(result?.message || 'Queue action failed.');
      setSimQueueNotice(result.message || 'Queue updated.');
      setDetailSimQueueItem(null);
      await refreshSimGateway();
    }
    catch (error: any) { setSimGatewayError(error?.message || 'Queue action failed.'); }
    finally { setSimGatewayBusy(false); }
  };
  const enqueueManualSimSms = async () => {
    setSimGatewayBusy(true); setSimGatewayError(''); setSimQueueNotice('');
    try { const result = await simGatewayRequest('/queue', 'POST', { to: simManualPhone, message: simManualMessage }); if (!result?.success) throw new Error(result?.message || 'Could not queue SMS.'); setSimQueueNotice('SMS added to queue.'); setSimManualPhone(''); setSimManualMessage(''); await refreshSimGateway(); }
    catch (error: any) { setSimGatewayError(error?.message || 'Could not queue SMS.'); }
    finally { setSimGatewayBusy(false); }
  };

  useEffect(() => {
    if (subTab !== 'gateway' || !canManageSettings) return;
    void refreshSimGateway();
    const timer = window.setInterval(() => { void refreshSimGateway(); }, 10000);
    return () => window.clearInterval(timer);
  }, [subTab, canManageSettings]);

  // Reset invalid sub-tab when switching channels
  useEffect(() => {
    if (activeChannel === 'combined') {
      if (subTab !== 'rule-engine' && subTab !== 'broadcast' && subTab !== 'gateway') {
        setSubTab('rule-engine');
      }
    } else {
      if (subTab === 'rule-engine' || (subTab === 'widget' && activeChannel !== 'whatsapp')) {
        setSubTab('pricing');
      }
    }
    setPricingError('');
    setPricingSuccess('');
    setSmsAdSaveError('');
    setSmsAdSaveSuccess('');
    setProviderSaveError(null);
    setProviderSaveSuccess(false);
    setProviderTestMessage(null);
    setProviderTestError(null);
  }, [activeChannel]);

  // --- Authoritative Pricing, Quotas, Reminders & Channel Packages State ---
  const [pricing, setPricing] = useState<any>(null);
  const [pricingLoading, setPricingLoading] = useState(true);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingError, setPricingError] = useState('');
  const [pricingSuccess, setPricingSuccess] = useState('');

  const loadAuthoritativePricing = async () => {
    setPricingLoading(true);
    setPricingError('');
    try {
      const res = await api.pricing.get();
      if (!res?.success || !res.pricing) {
        throw new Error(res?.message || 'Could not load channel rates & packages.');
      }
      setPricing(res.pricing);
    } catch (err: any) {
      setPricingError(err?.message || 'Failed to load channel pricing configuration.');
    } finally {
      setPricingLoading(false);
    }
  };

  useEffect(() => {
    loadAuthoritativePricing();
  }, []);

  const catalog = useMemo(
    () => (Array.isArray(pricing?.subscriptionFeatureCatalog) ? pricing.subscriptionFeatureCatalog : []),
    [pricing]
  );
  const allPackages = useMemo(
    () => (Array.isArray(pricing?.subscriptionPackages) ? pricing.subscriptionPackages : []),
    [pricing]
  );
  const singleChannelKey: SingleChannelKey = activeChannel === 'combined' ? 'whatsapp' : activeChannel;
  const featureId = CHANNEL_CATALOG_ID[singleChannelKey];
  const channelCatalogFeature = useMemo(
    () => catalog.find((item: any) => item.id === featureId) || null,
    [catalog, featureId]
  );
  const channelPackages = useMemo(
    () =>
      allPackages.filter((pkg: any) => Array.isArray(pkg?.featureIds) && pkg.featureIds.includes(featureId)),
    [allPackages, featureId]
  );
  const reminderSettings = useMemo(() => {
    const raw = pricing?.subscriptionReminderSettings || {};
    const baseDays = Number.isInteger(Number(raw.daysBefore)) ? Number(raw.daysBefore) : 3;
    return {
      enabled: raw.enabled === true,
      daysBefore: baseDays,
      inAppEnabled: raw.inAppEnabled !== undefined ? raw.inAppEnabled === true : raw.enabled !== false,
      inAppDaysBefore: Number.isInteger(Number(raw.inAppDaysBefore)) ? Number(raw.inAppDaysBefore) : baseDays,
      emailEnabled: raw.emailEnabled !== undefined ? raw.emailEnabled === true : raw.enabled === true,
      emailDaysBefore: Number.isInteger(Number(raw.emailDaysBefore)) ? Number(raw.emailDaysBefore) : baseDays,
      whatsappEnabled: raw.whatsappEnabled === true,
      whatsappDaysBefore: Number.isInteger(Number(raw.whatsappDaysBefore)) ? Number(raw.whatsappDaysBefore) : baseDays,
      smsEnabled: raw.smsEnabled === true,
      smsDaysBefore: Number.isInteger(Number(raw.smsDaysBefore)) ? Number(raw.smsDaysBefore) : baseDays,
      emailPercentRemaining: Array.isArray(raw.emailPercentRemaining) ? raw.emailPercentRemaining : [],
      whatsappPercentRemaining: Array.isArray(raw.whatsappPercentRemaining) ? raw.whatsappPercentRemaining : [],
      smsPercentRemaining: Array.isArray(raw.smsPercentRemaining) ? raw.smsPercentRemaining : []
    };
  }, [pricing]);

  const updateCatalogFeatureField = (field: string, value: any) => {
    setPricing((prev: any) => {
      if (!prev) return prev;
      const existingCatalog = Array.isArray(prev.subscriptionFeatureCatalog) ? [...prev.subscriptionFeatureCatalog] : [];
      const idx = existingCatalog.findIndex((item: any) => item.id === featureId);
      if (idx >= 0) {
        existingCatalog[idx] = { ...existingCatalog[idx], [field]: value };
      } else {
        existingCatalog.push({
          id: featureId,
          label: activeChannel === 'whatsapp' ? 'WhatsApp Alerts' : activeChannel === 'email' ? 'Email Alerts' : 'SMS Alerts',
          enabled: false,
          pricePkr: 300,
          durationDays: 30,
          unlimitedMessages: false,
          monthlyMessageQuota: 50,
          [field]: value
        });
      }
      return { ...prev, subscriptionFeatureCatalog: existingCatalog };
    });
  };

  const updatePackageById = (pkgId: string, updater: (pkg: any) => any) => {
    setPricing((prev: any) => {
      if (!prev) return prev;
      const list = Array.isArray(prev.subscriptionPackages) ? prev.subscriptionPackages : [];
      return {
        ...prev,
        subscriptionPackages: list.map((item: any) => (item.id === pkgId ? updater(item) : item))
      };
    });
  };

  const handleAddChannelPackage = () => {
    const channelLabel = activeChannel === 'whatsapp' ? 'WhatsApp' : activeChannel === 'email' ? 'Email' : 'SMS';
    const basePrice = Math.max(0, Number(channelCatalogFeature?.pricePkr ?? 300) || 0);
    const baseDuration = Math.max(1, Number(channelCatalogFeature?.durationDays ?? 30) || 30);
    const baseQuota = Math.max(1, Number(channelCatalogFeature?.monthlyMessageQuota ?? 50) || 50);
    const newPkg = {
      id: `pkg-${activeChannel}-${Date.now()}`,
      name: `${channelLabel} Alerts Plan`,
      badge: `${channelLabel} Pro`,
      description: `Automated ${channelLabel} job alerts with configurable monthly quota.`,
      enabled: true,
      popular: false,
      pricingMode: channelCatalogFeature?.enabled === true ? 'catalog' : 'fixed',
      configuredPricePkr: basePrice,
      pricePkr: basePrice,
      durationDays: baseDuration,
      bundleDiscountPercent: 0,
      featureIds: [featureId],
      featureOverrides: {
        [featureId]: {
          pricePkr: basePrice,
          durationDays: baseDuration,
          unlimitedMessages: Boolean(channelCatalogFeature?.unlimitedMessages),
          monthlyMessageQuota: baseQuota
        }
      },
      features: [
        channelCatalogFeature?.unlimitedMessages
          ? `Unlimited ${channelLabel} alerts`
          : `${baseQuota} ${channelLabel} alerts / month`,
        `${baseDuration}-day active validity`
      ]
    };

    setPricing((prev: any) => {
      if (!prev) return prev;
      const list = Array.isArray(prev.subscriptionPackages) ? prev.subscriptionPackages : [];
      return { ...prev, subscriptionPackages: [...list, newPkg] };
    });
  };

  const handleRemovePackage = (pkgId: string) => {
    setPricing((prev: any) => {
      if (!prev) return prev;
      const list = Array.isArray(prev.subscriptionPackages) ? prev.subscriptionPackages : [];
      return { ...prev, subscriptionPackages: list.filter((p: any) => p.id !== pkgId) };
    });
  };

  const handleSaveChannelRatesAndPackages = async () => {
    if (!pricing || !canManagePricing) return;
    setPricingError('');
    setPricingSuccess('');

    for (const feature of catalog) {
      if (
        !isWholeNumberInRange(feature.pricePkr ?? 0, 0, Number.MAX_SAFE_INTEGER) ||
        !isWholeNumberInRange(feature.durationDays ?? 30, 1, 3650)
      ) {
        setPricingError(`"${feature.label || feature.id}" requires a valid whole PKR rate and duration (1–3650 days).`);
        return;
      }
      if (
        feature.enabled === true &&
        ['email_alerts', 'whatsapp_alerts', 'sms_alerts'].includes(feature.id) &&
        feature.unlimitedMessages !== true &&
        !isWholeNumberInRange(feature.monthlyMessageQuota, 1, 1000000)
      ) {
        setPricingError(`"${feature.label || feature.id}" requires Unlimited or a monthly quota between 1 and 1,000,000.`);
        return;
      }
    }

    for (const pkg of allPackages) {
      if (!String(pkg.name || '').trim()) {
        setPricingError('Every package must have a valid name.');
        return;
      }
      if (!isWholeNumberInRange(pkg.durationDays, 1, 3650)) {
        setPricingError(`"${pkg.name}" duration must be between 1 and 3650 days.`);
        return;
      }
      const rawPrice = pkg.configuredPricePkr ?? pkg.pricePkr;
      if (!isWholeNumberInRange(rawPrice, 0, Number.MAX_SAFE_INTEGER)) {
        setPricingError(`"${pkg.name}" price must be a valid whole PKR amount.`);
        return;
      }
      if (pkg.bundleDiscountPercent !== undefined && !isFiniteNumberInRange(pkg.bundleDiscountPercent, 0, 100)) {
        setPricingError(`"${pkg.name}" discount must be between 0 and 100%.`);
        return;
      }
      const override = pkg.featureOverrides?.[featureId];
      if (override && override.unlimitedMessages === false && !isWholeNumberInRange(override.monthlyMessageQuota, 1, 1000000)) {
        setPricingError(`"${pkg.name}" message quota must be between 1 and 1,000,000.`);
        return;
      }
    }

    if (!isFiniteNumberInRange(pricing.subscriptionBundleDiscountPercent ?? 0, 0, 100)) {
      setPricingError('Global bundle discount must be between 0 and 100%.');
      return;
    }

    if (
      !isWholeNumberInRange(reminderSettings.daysBefore, 1, 30) ||
      !isWholeNumberInRange(reminderSettings.inAppDaysBefore, 1, 30) ||
      !isWholeNumberInRange(reminderSettings.emailDaysBefore, 1, 30) ||
      !isWholeNumberInRange(reminderSettings.whatsappDaysBefore, 1, 30) ||
      !isWholeNumberInRange(reminderSettings.smsDaysBefore, 1, 30)
    ) {
      setPricingError('All expiry reminder lead times must be between 1 and 30 days.');
      return;
    }

    const anyReminderActive =
      reminderSettings.inAppEnabled ||
      reminderSettings.emailEnabled ||
      reminderSettings.whatsappEnabled ||
      reminderSettings.smsEnabled;

    setPricingSaving(true);
    try {
      const payload = {
        subscriptionFeatureCatalog: catalog,
        subscriptionPackages: allPackages,
        subscriptionBundleDiscountPercent: Number(pricing.subscriptionBundleDiscountPercent ?? 0),
        subscriptionReminderSettings: {
          ...reminderSettings,
          enabled: anyReminderActive,
          daysBefore: Number(reminderSettings.inAppDaysBefore ?? reminderSettings.daysBefore ?? 3)
        }
      };
      const result = await api.pricing.update(payload);
      if (!result?.success) {
        throw new Error(result?.message || 'Failed to persist channel pricing & packages.');
      }
      const authoritative = result.pricing || { ...pricing, ...payload };
      setPricing((prev: any) => ({ ...prev, ...authoritative }));
      onSyncAuthoritativePricing?.(authoritative);
      setPricingSuccess('Rates, quotas, and packages saved to authoritative backend pricing.');
    } catch (err: any) {
      setPricingError(err?.message || 'Could not save channel pricing settings.');
    } finally {
      setPricingSaving(false);
    }
  };

  // --- SMS Direct Broadcast Ad Placement & Rate Config State ---
  const [smsPerContactRate, setSmsPerContactRate] = useState<number>(
    adPricingConfig?.smsPerContactRatePkr ?? DEFAULT_AD_PRICING_CONFIG.smsPerContactRatePkr
  );
  const [allowDirectSmsAds, setAllowDirectSmsAds] = useState<boolean>(
    campaignConfig?.formRules?.allowDirectSms !== false
  );
  const [smsPlacementDraft, setSmsPlacementDraft] = useState<CampaignPlacementOption>(() => {
    const existing = campaignConfig?.placementOptions?.find((p) => p.id === 'sms-broadcast');
    return existing ? { ...existing } : buildDefaultSmsPlacement();
  });
  const [smsAdSaving, setSmsAdSaving] = useState(false);
  const [smsAdSaveError, setSmsAdSaveError] = useState('');
  const [smsAdSaveSuccess, setSmsAdSaveSuccess] = useState('');


  useEffect(() => {
    setSmsPerContactRate(adPricingConfig?.smsPerContactRatePkr ?? DEFAULT_AD_PRICING_CONFIG.smsPerContactRatePkr);
  }, [adPricingConfig]);

  useEffect(() => {
    const currentCampaign = campaignConfig || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG;
    setAllowDirectSmsAds(currentCampaign.formRules?.allowDirectSms !== false);
    const existing = currentCampaign.placementOptions?.find((p) => p.id === 'sms-broadcast');
    setSmsPlacementDraft(existing ? { ...existing } : buildDefaultSmsPlacement());

  }, [campaignConfig]);

  const handleSaveSmsAdConfig = async () => {
    if (!canManageAds && !canManagePricing) return;
    if (!Number.isFinite(smsPerContactRate) || smsPerContactRate < 0.1 || smsPerContactRate > 1000) {
      setSmsAdSaveError('Per-contact SMS rate must be between 0.1 and 1000 PKR.');
      return;
    }
    if (!Number.isFinite(smsPlacementDraft.multiplier) || smsPlacementDraft.multiplier <= 0) {
      setSmsAdSaveError('SMS placement multiplier must be greater than 0.');
      return;
    }

    setSmsAdSaving(true);
    setSmsAdSaveError('');
    setSmsAdSaveSuccess('');

    try {
      const currentCampaign = campaignConfig || DEFAULT_CAMPAIGN_CUSTOMIZATION_CONFIG;
      const existingOptions = Array.isArray(currentCampaign.placementOptions)
        ? [...currentCampaign.placementOptions]
        : [...DEFAULT_PLACEMENT_OPTIONS];
      const idx = existingOptions.findIndex((p) => p.id === 'sms-broadcast');
      if (idx >= 0) {
        existingOptions[idx] = { ...smsPlacementDraft };
      } else {
        existingOptions.push({ ...smsPlacementDraft });
      }

      const nextCampaignConfig: CampaignCustomizationConfig = {
        ...currentCampaign,
        placementOptions: existingOptions,
        formRules: {
          ...currentCampaign.formRules,
          allowDirectSms: allowDirectSmsAds
        }
      };

      const currentPricing = adPricingConfig || DEFAULT_AD_PRICING_CONFIG;
      const nextPricingConfig: AdPricingConfig = {
        ...currentPricing,
        smsPerContactRatePkr: Number(smsPerContactRate),
        placementMultipliers: {
          ...currentPricing.placementMultipliers,
          'sms-broadcast': Number(smsPlacementDraft.multiplier)
        }
      };

      if (onUpdatePricingAndCampaignConfig) {
        const res = await onUpdatePricingAndCampaignConfig(nextPricingConfig, nextCampaignConfig);
        if (res && typeof res === 'object' && 'success' in res && (res as any).success === false) {
          throw new Error((res as any).message || 'Failed to save SMS placement and rate settings.');
        }
      } else {
        if (onUpdateCampaignConfig) {
          const res = await onUpdateCampaignConfig(nextCampaignConfig);
          if (res && typeof res === 'object' && 'success' in res && (res as any).success === false) {
            throw new Error((res as any).message || 'Failed to save SMS placement configuration.');
          }
        }
        if (onUpdatePricingConfig) {
          const res = await onUpdatePricingConfig(nextPricingConfig);
          if (res && typeof res === 'object' && 'success' in res && (res as any).success === false) {
            throw new Error((res as any).message || 'Failed to save SMS contact rate.');
          }
        }
      }
      setSmsAdSaveSuccess('Direct SMS Ad placement & per-contact rate saved.');
    } catch (err: any) {
      setSmsAdSaveError(err?.message || 'Error saving SMS Ad slot settings.');
    } finally {
      setSmsAdSaving(false);
    }
  };

  // --- Encrypted Provider Gateway, Test Connection & Delivery Logs State ---
  const [safeProviderConfig, setSafeProviderConfig] = useState<SafeCommunicationProviderConfig>({
    emailProvider: 'smtp',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpSenderEmail: '',
    whatsappProvider: 'meta-cloud',
    smsProvider: 'disabled',
    smsFromNumber: '',
    whatsappPhoneNumberId: '',
    whatsappBusinessAccountId: '',
    twilioAccountSid: '',
    twilioPhoneNumber: '',
    smtpPasswordConfigured: false,
    sendgridApiKeyConfigured: false,
    resendApiKeyConfigured: false,
    whatsappCloudApiTokenConfigured: false,
    twilioAuthTokenConfigured: false
  });
  const [emailProvider, setEmailProvider] = useState<EmailProviderType>('smtp');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState<number>(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpSenderEmail, setSmtpSenderEmail] = useState('');
  const [whatsappProvider, setWhatsappProvider] = useState<WhatsAppProviderType>('meta-cloud');
  const [qrGatewayStatus, setQrGatewayStatus] = useState<{
    status: 'disconnected' | 'connecting' | 'qr_pending' | 'connected' | 'error';
    qrDataUrl?: string | null;
    connectedNumber?: string | null;
    lastError?: string | null;
    qrUpdatedAt?: string | null;
    lastConnectedAt?: string | null;
  }>({ status: 'disconnected', qrDataUrl: null, connectedNumber: null, lastError: null, qrUpdatedAt: null, lastConnectedAt: null });
  const [qrGatewayBusy, setQrGatewayBusy] = useState(false);
  const [qrGatewayNotice, setQrGatewayNotice] = useState('');
  const [qrGatewayError, setQrGatewayError] = useState('');
  const [smsProvider, setSmsProvider] = useState<'disabled' | 'twilio'>('disabled');
  const [smsFromNumber, setSmsFromNumber] = useState('');
  const [whatsappPhoneNumberId, setWhatsappPhoneNumberId] = useState('');
  const [whatsappBusinessAccountId, setWhatsappBusinessAccountId] = useState('');
  const [twilioAccountSid, setTwilioAccountSid] = useState('');
  const [twilioPhoneNumber, setTwilioPhoneNumber] = useState('');

  const [smtpPasswordInput, setSmtpPasswordInput] = useState('');
  const [sendgridApiKeyInput, setSendgridApiKeyInput] = useState('');
  const [resendApiKeyInput, setResendApiKeyInput] = useState('');
  const [whatsappCloudApiTokenInput, setWhatsappCloudApiTokenInput] = useState('');
  const [twilioAuthTokenInput, setTwilioAuthTokenInput] = useState('');
  const [clearSecrets, setClearSecrets] = useState<
    Array<'smtpPassword' | 'sendgridApiKey' | 'resendApiKey' | 'whatsappCloudApiToken' | 'twilioAuthToken'>
  >([]);

  const [isLoadingProviders, setIsLoadingProviders] = useState(false);
  const [isProviderSaving, setIsProviderSaving] = useState(false);
  const [providerSaveSuccess, setProviderSaveSuccess] = useState(false);
  const [providerSaveError, setProviderSaveError] = useState<string | null>(null);
  const [testRecipient, setTestRecipient] = useState('');
  const [isProviderTesting, setIsProviderTesting] = useState(false);
  const [providerTestMessage, setProviderTestMessage] = useState<string | null>(null);
  const [providerTestError, setProviderTestError] = useState<string | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<any[]>([]);
  const [deliveryLogStatusFilter, setDeliveryLogStatusFilter] = useState('ALL');
  const [deliveryLogPage, setDeliveryLogPage] = useState(1);
  const [deliveryLogPageSize, setDeliveryLogPageSize] = useState(10);

  const loadProviderConfig = async () => {
    setIsLoadingProviders(true);
    setProviderSaveError(null);
    try {
      const [res, logsRes] = await Promise.all([
        api.communicationProviders.get(),
        api.communicationProviders.logs(50).catch(() => null)
      ]);
      if (logsRes?.success && Array.isArray(logsRes.logs)) {
        setDeliveryLogs(logsRes.logs);
      }
      if (res?.success && res.config) {
        const cfg = res.config;
        setSafeProviderConfig(cfg);
        setEmailProvider(cfg.emailProvider || 'smtp');
        setSmtpHost(cfg.smtpHost || '');
        setSmtpPort(cfg.smtpPort || 587);
        setSmtpUser(cfg.smtpUser || '');
        setSmtpSenderEmail(cfg.smtpSenderEmail || '');
        setWhatsappProvider(cfg.whatsappProvider || 'meta-cloud');
        setSmsProvider(cfg.smsProvider || 'disabled');
        setSmsFromNumber(cfg.smsFromNumber || '');
        setWhatsappPhoneNumberId(cfg.whatsappPhoneNumberId || '');
        setWhatsappBusinessAccountId(cfg.whatsappBusinessAccountId || '');
        setTwilioAccountSid(cfg.twilioAccountSid || '');
        setTwilioPhoneNumber(cfg.twilioPhoneNumber || '');
      }
    } catch (err: any) {
      setProviderSaveError(err?.message || 'Unable to load gateway configuration.');
    } finally {
      setIsLoadingProviders(false);
    }
  };

  useEffect(() => {
    if (canManageSettings) {
      loadProviderConfig();
    }
  }, [canManageSettings]);

  const refreshQrGatewayStatus = async (silent = false) => {
    if (!canManageSettings) return;
    if (!silent) setQrGatewayError('');
    try {
      const data = await api.communicationProviders.getWhatsAppQrStatus();
      if (data?.success) {
        setQrGatewayStatus({
          status: data.status || 'disconnected',
          qrDataUrl: data.qrDataUrl || null,
          connectedNumber: data.connectedNumber || null,
          lastError: data.lastError || null,
          qrUpdatedAt: data.qrUpdatedAt || null,
          lastConnectedAt: data.lastConnectedAt || null
        });
      } else if (!silent && data?.message) {
        setQrGatewayError(data.message);
      }
    } catch (error: any) {
      if (!silent) setQrGatewayError(error?.message || 'Unable to check WhatsApp QR gateway status.');
    }
  };

  const runQrGatewayAction = async (action: 'start' | 'disconnect', clearSession = false) => {
    if (!canManageSettings) return;
    setQrGatewayBusy(true);
    setQrGatewayNotice('');
    setQrGatewayError('');
    try {
      const data = action === 'start'
        ? await api.communicationProviders.startWhatsAppQr()
        : await api.communicationProviders.disconnectWhatsAppQr(clearSession);
      if (!data?.success) {
        throw new Error(data?.message || 'WhatsApp QR gateway action failed.');
      }
      setQrGatewayStatus({
        status: data.status || (action === 'start' ? 'connecting' : 'disconnected'),
        qrDataUrl: data.qrDataUrl || null,
        connectedNumber: data.connectedNumber || null,
        lastError: data.lastError || null,
        qrUpdatedAt: data.qrUpdatedAt || null,
        lastConnectedAt: data.lastConnectedAt || null
      });
      setQrGatewayNotice(
        action === 'start'
          ? (data.qrDataUrl
              ? 'QR code ready. Scan it with WhatsApp → Linked devices → Link a device.'
              : data.status === 'connected'
              ? 'WhatsApp QR gateway is already connected.'
              : 'Gateway starting. QR code will appear here in a few seconds.')
          : clearSession
          ? 'WhatsApp session logged out and saved pairing credentials cleared.'
          : 'WhatsApp QR gateway disconnected.'
      );
      if (action === 'start') {
        window.setTimeout(() => { void refreshQrGatewayStatus(true); }, 1800);
      }
    } catch (error: any) {
      setQrGatewayError(error?.message || 'Could not update WhatsApp QR gateway.');
      await refreshQrGatewayStatus(true);
    } finally {
      setQrGatewayBusy(false);
    }
  };

  const isQrPanelVisible = subTab === 'gateway' && canManageSettings && (activeChannel === 'combined' ? gatewayChannelChoice : singleChannelKey) === 'whatsapp' && whatsappProvider === 'qr-gateway';
  useEffect(() => {
    if (!isQrPanelVisible) return;
    void refreshQrGatewayStatus(true);
    const intervalMs = qrGatewayStatus.status === 'connecting' || qrGatewayStatus.status === 'qr_pending' ? 2500 : 6000;
    const timer = window.setInterval(() => { void refreshQrGatewayStatus(true); }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isQrPanelVisible, qrGatewayStatus.status]);

  const handleToggleClearSecret = (
    key: 'smtpPassword' | 'sendgridApiKey' | 'resendApiKey' | 'whatsappCloudApiToken' | 'twilioAuthToken'
  ) => {
    setClearSecrets((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const handleSaveProviders = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) return;
    setIsProviderSaving(true);
    setProviderSaveError(null);
    setProviderSaveSuccess(false);

    const payload: UpdateCommunicationProviderPayload = {
      emailProvider,
      smtpHost: smtpHost.trim(),
      smtpPort: Number(smtpPort) || 587,
      smtpUser: smtpUser.trim(),
      smtpSenderEmail: smtpSenderEmail.trim(),
      whatsappProvider,
      smsProvider,
      smsFromNumber: smsFromNumber.trim(),
      whatsappPhoneNumberId: whatsappPhoneNumberId.trim(),
      whatsappBusinessAccountId: whatsappBusinessAccountId.trim(),
      twilioAccountSid: twilioAccountSid.trim(),
      twilioPhoneNumber: twilioPhoneNumber.trim(),
      smtpPassword: smtpPasswordInput.trim() || undefined,
      sendgridApiKey: sendgridApiKeyInput.trim() || undefined,
      resendApiKey: resendApiKeyInput.trim() || undefined,
      whatsappCloudApiToken: whatsappCloudApiTokenInput.trim() || undefined,
      twilioAuthToken: twilioAuthTokenInput.trim() || undefined,
      clearSecrets: clearSecrets.length > 0 ? clearSecrets : undefined
    };

    try {
      const res = await api.communicationProviders.update(payload);
      if (res?.success && res.config) {
        setSafeProviderConfig(res.config);
        setSmtpPasswordInput('');
        setSendgridApiKeyInput('');
        setResendApiKeyInput('');
        setWhatsappCloudApiTokenInput('');
        setTwilioAuthTokenInput('');
        setClearSecrets([]);
        setProviderSaveSuccess(true);
        setTimeout(() => setProviderSaveSuccess(false), 4500);
        onUpdateCommConfig?.({
          smtpHost: res.config.smtpHost,
          smtpPort: res.config.smtpPort,
          smtpUser: res.config.smtpUser,
          smtpSenderEmail: res.config.smtpSenderEmail,
          whatsappPhoneNumberId: res.config.whatsappPhoneNumberId,
          smsProvider: res.config.smsProvider,
          smsFromNumber: res.config.smsFromNumber,
          twilioAccountSid: res.config.twilioAccountSid,
          twilioPhoneNumber: res.config.twilioPhoneNumber
        });
      } else {
        setProviderSaveError(res?.message || 'Failed to persist gateway configuration.');
      }
    } catch (err: any) {
      setProviderSaveError(err?.message || 'Error updating communication gateway settings.');
    } finally {
      setIsProviderSaving(false);
    }
  };

  const currentGatewayChannel: SingleChannelKey = activeChannel === 'combined' ? gatewayChannelChoice : singleChannelKey;

  const handleTestChannelConnection = async () => {
    if (!testRecipient.trim()) {
      setProviderTestError(currentGatewayChannel === 'email' ? 'Enter a test email address first.' : 'Enter an international phone number first.');
      return;
    }
    setIsProviderTesting(true);
    setProviderTestError(null);
    setProviderTestMessage(null);
    try {
      const result = await api.communicationProviders.test({
        channel: currentGatewayChannel,
        recipient: testRecipient.trim()
      });
      if (result?.success) {
        setProviderTestMessage(result.message || 'Test message accepted by gateway.');
        const logsRes = await api.communicationProviders.logs(50).catch(() => null);
        if (logsRes?.success && Array.isArray(logsRes.logs)) {
          setDeliveryLogs(logsRes.logs);
        }
      } else {
        setProviderTestError(result?.message || 'Gateway rejected the test message.');
      }
    } catch (err: any) {
      setProviderTestError(err?.message || 'Provider test request failed.');
    } finally {
      setIsProviderTesting(false);
    }
  };

  // --- Channel Metadata & Master Flag ---
  const flagKey = CHANNEL_FLAG_KEY[singleChannelKey];
  const isChannelEnabled = featureFlags?.[flagKey] === true;

  const channelMeta = useMemo(() => {
    if (activeChannel === 'combined') {
      return {
        title: 'All Channels Combined Broadcast',
        subtitle: 'Send one Job or Ad broadcast simultaneously via Email, WhatsApp & SMS.',
        icon: Megaphone,
        accentClass: 'text-amber-400',
        activePill: 'bg-amber-500 text-slate-950 border-amber-400',
        testPlaceholder: 'alerts-test@yourdomain.com'
      };
    }
    if (activeChannel === 'whatsapp') {
      return {
        title: 'WhatsApp Control Hub',
        subtitle: 'Rates, quotas, packages, chat widget & WhatsApp Cloud/Twilio gateway.',
        icon: MessageCircle,
        accentClass: 'text-emerald-400',
        activePill: 'bg-emerald-500 text-slate-950 border-emerald-400',
        testPlaceholder: '+923001234567'
      };
    }
    if (activeChannel === 'email') {
      return {
        title: 'Email Control Hub',
        subtitle: 'Rates, quotas, expiry reminders, packages & SMTP/SendGrid/Resend API.',
        icon: Mail,
        accentClass: 'text-sky-400',
        activePill: 'bg-sky-400 text-slate-950 border-sky-300',
        testPlaceholder: 'alerts-test@yourdomain.com'
      };
    }
    return {
      title: 'SMS Control Hub',
      subtitle: 'SMS quotas, packages, Direct SMS Ad slots & Twilio SMS API.',
      icon: Smartphone,
      accentClass: 'text-indigo-400',
      activePill: 'bg-indigo-400 text-slate-950 border-indigo-300',
      testPlaceholder: '+923001234567'
    };
  }, [activeChannel]);

  const ChannelIcon = channelMeta.icon;
  const filteredChannelLogs = useMemo(
    () => deliveryLogs.filter((row: any) =>
      String(row?.channel || '').toLowerCase() === currentGatewayChannel &&
      (deliveryLogStatusFilter === 'ALL' || String(row?.status || '').toUpperCase() === deliveryLogStatusFilter)
    ),
    [deliveryLogs, currentGatewayChannel, deliveryLogStatusFilter]
  );
  const deliveryLogTotalPages = Math.max(1, Math.ceil(filteredChannelLogs.length / deliveryLogPageSize));
  const paginatedChannelLogs = filteredChannelLogs.slice((deliveryLogPage - 1) * deliveryLogPageSize, deliveryLogPage * deliveryLogPageSize);

  const handleToggleChannelMasterSwitch = async (targetFlag: keyof AdminFeatureFlags = flagKey) => {
    if (!canManageSettings || isTogglingFlag) return;
    setIsTogglingFlag(true);
    try {
      await onToggleFeatureFlag(targetFlag);
    } finally {
      setIsTogglingFlag(false);
    }
  };

  const subTabs: Array<{ id: ChannelSubTab; label: string }> = activeChannel === 'combined'
    ? [
        { id: 'rule-engine', label: '⚡ Master Expiry & Usage Rule Engine' },
        { id: 'broadcast', label: '📣 Broadcast & Multi-Channel Center' },
        { id: 'gateway', label: '🔌 Channel Gateways & Delivery Logs' },
        { id: 'phone-otp', label: '🔐 Registration Phone OTP' },
        { id: 'sms-history', label: '📜 Android SMS History' }
      ]
    : [
        {
          id: 'pricing',
          label: activeChannel === 'sms' ? 'Rates & SMS Ad Slot' : 'Rates & Packages'
        },
        { id: 'broadcast', label: 'Broadcast Center' },
        ...(activeChannel === 'whatsapp' ? [{ id: 'widget' as const, label: 'Chat Widget' }] : []),
        { id: 'gateway', label: 'Gateway & Logs' },
        ...(activeChannel === 'sms' ? [{ id: 'phone-otp' as const, label: 'Registration Phone OTP' }, { id: 'sms-history' as const, label: 'Android SMS History' }] : [])
      ];

  const openEmbeddedBroadcast = (tab: 'compose' | 'history') => {
    setBroadcastInitialTab(tab);
    setSubTab('broadcast');
  };

  const channelLabelCaps = singleChannelKey === 'whatsapp' ? 'WhatsApp' : singleChannelKey === 'email' ? 'Email' : 'SMS';
  const channelReminderKey = singleChannelKey === 'whatsapp' ? 'whatsappEnabled' : singleChannelKey === 'email' ? 'emailEnabled' : 'smsEnabled';
  const channelReminderDaysKey = singleChannelKey === 'whatsapp' ? 'whatsappDaysBefore' : singleChannelKey === 'email' ? 'emailDaysBefore' : 'smsDaysBefore';
  const channelReminderPercentKey = singleChannelKey === 'whatsapp' ? 'whatsappPercentRemaining' : singleChannelKey === 'email' ? 'emailPercentRemaining' : 'smsPercentRemaining';

  return (
    <section className="space-y-3 text-white">
      {/* Compact Channel Command Header + Inline Broadcast Shortcuts */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <ChannelIcon className={`w-4 h-4 shrink-0 ${channelMeta.accentClass}`} />
              <h3 className="text-xs sm:text-sm font-black text-white truncate">{channelMeta.title}</h3>
              {activeChannel !== 'combined' && (
                <span
                  className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                    isChannelEnabled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  {isChannelEnabled ? 'Active' : 'Off'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">{channelMeta.subtitle}</p>
          </div>

          {activeChannel === 'combined' ? (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {canManageSettings && (['email', 'whatsapp', 'sms'] as const).map((ch) => {
                const k = CHANNEL_FLAG_KEY[ch];
                const on = featureFlags?.[k] === true;
                const lbl = ch === 'email' ? 'Email' : ch === 'whatsapp' ? 'WA' : 'SMS';
                return (
                  <button
                    key={ch}
                    type="button"
                    disabled={isTogglingFlag}
                    onClick={() => handleToggleChannelMasterSwitch(k)}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      on
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-950 text-slate-400 border-slate-700'
                    }`}
                  >
                    {lbl}: {on ? 'ON' : 'OFF'}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => openEmbeddedBroadcast('compose')}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Megaphone className="w-3 h-3" />
                <span>Compose</span>
              </button>
              <button
                type="button"
                onClick={() => openEmbeddedBroadcast('history')}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700 text-[10px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-3 h-3 text-slate-400" />
                <span>History</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {canManageSettings && (
                <button
                  type="button"
                  onClick={() => handleToggleChannelMasterSwitch(flagKey)}
                  disabled={isTogglingFlag}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border whitespace-nowrap ${
                    isChannelEnabled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                      : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                  } disabled:opacity-50`}
                >
                  {isTogglingFlag ? '...' : isChannelEnabled ? 'Master: ON' : 'Master: OFF'}
                </button>
              )}

              <button
                type="button"
                onClick={() => openEmbeddedBroadcast('compose')}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Megaphone className="w-3 h-3" />
                <span>Compose</span>
              </button>

              <button
                type="button"
                onClick={() => openEmbeddedBroadcast('history')}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-3 h-3 text-slate-400" />
                <span>History</span>
              </button>
            </div>
          )}
        </div>

        {/* Segmented Sub-Tab Strip (Mobile + Desktop Compact) */}
        {subTabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 pt-2 border-t border-slate-800 scrollbar-none">
            {subTabs.map((t) => {
              const isActive = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-all ${
                    isActive
                      ? channelMeta.activePill
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* SUB-TAB: MASTER EXPIRY & USAGE RULE ENGINE */}
      {subTab === 'rule-engine' && activeChannel === 'combined' && (
        <AdminMasterRuleEngine
          pricing={pricing}
          onUpdatePricing={(updated) => {
            setPricing(updated);
            onSyncAuthoritativePricing?.(updated);
          }}
          canManagePricing={canManagePricing}
          canManageSettings={canManageSettings}
          featureFlags={featureFlags}
          commConfig={commConfig}
          users={users}
          subscribers={subscribers}
          ads={ads}
          jobs={jobs}
          onSwitchToBroadcast={() => setSubTab('broadcast')}
          onSwitchToGateways={() => setSubTab('gateway')}
        />
      )}

      {/* SUB-TAB 1: CHANNEL RATES, QUOTAS, SMS AD SLOT & PACKAGES */}
      {subTab === 'pricing' && activeChannel !== 'combined' && (
        <div className="space-y-4">
          {pricingLoading ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-xs text-slate-400 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
              <span>Loading authoritative {activeChannel.toUpperCase()} rates &amp; packages...</span>
            </div>
          ) : !pricing ? (
            <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-4 text-xs text-rose-200 flex items-center justify-between gap-3">
              <span>{pricingError || 'Channel pricing configuration unavailable.'}</span>
              <button
                type="button"
                onClick={loadAuthoritativePricing}
                className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-bold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* Alert Catalog Rate, Monthly Quota & Email Reminder Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-white">
                      {activeChannel === 'whatsapp'
                        ? 'WhatsApp Job Alerts Pricing & Quota'
                        : activeChannel === 'email'
                        ? 'Email Job Alerts Pricing, Quota & Expiry Reminders'
                        : 'SMS Job Alerts Pricing & Quota'}
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Authoritative rate card synced directly with Master Subscription Studio and subscriber checkouts.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={loadAuthoritativePricing}
                      disabled={pricingSaving}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Reload</span>
                    </button>
                    {canManagePricing && (
                      <button
                        type="button"
                        onClick={handleSaveChannelRatesAndPackages}
                        disabled={pricingSaving}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{pricingSaving ? 'Saving...' : 'Save Rates & Packages'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {pricingError && (
                  <div role="alert" className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{pricingError}</span>
                  </div>
                )}
                {pricingSuccess && (
                  <div role="status" className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{pricingSuccess}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-white">Catalog Feature Status</div>
                      <div className="text-[10px] text-slate-400">Available in subscription builder</div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={`Enable ${activeChannel} catalog feature`}
                      checked={channelCatalogFeature?.enabled === true}
                      disabled={!canManagePricing}
                      onChange={(e) => updateCatalogFeatureField('enabled', e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Base Catalog Price (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={!canManagePricing}
                      value={channelCatalogFeature?.pricePkr ?? 0}
                      onChange={(e) => updateCatalogFeatureField('pricePkr', Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                    />
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Validity Duration (Days)</label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      disabled={!canManagePricing}
                      value={channelCatalogFeature?.durationDays ?? 30}
                      onChange={(e) => updateCatalogFeatureField('durationDays', Math.max(1, Number(e.target.value) || 30))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                    />
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold text-slate-400">Monthly Message Quota</label>
                      <label className="flex items-center gap-1 text-[10px] text-emerald-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManagePricing}
                          checked={channelCatalogFeature?.unlimitedMessages === true}
                          onChange={(e) => updateCatalogFeatureField('unlimitedMessages', e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Unlimited</span>
                      </label>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      disabled={!canManagePricing || channelCatalogFeature?.unlimitedMessages === true}
                      value={channelCatalogFeature?.monthlyMessageQuota ?? 50}
                      onChange={(e) =>
                        updateCatalogFeatureField('monthlyMessageQuota', Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs disabled:opacity-40"
                    />
                  </div>
                </div>

                {/* Feature Label, Bundle Discount & Dual Pre-Expiry Reminders (In-App Notification + Channel Delivery) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Display Feature Label</label>
                    <input
                      type="text"
                      disabled={!canManagePricing}
                      value={channelCatalogFeature?.label || ''}
                      onChange={(e) => updateCatalogFeatureField('label', e.target.value)}
                      placeholder={`${activeChannel.toUpperCase()} Alerts`}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-semibold text-xs"
                    />
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Bundle Discount (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      disabled={!canManagePricing}
                      value={pricing.subscriptionBundleDiscountPercent ?? 0}
                      onChange={(e) =>
                        setPricing((prev: any) => ({
                          ...prev,
                          subscriptionBundleDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0))
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                    />
                  </div>

                  {/* In-App Notification Before Expiry (Shared across WhatsApp / Email / SMS) */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="text-[11px] font-bold text-white truncate">Expiry Notification</span>
                      </div>
                      <div className="text-[10px] text-slate-400">In-App alert before expiry</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="checkbox"
                        aria-label={`Enable In-App expiry notification on ${activeChannel}`}
                        disabled={!canManagePricing}
                        checked={reminderSettings.inAppEnabled}
                        onChange={(e) =>
                          setPricing((prev: any) => ({
                            ...prev,
                            subscriptionReminderSettings: {
                              ...reminderSettings,
                              inAppEnabled: e.target.checked
                            }
                          }))
                        }
                        className="w-4 h-4 accent-amber-400 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={1}
                        max={30}
                        disabled={!canManagePricing || !reminderSettings.inAppEnabled}
                        value={reminderSettings.inAppDaysBefore}
                        onChange={(e) =>
                          setPricing((prev: any) => ({
                            ...prev,
                            subscriptionReminderSettings: {
                              ...reminderSettings,
                              inAppDaysBefore: Math.min(30, Math.max(1, Number(e.target.value) || 1))
                            }
                          }))
                        }
                        aria-label="In-App notification days before expiry"
                        className="w-12 px-1.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-center font-mono tabular-nums font-bold text-xs text-white disabled:opacity-40"
                      />
                      <span className="text-[10px] text-slate-400">d</span>
                    </div>
                  </div>

                  {/* Channel-Specific Expiry Reminder Message (Email / WhatsApp / SMS) */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <ChannelIcon className={`w-3.5 h-3.5 shrink-0 ${channelMeta.accentClass}`} />
                        <span className="text-[11px] font-bold text-white truncate">Expiry Reminder {channelLabelCaps}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">Auto-send via {channelLabelCaps}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="checkbox"
                        aria-label={`Enable ${channelLabelCaps} expiry reminder`}
                        disabled={!canManagePricing}
                        checked={Boolean((reminderSettings as any)[channelReminderKey])}
                        onChange={(e) =>
                          setPricing((prev: any) => ({
                            ...prev,
                            subscriptionReminderSettings: {
                              ...reminderSettings,
                              [channelReminderKey]: e.target.checked
                            }
                          }))
                        }
                        className="w-4 h-4 accent-emerald-400 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={1}
                        max={30}
                        disabled={!canManagePricing || !(reminderSettings as any)[channelReminderKey]}
                        value={(reminderSettings as any)[channelReminderDaysKey] ?? 3}
                        onChange={(e) =>
                          setPricing((prev: any) => ({
                            ...prev,
                            subscriptionReminderSettings: {
                              ...reminderSettings,
                              [channelReminderDaysKey]: Math.min(30, Math.max(1, Number(e.target.value) || 1))
                            }
                          }))
                        }
                        aria-label={`${channelLabelCaps} reminder days before expiry`}
                        className="w-12 px-1.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-center font-mono tabular-nums font-bold text-xs text-white disabled:opacity-40"
                      />
                      <span className="text-[10px] text-slate-400">d</span>
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-2">
                    <div className="text-[10px] font-bold text-slate-300">Additional reminders when subscription time remaining reaches:</div>
                    <div className="flex flex-wrap gap-3">
                      {[30, 20].map(percent => {
                        const selected = Array.isArray((reminderSettings as any)[channelReminderPercentKey]) && (reminderSettings as any)[channelReminderPercentKey].includes(percent);
                        return (
                          <label key={percent} className="flex items-center gap-1.5 text-[10px] text-slate-300">
                            <input
                              type="checkbox"
                              disabled={!canManagePricing || !(reminderSettings as any)[channelReminderKey]}
                              checked={selected}
                              onChange={(e) => setPricing((prev: any) => ({
                                ...prev,
                                subscriptionReminderSettings: {
                                  ...reminderSettings,
                                  [channelReminderPercentKey]: e.target.checked
                                    ? [...((reminderSettings as any)[channelReminderPercentKey] || []), percent]
                                    : ((reminderSettings as any)[channelReminderPercentKey] || []).filter((value: number) => value !== percent)
                                }
                              }))}
                              className="accent-emerald-400"
                            />
                            {percent}% remaining
                          </label>
                        );
                      })}
                    </div>
                    <p className="text-[9px] text-slate-500">Requires a recorded subscription activation date. Each selected stage sends once per expiry cycle.</p>
                  </div>
                </div>
              </div>

              {/* SMS-ONLY: Direct SMS Broadcast Ad Placement Slot & Per-Contact Pricing */}
              {activeChannel === 'sms' && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-white">
                        Direct SMS Ad Campaign Slot &amp; Per-Contact Rate
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Configure advertiser pricing, visibility, and slot limits for the &quot;Direct SMS Broadcast&quot; ad placement.
                      </p>
                    </div>
                    {(canManageAds || canManagePricing) && (
                      <button
                        type="button"
                        onClick={handleSaveSmsAdConfig}
                        disabled={smsAdSaving}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-slate-950 text-[11px] font-black cursor-pointer flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{smsAdSaving ? 'Saving...' : 'Save SMS Ad Slot'}</span>
                      </button>
                    )}
                  </div>

                  {smsAdSaveError && (
                    <div role="alert" className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-200 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{smsAdSaveError}</span>
                    </div>
                  )}
                  {smsAdSaveSuccess && (
                    <div role="status" className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{smsAdSaveSuccess}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold text-white">Enable SMS Ad Slot</div>
                        <div className="text-[10px] text-slate-400">Show sms-broadcast placement</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={smsPlacementDraft.isEnabled !== false}
                        onChange={(e) => setSmsPlacementDraft((prev) => ({ ...prev, isEnabled: e.target.checked }))}
                        className="w-4 h-4 accent-indigo-400 cursor-pointer"
                      />
                    </div>

                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold text-white">Allow Advertiser SMS Campaigns</div>
                        <div className="text-[10px] text-slate-400">Form rule: allowDirectSms</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={allowDirectSmsAds}
                        onChange={(e) => setAllowDirectSmsAds(e.target.checked)}
                        className="w-4 h-4 accent-indigo-400 cursor-pointer"
                      />
                    </div>

                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Per-Contact Rate (PKR)</label>
                      <input
                        type="number"
                        min={0.1}
                        step={0.1}
                        value={smsPerContactRate}
                        onChange={(e) => setSmsPerContactRate(Math.max(0.1, Number(e.target.value) || 0.1))}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                      />
                    </div>

                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Slot Multiplier (x)</label>
                      <input
                        type="number"
                        min={0.1}
                        step={0.05}
                        value={smsPlacementDraft.multiplier ?? 1.1}
                        onChange={(e) =>
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            multiplier: Math.max(0.1, Number(e.target.value) || 1.0)
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Hourly Fixed (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Multiplier"
                        value={smsPlacementDraft.timeframeFixedRatesPkr?.hourly ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            timeframeFixedRatesPkr: { ...prev.timeframeFixedRatesPkr, hourly: val }
                          }));
                        }}
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Daily Fixed (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Multiplier"
                        value={smsPlacementDraft.timeframeFixedRatesPkr?.daily ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            timeframeFixedRatesPkr: { ...prev.timeframeFixedRatesPkr, daily: val }
                          }));
                        }}
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Weekly Fixed (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Multiplier"
                        value={smsPlacementDraft.timeframeFixedRatesPkr?.weekly ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            timeframeFixedRatesPkr: { ...prev.timeframeFixedRatesPkr, weekly: val }
                          }));
                        }}
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Monthly Fixed (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Multiplier"
                        value={smsPlacementDraft.timeframeFixedRatesPkr?.monthly ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            timeframeFixedRatesPkr: { ...prev.timeframeFixedRatesPkr, monthly: val }
                          }));
                        }}
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <label className="block text-[10px] font-bold text-slate-400 mb-1">Max Concurrent</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={smsPlacementDraft.maxConcurrentSlots ?? 3}
                        onChange={(e) =>
                          setSmsPlacementDraft((prev) => ({
                            ...prev,
                            maxConcurrentSlots: Math.max(1, Number(e.target.value) || 1)
                          }))
                        }
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-300">Free Slot Override</span>
                      <input
                        type="checkbox"
                        checked={smsPlacementDraft.isFreeOverride === true}
                        onChange={(e) => setSmsPlacementDraft((prev) => ({ ...prev, isFreeOverride: e.target.checked }))}
                        className="w-4 h-4 accent-emerald-400 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Keep channel/SMS save feedback visible; text-limit editing is centralized in Ads & Campaigns. */}
              {(smsAdSaveSuccess || smsAdSaveError) && (
                <div role={smsAdSaveError ? 'alert' : 'status'} className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${smsAdSaveError ? 'bg-rose-500/10 border border-rose-500/30 text-rose-200' : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200'}`}>
                  {smsAdSaveError ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  <span>{smsAdSaveError || smsAdSaveSuccess}</span>
                </div>
              )}

              {/* Channel Subscription Packages Manager */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Package className={`w-4 h-4 ${channelMeta.accentClass}`} />
                      <h4 className="text-xs sm:text-sm font-black text-white">
                        {activeChannel === 'whatsapp'
                          ? 'WhatsApp Packages'
                          : activeChannel === 'email'
                          ? 'Email Packages'
                          : 'SMS Packages'}{' '}
                        ({channelPackages.length})
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Manage standalone or bundled subscription plans containing {activeChannel.toUpperCase()} alerts. Changes sync with Master Subscription Studio.
                    </p>
                  </div>
                  {canManagePricing && (
                    <button
                      type="button"
                      onClick={handleAddChannelPackage}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        Create {activeChannel === 'whatsapp' ? 'WhatsApp' : activeChannel === 'email' ? 'Email' : 'SMS'} Package
                      </span>
                    </button>
                  )}
                </div>

                {channelPackages.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 text-center">
                    No packages currently include{' '}
                    <span className="font-mono text-slate-200">{featureId}</span>. Click &quot;Create Package&quot; above to add one.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {channelPackages.map((pkg: any) => {
                      const override = pkg.featureOverrides?.[featureId] || {};
                      const isStandalone = Array.isArray(pkg.featureIds) && pkg.featureIds.length === 1;
                      const effectiveUnlimited =
                        typeof override.unlimitedMessages === 'boolean'
                          ? override.unlimitedMessages
                          : Boolean(channelCatalogFeature?.unlimitedMessages);
                      const effectiveQuota =
                        override.monthlyMessageQuota ?? channelCatalogFeature?.monthlyMessageQuota ?? 50;

                      return (
                        <div key={pkg.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                                  {isStandalone ? 'Standalone' : `Bundle (${pkg.featureIds.length} features)`}
                                </span>
                                {pkg.popular && (
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                                    Popular
                                  </span>
                                )}
                              </div>
                              <input
                                type="text"
                                disabled={!canManagePricing}
                                value={pkg.name || ''}
                                onChange={(e) => updatePackageById(pkg.id, (cur) => ({ ...cur, name: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-bold text-xs"
                              />
                            </div>
                            {canManagePricing && (
                              <button
                                type="button"
                                onClick={() => handleRemovePackage(pkg.id)}
                                title="Delete package"
                                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Price (PKR)</label>
                              <input
                                type="number"
                                min={0}
                                disabled={!canManagePricing}
                                value={
                                  pkg.pricingMode === 'catalog' && pkg.displayPricePkr !== undefined
                                    ? pkg.displayPricePkr
                                    : (pkg.configuredPricePkr ?? pkg.pricePkr ?? 0)
                                }
                                onChange={(e) => {
                                  const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  updatePackageById(pkg.id, (cur) => ({
                                    ...cur,
                                    pricingMode: 'fixed',
                                    configuredPricePkr: val,
                                    pricePkr: val,
                                    displayPricePkr: val
                                  }));
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                              />
                              <p className="mt-1 text-[9px] leading-snug text-slate-500">
                                {pkg.pricingMode === 'catalog'
                                  ? 'Manual price edit switches this package to Fixed pricing.'
                                  : 'Fixed price: this package will not auto-follow catalog rate changes.'}
                              </p>
                            </div>

                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Days</label>
                              <input
                                type="number"
                                min={1}
                                max={3650}
                                disabled={!canManagePricing}
                                value={pkg.durationDays ?? 30}
                                onChange={(e) => {
                                  const nextDays = Math.max(1, Math.min(3650, Math.round(Number(e.target.value) || 30)));
                                  updatePackageById(pkg.id, (cur) => ({
                                    ...cur,
                                    durationDays: nextDays,
                                    ...(cur.featureOverrides?.[featureId]
                                      ? {
                                          featureOverrides: {
                                            ...cur.featureOverrides,
                                            [featureId]: {
                                              ...cur.featureOverrides[featureId],
                                              durationDays: nextDays
                                            }
                                          }
                                        }
                                      : {})
                                  }));
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Discount %</label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                disabled={!canManagePricing}
                                value={pkg.bundleDiscountPercent ?? 0}
                                onChange={(e) =>
                                  updatePackageById(pkg.id, (cur) => ({
                                    ...cur,
                                    bundleDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0))
                                  }))
                                }
                                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-0.5">
                                <label className="text-[10px] text-slate-400">Msg Quota</label>
                                <label className="flex items-center gap-0.5 text-[9px] text-emerald-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!canManagePricing}
                                    checked={effectiveUnlimited}
                                    onChange={(e) =>
                                      updatePackageById(pkg.id, (cur) => ({
                                        ...cur,
                                        featureOverrides: {
                                          ...(cur.featureOverrides || {}),
                                          [featureId]: {
                                            ...(cur.featureOverrides?.[featureId] || {}),
                                            unlimitedMessages: e.target.checked
                                          }
                                        }
                                      }))
                                    }
                                    className="accent-emerald-500"
                                  />
                                  <span>Unl</span>
                                </label>
                              </div>
                              <input
                                type="number"
                                min={1}
                                max={1000000}
                                disabled={!canManagePricing || effectiveUnlimited}
                                value={effectiveQuota}
                                onChange={(e) =>
                                  updatePackageById(pkg.id, (cur) => ({
                                    ...cur,
                                    featureOverrides: {
                                      ...(cur.featureOverrides || {}),
                                      [featureId]: {
                                        ...(cur.featureOverrides?.[featureId] || {}),
                                        unlimitedMessages: false,
                                        monthlyMessageQuota: Math.max(1, Number(e.target.value) || 1)
                                      }
                                    }
                                  }))
                                }
                                className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono tabular-nums font-bold text-xs disabled:opacity-40"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                            <div className="flex items-center gap-3">
                              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!canManagePricing}
                                  checked={pkg.enabled !== false}
                                  onChange={(e) => updatePackageById(pkg.id, (cur) => ({ ...cur, enabled: e.target.checked }))}
                                  className="accent-emerald-500"
                                />
                                <span>Enabled</span>
                              </label>
                              <label className="flex items-center gap-1.5 text-amber-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!canManagePricing}
                                  checked={pkg.popular === true}
                                  onChange={(e) => updatePackageById(pkg.id, (cur) => ({ ...cur, popular: e.target.checked }))}
                                  className="accent-amber-400"
                                />
                                <span>Popular</span>
                              </label>
                            </div>

                            <select
                              disabled={!canManagePricing}
                              value={pkg.pricingMode || 'fixed'}
                              onChange={(e) =>
                                updatePackageById(pkg.id, (cur) => ({ ...cur, pricingMode: e.target.value }))
                              }
                              className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-200"
                            >
                              <option value="fixed">Fixed Price Mode</option>
                              <option value="catalog">Catalog Auto-Sum Mode</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {filteredChannelLogs.length > 0 && <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2 text-[10px] text-slate-400">
                  <span>Page {deliveryLogPage} / {deliveryLogTotalPages}</span>
                  <div className="flex gap-2"><button type="button" disabled={deliveryLogPage <= 1} onClick={() => setDeliveryLogPage(p => Math.max(1, p - 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40">Previous</button><button type="button" disabled={deliveryLogPage >= deliveryLogTotalPages} onClick={() => setDeliveryLogPage(p => Math.min(deliveryLogTotalPages, p + 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40">Next</button></div>
                </div>}
              </div>
            </>
          )}
        </div>
      )}

      {/* SUB-TAB 2: EMBEDDED BROADCAST COMPOSER, TEMPLATES & HISTORY (NO REDIRECT) */}
      {subTab === 'broadcast' && (
        <AdminBroadcastCenter
          embedded
          hideProvidersTab
          lockedChannel={activeChannel === 'combined' ? undefined : channelLabelCaps}
          initialTab={broadcastInitialTab}
          campaigns={broadcastCampaigns}
          users={users}
          subscribers={subscribers}
          jobs={jobs}
          ads={ads}
          commConfig={commConfig}
          featureFlags={featureFlags}
          isLoading={isBroadcastLoading}
          loadError={broadcastLoadError}
          migrationError={broadcastMigrationError}
          onSendCampaign={onSendBroadcastCampaign}
          onCampaignUpdated={onCampaignUpdated}
          onRefreshCampaigns={onRefreshBroadcastCampaigns}
          onUpdateCommConfig={onUpdateCommConfig}
        />
      )}

      {/* SUB-TAB: REGISTRATION PHONE OTP — surfaced at the Control Hub level */}
      {subTab === 'phone-otp' && (
        <AdminBroadcastCenter
          embedded
          hideProvidersTab
          initialTab="phone-otp"
          campaigns={broadcastCampaigns}
          users={users}
          subscribers={subscribers}
          jobs={jobs}
          ads={ads}
          commConfig={commConfig}
          featureFlags={featureFlags}
          isLoading={isBroadcastLoading}
          loadError={broadcastLoadError}
          migrationError={broadcastMigrationError}
          onSendCampaign={onSendBroadcastCampaign}
          onCampaignUpdated={onCampaignUpdated}
          onRefreshCampaigns={onRefreshBroadcastCampaigns}
          onUpdateCommConfig={onUpdateCommConfig}
        />
      )}

      {/* SUB-TAB: ANDROID SIM SMS DELIVERY HISTORY */}
      {subTab === 'sms-history' && (
        <AdminBroadcastCenter
          embedded
          hideProvidersTab
          initialTab="sms-history"
          campaigns={broadcastCampaigns}
          users={users}
          subscribers={subscribers}
          jobs={jobs}
          ads={ads}
          commConfig={commConfig}
          featureFlags={featureFlags}
          isLoading={isBroadcastLoading}
          loadError={broadcastLoadError}
          migrationError={broadcastMigrationError}
          onSendCampaign={onSendBroadcastCampaign}
          onCampaignUpdated={onCampaignUpdated}
          onRefreshCampaigns={onRefreshBroadcastCampaigns}
          onUpdateCommConfig={onUpdateCommConfig}
        />
      )}

      {/* SUB-TAB 3 (WHATSAPP ONLY): WIDGET & CHAT DESIGN */}
      {subTab === 'widget' && activeChannel === 'whatsapp' && (
        <AdminWhatsAppManager
          config={whatsAppConfig}
          onUpdateConfig={onUpdateWhatsAppConfig}
          subscribersCount={subscribersCount}
        />
      )}

      {/* SUB-TAB 3: GATEWAY API, TEST CONNECTION & DELIVERY LOGS */}
      {subTab === 'gateway' && (() => {
        const showSimSection = activeChannel === 'sms' || activeChannel === 'combined';
        const effectiveGatewaySection = !showSimSection && gatewaySection === 'sim' ? 'config' : gatewaySection;

        const filteredSimQueue = simQueueItems.filter((item: any) => {
          const st = String(item.status || '').toLowerCase();
          if (simQueueStatusFilter !== 'ALL' && st !== simQueueStatusFilter) return false;
          const q = simQueueSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(item.to || '').toLowerCase().includes(q) ||
            String(item.message || '').toLowerCase().includes(q) ||
            String(item.error || '').toLowerCase().includes(q)
          );
        });
        const simQueueTotalPages = Math.max(1, Math.ceil(filteredSimQueue.length / simQueuePageSize));
        const safeSimQueuePage = Math.min(simQueuePage, simQueueTotalPages);
        const paginatedSimQueue = filteredSimQueue.slice(
          (safeSimQueuePage - 1) * simQueuePageSize,
          safeSimQueuePage * simQueuePageSize
        );

        const showEmailSmtp = showAllGatewayKeys || emailProvider === 'smtp';
        const showEmailSendgrid = showAllGatewayKeys || emailProvider === 'sendgrid';
        const showEmailResend = showAllGatewayKeys || emailProvider === 'resend';
        const showWaMeta = showAllGatewayKeys || whatsappProvider === 'meta-cloud';
        const showWaTwilio = showAllGatewayKeys || whatsappProvider === 'twilio';
        const showSmsTwilio = showAllGatewayKeys || smsProvider === 'twilio';

        const gatewaySections: Array<{ id: 'config' | 'sim' | 'logs'; label: string; hint: string }> = [
          { id: 'config', label: 'Gateway API & Test', hint: 'Credentials & live test' },
          ...(showSimSection ? [{ id: 'sim' as const, label: 'Android SIM Queue', hint: `${simQueueItems.length} recent SMS` }] : []),
          { id: 'logs', label: 'Delivery Logs', hint: `${filteredChannelLogs.length} entries` }
        ];

        return (
          <div className="space-y-4">
            {!canManageSettings ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs text-slate-400">
                Settings management permission is required to view or modify encrypted provider credentials.
              </div>
            ) : (
              <>
                {/* Purpose-based section switcher */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {gatewaySections.map((sec) => {
                    const isActive = effectiveGatewaySection === sec.id;
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => setGatewaySection(sec.id)}
                        className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'border-indigo-400/70 bg-indigo-500/15 text-white'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{sec.label}</span>
                        <span className={`block text-[11px] mt-0.5 tabular-nums ${isActive ? 'text-indigo-200' : 'text-slate-500'}`}>
                          {sec.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* SECTION 1: ANDROID SIM GATEWAY & PAGINATED QUEUE */}
                {showSimSection && effectiveGatewaySection === 'sim' && (
                  <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
                      <div>
                        <h4 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                          <Smartphone className="w-4 h-4 text-indigo-300" />
                          <span>Android SIM Gateway &amp; Queue</span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Pair an Android handset to send queued SMS via SIM, pause/resume the queue, and inspect paginated history.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowSimApkDetails(v => !v)}
                          className="rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                        >
                          {showSimApkDetails ? 'Hide APK Download' : 'APK Download'}
                        </button>
                        <button
                          type="button"
                          onClick={refreshSimGateway}
                          disabled={simGatewayBusy}
                          className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${simGatewayBusy ? 'animate-spin' : ''}`} />
                          <span>Refresh</span>
                        </button>
                      </div>
                    </div>

                    {showSimApkDetails && (
                      <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 space-y-2">
                        <div className="text-xs font-semibold text-white">Android SMS Gateway App</div>
                        <p className="text-[11px] text-slate-400">
                          Download the latest Android SIM Gateway test APK directly. Published automatically after a successful build on main.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <a href="https://github.com/kianiumer998-beep/Hybrid-job-portal-/releases/download/android-sms-gateway-latest/hybrid-sms-gateway-debug.apk" className="inline-flex rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-400">Download Latest APK</a>
                          <a href="https://github.com/kianiumer998-beep/Hybrid-job-portal-/actions/workflows/android-sms-gateway-apk.yml" target="_blank" rel="noopener noreferrer" className="inline-flex rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800">View Build Status</a>
                        </div>
                        <p className="text-[11px] text-amber-300">Test/debug build only. Keep your existing working app installed until this separate test build is confirmed on your phone.</p>
                      </div>
                    )}

                    {/* Controls + Queue Counters */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={createSimPairingCode} disabled={simGatewayBusy} className="rounded-lg bg-indigo-500 hover:bg-indigo-400 px-3 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer">
                          Generate one-time pairing code
                        </button>
                        <button type="button" onClick={() => setSimGatewayControl(!simGatewayPaused)} disabled={simGatewayBusy} className={`rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer ${simGatewayPaused ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-slate-950'}`}>
                          {simGatewayPaused ? 'Resume SMS queue' : 'Pause SMS queue'}
                        </button>
                        <span className={`text-xs font-semibold ${simGatewayPaused ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {simGatewayPaused ? 'Queue paused' : 'Queue active'}
                        </span>
                      </div>
                      {simGatewayStatus && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 tabular-nums">
                          {Object.entries(simGatewayStatus.queue || {}).map(([key, value], idx) => (
                            <React.Fragment key={key}>
                              {idx > 0 && <span aria-hidden="true">·</span>}
                              <span className="capitalize">
                                {key}: <strong className="text-white">{String(value)}</strong>
                              </span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* SMS country allowlist */}
                    <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 space-y-2.5">
                      <div>
                        <div className="text-xs font-semibold text-white">SMS Country Allowlist</div>
                        <p className="mt-1 text-[11px] text-slate-400">Default is Pakistan only (+92). Add other international calling codes separated by commas, for example +92, +1, +44. Numbers outside this list are blocked before the Android SIM sends them.</p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input value={smsAllowedCallingCodes} onChange={e => setSmsAllowedCallingCodes(e.target.value)} placeholder="+92, +1, +44" aria-label="Allowed SMS country calling codes" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white font-mono" />
                        <button type="button" onClick={saveSmsCountryAllowlist} disabled={simGatewayBusy || !smsAllowedCallingCodes.trim()} className="rounded-lg bg-indigo-500 hover:bg-indigo-400 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer">Save country rules</button>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 tabular-nums">
                        <span>Queue recipients: <strong className="text-white">{smsCountryCounts.total}</strong></span>
                        <span>Allowed: <strong className="text-emerald-300">{smsCountryCounts.allowed}</strong></span>
                        <span>Blocked: <strong className="text-amber-300">{smsCountryCounts.disallowed}</strong></span>
                        <span>Invalid: <strong className="text-rose-300">{smsCountryCounts.invalid}</strong></span>
                      </div>
                      <p className="text-[10px] text-slate-500">Changing this rule does not delete old queue records. A blocked item is marked failed with a reason and can be retried after its country is allowed.</p>
                    </div>

                    {simPairingCode && (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                        <div className="text-[11px] uppercase text-emerald-300">Enter this code in Android app</div>
                        <div className="font-mono text-2xl font-black tracking-widest text-white">{simPairingCode}</div>
                      </div>
                    )}
                    {simGatewayError && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{simGatewayError}</p>}
                    {simQueueNotice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">{simQueueNotice}</p>}

                    {/* Manual SMS Queue Composer */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
                      <div className="text-xs font-semibold text-white">Manual SMS Queue Composer</div>
                      <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-2">
                        <input
                          value={simManualPhone}
                          onChange={e => setSimManualPhone(e.target.value)}
                          placeholder="+923001234567"
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white font-mono focus:border-indigo-400 focus:outline-none"
                        />
                        <textarea
                          value={simManualMessage}
                          onChange={e => setSimManualMessage(e.target.value)}
                          maxLength={1200}
                          rows={2}
                          placeholder="SMS message (max 1200 characters)"
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 tabular-nums">{simManualMessage.length}/1200 · International phone format</span>
                        <button type="button" onClick={enqueueManualSimSms} disabled={simGatewayBusy || !simManualPhone.trim() || !simManualMessage.trim()} className="rounded-lg bg-indigo-500 hover:bg-indigo-400 px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40 cursor-pointer">
                          Queue SMS
                        </button>
                      </div>
                    </div>

                    {/* Paginated Recent SMS Queue History */}
                    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-white">Recent SMS Queue History ({filteredSimQueue.length})</div>
                          <div className="text-[11px] text-slate-500">Latest 100 items loaded · paginated with Retry, Resend, Cancel &amp; Details</div>
                        </div>
                        <select
                          aria-label="SMS queue rows per page"
                          value={simQueuePageSize}
                          onChange={e => { setSimQueuePageSize(Number(e.target.value)); setSimQueuePage(1); }}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value={5}>5 / page</option>
                          <option value={10}>10 / page</option>
                          <option value={20}>20 / page</option>
                          <option value={30}>30 / page</option>
                        </select>
                      </div>

                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                        <div className="relative flex-1 min-w-[200px] max-w-sm">
                          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                          <input
                            type="search"
                            value={simQueueSearch}
                            onChange={e => { setSimQueueSearch(e.target.value); setSimQueuePage(1); }}
                            placeholder="Search phone, message, or error…"
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-1 text-[11px]">
                          {(['ALL', 'queued', 'sending', 'sent', 'failed', 'cancelled'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => { setSimQueueStatusFilter(st); setSimQueuePage(1); }}
                              className={`px-2.5 py-1 rounded-md font-medium capitalize cursor-pointer whitespace-nowrap ${
                                simQueueStatusFilter === st
                                  ? 'bg-amber-500 text-slate-950 font-semibold'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              {st === 'ALL' ? 'All' : st}
                            </button>
                          ))}
                        </div>
                      </div>

                      {filteredSimQueue.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          {simQueueItems.length === 0 ? 'No queue items yet.' : 'No queue items match the active search or status filter.'}
                        </p>
                      ) : (
                        <>
                          <div className="overflow-x-auto rounded-lg border border-slate-800">
                            <table className="w-full min-w-[660px] text-left text-xs">
                              <thead className="text-slate-400 border-b border-slate-800 bg-slate-900/70">
                                <tr>
                                  <th className="p-2.5">Recipient</th>
                                  <th className="p-2.5">Message</th>
                                  <th className="p-2.5">Status</th>
                                  <th className="p-2.5 text-right">Try</th>
                                  <th className="p-2.5">Created</th>
                                  <th className="p-2.5 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/70">
                                {paginatedSimQueue.map((item: any) => {
                                  const st = String(item.status || '').toLowerCase();
                                  return (
                                    <tr key={String(item._id)} className="hover:bg-slate-800/30 align-top">
                                      <td className="p-2.5 font-mono text-[11px] text-slate-200 whitespace-nowrap">{item.to}</td>
                                      <td className="p-2.5 max-w-[260px]">
                                        <div className="text-slate-300 line-clamp-2 break-words">{item.message || '—'}</div>
                                        {item.error && <div className="mt-0.5 text-[11px] text-rose-300 line-clamp-1">{item.error}</div>}
                                      </td>
                                      <td className="p-2.5 whitespace-nowrap">
                                        <span className={`text-[11px] font-semibold uppercase ${
                                          st === 'sent' ? 'text-emerald-300' : st === 'failed' ? 'text-rose-300' : 'text-amber-300'
                                        }`}>
                                          {st || 'unknown'}
                                        </span>
                                      </td>
                                      <td className="p-2.5 text-right font-mono tabular-nums text-slate-300">{item.attempts ?? 0}</td>
                                      <td className="p-2.5 text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                                        {item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}
                                      </td>
                                      <td className="p-2.5 text-right whitespace-nowrap">
                                        <div className="inline-flex items-center justify-end gap-1.5">
                                          {st === 'failed' && (
                                            <button type="button" onClick={() => updateSimQueueItem(String(item._id), 'retry')} disabled={simGatewayBusy} className="rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold text-amber-200 disabled:opacity-40 cursor-pointer">
                                              Retry
                                            </button>
                                          )}
                                          {st === 'sent' && (
                                            <button type="button" onClick={() => updateSimQueueItem(String(item._id), 'resend')} disabled={simGatewayBusy} className="rounded-md border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-200 disabled:opacity-40 cursor-pointer">
                                              Resend
                                            </button>
                                          )}
                                          {st === 'queued' && (
                                            <button type="button" onClick={() => updateSimQueueItem(String(item._id), 'cancel')} disabled={simGatewayBusy} className="rounded-md border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 disabled:opacity-40 cursor-pointer">
                                              Cancel
                                            </button>
                                          )}
                                          <button type="button" onClick={() => setDetailSimQueueItem(item)} className="rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 cursor-pointer inline-flex items-center gap-1">
                                            <Eye className="w-3 h-3 text-amber-400" />
                                            <span>Details</span>
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                            <span>
                              Showing {filteredSimQueue.length ? (safeSimQueuePage - 1) * simQueuePageSize + 1 : 0}–
                              {Math.min(safeSimQueuePage * simQueuePageSize, filteredSimQueue.length)} of {filteredSimQueue.length} · Page {safeSimQueuePage} / {simQueueTotalPages}
                            </span>
                            <div className="flex gap-1.5">
                              <button type="button" disabled={safeSimQueuePage <= 1} onClick={() => setSimQueuePage(p => Math.max(1, p - 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer">
                                Prev
                              </button>
                              <button type="button" disabled={safeSimQueuePage >= simQueueTotalPages} onClick={() => setSimQueuePage(p => Math.min(simQueueTotalPages, p + 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer">
                                Next
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Paired Devices */}
                    {(simGatewayStatus?.devices || []).length > 0 && (
                      <div className="space-y-1.5 border-t border-slate-800 pt-3">
                        <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Paired Android Devices</div>
                        {(simGatewayStatus?.devices || []).map((device: any) => (
                          <div key={String(device._id)} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs text-white">
                            <span className="truncate">
                              {device.deviceName || device.label || 'Android SIM'} ·{' '}
                              <strong className={device.active ? 'text-emerald-300' : 'text-rose-300'}>{device.active ? 'Active' : 'Revoked'}</strong> ·{' '}
                              <span className="text-slate-400">{device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Not connected'}</span>
                            </span>
                            {device.active && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const result = await simGatewayRequest('/devices/' + encodeURIComponent(String(device._id)) + '/revoke', 'POST', {});
                                  if (result?.success) await refreshSimGateway();
                                }}
                                className="rounded-md bg-rose-800/80 hover:bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer shrink-0"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500">SMS send success confirms Android accepted the request, not carrier delivery. Use an approved A2P provider for high-volume traffic.</p>
                  </section>
                )}

                {/* SECTION 2: GATEWAY API CREDENTIALS & LIVE TEST */}
                {effectiveGatewaySection === 'config' && (
                  <div className="space-y-4">
                    {/* Channel Selector when inside Broadcast & Notifications Gateway Tab */}
                    {activeChannel === 'combined' && (
                      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-amber-400" />
                          <span>Gateway Channel:</span>
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                          <button
                            type="button"
                            onClick={() => setGatewayChannelChoice('whatsapp')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              currentGatewayChannel === 'whatsapp'
                                ? 'bg-emerald-500 text-slate-950 font-bold'
                                : 'bg-slate-950 text-slate-300 border border-slate-800 hover:text-white'
                            }`}
                          >
                            WhatsApp Gateway
                          </button>
                          <button
                            type="button"
                            onClick={() => setGatewayChannelChoice('email')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              currentGatewayChannel === 'email'
                                ? 'bg-sky-400 text-slate-950 font-bold'
                                : 'bg-slate-950 text-slate-300 border border-slate-800 hover:text-white'
                            }`}
                          >
                            Email Gateway
                          </button>
                          <button
                            type="button"
                            onClick={() => setGatewayChannelChoice('sms')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              currentGatewayChannel === 'sms'
                                ? 'bg-indigo-400 text-slate-950 font-bold'
                                : 'bg-slate-950 text-slate-300 border border-slate-800 hover:text-white'
                            }`}
                          >
                            SMS Gateway
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Channel-Specific Encrypted Provider Form (interlinked to active adapter) */}
                    <form
                      onSubmit={handleSaveProviders}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className={`w-4 h-4 ${channelMeta.accentClass}`} />
                          <span className="font-bold text-white uppercase text-xs tracking-wide">
                            {currentGatewayChannel === 'whatsapp'
                              ? 'WhatsApp Encrypted Gateway API'
                              : currentGatewayChannel === 'email'
                              ? 'Email Encrypted Gateway API'
                              : 'SMS Encrypted Gateway API'}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">AES-256-GCM</span>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showAllGatewayKeys}
                            onChange={e => setShowAllGatewayKeys(e.target.checked)}
                            className="accent-indigo-400"
                          />
                          <span>Show all adapter fields</span>
                        </label>
                      </div>

                      {providerSaveError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{providerSaveError}</span>
                        </div>
                      )}
                      {providerSaveSuccess && (
                        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-[11px] font-bold flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>Encrypted gateway credentials saved securely.</span>
                        </div>
                      )}

                      {currentGatewayChannel === 'email' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <div>
                            <label className="block font-semibold text-slate-300 mb-1">Email Adapter</label>
                            <select
                              value={emailProvider}
                              onChange={(e) => setEmailProvider(e.target.value as EmailProviderType)}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-semibold"
                            >
                              <option value="smtp">Custom SMTP Server</option>
                              <option value="sendgrid">SendGrid Web API</option>
                              <option value="resend">Resend API</option>
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-300 mb-1">Sender Email Address</label>
                            <input
                              type="email"
                              value={smtpSenderEmail}
                              onChange={(e) => setSmtpSenderEmail(e.target.value)}
                              placeholder="alerts@yourdomain.com"
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono"
                            />
                          </div>
                          {showEmailSmtp && (
                            <>
                              <div>
                                <label className="block font-semibold text-slate-300 mb-1">SMTP Host</label>
                                <input type="text" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.sendgrid.net" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                              </div>
                              <div>
                                <label className="block font-semibold text-slate-300 mb-1">SMTP Port</label>
                                <input type="number" min={1} max={65535} value={smtpPort} onChange={(e) => setSmtpPort(Number(e.target.value) || 587)} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono tabular-nums" />
                              </div>
                              <div>
                                <label className="block font-semibold text-slate-300 mb-1">SMTP Username</label>
                                <input type="text" value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="apikey" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                              </div>
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="font-semibold text-slate-300">SMTP Password</label>
                                  <span className="text-[10px] text-slate-400">{safeProviderConfig.smtpPasswordConfigured ? 'Configured' : 'Empty'}</span>
                                </div>
                                <input type="password" value={smtpPasswordInput} onChange={(e) => setSmtpPasswordInput(e.target.value)} placeholder={safeProviderConfig.smtpPasswordConfigured ? '(Keep existing)' : 'Enter password'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                {safeProviderConfig.smtpPasswordConfigured && (
                                  <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300 cursor-pointer">
                                    <input type="checkbox" checked={clearSecrets.includes('smtpPassword')} onChange={() => handleToggleClearSecret('smtpPassword')} />
                                    <span>Clear saved password</span>
                                  </label>
                                )}
                              </div>
                            </>
                          )}
                          {showEmailSendgrid && (
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="font-semibold text-slate-300">SendGrid API Key</label>
                                <span className="text-[10px] text-slate-400">{safeProviderConfig.sendgridApiKeyConfigured ? 'Configured' : 'Empty'}</span>
                              </div>
                              <input type="password" value={sendgridApiKeyInput} onChange={(e) => setSendgridApiKeyInput(e.target.value)} placeholder={safeProviderConfig.sendgridApiKeyConfigured ? '(Keep existing)' : 'SG....'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                              {safeProviderConfig.sendgridApiKeyConfigured && (
                                <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300 cursor-pointer">
                                  <input type="checkbox" checked={clearSecrets.includes('sendgridApiKey')} onChange={() => handleToggleClearSecret('sendgridApiKey')} />
                                  <span>Clear SendGrid key</span>
                                </label>
                              )}
                            </div>
                          )}
                          {showEmailResend && (
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="font-semibold text-slate-300">Resend API Key</label>
                                <span className="text-[10px] text-slate-400">{safeProviderConfig.resendApiKeyConfigured ? 'Configured' : 'Empty'}</span>
                              </div>
                              <input type="password" value={resendApiKeyInput} onChange={(e) => setResendApiKeyInput(e.target.value)} placeholder={safeProviderConfig.resendApiKeyConfigured ? '(Keep existing)' : 're_...'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                              {safeProviderConfig.resendApiKeyConfigured && (
                                <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300 cursor-pointer">
                                  <input type="checkbox" checked={clearSecrets.includes('resendApiKey')} onChange={() => handleToggleClearSecret('resendApiKey')} />
                                  <span>Clear Resend key</span>
                                </label>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {currentGatewayChannel === 'whatsapp' && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div>
                              <label className="block font-semibold text-slate-300 mb-1">WhatsApp Adapter</label>
                              <select
                                value={whatsappProvider}
                                onChange={(e) => setWhatsappProvider(e.target.value as WhatsAppProviderType)}
                                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-semibold"
                              >
                                <option value="meta-cloud">Meta WhatsApp Cloud API</option>
                                <option value="twilio">Twilio WhatsApp</option>
                                <option value="qr-gateway">QR-Based WhatsApp Gateway (Unofficial)</option>
                                <option value="android-assisted">Android Assisted Mode (Manual Send)</option>
                              </select>
                            </div>
                            {showWaMeta && (
                              <>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">WhatsApp Phone Number ID</label>
                                  <input type="text" value={whatsappPhoneNumberId} onChange={(e) => setWhatsappPhoneNumberId(e.target.value)} placeholder="e.g. 10928374619" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">Business Account ID (WABA)</label>
                                  <input type="text" value={whatsappBusinessAccountId} onChange={(e) => setWhatsappBusinessAccountId(e.target.value)} placeholder="e.g. 99283746102" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="font-semibold text-slate-300">Meta Cloud Access Token</label>
                                    <span className="text-[10px] text-slate-400">{safeProviderConfig.whatsappCloudApiTokenConfigured ? 'Configured' : 'Empty'}</span>
                                  </div>
                                  <input type="password" value={whatsappCloudApiTokenInput} onChange={(e) => setWhatsappCloudApiTokenInput(e.target.value)} placeholder={safeProviderConfig.whatsappCloudApiTokenConfigured ? '(Keep existing)' : 'EAAQ...'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                  {safeProviderConfig.whatsappCloudApiTokenConfigured && (
                                    <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300 cursor-pointer">
                                      <input type="checkbox" checked={clearSecrets.includes('whatsappCloudApiToken')} onChange={() => handleToggleClearSecret('whatsappCloudApiToken')} />
                                      <span>Clear Meta token</span>
                                    </label>
                                  )}
                                </div>
                              </>
                            )}
                            {showWaTwilio && (
                              <>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">Twilio WhatsApp Sender</label>
                                  <input type="text" value={twilioPhoneNumber} onChange={(e) => setTwilioPhoneNumber(e.target.value)} placeholder="+14155238886" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">Twilio Account SID</label>
                                  <input type="text" value={twilioAccountSid} onChange={(e) => setTwilioAccountSid(e.target.value)} placeholder="AC..." className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="font-semibold text-slate-300">Twilio Auth Token</label>
                                    <span className="text-[10px] text-slate-400">{safeProviderConfig.twilioAuthTokenConfigured ? 'Configured' : 'Empty'}</span>
                                  </div>
                                  <input type="password" value={twilioAuthTokenInput} onChange={(e) => setTwilioAuthTokenInput(e.target.value)} placeholder={safeProviderConfig.twilioAuthTokenConfigured ? '(Keep existing)' : 'Auth token'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                              </>
                            )}
                          </div>
                          {whatsappProvider === 'qr-gateway' && (
                            <div className="rounded-xl border border-amber-500/30 bg-slate-950/70 p-4 space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <MessageCircle className="w-4 h-4 text-emerald-400" />
                                    <span className="font-bold text-white text-xs sm:text-sm">QR-Based WhatsApp Session & Pairing</span>
                                    <span
                                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border tabular-nums ${
                                        qrGatewayStatus.status === 'connected'
                                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                          : qrGatewayStatus.status === 'qr_pending'
                                          ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                                          : qrGatewayStatus.status === 'connecting'
                                          ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                                          : qrGatewayStatus.status === 'error'
                                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                          : 'bg-slate-800 text-slate-300 border-slate-700'
                                      }`}
                                    >
                                      {String(qrGatewayStatus.status || 'disconnected').replace('_', ' ')}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400 tabular-nums">
                                    {qrGatewayStatus.connectedNumber
                                      ? `Linked number: +${qrGatewayStatus.connectedNumber}`
                                      : 'No WhatsApp account linked yet'}
                                    {qrGatewayStatus.qrUpdatedAt ? ` · QR updated ${new Date(qrGatewayStatus.qrUpdatedAt).toLocaleTimeString()}` : ''}
                                    {qrGatewayStatus.lastConnectedAt ? ` · Connected ${new Date(qrGatewayStatus.lastConnectedAt).toLocaleString()}` : ''}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={qrGatewayBusy}
                                    onClick={() => { void runQrGatewayAction('start'); }}
                                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                                  >
                                    {qrGatewayBusy
                                      ? 'Please wait...'
                                      : qrGatewayStatus.status === 'connected'
                                      ? 'Session Active'
                                      : qrGatewayStatus.status === 'error'
                                      ? 'Reconnect / Get QR'
                                      : 'Start / Get QR'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={qrGatewayBusy}
                                    onClick={() => { void refreshQrGatewayStatus(false); }}
                                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-200 font-semibold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw className={`w-3.5 h-3.5 ${qrGatewayBusy ? 'animate-spin' : ''}`} />
                                    <span>Refresh</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={qrGatewayBusy || qrGatewayStatus.status === 'disconnected'}
                                    onClick={() => { void runQrGatewayAction('disconnect', false); }}
                                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs cursor-pointer disabled:opacity-40"
                                  >
                                    Disconnect
                                  </button>
                                </div>
                              </div>

                              {safeProviderConfig.whatsappProvider !== 'qr-gateway' && (
                                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                  <span>
                                    You selected QR-Based WhatsApp Gateway, but it is not saved yet. You can generate and scan the QR code now, then click <strong>Save WHATSAPP Gateway</strong> below to activate it for sending.
                                  </span>
                                </div>
                              )}

                              {qrGatewayStatus.qrDataUrl && (
                                <div className="flex flex-col md:flex-row items-center gap-5 p-4 rounded-xl bg-slate-900 border border-slate-800">
                                  <div className="bg-white p-3 rounded-xl shadow-lg shrink-0">
                                    <img
                                      src={qrGatewayStatus.qrDataUrl}
                                      alt="WhatsApp QR pairing code"
                                      className="w-52 h-52 sm:w-56 sm:h-56 object-contain"
                                    />
                                  </div>
                                  <div className="space-y-2 text-xs text-slate-300">
                                    <div className="font-bold text-white text-sm">Scan this QR code from your phone</div>
                                    <ol className="list-decimal list-inside space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                                      <li>Open <strong>WhatsApp</strong> on the dedicated phone number you want to link.</li>
                                      <li>Tap <strong>Settings</strong> (or <strong>⋮ Menu</strong> on Android) → <strong>Linked devices</strong>.</li>
                                      <li>Tap <strong>Link a device</strong> and point your camera at this QR code.</li>
                                      <li>Wait a few seconds — the status above will switch to <strong>CONNECTED</strong> automatically.</li>
                                    </ol>
                                    <p className="text-[11px] text-amber-200/90 pt-1">
                                      QR codes expire quickly and refresh automatically while this screen stays open.
                                    </p>
                                  </div>
                                </div>
                              )}

                              {!qrGatewayStatus.qrDataUrl && qrGatewayStatus.status === 'connecting' && (
                                <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 flex items-center gap-2.5">
                                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                                  <span>Connecting to WhatsApp Web and preparing your QR code... This usually takes 3–8 seconds.</span>
                                </div>
                              )}

                              {qrGatewayStatus.status === 'connected' && (
                                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2.5">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                  <span>
                                    WhatsApp Web session is <strong>CONNECTED</strong>{qrGatewayStatus.connectedNumber ? ` (+${qrGatewayStatus.connectedNumber})` : ''}. Save the gateway if needed, then send a test message below to verify delivery.
                                  </span>
                                </div>
                              )}

                              {!qrGatewayStatus.qrDataUrl && qrGatewayStatus.status === 'disconnected' && (
                                <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-300">
                                  Click <strong>Start / Get QR</strong> above to generate a live pairing QR code. No API keys or Meta tokens are required for QR mode.
                                </div>
                              )}

                              {qrGatewayNotice && (
                                <p role="status" className="text-xs text-emerald-300 font-medium">{qrGatewayNotice}</p>
                              )}
                              {(qrGatewayError || qrGatewayStatus.lastError) && (
                                <div role="alert" className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
                                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                  <span>{qrGatewayError || qrGatewayStatus.lastError}</span>
                                </div>
                              )}

                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-slate-800/80">
                                <p className="text-[11px] leading-relaxed text-amber-200/85">
                                  Risk notice: QR mode uses an unofficial WhatsApp Web session (not Meta Business API). Use a dedicated number, keep broadcasts consent-based, and keep the backend server running. Session encryption requires a 32+ character JWT_SECRET, AUTH_SECRET, or ENCRYPTION_KEY.
                                </p>
                                <button
                                  type="button"
                                  disabled={qrGatewayBusy}
                                  onClick={() => {
                                    if (window.confirm('This will log out the linked WhatsApp account and permanently clear its saved pairing session. Continue?')) {
                                      void runQrGatewayAction('disconnect', true);
                                    }
                                  }}
                                  className="text-xs text-rose-300 hover:text-rose-200 underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                                >
                                  Clear saved pairing session
                                </button>
                              </div>
                            </div>
                          )}
                          {whatsappProvider === 'android-assisted' && !showAllGatewayKeys && (
                            <div className="rounded-xl border border-sky-700/40 bg-sky-950/20 p-3.5 text-[11px] text-sky-200/90 space-y-1">
                              <div className="font-bold text-sky-200">Android Assisted Mode (Manual Send)</div>
                              <p>Broadcast dispatch creates pre-filled WhatsApp compose links for each recipient so an admin can review and press Send manually on an Android phone. No API keys are required.</p>
                            </div>
                          )}
                        </div>
                      )}

                      {currentGatewayChannel === 'sms' && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block font-semibold text-slate-300 mb-1">SMS Provider Adapter</label>
                              <select
                                value={smsProvider}
                                onChange={(e) => setSmsProvider(e.target.value as 'disabled' | 'twilio')}
                                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-semibold"
                              >
                                <option value="disabled">Disabled</option>
                                <option value="twilio">Twilio SMS</option>
                              </select>
                            </div>
                            {showSmsTwilio && (
                              <>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">SMS Sender Number</label>
                                  <input type="text" value={smsFromNumber} onChange={(e) => setSmsFromNumber(e.target.value)} placeholder="+923001234567" className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <label className="block font-semibold text-slate-300 mb-1">Twilio Account SID</label>
                                  <input type="text" value={twilioAccountSid} onChange={(e) => setTwilioAccountSid(e.target.value)} placeholder="AC..." className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="font-semibold text-slate-300">Twilio Auth Token</label>
                                    <span className="text-[10px] text-slate-400">{safeProviderConfig.twilioAuthTokenConfigured ? 'Configured' : 'Empty'}</span>
                                  </div>
                                  <input type="password" value={twilioAuthTokenInput} onChange={(e) => setTwilioAuthTokenInput(e.target.value)} placeholder={safeProviderConfig.twilioAuthTokenConfigured ? '(Keep existing)' : 'Auth token'} className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono" />
                                  {safeProviderConfig.twilioAuthTokenConfigured && (
                                    <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300 cursor-pointer">
                                      <input type="checkbox" checked={clearSecrets.includes('twilioAuthToken')} onChange={() => handleToggleClearSecret('twilioAuthToken')} />
                                      <span>Clear Twilio token</span>
                                    </label>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                          {smsProvider === 'disabled' && !showAllGatewayKeys && (
                            <p className="text-[11px] text-slate-400">
                              Global Twilio SMS is disabled. Use the <strong>Android SIM Queue</strong> section above/beside to manage handset SIM SMS delivery.
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          disabled={isProviderSaving}
                          className="min-h-[38px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{isProviderSaving ? 'Encrypting & Saving...' : `Save ${currentGatewayChannel.toUpperCase()} Gateway`}</span>
                        </button>
                      </div>
                    </form>

                    {/* Live Channel Gateway Test Box */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs sm:text-sm font-bold text-white">
                            Test Live {currentGatewayChannel.toUpperCase()} Gateway
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Send a real test dispatch through saved encrypted provider credentials (rate-limited to 1 per 30s).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={loadProviderConfig}
                          disabled={isLoadingProviders}
                          className="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          <RefreshCw className={`w-3 h-3 ${isLoadingProviders ? 'animate-spin' : ''}`} />
                          <span>Refresh</span>
                        </button>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 text-xs">
                        <input
                          type={currentGatewayChannel === 'email' ? 'email' : 'text'}
                          value={testRecipient}
                          onChange={(e) => setTestRecipient(e.target.value)}
                          placeholder={currentGatewayChannel === 'email' ? 'alerts-test@yourdomain.com' : '+923001234567'}
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleTestChannelConnection}
                          disabled={isProviderTesting}
                          className="min-h-[38px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isProviderTesting ? 'Sending Test...' : `Send Test ${currentGatewayChannel.toUpperCase()}`}</span>
                        </button>
                      </div>

                      {providerTestMessage && <p role="status" className="text-[11px] text-emerald-300 font-semibold">{providerTestMessage}</p>}
                      {providerTestError && <p role="alert" className="text-[11px] text-rose-300 font-semibold">{providerTestError}</p>}
                      {currentGatewayChannel === 'email' && emailProvider === 'smtp' && (
                        <p className="text-[11px] text-amber-300">Note: SMTP live test dispatch requires Resend or SendGrid API adapter selected.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* SECTION 3: NETWORK & DELIVERY LOGS (with pagination controls) */}
                {effectiveGatewaySection === 'logs' && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div>
                        <h4 className="text-sm font-bold text-white">
                          {currentGatewayChannel.toUpperCase()} Network &amp; Delivery Logs ({filteredChannelLogs.length})
                        </h4>
                        <p className="text-[11px] text-slate-400">Recent 50 loaded · 90-day retention</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[11px] text-slate-400">Status
                          <select value={deliveryLogStatusFilter} onChange={e => { setDeliveryLogStatusFilter(e.target.value); setDeliveryLogPage(1); }} className="ml-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white">
                            <option value="ALL">All statuses</option><option value="SENT">Sent</option><option value="FAILED">Failed</option><option value="QUEUED">Queued</option><option value="SENDING">Sending</option><option value="DELIVERED">Delivered</option>
                          </select>
                        </label>
                        <label className="text-[11px] text-slate-400">Rows/page
                          <select value={deliveryLogPageSize} onChange={e => { setDeliveryLogPageSize(Number(e.target.value)); setDeliveryLogPage(1); }} className="ml-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select>
                        </label>
                      </div>
                    </div>

                    {filteredChannelLogs.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No {currentGatewayChannel} delivery logs recorded yet.
                      </p>
                    ) : (
                      <>
                        <div className="overflow-x-auto rounded-xl border border-slate-800">
                          <table className="w-full text-left text-xs">
                            <thead className="text-slate-400 border-b border-slate-800 bg-slate-950/70">
                              <tr>
                                <th className="py-2 px-3">Provider</th>
                                <th className="py-2 px-3">Status</th>
                                <th className="py-2 px-3 text-right">Attempts</th>
                                <th className="py-2 px-3">Last Attempt</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {paginatedChannelLogs.map((log: any, idx: number) => (
                                <tr key={`${log.eventId || idx}-${log.channel}`} className="text-slate-300 hover:bg-slate-800/30">
                                  <td className="py-2 px-3 font-mono text-[11px]">{log.provider || '—'}</td>
                                  <td className={`py-2 px-3 font-semibold ${log.status === 'SENT' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                    {log.status || 'UNKNOWN'}
                                  </td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-right">{log.attempts ?? 1}</td>
                                  <td className="py-2 px-3 text-slate-400 tabular-nums text-[11px]">
                                    {log.lastAttemptAt ? new Date(log.lastAttemptAt).toLocaleString() : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                          <span>Page {deliveryLogPage} / {deliveryLogTotalPages}</span>
                          <div className="flex gap-1.5">
                            <button type="button" disabled={deliveryLogPage <= 1} onClick={() => setDeliveryLogPage(p => Math.max(1, p - 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer">Previous</button>
                            <button type="button" disabled={deliveryLogPage >= deliveryLogTotalPages} onClick={() => setDeliveryLogPage(p => Math.min(deliveryLogTotalPages, p + 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer">Next</button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* SMS Queue Item Details Modal */}
                {detailSimQueueItem && (() => {
                  const qItem = detailSimQueueItem;
                  const st = String(qItem.status || '').toLowerCase();
                  return (
                    <div
                      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
                      onClick={() => setDetailSimQueueItem(null)}
                      role="dialog"
                      aria-modal="true"
                      aria-label="SMS Queue Details"
                    >
                      <div
                        className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                          <div>
                            <h4 className="text-sm font-bold text-white">SMS Queue Item Details</h4>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400 tabular-nums">
                              <span className="font-mono text-slate-200">{qItem.to}</span>
                              <span aria-hidden="true">·</span>
                              <span className={st === 'sent' ? 'text-emerald-300 font-semibold uppercase' : st === 'failed' ? 'text-rose-300 font-semibold uppercase' : 'text-amber-300 font-semibold uppercase'}>
                                {st || 'unknown'}
                              </span>
                            </div>
                          </div>
                          <button type="button" onClick={() => setDetailSimQueueItem(null)} className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer" aria-label="Close SMS queue details">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs tabular-nums">
                          <div><span className="block text-[11px] text-slate-500">Attempts</span><strong className="text-white">{qItem.attempts ?? 0}</strong></div>
                          <div><span className="block text-[11px] text-slate-500">Created</span><strong className="text-slate-200 text-[11px]">{qItem.createdAt ? new Date(qItem.createdAt).toLocaleString() : '—'}</strong></div>
                          <div><span className="block text-[11px] text-slate-500">Scheduled</span><strong className="text-slate-200 text-[11px]">{qItem.scheduledAt ? new Date(qItem.scheduledAt).toLocaleString() : '—'}</strong></div>
                          <div><span className="block text-[11px] text-slate-500">Completed</span><strong className="text-slate-200 text-[11px]">{qItem.completedAt ? new Date(qItem.completedAt).toLocaleString() : '—'}</strong></div>
                        </div>
                        {qItem.error && (
                          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200 break-words">
                            <strong className="text-rose-300">Error: </strong>{qItem.error}
                          </div>
                        )}
                        <div>
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-1">Message</div>
                          <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 font-sans">
                            {qItem.message || '—'}
                          </pre>
                        </div>
                        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-800 pt-3">
                          {st === 'failed' && (
                            <button type="button" onClick={() => updateSimQueueItem(String(qItem._id), 'retry')} disabled={simGatewayBusy} className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-200 text-xs font-semibold cursor-pointer disabled:opacity-40">Retry</button>
                          )}
                          {st === 'sent' && (
                            <button type="button" onClick={() => updateSimQueueItem(String(qItem._id), 'resend')} disabled={simGatewayBusy} className="px-3 py-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 text-sky-200 text-xs font-semibold cursor-pointer disabled:opacity-40">Resend</button>
                          )}
                          {st === 'queued' && (
                            <button type="button" onClick={() => updateSimQueueItem(String(qItem._id), 'cancel')} disabled={simGatewayBusy} className="px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-200 text-xs font-semibold cursor-pointer disabled:opacity-40">Cancel</button>
                          )}
                          <button type="button" onClick={() => setDetailSimQueueItem(null)} className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 text-xs font-medium cursor-pointer">Close</button>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        );
      })()}
    </section>
  );
};