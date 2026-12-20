import express from 'express';
import { randomUUID } from 'crypto';
import { BroadcastRepository, FeatureFlagsRepository, UserRepository, AuditRepository } from '../db/repositories';
import { BroadcastAudienceGroupRepository } from '../db/repositories/BroadcastAudienceGroupRepository';
import { BroadcastTemplateRepository } from '../db/repositories/BroadcastTemplateRepository';
import { SubscriberRepository } from '../db/repositories/SubscriberRepository';
import { requireAdminPermission } from '../auth/authManager';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from '../services/smsConsentPolicy';
import { allowsBroadcastRecipientConsentOverride, matchesBroadcastAudienceFilters, parseBroadcastAudienceFilters } from '../services/broadcastAudiencePolicy';
import { matchesBroadcastTargetAudience } from '../services/broadcastTargetPolicy';
import { BroadcastRecipientRepository, BroadcastRecipientStatus } from '../db/repositories/BroadcastRecipientRepository';
import { BroadcastScheduleRepository } from '../db/repositories/BroadcastScheduleRepository';
import { renderBroadcastMessage } from '../services/broadcastMessageFormatter';
import {
  createTransactionalMessage,
  getTransactionalDeliveryReport,
  getTransactionalMessageConfig,
  getTransactionalMessageHistory,
  saveTransactionalMessageConfig,
  sendTransactionalTest,
  TRANSACTIONAL_EVENT_DEFINITIONS
} from '../services/transactionalMessageService';
import { getSmartNotificationSettings, saveSmartNotificationSettings } from '../services/smartNotificationScheduler';
import { listUnifiedSchedules, listUnifiedDeliveryLogs, createUnifiedSchedule, updateUnifiedSchedule, controlUnifiedSchedule, triggerUnifiedEvent, previewUnifiedSchedule, type SmartScheduleInput } from '../services/unifiedNotificationScheduler';

import {
  deliverChannelMessageWithDetails,
  getCommunicationChannelReadiness
} from '../services/communicationDeliveryService';

export const broadcastRouter = express.Router();

/** Unified Smart Notification Scheduler: durable admin-managed schedules. */

broadcastRouter.post('/unified-schedules/trigger/:eventKey', requireAdminPermission('settings.manage'), async (req,res) => {
  try { const result=await triggerUnifiedEvent(String(req.params.eventKey), req.body?.context || {}); return res.json({success:true,...result}); }
  catch(error:any) { return res.status(400).json({success:false,message:error?.message || 'Event trigger failed.'}); }
});

broadcastRouter.post('/unified-schedules/preview', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const preview = await previewUnifiedSchedule(req.body as SmartScheduleInput);
    return res.json({ success: true, preview });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Audience preview failed.' });
  }
});
broadcastRouter.get('/unified-schedules', requireAdminPermission('settings.manage'), async (_req, res) => {
  try { return res.json({ success: true, schedules: await listUnifiedSchedules(Number(_req.query.limit) || 200) }); }
  catch (error:any) { return res.status(503).json({ success:false, message:error?.message || 'Could not load schedules.' }); }
});
broadcastRouter.post('/unified-schedules', requireAdminPermission('settings.manage'), async (req:any,res) => {
  try { const schedule=await createUnifiedSchedule(req.body as SmartScheduleInput, req.user?.name || req.user?.email || 'Administrator'); return res.status(201).json({success:true,schedule,message:'Notification schedule created.'}); }
  catch(error:any) { return res.status(400).json({success:false,message:error?.message || 'Could not create schedule.'}); }
});
broadcastRouter.put('/unified-schedules/:id', requireAdminPermission('settings.manage'), async (req,res) => {
  try { const schedule=await updateUnifiedSchedule(String(req.params.id),req.body||{}); if(!schedule)return res.status(404).json({success:false,message:'Schedule not found.'}); return res.json({success:true,schedule}); }
  catch(error:any) { return res.status(400).json({success:false,message:error?.message || 'Could not update schedule.'}); }
});
broadcastRouter.get('/unified-schedules/:id/deliveries', requireAdminPermission('settings.manage'), async (req,res) => {
  try { return res.json({ success:true, deliveries: await listUnifiedDeliveryLogs(String(req.params.id), Number(req.query.limit) || 200) }); }
  catch(error:any) { return res.status(503).json({ success:false, message:error?.message || 'Could not load delivery logs.' }); }
});
broadcastRouter.post('/unified-schedules/:id/:action', requireAdminPermission('settings.manage'), async (req,res) => {
  const action=String(req.params.action);
  if(!['pause','resume','cancel','delete','run','retry-failed'].includes(action)) return res.status(400).json({success:false,message:'Unsupported schedule action.'});
  try { const result=await controlUnifiedSchedule(String(req.params.id),action as any); if(!result)return res.status(404).json({success:false,message:'Schedule not found.'}); return res.json({success:true,result}); }
  catch(error:any) { return res.status(500).json({success:false,message:error?.message || 'Schedule action failed.'}); }
});


