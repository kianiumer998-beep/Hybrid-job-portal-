import cron from 'node-cron';
import crypto from 'crypto';
import {
  AdRepository,
  FeatureFlagsRepository,
  JobRepository,
  PaymentRepository,
  PricingRepository,
  UserRepository
} from '../db/repositories';
import { hasActiveSubscriptionFeature, resolveSubscriptionPackage } from './subscriptionEntitlements';
import { deliverChannelMessageWithDetails } from './communicationDeliveryService';
import { getTransactionalMessageConfig, sendConfiguredTransactionalEvent } from './transactionalMessageService';
import { getPublicWebsiteUrl, normalizeLegacyBrandText } from './brandIdentity';

// Admin-operated reminders are informational system messages, not customer package usage.
// Deliver directly through the configured gateway without reserving or consuming user quota.
async function sendAdminReminder(user: any, channel: 'email' | 'whatsapp' | 'sms', subject: string, message: string, eventId: string, providerOverride?: string): Promise<boolean> {
  try {
    const delivery = await deliverChannelMessageWithDetails(user, channel, subject, message, eventId, { sensitiveMessage: false, ...(providerOverride && providerOverride !== 'configured' ? { providerOverride } : {}) });
    return delivery.ok === true;
  } catch (error: any) {
    console.error('[Subscription Reminder] Admin reminder delivery failed:', error?.message || error);
    return false;
  }
}

import { dispatchPremiumJobAlertDigests } from './premiumJobAlertService';
import { triggerUnifiedEvent } from './unifiedNotificationScheduler';
import { NotificationRepository } from '../db/repositories/NotificationRepository';
import { getEarlyAccessReleaseAt, isEarlyAccessJobLocked } from './earlyAccessPolicy';
import { getRemainingSubscriptionPercent, normalizePercentThresholds } from './subscriptionExpiryReminderPolicy';
import { getQuotaUsageSnapshots, getQuotaMilestoneStages, getCampaignCreditUsageSnapshots } from './subscriptionQuotaUsagePolicy';
import type { SubscriptionFeatureId } from './subscriptionEntitlements';

let reminderTask: ReturnType<typeof cron.schedule> | null = null;
let campaignReminderTask: ReturnType<typeof cron.schedule> | null = null;
let jobDigestTask: ReturnType<typeof cron.schedule> | null = null;
let reminderTickRunning = false;
let campaignReminderTickRunning = false;

export async function processConsentedAutoRenewals(users: any[], now: Date): Promise<number> {
  let renewed = 0;
  const nowMs = now.getTime();
  const windowEnd = nowMs + 24 * 60 * 60 * 1000;
  const pricing = await PricingRepository.get();
  const packages = Array.isArray(pricing?.subscriptionPackages) ? pricing.subscriptionPackages : [];

  for (const user of users || []) {
    if (user?.autoRenew !== true || user?.autoRenewPaymentMethod !== 'Wallet Balance' || !user?.autoRenewConsentAt || !user?.autoRenewPackageId) continue;
    const rawRemainingCycles = user?.autoRenewCyclesRemaining;
    const hasFiniteCycleLimit = typeof rawRemainingCycles === 'number' && Number.isFinite(rawRemainingCycles);
    if (hasFiniteCycleLimit && rawRemainingCycles <= 0) {
      await UserRepository.updateAsync(String(user.id), {
        autoRenew: false,
        autoRenewCyclesRemaining: 0,
        autoRenewDisabledAt: now.toISOString()
      });
      continue;
    }
    const expiryMs = Date.parse(String(user.subscriptionExpiresAt || ''));
    if (!Number.isFinite(expiryMs) || expiryMs <= nowMs - 24 * 60 * 60 * 1000 || expiryMs > windowEnd) continue;

    const pkg = packages.find((item: any) => item?.id === user.autoRenewPackageId && item.enabled === true);
    if (!pkg) {
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: 'Auto-renewal Could Not Run',
        message: 'Your saved renewal package is no longer available. Choose a current package and renew manually.',
        type: 'warning',
        channel: 'in-app',
        eventId: `subscription-auto-renew-unavailable:${String(user.id)}:${String(user.subscriptionExpiresAt)}`
      });
      await UserRepository.updateAsync(String(user.id), { autoRenew: false, autoRenewDisabledAt: now.toISOString() });
      continue;
    }

    const durationDays = Number(pkg.durationDays);
    if (!Number.isInteger(durationDays) || durationDays <= 0 || durationDays > 3650) continue;
    let resolved: any;
    try { resolved = resolveSubscriptionPackage(pkg, pricing); }
    catch (error: any) {
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: 'Auto-renewal Needs Attention',
        message: error?.message || 'Your saved subscription package is not valid anymore. Please renew manually.',
        type: 'warning',
        channel: 'in-app',
        eventId: `subscription-auto-renew-invalid:${String(user.id)}:${String(user.subscriptionExpiresAt)}`
      });
      await UserRepository.updateAsync(String(user.id), { autoRenew: false, autoRenewDisabledAt: now.toISOString() });
      continue;
    }

    const packagePrice = Number(resolved.pricePkr);
    if (!Number.isSafeInteger(packagePrice) || packagePrice <= 0) continue;
    const consentedMaxAmount = Number(user.autoRenewMaxAmountPkr);
    if (!Number.isSafeInteger(consentedMaxAmount) || consentedMaxAmount <= 0 || packagePrice > consentedMaxAmount) {
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: 'Auto-renewal Needs Your Approval',
        message: 'The selected package price is now higher than the maximum amount you approved. No wallet deduction was made. Please review the new price and enable auto-renewal again.',
        type: 'warning',
        channel: 'in-app',
        eventId: `subscription-auto-renew-price-change:${String(user.id)}:${String(user.subscriptionExpiresAt)}:${String(pkg.id)}`
      });
      await UserRepository.updateAsync(String(user.id), { autoRenew: false, autoRenewDisabledAt: now.toISOString() });
      continue;
    }
    const expiryIso = new Date(expiryMs).toISOString();
    const operationKey = `subrenew-${crypto.createHash('sha256').update(`${String(user.id)}:${expiryIso}:${String(pkg.id)}`).digest('hex').slice(0, 48)}`;
    let tx: any = await PaymentRepository.findByIdempotencyKeyAsync(operationKey);
    if (!tx) {
      try {
        tx = await PaymentRepository.createAsync({
          type: 'Subscription',
          paymentMethod: 'Wallet Balance',
          amount: packagePrice,
          currency: 'PKR',
          plan: String(pkg.name || 'Subscription'),
          packageSnapshot: {
            id: String(pkg.id),
            name: String(pkg.name || 'Subscription'),
            pricePkr: packagePrice,
            durationDays,
            featureIds: resolved.featureIds,
            featureSnapshots: resolved.featureSnapshots,
            bundleDiscountPercent: resolved.bundleDiscountPercent,
            undiscountedPricePkr: resolved.undiscountedPricePkr,
            pricingMode: pkg.pricingMode === 'catalog' ? 'catalog' : 'fixed',
            timestamp: now.toISOString()
          },
          userId: String(user.id),
          userName: String(user.name || ''),
          userEmail: String(user.email || ''),
          status: 'Pending',
          idempotencyKey: operationKey,
          autoRenewal: true,
          consentAt: String(user.autoRenewConsentAt)
        });
      } catch (createError: any) {
        tx = await PaymentRepository.findByIdempotencyKeyAsync(operationKey);
        if (!tx) {
          console.error('[Subscription Auto-renewal] Could not create renewal transaction:', createError?.message || createError);
          continue;
        }
      }
    }
    if (tx?.status === 'Success') continue;
    if (tx?.status === 'Failed') continue;

    const renewalStart = Math.max(nowMs, expiryMs);
    const renewedExpiry = new Date(renewalStart + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const activatedAt = new Date(renewalStart).toISOString();
    const entitlements = { ...(user.subscriptionEntitlements || {}) };
    for (const feature of resolved.featureSnapshots || []) {
      const featureId = String(feature.id);
      const featureDays = Math.min(durationDays, Number(feature.durationDays) || durationDays);
      entitlements[featureId] = {
        enabled: true,
        grantedAt: activatedAt,
        expiresAt: new Date(renewalStart + featureDays * 24 * 60 * 60 * 1000).toISOString(),
        includedSlots: Math.max(0, Number(feature.includedSlots) || 0),
        remainingSlots: Math.max(0, Number(feature.includedSlots) || 0),
        slotDurationDays: Math.max(1, Number(feature.slotDurationDays) || durationDays),
        sourcePackageId: String(pkg.id)
      };
    }

    const nextRemainingCycles = hasFiniteCycleLimit ? Math.max(0, rawRemainingCycles - 1) : null;
    const keepAutoRenewAfterCycle = nextRemainingCycles === null ? true : nextRemainingCycles > 0;
    const nextCompletedCycles = (Number(user?.autoRenewCyclesCompleted || 0) || 0) + 1;

    const updatedUser = await UserRepository.deductWalletBalanceOnceAsync(
      String(user.id),
      packagePrice,
      operationKey,
      {
        membershipTier: String(pkg.name || 'Subscription'),
        membershipStatus: 'Active',
        subscriptionExpiresAt: renewedExpiry,
        subscriptionFeatureIds: resolved.featureIds,
        subscriptionEntitlements: entitlements,
        autoRenewLastAttemptAt: now.toISOString(),
        autoRenew: keepAutoRenewAfterCycle,
        autoRenewCyclesRemaining: nextRemainingCycles,
        autoRenewCyclesCompleted: nextCompletedCycles,
        ...(keepAutoRenewAfterCycle ? {} : { autoRenewDisabledAt: now.toISOString() })
      },
      {
        autoRenew: true,
        autoRenewPackageId: String(pkg.id),
        autoRenewConsentAt: String(user.autoRenewConsentAt)
      }
    );
    if (!updatedUser) {
      const latestUser = await UserRepository.getByIdAsync(String(user.id));
      const consentWithdrawn = latestUser?.autoRenew !== true ||
        String(latestUser?.autoRenewPackageId || '') !== String(pkg.id) ||
        String(latestUser?.autoRenewConsentAt || '') !== String(user.autoRenewConsentAt);
      const failureMessage = consentWithdrawn
        ? 'Auto-renewal was cancelled because the user withdrew consent before the wallet debit.'
        : 'Insufficient wallet balance for the consented subscription auto-renewal.';
      await PaymentRepository.updateAsync(String(tx.id), {
        status: 'Failed',
        walletMutationState: 'NONE',
        rejectionReason: failureMessage,
        updatedAt: now.toISOString()
      });
      await NotificationRepository.createAsync({
        userId: String(user.id),
        title: consentWithdrawn ? 'Auto-renewal Cancelled' : 'Auto-renewal Failed — Low Wallet Balance',
        message: consentWithdrawn
          ? 'Your auto-renewal was cancelled before any wallet deduction. Your subscription will follow its normal expiry.'
          : `Your ${String(pkg.name || 'subscription')} could not renew because your wallet balance is insufficient. Add funds or renew manually.`,
        type: 'warning',
        channel: 'in-app',
        eventId: `subscription-auto-renew-failed:${String(user.id)}:${expiryIso}:${String(pkg.id)}`
      });
      continue;
    }

    await PaymentRepository.updateAsync(String(tx.id), {
      status: 'Success',
      walletMutationState: 'DEDUCTED',
      balanceBefore: Number(updatedUser.walletBalance) + packagePrice,
      balanceAfter: Number(updatedUser.walletBalance),
      verifiedAt: now.toISOString(),
      adminNote: 'Automatically renewed using the user-consented wallet payment method.',
      autoRenewal: true
    });
    const cycleNote = nextRemainingCycles === null
      ? ''
      : nextRemainingCycles > 0
        ? ` Remaining auto-renewal cycles: ${nextRemainingCycles}.`
        : ' Your selected auto-renewal cycle limit is now complete and auto-renewal has been switched off.';
    const renewalEventId = `subscription-auto-renew-success:${String(user.id)}:${expiryIso}:${String(pkg.id)}`;
    const renewalMessage = `Your ${String(pkg.name || 'subscription')} renewed successfully. PKR ${packagePrice.toLocaleString()} was deducted from your wallet; remaining balance: PKR ${Number(updatedUser.walletBalance).toLocaleString()}.${cycleNote}`;
    await NotificationRepository.createAsync({
      userId: String(user.id),
      title: 'Subscription Automatically Renewed',
      message: renewalMessage,
      type: 'success',
      channel: 'in-app',
      eventId: renewalEventId,
      metadata: { transactionId: tx.id, packageId: pkg.id, balanceAfter: updatedUser.walletBalance, subscriptionExpiresAt: renewedExpiry }
    });
    try {
      const transactionalConfig = await getTransactionalMessageConfig();
      if (transactionalConfig.masterEnabled === true) {
        if (transactionalConfig.events?.subscription_renewal?.enabled === true) {
          await sendConfiguredTransactionalEvent(user, 'subscription_renewal', {
            subject: 'Subscription Automatically Renewed',
            message: renewalMessage,
            eventKey: renewalEventId
          });
        }
      } else {
        // Preserve the existing paid-alert path until the admin enables the transactional center.
        const flags = await FeatureFlagsRepository.getFlags();
        if (user.emailAlertsEnabled === true && flags.enableEmailAlerts === true && String(user.email || '').trim()) {
          await deliverChannelMessageWithDetails(user, 'email', 'Subscription Automatically Renewed', renewalMessage, renewalEventId + ':email');
        }
        if (user.smsAlertsEnabled === true && flags.enableSmsAlerts === true && String(user.phone || '').trim()) {
          await deliverChannelMessageWithDetails(user, 'sms', 'Subscription Automatically Renewed', renewalMessage, renewalEventId + ':sms');
        }
      }
    } catch (deliveryError: any) {
      console.warn('[Subscription Lifecycle] Renewal message delivery failed:', deliveryError?.message || deliveryError);
    }
    try { await triggerUnifiedEvent('subscription.renewed', { userId: String(user.id), expiryDate: renewedExpiry.slice(0, 10), featureId: String(pkg.id), eventId: String(user.id) + ':renewed:' + renewedExpiry }); }
    catch (eventError: any) { console.warn('[Unified Notification Scheduler] Subscription renewal event failed:', eventError?.message || eventError); }
    renewed += 1;
  }
  return renewed;
}

