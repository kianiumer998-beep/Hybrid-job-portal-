import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Filter,
  ListChecks,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';

function zonedInputToUtc(value: string, timezone: string): string {
  const [datePart, timePart = '00:00'] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const valueOf = (type: string) => Number(parts.find(p => p.type === type)?.value || 0);
    const represented = Date.UTC(
      valueOf('year'),
      valueOf('month') - 1,
      valueOf('day'),
      valueOf('hour'),
      valueOf('minute'),
      valueOf('second'),
    );
    const delta = target - represented;
    if (!delta) break;
    guess += delta;
  }
  return new Date(guess).toISOString();
}

function utcToZonedInput(value: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const valueOf = (type: string) => parts.find(p => p.type === type)?.value || '00';
  return `${valueOf('year')}-${valueOf('month')}-${valueOf('day')}T${valueOf('hour')}:${valueOf('minute')}`;
}

const EVENT_KEY_GROUPS: Array<{ label: string; options: Array<{ value: string; label: string }> }> = [
  {
    label: 'Account & Onboarding',
    options: [
      { value: 'account.registered', label: 'Account registered' },
      { value: 'account.profile.incomplete', label: 'Incomplete profile reminder' },
      { value: 'account.cv.incomplete', label: 'Incomplete CV reminder' },
    ],
  },
  {
    label: 'Jobs & Priority',
    options: [
      { value: 'job.saved', label: 'Job saved' },
      { value: 'job.approved', label: 'Job approved' },
      { value: 'job.alert.instant', label: 'Instant job alert match' },
      { value: 'job.digest.daily', label: 'Daily job digest' },
      { value: 'job.digest.weekly', label: 'Weekly job digest' },
      { value: 'job.priority.featured', label: 'Priority job: Featured' },
      { value: 'job.priority.urgent', label: 'Priority job: Urgent' },
      { value: 'job.priority.vip', label: 'Priority job: VIP' },
      { value: 'job.priority.pinned', label: 'Priority job: Pinned' },
      { value: 'job.priority.expiry.reminder', label: 'Priority job expiry reminder' },
    ],
  },
  {
    label: 'Subscriptions & Quotas',
    options: [
      { value: 'subscription.renewed', label: 'Subscription renewed' },
      { value: 'subscription.expiring', label: 'Subscription expiring' },
      { value: 'subscription.expired', label: 'Subscription expired' },
      { value: 'subscription.usage.threshold', label: 'Subscription usage threshold' },
    ],
  },
  {
    label: 'Campaigns & Early Access',
    options: [
      { value: 'campaign.expiry.reminder', label: 'Campaign expiry reminder' },
      { value: 'early_access.available', label: 'Early access job available' },
    ],
  },
];

const KNOWN_EVENT_KEYS = new Set(EVENT_KEY_GROUPS.flatMap(g => g.options.map(o => o.value)));

const COMMON_TIMEZONES = [
  'Asia/Karachi',
  'UTC',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Europe/London',
  'America/New_York',
  'Asia/Kolkata',
];

const MESSAGE_VARIABLES = {
  general: ['{{candidate_name}}', '{{user_email}}', '{{website_url}}'],
  job: ['{{job_title}}', '{{job_company}}', '{{job_location}}', '{{job_link}}'],
  subscription: ['{{days_remaining}}', '{{expiry_date}}', '{{feature_id}}', '{{usage_percent}}'],
};

const CHANNEL_OPTIONS: Array<{ id: string; label: string; hint: string }> = [
  { id: 'in-app', label: 'In-App', hint: 'Dashboard alert' },
  { id: 'email', label: 'Email', hint: 'Consent + SMTP/API' },
  { id: 'sms', label: 'SMS', hint: 'Consent + gateway' },
  { id: 'whatsapp', label: 'WhatsApp', hint: 'Consent + gateway' },
];

const STATUS_META: Record<string, { label: string; textClass: string }> = {
  scheduled: { label: 'Scheduled', textClass: 'text-sky-300' },
  waiting_event: { label: 'Waiting for event', textClass: 'text-indigo-300' },
  processing: { label: 'Processing', textClass: 'text-cyan-300' },
  paused: { label: 'Paused', textClass: 'text-amber-300' },
  completed: { label: 'Completed', textClass: 'text-emerald-300' },
  cancelled: { label: 'Cancelled', textClass: 'text-slate-400' },
  failed: { label: 'Failed', textClass: 'text-rose-300' },
  attention_required: { label: 'Attention required', textClass: 'text-rose-300' },
};

const blank = () => ({
  title: '',
  category: 'announcement',
  subject: '',
  message: '',
  channels: ['in-app'] as string[],
  scheduledAt: '',
  timezone: 'Asia/Karachi',
  frequency: 'once',
  intervalMinutes: 1440,
  batchSize: 100,
  endAt: '',
  delayMinutes: 0,
  eventKey: '',
  specificDates: '',
  sendWindowStart: '',
  sendWindowEnd: '',
  conditions: {
    minDaysRemaining: '' as number | '',
    maxDaysRemaining: '' as number | '',
    minUsagePercent: '' as number | '',
    maxUsagePercent: '' as number | '',
    featureIds: [] as string[],
  },
  audience: {
    roles: [] as string[],
    country: '',
    province: '',
    city: '',
    userIds: [] as string[],
    recipientPolicy: 'consented_only',
    membershipStatus: '',
    membershipTier: '',
    minWalletBalance: '' as number | '',
    maxWalletBalance: '' as number | '',
    includeSubscribers: false,
  },
});

const parseSpecificDatesLocal = (value: any, timezone: string): string[] => {
  if (Array.isArray(value)) {
    return value
      .map((v: string) => {
        try {
          return utcToZonedInput(v, timezone || 'Asia/Karachi');
        } catch {
          return '';
        }
      })
      .filter(Boolean);
  }
  return String(value || '')
    .split(/\r?\n/)
    .map(v => v.trim())
    .filter(Boolean);
};

