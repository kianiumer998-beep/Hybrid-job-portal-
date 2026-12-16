import express from 'express';
import { AdRepository, BroadcastRepository, FeatureFlagsRepository, JobRepository, UserRepository, parseDeadlineTimestamp } from '../db/repositories';
import { BroadcastAudienceGroupRepository } from '../db/repositories/BroadcastAudienceGroupRepository';
import { BroadcastTemplateRepository } from '../db/repositories/BroadcastTemplateRepository';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { requireAdminPermission } from '../auth/authManager';
import { isMongoConfigured } from '../db/mongodb';
import { hasSmsBroadcastConsent } from '../services/smsConsentPolicy';
import { classifyPaidJob } from '../../src/utils/adminPaidJobs';
import { matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../services/broadcastAudiencePolicy';
import { matchesBroadcastTargetAudience } from '../services/broadcastTargetPolicy';
import { BroadcastRecipientRepository, BroadcastRecipientStatus, getBroadcastContactFingerprint } from '../db/repositories/BroadcastRecipientRepository';
import { BroadcastScheduleRepository } from '../db/repositories/BroadcastScheduleRepository';
import {
  deliverChannelMessageWithDetails,
  getCommunicationChannelReadiness
} from '../services/communicationDeliveryService';

export const broadcastRouter = express.Router();

type ChannelName = 'Email' | 'WhatsApp' | 'SMS';

function maskEmail(email: string): string {
  const clean = email.trim();
  const parts = clean.split('@');
  if (parts.length !== 2) return 'email';
  return parts[0].slice(0, 2) + '***@' + parts[1];
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  return clean.length > 4 ? '***' + clean.slice(-4) : 'phone';
}

function matchesAudienceUser(user: any, targetAudience: string): boolean {
  return matchesBroadcastTargetAudience(user, targetAudience, 'user');
}

function matchesAudienceSubscriber(sub: any, targetAudience: string): boolean {
  return matchesBroadcastTargetAudience(sub, targetAudience, 'subscriber');
}

/**
 * Resolves paid Ad/Job owners from their authoritative records for lifecycle campaigns.
 * This supplements the Master Engine's entitlement records; it never writes to those records.
 */
async function applyProfessionalServiceLifecycle(
  rawFilters: unknown,
  filters: any,
  users: any[],
  subscribers: any[] = [],
  now = Date.now()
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
  const expiryDays = Math.max(1, Math.min(365, Number(campaign.masterExpiryDays) || 7));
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

// GET /api/broadcasts/channel-readiness - Check flags + encrypted provider gateway configuration
broadcastRouter.get('/channel-readiness', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    const [flags, channels] = await Promise.all([
      FeatureFlagsRepository.getFlags(),
      getCommunicationChannelReadiness()
    ]);
    res.json({ success: true, flags, channels });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Failed to check channel readiness' });
  }
});

// Admin-managed reusable message templates.
broadcastRouter.get('/templates', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try { return res.json({ success: true, templates: await BroadcastTemplateRepository.list() }); }
  catch (error: any) { return res.status(500).json({ success: false, message: error?.message || 'Could not load templates.' }); }
});

broadcastRouter.post('/templates', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try { return res.status(201).json({ success: true, template: await BroadcastTemplateRepository.create(req.body || {}) }); }
  catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not save template.' }); }
});

broadcastRouter.put('/templates/:templateId', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const template = await BroadcastTemplateRepository.update(String(req.params.templateId || ''), req.body || {});
    return template ? res.json({ success: true, template }) : res.status(404).json({ success: false, message: 'Template not found.' });
  } catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not update template.' }); }
});

broadcastRouter.delete('/templates/:templateId', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const deleted = await BroadcastTemplateRepository.delete(String(req.params.templateId || ''));
    return deleted ? res.json({ success: true }) : res.status(404).json({ success: false, message: 'Template not found.' });
  } catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not delete template.' }); }
});