/** Admin-managed timing controls for automatic profile and CV reminders. */
broadcastRouter.get('/smart-notification-settings', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try { return res.json({ success: true, settings: await getSmartNotificationSettings() }); }
  catch (error: any) { return res.status(500).json({ success: false, message: error?.message || 'Could not load reminder settings.' }); }
});

broadcastRouter.put('/smart-notification-settings', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try { const settings = await saveSmartNotificationSettings(req.body || {}); return res.json({ success: true, settings, message: 'Smart reminder timing saved.' }); }
  catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not save reminder settings.' }); }
});

/** Admin visibility and controlled retry for durable profile/CV reminder events. */
broadcastRouter.get('/smart-notification-events', requireAdminPermission('settings.manage'), async (_req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const db = await getMongoDb();
    const events = await db.collection('smart_notification_events').find(
      {}, { projection: { _id: 0, eventId: 1, userId: 1, kind: 1, state: 1, attempts: 1, channelResults: 1, dueAt: 1, nextAttemptAt: 1, note: 1, createdAt: 1, updatedAt: 1 } }
    ).sort({ updatedAt: -1 }).limit(200).toArray();
    return res.json({ success: true, events });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load smart notification events.' });
  }
});

broadcastRouter.post('/smart-notification-events/:eventId/retry', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const eventId = String(req.params.eventId || '').slice(0, 240);
    const result = await (await getMongoDb()).collection('smart_notification_events').updateOne(
      { eventId, state: { $in: ['pending', 'failed'] } },
      { $set: { state: 'pending', nextAttemptAt: new Date().toISOString(), updatedAt: new Date().toISOString(), note: 'Retry requested by administrator.' }, $unset: { leaseUntil: '' } }
    );
    if (!result.matchedCount) return res.status(404).json({ success: false, message: 'A retryable event was not found.' });
    return res.json({ success: true, message: 'Event queued for retry.' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not queue event retry.' });
  }
});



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
  // Manual-only campaigns must never fall through to the portal audience.
  if (String(targetAudience || '').trim().toLowerCase() === 'no audience') return false;
  return matchesBroadcastTargetAudience(user, targetAudience, 'user');
}

function matchesAudienceSubscriber(sub: any, targetAudience: string): boolean {
  // Manual-only campaigns must never fall through to the portal audience.
  if (String(targetAudience || '').trim().toLowerCase() === 'no audience') return false;
  return matchesBroadcastTargetAudience(sub, targetAudience, 'subscriber');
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
  const filters = parseBroadcastAudienceFilters(group.filters);
  const userMatches = users.filter((person: any) =>
    matchesBroadcastTargetAudience(person, group.targetAudience, 'user') &&
    matchesBroadcastAudienceFilters(person, filters, Date.now(), 'user')
  );
  const subscriberMatches = subscribers.filter((person: any) =>
    matchesBroadcastTargetAudience(person, group.targetAudience, 'subscriber') &&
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
      targetAudience: req.body?.targetAudience,
      filters: req.body?.filters
    });
    return res.status(201).json({ success: true, group, ...(await resolveDynamicGroup(group)) });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not save dynamic audience group.' });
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