export const UnifiedNotificationSchedulerPanel: React.FC<{ onNotice?: (message: string) => void; initialScheduleRequest?: { id: string; mode: 'edit' | 'duplicate'; token: number } | null; onScheduleRequestHandled?: (token: number) => void }> = ({
  onNotice,
  initialScheduleRequest,
  onScheduleRequestHandled,
}) => {
  const [form, setForm] = useState<any>(blank());
  const [rows, setRows] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [deliveryLogs, setDeliveryLogs] = useState<any[] | null>(null);
  const [logsFor, setLogsFor] = useState('');
  const [preview, setPreview] = useState<any>(null);

  // Organized view & progressive-disclosure UI state
  const [panelView, setPanelView] = useState<'builder' | 'list'>('builder');
  const [triggerMode, setTriggerMode] = useState<'date' | 'event'>('date');
  const [customEventMode, setCustomEventMode] = useState(false);
  const [audienceMode, setAudienceMode] = useState<'filter' | 'users'>('filter');
  const [showVariables, setShowVariables] = useState(false);
  const [showTimingAdvanced, setShowTimingAdvanced] = useState(false);
  const [showAllConditions, setShowAllConditions] = useState(false);
  const [showLocationFilters, setShowLocationFilters] = useState(false);
  const [showMembershipFilters, setShowMembershipFilters] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [listStatusFilter, setListStatusFilter] = useState<string>('all');
  const [handledScheduleRequestToken, setHandledScheduleRequestToken] = useState<number | null>(null);

  const load = async () => {
    const r = await api.broadcasts.getUnifiedSchedules();
    if (!r?.success) throw new Error(r?.message || 'Schedules could not be loaded.');
    setRows(Array.isArray(r.schedules) ? r.schedules : []);
  };

  useEffect(() => {
    void load().catch(e => setError(e?.message || 'Load failed.'));
  }, []);

  const resetForm = () => {
    setForm(blank());
    setEditingId(null);
    setTriggerMode('date');
    setCustomEventMode(false);
    setAudienceMode('filter');
    setShowTimingAdvanced(false);
    setShowAllConditions(false);
    setShowLocationFilters(false);
    setShowMembershipFilters(false);
    setPreview(null);
    setError('');
  };

  const viewLogs = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const r = await api.broadcasts.getUnifiedScheduleDeliveries(id);
      if (!r?.success) throw new Error(r?.message || 'Delivery logs could not be loaded.');
      setDeliveryLogs(Array.isArray(r.deliveries) ? r.deliveries : []);
      setLogsFor(id);
    } catch (e: any) {
      setError(e?.message || 'Delivery logs failed.');
    } finally {
      setBusy(false);
    }
  };

  const patch = (key: string, value: any) => setForm((p: any) => ({ ...p, [key]: value }));
  const patchAudience = (key: string, value: any) =>
    setForm((p: any) => ({ ...p, audience: { ...p.audience, [key]: value } }));
  const patchConditions = (key: string, value: any) =>
    setForm((p: any) => ({ ...p, conditions: { ...p.conditions, [key]: value } }));

  const insertVariable = (token: string) => {
    patch('message', `${form.message || ''}${form.message && !String(form.message).endsWith(' ') ? ' ' : ''}${token}`);
  };

  const buildPayload = () => {
    const tz = form.timezone || 'Asia/Karachi';
    const isSpecificDates = triggerMode === 'date' && form.frequency === 'specific_dates';
    const specificLocal = isSpecificDates ? parseSpecificDatesLocal(form.specificDates, tz) : [];
    const specificDates = specificLocal.map(v => zonedInputToUtc(v, tz));
    return {
      specificLocal,
      payload: {
        ...form,
        eventKey: triggerMode === 'event' ? String(form.eventKey || '').trim() : '',
        scheduledAt:
          triggerMode === 'event'
            ? undefined
            : isSpecificDates
              ? specificDates[0]
              : form.scheduledAt
                ? zonedInputToUtc(form.scheduledAt, tz)
                : undefined,
        specificDates,
        endAt: form.endAt ? zonedInputToUtc(form.endAt, tz) : undefined,
        audience: {
          ...form.audience,
          userIds: audienceMode === 'users' ? form.audience?.userIds || [] : [],
          recipientPolicy:
            audienceMode === 'users' ? form.audience?.recipientPolicy || 'consented_only' : 'consented_only',
        },
      },
    };
  };

  const runPreview = async () => {
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const { payload } = buildPayload();
      const r = await api.broadcasts.previewUnifiedSchedule(payload);
      if (!r?.success) throw new Error(r?.message || 'Audience preview failed.');
      setPreview(r.preview);
    } catch (e: any) {
      setError(e?.message || 'Audience preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const { specificLocal, payload } = buildPayload();
      const hasDate = Boolean(payload.scheduledAt) || specificLocal.length > 0;
      const hasEvent = Boolean(payload.eventKey);
      if (!String(form.title || '').trim() || !String(form.message || '').trim() || (!hasDate && !hasEvent) || !form.channels.length) {
        throw new Error(
          triggerMode === 'event'
            ? 'Title, message, Event Key aur kam az kam aik channel select karein.'
            : 'Title, message, date/time (ya specific dates) aur kam az kam aik channel select karein.',
        );
      }
      if (triggerMode === 'date' && form.frequency === 'specific_dates' && !specificLocal.length) {
        throw new Error('At least one specific date/time enter karein.');
      }
      const r = editingId
        ? await api.broadcasts.updateUnifiedSchedule(editingId, payload)
        : await api.broadcasts.createUnifiedSchedule(payload);
      if (!r?.success) throw new Error(r?.message || 'Schedule save failed.');
      await load();
      resetForm();
      setPanelView('list');
      onNotice?.('Unified notification schedule save ho gaya.');
    } catch (e: any) {
      setError(e?.message || 'Schedule save failed.');
    } finally {
      setBusy(false);
    }
  };

  const loadRowIntoForm = (row: any, asDuplicate = false) => {
    const tz = row.timezone || 'Asia/Karachi';
    const hasEvent = Boolean(row.eventKey);
    const hasUserIds = Array.isArray(row.audience?.userIds) && row.audience.userIds.length > 0;
    const hasLocation = Boolean(row.audience?.country || row.audience?.province || row.audience?.city);
    const hasMembership = Boolean(
      row.audience?.membershipStatus ||
        row.audience?.membershipTier ||
        (row.audience?.minWalletBalance !== '' && row.audience?.minWalletBalance != null) ||
        (row.audience?.maxWalletBalance !== '' && row.audience?.maxWalletBalance != null),
    );
    const hasAdvancedTiming = Boolean(
      row.sendWindowStart ||
        row.sendWindowEnd ||
        (row.batchSize && Number(row.batchSize) !== 100) ||
        (!hasEvent && Number(row.delayMinutes || 0) > 0),
    );
    const hasExtraConditions = Boolean(
      row.conditions?.minDaysRemaining !== '' && row.conditions?.minDaysRemaining != null ||
        row.conditions?.maxDaysRemaining !== '' && row.conditions?.maxDaysRemaining != null ||
        row.conditions?.minUsagePercent !== '' && row.conditions?.minUsagePercent != null ||
        row.conditions?.maxUsagePercent !== '' && row.conditions?.maxUsagePercent != null ||
        (Array.isArray(row.conditions?.featureIds) && row.conditions.featureIds.length > 0),
    );

    const safeScheduledAt =
      !asDuplicate && !hasEvent && (row.scheduledAt || row.nextRunAt)
        ? utcToZonedInput(row.scheduledAt || row.nextRunAt, tz)
        : '';
    const safeSpecificDates =
      !asDuplicate && Array.isArray(row.specificDates) && row.specificDates.length
        ? row.specificDates.map((v: string) => utcToZonedInput(v, tz)).join('\n')
        : '';

    setEditingId(asDuplicate ? null : row.id);
    setTriggerMode(hasEvent ? 'event' : 'date');
    setCustomEventMode(hasEvent && !KNOWN_EVENT_KEYS.has(row.eventKey));
    setAudienceMode(hasUserIds ? 'users' : 'filter');
    setShowLocationFilters(hasLocation);
    setShowMembershipFilters(hasMembership);
    setShowTimingAdvanced(hasAdvancedTiming);
    setShowAllConditions(hasExtraConditions);
    setPreview(null);
    setError('');
    setForm({
      ...blank(),
      ...row,
      id: asDuplicate ? undefined : row.id,
      title: asDuplicate ? `${row.title} (Copy)` : row.title,
      scheduledAt: safeScheduledAt,
      specificDates: safeSpecificDates,
      endAt: !asDuplicate && row.endAt ? utcToZonedInput(row.endAt, tz) : '',
      enabled: asDuplicate ? true : row.enabled,
      conditions: {
        ...blank().conditions,
        ...(row.conditions || {}),
        featureIds: Array.isArray(row.conditions?.featureIds) ? row.conditions.featureIds : [],
      },
      audience: {
        ...blank().audience,
        ...(row.audience || {}),
        roles: Array.isArray(row.audience?.roles) ? row.audience.roles : [],
        userIds: Array.isArray(row.audience?.userIds) ? row.audience.userIds : [],
      },
    });
    setPanelView('builder');
  };

  useEffect(() => {
    if (!initialScheduleRequest || !rows.length || handledScheduleRequestToken === initialScheduleRequest.token) return;
    const target = rows.find(item => String(item.id) === String(initialScheduleRequest.id));
    if (!target) {
      setError('Requested schedule was not found in the latest scheduler list. Refresh the schedule list and try again.');
      setHandledScheduleRequestToken(initialScheduleRequest.token);
      onScheduleRequestHandled?.(initialScheduleRequest.token);
      return;
    }
    loadRowIntoForm(target, initialScheduleRequest.mode === 'duplicate');
    setHandledScheduleRequestToken(initialScheduleRequest.token);
    onScheduleRequestHandled?.(initialScheduleRequest.token);
    onNotice?.(initialScheduleRequest.mode === 'duplicate' ? 'Schedule copy loaded in the Scheduler Builder. Review the timing and audience, then save.' : 'Schedule loaded in the Scheduler Builder. Review all fields before updating.');
  }, [initialScheduleRequest, rows, handledScheduleRequestToken, onNotice, onScheduleRequestHandled]);

  const action = async (
    id: string,
    a: 'pause' | 'resume' | 'cancel' | 'delete' | 'run' | 'duplicate' | 'retry-failed',
  ) => {
    if (
      a === 'delete' &&
      !window.confirm('Delete this schedule, all triggered occurrences and delivery logs? This cannot be undone.')
    )
      return;
    if (
      a === 'cancel' &&
      !window.confirm('Cancel this schedule and its pending occurrences? Existing delivery history will remain.')
    )
      return;
    if (
      a === 'retry-failed' &&
      !window.confirm(
        'Retry only explicitly failed recipients for the same occurrence? Already accepted, queued, skipped and uncertain deliveries will not be resent.',
      )
    )
      return;
    if (a === 'duplicate') {
      const row = rows.find(x => x.id === id);
      if (!row) {
        setError('Schedule not found.');
        return;
      }
      loadRowIntoForm(row, true);
      onNotice?.('Schedule copy form mein load ho gaya. Date/time select karke save karein.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api.broadcasts.controlUnifiedSchedule(id, a);
      if (!r?.success) throw new Error(r?.message || 'Action failed.');
      if (a === 'delete') setRows(p => p.filter(x => x.id !== id));
      else await load();
    } catch (e: any) {
      setError(e?.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerModeSwitch = (mode: 'date' | 'event') => {
    setTriggerMode(mode);
    setPreview(null);
    if (mode === 'event') {
      setForm((p: any) => ({ ...p, scheduledAt: '', specificDates: '', frequency: 'once' }));
    } else {
      setCustomEventMode(false);
      setForm((p: any) => ({ ...p, eventKey: '' }));
    }
  };

  const handleAudienceModeSwitch = (mode: 'filter' | 'users') => {
    setAudienceMode(mode);
    setPreview(null);
    if (mode === 'filter') {
      setForm((p: any) => ({
        ...p,
        audience: { ...p.audience, userIds: [], recipientPolicy: 'consented_only' },
      }));
    }
  };

  // Interlinked event-condition visibility
  const eventKeyLower = String(form.eventKey || '').toLowerCase();
  const showDaysRemainingCond =
    showAllConditions ||
    eventKeyLower.includes('expir') ||
    eventKeyLower.includes('reminder') ||
    form.conditions?.minDaysRemaining !== '' ||
    form.conditions?.maxDaysRemaining !== '';
  const showUsagePercentCond =
    showAllConditions ||
    eventKeyLower.includes('usage') ||
    form.conditions?.minUsagePercent !== '' ||
    form.conditions?.maxUsagePercent !== '';
  const showFeatureIdCond =
    showAllConditions ||
    eventKeyLower.startsWith('subscription.') ||
    eventKeyLower.startsWith('job.priority.') ||
    eventKeyLower.startsWith('campaign.') ||
    eventKeyLower.startsWith('job.alert.') ||
    eventKeyLower.startsWith('job.digest.') ||
    (form.conditions?.featureIds || []).length > 0;

  const hasAnyEventCondition = showDaysRemainingCond || showUsagePercentCond || showFeatureIdCond;

  const stats = useMemo(() => {
    const counts = { total: rows.length, scheduled: 0, waiting: 0, paused: 0, attention: 0 };
    for (const r of rows) {
      if (r.status === 'scheduled') counts.scheduled += 1;
      else if (r.status === 'waiting_event') counts.waiting += 1;
      else if (r.status === 'paused') counts.paused += 1;
      else if (r.status === 'failed' || r.status === 'attention_required') counts.attention += 1;
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return rows.filter(r => {
      if (listStatusFilter !== 'all') {
        if (listStatusFilter === 'attention') {
          if (!['failed', 'attention_required'].includes(r.status)) return false;
        } else if (r.status !== listStatusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        String(r.title || '').toLowerCase().includes(q) ||
        String(r.category || '').toLowerCase().includes(q) ||
        String(r.eventKey || '').toLowerCase().includes(q) ||
        (r.channels || []).join(' ').toLowerCase().includes(q)
      );
    });
  }, [rows, listSearch, listStatusFilter]);

  const field =
    'mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400/50 transition-colors';
  const sectionClass = 'rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-4';
  const labelClass = 'block text-xs font-medium text-slate-300';
  const hintClass = 'mt-1 block text-[11px] leading-relaxed text-slate-500';

  const selectValueForEvent = customEventMode
    ? '__custom__'
    : KNOWN_EVENT_KEYS.has(form.eventKey)
      ? form.eventKey
      : form.eventKey
        ? '__custom__'
        : '';

  const showEndDateField =
    triggerMode === 'event' || (form.frequency !== 'once' && form.frequency !== 'specific_dates') || Boolean(form.endAt);

  const summaryTrigger =
    triggerMode === 'event'
      ? form.eventKey
        ? `Event: ${form.eventKey}`
        : 'Event trigger (select event)'
      : form.frequency === 'specific_dates'
        ? `Specific dates (${parseSpecificDatesLocal(form.specificDates, form.timezone).length})`
        : `${form.frequency.charAt(0).toUpperCase() + form.frequency.slice(1)}${form.scheduledAt ? ` · ${form.scheduledAt.replace('T', ' ')}` : ''}`;

  const summaryAudience =
    audienceMode === 'users'
      ? `${(form.audience?.userIds || []).length} explicit user ID(s)`
      : `${form.audience?.roles?.[0] || 'All users'}${form.audience?.country ? ` · ${form.audience.country}` : ''}`;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950 p-4 sm:p-5 space-y-5">
      {/* Header + clean inline metrics */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between border-b border-slate-800/80 pb-4">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
            Unified Smart Notification Scheduler
          </h3>
          <p className="mt-1 text-xs text-slate-400 max-w-2xl leading-relaxed">
            Schedule In-App, Email, SMS, or WhatsApp messages by date or platform event. External channels follow user consent and gateway policies; &ldquo;accepted&rdquo; means persisted in-app or accepted by the provider.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400 tabular-nums">
            <span>
              <strong className="text-slate-200">{stats.total}</strong> total
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-sky-300">{stats.scheduled}</strong> scheduled
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-indigo-300">{stats.waiting}</strong> waiting event
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-amber-300">{stats.paused}</strong> paused
            </span>
            {stats.attention > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-rose-300">{stats.attention}</strong> needs attention
                </span>
              </>
            )}
          </div>
        </div>

        {/* View switcher */}
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900 p-1 border border-slate-800 self-start shrink-0">
          <button
            type="button"
            onClick={() => setPanelView('builder')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              panelView === 'builder'
                ? 'bg-indigo-500 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            {editingId ? 'Edit Schedule' : 'Create Schedule'}
          </button>
          <button
            type="button"
            onClick={() => setPanelView('list')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors tabular-nums ${
              panelView === 'list'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            Saved Schedules ({rows.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError('')}
            className="text-rose-300 hover:text-white shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ==================== BUILDER VIEW ==================== */}
      {panelView === 'builder' && (
        <div className="space-y-4">
          {editingId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200">
              <span>Editing existing schedule. Update fields below and click Update schedule.</span>
              <button
                type="button"
                onClick={resetForm}
                className="font-semibold text-white hover:underline whitespace-nowrap"
              >
                Cancel edit
              </button>
            </div>
          )}

          {/* 01. Content & Delivery Channels */}
          <div className={sectionClass}>
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-white">01. Content &amp; Delivery Channels</h4>
              <span className="text-[11px] text-slate-500">Required</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className={`${labelClass} sm:col-span-2`}>
                Schedule title
                <input
                  className={field}
                  value={form.title}
                  onChange={e => patch('title', e.target.value)}
                  placeholder="e.g., Weekly featured jobs alert"
                />
              </label>
              <label className={labelClass}>
                Category
                <select
                  className={field}
                  value={form.category}
                  onChange={e => patch('category', e.target.value)}
                >
                  <option value="announcement">Announcement</option>
                  <option value="promotion">Promotion</option>
                  <option value="job-alert">Job alert</option>
                  <option value="account">Account</option>
                  <option value="subscription">Subscription</option>
                  <option value="custom">Custom event</option>
                </select>
              </label>
            </div>

            <div>
              <span className={labelClass}>Delivery channels</span>
              <div className="mt-1.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
                {CHANNEL_OPTIONS.map(ch => {
                  const active = form.channels.includes(ch.id);
                  return (
                    <label
                      key={ch.id}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors min-h-[44px] ${
                        active
                          ? 'border-indigo-400/70 bg-indigo-500/15 text-white'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={e =>
                          patch(
                            'channels',
                            e.target.checked
                              ? [...form.channels, ch.id]
                              : form.channels.filter((x: string) => x !== ch.id),
                          )
                        }
                        className="h-3.5 w-3.5 accent-indigo-400 shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold leading-tight">{ch.label}</span>
                        <span className="block text-[10px] text-slate-500 leading-tight mt-0.5 truncate">
                          {ch.hint}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <label className={labelClass}>
                Subject / title
                <input
                  className={field}
                  value={form.subject}
                  onChange={e => patch('subject', e.target.value)}
                  placeholder="Recommended for Email and In-App notifications"
                />
              </label>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="unified-sched-message" className={labelClass}>
                    Message
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowVariables(v => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    <Sparkles className="h-3 w-3" />
                    {showVariables ? 'Hide variables' : 'Insert variable'}
                  </button>
                </div>
                {showVariables && (
                  <div className="mt-1.5 rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 mr-1">General:</span>
                      {MESSAGE_VARIABLES.general.map(tok => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => insertVariable(tok)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200 hover:border-indigo-400 hover:text-white"
                        >
                          {tok}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 mr-1">Jobs:</span>
                      {MESSAGE_VARIABLES.job.map(tok => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => insertVariable(tok)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200 hover:border-indigo-400 hover:text-white"
                        >
                          {tok}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 mr-1">Subscription:</span>
                      {MESSAGE_VARIABLES.subscription.map(tok => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => insertVariable(tok)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200 hover:border-indigo-400 hover:text-white"
                        >
                          {tok}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <textarea
                  id="unified-sched-message"
                  rows={3}
                  className={field}
                  value={form.message}
                  onChange={e => patch('message', e.target.value)}
                  placeholder="Write your notification message. Use Insert variable for dynamic fields like {{candidate_name}} or {{job_title}}."
                />
              </div>
            </div>
          </div>

          {/* 02. Trigger & Timing (Interlinked Conditional Options) */}
          <div className={sectionClass}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="text-xs font-bold text-white">02. Trigger &amp; Timing</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Choose whether this schedule runs at set date/time or reacts automatically to a platform event.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 self-start shrink-0">
                <button
                  type="button"
                  onClick={() => handleTriggerModeSwitch('date')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    triggerMode === 'date'
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Date &amp; Time
                </button>
                <button
                  type="button"
                  onClick={() => handleTriggerModeSwitch('event')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    triggerMode === 'event'
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Event Trigger
                </button>
              </div>
            </div>

            {triggerMode === 'date' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className={labelClass}>
                  Frequency
                  <select
                    className={field}
                    value={form.frequency}
                    onChange={e => {
                      const next = e.target.value;
                      patch('frequency', next);
                      if (next !== 'specific_dates') patch('specificDates', '');
                    }}
                  >
                    <option value="once">One time</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="custom">Custom interval</option>
                    <option value="specific_dates">Specific dates</option>
                  </select>
                </label>

                <label className={labelClass}>
                  Timezone (IANA)
                  <input
                    list="unified-sched-timezones"
                    className={field}
                    value={form.timezone}
                    onChange={e => patch('timezone', e.target.value)}
                    placeholder="Asia/Karachi"
                  />
                  <datalist id="unified-sched-timezones">
                    {COMMON_TIMEZONES.map(tz => (
                      <option key={tz} value={tz} />
                    ))}
                  </datalist>
                </label>

                {form.frequency === 'custom' && (
                  <label className={labelClass}>
                    Repeat interval (minutes)
                    <input
                      type="number"
                      min="15"
                      max="525600"
                      className={`${field} tabular-nums`}
                      value={form.intervalMinutes}
                      onChange={e => patch('intervalMinutes', Number(e.target.value))}
                    />
                    <span className={hintClass}>Allowed range: 15–525,600 minutes.</span>
                  </label>
                )}

                {form.frequency !== 'specific_dates' ? (
                  <label className={labelClass}>
                    Date &amp; time
                    <input
                      type="datetime-local"
                      className={`${field} tabular-nums`}
                      value={form.scheduledAt}
                      onChange={e => patch('scheduledAt', e.target.value)}
                    />
                  </label>
                ) : (
                  <label className={`${labelClass} sm:col-span-2 lg:col-span-3`}>
                    Specific date/time list (one local YYYY-MM-DDTHH:mm per line)
                    <textarea
                      rows={3}
                      className={`${field} font-mono`}
                      value={
                        Array.isArray(form.specificDates)
                          ? form.specificDates
                              .map((v: string) => utcToZonedInput(v, form.timezone || 'Asia/Karachi'))
                              .join('\n')
                          : form.specificDates || ''
                      }
                      onChange={e => patch('specificDates', e.target.value)}
                      placeholder={'2027-01-01T09:00\n2027-01-15T09:00'}
                    />
                    <span className={hintClass}>
                      Maximum 100 dates. Each date runs once, in order, using the selected timezone.
                    </span>
                  </label>
                )}

                {showEndDateField && (
                  <label className={labelClass}>
                    End date/time (optional)
                    <input
                      type="datetime-local"
                      className={`${field} tabular-nums`}
                      value={form.endAt}
                      onChange={e => patch('endAt', e.target.value)}
                    />
                  </label>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className={labelClass}>
                    Trigger event
                    <select
                      className={field}
                      value={selectValueForEvent}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setCustomEventMode(true);
                          if (KNOWN_EVENT_KEYS.has(form.eventKey)) patch('eventKey', '');
                        } else {
                          setCustomEventMode(false);
                          patch('eventKey', val);
                        }
                      }}
                    >
                      <option value="">Select an event…</option>
                      {EVENT_KEY_GROUPS.map(group => (
                        <optgroup key={group.label} label={group.label}>
                          {group.options.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label} ({opt.value})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      <option value="__custom__">Custom event key…</option>
                    </select>
                  </label>

                  {customEventMode && (
                    <label className={labelClass}>
                      Custom event key
                      <input
                        className={`${field} font-mono`}
                        value={form.eventKey}
                        onChange={e => patch('eventKey', e.target.value)}
                        placeholder="e.g., subscription.expiring"
                      />
                    </label>
                  )}

                  <label className={labelClass}>
                    Start delay (minutes)
                    <input
                      type="number"
                      min="0"
                      max="43200"
                      className={`${field} tabular-nums`}
                      value={form.delayMinutes}
                      onChange={e => patch('delayMinutes', Number(e.target.value))}
                    />
                    <span className={hintClass}>Wait time after the event fires (0–43,200 min).</span>
                  </label>

                  <label className={labelClass}>
                    Timezone (IANA)
                    <input
                      list="unified-sched-timezones-ev"
                      className={field}
                      value={form.timezone}
                      onChange={e => patch('timezone', e.target.value)}
                      placeholder="Asia/Karachi"
                    />
                    <datalist id="unified-sched-timezones-ev">
                      {COMMON_TIMEZONES.map(tz => (
                        <option key={tz} value={tz} />
                      ))}
                    </datalist>
                    <span className={hintClass}>Used for send windows and timestamps.</span>
                  </label>
                </div>

                {/* Contextual event conditions */}
                <div className="border-t border-slate-800/80 pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Event Conditions {form.eventKey ? `for ${form.eventKey}` : '(optional)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllConditions(v => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                    >
                      <Filter className="h-3 w-3" />
                      {showAllConditions ? 'Show relevant only' : 'Show all event conditions'}
                    </button>
                  </div>

                  {hasAnyEventCondition ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {showDaysRemainingCond && (
                        <>
                          <label className={labelClass}>
                            Min days remaining
                            <input
                              type="number"
                              min="0"
                              className={`${field} tabular-nums`}
                              value={form.conditions?.minDaysRemaining ?? ''}
                              onChange={e =>
                                patchConditions(
                                  'minDaysRemaining',
                                  e.target.value === '' ? '' : Number(e.target.value),
                                )
                              }
                            />
                          </label>
                          <label className={labelClass}>
                            Max days remaining
                            <input
                              type="number"
                              min="0"
                              className={`${field} tabular-nums`}
                              value={form.conditions?.maxDaysRemaining ?? ''}
                              onChange={e =>
                                patchConditions(
                                  'maxDaysRemaining',
                                  e.target.value === '' ? '' : Number(e.target.value),
                                )
                              }
                            />
                          </label>
                        </>
                      )}
                      {showUsagePercentCond && (
                        <>
                          <label className={labelClass}>
                            Min usage %
                            <input
                              type="number"
                              min="0"
                              max="100"
                              className={`${field} tabular-nums`}
                              value={form.conditions?.minUsagePercent ?? ''}
                              onChange={e =>
                                patchConditions(
                                  'minUsagePercent',
                                  e.target.value === '' ? '' : Number(e.target.value),
                                )
                              }
                            />
                          </label>
                          <label className={labelClass}>
                            Max usage %
                            <input
                              type="number"
                              min="0"
                              max="100"
                              className={`${field} tabular-nums`}
                              value={form.conditions?.maxUsagePercent ?? ''}
                              onChange={e =>
                                patchConditions(
                                  'maxUsagePercent',
                                  e.target.value === '' ? '' : Number(e.target.value),
                                )
                              }
                            />
                          </label>
                        </>
                      )}
                      {showFeatureIdCond && (
                        <label className={`${labelClass} sm:col-span-2 lg:col-span-4`}>
                          Feature IDs condition (comma-separated)
                          <input
                            className={field}
                            value={(form.conditions?.featureIds || []).join(', ')}
                            onChange={e =>
                              patchConditions(
                                'featureIds',
                                e.target.value
                                  .split(',')
                                  .map((v: string) => v.trim())
                                  .filter(Boolean),
                              )
                            }
                            placeholder="Optional — restrict to specific feature/plan IDs"
                          />
                        </label>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Select an event above to see matching conditions (days remaining, usage %, or feature IDs).
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Collapsible Delivery Window, End Date (for event), & Batching */}
            <div className="border-t border-slate-800/80 pt-3">
              <button
                type="button"
                onClick={() => setShowTimingAdvanced(v => !v)}
                className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-slate-300 hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  Delivery window, batching &amp; advanced timing (optional)
                </span>
                {showTimingAdvanced ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {showTimingAdvanced && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className={labelClass}>
                    Daily send window start
                    <input
                      type="time"
                      className={`${field} tabular-nums`}
                      value={form.sendWindowStart || ''}
                      onChange={e => patch('sendWindowStart', e.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Daily send window end
                    <input
                      type="time"
                      className={`${field} tabular-nums`}
                      value={form.sendWindowEnd || ''}
                      onChange={e => patch('sendWindowEnd', e.target.value)}
                    />
                    <span className={hintClass}>Both times required; uses schedule timezone.</span>
                  </label>
                  <label className={labelClass}>
                    Recipients per batch (10–1000)
                    <input
                      type="number"
                      min="10"
                      max="1000"
                      className={`${field} tabular-nums`}
                      value={form.batchSize || 100}
                      onChange={e => patch('batchSize', Number(e.target.value))}
                    />
                    <span className={hintClass}>
                      Max 80,000 snapshotted per occurrence, sent in 1-minute batches. Extend End date to resume a paused cutoff safely.
                    </span>
                  </label>
                  {triggerMode === 'date' ? (
                    <label className={labelClass}>
                      Start delay (minutes)
                      <input
                        type="number"
                        min="0"
                        max="43200"
                        className={`${field} tabular-nums`}
                        value={form.delayMinutes}
                        onChange={e => patch('delayMinutes', Number(e.target.value))}
                      />
                    </label>
                  ) : (
                    <label className={labelClass}>
                      End date/time (optional)
                      <input
                        type="datetime-local"
                        className={`${field} tabular-nums`}
                        value={form.endAt}
                        onChange={e => patch('endAt', e.target.value)}
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 03. Target Audience (Progressive Disclosure) */}
          <div className={sectionClass}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="text-xs font-bold text-white">03. Target Audience</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Filter users by role, location, or membership — or target explicit user IDs.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 self-start shrink-0">
                <button
                  type="button"
                  onClick={() => handleAudienceModeSwitch('filter')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    audienceMode === 'filter'
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  Filter Audience
                </button>
                <button
                  type="button"
                  onClick={() => handleAudienceModeSwitch('users')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    audienceMode === 'users'
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Specific User IDs
                </button>
              </div>
            </div>

            {audienceMode === 'filter' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
                  <label className={labelClass}>
                    Audience role
                    <select
                      className={field}
                      value={form.audience.roles[0] || ''}
                      onChange={e => {
                        const role = e.target.value;
                        patchAudience('roles', role ? [role] : []);
                        if (role === 'Subscriber') patchAudience('includeSubscribers', true);
                      }}
                    >
                      <option value="">All users</option>
                      <option value="Candidate">Candidates</option>
                      <option value="Employer">Employers</option>
                      <option value="Subscriber">Subscribers</option>
                    </select>
                  </label>
                  <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.audience?.includeSubscribers === true}
                      onChange={e => patchAudience('includeSubscribers', e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-400 shrink-0"
                    />
                    <span>Include external subscribers (channel consent still applies)</span>
                  </label>
                </div>

                {/* Location filter group */}
                <div className="border-t border-slate-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowLocationFilters(v => !v)}
                    className="flex w-full items-center justify-between text-xs font-medium text-slate-300 hover:text-white"
                  >
                    <span>
                      Location filters (optional)
                      {(form.audience.country || form.audience.province || form.audience.city) && (
                        <span className="ml-2 text-[11px] font-normal text-indigo-300">
                          {[form.audience.country, form.audience.province, form.audience.city]
                            .filter(Boolean)
                            .join(' / ')}
                        </span>
                      )}
                    </span>
                    {showLocationFilters ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                  {showLocationFilters && (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className={labelClass}>
                        Country
                        <input
                          className={field}
                          value={form.audience.country}
                          onChange={e => patchAudience('country', e.target.value)}
                          placeholder="Blank = all countries"
                        />
                      </label>
                      {(form.audience.country || form.audience.province || form.audience.city) && (
                        <>
                          <label className={labelClass}>
                            Province
                            <input
                              className={field}
                              value={form.audience.province}
                              onChange={e => patchAudience('province', e.target.value)}
                              placeholder="Optional"
                            />
                          </label>
                          <label className={labelClass}>
                            City
                            <input
                              className={field}
                              value={form.audience.city}
                              onChange={e => patchAudience('city', e.target.value)}
                              placeholder="Optional"
                            />
                          </label>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Membership & Wallet filter group */}
                <div className="border-t border-slate-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowMembershipFilters(v => !v)}
                    className="flex w-full items-center justify-between text-xs font-medium text-slate-300 hover:text-white"
                  >
                    <span>
                      Membership &amp; wallet balance filters (optional)
                      {form.audience.membershipStatus && (
                        <span className="ml-2 text-[11px] font-normal text-indigo-300">
                          {form.audience.membershipStatus}
                        </span>
                      )}
                    </span>
                    {showMembershipFilters ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                  {showMembershipFilters && (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <label className={labelClass}>
                        Membership status
                        <select
                          className={field}
                          value={form.audience.membershipStatus || ''}
                          onChange={e => patchAudience('membershipStatus', e.target.value)}
                        >
                          <option value="">Any status</option>
                          <option value="Active">Active</option>
                          <option value="Pending">Pending</option>
                          <option value="Expiring Soon">Expiring Soon</option>
                          <option value="Expired">Expired</option>
                          <option value="Revoked">Revoked</option>
                          <option value="Unpaid">Unpaid</option>
                        </select>
                      </label>
                      <label className={labelClass}>
                        Membership tier
                        <input
                          className={field}
                          value={form.audience.membershipTier || ''}
                          onChange={e => patchAudience('membershipTier', e.target.value)}
                          placeholder="Exact tier name; blank = any"
                        />
                      </label>
                      <label className={labelClass}>
                        Min wallet balance
                        <input
                          type="number"
                          min="0"
                          className={`${field} tabular-nums`}
                          value={form.audience.minWalletBalance}
                          onChange={e =>
                            patchAudience(
                              'minWalletBalance',
                              e.target.value === '' ? '' : Number(e.target.value),
                            )
                          }
                        />
                      </label>
                      <label className={labelClass}>
                        Max wallet balance
                        <input
                          type="number"
                          min="0"
                          className={`${field} tabular-nums`}
                          value={form.audience.maxWalletBalance}
                          onChange={e =>
                            patchAudience(
                              'maxWalletBalance',
                              e.target.value === '' ? '' : Number(e.target.value),
                            )
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className={labelClass}>
                  Selected user IDs (comma-separated)
                  <textarea
                    rows={2}
                    className={`${field} font-mono`}
                    value={(form.audience.userIds || []).join(', ')}
                    onChange={e =>
                      patchAudience(
                        'userIds',
                        e.target.value
                          .split(',')
                          .map((v: string) => v.trim())
                          .filter(Boolean),
                      )
                    }
                    placeholder="user-id-1, user-id-2"
                  />
                  <span className={`${hintClass} tabular-nums`}>
                    {(form.audience.userIds || []).length} user ID(s) entered.
                  </span>
                </label>

                <label className={labelClass}>
                  Recipient permission policy
                  <select
                    className={field}
                    value={form.audience.recipientPolicy || 'consented_only'}
                    onChange={e => patchAudience('recipientPolicy', e.target.value)}
                  >
                    <option value="consented_only">Only users with channel consent ON</option>
                    <option value="all_selected">All explicitly selected users (admin override)</option>
                  </select>
                  <span className={hintClass}>
                    Admin override only applies to the explicit user IDs above; contact details and enabled gateways are still required.
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* 04. Summary, Preview & Submit */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
              <span className="font-semibold text-white">Summary:</span>
              <span>{form.channels.map((c: string) => c.toUpperCase()).join(', ') || 'No channel'}</span>
              <span aria-hidden="true">·</span>
              <span>{summaryTrigger}</span>
              <span aria-hidden="true">·</span>
              <span>{form.timezone || 'Asia/Karachi'}</span>
              <span aria-hidden="true">·</span>
              <span>{summaryAudience}</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runPreview()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors min-h-[40px]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {busy ? 'Checking…' : 'Preview Audience'}
                </button>
                {(editingId || form.title || form.message) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={resetForm}
                    className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 min-h-[40px]"
                  >
                    {editingId ? 'Cancel Edit' : 'Reset Form'}
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void submit()}
                className="rounded-lg bg-indigo-500 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-400 disabled:opacity-40 transition-colors min-h-[40px]"
              >
                {busy ? 'Saving…' : editingId ? 'Update Schedule' : 'Create Schedule'}
              </button>
            </div>
          </div>

          {preview && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-cyan-200">Read-only audience preview</div>
                  <div className="mt-0.5 text-base font-bold text-white tabular-nums">
                    {preview.matchedRecipients} matching recipients
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(preview.channels || {}).map(([channel, value]: [string, any]) => (
                  <div key={channel} className="rounded-lg border border-slate-800 bg-slate-900 p-3 tabular-nums">
                    <div className="text-xs font-bold text-white">{channel.toUpperCase()}</div>
                    <div className="mt-1.5 space-y-0.5 text-[11px]">
                      <div className="flex justify-between text-emerald-300">
                        <span>Eligible</span>
                        <span>{value.eligible}</span>
                      </div>
                      <div className="flex justify-between text-amber-300">
                        <span>Consent OFF</span>
                        <span>{value.consentOff}</span>
                      </div>
                      <div className="flex justify-between text-rose-300">
                        <span>Missing contact</span>
                        <span>{value.missingContact}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>Gateway disabled</span>
                        <span>{value.gatewayDisabled}</span>
                      </div>
                      {value.unsupported > 0 && (
                        <div className="flex justify-between text-slate-400">
                          <span>Unsupported</span>
                          <span>{value.unsupported}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {preview.note && <p className="text-[11px] text-slate-400">{preview.note}</p>}
            </div>
          )}
        </div>
      )}

      {/* ==================== SAVED SCHEDULES VIEW ==================== */}
      {panelView === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={listSearch}
                onChange={e => setListSearch(e.target.value)}
                placeholder="Search title, category, event, or channel…"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'scheduled', label: 'Scheduled' },
                { id: 'waiting_event', label: 'Waiting Event' },
                { id: 'paused', label: 'Paused' },
                { id: 'attention', label: 'Failed / Attention' },
                { id: 'completed', label: 'Completed' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setListStatusFilter(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    listStatusFilter === opt.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
            {filteredRows.map(row => {
              const statusInfo = STATUS_META[row.status] || { label: row.status, textClass: 'text-slate-300' };
              const nextLabel =
                row.status === 'waiting_event'
                  ? `Waiting for ${row.eventKey || 'event'}`
                  : row.status === 'attention_required'
                    ? 'Attention required'
                    : row.status === 'processing'
                      ? 'Processing'
                      : row.status === 'paused'
                        ? 'Paused'
                        : row.status === 'cancelled'
                          ? 'Cancelled'
                          : row.status === 'failed'
                            ? 'Failed'
                            : row.nextRunAt
                              ? new Intl.DateTimeFormat(undefined, {
                                  timeZone: row.timezone || 'Asia/Karachi',
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                }).format(new Date(row.nextRunAt))
                              : 'Completed';

              const availableActions = [
                ...(row.status === 'completed' ||
                (row.status === 'scheduled' && !row.activeOccurrenceAt) ||
                (row.status === 'waiting_event' &&
                  !row.failedOccurrence &&
                  !['scheduled', 'paused', 'processing', 'attention_required'].includes(
                    String(row.lastOccurrence?.status || ''),
                  ))
                  ? (['run'] as const)
                  : []),
                'duplicate' as const,
                ...(['scheduled', 'waiting_event'].includes(row.status) ? (['pause'] as const) : []),
                ...((row.status === 'paused' ||
                  row.status === 'cancelled' ||
                  Boolean(row.activeOccurrenceAt)) &&
                !(Number(row.lastResult?.pending || 0) > 0 && !row.activeOccurrenceAt) &&
                row.lastOccurrence?.status !== 'attention_required'
                  ? (['resume'] as const)
                  : []),
                ...(['scheduled', 'waiting_event', 'paused', 'failed', 'attention_required'].includes(row.status)
                  ? (['cancel'] as const)
                  : []),
                'delete' as const,
                ...(row.status === 'failed' || row.lastOccurrence?.status === 'failed' || row.failedOccurrence
                  ? (['retry-failed'] as const)
                  : []),
              ];

              return (
                <div
                  key={row.id}
                  className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-white">{row.title}</span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className={`text-xs font-medium ${statusInfo.textClass}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 tabular-nums">
                      <span>{nextLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{row.timezone}</span>
                      <span aria-hidden="true">·</span>
                      <span>{row.eventKey ? `Event (${row.eventKey})` : row.frequency}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(row.channels || []).join(', ').toUpperCase()}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Accepted {row.lastResult?.sent || 0} · Queued {row.lastResult?.queued || 0} · Pending{' '}
                      {row.lastResult?.pending || 0} · Missing {row.lastResult?.missingRecipients || 0} · Skipped{' '}
                      {row.lastResult?.skipped || 0} · Failed {row.lastResult?.failed || 0}
                      {row.lastResult?.retryScheduled
                        ? ' · Retry queued'
                        : row.lastResult?.retryExhausted
                          ? ' · Retry limit reached'
                          : ''}
                    </div>
                    {Object.keys(row.lastResult?.channels || {}).length > 0 && (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {Object.entries(row.lastResult?.channels || {})
                          .map(
                            ([channel, value]: [string, any]) =>
                              `${channel.toUpperCase()}: ${value.sent} accepted / ${value.queued || 0} queued / ${value.pending || 0} pending / ${value.skipped} skipped / ${value.failed} failed`,
                          )
                          .join(' · ')}
                      </div>
                    )}
                    {row.lastOccurrence && (
                      <div className="text-[11px] text-cyan-300 tabular-nums">
                        Last event occurrence: {row.lastOccurrence.status} · Accepted{' '}
                        {row.lastOccurrence.lastResult?.sent || 0} · Failed{' '}
                        {row.lastOccurrence.lastResult?.failed || 0}
                      </div>
                    )}
                    {row.failedOccurrence && row.lastOccurrence?.id !== row.failedOccurrence.id && (
                      <div className="text-[11px] text-rose-300">Earlier failed occurrence needs retry.</div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => loadRowIntoForm(row, false)}
                      className="rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                    >
                      Edit
                    </button>
                    {availableActions.map(a => (
                      <button
                        key={a}
                        type="button"
                        disabled={busy}
                        onClick={() => void action(row.id, a)}
                        className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-40 capitalize ${
                          a === 'delete'
                            ? 'border-rose-500/30 text-rose-300 hover:bg-rose-500/10'
                            : a === 'retry-failed'
                              ? 'border-amber-500/30 text-amber-300 hover:bg-amber-500/10'
                              : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        {a === 'retry-failed' ? 'Retry failed' : a}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void viewLogs(row.id)}
                      className="rounded-md border border-cyan-500/40 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-40"
                    >
                      Logs
                    </button>
                  </div>
                </div>
              );
            })}

            {!filteredRows.length && (
              <div className="p-8 text-center space-y-2">
                <p className="text-xs text-slate-400">
                  {rows.length
                    ? 'No schedules match the current search or status filter.'
                    : 'No unified schedules created yet.'}
                </p>
                {!rows.length && (
                  <button
                    type="button"
                    onClick={() => setPanelView('builder')}
                    className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                  >
                    Create First Schedule
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delivery Logs Drawer (accessible from any view when opened) */}
      {logsFor && (
        <div className="rounded-xl border border-cyan-500/30 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-cyan-200 truncate">Delivery logs · {logsFor}</h4>
            <button
              type="button"
              onClick={() => {
                setLogsFor('');
                setDeliveryLogs(null);
              }}
              className="text-xs text-slate-400 hover:text-white shrink-0"
            >
              Close
            </button>
          </div>
          {!deliveryLogs?.length ? (
            <p className="text-xs text-slate-500">No recipient delivery records.</p>
          ) : (
            <div className="max-h-72 overflow-auto divide-y divide-slate-800">
              {deliveryLogs.map((item: any) => (
                <div
                  key={item.idempotencyKey}
                  className="grid grid-cols-1 gap-1.5 py-2 text-[11px] sm:grid-cols-4 sm:gap-2 tabular-nums"
                >
                  <span className="text-slate-200 truncate">
                    {item.channel} · {item.userId}
                  </span>
                  <span className="text-slate-300">
                    {item.status === 'sent'
                      ? item.outcome === 'notification_persisted'
                        ? 'created'
                        : 'accepted'
                      : item.status}
                  </span>
                  <span className="text-slate-500">{item.provider || 'Provider pending'}</span>
                  <span className="text-rose-300 break-words">
                    {item.error || item.reason || item.outcome || ''}
                  </span>
                  {item.manualActionUrl && (
                    <a
                      href={item.manualActionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-300 underline sm:col-span-4"
                    >
                      Open provider action
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
