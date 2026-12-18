export type BroadcastSegmentStatus = 'active' | 'expiring_soon' | 'expired' | 'never_purchased' | 'all';

import { getRemainingSubscriptionPercent } from './subscriptionExpiryReminderPolicy';

export interface BroadcastAudienceFilters {
  city?: string[];
  province?: string[];
  country?: string[];
  profession?: string[];
  skills?: string[];
  education?: string[];
  experience?: string[];
  jobCategory?: string[];
  membershipStatus?: string[];
  smsAlertPackageStatus?: BroadcastSegmentStatus;
  paidFeatureIds?: string[];
  featureStatus?: BroadcastSegmentStatus;
  adPlacements?: string[];
  selectedUserIds?: string[];
  selectedSubscriberIds?: string[];
  recipientPolicies?: Partial<Record<'Email' | 'WhatsApp' | 'SMS', 'consented_only' | 'all_selected'>>;
  membershipExpiryWithinDays?: number;
  membershipRemainingPercentStage?: 20 | 30;
}

function values(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  return raw.map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean).slice(0, 50);
}

function readField(person: any, keys: string[]): string[] {
  for (const key of keys) {
    const value = person?.[key];
    if (Array.isArray(value)) return values(value);
    if (typeof value === 'string' && value.trim()) return values(value);
  }
  return [];
}

function parseStatus(value: unknown, allowed: string[]): string | undefined {
  const clean = String(value || '').trim().toLowerCase();
  return allowed.includes(clean) ? clean : undefined;
}

export function parseBroadcastAudienceFilters(value: unknown): BroadcastAudienceFilters {
  if (!value) return {};
  let parsed: any = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return {}; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const result: BroadcastAudienceFilters = {};
  const fields: Array<keyof Pick<BroadcastAudienceFilters, 'city'|'province'|'country'|'profession'|'skills'|'education'|'experience'|'jobCategory'|'membershipStatus'|'paidFeatureIds'|'adPlacements'|'selectedUserIds'|'selectedSubscriberIds'>> =
    ['city','province','country','profession','skills','education','experience','jobCategory','membershipStatus','paidFeatureIds','adPlacements','selectedUserIds','selectedSubscriberIds'];
  for (const field of fields) {
    const clean = values(parsed[field]);
    if (clean.length) (result as any)[field] = clean;
  }
  const rawRecipientPolicies = parsed.recipientPolicies && typeof parsed.recipientPolicies === 'object' && !Array.isArray(parsed.recipientPolicies)
    ? parsed.recipientPolicies : {};
  const recipientPolicies: NonNullable<BroadcastAudienceFilters['recipientPolicies']> = {};
  for (const channel of ['Email', 'WhatsApp', 'SMS'] as const) {
    const value = rawRecipientPolicies[channel] || (channel === 'SMS' ? parsed.smsRecipientPolicy : undefined);
    if (value === 'consented_only' || value === 'all_selected') recipientPolicies[channel] = value;
  }
  if (Object.keys(recipientPolicies).length) result.recipientPolicies = recipientPolicies;
  const smsStatus = parseStatus(parsed.smsAlertPackageStatus, ['active','expiring_soon','expired','never_purchased','all']);
  if (smsStatus) result.smsAlertPackageStatus = smsStatus as BroadcastSegmentStatus;
  const featureStatus = parseStatus(parsed.featureStatus, ['active','expiring_soon','expired','never_purchased','all']);
  if (featureStatus) result.featureStatus = featureStatus as BroadcastAudienceFilters['featureStatus'];
  const expiryDays = Number(parsed.membershipExpiryWithinDays);
  if (Number.isInteger(expiryDays) && expiryDays >= 1 && expiryDays <= 365) result.membershipExpiryWithinDays = expiryDays;
  const remainingStage = Number(parsed.membershipRemainingPercentStage);
  if (remainingStage === 20 || remainingStage === 30) result.membershipRemainingPercentStage = remainingStage;
  return result;
}

function expiryMs(person: any, source: 'user' | 'subscriber'): number {
  const value = source === 'subscriber'
    ? (person?.expiryDate || person?.subscriptionExpiresAt)
    : (person?.subscriptionExpiresAt || person?.expiryDate);
  return Date.parse(String(value || ''));
}

function featureRecord(person: any, featureId: string): any {
  return person?.subscriptionEntitlements?.[featureId] || null;
}

function featureExpiringSoon(person: any, featureId: string, now: number): boolean {
  if (featureStatus(person, featureId, now) !== 'active') return false;
  const expiry = Date.parse(String(featureRecord(person, featureId)?.expiresAt || person?.subscriptionExpiresAt || ''));
  return Number.isFinite(expiry) && expiry <= now + 7 * 86400000;
}

function featureStatus(person: any, featureId: string, now: number): 'active' | 'expired' | 'never_purchased' {
  const record = featureRecord(person, featureId);
  const included = Array.isArray(person?.subscriptionFeatureIds) && person.subscriptionFeatureIds.includes(featureId);
  if (!record && !included) return 'never_purchased';
  const expiry = Date.parse(String(record?.expiresAt || person?.subscriptionExpiresAt || ''));
  return record?.enabled === true && Number.isFinite(expiry) && expiry > now ? 'active' : 'expired';
}