// Transactional Message Center: account/service/security messages only; promotional campaigns stay in Broadcast Campaigns.
broadcastRouter.get('/transactional/settings', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    const [config, readiness] = await Promise.all([getTransactionalMessageConfig(), getCommunicationChannelReadiness()]);
    return res.json({ success: true, config, events: TRANSACTIONAL_EVENT_DEFINITIONS, readiness });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load transactional settings.' });
  }
});

broadcastRouter.put('/transactional/settings', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const config = await saveTransactionalMessageConfig(req.body?.config);
    try {
      await AuditRepository.addAfterPrimaryOperation({
        user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
        role: (req as any).user?.role || 'Administrator',
        action: 'Transactional Message Center Settings Updated',
        target: 'Transactional Message Center',
        status: 'Success',
        metadata: { masterEnabled: config.masterEnabled, enabledEvents: Object.keys(config.events || {}).filter(key => config.events[key]?.enabled === true) }
      }, 'PUT /api/broadcasts/transactional/settings');
    } catch (auditError: any) {
      console.warn('[Transactional Message Center] Settings audit failed:', auditError?.message || auditError);
    }
    return res.json({ success: true, config, message: 'Transactional Message Center settings saved.' });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not save transactional settings.' });
  }
});

broadcastRouter.post('/transactional/test', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const channel = req.body?.channel as ChannelName;
    const recipient = String(req.body?.recipient || '').trim();
    const result = await sendTransactionalTest(channel, String(req.body?.provider || 'system'), recipient, String(req.body?.message || ''));
    return res.json({ success: result.ok || result.queued, result, message: result.ok ? 'Test message accepted by the selected gateway.' : result.error || 'Test message could not be sent.' });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Transactional test failed.' });
  }
});

broadcastRouter.post('/transactional/messages', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const result = await createTransactionalMessage(req.body || {}, req.user || {});
    try {
      await AuditRepository.addAfterPrimaryOperation({
        user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
        role: (req as any).user?.role || 'Administrator',
        action: 'Transactional Message Created',
        target: result.job.title,
        status: 'Success',
        metadata: { messageId: result.job.id, purpose: result.job.purpose, channels: result.job.channels, recipientCount: result.job.selectedUserIds.length, status: result.job.status, scheduledAt: result.job.scheduledAt }
      }, 'POST /api/broadcasts/transactional/messages');
    } catch (auditError: any) {
      console.warn('[Transactional Message Center] Message audit failed:', auditError?.message || auditError);
    }
    return res.status(201).json({
      success: true,
      job: {
        id: result.job.id, title: result.job.title, purpose: result.job.purpose,
        channels: result.job.channels, status: result.job.status, scheduledAt: result.job.scheduledAt,
        createdAt: result.job.createdAt, sentCount: result.job.sentCount, failedCount: result.job.failedCount,
        pendingCount: result.job.pendingCount, skippedCount: result.job.skippedCount
      },
      result: result.result,
      immediate: result.immediate === true,
      message: result.immediate === true
        ? 'Queued for immediate dispatch. Background worker will start shortly.'
        : 'Transactional message scheduled.'
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not create transactional message.' });
  }
});

broadcastRouter.get('/transactional/messages', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const messages = await getTransactionalMessageHistory(Number(req.query.limit) || 100);
    return res.json({ success: true, messages });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load transactional message history.' });
  }
});

