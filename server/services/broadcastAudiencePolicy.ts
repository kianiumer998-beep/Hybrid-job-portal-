export interface BroadcastAudienceFilters {
  city?: string[]; province?: string[]; country?: string[]; profession?: string[];
  skills?: string[]; education?: string[]; experience?: string[]; jobCategory?: string[];
  membershipStatus?: string[]; membershipTier?: string[]; smsSubscriptionStatus?: string[];
  paidService?: string[]; paidServiceStatus?: string[]; expiryRemainingPercent?: string[]; expiryWithinDays?: string[]; groupIds?: string[]; selectedUserIds?: string[];
}

function values(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  return raw.map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean).slice(0, 30);
}
function idValues(input: unknown, limit: number): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  return Array.from(new Set(raw.map(v => String(v ?? '').trim()).filter(v => /^[a-zA-Z0-9_-]{1,160}$/.test(v)))).slice(0, limit);
}
function readField(person: any, keys: string[]): string[] {
  for (const key of keys) {
    const value = person?.[key];
    if (Array.isArray(value)) return values(value);
    if (typeof value === 'string' && value.trim()) return values(value);
    if (typeof value === 'boolean') return [value ? 'active' : 'inactive'];
  }
  return [];
}
function readPaidServices(person: any): string[] {
  const collected: string[] = [];
  const add = (value: unknown) => {
    if (Array.isArray(value)) collected.push(...values(value));
    else if (typeof value === 'string') collected.push(...values(value));
    else if (value && typeof value === 'object') {
      for (const [key, state] of Object.entries(value as Record<string, any>)) {
        if (state === true || state === 'Active' || state === 'active' || state === 'Expired' || state === 'expired' || (state && typeof state === 'object' && (state.active === true || ['active','expired'].includes(String(state.status || '').toLowerCase())))) collected.push(...values(key));
      }
    }
  };
  add(person?.subscriptionFeatureIds); add(person?.activePaidServices); add(person?.paidFeatures);
  add(person?.subscriptionEntitlements); add(person?.featureEntitlements); add(person?.adEntitlements); add(person?.campaignEntitlements);
  return Array.from(new Set(collected));
}
function readPaidServiceStatuses(person: any): string[] {
  const statuses: string[] = [];
  for (const collection of [person?.subscriptionEntitlements, person?.featureEntitlements, person?.adEntitlements, person?.campaignEntitlements]) {
    if (!collection || typeof collection !== 'object') continue;
    for (const entry of Object.values(collection as Record<string, any>)) {
      if (typeof entry === 'string' && ['active','expired','inactive','pending'].includes(entry.toLowerCase())) statuses.push(entry.toLowerCase());
      else if (entry && typeof entry === 'object' && typeof entry.status === 'string') statuses.push(entry.status.toLowerCase());
      else if (entry === true) statuses.push('active');
    }
  }
  return Array.from(new Set(statuses));
}

export function parseBroadcastAudienceFilters(value: unknown): BroadcastAudienceFilters {
  if (!value) return {};
  let parsed: any = value;
  if (typeof value === 'string') { try { parsed = JSON.parse(value); } catch { return {}; } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const result: BroadcastAudienceFilters = {};
  const fields: Array<keyof BroadcastAudienceFilters> = ['city','province','country','profession','skills','education','experience','jobCategory','membershipStatus','membershipTier','smsSubscriptionStatus','paidService','paidServiceStatus','expiryRemainingPercent','expiryWithinDays'];
  for (const field of fields) { const clean = values(parsed[field]); if (clean.length) result[field] = clean; }
  const groupIds = idValues(parsed.groupIds, 300);
  const selectedUserIds = idValues(parsed.selectedUserIds, 10000);
  if (groupIds.length) result.groupIds = groupIds;
  if (selectedUserIds.length) result.selectedUserIds = selectedUserIds;
  return result;
}
export function matchesBroadcastAudienceFilters(person: any, filters: BroadcastAudienceFilters): boolean {
  const checks: Array<[keyof BroadcastAudienceFilters, string[]]> = [
    ['city', readField(person, ['city','locationCity'])], ['province', readField(person, ['province','state','region'])],
    ['country', readField(person, ['country','countryName'])], ['profession', readField(person, ['profession','jobTitle','occupation','headline','title'])],
    ['skills', readField(person, ['skills','skillSet'])], ['education', readField(person, ['education','qualification','degree'])],
    ['experience', readField(person, ['experience','experienceLevel','yearsOfExperience'])], ['jobCategory', readField(person, ['jobCategory','category','preferredCategory','categories'])],
    ['membershipStatus', readField(person, ['membershipStatus','status'])], ['membershipTier', readField(person, ['membershipTier','plan','membershipPlan'])],
    ['smsSubscriptionStatus', [person?.smsAlertsEnabled === true || person?.smsEnabled === true ? 'active' : 'inactive']],
    ['paidService', readPaidServices(person)], ['paidServiceStatus', [...readField(person, ['entitlementStatus','subscriptionStatus','paidServiceStatus']), ...readPaidServiceStatuses(person)]]
  ];
  const matchesFields = checks.every(([key, actual]) => { const wanted = filters[key] || []; return wanted.length === 0 || actual.some(value => wanted.some(target => value.includes(target) || target.includes(value))); });
  if (!matchesFields) return false;
  const expiry = Date.parse(String(person?.subscriptionExpiresAt || person?.expiryDate || ''));
  if (filters.expiryWithinDays?.length) {
    const maxDays = Math.min(3650, Math.max(1, ...filters.expiryWithinDays.map(value => Number(value) || 0)));
    const remainingDays = (expiry - Date.now()) / 86400000;
    if (!Number.isFinite(expiry) || remainingDays < 0 || remainingDays > maxDays) return false;
  }
  if (filters.expiryRemainingPercent?.length) {
    const started = Date.parse(String(person?.subscribedAt || person?.activationDate || person?.membershipStartedAt || ''));
    const total = expiry - started;
    const remaining = expiry - Date.now();
    const threshold = Math.min(100, Math.max(1, ...filters.expiryRemainingPercent.map(value => Number(value) || 0)));
    if (!Number.isFinite(started) || !Number.isFinite(expiry) || total <= 0 || remaining < 0 || (remaining / total) * 100 > threshold) return false;
  }
  return true;
}
