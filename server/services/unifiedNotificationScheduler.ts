import cron from 'node-cron';
import { randomUUID, createHash } from 'crypto';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { UserRepository, NotificationRepository, FeatureFlagsRepository } from '../db/repositories';
import { deliverChannelMessageWithDetails } from './communicationDeliveryService';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { getPublicWebsiteUrl, normalizeLegacyBrandText } from './brandIdentity';

export type SmartScheduleChannel = 'in-app' | 'email' | 'sms' | 'whatsapp';
export type SmartScheduleFrequency = 'once' | 'daily' | 'weekly' | 'monthly' | 'custom' | 'specific_dates';
export interface SmartScheduleInput {
  title: string; category: string; message: string; subject?: string;
  channels: SmartScheduleChannel[];
  audience?: { roles?: string[]; country?: string; province?: string; city?: string; userIds?: string[]; recipientPolicy?: 'consented_only' | 'all_selected'; membershipStatus?: string; membershipTier?: string; minWalletBalance?: number; maxWalletBalance?: number; includeSubscribers?: boolean };
  scheduledAt?: string; timezone?: string; frequency?: SmartScheduleFrequency; intervalMinutes?: number; specificDates?: string[];
  endAt?: string; enabled?: boolean; eventKey?: string; delayMinutes?: number; batchSize?: number;
  sendWindowStart?: string; sendWindowEnd?: string;
  conditions?: { minDaysRemaining?: number; maxDaysRemaining?: number; minUsagePercent?: number; maxUsagePercent?: number; featureIds?: string[] };
}
const COLLECTION = 'unified_notification_schedules';
const DELIVERY_COLLECTION = 'unified_notification_deliveries';
const TZ_DEFAULT = 'Asia/Karachi';
let task: ReturnType<typeof cron.schedule> | null = null;
let running = false;

function clean(value: unknown, max = 1000): string { return String(value ?? '').trim().slice(0, max); }

