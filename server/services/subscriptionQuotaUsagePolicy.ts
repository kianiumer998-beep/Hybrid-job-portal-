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
  const monthKey = now.toISOString().slice(0, 7);
  const snapshots: QuotaUsageSnapshot[] = [];

  for (const featureId of features) {
    const entitlement = entitlements[featureId];
    if (!entitlement || entitlement.enabled !== true || entitlement.unlimitedMessages === true) continue;
    const expiry = Date.parse(String(entitlement.expiresAt || user?.subscriptionExpiresAt || ''));
    if (Number.isFinite(expiry) && expiry <= now.getTime()) continue;
    const featureUsage = usageRoot[featureId] || {};
    const periods: Array<{ period: UsagePeriod; limit: unknown; key: string }> = [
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


export interface CampaignCreditUsageSnapshot {
  featureId: 'campaign_credits';
  placement: string;
  durationHours: number;
  total: number;
  used: number;
  remaining: number;
  consumedPercent: number;
  recipientLimitPerCredit?: number;
}

/** Derive ad-credit usage from the exact entitlement credit rows; never infer missing quantities. */
export function getCampaignCreditUsageSnapshots(user: any): CampaignCreditUsageSnapshot[] {
  const entitlement = user?.subscriptionEntitlements?.campaign_credits;
  if (!entitlement || entitlement.enabled !== true || !Array.isArray(entitlement.campaignCredits)) return [];
  const grouped = new Map<string, CampaignCreditUsageSnapshot>();
  for (const row of entitlement.campaignCredits) {
    const placement = String(row?.placement || '').trim();
    const durationHours = Number(row?.durationHours);
    const quantity = Number(row?.includedQuantity ?? row?.quantity);
    const remainingRaw = Number(row?.remaining);
    if (!placement || !Number.isSafeInteger(durationHours) || durationHours <= 0 ||
        !Number.isSafeInteger(quantity) || quantity <= 0 ||
        !Number.isSafeInteger(remainingRaw) || remainingRaw < 0) continue;
    const recipientLimit = placement === 'sms-broadcast' ? Number(row?.smsRecipientsCount) : 0;
    const safeRecipientLimit = Number.isSafeInteger(recipientLimit) && recipientLimit > 0 ? recipientLimit : 0;
    const key = placement + ':' + durationHours + ':' + safeRecipientLimit;
    const current = grouped.get(key) || {
      featureId: 'campaign_credits' as const, placement, durationHours,
      total: 0, used: 0, remaining: 0, consumedPercent: 0,
      ...(safeRecipientLimit ? { recipientLimitPerCredit: safeRecipientLimit } : {})
    };
    current.total += quantity;
    current.remaining += Math.min(quantity, remainingRaw);
    current.used = Math.max(0, current.total - current.remaining);
    current.consumedPercent = Math.floor((current.used / current.total) * 100);
    grouped.set(key, current);
  }
  return Array.from(grouped.values());
}


export interface QuotaMilestoneStage {
  threshold: number;
  stage: number;
  repeatOffset: number;
}

/** Return only the current additive repeat stage for each reached milestone. */
export function getQuotaMilestoneStages(
  snapshot: QuotaUsageSnapshot,
  thresholds: unknown,
  offsets: Record<string, unknown> = {},
  fallbackOffset = 0
): QuotaMilestoneStage[] {
  if (!Array.isArray(thresholds)) return [];
  const unique = Array.from(new Set(thresholds.map(Number).filter(n =>
    Number.isInteger(n) && n > 0 && n <= 100 && snapshot.consumedPercent >= n
  )));
  return unique.map(threshold => {
    const raw = offsets[String(threshold)];
    const parsed = raw === undefined ? Number(fallbackOffset) : Number(raw);
    const repeatOffset = Number.isInteger(parsed) && parsed >= 0 && parsed <= 50 ? parsed : 0;
    const stage = repeatOffset > 0 ? Math.floor((snapshot.consumedPercent - threshold) / repeatOffset) : 0;
    return { threshold, stage, repeatOffset };
  }).sort((a, b) => a.threshold - b.threshold);
}


export interface SmsCampaignRecipientUsageSnapshot {
  used: number;
  limit: number;
  remaining: number;
  consumedPercent: number;
}

/** Resolve the SMS recipient cap recorded when a campaign credit was consumed. */
export function getSmsCampaignRecipientUsageSnapshot(detail: any, actualRecipients: unknown): SmsCampaignRecipientUsageSnapshot | null {
  if (String(detail?.placement || '') !== 'sms-broadcast') return null;
  const limit = Number(detail?.smsRecipientsCount);
  const used = Number(actualRecipients);
  if (!Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(used) || used < 0) return null;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    consumedPercent: Math.floor((used / limit) * 100)
  };
}