// Dynamic audience groups: membership is recalculated from current account/entitlement data on every preview.
async function resolveDynamicGroup(group: any) {
  const [users, subscribers] = await Promise.all([UserRepository.getAllAsync(), SubscriberRepository.getAllSubscribers()]);
  let filters = parseBroadcastAudienceFilters(group.filters);
  const targetAudience = Array.isArray(group.targetAudiences) && group.targetAudiences.length
    ? '@professional:' + group.targetAudiences.join('|')
    : String(group.targetAudience || 'All Users');
  filters = await applyProfessionalServiceLifecycle(group.filters, filters, users, subscribers);
  const userMatches = users.filter((person: any) =>
    matchesBroadcastTargetAudience(person, targetAudience, 'user') &&
    matchesBroadcastAudienceFilters(person, filters, Date.now(), 'user')
  );
  const subscriberMatches = subscribers.filter((person: any) =>
    matchesBroadcastTargetAudience(person, targetAudience, 'subscriber') &&
    matchesBroadcastAudienceFilters(person, filters, Date.now(), 'subscriber')
  );
  return {
    estimatedRecipients: userMatches.length + subscriberMatches.length,
    users: userMatches.length,
    subscribers: subscriberMatches.length,
    evaluatedAt: new Date().toISOString()
  };
}

broadcastRouter.get('/groups', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const groups = await BroadcastAudienceGroupRepository.list();
    const items = await Promise.all(groups.map(async group => ({ ...group, ...(await resolveDynamicGroup(group)) })));
    return res.json({ success: true, groups: items });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load audience groups.' });
  }
});

broadcastRouter.post('/groups', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const group = await BroadcastAudienceGroupRepository.create({
      name: req.body?.name,
      description: req.body?.description,
      targetAudience: req.body?.targetAudience,
      targetAudiences: req.body?.targetAudiences,
      filters: req.body?.filters
    });
    return res.status(201).json({ success: true, group, ...(await resolveDynamicGroup(group)) });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not save dynamic audience group.' });
  }
});

broadcastRouter.put('/groups/:groupId', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const group = await BroadcastAudienceGroupRepository.update(String(req.params.groupId || ''), {
      name: req.body?.name,
      description: req.body?.description,
      targetAudience: req.body?.targetAudience,
      targetAudiences: req.body?.targetAudiences,
      filters: req.body?.filters
    });
    if (!group) return res.status(404).json({ success: false, message: 'Audience group not found.' });
    return res.json({ success: true, group, ...(await resolveDynamicGroup(group)) });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not update audience group.' });
  }
});

broadcastRouter.get('/groups/:groupId/preview', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const group = (await BroadcastAudienceGroupRepository.list()).find(item => item.id === String(req.params.groupId || ''));
    if (!group) return res.status(404).json({ success: false, message: 'Audience group not found.' });
    return res.json({ success: true, group, ...(await resolveDynamicGroup(group)) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not preview audience group.' });
  }
});

broadcastRouter.delete('/groups/:groupId', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const deleted = await BroadcastAudienceGroupRepository.delete(String(req.params.groupId || ''));
    return deleted ? res.json({ success: true }) : res.status(404).json({ success: false, message: 'Audience group not found.' });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not delete audience group.' });
  }
});

// Professional audience preview: read-only, no provider calls and no recipient records created.
broadcastRouter.post('/professional/preview', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const allowed = ['All Users','Job Seekers Only','Employers / Posters','Subscribed Members','Premium Members','SMS Subscribers','Unpaid / Expired Users','Government Job Seekers','Overseas / Gulf Candidates'];
    const requested = Array.isArray(req.body?.targetAudiences) ? req.body.targetAudiences : [];
    if (requested.length > 9 || requested.some((value: any) => !allowed.includes(String(value)))) {
      return res.status(400).json({ success: false, message: 'Invalid audience selection.' });
    }
    const target = requested.length ? '@professional:' + requested.join('|') : '@professional:none';
    let filters = parseBroadcastAudienceFilters(req.body?.filters);
    const [users, subscribers] = await Promise.all([UserRepository.getAllAsync(), SubscriberRepository.getAllSubscribers()]);
    filters = await applyProfessionalServiceLifecycle(req.body?.filters, filters, users, subscribers);
    const matched = [
      ...users.filter((person: any) => matchesBroadcastTargetAudience(person, target, 'user') && matchesBroadcastAudienceFilters(person, filters, Date.now(), 'user')),
      ...subscribers.filter((person: any) => matchesBroadcastTargetAudience(person, target, 'subscriber') && matchesBroadcastAudienceFilters(person, filters, Date.now(), 'subscriber'))
    ];
    const ids = new Set<string>();
    const emails = new Set<string>();
    const phones = new Set<string>();
    const smsPhones = new Set<string>();
    for (const person of matched) {
      const id = String(person?.id || person?._id || '').trim();
      if (id) ids.add(id);
      const email = String(person?.email || '').trim().toLowerCase();
      const phone = String(person?.phone || person?.phoneNumber || '').replace(/\D/g, '');
      if (email) emails.add(email);
      if (phone) phones.add(phone);
      if (phone && hasSmsBroadcastConsent(person)) smsPhones.add(phone);
    }
    return res.json({
      success: true,
      evaluatedAt: new Date().toISOString(),
      matchedRecords: matched.length,
      uniquePortalAccounts: ids.size,
      uniqueContacts: { email: emails.size, whatsapp: phones.size, smsOptedIn: smsPhones.size },
      filtersApplied: Object.keys(filters)
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not preview professional audience.' });
  }
});