function clampDays(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : fallback;
}


function resolveReminderProvider(settings: any, channel: 'email' | 'whatsapp' | 'sms'): string | undefined {
  const providers = settings?.providers || {};
  const raw = channel === 'email'
    ? (providers.Email ?? providers.email)
    : channel === 'whatsapp'
    ? (providers.WhatsApp ?? providers.whatsapp)
    : (providers.SMS ?? providers.sms);
  const clean = String(raw || '').trim();
  if (!clean || clean === 'system' || clean === 'configured') return undefined;
  return clean;
}

function buildRenewalUrl(settings: any): string {
  const base = getPublicWebsiteUrl();
  const rawPath = String(settings?.renewalPath || '/dashboard?tab=subscription').trim();
  if (/^https?:\/\//i.test(rawPath)) return rawPath;
  return `${base}${rawPath.startsWith('/') ? rawPath : '/' + rawPath}`;
}

function computeSubscriptionElapsedDays(user: any, nowMs: number): number | '' {
  const start = Date.parse(String(user?.activationDate || user?.subscriptionStartedAt || user?.subscriptionActivatedAt || ''));
  if (!Number.isFinite(start) || start > nowMs) return '';
  return Math.max(0, Math.floor((nowMs - start) / 86400000));
}

function renderMasterReminderCopy(
  settings: any,
  user: any,
  fallbackTitle: string,
  fallbackMessage: string,
  values: Record<string, string | number> = {},
  kind: 'combined' | 'expiry' | 'usage' | 'renewal' = 'combined'
): { subject: string; message: string; renewalUrl: string } {
  const websiteUrl = getPublicWebsiteUrl();
  const renewalUrl = buildRenewalUrl(settings);
  const usedPctNum = values.usage_percent !== undefined && values.usage_percent !== '' ? Number(values.usage_percent) : NaN;
  const remainingPct = Number.isFinite(usedPctNum) ? Math.max(0, Math.min(100, Math.round(100 - usedPctNum))) : '';
  const variables: Record<string, string> = {
    user_name: String(user?.name || user?.fullName || 'User'),
    portal_name: String(values.portal_name || 'Job Markaz'),
    package_name: String(values.package_name || 'your package'),
    usage_percent: String(values.usage_percent ?? ''),
    remaining_percent: String(values.remaining_percent ?? remainingPct),
    days_elapsed: String(values.days_elapsed ?? ''),
    days_remaining: String(values.days_remaining ?? ''),
    expiry_date: String(values.expiry_date || ''),
    used_quota: String(values.used_quota ?? ''),
    total_quota: String(values.total_quota ?? ''),
    remaining_quota: String(values.remaining_quota ?? ''),
    renewal_url: renewalUrl,
    website_url: websiteUrl,
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]))
  };
  const render = (raw: unknown, fallback: string) => {
    const source = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
    return normalizeLegacyBrandText(source.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, key) =>
      Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : ''
    )).trim();
  };
  const rawSubject = kind === 'expiry'
    ? (settings?.expiryTemplateSubject || settings?.templateSubject)
    : kind === 'usage'
    ? (settings?.usageTemplateSubject || settings?.templateSubject)
    : kind === 'renewal'
    ? (settings?.renewalTemplateSubject || '')
    : settings?.templateSubject;
  const rawBody = kind === 'expiry'
    ? (settings?.expiryTemplateBody || settings?.templateBody)
    : kind === 'usage'
    ? (settings?.usageTemplateBody || settings?.templateBody)
    : kind === 'renewal'
    ? (settings?.renewalTemplateBody || '')
    : settings?.templateBody;
  let message = render(rawBody, fallbackMessage).slice(0, 4000) || fallbackMessage;
  if (settings?.includeRenewalLink !== false && !message.includes(renewalUrl)) {
    message = `${message}\n\nRenew now: ${renewalUrl}`.slice(0, 4000);
  }
  return {
    subject: render(rawSubject, fallbackTitle).slice(0, 300) || fallbackTitle,
    message,
    renewalUrl
  };
}

