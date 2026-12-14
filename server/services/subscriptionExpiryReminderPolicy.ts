const MIN_PERCENT_THRESHOLD = 1;
const MAX_PERCENT_THRESHOLD = 99;

export function normalizePercentThresholds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(Number).filter((item) =>
    Number.isInteger(item) && item >= MIN_PERCENT_THRESHOLD && item <= MAX_PERCENT_THRESHOLD
  ))).sort((a, b) => b - a).slice(0, 6);
}

export function getRemainingSubscriptionPercent(user: any, now = Date.now()): number | null {
  const start = Date.parse(String(user?.activationDate || user?.subscriptionStartedAt || user?.subscriptionActivatedAt || ''));
  const end = Date.parse(String(user?.subscriptionExpiresAt || user?.expiryDate || ''));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end <= now || start > now) return null;
  const total = end - start;
  const remaining = end - now;
  return Math.max(0, Math.min(100, Math.round((remaining / total) * 10000) / 100));
}

export function getReachedPercentThresholds(user: any, thresholds: unknown, now = Date.now()): number[] {
  const remaining = getRemainingSubscriptionPercent(user, now);
  if (remaining === null || remaining <= 0) return [];
  return normalizePercentThresholds(thresholds).filter(threshold => remaining <= threshold);
}