// GET /api/broadcasts - Fetch all broadcast campaigns (Admin only)
broadcastRouter.get('/', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) {
    return res.status(503).json({ success: false, message: 'Database unavailable' });
  }

  try {
    const campaigns = await BroadcastRepository.getAll();
    res.json({ success: true, campaigns });
  } catch (err: any) {
    console.error('[BroadcastRoutes] Failed to fetch campaigns:', err);
    res.status(500).json({ success: false, message: err?.message || 'Failed to fetch broadcast campaigns' });
  }
});

// POST /api/broadcasts - Create a new broadcast campaign draft (Admin only)
broadcastRouter.post('/', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) {
    return res.status(503).json({ success: false, message: 'Database unavailable' });
  }

  try {
    const { title, channel, targetAudience, subject, messageBody, categoryFilter, recipientsCount, linkedAdId, linkedJobId } = req.body;

    // Check authoritative backend feature flags
    const flags = await FeatureFlagsRepository.getFlags();
    const cleanChannel = String(channel || '').trim();

    if (cleanChannel === 'Email' && !flags.enableEmailAlerts) {
      return res.status(403).json({
        success: false,
        message: 'Channel Disabled: Email broadcast campaigns are currently disabled by administrator.'
      });
    }

    if (cleanChannel === 'WhatsApp' && !flags.enableWhatsAppAlerts) {
      return res.status(403).json({
        success: false,
        message: 'Channel Disabled: WhatsApp broadcast campaigns are currently disabled by administrator.'
      });
    }

    if (cleanChannel === 'SMS' && flags.enableSmsAlerts !== true) {
      return res.status(403).json({
        success: false,
        message: 'Channel Disabled: SMS broadcasts are currently disabled by administrator.'
      });
    }

    if (cleanChannel === 'Multi-Channel') {
      const enabledCount = [
        flags.enableEmailAlerts === true,
        flags.enableWhatsAppAlerts === true,
        flags.enableSmsAlerts === true
      ].filter(Boolean).length;
      if (enabledCount === 0) {
        return res.status(403).json({
          success: false,
          message: 'Channel Disabled: Multi-Channel broadcast requires at least one alert channel (Email, WhatsApp, or SMS) enabled.'
        });
      }
    }

    const created = await BroadcastRepository.createCampaign({
      title,
      channel,
      targetAudience,
      subject,
      messageBody,
      categoryFilter,
      recipientsCount,
      linkedAdId,
      linkedJobId
    });

    res.status(201).json({ success: true, campaign: created });
  } catch (err: any) {
    if (err?.message?.includes('Duplicate Campaign Error') || err?.code === 11000) {
      return res.status(409).json({ success: false, message: err.message || 'Duplicate campaign ID conflict' });
    }
    if (err?.message?.includes('Validation Error')) {
      return res.status(400).json({ success: false, message: err.message });
    }
    console.error('[BroadcastRoutes] Failed to create campaign:', err);
    res.status(500).json({ success: false, message: err?.message || 'Failed to create broadcast campaign' });
  }
});

