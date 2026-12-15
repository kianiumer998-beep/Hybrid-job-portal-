export type UsagePeriod = 'daily' | 'monthly';

export interface QuotaUsageSnapshot {
  featureId: string;
  period: UsagePeriod;
  used: number;
  limit: number;
  remaining: number;
  consumedPercent: number;
  periodKey: string;
}

/**
 * Read-only quota resolver for existing entitlement/usage records.
 * It deliberately does not infer a limit or fabricate usage where records are absent.
 */
export function getQuotaUsageSnapshots(user: any, now = new Date()): QuotaUsageSnapshot[] {
  const entitlements = user?.subscriptionEntitlements || {};
  const usageRoot = user?.subscriptionMessageUsage || {};
  const features = ['email_alerts', 'whatsapp_alerts', 'sms_alerts'];
  const dayKey = now.toISOString().slice(0, 10);
  const monthKey = now.toISOString().slice(0, 7);
  const snapshots: QuotaUsageSnapshot[] = [];

  for (const featureId of features) {
    const entitlement = entitlements[featureId];
    if (!entitlement || entitlement.enabled !== true || entitlement.unlimitedMessages === true) continue;
    const expiry = Date.parse(String(entitlement.expiresAt || user?.subscriptionExpiresAt || ''));
    if (Number.isFinite(expiry) && expiry <= now.getTime()) continue;
    const featureUsage = usageRoot[featureId] || {};
    const periods: Array<{ period: UsagePeriod; limit: unknown; key: string }> = [
      { period: 'daily', limit: entitlement.dailyMessageQuota, key: dayKey },
      { period: 'monthly', limit: entitlement.monthlyMessageQuota, key: monthKey }
    ];
    for (const item of periods) {
      const limit = Number(item.limit);
      if (!Number.isSafeInteger(limit) || limit <= 0) continue;
      const raw = featureUsage[item.key];
      const used = Number(typeof raw === 'number' ? raw : raw?.used);
      if (!Number.isSafeInteger(used) || used < 0) continue;
      const safeUsed = Math.min(used, limit);
      snapshots.push({
        featureId, period: item.period, used: safeUsed, limit,
        remaining: Math.max(0, limit - safeUsed),
        consumedPercent: Math.floor((safeUsed / limit) * 100),
        periodKey: item.key
      });
    }
  }
  return snapshots;
}

export function getReachedQuotaMilestones(snapshot: QuotaUsageSnapshot, thresholds: unknown): number[] {
  if (!Array.isArray(thresholds)) return [];
  return Array.from(new Set(thresholds.map(Number).filter((n) =>
    Number.isInteger(n) && n > 0 && n <= 100 && snapshot.consumedPercent >= n
  ))).sort((a, b) => a - b);
}