function reminderRepeatIsDue(lastSentAt: unknown, repeatOffset: number, settings: any, now: Date): boolean {
  if (repeatOffset > 0 || settings?.repeatMode !== 'days') return !lastSentAt;
  const last = Date.parse(String(lastSentAt || ''));
  const days = clampDays(settings?.repeatDaysInterval, 2);
  return !Number.isFinite(last) || now.getTime() - last >= days * 86400000;
}

function isWithinLeadDays(expiryMs: number, nowMs: number, daysBefore: number): boolean {
  if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) return false;
  const targetStart = nowMs + Math.max(0, daysBefore - 1) * 24 * 60 * 60 * 1000;
  const targetEnd = nowMs + daysBefore * 24 * 60 * 60 * 1000;
  return expiryMs >= targetStart && expiryMs < targetEnd;
}

async function deliverToUserChannels(params: {
  user: any;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success';
  eventId: string;
  metadata?: Record<string, any>;
  channels: { inApp: boolean; email: boolean; whatsapp: boolean; sms: boolean };
  channelFlags: any;
  requireSubscribedAlerts?: boolean;
}): Promise<{ inApp: number; email: number; whatsapp: number; sms: number }> {
  const { user, title, message, type, eventId, metadata, channels, channelFlags, requireSubscribedAlerts } = params;
  const safeTitle = normalizeLegacyBrandText(title);
  const safeMessage = normalizeLegacyBrandText(message);
  const result = { inApp: 0, email: 0, whatsapp: 0, sms: 0 };
  if (!user?.id) return result;

  if (channels.inApp) {
    await NotificationRepository.createAsync({
      userId: String(user.id),
      title: safeTitle,
      message: safeMessage,
      type,
      channel: 'in-app',
      eventId,
      metadata
    });
    result.inApp += 1;
  }

  if (channels.email && channelFlags?.enableEmailAlerts === true && String(user.email || '').trim()) {
    const allowed = !requireSubscribedAlerts || (user.emailAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'email_alerts'));
    if (allowed && await sendAdminReminder(user, 'email', safeTitle, safeMessage, `${eventId}:email`)) {
      result.email += 1;
    }
  }

  if (channels.whatsapp && channelFlags?.enableWhatsAppAlerts === true && String(user.whatsappNumber || user.phone || '').trim()) {
    const allowed = !requireSubscribedAlerts || (user.whatsappAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'whatsapp_alerts'));
    if (allowed && await sendAdminReminder(user, 'whatsapp', safeTitle, safeMessage, `${eventId}:whatsapp`)) {
      result.whatsapp += 1;
    }
  }

  if (channels.sms && channelFlags?.enableSmsAlerts === true && String(user.phone || user.whatsappNumber || '').trim()) {
    const allowed = !requireSubscribedAlerts || (user.smsAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'sms_alerts'));
    if (allowed && await sendAdminReminder(user, 'sms', safeTitle, safeMessage, `${eventId}:sms`)) {
      result.sms += 1;
    }
  }

  return result;
}

async function processPriorityJobTierReminders(pricing: any, users: any[], channelFlags: any, now: Date): Promise<number> {
  const tierSettings = pricing?.jobPosting?.tierReminderSettings;
  if (!tierSettings || typeof tierSettings !== 'object') return 0;

  const hasAnyEnabled = (['vip', 'pinned', 'featured', 'urgent', 'future'] as const).some(
    (k) => tierSettings[k]?.enabled === true
  );
  if (!hasAnyEnabled) return 0;

  const jobsResult = await JobRepository.getAll({ page: 1, limit: 1000, status: 'Approved' });
  const jobs = jobsResult?.jobs || [];
  const usersById = new Map<string, any>();
  const usersByEmail = new Map<string, any>();
  for (const u of users || []) {
    if (u?.id) usersById.set(String(u.id), u);
    if (u?.email) usersByEmail.set(String(u.email).trim().toLowerCase(), u);
  }

  let notified = 0;
  const nowMs = now.getTime();
  const jp = pricing?.jobPosting || {};

  const tierLabelMap: Record<'vip' | 'pinned' | 'featured' | 'urgent' | 'future', { label: string; defaultDays: number }> = {
    vip: { label: 'VIP Ultimate', defaultDays: Number(jp.vipBundleDurationDays || 45) },
    pinned: { label: 'Pinned Top #1', defaultDays: Number(jp.featuredTopDurationDays || 30) },
    featured: { label: 'Featured Placement', defaultDays: Number(jp.featuredDurationDays || 30) },
    urgent: { label: 'Urgent Hiring', defaultDays: Number(jp.urgentDurationDays || 15) },
    future: { label: 'Future Job', defaultDays: Number(jp.futureJobDurationDays || 60) }
  };

  for (const job of jobs) {
    if (!job?.id) continue;
    let tierKey: 'vip' | 'pinned' | 'featured' | 'urgent' | 'future' | null = null;
    if (job.priorityTier === 'vip_bundle' || job.vipBundle === true) tierKey = 'vip';
    else if (job.priorityTier === 'featured_top' || job.isPinnedTop === true) tierKey = 'pinned';
    else if (job.priorityTier === 'featured' || job.featured === true) tierKey = 'featured';
    else if (job.priorityTier === 'urgent' || job.urgent === true) tierKey = 'urgent';
    else if (job.priorityTier === 'future_job' || job.isFutureJob === true) tierKey = 'future';
    // Explicitly skip Standard jobs as requested
    if (!tierKey) continue;

    const cfg = tierSettings[tierKey];
    if (!cfg || cfg.enabled !== true) continue;
    const daysBefore = clampDays(cfg.daysBefore, 3);

    const explicitExpiry = Date.parse(String(job.subscriptionSlotExpiresAt || job.priorityExpiresAt || ''));
    const startTs = Date.parse(String(job.approvedAt || job.verifiedDate || job.createdAt || job.postedAt || ''));
    const expiryMs = Number.isFinite(explicitExpiry)
      ? explicitExpiry
      : Number.isFinite(startTs)
      ? startTs + tierLabelMap[tierKey].defaultDays * 24 * 60 * 60 * 1000
      : Number.NaN;

    if (!isWithinLeadDays(expiryMs, nowMs, daysBefore)) continue;

    const owner =
      (job.submittedByUserId && usersById.get(String(job.submittedByUserId))) ||
      (job.contactEmail && usersByEmail.get(String(job.contactEmail).trim().toLowerCase()));
    if (!owner?.id) continue;

    const expiryIso = new Date(expiryMs).toISOString();
    const eventId = `job-tier-expiry:${String(job.id)}:${tierKey}:${expiryIso}:${daysBefore}`;
    const title = `${tierLabelMap[tierKey].label} Job Listing Expiring Soon`;
    const message = `Your ${tierLabelMap[tierKey].label} job "${String(job.title || 'Job Listing')}" is due to expire in about ${daysBefore} day(s). Renew or upgrade in your Employer Dashboard to maintain priority placement.`;

    try {
      const sent = await deliverToUserChannels({
        user: owner,
        title,
        message,
        type: 'warning',
        eventId,
        metadata: { jobId: String(job.id), tier: tierKey, expiresAt: expiryIso, daysBefore },
        channels: {
          inApp: cfg.inAppEnabled !== false,
          email: cfg.emailEnabled === true,
          whatsapp: cfg.whatsappEnabled === true,
          sms: cfg.smsEnabled === true
        },
        channelFlags,
        requireSubscribedAlerts: false
      });
      if (sent.inApp + sent.email + sent.whatsapp + sent.sms > 0) {
        notified += 1;
        try { await triggerUnifiedEvent('job.priority.expiry.reminder', { userId: String(owner.id), jobId: String(job.id), jobTitle: String(job.title || ''), jobCompany: String(job.company || ''), jobLocation: String(job.city || job.province || ''), daysRemaining: daysBefore, expiryDate: expiryIso.slice(0, 10), featureId: tierKey, eventId }); }
        catch (eventError: any) { console.warn('[Unified Notification Scheduler] Priority job expiry event failed:', eventError?.message || eventError); }
      }
    } catch (err: any) {
      console.error('[Job Tier Reminder] Delivery error:', job.id, err?.message || err);
    }
  }
  return notified;
}

