import React, { useState, useMemo } from 'react';
import {
  Send,
  Bell,
  Sparkles,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  AlertCircle,
  ExternalLink,
  Trash2,
  ChevronDown,
  ChevronUp,
  Search,
  RotateCcw,
} from 'lucide-react';
import { UserAccount, Subscriber, AdminFeatureFlags } from '../../types/job';

export interface BulkNotificationBroadcast {
  id: string;
  timestamp: string;
  title: string;
  category: string;
  priority: 'normal' | 'high' | 'urgent';
  channel: 'In-App' | 'Email' | 'WhatsApp' | 'SMS' | 'Multi-Channel';
  targetAudience: string;
  messageBody: string;
  ctaText?: string;
  ctaUrl?: string;
  recipientsCount: number;
  openRatePercent: number;
  clickRatePercent: number;
  status: 'Delivered' | 'Scheduled' | 'Failed' | 'Draft';
}

export const NOTIFICATION_DRAFTS_STORAGE_KEY = 'hybrid_admin_broadcast_history';

const VALID_DRAFT_CHANNELS = new Set<BulkNotificationBroadcast['channel']>([
  'In-App',
  'Email',
  'WhatsApp',
  'SMS',
  'Multi-Channel',
]);
const VALID_DRAFT_STATUSES = new Set<BulkNotificationBroadcast['status']>([
  'Delivered',
  'Scheduled',
  'Failed',
  'Draft',
]);
const VALID_DRAFT_PRIORITIES = new Set<BulkNotificationBroadcast['priority']>([
  'normal',
  'high',
  'urgent',
]);

export interface NotificationDraftStorageInspection {
  drafts: BulkNotificationBroadcast[];
  hasCorruptJson: boolean;
  invalidItemsCount: number;
  warningMessage: string | null;
}

function validateAndNormalizeNotificationDraft(rawItem: unknown): BulkNotificationBroadcast | null {
  if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
    return null;
  }
  const item = rawItem as Record<string, unknown>;

  const requiredStrings = [
    'id',
    'title',
    'category',
    'targetAudience',
    'messageBody',
    'timestamp',
  ] as const;
  for (const field of requiredStrings) {
    if (typeof item[field] !== 'string' || item[field].trim().length === 0) {
      return null;
    }
  }

  if (
    typeof item.recipientsCount !== 'number' ||
    !Number.isFinite(item.recipientsCount) ||
    item.recipientsCount < 0
  ) {
    return null;
  }

  if (
    typeof item.channel !== 'string' ||
    !VALID_DRAFT_CHANNELS.has(item.channel as BulkNotificationBroadcast['channel'])
  ) {
    return null;
  }

  if (
    typeof item.status !== 'string' ||
    !VALID_DRAFT_STATUSES.has(item.status as BulkNotificationBroadcast['status'])
  ) {
    return null;
  }

  const normalizedPriority: BulkNotificationBroadcast['priority'] =
    typeof item.priority === 'string' &&
    VALID_DRAFT_PRIORITIES.has(item.priority as BulkNotificationBroadcast['priority'])
      ? (item.priority as BulkNotificationBroadcast['priority'])
      : 'normal';

  const normalizedOpenRate =
    typeof item.openRatePercent === 'number' &&
    Number.isFinite(item.openRatePercent) &&
    item.openRatePercent >= 0
      ? item.openRatePercent
      : 0;

  const normalizedClickRate =
    typeof item.clickRatePercent === 'number' &&
    Number.isFinite(item.clickRatePercent) &&
    item.clickRatePercent >= 0
      ? item.clickRatePercent
      : 0;

  return {
    id: (item.id as string).trim(),
    timestamp: (item.timestamp as string).trim(),
    title: (item.title as string).trim(),
    category: (item.category as string).trim(),
    priority: normalizedPriority,
    channel: item.channel as BulkNotificationBroadcast['channel'],
    targetAudience: (item.targetAudience as string).trim(),
    messageBody: (item.messageBody as string).trim(),
    ctaText:
      typeof item.ctaText === 'string' && item.ctaText.trim().length > 0
        ? item.ctaText.trim()
        : undefined,
    ctaUrl:
      typeof item.ctaUrl === 'string' && item.ctaUrl.trim().length > 0
        ? item.ctaUrl.trim()
        : undefined,
    recipientsCount: item.recipientsCount,
    openRatePercent: normalizedOpenRate,
    clickRatePercent: normalizedClickRate,
    status: item.status as BulkNotificationBroadcast['status'],
  };
}

