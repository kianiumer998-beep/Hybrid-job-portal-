import React, { useState, useEffect } from 'react';
import {
  Megaphone,
  Mail,
  MessageCircle,
  Smartphone,
  Bell,
  Send,
  Users,
  CheckCircle2,
  Clock,
  Sparkles,
  FileText,
  Eye,
  Layers,
  Search,
  Filter,
  Info,
  AlertCircle,
  ShieldCheck,
  Lock,
  Trash2,
  RefreshCw,
  X,
  ExternalLink
} from 'lucide-react';
import { Subscriber, UserAccount, AdminFeatureFlags, Job } from '../../types/job';
import { Advertisement } from '../../types/ad';
import {
  BroadcastCampaign,
  CommunicationProviderConfig,
  SafeCommunicationProviderConfig,
  UpdateCommunicationProviderPayload,
  EmailProviderType,
  WhatsAppProviderType
} from '../../types/adminSuite';
import { api } from '../../services/api';
import { AdminBulkNotificationTool } from './AdminBulkNotificationTool';
import { UnifiedNotificationSchedulerPanel } from './UnifiedNotificationSchedulerPanel';
import { CentralHistoryAuditPanel } from './CentralHistoryAuditPanel';

interface AdminBroadcastCenterProps {
  campaigns?: BroadcastCampaign[];
  users?: UserAccount[];
  subscribers?: Subscriber[];
  jobs?: Job[];
  ads?: Advertisement[];
  commConfig?: CommunicationProviderConfig;
  featureFlags?: AdminFeatureFlags;
  isLoading?: boolean;
  loadError?: string | null;
  migrationError?: string | null;
  onSendCampaign?: (newCampaign: Partial<BroadcastCampaign>) => Promise<{ success: boolean; campaign?: BroadcastCampaign; error?: string } | boolean | void> | void;
  onCampaignUpdated?: (campaign: BroadcastCampaign) => void;
  onUpdateCommConfig?: (updated: CommunicationProviderConfig) => void;
  onRefreshCampaigns?: () => void;
  initialTab?: 'compose' | 'history' | 'templates' | 'providers' | 'phone-otp' | 'sms-history' | 'communication-consent' | 'transactional' | 'central-history';
  lockedChannel?: 'Email' | 'WhatsApp' | 'SMS';
  hideProvidersTab?: boolean;
  embedded?: boolean;
}