async function processAdPlacementReminders(pricing: any, users: any[], channelFlags: any, now: Date, onlyPlacementId?: string): Promise<number> {
  const options = Array.isArray(pricing?.campaignCustomizationConfig?.placementOptions)
    ? pricing.campaignCustomizationConfig.placementOptions
    : [];
  const reminderByPlacement = new Map<string, any>();
  for (const opt of options) {
    if (opt?.id && opt?.expiryReminder?.enabled === true) {
      reminderByPlacement.set(String(opt.id), opt);
    }
  }
  if (reminderByPlacement.size === 0) return 0;

  const ads = await AdRepository.getAllAsync({ status: 'active' }, { includeCreativeImage: false });
  const usersById = new Map<string, any>();
  const usersByEmail = new Map<string, any>();
  for (const u of users || []) {
    if (u?.id) usersById.set(String(u.id), u);
    if (u?.email) usersByEmail.set(String(u.email).trim().toLowerCase(), u);
  }

  let notified = 0;
  const nowMs = now.getTime();
  for (const ad of ads || []) {
    if (onlyPlacementId && String(ad?.placement || '') !== onlyPlacementId) continue;
    const placementOpt = reminderByPlacement.get(String(ad?.placement || ''));
    if (!placementOpt) continue;
    const cfg = placementOpt.expiryReminder;
    // Keep the established single-reminder behavior unchanged for every existing
    // placement. Multi-stage reminder scheduling is Mini Bar-only in this feature.
    if (String(ad?.placement || '') !== 'top-header-mini-bar') {
      const hoursBefore = Math.min(720, Math.max(1, Math.floor(Number(cfg?.hoursBefore) || 24)));
      const expiryMs = Date.parse(String(ad.scheduledEndAt || ad.endDate || ''));
      if (!Number.isFinite(expiryMs) || expiryMs <= nowMs || expiryMs > nowMs + hoursBefore * 60 * 60 * 1000) continue;

      const owner =
        (ad.submittedByUserId && usersById.get(String(ad.submittedByUserId))) ||
        (ad.submittedByUserEmail && usersByEmail.get(String(ad.submittedByUserEmail).trim().toLowerCase())) ||
        (ad.clientEmail && usersByEmail.get(String(ad.clientEmail).trim().toLowerCase()));
      if (!owner?.id) continue;

      const expiryIso = new Date(expiryMs).toISOString();
      const eventId = `ad-placement-expiry:${String(ad.id)}:${String(ad.placement)}:${expiryIso}:${hoursBefore}`;
      const placementLabel = String(placementOpt.name || ad.placement || 'Ad Campaign');
      const title = `Ad Campaign Expiring Soon (${placementLabel})`;
      const message = `Your advertisement "${String(ad.title || 'Campaign')}" in ${placementLabel} will expire within ${hoursBefore} hour(s). Extend or renew your slot to keep traffic running.`;

      try {
        const sent = await deliverToUserChannels({
          user: owner,
          title,
          message,
          type: 'warning',
          eventId,
          metadata: { adId: String(ad.id), placement: ad.placement, expiresAt: expiryIso, hoursBefore },
          channels: {
            inApp: cfg.inAppEnabled !== false,
            email: cfg.emailEnabled === true,
            whatsapp: cfg.whatsappEnabled === true,
            sms: cfg.smsEnabled === true
          },
          channelFlags,
          requireSubscribedAlerts: false
        });
        if (sent.inApp + sent.email + sent.whatsapp + sent.sms > 0) {
          notified += 1;
          try { await triggerUnifiedEvent('campaign.expiry.reminder', { userId: String(owner.id), featureId: String(ad.id), expiryDate: expiryIso.slice(0, 10), eventId }); }
          catch (eventError: any) { console.warn('[Unified Notification Scheduler] Campaign expiry event failed:', eventError?.message || eventError); }
        }
      } catch (err: any) {
        console.error('[Ad Placement Reminder] Delivery error:', ad.id, err?.message || err);
      }
      continue;
    }

    const configuredSchedule = ad?.placement === 'top-header-mini-bar' && Array.isArray(placementOpt.reminderSchedule)
      ? placementOpt.reminderSchedule.map((item: any) => {
          const unit = item?.offsetUnit === 'days' ? 'days' : 'hours';
          const rawValue = Number(item?.offsetValue ?? item?.hoursBefore);
          const maxValue = unit === 'days' ? 30 : 720;
          if (!item || typeof item.id !== 'string' || !Number.isInteger(rawValue) || rawValue < 1 || rawValue > maxValue) return null;
          const trigger = item.trigger === 'after_previous' ? 'after_previous' : 'before_expiry';
          return { ...item, trigger, hoursBefore: rawValue * (unit === 'days' ? 24 : 1), offsetUnit: unit, offsetValue: rawValue };
        }).filter(Boolean).slice(0, 5)
      : [];
    // Preserve legacy expiry offsets in furthest-to-nearest order. The initial
    // before-expiry stages are sorted by lead time; after-previous follow-ups retain
    // the exact order configured by Admin.
    const reminderSchedule = (configuredSchedule.length > 0
      ? configuredSchedule
      : [{ id: 'legacy-single-reminder', hoursBefore: Math.min(720, Math.max(1, Math.floor(Number(cfg?.hoursBefore) || 24))), trigger: 'before_expiry' }]);
    const firstFollowUpIndex = reminderSchedule.findIndex((item: any) => item.trigger === 'after_previous');
    const expiryStageCount = firstFollowUpIndex < 0 ? reminderSchedule.length : firstFollowUpIndex;
    if (expiryStageCount > 1) {
      const expiryStages = reminderSchedule.slice(0, expiryStageCount)
        .sort((a: any, b: any) => Number(b.hoursBefore) - Number(a.hoursBefore));
      reminderSchedule.splice(0, expiryStageCount, ...expiryStages);
    }
    const expiryMs = Date.parse(String(ad.scheduledEndAt || ad.endDate || ''));
    if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) continue;

    const owner =
      (ad.submittedByUserId && usersById.get(String(ad.submittedByUserId))) ||
      (ad.submittedByUserEmail && usersByEmail.get(String(ad.submittedByUserEmail).trim().toLowerCase())) ||
      (ad.clientEmail && usersByEmail.get(String(ad.clientEmail).trim().toLowerCase()));
    if (!owner?.id) continue;

    const expiryIso = new Date(expiryMs).toISOString();
    const placementLabel = String(placementOpt.name || ad.placement || 'Ad Campaign');

    const priorProgress = ad.expiryReminderProgress && ad.expiryReminderProgress.expiresAt === expiryIso
      ? ad.expiryReminderProgress
      : null;
    const completedStages: Array<{ id: string; sentAt: string }> = Array.isArray(priorProgress?.completedStages)
      ? priorProgress.completedStages
      : (Array.isArray(priorProgress?.completedReminderIds)
        ? priorProgress.completedReminderIds.map((id: string) => ({ id: String(id), sentAt: priorProgress.updatedAt || '' }))
        : []);
    const completedById = new Map<string, { id: string; sentAt: string }>(
      completedStages.map((stage): [string, { id: string; sentAt: string }] => [String(stage.id), stage])
    );
    const nextStageIndex = reminderSchedule.findIndex((reminder: any) => !completedById.has(String(reminder.id)));
    if (nextStageIndex < 0) continue;
    const dueReminder = reminderSchedule[nextStageIndex];
    const leadMs = Number(dueReminder.hoursBefore) * 60 * 60 * 1000;
    let dueAtMs: number;
    if (nextStageIndex > 0 && dueReminder.trigger === 'after_previous') {
      const previousStage = completedById.get(String(reminderSchedule[nextStageIndex - 1].id));
      const previousSentAt = previousStage?.sentAt ? Date.parse(previousStage.sentAt) : NaN;
      if (!Number.isFinite(previousSentAt)) continue;
      dueAtMs = previousSentAt + leadMs;
    } else {
      dueAtMs = expiryMs - leadMs;
    }
    if (nowMs < dueAtMs) continue;

    const hoursBefore = Number(dueReminder.hoursBefore);
    const reminderId = String(dueReminder.id).slice(0, 80);
    const eventId = ad?.placement === 'top-header-mini-bar'
      ? `ad-placement-expiry:${String(ad.id)}:${String(ad.placement)}:${expiryIso}:${reminderId}:${hoursBefore}`
      : `ad-placement-expiry:${String(ad.id)}:${String(ad.placement)}:${expiryIso}:${hoursBefore}`;
    const title = `Ad Campaign Expiring Soon (${placementLabel})`;
    const displayOffset = Number(dueReminder.offsetValue ?? hoursBefore);
    const displayUnit = dueReminder.offsetUnit === 'days' ? 'day(s)' : 'hour(s)';
    const defaultMessage = `Your advertisement "${String(ad.title || 'Campaign')}" in ${placementLabel} will expire within ${displayOffset} ${displayUnit}. Extend or renew your slot to keep traffic running.`;
    const message = typeof dueReminder.customMessage === 'string' && dueReminder.customMessage.trim()
      ? dueReminder.customMessage.trim().slice(0, 500)
      : defaultMessage;

    const reminderChannels = {
      inApp: dueReminder.inAppEnabled !== undefined ? dueReminder.inAppEnabled === true : cfg.inAppEnabled !== false,
      email: dueReminder.emailEnabled !== undefined ? dueReminder.emailEnabled === true : cfg.emailEnabled === true,
      whatsapp: dueReminder.whatsappEnabled !== undefined ? dueReminder.whatsappEnabled === true : cfg.whatsappEnabled === true,
      sms: dueReminder.smsEnabled !== undefined ? dueReminder.smsEnabled === true : cfg.smsEnabled === true
    };
    const hasAnyEnabledChannel = Object.values(reminderChannels).some(Boolean);
    try {
      const sent = await deliverToUserChannels({
        user: owner,
        title,
        message,
        type: 'warning',
        eventId,
        metadata: { adId: String(ad.id), placement: ad.placement, expiresAt: expiryIso, hoursBefore, reminderId },
        channels: reminderChannels,
        channelFlags,
        requireSubscribedAlerts: false
      });
      const deliveredCount = sent.inApp + sent.email + sent.whatsapp + sent.sms;
      if (deliveredCount > 0) {
        notified += 1;
        try { await triggerUnifiedEvent('campaign.expiry.reminder', { userId: String(owner.id), featureId: String(ad.id), expiryDate: expiryIso.slice(0, 10), eventId }); }
        catch (eventError: any) { console.warn('[Unified Notification Scheduler] Campaign expiry event failed:', eventError?.message || eventError); }
      }
      // For the mini-bar, advance only after a successful delivery or an explicit
      // all-channels-disabled configuration. Transient provider failures remain retryable.
      if (ad?.placement === 'top-header-mini-bar' && (deliveredCount > 0 || !hasAnyEnabledChannel)) {
        await AdRepository.updateAsync(String(ad.id), {
          expiryReminderProgress: {
            expiresAt: expiryIso,
            completedReminderIds: [...completedById.keys(), reminderId],
            completedStages: [...completedStages.filter((stage) => String(stage.id) !== reminderId), { id: reminderId, sentAt: now.toISOString() }],
            updatedAt: now.toISOString()
          }
        } as any);
      }
    } catch (err: any) {
      console.error('[Ad Placement Reminder] Delivery error:', ad.id, reminderId, err?.message || err);
    }
  }
  return notified;
}

