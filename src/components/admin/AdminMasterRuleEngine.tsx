import React, { useState, useMemo, useEffect } from 'react';
import {
  Zap,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Mail,
  Smartphone,
  ShieldCheck,
  Save,
  Send,
  Layers,
  Percent,
  RotateCcw,
  Check,
  Plus,
  ChevronDown,
  ChevronUp,
  Briefcase,
  Flame,
  FileText,
  Megaphone,
  Bell,
  Clock,
  Sparkles,
  Info
} from 'lucide-react';
import { api } from '../../services/api';
import { AdminFeatureFlags, Job, Subscriber, UserAccount } from '../../types/job';
import { Advertisement } from '../../types/ad';
import { CommunicationProviderConfig } from '../../types/adminSuite';

export interface AdminMasterRuleEngineProps {
  pricing: any;
  onUpdatePricing?: (updated: any) => void;
  canManagePricing: boolean;
  canManageSettings: boolean;
  featureFlags?: AdminFeatureFlags;
  commConfig?: CommunicationProviderConfig;
  users?: UserAccount[];
  subscribers?: Subscriber[];
  ads?: Advertisement[];
  jobs?: Job[];
  onSwitchToBroadcast?: () => void;
  onSwitchToGateways?: () => void;
}

export type AutomationProfile = 'auto-pilot' | 'high-urgency' | 'balanced' | 'custom';

export interface MasterMonitoredScopes {
  whatsappPackages: boolean;
  emailPackages: boolean;
  smsPackages: boolean;
  cvPackages: boolean;
  jobPackages: boolean;
  urgentFeaturedJobs: boolean;
  adCampaignsPlcSic: boolean;
  earlyAccessPass: boolean;
  employerSubscriptions: boolean;
}

const DEFAULT_SCOPES: MasterMonitoredScopes = {
  whatsappPackages: true,
  emailPackages: true,
  smsPackages: true,
  cvPackages: true,
  jobPackages: true,
  urgentFeaturedJobs: true,
  adCampaignsPlcSic: true,
  earlyAccessPass: true,
  employerSubscriptions: true
};

const DEFAULT_TEMPLATE_SUBJECT = '{{portal_name}} Alert: {{package_name}} — {{usage_percent}}% used, {{days_remaining}} day(s) left';
const DEFAULT_TEMPLATE_BODY =
  'Assalam-o-Alaikum {{user_name}},\n\nYour active {{package_name}} update:\n• Usage: {{usage_percent}}% used · {{remaining_percent}}% remaining\n• Quota Left: {{remaining_quota}}\n• Time: {{days_elapsed}} day(s) elapsed · {{days_remaining}} day(s) remaining (Expires: {{expiry_date}})\n\nRenew now to avoid interruption: {{renewal_url}}';

const DEFAULT_EXPIRY_TEMPLATE_SUBJECT = '{{portal_name}}: {{package_name}} expires in {{days_remaining}} day(s)';
const DEFAULT_EXPIRY_TEMPLATE_BODY =
  'Assalam-o-Alaikum {{user_name}},\n\nYour {{package_name}} has been active for {{days_elapsed}} day(s) and will expire in {{days_remaining}} day(s) on {{expiry_date}} ({{usage_percent}}% used · {{remaining_percent}}% remaining).\n\nRenew before expiry: {{renewal_url}}';

const DEFAULT_USAGE_TEMPLATE_SUBJECT = '{{portal_name}}: {{package_name}} quota is {{usage_percent}}% used';
const DEFAULT_USAGE_TEMPLATE_BODY =
  'Assalam-o-Alaikum {{user_name}},\n\nYour {{package_name}} has used {{used_quota}} of {{total_quota}} ({{usage_percent}}% used · {{remaining_percent}}% remaining).\n• Remaining Quota: {{remaining_quota}}\n• Days Remaining: {{days_remaining}} day(s) (Expires: {{expiry_date}})\n\nRenew or upgrade now: {{renewal_url}}';

const DEFAULT_RENEWAL_TEMPLATE_SUBJECT = 'Renew your {{package_name}} on {{portal_name}}';
const DEFAULT_RENEWAL_TEMPLATE_BODY =
  'Assalam-o-Alaikum {{user_name}},\n\nKeep your {{package_name}} active without interruption. Renew or upgrade anytime in one click:\n{{renewal_url}}';

const MASTER_REMINDER_TEMPLATE_PRESETS = [
  { id: 'general', label: 'Combined (Usage + Expiry + Renewal)', subject: DEFAULT_TEMPLATE_SUBJECT, body: DEFAULT_TEMPLATE_BODY },
  { id: 'expiry', label: 'Subscription Expiry', subject: DEFAULT_EXPIRY_TEMPLATE_SUBJECT, body: DEFAULT_EXPIRY_TEMPLATE_BODY },
  { id: 'quota', label: 'Message Quota Usage', subject: DEFAULT_USAGE_TEMPLATE_SUBJECT, body: DEFAULT_USAGE_TEMPLATE_BODY },
  { id: 'renewal', label: 'Renewal Reminder', subject: DEFAULT_RENEWAL_TEMPLATE_SUBJECT, body: DEFAULT_RENEWAL_TEMPLATE_BODY },
  { id: 'campaign', label: 'Campaign Credits & Recipients', subject: '{{portal_name}}: Campaign usage update', body: 'Assalam-o-Alaikum {{user_name}}, your {{package_name}} has used {{usage_percent}}% ({{remaining_percent}}% remaining). Remaining credits or recipient capacity: {{remaining_quota}}.\n\nRenew or add credits: {{renewal_url}}' }
] as const;