/** Public, crawlable detail URL used in all scheduled job notifications. */
export function buildSmartNotificationJobUrl(context: any, website = getPublicWebsiteUrl()): string {
  const identifier = clean(context?.jobSlug || context?.jobId, 180);
  return identifier ? website.replace(/\\/+$/, '') + '/jobs/' + encodeURIComponent(identifier) : '';
}
function validDate(value: unknown, field = 'scheduledAt'): string {
  const date = new Date(String(value || ''));
  if (!Number.isFinite(date.getTime())) throw new Error(field + ' must be a valid date.');
  return date.toISOString();
}
export function normalizeSmartScheduleInput(input: SmartScheduleInput) {
  const channels = Array.isArray(input.channels)
    ? [...new Set(input.channels)].filter((channel): channel is SmartScheduleChannel => ['in-app', 'email', 'sms', 'whatsapp'].includes(channel))
    : [];
  if (!clean(input.title, 120) || !clean(input.message, 5000) || !channels.length) {
    throw new Error('Title, message and at least one valid channel are required.');
  }
  const frequency = input.frequency || 'once';
  if (!['once', 'daily', 'weekly', 'monthly', 'custom', 'specific_dates'].includes(frequency)) throw new Error('Invalid recurrence.');
  const timezone = clean(input.timezone || TZ_DEFAULT, 80);
  try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date()); }
  catch { throw new Error('timezone must be a valid IANA timezone, for example Asia/Karachi.'); }
  const specificDates = Array.isArray(input.specificDates)
    ? [...new Set(input.specificDates.map(value => validDate(value, 'specificDates entry')))].sort((a, b) => Date.parse(a) - Date.parse(b))
    : [];
  if (specificDates.length > 100) throw new Error('A specific-date schedule supports a maximum of 100 dates.');
  if (frequency === 'specific_dates' && !specificDates.length) throw new Error('At least one specific date/time is required.');
  if (frequency !== 'specific_dates' && specificDates.length) throw new Error('specificDates can only be used with the specific_dates recurrence.');
  if (input.eventKey && frequency === 'specific_dates') throw new Error('Event-triggered schedules cannot use specific dates.');
  const scheduledAt = frequency === 'specific_dates' ? specificDates[0] : input.scheduledAt ? validDate(input.scheduledAt) : input.eventKey ? new Date().toISOString() : (() => { throw new Error('scheduledAt is required unless an eventKey or specific date list is selected.'); })();
  const endAt = input.endAt ? validDate(input.endAt, 'endAt') : null;
  const delayMinutes = Math.max(0, Math.min(43200, Math.floor(Number(input.delayMinutes) || 0)));
  if (endAt && Date.parse(endAt) <= Date.parse(scheduledAt) + delayMinutes * 60000) {
    throw new Error('endAt must be later than the scheduled start including its delay.');
  }
  const sendWindowStart = clean(input.sendWindowStart, 5);
  const sendWindowEnd = clean(input.sendWindowEnd, 5);
  if (Boolean(sendWindowStart) !== Boolean(sendWindowEnd) || (sendWindowStart && (
    !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(sendWindowStart) ||
    !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(sendWindowEnd) ||
    sendWindowStart === sendWindowEnd
  ))) {
    throw new Error('Send window requires both start and end times in HH:mm format.');
  }
  const conditionNumber = (value: unknown, label: string, max?: number, integer = false): number | null => {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || (max !== undefined && number > max)) {
      throw new Error(label + ' must be a valid number between 0 and ' + (max === undefined ? 'the allowed limit' : max) + '.');
    }
    return integer ? Math.floor(number) : number;
  };
  const conditions = {
    minDaysRemaining: conditionNumber(input.conditions?.minDaysRemaining, 'Minimum days remaining', 3650, true),
    maxDaysRemaining: conditionNumber(input.conditions?.maxDaysRemaining, 'Maximum days remaining', 3650, true),
    minUsagePercent: conditionNumber(input.conditions?.minUsagePercent, 'Minimum usage percent', 100),
    maxUsagePercent: conditionNumber(input.conditions?.maxUsagePercent, 'Maximum usage percent', 100),
    featureIds: Array.isArray(input.conditions?.featureIds) ? [...new Set(input.conditions!.featureIds!.map(value => clean(value, 80)).filter(Boolean))].slice(0, 50) : []
  };
  for (const [key, value] of Object.entries(conditions)) {
    if (key !== 'featureIds' && value !== null && !Number.isFinite(Number(value))) throw new Error('Event conditions must contain valid numeric values.');
  }
  if (conditions.minDaysRemaining !== null && conditions.maxDaysRemaining !== null && conditions.minDaysRemaining > conditions.maxDaysRemaining) throw new Error('Minimum days remaining cannot exceed maximum.');
  if (conditions.minUsagePercent !== null && conditions.maxUsagePercent !== null && conditions.minUsagePercent > conditions.maxUsagePercent) throw new Error('Minimum usage percent cannot exceed maximum.');
  const userIds = Array.isArray(input.audience?.userIds)
    ? [...new Set(input.audience!.userIds!.map(value => clean(value, 120)).filter(Boolean))].slice(0, 5000)
    : [];
  const recipientPolicy = input.audience?.recipientPolicy === 'all_selected' ? 'all_selected' as const : 'consented_only' as const;
  if (recipientPolicy === 'all_selected' && userIds.length === 0) {
    throw new Error('Admin override requires at least one explicitly selected user ID.');
  }
  const walletBound = (value: unknown, label: string): number | null => {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error(label + ' must be a valid non-negative number.');
    return number;
  };
  const minWalletBalance = walletBound(input.audience?.minWalletBalance, 'Minimum wallet balance');
  const maxWalletBalance = walletBound(input.audience?.maxWalletBalance, 'Maximum wallet balance');
  if (minWalletBalance !== null && maxWalletBalance !== null && minWalletBalance > maxWalletBalance) {
    throw new Error('Minimum wallet balance cannot exceed maximum wallet balance.');
  }
  return {
    title: clean(input.title, 120),
    subject: clean(input.subject || input.title, 160),
    category: clean(input.category || 'custom', 60),
    message: clean(input.message, 5000),
    channels,
    audience: {
      roles: Array.isArray(input.audience?.roles) ? input.audience!.roles!.map(value => clean(value, 60)).filter(Boolean) : [],
      country: clean(input.audience?.country, 80),
      province: clean(input.audience?.province, 80),
      city: clean(input.audience?.city, 80),
      userIds,
      recipientPolicy,
      membershipStatus: clean(input.audience?.membershipStatus, 60),
      membershipTier: clean(input.audience?.membershipTier, 80),
      minWalletBalance,
      maxWalletBalance,
      includeSubscribers: input.audience?.includeSubscribers === true
    },
    scheduledAt,
    specificDates,
    timezone,
    frequency,
    intervalMinutes: Math.max(15, Math.min(525600, Math.floor(Number(input.intervalMinutes) || 1440))),
    batchSize: Math.max(10, Math.min(1000, Math.floor(Number(input.batchSize) || 100))),
    endAt,
    enabled: input.enabled !== false,
    eventKey: clean(input.eventKey, 120),
    delayMinutes,
    sendWindowStart, sendWindowEnd, conditions
  };
}
function roleAliases(value: unknown): string[] {
  const role = clean(value, 60).toLowerCase();
  if (['candidate', 'job seeker', 'jobseeker'].includes(role)) return ['candidate', 'job seeker', 'jobseeker'];
  if (['employer', 'recruiter', 'company'].includes(role)) return ['employer', 'recruiter', 'company'];
  return [role];
}
export function matchesSmartScheduleAudience(user: any, audience: any): boolean {
  if (audience.userIds?.length && !audience.userIds.includes(String(user.id)) && !audience.userIds.includes(String(user.sourceId || ''))) return false;
  if (audience.roles?.length) {
    const actualRoles = roleAliases(user.role || 'Candidate');
    if (!audience.roles.some((role: string) => roleAliases(role).some(alias => actualRoles.includes(alias)))) return false;
  }
  const membershipStatus = String(user.membershipStatus || user.status || '').toLowerCase();
  if (user.isSubscriber && !audience.membershipStatus && membershipStatus !== 'active') return false;
  if (audience.membershipStatus && membershipStatus !== audience.membershipStatus.toLowerCase()) return false;
  const tier = String(user.membershipTier || user.membershipTierName || user.membershipPlan || user.plan || '').toLowerCase();
  if (audience.membershipTier && tier !== audience.membershipTier.toLowerCase()) return false;
  const wallet = Number(user.walletBalance || 0);
  if (audience.minWalletBalance !== null && audience.minWalletBalance !== undefined && wallet < Number(audience.minWalletBalance)) return false;
  if (audience.maxWalletBalance !== null && audience.maxWalletBalance !== undefined && wallet > Number(audience.maxWalletBalance)) return false;
  for (const key of ['country', 'province', 'city']) {
    if (audience[key]) {
      const actual = clean(user[key] || (key === 'country' ? user.countryName : ''), 80);
      if (actual.toLowerCase() !== audience[key].toLowerCase()) return false;
    }
  }
  return true;
}
function render(template: string, user: any, context: any = {}): string {
  const website = getPublicWebsiteUrl();
  return normalizeLegacyBrandText(template
    .replace(/\{\{\s*(candidate_name|user_name)\s*\}\}/gi, clean(user.name || 'User', 120))
    .replace(/\{\{\s*website_url\s*\}\}/gi, website)
    .replace(/\{\{\s*user_email\s*\}\}/gi, clean(user.email, 180))
    .replace(/\{\{\s*job_title\s*\}\}/gi, clean(context.jobTitle, 180))
    .replace(/\{\{\s*job_company\s*\}\}/gi, clean(context.jobCompany, 180))
    .replace(/\{\{\s*job_location\s*\}\}/gi, clean(context.jobLocation, 180))
    .replace(/\{\{\s*job_link\s*\}\}/gi, buildSmartNotificationJobUrl(context, website))
    .replace(/\{\{\s*job_id\s*\}\}/gi, clean(context.jobId, 120))
    .replace(/\{\{\s*days_remaining\s*\}\}/gi, context.daysRemaining === undefined ? '' : String(context.daysRemaining))
    .replace(/\{\{\s*expiry_date\s*\}\}/gi, clean(context.expiryDate, 40))
    .replace(/\{\{\s*feature_id\s*\}\}/gi, clean(context.featureId, 80))
    .replace(/\{\{\s*usage_percent\s*\}\}/gi, context.usagePercent === undefined ? '' : String(context.usagePercent)));
}
function zonedParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value || 0);
  return { year: value('year'), month: value('month'), day: value('day'), hour: value('hour'), minute: value('minute'), second: value('second') };
}
function recipientCreatedAtMs(user: any, timezone: string): number | null {
  const raw = String(user?.createdAt || user?.subscribedAt || '').trim();
  if (!raw) return null;
  const local = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (local && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)) {
    return zonedLocalToUtc({
      year: Number(local[1]), month: Number(local[2]), day: Number(local[3]),
      hour: Number(local[4] || 0), minute: Number(local[5] || 0), second: Number(local[6] || 0)
    }, timezone).getTime();
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}
function zonedLocalToUtc(parts: {year:number;month:number;day:number;hour:number;minute:number;second:number}, timezone: string): Date {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const actual = zonedParts(new Date(guess), timezone);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const delta = target - represented;
    if (!delta) break;
    guess += delta;
  }
  return new Date(guess);
}
export function matchesSmartScheduleEventConditions(conditions: any = {}, context: any = {}): boolean {
  const checks: Array<[string, string, 'min' | 'max']> = [
    ['minDaysRemaining', 'daysRemaining', 'min'], ['maxDaysRemaining', 'daysRemaining', 'max'],
    ['minUsagePercent', 'usagePercent', 'min'], ['maxUsagePercent', 'usagePercent', 'max']
  ];
  for (const [conditionKey, contextKey, direction] of checks) {
    const bound = conditions?.[conditionKey];
    if (bound === null || bound === undefined || bound === '') continue;
    const actual = Number(context?.[contextKey]);
    if (!Number.isFinite(actual)) return false;
    if (direction === 'min' && actual < Number(bound)) return false;
    if (direction === 'max' && actual > Number(bound)) return false;
  }
  const featureIds = Array.isArray(conditions?.featureIds) ? conditions.featureIds : [];
  if (featureIds.length && !featureIds.includes(String(context?.featureId || ''))) return false;
  return true;
}
export function nextSmartScheduleWindowDate(value: string, timezone: string, start?: string, end?: string): string {
  if (!start || !end) return new Date(value).toISOString();
  const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const endMinutes = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  const local = zonedParts(new Date(value), timezone);
  const currentMinutes = local.hour * 60 + local.minute;
  const overnight = startMinutes > endMinutes;
  const inside = overnight ? currentMinutes >= startMinutes || currentMinutes < endMinutes
    : currentMinutes >= startMinutes && currentMinutes < endMinutes;
  if (inside) return new Date(value).toISOString();
  let day = local.day;
  let month = local.month;
  let year = local.year;
  if (!overnight && currentMinutes >= endMinutes) {
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear(); month = next.getUTCMonth() + 1; day = next.getUTCDate();
  }
  return zonedLocalToUtc({ year, month, day, hour: Math.floor(startMinutes / 60), minute: startMinutes % 60, second: 0 }, timezone).toISOString();
}
export function nextSmartScheduleDate(current: string, frequency: string, interval: number, timezone = TZ_DEFAULT, anchorDay?: number, anchorLastDay = false, specificDates?: string[]): string | null {
  if (frequency === 'once') return null;
  if (frequency === 'specific_dates') return Array.isArray(specificDates) ? specificDates.find(value => Date.parse(value) > Date.parse(current)) || null : null;
  const source = new Date(current);
  if (frequency === 'custom') return new Date(source.getTime() + interval * 60000).toISOString();
  const local = zonedParts(source, timezone);
  const calendarDay = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (frequency === 'daily') calendarDay.setUTCDate(calendarDay.getUTCDate() + 1);
  else if (frequency === 'weekly') calendarDay.setUTCDate(calendarDay.getUTCDate() + 7);
  else if (frequency === 'monthly') {
    const wantedDay = anchorLastDay ? 31 : Math.max(1, Math.min(31, Number(anchorDay) || local.day));
    calendarDay.setUTCDate(1);
    calendarDay.setUTCMonth(calendarDay.getUTCMonth() + 1);
    calendarDay.setUTCDate(Math.min(wantedDay, new Date(Date.UTC(calendarDay.getUTCFullYear(), calendarDay.getUTCMonth() + 1, 0)).getUTCDate()));
  }
  return zonedLocalToUtc({
    year: calendarDay.getUTCFullYear(), month: calendarDay.getUTCMonth() + 1, day: calendarDay.getUTCDate(),
    hour: local.hour, minute: local.minute, second: local.second
  }, timezone).toISOString();
}
async function collection() {
  if (!isMongoConfigured()) throw new Error('MongoDB is not configured.');
  const db = await getMongoDb();
  const schedules = db.collection(COLLECTION);
  const deliveries = db.collection(DELIVERY_COLLECTION);
  await deliveries.createIndex({ idempotencyKey: 1 }, { unique: true });
  await deliveries.createIndex({ scheduleId: 1, updatedAt: -1 });
  await schedules.createIndex({ id: 1 }, { unique: true });
  await schedules.createIndex({ status: 1, nextRunAt: 1, leaseUntil: 1 });
  await schedules.createIndex({ eventKey: 1, status: 1 });
  await schedules.createIndex({ parentScheduleId: 1, updatedAt: -1 });
  return schedules;
}
export async function listUnifiedDeliveryLogs(scheduleId: string, limit = 200) {
  const coll = (await getMongoDb()).collection(DELIVERY_COLLECTION);
  return coll.find({ $or: [{ scheduleId }, { parentScheduleId: scheduleId }] }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } })
    .sort({ updatedAt: -1 }).limit(Math.max(1, Math.min(500, limit))).toArray();
}
export async function listUnifiedSchedules(limit = 200) {
  const schedules = await collection();
  const rows = await schedules.find({ parentScheduleId: { $exists: false } }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } })
    .sort({ updatedAt: -1 }).limit(Math.max(1, Math.min(500, limit))).toArray();
  const ids = rows.map((row: any) => String(row.id));
  if (!ids.length) return rows;
  const occurrences = await schedules.aggregate([
    { $match: { parentScheduleId: { $in: ids } } },
    { $sort: { updatedAt: -1 } },
    { $group: {
      _id: '$parentScheduleId',
      occurrence: { $first: {
        id: '$id', parentScheduleId: '$parentScheduleId', status: '$status',
        updatedAt: '$updatedAt', lastRunAt: '$lastRunAt', lastResult: '$lastResult'
      } }
    } }
  ]).toArray();
  const latestByParent = new Map<string, any>(occurrences.map((entry: any) => [String(entry._id), entry.occurrence]));
  const failedOccurrences = await schedules.aggregate([
    { $match: { parentScheduleId: { $in: ids }, status: 'failed' } },
    { $sort: { updatedAt: -1 } },
    { $group: { _id: '$parentScheduleId', occurrence: { $first: {
      id: '$id', status: '$status', updatedAt: '$updatedAt', lastResult: '$lastResult'
    } } } }
  ]).toArray();
  const failedByParent = new Map<string, any>(failedOccurrences.map((entry: any) => [String(entry._id), entry.occurrence]));
  return rows.map((row: any) => ({
    ...row,
    ...(latestByParent.has(String(row.id)) ? { lastOccurrence: latestByParent.get(String(row.id)) } : {}),
    ...(failedByParent.has(String(row.id)) ? { failedOccurrence: failedByParent.get(String(row.id)) } : {})
  }));
}
export async function previewUnifiedSchedule(input: SmartScheduleInput) {
  const data = normalizeSmartScheduleInput(input);
  const flags = await FeatureFlagsRepository.getFlags();
  const [users, subscribers] = await Promise.all([
    UserRepository.getAllAsync(),
    data.audience.includeSubscribers ? SubscriberRepository.getAllSubscribers() : Promise.resolve([])
  ]);
  const recipients = [
    ...(users || []),
    ...(subscribers || []).map((subscriber: any) => ({
      ...subscriber, id: 'subscriber:' + String(subscriber.id),
      sourceId: String(subscriber.id), role: 'Subscriber', isSubscriber: true
    }))
  ];
  const matched = recipients.filter(user => user?.id && matchesSmartScheduleAudience(user, data.audience));
  if (matched.length > 80000) throw new Error('Audience exceeds the safe 80,000-recipient preview limit. Narrow the filters.');
  const channels: Record<string, any> = {};
  for (const channel of data.channels) {
    const stats = { eligible: 0, consentOff: 0, missingContact: 0, gatewayDisabled: 0, unsupported: 0 };
    for (const user of matched) {
      if (channel === 'in-app' && user.isSubscriber) { stats.unsupported++; continue; }
      const enabled = channel === 'in-app' ? true : channel === 'email' ? flags.enableEmailAlerts === true
        : channel === 'sms' ? flags.enableSmsAlerts === true : flags.enableWhatsAppAlerts === true;
      const contact = channel === 'in-app' ? true : channel === 'email' ? Boolean(user.email)
        : channel === 'sms' ? Boolean(user.phone || user.phoneNumber)
        : Boolean(user.whatsappNumber || user.phone || user.phoneNumber);
      const consent = user.isSubscriber
        ? (channel === 'email' ? user.emailEnabled === true : channel === 'sms' ? user.smsEnabled === true : channel === 'whatsapp' ? user.whatsappEnabled === true : true)
        : (channel === 'email' ? hasEmailBroadcastConsent(user) : channel === 'sms' ? hasSmsBroadcastConsent(user) : channel === 'whatsapp' ? hasWhatsAppBroadcastConsent(user) : true);
      const override = data.audience.recipientPolicy === 'all_selected' &&
        (data.audience.userIds.includes(String(user.id)) || data.audience.userIds.includes(String(user.sourceId || '')));
      if (!enabled) stats.gatewayDisabled++;
      else if (!contact) stats.missingContact++;
      else if (!consent && !override) stats.consentOff++;
      else stats.eligible++;
    }
    channels[channel] = stats;
  }
  return {
    matchedRecipients: matched.length,
    selectedIdsOnly: data.audience.userIds.length > 0,
    recipientPolicy: data.audience.recipientPolicy,
    channels,
    previewOnly: true,
    note: 'Preview is read-only. Counts can change before the scheduled dispatch; actual sends re-check channel flags, consent and contact details.'
  };
}

