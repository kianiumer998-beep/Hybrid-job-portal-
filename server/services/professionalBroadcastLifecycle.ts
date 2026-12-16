import { AdRepository, JobRepository, parseDeadlineTimestamp } from '../db/repositories';
import { classifyPaidJob } from '../../src/utils/adminPaidJobs';
import { matchesBroadcastAudienceFilters } from './broadcastAudiencePolicy';

/**
 * Read-only lifecycle resolver shared by preview, immediate dispatch and scheduled dispatch.
 * It derives Ad/Job owners from authoritative records and never mutates Master Engine settings.
 */
export async function applyProfessionalServiceLifecycle(
  rawFilters: unknown,
  filters: any,
  users: any[],
  subscribers: any[] = [],
  now = Date.now(),
  channel?: 'Email' | 'WhatsApp' | 'SMS'
): Promise<any> {
  let stored: any = {};
  try { stored = typeof rawFilters === 'string' ? JSON.parse(rawFilters) : (rawFilters || {}); } catch { return filters; }
  const campaign = stored?.professionalCampaign;
  if (!campaign || !['subscription', 'renewal'].includes(String(campaign.kind || ''))) return filters;
  const featureIds: string[] = Array.isArray(campaign.featureIds) ? campaign.featureIds.map((v: any) => String(v)) : [];
  const scopes = campaign.targetScopes || {};
  const wantsAds = scopes.adCampaignsPlcSic === true && featureIds.some(id => /ad|campaign/i.test(id));
  const wantsJobs = scopes.jobPackages === true && featureIds.some(id => /job.*(post|package|slot)|(?:post|package|slot).*job/i.test(id));
  if (!wantsAds && !wantsJobs) return filters;
  const lifecycle = String(campaign.lifecycle || filters.featureStatus || 'active');
  if (lifecycle === 'all') return filters;
  const channelExpiryDays = channel ? Number(campaign.masterRules?.days?.[channel.toLowerCase()]) : 0;
  const expiryDays = Math.max(1, Math.min(365, channelExpiryDays || Number(campaign.masterExpiryDays) || 7));
  const expiryLimit = now + expiryDays * 86400000;
  const allPurchasedOwners = new Set<string>();
  const matchingOwners = new Set<string>();

  if (wantsAds) {
    const ads = await AdRepository.getAllAsync(undefined, { includeCreativeImage: false });
    for (const ad of ads) {
      const ownerId = String(ad.submittedByUserId || '').trim();
      if (!ownerId) continue;
      const paymentStatus = String(ad.paymentStatus || '').toLowerCase();
      const paid = paymentStatus === 'paid' || paymentStatus === 'subscription credit' || String(ad.escrowStatus || '').toUpperCase() === 'CAPTURED';
      if (!paid) continue;
      allPurchasedOwners.add(ownerId);
      const status = String(ad.status || '').toLowerCase();
      const expiry = Date.parse(String(ad.endDate || ''));
      const expired = status === 'expired' || (Number.isFinite(expiry) && expiry <= now);
      const expiring = !expired && status === 'active' && Number.isFinite(expiry) && expiry > now && expiry <= expiryLimit;
      const active = !expired && status === 'active';
      if ((lifecycle === 'expired' && expired) || (lifecycle === 'expiring_soon' && expiring) || (lifecycle === 'active' && active)) matchingOwners.add(ownerId);
    }
  }

  if (wantsJobs) {
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= 100) {
      const result = await JobRepository.getAll({ page, limit: 1000, includeExpired: true, includeSuspended: true, paidCategory: 'all_paid' });
      totalPages = Math.max(1, Number(result.totalPages) || 1);
      if (totalPages > 100) throw new Error('Paid Job lifecycle scan exceeds the safe 100,000-job limit. Narrow the selected audience before preview or dispatch.');
      for (const job of result.jobs || []) {
        const classification = classifyPaidJob(job, now);
        if (!classification.isPaid) continue;
        const ownerId = String(job.submittedByUserId || '').trim();
        if (!ownerId) continue;
        allPurchasedOwners.add(ownerId);
        const rawExpiry = job.subscriptionSlotExpiresAt || job.expiryDate || job.deadlineDate || job.deadline || job.closingDeadline;
        const parsedExpiry = parseDeadlineTimestamp(String(rawExpiry || ''));
        const effectiveExpiry = parsedExpiry === null ? null : (job.subscriptionSlotExpiresAt || job.expiryDate ? parsedExpiry : parsedExpiry + 86400000);
        const expired = classification.isExpired || classification.isSlotExpired;
        const active = !expired && !classification.isSuspendedInactive;
        const expiring = active && effectiveExpiry !== null && effectiveExpiry > now && effectiveExpiry <= expiryLimit;
        if ((lifecycle === 'expired' && expired) || (lifecycle === 'expiring_soon' && expiring) || (lifecycle === 'active' && active)) matchingOwners.add(ownerId);
      }
      page += 1;
    }
  }

  const userIds = new Set(users.map(person => String(person?.id || person?._id || '').trim()).filter(Boolean));
  const recordFeatureIds = featureIds.filter(id =>
    (wantsAds && /ad|campaign/i.test(id)) ||
    (wantsJobs && /job.*(post|package|slot)|(?:post|package|slot).*job/i.test(id))
  );
  const entitlementFeatureIds = (filters.paidFeatureIds || []).filter((id: string) => !recordFeatureIds.includes(id));
  const entitlementFilters = { ...filters, paidFeatureIds: entitlementFeatureIds };
  const entitlementOwners = entitlementFeatureIds.length
    ? new Set(users.filter(person => matchesBroadcastAudienceFilters(person, entitlementFilters, now, 'user')).map(person => String(person?.id || person?._id || '').trim()).filter(Boolean))
    : new Set<string>();

  let lifecycleOwners: Set<string>;
  if (lifecycle === 'never_purchased') {
    const candidates = entitlementFeatureIds.length ? entitlementOwners : userIds;
    lifecycleOwners = new Set(Array.from(candidates).filter(id => !allPurchasedOwners.has(id)));
  } else {
    lifecycleOwners = new Set([...Array.from(matchingOwners), ...Array.from(entitlementOwners)].filter(id => userIds.has(id)));
  }

  const existingSelection = Array.isArray(filters.selectedUserIds) && filters.selectedUserIds.length
    ? new Set(filters.selectedUserIds.map((id: any) => String(id)))
    : null;
  if (existingSelection) lifecycleOwners = new Set(Array.from(lifecycleOwners).filter(id => existingSelection.has(id)));
  const selectedUserIds = lifecycleOwners.size ? Array.from(lifecycleOwners) : ['__professional_no_matching_owner__'];
  const selectedUserSet = new Set(selectedUserIds.filter((id: string) => id !== '__professional_no_matching_owner__'));
  const ownerContacts = new Set<string>();
  for (const user of users) {
    const id = String(user?.id || user?._id || '').trim();
    if (!selectedUserSet.has(id)) continue;
    const email = String(user?.email || '').trim().toLowerCase();
    const phone = String(user?.phone || user?.phoneNumber || '').replace(/\D/g, '');
    if (email) ownerContacts.add('email:' + email);
    if (phone) ownerContacts.add('phone:' + phone);
  }
  const subscriberMatches = subscribers.filter(subscriber => {
    const id = String(subscriber?.id || subscriber?._id || '').trim();
    const email = String(subscriber?.email || '').trim().toLowerCase();
    const phone = String(subscriber?.phone || subscriber?.phoneNumber || '').replace(/\D/g, '');
    return (id && selectedUserSet.has(id)) || (email && ownerContacts.has('email:' + email)) || (phone && ownerContacts.has('phone:' + phone));
  }).map(subscriber => String(subscriber?.id || subscriber?._id || '').trim()).filter(Boolean);
  const existingSubscriberSelection = Array.isArray(filters.selectedSubscriberIds) && filters.selectedSubscriberIds.length
    ? new Set(filters.selectedSubscriberIds.map((id: any) => String(id)))
    : null;
  const selectedSubscriberIds = subscriberMatches.length
    ? subscriberMatches.filter(id => !existingSubscriberSelection || existingSubscriberSelection.has(id))
    : ['__professional_no_matching_owner__'];

  // The lifecycle resolver covers selected Ad/Job services using authoritative records,
  // while other selected entitlements continue to use the existing policy.
  const next: any = { ...filters, selectedUserIds, selectedSubscriberIds };
  if (entitlementFeatureIds.length) next.paidFeatureIds = entitlementFeatureIds;
  else {
    delete next.paidFeatureIds;
    delete next.featureStatus;
    delete next.featureExpiryWithinDays;
  }
  return next;
}