// Admin schedule management.
broadcastRouter.get('/schedules', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const [schedules, readiness] = await Promise.all([
      BroadcastScheduleRepository.list(),
      getCommunicationChannelReadiness()
    ]);
    const anyReady = readiness.email.ready || readiness.whatsapp.ready || readiness.sms.ready;
    res.json({ success: true, schedules, dispatchEnabled: anyReady, readiness });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not load schedules' });
  }
});

broadcastRouter.post('/:campaignId/schedule', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    if (campaign.status !== 'Draft' && campaign.status !== 'Scheduled') {
      return res.status(409).json({ success: false, message: 'Only Draft or Scheduled campaigns can be scheduled.' });
    }
    const [schedule, readiness] = await Promise.all([
      BroadcastScheduleRepository.schedule(campaign.id, String(req.body?.scheduledAt || ''), String(req.body?.timezone || 'Asia/Karachi')),
      getCommunicationChannelReadiness()
    ]);
    await BroadcastRepository.setCampaignStatus(campaign.id, 'Scheduled', schedule.scheduledAt);
    const anyReady = readiness.email.ready || readiness.whatsapp.ready || readiness.sms.ready;
    res.status(201).json({
      success: true,
      schedule,
      dispatchEnabled: anyReady,
      message: anyReady
        ? 'Schedule saved. The automatic dispatcher will process it at the selected time; manual dispatch remains available.'
        : 'Schedule saved. It will wait and retry automatically when a selected, enabled gateway becomes ready.'
    });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err?.message || 'Could not save campaign schedule' });
  }
});

broadcastRouter.patch('/:campaignId/schedule-state', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const state = req.body?.state;
    if (!['Paused', 'Cancelled', 'WaitingForProvider'].includes(state)) return res.status(400).json({ success: false, message: 'Invalid schedule state.' });
    const result = await BroadcastScheduleRepository.updateState(campaign.id, state);
    if (state === 'Cancelled') await BroadcastRepository.setCampaignStatus(campaign.id, 'Draft', null);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err?.message || 'Could not update schedule' });
  }
});

// Recipient-level delivery ledger.
broadcastRouter.post('/:campaignId/prepare-recipients', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const flags = await FeatureFlagsRepository.getFlags();
    const allowedChannels: ChannelName[] =
      campaign.channel === 'Email' ? ['Email'] :
      campaign.channel === 'WhatsApp' ? ['WhatsApp'] :
      campaign.channel === 'SMS' ? ['SMS'] :
      campaign.channel === 'Multi-Channel' ? ['Email', 'WhatsApp', 'SMS'] : [];
    if (!allowedChannels.length) return res.status(400).json({ success: false, message: 'This campaign channel cannot create recipient delivery records.' });
    const enabledChannels = allowedChannels.filter(ch =>
      ch === 'Email' ? flags.enableEmailAlerts === true :
      ch === 'WhatsApp' ? flags.enableWhatsAppAlerts === true :
      flags.enableSmsAlerts === true
    );
    const incoming = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    const clean = incoming.filter((r: any) => r && typeof r.subscriberId === 'string' && allowedChannels.includes(r.channel) && enabledChannels.includes(r.channel) && (!r.customContact || r.customContact.consentConfirmed === true));
    const result = await BroadcastRecipientRepository.prepare(campaign.id, clean);
    res.status(201).json({ success: true, ...result, enabledChannels, message: 'Recipients prepared. Ready for live provider dispatch.' });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err?.message || 'Could not prepare campaign recipients' });
  }
});