export function inspectStoredNotificationDrafts(
  raw: string | null,
): NotificationDraftStorageInspection {
  if (!raw || !raw.trim()) {
    return {
      drafts: [],
      hasCorruptJson: false,
      invalidItemsCount: 0,
      warningMessage: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      drafts: [],
      hasCorruptJson: true,
      invalidItemsCount: 0,
      warningMessage:
        'Stored local drafts JSON is corrupted and could not be parsed. Existing localStorage data was preserved without overwriting.',
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      drafts: [],
      hasCorruptJson: true,
      invalidItemsCount: 0,
      warningMessage:
        'Stored local drafts data has an invalid format (expected array). Existing localStorage data was preserved without overwriting.',
    };
  }

  const drafts: BulkNotificationBroadcast[] = [];
  let invalidItemsCount = 0;

  for (const entry of parsed) {
    const valid = validateAndNormalizeNotificationDraft(entry);
    if (valid) {
      drafts.push(valid);
    } else {
      invalidItemsCount++;
    }
  }

  const warningMessage =
    invalidItemsCount > 0
      ? `${invalidItemsCount} malformed local draft entry(ies) in browser storage failed schema validation and were ignored. Original localStorage data was preserved.`
      : null;

  return {
    drafts,
    hasCorruptJson: false,
    invalidItemsCount,
    warningMessage,
  };
}

export function parseStoredNotificationDrafts(raw: string | null): BulkNotificationBroadcast[] {
  return inspectStoredNotificationDrafts(raw).drafts;
}

export function saveNotificationDraftToStorage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  currentDrafts: BulkNotificationBroadcast[],
  newDraft: BulkNotificationBroadcast,
): { ok: boolean; drafts: BulkNotificationBroadcast[]; error?: string } {
  if (!storage || typeof storage.setItem !== 'function') {
    return {
      ok: false,
      drafts: currentDrafts,
      error: 'Browser localStorage is unavailable — local draft could not be saved.',
    };
  }

  const nextDrafts = [newDraft, ...currentDrafts];
  try {
    storage.setItem(NOTIFICATION_DRAFTS_STORAGE_KEY, JSON.stringify(nextDrafts));
    return {
      ok: true,
      drafts: nextDrafts,
    };
  } catch (err: any) {
    return {
      ok: false,
      drafts: currentDrafts,
      error: err?.message
        ? `Failed to save local draft to browser storage: ${err.message}`
        : 'Failed to save local draft to browser storage (quota exceeded or access blocked).',
    };
  }
}

export function deleteNotificationDraftFromStorage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  currentDrafts: BulkNotificationBroadcast[],
  draftId: string,
): { ok: boolean; drafts: BulkNotificationBroadcast[]; error?: string } {
  if (!storage || typeof storage.setItem !== 'function') {
    return {
      ok: false,
      drafts: currentDrafts,
      error: 'Browser localStorage is unavailable — local draft could not be deleted.',
    };
  }

  const nextDrafts = currentDrafts.filter((item) => item.id !== draftId);
  try {
    storage.setItem(NOTIFICATION_DRAFTS_STORAGE_KEY, JSON.stringify(nextDrafts));
    return {
      ok: true,
      drafts: nextDrafts,
    };
  } catch (err: any) {
    return {
      ok: false,
      drafts: currentDrafts,
      error: err?.message
        ? `Failed to update local drafts in browser storage: ${err.message}`
        : 'Failed to delete local draft from browser storage (quota or access blocked).',
    };
  }
}