export async function runAdPlacementReminderTick(now = new Date()): Promise<{ scanned: number; notified: number; skipped: boolean }> {
  if (campaignReminderTickRunning || reminderTickRunning) return { scanned: 0, notified: 0, skipped: true };
  campaignReminderTickRunning = true;
  try {
    const [pricing, users, channelFlags] = await Promise.all([
      PricingRepository.get(),
      UserRepository.getAllAsync(),
      FeatureFlagsRepository.getFlags()
    ]);
    const notified = await processAdPlacementReminders(pricing, users || [], channelFlags, now, 'top-header-mini-bar');
    return { scanned: (await AdRepository.getAllAsync({ status: 'active' }, { includeCreativeImage: false })).length, notified, skipped: false };
  } finally {
    campaignReminderTickRunning = false;
  }
}

export async function dispatchEarlyAccessReminderNow(options?: {
  customSubject?: string;
  customMessage?: string;
  channels?: { inApp?: boolean; email?: boolean; whatsapp?: boolean; sms?: boolean };
  jobIds?: string[];
  manualTrigger?: boolean;
}): Promise<{
  eligibleMembers: number;
  jobsCount: number;
  inAppSent: number;
  emailSent: number;
  whatsappSent: number;
  smsSent: number;
}> {
  const [pricing, users, jobsResult, channelFlags] = await Promise.all([
    PricingRepository.get(),
    UserRepository.getAllAsync(),
    JobRepository.getAll({ page: 1, limit: 1000, status: 'Approved' }),
    FeatureFlagsRepository.getFlags()
  ]);

  const early = pricing?.earlyAccess || {};
  const reminderCfg = early.reminderSettings || {};
  const now = new Date();
  const nowMs = now.getTime();

  const lockedJobs = (jobsResult?.jobs || []).filter((job: any) => {
    if (!isEarlyAccessJobLocked(job, early, nowMs)) return false;
    if (Array.isArray(options?.jobIds) && options.jobIds.length > 0 && !options.jobIds.includes(String(job.id))) {
      return false;
    }
    return true;
  });

  const hoursBeforeRelease = Math.min(168, Math.max(1, Math.floor(Number(reminderCfg.hoursBeforeRelease) || 2)));
  const relevantJobs = options?.manualTrigger
    ? lockedJobs
    : lockedJobs.filter((job: any) => {
        const releaseAt = getEarlyAccessReleaseAt(job, early);
        if (!releaseAt) return false;
        const releaseMs = Date.parse(releaseAt);
        return Number.isFinite(releaseMs) && releaseMs > nowMs && releaseMs <= nowMs + hoursBeforeRelease * 60 * 60 * 1000;
      });

  const targetChannels = {
    inApp: options?.channels?.inApp !== undefined ? Boolean(options.channels.inApp) : reminderCfg.inAppEnabled !== false,
    email: options?.channels?.email !== undefined ? Boolean(options.channels.email) : reminderCfg.emailEnabled === true,
    whatsapp: options?.channels?.whatsapp !== undefined ? Boolean(options.channels.whatsapp) : reminderCfg.whatsappEnabled === true,
    sms: options?.channels?.sms !== undefined ? Boolean(options.channels.sms) : reminderCfg.smsEnabled === true
  };

  if (relevantJobs.length === 0) {
    return { eligibleMembers: 0, jobsCount: 0, inAppSent: 0, emailSent: 0, whatsappSent: 0, smsSent: 0 };
  }

  const jobSummaryLines = relevantJobs.slice(0, 6).map((j: any, i: number) => `${i + 1}. ${String(j.title || 'New Job')} — ${String(j.company || 'Employer')} (${String(j.city || j.location || 'Pakistan')})`);
  const defaultTitle = options?.manualTrigger
    ? `Premium Early Access: ${relevantJobs.length} Exclusive Job(s) Available Now`
    : `Early Access Window Closing Soon (${hoursBeforeRelease}h Left Before Public Release)`;
  const subject = (options?.customSubject || reminderCfg.customSubject || defaultTitle).trim();
  const customBody = (options?.customMessage || reminderCfg.customMessage || '').trim();
  const message = customBody
    ? `${customBody}\n\n${jobSummaryLines.join('\n')}`
    : `${relevantJobs.length} exclusive job(s) are currently live in Premium Early Access before public release:\n${jobSummaryLines.join('\n')}`;

  const batchWindowKey = options?.manualTrigger
    ? `manual:${now.toISOString().slice(0, 16)}`
    : `auto:${relevantJobs.map((j: any) => String(j.id)).slice(0, 5).join(',')}:${hoursBeforeRelease}h`;

  let eligibleMembers = 0;
  let inAppSent = 0;
  let emailSent = 0;
  let whatsappSent = 0;
  let smsSent = 0;

  for (const user of users || []) {
    if (!user?.id || user.role === 'Admin' || user.role === 'Super Admin') continue;
    if (!await hasActiveSubscriptionFeature(String(user.id), 'early_access')) continue;
    eligibleMembers += 1;

    try {
      const sent = await deliverToUserChannels({
        user,
        title: subject,
        message,
        type: 'info',
        eventId: `early-access-reminder:${String(user.id)}:${batchWindowKey}`,
        metadata: { scope: 'early-access', jobCount: relevantJobs.length, jobIds: relevantJobs.slice(0, 10).map((j: any) => String(j.id)) },
        channels: targetChannels,
        channelFlags,
        requireSubscribedAlerts: false
      });
      inAppSent += sent.inApp;
      emailSent += sent.email;
      whatsappSent += sent.whatsapp;
      smsSent += sent.sms;
    } catch (err: any) {
      console.error('[Early Access Reminder] Delivery error for user:', user.id, err?.message || err);
    }
  }

  return {
    eligibleMembers,
    jobsCount: relevantJobs.length,
    inAppSent,
    emailSent,
    whatsappSent,
    smsSent
  };
}

export async function maybeNotifyEarlyAccessUnlock(job: any): Promise<void> {
  if (!job?.id || job.status !== 'Approved') return;
  const pricing = await PricingRepository.get();
  const early = pricing?.earlyAccess || {};
  if (early.enabled !== true) return;
  if (!isEarlyAccessJobLocked(job, early, Date.now())) return;
  try { await triggerUnifiedEvent('early_access.available', { jobId: String(job.id), jobTitle: String(job.title || ''), jobCompany: String(job.company || ''), jobLocation: String(job.city || job.province || ''), eventId: String(job.id) + ':early-access' }); }
  catch (eventError: any) { console.warn('[Unified Notification Scheduler] Early Access event failed:', eventError?.message || eventError); }
  const reminderCfg = early.reminderSettings || {};
  if (reminderCfg.enabled !== true || reminderCfg.notifyOnNewEarlyAccess !== true) return;
  await dispatchEarlyAccessReminderNow({ jobIds: [String(job.id)], manualTrigger: true });
}