// POST /api/broadcasts/:campaignId/dispatch - Execute real provider deliveries & record Sent / Failed ledger
broadcastRouter.post('/:campaignId/dispatch', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });

  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });

    const retryFailedOnly = Boolean(req.body?.retryFailedOnly);
    const requestedChannels: ChannelName[] | null = Array.isArray(req.body?.selectedChannels)
      ? req.body.selectedChannels.filter((c: any): c is ChannelName => ['Email', 'WhatsApp', 'SMS'].includes(c))
      : null;
    const batchLimit = Math.min(500, Math.max(1, Math.floor(Number(req.body?.limit) || 250)));

    const [flags, readiness, allUsers, allSubscribers] = await Promise.all([
      FeatureFlagsRepository.getFlags(),
      getCommunicationChannelReadiness(),
      UserRepository.getAllAsync(),
      SubscriberRepository.getAllSubscribers()
    ]);

    let savedProfessionalChannels: ChannelName[] = [];
    try {
      const stored = JSON.parse(String(campaign.categoryFilter || '{}'));
      const values = stored?.professionalCampaign?.channels;
      if (Array.isArray(values)) savedProfessionalChannels = values.filter((value: any): value is ChannelName => ['Email', 'WhatsApp', 'SMS'].includes(value));
    } catch { /* Legacy category filters are not JSON; retain legacy channel defaults. */ }
    const campaignChannels: ChannelName[] =
      campaign.channel === 'Email'
        ? ['Email']
        : campaign.channel === 'WhatsApp'
        ? ['WhatsApp']
        : campaign.channel === 'SMS'
        ? ['SMS']
        : campaign.channel === 'Multi-Channel'
        ? (requestedChannels && requestedChannels.length > 0 ? requestedChannels : savedProfessionalChannels.length ? savedProfessionalChannels : ['Email', 'WhatsApp', 'SMS'])
        : [];

    if (campaignChannels.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Only Email, WhatsApp, SMS, and Multi-Channel campaigns can be dispatched through communication gateways.'
      });
    }

    const activeChannels = campaignChannels.filter((ch) =>
      ch === 'Email'
        ? flags.enableEmailAlerts === true
        : ch === 'WhatsApp'
        ? flags.enableWhatsAppAlerts === true
        : flags.enableSmsAlerts === true
    );

    if (activeChannels.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'All selected communication channels are currently disabled in Global Feature Switches.'
      });
    }

    // Resolve audience people map keyed by subscriber/user ID
    let audienceFilters = parseBroadcastAudienceFilters(campaign.categoryFilter);
    audienceFilters = await applyProfessionalServiceLifecycle(campaign.categoryFilter, audienceFilters, allUsers, allSubscribers);
    let effectiveTargetAudience: string = campaign.targetAudience;
    try {
      const storedFilters = JSON.parse(String(campaign.categoryFilter || '{}'));
      const storedAudiences = storedFilters?.professionalCampaign?.targetAudiences;
      if (Array.isArray(storedAudiences)) effectiveTargetAudience = storedAudiences.length ? '@professional:' + storedAudiences.join('|') : '@professional:none';
    } catch { /* Legacy campaign filters retain their stored targetAudience. */ }
    const personById = new Map<string, any>();
    const preparedRows: Array<{ subscriberId: string; recipientName?: string; channel: ChannelName; contactMask?: string; contactFingerprint?: string }> = [];
    const audienceDiagnostics = { usersScanned: allUsers.length, subscribersScanned: allSubscribers.length, audienceMatched: 0, missingPhone: 0, smsConsentExcluded: 0 };

    const addPerson = (person: any) => {
      const subscriberId = String(person?.id || '').trim();
      if (!subscriberId) return;
      if (!personById.has(subscriberId)) {
        personById.set(subscriberId, person);
      }
      const email = String(person?.email || '').trim();
      const phone = String(person?.phone || person?.phoneNumber || '').trim();
      const name = String(person?.name || '').trim();
      if (activeChannels.includes('SMS')) {
        if (!phone) audienceDiagnostics.missingPhone++;
        else if (!hasSmsBroadcastConsent(person)) audienceDiagnostics.smsConsentExcluded++;
      }

      for (const ch of activeChannels) {
        if (ch === 'Email') {
          if (!email) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || email,
            channel: 'Email',
            contactMask: maskEmail(email),
            contactFingerprint: getBroadcastContactFingerprint(email, 'Email')
          });
        } else if (ch === 'WhatsApp') {
          if (!phone) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || maskPhone(phone),
            channel: 'WhatsApp',
            contactMask: maskPhone(phone),
            contactFingerprint: getBroadcastContactFingerprint(phone, 'WhatsApp')
          });
        } else if (ch === 'SMS') {
          // Marketing/broadcast SMS must be explicitly opted in by the recipient.
          if (!phone || !hasSmsBroadcastConsent(person)) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || maskPhone(phone),
            channel: 'SMS',
            contactMask: maskPhone(phone),
            contactFingerprint: getBroadcastContactFingerprint(phone, 'SMS')
          });
        }
      }
    };

    for (const u of allUsers) {
      if (matchesAudienceUser(u, effectiveTargetAudience) && matchesBroadcastAudienceFilters(u, audienceFilters, Date.now(), 'user')) {
        audienceDiagnostics.audienceMatched++;
        addPerson(u);
      }
    }
    for (const s of allSubscribers) {
      if (matchesAudienceSubscriber(s, effectiveTargetAudience) && matchesBroadcastAudienceFilters(s, audienceFilters, Date.now(), 'subscriber')) {
        audienceDiagnostics.audienceMatched++;
        addPerson(s);
      }
    }

    // Prepare ledger entries if not already created
    if (preparedRows.length > 0 && !retryFailedOnly) {
      await BroadcastRecipientRepository.prepare(campaign.id, preparedRows.slice(0, 10000));
    }

    // Pull rows eligible for dispatch
    const queue = await BroadcastRecipientRepository.listForDispatch(campaign.id, retryFailedOnly, 10000);
    const channelQueue = queue.filter((row) => activeChannels.includes(row.channel));

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let queuedCount = 0;

    const seenContactKeys = new Set<string>();
    const deduplicatedQueue: Array<{ row: any; person: any }> = [];
    // Scan the entire pending campaign ledger before selecting this delivery batch.
    // This prevents a duplicate contact in a later batch from being sent again.
    for (const row of channelQueue) {
      const person = await BroadcastRecipientRepository.resolveRecipientPerson(row, personById.get(row.subscriberId));
      const rawContact = row.channel === 'Email'
        ? String(person?.email || '').trim().toLowerCase()
        : String(person?.phone || person?.phoneNumber || '').replace(/\D/g, '');
      const contactKey = rawContact ? row.channel + ':' + rawContact : '';
      if (contactKey && seenContactKeys.has(contactKey)) {
        await BroadcastRecipientRepository.recordProviderOutcome({
          campaignId: campaign.id,
          subscriberId: row.subscriberId,
          channel: row.channel,
          outcome: 'Skipped',
          failureReason: 'Duplicate contact excluded: the same normalized contact is already included for this channel.'
        });
        skippedCount++;
        continue;
      }
      if (contactKey) seenContactKeys.add(contactKey);
      deduplicatedQueue.push({ row, person });
    }
    const dispatchQueue = deduplicatedQueue.slice(0, batchLimit);
    for (const { row, person } of dispatchQueue) {
      const displayName = String(person?.name || row.recipientName || 'Candidate').trim();
      const personalizedSubject = String(campaign.subject || campaign.title || 'Portal Update')
        .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName);
      const websiteUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '');
      const personalizedBody = String(campaign.messageBody || '')
        .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName)
        .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl);

      let result;
      if (!person) {
        result = {
          ok: false,
          provider: 'directory',
          error: 'Matching user/subscriber contact record no longer exists or lacks contact info.'
        };
      } else if (row.channel === 'SMS' && !hasSmsBroadcastConsent(person)) {
        // Re-check consent at dispatch time; prepared recipient rows are not trusted
        // as proof of opt-in because they may be stale or client-submitted.
        result = { ok: false, provider: 'consent', error: 'SMS skipped: recipient has not opted in to SMS alerts.' };
      } else {
        const chLower = row.channel.toLowerCase() as 'email' | 'whatsapp' | 'sms';
        result = await deliverChannelMessageWithDetails(
          person,
          chLower,
          personalizedSubject,
          personalizedBody,
          `broadcast:${campaign.id}:${row.subscriberId}:${row.channel.toLowerCase()}`,
          row.channel === 'SMS'
            ? { broadcastCampaignId: campaign.id, broadcastSubscriberId: row.subscriberId, broadcastChannel: 'SMS' }
            : undefined
        );
      }

      await BroadcastRecipientRepository.recordProviderOutcome({
        campaignId: campaign.id,
        subscriberId: row.subscriberId,
        channel: row.channel,
        outcome: result.queued ? 'Queued' : result.ok ? 'Sent' : result.provider === 'consent' ? 'Skipped' : 'Failed',
        providerMessageId: result.messageId,
        failureReason: result.error
      });

      if (result.queued) queuedCount++;
      else if (result.ok) sentCount++;
      else if (result.provider === 'consent') skippedCount++;
      else failedCount++;
    }

    const [summary, historyList] = await Promise.all([
      BroadcastRecipientRepository.summary(campaign.id),
      BroadcastRecipientRepository.list(campaign.id, 1, 100)
    ]);

    const totalSent = Number(summary.counts.Sent || 0) + Number(summary.counts.Delivered || 0);
    const totalFailed = Number(summary.counts.Failed || 0);
    const updatedCampaign = await BroadcastRepository.markCampaignDeliveryResult(campaign.id, {
      status: totalSent > 0 ? 'Sent' : totalFailed > 0 ? 'Failed' : campaign.status,
      sentAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
      recipientsCount: summary.total || preparedRows.length,
      sentCount: totalSent,
      failedCount: totalFailed
    });

    res.json({
      success: true,
      processedCount: dispatchQueue.length + skippedCount,
      sentCount,
      failedCount,
      skippedCount,
      queuedCount,
      activeChannels,
      readiness,
      audienceDiagnostics,
      summary,
      items: historyList.items,
      total: historyList.total,
      campaign: updatedCampaign,
      message:
        channelQueue.length === 0
          ? `No pending/failed recipients to dispatch. Audience matches: ${audienceDiagnostics.audienceMatched}; missing phone: ${audienceDiagnostics.missingPhone}; SMS consent not enabled: ${audienceDiagnostics.smsConsentExcluded}. Already processed recipients are not resent by reusing the same campaign.`
          : `Dispatch finished: ${sentCount} sent, ${queuedCount} queued for manual/provider follow-up, ${failedCount} failed across ${activeChannels.join(', ')}.`
    });
  } catch (err: any) {
    console.error('[BroadcastRoutes] Dispatch failed:', err);
    res.status(500).json({ success: false, message: err?.message || 'Broadcast dispatch failed' });
  }
});