const TEMPLATE_PRESETS = [
  {
    id: 'tpl-remote-jobs',
    name: 'New High-Paying Remote Tech Jobs',
    category: 'Career Alert',
    priority: 'high' as const,
    channel: 'Multi-Channel' as const,
    target: 'pro_subscribers',
    title: '25+ High-Paying Remote Tech Roles Ingested (USD/EUR)',
    body: 'Fresh high-intent developer and product roles in US & European startups are now live on the board. Direct application links verified.',
    ctaText: 'Apply to Jobs',
    ctaUrl: '#jobs',
  },
  {
    id: 'tpl-govt-digest',
    name: 'Weekly FPSC / PPSC Gazette Digest',
    category: 'Government Notice',
    priority: 'normal' as const,
    channel: 'In-App' as const,
    target: 'all_users',
    title: 'Consolidated Government Gazettes (FPSC, WAPDA, PPSC BPS-17+)',
    body: 'New official public sector gazettes published with quota breakdown, challan fee instructions, and closing deadlines.',
    ctaText: 'View Govt Jobs',
    ctaUrl: '#jobs',
  },
  {
    id: 'tpl-renewal-reminder',
    name: 'Pro Subscription Renewal Reminder',
    category: 'Billing Alert',
    priority: 'urgent' as const,
    channel: 'WhatsApp' as const,
    target: 'unpaid_expired',
    title: 'Renew Your Pro Job Alert Subscription',
    body: 'Your 30-day Pro alert access is expiring soon. Renew now to continue receiving job alert digests and ATS CV features.',
    ctaText: 'Renew Pro Membership',
    ctaUrl: '#dashboard',
  },
  {
    id: 'tpl-flash-promo',
    name: 'Promotional Ad Slot Offer',
    category: 'Employer Promo',
    priority: 'high' as const,
    channel: 'Email' as const,
    target: 'employers_only',
    title: 'Promote Your Openings with Top Header & Popup Ad Slots',
    body: 'Boost candidate visibility for your active job openings with homepage placements.',
    ctaText: 'Open Ad Hub',
    ctaUrl: '#dashboard',
  },
];

const AUDIENCE_SEGMENTS: Array<{ value: string; label: string }> = [
  { value: 'all_users', label: 'All Registered Users & Subscribers' },
  { value: 'pro_subscribers', label: 'Pro Paid Subscribers' },
  { value: 'free_users', label: 'Free Tier Candidates Only' },
  { value: 'employers_only', label: 'Employers & Job Posters Only' },
  { value: 'unpaid_expired', label: 'Unpaid / Expired Membership Users' },
  { value: 'active_jobseekers', label: 'Candidates with Applied History' },
];

function estimateSmsSegments(text: string): { chars: number; segments: number; isUnicode: boolean } {
  const chars = text.length;
  const isUnicode = /[^\u0000-\u007f]/.test(text);
  const perSeg = isUnicode ? 70 : 160;
  return { chars, segments: chars === 0 ? 0 : Math.ceil(chars / perSeg), isUnicode };
}

interface AdminBulkNotificationToolProps {
  users?: UserAccount[];
  subscribers?: Subscriber[];
  featureFlags?: AdminFeatureFlags;
  onBroadcastSent?: (broadcast: BulkNotificationBroadcast) => void;
}