export async function createUnifiedSchedule(input: SmartScheduleInput, actor = 'Administrator') {
  const data = normalizeSmartScheduleInput(input);
  const now = new Date().toISOString();
  const id = 'uns-' + randomUUID();
  const doc = {
    id, ...data,
    status: !data.enabled ? 'paused' : data.eventKey ? 'waiting_event' : 'scheduled',
    nextRunAt: data.eventKey ? null : new Date(Date.parse(data.scheduledAt) + data.delayMinutes * 60000).toISOString(),
    recurrenceAnchorDay: zonedParts(new Date(data.scheduledAt), data.timezone).day,
    recurrenceAnchorLastDay: zonedParts(new Date(data.scheduledAt), data.timezone).day === new Date(Date.UTC(zonedParts(new Date(data.scheduledAt), data.timezone).year, zonedParts(new Date(data.scheduledAt), data.timezone).month, 0)).getUTCDate(),
    runCount: 0, batchOffset: 0, retryCount: 0, activeOccurrenceAt: null, createdAt: now, updatedAt: now, createdBy: clean(actor, 160),
    lastRunAt: null, lastResult: null
  };
  await (await collection()).insertOne(doc as any);
  return doc;
}
export async function updateUnifiedSchedule(id: string, input: Partial<SmartScheduleInput>) {
  const schedules = await collection();
  const old = await schedules.findOne({ id } as any);
  if (!old) return null;
  const data = normalizeSmartScheduleInput({
    ...old, ...input,
    scheduledAt: input.scheduledAt || old.scheduledAt,
    channels: input.channels || old.channels
  } as SmartScheduleInput);
  if (old.status === 'processing') throw new Error('This schedule is currently processing. Edit it after the active batch finishes.');
  const eventKeyChanged = String(data.eventKey || '') !== String(old.eventKey || '');
  const waitingForEvent = Boolean(data.eventKey) &&
    (eventKeyChanged || old.status === 'waiting_event' || old.status === 'paused' && !old.lastResult?.note);
  const scheduleTimeChanged = (Boolean(input.scheduledAt) && Date.parse(data.scheduledAt) !== Date.parse(String(old.scheduledAt || ''))) || JSON.stringify(data.specificDates || []) !== JSON.stringify(old.specificDates || []);
  const unchangedExceptEndDate = data.title === old.title && data.subject === old.subject && data.category === old.category &&
    data.message === old.message && JSON.stringify(data.channels) === JSON.stringify(old.channels) &&
    JSON.stringify(data.audience) === JSON.stringify(old.audience) && data.timezone === old.timezone &&
    data.frequency === old.frequency && data.intervalMinutes === old.intervalMinutes && JSON.stringify(data.specificDates || []) === JSON.stringify(old.specificDates || []) && data.batchSize === old.batchSize &&
    data.enabled === old.enabled && data.eventKey === old.eventKey && data.delayMinutes === old.delayMinutes &&
    data.sendWindowStart === old.sendWindowStart && data.sendWindowEnd === old.sendWindowEnd &&
    JSON.stringify(data.conditions) === JSON.stringify(old.conditions) && !scheduleTimeChanged;
  const shouldContinueCutoff = Boolean(old.lastResult?.cutoffExpired) && Number(old.lastResult?.pending || 0) === 0 &&
    Boolean(old.activeOccurrenceAt) && unchangedExceptEndDate && Boolean(data.endAt) &&
    Date.parse(data.endAt) > Date.now() && (!old.endAt || Date.parse(data.endAt) > Date.parse(old.endAt));
  if (old.activeOccurrenceAt && !shouldContinueCutoff) {
    throw new Error('This occurrence has already started. Let its batches finish, or cancel and duplicate the schedule before changing its content or audience.');
  }
  if (scheduleTimeChanged && (Number(old.lastResult?.pending || 0) > 0 || ['failed', 'attention_required'].includes(String(old.status)) &&
      (Number(old.lastResult?.sent || 0) > 0 || Number(old.lastResult?.queued || 0) > 0))) {
    throw new Error('This schedule has partial or uncertain deliveries. Duplicate it for a new run instead of replaying the same recipients.');
  }
  const shouldRequeue = !shouldContinueCutoff && (scheduleTimeChanged || Boolean(old.eventKey) && !data.eventKey && ['waiting_event', 'paused'].includes(String(old.status)) ||
    (['completed', 'failed', 'attention_required', 'cancelled'].includes(String(old.status)) && scheduleTimeChanged));
  const nextRunAt = waitingForEvent ? null
    : shouldContinueCutoff ? new Date().toISOString()
    : shouldRequeue ? new Date(Date.parse(data.scheduledAt) + data.delayMinutes * 60000).toISOString()
    : old.nextRunAt;
  const status = !data.enabled ? 'paused'
    : waitingForEvent ? 'waiting_event'
    : shouldContinueCutoff || shouldRequeue || old.status === 'paused' || old.status === 'waiting_event' ? 'scheduled'
    : old.status;
  await schedules.updateOne({ id } as any, {
    $set: {
      ...data, nextRunAt, status,
      ...(shouldRequeue ? { batchOffset: 0, retryCount: 0, activeOccurrenceAt: null, recurrenceAnchorDay: zonedParts(new Date(data.scheduledAt), data.timezone).day, recurrenceAnchorLastDay: zonedParts(new Date(data.scheduledAt), data.timezone).day === new Date(Date.UTC(zonedParts(new Date(data.scheduledAt), data.timezone).year, zonedParts(new Date(data.scheduledAt), data.timezone).month, 0)).getUTCDate() } : {}),
      updatedAt: new Date().toISOString()
    }
  });
  return schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } });
}
export async function controlUnifiedSchedule(id: string, action: 'pause'|'resume'|'cancel'|'delete'|'run'|'retry-failed') {
  const schedules = await collection();
  const row = await schedules.findOne({ id } as any);
  if (!row) return null;
  if (row.status === 'processing') throw new Error('This schedule is currently processing. Try again after the active batch finishes.');
  if (action === 'pause' && !['scheduled', 'waiting_event', 'paused'].includes(String(row.status))) {
    throw new Error('Only scheduled or event-waiting schedules can be paused. Completed or failed schedules should be reviewed, retried, cancelled or deleted.');
  }
  if (action === 'resume' && row.status === 'paused' && !row.eventKey && !row.activeOccurrenceAt && !row.nextRunAt && Number(row.lastResult?.pending || 0) > 0) {
    throw new Error('This paused schedule contains an uncertain delivery outcome. Review its delivery logs; automatic replay is blocked.');
  }
  if (action === 'run' && row.activeOccurrenceAt) {
    throw new Error('This occurrence has already started. Use Resume to continue its remaining batches; Run Now is blocked to prevent duplicate recipients.');
  }
  if ((action === 'run' || action === 'retry-failed') && Number(row.lastResult?.pending || 0) > 0) {
    throw new Error('This schedule has an uncertain delivery outcome. Review delivery logs before running it again to avoid duplicate messages.');
  }
  if (['run', 'resume'].includes(action) && ['failed', 'attention_required'].includes(String(row.status)) &&
      (Number(row.lastResult?.sent || 0) > 0 || Number(row.lastResult?.queued || 0) > 0 || Number(row.lastResult?.pending || 0) > 0)) {
    throw new Error('This schedule has partial or uncertain deliveries. Review recipient delivery logs before creating a new run; automatic replay is blocked to prevent duplicate messages.');
  }
  const children = await schedules.find({ parentScheduleId: id } as any).sort({ updatedAt: -1 }).toArray();
  if (action === 'run' && row.eventKey && children.some((child: any) => ['scheduled', 'paused'].includes(String(child.status)) || Boolean(child.activeOccurrenceAt))) {
    throw new Error('A previous event occurrence is still scheduled or paused. Resume or cancel it before creating another occurrence.');
  }
  if (children.some((child: any) => child.status === 'processing')) {
    throw new Error('A triggered event occurrence is currently processing. Try again after its active batch finishes.');
  }
  if ((action === 'run' || action === 'resume') && children.some((child: any) => child.status === 'attention_required' || (Number(child.lastResult?.pending || 0) > 0 && !child.activeOccurrenceAt))) {
    throw new Error('A triggered event occurrence has an uncertain provider outcome. Review its delivery logs before running or resuming this event template.');
  }
  const now = new Date().toISOString();
  if (action === 'retry-failed') {
    if (row.eventKey) {
      const failedOccurrence = children.find((child: any) => child.status === 'failed') || null;
      if (!failedOccurrence) throw new Error('No latest failed event occurrence is available to retry.');
      if (Number(failedOccurrence.lastResult?.pending || 0) > 0) throw new Error('This occurrence has uncertain deliveries. Review its logs before retrying.');
      const occurrenceAt = failedOccurrence.lastResult?.occurrence || failedOccurrence.activeOccurrenceAt || failedOccurrence.scheduledAt;
      await (await getMongoDb()).collection(DELIVERY_COLLECTION).updateMany({ scheduleId: failedOccurrence.id, occurrence: occurrenceAt, status: 'failed' }, {
        $set: { attempts: 0, updatedAt: now, error: 'Manual retry requested by administrator.' }
      });
      await schedules.updateOne({ id } as any, { $set: { status: 'waiting_event', enabled: true, updatedAt: now } });
      await schedules.updateOne({ id: failedOccurrence.id, status: 'failed' } as any, {
        $set: { status: 'scheduled', enabled: true, nextRunAt: now, batchOffset: 0, retryCount: 0, activeOccurrenceAt: occurrenceAt, updatedAt: now },
        $unset: { leaseUntil: '', leaseToken: '' }
      });
      return { ...(await schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } })), retriedOccurrence: failedOccurrence.id };
    }
    if (!['failed', 'attention_required'].includes(String(row.status)) || !row.lastResult?.occurrence) {
      throw new Error('This schedule has no failed occurrence to retry.');
    }
    await (await getMongoDb()).collection(DELIVERY_COLLECTION).updateMany({
      scheduleId: id, occurrence: row.lastResult.occurrence, status: 'failed'
    }, { $set: { attempts: 0, updatedAt: now, error: 'Manual retry requested by administrator.' } });
    await schedules.updateOne({ id } as any, {
      $set: { status: 'scheduled', enabled: true, nextRunAt: now, batchOffset: 0, retryCount: 0, activeOccurrenceAt: row.lastResult.occurrence, updatedAt: now },
      $unset: { leaseUntil: '', leaseToken: '' }
    });
    return schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } });
  }
  if (action === 'run' && row.eventKey) {
    const failedOccurrence = children.find((child: any) => child.status === 'failed') || null;
    if (failedOccurrence) {
      const occurrenceAt = failedOccurrence.lastResult?.occurrence || failedOccurrence.activeOccurrenceAt || failedOccurrence.scheduledAt;
      await schedules.updateOne({ id } as any, { $set: { status: 'waiting_event', enabled: true, updatedAt: now } });
      await (await getMongoDb()).collection(DELIVERY_COLLECTION).updateMany({ scheduleId: failedOccurrence.id, status: 'failed' }, {
        $set: { attempts: 0, updatedAt: now, error: 'Manual retry requested by administrator.' }
      });
      await schedules.updateOne({ id: failedOccurrence.id, status: 'failed' } as any, {
        $set: {
          status: 'scheduled', enabled: true, nextRunAt: now, batchOffset: 0, retryCount: 0,
          activeOccurrenceAt: occurrenceAt, updatedAt: now
        },
        $unset: { leaseUntil: '', leaseToken: '' }
      });
      return { ...(await schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } })), manualRetry: failedOccurrence.id };
    }
    await schedules.updateOne({ id } as any, {
      $set: { status: 'waiting_event', enabled: true, updatedAt: now }
    });
    const manualEvent = await triggerUnifiedEvent(row.eventKey, { eventId: 'manual-run:' + randomUUID() });
    return { ...(await schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } })), manualRun: manualEvent };
  }
  if (action === 'delete') {
    await schedules.deleteMany({ $or: [{ id }, { parentScheduleId: id }] } as any);
    await (await getMongoDb()).collection(DELIVERY_COLLECTION).deleteMany({ $or: [{ scheduleId: id }, { parentScheduleId: id }] } as any);
    return { id, deleted: true, deletedOccurrences: children.length };
  }
  const status = action === 'pause' ? 'paused'
    : action === 'resume' ? (row.eventKey && Number(row.runCount || 0) === 0 && !row.lastResult?.note ? 'waiting_event' : 'scheduled')
    : action === 'cancel' ? 'cancelled'
    : action === 'run' ? 'scheduled' : row.status;
  const forceRun = action === 'run';
  const resumeCompleted = action === 'resume' && !row.eventKey && ['completed', 'failed', 'attention_required', 'cancelled'].includes(String(row.status)) && !row.nextRunAt;
  const retryFailedOccurrence = (forceRun || action === 'resume') && ['failed', 'attention_required'].includes(String(row.status)) && Boolean(row.lastResult?.occurrence);
  if (retryFailedOccurrence && !row.eventKey) {
    await (await getMongoDb()).collection(DELIVERY_COLLECTION).updateMany({
      scheduleId: id, occurrence: row.lastResult.occurrence, status: 'failed'
    }, { $set: { attempts: 0, updatedAt: now, error: 'Administrator resumed failed occurrence.' } });
  }
  await schedules.updateOne({ id } as any, {
    $set: {
      status,
      ...(action === 'pause' || action === 'cancel' ? { enabled: false } : action === 'resume' || action === 'run' ? { enabled: true } : {}),
      ...(forceRun ? {
        nextRunAt: now, batchOffset: 0, retryCount: 0,
        activeOccurrenceAt: retryFailedOccurrence ? row.lastResult.occurrence : null
      } : {}),
      ...(resumeCompleted ? {
        nextRunAt: now,
        ...(retryFailedOccurrence ? { batchOffset: 0, retryCount: 0, activeOccurrenceAt: row.lastResult.occurrence } : {})
      } : {}),
      updatedAt: now
    },
    $unset: forceRun ? { leaseUntil: '', leaseToken: '' } : {}
  });
  if (action === 'pause') {
    await schedules.updateMany({ parentScheduleId: id, status: { $in: ['scheduled', 'paused', 'waiting_event'] } } as any, {
      $set: { status: 'paused', enabled: false, updatedAt: now }
    });
  } else if (action === 'cancel') {
    await schedules.updateMany({ parentScheduleId: id, status: { $in: ['scheduled', 'paused', 'waiting_event', 'attention_required'] } } as any, {
      $set: { status: 'cancelled', enabled: false, updatedAt: now }
    });
  } else if (action === 'resume') {
    await schedules.updateMany({ parentScheduleId: id, status: 'paused' } as any, {
      $set: { status: 'scheduled', enabled: true, updatedAt: now, nextRunAt: now }
    });
  }
  return schedules.findOne({ id }, { projection: { _id: 0, recipientSnapshot: 0, recipientSnapshotOccurrence: 0, recipientSnapshotCreatedAt: 0 } });
}
async function claimScheduledDelivery(key: string, row: any, user: any, channel: SmartScheduleChannel) {
  const coll = (await getMongoDb()).collection(DELIVERY_COLLECTION);
  const now = new Date();
  try {
    await coll.updateOne({ idempotencyKey: key }, {
      $setOnInsert: {
        idempotencyKey: key, scheduleId: row.id, parentScheduleId: row.parentScheduleId || row.id, occurrence: String(row.activeOccurrenceAt || row.nextRunAt || row.scheduledAt), userId: String(user.id), channel,
        status: 'pending', attempts: 0, createdAt: now.toISOString(), updatedAt: now.toISOString()
      }
    }, { upsert: true });
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
  }
  await coll.updateOne({ idempotencyKey: key, status: 'processing', leaseUntil: { $lte: now.toISOString() } }, {
    $set: { status: 'unknown', error: 'Delivery outcome is uncertain after worker lease expiry; automatic resend was blocked to prevent duplicates.', updatedAt: now.toISOString() },
    $unset: { leaseUntil: '' }
  });
  const raw = await coll.findOneAndUpdate({
    idempotencyKey: key,
    status: { $in: ['pending', 'failed'] },
    attempts: { $lt: 6 }
  }, {
    $set: { status: 'processing', leaseUntil: new Date(now.getTime() + 30 * 60000).toISOString(), updatedAt: now.toISOString() },
    $inc: { attempts: 1 }
  }, { returnDocument: 'after' });
  return raw && 'value' in (raw as any) ? (raw as any).value : raw;
}
async function finishScheduledDelivery(key: string, status: 'sent' | 'queued' | 'failed' | 'unknown' | 'skipped', details: Record<string, any> = {}) {
  const coll = (await getMongoDb()).collection(DELIVERY_COLLECTION);
  await coll.updateOne({ idempotencyKey: key, status: 'processing' }, {
    $set: { status, ...details, updatedAt: new Date().toISOString() },
    $unset: { leaseUntil: '' }
  });
}
async function recordSkippedScheduledDelivery(key: string, row: any, user: any, channel: SmartScheduleChannel, reason: string): Promise<boolean> {
  const claim = await claimScheduledDelivery(key, row, user, channel);
  if (!claim) return false;
  await finishScheduledDelivery(key, 'skipped', { reason: clean(reason, 220), outcome: 'not_sent' });
  return true;
}
async function dispatch(row: any) {
  const flags = await FeatureFlagsRepository.getFlags();
  const eventContext = row.eventContext || {};
  const occurrence = String(row.activeOccurrenceAt || (Number(row.retryCount || 0) > 0 && row.lastResult?.occurrence ? row.lastResult.occurrence : row.nextRunAt || row.scheduledAt || row.id));
  const occurrenceMs = Date.parse(occurrence);
  let recipientSnapshot: string[] | null = row.recipientSnapshotOccurrence === occurrence && Array.isArray(row.recipientSnapshot)
    ? row.recipientSnapshot.map((id: any) => String(id)) : null;
  if (!recipientSnapshot) {
    const [users, subscribers] = await Promise.all([
      UserRepository.getAllAsync(),
      row.audience?.includeSubscribers ? SubscriberRepository.getAllSubscribers() : Promise.resolve([])
    ]);
    const allRecipients = [
      ...(users || []),
      ...(subscribers || []).map((subscriber: any) => ({ ...subscriber, id: 'subscriber:' + String(subscriber.id), sourceId: String(subscriber.id), role: 'Subscriber', isSubscriber: true }))
    ];
    const matchedUsers = allRecipients
      .filter(user => user?.id && (!eventContext.userId || String(user.id) === String(eventContext.userId) || String(user.sourceId || '') === String(eventContext.userId)) &&
        (recipientCreatedAtMs(user, row.timezone || TZ_DEFAULT) === null || !Number.isFinite(occurrenceMs) || Number(recipientCreatedAtMs(user, row.timezone || TZ_DEFAULT)) <= occurrenceMs) &&
        matchesSmartScheduleAudience(user, row.audience || {}))
      .sort((a, b) => String(a.createdAt || a.subscribedAt || '').localeCompare(String(b.createdAt || b.subscribedAt || '')) || String(a.id).localeCompare(String(b.id)));
    if (matchedUsers.length > 80000) throw new Error('This audience exceeds the safe 80,000-recipient snapshot limit. Narrow the audience or split it into smaller schedules.');
    recipientSnapshot = matchedUsers.map(user => String(user.id));
    await (await collection()).updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken } as any, {
      $set: { recipientSnapshot, recipientSnapshotOccurrence: occurrence, recipientSnapshotCreatedAt: new Date().toISOString() }
    });
    row.recipientSnapshot = recipientSnapshot;
    row.recipientSnapshotOccurrence = occurrence;
  }
  const offset = Math.max(0, Number(row.batchOffset || 0));
  const batchSize = Math.max(10, Math.min(1000, Number(row.batchSize) || 100));
  const batchIds = recipientSnapshot.slice(offset, offset + batchSize);
  const [batchUsers, batchSubscribers] = await Promise.all([
    UserRepository.getByIdsAsync(batchIds),
    row.audience?.includeSubscribers ? SubscriberRepository.getAllSubscribers() : Promise.resolve([])
  ]);
  const batchUserMap = new Map((batchUsers || []).filter((user: any) => user?.id).map((user: any) => [String(user.id), user]));
  for (const subscriber of batchSubscribers || []) {
    const subscriberId = subscriber?.id ? 'subscriber:' + String(subscriber.id) : '';
    if (subscriberId && batchIds.includes(subscriberId) && !batchUserMap.has(subscriberId)) {
      batchUserMap.set(subscriberId, { ...subscriber, id: subscriberId, sourceId: String(subscriber.id), role: 'Subscriber', isSubscriber: true });
    }
  }
  const batchUsersResolved = batchIds.map(id => batchUserMap.get(id)).filter(Boolean) as any[];
  const missingRecipients = batchIds.length - batchUsersResolved.length;
  let sent = 0, skipped = 0, failed = 0, deduplicated = 0;
  const channels: Record<string, {sent:number;queued:number;skipped:number;failed:number}> = {};
  for (const user of batchUsersResolved) {
    const subject = render(row.subject || row.title, user, eventContext);
    const message = render(row.message, user, eventContext);
    for (const channel of row.channels as SmartScheduleChannel[]) {
      const stats = channels[channel] || (channels[channel] = { sent: 0, queued: 0, skipped: 0, failed: 0 });
      const idempotencyKey = row.id + ':' + occurrence + ':' + user.id + ':' + channel;
      if (channel === 'in-app' && user.isSubscriber) {
        try { if (await recordSkippedScheduledDelivery(idempotencyKey, row, user, channel, 'In-app notifications are unavailable for external subscriber records.')) { skipped++; stats.skipped++; } else deduplicated++; }
        catch { failed++; stats.failed++; }
        continue;
      }
      if (channel === 'in-app') {
        let inAppClaim: any = null;
        try {
          inAppClaim = await claimScheduledDelivery(idempotencyKey, row, user, channel);
          if (!inAppClaim) { deduplicated++; continue; }
          await NotificationRepository.createAsync({
            userId: String(user.id), title: subject, message, type: 'info', channel: 'in-app',
            eventId: idempotencyKey, idempotencyKey,
            metadata: { scheduleId: row.id, parentScheduleId: row.parentScheduleId || row.id, category: row.category, occurrence }
          });
          await finishScheduledDelivery(idempotencyKey, 'sent', { provider: 'in-app', outcome: 'notification_persisted' });
          sent++; stats.sent++;
        } catch (error: any) {
          if (inAppClaim) await finishScheduledDelivery(idempotencyKey, 'failed', { provider: 'in-app', error: clean(error?.message || error, 300) }).catch(() => undefined);
          failed++; stats.failed++;
        }
        continue;
      }
      const channelEnabled = channel === 'email' ? flags.enableEmailAlerts === true
        : channel === 'sms' ? flags.enableSmsAlerts === true
        : flags.enableWhatsAppAlerts === true;
      const consent = user.isSubscriber
        ? (channel === 'email' ? user.emailEnabled === true : channel === 'sms' ? user.smsEnabled === true : user.whatsappEnabled === true)
        : (channel === 'email' ? hasEmailBroadcastConsent(user) : channel === 'sms' ? hasSmsBroadcastConsent(user) : hasWhatsAppBroadcastConsent(user));
      const contact = channel === 'email' ? user.email
        : channel === 'sms' ? (user.phone || user.phoneNumber)
        : (user.whatsappNumber || user.phone || user.phoneNumber);
      const explicitAdminOverride = row.audience?.recipientPolicy === 'all_selected' && Array.isArray(row.audience?.userIds) && (row.audience.userIds.includes(String(user.id)) || row.audience.userIds.includes(String(user.sourceId || '')));
      const skipReason = !channelEnabled ? 'Global channel is disabled in Feature Flags.'
        : !contact ? 'Recipient contact detail is missing.'
        : !consent && !explicitAdminOverride ? 'Recipient channel consent is disabled.' : '';
      if (skipReason) {
        try {
          if (await recordSkippedScheduledDelivery(idempotencyKey, row, user, channel, skipReason)) { skipped++; stats.skipped++; }
          else deduplicated++;
        } catch (error: any) { failed++; stats.failed++; }
        continue;
      }
      let deliveryClaim: any = null;
      try {
        deliveryClaim = await claimScheduledDelivery(idempotencyKey, row, user, channel);
        if (!deliveryClaim) { deduplicated++; continue; }
      } catch (error: any) {
        failed++; stats.failed++;
        continue;
      }
      const deliveryUser = channel === 'whatsapp' ? { ...user, phone: user.whatsappNumber || user.phone || user.phoneNumber } : user;
      let result: any;
      try {
        const providerIdempotencyKey = createHash('sha256').update(idempotencyKey).digest('hex');
        result = await deliverChannelMessageWithDetails(deliveryUser, channel, subject, message, providerIdempotencyKey, { sensitiveMessage: false });
      } catch (error: any) {
        await finishScheduledDelivery(idempotencyKey, 'unknown', {
          error: clean(error?.message || error, 300),
          outcome: 'provider_outcome_unknown_no_automatic_resend'
        }).catch(() => undefined);
        continue;
      }
      if (result.ok || result.queued) {
        try {
          await finishScheduledDelivery(idempotencyKey, result.queued ? 'queued' : 'sent', {
            provider: result.provider, providerMessageId: result.provider === 'android-assisted' ? null : result.messageId || null,
            ...(result.provider === 'android-assisted' && result.messageId ? { manualActionUrl: result.messageId } : {}),
            outcome: result.queued ? 'accepted_for_queue_or_manual_action' : 'provider_accepted'
          });
        } catch (ledgerError: any) {
          console.error('[Unified Notification Scheduler] Provider accepted delivery but ledger finalization failed:', ledgerError?.message || ledgerError);
          continue;
        }
        if (result.queued) { stats.queued++; } else { sent++; stats.sent++; }
      } else {
        await finishScheduledDelivery(idempotencyKey, 'failed', { provider: result.provider, error: clean(result.error, 300) });
        failed++; stats.failed++;
      }
    }
  }
  const nextOffset = offset + batchIds.length;
  return { sent, skipped, failed, deduplicated, missingRecipients, channels, occurrence, processed: batchUsersResolved.length, totalMatched: recipientSnapshot.length, nextOffset, hasMore: nextOffset < recipientSnapshot.length };
}
export async function triggerUnifiedEvent(eventKey: string, context: Record<string, any> = {}) {
  const key = clean(eventKey, 120);
  if (!key) throw new Error('eventKey is required.');
  const schedules = await collection();
  const templates = await schedules.find({ eventKey: key, status: 'waiting_event', enabled: true } as any).toArray();
  const now = Date.now();
  let queued = 0;
  for (const template of templates) {
    if (!matchesSmartScheduleEventConditions(template.conditions || {}, context)) continue;
    const { _id: _templateMongoId, ...templateData } = template;
    const eventToken = clean(context.eventId || randomUUID(), 180);
    const id = 'uns-event-' + createHash('sha256').update(String(template.id) + ':' + eventToken).digest('hex').slice(0, 32);
    const scheduledAt = new Date(now + Math.max(0, Number(template.delayMinutes || 0) * 60000)).toISOString();
    if (template.endAt && Date.parse(scheduledAt) > Date.parse(template.endAt)) continue;
    const eventContext = {
      ...(context.userId ? { userId: clean(context.userId, 120) } : {}),
      ...(context.jobId ? { jobId: clean(context.jobId, 120) } : {}),
      ...(context.jobSlug ? { jobSlug: clean(context.jobSlug, 180) } : {}),
      ...(context.jobTitle ? { jobTitle: clean(context.jobTitle, 180) } : {}),
      ...(context.jobCompany ? { jobCompany: clean(context.jobCompany, 180) } : {}),
      ...(context.jobLocation ? { jobLocation: clean(context.jobLocation, 180) } : {}),
      ...(context.daysRemaining !== undefined ? { daysRemaining: Number(context.daysRemaining) } : {}),
      ...(context.expiryDate ? { expiryDate: clean(context.expiryDate, 40) } : {}),
      ...(context.featureId ? { featureId: clean(context.featureId, 80) } : {}),
      ...(context.usagePercent !== undefined ? { usagePercent: Number(context.usagePercent) } : {})
    };
    const occurrence = {
      ...templateData,
      id,
      parentScheduleId: String(template.id),
      eventKey: '',
      eventContext,
      frequency: 'once',
      scheduledAt,
      nextRunAt: scheduledAt,
      delayMinutes: 0,
      status: 'scheduled',
      enabled: true,
      runCount: 0,
      batchOffset: 0,
      retryCount: 0,
      activeOccurrenceAt: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      createdBy: 'Event: ' + key,
      lastRunAt: null,
      lastResult: { note: 'Queued by event ' + key, eventId: eventToken }
    };
    try {
      await schedules.insertOne(occurrence as any);
      queued++;
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
    }
  }
  return { matched: templates.length, queued };
}
export async function processUnifiedSchedules(now = new Date()): Promise<number> {
  if (running || !isMongoConfigured()) return 0;
  running = true;
  let processed = 0;
  try {
    const schedules = await collection();
    const nowIso = now.toISOString();
    for (let index = 0; index < 5; index++) {
      const raw = await schedules.findOneAndUpdate(
        { $and: [{ nextRunAt: { $lte: nowIso } }, { $or: [{ status: 'scheduled' }, { status: 'processing', leaseUntil: { $lte: nowIso } }] }] },
        { $set: { status: 'processing', leaseToken: randomUUID(), leaseUntil: new Date(now.getTime() + 30 * 60000).toISOString(), updatedAt: nowIso } },
        { sort: { nextRunAt: 1 }, returnDocument: 'after' }
      );
      const row = raw && 'value' in (raw as any) ? (raw as any).value : raw;
      if (!row) break;
      if (row.endAt && Date.parse(nowIso) > Date.parse(row.endAt)) {
        const hasUnresolvedDelivery = Number(row.lastResult?.failed || 0) > 0 || Number(row.lastResult?.pending || 0) > 0 || row.lastResult?.hasMore === true || Number(row.batchOffset || 0) > 0;
        await schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, {
          $set: {
            status: hasUnresolvedDelivery ? 'failed' : 'completed',
            nextRunAt: null,
            lastResult: { ...(row.lastResult || {}), cutoffExpired: true, note: 'Schedule end date passed before the next dispatch.' },
            updatedAt: nowIso
          },
          $unset: { leaseUntil: '', leaseToken: '' }
        });
        processed++;
        continue;
      }
      const allowedAt = nextSmartScheduleWindowDate(
        nowIso, row.timezone || TZ_DEFAULT, row.sendWindowStart, row.sendWindowEnd
      );
      if (Date.parse(allowedAt) > now.getTime()) {
        const cutoffExpired = Boolean(row.endAt && Date.parse(allowedAt) > Date.parse(row.endAt));
        await schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, {
          $set: {
            status: cutoffExpired ? (Number(row.lastResult?.failed || 0) > 0 ? 'failed' : row.lastResult?.hasMore === true || Number(row.batchOffset || 0) > 0 ? 'attention_required' : 'completed') : 'scheduled',
            nextRunAt: cutoffExpired ? null : allowedAt,
            ...(cutoffExpired ? { lastResult: { ...(row.lastResult || {}), cutoffExpired: true, note: 'Send window falls after schedule end date.' } } : {}),
            updatedAt: nowIso
          },
          $unset: { leaseUntil: '', leaseToken: '' }
        });
        processed++;
        continue;
      }
      const leaseHeartbeat = setInterval(() => {
        schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, {
          $set: { leaseUntil: new Date(Date.now() + 30 * 60000).toISOString(), updatedAt: new Date().toISOString() }
        }).catch((error: any) => console.warn('[Unified Notification Scheduler] Lease heartbeat failed:', error?.message || error));
      }, 5 * 60000);
      try {
        const occurrenceAt = String(row.activeOccurrenceAt || row.nextRunAt);
        if (!row.activeOccurrenceAt) {
          await schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, { $set: { activeOccurrenceAt: occurrenceAt } });
          row.activeOccurrenceAt = occurrenceAt;
        }
        const result = await dispatch(row);
        const retryCount = Number(row.retryCount || 0);
        const shouldRetry = result.failed > 0 && retryCount < 5;
        const previous = row.lastResult?.occurrence === occurrenceAt ? row.lastResult : null;
        const ledgerRows = await (await getMongoDb()).collection(DELIVERY_COLLECTION).find({ scheduleId: row.id, occurrence: occurrenceAt }).toArray();
        const combinedChannels: Record<string, any> = {};
        let ledgerSent = 0, ledgerQueued = 0, ledgerFailed = 0, ledgerPending = 0;
        for (const item of ledgerRows) {
          const channel = String(item.channel || 'unknown');
          const stats = combinedChannels[channel] || (combinedChannels[channel] = { sent: 0, queued: 0, skipped: 0, failed: 0, pending: 0 });
          if (item.status === 'sent') { stats.sent++; ledgerSent++; }
          else if (item.status === 'queued') { stats.queued++; ledgerQueued++; }
          else if (item.status === 'failed') { stats.failed++; ledgerFailed++; }
          else if (item.status === 'skipped') { stats.skipped++; }
          else if (item.status === 'processing' || item.status === 'unknown') { stats.pending++; ledgerPending++; }
        }
        for (const [channel, value] of Object.entries(result.channels || {})) {
          const stats = combinedChannels[channel] || (combinedChannels[channel] = { sent: 0, queued: 0, skipped: 0, failed: 0, pending: 0 });
          stats.skipped = Number(stats.skipped || 0);
        }
        const combined = {
          sent: ledgerSent,
          queued: ledgerQueued,
          pending: ledgerPending,
          skipped: Object.values(combinedChannels).reduce((sum, value) => sum + Number(value.skipped || 0), 0),
          failed: ledgerFailed,
          deduplicated: Number(previous?.deduplicated || 0) + result.deduplicated,
          missingRecipients: Number(previous?.missingRecipients || 0) + result.missingRecipients,
          channels: combinedChannels,
          occurrence: occurrenceAt,
          processed: Number(previous?.processed || 0) + result.processed,
          totalMatched: result.totalMatched,
          hasMore: result.hasMore
        };
        const rawNext = nextSmartScheduleDate(occurrenceAt, row.frequency, row.intervalMinutes, row.timezone || TZ_DEFAULT, row.recurrenceAnchorDay, row.recurrenceAnchorLastDay === true, row.specificDates);
        const next = rawNext ? nextSmartScheduleWindowDate(rawNext, row.timezone || TZ_DEFAULT, row.sendWindowStart, row.sendWindowEnd) : null;
        const withinEnd = !row.endAt || !next || Date.parse(next) <= Date.parse(row.endAt);
        const continueBatch = !shouldRetry && result.hasMore;
        const completedOccurrence = !shouldRetry && !result.hasMore;
        const retryExhausted = completedOccurrence && (Number(combined.failed || 0) > 0 || retryCount >= 5 && result.failed > 0);
        const needsAttention = completedOccurrence && Number(combined.pending || 0) > 0;
        await schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, {
          $set: {
            status: shouldRetry || continueBatch || (completedOccurrence && next && withinEnd) ? 'scheduled' : retryExhausted ? 'failed' : needsAttention ? 'attention_required' : 'completed',
            nextRunAt: shouldRetry ? nextSmartScheduleWindowDate(new Date(now.getTime() + 5 * 60000).toISOString(), row.timezone || TZ_DEFAULT, row.sendWindowStart, row.sendWindowEnd)
              : continueBatch ? nextSmartScheduleWindowDate(new Date(now.getTime() + 60000).toISOString(), row.timezone || TZ_DEFAULT, row.sendWindowStart, row.sendWindowEnd)
              : completedOccurrence && next && withinEnd ? next : null,
            batchOffset: shouldRetry ? Number(row.batchOffset || 0) : continueBatch ? result.nextOffset : 0,
            lastRunAt: completedOccurrence ? nowIso : row.lastRunAt || null,
            lastResult: { ...combined, ...(shouldRetry ? { retryScheduled: true } : retryExhausted ? { retryExhausted: true } : {}) },
            retryCount: shouldRetry ? retryCount + 1 : retryExhausted ? retryCount : 0,
            runCount: completedOccurrence ? Number(row.runCount || 0) + 1 : Number(row.runCount || 0),
            updatedAt: new Date().toISOString()
          },
          $unset: { leaseUntil: '', leaseToken: '', ...(completedOccurrence ? { activeOccurrenceAt: '' } : {}) }
        });
      } catch (error: any) {
        const retryCount = Number(row.retryCount || 0) + 1;
        const exhausted = retryCount > 5;
        await schedules.updateOne({ id: row.id, status: 'processing', leaseToken: row.leaseToken }, {
          $set: {
            status: exhausted ? 'failed' : 'scheduled',
            nextRunAt: exhausted ? null : new Date(now.getTime() + 5 * 60000).toISOString(),
            retryCount,
            lastResult: { error: clean(error?.message || error, 300), ...(exhausted ? { retryExhausted: true } : {}) },
            updatedAt: new Date().toISOString()
          },
          $unset: { leaseUntil: '', leaseToken: '' }
        });
      }
      clearInterval(leaseHeartbeat);
      processed++;
    }
  } catch (error: any) {
    console.error('[Unified Notification Scheduler] Tick failed:', error?.message || error);
  } finally { running = false; }
  return processed;
}
export function initUnifiedNotificationScheduler(): void {
  if (task) return;
  task = cron.schedule('* * * * *', () => { void processUnifiedSchedules(); }, { timezone: TZ_DEFAULT });
  void processUnifiedSchedules();
  console.log('[Unified Notification Scheduler] Durable schedule worker initialized (minute cadence, Asia/Karachi).');
}