/**
 * Sends idempotent in-app and external channel expiry reminders for subscriptions,
 * Early Access unlocks, Priority Job Tiers, and Ad Placements.
 */
export async function runSubscriptionReminderTick(now = new Date()): Promise<{ scanned: number; notified: number; skipped: boolean }> {
  if (reminderTickRunning || campaignReminderTickRunning) return { scanned: 0, notified: 0, skipped: true };
  reminderTickRunning = true;
  let notified = 0;
  try {
    const [pricing, users, channelFlags] = await Promise.all([
      PricingRepository.get(),
      UserRepository.getAllAsync(),
      FeatureFlagsRepository.getFlags()
    ]);

    const autoRenewed = await processConsentedAutoRenewals(users || [], now);
    // Daily/weekly saved-job digests run independently at the configured daily digest window (15:00 PKT).
    const settings = pricing?.subscriptionReminderSettings || {};
    const transactionalConfig = await getTransactionalMessageConfig();
    const transactionalExpiryEnabled = transactionalConfig.masterEnabled === true && transactionalConfig.events?.subscription_expiry?.enabled === true;
    const targetScopes = settings.targetScopes || {};
    const selectedFeatureIds: string[] | null = Array.isArray(settings.targetFeatureIds) ? settings.targetFeatureIds : null;
    const featureIsSelected = (id: string) => selectedFeatureIds === null || selectedFeatureIds.includes(id);
    const isSubscriptionsMonitored = targetScopes.employerSubscriptions !== false && targetScopes.subscriptions !== false && featureIsSelected('candidate_premium_membership');
    const isEarlyAccessMonitored = targetScopes.earlyAccessPass !== false && targetScopes.earlyAccess !== false && featureIsSelected('early_access');
    const isJobsMonitored = targetScopes.jobPackages !== false && targetScopes.jobSlots !== false && targetScopes.urgentFeaturedJobs !== false &&
      ['urgent_job_posting', 'featured_job_posting', 'pinned_job_posting', 'vip_job_posting', 'future_job_posting', 'premium_job_posting'].some(featureIsSelected);
    const isAdsMonitored = targetScopes.adCampaignsPlcSic !== false && targetScopes.campaigns !== false && featureIsSelected('campaign_credits');

    // Event-driven expiry automations run independently of the legacy reminder toggles.
    for (const user of users || []) {
      if (!user?.id || !user.subscriptionExpiresAt || !['Active', 'Expired'].includes(String(user.membershipStatus || ''))) continue;
      const expiry = Date.parse(String(user.subscriptionExpiresAt));
      if (!Number.isFinite(expiry)) continue;
      const expiryKey = new Date(expiry).toISOString();
      if (expiry <= now.getTime()) {
        try { await triggerUnifiedEvent('subscription.expired', { userId: String(user.id), expiryDate: expiryKey.slice(0, 10), eventId: String(user.id) + ':expired:' + expiryKey }); }
        catch (eventError: any) { console.warn('[Unified Notification Scheduler] Subscription expiry event failed:', eventError?.message || eventError); }
      } else if (user.membershipStatus === 'Active') {
        const daysRemaining = Math.max(0, Math.ceil((expiry - now.getTime()) / 86400000));
        if (daysRemaining <= 30) {
          try { await triggerUnifiedEvent('subscription.expiring', { userId: String(user.id), daysRemaining, expiryDate: expiryKey.slice(0, 10), eventId: String(user.id) + ':expiring:' + expiryKey + ':days:' + daysRemaining }); }
          catch (eventError: any) { console.warn('[Unified Notification Scheduler] Subscription expiring event failed:', eventError?.message || eventError); }
        }
      }
    }

    // Per-channel subscription expiry reminders (In-App + Email + WhatsApp + SMS)
    const inAppEnabled = settings.inAppEnabled !== undefined ? settings.inAppEnabled === true : settings.enabled === true;
    const emailEnabled = settings.emailEnabled !== undefined ? settings.emailEnabled === true : settings.enabled === true;
    const whatsappEnabled = settings.whatsappEnabled === true;
    const smsEnabled = settings.smsEnabled === true;

    const inAppDays = clampDays(settings.inAppDaysBefore ?? settings.daysBefore, 3);
    const emailDays = clampDays(settings.emailDaysBefore ?? settings.daysBefore, 3);
    const whatsappDays = clampDays(settings.whatsappDaysBefore ?? settings.daysBefore, 3);
    const smsDays = clampDays(settings.smsDaysBefore ?? settings.daysBefore, 3);

    const anySubscriptionReminderActive = inAppEnabled || emailEnabled || whatsappEnabled || smsEnabled;
    if (anySubscriptionReminderActive && isSubscriptionsMonitored) {
      const nowMs = now.getTime();
      for (const user of users || []) {
        if (!user?.id || user.membershipStatus !== 'Active' || !user.subscriptionExpiresAt) continue;
        const expiry = Date.parse(String(user.subscriptionExpiresAt));
        if (!Number.isFinite(expiry)) continue;
        const expiryKey = new Date(expiry).toISOString();
        if (expiry <= nowMs) continue;
        const expiryDaysRemaining = Math.max(0, Math.ceil((expiry - nowMs) / 86400000));
        const expiryDaysElapsed = computeSubscriptionElapsedDays(user, nowMs);
        const expiryRemainingPercent = getRemainingSubscriptionPercent(user, nowMs);
        const expiryUsedPercent = expiryRemainingPercent !== null ? Math.max(0, Math.round(100 - expiryRemainingPercent)) : 0;
        const expiryKind: 'combined' | 'expiry' = settings.renewalMessageMode === 'separate' ? 'expiry' : 'combined';
        const expiryVars = {
          package_name: String(user.membershipTier || 'Premium') + ' subscription',
          usage_percent: expiryUsedPercent,
          remaining_percent: expiryRemainingPercent !== null ? Math.round(expiryRemainingPercent) : '',
          days_elapsed: expiryDaysElapsed,
          days_remaining: expiryDaysRemaining,
          expiry_date: expiryKey.slice(0, 10),
          remaining_quota: 'N/A'
        };
        const expiryCopy = renderMasterReminderCopy(
          settings,
          user,
          'Premium Subscription Expiring Soon',
          `Your ${String(user.membershipTier || 'Premium')} subscription is due to expire in about ${expiryDaysRemaining} day(s) (${expiryDaysElapsed !== '' ? `${expiryDaysElapsed} day(s) elapsed, ` : ''}${expiryUsedPercent}% used). Renew before expiry to avoid interruption.`,
          expiryVars,
          expiryKind
        );
        const renewalFollowupEnabled = settings.includeRenewalMessage !== false && settings.renewalMessageMode === 'separate';
        const renewalCopy = renewalFollowupEnabled
          ? renderMasterReminderCopy(
              settings,
              user,
              `Renew Your ${String(user.membershipTier || 'Premium')} Package`,
              `Assalam-o-Alaikum ${String(user.name || 'User')}, renew your ${String(user.membershipTier || 'Premium')} package early to keep uninterrupted access.`,
              expiryVars,
              'renewal'
            )
          : null;
        const existingTokens: Record<string, string> = { ...(user.subscriptionReminderTokens || {}) };
        let updatedTokens = false;

        try {
          if (inAppEnabled && isWithinLeadDays(expiry, nowMs, inAppDays)) {
            const token = `${expiryKey}:${inAppDays}`;
            const legacyMatch = String(user.subscriptionReminderSentFor || '') === token && inAppDays === clampDays(settings.daysBefore, 3);
            if (existingTokens.inApp !== token && !legacyMatch) {
              await NotificationRepository.createAsync({
                userId: String(user.id),
                title: expiryCopy.subject,
                message: expiryCopy.message,
                type: 'warning',
                channel: 'in-app',
                eventId: `subscription-expiry-reminder:${String(user.id)}:${expiryKey}:${inAppDays}`,
                metadata: { subscriptionExpiresAt: expiryKey, daysBefore: inAppDays, action: 'renew_subscription', renewalUrl: expiryCopy.renewalUrl }
              });
              existingTokens.inApp = token;
              updatedTokens = true;
              notified += 1;
            }
          }

          if (emailEnabled && isWithinLeadDays(expiry, nowMs, emailDays)) {
            const token = `${expiryKey}:${emailDays}`;
            if (existingTokens.email !== token) {
              if (user.emailAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'email_alerts')) {
                if (transactionalExpiryEnabled) {
                  await sendConfiguredTransactionalEvent(user, 'subscription_expiry', { subject: expiryCopy.subject, message: expiryCopy.message, eventKey: `${expiryKey}:${emailDays}:Email`, allowedChannels: ['Email'] });
                } else {
                  await sendAdminReminder(user, 'email', expiryCopy.subject, expiryCopy.message, `subscription-expiry-reminder:${String(user.id)}:${expiryKey}:${emailDays}:email`, resolveReminderProvider(settings, 'email'));
                }
                if (renewalCopy) {
                  await sendAdminReminder(user, 'email', renewalCopy.subject, renewalCopy.message, `subscription-renewal-followup:${String(user.id)}:${expiryKey}:${emailDays}:email`, resolveReminderProvider(settings, 'email'));
                }
                notified += 1;
              }
              existingTokens.email = token;
              updatedTokens = true;
            }
          }

          if (whatsappEnabled && isWithinLeadDays(expiry, nowMs, whatsappDays)) {
            const token = `${expiryKey}:${whatsappDays}`;
            if (existingTokens.whatsapp !== token) {
              if (user.whatsappAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'whatsapp_alerts')) {
                if (transactionalExpiryEnabled) {
                  await sendConfiguredTransactionalEvent(user, 'subscription_expiry', { subject: expiryCopy.subject, message: expiryCopy.message, eventKey: `${expiryKey}:${whatsappDays}:WhatsApp`, allowedChannels: ['WhatsApp'] });
                } else {
                  await sendAdminReminder(user, 'whatsapp', expiryCopy.subject, expiryCopy.message, `subscription-expiry-reminder:${String(user.id)}:${expiryKey}:${whatsappDays}:whatsapp`, resolveReminderProvider(settings, 'whatsapp'));
                }
                if (renewalCopy) {
                  await sendAdminReminder(user, 'whatsapp', renewalCopy.subject, renewalCopy.message, `subscription-renewal-followup:${String(user.id)}:${expiryKey}:${whatsappDays}:whatsapp`, resolveReminderProvider(settings, 'whatsapp'));
                }
                notified += 1;
              }
              existingTokens.whatsapp = token;
              updatedTokens = true;
            }
          }

          if (smsEnabled && isWithinLeadDays(expiry, nowMs, smsDays)) {
            const token = `${expiryKey}:${smsDays}`;
            if (existingTokens.sms !== token) {
              if (user.smsAlertsEnabled === true && await hasActiveSubscriptionFeature(String(user.id), 'sms_alerts')) {
                if (transactionalExpiryEnabled) {
                  await sendConfiguredTransactionalEvent(user, 'subscription_expiry', { subject: expiryCopy.subject, message: expiryCopy.message, eventKey: `${expiryKey}:${smsDays}:SMS`, allowedChannels: ['SMS'] });
                } else {
                  await sendAdminReminder(user, 'sms', expiryCopy.subject, expiryCopy.message, `subscription-expiry-reminder:${String(user.id)}:${expiryKey}:${smsDays}:sms`, resolveReminderProvider(settings, 'sms'));
                }
                if (renewalCopy) {
                  await sendAdminReminder(user, 'sms', renewalCopy.subject, renewalCopy.message, `subscription-renewal-followup:${String(user.id)}:${expiryKey}:${smsDays}:sms`, resolveReminderProvider(settings, 'sms'));
                }
                notified += 1;
              }
              existingTokens.sms = token;
              updatedTokens = true;
            }
          }

          // Optional multi-stage percentage reminders (for example 30% and 20% remaining).
          // These run in addition to day-based reminders and use a distinct idempotency token per stage.
          const remainingPercent = getRemainingSubscriptionPercent(user, nowMs);
          const percentageChannels = [
            { channel: 'email' as const, enabled: emailEnabled, thresholds: normalizePercentThresholds(settings.emailPercentRemaining), optedIn: user.emailAlertsEnabled === true, feature: 'email_alerts' as const },
            { channel: 'whatsapp' as const, enabled: whatsappEnabled, thresholds: normalizePercentThresholds(settings.whatsappPercentRemaining), optedIn: user.whatsappAlertsEnabled === true, feature: 'whatsapp_alerts' as const },
            { channel: 'sms' as const, enabled: smsEnabled, thresholds: normalizePercentThresholds(settings.smsPercentRemaining), optedIn: user.smsAlertsEnabled === true, feature: 'sms_alerts' as const }
          ];
          if (remainingPercent !== null && remainingPercent > 0) {
            for (const item of percentageChannels) {
              if (!item.enabled || !item.thresholds.length) continue;
              for (const threshold of item.thresholds) {
                if (remainingPercent > threshold) continue;
                const tokenKey = `${item.channel}Percent${threshold}`;
                const token = `${expiryKey}:remaining:${threshold}`;
                if (existingTokens[tokenKey] === token) continue;
                if (item.optedIn && await hasActiveSubscriptionFeature(String(user.id), item.feature)) {
                  const pctVars = {
                    package_name: String(user.membershipTier || 'Premium') + ' subscription',
                    usage_percent: Math.round(100 - remainingPercent),
                    remaining_percent: Math.round(remainingPercent),
                    days_elapsed: expiryDaysElapsed,
                    days_remaining: Math.max(0, Math.ceil((expiry - nowMs) / 86400000)),
                    expiry_date: expiryKey.slice(0, 10),
                    remaining_quota: 'N/A'
                  };
                  const percentageCopy = renderMasterReminderCopy(
                    settings,
                    user,
                    'Subscription Renewal Reminder',
                    `Your ${String(user.membershipTier || 'Premium')} subscription has about ${Math.round(remainingPercent)}% of its term remaining. Renew now to avoid interruption.`,
                    pctVars,
                    expiryKind
                  );
                  const sent = await sendAdminReminder(
                    user,
                    item.channel,
                    percentageCopy.subject,
                    percentageCopy.message,
                    `subscription-expiry-reminder:${String(user.id)}:${expiryKey}:remaining:${threshold}:${item.channel}`,
                    resolveReminderProvider(settings, item.channel)
                  );
                  if (sent) {
                    if (renewalCopy) {
                      await sendAdminReminder(
                        user,
                        item.channel,
                        renewalCopy.subject,
                        renewalCopy.message,
                        `subscription-renewal-followup:${String(user.id)}:${expiryKey}:remaining:${threshold}:${item.channel}`,
                        resolveReminderProvider(settings, item.channel)
                      );
                    }
                    notified += 1;
                    existingTokens[tokenKey] = token;
                    updatedTokens = true;
                  }
                }
              }
            }
          }

          // Quantity-based reminders use the same authoritative usage counters as quota enforcement.
          // Daily and monthly limits are evaluated independently; missing counters are never guessed.
          const autoSendUsageSummary = settings.autoSendUsageSummary !== false;
          const quotaThresholds = Array.isArray(settings.quotaPercentTriggers)
            ? settings.quotaPercentTriggers
            : (Array.isArray(settings.percentTriggers) ? settings.percentTriggers : [80, 90, 100]);
          const quotaChannels: Array<{ feature: SubscriptionFeatureId; channel: 'email' | 'whatsapp' | 'sms'; enabled: boolean; optedIn: boolean; scope: keyof typeof targetScopes }> = [
            { feature: 'email_alerts', channel: 'email', enabled: emailEnabled, optedIn: user.emailAlertsEnabled === true, scope: 'emailPackages' },
            { feature: 'whatsapp_alerts', channel: 'whatsapp', enabled: whatsappEnabled, optedIn: user.whatsappAlertsEnabled === true, scope: 'whatsappPackages' },
            { feature: 'sms_alerts', channel: 'sms', enabled: smsEnabled, optedIn: user.smsAlertsEnabled === true, scope: 'smsPackages' }
          ];
          const quotaTokens: Record<string, string> = { ...(user.quotaUsageReminderTokens || {}) };
          let quotaTokensChanged = false;
          const usageKind: 'combined' | 'usage' = settings.renewalMessageMode === 'separate' ? 'usage' : 'combined';
          if (autoSendUsageSummary) {
            for (const snapshot of getQuotaUsageSnapshots(user, now)) {
              const channel = quotaChannels.find(item => item.feature === snapshot.featureId);
              if (!channel?.enabled || !channel.optedIn || targetScopes[channel.scope] === false ||
                  (Array.isArray(settings.targetFeatureIds) && !settings.targetFeatureIds.includes(snapshot.featureId)) ||
                  !await hasActiveSubscriptionFeature(String(user.id), snapshot.featureId as SubscriptionFeatureId)) continue;
              const fallbackRepeatOffset = settings.repeatMode === 'percent'
                ? Number(settings.repeatIntervalPercent) || 0 : 0;
              for (const milestone of getQuotaMilestoneStages(snapshot, quotaThresholds, settings.milestoneRepeatOffsets || {}, fallbackRepeatOffset)) {
                const threshold = milestone.threshold;
                const dayRepeat = settings.repeatMode === 'days' && milestone.repeatOffset === 0;
                const tokenKey = `${snapshot.featureId}:${snapshot.period}:${snapshot.periodKey}:${threshold}${dayRepeat ? ':days' : `:stage:${milestone.stage}`}`;
                if (!reminderRepeatIsDue(quotaTokens[tokenKey], milestone.repeatOffset, settings, now)) continue;
                const label = snapshot.featureId === 'email_alerts' ? 'Email' : snapshot.featureId === 'whatsapp_alerts' ? 'WhatsApp' : 'SMS';
                const qVars = {
                  package_name: `${label} ${snapshot.period} package`,
                  usage_percent: snapshot.consumedPercent,
                  remaining_percent: Math.max(0, 100 - Number(snapshot.consumedPercent || 0)),
                  used_quota: snapshot.used,
                  total_quota: snapshot.limit,
                  remaining_quota: snapshot.remaining,
                  days_elapsed: expiryDaysElapsed,
                  days_remaining: Math.max(0, Math.ceil((Date.parse(String(user.subscriptionExpiresAt || '')) - now.getTime()) / 86400000)),
                  expiry_date: String(user.subscriptionExpiresAt || '').slice(0, 10)
                };
                const quotaCopy = renderMasterReminderCopy(
                  settings,
                  user,
                  `${label} Package Usage Reminder`,
                  `Your ${label} ${snapshot.period} package has used ${snapshot.used.toLocaleString('en-US')} of ${snapshot.limit.toLocaleString('en-US')} messages (${snapshot.consumedPercent}% consumed, ${qVars.remaining_percent}% remaining). ${snapshot.remaining.toLocaleString('en-US')} messages remain for this ${snapshot.period} period.`,
                  qVars,
                  usageKind
                );
                const eventId = `quota-usage-reminder:${String(user.id)}:${tokenKey}`;
                const sent = await sendAdminReminder(user, channel.channel, quotaCopy.subject, quotaCopy.message, eventId, resolveReminderProvider(settings, channel.channel));
                if (sent) {
                  if (renewalFollowupEnabled) {
                    const qRenewal = renderMasterReminderCopy(settings, user, `Renew Your ${label} Package`, `Renew your ${label} package now to avoid service interruption.`, qVars, 'renewal');
                    await sendAdminReminder(user, channel.channel, qRenewal.subject, qRenewal.message, `${eventId}:renewal`, resolveReminderProvider(settings, channel.channel));
                  }
                  quotaTokens[tokenKey] = new Date().toISOString();
                  quotaTokensChanged = true;
                  notified += 1;
                  try { await triggerUnifiedEvent('subscription.usage.threshold', { userId: String(user.id), featureId: String(snapshot.featureId), usagePercent: snapshot.consumedPercent, eventId: eventId }); }
                  catch (eventError: any) { console.warn('[Unified Notification Scheduler] Subscription usage event failed:', eventError?.message || eventError); }
                }
              }
            }
          }
          if (quotaTokensChanged) {
            await UserRepository.updateAsync(String(user.id), { quotaUsageReminderTokens: quotaTokens });
          }

          // Paid campaign credits have their own entitlement ledger, separate from SMS/email quotas.
          if (isAdsMonitored && targetScopes.adCampaignsPlcSic !== false &&
              (!Array.isArray(settings.targetFeatureIds) || settings.targetFeatureIds.includes('campaign_credits')) &&
              await hasActiveSubscriptionFeature(String(user.id), 'campaign_credits')) {
            for (const credit of getCampaignCreditUsageSnapshots(user)) {
              const creditSnapshot = {
                featureId: 'campaign_credits', period: 'monthly' as const,
                used: credit.used, limit: credit.total, remaining: credit.remaining,
                consumedPercent: credit.consumedPercent,
                periodKey: new Date(now).toISOString().slice(0, 7)
              };
              const repeatOffset = settings.repeatMode === 'percent' ? Number(settings.repeatIntervalPercent) || 0 : 0;
              const reachedStages = getQuotaMilestoneStages(creditSnapshot, quotaThresholds, settings.milestoneRepeatOffsets || {}, repeatOffset);
              if (!reachedStages.length) continue;
              const channels = [
                { channel: 'email' as const, enabled: emailEnabled, optedIn: user.emailAlertsEnabled === true },
                { channel: 'whatsapp' as const, enabled: whatsappEnabled, optedIn: user.whatsappAlertsEnabled === true },
                { channel: 'sms' as const, enabled: smsEnabled, optedIn: user.smsAlertsEnabled === true }
              ];
              for (const item of channels) {
                if (!item.enabled || !item.optedIn) continue;
                for (const stage of reachedStages) {
                  const dayRepeat = settings.repeatMode === 'days' && stage.repeatOffset === 0;
                  const tokenKey = `campaign_credits:${credit.placement}:${credit.durationHours}h:${creditSnapshot.periodKey}:${stage.threshold}${dayRepeat ? ':days' : `:stage:${stage.stage}`}:${item.channel}`;
                  if (!reminderRepeatIsDue(quotaTokens[tokenKey], stage.repeatOffset, settings, now)) continue;
                  const recipientCapNote = credit.recipientLimitPerCredit ? ` Each SMS campaign credit allows up to ${credit.recipientLimitPerCredit.toLocaleString('en-US')} recipients.` : '';
                  const creditCopy = renderMasterReminderCopy(settings, user, 'Ad Campaign Credit Usage', `Your ad campaign credit package (${credit.placement}, ${credit.durationHours}h) has used ${credit.used} of ${credit.total} credits (${credit.consumedPercent}% consumed; ${stage.threshold}% milestone). ${credit.remaining} credits remain.${recipientCapNote}`, {
                    package_name: `Ad campaign credits (${credit.placement}, ${credit.durationHours}h)`, usage_percent: credit.consumedPercent,
                    remaining_quota: credit.remaining, days_remaining: '', expiry_date: String(user.subscriptionEntitlements?.campaign_credits?.expiresAt || '').slice(0, 10)
                  });
                  const sent = await sendAdminReminder(user, item.channel, creditCopy.subject, creditCopy.message, `campaign-credit-reminder:${String(user.id)}:${tokenKey}`);
                  if (sent) {
                    quotaTokens[tokenKey] = new Date().toISOString();
                    quotaTokensChanged = true;
                    notified += 1;
                  }
                }
              }
            }
            if (quotaTokensChanged) await UserRepository.updateAsync(String(user.id), { quotaUsageReminderTokens: quotaTokens });

          }

          if (updatedTokens) {
            await UserRepository.updateAsync(String(user.id), {
              subscriptionReminderTokens: existingTokens,
              ...(existingTokens.inApp ? { subscriptionReminderSentFor: existingTokens.inApp } : {})
            });
          }
        } catch (notificationError: any) {
          console.error('[Subscription Reminder] Could not process reminder for user:', user.id, notificationError?.message || notificationError);
        }
      }
    }

    // Early Access pre-release automatic reminder
    let earlyAccessNotified = 0;
    if (isEarlyAccessMonitored && pricing?.earlyAccess?.enabled === true && pricing?.earlyAccess?.reminderSettings?.enabled === true && pricing?.earlyAccess?.reminderSettings?.notifyBeforePublicRelease === true) {
      const eaRes = await dispatchEarlyAccessReminderNow({ manualTrigger: false });
      earlyAccessNotified = eaRes.inAppSent + eaRes.emailSent + eaRes.whatsappSent + eaRes.smsSent;
    }

    // Priority Job Tier expiry reminders (VIP, Pinned, Featured, Urgent, Future — excluding Standard)
    const jobTierNotified = isJobsMonitored ? await processPriorityJobTierReminders(pricing, users || [], channelFlags, now) : 0;

    // Ad Placement pre-expiry reminders
    const adPlacementNotified = isAdsMonitored ? await processAdPlacementReminders(pricing, users || [], channelFlags, now) : 0;

    return {
      scanned: (users || []).length,
      notified: notified + autoRenewed + earlyAccessNotified + jobTierNotified + adPlacementNotified,
      skipped: false
    };
  } finally {
    reminderTickRunning = false;
  }
}