export const AdminMasterRuleEngine: React.FC<AdminMasterRuleEngineProps> = ({
  pricing,
  onUpdatePricing,
  canManagePricing,
  canManageSettings,
  featureFlags,
  commConfig,
  users = [],
  subscribers = [],
  ads = [],
  jobs = [],
  onSwitchToBroadcast,
  onSwitchToGateways
}) => {
  const reminderRaw = pricing?.subscriptionReminderSettings || {};

  // Master Engine Switch
  const [engineEnabled, setEngineEnabled] = useState<boolean>(reminderRaw.enabled !== false);

  // Automation Preset Profile
  const [automationProfile, setAutomationProfile] = useState<AutomationProfile>(() => {
    if (reminderRaw.automationProfile) return reminderRaw.automationProfile;
    return 'auto-pilot';
  });

  // Percentage Usage Triggers (e.g. 20%, 30%, 50%, 80%, 100%)
  const [percentTriggers, setPercentTriggers] = useState<number[]>(() => {
    if (Array.isArray(reminderRaw.percentTriggers) && reminderRaw.percentTriggers.length > 0) {
      return reminderRaw.percentTriggers
        .map((n: any) => Math.min(100, Math.max(1, Number(n) || 1)))
        .sort((a: number, b: number) => a - b);
    }
    return [20, 30, 50, 80, 100];
  });

  // Custom % input toggle
  const [showCustomInput, setShowCustomInput] = useState<boolean>(false);
  const [customPercentInput, setCustomPercentInput] = useState<string>('');
  const [expandedRepeatMilestone, setExpandedRepeatMilestone] = useState<number | null>(null);

  // Repeat Cadence: none, 5%, 10%, 2d, 3d
  const [repeatMode, setRepeatMode] = useState<'none' | 'percent-5' | 'percent-10' | 'days-2' | 'days-3'>(() => {
    if (reminderRaw.repeatMode === 'none') return 'none';
    if (reminderRaw.repeatMode === 'days') {
      return Number(reminderRaw.repeatDaysInterval) === 3 ? 'days-3' : 'days-2';
    }
    return Number(reminderRaw.repeatIntervalPercent) === 10 ? 'percent-10' : 'percent-5';
  });
  const [milestoneRepeatOffsets, setMilestoneRepeatOffsets] = useState<Record<string, number>>(
    reminderRaw.milestoneRepeatOffsets && typeof reminderRaw.milestoneRepeatOffsets === 'object' ? reminderRaw.milestoneRepeatOffsets : {}
  );

  // Multi-Channel Delivery Flags
  const [inAppEnabled, setInAppEnabled] = useState<boolean>(reminderRaw.inAppEnabled !== false);
  const [whatsappEnabled, setWhatsappEnabled] = useState<boolean>(reminderRaw.whatsappEnabled === true);
  const [emailEnabled, setEmailEnabled] = useState<boolean>(reminderRaw.emailEnabled === true);
  const [smsEnabled, setSmsEnabled] = useState<boolean>(reminderRaw.smsEnabled === true);

  // Lead Time Days (Days before final expiry)
  const [inAppDaysBefore, setInAppDaysBefore] = useState<number>(
    Number.isInteger(Number(reminderRaw.inAppDaysBefore)) ? Number(reminderRaw.inAppDaysBefore) : (Number(reminderRaw.daysBefore) || 3)
  );
  const [whatsappDaysBefore, setWhatsappDaysBefore] = useState<number>(
    Number.isInteger(Number(reminderRaw.whatsappDaysBefore)) ? Number(reminderRaw.whatsappDaysBefore) : (Number(reminderRaw.daysBefore) || 3)
  );
  const [emailDaysBefore, setEmailDaysBefore] = useState<number>(
    Number.isInteger(Number(reminderRaw.emailDaysBefore)) ? Number(reminderRaw.emailDaysBefore) : (Number(reminderRaw.daysBefore) || 3)
  );
  const [smsDaysBefore, setSmsDaysBefore] = useState<number>(
    Number.isInteger(Number(reminderRaw.smsDaysBefore)) ? Number(reminderRaw.smsDaysBefore) : (Number(reminderRaw.daysBefore) || 1)
  );

  const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>(() => Array.isArray(reminderRaw.targetFeatureIds) ? reminderRaw.targetFeatureIds : (pricing?.subscriptionFeatureCatalog || []).filter((item: any) => item?.enabled === true).map((item: any) => String(item.id)));

  // 9 Explicit Monitored Scopes
  const [scopes, setScopes] = useState<MasterMonitoredScopes>(() => {
    const raw = reminderRaw.targetScopes || {};
    return {
      whatsappPackages: raw.whatsappPackages !== undefined ? raw.whatsappPackages === true : true,
      emailPackages: raw.emailPackages !== undefined ? raw.emailPackages === true : true,
      smsPackages: raw.smsPackages !== undefined ? raw.smsPackages === true : true,
      cvPackages: raw.cvPackages !== undefined ? raw.cvPackages === true : true,
      jobPackages: raw.jobPackages !== undefined ? raw.jobPackages === true : (raw.jobSlots !== false),
      urgentFeaturedJobs: raw.urgentFeaturedJobs !== undefined ? raw.urgentFeaturedJobs === true : true,
      adCampaignsPlcSic: raw.adCampaignsPlcSic !== undefined ? raw.adCampaignsPlcSic === true : (raw.campaigns !== false),
      earlyAccessPass: raw.earlyAccessPass !== undefined ? raw.earlyAccessPass === true : (raw.earlyAccess !== false),
      employerSubscriptions: raw.employerSubscriptions !== undefined ? raw.employerSubscriptions === true : (raw.subscriptions !== false)
    };
  });

  // Collapsible Sections to keep UI clean and to-the-point
  const [isTemplateOpen, setIsTemplateOpen] = useState<boolean>(false);
  const [isSimulationOpen, setIsSimulationOpen] = useState<boolean>(false);

  // Auto-send Usage Summary & Renewal Controls
  const [autoSendUsageSummary, setAutoSendUsageSummary] = useState<boolean>(reminderRaw.autoSendUsageSummary !== false);
  const [includeRenewalMessage, setIncludeRenewalMessage] = useState<boolean>(reminderRaw.includeRenewalMessage !== false);
  const [includeRenewalLink, setIncludeRenewalLink] = useState<boolean>(reminderRaw.includeRenewalLink !== false);
  const [renewalMessageMode, setRenewalMessageMode] = useState<'combined' | 'separate'>(
    reminderRaw.renewalMessageMode === 'separate' ? 'separate' : 'combined'
  );
  const [renewalPath, setRenewalPath] = useState<string>(
    typeof reminderRaw.renewalPath === 'string' && reminderRaw.renewalPath.trim()
      ? reminderRaw.renewalPath.trim()
      : '/dashboard?tab=subscription'
  );

  // Template State (Combined/Default + Expiry + Usage + Renewal)
  const [activeTemplateTab, setActiveTemplateTab] = useState<'combined' | 'expiry' | 'usage' | 'renewal'>('combined');
  const [templateSubject, setTemplateSubject] = useState<string>(
    reminderRaw.templateSubject || DEFAULT_TEMPLATE_SUBJECT
  );
  const [templateBody, setTemplateBody] = useState<string>(
    reminderRaw.templateBody || DEFAULT_TEMPLATE_BODY
  );
  const [expiryTemplateSubject, setExpiryTemplateSubject] = useState<string>(
    reminderRaw.expiryTemplateSubject || DEFAULT_EXPIRY_TEMPLATE_SUBJECT
  );
  const [expiryTemplateBody, setExpiryTemplateBody] = useState<string>(
    reminderRaw.expiryTemplateBody || DEFAULT_EXPIRY_TEMPLATE_BODY
  );
  const [usageTemplateSubject, setUsageTemplateSubject] = useState<string>(
    reminderRaw.usageTemplateSubject || DEFAULT_USAGE_TEMPLATE_SUBJECT
  );
  const [usageTemplateBody, setUsageTemplateBody] = useState<string>(
    reminderRaw.usageTemplateBody || DEFAULT_USAGE_TEMPLATE_BODY
  );
  const [renewalTemplateSubject, setRenewalTemplateSubject] = useState<string>(
    reminderRaw.renewalTemplateSubject || DEFAULT_RENEWAL_TEMPLATE_SUBJECT
  );
  const [renewalTemplateBody, setRenewalTemplateBody] = useState<string>(
    reminderRaw.renewalTemplateBody || DEFAULT_RENEWAL_TEMPLATE_BODY
  );
  const [templatePreset, setTemplatePreset] = useState<string>(() => {
    const currentSubject = reminderRaw.templateSubject || DEFAULT_TEMPLATE_SUBJECT;
    const currentBody = reminderRaw.templateBody || DEFAULT_TEMPLATE_BODY;
    return MASTER_REMINDER_TEMPLATE_PRESETS.find(item => item.subject === currentSubject && item.body === currentBody)?.id || 'custom';
  });

  // Save, Simulation & Live Test State
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [isDispatchingLive, setIsDispatchingLive] = useState<boolean>(false);
  const [expiryGatewayProviders, setExpiryGatewayProviders] = useState<{ SMS: string; WhatsApp: string; Email: string }>(() => ({
    SMS: reminderRaw.providers?.SMS || 'configured',
    WhatsApp: reminderRaw.providers?.WhatsApp || 'configured',
    Email: reminderRaw.providers?.Email || 'configured'
  }));
  const [expiryGatewaySaving, setExpiryGatewaySaving] = useState(false);
  const [expiryGatewayNotice, setExpiryGatewayNotice] = useState('');
  const saveExpiryGatewayProviders = async () => {
    if (!canManagePricing || expiryGatewaySaving) return;
    setExpiryGatewaySaving(true);
    setExpiryGatewayNotice('');
    try {
      const result = await api.pricing.updateExpiryReminderProviders(expiryGatewayProviders);
      if (!result?.success) throw new Error(result?.message || 'Could not save expiry reminder gateways.');
      setExpiryGatewayNotice('Saving channel switches and gateway settings…');
      const channelsSaved = await handleSaveEngine();
      if (!channelsSaved) throw new Error('Gateway settings were saved, but channel switches could not be confirmed. Please review the Master Rule Engine save error.');
      setExpiryGatewayNotice('Subscription expiry reminder channel switches and gateways saved.');
    } catch (error: any) {
      setExpiryGatewayNotice(error?.message || 'Could not save expiry reminder gateways.');
    } finally {
      setExpiryGatewaySaving(false);
    }
  };

  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [simulationReport, setSimulationReport] = useState<any>(null);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  // Sync state if external pricing updates
  useEffect(() => {
    if (!pricing?.subscriptionReminderSettings) return;
    const s = pricing.subscriptionReminderSettings;
    setExpiryGatewayProviders({ SMS: s.providers?.SMS || 'configured', WhatsApp: s.providers?.WhatsApp || 'configured', Email: s.providers?.Email || 'configured' });
    setEngineEnabled(s.enabled !== false);
    if (s.automationProfile) setAutomationProfile(s.automationProfile);
    if (Array.isArray(s.percentTriggers) && s.percentTriggers.length > 0) {
      setPercentTriggers(s.percentTriggers.map((n: any) => Math.min(100, Math.max(1, Number(n) || 1))).sort((a: number, b: number) => a - b));
    }
    if (s.milestoneRepeatOffsets && typeof s.milestoneRepeatOffsets === 'object') setMilestoneRepeatOffsets(s.milestoneRepeatOffsets);
    if (Array.isArray(s.targetFeatureIds)) setSelectedFeatureIds(s.targetFeatureIds);
    else if (Array.isArray(pricing?.subscriptionFeatureCatalog)) setSelectedFeatureIds(pricing.subscriptionFeatureCatalog.filter((item: any) => item?.enabled === true).map((item: any) => String(item.id)));
    if (s.inAppDaysBefore) setInAppDaysBefore(Number(s.inAppDaysBefore));
    if (s.whatsappDaysBefore) setWhatsappDaysBefore(Number(s.whatsappDaysBefore));
    if (s.emailDaysBefore) setEmailDaysBefore(Number(s.emailDaysBefore));
    if (s.smsDaysBefore) setSmsDaysBefore(Number(s.smsDaysBefore));
    if (s.inAppEnabled !== undefined) setInAppEnabled(s.inAppEnabled);
    if (s.whatsappEnabled !== undefined) setWhatsappEnabled(s.whatsappEnabled);
    if (s.emailEnabled !== undefined) setEmailEnabled(s.emailEnabled);
    if (s.smsEnabled !== undefined) setSmsEnabled(s.smsEnabled);

    if (s.targetScopes) {
      const raw = s.targetScopes;
      setScopes({
        whatsappPackages: raw.whatsappPackages !== undefined ? raw.whatsappPackages === true : true,
        emailPackages: raw.emailPackages !== undefined ? raw.emailPackages === true : true,
        smsPackages: raw.smsPackages !== undefined ? raw.smsPackages === true : true,
        cvPackages: raw.cvPackages !== undefined ? raw.cvPackages === true : true,
        jobPackages: raw.jobPackages !== undefined ? raw.jobPackages === true : (raw.jobSlots !== false),
        urgentFeaturedJobs: raw.urgentFeaturedJobs !== undefined ? raw.urgentFeaturedJobs === true : true,
        adCampaignsPlcSic: raw.adCampaignsPlcSic !== undefined ? raw.adCampaignsPlcSic === true : (raw.campaigns !== false),
        earlyAccessPass: raw.earlyAccessPass !== undefined ? raw.earlyAccessPass === true : (raw.earlyAccess !== false),
        employerSubscriptions: raw.employerSubscriptions !== undefined ? raw.employerSubscriptions === true : (raw.subscriptions !== false)
      });
    }
    if (s.autoSendUsageSummary !== undefined) setAutoSendUsageSummary(s.autoSendUsageSummary !== false);
    if (s.includeRenewalMessage !== undefined) setIncludeRenewalMessage(s.includeRenewalMessage !== false);
    if (s.includeRenewalLink !== undefined) setIncludeRenewalLink(s.includeRenewalLink !== false);
    if (s.renewalMessageMode === 'separate' || s.renewalMessageMode === 'combined') setRenewalMessageMode(s.renewalMessageMode);
    if (typeof s.renewalPath === 'string' && s.renewalPath.trim()) setRenewalPath(s.renewalPath.trim());
    if (s.templateSubject) setTemplateSubject(s.templateSubject);
    if (s.templateBody) setTemplateBody(s.templateBody);
    if (s.expiryTemplateSubject) setExpiryTemplateSubject(s.expiryTemplateSubject);
    if (s.expiryTemplateBody) setExpiryTemplateBody(s.expiryTemplateBody);
    if (s.usageTemplateSubject) setUsageTemplateSubject(s.usageTemplateSubject);
    if (s.usageTemplateBody) setUsageTemplateBody(s.usageTemplateBody);
    if (s.renewalTemplateSubject) setRenewalTemplateSubject(s.renewalTemplateSubject);
    if (s.renewalTemplateBody) setRenewalTemplateBody(s.renewalTemplateBody);
    const matchingTemplate = MASTER_REMINDER_TEMPLATE_PRESETS.find(item => item.subject === (s.templateSubject || DEFAULT_TEMPLATE_SUBJECT) && item.body === (s.templateBody || DEFAULT_TEMPLATE_BODY));
    setTemplatePreset(matchingTemplate?.id || 'custom');
  }, [pricing]);

  // Apply Automation Profile
  const handleApplyProfile = (profile: AutomationProfile) => {
    setAutomationProfile(profile);
    if (profile === 'auto-pilot') {
      setPercentTriggers([20, 30, 50, 80, 100]);
      setMilestoneRepeatOffsets({ '20': 10, '30': 10, '50': 10, '80': 10, '100': 0 });
      setRepeatMode('percent-10');
      setInAppEnabled(true);
      setEmailEnabled(true);
      setWhatsappEnabled(true);
      setSmsEnabled(false);
      setInAppDaysBefore(3);
      setWhatsappDaysBefore(3);
      setEmailDaysBefore(3);
      setSmsDaysBefore(1);
      setScopes(DEFAULT_SCOPES);
    } else if (profile === 'high-urgency') {
      setPercentTriggers([20, 40, 60, 80, 95, 100]);
      setMilestoneRepeatOffsets({ '20': 5, '40': 5, '60': 5, '80': 5, '95': 5, '100': 0 });
      setRepeatMode('percent-5');
      setInAppEnabled(true);
      setEmailEnabled(true);
      setWhatsappEnabled(true);
      setSmsEnabled(true);
      setInAppDaysBefore(5);
      setWhatsappDaysBefore(5);
      setEmailDaysBefore(5);
      setSmsDaysBefore(2);
      setScopes(DEFAULT_SCOPES);
    } else if (profile === 'balanced') {
      setPercentTriggers([50, 80, 100]);
      setMilestoneRepeatOffsets({ '50': 0, '80': 0, '100': 0 });
      setRepeatMode('none');
      setInAppEnabled(true);
      setEmailEnabled(true);
      setWhatsappEnabled(false);
      setSmsEnabled(false);
      setInAppDaysBefore(3);
      setEmailDaysBefore(3);
      setScopes(DEFAULT_SCOPES);
    }
  };

  // Toggle single milestone
  const toggleMilestone = (val: number) => {
    setAutomationProfile('custom');
    if (percentTriggers.includes(val) && expandedRepeatMilestone === val) setExpandedRepeatMilestone(null);
    setPercentTriggers((prev) => {
      if (prev.includes(val)) {
        if (prev.length === 1) return prev; // Keep at least one
        return prev.filter((p) => p !== val).sort((a, b) => a - b);
      }
      return [...prev, val].sort((a, b) => a - b);
    });
  };

  // Add custom milestone
  const handleAddCustomPercent = () => {
    const parsed = parseInt(customPercentInput.trim(), 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= 100) {
      if (!percentTriggers.includes(parsed)) {
        setAutomationProfile('custom');
        setPercentTriggers((prev) => [...prev, parsed].sort((a, b) => a - b));
        setMilestoneRepeatOffsets((prev) => ({ ...prev, [String(parsed)]: 0 }));
      }
      setExpandedRepeatMilestone(parsed);
      setCustomPercentInput('');
      setShowCustomInput(false);
    }
  };

  // Toggle monitored scope
  const toggleScope = (key: keyof MasterMonitoredScopes) => {
    setScopes((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const selectAllScopes = () => setScopes(DEFAULT_SCOPES);
  const clearAllScopes = () => {
    setScopes({
      whatsappPackages: false,
      emailPackages: false,
      smsPackages: false,
      cvPackages: false,
      jobPackages: false,
      urgentFeaturedJobs: false,
      adCampaignsPlcSic: false,
      earlyAccessPass: false,
      employerSubscriptions: false
    });
  };

  const activeScopesCount = useMemo(() => {
    return Object.values(scopes).filter(Boolean).length;
  }, [scopes]);

  // Insert token into message
  const insertToken = (token: string) => {
    const suffix = ` {{${token}}}`;
    if (activeTemplateTab === 'expiry') setExpiryTemplateBody((prev) => prev + suffix);
    else if (activeTemplateTab === 'usage') setUsageTemplateBody((prev) => prev + suffix);
    else if (activeTemplateTab === 'renewal') setRenewalTemplateBody((prev) => prev + suffix);
    else setTemplateBody((prev) => prev + suffix);
  };

  // Simulation Counts
  const simulationMetrics = useMemo(() => {
    const totalCommercialEntities = users.length + ads.length + jobs.length;
    let nearExpiry = 0;
    let atMilestone = 0;
    const now = Date.now();

    users.forEach((u) => {
      if (u.plan === 'Premium' || u.membershipStatus === 'Active') {
        if (u.expiryDate) {
          const expMs = new Date(u.expiryDate.replace(' ', 'T')).getTime();
          const actMs = u.activationDate ? new Date(u.activationDate.replace(' ', 'T')).getTime() : (expMs - 30 * 86400000);
          const totalDuration = Math.max(1, expMs - actMs);
          const elapsed = Math.max(0, now - actMs);
          const pct = Math.min(100, Math.floor((elapsed / totalDuration) * 100));
          if (pct >= 50) atMilestone++;
          const daysLeft = (expMs - now) / 86400000;
          if (daysLeft > 0 && daysLeft <= 3) nearExpiry++;
        }
      }
    });

    return {
      totalCommercialEntities,
      atMilestone,
      nearExpiry
    };
  }, [users, ads, jobs]);

  const handleSafeSimulation = async () => {
    if (!canManagePricing) return;
    setIsSimulating(true);
    setSimulationReport(null);
    setDispatchError(null);
    try {
      const result = await api.pricing.simulateReminder();
      if (!result?.success || result.previewOnly !== true) throw new Error(result?.message || 'Simulation could not be completed.');
      setSimulationReport(result);
    } catch (error: any) {
      setDispatchError(error?.message || 'Could not run safe simulation.');
    } finally { setIsSimulating(false); }
  };

  // Live Test Dispatch
  const handleTestDispatchNow = async () => {
    if (!canManagePricing) return;
    if (!window.confirm('This action runs a real reminder dispatch and may send In-App, Email, WhatsApp or SMS notifications to eligible users. Continue only if you intend to send live messages.')) return;
    setIsDispatchingLive(true);
    setDispatchNotice(null);
    setDispatchError(null);
    try {
      const res = await api.pricing.dispatchReminder({
        scope: 'all-scheduled',
        channels: {
          inApp: inAppEnabled,
          whatsapp: whatsappEnabled,
          email: emailEnabled,
          sms: smsEnabled
        }
      });
      if (res?.success) {
        setDispatchNotice(res.message || 'Master Rule Engine evaluated and live test reminder tick dispatched.');
      } else {
        setDispatchError(res?.message || 'Server returned an error executing rule test dispatch.');
      }
    } catch (err: any) {
      setDispatchError(err?.message || 'Network error triggering live test dispatch.');
    } finally {
      setIsDispatchingLive(false);
    }
  };

  // Save Settings
  const handleSaveEngine = async () => {
    if (!canManagePricing) return;
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(false);

    try {
      const anyChannelActive = inAppEnabled || whatsappEnabled || emailEnabled || smsEnabled;
      const savedMilestoneOffsets = Object.fromEntries(percentTriggers.map((pct) => [String(pct), Math.min(50, Math.max(0, Number(milestoneRepeatOffsets[String(pct)] ?? (repeatMode === 'percent-10' ? 10 : repeatMode === 'percent-5' ? 5 : 0)) || 0))]));
      const hasMilestoneRepeats = Object.values(savedMilestoneOffsets).some((offset) => Number(offset) > 0);
      // Per-milestone offsets are the single source of truth; the former global repeat controls are removed.
      const computedRepeatMode = hasMilestoneRepeats ? 'percent' : 'none';
      const computedRepeatPercent = 5;
      const computedRepeatDays = 2;

      const payload = {
        subscriptionReminderSettings: {
          ...reminderRaw,
          enabled: engineEnabled && anyChannelActive,
          automationProfile,
          daysBefore: inAppDaysBefore,
          inAppEnabled,
          inAppDaysBefore,
          whatsappEnabled,
          whatsappDaysBefore,
          emailEnabled,
          emailDaysBefore,
          smsEnabled,
          smsDaysBefore,
          percentTriggers,
          // Usage milestones are percentage consumed; scheduler thresholds are percentage remaining.
          // Example: 20% used maps to 80% remaining. 100% used uses the normal expiry-date reminder.
          emailPercentRemaining: emailEnabled ? percentTriggers.map((value) => 100 - value).filter((value) => value > 0) : [],
          whatsappPercentRemaining: whatsappEnabled ? percentTriggers.map((value) => 100 - value).filter((value) => value > 0) : [],
          smsPercentRemaining: smsEnabled ? percentTriggers.map((value) => 100 - value).filter((value) => value > 0) : [],
          repeatMode: computedRepeatMode,
          repeatIntervalPercent: computedRepeatPercent,
          repeatDaysInterval: computedRepeatDays,
          milestoneRepeatOffsets: savedMilestoneOffsets,
          targetFeatureIds: selectedFeatureIds,
          targetScopes: {
            whatsappPackages: scopes.whatsappPackages,
            emailPackages: scopes.emailPackages,
            smsPackages: scopes.smsPackages,
            cvPackages: scopes.cvPackages,
            jobPackages: scopes.jobPackages,
            urgentFeaturedJobs: scopes.urgentFeaturedJobs,
            adCampaignsPlcSic: scopes.adCampaignsPlcSic,
            earlyAccessPass: scopes.earlyAccessPass,
            employerSubscriptions: scopes.employerSubscriptions,
            // Maintain backward-compatible aliases:
            subscriptions: scopes.employerSubscriptions,
            campaigns: scopes.adCampaignsPlcSic,
            jobSlots: scopes.jobPackages,
            earlyAccess: scopes.earlyAccessPass
          },
          autoSendUsageSummary,
          includeRenewalMessage,
          includeRenewalLink,
          renewalMessageMode,
          renewalPath: renewalPath.trim() || '/dashboard?tab=subscription',
          templateSubject,
          templateBody,
          expiryTemplateSubject,
          expiryTemplateBody,
          usageTemplateSubject,
          usageTemplateBody,
          renewalTemplateSubject,
          renewalTemplateBody
        }
      };

      const result = await api.pricing.update(payload);
      if (result?.success) {
        setSaveSuccess(true);
        onUpdatePricing?.(result.pricing);
        setTimeout(() => setSaveSuccess(false), 4500);
        return true;
      } else {
        setSaveError(result?.message || 'Failed to save Master Rule Engine configuration.');
        return false;
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Network error saving Master Rule Engine configuration.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3.5 text-white">
      {/* Top Banner & Quick Controls */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-indigo-500/30 rounded-2xl p-3.5 sm:p-4 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
                <Zap className="w-3 h-3 text-amber-400" />
                <span>Central Automated Engine</span>
              </div>
              <span
                className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                  engineEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {engineEnabled ? '● Engine Active' : '○ Engine Paused'}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                {activeScopesCount}/9 Scopes Monitored
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-black text-white">
              Master Expiry & Usage Rules
            </h3>
            <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
              Set usage thresholds and expiry reminders for alert packages, CV services, job quotas, priority listings and ad campaigns from one place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canManagePricing}
              onClick={() => setEngineEnabled(!engineEnabled)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer flex items-center gap-1.5 ${
                engineEnabled
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-600'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{engineEnabled ? 'Engine ON' : 'Engine OFF'}</span>
            </button>
            <button
              type="button"
              disabled={!canManagePricing || isSaving}
              onClick={handleSaveEngine}
              className="min-h-[36px] px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black border border-amber-400 shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className={`w-3.5 h-3.5 ${isSaving ? 'animate-spin' : ''}`} />
              <span>{isSaving ? 'Saving...' : 'Save Master Rules'}</span>
            </button>
          </div>
        </div>


        {/* Subscription expiry reminder gateway routing belongs with the Master Rules. */}
        <section className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black text-white">Subscription Expiry Reminder Gateways</h4>
              <p className="text-[10px] text-slate-400 mt-1">Reminder timing, channel eligibility and usage milestones remain controlled by this Master Engine.</p>
            </div>
            <span className="text-[9px] font-bold text-amber-200">Master Rules</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { key: 'SMS', label: 'SMS', enabled: smsEnabled, setEnabled: setSmsEnabled },
              { key: 'WhatsApp', label: 'WhatsApp', enabled: whatsappEnabled, setEnabled: setWhatsappEnabled },
              { key: 'Email', label: 'Email', enabled: emailEnabled, setEnabled: setEmailEnabled }
            ] as const).map(channel => (
              <div key={channel.key} className="rounded-lg border border-slate-700 bg-slate-950/80 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-white">{channel.label} Reminder</span>
                  <button type="button" role="switch" aria-checked={channel.enabled} aria-label={`Enable ${channel.label} expiry reminders`} disabled={!canManagePricing || expiryGatewaySaving} onClick={() => channel.setEnabled(!channel.enabled)} className={`rounded-lg px-3 py-1 text-[10px] font-black border disabled:opacity-40 ${channel.enabled ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-900 text-slate-400 border-slate-700'}`}>{channel.enabled ? 'ON' : 'OFF'}</button>
                </div>
                <label className="block text-[10px] text-slate-300">
                  {channel.label} Provider
                  <select value={expiryGatewayProviders[channel.key]} disabled={!canManagePricing || expiryGatewaySaving || !channel.enabled} onChange={event => setExpiryGatewayProviders(prev => ({ ...prev, [channel.key]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-[10px] text-white disabled:opacity-40">
                    {(channel.key === 'SMS' ? [['configured', 'Use configured gateway'], ['android-sim', 'Android SIM Gateway'], ['twilio', 'Twilio SMS']] : channel.key === 'WhatsApp' ? [['configured', 'Use configured gateway'], ['meta-cloud', 'Meta Cloud'], ['twilio', 'Twilio'], ['qr-gateway', 'QR Gateway']] : [['configured', 'Use configured gateway'], ['resend', 'Resend'], ['sendgrid', 'SendGrid']]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9px] text-slate-400">Turn SMS, WhatsApp and Email reminders ON/OFF independently. Save also stores the channel switches; package prices and quotas are unchanged.</span>
            <button type="button" disabled={!canManagePricing || expiryGatewaySaving} onClick={saveExpiryGatewayProviders} className="rounded-lg bg-amber-400 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-40">{expiryGatewaySaving ? 'Saving…' : 'Save Channels & Gateways'}</button>
          </div>
          {expiryGatewayNotice && <p role="status" className="text-[10px] text-emerald-300">{expiryGatewayNotice}</p>}
        </section>

        {/* Usage alerts summary: live auto-send controls, renewal link settings, and quick template editor access. */}
        <section aria-label="Usage Alerts Summary" className="mt-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black text-white">Usage Alerts Summary &amp; Auto-Send Renewal</h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Automatically sends quota/usage percentage and expiry alerts with optional renewal message and direct renewal link.</p>
            </div>
            <span className={`text-[10px] font-bold ${engineEnabled && autoSendUsageSummary ? 'text-emerald-300' : 'text-slate-400'}`}>
              {engineEnabled && autoSendUsageSummary ? 'Auto-Send Active' : 'Paused'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
            <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSendUsageSummary}
                disabled={!canManagePricing}
                onChange={e => setAutoSendUsageSummary(e.target.checked)}
                className="accent-emerald-400 shrink-0"
              />
              <span className="font-semibold text-slate-200">Auto-send Usage Alerts</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRenewalMessage}
                disabled={!canManagePricing}
                onChange={e => setIncludeRenewalMessage(e.target.checked)}
                className="accent-emerald-400 shrink-0"
              />
              <span className="font-semibold text-slate-200">Auto Renewal Message</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRenewalLink}
                disabled={!canManagePricing}
                onChange={e => setIncludeRenewalLink(e.target.checked)}
                className="accent-amber-400 shrink-0"
              />
              <span className="font-semibold text-slate-200">Attach Renewal Link</span>
            </label>
            <select
              aria-label="Reminder and renewal message format"
              value={renewalMessageMode}
              disabled={!canManagePricing}
              onChange={e => setRenewalMessageMode(e.target.value === 'separate' ? 'separate' : 'combined')}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-[11px] font-semibold text-white"
            >
              <option value="combined">Combined (1 message w/ link)</option>
              <option value="separate">Separate (Alert + Renewal msg)</option>
            </select>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="flex-1 text-[10px] text-slate-300">
              Renewal Page Link / Path (auto-attached as clickable link or URL)
              <input
                type="text"
                value={renewalPath}
                disabled={!canManagePricing}
                onChange={e => setRenewalPath(e.target.value)}
                placeholder="/dashboard?tab=subscription"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setIsTemplateOpen(true);
                setTimeout(() => document.getElementById('master-rule-template')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
              }}
              className="sm:mt-4 rounded-lg border border-indigo-400/50 bg-indigo-500/20 hover:bg-indigo-500/30 px-3 py-2 text-[11px] font-bold text-indigo-100 whitespace-nowrap cursor-pointer"
            >
              Edit Message Templates
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 tabular-nums">
            {percentTriggers.length ? percentTriggers.map(value => <span key={value} className="rounded-md border border-indigo-400/30 bg-slate-950 px-2 py-1 text-[10px] font-bold text-indigo-200">{value}% used ({100 - value}% left)</span>) : <span className="text-[10px] text-slate-500">No usage milestones configured.</span>}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
            {[
              { label: "In-App", enabled: inAppEnabled, days: inAppDaysBefore },
              { label: "SMS", enabled: smsEnabled, days: smsDaysBefore },
              { label: "WhatsApp", enabled: whatsappEnabled, days: whatsappDaysBefore },
              { label: "Email", enabled: emailEnabled, days: emailDaysBefore }
            ].map(channel => <div key={channel.label} className="rounded-lg border border-slate-800 bg-slate-950 p-2">
              <div className="text-[10px] font-bold text-white">{channel.label}: <span className={channel.enabled ? "text-emerald-300" : "text-slate-500"}>{channel.enabled ? "ON" : "OFF"}</span></div>
              <div className="mt-0.5 text-[9px] text-slate-500">{channel.enabled ? `Expiry: ${channel.days} day(s) before` : "No expiry reminders"}</div>
            </div>)}
          </div>
        </section>

        {/* Subscription expiry and renewal campaign preparation belongs with the Master Engine. */}
        <section aria-label="Subscription Expiry and Renewal Actions" className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black text-white">Subscription Expiry &amp; Renewal Actions</h4>
              <p className="mt-1 text-[10px] text-slate-400">
                Auto mode: <strong className="text-slate-200">{renewalMessageMode === 'separate' ? 'Separate Alert + Renewal message' : 'Combined single message'}</strong>
                {' · '}Renewal link: <strong className="text-slate-200">{includeRenewalLink ? 'Attached' : 'Off'}</strong>. You can also prepare manual broadcast drafts below before sending.
              </p>
            </div>
            <span className="text-[9px] font-bold text-amber-200">Master Rules</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!engineEnabled || !(smsEnabled || whatsappEnabled || emailEnabled)} onClick={() => { window.sessionStorage.setItem('master-expiry-pending-campaign', 'expiry'); window.dispatchEvent(new CustomEvent('master-expiry-prepare-campaign', { detail: { action: 'expiry' } })); onSwitchToBroadcast?.(); }} className="rounded-lg bg-amber-400 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-40 cursor-pointer">Prepare Expiry Reminder</button>
            <button type="button" onClick={() => { window.sessionStorage.setItem('master-expiry-pending-campaign', 'renewal'); window.dispatchEvent(new CustomEvent('master-expiry-prepare-campaign', { detail: { action: 'renewal' } })); onSwitchToBroadcast?.(); }} className="rounded-lg bg-emerald-400 px-3 py-2 text-[10px] font-black text-slate-950 cursor-pointer">Prepare Renewal Message</button>
          </div>
        </section>

        {/* Save Notifications */}
        {saveSuccess && (
          <div className="mt-3 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Master Rule Engine configuration authoritatively saved and applied to all packages.</span>
          </div>
        )}
        {saveError && (
          <div className="mt-3 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}
      </div>

      {/* QUICK NAVIGATION: each step links to the next part of the same rule workflow */}
      <nav aria-label="Master rules setup steps" className="rounded-2xl border border-slate-700 bg-slate-950/90 p-2.5 sm:p-3 space-y-2 sticky top-2 z-20 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">Setup guide · follow in order</span>
          <span className="text-[10px] text-slate-500">Changes are saved together at the end</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {[
            { id: 'master-rule-profile', number: '1', label: 'Choose a mode', detail: 'Start here' },
            { id: 'master-rule-services', number: '2', label: 'Select services', detail: `${activeScopesCount}/9 selected` },
            { id: 'master-rule-usage', number: '3', label: 'Set usage rules', detail: `${percentTriggers.length} milestones` },
            { id: 'master-rule-channels', number: '4', label: 'Choose channels', detail: `${[inAppEnabled && 'In-App', whatsappEnabled && 'WhatsApp', emailEnabled && 'Email', smsEnabled && 'SMS'].filter(Boolean).length} active` },
            { id: 'master-rule-template', number: '5', label: 'Message template', detail: 'Optional' }
          ].map((step) => (
            <a key={step.id} href={`#${step.id}`} className="min-h-[54px] rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 hover:border-indigo-400/60 px-2 py-2 flex items-center gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-400">
              <span className="w-6 h-6 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center justify-center text-[10px] font-black shrink-0">{step.number}</span>
              <span className="min-w-0"><span className="block text-[10px] font-bold text-white leading-tight">{step.label}</span><span className="block text-[9px] text-slate-500 mt-0.5">{step.detail}</span></span>
            </a>
          ))}
        </div>
      </nav>

      {/* STEP 1: ONE-CLICK AUTOMATION PRESETS */}
      <div id="master-rule-profile" className="scroll-mt-28 bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h4 className="text-xs sm:text-sm font-black text-white">
              1. Automation Mode
            </h4>
          </div>
          <span className="text-[10px] text-slate-400">Choose one preset first; it fills the settings in Steps 3 and 4. You can adjust them afterwards.</span>
        </div>

        <div className="space-y-2">
          <label htmlFor="master-automation-profile" className="block text-[10px] font-bold text-slate-300">Selected mode: <span className="text-amber-300">{automationProfile === 'auto-pilot' ? 'Autopilot' : automationProfile === 'high-urgency' ? 'High Urgent Alert' : automationProfile === 'balanced' ? 'Standard Balance' : 'Custom Tailor'}</span></label>
          <select
            id="master-automation-profile"
            value={automationProfile}
            disabled={!canManagePricing}
            onChange={(event) => {
              const next = event.target.value as AutomationProfile;
              if (next === 'custom') setAutomationProfile('custom');
              else handleApplyProfile(next);
            }}
            className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-white"
          >
            <option value="auto-pilot">Autopilot (Recommended)</option>
            <option value="high-urgency">High Urgent Alert</option>
            <option value="balanced">Standard Balance</option>
            <option value="custom">Custom Tailor (edit settings manually)</option>
          </select>
          <p className="text-[10px] text-slate-400">Preset select karne se recommended thresholds, repeat aur channels load honge. Custom Tailor mein current settings edit kar sakte hain.</p>
        </div>
        <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[10px] leading-relaxed text-amber-100/80">
          <strong className="text-amber-300">How presets work:</strong> selecting a preset replaces the current milestone, repeat, channel and monitored-service selections. Choose Custom Tailored to edit your own combination.
        </p>
      </div>

      {/* STEP 2: MONITORED COMMERCIAL SCOPES */}
      <div id="master-rule-services" className="scroll-mt-28 bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-purple-400" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-white">
                2. Monitored Services
              </h4>
              <p className="text-[10px] text-slate-400">
                Only selected services are checked by this engine. This does not change package prices or activate a service.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canManagePricing}
              onClick={selectAllScopes}
              className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 text-[10px] font-bold border border-purple-500/40 cursor-pointer"
            >
              Select All (9 Scopes)
            </button>
            <button
              type="button"
              disabled={!canManagePricing}
              onClick={clearAllScopes}
              className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-400 text-[10px] font-bold border border-slate-800 cursor-pointer"
            >
              Clear All
            </button>
          </div>
        </div>

        {/* 9 Scopes Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {/* 1. WhatsApp Packages */}
          <div
            onClick={() => canManagePricing && toggleScope('whatsappPackages')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.whatsappPackages
                ? 'bg-emerald-950/30 border-emerald-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">WhatsApp Packages</span>
                <span className="text-[10px] text-slate-400 block truncate">WhatsApp alert packages</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.whatsappPackages}
              className="accent-emerald-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 2. Email Packages */}
          <div
            onClick={() => canManagePricing && toggleScope('emailPackages')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.emailPackages
                ? 'bg-sky-950/30 border-sky-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Mail className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">Email Packages</span>
                <span className="text-[10px] text-slate-400 block truncate">Email alert packages</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.emailPackages}
              className="accent-sky-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 3. SMS Packages */}
          <div
            onClick={() => canManagePricing && toggleScope('smsPackages')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.smsPackages
                ? 'bg-indigo-950/30 border-indigo-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Smartphone className="w-4 h-4 text-indigo-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">SMS Packages</span>
                <span className="text-[10px] text-slate-400 block truncate">SMS alert packages</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.smsPackages}
              className="accent-indigo-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 4. CV Packages */}
          <div
            onClick={() => canManagePricing && toggleScope('cvPackages')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.cvPackages
                ? 'bg-amber-950/30 border-amber-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">CV Search &amp; Downloads</span>
                <span className="text-[10px] text-slate-400 block truncate">CV search and download packages</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.cvPackages}
              className="accent-amber-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 5. Job Posting Packages */}
          <div
            onClick={() => canManagePricing && toggleScope('jobPackages')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.jobPackages
                ? 'bg-teal-950/30 border-teal-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Briefcase className="w-4 h-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">Job Posting Packages</span>
                <span className="text-[10px] text-slate-400 block truncate">Job posting quota and standard packages</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.jobPackages}
              className="accent-teal-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 6. Urgent & Featured Jobs */}
          <div
            onClick={() => canManagePricing && toggleScope('urgentFeaturedJobs')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.urgentFeaturedJobs
                ? 'bg-rose-950/30 border-rose-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Flame className="w-4 h-4 text-rose-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">Urgent &amp; Featured Jobs</span>
                <span className="text-[10px] text-slate-400 block truncate">Urgent and featured job listings</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.urgentFeaturedJobs}
              className="accent-rose-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 7. PLC & SIC Ad Campaigns */}
          <div
            onClick={() => canManagePricing && toggleScope('adCampaignsPlcSic')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.adCampaignsPlcSic
                ? 'bg-orange-950/30 border-orange-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="w-4 h-4 text-orange-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">PLC &amp; SIC Ad Campaigns</span>
                <span className="text-[10px] text-slate-400 block truncate">PLC and SIC ad campaigns</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.adCampaignsPlcSic}
              className="accent-orange-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 8. Early Access Pass */}
          <div
            onClick={() => canManagePricing && toggleScope('earlyAccessPass')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.earlyAccessPass
                ? 'bg-yellow-950/30 border-yellow-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-4 h-4 text-yellow-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">Early Access Job Pass</span>
                <span className="text-[10px] text-slate-400 block truncate">Early Access job pass (24 hours early)</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.earlyAccessPass}
              className="accent-yellow-400 shrink-0 pointer-events-none"
            />
          </div>

          {/* 9. Employer Subscriptions */}
          <div
            onClick={() => canManagePricing && toggleScope('employerSubscriptions')}
            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
              scopes.employerSubscriptions
                ? 'bg-violet-950/30 border-violet-500/50 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-violet-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white text-xs block truncate">Employer Subscriptions</span>
                <span className="text-[10px] text-slate-400 block truncate">Employer memberships and subscriptions</span>
              </div>
            </div>
            <input
              type="checkbox"
              readOnly
              checked={scopes.employerSubscriptions}
              className="accent-violet-400 shrink-0 pointer-events-none"
            />
          </div>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3 space-y-2">
          <div className="text-xs font-black text-white">Individual subscription services</div>
          <p className="text-[10px] text-slate-400">Select the exact enabled services from the Admin Subscription Feature Catalog. Only checked services are monitored; an empty selection disables catalog-specific reminders.</p>
          {(pricing?.subscriptionFeatureCatalog || []).filter((item: any) => item?.enabled === true).map((item: any) => {
            const id = String(item.id || '');
            const checked = selectedFeatureIds.includes(id);
            return <label key={id} className="flex items-center gap-2 text-xs text-slate-300 py-1"><input type="checkbox" disabled={!canManagePricing} checked={checked} onChange={() => setSelectedFeatureIds(prev => checked ? prev.filter(value => value !== id) : [...prev, id])} className="accent-indigo-400" /><span>{String(item.label || id)}</span><span className="ml-auto text-[9px] text-slate-500">{id}</span></label>;
          })}
          {!(pricing?.subscriptionFeatureCatalog || []).some((item: any) => item?.enabled === true) && <div className="text-[10px] text-slate-500">No enabled catalog entries found. The existing 9 service scopes remain available.</div>}
        </div>
      </div>

      {/* STEP 3: USAGE MILESTONE TRIGGERS & REPEAT CADENCE */}
      <div id="master-rule-usage" className="scroll-mt-28 bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-amber-400" />
            <h4 className="text-xs sm:text-sm font-black text-white">
              3. Usage Thresholds & Repeat Reminders
            </h4>
          </div>
          <span className="text-[10px] text-slate-400 font-mono">
            {percentTriggers.join('% • ')}% Active
          </span>
        </div>

        {/* Milestone Buttons Bar */}
        <div className="space-y-2">
          <label className="text-[11px] font-bold text-slate-300">
            Select a usage percentage. Custom percentages appear here immediately and remain visible after saving.
          </label>
          <div className="flex flex-wrap items-start gap-2">
            {Array.from(new Set([20, 25, 30, 40, 50, 60, 75, 80, 90, 100, ...percentTriggers])).sort((a, b) => a - b).map((preset) => {
              const isActive = percentTriggers.includes(preset);
              const repeatOffset = Math.min(50, Math.max(0, Number(milestoneRepeatOffsets[String(preset)] ?? (repeatMode === 'percent-10' ? 10 : repeatMode === 'percent-5' ? 5 : 0)) || 0));
              const isExpanded = expandedRepeatMilestone === preset;
              return (
                <div key={preset} className="flex flex-col items-start gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => toggleMilestone(preset)}
                      aria-pressed={isActive}
                      className={`min-h-[32px] px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                        isActive
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-black shadow-sm'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      {isActive && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      <span>{preset}%</span>
                    </button>
                    {isActive && (
                      <button
                        type="button"
                        disabled={!canManagePricing}
                        aria-label={`Configure repeat reminder for ${preset}% milestone`}
                        aria-expanded={isExpanded}
                        title={`Set additional usage repeat for ${preset}%`}
                        onClick={() => setExpandedRepeatMilestone(isExpanded ? null : preset)}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                          isExpanded
                            ? 'bg-indigo-500 text-white border-indigo-400'
                            : 'bg-indigo-950/70 text-indigo-300 border-indigo-500/40 hover:bg-indigo-900'
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {isActive && isExpanded && (
                    <div className="w-52 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-2.5 space-y-2">
                      <div className="text-[10px] font-black text-indigo-200">{preset}% milestone repeat</div>
                      <div className="text-[10px] text-slate-300">Send the next reminder after this much additional quota usage:</div>
                      <div className="flex flex-wrap gap-1">
                        {[0, 5, 10, 15, 20, 25, 50].map((offset) => (
                          <button
                            key={offset}
                            type="button"
                            disabled={!canManagePricing}
                            onClick={() => {
                              setAutomationProfile('custom');
                              setMilestoneRepeatOffsets((prev) => ({ ...prev, [String(preset)]: offset }));
                            }}
                            className={`px-2 py-1 rounded-md border text-[10px] font-bold ${
                              repeatOffset === offset
                                ? 'bg-indigo-400 text-slate-950 border-indigo-300'
                                : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-indigo-400'
                            }`}
                          >
                            {offset === 0 ? 'Once' : `+${offset}%`}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                        Custom offset (0–50%)
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={1}
                          disabled={!canManagePricing}
                          value={repeatOffset}
                          onChange={(event) => {
                            const value = event.target.value === '' ? 0 : Math.min(50, Math.max(0, Number(event.target.value) || 0));
                            setAutomationProfile('custom');
                            setMilestoneRepeatOffsets((prev) => ({ ...prev, [String(preset)]: value }));
                          }}
                          className="w-16 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-right text-white"
                        />
                      </label>
                      <p className="text-[9px] text-slate-500">0% = one alert only. Example: +10% sends another reminder at 10% more usage after this milestone.</p>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Custom % Button */}
            {!showCustomInput ? (
              <button
                type="button"
                disabled={!canManagePricing}
                onClick={() => setShowCustomInput(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-950 border border-dashed border-slate-700 hover:border-slate-500 text-slate-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Custom %</span>
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={100}
                  placeholder="%"
                  value={customPercentInput}
                  onChange={(e) => setCustomPercentInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCustomPercent()}
                  className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-amber-500 text-xs font-mono text-center text-white"
                  autoFocus
                />
                <button
                  type="button"
                  disabled={!canManagePricing || !customPercentInput.trim() || Number(customPercentInput) < 1 || Number(customPercentInput) > 100}
                  onClick={handleAddCustomPercent}
                  className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setShowCustomInput(false)}
                  className="px-2 py-1 text-slate-400 text-xs hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          <p className="text-[10px] text-emerald-300">Selected: {percentTriggers.map((pct) => `${pct}%`).join(' • ')}. Added thresholds appear as buttons above; use the adjacent + button to set their repeat offset. Click “Save Master Rules” to persist changes.</p>
        </div>

        {/* Visual Progress Bar */}
        <div className="space-y-1 pt-1">
          <div className="relative w-full h-3 bg-slate-950 rounded-full border border-slate-800 overflow-hidden">
            <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500 opacity-30 w-full" />
            {percentTriggers.map((pct) => (
              <div
                key={pct}
                style={{ left: `${Math.min(98, Math.max(2, pct))}%` }}
                className="absolute top-0 bottom-0 w-1 bg-amber-400 shadow-sm"
                title={`Notification trigger at ${pct}%`}
              />
            ))}
          </div>
        </div>

        {/* One repeat control per selected milestone; replaces duplicate global and lower repeat controls. */}
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3 space-y-1.5">
          <div className="text-[11px] font-bold text-indigo-200">Per-Milestone Repeat · Additional Quota Usage</div>
          <p className="text-[10px] text-slate-400">Each selected percentage has its own + button. Configure repeat from that milestone; the same setting controls the follow-up reminder, so there is no duplicate global repeat option.</p>
          <div className="text-[10px] text-slate-300">{percentTriggers.length} active milestones · {percentTriggers.filter((pct) => Number(milestoneRepeatOffsets[String(pct)] || 0) > 0).length} configured to repeat.</div>
        </div>
      </div>

      {/* STEP 4: MULTI-CHANNEL SELECTION */}
      <div id="master-rule-channels" className="scroll-mt-28 bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-sky-400" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-white">
                4. Notification Channels & Expiry Timing
              </h4>
              <p className="text-[10px] text-slate-400">
                These are the delivery channels for the selected usage and expiry rules. Turn on only the channels you want.
              </p>
            </div>
          </div>
          <span className="text-[10px] text-slate-400 font-mono">
            {[inAppEnabled && 'In-App', whatsappEnabled && 'WhatsApp', emailEnabled && 'Email', smsEnabled && 'SMS'].filter(Boolean).join(' • ') || 'None Selected'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {/* Channel 1: In-App Alerts */}
          <div
            className={`rounded-2xl border transition-all p-3 space-y-2.5 ${
              inAppEnabled
                ? 'bg-slate-950 border-amber-500/40 shadow-sm'
                : 'bg-slate-950/50 border-slate-800/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className={`w-4 h-4 ${inAppEnabled ? 'text-amber-400' : 'text-slate-500'}`} />
                <div>
                  <span className="text-xs font-bold text-white block">In-App Dashboard Alerts</span>
                  <span className="text-[10px] text-slate-400 block">In-app notification</span>
                </div>
              </div>
              <button
                type="button"
                disabled={!canManagePricing}
                onClick={() => setInAppEnabled(!inAppEnabled)}
                className={`px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  inAppEnabled
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {inAppEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* ONLY SHOWN WHEN IN-APP IS SELECTED */}
            {inAppEnabled && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 animate-fadeIn text-xs">
                <span className="text-[11px] text-slate-300 font-medium">Pre-expiry notice lead time:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 5, 7].map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => setInAppDaysBefore(days)}
                      className={`px-2 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        inAppDaysBefore === days
                          ? 'bg-amber-500 text-slate-950 font-black'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-500 ml-0.5">before</span>
                </div>
              </div>
            )}
          </div>

          {/* Channel 2: WhatsApp Alerts */}
          <div
            className={`rounded-2xl border transition-all p-3 space-y-2.5 ${
              whatsappEnabled
                ? 'bg-slate-950 border-emerald-500/40 shadow-sm'
                : 'bg-slate-950/50 border-slate-800/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <MessageCircle className={`w-4 h-4 ${whatsappEnabled ? 'text-emerald-400' : 'text-slate-500'}`} />
                <div>
                  <span className="text-xs font-bold text-white block">WhatsApp Automated Message</span>
                  <span className="text-[10px] text-slate-400 block">WhatsApp Cloud API or Twilio</span>
                </div>
              </div>
              <button
                type="button"
                disabled={!canManagePricing}
                onClick={() => setWhatsappEnabled(!whatsappEnabled)}
                className={`px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  whatsappEnabled
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {whatsappEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* ONLY SHOWN WHEN WHATSAPP IS SELECTED */}
            {whatsappEnabled && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 animate-fadeIn text-xs">
                <span className="text-[11px] text-slate-300 font-medium">Pre-expiry notice lead time:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 5, 7].map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => setWhatsappDaysBefore(days)}
                      className={`px-2 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        whatsappDaysBefore === days
                          ? 'bg-emerald-500 text-slate-950 font-black'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-500 ml-0.5">before</span>
                </div>
              </div>
            )}
          </div>

          {/* Channel 3: Email Notifications */}
          <div
            className={`rounded-2xl border transition-all p-3 space-y-2.5 ${
              emailEnabled
                ? 'bg-slate-950 border-sky-500/40 shadow-sm'
                : 'bg-slate-950/50 border-slate-800/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className={`w-4 h-4 ${emailEnabled ? 'text-sky-400' : 'text-slate-500'}`} />
                <div>
                  <span className="text-xs font-bold text-white block">Email Direct Notifications</span>
                  <span className="text-[10px] text-slate-400 block">Email inbox alert (SMTP / SendGrid / Resend)</span>
                </div>
              </div>
              <button
                type="button"
                disabled={!canManagePricing}
                onClick={() => setEmailEnabled(!emailEnabled)}
                className={`px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  emailEnabled
                    ? 'bg-sky-400 text-slate-950 border-sky-300'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {emailEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* ONLY SHOWN WHEN EMAIL IS SELECTED */}
            {emailEnabled && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 animate-fadeIn text-xs">
                <span className="text-[11px] text-slate-300 font-medium">Pre-expiry notice lead time:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 5, 7].map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => setEmailDaysBefore(days)}
                      className={`px-2 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        emailDaysBefore === days
                          ? 'bg-sky-400 text-slate-950 font-black'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-500 ml-0.5">before</span>
                </div>
              </div>
            )}
          </div>

          {/* Channel 4: SMS Alerts */}
          <div
            className={`rounded-2xl border transition-all p-3 space-y-2.5 ${
              smsEnabled
                ? 'bg-slate-950 border-indigo-500/40 shadow-sm'
                : 'bg-slate-950/50 border-slate-800/80'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className={`w-4 h-4 ${smsEnabled ? 'text-indigo-400' : 'text-slate-500'}`} />
                <div>
                  <span className="text-xs font-bold text-white block">Direct SMS Blast</span>
                  <span className="text-[10px] text-slate-400 block">Direct mobile SMS alert</span>
                </div>
              </div>
              <button
                type="button"
                disabled={!canManagePricing}
                onClick={() => setSmsEnabled(!smsEnabled)}
                className={`px-3 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  smsEnabled
                    ? 'bg-indigo-500 text-slate-950 border-indigo-400'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {smsEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* ONLY SHOWN WHEN SMS IS SELECTED */}
            {smsEnabled && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 animate-fadeIn text-xs">
                <span className="text-[11px] text-slate-300 font-medium">Pre-expiry notice lead time:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 5].map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => setSmsDaysBefore(days)}
                      className={`px-2 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        smsDaysBefore === days
                          ? 'bg-indigo-500 text-slate-950 font-black'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-500 ml-0.5">before</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* STEP 5: EDITABLE MESSAGE TEMPLATES (Combined / Expiry / Usage / Renewal) + LIVE PREVIEW */}
      <div id="master-rule-template" className="scroll-mt-28 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <button
          type="button"
          onClick={() => setIsTemplateOpen(!isTemplateOpen)}
          className="w-full p-3.5 sm:p-4 flex items-center justify-between text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-white">
                5. Editable Expiry, Usage &amp; Renewal Templates
              </h4>
              <p className="text-[10px] text-slate-400 truncate max-w-lg">
                Mode: {renewalMessageMode === 'separate' ? 'Separate Alert + Renewal' : 'Combined Digest'} · Preview: {templateSubject}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] text-amber-400 font-bold hidden sm:inline">
              {isTemplateOpen ? 'Click to Collapse' : 'Click to Edit Templates'}
            </span>
            {isTemplateOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </div>
        </button>

        {isTemplateOpen && (() => {
          const currentSubject = activeTemplateTab === 'expiry'
            ? expiryTemplateSubject
            : activeTemplateTab === 'usage'
            ? usageTemplateSubject
            : activeTemplateTab === 'renewal'
            ? renewalTemplateSubject
            : templateSubject;
          const currentBody = activeTemplateTab === 'expiry'
            ? expiryTemplateBody
            : activeTemplateTab === 'usage'
            ? usageTemplateBody
            : activeTemplateTab === 'renewal'
            ? renewalTemplateBody
            : templateBody;
          const updateSubject = (val: string) => {
            if (activeTemplateTab === 'expiry') setExpiryTemplateSubject(val);
            else if (activeTemplateTab === 'usage') setUsageTemplateSubject(val);
            else if (activeTemplateTab === 'renewal') setRenewalTemplateSubject(val);
            else { setTemplatePreset('custom'); setTemplateSubject(val); }
          };
          const updateBody = (val: string) => {
            if (activeTemplateTab === 'expiry') setExpiryTemplateBody(val);
            else if (activeTemplateTab === 'usage') setUsageTemplateBody(val);
            else if (activeTemplateTab === 'renewal') setRenewalTemplateBody(val);
            else { setTemplatePreset('custom'); setTemplateBody(val); }
          };
          const resetCurrent = () => {
            if (activeTemplateTab === 'expiry') { setExpiryTemplateSubject(DEFAULT_EXPIRY_TEMPLATE_SUBJECT); setExpiryTemplateBody(DEFAULT_EXPIRY_TEMPLATE_BODY); }
            else if (activeTemplateTab === 'usage') { setUsageTemplateSubject(DEFAULT_USAGE_TEMPLATE_SUBJECT); setUsageTemplateBody(DEFAULT_USAGE_TEMPLATE_BODY); }
            else if (activeTemplateTab === 'renewal') { setRenewalTemplateSubject(DEFAULT_RENEWAL_TEMPLATE_SUBJECT); setRenewalTemplateBody(DEFAULT_RENEWAL_TEMPLATE_BODY); }
            else { setTemplatePreset('general'); setTemplateSubject(DEFAULT_TEMPLATE_SUBJECT); setTemplateBody(DEFAULT_TEMPLATE_BODY); }
          };
          const sampleRenewalUrl = /^https?:\/\//i.test(renewalPath.trim())
            ? renewalPath.trim()
            : `https://hybrid-job-portal.vercel.app${renewalPath.trim().startsWith('/') ? renewalPath.trim() : '/' + (renewalPath.trim() || 'dashboard?tab=subscription')}`;
          const sampleVars: Record<string, string> = {
            user_name: 'Ahmed Khan',
            portal_name: 'CareerPak',
            package_name: 'SMS Alert Monthly Package',
            usage_percent: '80',
            remaining_percent: '20',
            days_elapsed: '24',
            days_remaining: '6',
            expiry_date: '2026-12-26',
            used_quota: '800',
            total_quota: '1,000',
            remaining_quota: '200 messages',
            renewal_url: sampleRenewalUrl
          };
          const renderPreview = (raw: string) =>
            String(raw || '').replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, k) => sampleVars[k] ?? `{{${k}}}`);
          let previewBody = renderPreview(currentBody);
          if (includeRenewalLink && !previewBody.includes(sampleRenewalUrl)) {
            previewBody += `\n\nRenew now: ${sampleRenewalUrl}`;
          }
          return (
            <div className="p-3.5 sm:p-4 pt-3 border-t border-slate-800/80 space-y-3 text-xs">
              {/* Template Category Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2.5">
                {[
                  { id: 'combined' as const, label: 'Combined / Default' },
                  { id: 'expiry' as const, label: 'Expiry Reminder' },
                  { id: 'usage' as const, label: 'Usage Quota Alert' },
                  { id: 'renewal' as const, label: 'Renewal Message' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTemplateTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      activeTemplateTab === tab.id
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-950 border border-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Clickable Variable Token Inserters */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Click variable to insert into current message body:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { token: 'user_name', label: 'User Name' },
                    { token: 'package_name', label: 'Package' },
                    { token: 'usage_percent', label: 'Used %' },
                    { token: 'remaining_percent', label: 'Remaining %' },
                    { token: 'days_elapsed', label: 'Days Elapsed' },
                    { token: 'days_remaining', label: 'Days Left' },
                    { token: 'expiry_date', label: 'Expiry Date' },
                    { token: 'used_quota', label: 'Used Quota' },
                    { token: 'total_quota', label: 'Total Quota' },
                    { token: 'remaining_quota', label: 'Left Quota' },
                    { token: 'renewal_url', label: 'Renewal Link' },
                    { token: 'portal_name', label: 'Portal' }
                  ].map((item) => (
                    <button
                      key={item.token}
                      type="button"
                      disabled={!canManagePricing}
                      onClick={() => insertToken(item.token)}
                      className="px-2 py-1 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-500/40 text-indigo-300 font-mono text-[10px] font-bold cursor-pointer transition-all"
                    >
                      + {`{{${item.token}}}`}
                    </button>
                  ))}
                </div>
              </div>

              {activeTemplateTab === 'combined' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Reusable template preset</label>
                  <select value={templatePreset} onChange={(event) => {
                    const preset = MASTER_REMINDER_TEMPLATE_PRESETS.find(item => item.id === event.target.value);
                    setTemplatePreset(event.target.value);
                    if (preset) { setTemplateSubject(preset.subject); setTemplateBody(preset.body); }
                  }} disabled={!canManagePricing} className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs">
                    {MASTER_REMINDER_TEMPLATE_PRESETS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                    <option value="custom">Custom / Current Template</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Subject / Title ({activeTemplateTab}):
                </label>
                <input
                  type="text"
                  disabled={!canManagePricing}
                  value={currentSubject}
                  onChange={(e) => updateSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-semibold text-xs focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-300">
                    Message Body ({activeTemplateTab}):
                  </label>
                  <button
                    type="button"
                    onClick={resetCurrent}
                    className="text-[10px] text-amber-400 hover:text-amber-300 cursor-pointer font-bold"
                  >
                    Reset to Default
                  </button>
                </div>
                <textarea
                  rows={5}
                  disabled={!canManagePricing}
                  value={currentBody}
                  onChange={(e) => updateBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-amber-500 leading-relaxed"
                />
              </div>

              {/* Live Preview Box */}
              <div className="rounded-xl border border-emerald-500/30 bg-slate-950 p-3 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Live Sample Preview</div>
                <div className="text-xs font-bold text-white">{renderPreview(currentSubject)}</div>
                <pre className="whitespace-pre-wrap text-[11px] text-slate-300 font-sans leading-relaxed">{previewBody}</pre>
              </div>
            </div>
          );
        })()}
      </div>

      {/* STEP 6: BOTTOM ACTION BAR & SIMULATION AUDIT */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300">
              <Sparkles className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <span className="text-xs font-bold text-white block">
                Live Simulation: {simulationMetrics.totalCommercialEntities} Commercial Accounts Active
              </span>
              <span className="text-[10px] text-slate-400 block">
                {simulationMetrics.atMilestone} at &gt;=50% utilization • {simulationMetrics.nearExpiry} near final expiry (&lt;=3 days)
              </span>
              <span className="text-[10px] text-emerald-300 block">Preview only: simulation does not send messages. “Run Test Dispatch Now” is a separate live-send action.</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canManagePricing || isSimulating}
              onClick={handleSafeSimulation}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold border border-indigo-500 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isSimulating ? 'animate-spin' : ''}`} />
              <span>{isSimulating ? 'Simulating...' : 'Run Safe Simulation'}</span>
            </button>
            <button
              type="button"
              disabled={!canManagePricing || isDispatchingLive}
              onClick={handleTestDispatchNow}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className={`w-3.5 h-3.5 ${isDispatchingLive ? 'animate-spin' : ''}`} />
              <span>{isDispatchingLive ? 'Evaluating...' : 'Run Test Dispatch Now'}</span>
            </button>
            <button
              type="button"
              disabled={!canManagePricing || isSaving}
              onClick={handleSaveEngine}
              className="min-h-[38px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black border border-emerald-400 shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className={`w-4 h-4 ${isSaving ? 'animate-spin' : ''}`} />
              <span>{isSaving ? 'Saving Master Rules...' : 'Save & Apply All Rules'}</span>
            </button>
          </div>
        </div>

        {simulationReport && (
          <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs space-y-1">
            <div className="font-black text-indigo-200">Safe server-side simulation — preview only</div>
            <div className="text-slate-200">Scanned {simulationReport.scannedAccounts} accounts • {simulationReport.eligibleReminderGroups} eligible reminder groups</div>
            <div className="text-slate-300">Email: {simulationReport.channelCounts?.email || 0} • WhatsApp: {simulationReport.channelCounts?.whatsapp || 0} • SMS: {simulationReport.channelCounts?.sms || 0} • In-App: {simulationReport.channelCounts?.inApp || 0}</div>
            <div className="text-[10px] text-emerald-300">No message sent and no quota reserved.</div>
          </div>
        )}
        {dispatchNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs font-bold flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{dispatchNotice}</span>
          </div>
        )}
        {dispatchError && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2 animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{dispatchError}</span>
          </div>
        )}
      </div>
    </div>
  );
};