// Manual confirmation is recorded only after an admin confirms tapping Send on Android.
broadcastRouter.post('/:campaignId/recipients/:subscriberId/whatsapp-assisted-confirm', requireAdminPermission('settings.manage'), async (req: any, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const result = await BroadcastRecipientRepository.confirmAndroidAssistedSend(campaign.id, String(req.params.subscriberId || ''));
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not confirm manual WhatsApp Send.' });
  }
});

broadcastRouter.get('/:campaignId/recipients', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 50);
    const statusParam = String(req.query.status || 'ALL') as BroadcastRecipientStatus | 'ALL';
    const result = await BroadcastRecipientRepository.list(campaign.id, page, pageSize, statusParam);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not load recipient history' });
  }
});

broadcastRouter.get('/:campaignId/recipient-summary', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const summary = await BroadcastRecipientRepository.summary(campaign.id);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not load recipient summary' });
  }
});

// Retry resets failed records and optionally invokes live dispatch
broadcastRouter.post('/:campaignId/retry-failed', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const result = await BroadcastRecipientRepository.retryFailed(campaign.id);
    res.json({ success: true, ...result, message: 'Failed recipients queued for retry dispatch.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not retry failed recipients' });
  }
});

// POST /api/broadcasts/import-legacy - Safely import valid user-created legacy campaigns (Admin only)
broadcastRouter.post('/import-legacy', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) {
    return res.status(503).json({ success: false, message: 'Database unavailable' });
  }

  try {
    const { campaigns } = req.body;
    if (!Array.isArray(campaigns)) {
      return res.status(400).json({ success: false, message: 'Validation Error: Expected an array of campaigns.' });
    }

    const result = await BroadcastRepository.importLegacyCampaigns(campaigns);
    res.json({ ...result });
  } catch (err: any) {
    if (err?.message?.includes('Validation Error')) {
      return res.status(400).json({ success: false, message: err.message });
    }
    console.error('[BroadcastRoutes] Failed to import legacy campaigns:', err);
    res.status(500).json({ success: false, message: err?.message || 'Failed to import legacy campaigns' });
  }
});