export function initSubscriptionReminderScheduler(): void {
  if (!reminderTask) {
    reminderTask = cron.schedule('15 8 * * *', () => {
      runSubscriptionReminderTick().catch((error: any) => {
        console.error('[Subscription Reminder] Scheduled tick failed:', error?.message || error);
      });
    }, { timezone: 'Asia/Karachi' });
  }
  // Saved-job daily/weekly digests are delivered at 15:00 Pakistan time, after the collection window.
  if (!jobDigestTask) {
    const digestCron = String(process.env.JOB_ALERT_DIGEST_CRON || '0 15 * * *').trim();
    jobDigestTask = cron.schedule(digestCron, () => {
      dispatchPremiumJobAlertDigests(new Date()).catch((error: any) => {
        console.error('[Job Alert Digest] Scheduled dispatch failed:', error?.message || error);
      });
    }, { timezone: 'Asia/Karachi' });
  }
  // Campaign reminders run separately every 15 minutes so short-hour expiry windows are not missed.
  if (!campaignReminderTask) {
    campaignReminderTask = cron.schedule('*/15 * * * *', () => {
      runAdPlacementReminderTick().catch((error: any) => {
        console.error('[Ad Placement Reminder] Scheduled tick failed:', error?.message || error);
      });
    }, { timezone: 'Asia/Karachi' });
  }
  console.log('[Subscription Reminder] Daily subscription, 15:00 PKT job digest, and 15-minute campaign expiry schedulers initialized.');
}