export const AdminBroadcastCenter: React.FC<AdminBroadcastCenterProps> = ({
  campaigns = [],
  users = [],
  subscribers = [],
  jobs = [],
  ads = [],
  commConfig,
  featureFlags,
  isLoading = false,
  loadError = null,
  migrationError = null,
  onSendCampaign,
  onCampaignUpdated,
  onUpdateCommConfig,
  onRefreshCampaigns,
  initialTab,
  lockedChannel,
  hideProvidersTab = false,
  embedded = false
}) => {
  const safeCampaigns = Array.isArray(campaigns) ? campaigns : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeSubscribers = Array.isArray(subscribers) ? subscribers : [];
  const safeJobs = Array.isArray(jobs) ? jobs : [];
  const safeAds = Array.isArray(ads) ? ads : [];

  const [campaignList, setCampaignList] = useState<BroadcastCampaign[]>(safeCampaigns);
  const resolvedInitialTab = hideProvidersTab && initialTab === 'providers' ? 'compose' : (initialTab || 'compose');
  const [activeTab, setActiveTab] = useState<'compose' | 'history' | 'templates' | 'providers' | 'phone-otp' | 'sms-history' | 'communication-consent' | 'transactional' | 'central-history' | 'bulk' | 'recipients' | 'subscribers' | 'schedule'>(resolvedInitialTab);
  const [recipientCampaignId, setRecipientCampaignId] = useState<string>('');
  const [subscriberSegmentTab, setSubscriberSegmentTab] = useState<'subscription' | 'renewal'>('subscription');
  const [recipientStatusFilter, setRecipientStatusFilter] = useState<'ALL' | 'Sent' | 'Delivered' | 'Failed' | 'WaitingForProvider' | 'Dispatching' | 'Queued'>('ALL');
  const [recipientHistory, setRecipientHistory] = useState<any[]>([]);
  const [manualWhatsAppSessionRows, setManualWhatsAppSessionRows] = useState<any[]>([]);
  const [manualWhatsAppSessionLoading, setManualWhatsAppSessionLoading] = useState(false);
  const [manualWhatsAppSessionIndex, setManualWhatsAppSessionIndex] = useState(0);
  const [manualWhatsAppSessionPaused, setManualWhatsAppSessionPaused] = useState(false);
  const [manualWhatsAppAutoNext, setManualWhatsAppAutoNext] = useState(false);
  const [recipientPage, setRecipientPage] = useState(1);
  const [recipientTotal, setRecipientTotal] = useState(0);
  const [recipientSummary, setRecipientSummary] = useState<any>(null);
  const [recipientHistoryLoading, setRecipientHistoryLoading] = useState(false);
  const [recipientHistoryError, setRecipientHistoryError] = useState('');
  const [recipientHistoryNotice, setRecipientHistoryNotice] = useState('');
  const [recipientRetryBusy, setRecipientRetryBusy] = useState(false);
  const [recipientPrepareBusy, setRecipientPrepareBusy] = useState(false);
  const [resendDialogOpen, setResendDialogOpen] = useState(false);
  const [resendScope, setResendScope] = useState<'all' | 'selected'>('all');
  const [resendSelectedChannels, setResendSelectedChannels] = useState<Array<'Email' | 'WhatsApp' | 'SMS'>>([]);
  const [activeResendOperationId, setActiveResendOperationId] = useState<string | null>(null);
  const [activeResendChannels, setActiveResendChannels] = useState<Array<'Email' | 'WhatsApp' | 'SMS'>>([]);
  const [whatsappOpenMode, setWhatsappOpenMode] = useState<'manual' | 'auto'>('manual');
  const [dispatchBusyId, setDispatchBusyId] = useState<string | null>(null);
  const [channelReadiness, setChannelReadiness] = useState<{
    email?: { ready: boolean; provider: string; reason?: string };
    whatsapp?: { ready: boolean; provider: string; reason?: string };
    sms?: { ready: boolean; provider: string; reason?: string };
  } | null>(null);
  const [scheduleDateTime, setScheduleDateTime] = useState('');
  const [scheduleRecurrence, setScheduleRecurrence] = useState<'once' | 'daily' | 'weekly' | 'monthly' | 'custom'>('once');
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState(1440);
  const [scheduleCampaignId, setScheduleCampaignId] = useState('');
  const [scheduleItems, setScheduleItems] = useState<any[]>([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [eventDelayMinutes, setEventDelayMinutes] = useState(0);
  const [smartReminderSettings, setSmartReminderSettings] = useState({ profileDelayHours: 24, cvDelayHours: 48 });
  const [smartReminderEvents, setSmartReminderEvents] = useState<any[]>([]);
  const [smartReminderSaving, setSmartReminderSaving] = useState(false);
  const [smartReminderRetrying, setSmartReminderRetrying] = useState<string | null>(null);
  const [scheduleSection, setScheduleSection] = useState<'unified' | 'auto-jobs' | 'reminders' | 'campaigns'>('unified');
  const [centralHistoryScheduleRequest, setCentralHistoryScheduleRequest] = useState<{ id: string; mode: 'edit' | 'duplicate'; token: number } | null>(null);
  const [showSmartReminderEvents, setShowSmartReminderEvents] = useState(false);
  const [smartReminderStatusFilter, setSmartReminderStatusFilter] = useState<'all' | 'pending' | 'failed' | 'sent' | 'cancelled'>('all');
  const [transactionalConfig, setTransactionalConfig] = useState<any>({ masterEnabled: false, events: {} });
  const [transactionalMasterSaving, setTransactionalMasterSaving] = useState(false);
  const [transactionalEventDefinitions, setTransactionalEventDefinitions] = useState<any[]>([]);
  const [transactionalHistory, setTransactionalHistory] = useState<any[]>([]);
  const [transactionalSelectedUsers, setTransactionalSelectedUsers] = useState<string[]>([]);
  const [transactionalTitle, setTransactionalTitle] = useState('');
  const [transactionalDescription, setTransactionalDescription] = useState('');
  const [transactionalPurpose, setTransactionalPurpose] = useState('service');
  const [transactionalSubject, setTransactionalSubject] = useState('');
  const [transactionalBody, setTransactionalBody] = useState('');
  const [transactionalChannels, setTransactionalChannels] = useState<Array<'Email' | 'WhatsApp' | 'SMS'>>(['Email']);
  const [transactionalProviders, setTransactionalProviders] = useState<any>({ Email: 'system', WhatsApp: 'system', SMS: 'system' });
  const [transactionalSendAt, setTransactionalSendAt] = useState('');
  const [transactionalTestMessage, setTransactionalTestMessage] = useState('This is a test message from Job Markaz.');
  const [transactionalTestRecipient, setTransactionalTestRecipient] = useState('');
  const [transactionalTestChannel, setTransactionalTestChannel] = useState<'Email' | 'WhatsApp' | 'SMS'>('Email');
  const [transactionalTestProvider, setTransactionalTestProvider] = useState('system');
  const [transactionalBusy, setTransactionalBusy] = useState(false);
  const [transactionalNotice, setTransactionalNotice] = useState('');
  const [transactionalError, setTransactionalError] = useState('');
  const [transactionalReport, setTransactionalReport] = useState<any>(null);
  const [transactionalUserSearch, setTransactionalUserSearch] = useState('');
  const [transactionalSection, setTransactionalSection] = useState<'events' | 'manual' | 'test' | 'history'>('events');
  const [transactionalEventSearch, setTransactionalEventSearch] = useState('');
  const [transactionalEventPurposeFilter, setTransactionalEventPurposeFilter] = useState('ALL');
  const [expandedTransactionalEvents, setExpandedTransactionalEvents] = useState<Record<string, boolean>>({});
  const [transactionalDeliveryMode, setTransactionalDeliveryMode] = useState<'now' | 'schedule'>('now');
  const [transactionalHistorySearch, setTransactionalHistorySearch] = useState('');
  const [transactionalHistoryStatusFilter, setTransactionalHistoryStatusFilter] = useState('ALL');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('ALL');
  const [historyChannelFilter, setHistoryChannelFilter] = useState('ALL');
  const [historySort, setHistorySort] = useState<'newest' | 'recipients' | 'failed'>('newest');
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientChannelFilter, setRecipientChannelFilter] = useState('ALL');
  const [showWhatsAppAssistedControls, setShowWhatsAppAssistedControls] = useState(false);
  const [templateSection, setTemplateSection] = useState<'saved' | 'editor' | 'starters'>('saved');
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState('ALL');
  const [templateChannelFilter, setTemplateChannelFilter] = useState('ALL');
  const [detailCampaign, setDetailCampaign] = useState<BroadcastCampaign | null>(null);
  const [detailRecipient, setDetailRecipient] = useState<{ recipient: any; campaign: BroadcastCampaign } | null>(null);
  const [detailAndroidSms, setDetailAndroidSms] = useState<any | null>(null);
  const [androidSmsHistorySearch, setAndroidSmsHistorySearch] = useState('');
  const [androidSmsHistoryCarrierFilter, setAndroidSmsHistoryCarrierFilter] = useState('ALL');
  const [recipientActionBusyId, setRecipientActionBusyId] = useState<string | null>(null);

  const extractCampaignReferences = (camp: BroadcastCampaign) => {
    const linkedIds = String(camp.linkedAdId || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const bodyText = String(camp.messageBody || '');
    const urlJobIds: string[] = [];
    const jobUrlRegex = /[?&]jobId=([^&#\s]+)/g;
    const canonicalJobUrlRegex = /\/jobs\/(?!category(?:\/|$)|city(?:\/|$))([^/?#\s]+)/g;
    let match: RegExpExecArray | null;
    const addDecodedJobReference = (raw: string) => {
      try { urlJobIds.push(decodeURIComponent(raw)); }
      catch { urlJobIds.push(raw); }
    };
    while ((match = jobUrlRegex.exec(bodyText)) !== null) {
      if (match[1]) addDecodedJobReference(match[1]);
    }
    while ((match = canonicalJobUrlRegex.exec(bodyText)) !== null) {
      if (match[1]) addDecodedJobReference(match[1]);
    }
    const allIds = Array.from(new Set([...linkedIds, ...urlJobIds]));
    const matchedJobs = allIds
      .map((id) => safeJobs.find((j) => String(j.id) === id || String(j.slug || '') === id))
      .filter((j): j is Job => Boolean(j));
    const matchedJobIds = new Set(matchedJobs.map((j) => String(j.id)));
    const matchedAds = allIds
      .map((id) => safeAds.find((a) => String(a.id) === id))
      .filter((a): a is Advertisement => Boolean(a));
    const matchedAdIds = new Set(matchedAds.map((a) => String(a.id)));
    const unresolvedIds = allIds.filter((id) => !matchedJobIds.has(id) && !matchedAdIds.has(id));
    return { matchedJobs, matchedAds, unresolvedIds };
  };

  const parseCategoryFilterEntries = (raw?: string): Array<{ key: string; value: string }> => {
    const value = String(raw || '').trim();
    if (!value || value === 'All Categories') return [];
    if (value.startsWith('{')) {
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return Object.entries(parsed)
            .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '' && (!Array.isArray(v) || v.length > 0))
            .map(([k, v]) => ({
              key: k,
              value: Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)
            }));
        }
      } catch {
        // Fallback to raw string below
      }
    }
    return [{ key: 'Filter', value }];
  };

  const personalizePreviewText = (text: string, recipientName?: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://jobmarkaz.pk';
    return String(text || '')
      .replace(/\{\{\s*candidate_name\s*\}\}/gi, String(recipientName || 'Candidate').trim() || 'Candidate')
      .replace(/\{\{\s*website_url\s*\}\}/gi, origin);
  };


  const loadTransactionalCenter = async () => {
    setTransactionalBusy(true); setTransactionalError('');
    try {
      const [settings, history] = await Promise.all([api.broadcasts.getTransactionalSettings(), api.broadcasts.getTransactionalMessages(100)]);
      if (!settings?.success) throw new Error(settings?.message || 'Transactional settings could not be loaded.');
      setTransactionalConfig(settings.config || { masterEnabled: false, events: {} });
      setTransactionalEventDefinitions(Array.isArray(settings.events) ? settings.events : []);
      if (history?.success) setTransactionalHistory(Array.isArray(history.messages) ? history.messages : []);
    } catch (error: any) { setTransactionalError(error?.message || 'Transactional Message Center could not be loaded.'); }
    finally { setTransactionalBusy(false); }
  };
  const saveTransactionalMaster = async (enabled: boolean) => {
    if (transactionalMasterSaving || transactionalBusy) return;
    const previousEnabled = transactionalConfig.masterEnabled === true;
    setTransactionalMasterSaving(true);
    setTransactionalError('');
    setTransactionalNotice('');
    setTransactionalConfig((p: any) => ({ ...p, masterEnabled: enabled }));
    try {
      // Fetch the latest saved config first so unsaved event-template edits are not
      // accidentally included when only the master switch is changed.
      const latest = await api.broadcasts.getTransactionalSettings();
      if (!latest?.success) throw new Error(latest?.message || 'Current settings could not be loaded.');
      const result = await api.broadcasts.updateTransactionalSettings({
        ...(latest.config || { events: {} }),
        masterEnabled: enabled
      });
      if (!result?.success) throw new Error(result?.message || 'Master switch could not be saved.');
      setTransactionalConfig((p: any) => ({
        ...p,
        masterEnabled: result.config?.masterEnabled === true
      }));
      setTransactionalNotice(`Transactional Master ${enabled ? 'ON' : 'OFF'} saved successfully.`);
    } catch (error: any) {
      setTransactionalConfig((p: any) => ({ ...p, masterEnabled: previousEnabled }));
      setTransactionalError(error?.message || 'Master switch save failed. Previous saved setting has been restored.');
    } finally {
      setTransactionalMasterSaving(false);
    }
  };
  const saveTransactionalSettings = async () => {
    setTransactionalBusy(true); setTransactionalError(''); setTransactionalNotice('');
    try {
      const result = await api.broadcasts.updateTransactionalSettings(transactionalConfig);
      if (!result?.success) throw new Error(result?.message || 'Settings could not be saved.');
      setTransactionalConfig(result.config || transactionalConfig);
      setTransactionalNotice('Transactional event templates and master switch saved.');
    } catch (error: any) { setTransactionalError(error?.message || 'Settings save failed.'); }
    finally { setTransactionalBusy(false); }
  };
  const submitTransactionalMessage = async () => {
    setTransactionalBusy(true); setTransactionalError(''); setTransactionalNotice(''); setTransactionalReport(null);
    try {
      const result = await api.broadcasts.createTransactionalMessage({
        title: transactionalTitle, description: transactionalDescription, purpose: transactionalPurpose,
        subject: transactionalSubject || transactionalTitle, messageBody: transactionalBody,
        channels: transactionalChannels, providers: transactionalProviders, selectedUserIds: transactionalSelectedUsers,
        ...(transactionalSendAt ? { sendAt: new Date(transactionalSendAt).toISOString() } : {})
      });
      if (!result?.success) throw new Error(result?.message || 'Message could not be processed.');
      setTransactionalNotice(result.message || 'Transactional message request accepted.');
      setTransactionalTitle(''); setTransactionalDescription(''); setTransactionalSubject(''); setTransactionalBody('');
      setTransactionalSendAt(''); setTransactionalSelectedUsers([]);
      const history = await api.broadcasts.getTransactionalMessages(100);
      if (history?.success) setTransactionalHistory(Array.isArray(history.messages) ? history.messages : []);
    } catch (error: any) { setTransactionalError(error?.message || 'Transactional message failed.'); }
    finally { setTransactionalBusy(false); }
  };
  const sendTransactionalTest = async () => {
    setTransactionalBusy(true); setTransactionalError(''); setTransactionalNotice('');
    try {
      const result = await api.broadcasts.sendTransactionalTest({ channel: transactionalTestChannel, provider: transactionalTestProvider, recipient: transactionalTestRecipient.trim(), message: transactionalTestMessage });
      if (!result?.success) throw new Error(result?.message || result?.result?.error || 'Test message failed.');
      setTransactionalNotice(result.message || 'Test message accepted by gateway.');
    } catch (error: any) { setTransactionalError(error?.message || 'Test message failed.'); }
    finally { setTransactionalBusy(false); }
  };
  const loadTransactionalReport = async (messageId: string) => {
    setTransactionalBusy(true); setTransactionalError('');
    try {
      const result = await api.broadcasts.getTransactionalMessageReport(messageId);
      if (!result?.success) throw new Error(result?.message || 'Report could not be loaded.');
      setTransactionalReport({ messageId, summary: result.summary, items: result.items || [] });
      const refreshedHistory = await api.broadcasts.getTransactionalMessages(100);
      if (refreshedHistory?.success) setTransactionalHistory(Array.isArray(refreshedHistory.messages) ? refreshedHistory.messages : []);
    } catch (error: any) { setTransactionalError(error?.message || 'Report could not be loaded.'); }
    finally { setTransactionalBusy(false); }
  };

  useEffect(() => {
    if (initialTab) {
      setActiveTab(hideProvidersTab && initialTab === 'providers' ? 'compose' : initialTab);
    }
  }, [initialTab, hideProvidersTab]);

  useEffect(() => {
    if (!recipientCampaignId && campaignList.length > 0) setRecipientCampaignId(campaignList[0].id);
  }, [campaignList, recipientCampaignId]);

  useEffect(() => { void handleLoadAudienceGroups(); }, []);
  useEffect(() => { void loadAutoSmsJobBroadcast(); }, []);

  useEffect(() => {
    api.broadcasts.getChannelReadiness()
      .then((res) => {
        if (res?.success && res.channels) {
          setChannelReadiness(res.channels);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!scheduleCampaignId) {
      const firstSchedulable = campaignList.find(camp => camp.status === 'Draft' || camp.status === 'Scheduled');
      if (firstSchedulable) setScheduleCampaignId(firstSchedulable.id);
    }
  }, [campaignList, scheduleCampaignId]);

  useEffect(() => {
    if (activeTab === 'templates') void loadSavedTemplates();
  }, [activeTab]);
  useEffect(() => { if (activeTab === 'transactional') void loadTransactionalCenter(); }, [activeTab]);


  useEffect(() => {
    if (activeTab !== 'schedule') return;
    let cancelled = false;
    setScheduleLoading(true);
    Promise.all([api.broadcasts.getSchedules(), api.broadcasts.getSmartNotificationSettings(), api.broadcasts.getSmartNotificationEvents()]).then(([schedules, settings, events]: any[]) => {
      if (cancelled) return;
      if (schedules?.success) setScheduleItems(Array.isArray(schedules.schedules) ? schedules.schedules : []);
      if (settings?.success && settings.settings) setSmartReminderSettings({ profileDelayHours: Number(settings.settings.profileDelayHours) || 24, cvDelayHours: Number(settings.settings.cvDelayHours) || 48 });
      if (events?.success) setSmartReminderEvents(Array.isArray(events.events) ? events.events : []);
    }).catch(() => {
      if (!cancelled) setScheduleNotice('Could not load scheduler data. Please check database connection and admin access.');
    }).finally(() => { if (!cancelled) setScheduleLoading(false); });


  return () => { cancelled = true; };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'recipients' || !recipientCampaignId) return;
    let cancelled = false;
    setRecipientHistoryLoading(true);
    setRecipientHistoryError('');
    Promise.all([
      api.broadcasts.getRecipientHistory(recipientCampaignId, recipientPage, 100, recipientStatusFilter),
      api.broadcasts.getRecipientSummary(recipientCampaignId)
    ]).then(([history, summary]) => {
      if (cancelled) return;
      if (!history?.success || !summary?.success) throw new Error(history?.message || summary?.message || 'Could not load recipient history.');
      setRecipientHistory(Array.isArray(history.items) ? history.items : []);
      setRecipientTotal(Number(history.total) || 0);
      setRecipientSummary(summary.summary || null);
    }).catch((err: any) => {
      if (!cancelled) setRecipientHistoryError(err?.message || 'Recipient history request failed.');
    }).finally(() => {
      if (!cancelled) setRecipientHistoryLoading(false);
    });
    return () => { cancelled = true; };
  }, [activeTab, recipientCampaignId, recipientPage, recipientStatusFilter]);

  // Channel Gating Statuses (Fail-closed: explicit true required)
  const emailEnabled = featureFlags?.enableEmailAlerts === true;
  const whatsappEnabled = featureFlags?.enableWhatsAppAlerts === true;
  const smsEnabled = featureFlags?.enableSmsAlerts === true;
  const multiChannelEnabled = emailEnabled || whatsappEnabled || smsEnabled;

  const [channel, setChannel] = useState<'Email' | 'WhatsApp' | 'SMS' | 'Push Notification' | 'Multi-Channel'>(
    lockedChannel || (multiChannelEnabled ? 'Multi-Channel' : 'SMS')
  );
  const [composeProviders, setComposeProviders] = useState<{ email: string; whatsapp: string; sms: string }>({ email: 'configured', whatsapp: 'configured', sms: 'configured' });
  const [selectedMultiChannels, setSelectedMultiChannels] = useState<Array<'Email' | 'WhatsApp' | 'SMS'>>(() => {
    const defaults: Array<'Email' | 'WhatsApp' | 'SMS'> = [];
    if (featureFlags?.enableEmailAlerts) defaults.push('Email');
    if (featureFlags?.enableWhatsAppAlerts) defaults.push('WhatsApp');
    if (featureFlags?.enableSmsAlerts) defaults.push('SMS');
    return defaults;
  });

  useEffect(() => {
    setSelectedMultiChannels((prev) => {
      const enabledPool: Array<'Email' | 'WhatsApp' | 'SMS'> = [
        ...(emailEnabled ? (['Email'] as const) : []),
        ...(whatsappEnabled ? (['WhatsApp'] as const) : []),
        ...(smsEnabled ? (['SMS'] as const) : [])
      ];
      const filtered = prev.filter((c) => enabledPool.includes(c));
      return filtered.length > 0 ? filtered : enabledPool;
    });
  }, [emailEnabled, whatsappEnabled, smsEnabled]);

  useEffect(() => {
    if (lockedChannel) {
      setChannel(lockedChannel);
      return;
    }
    if (channel === 'Email' && !emailEnabled) {
      if (whatsappEnabled) setChannel('WhatsApp');
      else if (smsEnabled) setChannel('SMS');
      else setChannel('Push Notification');
    } else if (channel === 'WhatsApp' && !whatsappEnabled) {
      if (emailEnabled) setChannel('Email');
      else if (smsEnabled) setChannel('SMS');
      else setChannel('Push Notification');
    } else if (channel === 'SMS' && !smsEnabled) {
      if (emailEnabled) setChannel('Email');
      else if (whatsappEnabled) setChannel('WhatsApp');
      else setChannel('Push Notification');
    } else if (channel === 'Multi-Channel' && !multiChannelEnabled) {
      setChannel('Push Notification');
    }
  }, [emailEnabled, whatsappEnabled, smsEnabled, multiChannelEnabled, channel, lockedChannel]);

  const visibleCampaigns = lockedChannel
    ? campaignList.filter((camp) => camp?.channel === lockedChannel || camp?.channel === 'Multi-Channel')
    : campaignList;

  // Synchronize campaign list whenever prop updates
  useEffect(() => {
    setCampaignList(Array.isArray(campaigns) ? campaigns : []);
  }, [campaigns]);

  // Composer state
  const [title, setTitle] = useState('');
  const [linkedAdId, setLinkedAdId] = useState('');
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [digestFields, setDigestFields] = useState<string[]>(['title', 'description', 'company', 'location', 'jobType', 'category', 'salary', 'deadline', 'applyLink']);
  const digestFieldLabels: Record<string, string> = { title: 'Job title', description: 'Description', company: 'Company', location: 'Location', jobType: 'Job type', category: 'Category', salary: 'Salary', education: 'Education', experience: 'Experience', deadline: 'Apply before', applyLink: 'Apply link' };
  const toggleDigestField = (field: string) => setDigestFields(prev => prev.includes(field) ? prev.filter(item => item !== field) : [...prev, field]);
  const moveDigestField = (field: string, direction: -1 | 1) => setDigestFields(prev => { const index = prev.indexOf(field); const next = index + direction; if (index < 0 || next < 0 || next >= prev.length) return prev; const copy = [...prev]; [copy[index], copy[next]] = [copy[next], copy[index]]; return copy; });
  const [pickerTab, setPickerTab] = useState<'jobs' | 'ads'>('jobs');
  const [jobPickerPage, setJobPickerPage] = useState(1);
  const [adPickerPage, setAdPickerPage] = useState(1);
  const pickerPageSize = 20;
  const jobPickerPages = Math.max(1, Math.ceil(safeJobs.length / pickerPageSize));
  const adPickerPages = Math.max(1, Math.ceil(safeAds.length / pickerPageSize));
  const visiblePickerJobs = safeJobs.slice((jobPickerPage - 1) * pickerPageSize, jobPickerPage * pickerPageSize);
  const visiblePickerAds = safeAds.slice((adPickerPage - 1) * pickerPageSize, adPickerPage * pickerPageSize);
  const [selectedSingleAdId, setSelectedSingleAdId] = useState('');
  const [selectedAdIds, setSelectedAdIds] = useState<string[]>([]);
  const [targetAudience, setTargetAudience] = useState<
    'No Audience' | 'All Users' | 'Job Seekers Only' | 'Employers / Posters' | 'Subscribed Members' | 'Unpaid / Expired Users' | 'Government Job Seekers' | 'Overseas / Gulf Candidates'
  >('Job Seekers Only');
  const [audienceFilters, setAudienceFilters] = useState({
    city: '', province: '', country: '', profession: '', skills: '', education: '', experience: '', jobCategory: ''
  });
  const locationRecords = [...safeUsers, ...safeSubscribers, ...safeJobs];
  const locationValue = (record: any, key: 'country' | 'province' | 'city') => String(key === 'province' ? (record?.province || record?.state || record?.region || '') : key === 'city' ? (record?.city || record?.locationCity || '') : (record?.country || record?.countryName || '')).trim();
  const uniqueLocationValues = (records: any[], key: 'country' | 'province' | 'city') => Array.from(new Set(records.map(record => locationValue(record, key)).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const countryOptions = uniqueLocationValues(locationRecords, 'country');
  const provinceRecords = locationRecords.filter(record => !audienceFilters.country || locationValue(record, 'country').toLowerCase() === audienceFilters.country.toLowerCase());
  const provinceOptions = uniqueLocationValues(provinceRecords, 'province');
  const cityRecords = provinceRecords.filter(record => !audienceFilters.province || locationValue(record, 'province').toLowerCase() === audienceFilters.province.toLowerCase());
  const cityOptions = uniqueLocationValues(cityRecords, 'city');
  const [smsAlertPackageStatus, setSmsAlertPackageStatus] = useState<'all' | 'active' | 'expiring_soon' | 'expired' | 'never_purchased'>('all');
  const [membershipStatusFilter, setMembershipStatusFilter] = useState('all');
  const [membershipExpiryWithinDays, setMembershipExpiryWithinDays] = useState('all');
  const [membershipRemainingPercentStage, setMembershipRemainingPercentStage] = useState('all');
  const [paidFeatureIds, setPaidFeatureIds] = useState<string[]>([]);
  const [adPlacements, setAdPlacements] = useState<string[]>([]);
  const [selectedAudienceUserIds, setSelectedAudienceUserIds] = useState<string[]>([]);
  const [selectedAudienceSubscriberIds, setSelectedAudienceSubscriberIds] = useState<string[]>([]);
  const [audienceSearchQuery, setAudienceSearchQuery] = useState('');
  const [recipientPolicies, setRecipientPolicies] = useState<Record<'Email' | 'WhatsApp' | 'SMS', 'consented_only' | 'all_selected'>>({
    Email: 'consented_only', WhatsApp: 'consented_only', SMS: 'consented_only'
  });
  const [featureStatus, setFeatureStatus] = useState<'active' | 'expiring_soon' | 'expired' | 'never_purchased' | 'all'>('active');
  const [audienceGroups, setAudienceGroups] = useState<any[]>([]);
  const [newAudienceGroupName, setNewAudienceGroupName] = useState('');
  const [audienceGroupNotice, setAudienceGroupNotice] = useState('');
  const [audienceGroupBusy, setAudienceGroupBusy] = useState(false);
  const buildStructuredAudienceFilters = () => ({
    ...Object.fromEntries(Object.entries(audienceFilters).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.split(',').map(item => item.trim()).filter(Boolean)])),
    ...(smsAlertPackageStatus !== 'all' ? { smsAlertPackageStatus } : {}),
    ...(membershipStatusFilter !== 'all' ? { membershipStatus: [membershipStatusFilter] } : {}),
    ...(membershipExpiryWithinDays !== 'all' ? { membershipExpiryWithinDays: Number(membershipExpiryWithinDays) } : {}),
    ...(membershipRemainingPercentStage !== 'all' ? { membershipRemainingPercentStage: Number(membershipRemainingPercentStage) } : {}),
    ...(paidFeatureIds.length ? { paidFeatureIds, featureStatus } : {}),
    ...(adPlacements.length ? { adPlacements, featureStatus } : {}),
    ...(selectedAudienceUserIds.length ? { selectedUserIds: selectedAudienceUserIds } : {}),
    ...(selectedAudienceSubscriberIds.length ? { selectedSubscriberIds: selectedAudienceSubscriberIds } : {}),
    ...(channel === 'Email' || channel === 'WhatsApp' || channel === 'SMS' || channel === 'Multi-Channel'
      ? { recipientPolicies: { ...recipientPolicies } } : {})
  });
  const handleLoadAudienceGroups = async () => {
    try {
      const result = await api.broadcasts.getAudienceGroups();
      if (result?.success) setAudienceGroups(Array.isArray(result.groups) ? result.groups : []);
    } catch { /* groups can be refreshed when the tab is reopened */ }
  };
  const handleSaveDynamicAudienceGroup = async () => {
    const filters = buildStructuredAudienceFilters();
    if (!newAudienceGroupName.trim()) { setAudienceGroupNotice('Enter a group name first.'); return; }
    if (!Object.keys(filters).length) { setAudienceGroupNotice('Choose at least one filter before saving a dynamic group.'); return; }
    setAudienceGroupBusy(true);
    setAudienceGroupNotice('');
    try {
      const result = await api.broadcasts.createAudienceGroup({ name: newAudienceGroupName.trim(), targetAudience, filters });
      if (!result?.success) throw new Error(result?.message || 'Could not save dynamic group.');
      setNewAudienceGroupName('');
      setAudienceGroupNotice(`Dynamic group saved. Current matching audience: ${result.estimatedRecipients ?? 0}.`);
      await handleLoadAudienceGroups();
    } catch (error: any) {
      setAudienceGroupNotice(error?.message || 'Could not save dynamic group.');
    } finally { setAudienceGroupBusy(false); }
  };
  const handleApplyDynamicAudienceGroup = (groupId: string) => {
    const group = audienceGroups.find(item => item.id === groupId);
    if (!group) return;
    const filters = group.filters || {};
    setTargetAudience(group.targetAudience || 'All Users');
    setAudienceFilters({
      city: (filters.city || []).join(', '), province: (filters.province || []).join(', '),
      country: (filters.country || []).join(', '), profession: (filters.profession || []).join(', '),
      skills: (filters.skills || []).join(', '), education: (filters.education || []).join(', '),
      experience: (filters.experience || []).join(', '), jobCategory: (filters.jobCategory || []).join(', ')
    });
    setSmsAlertPackageStatus(filters.smsAlertPackageStatus || 'all');
    setMembershipStatusFilter((filters.membershipStatus || ['all'])[0]);
    setMembershipExpiryWithinDays(filters.membershipExpiryWithinDays ? String(filters.membershipExpiryWithinDays) : 'all');
    setMembershipRemainingPercentStage(filters.membershipRemainingPercentStage ? String(filters.membershipRemainingPercentStage) : 'all');
    setPaidFeatureIds(filters.paidFeatureIds || []);
    setAdPlacements(filters.adPlacements || []);
    setSelectedAudienceUserIds(filters.selectedUserIds || []);
    setSelectedAudienceSubscriberIds(filters.selectedSubscriberIds || []);
    setRecipientPolicies({
      Email: filters.recipientPolicies?.Email || 'consented_only',
      WhatsApp: filters.recipientPolicies?.WhatsApp || 'consented_only',
      SMS: filters.recipientPolicies?.SMS || filters.smsRecipientPolicy || 'consented_only'
    });
    setFeatureStatus(filters.featureStatus || 'active');
    setAudienceGroupNotice(`Applied dynamic group: ${group.name}. Membership will be recalculated at dispatch time.`);
  };
  const handleDeleteDynamicAudienceGroup = async (groupId: string) => {
    setAudienceGroupBusy(true);
    try {
      const result = await api.broadcasts.deleteAudienceGroup(groupId);
      if (!result?.success) throw new Error(result?.message || 'Could not delete group.');
      await handleLoadAudienceGroups();
      setAudienceGroupNotice('Dynamic group deleted.');
    } catch (error: any) { setAudienceGroupNotice(error?.message || 'Could not delete group.'); }
    finally { setAudienceGroupBusy(false); }
  };
  const [subject, setSubject] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [previewMode, setPreviewMode] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [manualContactLines, setManualContactLines] = useState('');
  const [manualContactsEnabled, setManualContactsEnabled] = useState(false);
  const [manualContactsConsent, setManualContactsConsent] = useState(false);
  const [includeRecipientGreeting, setIncludeRecipientGreeting] = useState(true);
  const [includeBrandSignature, setIncludeBrandSignature] = useState(true);
  const [brandSignature, setBrandSignature] = useState('Job Markaz Support Team');
  const [autoSmsJobBroadcast, setAutoSmsJobBroadcast] = useState(false);
  const [autoJobChannels, setAutoJobChannels] = useState({ sms: true, email: false, whatsapp: false });
  const [autoJobProviders, setAutoJobProviders] = useState({ sms: 'system', email: 'system', whatsapp: 'system' });
  const [autoJobAudiences, setAutoJobAudiences] = useState<string[]>(['active_alert_subscribers']);
  const [autoJobScheduleMode, setAutoJobScheduleMode] = useState<'instant' | 'daily_slots' | 'interval'>('instant');
  const [autoJobTimezone, setAutoJobTimezone] = useState('Asia/Karachi');
  const [autoJobDailySlots, setAutoJobDailySlots] = useState<string[]>(['09:00', '18:00']);
  const [autoJobNewSlotInput, setAutoJobNewSlotInput] = useState('14:00');
  const [autoJobIntervalHours, setAutoJobIntervalHours] = useState(12);
  const [autoJobIntervalStartTime, setAutoJobIntervalStartTime] = useState('09:00');
  const [autoJobOnlySameDay, setAutoJobOnlySameDay] = useState(true);
  const [autoJobIncludePromoAds, setAutoJobIncludePromoAds] = useState(false);
  const [autoJobPromoAdMode, setAutoJobPromoAdMode] = useState<'all_active' | 'selected'>('all_active');
  const [autoJobSelectedAdIds, setAutoJobSelectedAdIds] = useState<string[]>([]);
  const [autoJobDeliveryFormat, setAutoJobDeliveryFormat] = useState<'combined' | 'separate'>('combined');
  const [autoJobCustomMessage, setAutoJobCustomMessage] = useState('');
  const [autoJobMaxJobs, setAutoJobMaxJobs] = useState(10);
  const [autoJobMaxAds, setAutoJobMaxAds] = useState(3);
  const [autoJobRuntimeState, setAutoJobRuntimeState] = useState<any>(null);
  const [autoJobRunningNow, setAutoJobRunningNow] = useState(false);
  const [autoSmsJobBroadcastSaving, setAutoSmsJobBroadcastSaving] = useState(false);
  const [autoSmsJobBroadcastNotice, setAutoSmsJobBroadcastNotice] = useState('');
  const [expiryRulesSummary, setExpiryRulesSummary] = useState<any>(null);

  // Master Expiry & Usage Rule Engine actions prepare drafts here without dispatching.
  useEffect(() => {
    const handleMasterExpiryAction = (event: Event) => {
      const action = (event as CustomEvent<{ action?: 'expiry' | 'renewal' }>).detail?.action;
      if (action === 'expiry') {
        const windows = (['sms', 'whatsapp', 'email'] as const)
          .filter(key => expiryRulesSummary?.[key]?.enabled)
          .map(key => Number(expiryRulesSummary[key]?.daysBefore || 0));
        setTargetAudience('Subscribed Members');
        setMembershipStatusFilter('expiring soon');
        setMembershipExpiryWithinDays(String(Math.max(1, ...windows)));
        setTitle('Subscription Expiry Reminder');
        setSubject('Your subscription is expiring soon');
        setMessageBody('Hi {{candidate_name}},\n\nYour subscription is approaching its expiry date. Renew now to continue enjoying your active services without interruption.\n\nOpen your account: {{website_url}} and choose Subscription & Renewal\n\nThank you.');
      } else if (action === 'renewal') {
        setTargetAudience('Unpaid / Expired Users');
        setMembershipStatusFilter('expired');
        setMembershipExpiryWithinDays('all');
        setTitle('Subscription Renewal Reminder');
        setSubject('Renew your subscription today');
        setMessageBody('Hi {{candidate_name}},\n\nYour subscription has expired. Renew today to restore access to your selected services.\n\nOpen your account: {{website_url}} and choose Subscription & Renewal.\n\nThank you.');
      } else {
        return;
      }
      setActiveTab('compose');
    };
    window.addEventListener('master-expiry-prepare-campaign', handleMasterExpiryAction);
    const pendingAction = window.sessionStorage.getItem('master-expiry-pending-campaign') as 'expiry' | 'renewal' | null;
    if (pendingAction) {
      window.sessionStorage.removeItem('master-expiry-pending-campaign');
      handleMasterExpiryAction(new CustomEvent('master-expiry-prepare-campaign', { detail: { action: pendingAction } }));
    }
    return () => window.removeEventListener('master-expiry-prepare-campaign', handleMasterExpiryAction);
  }, [expiryRulesSummary]);

  const [expiryProviders, setExpiryProviders] = useState<{ sms: string; whatsapp: string; email: string }>({ sms: 'configured', whatsapp: 'configured', email: 'configured' });
  const [expiryProvidersSaving, setExpiryProvidersSaving] = useState(false);
  const [expiryProvidersNotice, setExpiryProvidersNotice] = useState('');
  const refreshAutoJobBroadcastState = async () => {
    try {
      const stateRes = await api.pricing.getSmsJobBroadcastState();
      if (stateRes?.success && stateRes.state) {
        setAutoJobRuntimeState(stateRes.state);
      }
    } catch { /* non-blocking status refresh */ }
  };
  const loadAutoSmsJobBroadcast = async () => {
    try {
      const result = await api.pricing.get();
      const broadcastSettings = result?.pricing?.smsJobBroadcastSettings || {};
      setAutoSmsJobBroadcast(broadcastSettings.autoSendOnNewLiveJob === true);
      const configuredChannels = Array.isArray(broadcastSettings.channels)
        ? broadcastSettings.channels.map((c: any) => String(c || '').toLowerCase())
        : (broadcastSettings.channels && typeof broadcastSettings.channels === 'object'
            ? (['sms', 'email', 'whatsapp'].filter(k => broadcastSettings.channels[k] === true))
            : ['sms']);
      setAutoJobChannels({
        sms: configuredChannels.includes('sms'),
        email: configuredChannels.includes('email'),
        whatsapp: configuredChannels.includes('whatsapp')
      });
      setAutoJobProviders({
        sms: broadcastSettings.providers?.SMS || broadcastSettings.providers?.sms || 'system',
        email: broadcastSettings.providers?.Email || broadcastSettings.providers?.email || 'system',
        whatsapp: broadcastSettings.providers?.WhatsApp || broadcastSettings.providers?.whatsapp || 'system'
      });
      setAutoJobAudiences(
        Array.isArray(broadcastSettings.audiences) && broadcastSettings.audiences.length > 0
          ? broadcastSettings.audiences
          : ['active_alert_subscribers']
      );
      setAutoJobScheduleMode(
        broadcastSettings.scheduleMode === 'daily_slots' || broadcastSettings.scheduleMode === 'interval'
          ? broadcastSettings.scheduleMode
          : 'instant'
      );
      setAutoJobTimezone(String(broadcastSettings.timezone || 'Asia/Karachi'));
      setAutoJobDailySlots(
        Array.isArray(broadcastSettings.dailyTimeSlots) && broadcastSettings.dailyTimeSlots.length > 0
          ? broadcastSettings.dailyTimeSlots
          : ['09:00', '18:00']
      );
      setAutoJobIntervalHours(Number(broadcastSettings.intervalHours) || 12);
      setAutoJobIntervalStartTime(String(broadcastSettings.intervalStartTime || '09:00'));
      setAutoJobOnlySameDay(broadcastSettings.onlySameDayJobs !== false);
      setAutoJobIncludePromoAds(broadcastSettings.includePromoAds === true);
      setAutoJobPromoAdMode(broadcastSettings.promoAdMode === 'selected' ? 'selected' : 'all_active');
      setAutoJobSelectedAdIds(Array.isArray(broadcastSettings.selectedAdIds) ? broadcastSettings.selectedAdIds : []);
      setAutoJobDeliveryFormat(broadcastSettings.deliveryFormat === 'separate' ? 'separate' : 'combined');
      setAutoJobCustomMessage(String(broadcastSettings.customMessage || ''));
      setAutoJobMaxJobs(Number(broadcastSettings.maxJobsPerMessage) || 10);
      setAutoJobMaxAds(broadcastSettings.maxAdsPerMessage !== undefined ? Number(broadcastSettings.maxAdsPerMessage) : 3);
      void refreshAutoJobBroadcastState();
      const rules = result?.pricing?.subscriptionReminderSettings || {};
      setExpiryRulesSummary({
        enabled: rules.enabled === true,
        percentTriggers: Array.isArray(rules.percentTriggers) ? rules.percentTriggers : [],
        providers: rules.providers || {},
        sms: { enabled: rules.smsEnabled === true, daysBefore: Number(rules.smsDaysBefore || rules.daysBefore || 3) },
        email: { enabled: rules.emailEnabled === true, daysBefore: Number(rules.emailDaysBefore || rules.daysBefore || 3) },
        whatsapp: { enabled: rules.whatsappEnabled === true, daysBefore: Number(rules.whatsappDaysBefore || rules.daysBefore || 3) }
      });
      setExpiryProviders({ sms: rules.providers?.SMS === 'system' || !rules.providers?.SMS ? 'configured' : rules.providers.SMS, whatsapp: rules.providers?.WhatsApp === 'system' || !rules.providers?.WhatsApp ? 'configured' : rules.providers.WhatsApp, email: rules.providers?.Email === 'system' || !rules.providers?.Email ? 'configured' : rules.providers.Email });
    } catch { setAutoSmsJobBroadcastNotice('Could not load automatic job broadcast settings.'); }
  };
  const saveAutoSmsJobBroadcast = async () => {
    setAutoSmsJobBroadcastSaving(true); setAutoSmsJobBroadcastNotice('');
    try {
      const channels = ([
        autoJobChannels.sms ? 'SMS' : null,
        autoJobChannels.email ? 'Email' : null,
        autoJobChannels.whatsapp ? 'WhatsApp' : null
      ].filter(Boolean) as Array<'SMS' | 'Email' | 'WhatsApp'>);
      if (autoSmsJobBroadcast && channels.length === 0) {
        throw new Error('Select at least one delivery channel before enabling auto-broadcast.');
      }
      const providers = { SMS: autoJobProviders.sms, Email: autoJobProviders.email, WhatsApp: autoJobProviders.whatsapp };
      const result = await api.pricing.updateSmsJobBroadcastSettings({
        autoSendOnNewLiveJob: autoSmsJobBroadcast,
        channels,
        providers,
        audiences: autoJobAudiences.length > 0 ? autoJobAudiences : ['active_alert_subscribers'],
        scheduleMode: autoJobScheduleMode,
        timezone: autoJobTimezone,
        dailyTimeSlots: autoJobDailySlots,
        intervalHours: autoJobIntervalHours,
        intervalStartTime: autoJobIntervalStartTime,
        onlySameDayJobs: autoJobOnlySameDay,
        includePromoAds: autoJobIncludePromoAds,
        promoAdMode: autoJobPromoAdMode,
        selectedAdIds: autoJobSelectedAdIds,
        deliveryFormat: autoJobDeliveryFormat,
        customMessage: autoJobCustomMessage,
        maxJobsPerMessage: autoJobMaxJobs,
        maxAdsPerMessage: autoJobMaxAds
      });
      if (!result?.success) throw new Error(result?.message || 'Could not save automatic job broadcast settings.');
      const saved = result.smsJobBroadcastSettings || {};
      const savedChannels = Array.isArray(saved.channels) ? saved.channels : channels;
      setAutoSmsJobBroadcast(saved.autoSendOnNewLiveJob === true);
      setAutoJobChannels({ sms: savedChannels.includes('SMS'), email: savedChannels.includes('Email'), whatsapp: savedChannels.includes('WhatsApp') });
      if (Array.isArray(saved.dailyTimeSlots)) setAutoJobDailySlots(saved.dailyTimeSlots);
      if (Array.isArray(saved.audiences)) setAutoJobAudiences(saved.audiences);
      if (result.state) setAutoJobRuntimeState(result.state);
      else void refreshAutoJobBroadcastState();
      setAutoSmsJobBroadcastNotice(
        saved.autoSendOnNewLiveJob
          ? `Saved! Auto-broadcast active (${saved.scheduleMode === 'daily_slots' ? `${(saved.dailyTimeSlots || []).length} daily slot(s)` : saved.scheduleMode === 'interval' ? `every ${saved.intervalHours || 12}h` : 'instant'}).`
          : 'Automatic new-live-job broadcast is OFF.'
      );
    } catch (error: any) { setAutoSmsJobBroadcastNotice(error?.message || 'Could not save setting.'); }
    finally { setAutoSmsJobBroadcastSaving(false); }
  };
  const runAutoJobBroadcastNow = async () => {
    if (!window.confirm('Run the New Job Auto-Broadcast digest now using your currently saved settings? Eligible opted-in recipients will receive unsent approved jobs (and any enabled ads/custom note).')) return;
    setAutoJobRunningNow(true); setAutoSmsJobBroadcastNotice('');
    try {
      const res = await api.pricing.runSmsJobBroadcastNow();
      if (!res?.success) throw new Error(res?.message || 'Could not run digest now.');
      if (res.state) setAutoJobRuntimeState(res.state);
      const r = res.result || {};
      setAutoSmsJobBroadcastNotice(
        r.skipped
          ? (r.reason || 'Run skipped: nothing pending to send.')
          : `Sent digest: ${r.jobsIncluded || 0} job(s)${r.adsIncluded ? ` + ${r.adsIncluded} ad(s)` : ''} → ${r.eligible || 0} recipient(s) (${r.queuedOrSent || 0} accepted/queued, ${r.failed || 0} failed).`
      );
    } catch (error: any) {
      setAutoSmsJobBroadcastNotice(error?.message || 'Failed to trigger digest run.');
    } finally { setAutoJobRunningNow(false); }
  };
  const saveExpiryProviders = async () => {
    setExpiryProvidersSaving(true); setExpiryProvidersNotice('');
    try {
      const result = await api.pricing.updateExpiryReminderProviders({ SMS: expiryProviders.sms === 'configured' ? 'system' : expiryProviders.sms, WhatsApp: expiryProviders.whatsapp === 'configured' ? 'system' : expiryProviders.whatsapp, Email: expiryProviders.email === 'configured' ? 'system' : expiryProviders.email });
      if (!result?.success) throw new Error(result?.message || 'Could not save expiry reminder gateways.');
      setExpiryProvidersNotice('Subscription expiry reminder gateways saved.');
    } catch (error: any) {
      setExpiryProvidersNotice(error?.message || 'Could not save expiry reminder gateways.');
    } finally { setExpiryProvidersSaving(false); }
  };
  const [savedTemplates, setSavedTemplates] = useState<any[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateChannel, setTemplateChannel] = useState<'SMS' | 'Email' | 'WhatsApp' | 'Multi-Channel'>('SMS');
  const [templateAudience, setTemplateAudience] = useState('All Users');
  const [templateCategory, setTemplateCategory] = useState<'Jobs' | 'Ads' | 'Subscription' | 'Service' | 'General'>('Jobs');
  const [templateSubject, setTemplateSubject] = useState('');
  const [templateBody, setTemplateBody] = useState('');
  const [templateNotice, setTemplateNotice] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);
  const loadSavedTemplates = async () => {
    try {
      const result = await api.broadcasts.getTemplates();
      if (result?.success) setSavedTemplates(Array.isArray(result.templates) ? result.templates : []);
    } catch { setTemplateNotice('Could not load saved templates.'); }
  };
  const handleSaveTemplate = async () => {
    setTemplateBusy(true); setTemplateNotice('');
    try {
      const payload = { name: templateName, channel: templateChannel, audience: templateAudience, category: templateCategory, subject: templateSubject, body: templateBody };
      const result = editingTemplateId
        ? await api.broadcasts.updateTemplate(editingTemplateId, payload)
        : await api.broadcasts.createTemplate(payload);
      if (!result?.success) throw new Error(result?.message || 'Template save failed.');
      setTemplateName(''); setTemplateSubject(''); setTemplateBody(''); setTemplateCategory('Jobs'); setEditingTemplateId(null);
      setTemplateNotice(editingTemplateId ? 'Template changes saved.' : 'Template saved and available for reuse.');
      await loadSavedTemplates();
    } catch (error: any) { setTemplateNotice(error?.message || 'Template save failed.'); }
    finally { setTemplateBusy(false); }
  };
  const handleDeleteSavedTemplate = async (id: string) => {
    setTemplateBusy(true);
    try {
      const result = await api.broadcasts.deleteTemplate(id);
      if (!result?.success) throw new Error(result?.message || 'Template delete failed.');
      await loadSavedTemplates(); setTemplateNotice('Template deleted.');
    } catch (error: any) { setTemplateNotice(error?.message || 'Template delete failed.'); }
    finally { setTemplateBusy(false); }
  };

  const buildManualRecipientRows = () => {
    if (!manualContactsEnabled) return [];
    const lines = manualContactLines.split(/[\n,;]+/).map(value => value.trim()).filter(Boolean);
    const channels: Array<'Email' | 'WhatsApp' | 'SMS'> = channel === 'Multi-Channel'
      ? selectedMultiChannels
      : channel === 'Email' || channel === 'WhatsApp' || channel === 'SMS' ? [channel] : [];
    const rows: any[] = [];
    for (const value of lines) {
      const contactParts = value.split('|');
      const manualName = contactParts.length > 1 ? contactParts.shift()!.trim().slice(0, 80) : '';
      const contactValue = contactParts.join('|').trim();
      if (contactValue.includes('@')) {
        const email = contactValue.toLowerCase();
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) continue;
        if (channels.includes('Email')) rows.push({
          subscriberId: `manual:email:${email}`, recipientName: manualName || email, channel: 'Email',
          contactMask: email.slice(0, 2) + '***@' + email.split('@')[1],
          customContact: { email, consentConfirmed: true }
        });
      } else {
        let digits = contactValue.replace(/[^0-9]/g, '');
        if (/^03[0-9]{9}$/.test(digits)) digits = '92' + digits.slice(1);
        else if (/^3[0-9]{9}$/.test(digits)) digits = '92' + digits;
        if (!/^[0-9]{8,15}$/.test(digits)) continue;
        const phone = '+' + digits;
        const contactMask = '***' + digits.slice(-4);
        if (channels.includes('SMS')) rows.push({
          subscriberId: `manual:sms:${digits}`, recipientName: manualName || contactMask, channel: 'SMS',
          contactMask, customContact: { phone, consentConfirmed: true }
        });
        if (channels.includes('WhatsApp')) rows.push({
          subscriberId: `manual:whatsapp:${digits}`, recipientName: manualName || contactMask, channel: 'WhatsApp',
          contactMask, customContact: { phone, consentConfirmed: true }
        });
      }
    }
    return rows;
  };

  // Provider Settings state loaded from backend API
  const [safeProviderConfig, setSafeProviderConfig] = useState<SafeCommunicationProviderConfig>({
    emailProvider: 'smtp',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpSenderEmail: '',
    whatsappProvider: 'qr-gateway',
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

  // Non-secret Form State
  const [emailProvider, setEmailProvider] = useState<EmailProviderType>('smtp');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState<number>(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpSenderEmail, setSmtpSenderEmail] = useState('');
  const [whatsappProvider, setWhatsappProvider] = useState<WhatsAppProviderType>('qr-gateway');
  const [qrGatewayStatus, setQrGatewayStatus] = useState<any>({ status: 'disconnected' });
  const [qrGatewayBusy, setQrGatewayBusy] = useState(false);
  const [qrGatewayNotice, setQrGatewayNotice] = useState('');

  const refreshQrGatewayStatus = async () => {
    try {
      const data = await api.communicationProviders.getWhatsAppQrStatus();
      if (data?.success) setQrGatewayStatus(data);
    } catch { /* status will be retried when settings are opened */ }
  };

  const runQrGatewayAction = async (action: 'start' | 'disconnect', clearSession = false) => {
    setQrGatewayBusy(true);
    setQrGatewayNotice('');
    try {
      const data = action === 'start'
        ? await api.communicationProviders.startWhatsAppQr()
        : await api.communicationProviders.disconnectWhatsAppQr(clearSession);
      if (!data?.success) throw new Error(data?.message || 'WhatsApp QR action failed.');
      setQrGatewayStatus(data);
      setQrGatewayNotice(action === 'start' ? 'Gateway started. Scan the QR code with WhatsApp > Linked devices.' : 'WhatsApp gateway disconnected.');
      if (action === 'start') {
        window.setTimeout(() => { void refreshQrGatewayStatus(); }, 1800);
      }
    } catch (error: any) {
      setQrGatewayNotice(error?.message || 'Could not update WhatsApp QR gateway.');
      await refreshQrGatewayStatus();
    } finally { setQrGatewayBusy(false); }
  };

  useEffect(() => {
    if (whatsappProvider !== 'qr-gateway') return;
    void refreshQrGatewayStatus();
    const intervalMs = qrGatewayStatus?.status === 'connecting' || qrGatewayStatus?.status === 'qr_pending' ? 2500 : 5000;
    const timer = window.setInterval(() => { void refreshQrGatewayStatus(); }, intervalMs);
    return () => window.clearInterval(timer);
  }, [whatsappProvider, qrGatewayStatus?.status]);

  const [smsProvider, setSmsProvider] = useState<'disabled' | 'twilio'>('disabled');
  const [smsFromNumber, setSmsFromNumber] = useState('');
  const [whatsappPhoneNumberId, setWhatsappPhoneNumberId] = useState('');
  const [whatsappBusinessAccountId, setWhatsappBusinessAccountId] = useState('');
  const [twilioAccountSid, setTwilioAccountSid] = useState('');
  const [twilioPhoneNumber, setTwilioPhoneNumber] = useState('');

  // Secret Form Inputs (ALWAYS initially blank!)
  const [smtpPasswordInput, setSmtpPasswordInput] = useState('');
  const [sendgridApiKeyInput, setSendgridApiKeyInput] = useState('');
  const [resendApiKeyInput, setResendApiKeyInput] = useState('');
  const [whatsappCloudApiTokenInput, setWhatsappCloudApiTokenInput] = useState('');
  const [twilioAuthTokenInput, setTwilioAuthTokenInput] = useState('');

  // Clear secret flags
  const [clearSecrets, setClearSecrets] = useState<Array<'smtpPassword' | 'sendgridApiKey' | 'resendApiKey' | 'whatsappCloudApiToken' | 'twilioAuthToken'>>([]);
  const [isProviderSaving, setIsProviderSaving] = useState(false);
  const [providerSaveSuccess, setProviderSaveSuccess] = useState(false);
  const [providerSaveError, setProviderSaveError] = useState<string | null>(null);
  const [isLoadingProviders, setIsLoadingProviders] = useState(false);
  const [testChannel, setTestChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [testRecipient, setTestRecipient] = useState('');
  const [isProviderTesting, setIsProviderTesting] = useState(false);
  const [providerTestMessage, setProviderTestMessage] = useState<string | null>(null);
  const [providerTestError, setProviderTestError] = useState<string | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<any[]>([]);
  const [smsPolicy, setSmsPolicy] = useState({ enabled: true, dailyLimit: 2000, perMinuteLimit: 30 });
  const [smsPolicySaving, setSmsPolicySaving] = useState(false);
  const [smsPolicyNotice, setSmsPolicyNotice] = useState('');
  const [smsReport, setSmsReport] = useState<any>(null);
  const [smsOptOuts, setSmsOptOuts] = useState<any[]>([]);
  const [optOutPhone, setOptOutPhone] = useState('');
  const [phoneOtpPolicy, setPhoneOtpPolicy] = useState<'required' | 'optional' | 'disabled'>('optional');
  const [phoneOtpPolicySaving, setPhoneOtpPolicySaving] = useState(false);
  const [phoneOtpPolicyNotice, setPhoneOtpPolicyNotice] = useState('');
  const [smsRegistrationPolicy, setSmsRegistrationPolicy] = useState({ registrationEnabled: true, requireChoice: false, consentText: 'I agree to receive optional promotional SMS updates about jobs, ads and offers. I can opt out anytime by replying STOP.' });
  const [smsRegistrationPolicySaving, setSmsRegistrationPolicySaving] = useState(false);
  const [smsRegistrationPolicyNotice, setSmsRegistrationPolicyNotice] = useState('');
  const [communicationRegistrationPolicy, setCommunicationRegistrationPolicy] = useState<any>({
    email: { registrationEnabled: true, requireChoice: false, consentText: 'I agree to receive optional email updates about jobs, account activity and offers.' },
    whatsapp: { registrationEnabled: true, requireChoice: false, consentText: 'I agree to receive optional WhatsApp updates about jobs, account activity and offers.' }
  });
  const [communicationRegistrationPolicySaving, setCommunicationRegistrationPolicySaving] = useState(false);
  const [communicationRegistrationPolicyNotice, setCommunicationRegistrationPolicyNotice] = useState('');

  const [androidSmsHistory, setAndroidSmsHistory] = useState<any[]>([]);
  const [androidSmsHistoryLoading, setAndroidSmsHistoryLoading] = useState(false);
  const [androidSmsHistoryError, setAndroidSmsHistoryError] = useState('');
  const [androidSmsHistoryStatus, setAndroidSmsHistoryStatus] = useState('ALL');
  const [androidSmsHistoryPage, setAndroidSmsHistoryPage] = useState(1);
  const [androidSmsHistoryPageSize, setAndroidSmsHistoryPageSize] = useState(10);
  const [androidSmsActionBusyId, setAndroidSmsActionBusyId] = useState<string | null>(null);
  const [androidSmsHistoryNotice, setAndroidSmsHistoryNotice] = useState('');

  const handleSaveSmsPolicy = async () => {
    setSmsPolicySaving(true);
    setSmsPolicyNotice('');
    try {
      const result = await api.communicationProviders.updateSmsPolicy(smsPolicy);
      if (!result?.success) throw new Error(result?.message || 'SMS policy could not be saved.');
      setSmsPolicy(result.policy || smsPolicy);
      setSmsPolicyNotice('SMS safety limits saved.');
      const report = await api.communicationProviders.getSmsReport(14).catch(() => null);
      if (report?.success) setSmsReport(report.report || null);
    } catch (error: any) {
      setSmsPolicyNotice(error?.message || 'SMS policy save failed.');
    } finally {
      setSmsPolicySaving(false);
    }
  };

  const handleSaveSmsRegistrationPolicy = async () => {
    setSmsRegistrationPolicySaving(true);
    setSmsRegistrationPolicyNotice('');
    try {
      const result = await api.auth.updateSmsConsentPolicy(smsRegistrationPolicy);
      if (!result?.success) throw new Error(result?.message || 'SMS registration permission settings could not be saved.');
      setSmsRegistrationPolicy(result.policy || smsRegistrationPolicy);
      setSmsRegistrationPolicyNotice('Registration SMS permission settings saved.');
    } catch (error: any) {
      setSmsRegistrationPolicyNotice(error?.message || 'Could not save SMS permission settings.');
    } finally { setSmsRegistrationPolicySaving(false); }
  };

  const handleSaveCommunicationRegistrationPolicy = async () => {
    setCommunicationRegistrationPolicySaving(true);
    setCommunicationRegistrationPolicyNotice('');
    try {
      const result = await api.auth.updateCommunicationConsentPolicy(communicationRegistrationPolicy);
      if (!result?.success) throw new Error(result?.message || 'Email and WhatsApp registration permissions could not be saved.');
      if (result.policy) setCommunicationRegistrationPolicy({
        email: result.policy.email || communicationRegistrationPolicy.email,
        whatsapp: result.policy.whatsapp || communicationRegistrationPolicy.whatsapp
      });
      setCommunicationRegistrationPolicyNotice('Email and WhatsApp registration permissions saved.');
    } catch (error: any) {
      setCommunicationRegistrationPolicyNotice(error?.message || 'Could not save Email and WhatsApp permissions.');
    } finally { setCommunicationRegistrationPolicySaving(false); }
  };

  const handleSavePhoneOtpPolicy = async () => {
    setPhoneOtpPolicySaving(true);
    setPhoneOtpPolicyNotice('');
    try {
      const result = await api.communicationProviders.updatePhoneOtpPolicy(phoneOtpPolicy);
      if (!result?.success) throw new Error(result?.message || 'Phone OTP policy could not be saved.');
      setPhoneOtpPolicy(result.policy?.mode || phoneOtpPolicy);
      setPhoneOtpPolicyNotice('Phone verification policy saved.');
    } catch (error: any) {
      setPhoneOtpPolicyNotice(error?.message || 'Could not save phone verification policy.');
    } finally { setPhoneOtpPolicySaving(false); }
  };

  const handleSmsOptOutChange = async (active: boolean, phone = optOutPhone) => {
    if (!phone.trim()) { setSmsPolicyNotice('Enter an international phone number first.'); return; }
    try {
      const result = await api.communicationProviders.updateSmsOptOut({ phone, active });
      if (!result?.success) throw new Error(result?.message || 'Opt-out record could not be updated.');
      setOptOutPhone('');
      const rows = await api.communicationProviders.getSmsOptOuts(100);
      if (rows?.success && Array.isArray(rows.optOuts)) setSmsOptOuts(rows.optOuts);
      setSmsPolicyNotice(result.message || 'SMS opt-out registry updated.');
    } catch (error: any) {
      setSmsPolicyNotice(error?.message || 'Opt-out update failed.');
    }
  };

  // Load authoritative provider config from server
  const loadProviderConfig = async () => {
    setIsLoadingProviders(true);
    setProviderSaveError(null);
    try {
      const [res, logsResult, policyResult, reportResult, optOutResult, otpPolicyResult] = await Promise.all([
        api.communicationProviders.get().catch(() => null),
        api.communicationProviders.logs(50).catch(() => null),
        api.communicationProviders.getSmsPolicy().catch(() => null),
        api.communicationProviders.getSmsReport(14).catch(() => null),
        api.communicationProviders.getSmsOptOuts(100).catch(() => null),
        api.communicationProviders.getPhoneOtpPolicy().catch(() => null)
      ]);
      if (logsResult?.success && Array.isArray(logsResult.logs)) setDeliveryLogs(logsResult.logs);
      if (policyResult?.success && policyResult.policy) setSmsPolicy({ enabled: policyResult.policy.enabled, dailyLimit: policyResult.policy.dailyLimit, perMinuteLimit: policyResult.policy.perMinuteLimit });
      if (reportResult?.success) setSmsReport(reportResult.report || null);
      if (optOutResult?.success && Array.isArray(optOutResult.optOuts)) setSmsOptOuts(optOutResult.optOuts);
      if (otpPolicyResult?.success && otpPolicyResult.policy?.mode) setPhoneOtpPolicy(otpPolicyResult.policy.mode);
      if (res && res.success && res.config) {
        setSafeProviderConfig(res.config);
        setEmailProvider(res.config.emailProvider || 'smtp');
        setSmtpHost(res.config.smtpHost || '');
        setSmtpPort(res.config.smtpPort || 587);
        setSmtpUser(res.config.smtpUser || '');
        setSmtpSenderEmail(res.config.smtpSenderEmail || '');
        setWhatsappProvider(res.config.whatsappProvider || 'qr-gateway');
        setSmsProvider(res.config.smsProvider || 'disabled');
        setSmsFromNumber(res.config.smsFromNumber || '');
        setWhatsappPhoneNumberId(res.config.whatsappPhoneNumberId || '');
        setWhatsappBusinessAccountId(res.config.whatsappBusinessAccountId || '');
        setTwilioAccountSid(res.config.twilioAccountSid || '');
        setTwilioPhoneNumber(res.config.twilioPhoneNumber || '');
      }
    } catch (err: any) {
      console.error('[AdminBroadcastCenter] Failed to load provider settings:', err);
    } finally {
      setIsLoadingProviders(false);
    }
  };

  useEffect(() => {
    loadProviderConfig();
  }, []);
  useEffect(() => {
    api.auth.getCommunicationConsentPolicy().then((result: any) => {
      if (result?.success && result.policy) setCommunicationRegistrationPolicy({
        email: result.policy.email || communicationRegistrationPolicy.email,
        whatsapp: result.policy.whatsapp || communicationRegistrationPolicy.whatsapp
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    api.auth.getSmsConsentPolicy().then((result: any) => {
      if (result?.success && result.policy) setSmsRegistrationPolicy({
        registrationEnabled: result.policy.registrationEnabled === true,
        requireChoice: result.policy.requireChoice === true,
        consentText: String(result.policy.consentText || '')
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab === 'providers') {
      loadProviderConfig();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'sms-history') return;
    let cancelled = false;
    const refreshHistory = async (showLoading = false) => {
      if (showLoading) setAndroidSmsHistoryLoading(true);
      setAndroidSmsHistoryError('');
      try {
        const result: any = await api.communicationProviders.getAndroidSmsHistory(100);
        if (cancelled) return;
        if (!result?.success) throw new Error(result?.message || 'Could not load SMS history.');
        setAndroidSmsHistory(Array.isArray(result.items) ? result.items : []);
      } catch (error: any) {
        if (!cancelled) setAndroidSmsHistoryError(error?.message || 'SMS history could not be loaded.');
      } finally {
        if (!cancelled && showLoading) setAndroidSmsHistoryLoading(false);
      }
    };
    void refreshHistory(true);
    const timer = window.setInterval(() => { void refreshHistory(false); }, 10000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [activeTab]);


  // Calculate exact audience count from actual available records
  const calculateAudienceCount = () => {
    switch (targetAudience) {
      case 'No Audience': return 0;
      case 'All Users': {
        const seenEmails = new Set<string>();
        const seenIds = new Set<string>();
        let count = 0;

        for (const u of safeUsers) {
          const email = (u?.email || '').trim().toLowerCase();
          const id = u?.id ? String(u.id).trim() : '';
          if (email) seenEmails.add(email);
          if (id) seenIds.add(id);
          count++;
        }

        for (const s of safeSubscribers) {
          const email = (s?.email || '').trim().toLowerCase();
          const id = s?.id ? String(s.id).trim() : '';
          const alreadySeen = (email && seenEmails.has(email)) || (id && seenIds.has(id));
          if (!alreadySeen) {
            if (email) seenEmails.add(email);
            if (id) seenIds.add(id);
            count++;
          }
        }
        return count;
      }
      case 'Job Seekers Only':
        return safeUsers.filter(u => !u?.role?.toLowerCase()?.includes('employer') && !u?.companyName).length;
      case 'Employers / Posters':
        return safeUsers.filter(u => u?.role?.toLowerCase()?.includes('employer') || u?.companyName).length;
      case 'Subscribed Members':
        return safeSubscribers.length;
      case 'Unpaid / Expired Users':
        return safeUsers.filter(u => u?.plan === 'Free' || u?.membershipStatus === 'Expired').length;
      case 'Government Job Seekers':
        return safeUsers.filter(u => Array.isArray(u.skills) && u.skills.some(s => s.toLowerCase().includes('govt') || s.toLowerCase().includes('bps'))).length;
      case 'Overseas / Gulf Candidates':
        return safeUsers.filter(u => u?.address && /gulf|dubai|uk|saudi|uae/i.test(u.address)).length;
      default:
        return safeUsers.length;
    }
  };

  const audienceCount = calculateAudienceCount();

  const buildCampaignRecipientRows = (camp: BroadcastCampaign) => {
    // Keep the recipient ledger preview/preparation aligned with the exact audience
    // saved on the campaign. Dispatch independently re-evaluates these filters server-side.
    let savedAudienceFilters: any = {};
    if (typeof camp.categoryFilter === 'string' && camp.categoryFilter.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(camp.categoryFilter);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) savedAudienceFilters = parsed;
      } catch {
        savedAudienceFilters = {};
      }
    }
    const selectedUserIds = Array.isArray(savedAudienceFilters.selectedUserIds)
      ? new Set(savedAudienceFilters.selectedUserIds.map((id: unknown) => String(id)))
      : null;
    const selectedSubscriberIds = Array.isArray(savedAudienceFilters.selectedSubscriberIds)
      ? new Set(savedAudienceFilters.selectedSubscriberIds.map((id: unknown) => String(id)))
      : null;
    const hasExplicitSelection = Boolean(selectedUserIds?.size || selectedSubscriberIds?.size);
    const savedPolicies = savedAudienceFilters.recipientPolicies || {};
    const hasExplicitManualSelection = Boolean(selectedUserIds?.size || selectedSubscriberIds?.size);
    const policyFor = (channelName: 'Email' | 'WhatsApp' | 'SMS') =>
      savedPolicies[channelName] || (channelName === 'SMS' ? savedAudienceFilters.smsRecipientPolicy : undefined) || 'consented_only';
    const selectedUsers = safeUsers.filter(u => {
      if (hasExplicitSelection && (!selectedUserIds || !selectedUserIds.has(String(u?.id || '')))) return false;
      switch (camp.targetAudience) {
        case 'No Audience': return false;
        case 'Job Seekers Only': return !u?.role?.toLowerCase()?.includes('employer') && !u?.companyName;
        case 'Employers / Posters': return u?.role?.toLowerCase()?.includes('employer') || !!u?.companyName;
        case 'Unpaid / Expired Users': return u?.plan === 'Free' || u?.membershipStatus === 'Expired';
        case 'Government Job Seekers': return Array.isArray(u.skills) && u.skills.some(s => /govt|bps/i.test(s));
        case 'Overseas / Gulf Candidates': return !!u.address && /gulf|dubai|uk|saudi|uae/i.test(u.address);
        case 'Subscribed Members': {
          const expiry = Date.parse(String(u?.subscriptionExpiresAt || ''));
          return String(u?.membershipStatus || '').toLowerCase() === 'active' && Number.isFinite(expiry) && expiry > Date.now();
        }
        default: return true;
      }
    });
    const selectedSubscribers = camp.targetAudience === 'No Audience' ? [] : (camp.targetAudience === 'Subscribed Members'
      ? safeSubscribers.filter(s => s.status === 'Active' || s.status === 'Expiring Soon')
      : camp.targetAudience === 'All Users'
        ? safeSubscribers
        : camp.targetAudience === 'Unpaid / Expired Users'
          ? safeSubscribers.filter(s => s.status === 'Expired' || s.status === 'Pending')
          : []).filter(s => !hasExplicitSelection || Boolean(selectedSubscriberIds?.has(String(s?.id || ''))));
    const channels: Array<'Email' | 'WhatsApp' | 'SMS'> = camp.channel === 'Multi-Channel'
      ? ['Email', 'WhatsApp', 'SMS']
      : camp.channel === 'Email' || camp.channel === 'WhatsApp' || camp.channel === 'SMS'
        ? [camp.channel]
        : [];
    const records = new Map<string, { subscriberId: string; channel: 'Email' | 'WhatsApp' | 'SMS'; contactMask?: string }>();
    const addPerson = (person: any) => {
      const subscriberId = String(person?.id || '').trim();
      if (!subscriberId) return;
      const email = String(person?.email || '').trim();
      const phone = String(person?.phone || '').trim();
      for (const ch of channels) {
        const contact = ch === 'Email' ? email : phone;
        if (!contact) continue;
        // "All Selected" expands the ledger only for explicitly selected IDs.
        // Dispatch rechecks opt-in server-side for every promotional channel.
        if (policyFor(ch) === 'all_selected' && !hasExplicitManualSelection) continue;
        if (policyFor(ch) === 'consented_only') {
          if (ch === 'Email' && person?.emailAlertsEnabled !== true && person?.emailEnabled !== true) continue;
          if (ch === 'WhatsApp' && person?.whatsappAlertsEnabled !== true && person?.whatsappEnabled !== true) continue;
          if (ch === 'SMS' && person?.smsAlertsEnabled !== true && person?.smsEnabled !== true) continue;
        }
        const mask = ch === 'Email'
          ? (email.includes('@') ? email.slice(0, 2) + '***@' + email.split('@')[1] : 'email')
          : (phone.length > 4 ? '***' + phone.slice(-4) : 'phone');
        records.set(subscriberId + ':' + ch, { subscriberId, channel: ch, contactMask: mask });
      }
    };
    selectedUsers.forEach(addPerson);
    selectedSubscribers.forEach(addPerson);
    return Array.from(records.values());
  };

  const manualWhatsAppQueuedRows = recipientHistory.filter((item: any) =>
    item.channel === 'WhatsApp' && item.status === 'Queued' && String(item.providerMessageId || '').startsWith('https://wa.me/')
  );
  const currentManualWhatsAppRow = manualWhatsAppSessionRows[manualWhatsAppSessionIndex] || null;
  const startManualWhatsAppSession = async () => {
    if (!recipientCampaignId || manualWhatsAppSessionLoading) return;
    setManualWhatsAppSessionLoading(true);
    setRecipientHistoryError('');
    try {
      const firstPage = await api.broadcasts.getRecipientHistory(recipientCampaignId, 1, 100, 'Queued');
      if (!firstPage?.success) throw new Error(firstPage?.message || 'Could not load the manual WhatsApp queue.');
      const allRows = Array.isArray(firstPage.items) ? [...firstPage.items] : [];
      const totalPages = Math.ceil((Number(firstPage.total) || allRows.length) / 100);
      for (let page = 2; page <= totalPages; page++) {
        const nextPage = await api.broadcasts.getRecipientHistory(recipientCampaignId, page, 100, 'Queued');
        if (!nextPage?.success) throw new Error(nextPage?.message || 'Could not load queue page ' + page + '.');
        allRows.push(...(Array.isArray(nextPage.items) ? nextPage.items : []));
      }
      const rows = allRows.filter((item: any) => item.channel === 'WhatsApp' && item.status === 'Queued' && String(item.providerMessageId || '').startsWith('https://wa.me/'));
      setManualWhatsAppSessionRows(rows);
      setManualWhatsAppSessionIndex(0);
      setManualWhatsAppSessionPaused(false);
      setRecipientHistoryNotice(rows.length
        ? 'Manual WhatsApp session ready: ' + rows.length + ' recipients loaded across all queue pages. Open each chat, tap Send yourself, then confirm before moving on.'
        : 'No queued manual WhatsApp recipients are available for this campaign.');
    } catch (error: any) {
      setRecipientHistoryError(error?.message || 'Could not prepare the manual WhatsApp session.');
    } finally {
      setManualWhatsAppSessionLoading(false);
    }
  };
  const confirmManualWhatsAppSend = async (item: any) => {
    if (!item || item.status !== 'Queued' || !String(item.providerMessageId || '').startsWith('https://wa.me/')) return;
    if (!window.confirm('Confirm only after you personally tapped Send in WhatsApp. This records manual confirmation, not delivery.')) return;
    // Reserve the next browser window inside the user gesture so Android/browser popup
    // protection does not block Auto Next after the confirmation API request completes.
    const nextChatWindow = manualWhatsAppAutoNext ? window.open('about:blank', '_blank') : null;
    try {
      const data = await api.broadcasts.confirmAndroidAssistedWhatsAppSend(recipientCampaignId, String(item.subscriberId));
      if (!data?.success) throw new Error(data?.message || 'Confirmation failed.');
      setRecipientHistory((current) => current.map((row) => row.subscriberId === item.subscriberId && row.channel === 'WhatsApp'
        ? { ...row, status: 'Sent', failureReason: undefined } : row));
      setManualWhatsAppSessionRows((rows) => rows.map((row, index) => index === manualWhatsAppSessionIndex ? { ...row, status: 'Sent', failureReason: undefined } : row));
      const nextIndex = manualWhatsAppSessionIndex + 1;
      const nextRow = manualWhatsAppSessionRows[nextIndex] || null;
      if (nextRow) setManualWhatsAppSessionIndex(nextIndex);
      if (manualWhatsAppAutoNext && nextRow && nextRow.status === 'Queued' && nextChatWindow) {
        nextChatWindow.location.href = String(nextRow.providerMessageId || 'about:blank');
      } else if (nextChatWindow) {
        nextChatWindow.close();
      }
      setRecipientHistoryNotice(manualWhatsAppAutoNext && nextRow && nextChatWindow
        ? 'Manual Send confirmed. Next WhatsApp chat opened; review it and tap Send yourself.'
        : (manualWhatsAppAutoNext && nextRow
          ? 'Manual Send confirmed. Browser blocked the next chat; tap Open Current Chat to continue.'
          : (data.deliveryNote || 'Manual Send confirmed; delivery is not verified. You can now open the next recipient.')));
      api.broadcasts.getRecipientSummary(recipientCampaignId).then((summary: any) => {
        if (summary?.success) setRecipientSummary(summary.summary || null);
      }).catch(() => {});
    } catch (error: any) {
      if (nextChatWindow) nextChatWindow.close();
      setRecipientHistoryError(error?.message || 'Could not confirm manual WhatsApp Send.');
    }
  };
  const openCurrentManualWhatsApp = () => {
    if (!currentManualWhatsAppRow?.providerMessageId || manualWhatsAppSessionPaused) return;
    window.open(currentManualWhatsAppRow.providerMessageId, '_blank', 'noopener,noreferrer');
  };

  const handlePrepareRecipients = async () => {
    const camp = campaignList.find(c => c.id === recipientCampaignId);
    if (!camp) return;
    setRecipientPrepareBusy(true);
    setRecipientHistoryError('');
    try {
      const recipients = buildCampaignRecipientRows(camp);
      const prepared = await api.broadcasts.prepareRecipients(camp.id, recipients);
      if (!prepared?.success) throw new Error(prepared?.message || 'Recipient preparation failed.');
      const [history, summary] = await Promise.all([
        api.broadcasts.getRecipientHistory(camp.id, recipientPage, 100, recipientStatusFilter),
        api.broadcasts.getRecipientSummary(camp.id)
      ]);
      setRecipientHistory(Array.isArray(history?.items) ? history.items : []);
      setRecipientTotal(Number(history?.total) || 0);
      setRecipientSummary(summary?.summary || null);
      setRecipientHistoryNotice(prepared.message || `Prepared ${prepared.newlyPrepared || 0} new recipient/channel records. Ready for dispatch.`);
    } catch (err: any) {
      setRecipientHistoryNotice('');
      setRecipientHistoryError(err?.message || 'Recipient preparation failed.');
    } finally {
      setRecipientPrepareBusy(false);
    }
  };

  const handleToggleJobForDigest = (jobId: string) => {
    setSelectedJobIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
    );
  };

  const getPublicWebsiteUrl = () => 'https://jobmarkaz.pk';
  // Share the crawlable, permanent job detail URL; keep ID fallback for legacy records without a slug.
  const getPublicJobUrl = (job: any) => `${getPublicWebsiteUrl()}/jobs/${encodeURIComponent(String(job.slug || job.id || ''))}`;

  const handleInsertSelectedContent = () => {
    const pickedJobs = safeJobs.filter((job) => selectedJobIds.includes(job.id));
    const adIds = Array.from(new Set([...selectedAdIds, ...(selectedSingleAdId ? [selectedSingleAdId] : [])]));
    const pickedAds = safeAds.filter((ad) => adIds.includes(ad.id));
    if (!pickedJobs.length && !pickedAds.length) return;

    const valueFor = (job: any, field: string): string => {
      const values: Record<string, unknown> = {
        title: job.title, description: job.description || job.jobDescription || job.summary || job.shortDescription, company: job.company || job.companyName,
        location: [job.city, job.region, job.country].filter(Boolean).join(', ') || 'Pakistan',
        jobType: job.jobType || job.employmentType, category: job.jobCategory || job.category,
        salary: job.salary || job.salaryRange, education: job.education || job.educationRequired,
        experience: job.experience || job.experienceRequired,
        deadline: job.deadlineDate || job.expiryDate || 'Open Now',
        applyLink: job.applicationUrl || job.applyUrl || job.link
      };
      const value = values[field];
      return value == null || String(value).trim() === '' ? '' : String(value).trim();
    };
    const jobContent = pickedJobs.map((job: any, index: number) => {
      const fields = digestFields.map(field => {
        const value = valueFor(job, field);
        return value ? `${digestFieldLabels[field] || field}: ${value}` : '';
      }).filter(Boolean).filter(line => !line.startsWith('Job title:'));
      return [
        `${index + 1}. ${valueFor(job, 'title') || 'Job Opportunity'}`,
        ...fields,
        `View job details: ${getPublicJobUrl(job)}`
      ].join('\n');
    });
    const adContent = pickedAds.map((ad: any, index: number) => {
      const destination = String(ad.ctaUrl || '').trim() || getPublicWebsiteUrl();
      return [
        `${index + 1}. ${ad.headline || ad.title || 'Announcement'}`,
        ad.bodyText || '',
        `${ad.ctaText || 'View Details'}: ${destination}`
      ].filter(Boolean).join('\n');
    });
    const sections = [
      pickedJobs.length ? `JOB OPPORTUNITIES\n\n${jobContent.join('\n\n')}` : '',
      pickedAds.length ? `ANNOUNCEMENTS & OFFERS\n\n${adContent.join('\n\n')}` : ''
    ].filter(Boolean);
    const selectionLabel = [
      pickedJobs.length ? `${pickedJobs.length} Job${pickedJobs.length === 1 ? '' : 's'}` : '',
      pickedAds.length ? `${pickedAds.length} Ad${pickedAds.length === 1 ? '' : 's'}` : ''
    ].filter(Boolean).join(' + ');
    setLinkedAdId(pickedAds.length ? pickedAds.map(ad => ad.id).join(',') : pickedJobs.map(job => job.id).join(','));
    setTitle(`Selected Updates: ${selectionLabel}`);
    setSubject(pickedJobs.length && pickedAds.length
      ? `New Jobs & Important Updates from Our Website`
      : pickedJobs.length
        ? (pickedJobs.length === 1 ? `New Job Opportunity: ${pickedJobs[0].title || 'Now Available'}` : `${pickedJobs.length} New Job Opportunities`)
        : (pickedAds.length === 1 ? (pickedAds[0].headline || pickedAds[0].title || 'Important Announcement') : `${pickedAds.length} Important Updates`));
    setMessageBody(
      `Hello {{candidate_name}},\n\nHere are the latest updates selected for you:\n\n${sections.join('\n\n')}\n\nExplore more on our website: ${getPublicWebsiteUrl()}\nThank you for being part of our community.`
    );
    setFormError(null);
  };

  const handleInsertSelectedJobs = () => handleInsertSelectedContent();

  const handleSelectAdCampaign = (adId: string) => {
    setSelectedSingleAdId(adId);
    const ad = safeAds.find((a) => a.id === adId);
    if (!ad) return;
    setLinkedAdId(ad.id);
    const destination = String(ad.ctaUrl || '').trim() || getPublicWebsiteUrl();
    setTitle(`Advertisement: ${ad.title || ad.headline || ad.id}`);
    setSubject(ad.headline || ad.title || 'Important Advertisement');
    setMessageBody(
      `Hello {{candidate_name}},\n\n${ad.headline || ad.title || 'Featured Announcement'}\n${ad.bodyText || ''}\n\n${ad.ctaText || 'View Details'}: ${destination}\n\nWelcome to our website: ${getPublicWebsiteUrl()}\nThank you for being with us.`
    );
    setFormError(null);
  };

  const handleToggleAdForBroadcast = (adId: string) => {
    setSelectedAdIds(prev => prev.includes(adId) ? prev.filter(id => id !== adId) : [...prev, adId]);
  };
  const handleInsertSelectedAds = () => handleInsertSelectedContent();

  const toggleMultiChannelChoice = (ch: 'Email' | 'WhatsApp' | 'SMS') => {
    setSelectedMultiChannels((prev) =>
      prev.includes(ch) ? prev.filter((item) => item !== ch) : [...prev, ch]
    );
  };

  const handleApplyTemplate = (tpl: { subject: string; body: string; channel: any; audience: any }) => {
    if (tpl.channel === 'Email' && !emailEnabled) {
      setFormError('Email templates cannot be selected because Email alerts are globally disabled.');
      return;
    }
    if (tpl.channel === 'WhatsApp' && !whatsappEnabled) {
      setFormError('WhatsApp templates cannot be selected because WhatsApp alerts are globally disabled.');
      return;
    }
    if (tpl.channel === 'SMS' && !smsEnabled) {
      setFormError('SMS templates cannot be selected because SMS alerts are globally disabled.');
      return;
    }

    setSubject(tpl.subject);
    setMessageBody(tpl.body);
    setChannel(tpl.channel);
    setTargetAudience(tpl.audience);
    setTitle(`Broadcast: ${tpl.subject}`);
    setFormError(null);
    setFormSuccess(null);
    setActiveTab('compose');
  };

  const runLiveDispatch = async (
    campId: string,
    options: { selectedChannels?: Array<'Email' | 'WhatsApp' | 'SMS'>; retryFailedOnly?: boolean; resendAll?: boolean; resendOperationId?: string; providers?: { email?: string; whatsapp?: string; sms?: string } } = {}
  ) => {
    setDispatchBusyId(campId);
    setRecipientHistoryError('');
    setRecipientHistoryNotice('');
    try {
      const dispatchOptions = { ...options, providers: options.providers || composeProviders };
      const res = await api.broadcasts.dispatchCampaign(campId, dispatchOptions);
      if (!res?.success) {
        throw new Error(res?.message || 'Broadcast dispatch failed.');
      }
      if (res.readiness) setChannelReadiness(res.readiness);
      if (res.campaign) {
        setCampaignList((prev) => prev.map((c) => (c.id === res.campaign!.id ? res.campaign! : c)));
        onCampaignUpdated?.(res.campaign);
      }
      setRecipientCampaignId(campId);
      setRecipientPage(1);
      setRecipientHistory(Array.isArray(res.items) ? res.items : []);
      setRecipientTotal(Number(res.total) || 0);
      setRecipientSummary(res.summary || null);
      setRecipientHistoryNotice(
        res.message || `Dispatched: ${res.sentCount} Sent, ${res.failedCount} Failed.`
      );
      setActiveTab('recipients');
      if (whatsappOpenMode === 'auto') {
        const firstQueuedWhatsApp = (Array.isArray(res.items) ? res.items : []).find((row: any) =>
          row?.channel === 'WhatsApp' && row?.status === 'Queued' &&
          (row?.providerMessageId?.startsWith('https://wa.me/') || row?.providerMessageId?.startsWith('whatsapp://send?'))
        );
        window.setTimeout(() => {
          if (firstQueuedWhatsApp?.providerMessageId) {
            window.location.assign(firstQueuedWhatsApp.providerMessageId);
          } else {
            void openNextQueuedWhatsApp();
          }
        }, 250);
      }
      onRefreshCampaigns?.();
      return res;
    } catch (err: any) {
      setRecipientHistoryError(err?.message || 'Live provider dispatch failed.');
      throw err;
    } finally {
      setDispatchBusyId(null);
    }
  };

  const handleConfirmBulkResend = async (campaignId: string, campaignChannels: Array<'Email' | 'WhatsApp' | 'SMS'>) => {
    const channels = resendScope === 'all' ? campaignChannels : resendSelectedChannels.filter((channel) => campaignChannels.includes(channel));
    if (!channels.length) {
      setRecipientHistoryError('Select at least one campaign channel to resend.');
      return;
    }
    const channelLabel = channels.join(', ');
    const confirmed = window.confirm(
      `You are about to resend this campaign to eligible recipients on: ${channelLabel}. Recipients may receive duplicate messages. Continue?`
    );
    if (!confirmed) return;
    setRecipientRetryBusy(true);
    try {
      const result = await runLiveDispatch(campaignId, {
        resendAll: true,
        selectedChannels: channels,
        providers: composeProviders
      });
      setActiveResendOperationId(result?.hasMoreResendBatches ? String(result.resendOperationId || '') || null : null);
      setActiveResendChannels(result?.hasMoreResendBatches ? channels : []);
      setResendDialogOpen(false);
    } finally {
      setRecipientRetryBusy(false);
    }
  };

  const findNextQueuedWhatsApp = async (excludeSubscriberId?: string) => {
    const isNext = (row: any) =>
      row?.subscriberId !== excludeSubscriberId &&
      row?.channel === 'WhatsApp' && row?.status === 'Queued' &&
      (row?.providerMessageId?.startsWith('https://wa.me/') || row?.providerMessageId?.startsWith('whatsapp://send?'));

    const visibleNext = recipientHistory.find(isNext);
    if (visibleNext) return visibleNext;

    // Search every recipient page so Auto/Next does not stop at the first 100 rows.
    const pageCount = Math.ceil(Math.max(recipientTotal, 0) / 100);
    for (let page = 1; page <= pageCount; page++) {
      const result: any = await api.broadcasts.getRecipientHistory(recipientCampaignId, page, 100, 'ALL');
      if (!result?.success || !Array.isArray(result.items)) continue;
      const next = result.items.find(isNext);
      if (next) return next;
    }
    return null;
  };

  const openNextQueuedWhatsApp = async (excludeSubscriberId?: string) => {
    try {
      const next = await findNextQueuedWhatsApp(excludeSubscriberId);
      if (next?.providerMessageId) {
        window.location.assign(next.providerMessageId);
      } else {
        setRecipientHistoryNotice('No more queued WhatsApp contacts are available for this campaign.');
      }
    } catch (error: any) {
      setRecipientHistoryError(error?.message || 'Could not find the next WhatsApp contact.');
    }
  };

  const submitCampaign = async (dispatchImmediately: boolean) => {
    setFormError(null);
    setFormSuccess(null);

    if (channel === 'Email' && !emailEnabled) {
      setFormError('Cannot proceed: Email channel is globally disabled by administrator.');
      return;
    }
    if (channel === 'WhatsApp' && !whatsappEnabled) {
      setFormError('Cannot proceed: WhatsApp channel is globally disabled by administrator.');
      return;
    }
    if (channel === 'SMS' && !smsEnabled) {
      setFormError('Cannot proceed: SMS channel is globally disabled by administrator.');
      return;
    }
    if (channel === 'Multi-Channel') {
      if (!multiChannelEnabled) {
        setFormError('Cannot proceed: Enable at least one channel (Email, WhatsApp, or SMS) first.');
        return;
      }
      if (selectedMultiChannels.length === 0) {
        setFormError('Select at least one active channel (Email, WhatsApp, or SMS) for Multi-Channel broadcast.');
        return;
      }
    }

    if (manualContactsEnabled && manualContactLines.trim() && !manualContactsConsent) {
      setFormError('Confirm that every manually entered contact has agreed to receive these messages.');
      return;
    }
    if (manualContactsEnabled && manualContactLines.trim() && buildManualRecipientRows().length === 0) {
      setFormError('No valid manual contacts match the selected channel. Enter international phone numbers or valid email addresses.');
      return;
    }
    if (targetAudience === 'No Audience' && (!manualContactsEnabled || buildManualRecipientRows().length === 0)) {
      setFormError('No Audience is manual-only. Enable Manual Contacts, add valid contacts and select at least one active channel.');
      return;
    }

    if (!title.trim() || !messageBody.trim()) {
      setFormError('Please provide both campaign title and message content.');
      return;
    }

    setIsSending(true);
    const manualWhatsAppSelected = composeProviders.whatsapp === 'android-assisted' &&
      (channel === 'WhatsApp' || (channel === 'Multi-Channel' && selectedMultiChannels.includes('WhatsApp')));
    // Open a blank tab synchronously from the Dispatch button click. It can be
    // redirected to the first wa.me URL after the server has prepared the queue.
    let manualWhatsAppPopup: Window | null = dispatchImmediately && manualWhatsAppSelected
      ? window.open('about:blank', '_blank')
      : null;

    const payload: Partial<BroadcastCampaign> = {
      title: title.trim(),
      channel,
      targetAudience,
      subject: subject.trim() || title.trim(),
      messageBody: (() => {
        let content = messageBody.trim();
        if (!includeRecipientGreeting) content = content.replace(/\{\{\s*candidate_name\s*\}\}/gi, 'there');
        if (includeRecipientGreeting && !/\{\{\s*candidate_name\s*\}\}/i.test(content) && !/^hello\b/i.test(content)) {
          content = 'Hello {{candidate_name}},\n\n' + content;
        }
        if (includeBrandSignature && brandSignature.trim() && !content.toLowerCase().includes(brandSignature.trim().toLowerCase())) {
          content += '\n\nBest wishes,\n' + brandSignature.trim() + '\n{{website_url}}';
        }
        return content;
      })(),
      recipientsCount: audienceCount,
      categoryFilter: Object.keys(buildStructuredAudienceFilters()).length
        ? JSON.stringify(buildStructuredAudienceFilters())
        : 'All Categories',
      linkedAdId: linkedAdId.trim() || undefined,
      providers: { Email: composeProviders.email === 'configured' ? 'system' : composeProviders.email, WhatsApp: composeProviders.whatsapp === 'configured' ? 'system' : composeProviders.whatsapp, SMS: composeProviders.sms === 'configured' ? 'system' : composeProviders.sms },
      ...(channel === 'Multi-Channel' ? { selectedChannels: [...selectedMultiChannels] } : {})
    };

    try {
      let createdCampaign: BroadcastCampaign | undefined;
      if (onSendCampaign) {
        const res = await onSendCampaign(payload);
        if (res && typeof res === 'object' && 'success' in res) {
          if (res.success && res.campaign) {
            createdCampaign = res.campaign;
          } else {
            setFormError(res.error || 'Failed to persist broadcast draft to backend.');
            return;
          }
        }
      } else {
        const res = await api.broadcasts.create(payload as any);
        if (res && res.success && res.campaign) {
          createdCampaign = res.campaign;
        } else {
          setFormError(res?.message || 'Failed to save broadcast draft to database.');
          return;
        }
      }

      if (createdCampaign) {
        const manualRows = buildManualRecipientRows();
        if (manualRows.length > 0) {
          const preparedManual = await api.broadcasts.prepareRecipients(createdCampaign.id, manualRows);
          if (!preparedManual?.success) throw new Error(preparedManual?.message || 'Manual contacts could not be prepared.');
        }
        setCampaignList((prev) => [createdCampaign!, ...prev.filter((c) => c.id !== createdCampaign!.id)]);
        if (dispatchImmediately) {
          const dispatchRes = await runLiveDispatch(createdCampaign.id, {
            selectedChannels: channel === 'Multi-Channel' ? selectedMultiChannels : undefined,
            providers: {
              ...(channel === 'Email' || (channel === 'Multi-Channel' && selectedMultiChannels.includes('Email')) ? { email: composeProviders.email } : {}),
              ...(channel === 'WhatsApp' || (channel === 'Multi-Channel' && selectedMultiChannels.includes('WhatsApp')) ? { whatsapp: composeProviders.whatsapp } : {}),
              ...(channel === 'SMS' || (channel === 'Multi-Channel' && selectedMultiChannels.includes('SMS')) ? { sms: composeProviders.sms } : {})
            }
          });
          if (manualWhatsAppSelected) {
            const firstQueuePage = await api.broadcasts.getRecipientHistory(createdCampaign.id, 1, 100, 'Queued');
            if (!firstQueuePage?.success) throw new Error(firstQueuePage?.message || 'Manual WhatsApp queue could not be loaded after dispatch.');
            const allQueuedRows = Array.isArray(firstQueuePage.items) ? [...firstQueuePage.items] : [];
            const queuePages = Math.ceil((Number(firstQueuePage.total) || allQueuedRows.length) / 100);
            for (let page = 2; page <= queuePages; page++) {
              const nextQueuePage = await api.broadcasts.getRecipientHistory(createdCampaign.id, page, 100, 'Queued');
              if (!nextQueuePage?.success) throw new Error(nextQueuePage?.message || 'Manual WhatsApp queue page ' + page + ' could not be loaded.');
              allQueuedRows.push(...(Array.isArray(nextQueuePage.items) ? nextQueuePage.items : []));
            }
            const queued = allQueuedRows.filter((row: any) =>
              row.channel === 'WhatsApp' && row.status === 'Queued' && String(row.providerMessageId || '').startsWith('https://wa.me/')
            );
            const firstManualRow = queued[0];
            setManualWhatsAppSessionRows(queued);
            setManualWhatsAppSessionIndex(0);
            setManualWhatsAppSessionPaused(false);
            if (firstManualRow && manualWhatsAppPopup) {
              manualWhatsAppPopup.location.href = String(firstManualRow.providerMessageId);
              manualWhatsAppPopup = null;
            } else if (firstManualRow) {
              setRecipientHistoryNotice('Manual WhatsApp queue is ready. Browser blocked automatic opening; tap Open Current Chat to continue.');
            } else if (manualWhatsAppPopup) {
              manualWhatsAppPopup.close();
              manualWhatsAppPopup = null;
            }
          }
          setFormSuccess(
            dispatchRes?.message ||
              `Broadcast "${createdCampaign.title}" processed: ${dispatchRes?.sentCount || 0} sent, ${dispatchRes?.failedCount || 0} failed.`
          );
        } else {
          setFormSuccess(`Broadcast Campaign "${createdCampaign.title}" saved as Draft.`);
          setActiveTab('history');
        }
        setTitle('');
        setSubject('');
        setMessageBody('');
        setSelectedJobIds([]);
      } else {
        setTitle('');
        setSubject('');
        setMessageBody('');
        setSelectedJobIds([]);
        setActiveTab('history');
      }
    } catch (err: any) {
      if (manualWhatsAppPopup) manualWhatsAppPopup.close();
      setFormError(err?.message || 'Unexpected error while saving or dispatching broadcast.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDispatchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCampaign(false);
  };

  type SecretKeyName = 'smtpPassword' | 'sendgridApiKey' | 'resendApiKey' | 'whatsappCloudApiToken' | 'twilioAuthToken';

  const handleToggleClearSecret = (secretName: SecretKeyName) => {
    setClearSecrets(prev =>
      prev.includes(secretName) ? prev.filter(s => s !== secretName) : [...prev, secretName]
    );
  };

  const handleProviderTest = async () => {
    if (!testRecipient.trim()) {
      setProviderTestError('Enter a test recipient first.');
      return;
    }
    setIsProviderTesting(true);
    setProviderTestError(null);
    setProviderTestMessage(null);
    try {
      const result = await api.communicationProviders.test({ channel: testChannel, recipient: testRecipient.trim() });
      if (result?.success) setProviderTestMessage(result.message || 'Test accepted by provider.');
      else setProviderTestError(result?.message || 'Provider did not accept the test message.');
    } catch (err: any) {
      setProviderTestError(err?.message || 'Provider test request failed.');
    } finally {
      setIsProviderTesting(false);
    }
  };

  const handleSaveProviders = async (e: React.FormEvent) => {
    e.preventDefault();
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

      // Secrets (only include non-empty values)
      smtpPassword: smtpPasswordInput.trim() || undefined,
      sendgridApiKey: sendgridApiKeyInput.trim() || undefined,
      resendApiKey: resendApiKeyInput.trim() || undefined,
      whatsappCloudApiToken: whatsappCloudApiTokenInput.trim() || undefined,
      twilioAuthToken: twilioAuthTokenInput.trim() || undefined,

      clearSecrets: clearSecrets.length > 0 ? clearSecrets : undefined
    };

    try {
      const res = await api.communicationProviders.update(payload);
      if (res && res.success && res.config) {
        setSafeProviderConfig(res.config);
        // Clear secret input states
        setSmtpPasswordInput('');
        setSendgridApiKeyInput('');
        setResendApiKeyInput('');
        setWhatsappCloudApiTokenInput('');
        setTwilioAuthTokenInput('');
        setClearSecrets([]);

        setProviderSaveSuccess(true);
        setTimeout(() => setProviderSaveSuccess(false), 5000);

        if (onUpdateCommConfig) {
          onUpdateCommConfig({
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
        }
      } else {
        setProviderSaveError(res?.message || 'Failed to persist provider configuration to database.');
      }
    } catch (err: any) {
      console.error('[AdminBroadcastCenter] Provider save error:', err);
      setProviderSaveError(err?.message || 'Network error updating provider configuration.');
    } finally {
      setIsProviderSaving(false);
    }
  };

  return (
    <div className={`admin-settings-mobile-compact ${embedded ? 'space-y-2.5 sm:space-y-3' : 'space-y-3 sm:space-y-4'} text-white`}>
      {/* Compact Top Banner & Sub-Tabs */}
      <div className={`bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl ${embedded ? 'p-2.5 sm:p-3.5' : 'p-3 sm:p-4'} shadow-lg space-y-2.5`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-indigo-400 text-[10px] font-bold uppercase tracking-wider">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lockedChannel ? `${lockedChannel} Broadcast` : 'Unified Multi-Channel Broadcast'}</span>
            </div>
            <h2 className="text-sm sm:text-base font-black text-white truncate">
              {lockedChannel ? `${lockedChannel} Campaigns & Delivery Tracking` : 'Job / Ad Multi-Channel Broadcast & Dispatch'}
            </h2>
          </div>

          {channelReadiness && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] shrink-0">
              {(['email', 'whatsapp', 'sms'] as const).map((ch) => {
                const r = channelReadiness[ch];
                const label = ch === 'email' ? 'Email' : ch === 'whatsapp' ? 'WA' : 'SMS';
                return (
                  <span
                    key={ch}
                    title={r?.reason || `${label}: ${r?.ready ? 'Gateway Ready' : 'Not Configured'}`}
                    className={`px-2 py-0.5 rounded-md font-bold border whitespace-nowrap ${
                      r?.ready
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    {label}: {r?.ready ? 'Ready' : 'No Key'}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Compact Scrollable Sub-tabs (Single clean bar on mobile) */}
        <div className="bg-slate-950 border border-slate-800 rounded-lg p-1 flex items-center gap-1 overflow-x-auto scrollbar-none text-[11px]">
          {[
            { id: 'compose', label: 'Compose', icon: Send },
            { id: 'transactional', label: 'Transactional Messages', icon: ShieldCheck },
            { id: 'central-history', label: 'Central History', icon: Clock },
            { id: 'history', label: `History (${visibleCampaigns.length})`, icon: Clock },
            { id: 'recipients', label: 'Sent / Failed', icon: Users },
            { id: 'schedule', label: 'Schedule', icon: Clock },
            { id: 'subscribers', label: `Plans (${safeSubscribers.length})`, icon: Users },
            { id: 'templates', label: 'Templates', icon: FileText },
            { id: 'bulk', label: 'Bulk Notify', icon: Bell },
            ...(!hideProvidersTab ? [{ id: 'providers', label: 'Gateways', icon: Layers }, { id: 'phone-otp', label: 'Phone OTP', icon: ShieldCheck }, { id: 'communication-consent', label: 'Registration Consent', icon: ShieldCheck }, { id: 'sms-history', label: 'SMS History', icon: Clock }] : [])
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as any)}
                className={`px-2.5 py-1.5 rounded-md font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-amber-500 text-slate-950 shadow-sm font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Global Channel Master-Switch Compact Strip */}
      {!embedded && (
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-[10px] sm:text-xs">
          <div className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${
            emailEnabled ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            <span className="truncate font-bold">Email: {emailEnabled ? 'ON' : 'OFF'}</span>
            <Mail className="w-3.5 h-3.5 shrink-0" />
          </div>
          <div className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${
            whatsappEnabled ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            <span className="truncate font-bold">WhatsApp: {whatsappEnabled ? 'ON' : 'OFF'}</span>
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          </div>
          <div className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${
            smsEnabled ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            <span className="truncate font-bold">SMS: {smsEnabled ? 'ON' : 'OFF'}</span>
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
          </div>
        </div>
      )}

      {activeTab === 'central-history' && <CentralHistoryAuditPanel onOpenSchedulerSchedule={(id, mode) => { setScheduleSection('unified'); setCentralHistoryScheduleRequest({ id, mode, token: Date.now() }); setActiveTab('schedule'); }} />}

      {activeTab === 'transactional' && (() => {
        const purposeOptions = Array.from(
          new Set(transactionalEventDefinitions.map((ev: any) => String(ev.purpose || '')).filter(Boolean))
        );
        const filteredEvents = transactionalEventDefinitions.filter((ev: any) => {
          if (transactionalEventPurposeFilter !== 'ALL' && ev.purpose !== transactionalEventPurposeFilter) return false;
          const q = transactionalEventSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(ev.label || '').toLowerCase().includes(q) ||
            String(ev.id || '').toLowerCase().includes(q) ||
            String(ev.purpose || '').toLowerCase().includes(q)
          );
        });
        const enabledEventCount = transactionalEventDefinitions.filter(
          (ev: any) => transactionalConfig.events?.[ev.id]?.enabled === true
        ).length;
        const filteredTxHistory = transactionalHistory.filter((item: any) => {
          if (transactionalHistoryStatusFilter !== 'ALL' && String(item.status || '').toLowerCase() !== transactionalHistoryStatusFilter.toLowerCase()) return false;
          const q = transactionalHistorySearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(item.title || '').toLowerCase().includes(q) ||
            String(item.purpose || '').toLowerCase().includes(q) ||
            String(item.status || '').toLowerCase().includes(q)
          );
        });
        const txTabs: Array<{ id: 'events' | 'manual' | 'test' | 'history'; label: string; hint: string }> = [
          { id: 'events', label: 'Automated Events', hint: `${enabledEventCount}/${transactionalEventDefinitions.length} active` },
          { id: 'manual', label: 'Manual Message', hint: `${transactionalSelectedUsers.length}/200 selected` },
          { id: 'test', label: 'Test Gateway', hint: transactionalTestChannel },
          { id: 'history', label: 'Message History', hint: `${transactionalHistory.length} logs` },
        ];

        return (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
            {/* Header + Master Switch */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-800 pb-4">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Transactional Message Center</h3>
                <p className="mt-1 text-xs text-slate-400 max-w-2xl leading-relaxed">
                  Account, security, service, subscription and payment messages only. Promotional campaigns must use Broadcast Campaigns and respect channel permissions.
                </p>
              </div>
              <div className="flex flex-col sm:items-end gap-1 shrink-0">
                <label className={`inline-flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-semibold min-h-[40px] ${
                  transactionalConfig.masterEnabled
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300'
                } ${transactionalMasterSaving || transactionalBusy ? 'opacity-60' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={transactionalConfig.masterEnabled === true}
                    disabled={transactionalMasterSaving || transactionalBusy}
                    onChange={e => void saveTransactionalMaster(e.target.checked)}
                    className="w-4 h-4 accent-emerald-400"
                  />
                  <span>Transactional Master {transactionalConfig.masterEnabled ? 'ON' : 'OFF'}</span>
                </label>
                <span className="text-[11px] text-slate-400" role="status" aria-live="polite">
                  {transactionalMasterSaving ? 'Saving master switch…' : 'Auto-saves immediately'}
                </span>
              </div>
            </div>

            {/* Sub-tab Navigation */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {txTabs.map(tab => {
                const isActive = transactionalSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTransactionalSection(tab.id)}
                    className={`text-left rounded-xl border px-3 py-2.5 transition-colors min-h-[48px] ${
                      isActive
                        ? 'border-indigo-400/70 bg-indigo-500/15 text-white'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span className="block text-xs font-semibold leading-tight truncate">{tab.label}</span>
                    <span className={`block text-[11px] mt-0.5 tabular-nums truncate ${isActive ? 'text-indigo-200' : 'text-slate-500'}`}>
                      {tab.hint}
                    </span>
                  </button>
                );
              })}
            </div>

            {transactionalError && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">{transactionalError}</p>}
            {transactionalNotice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">{transactionalNotice}</p>}

            {/* 1. Automated Events */}
            {transactionalSection === 'events' && (
              <section className="space-y-4">
                {!transactionalConfig.masterEnabled && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
                    Transactional Master is currently OFF. You can still configure and save event templates below, then turn Master ON when ready.
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={transactionalEventSearch}
                      onChange={e => setTransactionalEventSearch(e.target.value)}
                      placeholder="Search event name or purpose…"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter transactional events by purpose"
                      value={transactionalEventPurposeFilter}
                      onChange={e => setTransactionalEventPurposeFilter(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
                    >
                      <option value="ALL">All purposes</option>
                      {purposeOptions.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {filteredEvents.map((event: any) => {
                    const item = transactionalConfig.events?.[event.id] || {
                      enabled: false,
                      subject: event.label,
                      body: 'Hello {{candidate_name}},\n\n{{message}}',
                      channels: ['Email'],
                      providers: { Email: 'system', WhatsApp: 'system', SMS: 'system' },
                    };
                    const activeChannels: Array<'Email' | 'WhatsApp' | 'SMS'> = Array.isArray(item.channels) ? item.channels : [];
                    const isExpanded = expandedTransactionalEvents[event.id] ?? item.enabled === true;

                    return (
                      <div key={event.id} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-xs sm:text-sm font-semibold text-white">{event.label}</span>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-[11px] text-slate-400">Purpose: {event.purpose}</span>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className={`text-[11px] font-medium ${item.enabled ? 'text-emerald-300' : 'text-slate-500'}`}>
                                {item.enabled ? `ON (${activeChannels.join(', ') || 'No channel'})` : 'OFF'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedTransactionalEvents(p => ({ ...p, [event.id]: !isExpanded }))}
                              className="rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white"
                            >
                              {isExpanded ? 'Hide options' : 'Customize'}
                            </button>
                            <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={item.enabled === true}
                                onChange={e => {
                                  const checked = e.target.checked;
                                  setTransactionalConfig((p: any) => ({
                                    ...p,
                                    events: { ...p.events, [event.id]: { ...item, enabled: checked } },
                                  }));
                                  if (checked) setExpandedTransactionalEvents(p => ({ ...p, [event.id]: true }));
                                }}
                                className="accent-emerald-400"
                              />
                              <span>ON</span>
                            </label>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-slate-800/80 pt-3 space-y-3">
                            <label className="block text-xs text-slate-300">
                              Subject / title
                              <input
                                value={item.subject || ''}
                                maxLength={160}
                                onChange={e => setTransactionalConfig((p: any) => ({
                                  ...p,
                                  events: { ...p.events, [event.id]: { ...item, subject: e.target.value } },
                                }))}
                                placeholder="Subject / title"
                                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                              />
                            </label>
                            <label className="block text-xs text-slate-300">
                              Message template
                              <textarea
                                rows={3}
                                maxLength={4000}
                                value={item.body || ''}
                                onChange={e => setTransactionalConfig((p: any) => ({
                                  ...p,
                                  events: { ...p.events, [event.id]: { ...item, body: e.target.value } },
                                }))}
                                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                              />
                            </label>
                            <div className="space-y-2">
                              <span className="block text-xs text-slate-300">Channels</span>
                              <div className="flex flex-wrap gap-2">
                                {(['Email', 'WhatsApp', 'SMS'] as const).map(ch => {
                                  const active = activeChannels.includes(ch);
                                  return (
                                    <label
                                      key={ch}
                                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                                        active ? 'border-indigo-400/70 bg-indigo-500/15 text-white' : 'border-slate-800 bg-slate-900 text-slate-400'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={active}
                                        onChange={e => setTransactionalConfig((p: any) => ({
                                          ...p,
                                          events: {
                                            ...p.events,
                                            [event.id]: {
                                              ...item,
                                              channels: e.target.checked
                                                ? [...activeChannels, ch]
                                                : activeChannels.filter((x: string) => x !== ch),
                                            },
                                          },
                                        }))}
                                        className="accent-indigo-400"
                                      />
                                      <span>{ch}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Only show gateway selector for checked channels */}
                            {activeChannels.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                                {(['Email', 'WhatsApp', 'SMS'] as const)
                                  .filter(ch => activeChannels.includes(ch))
                                  .map(ch => (
                                    <label key={ch} className="block text-[11px] text-slate-400">
                                      {ch} Gateway
                                      <select
                                        value={item.providers?.[ch] || 'system'}
                                        onChange={e => setTransactionalConfig((p: any) => ({
                                          ...p,
                                          events: {
                                            ...p.events,
                                            [event.id]: {
                                              ...item,
                                              providers: { ...(item.providers || {}), [ch]: e.target.value },
                                            },
                                          },
                                        }))}
                                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                                      >
                                        <option value="configured">Use configured gateway</option>
                                        {ch === 'Email' && <><option value="resend">Resend</option><option value="sendgrid">SendGrid</option></>}
                                        {ch === 'WhatsApp' && <><option value="meta-cloud">Meta Cloud</option><option value="twilio">Twilio</option><option value="qr-gateway">WhatsApp QR</option><option value="android-assisted">Android Assisted</option></>}
                                        {ch === 'SMS' && <><option value="android-sim">Android SIM</option><option value="twilio">Twilio</option></>}
                                      </select>
                                    </label>
                                  ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!filteredEvents.length && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-6 text-center text-xs text-slate-500">
                      No transactional events match this search or purpose filter.
                    </div>
                  )}
                </div>

                <div className="flex justify-end border-t border-slate-800 pt-3">
                  <button
                    type="button"
                    onClick={saveTransactionalSettings}
                    disabled={transactionalBusy}
                    className="rounded-lg bg-indigo-500 hover:bg-indigo-400 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50 min-h-[40px]"
                  >
                    {transactionalBusy ? 'Saving…' : 'Save Transactional Settings'}
                  </button>
                </div>
              </section>
            )}

            {/* 2. Manual Transactional Message */}
            {transactionalSection === 'manual' && (
              <section className="space-y-4">
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 leading-relaxed">
                  Only specifically selected accounts are accepted (maximum 200). You can import accounts selected in the Broadcast audience builder. Broad audiences and promotional content are blocked. SMS STOP and rate-limit rules remain active.
                </p>

                {/* Step 01: Message Details */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
                  <h4 className="text-xs font-bold text-white">01. Message Details</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs text-slate-300">
                      Title
                      <input value={transactionalTitle} onChange={e => setTransactionalTitle(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                    </label>
                    <label className="block text-xs text-slate-300">
                      Purpose / Category
                      <select value={transactionalPurpose} onChange={e => setTransactionalPurpose(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                        <option value="account">Account</option>
                        <option value="security">Security</option>
                        <option value="service">Service / Job</option>
                        <option value="subscription">Subscription</option>
                        <option value="payment">Payment</option>
                      </select>
                    </label>
                  </div>
                  <label className="block text-xs text-slate-300">
                    Description
                    <input value={transactionalDescription} onChange={e => setTransactionalDescription(e.target.value)} maxLength={1000} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                  </label>
                  <label className="block text-xs text-slate-300">
                    Subject / Heading
                    <input value={transactionalSubject} onChange={e => setTransactionalSubject(e.target.value)} maxLength={160} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                  </label>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="tx-manual-body" className="text-xs text-slate-300">Editable Message</label>
                      <div className="flex flex-wrap gap-1">
                        {['{{candidate_name}}', '{{website_url}}', '{{message}}'].map(tok => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() => setTransactionalBody(prev => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tok}`)}
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-indigo-200 hover:border-indigo-400"
                          >
                            {tok}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      id="tx-manual-body"
                      value={transactionalBody}
                      onChange={e => setTransactionalBody(e.target.value)}
                      maxLength={4000}
                      rows={4}
                      placeholder="Use {{candidate_name}} and {{website_url}} placeholders."
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-cyan-300">Message Preview</p>
                    <p className="text-xs font-bold text-white">{transactionalSubject || transactionalTitle || 'Message subject preview'}</p>
                    <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-300">
                      {transactionalBody
                        .replace(/\{\{\s*candidate_name\s*\}\}/gi, safeUsers.find((u: any) => transactionalSelectedUsers.includes(String(u.id)))?.name || 'Candidate')
                        .replace(/\{\{\s*website_url\s*\}\}/gi, typeof window !== 'undefined' ? window.location.origin : 'https://jobmarkaz.pk')
                        .replace(/\{\{\s*message\s*\}\}/gi, transactionalDescription)}
                    </p>
                  </div>
                </div>

                {/* Step 02: Channels & Gateways */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
                  <h4 className="text-xs font-bold text-white">02. Channels &amp; Gateways</h4>
                  <div className="flex flex-wrap gap-2">
                    {(['Email', 'WhatsApp', 'SMS'] as const).map(ch => {
                      const active = transactionalChannels.includes(ch);
                      return (
                        <label
                          key={ch}
                          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer min-h-[40px] ${
                            active ? 'border-emerald-400/70 bg-emerald-500/15 text-white' : 'border-slate-800 bg-slate-900 text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={e => setTransactionalChannels(prev => e.target.checked ? [...prev, ch] : prev.filter(x => x !== ch))}
                            className="accent-emerald-400"
                          />
                          <span>{ch}</span>
                        </label>
                      );
                    })}
                  </div>
                  {transactionalChannels.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      {transactionalChannels.map(ch => (
                        <label key={ch} className="block text-[11px] text-slate-400">
                          {ch} Gateway
                          <select
                            value={transactionalProviders[ch] || 'system'}
                            onChange={e => setTransactionalProviders((p: any) => ({ ...p, [ch]: e.target.value }))}
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                          >
                            <option value="configured">Use configured gateway</option>
                            {ch === 'Email' && <><option value="resend">Resend</option><option value="sendgrid">SendGrid</option></>}
                            {ch === 'WhatsApp' && <><option value="meta-cloud">Meta Cloud</option><option value="twilio">Twilio</option><option value="qr-gateway">WhatsApp QR</option><option value="android-assisted">Android Assisted</option></>}
                            {ch === 'SMS' && <><option value="android-sim">Android SIM</option><option value="twilio">Twilio</option></>}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* Step 03: Recipients & Timing */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-white tabular-nums">
                      03. Select Portal Accounts ({transactionalSelectedUsers.length}/200)
                    </h4>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!selectedAudienceUserIds.length}
                        onClick={() => setTransactionalSelectedUsers([...new Set(selectedAudienceUserIds)].slice(0, 200))}
                        className="rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-200 disabled:opacity-40"
                      >
                        Import Existing Audience ({selectedAudienceUserIds.length})
                      </button>
                      {transactionalSelectedUsers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTransactionalSelectedUsers([])}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    value={transactionalUserSearch}
                    onChange={e => setTransactionalUserSearch(e.target.value)}
                    placeholder="Search name / email…"
                    className="w-full sm:max-w-xs rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-900/40">
                    {safeUsers
                      .filter((u: any) => (String(u.name || '') + ' ' + String(u.email || '')).toLowerCase().includes(transactionalUserSearch.toLowerCase()))
                      .slice(0, 300)
                      .map((u: any) => (
                        <label key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800/60 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={transactionalSelectedUsers.includes(String(u.id))}
                            onChange={e => setTransactionalSelectedUsers(prev =>
                              e.target.checked
                                ? (prev.length < 200 ? [...prev, String(u.id)] : prev)
                                : prev.filter(id => id !== String(u.id))
                            )}
                            className="accent-emerald-400"
                          />
                          <span className="min-w-0 truncate">{u.name || 'Account'} · {u.email || 'No email'} · {u.role || 'User'}</span>
                        </label>
                      ))}
                  </div>

                  {/* Delivery timing toggle */}
                  <div className="border-t border-slate-800 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-1 self-start">
                      <button
                        type="button"
                        onClick={() => { setTransactionalDeliveryMode('now'); setTransactionalSendAt(''); }}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold ${transactionalDeliveryMode === 'now' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}
                      >
                        Send Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setTransactionalDeliveryMode('schedule')}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold ${transactionalDeliveryMode === 'schedule' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'}`}
                      >
                        Schedule (Pakistan)
                      </button>
                    </div>
                    {transactionalDeliveryMode === 'schedule' && (
                      <input
                        type="datetime-local"
                        value={transactionalSendAt}
                        onChange={e => setTransactionalSendAt(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white tabular-nums"
                      />
                    )}
                    <button
                      type="button"
                      onClick={submitTransactionalMessage}
                      disabled={
                        transactionalBusy ||
                        !transactionalTitle.trim() ||
                        !transactionalDescription.trim() ||
                        !transactionalBody.trim() ||
                        !transactionalSelectedUsers.length ||
                        !transactionalChannels.length ||
                        (transactionalDeliveryMode === 'schedule' && !transactionalSendAt)
                      }
                      className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40 min-h-[40px]"
                    >
                      {transactionalBusy ? 'Processing…' : transactionalSendAt ? 'Schedule Transactional Message' : 'Send Transactional Message'}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* 3. Test Gateway Message */}
            {transactionalSection === 'test' && (
              <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-white">Test Gateway Message</h4>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Enter a test-only destination. SMS / WhatsApp use a phone number with country code (e.g. +92…). Email uses an email address. This test does not use the broadcast audience or consume customer quota.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs text-slate-300">
                    Channel
                    <select
                      value={transactionalTestChannel}
                      onChange={e => {
                        setTransactionalTestChannel(e.target.value as any);
                        setTransactionalTestProvider('system');
                        setTransactionalTestRecipient('');
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option>Email</option>
                      <option>WhatsApp</option>
                      <option>SMS</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-300">
                    Gateway Provider
                    <select
                      value={transactionalTestProvider}
                      onChange={e => setTransactionalTestProvider(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="configured">Use configured gateway</option>
                      {transactionalTestChannel === 'Email' && <><option value="resend">Resend</option><option value="sendgrid">SendGrid</option></>}
                      {transactionalTestChannel === 'WhatsApp' && <><option value="meta-cloud">Meta Cloud</option><option value="twilio">Twilio</option><option value="qr-gateway">WhatsApp QR</option><option value="android-assisted">Android Assisted</option></>}
                      {transactionalTestChannel === 'SMS' && <><option value="android-sim">Android SIM</option><option value="twilio">Twilio</option></>}
                    </select>
                  </label>
                </div>
                <label className="block text-xs font-medium text-slate-300">
                  {transactionalTestChannel === 'Email' ? 'Test Email Address' : 'Test Phone Number'}
                  <input
                    type={transactionalTestChannel === 'Email' ? 'email' : 'tel'}
                    autoComplete="off"
                    value={transactionalTestRecipient}
                    onChange={e => setTransactionalTestRecipient(e.target.value)}
                    placeholder={transactionalTestChannel === 'Email' ? 'name@example.com' : '+923001234567'}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-300">
                  Test Message
                  <textarea
                    value={transactionalTestMessage}
                    onChange={e => setTransactionalTestMessage(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                </label>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={sendTransactionalTest}
                    disabled={transactionalBusy || !transactionalTestMessage.trim() || !transactionalTestRecipient.trim()}
                    className="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-5 py-2 text-xs font-bold text-slate-950 disabled:opacity-40 min-h-[40px]"
                  >
                    {transactionalBusy ? 'Sending…' : 'Send Test'}
                  </button>
                </div>
              </section>
            )}

            {/* 4. Transactional Message History */}
            {transactionalSection === 'history' && (
              <section className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                      <input
                        type="search"
                        value={transactionalHistorySearch}
                        onChange={e => setTransactionalHistorySearch(e.target.value)}
                        placeholder="Search title, purpose, or status…"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                    <select
                      aria-label="Filter transactional history by status"
                      value={transactionalHistoryStatusFilter}
                      onChange={e => setTransactionalHistoryStatusFilter(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    >
                      <option value="ALL">All statuses</option>
                      {Array.from(new Set(transactionalHistory.map((h: any) => String(h.status || '')).filter(Boolean))).map(st => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={loadTransactionalCenter}
                    disabled={transactionalBusy}
                    className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 shrink-0"
                  >
                    Refresh
                  </button>
                </div>

                {transactionalBusy && <p className="text-xs text-slate-400">Loading / processing…</p>}
                <p className="text-[11px] text-slate-500">
                  Provider acceptance is shown as Sent; Android SIM / assisted items remain Pending until confirmed. Delivered is counted only with a gateway delivery receipt.
                </p>

                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2.5">Title</th>
                        <th className="p-2.5">Purpose</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Sent</th>
                        <th className="p-2.5 text-right">Delivered</th>
                        <th className="p-2.5 text-right">Failed</th>
                        <th className="p-2.5 text-right">Pending</th>
                        <th className="p-2.5">Created</th>
                        <th className="p-2.5 text-right">Report</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 tabular-nums">
                      {filteredTxHistory.map((item: any) => (
                        <tr key={item.id} className="text-slate-300 hover:bg-slate-800/30">
                          <td className="p-2.5 font-medium text-white">{item.title}</td>
                          <td className="p-2.5">{item.purpose}</td>
                          <td className="p-2.5">{item.status}</td>
                          <td className="p-2.5 text-right text-emerald-300">{item.sentCount || 0}</td>
                          <td className="p-2.5 text-right text-cyan-300">{item.deliveredCount || 0}</td>
                          <td className="p-2.5 text-right text-rose-300">{item.failedCount || 0}</td>
                          <td className="p-2.5 text-right text-amber-300">{item.pendingCount || 0}</td>
                          <td className="p-2.5 whitespace-nowrap text-slate-400">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</td>
                          <td className="p-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => loadTransactionalReport(item.id)}
                              className="rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!filteredTxHistory.length && (
                        <tr>
                          <td colSpan={9} className="p-6 text-center text-xs text-slate-500">
                            {transactionalHistory.length ? 'No messages match this filter.' : 'No transactional messages sent yet.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {transactionalReport && (
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-xs text-white">Delivery Report</b>
                      <button type="button" onClick={() => setTransactionalReport(null)} className="text-xs text-slate-400 hover:text-white">Close</button>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums">
                      {Object.entries(transactionalReport.summary || {}).map(([key, value]) => (
                        <span key={key}>{key}: <strong className="text-white">{String(value)}</strong></span>
                      ))}
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70">
                      {(transactionalReport.items || []).map((row: any, idx: number) => (
                        <div key={idx} className="flex flex-wrap justify-between gap-2 py-2 text-[11px] text-slate-400">
                          <span>{row.recipientMasked} · {row.channel} · {row.provider}</span>
                          <span className={row.error ? 'text-rose-300' : 'text-slate-300'}>
                            {row.status}{row.error ? ' · ' + row.error : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        );
      })()}

      {/* TAB 1: COMPOSE CAMPAIGN */}
      {activeTab === 'compose' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
          {/* Main Compose Form */}
          <form onSubmit={handleDispatchCampaign} className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <h3 className="text-xs sm:text-sm font-black flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-amber-400" />
                <span>Compose &amp; Dispatch Broadcast</span>
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-emerald-400 font-bold">
                Reach: ~{audienceCount}
              </span>
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            {/* Quick Posted Job(s) / Ad Picker */}
            {(safeJobs.length > 0 || safeAds.length > 0) && (
              <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px] font-black text-white">Attach Posted Job(s) or Ad</span>
                  </div>
                  <div className="inline-flex bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setPickerTab('jobs')}
                      className={`px-2 py-1 rounded font-bold cursor-pointer ${pickerTab === 'jobs' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}
                    >
                      Jobs ({safeJobs.length}) · {selectedJobIds.length} selected
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerTab('ads')}
                      className={`px-2 py-1 rounded font-bold cursor-pointer ${pickerTab === 'ads' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'}`}
                    >
                      Ads ({safeAds.length}) · {selectedAdIds.length} selected
                    </button>
                  </div>
                </div>

                {pickerTab === 'jobs' ? (
                  safeJobs.length === 0 ? (
                    <p className="text-[10px] text-slate-500">No posted jobs loaded.</p>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap justify-end gap-1">
                        <button type="button" onClick={() => setSelectedJobIds(safeJobs.map(job => job.id))} className="text-[9px] px-2 py-1 rounded bg-slate-800 text-amber-200">Select all {safeJobs.length}</button>
                        <button type="button" onClick={() => setSelectedJobIds([])} className="text-[9px] px-2 py-1 rounded bg-slate-800 text-slate-300">Deselect all</button>
                      </div>
                      <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 pr-1">
                        {visiblePickerJobs.map((job) => {
                          const checked = selectedJobIds.includes(job.id);
                          return (
                            <label
                              key={job.id}
                              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer truncate ${
                                checked
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleJobForDigest(job.id)}
                                className="accent-amber-500 shrink-0"
                              />
                              <span className="truncate font-semibold">{job.title}</span>
                              <span className="text-[9px] text-slate-500 shrink-0">({job.city || 'PK'})</span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-2">
                        <div className="text-[10px] font-bold text-slate-300">Digest fields — choose fields and set their order</div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                          {Object.entries(digestFieldLabels).map(([field, label]) => (
                            <label key={field} className="flex items-center gap-1 text-[9px] text-slate-400">
                              <input type="checkbox" checked={digestFields.includes(field)} onChange={() => toggleDigestField(field)} className="accent-amber-500" />
                              {label}
                            </label>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {digestFields.map((field, index) => (
                            <span key={field} className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-1 text-[9px] text-amber-200">
                              {index + 1}. {digestFieldLabels[field]}
                              <button type="button" onClick={() => moveDigestField(field, -1)} disabled={index === 0} aria-label={`Move ${field} up`} className="disabled:opacity-30">↑</button>
                              <button type="button" onClick={() => moveDigestField(field, 1)} disabled={index === digestFields.length - 1} aria-label={`Move ${field} down`} className="disabled:opacity-30">↓</button>
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-400">
                          {selectedJobIds.length} job(s) selected · Page {jobPickerPage} of {jobPickerPages}
                        </span>
                        <div className="flex items-center gap-1"><button type="button" disabled={jobPickerPage <= 1} onClick={() => setJobPickerPage(p => Math.max(1, p - 1))} className="px-2 py-1 rounded bg-slate-800 disabled:opacity-30">Previous</button><button type="button" disabled={jobPickerPage >= jobPickerPages} onClick={() => setJobPickerPage(p => Math.min(jobPickerPages, p + 1))} className="px-2 py-1 rounded bg-slate-800 disabled:opacity-30">Next</button></div>
                        <button
                          type="button"
                          disabled={selectedJobIds.length === 0}
                          onClick={handleInsertSelectedJobs}
                          className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          Fill Broadcast from Job(s)
                        </button>
                      </div>
                    </div>
                  )
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      <button type="button" onClick={() => setSelectedAdIds(safeAds.map(ad => ad.id))} className="text-[9px] px-2 py-1 rounded bg-slate-800 text-emerald-200">Select all {safeAds.length}</button>
                      <button type="button" onClick={() => setSelectedAdIds([])} className="text-[9px] px-2 py-1 rounded bg-slate-800 text-slate-300">Deselect all</button>
                    </div>
                    <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {visiblePickerAds.map(ad => (
                        <label key={ad.id} className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] cursor-pointer ${selectedAdIds.includes(ad.id) ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-300'}`}>
                          <input type="checkbox" checked={selectedAdIds.includes(ad.id)} onChange={() => handleToggleAdForBroadcast(ad.id)} className="accent-emerald-400" />
                          <span className="truncate">{ad.title || ad.headline || ad.id}</span>
                          <span className="text-[9px] text-slate-500">({ad.status})</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400">{selectedAdIds.length} ad(s) selected · Page {adPickerPage} of {adPickerPages}</span>
                      <div className="flex items-center gap-1"><button type="button" disabled={adPickerPage <= 1} onClick={() => setAdPickerPage(p => Math.max(1, p - 1))} className="px-2 py-1 rounded bg-slate-800 disabled:opacity-30">Previous</button><button type="button" disabled={adPickerPage >= adPickerPages} onClick={() => setAdPickerPage(p => Math.min(adPickerPages, p + 1))} className="px-2 py-1 rounded bg-slate-800 disabled:opacity-30">Next</button></div>
                      <button type="button" disabled={!selectedAdIds.length} onClick={handleInsertSelectedAds} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[10px] font-black disabled:opacity-40">Fill Broadcast from Ad(s)</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <details className="rounded-xl border-2 border-indigo-400/50 bg-indigo-500/10 p-3 group shadow-lg shadow-indigo-950/20">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-black text-indigo-100">
                <span>✦ Manual Contacts · Optional / Manual-only</span>
                <span className="text-[10px] text-slate-500 group-open:hidden">Open only when needed ▾</span>
                <span className="hidden text-[10px] text-slate-500 group-open:inline">Hide ▴</span>
              </summary>
              <div className="mt-3 space-y-2">
                <p className="rounded-lg border border-indigo-400/30 bg-slate-950/70 p-2 text-[10px] leading-relaxed text-indigo-100">Use this section to message contacts who are not in the portal audience. Add one phone number or email per line and confirm consent. Manual-only mode is available from Target Audience → No Audience.</p>
                <label className="flex items-center justify-between gap-3 text-[10px] text-slate-200">
                  <span>Add recipients outside the selected audience</span>
                  <input type="checkbox" checked={manualContactsEnabled} onChange={e => setManualContactsEnabled(e.target.checked)} className="w-4 h-4 accent-indigo-400" />
                </label>
                {manualContactsEnabled && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-slate-300">Manual Phone Numbers / Email Addresses (optional)</div>
                    <textarea rows={3} value={manualContactLines} onChange={e => setManualContactLines(e.target.value)} placeholder={'Ali Khan | +923001234567\nSara Ahmed | +923111234567\nCustomer | customer@example.com'} className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs font-mono" />
                    <p className="text-[10px] text-slate-500">Optional name format: Name | phone number or Name | email. If no name is entered, the contact details are used as the fallback greeting.</p>
                    <label className="inline-flex items-center gap-2 text-[10px] text-indigo-300 cursor-pointer">
                      Import CSV contacts
                      <input type="file" accept=".csv,text/csv" className="hidden" onChange={async e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 1024 * 1024) { setFormError('CSV must be 1 MB or smaller.'); return; }
                        try { setManualContactLines(await file.text()); setFormError(null); }
                        catch { setFormError('Could not read the selected CSV file.'); }
                        e.currentTarget.value = '';
                      }} />
                    </label>
                    <label className="flex items-start gap-2 text-[10px] text-amber-200">
                      <input type="checkbox" checked={manualContactsConsent} onChange={e => setManualContactsConsent(e.target.checked)} className="mt-0.5 accent-amber-400" />
                      <span>I confirm these manually entered contacts have agreed to receive the selected SMS, Email or WhatsApp messages. Opt-out and provider safety checks still apply.</span>
                    </label>
                    <p className="text-[9px] text-slate-500">One contact per line, comma or semicolon. Phone numbers are encrypted in the delivery ledger; history shows masked contacts.</p>
                  </div>
                )}
              </div>
            </details>
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-300 mb-1 text-[11px]">Campaign Name</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. FPSC Gazette Urgent Alert"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1 text-[11px]">Linked Job / Ad ID (optional)</label>
                  <input
                    type="text"
                    value={linkedAdId}
                    onChange={(e) => setLinkedAdId(e.target.value)}
                    maxLength={160}
                    placeholder="Job or Ad ID"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-300 mb-1 text-[11px]">Channel</label>
                  {lockedChannel ? (
                    <div className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-bold flex items-center justify-between text-xs">
                      <span>
                        {lockedChannel === 'Email'
                          ? '📧 Email Campaign'
                          : lockedChannel === 'WhatsApp'
                          ? '💬 Official WhatsApp'
                          : '📱 Direct SMS'}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                        (lockedChannel === 'Email' ? emailEnabled : lockedChannel === 'WhatsApp' ? whatsappEnabled : smsEnabled)
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}>
                        {(lockedChannel === 'Email' ? emailEnabled : lockedChannel === 'WhatsApp' ? whatsappEnabled : smsEnabled) ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  ) : (
                    <select
                      value={channel}
                      onChange={(e) => setChannel(e.target.value as any)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-bold text-xs"
                    >
                      <option value="Multi-Channel" disabled={!multiChannelEnabled}>⚡ Multi-Channel (select multiple below){!multiChannelEnabled ? ' (Off)' : ''}</option>
                      <option value="Email" disabled={!emailEnabled}>📧 Email {!emailEnabled ? '(Disabled)' : ''}</option>
                      <option value="WhatsApp" disabled={!whatsappEnabled}>💬 WhatsApp {!whatsappEnabled ? '(Disabled)' : ''}</option>
                      <option value="SMS" disabled={!smsEnabled}>📱 SMS {!smsEnabled ? '(Disabled)' : ''}</option>
                      <option value="Push Notification">🔔 Browser Push</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1 text-[11px]">Target Audience</label>
                  <select
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-bold text-xs"
                  >
                    <option value="No Audience">No Audience · Manual contacts only</option>
                    <option value="All Users">All Users (~{audienceCount})</option>
                    <option value="Job Seekers Only">Job Seekers Only</option>
                    <option value="Employers / Posters">Employers &amp; Posters</option>
                    <option value="Subscribed Members">Subscribed Members ({subscribers.length})</option>
                    <option value="Unpaid / Expired Users">Unpaid / Expired Members</option>
                    <option value="Government Job Seekers">Govt &amp; BPS Seekers</option>
                    <option value="Overseas / Gulf Candidates">Overseas &amp; Gulf</option>
                  </select>
                </div>
              </div>

              <details className="rounded-xl border border-slate-800 bg-slate-950 p-3 group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-bold text-slate-200">
                  <span>Audience Filters &amp; Recipient Selection</span>
                  <span className="text-[10px] text-slate-500 group-open:hidden">Open options ▾</span>
                  <span className="hidden text-[10px] text-slate-500 group-open:inline">Close options ▴</span>
                </summary>
                <div className="mt-3 space-y-2">
                  <div className="text-[11px] font-bold text-slate-300">Optional Audience Filters (comma-separated)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {([
                      ['city', 'City'], ['province', 'Province / State'], ['country', 'Country'],
                      ['profession', 'Profession / Job Title'], ['skills', 'Skills'], ['education', 'Education'],
                      ['experience', 'Experience'], ['jobCategory', 'Job Category']
                    ] as const).map(([key, label]) => (
                      <label key={key} className="text-[10px] text-slate-400">
                        {label}
                        {key === 'country' || key === 'province' || key === 'city' ? (
                          <select value={audienceFilters[key]} onChange={e => setAudienceFilters(prev => ({ ...prev, [key]: e.target.value, ...(key === 'country' ? { province: '', city: '' } : key === 'province' ? { city: '' } : {}) }))} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                            <option value="">Any {label}</option>
                            {(key === 'country' ? countryOptions : key === 'province' ? provinceOptions : cityOptions).map(value => <option key={value} value={value}>{value}</option>)}
                          </select>
                        ) : (
                          <input value={audienceFilters[key]} onChange={e => setAudienceFilters(prev => ({ ...prev, [key]: e.target.value }))}
                            placeholder={`Any ${label.toLowerCase()} (optional)`}
                            className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs" />
                        )}
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-slate-800 pt-2">
                    <label className="text-[10px] text-slate-400">SMS Alert Package Status
                      <select value={smsAlertPackageStatus} onChange={e => setSmsAlertPackageStatus(e.target.value as any)} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="all">All SMS package statuses</option><option value="active">Active SMS subscribers</option><option value="expiring_soon">Expiring soon (7 days)</option><option value="expired">Expired SMS subscribers</option><option value="never_purchased">Never purchased SMS package</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400">Membership Status
                      <select value={membershipStatusFilter} onChange={e => setMembershipStatusFilter(e.target.value)} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="all">All membership statuses</option><option value="active">Active</option><option value="expiring soon">Expiring Soon</option><option value="expired">Expired</option><option value="revoked">Revoked</option><option value="unpaid">Unpaid</option><option value="pending">Pending</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400">Membership Expiry Window
                      <select value={membershipExpiryWithinDays} onChange={e => setMembershipExpiryWithinDays(e.target.value)} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="all">Any expiry date</option>{membershipExpiryWithinDays !== 'all' && !['7','15','30','60'].includes(membershipExpiryWithinDays) && <option value={membershipExpiryWithinDays}>Expires within {membershipExpiryWithinDays} days (Master Rule)</option>}<option value="7">Expires within 7 days</option><option value="15">Expires within 15 days</option><option value="30">Expires within 30 days</option><option value="60">Expires within 60 days</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400">Membership Remaining Term
                      <select value={membershipRemainingPercentStage} onChange={e => setMembershipRemainingPercentStage(e.target.value)} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="all">Any remaining term</option><option value="30">30% stage (more than 20%, up to 30%)</option><option value="20">20% stage (20% or less)</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-slate-400">Paid Service Status
                      <select value={featureStatus} onChange={e => setFeatureStatus(e.target.value as any)} className="mt-1 w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="active">Currently active</option><option value="expiring_soon">Expiring soon (7 days)</option><option value="expired">Expired</option><option value="never_purchased">Never purchased</option><option value="all">Purchased (any status)</option>
                      </select>
                    </label>
                    <div className="text-[10px] text-slate-400">
                      <div className="mb-1">Ad Placement Entitlements</div>
                      <div className="grid grid-cols-2 gap-1">
                        {[
                          ['feed-inline','Inline Feed'],['top-header','Top Header'],['sidebar','Sidebar'],['popup-modal','Popup'],['toast-float','Floating Toast'],['sms-broadcast','SMS Broadcast'],['promo-discount-banner','Promo Banner'],['dynamic-announcement-card','Announcement']
                        ].map(([id,label]) => <label key={id} className="flex items-center gap-1"><input type="checkbox" checked={adPlacements.includes(id)} onChange={() => setAdPlacements(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev,id])} className="accent-emerald-400" />{label}</label>)}
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      <div className="mb-1">Paid Services / Entitlements</div>
                      <div className="grid grid-cols-2 gap-1">
                        {[
                          ['candidate_premium_membership','Premium Membership'],['sms_alerts','SMS Alerts'],['email_alerts','Email Alerts'],['whatsapp_alerts','WhatsApp Alerts'],['early_access','Early Access'],['cv_builder','CV Builder'],['urgent_job_posting','Urgent Job Posting'],['featured_job_posting','Featured Job Posting'],['pinned_job_posting','Pinned Job Posting'],['vip_job_posting','VIP Job Posting'],['future_job_posting','Future Job Posting'],['premium_job_posting','Premium Job Posting'],['campaign_credits','Ad Campaign Credits']
                        ].map(([id,label]) => <label key={id} className="flex items-center gap-1"><input type="checkbox" checked={paidFeatureIds.includes(id)} onChange={() => setPaidFeatureIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev,id])} className="accent-indigo-400" />{label}</label>)}
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-slate-800 pt-2 space-y-2">
                    <div className="text-[10px] font-bold text-slate-300">Select Specific Users / Subscribers</div>
                    <input value={audienceSearchQuery} onChange={e => setAudienceSearchQuery(e.target.value)} placeholder="Search by name, username, phone or email…" className="w-full px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                        <div className="text-[9px] text-slate-400 mb-1">Portal accounts · {selectedAudienceUserIds.length} selected</div>
                        <button type="button" onClick={() => setSelectedAudienceUserIds(safeUsers.filter((u: any) => !audienceSearchQuery || [u.name,u.username,u.phone,u.email].some(v => String(v || '').toLowerCase().includes(audienceSearchQuery.toLowerCase()))).slice(0,200).map((u: any) => String(u.id)))} className="text-[9px] text-indigo-300 mb-1">Select filtered accounts (max 200)</button>
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {safeUsers.filter((u: any) => !audienceSearchQuery || [u.name,u.username,u.phone,u.email].some(v => String(v || '').toLowerCase().includes(audienceSearchQuery.toLowerCase()))).slice(0,30).map((u: any) => (
                            <label key={u.id} className="flex items-center gap-1.5 text-[9px] text-slate-300">
                              <input type="checkbox" checked={selectedAudienceUserIds.includes(String(u.id))} onChange={() => setSelectedAudienceUserIds(prev => prev.includes(String(u.id)) ? prev.filter(id => id !== String(u.id)) : [...prev,String(u.id)])} className="accent-indigo-400" />
                              <span className="truncate">{u.name || u.username || u.id} · {u.phone || u.email || 'No contact'}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                        <div className="text-[9px] text-slate-400 mb-1">SMS / Alert subscribers · {selectedAudienceSubscriberIds.length} selected</div>
                        <button type="button" onClick={() => setSelectedAudienceSubscriberIds(safeSubscribers.filter((u: any) => !audienceSearchQuery || [u.name,u.phone,u.email].some(v => String(v || '').toLowerCase().includes(audienceSearchQuery.toLowerCase()))).slice(0,200).map((u: any) => String(u.id)))} className="text-[9px] text-indigo-300 mb-1">Select filtered subscribers (max 200)</button>
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {safeSubscribers.filter((u: any) => !audienceSearchQuery || [u.name,u.phone,u.email].some(v => String(v || '').toLowerCase().includes(audienceSearchQuery.toLowerCase()))).slice(0,30).map((u: any) => (
                            <label key={u.id} className="flex items-center gap-1.5 text-[9px] text-slate-300">
                              <input type="checkbox" checked={selectedAudienceSubscriberIds.includes(String(u.id))} onChange={() => setSelectedAudienceSubscriberIds(prev => prev.includes(String(u.id)) ? prev.filter(id => id !== String(u.id)) : [...prev,String(u.id)])} className="accent-indigo-400" />
                              <span className="truncate">{u.name || u.id} · {u.phone || u.email || 'No contact'} · {u.status}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                    {(selectedAudienceUserIds.length + selectedAudienceSubscriberIds.length) > 0 && <button type="button" onClick={() => { setSelectedAudienceUserIds([]); setSelectedAudienceSubscriberIds([]); }} className="text-[9px] text-rose-300">Clear selected recipients</button>}
                  </div>
                  {(channel === 'Email' || channel === 'WhatsApp' || channel === 'SMS' || channel === 'Multi-Channel') && (
                    <div className="rounded-lg border border-indigo-400/30 bg-indigo-500/5 p-3 space-y-3">
                      <div className="text-[10px] font-bold text-slate-200">Recipient Permission — per channel</div>
                      {(['Email', 'WhatsApp', 'SMS'] as const)
                        .filter((item) => channel === 'Multi-Channel' ? selectedMultiChannels.includes(item) : channel === item)
                        .map((item) => (
                          <div key={item} className="space-y-1.5 border-t border-slate-800 pt-2 first:border-0 first:pt-0">
                            <div className="text-[10px] font-semibold text-slate-200">{item}</div>
                            <label className="flex items-start gap-2 text-[10px] text-slate-300">
                              <input type="radio" name={`recipientPolicy-${item}`} checked={recipientPolicies[item] === 'consented_only'} onChange={() => setRecipientPolicies(prev => ({ ...prev, [item]: 'consented_only' }))} className="mt-0.5" />
                              <span><strong>Only Selected Recipients with {item} Permission</strong><br />Only explicitly selected contacts whose {item} permission is ON are prepared.</span>
                            </label>
                            <label className="flex items-start gap-2 text-[10px] text-slate-300">
                              <input type="radio" name={`recipientPolicy-${item}`} checked={recipientPolicies[item] === 'all_selected'} onChange={() => setRecipientPolicies(prev => ({ ...prev, [item]: 'all_selected' }))} className="mt-0.5" />
                              <span><strong>All Selected Recipients — Admin Override</strong><br />Sends to every explicitly selected account even when this channel permission is OFF. STOP / unsubscribe suppressions and gateway safety checks remain active.</span>
                            </label>
                          </div>
                        ))}
                      <p className="text-[9px] text-amber-300">These two choices apply separately to each selected channel. All Selected includes every account you explicitly selected; it does not add unselected users. STOP / unsubscribe suppressions and provider safety controls are never bypassed.</p>
                    </div>
                  )}
                  <div className="border-t border-slate-800 pt-2 space-y-2">
                    <div className="text-[10px] font-bold text-slate-300">Automatic Dynamic Groups</div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select defaultValue="" onChange={e => handleApplyDynamicAudienceGroup(e.target.value)} className="flex-1 px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs">
                        <option value="">Apply a saved group…</option>
                        {audienceGroups.map(group => <option key={group.id} value={group.id}>{group.name} ({group.estimatedRecipients ?? '—'} live matches)</option>)}
                      </select>
                      <input value={newAudienceGroupName} onChange={e => setNewAudienceGroupName(e.target.value)} placeholder="New group name" className="flex-1 px-2.5 py-2 bg-slate-900 border border-slate-800 rounded-lg text-white text-xs" />
                      <button type="button" disabled={audienceGroupBusy} onClick={handleSaveDynamicAudienceGroup} className="px-3 py-2 rounded-lg bg-indigo-500 text-slate-950 text-xs font-black disabled:opacity-40">Save Dynamic Group</button>
                    </div>
                    {audienceGroups.length > 0 && <div className="flex flex-wrap gap-1">{audienceGroups.map(group => <span key={group.id} className="inline-flex items-center gap-1 rounded bg-slate-900 border border-slate-800 px-2 py-1 text-[9px] text-slate-300">{group.name} · {group.estimatedRecipients ?? 0}<button type="button" disabled={audienceGroupBusy} onClick={() => handleDeleteDynamicAudienceGroup(group.id)} className="text-rose-300 ml-1">×</button></span>)}</div>}
                    {audienceGroupNotice && <p className="text-[10px] text-emerald-300">{audienceGroupNotice}</p>}
                  </div>
                  <p className="text-[10px] text-amber-300">Expired users can be selected for renewal or promotional campaigns. SMS delivery still requires explicit opt-in and is rechecked before every send. Dynamic group rules are recalculated from current account data at preview and dispatch time.</p>
                </div>
              </details>

              {/* Multi-Channel Checkbox Selector */}
              {channel === 'Multi-Channel' && !lockedChannel && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-300">Choose one or more channels:</span>
                    <span className="text-[10px] text-slate-400">Each selected channel will be used</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                    {([
                      { id: 'Email', enabled: emailEnabled, ready: channelReadiness?.email?.ready },
                      { id: 'WhatsApp', enabled: whatsappEnabled, ready: channelReadiness?.whatsapp?.ready },
                      { id: 'SMS', enabled: smsEnabled, ready: channelReadiness?.sms?.ready }
                    ] as const).map((item) => {
                      const active = selectedMultiChannels.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            !item.enabled
                              ? 'bg-slate-900 border-slate-800 text-slate-600 opacity-50 cursor-not-allowed'
                              : active
                              ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                              : 'bg-slate-900 border-slate-700 text-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!item.enabled}
                            checked={active && item.enabled}
                            onChange={() => toggleMultiChannelChoice(item.id)}
                            className="accent-indigo-400"
                          />
                          <span>{item.id}</span>
                          {item.enabled && (
                            <>
                              <span className="text-[9px] px-1 rounded bg-sky-500/15 text-sky-200">
                                Via {item.id === 'Email'
                                  ? (safeProviderConfig.emailProvider || 'smtp').toUpperCase()
                                  : item.id === 'WhatsApp'
                                    ? ({ 'meta-cloud': 'Meta Cloud', 'twilio': 'Twilio', 'qr-gateway': 'QR Gateway', 'android-assisted': 'Android Assisted' } as Record<string, string>)[safeProviderConfig.whatsappProvider || 'meta-cloud'] || safeProviderConfig.whatsappProvider
                                    : (safeProviderConfig.smsProvider || 'disabled') === 'twilio' ? 'Twilio SMS' : 'Android SIM Gateway'}
                              </span>
                              <span className={`text-[9px] px-1 rounded ${item.ready ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                                {item.ready ? 'Ready' : 'No Key'}
                              </span>
                            </>
                          )}
                        </label>
                      );
                    })}
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900 text-[10px] text-slate-500" title="Browser Push is not yet supported by the broadcast dispatch backend.">Browser Push · Coming later</span>
                    </div>
                    <div className="flex gap-1"><button type="button" onClick={() => setSelectedMultiChannels([...(emailEnabled ? ['Email' as const] : []), ...(whatsappEnabled ? ['WhatsApp' as const] : []), ...(smsEnabled ? ['SMS' as const] : [])])} disabled={!multiChannelEnabled} className="rounded bg-slate-800 px-2 py-1 text-[9px] font-bold text-indigo-200 disabled:opacity-30">Select all active</button><button type="button" onClick={() => setSelectedMultiChannels([])} className="rounded bg-slate-800 px-2 py-1 text-[9px] font-bold text-slate-300">Clear</button></div>
                  </div>
                </div>
              )}

              {(channel === 'Email' || channel === 'WhatsApp' || channel === 'SMS' || (channel === 'Multi-Channel' && selectedMultiChannels.length > 0)) && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
                  <div className="text-[11px] font-bold text-sky-200">Manual Dispatch Gateway Selection</div>
                  <p className="text-[9px] text-slate-400">Choose the provider for each selected channel. “Use configured gateway” keeps the saved global provider.</p>
                  {(channel === 'Multi-Channel' ? selectedMultiChannels : [channel]).filter((item): item is 'Email' | 'WhatsApp' | 'SMS' => ['Email','WhatsApp','SMS'].includes(item)).map((item) => {
                    const key = item.toLowerCase() as 'email' | 'whatsapp' | 'sms';
                    const isAvailable = (provider: string) => {
                      if (provider === 'configured') return Boolean(channelReadiness?.[key]?.ready);
                      if (key === 'email') return provider === 'resend' ? safeProviderConfig.resendApiKeyConfigured && Boolean(safeProviderConfig.smtpSenderEmail) : provider === 'sendgrid' ? safeProviderConfig.sendgridApiKeyConfigured && Boolean(safeProviderConfig.smtpSenderEmail) : false;
                      if (key === 'whatsapp') return provider === 'meta-cloud' ? safeProviderConfig.whatsappCloudApiTokenConfigured && Boolean(safeProviderConfig.whatsappPhoneNumberId) : provider === 'twilio' ? safeProviderConfig.twilioAuthTokenConfigured && Boolean(safeProviderConfig.twilioAccountSid && safeProviderConfig.twilioPhoneNumber) : provider === 'qr-gateway' ? channelReadiness?.whatsapp?.provider === 'qr-gateway' && channelReadiness.whatsapp.ready : provider === 'android-assisted';
                      return provider === 'twilio' ? safeProviderConfig.twilioAuthTokenConfigured && Boolean(safeProviderConfig.twilioAccountSid && safeProviderConfig.smsFromNumber) : provider === 'android-sim' ? channelReadiness?.sms?.provider === 'disabled' && channelReadiness.sms.ready : false;
                    };
                    const options = key === 'email'
                      ? [['configured','Use configured gateway'],['resend','Resend'],['sendgrid','SendGrid']]
                      : key === 'whatsapp'
                        ? [['configured','Use configured gateway'],['android-assisted','Manual WhatsApp'],['qr-gateway','QR Gateway'],['twilio','Twilio'],['meta-cloud','Official Meta Cloud API']]
                        : [['configured','Use configured gateway'],['android-sim','Android SIM Gateway'],['twilio','Twilio SMS']];
                    return <label key={item} className="block text-[10px] text-slate-300">{item} Provider
                      <select value={composeProviders[key]} onChange={e => setComposeProviders(prev => ({ ...prev, [key]: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-[11px] text-white">
                        {options.map(([value,label]) => <option key={value} value={value} disabled={!isAvailable(value)}>{label} · {isAvailable(value) ? 'Available' : 'Unavailable'}</option>)}
                      </select>
                    </label>;
                  })}
                </div>
              )}

              {(channel === 'Email' || (channel === 'Multi-Channel' && selectedMultiChannels.includes('Email'))) && (
                <div>
                  <label className="block font-bold text-slate-300 mb-1 text-[11px]">Email Subject Line</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="🔥 Top New Jobs in Islamabad, Lahore & Dubai"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-medium text-xs"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-300 text-[11px]">Message Content</label>
                  <span className="text-[10px] text-slate-500 font-mono">{'{{candidate_name}}'}</span>
                </div>
                <textarea
                  rows={12}
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  placeholder="Type your broadcast message or select Job(s) above..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs leading-relaxed"
                />
                <div className="mt-3 grid gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <label className="flex items-center gap-2 text-[11px] text-slate-200">
                    <input type="checkbox" checked={includeRecipientGreeting} onChange={(e) => setIncludeRecipientGreeting(e.target.checked)} className="accent-indigo-500" />
                    Personalize greeting with recipient name
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-slate-200">
                    <input type="checkbox" checked={includeBrandSignature} onChange={(e) => setIncludeBrandSignature(e.target.checked)} className="accent-indigo-500" />
                    Add professional closing / signature
                  </label>
                  {includeBrandSignature && (
                    <input value={brandSignature} onChange={(e) => setBrandSignature(e.target.value)} maxLength={80} placeholder="Job Markaz Support Team" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-[11px] text-white" />
                  )}
                  <p className="text-[10px] leading-relaxed text-slate-500">The recipient name and signature are applied at dispatch time. Email gets a branded HTML layout; WhatsApp gets readable formatting; SMS stays compact plain text.</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPreviewMode(!previewMode)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer text-[11px]"
              >
                <Eye className="w-3.5 h-3.5 text-indigo-400" />
                <span>{previewMode ? 'Hide Preview' : 'Preview'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isSending || (channel === 'Email' && !emailEnabled) || (channel === 'WhatsApp' && !whatsappEnabled) || (channel === 'SMS' && !smsEnabled) || (channel === 'Multi-Channel' && (!multiChannelEnabled || selectedMultiChannels.length === 0))}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold rounded-xl text-xs cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => submitCampaign(true)}
                  disabled={isSending || Boolean(dispatchBusyId) || (channel === 'Email' && !emailEnabled) || (channel === 'WhatsApp' && !whatsappEnabled) || (channel === 'SMS' && !smsEnabled) || (channel === 'Multi-Channel' && (!multiChannelEnabled || selectedMultiChannels.length === 0))}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl shadow-md flex items-center gap-1.5 cursor-pointer text-xs disabled:opacity-40 whitespace-nowrap"
                >
                  <Send className={`w-3.5 h-3.5 ${isSending ? 'animate-spin' : ''}`} />
                  <span>{isSending ? 'Dispatching...' : 'Save & Dispatch Now'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Compact Preview Device */}
          <div className={`${previewMode ? 'block' : 'hidden lg:block'} bg-slate-900 border border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-2.5 shadow-lg h-fit`}>
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-bold text-slate-300">Device Preview</span>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-amber-400 font-bold">
                {channel === 'Multi-Channel' ? selectedMultiChannels.join('+') || 'Multi' : channel}
              </span>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
              <div className="flex items-center gap-2 border-b border-slate-900 pb-1.5">
                <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[10px]">
                  CP
                </div>
                <div>
                  <div className="font-bold text-white text-[11px]">Job Markaz Alerts</div>
                  <div className="text-[9px] text-slate-500 font-mono">
                    {channel === 'WhatsApp' ? 'WhatsApp Business' : channel === 'SMS' ? 'SMS Gateway' : 'alerts@jobmarkaz.pk.com'}
                  </div>
                </div>
              </div>

              {subject && (
                <div className="font-bold text-amber-400 text-[11px] border-b border-slate-900/80 pb-1">
                  {subject}
                </div>
              )}

              <div className="text-slate-300 whitespace-pre-wrap text-[11px] leading-relaxed max-h-[32rem] overflow-y-auto">
                {messageBody ? (() => {
                  let preview = messageBody.replace(/\{\{\s*candidate_name\s*\}\}/gi, includeRecipientGreeting ? 'Ahmad Khan' : 'there').replace(/\{\{\s*website_url\s*\}\}/gi, typeof window !== 'undefined' ? window.location.origin : 'https://jobmarkaz.pk.com');
                  if (includeRecipientGreeting && !/\{\{\s*candidate_name\s*\}\}/i.test(messageBody) && !/^hello\b/i.test(preview)) preview = 'Hello Ahmad Khan,\n\n' + preview;
                  if (includeBrandSignature && brandSignature.trim() && !preview.toLowerCase().includes(brandSignature.trim().toLowerCase())) preview += '\n\nBest wishes,\n' + brandSignature.trim() + '\nJob Markaz';
                  return preview;
                })() : (
                  <span className="text-slate-600 italic">Message preview will appear here...</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'schedule' && (() => {
        const filteredReminderEvents = smartReminderEvents.filter((ev: any) =>
          smartReminderStatusFilter === 'all' ? true : String(ev.state || '').toLowerCase() === smartReminderStatusFilter
        );
        const enabledAutoChannelCount = (['sms', 'email', 'whatsapp'] as const).filter(k => autoJobChannels[k]).length;
        const scheduleTabs: Array<{ id: 'unified' | 'auto-jobs' | 'reminders' | 'campaigns'; label: string; hint: string }> = [
          { id: 'unified', label: 'Smart Scheduler', hint: 'Date & event rules' },
          { id: 'auto-jobs', label: 'New Job Auto-Broadcast', hint: autoSmsJobBroadcast ? `ON · ${enabledAutoChannelCount} ch.` : 'OFF' },
          { id: 'reminders', label: 'Profile & CV Reminders', hint: `${smartReminderEvents.length} events` },
          { id: 'campaigns', label: 'Campaign Queue', hint: `${scheduleItems.length} queued` },
        ];
        return (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
            {/* Schedule Workspace Navigation */}
            <div className="flex flex-col gap-3 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Schedule &amp; Automation Center</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Manage scheduled notifications, automatic new-job broadcasts, onboarding reminders, and draft campaign queues.
                </p>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {scheduleTabs.map(tab => {
                  const isActive = scheduleSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setScheduleSection(tab.id)}
                      className={`text-left rounded-xl border px-3 py-2.5 transition-colors min-h-[48px] ${
                        isActive
                          ? 'border-indigo-400/70 bg-indigo-500/15 text-white'
                          : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <span className="block text-xs font-semibold leading-tight truncate">{tab.label}</span>
                      <span className={`block text-[11px] mt-0.5 tabular-nums truncate ${isActive ? 'text-indigo-200' : 'text-slate-500'}`}>
                        {tab.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {scheduleNotice && (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-2.5 text-xs text-slate-200">
                <span>{scheduleNotice}</span>
                <button
                  type="button"
                  onClick={() => setScheduleNotice('')}
                  className="text-slate-400 hover:text-white shrink-0 font-medium"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* 1. Unified Smart Notification Scheduler */}
            {scheduleSection === 'unified' && (
              <UnifiedNotificationSchedulerPanel onNotice={setScheduleNotice} initialScheduleRequest={centralHistoryScheduleRequest} onScheduleRequestHandled={token => setCentralHistoryScheduleRequest(current => current?.token === token ? null : current)} />
            )}

            {/* 2. Automatic Broadcast for New Live Jobs (Channels -> Audiences -> Schedule -> Ads & Limits -> Run/Save) */}
            {scheduleSection === 'auto-jobs' && (() => {
              const audienceOptions = [
                { key: 'active_alert_subscribers', label: 'Active Alert Package Holders', hint: 'Email / SMS / WhatsApp alert plans' },
                { key: 'subscribed_members', label: 'All Subscribed / Paid Members', hint: 'Active paid package users' },
                { key: 'all_users', label: 'All Registered Users', hint: 'Consent-verified portal users' },
                { key: 'new_incomplete_profiles', label: 'New / Incomplete Profiles', hint: 'Recently joined or missing CV/phone' },
                { key: 'job_seekers', label: 'Job Seekers Only', hint: 'Candidate accounts' },
                { key: 'employers', label: 'Employers / Posters', hint: 'Company & job poster accounts' },
                { key: 'unpaid_expired', label: 'Unpaid / Expired Users', hint: 'Free tier or expired packages' },
                { key: 'govt_seekers', label: 'Government Job Seekers', hint: 'Govt / BPS tagged candidates' },
                { key: 'overseas_gulf', label: 'Overseas / Gulf Candidates', hint: 'Gulf / UAE / Saudi / UK targets' }
              ];
              const activeApprovedAds = safeAds.filter((ad: any) => String(ad?.status || '').toLowerCase() === 'active' && (!ad?.approvalStatus || String(ad.approvalStatus).toLowerCase() === 'approved'));
              const toggleAudience = (key: string) => {
                setAutoJobAudiences(prev => {
                  const next = prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key];
                  return next.length > 0 ? next : prev;
                });
              };
              const addDailySlot = () => {
                const match = autoJobNewSlotInput.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
                if (!match) return;
                const clean = `${match[1].padStart(2, '0')}:${match[2]}`;
                setAutoJobDailySlots(prev => prev.includes(clean) ? prev : [...prev, clean].sort().slice(0, 6));
              };
              const removeDailySlot = (slot: string) => {
                setAutoJobDailySlots(prev => prev.length > 1 ? prev.filter(s => s !== slot) : prev);
              };
              const toggleSelectedAd = (adId: string) => {
                setAutoJobSelectedAdIds(prev => prev.includes(adId) ? prev.filter(id => id !== adId) : [...prev, adId].slice(0, 20));
              };
              return (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 sm:p-5 space-y-5">
                  {/* Header + Master Toggle */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white">Automatic Broadcast for New Live Jobs</div>
                      <p className="text-xs text-slate-400 mt-1">
                        Send newly approved jobs instantly or in daily scheduled batches across multiple channels, target audiences, and optional promotional ads.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 cursor-pointer shrink-0 min-h-[40px]">
                      <input
                        aria-label="Enable automatic new job broadcast"
                        type="checkbox"
                        checked={autoSmsJobBroadcast}
                        onChange={e => setAutoSmsJobBroadcast(e.target.checked)}
                        className="w-4 h-4 accent-emerald-400 shrink-0"
                      />
                      <span className={`text-xs font-semibold whitespace-nowrap ${autoSmsJobBroadcast ? 'text-emerald-300' : 'text-slate-400'}`}>
                        {autoSmsJobBroadcast ? 'Enabled' : 'Disabled'}
                      </span>
                    </label>
                  </div>

                  {/* Live Runtime Status Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs tabular-nums">
                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Pending Unsent Jobs</div>
                      <div className="text-sm font-bold text-white mt-0.5">{autoJobRuntimeState?.pendingTodayJobsCount ?? '—'}</div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Schedule Mode</div>
                      <div className="text-sm font-bold text-emerald-300 mt-0.5">
                        {autoJobScheduleMode === 'daily_slots'
                          ? `${autoJobDailySlots.length} Daily Slot${autoJobDailySlots.length === 1 ? '' : 's'}`
                          : autoJobScheduleMode === 'interval'
                          ? `Every ${autoJobIntervalHours}h`
                          : 'Instant'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Next Scheduled Run</div>
                      <div className="text-[11px] font-semibold text-slate-200 mt-1 truncate">
                        {autoJobRuntimeState?.nextSlotLabel || (autoJobScheduleMode === 'instant' ? 'On next approved job' : 'Not scheduled')}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Active Promo Ads</div>
                      <div className="text-sm font-bold text-amber-300 mt-0.5">{activeApprovedAds.length}</div>
                    </div>
                  </div>

                  {!autoSmsJobBroadcast ? (
                    <p className="text-xs text-slate-400 rounded-lg border border-dashed border-slate-800 bg-slate-900/40 px-3.5 py-3">
                      Turn on the switch above to configure channels, target audiences, daily time slots, promotional ads, and message limits for newly approved jobs.
                    </p>
                  ) : (
                    <div className="space-y-5">
                      {/* STEP 1: Multi-Channel & Providers */}
                      <div className="space-y-3 border-b border-slate-800/80 pb-4">
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-300">
                          01. Delivery Channels &amp; Providers
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {(['sms', 'email', 'whatsapp'] as const).map(key => {
                            const label = key === 'sms' ? 'SMS' : key === 'email' ? 'Email' : 'WhatsApp';
                            const active = autoJobChannels[key];
                            return (
                              <label
                                key={key}
                                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs font-semibold cursor-pointer min-h-[42px] transition-colors ${
                                  active
                                    ? 'border-emerald-400/70 bg-emerald-500/15 text-white'
                                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={active}
                                  onChange={e => setAutoJobChannels(prev => ({ ...prev, [key]: e.target.checked }))}
                                  className="h-4 w-4 accent-emerald-400 shrink-0"
                                />
                                <span>{label}</span>
                              </label>
                            );
                          })}
                        </div>
                        {enabledAutoChannelCount > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                            {autoJobChannels.sms && (
                              <label className="block text-xs text-slate-300">
                                SMS Provider
                                <select
                                  value={autoJobProviders.sms}
                                  onChange={e => setAutoJobProviders(p => ({ ...p, sms: e.target.value }))}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                >
                                  <option value="system">Use configured gateway</option>
                                  <option value="android-sim">Android SIM Gateway</option>
                                  <option value="twilio">Twilio</option>
                                </select>
                              </label>
                            )}
                            {autoJobChannels.email && (
                              <label className="block text-xs text-slate-300">
                                Email Provider
                                <select
                                  value={autoJobProviders.email}
                                  onChange={e => setAutoJobProviders(p => ({ ...p, email: e.target.value }))}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                >
                                  <option value="system">Use configured gateway (SMTP)</option>
                                  <option value="resend">Resend</option>
                                  <option value="sendgrid">SendGrid</option>
                                </select>
                              </label>
                            )}
                            {autoJobChannels.whatsapp && (
                              <label className="block text-xs text-slate-300">
                                WhatsApp Provider
                                <select
                                  value={autoJobProviders.whatsapp}
                                  onChange={e => setAutoJobProviders(p => ({ ...p, whatsapp: e.target.value }))}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                >
                                  <option value="system">Use configured gateway</option>
                                  <option value="meta-cloud">Meta Cloud</option>
                                  <option value="twilio">Twilio</option>
                                  <option value="qr-gateway">QR Gateway</option>
                                </select>
                              </label>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-amber-300">Select at least one channel above to continue.</p>
                        )}
                      </div>

                      {/* STEP 2: Target Audiences */}
                      <div className="space-y-2.5 border-b border-slate-800/80 pb-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold uppercase tracking-wide text-slate-300">
                            02. Target Audience (Who Should Receive Broadcasts)
                          </div>
                          <span className="text-[11px] text-slate-400 tabular-nums">{autoJobAudiences.length} segment(s) selected</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {audienceOptions.map(opt => {
                            const selected = autoJobAudiences.includes(opt.key);
                            return (
                              <label
                                key={opt.key}
                                className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                                  selected
                                    ? 'border-emerald-400/60 bg-emerald-500/10 text-white'
                                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => toggleAudience(opt.key)}
                                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-400 shrink-0"
                                />
                                <span className="min-w-0">
                                  <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
                                  <span className="block text-[10px] text-slate-400 mt-0.5">{opt.hint}</span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* STEP 3: Schedule & Timing */}
                      <div className="space-y-3 border-b border-slate-800/80 pb-4">
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-300">
                          03. Schedule &amp; Delivery Timing
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {[
                            { id: 'instant' as const, title: 'Instant on Publish', desc: 'Send immediately when a job goes live' },
                            { id: 'daily_slots' as const, title: 'Daily Fixed Time Slots', desc: 'Send unsent jobs at 1–6 chosen times daily' },
                            { id: 'interval' as const, title: 'Recurring Interval', desc: 'Every 6h / 12h / custom hours' }
                          ].map(mode => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setAutoJobScheduleMode(mode.id)}
                              className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                                autoJobScheduleMode === mode.id
                                  ? 'border-emerald-400/70 bg-emerald-500/15 text-white'
                                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                              }`}
                            >
                              <div className="text-xs font-bold">{mode.title}</div>
                              <div className="text-[10px] text-slate-400 mt-0.5">{mode.desc}</div>
                            </button>
                          ))}
                        </div>

                        {autoJobScheduleMode !== 'instant' && (
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              <label className="block text-xs text-slate-300">
                                Timezone
                                <select
                                  value={autoJobTimezone}
                                  onChange={e => setAutoJobTimezone(e.target.value)}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                >
                                  <option value="Asia/Karachi">Asia/Karachi (PKT · UTC+5)</option>
                                  <option value="Asia/Dubai">Asia/Dubai (GST · UTC+4)</option>
                                  <option value="Asia/Riyadh">Asia/Riyadh (AST · UTC+3)</option>
                                  <option value="Europe/London">Europe/London (GMT/BST)</option>
                                  <option value="UTC">UTC</option>
                                </select>
                              </label>
                              {autoJobScheduleMode === 'interval' && (
                                <>
                                  <label className="block text-xs text-slate-300">
                                    Repeat Every (Hours)
                                    <select
                                      value={autoJobIntervalHours}
                                      onChange={e => setAutoJobIntervalHours(Number(e.target.value) || 12)}
                                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                    >
                                      <option value={4}>Every 4 hours</option>
                                      <option value={6}>Every 6 hours</option>
                                      <option value={8}>Every 8 hours</option>
                                      <option value={12}>Every 12 hours</option>
                                      <option value={24}>Every 24 hours (Daily)</option>
                                    </select>
                                  </label>
                                  <label className="block text-xs text-slate-300">
                                    First Daily Run Time
                                    <input
                                      type="time"
                                      value={autoJobIntervalStartTime}
                                      onChange={e => setAutoJobIntervalStartTime(e.target.value || '09:00')}
                                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none tabular-nums"
                                    />
                                  </label>
                                </>
                              )}
                            </div>

                            {autoJobScheduleMode === 'daily_slots' && (
                              <div className="space-y-2">
                                <div className="text-[11px] font-semibold text-slate-300">Daily Broadcast Time Slots (max 6)</div>
                                <div className="flex flex-wrap items-center gap-2">
                                  {autoJobDailySlots.map(slot => (
                                    <span
                                      key={slot}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 tabular-nums"
                                    >
                                      <span>{slot}</span>
                                      {autoJobDailySlots.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => removeDailySlot(slot)}
                                          className="text-emerald-300/80 hover:text-white cursor-pointer"
                                          aria-label={`Remove ${slot} slot`}
                                        >
                                          ×
                                        </button>
                                      )}
                                    </span>
                                  ))}
                                  {autoJobDailySlots.length < 6 && (
                                    <div className="inline-flex items-center gap-1.5">
                                      <input
                                        type="time"
                                        value={autoJobNewSlotInput}
                                        onChange={e => setAutoJobNewSlotInput(e.target.value)}
                                        className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white tabular-nums"
                                      />
                                      <button
                                        type="button"
                                        onClick={addDailySlot}
                                        className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                                      >
                                        + Add Time
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                              <input
                                type="checkbox"
                                checked={autoJobOnlySameDay}
                                onChange={e => setAutoJobOnlySameDay(e.target.checked)}
                                className="h-3.5 w-3.5 accent-emerald-400"
                              />
                              <span>Include only today&apos;s newly approved jobs that have not been sent yet (prevents duplicates)</span>
                            </label>
                          </div>
                        )}
                      </div>

                      {/* STEP 4: Promotional Ads, Custom Note & Bundle Format */}
                      <div className="space-y-3 border-b border-slate-800/80 pb-4">
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-300">
                          04. Promotional Ads, Custom Message &amp; Limits
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <label className="block text-xs text-slate-300">
                            Message Format
                            <select
                              value={autoJobDeliveryFormat}
                              onChange={e => setAutoJobDeliveryFormat(e.target.value === 'separate' ? 'separate' : 'combined')}
                              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                            >
                              <option value="combined">Combined Digest (All jobs &amp; ads in 1 message)</option>
                              <option value="separate">Separate Messages (Jobs first, then ads/note)</option>
                            </select>
                          </label>
                          <label className="block text-xs text-slate-300">
                            Max Jobs Per Broadcast
                            <input
                              type="number"
                              min={1}
                              max={25}
                              value={autoJobMaxJobs}
                              onChange={e => setAutoJobMaxJobs(Math.max(1, Math.min(25, Number(e.target.value) || 10)))}
                              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white tabular-nums focus:border-emerald-400 focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 cursor-pointer sm:mt-5">
                            <input
                              type="checkbox"
                              checked={autoJobIncludePromoAds}
                              onChange={e => setAutoJobIncludePromoAds(e.target.checked)}
                              className="h-4 w-4 accent-amber-400 shrink-0"
                            />
                            <span className="font-semibold">Include Promotional Ads</span>
                          </label>
                        </div>

                        {autoJobIncludePromoAds && (
                          <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <label className="block text-xs text-slate-300">
                                Ad Selection Mode
                                <select
                                  value={autoJobPromoAdMode}
                                  onChange={e => setAutoJobPromoAdMode(e.target.value === 'selected' ? 'selected' : 'all_active')}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                                >
                                  <option value="all_active">Auto-include latest active approved ads</option>
                                  <option value="selected">Choose specific active ads manually</option>
                                </select>
                              </label>
                              <label className="block text-xs text-slate-300">
                                Max Ads Per Broadcast
                                <input
                                  type="number"
                                  min={0}
                                  max={10}
                                  value={autoJobMaxAds}
                                  onChange={e => setAutoJobMaxAds(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white tabular-nums focus:border-amber-400 focus:outline-none"
                                />
                              </label>
                            </div>
                            {autoJobPromoAdMode === 'selected' && (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-amber-200">
                                  Select ads to attach ({autoJobSelectedAdIds.length} chosen · {activeApprovedAds.length} active available)
                                </div>
                                {activeApprovedAds.length === 0 ? (
                                  <p className="text-[11px] text-slate-400">No active approved promotional ads available right now.</p>
                                ) : (
                                  <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                                    {activeApprovedAds.map((ad: any) => {
                                      const id = String(ad.id || '');
                                      const checked = autoJobSelectedAdIds.includes(id);
                                      return (
                                        <label
                                          key={id}
                                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] cursor-pointer ${
                                            checked ? 'border-amber-400/60 bg-amber-500/15 text-white' : 'border-slate-800 bg-slate-950 text-slate-300'
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleSelectedAd(id)}
                                            className="accent-amber-400 shrink-0"
                                          />
                                          <span className="truncate">{ad.title || ad.headline || ad.companyName || id}</span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <label className="block text-xs text-slate-300">
                          Optional Custom Notification / Note (max 500 chars)
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={autoJobCustomMessage}
                            onChange={e => setAutoJobCustomMessage(e.target.value)}
                            placeholder="Optional short announcement, deadline reminder, or campaign note included with broadcasts..."
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                          />
                        </label>
                        {autoJobChannels.sms && autoJobScheduleMode !== 'instant' && (
                          <p className="text-[11px] text-amber-300/90 leading-relaxed">
                            Channel limit note: Long combined digests split into multiple SMS segments automatically on carriers. Email and WhatsApp display multi-job and ad digests cleanly in one formatted message.
                          </p>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        Consent, SMS opt-out list, active entitlement checks (for alert package segments), gateway readiness, and duplicate job protection remain strictly enforced across every run.
                      </p>
                    </div>
                  )}

                  {/* Last Run Summary */}
                  {autoJobRuntimeState?.lastRunSummary && (
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2.5 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-slate-100">Last run:</strong> {autoJobRuntimeState.lastRunSummary}
                      </span>
                      {autoJobRuntimeState.lastRunAt && (
                        <span className="text-slate-500 tabular-nums">{new Date(autoJobRuntimeState.lastRunAt).toLocaleString()}</span>
                      )}
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    <div className="text-xs text-emerald-300 min-h-[16px]">{autoSmsJobBroadcastNotice || ''}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { void refreshAutoJobBroadcastState(); }}
                        className="px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold min-h-[40px] cursor-pointer"
                      >
                        Refresh Status
                      </button>
                      <button
                        type="button"
                        disabled={autoJobRunningNow || autoSmsJobBroadcastSaving}
                        onClick={() => { void runAutoJobBroadcastNow(); }}
                        className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-bold disabled:opacity-40 min-h-[40px] cursor-pointer"
                      >
                        {autoJobRunningNow ? 'Running…' : 'Run Digest Now'}
                      </button>
                      <button
                        type="button"
                        disabled={autoSmsJobBroadcastSaving}
                        onClick={saveAutoSmsJobBroadcast}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-40 min-h-[40px] cursor-pointer"
                      >
                        {autoSmsJobBroadcastSaving ? 'Saving…' : 'Save Auto Setting'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 3. Smart Profile & CV Reminders */}
            {scheduleSection === 'reminders' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 sm:p-5 space-y-4">
                <div className="border-b border-slate-800 pb-3">
                  <div className="text-sm font-bold text-white">Smart Profile &amp; CV Reminders</div>
                  <p className="text-xs text-slate-400 mt-1">
                    Automatic reminders are queued after registration and cancelled when the required information is completed. Delay range: 1–720 hours.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <label className="block text-xs text-slate-300">
                    Incomplete profile delay (hours)
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={smartReminderSettings.profileDelayHours}
                      onChange={e =>
                        setSmartReminderSettings(p => ({
                          ...p,
                          profileDelayHours: Math.max(1, Math.min(720, Number(e.target.value) || 1)),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs text-slate-300">
                    Incomplete CV delay (hours)
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={smartReminderSettings.cvDelayHours}
                      onChange={e =>
                        setSmartReminderSettings(p => ({
                          ...p,
                          cvDelayHours: Math.max(1, Math.min(720, Number(e.target.value) || 1)),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={smartReminderSaving}
                    onClick={async () => {
                      setSmartReminderSaving(true);
                      try {
                        const r = await api.broadcasts.updateSmartNotificationSettings(smartReminderSettings);
                        if (!r?.success) throw new Error(r?.message || 'Save failed.');
                        setSmartReminderSettings(r.settings);
                        setScheduleNotice('Smart profile/CV reminder timing saved.');
                      } catch (e: any) {
                        setScheduleNotice(e?.message || 'Reminder settings could not be saved.');
                      } finally {
                        setSmartReminderSaving(false);
                      }
                    }}
                    className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40 min-h-[40px]"
                  >
                    {smartReminderSaving ? 'Saving…' : 'Save Reminder Timing'}
                  </button>
                </div>

                {/* Collapsible & filterable events history */}
                <div className="border-t border-slate-800 pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSmartReminderEvents(v => !v)}
                      className="text-xs font-semibold text-white hover:text-sky-300 transition-colors tabular-nums"
                    >
                      {showSmartReminderEvents ? 'Hide' : 'Show'} Recent Reminder Events ({smartReminderEvents.length}, latest 200)
                    </button>
                    {showSmartReminderEvents && (
                      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
                        {(['all', 'pending', 'failed', 'sent', 'cancelled'] as const).map(st => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setSmartReminderStatusFilter(st)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                              smartReminderStatusFilter === st
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {showSmartReminderEvents && (
                    <div className="max-h-72 overflow-auto divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900/40">
                      {filteredReminderEvents.map((event: any) => (
                        <div
                          key={event.eventId}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-200 tabular-nums">
                              {event.kind === 'cv_incomplete' ? 'CV Reminder' : 'Profile Reminder'} · {event.state} · Attempts: {event.attempts || 0}
                            </div>
                            <div className="text-[11px] text-slate-400 break-all">
                              {event.userId} · {event.note || 'No status note'}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {event.updatedAt ? new Date(event.updatedAt).toLocaleString() : ''}
                            </div>
                          </div>
                          {['pending', 'failed'].includes(String(event.state)) && (
                            <button
                              type="button"
                              disabled={smartReminderRetrying === event.eventId}
                              onClick={async () => {
                                setSmartReminderRetrying(event.eventId);
                                try {
                                  const r = await api.broadcasts.retrySmartNotificationEvent(event.eventId);
                                  if (!r?.success) throw new Error(r?.message || 'Retry failed.');
                                  setSmartReminderEvents(prev =>
                                    prev.map(row =>
                                      row.eventId === event.eventId
                                        ? { ...row, state: 'pending', note: 'Retry requested by administrator.' }
                                        : row,
                                    ),
                                  );
                                } catch (e: any) {
                                  setScheduleNotice(e?.message || 'Retry could not be queued.');
                                } finally {
                                  setSmartReminderRetrying(null);
                                }
                              }}
                              className="shrink-0 rounded-lg border border-amber-500/30 px-3 py-1.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                            >
                              {smartReminderRetrying === event.eventId ? 'Queueing…' : 'Retry'}
                            </button>
                          )}
                        </div>
                      ))}
                      {!filteredReminderEvents.length && (
                        <div className="p-5 text-center text-xs text-slate-500">
                          {smartReminderEvents.length
                            ? 'No reminder events match this status filter.'
                            : 'No smart reminder events recorded yet.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. Campaign Schedule & Queue */}
            {scheduleSection === 'campaigns' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 sm:p-5 space-y-4">
                <div className="border-b border-slate-800 pb-3">
                  <div className="text-sm font-bold text-white">Campaign Schedule &amp; Queue</div>
                  <p className="text-xs text-slate-400 mt-1">
                    Save a future send time in Pakistan time. The server checks due campaigns every minute and dispatches when the selected provider is ready.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                  <label className="block text-xs text-slate-300">
                    Draft Campaign
                    <select
                      value={scheduleCampaignId}
                      onChange={e => setScheduleCampaignId(e.target.value)}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value="">Select campaign</option>
                      {campaignList
                        .filter(camp => camp.status === 'Draft' || camp.status === 'Scheduled')
                        .map(camp => (
                          <option key={camp.id} value={camp.id}>
                            {camp.title}
                          </option>
                        ))}
                    </select>
                  </label>

                  <label className="block text-xs text-slate-300">
                    Date &amp; Time (Pakistan)
                    <input
                      type="datetime-local"
                      min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                      value={scheduleDateTime}
                      onChange={e => setScheduleDateTime(e.target.value)}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:border-amber-400 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs text-slate-300">
                    Repeat
                    <select
                      value={scheduleRecurrence}
                      onChange={e => setScheduleRecurrence(e.target.value as any)}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value="once">One Time</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="custom">Custom Interval</option>
                    </select>
                  </label>

                  {scheduleRecurrence === 'custom' && (
                    <label className="block text-xs text-slate-300">
                      Repeat interval (minutes)
                      <input
                        aria-label="Repeat interval in minutes"
                        type="number"
                        min={15}
                        max={525600}
                        value={scheduleIntervalMinutes}
                        onChange={e =>
                          setScheduleIntervalMinutes(Math.max(15, Math.min(525600, Number(e.target.value) || 15)))
                        }
                        className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:border-amber-400 focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block text-xs text-slate-300">
                    Additional Event Delay (minutes)
                    <input
                      aria-label="Additional event delay in minutes"
                      type="number"
                      min={0}
                      max={43200}
                      value={eventDelayMinutes}
                      onChange={e => setEventDelayMinutes(Math.max(0, Math.min(43200, Number(e.target.value) || 0)))}
                      className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white tabular-nums focus:border-amber-400 focus:outline-none"
                    />
                  </label>

                  <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={
                        !scheduleCampaignId ||
                        !scheduleDateTime ||
                        new Date(scheduleDateTime).getTime() <= Date.now() ||
                        scheduleBusy
                      }
                      onClick={async () => {
                        setScheduleBusy(true);
                        setScheduleNotice('');
                        try {
                          const scheduledAt = new Date(scheduleDateTime + ':00+05:00').toISOString();
                          const result = await api.broadcasts.scheduleCampaign(
                            scheduleCampaignId,
                            scheduledAt,
                            'Asia/Karachi',
                            {
                              purpose: 'admin-campaign',
                              mode: scheduleRecurrence === 'once' ? 'manual' : 'recurring',
                              recurrence: scheduleRecurrence,
                              intervalMinutes: scheduleIntervalMinutes,
                              eventDelayMinutes,
                            },
                          );
                          if (!result?.success) throw new Error(result?.message || 'Schedule save failed.');
                          setScheduleNotice(
                            result.message || 'Schedule saved; provider setup is still required for dispatch.',
                          );
                          const refreshed = await api.broadcasts.getSchedules();
                          if (refreshed?.success)
                            setScheduleItems(Array.isArray(refreshed.schedules) ? refreshed.schedules : []);
                        } catch (err: any) {
                          setScheduleNotice(err?.message || 'Schedule save failed.');
                        } finally {
                          setScheduleBusy(false);
                        }
                      }}
                      className="px-5 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 disabled:opacity-40 min-h-[40px]"
                    >
                      {scheduleBusy ? 'Saving…' : 'Save Schedule'}
                    </button>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-3">
                  {scheduleLoading ? (
                    <div className="text-xs text-slate-400 py-5 text-center">Loading schedules…</div>
                  ) : (
                    <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900/40">
                      {scheduleItems.map(item => (
                        <div
                          key={item.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white">
                              {campaignList.find(camp => camp.id === item.campaignId)?.title || item.campaignId}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                              {new Date(item.scheduledAt).toLocaleString()} · {item.timezone} · {item.state} · {item.recurrence || 'once'}
                            </div>
                            {item.note && <div className="text-[11px] text-amber-300 mt-0.5">{item.note}</div>}
                          </div>
                          <div className="flex flex-wrap gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={scheduleBusy || !['Scheduled', 'Paused', 'WaitingForProvider'].includes(item.state)}
                              onClick={async () => {
                                const local = new Date(new Date(item.scheduledAt).getTime() + 5 * 60 * 60 * 1000)
                                  .toISOString()
                                  .slice(0, 16);
                                const value = window.prompt(
                                  'New date/time in Pakistan (YYYY-MM-DDTHH:mm):',
                                  local,
                                );
                                if (!value) return;
                                setScheduleBusy(true);
                                try {
                                  const result = await api.broadcasts.rescheduleCampaign(
                                    item.campaignId,
                                    new Date(value + ':00+05:00').toISOString(),
                                    'Asia/Karachi',
                                  );
                                  if (!result?.success) throw new Error(result?.message || 'Update failed.');
                                  const refreshed = await api.broadcasts.getSchedules();
                                  if (refreshed?.success)
                                    setScheduleItems(Array.isArray(refreshed.schedules) ? refreshed.schedules : []);
                                } catch (err: any) {
                                  setScheduleNotice(err?.message || 'Update failed.');
                                } finally {
                                  setScheduleBusy(false);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg border border-sky-500/30 text-sky-300 text-xs hover:bg-sky-500/10 disabled:opacity-40"
                            >
                              Edit
                            </button>
                            {item.state === 'Paused' ? (
                              <button
                                type="button"
                                disabled={scheduleBusy}
                                onClick={async () => {
                                  setScheduleBusy(true);
                                  try {
                                    const result = await api.broadcasts.updateScheduleState(
                                      item.campaignId,
                                      'Scheduled',
                                    );
                                    if (!result?.success) throw new Error(result?.message || 'Resume failed.');
                                    setScheduleItems(prev =>
                                      prev.map(row =>
                                        row.campaignId === item.campaignId ? { ...row, state: 'Scheduled' } : row,
                                      ),
                                    );
                                  } catch (err: any) {
                                    setScheduleNotice(err?.message || 'Resume failed.');
                                  } finally {
                                    setScheduleBusy(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-emerald-500/30 text-emerald-300 text-xs hover:bg-emerald-500/10 disabled:opacity-40"
                              >
                                Resume
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={scheduleBusy || item.state === 'Cancelled' || item.state === 'Completed'}
                                onClick={async () => {
                                  setScheduleBusy(true);
                                  try {
                                    const result = await api.broadcasts.updateScheduleState(item.campaignId, 'Paused');
                                    if (!result?.success) throw new Error(result?.message || 'Pause failed.');
                                    setScheduleItems(prev =>
                                      prev.map(row =>
                                        row.campaignId === item.campaignId ? { ...row, state: 'Paused' } : row,
                                      ),
                                    );
                                  } catch (err: any) {
                                    setScheduleNotice(err?.message || 'Pause failed.');
                                  } finally {
                                    setScheduleBusy(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-amber-500/30 text-amber-300 text-xs hover:bg-amber-500/10 disabled:opacity-40"
                              >
                                Pause
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={scheduleBusy || item.state === 'Dispatching'}
                              onClick={async () => {
                                setScheduleBusy(true);
                                try {
                                  const result = await api.broadcasts.deleteSchedule(item.campaignId);
                                  if (!result?.success) throw new Error(result?.message || 'Delete failed.');
                                  setScheduleItems(prev => prev.filter(row => row.campaignId !== item.campaignId));
                                } catch (err: any) {
                                  setScheduleNotice(err?.message || 'Delete failed.');
                                } finally {
                                  setScheduleBusy(false);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-300 text-xs hover:bg-rose-500/10 disabled:opacity-40"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                      {!scheduleItems.length && (
                        <div className="text-xs text-slate-500 text-center py-6">No campaign schedules yet.</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {activeTab === 'subscribers' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-white">Subscriber Plans & Expiry</h3>
            <p className="text-xs text-slate-400 mt-1">Uses the existing subscriber records and reconciled subscription status. No duplicate subscription store is created.</p>
          </div>
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button type="button" onClick={() => setSubscriberSegmentTab('subscription')} className={`rounded-lg px-4 py-2 text-xs font-black ${subscriberSegmentTab === 'subscription' ? 'bg-indigo-500 text-white' : 'text-slate-400'}`}>Subscription</button>
            <button type="button" onClick={() => setSubscriberSegmentTab('renewal')} className={`rounded-lg px-4 py-2 text-xs font-black ${subscriberSegmentTab === 'renewal' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'}`}>Expiry &amp; Renewal</button>
          </div>
          {subscriberSegmentTab === 'renewal' && <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2"><p className="text-[11px] text-slate-300">Choose the existing Master Expiry &amp; Usage Rule Engine settings for expiry timing. These actions prepare a campaign draft; no message is sent until you review and dispatch it.</p><div className="flex flex-wrap gap-2"><button type="button" disabled={!expiryRulesSummary?.enabled || !(['sms','whatsapp','email'] as const).some(key => expiryRulesSummary?.[key]?.enabled)} onClick={() => { const windows = (['sms','whatsapp','email'] as const).filter(key => expiryRulesSummary?.[key]?.enabled).map(key => Number(expiryRulesSummary[key]?.daysBefore || 0)); setTargetAudience('Subscribed Members'); setMembershipStatusFilter('expiring soon'); setMembershipExpiryWithinDays(String(Math.max(1, ...windows))); setTitle('Subscription Expiry Reminder'); setSubject('Your subscription is expiring soon'); setMessageBody('Hi {{candidate_name}},\n\nYour subscription is approaching its expiry date. Renew now to continue enjoying your active services without interruption.\n\nOpen your account: {{website_url}} and choose Subscription & Renewal.\n\nThank you.'); setActiveTab('compose'); }} className="rounded-lg bg-amber-400 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-40">Prepare Expiry Reminder</button><button type="button" onClick={() => { setTargetAudience('Unpaid / Expired Users'); setMembershipStatusFilter('expired'); setMembershipExpiryWithinDays('all'); setTitle('Subscription Renewal Reminder'); setSubject('Renew your subscription today'); setMessageBody('Hi {{candidate_name}},\n\nYour subscription has expired. Renew today to restore access to your selected services.\n\nOpen your account: {{website_url}} and choose Subscription & Renewal.\n\nThank you.'); setActiveTab('compose'); }} className="rounded-lg bg-emerald-400 px-3 py-2 text-[10px] font-black text-slate-950">Prepare Renewal Message</button></div></div>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['Active', 'Expiring Soon', 'Pending', 'Expired'] as const).map(status => (
              <div key={status} className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="text-[10px] text-slate-500">{status}</div>
                <div className="text-lg font-black text-white">{safeSubscribers.filter(s => s.status === status).length}</div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="text-slate-500 border-b border-slate-800"><tr><th className="py-2 pr-3">Subscriber</th><th className="py-2 pr-3">Plan</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Expiry</th><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">WhatsApp</th><th className="py-2">SMS</th></tr></thead>
              <tbody>{safeSubscribers.filter(sub => subscriberSegmentTab === 'renewal' ? (sub.status === 'Expiring Soon' || sub.status === 'Expired') : (sub.status === 'Active' || sub.status === 'Pending')).map(sub => <tr key={sub.id} className="border-b border-slate-800/70">
                <td className="py-2 pr-3"><div className="text-slate-200">{sub.name}</div><div className="text-[10px] text-slate-500">{sub.email}</div></td>
                <td className="py-2 pr-3 text-slate-300">{sub.plan}</td>
                <td className="py-2 pr-3 text-slate-300">{sub.status}</td>
                <td className="py-2 pr-3 text-slate-400">{sub.expiryDate || 'Not set'}</td>
                <td className="py-2 pr-3 text-slate-400">{sub.email ? 'Available' : 'Missing'}</td>
                <td className="py-2 pr-3 text-slate-400">{sub.whatsappEnabled && sub.phone ? 'Eligible' : 'Off / Missing'}</td>
                <td className="py-2 text-slate-400">{sub.phone ? 'Available' : 'Missing'}</td>
              </tr>)}</tbody>
            </table>
            {!safeSubscribers.length && <div className="text-xs text-slate-500 text-center py-6">No subscriber records are available from the existing admin data source.</div>}
          </div>
        </div>
      )}

      {activeTab === 'recipients' && (() => {
        const selectedCamp = campaignList.find(c => c.id === recipientCampaignId);
        const campaignChannels: Array<'Email' | 'WhatsApp' | 'SMS'> = !selectedCamp ? [] : selectedCamp.channel === 'Multi-Channel'
          ? (Array.isArray(selectedCamp.selectedChannels) && selectedCamp.selectedChannels.length ? selectedCamp.selectedChannels : ['Email', 'WhatsApp', 'SMS'])
          : (['Email', 'WhatsApp', 'SMS'].includes(String(selectedCamp.channel)) ? [selectedCamp.channel as 'Email' | 'WhatsApp' | 'SMS'] : []);
        const pageChannels = Array.from(new Set(recipientHistory.map((item: any) => String(item.channel || '')).filter(Boolean)));
        const hasWhatsAppQueue =
          manualWhatsAppQueuedRows.length > 0 ||
          manualWhatsAppSessionRows.length > 0 ||
          Number(recipientSummary?.counts?.Queued || 0) > 0 ||
          selectedCamp?.channel === 'WhatsApp' ||
          pageChannels.includes('WhatsApp');
        const visibleRecipients = recipientHistory.filter((item: any) => {
          if (recipientChannelFilter !== 'ALL' && item.channel !== recipientChannelFilter) return false;
          const q = recipientSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(item.recipientName || item.subscriberId || '').toLowerCase().includes(q) ||
            String(item.contactMask || '').toLowerCase().includes(q) ||
            String(item.failureReason || item.providerMessageId || '').toLowerCase().includes(q)
          );
        });

        return (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            {resendDialogOpen && selectedCamp && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-3">
                <div>
                  <h4 className="text-sm font-bold text-sky-100">Bulk Resend Scope</h4>
                  <p className="text-xs text-slate-300 mt-1">Choose whether to resend every channel in this campaign or only the channels you select. Other channel histories will remain unchanged.</p>
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-200">
                  <input type="radio" name="bulk-resend-scope" checked={resendScope === 'all'} onChange={() => setResendScope('all')} className="mt-0.5" />
                  <span><strong>All campaign channels</strong><span className="block text-slate-400">{campaignChannels.join(', ') || 'No channels available'}</span></span>
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-200">
                  <input type="radio" name="bulk-resend-scope" checked={resendScope === 'selected'} onChange={() => setResendScope('selected')} className="mt-0.5" />
                  <span><strong>Only selected channels</strong><span className="block text-slate-400">For example, resend SMS only and leave Email/WhatsApp untouched.</span></span>
                </label>
                {resendScope === 'selected' && (
                  <div className="flex flex-wrap gap-3 pl-6">
                    {campaignChannels.map((channel) => (
                      <label key={channel} className="inline-flex items-center gap-2 text-xs text-slate-200">
                        <input
                          type="checkbox"
                          checked={resendSelectedChannels.includes(channel)}
                          onChange={() => setResendSelectedChannels((current) => current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel])}
                        />
                        {channel}
                      </label>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" disabled={recipientRetryBusy} onClick={() => setResendDialogOpen(false)} className="px-3 py-2 rounded-lg border border-slate-700 text-slate-300 text-xs">Cancel</button>
                  <button
                    type="button"
                    disabled={recipientRetryBusy || campaignChannels.length === 0 || (resendScope === 'selected' && resendSelectedChannels.length === 0)}
                    onClick={() => void handleConfirmBulkResend(selectedCamp.id, campaignChannels)}
                    className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold disabled:opacity-40"
                  >
                    {recipientRetryBusy ? 'Resending…' : 'Confirm Bulk Resend'}
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Sent vs Failed Delivery Report</h3>
                <p className="text-xs text-slate-400 mt-0.5">Live gateway outcomes per recipient &amp; channel with exact failure details.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select campaign for delivery report"
                  value={recipientCampaignId}
                  onChange={e => {
                    setRecipientCampaignId(e.target.value);
                    setActiveResendOperationId(null);
                    setActiveResendChannels([]);
                    setRecipientPage(1);
                    setRecipientChannelFilter('ALL');
                    setRecipientSearch('');
                    setManualWhatsAppSessionRows([]);
                    setManualWhatsAppSessionIndex(0);
                    setManualWhatsAppSessionPaused(false);
                  }}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white min-w-[200px] max-w-[280px] focus:border-amber-400 focus:outline-none"
                >
                  <option value="">Select campaign…</option>
                  {campaignList.map(camp => <option key={camp.id} value={camp.id}>{camp.title} ({camp.channel})</option>)}
                </select>
                {recipientCampaignId && (
                  <>
                    {selectedCamp && (
                      <button
                        type="button"
                        onClick={() => setDetailCampaign(selectedCamp)}
                        className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-400" />
                        <span>Campaign Details</span>
                      </button>
                    )}
                    {activeResendOperationId && selectedCamp && (
                      <button
                        type="button"
                        disabled={recipientRetryBusy || dispatchBusyId === recipientCampaignId}
                        onClick={async () => {
                          setRecipientRetryBusy(true);
                          try {
                            const result = await runLiveDispatch(recipientCampaignId, {
                              resendAll: true,
                              resendOperationId: activeResendOperationId,
                              selectedChannels: activeResendChannels,
                              providers: composeProviders
                            });
                            setActiveResendOperationId(result?.hasMoreResendBatches ? String(result.resendOperationId || '') || null : null);
                            if (!result?.hasMoreResendBatches) setActiveResendChannels([]);
                          } finally {
                            setRecipientRetryBusy(false);
                          }
                        }}
                        className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        {recipientRetryBusy ? 'Continuing…' : 'Continue Bulk Resend'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={recipientPrepareBusy || !selectedCamp || campaignChannels.length === 0}
                      onClick={() => {
                        setResendScope('all');
                        setResendSelectedChannels(campaignChannels);
                        setResendDialogOpen(true);
                        setRecipientHistoryError('');
                        setRecipientHistoryNotice('');
                      }}
                      className="px-3 py-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 border border-sky-500/30 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Bulk Resend
                    </button>
                    <button
                      type="button"
                      disabled={recipientPrepareBusy}
                      onClick={handlePrepareRecipients}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {recipientPrepareBusy ? 'Preparing…' : 'Prepare List'}
                    </button>
                    <button
                      type="button"
                      disabled={dispatchBusyId === recipientCampaignId}
                      onClick={() => runLiveDispatch(recipientCampaignId, { retryFailedOnly: false, providers: composeProviders })}
                      className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {dispatchBusyId === recipientCampaignId ? 'Dispatching…' : 'Dispatch Pending'}
                    </button>
                    <button
                      type="button"
                      disabled={recipientRetryBusy || dispatchBusyId === recipientCampaignId}
                      onClick={async () => {
                        setRecipientRetryBusy(true);
                        try {
                          await runLiveDispatch(recipientCampaignId, { retryFailedOnly: true, providers: composeProviders });
                        } finally {
                          setRecipientRetryBusy(false);
                        }
                      }}
                      className="px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {recipientRetryBusy ? 'Retrying…' : 'Retry Failed Now'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {!recipientCampaignId ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-200">Select a campaign to view delivery outcomes</p>
                <p className="text-xs text-slate-500">Choose any campaign from the dropdown above to inspect Sent, Delivered, Pending, Queued, and Failed recipients.</p>
              </div>
            ) : (
              <>
                {/* Contextual WhatsApp Assisted Controls (only when relevant) */}
                {hasWhatsAppQueue && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-emerald-200">Manual WhatsApp / WhatsApp Business Session</h4>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          One recipient at a time across all queue pages. Review and tap Send yourself; manual confirmation does not prove delivery.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowWhatsAppAssistedControls(v => !v)}
                        className="rounded-md border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/10"
                      >
                        {showWhatsAppAssistedControls || manualWhatsAppSessionRows.length > 0 ? 'Hide Controls' : 'Open Session Controls'}
                      </button>
                    </div>

                    {(showWhatsAppAssistedControls || manualWhatsAppSessionRows.length > 0) && (
                      <div className="border-t border-emerald-500/20 pt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 p-1">
                            <span className="px-1.5 text-[11px] text-slate-400">Open mode:</span>
                            <button
                              type="button"
                              aria-pressed={whatsappOpenMode === 'manual'}
                              onClick={() => setWhatsappOpenMode('manual')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold ${whatsappOpenMode === 'manual' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
                            >
                              Manual
                            </button>
                            <button
                              type="button"
                              aria-pressed={whatsappOpenMode === 'auto'}
                              onClick={() => setWhatsappOpenMode('auto')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold ${whatsappOpenMode === 'auto' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                            >
                              Auto
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={!recipientCampaignId || recipientTotal === 0}
                            onClick={() => { void openNextQueuedWhatsApp(); }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            {whatsappOpenMode === 'auto' ? 'Open Next (Auto Ready)' : 'Next WhatsApp'}
                          </button>
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                            <input type="checkbox" checked={manualWhatsAppAutoNext} onChange={(event) => setManualWhatsAppAutoNext(event.target.checked)} className="accent-emerald-400" />
                            Auto-open next chat after I confirm Send
                          </label>
                          <button
                            type="button"
                            disabled={manualWhatsAppSessionLoading || !recipientCampaignId}
                            onClick={() => void startManualWhatsAppSession()}
                            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-40"
                          >
                            Start / Reset Session
                          </button>
                        </div>

                        {manualWhatsAppSessionRows.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] text-slate-300 tabular-nums">
                              Recipient {Math.min(manualWhatsAppSessionIndex + 1, manualWhatsAppSessionRows.length)} of {manualWhatsAppSessionRows.length}
                            </span>
                            <button type="button" disabled={!currentManualWhatsAppRow || manualWhatsAppSessionPaused} onClick={openCurrentManualWhatsApp} className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[11px] font-semibold text-sky-200 disabled:opacity-40">Open Current Chat</button>
                            <button type="button" disabled={!currentManualWhatsAppRow || manualWhatsAppSessionPaused} onClick={() => void confirmManualWhatsAppSend(currentManualWhatsAppRow)} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 disabled:opacity-40">I Tapped Send · Confirm</button>
                            <button type="button" onClick={() => setManualWhatsAppSessionPaused(value => !value)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200">{manualWhatsAppSessionPaused ? 'Resume' : 'Pause'}</button>
                            <button type="button" disabled={manualWhatsAppSessionIndex >= manualWhatsAppSessionRows.length - 1} onClick={() => setManualWhatsAppSessionIndex(index => Math.min(index + 1, manualWhatsAppSessionRows.length - 1))} className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200 disabled:opacity-40">Next Recipient</button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {recipientHistoryError && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2.5">{recipientHistoryError}</div>}
                {recipientHistoryNotice && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2.5">{recipientHistoryNotice}</div>}

                {/* Summary Strip + Filters + Search */}
                <div className="space-y-3">
                  {recipientSummary?.counts && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 tabular-nums">
                      {(['Sent', 'Delivered', 'Dispatching', 'WaitingForProvider', 'Queued', 'Failed'] as const).map((status, idx) => (
                        <React.Fragment key={status}>
                          {idx > 0 && <span aria-hidden="true">·</span>}
                          <span>
                            {status === 'WaitingForProvider' ? 'Pending' : status}:{' '}
                            <strong className={
                              status === 'Sent' || status === 'Delivered'
                                ? 'text-emerald-300'
                                : status === 'Failed'
                                  ? 'text-rose-300'
                                  : 'text-amber-300'
                            }>
                              {String(recipientSummary.counts[status] ?? 0)}
                            </strong>
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <div className="relative flex-1 min-w-[200px] max-w-sm">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                        <input
                          type="search"
                          value={recipientSearch}
                          onChange={e => setRecipientSearch(e.target.value)}
                          placeholder="Search recipient, contact, or error…"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                      {pageChannels.length > 1 && (
                        <select
                          aria-label="Filter recipients by channel"
                          value={recipientChannelFilter}
                          onChange={e => setRecipientChannelFilter(e.target.value)}
                          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="ALL">All channels</option>
                          {pageChannels.map(ch => <option key={ch} value={ch}>{ch}</option>)}
                        </select>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-0.5 bg-slate-950 border border-slate-800 rounded-lg p-1 text-[11px]">
                      {(['ALL', 'Sent', 'Failed', 'Dispatching', 'WaitingForProvider', 'Delivered', 'Queued'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setRecipientStatusFilter(st);
                            setRecipientPage(1);
                          }}
                          className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                            recipientStatusFilter === st
                              ? 'bg-amber-500 text-slate-950 font-semibold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {st === 'WaitingForProvider' ? 'Pending' : st === 'Dispatching' ? 'In Progress' : st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {recipientHistoryLoading ? (
                  <div className="text-xs text-slate-400 py-8 text-center">Loading recipient report…</div>
                ) : (
                  <div className="space-y-3">
                    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="p-2.5">Recipient</th>
                            <th className="p-2.5">Channel</th>
                            <th className="p-2.5">Contact</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5">Result / Failure Reason</th>
                            <th className="p-2.5 text-right">Try</th>
                            <th className="p-2.5">Updated</th>
                            <th className="p-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {visibleRecipients.map(item => (
                            <tr key={item.id} className="hover:bg-slate-800/30">
                              <td className="p-2.5 text-slate-200 font-medium">{item.recipientName || item.subscriberId}</td>
                              <td className="p-2.5 text-slate-300">{item.channel}</td>
                              <td className="p-2.5 font-mono text-[11px] text-slate-400">{item.contactMask || '—'}</td>
                              <td className="p-2.5">
                                <span className={`text-[11px] font-semibold ${
                                  item.status === 'Sent' || item.status === 'Delivered'
                                    ? 'text-emerald-300'
                                    : item.status === 'Failed'
                                      ? 'text-rose-300'
                                      : 'text-amber-300'
                                }`}>
                                  {item.status}
                                </span>
                              </td>
                              <td className="p-2.5 max-w-[280px] whitespace-normal break-words align-top text-[11px]" title={item.failureReason || item.providerMessageId || ''}>
                                {(item.status === 'Queued' || item.status === 'Sent') && item.channel === 'WhatsApp' && (item.providerMessageId?.startsWith('https://wa.me/') || item.providerMessageId?.startsWith('whatsapp://send?')) ? (
                                  <div className="flex flex-col items-start gap-1">
                                    <a href={item.providerMessageId} target="_self" rel="noopener noreferrer" className="text-sky-300 underline font-medium">Open WhatsApp · review &amp; tap Send</a>
                                    {item.status === 'Sent' ? <span className="text-amber-300">Manual Send confirmed; carrier delivery is not verified.</span> : null}
                                    {item.status === 'Queued' && (
                                      <button
                                        type="button"
                                        className="text-[11px] rounded-md bg-emerald-800/70 px-2.5 py-1 text-emerald-100 hover:bg-emerald-700"
                                        onClick={async () => {
                                          if (!window.confirm('Confirm only if you personally tapped Send in WhatsApp. This records manual Send confirmation, not carrier delivery.')) return;
                                          try {
                                            const response = await fetch('/api/broadcasts/' + encodeURIComponent(recipientCampaignId) + '/recipients/' + encodeURIComponent(item.subscriberId) + '/whatsapp-assisted-confirm', {
                                              method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}'
                                            });
                                            const data = await response.json();
                                            if (!response.ok || !data.success) throw new Error(data.message || 'Confirmation failed.');
                                            setRecipientHistory((current) => current.map((row) => row.subscriberId === item.subscriberId && row.channel === 'WhatsApp' ? { ...row, status: 'Sent', failureReason: undefined } : row));
                                            setRecipientHistoryNotice(data.deliveryNote || 'Manual Send confirmed; delivery is not verified.');
                                            api.broadcasts.getRecipientSummary(recipientCampaignId).then((summary: any) => { if (summary?.success) setRecipientSummary(summary.summary || null); }).catch(() => {});
                                            if (whatsappOpenMode === 'auto') {
                                              window.setTimeout(() => { void openNextQueuedWhatsApp(item.subscriberId); }, 250);
                                            }
                                          } catch (error: any) {
                                            setRecipientHistoryError(error?.message || 'Could not confirm manual WhatsApp Send.');
                                          }
                                        }}
                                      >
                                        I tapped Send · Confirm
                                      </button>
                                    )}
                                  </div>
                                ) : item.failureReason ? (
                                  <span className="text-rose-300">{item.failureReason}</span>
                                ) : item.providerMessageId ? (
                                  <span className="text-emerald-300 font-mono">ID: {item.providerMessageId}</span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="p-2.5 text-right font-mono tabular-nums text-slate-300">{item.attempts ?? 0}</td>
                              <td className="p-2.5 text-slate-500 whitespace-nowrap tabular-nums">{item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '—'}</td>
                              <td className="p-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {(item.status === 'Failed' || (item.status === 'Queued' && item.channel === 'SMS')) && selectedCamp && (
                                    <button
                                      type="button"
                                      disabled={recipientActionBusyId === item.id}
                                      onClick={async () => {
                                        setRecipientActionBusyId(item.id);
                                        setRecipientHistoryError('');
                                        setRecipientHistoryNotice('');
                                        try {
                                          const queuedSmsRetry = item.status === 'Queued' && item.channel === 'SMS';
                                          if (queuedSmsRetry && !window.confirm('This SMS is still marked Queued. Retrying may create a duplicate if the Android SIM gateway completes the original message later. Continue?')) return;
                                          const res = await api.broadcasts.dispatchSingleRecipient(selectedCamp.id, String(item.subscriberId), {
                                            channel: item.channel,
                                            resend: queuedSmsRetry,
                                            providers: composeProviders
                                          });
                                          if (res?.recipient) {
                                            setRecipientHistory(cur => cur.map(row => row.id === item.id ? res.recipient : row));
                                          }
                                          if (res?.summary) setRecipientSummary(res.summary);
                                          if (res?.campaign) {
                                            setCampaignList(prev => prev.map(c => c.id === res.campaign.id ? res.campaign : c));
                                            onCampaignUpdated?.(res.campaign);
                                          }
                                          if (res?.success) setRecipientHistoryNotice(res.message || 'Retry dispatched.');
                                          else setRecipientHistoryError(res?.message || 'Retry failed.');
                                        } catch (err: any) {
                                          setRecipientHistoryError(err?.message || 'Could not retry recipient.');
                                        } finally {
                                          setRecipientActionBusyId(null);
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                                    >
                                      {recipientActionBusyId === item.id ? 'Sending…' : item.status === 'Queued' ? 'Retry queued SMS' : 'Retry'}
                                    </button>
                                  )}
                                  {(item.status === 'Sent' || item.status === 'Delivered') && selectedCamp && (
                                    <button
                                      type="button"
                                      disabled={recipientActionBusyId === item.id}
                                      onClick={async () => {
                                        if (!window.confirm('This recipient already received this message. Resending may create a duplicate. Continue?')) return;
                                        setRecipientActionBusyId(item.id);
                                        setRecipientHistoryError('');
                                        setRecipientHistoryNotice('');
                                        try {
                                          const res = await api.broadcasts.dispatchSingleRecipient(selectedCamp.id, String(item.subscriberId), {
                                            channel: item.channel,
                                            resend: true,
                                            providers: composeProviders
                                          });
                                          if (res?.recipient) {
                                            setRecipientHistory(cur => cur.map(row => row.id === item.id ? res.recipient : row));
                                          }
                                          if (res?.summary) setRecipientSummary(res.summary);
                                          if (res?.campaign) {
                                            setCampaignList(prev => prev.map(c => c.id === res.campaign.id ? res.campaign : c));
                                            onCampaignUpdated?.(res.campaign);
                                          }
                                          if (res?.success) setRecipientHistoryNotice(res.message || 'Resend dispatched.');
                                          else setRecipientHistoryError(res?.message || 'Resend failed.');
                                        } catch (err: any) {
                                          setRecipientHistoryError(err?.message || 'Could not resend recipient.');
                                        } finally {
                                          setRecipientActionBusyId(null);
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-md border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                                    >
                                      {recipientActionBusyId === item.id ? 'Sending…' : 'Resend'}
                                    </button>
                                  )}
                                  {selectedCamp && (
                                    <button
                                      type="button"
                                      onClick={() => setDetailRecipient({ recipient: item, campaign: selectedCamp })}
                                      className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <Eye className="w-3 h-3 text-amber-400" />
                                      <span>Details</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!visibleRecipients.length && (
                        <div className="text-xs text-slate-500 text-center py-6">
                          {recipientHistory.length
                            ? 'No recipients on this page match your search or channel filter.'
                            : 'No matching recipient records. Click "Dispatch Pending" to prepare provider delivery or manual WhatsApp links.'}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                      <span>Showing {recipientTotal ? ((recipientPage - 1) * 100 + 1) : 0}–{Math.min(recipientPage * 100, recipientTotal)} of {recipientTotal}</span>
                      <div className="flex gap-1.5">
                        <button type="button" disabled={recipientPage <= 1 || recipientHistoryLoading} onClick={() => setRecipientPage(p => Math.max(1, p - 1))} className="px-3 py-1.5 rounded-lg border border-slate-700 disabled:opacity-40 cursor-pointer">Prev</button>
                        <button type="button" disabled={recipientPage * 100 >= recipientTotal || recipientHistoryLoading} onClick={() => setRecipientPage(p => p + 1)} className="px-3 py-1.5 rounded-lg border border-slate-700 disabled:opacity-40 cursor-pointer">Next</button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* TAB: CENTRALIZED LEGACY BULK NOTIFICATION TOOL */}
      {activeTab === 'bulk' && (
        <div className="space-y-2.5">
          <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 p-2.5 text-xs text-indigo-200">
            Bulk portal notifications &amp; draft targeting from the unified channel workspace.
          </div>
          <AdminBulkNotificationTool users={safeUsers} subscribers={safeSubscribers} featureFlags={featureFlags} />
        </div>
      )}

      {/* TAB 2: CAMPAIGN HISTORY */}
      {activeTab === 'history' && (() => {
        const availableChannels = Array.from(new Set(visibleCampaigns.map(c => String(c.channel || '')).filter(Boolean)));
        const stats = visibleCampaigns.reduce(
          (acc, c) => {
            acc.total += 1;
            if (c.status === 'Sent') acc.sent += 1;
            else if (c.status === 'Draft') acc.draft += 1;
            else if (c.status === 'Scheduled') acc.scheduled += 1;
            else if (c.status === 'Failed') acc.failed += 1;
            return acc;
          },
          { total: 0, sent: 0, draft: 0, scheduled: 0, failed: 0 }
        );
        const filteredCampaigns = visibleCampaigns
          .filter(camp => {
            if (historyStatusFilter !== 'ALL' && camp.status !== historyStatusFilter) return false;
            if (!lockedChannel && historyChannelFilter !== 'ALL' && camp.channel !== historyChannelFilter) return false;
            const q = historySearch.trim().toLowerCase();
            if (!q) return true;
            return (
              String(camp.title || '').toLowerCase().includes(q) ||
              String(camp.messageBody || '').toLowerCase().includes(q) ||
              String(camp.targetAudience || '').toLowerCase().includes(q) ||
              String(camp.linkedAdId || '').toLowerCase().includes(q)
            );
          })
          .sort((a, b) => {
            if (historySort === 'recipients') return Number(b.recipientsCount || 0) - Number(a.recipientsCount || 0);
            if (historySort === 'failed') return Number(b.failedCount || 0) - Number(a.failedCount || 0);
            return String(b.sentAt || b.id || '').localeCompare(String(a.sentAt || a.id || ''));
          });

        return (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2 tracking-tight">
                  <Clock className="w-4 h-4 text-amber-400" />
                  <span>Campaign History ({visibleCampaigns.length})</span>
                </h3>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                  <span><strong className="text-slate-200">{stats.total}</strong> total</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-emerald-300">{stats.sent}</strong> sent</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-amber-300">{stats.draft}</strong> draft</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-sky-300">{stats.scheduled}</strong> scheduled</span>
                  {stats.failed > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span><strong className="text-rose-300">{stats.failed}</strong> failed</span>
                    </>
                  )}
                </div>
              </div>
              {onRefreshCampaigns && (
                <button
                  type="button"
                  onClick={onRefreshCampaigns}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer self-start"
                >
                  Refresh
                </button>
              )}
            </div>

            {loadError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-200 text-xs flex items-center justify-between gap-2">
                <span>{loadError}</span>
                {onRefreshCampaigns && (
                  <button type="button" onClick={onRefreshCampaigns} className="px-2.5 py-1 bg-rose-500/20 rounded font-semibold cursor-pointer">Retry</button>
                )}
              </div>
            )}

            {migrationError && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-200 text-xs">
                Legacy Campaign Import: {migrationError}
              </div>
            )}

            {visibleCampaigns.length > 0 && (
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={e => setHistorySearch(e.target.value)}
                      placeholder="Search title, audience, or message…"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  {!lockedChannel && availableChannels.length > 1 && (
                    <select
                      aria-label="Filter campaigns by channel"
                      value={historyChannelFilter}
                      onChange={e => setHistoryChannelFilter(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="ALL">All channels</option>
                      {availableChannels.map(ch => <option key={ch} value={ch}>{ch}</option>)}
                    </select>
                  )}
                  <select
                    aria-label="Sort campaigns"
                    value={historySort}
                    onChange={e => setHistorySort(e.target.value as any)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="recipients">Sort: Most Recipients</option>
                    <option value="failed">Sort: Most Failed</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-950 p-1 text-[11px]">
                  {(['ALL', 'Draft', 'Scheduled', 'Sent', 'Failed'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setHistoryStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                        historyStatusFilter === st ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {st === 'ALL' ? 'All' : st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isLoading ? (
              <div className="py-8 text-center text-slate-400 space-y-2">
                <Clock className="w-5 h-5 animate-spin mx-auto text-amber-400" />
                <p className="text-xs">Loading broadcast campaigns…</p>
              </div>
            ) : visibleCampaigns.length === 0 ? (
              <div className="py-8 text-center text-slate-500 space-y-1.5">
                <Megaphone className="w-7 h-7 mx-auto text-slate-600 opacity-50" />
                <p className="font-semibold text-slate-400 text-xs">No {lockedChannel || ''} campaigns saved yet</p>
              </div>
            ) : filteredCampaigns.length === 0 ? (
              <div className="py-8 text-center space-y-2 rounded-xl border border-slate-800 bg-slate-950/60">
                <p className="text-xs text-slate-400">No campaigns match the active search or filters.</p>
                <button
                  type="button"
                  onClick={() => { setHistorySearch(''); setHistoryStatusFilter('ALL'); setHistoryChannelFilter('ALL'); }}
                  className="text-xs font-semibold text-amber-300 hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/40">
                {filteredCampaigns.map((camp) => (
                  <div key={camp.id} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-white text-xs sm:text-sm truncate">{camp.title}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-[11px] font-medium text-indigo-300">{camp.channel}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className={`text-[11px] font-semibold ${
                          camp.status === 'Draft'
                            ? 'text-amber-300'
                            : camp.status === 'Sent'
                              ? 'text-emerald-300'
                              : camp.status === 'Failed'
                                ? 'text-rose-300'
                                : 'text-slate-300'
                        }`}>
                          {camp.status}
                        </span>
                      </div>
                      <div className="text-slate-400 text-[11px] tabular-nums">
                        {camp.sentAt ? `Sent: ${camp.sentAt} · ` : ''}
                        Audience: <span className="text-slate-200">{camp.targetAudience}</span> (~{camp.recipientsCount})
                        {(camp.sentCount !== undefined || camp.failedCount !== undefined) && (
                          <>
                            {' · '}
                            <span className="text-emerald-300">Sent: {camp.sentCount ?? 0}</span>
                            {' · '}
                            <span className={Number(camp.failedCount || 0) > 0 ? 'text-rose-300 font-semibold' : 'text-slate-400'}>
                              Failed: {camp.failedCount ?? 0}
                            </span>
                          </>
                        )}
                        {camp.linkedAdId ? <> · Linked: <span className="text-indigo-300">{camp.linkedAdId}</span></> : null}
                      </div>
                      <div className="text-slate-500 text-[11px] line-clamp-1">
                        &quot;{camp.messageBody}&quot;
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(['Email', 'WhatsApp', 'SMS', 'Multi-Channel'].includes(camp.channel)) && camp.status !== 'Sent' && (
                        <button
                          type="button"
                          disabled={dispatchBusyId === camp.id}
                          onClick={() => runLiveDispatch(camp.id, { retryFailedOnly: false })}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          {dispatchBusyId === camp.id ? 'Sending…' : 'Dispatch'}
                        </button>
                      )}
                      {(['Email', 'WhatsApp', 'SMS', 'Multi-Channel'].includes(camp.channel)) && (camp.status === 'Failed' || Number(camp.failedCount || 0) > 0) && (
                        <button
                          type="button"
                          disabled={dispatchBusyId === camp.id}
                          onClick={() => runLiveDispatch(camp.id, { retryFailedOnly: true })}
                          className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-semibold text-xs cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          {camp.status === 'Failed' ? 'Retry' : 'Retry Failed'}
                        </button>
                      )}
                      {(['Email', 'WhatsApp', 'SMS', 'Multi-Channel'].includes(camp.channel)) && camp.status === 'Sent' && (
                        <button
                          type="button"
                          disabled={dispatchBusyId === camp.id}
                          onClick={() => {
                            if (!window.confirm(`Resend "${camp.title}" to eligible recipients? Previously sent contacts may receive a duplicate message.`)) return;
                            void runLiveDispatch(camp.id, { resendAll: true });
                          }}
                          className="px-3 py-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-semibold text-xs cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          {dispatchBusyId === camp.id ? 'Sending…' : 'Resend'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailCampaign(camp)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium text-xs cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-400" />
                        <span>Details</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRecipientCampaignId(camp.id);
                          setRecipientPage(1);
                          setActiveTab('recipients');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium text-xs cursor-pointer whitespace-nowrap"
                      >
                        Report
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 3: PRE-BUILT TEMPLATES */}
      {activeTab === 'templates' && (() => {
        const filteredSaved = savedTemplates.filter(tpl => {
          if (templateCategoryFilter !== 'ALL' && (tpl.category || 'General') !== templateCategoryFilter) return false;
          if (templateChannelFilter !== 'ALL' && tpl.channel !== templateChannelFilter) return false;
          const q = templateSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(tpl.name || '').toLowerCase().includes(q) ||
            String(tpl.subject || '').toLowerCase().includes(q) ||
            String(tpl.body || '').toLowerCase().includes(q)
          );
        });
        const isUnicodeBody = /[^\u0000-\u007f]/.test(templateBody);
        const smsSegSize = isUnicodeBody ? 70 : 160;
        const smsSegments = templateBody.length ? Math.ceil(templateBody.length / smsSegSize) : 0;
        const starterItems = [
          { name: 'New Job Alert', category: 'Jobs', subject: 'New Job Opportunity', body: 'JOB MARKAZ | NEW JOB OPPORTUNITY\n\nHello {{candidate_name}},\n\nA new opportunity matching your interests is available. The selected job details and direct application link will appear below.\n\nExplore more opportunities: {{website_url}}' },
          { name: 'Ad Announcement', category: 'Ads', subject: 'Important Announcement', body: 'JOB MARKAZ | ANNOUNCEMENT\n\nHello {{candidate_name}},\n\nWe have an important update or offer to share with you. Please review the selected announcement and use its link for full details.\n\nVisit: {{website_url}}' },
          { name: 'Subscription Renewal', category: 'Subscription', subject: 'Subscription Renewal Reminder', body: 'JOB MARKAZ | SUBSCRIPTION REMINDER\n\nHello {{candidate_name}},\n\nThis is a friendly reminder about your subscription. Please sign in to review your plan status and renewal options.\n\nManage your account: {{website_url}}' },
          { name: 'Service Update', category: 'Service', subject: 'Important Service Update', body: 'JOB MARKAZ | SERVICE UPDATE\n\nHello {{candidate_name}},\n\nWe would like to share an important service update. Please review the information and follow any instructions provided.\n\nMore information: {{website_url}}' },
          { name: 'General Notification', category: 'General', subject: 'Important Update from Job Markaz', body: 'JOB MARKAZ | IMPORTANT UPDATE\n\nHello {{candidate_name}},\n\nWe are contacting you with an important update. Please read the message below carefully:\n\n[Write your notification here]\n\nVisit Job Markaz: {{website_url}}' },
        ];

        return (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
            {/* Header + Sub-tabs */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Message Template Library</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Organize reusable templates, create custom copies with placeholders, or start from built-in presets.
                </p>
              </div>
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1 self-start shrink-0">
                <button
                  type="button"
                  onClick={() => setTemplateSection('saved')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap tabular-nums ${
                    templateSection === 'saved' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Saved ({savedTemplates.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateSection('editor')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    templateSection === 'editor' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {editingTemplateId ? 'Edit Template' : 'Create Template'}
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateSection('starters')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    templateSection === 'starters' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Starter Library
                </button>
              </div>
            </div>

            {templateNotice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {templateNotice}
              </div>
            )}

            {/* 1. Saved Templates */}
            {templateSection === 'saved' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={templateSearch}
                      onChange={e => setTemplateSearch(e.target.value)}
                      placeholder="Search template name, subject, or body…"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter templates by category"
                    value={templateCategoryFilter}
                    onChange={e => setTemplateCategoryFilter(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="ALL">All categories</option>
                    <option value="Jobs">Jobs</option>
                    <option value="Ads">Ads</option>
                    <option value="Subscription">Subscription</option>
                    <option value="Service">Service</option>
                    <option value="General">General</option>
                  </select>
                  <select
                    aria-label="Filter templates by channel"
                    value={templateChannelFilter}
                    onChange={e => setTemplateChannelFilter(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="ALL">All channels</option>
                    <option value="SMS">SMS</option>
                    <option value="Email">Email</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Multi-Channel">Multi-Channel</option>
                  </select>
                </div>

                {!filteredSaved.length ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center space-y-3">
                    <p className="text-xs text-slate-400">
                      {savedTemplates.length ? 'No templates match your current filters.' : 'No reusable templates saved yet.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTemplateSection('editor')}
                        className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                      >
                        Create Template
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateSection('starters')}
                        className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Browse Starter Library
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredSaved.map(tpl => (
                      <div key={tpl.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="text-sm font-semibold text-white">{tpl.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {tpl.category || 'General'} · {tpl.channel} · {tpl.audience}
                          </div>
                          <div className="text-xs text-slate-300 font-medium pt-1">{tpl.subject}</div>
                          <p className="text-[11px] text-slate-500 whitespace-pre-wrap max-h-36 overflow-y-auto leading-relaxed">
                            {tpl.body}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80">
                          <button
                            type="button"
                            onClick={() => handleApplyTemplate({ subject: tpl.subject, body: tpl.body, channel: tpl.channel, audience: tpl.audience })}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                          >
                            Use
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTemplateId(tpl.id);
                              setTemplateName(tpl.name);
                              setTemplateChannel(tpl.channel);
                              setTemplateAudience(tpl.audience);
                              setTemplateCategory(tpl.category || 'General');
                              setTemplateSubject(tpl.subject);
                              setTemplateBody(tpl.body);
                              setTemplateNotice('Editing selected template.');
                              setTemplateSection('editor');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-indigo-500/30 text-indigo-300 text-xs hover:bg-indigo-500/10"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTemplateId(null);
                              setTemplateName(`${tpl.name} (Copy)`);
                              setTemplateChannel(tpl.channel);
                              setTemplateAudience(tpl.audience);
                              setTemplateCategory(tpl.category || 'General');
                              setTemplateSubject(tpl.subject);
                              setTemplateBody(tpl.body);
                              setTemplateNotice('Template copied into editor. Rename if needed and save.');
                              setTemplateSection('editor');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 text-xs hover:bg-slate-800"
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            disabled={templateBusy}
                            onClick={() => handleDeleteSavedTemplate(tpl.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-300 text-xs hover:bg-rose-500/10"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. Create / Edit Template */}
            {templateSection === 'editor' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-white">{editingTemplateId ? 'Edit Saved Message Template' : 'Create Reusable Message Template'}</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">Templates stay editable in the composer after selection.</p>
                  </div>
                  {editingTemplateId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTemplateId(null);
                        setTemplateName('');
                        setTemplateSubject('');
                        setTemplateBody('');
                        setTemplateNotice('');
                      }}
                      className="text-xs font-medium text-slate-300 hover:text-white"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="block text-xs text-slate-300 lg:col-span-2">
                    Template name
                    <input value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="e.g., Weekly Jobs Digest" className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs" />
                  </label>
                  <label className="block text-xs text-slate-300">
                    Category
                    <select value={templateCategory} onChange={e => setTemplateCategory(e.target.value as any)} className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs">
                      <option value="Jobs">Jobs</option>
                      <option value="Ads">Ads</option>
                      <option value="Subscription">Subscription</option>
                      <option value="Service">Service Notifications</option>
                      <option value="General">General</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-300">
                    Channel
                    <select value={templateChannel} onChange={e => setTemplateChannel(e.target.value as any)} className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs">
                      <option value="SMS">SMS</option>
                      <option value="Email">Email</option>
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="Multi-Channel">Multi-Channel</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-300 lg:col-span-2">
                    Default Audience
                    <select value={templateAudience} onChange={e => setTemplateAudience(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs">
                      <option>All Users</option>
                      <option>Job Seekers Only</option>
                      <option>Employers / Posters</option>
                      <option>Subscribed Members</option>
                      <option>Unpaid / Expired Users</option>
                      <option>Government Job Seekers</option>
                      <option>Overseas / Gulf Candidates</option>
                    </select>
                  </label>
                  <label className="block text-xs text-slate-300 lg:col-span-2">
                    Subject / SMS title
                    <input value={templateSubject} onChange={e => setTemplateSubject(e.target.value)} placeholder="Subject / SMS title" className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs" />
                  </label>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="tpl-editor-body" className="text-xs text-slate-300">Message body</label>
                    <div className="flex flex-wrap gap-1">
                      {['{{candidate_name}}', '{{website_url}}', '{{job_title}}', '{{expiry_date}}'].map(tok => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => setTemplateBody(prev => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tok}`)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-indigo-200 hover:border-indigo-400"
                        >
                          {tok}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    id="tpl-editor-body"
                    rows={5}
                    value={templateBody}
                    onChange={e => setTemplateBody(e.target.value)}
                    placeholder="Write your welcome, job alert, renewal or ad promotion message…"
                    className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {templateBody.length} characters
                    {(templateChannel === 'SMS' || templateChannel === 'Multi-Channel') &&
                      ` · ~${smsSegments} SMS segment(s) (${isUnicodeBody ? 'Unicode / 70' : 'GSM-7 / 160'})`}
                  </span>
                  <button
                    type="button"
                    disabled={templateBusy || !templateName.trim() || !templateSubject.trim() || !templateBody.trim()}
                    onClick={handleSaveTemplate}
                    className="px-5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold disabled:opacity-40 min-h-[40px]"
                  >
                    {templateBusy ? 'Saving…' : editingTemplateId ? 'Update Template' : 'Save Template'}
                  </button>
                </div>
              </div>
            )}

            {/* 3. Starter Library */}
            {templateSection === 'starters' && (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-white">Professional Starter Templates (Editable)</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {starterItems.map((tpl) => (
                      <div key={tpl.name} className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 flex flex-col justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-white">{tpl.name}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{tpl.category} · Starter</div>
                          <div className="text-[11px] text-slate-500 mt-2 line-clamp-3 whitespace-pre-wrap">{tpl.body}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTemplateName(tpl.name);
                            setTemplateCategory(tpl.category as any);
                            setTemplateChannel('Multi-Channel');
                            setTemplateAudience('All Users');
                            setTemplateSubject(tpl.subject);
                            setTemplateBody(tpl.body);
                            setEditingTemplateId(null);
                            setTemplateNotice('Starter loaded. Review and save it as your reusable template.');
                            setTemplateSection('editor');
                          }}
                          className="w-full rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 px-3 py-2 text-xs font-semibold text-indigo-200"
                        >
                          Load &amp; Customize
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-slate-800 pt-4">
                  <h4 className="text-xs font-bold text-white">Channel Quick Templates</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {(!lockedChannel || lockedChannel === 'Email') && (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-amber-300">Email · Weekly Digest</div>
                          <h4 className="font-semibold text-sm text-white">Top 50 Government &amp; Corporate Openings</h4>
                          <p className="text-slate-400 text-xs leading-relaxed">
                            Highlights the week&apos;s highest-paying tech vacancies and gazetted BPS-16/17/18 government openings.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate({
                            subject: '🎯 Top 50 New Jobs This Week: FPSC, WAPDA, Tech & Gulf Vacancies',
                            body: 'Hello {{candidate_name}},\n\nOver 250+ new jobs were posted this week across Pakistan and Overseas. Check out the top featured openings matched to your profile:\n\n1. FPSC Assistant Director (BPS-17) - Ministry of Energy\n2. Senior Full Stack Engineer (Remote - $4,500/mo)\n3. WAPDA Junior Civil Engineers (50+ Vacancies)\n\nApply directly on Job Markaz!',
                            channel: 'Email',
                            audience: 'Job Seekers Only'
                          })}
                          disabled={!emailEnabled}
                          className={`w-full py-2 font-semibold rounded-lg text-center ${
                            emailEnabled ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {emailEnabled ? 'Use This Template' : 'Template Disabled (Email OFF)'}
                        </button>
                      </div>
                    )}

                    {(!lockedChannel || lockedChannel === 'WhatsApp') && (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-emerald-300">WhatsApp · Urgent Alert</div>
                          <h4 className="font-semibold text-sm text-white">FPSC &amp; WAPDA Gazette Closing Deadline</h4>
                          <p className="text-slate-400 text-xs leading-relaxed">
                            Template preview only. Selecting this fills the draft composer with bank challan fee details and submission deadlines.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate({
                            subject: 'FPSC Deadline Reminder',
                            body: '🚨 *URGENT FPSC RECRUITMENT ALERT*:\nDeadline for FPSC Consolidated Gazette Advt No. 08/2026 is approaching. Challan fee Rs. 300 payable at NBP. Ensure your online application is submitted before 28th August.',
                            channel: 'WhatsApp',
                            audience: 'Subscribed Members'
                          })}
                          disabled={!whatsappEnabled}
                          className={`w-full py-2 font-semibold rounded-lg text-center ${
                            whatsappEnabled ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {whatsappEnabled ? 'Use This Template' : 'Template Disabled (WhatsApp OFF)'}
                        </button>
                      </div>
                    )}

                    {(!lockedChannel || lockedChannel === 'Email') && (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-indigo-300">Email · Employer Promotion</div>
                          <h4 className="font-semibold text-sm text-white">Employer 30% Off Featured Post Promo</h4>
                          <p className="text-slate-400 text-xs leading-relaxed">
                            Incentivizes HR talent acquisition teams and recruiters to purchase featured listings.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate({
                            subject: '💼 Boost Your Hiring: 30% Off Featured Job Slots & Verified Company Badge',
                            body: 'Dear Hiring Manager,\n\nAttract top talent 5x faster. Upgrade to our Featured Listing or Unlimited Monthly Employer Plan with promo code **HIREPRO30** valid through this weekend.',
                            channel: 'Email',
                            audience: 'Employers / Posters'
                          })}
                          disabled={!emailEnabled}
                          className={`w-full py-2 font-semibold rounded-lg text-center ${
                            emailEnabled ? 'bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {emailEnabled ? 'Use This Template' : 'Template Disabled (Email OFF)'}
                        </button>
                      </div>
                    )}

                    {(!lockedChannel || lockedChannel === 'SMS') && (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-indigo-300">SMS · Flash Alert (160 Chars)</div>
                          <h4 className="font-semibold text-sm text-white">Concise Govt / Walk-in SMS Alert</h4>
                          <p className="text-slate-400 text-xs leading-relaxed">
                            Compact single-segment SMS copy crafted for instant candidate click-throughs and expiry warnings.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate({
                            subject: 'SMS Flash Job Alert',
                            body: 'Hi {{candidate_name}}, 25+ new FPSC & Provincial BPS-17 jobs open now. Apply before deadline on Job Markaz!',
                            channel: 'SMS',
                            audience: 'Subscribed Members'
                          })}
                          disabled={!smsEnabled}
                          className={`w-full py-2 font-semibold rounded-lg text-center ${
                            smsEnabled ? 'bg-indigo-400 hover:bg-indigo-300 text-slate-950 cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {smsEnabled ? 'Use This Template' : 'Template Disabled (SMS OFF)'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {activeTab === 'phone-otp' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2 tracking-tight">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Registration Phone OTP Verification</span>
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Control phone verification rules and optional SMS marketing permission shown during new account registration.
              </p>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <div className="text-[11px] text-slate-500">Current Policy</div>
              <div className={`text-xs font-semibold ${
                phoneOtpPolicy === 'required' ? 'text-emerald-300' : phoneOtpPolicy === 'disabled' ? 'text-rose-300' : 'text-amber-300'
              }`}>
                {phoneOtpPolicy === 'required' ? 'Required' : phoneOtpPolicy === 'disabled' ? 'Disabled' : 'Optional'}
              </div>
            </div>
          </div>

          {/* 01. OTP Policy Mode */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3.5">
            <div>
              <h4 className="text-xs font-semibold text-white uppercase tracking-wide">01. Verification Policy</h4>
              <p className="text-[11px] text-slate-400 mt-0.5">Choose whether new users must verify their phone number before completing signup.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {([
                { value: 'optional', title: 'Optional (Recommended)', desc: 'Users may verify their phone or skip during registration.' },
                { value: 'required', title: 'Required', desc: 'Blocks registration until OTP verification succeeds.' },
                { value: 'disabled', title: 'Disabled', desc: 'Hides phone OTP completely during registration.' }
              ] as const).map((opt) => {
                const selected = phoneOtpPolicy === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setPhoneOtpPolicy(opt.value)}
                    className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-400/70 bg-emerald-500/10 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.title}</div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <div className="text-[11px] text-amber-200/90">
                {phoneOtpPolicy === 'required'
                  ? 'Verify that SMS delivery (Android SIM or Twilio) is reliable before keeping Required active.'
                  : phoneOtpPolicy === 'disabled'
                  ? 'Phone numbers will not be OTP-verified during registration.'
                  : 'Safe default: users can register even if SMS carrier delivery is delayed.'}
              </div>
              <button
                type="button"
                onClick={handleSavePhoneOtpPolicy}
                disabled={phoneOtpPolicySaving}
                className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-40 cursor-pointer shrink-0"
              >
                {phoneOtpPolicySaving ? 'Saving…' : 'Save OTP Policy'}
              </button>
            </div>
            {phoneOtpPolicyNotice && (
              <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {phoneOtpPolicyNotice}
              </p>
            )}
          </div>

          {/* 02. Registration SMS Marketing Permission (interlinked toggle -> dependent options) */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold text-white uppercase tracking-wide">02. Registration SMS Marketing Permission</h4>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Controls the optional promotional SMS consent shown during new account registration. Existing users&apos; preferences are unchanged.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={smsRegistrationPolicy.registrationEnabled}
                  onChange={e => setSmsRegistrationPolicy(p => ({ ...p, registrationEnabled: e.target.checked }))}
                  className="accent-indigo-400 w-4 h-4"
                />
                <span className={`text-xs font-semibold whitespace-nowrap ${smsRegistrationPolicy.registrationEnabled ? 'text-indigo-200' : 'text-slate-400'}`}>
                  {smsRegistrationPolicy.registrationEnabled ? 'Shown' : 'Hidden'}
                </span>
              </label>
            </div>

            {smsRegistrationPolicy.registrationEnabled ? (
              <div className="space-y-3 border-t border-slate-800 pt-3">
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsRegistrationPolicy.requireChoice}
                    onChange={e => setSmsRegistrationPolicy(p => ({ ...p, requireChoice: e.target.checked }))}
                    className="accent-indigo-400"
                  />
                  <span>Require an explicit Yes / No choice (Yes is never preselected)</span>
                </label>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>SMS Consent Wording</span>
                    <span className="tabular-nums">{smsRegistrationPolicy.consentText.length}/500</span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={smsRegistrationPolicy.consentText}
                    onChange={e => setSmsRegistrationPolicy(p => ({ ...p, consentText: e.target.value }))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-white focus:border-indigo-400 focus:outline-none"
                    aria-label="SMS consent wording"
                  />
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 border-t border-slate-800 pt-2.5">
                Promotional SMS consent prompt is hidden during registration. Enable the toggle above to configure choice requirements and wording.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs text-emerald-200">{smsRegistrationPolicyNotice ? <span role="status">{smsRegistrationPolicyNotice}</span> : null}</div>
              <button
                type="button"
                onClick={handleSaveSmsRegistrationPolicy}
                disabled={smsRegistrationPolicySaving || !smsRegistrationPolicy.consentText.trim()}
                className="rounded-lg bg-indigo-400 hover:bg-indigo-300 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-40 cursor-pointer"
              >
                {smsRegistrationPolicySaving ? 'Saving…' : 'Save SMS Permission Settings'}
              </button>
            </div>
          </div>

          {/* 03. Security Rules & Limits Summary */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 border-t border-slate-800 pt-3 tabular-nums">
            <span>OTP Expiry: <strong className="text-slate-200">5 min</strong></span>
            <span aria-hidden="true">·</span>
            <span>Resend Cooldown: <strong className="text-slate-200">60 sec</strong></span>
            <span aria-hidden="true">·</span>
            <span>Max Incorrect Attempts: <strong className="text-slate-200">5</strong></span>
            <span aria-hidden="true">·</span>
            <span>SMS pause, daily cap, and opt-out controls remain enforced.</span>
          </div>
        </section>
      )}

      {activeTab === 'communication-consent' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-base font-black text-white">Email &amp; WhatsApp Registration Consent</h3>
            <p className="mt-1 text-xs text-slate-400">Optional marketing permissions are separate from account-critical and security messages. New accounts are not silently opted in.</p>
          </div>
          {(['email', 'whatsapp'] as const).map(channelKey => {
            const label = channelKey === 'email' ? 'Email' : 'WhatsApp';
            const policy = communicationRegistrationPolicy[channelKey];
          


  return (
              <div key={channelKey} className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-white">{label} permission on registration</span>
                  <input type="checkbox" checked={policy.registrationEnabled} onChange={e => setCommunicationRegistrationPolicy((p: any) => ({ ...p, [channelKey]: { ...p[channelKey], registrationEnabled: e.target.checked } }))} aria-label={label + ' registration permission enabled'} />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={policy.requireChoice} onChange={e => setCommunicationRegistrationPolicy((p: any) => ({ ...p, [channelKey]: { ...p[channelKey], requireChoice: e.target.checked } }))} />
                  Require explicit Yes / No choice (Yes is never preselected)
                </label>
                <textarea rows={2} maxLength={500} value={policy.consentText} onChange={e => setCommunicationRegistrationPolicy((p: any) => ({ ...p, [channelKey]: { ...p[channelKey], consentText: e.target.value } }))} className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-white" aria-label={label + ' consent wording'} />
              </div>
            );
          })}
          <button type="button" onClick={handleSaveCommunicationRegistrationPolicy} disabled={communicationRegistrationPolicySaving || !communicationRegistrationPolicy.email.consentText.trim() || !communicationRegistrationPolicy.whatsapp.consentText.trim()} className="rounded-lg bg-indigo-400 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">{communicationRegistrationPolicySaving ? 'Saving…' : 'Save Email & WhatsApp Permission Settings'}</button>
          {communicationRegistrationPolicyNotice && <p role="status" className="text-xs text-emerald-200">{communicationRegistrationPolicyNotice}</p>}
        </section>
      )}

      {activeTab === 'sms-history' && (() => {
        const counts = androidSmsHistory.reduce(
          (acc, item) => {
            acc.total += 1;
            const st = String(item.status || '').toLowerCase();
            if (st === 'queued') acc.queued += 1;
            else if (st === 'sending') acc.sending += 1;
            else if (st === 'sent') acc.sent += 1;
            else if (st === 'failed') acc.failed += 1;
            else if (st === 'cancelled') acc.cancelled += 1;
            return acc;
          },
          { total: 0, queued: 0, sending: 0, sent: 0, failed: 0, cancelled: 0 }
        );
        const filtered = androidSmsHistory.filter((item: any) => {
          const st = String(item.status || '').toLowerCase();
          if (androidSmsHistoryStatus !== 'ALL' && st !== androidSmsHistoryStatus) return false;
          if (androidSmsHistoryCarrierFilter !== 'ALL') {
            const ds = String(item.deliveryStatus || 'pending').toLowerCase();
            if (ds !== androidSmsHistoryCarrierFilter) return false;
          }
          const q = androidSmsHistorySearch.trim().toLowerCase();
          if (!q) return true;
          return (
            String(item.recipientMasked || '').toLowerCase().includes(q) ||
            String(item.messagePreview || '').toLowerCase().includes(q) ||
            String(item.error || item.deliveryError || item.providerMessageId || '').toLowerCase().includes(q)
          );
        });
        const pages = Math.max(1, Math.ceil(filtered.length / androidSmsHistoryPageSize));
        const safePage = Math.min(androidSmsHistoryPage, pages);
        const visible = filtered.slice((safePage - 1) * androidSmsHistoryPageSize, safePage * androidSmsHistoryPageSize);

        const refreshHistory = async () => {
          setAndroidSmsHistoryLoading(true);
          setAndroidSmsHistoryError('');
          try {
            const result: any = await api.communicationProviders.getAndroidSmsHistory(200);
            if (!result?.success) throw new Error(result?.message || 'Could not load SMS history.');
            setAndroidSmsHistory(Array.isArray(result.items) ? result.items : []);
          } catch (error: any) {
            setAndroidSmsHistoryError(error?.message || 'SMS history could not be loaded.');
          } finally {
            setAndroidSmsHistoryLoading(false);
          }
        };

        const runSmsRetryOrResend = async (item: any, isResend: boolean) => {
          if (isResend && !window.confirm('This SMS was already sent. Resending may deliver a duplicate message. Continue?')) return;
          setAndroidSmsActionBusyId(item.id);
          setAndroidSmsHistoryError('');
          setAndroidSmsHistoryNotice('');
          try {
            const result: any = await api.communicationProviders.retryAndroidSms(item.id, isResend);
            if (!result?.success) throw new Error(result?.message || (isResend ? 'Resend failed.' : 'Retry failed.'));
            setAndroidSmsHistoryNotice(result.message || (isResend ? 'SMS queued for resend.' : 'SMS queued for retry.'));
            const refreshed: any = await api.communicationProviders.getAndroidSmsHistory(200);
            if (refreshed?.success) setAndroidSmsHistory(Array.isArray(refreshed.items) ? refreshed.items : []);
            setDetailAndroidSms(null);
          } catch (error: any) {
            setAndroidSmsHistoryError(error?.message || (isResend ? 'Resend failed.' : 'Retry failed.'));
          } finally {
            setAndroidSmsActionBusyId(null);
          }
        };

        const runSmsComplete = async (item: any) => {
          if (!window.confirm('Mark this SMS complete? It will not be sent again.')) return;
          setAndroidSmsActionBusyId(item.id);
          setAndroidSmsHistoryError('');
          setAndroidSmsHistoryNotice('');
          try {
            const result: any = await api.communicationProviders.completeAndroidSms(item.id);
            if (!result?.success) throw new Error(result?.message || 'Complete failed.');
            setAndroidSmsHistoryNotice(result.message || 'SMS marked complete.');
            const refreshed: any = await api.communicationProviders.getAndroidSmsHistory(200);
            if (refreshed?.success) setAndroidSmsHistory(Array.isArray(refreshed.items) ? refreshed.items : []);
            setDetailAndroidSms(null);
          } catch (error: any) {
            setAndroidSmsHistoryError(error?.message || 'Complete failed.');
          } finally {
            setAndroidSmsActionBusyId(null);
          }
        };

        return (
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Android SIM SMS Delivery History</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Auto-refreshes every 10s. Phone numbers and OTP digits are masked for privacy.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                  <span><strong className="text-white">{counts.total}</strong> total</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-amber-300">{counts.queued}</strong> queued</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-sky-300">{counts.sending}</strong> sending</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className="text-emerald-300">{counts.sent}</strong> sent</span>
                  <span aria-hidden="true">·</span>
                  <span><strong className={counts.failed > 0 ? 'text-rose-300' : 'text-slate-300'}>{counts.failed}</strong> failed</span>
                  {counts.cancelled > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span><strong className="text-slate-300">{counts.cancelled}</strong> cancelled</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={refreshHistory}
                disabled={androidSmsHistoryLoading}
                className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 self-start inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${androidSmsHistoryLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Now</span>
              </button>
            </div>

            {androidSmsHistoryNotice && (
              <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
                {androidSmsHistoryNotice}
              </p>
            )}
            {androidSmsHistoryError && (
              <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                {androidSmsHistoryError}
              </p>
            )}

            {/* Search & Filters */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="search"
                    value={androidSmsHistorySearch}
                    onChange={e => { setAndroidSmsHistorySearch(e.target.value); setAndroidSmsHistoryPage(1); }}
                    placeholder="Search recipient, message, or error…"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filter by carrier status"
                  value={androidSmsHistoryCarrierFilter}
                  onChange={e => { setAndroidSmsHistoryCarrierFilter(e.target.value); setAndroidSmsHistoryPage(1); }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="ALL">Carrier: All</option>
                  <option value="pending">Carrier: Pending</option>
                  <option value="delivered">Carrier: Delivered</option>
                  <option value="delivery_failed">Carrier: Delivery Failed</option>
                  <option value="submission_failed">Carrier: Submission Failed</option>
                  <option value="admin_completed">Carrier: Admin Completed</option>
                </select>
                <select
                  aria-label="Rows per page"
                  value={androidSmsHistoryPageSize}
                  onChange={e => { setAndroidSmsHistoryPageSize(Number(e.target.value)); setAndroidSmsHistoryPage(1); }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value={10}>10 / page</option>
                  <option value={20}>20 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-950 p-1 text-[11px]">
                {(['ALL', 'queued', 'sending', 'sent', 'failed', 'cancelled'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => { setAndroidSmsHistoryStatus(st); setAndroidSmsHistoryPage(1); }}
                    className={`px-2.5 py-1 rounded-md font-medium capitalize cursor-pointer whitespace-nowrap ${
                      androidSmsHistoryStatus === st
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {st === 'ALL' ? 'All' : st}
                  </button>
                ))}
              </div>
            </div>

            {androidSmsHistoryLoading ? (
              <p className="py-8 text-center text-xs text-slate-400">Loading SMS history…</p>
            ) : filtered.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 py-8 text-center space-y-2">
                <p className="text-xs text-slate-400">No SMS records match this filter.</p>
                {(androidSmsHistoryStatus !== 'ALL' || androidSmsHistoryCarrierFilter !== 'ALL' || androidSmsHistorySearch.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAndroidSmsHistoryStatus('ALL');
                      setAndroidSmsHistoryCarrierFilter('ALL');
                      setAndroidSmsHistorySearch('');
                      setAndroidSmsHistoryPage(1);
                    }}
                    className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2.5">Recipient</th>
                        <th className="p-2.5">Message Preview</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5">Carrier</th>
                        <th className="p-2.5 text-right">Try</th>
                        <th className="p-2.5">Updated</th>
                        <th className="p-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {visible.map((item: any) => {
                        const st = String(item.status || '').toLowerCase();
                        const carrierSt = String(item.deliveryStatus || 'pending').toLowerCase();
                        const busy = androidSmsActionBusyId === item.id;
                        return (
                          <tr key={item.id} className="hover:bg-slate-800/30 align-top">
                            <td className="p-2.5 font-mono text-[11px] text-slate-200 whitespace-nowrap">{item.recipientMasked}</td>
                            <td className="p-2.5 max-w-[240px]">
                              <div className="text-slate-200 line-clamp-2 break-words">{item.messagePreview || '—'}</div>
                              {item.error && <div className="mt-1 text-[11px] text-rose-300 line-clamp-1">{item.error}</div>}
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              <span className={`text-[11px] font-semibold uppercase ${
                                st === 'sent' ? 'text-emerald-300' : st === 'failed' ? 'text-rose-300' : 'text-amber-300'
                              }`}>
                                {st || 'unknown'}
                              </span>
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              <span className={`text-[11px] font-medium ${
                                carrierSt === 'delivered'
                                  ? 'text-emerald-300'
                                  : carrierSt === 'delivery_failed' || carrierSt === 'submission_failed'
                                    ? 'text-rose-300'
                                    : 'text-slate-400'
                              }`}>
                                {carrierSt.replaceAll('_', ' ').toUpperCase()}
                              </span>
                            </td>
                            <td className="p-2.5 text-right font-mono tabular-nums text-slate-300">{item.attempts ?? 0}</td>
                            <td className="p-2.5 text-slate-400 whitespace-nowrap tabular-nums text-[11px]">
                              {item.completedAt
                                ? new Date(item.completedAt).toLocaleString()
                                : item.createdAt
                                  ? new Date(item.createdAt).toLocaleString()
                                  : '—'}
                            </td>
                            <td className="p-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {st === 'failed' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void runSmsRetryOrResend(item, false)}
                                    className="rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold text-amber-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    {busy ? 'Working…' : 'Retry'}
                                  </button>
                                )}
                                {st === 'sent' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void runSmsRetryOrResend(item, true)}
                                    className="rounded-md border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    {busy ? 'Working…' : 'Resend'}
                                  </button>
                                )}
                                {(st === 'queued' || (st === 'sent' && carrierSt === 'pending')) && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void runSmsComplete(item)}
                                    className="rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    Complete
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDetailAndroidSms(item)}
                                  className="rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 cursor-pointer inline-flex items-center gap-1"
                                >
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
                  <span>{filtered.length} records · Page {safePage} / {pages}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setAndroidSmsHistoryPage(p => Math.max(1, p - 1))}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= pages}
                      onClick={() => setAndroidSmsHistoryPage(p => Math.min(pages, p + 1))}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}

            <p className="text-[11px] text-slate-500 border-t border-slate-800 pt-3">
              &quot;SENDING&quot; means handset submission is awaiting Android callback. &quot;SENT&quot; means Android accepted the SMS submission. &quot;CARRIER: DELIVERED&quot; appears only after the mobile network returns delivery receipts.
            </p>
          </section>
        );
      })()}

      {/* TAB 4: SECURE PROVIDER GATEWAYS & AES-256 CREDENTIALS */}
      {activeTab === 'providers' && (
        <form onSubmit={handleSaveProviders} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-3 gap-3">
            <div>
              <h3 className="text-base font-black flex items-center space-x-2 text-white">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span>MongoDB Encrypted Provider Configuration (AES-256-GCM)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure credentials for multiple providers at the same time. The provider dropdowns in Broadcast Compose, Auto Job Alerts, Subscription Reminders and Transactional Events independently choose the route for each workflow/channel. Global adapters are fallback defaults only. All API keys and secrets are encrypted server-side with AES-256-GCM.
              </p>
              <p className="text-[10px] text-amber-200">Availability: Manual WhatsApp is for Broadcast Compose only; QR Gateway and Twilio WhatsApp can be selected for automated workflows. Official Meta Cloud API is available after valid Meta credentials are saved and verified. SMTP transport is not implemented yet; use Resend or SendGrid for live Email API delivery.</p>
            </div>
            <button
              type="submit"
              disabled={isProviderSaving}
              className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs rounded-xl shadow-lg cursor-pointer flex items-center space-x-2 disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{isProviderSaving ? 'Encrypting & Saving...' : 'Save Provider Settings'}</span>
            </button>
          </div>

          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h4 className="text-xs font-black text-amber-200">SMS Operations & Safety Controls</h4><p className="text-[10px] text-slate-400 mt-1">Server-side global pause, UTC daily cap, per-minute throttling and opt-out registry.</p></div>
              <label className="flex items-center gap-2 text-[10px] text-white"><input type="checkbox" checked={smsPolicy.enabled} onChange={e => setSmsPolicy(p => ({ ...p, enabled: e.target.checked }))} className="accent-amber-500" /> SMS sending enabled</label>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="text-[10px] text-slate-400">Daily SMS cap (UTC)
                <input type="number" min={1} max={1000000} value={smsPolicy.dailyLimit} onChange={e => setSmsPolicy(p => ({ ...p, dailyLimit: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white" />
              </label>
              <label className="text-[10px] text-slate-400">Per-minute cap
                <input type="number" min={1} max={10000} value={smsPolicy.perMinuteLimit} onChange={e => setSmsPolicy(p => ({ ...p, perMinuteLimit: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white" />
              </label>
              <div className="flex items-end"><button type="button" onClick={handleSaveSmsPolicy} disabled={smsPolicySaving} className="w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-black text-slate-950 disabled:opacity-50">{smsPolicySaving ? 'Saving…' : 'Save SMS Limits'}</button></div>
            </div>
            {smsPolicyNotice && <p className="text-[10px] text-amber-200">{smsPolicyNotice}</p>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
              <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">Accepted today</div><div className="text-lg font-black text-white">{Number(smsReport?.todayAccepted || 0).toLocaleString()}</div></div>
              <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">Active opt-outs</div><div className="text-lg font-black text-white">{Number(smsReport?.activeOptOuts || 0).toLocaleString()}</div></div>
              <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">Android queued</div><div className="text-lg font-black text-white">{Number(smsReport?.androidQueue?.queued || 0).toLocaleString()}</div></div>
              <div className="rounded-lg bg-slate-950 p-2"><div className="text-slate-500">Android failed</div><div className="text-lg font-black text-white">{Number(smsReport?.androidQueue?.failed || 0).toLocaleString()}</div></div>
            </div>
            {Array.isArray(smsReport?.dailyUsage) && smsReport.dailyUsage.length > 0 && (
              <div className="rounded-lg bg-slate-950 p-2">
                <div className="mb-1 text-[10px] font-bold text-slate-300">Daily accepted SMS (last 14 days)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                  {smsReport.dailyUsage.slice(0, 14).map((day: any) => (
                    <div key={day.date} className="flex justify-between gap-2 rounded bg-slate-900 px-2 py-1 text-[9px]">
                      <span className="text-slate-400">{day.date}</span><strong className="text-white">{Number(day.accepted || 0).toLocaleString()}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <input type="tel" value={optOutPhone} onChange={e => setOptOutPhone(e.target.value)} placeholder="Phone e.g. +923001234567" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white" />
              <button type="button" onClick={() => handleSmsOptOutChange(true)} className="rounded-lg border border-rose-500/40 px-3 py-2 text-[10px] font-bold text-rose-200">Block SMS</button>
              <button type="button" onClick={() => handleSmsOptOutChange(false)} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-[10px] font-bold text-emerald-200">Clear opt-out</button>
            </div>
            {smsOptOuts.length > 0 && <div className="max-h-24 overflow-y-auto space-y-1 text-[10px] text-slate-400">{smsOptOuts.slice(0, 20).map((row, index) => <div key={index} className="flex justify-between rounded bg-slate-950 px-2 py-1"><span>{row.phoneMasked} · {row.source}</span><span>{row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : ''}</span></div>)}</div>}
            <div className="text-[9px] text-slate-500">STOP/UNSUBSCRIBE keywords are processed only from Twilio-signed inbound webhooks. Configure the exact callback URL and set PUBLIC_API_URL to your backend origin.</div>
          </div>

          <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 space-y-3">
            <div><h4 className="text-xs font-black text-sky-200">Test Provider Connection</h4><p className="mt-1 text-[10px] text-slate-400">Send one test to an address or phone number you control. Limit: one test per admin every 30 seconds.</p></div>
            <div className="grid gap-2 sm:grid-cols-[150px_1fr_auto]">
              <select value={testChannel} onChange={e => setTestChannel(e.target.value as 'email' | 'whatsapp' | 'sms')} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white">
                <option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option>
              </select>
              <input type={testChannel === 'email' ? 'email' : 'tel'} value={testRecipient} onChange={e => setTestRecipient(e.target.value)} placeholder={testChannel === 'email' ? 'your@email.com' : '+923001234567'} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white" />
              <button type="button" onClick={handleProviderTest} disabled={isProviderTesting || !testRecipient.trim()} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{isProviderTesting ? 'Testing...' : 'Send Test'}</button>
            </div>
            {providerTestMessage && <p role="status" className="text-[11px] text-emerald-300">{providerTestMessage}</p>}
            {providerTestError && <p role="alert" className="text-[11px] text-rose-300">{providerTestError}</p>}
            {testChannel === 'email' && emailProvider === 'smtp' && <p className="text-[10px] text-amber-300">SMTP transport is not implemented yet. Use Resend or SendGrid for an email test.</p>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="flex items-center justify-between"><h4 className="text-xs font-black text-white">Recent Paid Alert Delivery Logs</h4><span className="text-[9px] text-slate-500">MongoDB · 90-day retention</span></div>
            {deliveryLogs.length === 0 ? <p className="text-[10px] text-slate-500">No paid alert delivery attempts are recorded yet.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-[10px]">
              <thead className="text-slate-500"><tr><th className="p-2">Channel</th><th className="p-2">Provider</th><th className="p-2">Result</th><th className="p-2">Attempts</th><th className="p-2">Last attempt</th></tr></thead>
              <tbody>{deliveryLogs.slice(0, 20).map((log: any) => <tr key={log.eventId + log.channel} className="border-t border-slate-800 text-slate-300"><td className="p-2 uppercase">{log.channel}</td><td className="p-2">{log.provider}</td><td className={`p-2 font-bold ${log.status === 'SENT' ? 'text-emerald-300' : 'text-rose-300'}`}>{log.status}</td><td className="p-2">{log.attempts}</td><td className="p-2">{log.lastAttemptAt ? new Date(log.lastAttemptAt).toLocaleString() : '—'}</td></tr>)}</tbody>
            </table></div>}
          </div>

          {isLoadingProviders ? (
            <div className="py-8 text-center text-slate-400 space-y-2">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto text-emerald-400" />
              <p className="text-xs">Loading provider configuration from MongoDB...</p>
            </div>
          ) : (
            <>
              {providerSaveError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{providerSaveError}</span>
                </div>
              )}

              {providerSaveSuccess && (
                <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-emerald-200 font-bold text-xs flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Provider settings stored securely in MongoDB (Encrypted with AES-256-GCM).</span>
                </div>
              )}

              {/* EMAIL PROVIDER SECTION */}
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-slate-900 pb-2">
                  <span className="font-bold text-slate-200 uppercase text-[11px] tracking-wider flex items-center space-x-1.5">
                    <Mail className="w-4 h-4 text-amber-400" />
                    <span>Email Gateway Configuration</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    Provider: {emailProvider.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">Email Provider Adapter</label>
                    <select
                      value={emailProvider}
                      onChange={(e) => setEmailProvider(e.target.value as EmailProviderType)}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold"
                    >
                      <option value="smtp" disabled>Custom SMTP Server · Transport not implemented</option>
                      <option value="sendgrid">SendGrid Web API</option>
                      <option value="resend">Resend API</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">SMTP Sender Email Address</label>
                    <input
                      type="email"
                      value={smtpSenderEmail}
                      onChange={(e) => setSmtpSenderEmail(e.target.value)}
                      placeholder="Enter verified sender email address"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">SMTP Host</label>
                    <input
                      type="text"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.sendgrid.net"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">SMTP Port (1–65535)</label>
                    <input
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(Number(e.target.value))}
                      placeholder="587"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">SMTP Username</label>
                    <input
                      type="text"
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                      placeholder="apikey"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  {/* Secret Field: SMTP Password */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-300">SMTP Password</label>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        safeProviderConfig.smtpPasswordConfigured ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {safeProviderConfig.smtpPasswordConfigured ? 'Configured' : 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={smtpPasswordInput}
                      onChange={(e) => setSmtpPasswordInput(e.target.value)}
                      placeholder={safeProviderConfig.smtpPasswordConfigured ? '(Encrypted - Leave blank to keep existing)' : 'Enter new SMTP password'}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                    {safeProviderConfig.smtpPasswordConfigured && (
                      <label className="mt-1 flex items-center space-x-1.5 text-[11px] text-rose-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearSecrets.includes('smtpPassword')}
                          onChange={() => handleToggleClearSecret('smtpPassword')}
                          className="rounded border-slate-800"
                        />
                        <span>Clear saved password on save</span>
                      </label>
                    )}
                  </div>

                  {/* Secret Field: SendGrid API Key */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-300">SendGrid API Key</label>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        safeProviderConfig.sendgridApiKeyConfigured ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {safeProviderConfig.sendgridApiKeyConfigured ? 'Configured' : 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={sendgridApiKeyInput}
                      onChange={(e) => setSendgridApiKeyInput(e.target.value)}
                      placeholder={safeProviderConfig.sendgridApiKeyConfigured ? '(Encrypted - Leave blank to keep existing)' : 'SG....'}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                    {safeProviderConfig.sendgridApiKeyConfigured && (
                      <label className="mt-1 flex items-center space-x-1.5 text-[11px] text-rose-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearSecrets.includes('sendgridApiKey')}
                          onChange={() => handleToggleClearSecret('sendgridApiKey')}
                          className="rounded border-slate-800"
                        />
                        <span>Clear saved API key on save</span>
                      </label>
                    )}
                  </div>

                  {/* Secret Field: Resend API Key */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-300">Resend API Key</label>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        safeProviderConfig.resendApiKeyConfigured ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {safeProviderConfig.resendApiKeyConfigured ? 'Configured' : 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={resendApiKeyInput}
                      onChange={(e) => setResendApiKeyInput(e.target.value)}
                      placeholder={safeProviderConfig.resendApiKeyConfigured ? '(Encrypted - Leave blank to keep existing)' : 're_...'}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                    {safeProviderConfig.resendApiKeyConfigured && (
                      <label className="mt-1 flex items-center space-x-1.5 text-[11px] text-rose-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearSecrets.includes('resendApiKey')}
                          onChange={() => handleToggleClearSecret('resendApiKey')}
                          className="rounded border-slate-800"
                        />
                        <span>Clear saved API key on save</span>
                      </label>
                    )}
                  </div>
                </div>
              </div>

              {/* WHATSAPP PROVIDER SECTION */}
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-slate-900 pb-2">
                  <span className="font-bold text-slate-200 uppercase text-[11px] tracking-wider flex items-center space-x-1.5">
                    <MessageCircle className="w-4 h-4 text-emerald-400" />
                    <span>WhatsApp Gateway Configuration</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    Provider: {whatsappProvider.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">WhatsApp Provider Adapter</label>
                    <select
                      value={whatsappProvider}
                      onChange={(e) => setWhatsappProvider(e.target.value as WhatsAppProviderType)}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold"
                    >
                      <option value="meta-cloud">Official Meta Cloud API</option>
                      <option value="twilio">Twilio Programmable Messaging</option>
                      <option value="qr-gateway">QR-Based WhatsApp Gateway (Unofficial)</option>
                      <option value="android-assisted" disabled>Manual WhatsApp · Use Compose</option>
                    </select>
                  </div>

                  {whatsappProvider === 'meta-cloud' && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                      Official Meta WhatsApp Cloud API sends through Meta Graph API. Add a permanent access token and Phone Number ID, select this provider, then send a test message. Your Meta WhatsApp Business setup and approved templates may be required for business-initiated messages.
                    </div>
                  )}
                  {whatsappProvider === 'android-assisted' && (
                    <div className="sm:col-span-2 rounded-xl border border-sky-700/50 bg-sky-950/20 p-4 space-y-2">
                      <div className="font-bold text-sky-200">Android Assisted Mode</div>
                      <p className="text-xs leading-relaxed text-slate-300">Broadcast dispatch sirf individual WhatsApp compose links queue karega. Android phone par har recipient ka WhatsApp chat open karein, message review karein aur Send khud manually press karein. Server background mein message send nahi karta. Link open hona delivery ya Send confirmation ka proof nahi hai.</p>
                      <p className="text-[11px] text-sky-200/90">Best use: admin is page ko Android phone par open kare. Recipient consent aur opt-out requests ka khayal rakhein.</p>
                    </div>
                  )}

                  {whatsappProvider === 'qr-gateway' && (
                    <div className="sm:col-span-2 rounded-xl border border-amber-700/50 bg-amber-950/20 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-amber-200">QR-Based WhatsApp Session</div>
                          <div className="text-[11px] text-slate-400">Status: {String(qrGatewayStatus.status || 'disconnected').replace('_', ' ').toUpperCase()}{qrGatewayStatus.connectedNumber ? ' · +' + qrGatewayStatus.connectedNumber : ''}</div>
                        </div>
                        <div className="flex gap-2">
                          <button type="button" disabled={qrGatewayBusy} onClick={() => runQrGatewayAction('start')} className="px-3 py-2 rounded-lg bg-emerald-700 text-white font-bold disabled:opacity-50">{qrGatewayBusy ? 'Please wait…' : 'Start / Get QR'}</button>
                          <button type="button" disabled={qrGatewayBusy} onClick={() => runQrGatewayAction('disconnect')} className="px-3 py-2 rounded-lg bg-slate-800 text-white font-bold disabled:opacity-50">Disconnect</button>
                        </div>
                      </div>
                      {qrGatewayStatus.qrDataUrl && <img src={qrGatewayStatus.qrDataUrl} alt="WhatsApp QR pairing code" className="w-56 h-56 bg-white p-2 rounded-xl mx-auto" />}
                      {qrGatewayNotice && <p className="text-xs text-slate-200">{qrGatewayNotice}</p>}
                      {qrGatewayStatus.lastError && <p className="text-xs text-rose-300">{qrGatewayStatus.lastError}</p>}
                      <p className="text-[11px] leading-relaxed text-amber-200/90">Risk notice: QR mode uses an unofficial WhatsApp Web connection, not the official WhatsApp Business API. WhatsApp may restrict or block the linked account. Use a dedicated account; never pair a personal or critical business account. Keep broadcasts consent-based and respect opt-outs. QR mode requires the backend process to remain running. Session encryption needs an existing JWT_SECRET, AUTH_SECRET, or ENCRYPTION_KEY of at least 32 characters.</p>
                      <button type="button" disabled={qrGatewayBusy} onClick={() => { if (window.confirm('This will log out the linked WhatsApp account and permanently clear its saved pairing session. Continue?')) void runQrGatewayAction('disconnect', true); }} className="text-xs text-rose-300 underline disabled:opacity-40">Clear saved pairing session</button>
                    </div>
                  )}
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">WhatsApp Phone Number ID</label>
                    <input
                      type="text"
                      value={whatsappPhoneNumberId}
                      onChange={(e) => setWhatsappPhoneNumberId(e.target.value)}
                      placeholder="e.g. 10928374619"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">WhatsApp Business Account ID (WABA)</label>
                    <input
                      type="text"
                      value={whatsappBusinessAccountId}
                      onChange={(e) => setWhatsappBusinessAccountId(e.target.value)}
                      placeholder="e.g. 99283746102"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  {/* Secret Field: WhatsApp Cloud API Access Token */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-300">Meta Cloud API Access Token</label>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        safeProviderConfig.whatsappCloudApiTokenConfigured ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {safeProviderConfig.whatsappCloudApiTokenConfigured ? 'Configured' : 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={whatsappCloudApiTokenInput}
                      onChange={(e) => setWhatsappCloudApiTokenInput(e.target.value)}
                      placeholder={safeProviderConfig.whatsappCloudApiTokenConfigured ? '(Encrypted - Leave blank to keep existing)' : 'EAAQ...'}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                    {safeProviderConfig.whatsappCloudApiTokenConfigured && (
                      <label className="mt-1 flex items-center space-x-1.5 text-[11px] text-rose-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearSecrets.includes('whatsappCloudApiToken')}
                          onChange={() => handleToggleClearSecret('whatsappCloudApiToken')}
                          className="rounded border-slate-800"
                        />
                        <span>Clear saved Cloud API token on save</span>
                      </label>
                    )}
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">Twilio Account SID</label>
                    <input
                      type="text"
                      value={twilioAccountSid}
                      onChange={(e) => setTwilioAccountSid(e.target.value)}
                      placeholder="AC..."
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>

                  {/* Secret Field: Twilio Auth Token */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-300">Twilio Auth Token</label>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        safeProviderConfig.twilioAuthTokenConfigured ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {safeProviderConfig.twilioAuthTokenConfigured ? 'Configured' : 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="password"
                      value={twilioAuthTokenInput}
                      onChange={(e) => setTwilioAuthTokenInput(e.target.value)}
                      placeholder={safeProviderConfig.twilioAuthTokenConfigured ? '(Encrypted - Leave blank to keep existing)' : 'Twilio auth token'}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                    {safeProviderConfig.twilioAuthTokenConfigured && (
                      <label className="mt-1 flex items-center space-x-1.5 text-[11px] text-rose-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearSecrets.includes('twilioAuthToken')}
                          onChange={() => handleToggleClearSecret('twilioAuthToken')}
                          className="rounded border-slate-800"
                        />
                        <span>Clear saved Twilio token on save</span>
                      </label>
                    )}
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">Twilio Sender Phone Number</label>
                    <input
                      type="text"
                      value={twilioPhoneNumber}
                      onChange={(e) => setTwilioPhoneNumber(e.target.value)}
                      placeholder="+18005559821"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-900 pb-2"><span className="font-bold text-slate-200 uppercase text-[11px] tracking-wider flex items-center space-x-1.5"><Smartphone className="w-4 h-4 text-indigo-400" /><span>SMS Gateway Configuration</span></span><span className="text-[10px] text-slate-500 font-mono">Provider: {smsProvider.toUpperCase()}</span></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block font-bold text-slate-300">SMS Provider Adapter<select value={smsProvider} onChange={(e) => setSmsProvider(e.target.value as 'disabled' | 'twilio')} className="mt-1 w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold"><option value="disabled">Disabled</option><option value="twilio">Twilio SMS</option></select></label>
              <label className="block font-bold text-slate-300">SMS Sender Number<input type="text" value={smsFromNumber} onChange={(e) => setSmsFromNumber(e.target.value)} placeholder="+92... (Twilio verified sender)" className="mt-1 w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono" /></label>
            </div>
            <p className="text-[10px] text-slate-500">Android SIM Gateway aur Twilio SMS API dono configure kiye ja sakte hain. Yeh dropdown sirf global default route select karta hai; Broadcast, Auto Job Alerts aur Transactional settings mein har workflow ke liye alag provider choose kiya ja sakta hai. SMS pause, consent, STOP aur rate-limit controls barqarar hain.</p>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isProviderSaving}
              className="px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs rounded-xl shadow-lg cursor-pointer flex items-center space-x-2 disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>{isProviderSaving ? 'Encrypting & Saving...' : 'Save Provider Settings'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Campaign Details Modal */}
      {detailCampaign && (() => {
        const { matchedJobs, matchedAds, unresolvedIds } = extractCampaignReferences(detailCampaign);
        const filterEntries = parseCategoryFilterEntries(detailCampaign.categoryFilter);
        const providerEntries = detailCampaign.providers
          ? Object.entries(detailCampaign.providers).filter(([, v]) => Boolean(v))
          : [];
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
            onClick={() => setDetailCampaign(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Campaign Details"
          >
            <div
              className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-bold text-white break-words">{detailCampaign.title}</h4>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                    <span className="text-indigo-300 font-medium">{detailCampaign.channel}</span>
                    <span aria-hidden="true">·</span>
                    <span className={
                      detailCampaign.status === 'Sent'
                        ? 'text-emerald-300 font-semibold'
                        : detailCampaign.status === 'Failed'
                          ? 'text-rose-300 font-semibold'
                          : detailCampaign.status === 'Draft'
                            ? 'text-amber-300 font-semibold'
                            : 'text-slate-300 font-semibold'
                    }>{detailCampaign.status}</span>
                    {detailCampaign.sentAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Sent: {detailCampaign.sentAt}</span>
                      </>
                    )}
                    {detailCampaign.scheduledAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Scheduled: {detailCampaign.scheduledAt}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailCampaign(null)}
                  className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                  aria-label="Close campaign details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs text-slate-300 tabular-nums">
                <span>Audience: <strong className="text-white">{detailCampaign.targetAudience}</strong></span>
                <span>Estimated: <strong className="text-white">{detailCampaign.recipientsCount ?? 0}</strong></span>
                {detailCampaign.sentCount !== undefined && (
                  <span>Sent: <strong className="text-emerald-300">{detailCampaign.sentCount}</strong></span>
                )}
                {detailCampaign.failedCount !== undefined && (
                  <span>Failed: <strong className={Number(detailCampaign.failedCount) > 0 ? 'text-rose-300' : 'text-slate-300'}>{detailCampaign.failedCount}</strong></span>
                )}
                <span className="font-mono text-[11px] text-slate-500">ID: {detailCampaign.id}</span>
              </div>

              {((detailCampaign.selectedChannels && detailCampaign.selectedChannels.length > 0) || providerEntries.length > 0 || filterEntries.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {(detailCampaign.selectedChannels?.length || providerEntries.length > 0) && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Channels &amp; Gateways</div>
                      {detailCampaign.selectedChannels && detailCampaign.selectedChannels.length > 0 && (
                        <div className="text-slate-200">Selected: {detailCampaign.selectedChannels.join(', ')}</div>
                      )}
                      {providerEntries.map(([ch, prov]) => (
                        <div key={ch} className="text-slate-400">{ch}: <span className="text-slate-200 font-mono text-[11px]">{String(prov)}</span></div>
                      ))}
                    </div>
                  )}
                  {filterEntries.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Audience Filters</div>
                      {filterEntries.map((entry) => (
                        <div key={entry.key} className="text-slate-400 break-words">
                          {entry.key}: <span className="text-slate-200">{entry.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-2.5">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                  Jobs / Ads Included in This Campaign
                </div>
                {matchedJobs.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] text-amber-300 font-semibold">Jobs ({matchedJobs.length})</div>
                    <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-900/60">
                      {matchedJobs.map((job) => {
                        const loc = [job.city, job.region, job.country].filter(Boolean).join(', ');
                        const jobHref = getPublicJobUrl(job);
                        return (
                          <div key={job.id} className="p-2.5 flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-semibold text-white break-words">{job.title || job.id}</div>
                              <div className="text-[11px] text-slate-400">
                                {[job.company || (job as any).companyName, loc, job.deadlineDate || job.expiryDate ? `Deadline: ${job.deadlineDate || job.expiryDate}` : ''].filter(Boolean).join(' · ') || `ID: ${job.id}`}
                              </div>
                            </div>
                            <a
                              href={jobHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:underline whitespace-nowrap"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {matchedAds.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] text-emerald-300 font-semibold">Ads / Announcements ({matchedAds.length})</div>
                    <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-900/60">
                      {matchedAds.map((ad) => (
                        <div key={ad.id} className="p-2.5 flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-white break-words">{ad.headline || ad.title || ad.id}</div>
                            {ad.bodyText && <div className="text-[11px] text-slate-400 line-clamp-2">{ad.bodyText}</div>}
                          </div>
                          {ad.ctaUrl && (
                            <a
                              href={ad.ctaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:underline whitespace-nowrap"
                            >
                              <span>{ad.ctaText || 'Link'}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {unresolvedIds.length > 0 && (
                  <div className="text-[11px] text-slate-400">
                    Linked reference IDs (not in current list):{' '}
                    <span className="font-mono text-slate-200 break-all">{unresolvedIds.join(', ')}</span>
                  </div>
                )}

                {!matchedJobs.length && !matchedAds.length && !unresolvedIds.length && (
                  <div className="text-[11px] text-slate-500">
                    No linked job or ad IDs recorded. See the exact message content below for what was sent.
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {detailCampaign.subject && (
                  <div className="text-xs">
                    <span className="text-slate-400">Subject: </span>
                    <span className="font-semibold text-white">{detailCampaign.subject}</span>
                  </div>
                )}
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Full Message Content</div>
                  <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 font-sans leading-relaxed">
                    {detailCampaign.messageBody || '—'}
                  </pre>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                {(['Email', 'WhatsApp', 'SMS', 'Multi-Channel'].includes(detailCampaign.channel)) && Number(detailCampaign.failedCount || 0) > 0 && (
                  <button
                    type="button"
                    disabled={dispatchBusyId === detailCampaign.id}
                    onClick={() => {
                      void runLiveDispatch(detailCampaign.id, { retryFailedOnly: true });
                      setDetailCampaign(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Retry Failed
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const campId = detailCampaign.id;
                    setDetailCampaign(null);
                    setRecipientCampaignId(campId);
                    setRecipientPage(1);
                    setActiveTab('recipients');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  Open Sent / Failed Report
                </button>
                <button
                  type="button"
                  onClick={() => setDetailCampaign(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Recipient Delivery Details Modal */}
      {detailRecipient && (() => {
        const { recipient: row, campaign: camp } = detailRecipient;
        const { matchedJobs, matchedAds, unresolvedIds } = extractCampaignReferences(camp);
        const personalizedSubject = personalizePreviewText(camp.subject || camp.title || '', row.recipientName);
        const personalizedBody = personalizePreviewText(camp.messageBody || '', row.recipientName);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
            onClick={() => setDetailRecipient(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Recipient Delivery Details"
          >
            <div
              className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-bold text-white break-words">
                    {row.recipientName || row.subscriberId || 'Recipient Details'}
                  </h4>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                    <span className="text-indigo-300 font-medium">{row.channel}</span>
                    <span aria-hidden="true">·</span>
                    <span className={
                      row.status === 'Sent' || row.status === 'Delivered'
                        ? 'text-emerald-300 font-semibold'
                        : row.status === 'Failed'
                          ? 'text-rose-300 font-semibold'
                          : 'text-amber-300 font-semibold'
                    }>{row.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>Attempts: {row.attempts ?? 0}</span>
                    {row.updatedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(row.updatedAt).toLocaleString()}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailRecipient(null)}
                  className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                  aria-label="Close recipient details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300">
                  <span>Contact: <strong className="font-mono text-white text-[11px]">{row.contactMask || '—'}</strong></span>
                  <span>Campaign: <strong className="text-white">{camp.title}</strong></span>
                </div>
                {row.failureReason && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-200 text-xs break-words">
                    <strong className="text-rose-300">Failure Reason: </strong>
                    {row.failureReason}
                  </div>
                )}
                {row.providerMessageId && !(row.providerMessageId.startsWith('https://wa.me/') || row.providerMessageId.startsWith('whatsapp://send?')) && (
                  <div className="text-[11px] text-emerald-300 font-mono break-all">
                    Provider Message ID: {row.providerMessageId}
                  </div>
                )}
                {row.providerMessageId && (row.providerMessageId.startsWith('https://wa.me/') || row.providerMessageId.startsWith('whatsapp://send?')) && (
                  <a
                    href={row.providerMessageId}
                    target="_self"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 underline"
                  >
                    Open WhatsApp link · review &amp; tap Send
                  </a>
                )}
              </div>

              {(matchedJobs.length > 0 || matchedAds.length > 0 || unresolvedIds.length > 0) && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    Items Included ({matchedJobs.length} Jobs · {matchedAds.length} Ads{unresolvedIds.length ? ` · ${unresolvedIds.length} Ref` : ''})
                  </div>
                  {matchedJobs.map((job) => (
                    <div key={job.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-200 truncate">{job.title || job.id}</span>
                      <a
                        href={getPublicJobUrl(job)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline"
                      >
                        <span>Open Job</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                  {matchedAds.map((ad) => (
                    <div key={ad.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-200 truncate">{ad.headline || ad.title || ad.id}</span>
                      {ad.ctaUrl && (
                        <a
                          href={ad.ctaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline"
                        >
                          <span>{ad.ctaText || 'Open Ad'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                  {unresolvedIds.length > 0 && (
                    <div className="text-[11px] text-slate-400">
                      Other ref IDs: <span className="font-mono text-slate-200 break-all">{unresolvedIds.join(', ')}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                {personalizedSubject && (
                  <div className="text-xs">
                    <span className="text-slate-400">Subject: </span>
                    <span className="font-semibold text-white">{personalizedSubject}</span>
                  </div>
                )}
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    Message Preview (Personalized for Recipient)
                  </div>
                  <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 font-sans leading-relaxed">
                    {personalizedBody || '—'}
                  </pre>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setDetailRecipient(null);
                    setDetailCampaign(camp);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  Full Campaign Details
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRecipient(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Android SMS Details Modal */}
      {detailAndroidSms && (() => {
        const item = detailAndroidSms;
        const st = String(item.status || '').toLowerCase();
        const carrierSt = String(item.deliveryStatus || 'pending').toLowerCase();
        const busy = androidSmsActionBusyId === item.id;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
            onClick={() => setDetailAndroidSms(null)}
            role="dialog"
            aria-modal="true"
            aria-label="SMS Delivery Details"
          >
            <div
              className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-bold text-white">SMS Delivery Details</h4>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                    <span className="font-mono text-slate-200">{item.recipientMasked}</span>
                    <span aria-hidden="true">·</span>
                    <span className={st === 'sent' ? 'text-emerald-300 font-semibold uppercase' : st === 'failed' ? 'text-rose-300 font-semibold uppercase' : 'text-amber-300 font-semibold uppercase'}>
                      {st || 'unknown'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Carrier: {carrierSt.replaceAll('_', ' ').toUpperCase()}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailAndroidSms(null)}
                  className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                  aria-label="Close SMS details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs tabular-nums">
                <div><span className="text-slate-500 block text-[11px]">Attempts</span><strong className="text-white">{item.attempts ?? 0}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Created</span><strong className="text-slate-200 text-[11px]">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Completed</span><strong className="text-slate-200 text-[11px]">{item.completedAt ? new Date(item.completedAt).toLocaleString() : '—'}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Last Retry / Resend</span><strong className="text-slate-200 text-[11px]">{item.lastRetryAt ? new Date(item.lastRetryAt).toLocaleString() : '—'}</strong></div>
              </div>

              {(item.error || item.deliveryError || item.providerMessageId || item.adminRetryReason || item.adminCompletedReason) && (
                <div className="space-y-2 text-xs">
                  {item.error && (
                    <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-200 break-words">
                      <strong className="text-rose-300">Error: </strong>{item.error}
                    </div>
                  )}
                  {item.deliveryError && (
                    <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-200 break-words">
                      <strong className="text-rose-300">Carrier Error: </strong>{item.deliveryError}
                    </div>
                  )}
                  {item.providerMessageId && (
                    <div className="text-[11px] font-mono text-emerald-300 break-all">
                      Provider Reference: {item.providerMessageId}
                    </div>
                  )}
                  {item.adminRetryReason && (
                    <div className="text-[11px] text-amber-200">Admin Retry Note: {item.adminRetryReason}</div>
                  )}
                  {item.adminCompletedReason && (
                    <div className="text-[11px] text-slate-300">Completion Note: {item.adminCompletedReason}</div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Message Preview (Masked)</div>
                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 font-sans">
                  {item.messagePreview || '—'}
                </pre>
              </div>

              {Array.isArray(item.timeline) && item.timeline.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Stage Timeline ({item.timeline.length})</div>
                  <ol className="max-h-44 overflow-y-auto divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 text-[11px]">
                    {item.timeline.map((event: any, idx: number) => (
                      <li key={idx} className="flex items-center justify-between gap-2 px-3 py-2 text-slate-300">
                        <span>{String(event.stage || '').replaceAll(/([A-Z])/g, ' $1').trim()}</span>
                        <span className="text-slate-500 tabular-nums shrink-0">{event.at ? new Date(event.at).toLocaleString() : '—'}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                {st === 'failed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setAndroidSmsActionBusyId(item.id);
                      setAndroidSmsHistoryError('');
                      setAndroidSmsHistoryNotice('');
                      try {
                        const result: any = await api.communicationProviders.retryAndroidSms(item.id, false);
                        if (!result?.success) throw new Error(result?.message || 'Retry failed.');
                        setAndroidSmsHistoryNotice(result.message || 'SMS queued for retry.');
                        const refreshed: any = await api.communicationProviders.getAndroidSmsHistory(200);
                        if (refreshed?.success) setAndroidSmsHistory(Array.isArray(refreshed.items) ? refreshed.items : []);
                        setDetailAndroidSms(null);
                      } catch (err: any) {
                        setAndroidSmsHistoryError(err?.message || 'Retry failed.');
                      } finally {
                        setAndroidSmsActionBusyId(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {busy ? 'Working…' : 'Retry SMS'}
                  </button>
                )}
                {st === 'sent' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm('This SMS was already sent. Resending may deliver a duplicate message. Continue?')) return;
                      setAndroidSmsActionBusyId(item.id);
                      setAndroidSmsHistoryError('');
                      setAndroidSmsHistoryNotice('');
                      try {
                        const result: any = await api.communicationProviders.retryAndroidSms(item.id, true);
                        if (!result?.success) throw new Error(result?.message || 'Resend failed.');
                        setAndroidSmsHistoryNotice(result.message || 'SMS queued for resend.');
                        const refreshed: any = await api.communicationProviders.getAndroidSmsHistory(200);
                        if (refreshed?.success) setAndroidSmsHistory(Array.isArray(refreshed.items) ? refreshed.items : []);
                        setDetailAndroidSms(null);
                      } catch (err: any) {
                        setAndroidSmsHistoryError(err?.message || 'Resend failed.');
                      } finally {
                        setAndroidSmsActionBusyId(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {busy ? 'Working…' : 'Resend SMS'}
                  </button>
                )}
                {(st === 'queued' || (st === 'sent' && carrierSt === 'pending')) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm('Mark this SMS complete? It will not be sent again.')) return;
                      setAndroidSmsActionBusyId(item.id);
                      setAndroidSmsHistoryError('');
                      setAndroidSmsHistoryNotice('');
                      try {
                        const result: any = await api.communicationProviders.completeAndroidSms(item.id);
                        if (!result?.success) throw new Error(result?.message || 'Complete failed.');
                        setAndroidSmsHistoryNotice(result.message || 'SMS marked complete.');
                        const refreshed: any = await api.communicationProviders.getAndroidSmsHistory(200);
                        if (refreshed?.success) setAndroidSmsHistory(Array.isArray(refreshed.items) ? refreshed.items : []);
                        setDetailAndroidSms(null);
                      } catch (err: any) {
                        setAndroidSmsHistoryError(err?.message || 'Complete failed.');
                      } finally {
                        setAndroidSmsActionBusyId(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Complete
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailAndroidSms(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
};