broadcastRouter.get('/transactional/messages/:messageId/report', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const report = await getTransactionalDeliveryReport(String(req.params.messageId || ''));
    return res.json({ success: true, ...report });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load transactional delivery report.' });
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
    const { title, channel, targetAudience, subject, messageBody, categoryFilter, recipientsCount, linkedAdId, providers } = req.body;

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
      providers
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
      BroadcastScheduleRepository.schedule(campaign.id, String(req.body?.scheduledAt || ''), String(req.body?.timezone || 'Asia/Karachi'), { purpose: req.body?.purpose, mode: req.body?.mode, recurrence: req.body?.recurrence, intervalMinutes: req.body?.intervalMinutes, eventDelayMinutes: req.body?.eventDelayMinutes }),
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

broadcastRouter.patch('/:campaignId/schedule', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found.' });
    const schedule = await BroadcastScheduleRepository.reschedule(campaign.id, String(req.body?.scheduledAt || ''), String(req.body?.timezone || 'Asia/Karachi'));
    await BroadcastRepository.setCampaignStatus(campaign.id, 'Scheduled', schedule.scheduledAt);
    return res.json({ success: true, schedule, message: 'Schedule updated successfully.' });
  } catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not update schedule.' }); }
});

broadcastRouter.delete('/:campaignId/schedule', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const result = await BroadcastScheduleRepository.remove(String(req.params.campaignId || ''));
    await BroadcastRepository.setCampaignStatus(String(req.params.campaignId || ''), 'Draft', null);
    return res.json({ success: true, ...result });
  } catch (error: any) { return res.status(400).json({ success: false, message: error?.message || 'Could not delete schedule.' }); }
});