export const AdminBulkNotificationTool: React.FC<AdminBulkNotificationToolProps> = ({
  users = [],
  subscribers = [],
  featureFlags,
  onBroadcastSent,
}) => {
  const isEmailEnabled = featureFlags?.enableEmailAlerts === true;
  const isWhatsAppEnabled = featureFlags?.enableWhatsAppAlerts === true;
  const isSmsEnabled = featureFlags?.enableSmsAlerts === true;
  const isMultiChannelEnabled = isEmailEnabled && isWhatsAppEnabled && isSmsEnabled;

  const [initialStorageState] = useState<NotificationDraftStorageInspection>(() => {
    if (typeof localStorage === 'undefined') {
      return { drafts: [], hasCorruptJson: false, invalidItemsCount: 0, warningMessage: null };
    }
    try {
      return inspectStoredNotificationDrafts(localStorage.getItem(NOTIFICATION_DRAFTS_STORAGE_KEY));
    } catch {
      return {
        drafts: [],
        hasCorruptJson: false,
        invalidItemsCount: 0,
        warningMessage: 'Could not read local drafts from browser storage.',
      };
    }
  });

  const [history, setHistory] = useState<BulkNotificationBroadcast[]>(initialStorageState.drafts);
  const [storageWarning, setStorageWarning] = useState<string | null>(initialStorageState.warningMessage);

  // Form State
  const [targetAudience, setTargetAudience] = useState<string>('all_users');
  const [channel, setChannel] = useState<'In-App' | 'Email' | 'WhatsApp' | 'SMS' | 'Multi-Channel'>('In-App');
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('high');
  const [category, setCategory] = useState<string>('Career Alert');
  const [title, setTitle] = useState<string>('Verified Remote Tech Jobs Added');
  const [messageBody, setMessageBody] = useState<string>(
    'New roles in software engineering, UI/UX, and data analytics have been listed. Review open positions before the closing deadline.',
  );
  const [includeCta, setIncludeCta] = useState<boolean>(true);
  const [ctaText, setCtaText] = useState<string>('View Openings');
  const [ctaUrl, setCtaUrl] = useState<string>('#jobs');

  // Progressive disclosure & filtering state
  const [showPresets, setShowPresets] = useState<boolean>(false);
  const [draftSearch, setDraftSearch] = useState<string>('');
  const [draftChannelFilter, setDraftChannelFilter] = useState<string>('ALL');

  // Preview & Draft Status
  const [previewChannel, setPreviewChannel] = useState<'In-App' | 'Email' | 'WhatsApp' | 'SMS'>('In-App');
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  React.useEffect(() => {
    if (channel === 'Multi-Channel' && !isMultiChannelEnabled) {
      setChannel('In-App');
      setPreviewChannel('In-App');
    } else if (channel === 'Email' && !isEmailEnabled) {
      setChannel('In-App');
      setPreviewChannel('In-App');
    } else if (channel === 'WhatsApp' && !isWhatsAppEnabled) {
      setChannel('In-App');
      setPreviewChannel('In-App');
    } else if (channel === 'SMS' && !isSmsEnabled) {
      setChannel('In-App');
      setPreviewChannel('In-App');
    }
  }, [channel, isEmailEnabled, isWhatsAppEnabled, isSmsEnabled, isMultiChannelEnabled]);

  const audienceEstimate = useMemo(() => {
    const safeUsers = Array.isArray(users) ? users : [];
    const safeSubscribers = Array.isArray(subscribers) ? subscribers : [];
    const totalUsers = safeUsers.length;
    const totalSubs = safeSubscribers.length;

    switch (targetAudience) {
      case 'all_users':
        return totalUsers + totalSubs;
      case 'pro_subscribers':
        return totalSubs;
      case 'free_users':
        return safeUsers.filter((u) => u.plan === 'Free').length;
      case 'employers_only':
        return safeUsers.filter((u) => u.role?.toLowerCase()?.includes('employer') || u.companyName).length;
      case 'unpaid_expired':
        return safeUsers.filter((u) => u.paymentStatus === 'Unpaid' || u.membershipStatus === 'Expired').length;
      case 'active_jobseekers':
        return safeUsers.filter((u) => Array.isArray(u.appliedJobs) && u.appliedJobs.length > 0).length;
      default:
        return totalUsers;
    }
  }, [targetAudience, users, subscribers]);

  const getAudienceLabel = (key: string) => {
    switch (key) {
      case 'all_users':
        return 'All Registered Users & Subscribers';
      case 'pro_subscribers':
        return 'Pro Paid Subscribers';
      case 'free_users':
        return 'Free Tier Candidates';
      case 'employers_only':
        return 'Employers & Recruiters';
      case 'unpaid_expired':
        return 'Unpaid / Expired Accounts';
      case 'active_jobseekers':
        return 'Active Job Applicants';
      default:
        return 'Custom Audience Segment';
    }
  };

  const resolveAudienceKey = (label: string) => {
    const match = AUDIENCE_SEGMENTS.find((s) => label.toLowerCase().includes(s.label.split(' ')[0].toLowerCase()));
    return match?.value || 'all_users';
  };

  const handleApplyTemplate = (tpl: typeof TEMPLATE_PRESETS[0]) => {
    setTitle(tpl.title);
    setMessageBody(tpl.body);
    setCategory(tpl.category);
    setPriority(tpl.priority);
    if (
      (tpl.channel === 'Email' && isEmailEnabled) ||
      (tpl.channel === 'WhatsApp' && isWhatsAppEnabled) ||
      (tpl.channel === 'Multi-Channel' && isMultiChannelEnabled) ||
      tpl.channel === 'In-App'
    ) {
      setChannel(tpl.channel);
      if (tpl.channel !== 'Multi-Channel') setPreviewChannel(tpl.channel);
    } else {
      setChannel('In-App');
      setPreviewChannel('In-App');
    }
    setTargetAudience(tpl.target);
    setIncludeCta(Boolean(tpl.ctaText || tpl.ctaUrl));
    setCtaText(tpl.ctaText);
    setCtaUrl(tpl.ctaUrl);
    setShowPresets(false);
    setSaveNotice(null);
  };

  const handleLoadSavedDraft = (item: BulkNotificationBroadcast) => {
    setTitle(item.title);
    setMessageBody(item.messageBody);
    setCategory(item.category);
    setPriority(item.priority);
    setTargetAudience(resolveAudienceKey(item.targetAudience));
    if (
      (item.channel === 'Email' && isEmailEnabled) ||
      (item.channel === 'WhatsApp' && isWhatsAppEnabled) ||
      (item.channel === 'SMS' && isSmsEnabled) ||
      (item.channel === 'Multi-Channel' && isMultiChannelEnabled) ||
      item.channel === 'In-App'
    ) {
      setChannel(item.channel);
      if (item.channel !== 'Multi-Channel') setPreviewChannel(item.channel);
    } else {
      setChannel('In-App');
      setPreviewChannel('In-App');
    }
    const hasCta = Boolean(item.ctaText || item.ctaUrl);
    setIncludeCta(hasCta);
    setCtaText(item.ctaText || '');
    setCtaUrl(item.ctaUrl || '');
    setSaveNotice({ type: 'success', message: `Loaded draft "${item.title}" into composer.` });
  };

  const handleResetComposer = () => {
    setTargetAudience('all_users');
    setChannel('In-App');
    setPreviewChannel('In-App');
    setPriority('normal');
    setCategory('General Alert');
    setTitle('');
    setMessageBody('');
    setIncludeCta(false);
    setCtaText('');
    setCtaUrl('');
    setSaveNotice(null);
  };

  const handleSaveLocalDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !messageBody.trim()) {
      setSaveNotice({
        type: 'error',
        message: 'Please provide both a subject title and message body before saving a draft.',
      });
      return;
    }

    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);
    const newDraft: BulkNotificationBroadcast = {
      id: `notif-${Date.now()}`,
      timestamp: nowStr,
      title: title.trim(),
      category: category.trim() || 'General Alert',
      priority,
      channel,
      targetAudience: getAudienceLabel(targetAudience),
      messageBody: messageBody.trim(),
      ctaText: includeCta && ctaText.trim() ? ctaText.trim() : undefined,
      ctaUrl: includeCta && ctaUrl.trim() ? ctaUrl.trim() : undefined,
      recipientsCount: audienceEstimate,
      openRatePercent: 0,
      clickRatePercent: 0,
      status: 'Draft',
    };

    const storageRef = typeof localStorage !== 'undefined' ? localStorage : null;
    const writeResult = saveNotificationDraftToStorage(storageRef, history, newDraft);
    if (!writeResult.ok) {
      setSaveNotice({
        type: 'error',
        message: writeResult.error || 'Failed to save local draft to browser storage.',
      });
      return;
    }

    setHistory(writeResult.drafts);
    setStorageWarning(null);
    if (onBroadcastSent) {
      onBroadcastSent(newDraft);
    }

    setSaveNotice({
      type: 'success',
      message:
        'Notification draft saved locally in this browser. Live multi-channel delivery is not connected in this tool (use Broadcast Center for server-saved campaigns).',
    });
  };

  const handleDeleteDraft = (draftId: string) => {
    const storageRef = typeof localStorage !== 'undefined' ? localStorage : null;
    const writeResult = deleteNotificationDraftFromStorage(storageRef, history, draftId);
    if (!writeResult.ok) {
      setSaveNotice({
        type: 'error',
        message: writeResult.error || 'Failed to delete local draft from browser storage.',
      });
      return;
    }

    setHistory(writeResult.drafts);
    setStorageWarning(null);
  };

  const filteredHistory = useMemo(() => {
    const q = draftSearch.trim().toLowerCase();
    return history.filter((item) => {
      if (draftChannelFilter !== 'ALL' && item.channel !== draftChannelFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.targetAudience.toLowerCase().includes(q) ||
        item.messageBody.toLowerCase().includes(q)
      );
    });
  }, [history, draftSearch, draftChannelFilter]);

  const smsStats = useMemo(() => estimateSmsSegments(messageBody), [messageBody]);
  const fieldClass =
    'mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400/40 transition-colors';

  return (
    <div className="admin-settings-mobile-compact space-y-4 text-slate-100">
      {/* Header */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
              Bulk Notification Draft Builder
            </h3>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-xs font-medium text-amber-300">
              Local Drafts Only — Delivery Not Connected Here
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
            Compose reusable drafts, estimate reach from loaded records, and preview formatting. External Email, SMS, and WhatsApp delivery is handled in the Broadcast Center.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-right tabular-nums">
            <span className="block text-[11px] text-slate-400">Estimated Reach</span>
            <span className="text-sm font-bold text-emerald-300">
              {audienceEstimate.toLocaleString()} Records
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPresets((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20 min-h-[40px]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{showPresets ? 'Hide Presets' : 'Load Preset'}</span>
            {showPresets ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Non-destructive Storage Recovery Warning */}
      {storageWarning && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{storageWarning}</span>
        </div>
      )}

      {/* Save / Validation Status */}
      {saveNotice && (
        <div
          role={saveNotice.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center gap-2.5 ${
            saveNotice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          {saveNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{saveNotice.message}</span>
        </div>
      )}

      {/* Collapsible Preset Library */}
      {showPresets && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Notification Draft Templates</span>
            <span className="text-[11px] text-slate-400">Select a preset to auto-fill the composer</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {TEMPLATE_PRESETS.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleApplyTemplate(tpl)}
                className="p-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-indigo-400/50 text-left transition-colors cursor-pointer"
              >
                <div className="font-semibold text-xs text-white truncate">{tpl.name}</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {tpl.channel} · {tpl.category}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid: Composer & Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Composer Form */}
        <form
          onSubmit={handleSaveLocalDraft}
          className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400" />
              <span>Notification Draft Composer</span>
            </h4>
            <button
              type="button"
              onClick={handleResetComposer}
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
            >
              <RotateCcw className="w-3 h-3" />
              Clear
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-300">
              Target Audience Segment *
              <select
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className={fieldClass}
              >
                {AUDIENCE_SEGMENTS.map((seg) => (
                  <option key={seg.value} value={seg.value}>
                    {seg.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-300">
              Intended Channel Tag *
              <select
                value={channel}
                onChange={(e) => {
                  const ch = e.target.value as any;
                  setChannel(ch);
                  if (ch !== 'Multi-Channel') {
                    setPreviewChannel(ch);
                  }
                }}
                className={fieldClass}
              >
                <option value="In-App">In-App Notification Preview</option>
                <option value="Multi-Channel" disabled={!isMultiChannelEnabled}>
                  Multi-Channel (Email + WhatsApp + SMS){' '}
                  {!isMultiChannelEnabled ? '(Enable all 3 channels)' : '(Draft Only)'}
                </option>
                <option value="Email" disabled={!isEmailEnabled}>
                  Email {!isEmailEnabled ? '(Disabled by Feature Flags)' : '(Draft Only)'}
                </option>
                <option value="WhatsApp" disabled={!isWhatsAppEnabled}>
                  WhatsApp {!isWhatsAppEnabled ? '(Disabled by Feature Flags)' : '(Draft Only)'}
                </option>
                <option value="SMS" disabled={!isSmsEnabled}>
                  SMS {!isSmsEnabled ? '(Disabled by Feature Flags)' : '(Draft Only)'}
                </option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="block text-xs font-medium text-slate-300">Priority Level</span>
              <div className="mt-1 flex items-center gap-1 rounded-lg bg-slate-950 p-1 border border-slate-800">
                {[
                  { id: 'normal', label: 'Normal', activeClass: 'bg-indigo-500 text-white' },
                  { id: 'high', label: 'High', activeClass: 'bg-amber-500 text-slate-950' },
                  { id: 'urgent', label: 'Urgent', activeClass: 'bg-rose-500 text-white' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPriority(p.id as any)}
                    className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      priority === p.id ? p.activeClass : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs font-medium text-slate-300">
              Category Label
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Career Alert, Govt Gazette, Promo"
                className={fieldClass}
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-300">
            Draft Title / Subject Line *
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter draft notification subject…"
              className={fieldClass}
            />
          </label>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="bulk-draft-body" className="text-xs font-medium text-slate-300">
                Message Content *
              </label>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {smsStats.chars} chars
                {(channel === 'SMS' || channel === 'Multi-Channel' || previewChannel === 'SMS') &&
                  ` · ~${smsStats.segments} SMS seg. (${smsStats.isUnicode ? 'Unicode' : 'GSM-7'})`}
              </span>
            </div>
            <textarea
              id="bulk-draft-body"
              required
              rows={4}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Type your draft announcement or job digest description…"
              className={`${fieldClass} resize-y leading-relaxed`}
            />
          </div>

          {/* Interlinked Call-to-Action Section */}
          <div className="border-t border-slate-800 pt-3 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCta}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIncludeCta(checked);
                  if (!checked) {
                    setCtaText('');
                    setCtaUrl('');
                  }
                }}
                className="h-3.5 w-3.5 accent-emerald-400"
              />
              <span>Include Call-to-Action (CTA) button / link</span>
            </label>

            {includeCta && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-300">
                  CTA Button Text
                  <input
                    type="text"
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    placeholder="e.g. Apply to Jobs, Build ATS CV"
                    className={fieldClass}
                  />
                </label>
                <label className="block text-xs font-medium text-slate-300">
                  Action Link URL or Tab
                  <input
                    type="text"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="e.g. #jobs, #cv, https://..."
                    className={`${fieldClass} font-mono`}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800">
            <span className="text-[11px] text-slate-400 tabular-nums">
              Segment: {audienceEstimate.toLocaleString()} loaded records
            </span>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer min-h-[40px]"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Save Local Draft ({audienceEstimate.toLocaleString()} Estimated Audience)</span>
            </button>
          </div>
        </form>

        {/* Live Format Preview */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
              <Eye className="w-4 h-4 text-indigo-400" />
              <span>Format Preview</span>
            </h4>
            <div className="flex items-center gap-0.5 bg-slate-950 p-1 rounded-lg border border-slate-800 text-[11px] font-medium">
              {(['In-App', 'Email', 'WhatsApp', 'SMS'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setPreviewChannel(ch)}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    previewChannel === ch ? 'bg-indigo-500 text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-center">
            {previewChannel === 'In-App' && (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] text-slate-400">
                      {category || 'Notification'} · {priority} priority
                    </div>
                    <div className="text-xs font-bold text-white mt-0.5 leading-snug">
                      {title || 'Draft Subject'}
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1 leading-relaxed whitespace-pre-wrap">
                      {messageBody || 'Message preview content…'}
                    </p>
                    {includeCta && ctaText && (
                      <div className="pt-2.5">
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-[11px]">
                          <span>{ctaText}</span>
                          <ExternalLink className="w-3 h-3" />
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {previewChannel === 'Email' && (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs">
                <div className="border-b border-slate-800 pb-2 text-[11px] text-slate-400">
                  Email preview · Draft
                </div>
                <div className="text-sm font-bold text-white">{title || 'Email Subject Line'}</div>
                <p className="text-slate-300 text-xs leading-relaxed whitespace-pre-wrap">
                  {messageBody || 'Email message body text preview.'}
                </p>
                {includeCta && ctaText && (
                  <span className="inline-block px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs">
                    {ctaText}
                  </span>
                )}
              </div>
            )}

            {previewChannel === 'SMS' && (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                <div className="text-[11px] text-indigo-300 font-medium tabular-nums">
                  SMS preview · {smsStats.chars} chars · ~{smsStats.segments} segment(s)
                </div>
                <div className="font-semibold text-white">{title || 'SMS Title'}</div>
                <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">{messageBody}</p>
                {includeCta && ctaUrl && (
                  <div className="text-indigo-300 font-mono text-[11px]">Link: {ctaUrl}</div>
                )}
              </div>
            )}

            {previewChannel === 'WhatsApp' && (
              <div className="p-4 rounded-xl bg-[#0b141a] border border-slate-800 space-y-2 text-xs">
                <div className="text-[11px] text-emerald-300 font-medium pb-1.5 border-b border-slate-800">
                  WhatsApp preview
                </div>
                <div className="bg-[#1f2c34] p-3.5 rounded-xl text-slate-100 space-y-1.5">
                  <div className="font-semibold text-emerald-400 text-xs">{title || 'Message title'}</div>
                  <p className="text-[11px] text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {messageBody}
                  </p>
                  {includeCta && ctaUrl && (
                    <div className="text-[11px] text-teal-300 font-mono pt-1">Link: {ctaUrl}</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <p className="border-t border-slate-800 pt-3 text-[11px] text-slate-400 leading-relaxed">
            <strong className="text-slate-300">Storage scope:</strong> Saved drafts remain only in this browser&apos;s localStorage. Live delivery requires a configured gateway in Broadcast Center.
          </p>
        </div>
      </div>

      {/* Saved Local Drafts Table (always visible so drafts & empty state are immediately accessible) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            <h4 className="text-xs sm:text-sm font-bold text-white">Saved Local Drafts</h4>
            <span className="text-xs text-slate-400 tabular-nums">· {history.length} Local Drafts</span>
          </div>

          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={draftSearch}
                  onChange={(e) => setDraftSearch(e.target.value)}
                  placeholder="Search drafts…"
                  className="rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter drafts by channel"
                value={draftChannelFilter}
                onChange={(e) => setDraftChannelFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
              >
                <option value="ALL">All channels</option>
                <option value="In-App">In-App</option>
                <option value="Email">Email</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="SMS">SMS</option>
                <option value="Multi-Channel">Multi-Channel</option>
              </select>
            </div>
          )}
        </div>

        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-950 rounded-lg border border-slate-800">
            No local notification drafts saved yet. Use the composer above to save a browser-local draft.
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-950 rounded-lg border border-slate-800">
            No drafts match your search or channel filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold text-[11px]">
                  <th className="pb-2.5 pr-3">Saved At</th>
                  <th className="pb-2.5 pr-3">Title &amp; Category</th>
                  <th className="pb-2.5 pr-3">Channel</th>
                  <th className="pb-2.5 pr-3">Target Segment</th>
                  <th className="pb-2.5 pr-3 text-right">Est. Audience</th>
                  <th className="pb-2.5 pr-3 text-right">Status</th>
                  <th className="pb-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 pr-3 font-mono text-slate-400 text-[11px] whitespace-nowrap tabular-nums">
                      {item.timestamp}
                    </td>
                    <td className="py-2.5 pr-3 max-w-xs">
                      <div className="font-semibold text-white truncate">{item.title}</div>
                      <div className="text-[11px] text-emerald-400">{item.category}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300 text-[11px] whitespace-nowrap">
                      {item.channel}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300 text-[11px]">{item.targetAudience}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-200 tabular-nums">
                      {item.recipientsCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-[11px] font-medium text-amber-300 whitespace-nowrap">
                      Local Draft (Not Sent)
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleLoadSavedDraft(item)}
                          className="rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(item.id)}
                          aria-label={`Delete draft ${item.title}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
