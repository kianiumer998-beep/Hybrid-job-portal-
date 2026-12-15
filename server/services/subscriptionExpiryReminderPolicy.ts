const ALLOWED_PERCENT_THRESHOLDS = [10, 20, 30, 50, 70, 75, 80, 90];

export function normalizePercentThresholds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(Number).filter((item) =>
    Number.isInteger(item) && ALLOWED_PERCENT_THRESHOLDS.includes(item)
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