broadcastRouter.patch('/:campaignId/schedule-state', requireAdminPermission('settings.manage'), async (req, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const state = req.body?.state;
    if (!['Paused', 'Cancelled', 'WaitingForProvider', 'Scheduled'].includes(state)) return res.status(400).json({ success: false, message: 'Invalid schedule state.' });
    const result = await BroadcastScheduleRepository.updateState(campaign.id, state);
    if (state === 'Cancelled') await BroadcastRepository.setCampaignStatus(campaign.id, 'Draft', null);
    if (state === 'Scheduled') await BroadcastRepository.setCampaignStatus(campaign.id, 'Scheduled', null);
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
    const resendAll = Boolean(req.body?.resendAll);
    const resendOperationId = resendAll
      ? (String(req.body?.resendOperationId || '').trim().slice(0, 120) || randomUUID())
      : undefined;
    // Keep the provider idempotency key stable across continuation batches/recovery retries.
    const resendNonce = resendOperationId ? `:resend:${resendOperationId}` : '';
    const requestedChannels: ChannelName[] | null = Array.isArray(req.body?.selectedChannels)
      ? req.body.selectedChannels.filter((c: any): c is ChannelName => ['Email', 'WhatsApp', 'SMS'].includes(c))
      : null;
    const requestedProviders = req.body?.providers && typeof req.body.providers === 'object' ? req.body.providers : (campaign.providers || {});
    const allowedProviders: Record<'email' | 'whatsapp' | 'sms', string[]> = {
      email: ['smtp', 'resend', 'sendgrid'],
      whatsapp: ['meta-cloud', 'twilio', 'qr-gateway', 'android-assisted'],
      sms: ['disabled', 'android-sim', 'twilio']
    };
    const providerOverrides: Partial<Record<'email' | 'whatsapp' | 'sms', string>> = {};
    for (const key of ['email', 'whatsapp', 'sms'] as const) {
      if (requestedProviders[key] !== undefined && !['configured', 'system'].includes(String(requestedProviders[key]))) {
        const provider = String(requestedProviders[key]);
        if (!allowedProviders[key].includes(provider)) {
          return res.status(400).json({ success: false, message: 'Unsupported ' + key.toUpperCase() + ' provider selection.' });
        }
        providerOverrides[key] = provider;
      }
    }
    const batchLimit = Math.min(500, Math.max(1, Math.floor(Number(req.body?.limit) || 250)));

    const [flags, readiness, allUsers, allSubscribers] = await Promise.all([
      FeatureFlagsRepository.getFlags(),
      getCommunicationChannelReadiness(providerOverrides),
      UserRepository.getAllAsync(),
      SubscriberRepository.getAllSubscribers()
    ]);

    const campaignChannels: ChannelName[] =
      campaign.channel === 'Email'
        ? ['Email']
        : campaign.channel === 'WhatsApp'
        ? ['WhatsApp']
        : campaign.channel === 'SMS'
        ? ['SMS']
        : campaign.channel === 'Multi-Channel'
        ? (requestedChannels && requestedChannels.length > 0 ? requestedChannels : (campaign.selectedChannels?.length ? campaign.selectedChannels : ['Email', 'WhatsApp', 'SMS']))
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
    const audienceFilters = parseBroadcastAudienceFilters(campaign.categoryFilter);
    const personById = new Map<string, any>();
    const preparedRows: Array<{ subscriberId: string; recipientName?: string; channel: ChannelName; contactMask?: string }> = [];
    const audienceDiagnostics = { usersScanned: allUsers.length, subscribersScanned: allSubscribers.length, audienceMatched: 0, missingPhone: 0, smsConsentExcluded: 0 };
    const hasExplicitSelection = Boolean(audienceFilters.selectedUserIds?.length || audienceFilters.selectedSubscriberIds?.length);
    const policyFor = (channel: ChannelName) =>
      hasExplicitSelection && audienceFilters.recipientPolicies?.[channel] === 'all_selected' ? 'all_selected' : 'consented_only';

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
        else if (policyFor('SMS') === 'consented_only' && !hasSmsBroadcastConsent(person)) audienceDiagnostics.smsConsentExcluded++;
      }

      for (const ch of activeChannels) {
        if (ch === 'Email') {
          if (!email) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || email,
            channel: 'Email',
            contactMask: maskEmail(email)
          });
        } else if (ch === 'WhatsApp') {
          if (!phone) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || maskPhone(phone),
            channel: 'WhatsApp',
            contactMask: maskPhone(phone)
          });
        } else if (ch === 'SMS') {
          // All Selected bypasses channel preference only for IDs explicitly saved on this campaign.
          if (!phone || (policyFor('SMS') === 'consented_only' && !hasSmsBroadcastConsent(person))) continue;
          preparedRows.push({
            subscriberId,
            recipientName: name || maskPhone(phone),
            channel: 'SMS',
            contactMask: maskPhone(phone)
          });
        }
      }
    };

    for (const u of allUsers) {
      if (matchesAudienceUser(u, campaign.targetAudience) && matchesBroadcastAudienceFilters(u, audienceFilters, Date.now(), 'user')) {
        audienceDiagnostics.audienceMatched++;
        addPerson(u);
      }
    }
    for (const s of allSubscribers) {
      if (matchesAudienceSubscriber(s, campaign.targetAudience) && matchesBroadcastAudienceFilters(s, audienceFilters, Date.now(), 'subscriber')) {
        audienceDiagnostics.audienceMatched++;
        addPerson(s);
      }
    }

    // Prepare ledger entries if not already created
    if (preparedRows.length > 0 && !retryFailedOnly) {
      await BroadcastRecipientRepository.prepare(campaign.id, preparedRows.slice(0, 10000));
    }

    // Resend mode reads prior Sent/Delivered rows directly and atomically claims them;
    // it never bulk-resets rows, so a concurrent resend cannot reset an in-flight attempt.
    const resendQueue = await BroadcastRecipientRepository.listForDispatch(
      campaign.id,
      retryFailedOnly && !resendAll,
      Math.min(1000, batchLimit + (resendAll ? 1 : 0)),
      activeChannels,
      resendAll,
      resendOperationId
    );
    const hasMoreResendBatches = resendAll && resendQueue.length > batchLimit;
    const channelQueue = resendAll ? resendQueue.slice(0, batchLimit) : resendQueue;

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let queuedCount = 0;
    let processedCount = 0;

    for (const candidateRow of channelQueue) {
      const claim = await BroadcastRecipientRepository.claimForDispatch(campaign.id, candidateRow.subscriberId, candidateRow.channel, { allowResend: resendAll });
      if (!claim) continue; // Another worker/admin request already owns this recipient.
      const row = claim.row;
      processedCount++;
      const person = await BroadcastRecipientRepository.resolveRecipientPerson(row, personById.get(row.subscriberId));
      const displayName = String(person?.name || row.recipientName || 'Candidate').trim();
      const personalizedSubject = String(campaign.subject || campaign.title || 'Portal Update')
        .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName);
      const websiteUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '');
      const personalizedBody = String(campaign.messageBody || '')
        .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName)
        .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl);
      const renderedMessage = renderBroadcastMessage(
        row.channel.toLowerCase() as 'sms' | 'whatsapp' | 'email',
        personalizedBody,
        displayName,
        websiteUrl
      );

      let result;
      const consentOverrideAllowed = allowsBroadcastRecipientConsentOverride(audienceFilters, row.channel, row.subscriberId);
      if (!person) {
        result = {
          ok: false,
          provider: 'directory',
          error: 'Matching user/subscriber contact record no longer exists or lacks contact info.'
        };
      } else if (row.channel === 'SMS' && !consentOverrideAllowed && !hasSmsBroadcastConsent(person)) {
        // Re-check consent at dispatch time; prepared recipient rows are not trusted
        // as proof of opt-in because they may be stale or client-submitted.
        result = { ok: false, provider: 'consent', error: 'SMS skipped: recipient has not opted in to SMS alerts.' };
      } else if (row.channel === 'Email' && !consentOverrideAllowed && !hasEmailBroadcastConsent(person)) {
        result = { ok: false, provider: 'consent', error: 'Email skipped: recipient has not opted in to Email alerts.' };
      } else if (row.channel === 'WhatsApp' && !consentOverrideAllowed && !hasWhatsAppBroadcastConsent(person)) {
        result = { ok: false, provider: 'consent', error: 'WhatsApp skipped: recipient has not opted in to WhatsApp alerts.' };
      } else {
        const chLower = row.channel.toLowerCase() as 'email' | 'whatsapp' | 'sms';
        result = await deliverChannelMessageWithDetails(
          person,
          chLower,
          personalizedSubject,
          renderedMessage.text,
          `broadcast:${campaign.id}:${row.subscriberId}:${row.channel.toLowerCase()}${resendNonce}`,
          {
            ...(row.channel === 'SMS'
              ? { broadcastCampaignId: campaign.id, broadcastSubscriberId: row.subscriberId, broadcastChannel: 'SMS' as const }
              : {}),
            ...(renderedMessage.html ? { emailHtml: renderedMessage.html } : {}),
            ...(providerOverrides[chLower] ? { providerOverride: providerOverrides[chLower] } : {})
          }
        );
      }

      await BroadcastRecipientRepository.recordProviderOutcome({
        campaignId: campaign.id,
        subscriberId: row.subscriberId,
        channel: row.channel,
        outcome: result.queued ? 'Queued' : result.ok ? 'Sent' : result.provider === 'consent' ? 'Skipped' : 'Failed',
        providerMessageId: result.messageId,
        failureReason: result.error,
        attemptId: claim.attemptId,
        ...(resendOperationId ? { operationId: resendOperationId } : {})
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
      processedCount,
      resendOperationId: hasMoreResendBatches ? resendOperationId : null,
      hasMoreResendBatches,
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
          ? resendAll
            ? `No eligible recipients are available for resend on the selected channels (${activeChannels.join(', ')}).`
            : `No pending/failed recipients to dispatch. Audience matches: ${audienceDiagnostics.audienceMatched}; missing phone: ${audienceDiagnostics.missingPhone}; SMS consent not enabled: ${audienceDiagnostics.smsConsentExcluded}. Already processed recipients are not resent by normal dispatch.`
          : `Dispatch finished: ${sentCount} sent, ${queuedCount} queued for manual/provider follow-up, ${failedCount} failed across ${activeChannels.join(', ')}.${hasMoreResendBatches ? ' More recipients remain; continue this same resend operation to process the next batch without repeating completed recipients.' : ''}`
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

// Retry a single failed recipient OR explicitly resend to a single sent/delivered recipient.
broadcastRouter.post('/:campaignId/recipients/:subscriberId/dispatch', requireAdminPermission('settings.manage'), async (req: any, res) => {
  if (!isMongoConfigured()) return res.status(503).json({ success: false, message: 'Database unavailable' });
  try {
    const campaign = await BroadcastRepository.getById(String(req.params.campaignId || ''));
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    const subscriberId = String(req.params.subscriberId || '').trim();
    const channel = String(req.body?.channel || '').trim() as ChannelName;
    const isResend = Boolean(req.body?.resend);
    if (!subscriberId || !['Email', 'WhatsApp', 'SMS'].includes(channel)) {
      return res.status(400).json({ success: false, message: 'Valid subscriberId and channel (Email, WhatsApp, SMS) are required.' });
    }
    const existingRow = await BroadcastRecipientRepository.getOne(campaign.id, subscriberId, channel);
    if (!existingRow) {
      return res.status(404).json({ success: false, message: 'Recipient record not found.' });
    }
    if (existingRow.status === 'Sent' || existingRow.status === 'Delivered') {
      if (!isResend) {
        return res.status(409).json({ success: false, message: 'Recipient already received this message. Confirm resend to send again.' });
      }
    } else if (
      existingRow.status !== 'Failed' &&
      existingRow.status !== 'WaitingForProvider' &&
      !(existingRow.status === 'Queued' && channel === 'SMS' && isResend)
    ) {
      return res.status(409).json({ success: false, message: `Cannot dispatch recipient in status ${existingRow.status}. Only an explicit SMS resend can retry a queued SMS item.` });
    }

    const requestedProviders = req.body?.providers && typeof req.body.providers === 'object' ? req.body.providers : (campaign.providers || {});
    const allowedProviders: Record<'email' | 'whatsapp' | 'sms', string[]> = {
      email: ['smtp', 'resend', 'sendgrid'],
      whatsapp: ['meta-cloud', 'twilio', 'qr-gateway', 'android-assisted'],
      sms: ['disabled', 'android-sim', 'twilio']
    };
    const chLower = channel.toLowerCase() as 'email' | 'whatsapp' | 'sms';
    const providerOverrides: Partial<Record<'email' | 'whatsapp' | 'sms', string>> = {};
    if (requestedProviders[chLower] !== undefined && !['configured', 'system'].includes(String(requestedProviders[chLower]))) {
      const provider = String(requestedProviders[chLower]);
      if (!allowedProviders[chLower].includes(provider)) {
        return res.status(400).json({ success: false, message: `Unsupported ${channel} provider selection.` });
      }
      providerOverrides[chLower] = provider;
    }

    const [flags, allUsers, allSubscribers] = await Promise.all([
      FeatureFlagsRepository.getFlags(),
      UserRepository.getAllAsync(),
      SubscriberRepository.getAllSubscribers()
    ]);
    const channelEnabled =
      channel === 'Email' ? flags.enableEmailAlerts === true
      : channel === 'WhatsApp' ? flags.enableWhatsAppAlerts === true
      : flags.enableSmsAlerts === true;
    if (!channelEnabled) {
      return res.status(403).json({ success: false, message: `${channel} alerts are currently disabled in Global Feature Switches.` });
    }

    const claim = await BroadcastRecipientRepository.claimForDispatch(campaign.id, subscriberId, channel, { allowResend: isResend });
    if (!claim) {
      return res.status(409).json({ success: false, message: 'This recipient is already being dispatched or its status changed. Refresh the recipient history before trying again.' });
    }
    const claimedRow = claim.row;

    const fallbackPerson =
      allUsers.find((u: any) => String(u?.id || '') === subscriberId) ||
      allSubscribers.find((s: any) => String(s?.id || '') === subscriberId) ||
      null;
    const person = await BroadcastRecipientRepository.resolveRecipientPerson(claimedRow, fallbackPerson);
    const audienceFilters = parseBroadcastAudienceFilters(campaign.categoryFilter);
    const consentOverrideAllowed = allowsBroadcastRecipientConsentOverride(audienceFilters, channel, subscriberId);

    const displayName = String(person?.name || claimedRow.recipientName || 'Candidate').trim();
    const personalizedSubject = String(campaign.subject || campaign.title || 'Portal Update')
      .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName);
    const websiteUrl = String(process.env.FRONTEND_URL || 'https://hybrid-job-portal.vercel.app').replace(/\/+$/, '');
    const personalizedBody = String(campaign.messageBody || '')
      .replace(/\{\{\s*candidate_name\s*\}\}/gi, displayName)
      .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl);
    const renderedMessage = renderBroadcastMessage(chLower, personalizedBody, displayName, websiteUrl);

    let result: any;
    if (!person) {
      result = { ok: false, provider: 'directory', error: 'Matching user/subscriber contact record no longer exists or lacks contact info.' };
    } else if (channel === 'SMS' && !consentOverrideAllowed && !hasSmsBroadcastConsent(person)) {
      result = { ok: false, provider: 'consent', error: 'SMS skipped: recipient has not opted in to SMS alerts.' };
    } else if (channel === 'Email' && !consentOverrideAllowed && !hasEmailBroadcastConsent(person)) {
      result = { ok: false, provider: 'consent', error: 'Email skipped: recipient has not opted in to Email alerts.' };
    } else if (channel === 'WhatsApp' && !consentOverrideAllowed && !hasWhatsAppBroadcastConsent(person)) {
      result = { ok: false, provider: 'consent', error: 'WhatsApp skipped: recipient has not opted in to WhatsApp alerts.' };
    } else {
      const idempotencyKey = `broadcast:${campaign.id}:${subscriberId}:${chLower}:${isResend ? 'resend' : 'retry'}:${claim.attemptId}`;
      result = await deliverChannelMessageWithDetails(
        person,
        chLower,
        personalizedSubject,
        renderedMessage.text,
        idempotencyKey,
        {
          ...(channel === 'SMS' ? { broadcastCampaignId: campaign.id, broadcastSubscriberId: subscriberId, broadcastChannel: 'SMS' as const } : {}),
          ...(renderedMessage.html ? { emailHtml: renderedMessage.html } : {}),
          ...(providerOverrides[chLower] ? { providerOverride: providerOverrides[chLower] } : {})
        }
      );
    }

    const outcome = result.queued ? 'Queued' : result.ok ? 'Sent' : result.provider === 'consent' ? 'Skipped' : 'Failed';
    await BroadcastRecipientRepository.recordProviderOutcome({
      campaignId: campaign.id,
      subscriberId,
      channel,
      outcome,
      providerMessageId: result.messageId,
      failureReason: result.error,
      attemptId: claim.attemptId
    });

    const [updatedRow, summary] = await Promise.all([
      BroadcastRecipientRepository.getOne(campaign.id, subscriberId, channel),
      BroadcastRecipientRepository.summary(campaign.id)
    ]);
    const totalSent = Number(summary.counts.Sent || 0) + Number(summary.counts.Delivered || 0);
    const totalFailed = Number(summary.counts.Failed || 0);
    const updatedCampaign = await BroadcastRepository.markCampaignDeliveryResult(campaign.id, {
      status: totalSent > 0 ? 'Sent' : totalFailed > 0 ? 'Failed' : campaign.status,
      sentAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
      recipientsCount: summary.total,
      sentCount: totalSent,
      failedCount: totalFailed
    });

    return res.json({
      success: result.ok || result.queued,
      outcome,
      recipient: updatedRow,
      summary,
      campaign: updatedCampaign,
      message: result.queued
        ? `${channel} ${isResend ? 'resend' : 'retry'} queued for delivery.`
        : result.ok
        ? `${channel} ${isResend ? 'resend' : 'retry'} accepted by gateway.`
        : result.error || `${channel} ${isResend ? 'resend' : 'retry'} failed.`
    });
  } catch (err: any) {
    console.error('[BroadcastRoutes] Single recipient dispatch failed:', err);
    return res.status(500).json({ success: false, message: err?.message || 'Single recipient dispatch failed.' });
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