function matchesSmsPackageStatus(person: any, source: 'user' | 'subscriber', wanted: BroadcastSegmentStatus, now: number): boolean {
  if (wanted === 'all') return true;
  if (source === 'subscriber') {
    const status = String(person?.status || '').trim().toLowerCase();
    const expiry = expiryMs(person, source);
    const exists = Boolean(person?.subscribedAt || person?.expiryDate || status);
    const active = ['active','expiring soon'].includes(status) && Number.isFinite(expiry) && expiry > now;
    const expiring = active && (status === 'expiring soon' || expiry <= now + 7 * 24 * 60 * 60 * 1000);
    if (wanted === 'active') return active && !expiring;
    if (wanted === 'expiring_soon') return expiring;
    if (wanted === 'expired') return exists && !active;
    return !exists;
  }
  const status = featureStatus(person, 'sms_alerts', now);
  if (wanted === 'active') return status === 'active' && expiryMs(person, source) > now;
  if (wanted === 'expiring_soon') {
    const featureExpiry = Date.parse(String(featureRecord(person, 'sms_alerts')?.expiresAt || ''));
    return status === 'active' && Number.isFinite(featureExpiry) && featureExpiry > now && featureExpiry <= now + 7 * 86400000;
  }
  if (wanted === 'expired') return status === 'expired';
  return status === 'never_purchased';
}

export function allowsBroadcastRecipientConsentOverride(
  filters: BroadcastAudienceFilters,
  channel: 'Email' | 'WhatsApp' | 'SMS',
  recipientId: unknown
): boolean {
  const id = String(recipientId || '').trim().toLowerCase();
  if (!id || filters.recipientPolicies?.[channel] !== 'all_selected') return false;
  return [...(filters.selectedUserIds || []), ...(filters.selectedSubscriberIds || [])].some(selectedId => selectedId === id);
}

export function matchesBroadcastAudienceFilters(
  person: any,
  filters: BroadcastAudienceFilters,
  now = Date.now(),
  source: 'user' | 'subscriber' = 'user'
): boolean {
  const checks: Array<[keyof Pick<BroadcastAudienceFilters, 'city'|'province'|'country'|'profession'|'skills'|'education'|'experience'|'jobCategory'>, string[]]> = [
    ['city', readField(person, ['city','locationCity'])],
    ['province', readField(person, ['province','state','region'])],
    ['country', readField(person, ['country','countryName'])],
    ['profession', readField(person, ['profession','jobTitle','occupation'])],
    ['skills', readField(person, ['skills','skillSet'])],
    ['education', readField(person, ['education','qualification','degree'])],
    ['experience', readField(person, ['experience','experienceLevel','yearsOfExperience'])],
    ['jobCategory', readField(person, ['jobCategory','category','preferredCategory'])]
  ];
  if (!checks.every(([key, actual]) => {
    const wanted = filters[key] || [];
    return wanted.length === 0 || actual.some(value => wanted.some(target => value.includes(target) || target.includes(value)));
  })) return false;

  const hasExplicitSelection = Boolean(filters.selectedUserIds?.length || filters.selectedSubscriberIds?.length);
  if (hasExplicitSelection) {
    const selectedIds = source === 'subscriber' ? (filters.selectedSubscriberIds || []) : (filters.selectedUserIds || []);
    if (!selectedIds.includes(String(person?.id || person?._id || ''))) return false;
  }

  if (filters.membershipStatus?.length) {
    const actual = String(source === 'subscriber' ? person?.status : person?.membershipStatus || '').trim().toLowerCase();
    if (!filters.membershipStatus.includes(actual)) return false;
  }

  if (filters.smsAlertPackageStatus && !matchesSmsPackageStatus(person, source, filters.smsAlertPackageStatus, now)) return false;

  if (filters.paidFeatureIds?.length) {
    const states = filters.paidFeatureIds.map(id => featureStatus(person, id, now));
    const wanted = filters.featureStatus || 'active';
    if (wanted === 'all') {
      if (!states.some(state => state !== 'never_purchased')) return false;
    } else if (wanted === 'expiring_soon') {
      if (!filters.paidFeatureIds.some(id => featureExpiringSoon(person, id, now))) return false;
    } else if (wanted === 'never_purchased') {
      if (!states.every(state => state === 'never_purchased')) return false;
    } else if (wanted === 'expired') {
      if (!states.some(state => state === 'expired')) return false;
    } else if (!states.some(state => state === 'active')) return false;
  }

  if (filters.adPlacements?.length) {
    const credit = featureRecord(person, 'campaign_credits');
    const credits = Array.isArray(credit?.campaignCredits) ? credit.campaignCredits : [];
    const matched = filters.adPlacements.some(placement => credits.some((item: any) => String(item?.placement || '').toLowerCase() === placement));
    const active = featureStatus(person, 'campaign_credits', now) === 'active';
    if (filters.featureStatus === 'expired') {
      if (!matched || active) return false;
    } else if (filters.featureStatus === 'expiring_soon') {
      const expiry = Date.parse(String(credit?.expiresAt || ''));
      if (!matched || !active || !Number.isFinite(expiry) || expiry > now + 7 * 86400000) return false;
    } else if (!matched || !active) return false;
  }

  if (filters.membershipExpiryWithinDays) {
    const expiry = expiryMs(person, source);
    const window = filters.membershipExpiryWithinDays * 86400000;
    if (!Number.isFinite(expiry) || expiry <= now || expiry > now + window) return false;
  }
  if (filters.membershipRemainingPercentStage) {
    const remaining = getRemainingSubscriptionPercent(person, now);
    const stage = filters.membershipRemainingPercentStage;
    if (remaining === null || remaining <= 0 || remaining > stage || (stage === 30 && remaining <= 20)) return false;
  }
  return true;
}
