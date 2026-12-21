import { Router } from 'express';
import crypto from 'crypto';
import { PricingRepository, AuditRepository, UserRepository } from '../db/repositories';
import { getQuotaUsageSnapshots, getQuotaMilestoneStages, getCampaignCreditUsageSnapshots } from '../services/subscriptionQuotaUsagePolicy';
import { getRemainingSubscriptionPercent, normalizePercentThresholds } from '../services/subscriptionExpiryReminderPolicy';
import { requireAdminPermission, requireAuth } from '../auth/authManager';
import { dispatchEarlyAccessReminderNow, runSubscriptionReminderTick } from '../services/subscriptionReminderScheduler';
import {
  getAutoJobBroadcastRuntimeState,
  normalizeAutoJobBroadcastSettings,
  runAutoJobBroadcastDigest
} from '../services/autoJobBroadcastService';

export const pricingRouter = Router();
const cvAiRecentRequests = new Map<string, number[]>();

const CV_AI_PROVIDERS: Record<string, { endpoint: string; defaultModel: string }> = {
  openai: { endpoint: 'https://api.openai.com/v1/chat/completions', defaultModel: 'gpt-4o-mini' },
  gemini: { endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', defaultModel: 'gemini-2.0-flash' },
  groq: { endpoint: 'https://api.groq.com/openai/v1/chat/completions', defaultModel: 'llama-3.3-70b-versatile' }
};

function cvAiEncryptionKey(): Buffer {
  const secret = String(process.env.JWT_SECRET || '');
  if (secret.length < 32) throw new Error('Secure CV AI key storage is unavailable: configure a JWT_SECRET of at least 32 characters.');
  return crypto.createHash('sha256').update('hybrid-job-portal:cv-ai-key:v1:' + secret).digest();
}

function encryptCvAiKey(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cvAiEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

function decryptCvAiKey(value: string): string {
  const [ivPart, tagPart, dataPart] = String(value || '').split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('Stored CV AI provider key is invalid. Please re-enter it in Admin settings.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', cvAiEncryptionKey(), Buffer.from(ivPart, 'base64'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64')), decipher.final()]).toString('utf8');
}

function publicPricing(pricing: any): any {
  const safe = { ...pricing, cvBuilder: { ...(pricing?.cvBuilder || {}) } };
  const config = safe.cvBuilder.aiProviderConfig || {};
  delete safe.cvBuilder.aiProviderConfig;
  safe.cvBuilder.aiProviderConfigured = Boolean(config.apiKeyEncrypted && config.verified === true && CV_AI_PROVIDERS[config.provider]);
  return safe;
}

function publicCvAiConfig(pricing: any): any {
  const config = pricing?.cvBuilder?.aiProviderConfig || {};
  return {
    provider: CV_AI_PROVIDERS[config.provider] ? config.provider : 'openai',
    model: String(config.model || CV_AI_PROVIDERS[config.provider]?.defaultModel || CV_AI_PROVIDERS.openai.defaultModel),
    apiKeyConfigured: Boolean(config.apiKeyEncrypted && CV_AI_PROVIDERS[config.provider]),
    connectionVerified: config.verified === true
  };
}

function safeAiText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// 1. Get Complete Dynamic Pricing Configuration
pricingRouter.get('/', async (req, res) => {
  try {
    const pricing = await PricingRepository.get();
    res.json({ success: true, pricing: publicPricing(pricing) });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching pricing' });
  }
});

// 2. Calculate Job Posting Price Server-Side (Authoritative)
pricingRouter.post('/calculate-job', async (req, res) => {
  try {
    const calculation = await PricingRepository.calculateJobPostingPrice(req.body);
    res.json({ success: true, calculation });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error calculating job price' });
  }
});

// 3. Calculate Advertisement Price Server-Side (Authoritative)
pricingRouter.post('/calculate-ad', async (req, res) => {
  try {
    const calculation = await PricingRepository.calculateAdPrice(req.body);
    res.json({ success: true, calculation });
  } catch (err: any) {
    const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    res.status(statusCode).json({ success: false, message: err.message || 'Error calculating ad price' });
  }
});

// CV AI provider configuration. API keys are encrypted at rest and never returned to clients.
pricingRouter.get('/cv-ai/config', requireAdminPermission('finance.manage'), async (_req, res) => {
  try {
    res.json({ success: true, config: publicCvAiConfig(await PricingRepository.get()) });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Unable to load CV AI configuration.' });
  }
});

pricingRouter.put('/cv-ai/config', requireAdminPermission('finance.manage'), async (req, res) => {
  try {
    const provider = String(req.body?.provider || 'openai').trim().toLowerCase();
    if (!CV_AI_PROVIDERS[provider]) return res.status(400).json({ success: false, message: 'Choose a supported AI provider.' });
    const model = safeAiText(req.body?.model, 100);
    if (!model || !/^[a-zA-Z0-9._:-]+$/.test(model)) return res.status(400).json({ success: false, message: 'Enter a valid AI model name.' });
    const apiKey = safeAiText(req.body?.apiKey, 500);
    const clearApiKey = req.body?.clearApiKey === true;
    const current = await PricingRepository.get();
    const existing = current?.cvBuilder?.aiProviderConfig || {};
    const config: any = { provider, model, verified: false };
    if (clearApiKey) {
      // Explicit removal disables user access until a new provider key is saved.
    } else if (apiKey) {
      if (apiKey.length < 12) return res.status(400).json({ success: false, message: 'The API key looks too short. Check it and try again.' });
      config.apiKeyEncrypted = encryptCvAiKey(apiKey);
    } else if (existing.apiKeyEncrypted && existing.provider === provider && String(existing.model || '') === model) {
      config.apiKeyEncrypted = existing.apiKeyEncrypted;
      config.verified = existing.verified === true;
    } else {
      return res.status(400).json({ success: false, message: 'Enter an API key before saving provider settings.' });
    }
    const updated = await PricingRepository.update({ cvBuilder: { aiProviderConfig: config } });
    res.json({ success: true, config: publicCvAiConfig(updated), message: clearApiKey ? 'AI provider key removed.' : 'AI provider settings saved securely.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Unable to save CV AI provider settings.' });
  }
});

pricingRouter.post('/cv-ai/test', requireAdminPermission('finance.manage'), async (_req, res) => {
  try {
    const pricing = await PricingRepository.get();
    const config = pricing?.cvBuilder?.aiProviderConfig || {};
    const providerConfig = CV_AI_PROVIDERS[String(config.provider || '')];
    if (!providerConfig || !config.apiKeyEncrypted) return res.status(400).json({ success: false, message: 'Save a provider API key before testing the connection.' });
    const response = await fetch(providerConfig.endpoint, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + decryptCvAiKey(config.apiKeyEncrypted), 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: String(config.model || providerConfig.defaultModel), temperature: 0, max_tokens: 5, messages: [{ role: 'user', content: 'Reply with OK.' }] }),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) return res.status(response.status === 401 || response.status === 403 ? 400 : 503).json({ success: false, message: response.status === 401 || response.status === 403 ? 'The provider rejected this API key. Check the key and model.' : 'The provider test request failed. Check the selected model and try again.' });
    const updated = await PricingRepository.update({ cvBuilder: { aiProviderConfig: { ...config, verified: true } } });
    res.json({ success: true, config: publicCvAiConfig(updated), message: 'AI provider connection verified successfully.' });
  } catch (err: any) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    res.status(timeout ? 504 : 500).json({ success: false, message: timeout ? 'Provider test timed out. Please try again.' : 'Unable to verify the AI provider connection.' });
  }
});

pricingRouter.post('/cv-ai/generate', requireAuth, async (req: any, res) => {
  try {
    const userKey = String(req.user?.userId || req.user?.id || req.user?.email || '').trim();
    if (!userKey) return res.status(401).json({ success: false, message: 'Please sign in again to use the AI Writing Assistant.' });
    const now = Date.now();
    const recent = (cvAiRecentRequests.get(userKey) || []).filter((timestamp) => now - timestamp < 60000);
    if (recent.length >= 8) return res.status(429).json({ success: false, message: 'AI request limit reached. Please wait a minute before trying again.' });
    recent.push(now);
    cvAiRecentRequests.set(userKey, recent);
    if (cvAiRecentRequests.size > 5000) {
      for (const [key, timestamps] of cvAiRecentRequests) {
        if (!timestamps.some((timestamp) => now - timestamp < 60000)) cvAiRecentRequests.delete(key);
      }
    }
    const pricing = await PricingRepository.get();
    const cv = pricing?.cvBuilder || {};
    if (cv.aiWritingAssistantEnabled !== true) return res.status(403).json({ success: false, message: 'The AI Writing Assistant is currently disabled by the administrator.' });
    const config = cv.aiProviderConfig || {};
    const provider = String(config.provider || '');
    const providerConfig = CV_AI_PROVIDERS[provider];
    if (!providerConfig || !config.apiKeyEncrypted || config.verified !== true) return res.status(503).json({ success: false, message: 'The AI Writing Assistant provider has not been verified by an administrator yet.' });
    const action = String(req.body?.action || '');
    if (!['improve_summary', 'rewrite_bullet'].includes(action)) return res.status(400).json({ success: false, message: 'Choose a supported CV writing task.' });
    const sourceText = safeAiText(req.body?.text, 5000);
    const jobTitle = safeAiText(req.body?.jobTitle, 160);
    if (sourceText.length < 10) return res.status(400).json({ success: false, message: 'Enter at least 10 characters to improve.' });
    const model = String(config.model || providerConfig.defaultModel).slice(0, 100);
    const taskInstruction = action === 'improve_summary'
      ? 'Rewrite the supplied professional summary into a clear, concise, ATS-friendly CV summary (about 50–100 words).'
      : 'Rewrite the supplied work-experience bullet into one concise, impact-focused CV bullet.';
    const response = await fetch(providerConfig.endpoint, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + decryptCvAiKey(config.apiKeyEncrypted), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        max_tokens: 350,
        messages: [
          { role: 'system', content: 'You are a careful CV writing assistant. Improve wording only. Never invent employers, qualifications, skills, metrics, achievements, dates, or facts. Preserve the meaning and factual claims. Return only the improved text, without markdown or commentary.' },
          { role: 'user', content: taskInstruction + (jobTitle ? ' Target role: ' + jobTitle + '.' : '') + '\n\nText to improve:\n' + sourceText }
        ]
      }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const status = response.status;
      return res.status(status === 401 || status === 403 ? 502 : 503).json({ success: false, message: status === 401 || status === 403 ? 'The AI provider rejected the API key. Check the key in Admin CV settings.' : 'The AI provider is temporarily unavailable. Please try again later.' });
    }
    const payload: any = await response.json();
    const raw = payload?.choices?.[0]?.message?.content;
    const suggestion = typeof raw === 'string' ? raw.trim() : Array.isArray(raw) ? raw.map((part: any) => part?.text || '').join('').trim() : '';
    if (!suggestion || suggestion.length > 5000) return res.status(502).json({ success: false, message: 'The AI provider returned an empty or invalid response.' });
    res.json({ success: true, suggestion, provider, model });
  } catch (err: any) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    res.status(timeout ? 504 : 500).json({ success: false, message: timeout ? 'The AI request timed out. Please try again.' : 'Unable to generate a CV suggestion right now.' });
  }
});

// 4. Update Dynamic Pricing Configuration (Admin Only)
pricingRouter.put('/expiry-reminder-providers', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const requested = req.body?.providers || {};
    const allowed = {
      sms: ['configured', 'disabled', 'twilio'],
      email: ['configured', 'resend', 'sendgrid'],
      whatsapp: ['configured', 'meta-cloud', 'twilio', 'qr-gateway', 'android-assisted']
    };
    const providers = {
      sms: String(requested.sms || 'configured'),
      email: String(requested.email || 'configured'),
      whatsapp: String(requested.whatsapp || 'configured')
    };
    for (const channel of ['sms', 'email', 'whatsapp'] as const) {
      if (!allowed[channel].includes(providers[channel])) {
        return res.status(400).json({ success: false, message: 'Unsupported ' + channel.toUpperCase() + ' expiry reminder provider.' });
      }
    }
    const current = await PricingRepository.get();
    const updated = await PricingRepository.update({
      subscriptionReminderSettings: {
        ...(current.subscriptionReminderSettings || {}),
        providers
      }
    });
    return res.json({ success: true, providers: updated.subscriptionReminderSettings?.providers || providers });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not save expiry reminder gateways.' });
  }
});

pricingRouter.put('/expiry-percent-reminders', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const current = await PricingRepository.get();
    const allowed = [20, 30];
    const normalize = (value: unknown) => Array.isArray(value) ? Array.from(new Set(value.map(Number).filter(item => allowed.includes(item)))).sort((a, b) => b - a) : [];
    const updated = await PricingRepository.update({
      subscriptionReminderSettings: {
        ...(current.subscriptionReminderSettings || {}),
        smsPercentRemaining: normalize(req.body?.sms),
        emailPercentRemaining: normalize(req.body?.email),
        whatsappPercentRemaining: normalize(req.body?.whatsapp)
      }
    });
    return res.json({ success: true, subscriptionReminderSettings: updated.subscriptionReminderSettings });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not update expiry percentage reminders.' });
  }
});

pricingRouter.put('/subscription-reminder-providers', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const current = await PricingRepository.get();
    const rawProviders = req.body?.providers && typeof req.body.providers === 'object' ? req.body.providers : {};
    const providerOptions: Record<string, string[]> = {
      Email: ['system', 'resend', 'sendgrid'],
      WhatsApp: ['system', 'qr-gateway', 'twilio', 'meta-cloud'],
      SMS: ['system', 'android-sim', 'twilio']
    };
    const providers: Record<string, string> = {};
    for (const channel of ['Email', 'WhatsApp', 'SMS']) {
      const selected = String(rawProviders[channel] ?? current.subscriptionReminderSettings?.providers?.[channel] ?? 'system');
      if (!providerOptions[channel].includes(selected)) return res.status(400).json({ success: false, message: `Unsupported ${channel} provider for subscription reminders.` });
      providers[channel] = selected;
    }
    const updated = await PricingRepository.update({
      subscriptionReminderSettings: {
        ...(current.subscriptionReminderSettings || {}),
        providers
      }
    });
    return res.json({ success: true, providers: updated.subscriptionReminderSettings?.providers });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not update subscription reminder providers.' });
  }
});

pricingRouter.get('/sms-job-broadcast-settings/state', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    const state = await getAutoJobBroadcastRuntimeState();
    return res.json({ success: true, state });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not load auto-broadcast status.' });
  }
});

pricingRouter.post('/sms-job-broadcast-settings/run-now', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    const result = await runAutoJobBroadcastDigest({ force: true, triggerSource: 'manual_run' });
    const state = await getAutoJobBroadcastRuntimeState();
    return res.json({ success: true, result, state });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not run auto-broadcast digest now.' });
  }
});

pricingRouter.put('/sms-job-broadcast-settings', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    const current = await PricingRepository.get();
    const previous = normalizeAutoJobBroadcastSettings(current.smsJobBroadcastSettings);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const merged = normalizeAutoJobBroadcastSettings({ ...previous, ...body }, previous);
    const wantsEnabled = body.autoSendOnNewLiveJob !== undefined ? body.autoSendOnNewLiveJob === true : previous.autoSendOnNewLiveJob;
    const anyChannelEnabled = merged.channels.length > 0;
    const finalSettings = {
      ...merged,
      autoSendOnNewLiveJob: wantsEnabled && anyChannelEnabled
    };
    const updated = await PricingRepository.update({
      smsJobBroadcastSettings: finalSettings
    });
    const state = await getAutoJobBroadcastRuntimeState().catch(() => null);
    return res.json({ success: true, smsJobBroadcastSettings: updated.smsJobBroadcastSettings, state });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not save automatic job broadcast settings.' });
  }
});

pricingRouter.put('/', requireAdminPermission('finance.manage'), async (req, res) => {
  try {
    const updated = await PricingRepository.update(req.body);

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
      role: (req as any).user?.role || 'Finance Manager',
      action: 'Pricing Configuration Updated',
      target: 'Dynamic Job & Ad Pricing Matrix',
      status: 'Success'
    }, 'PUT /api/pricing');

    res.json({
      success: true,
      pricing: publicPricing(updated),
      message: 'Pricing configuration updated successfully!',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error updating pricing' });
  }
});

// Server-side dry-run: mirror the Master Reminder scheduler's eligibility and idempotency rules without side effects.
pricingRouter.post('/reminders/simulate', requireAdminPermission('finance.manage'), async (_req, res) => {
  try {
    const [pricing, users] = await Promise.all([PricingRepository.get(), UserRepository.getAllAsync()]);
    const settings = pricing?.subscriptionReminderSettings || {};
    const scopes = settings.targetScopes || {};
    const selectedFeatureIds: string[] | null = Array.isArray(settings.targetFeatureIds) ? settings.targetFeatureIds : null;
    const featureSelected = (id: string) => selectedFeatureIds === null || selectedFeatureIds.includes(id);
    const counts: Record<string, number> = { email: 0, whatsapp: 0, sms: 0, inApp: 0 };
    const breakdown: Array<{ type: string; period?: string; eligibleAccounts: number; channelCounts: Record<string, number> }> = [];
    const now = new Date();
    const nowMs = now.getTime();

    const clampLeadDays = (value: unknown, fallback: number) => {
      const n = Number(value);
      return Number.isInteger(n) && n >= 1 && n <= 30 ? n : fallback;
    };
    const withinLeadDays = (expiryMs: number, daysBefore: number) => {
      if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) return false;
      const start = nowMs + Math.max(0, daysBefore - 1) * 86400000;
      const end = nowMs + daysBefore * 86400000;
      return expiryMs >= start && expiryMs < end;
    };
    const repeatIsDue = (token: unknown, repeatOffset: number) => {
      if (repeatOffset > 0 || settings.repeatMode !== 'days') return !token;
      const last = Date.parse(String(token || ''));
      const days = clampLeadDays(settings.repeatDaysInterval, 2);
      return !Number.isFinite(last) || nowMs - last >= days * 86400000;
    };
    const activeFeature = (user: any, featureId: string) => {
      if (user?.membershipStatus !== 'Active') return false;
      const membershipExpiry = Date.parse(String(user.subscriptionExpiresAt || ''));
      if (!Number.isFinite(membershipExpiry) || membershipExpiry <= nowMs) return false;
      const ids = Array.isArray(user.subscriptionFeatureIds) ? user.subscriptionFeatureIds : [];
      if (ids.length === 0) {
        const legacyTier = String(user.membershipTier || user.subscriptionPlanName || '').trim().toLowerCase();
        return featureId === 'candidate_premium_membership' &&
          ['premium', 'premium membership', 'premium plan', 'premium member'].includes(legacyTier);
      }
      if (!ids.includes(featureId)) return false;
      const entitlement = user.subscriptionEntitlements?.[featureId];
      const featureExpiry = Date.parse(String(entitlement?.expiresAt || ''));
      return entitlement?.enabled === true && Number.isFinite(featureExpiry) && featureExpiry > nowMs;
    };
    const record = (type: string, period: string | undefined, user: any, enabled: { email?: boolean; whatsapp?: boolean; sms?: boolean; inApp?: boolean }) => {
      const channelCounts: Record<string, number> = { email: 0, whatsapp: 0, sms: 0, inApp: 0 };
      if (enabled.email && user.emailAlertsEnabled === true && String(user.email || '').trim()) { counts.email++; channelCounts.email++; }
      if (enabled.whatsapp && user.whatsappAlertsEnabled === true && String(user.whatsappNumber || user.phone || '').trim()) { counts.whatsapp++; channelCounts.whatsapp++; }
      if (enabled.sms && user.smsAlertsEnabled === true && String(user.phone || user.whatsappNumber || '').trim()) { counts.sms++; channelCounts.sms++; }
      if (enabled.inApp) { counts.inApp++; channelCounts.inApp++; }
      const existing = breakdown.find(item => item.type === type && item.period === period);
      if (existing) {
        existing.eligibleAccounts++;
        for (const key of Object.keys(channelCounts)) existing.channelCounts[key] += channelCounts[key];
      } else breakdown.push({ type, period, eligibleAccounts: 1, channelCounts });
    };

    const inAppEnabled = settings.inAppEnabled !== undefined ? settings.inAppEnabled === true : settings.enabled === true;
    const emailEnabled = settings.emailEnabled !== undefined ? settings.emailEnabled === true : settings.enabled === true;
    const whatsappEnabled = settings.whatsappEnabled === true;
    const smsEnabled = settings.smsEnabled === true;
    const inAppDays = clampLeadDays(settings.inAppDaysBefore ?? settings.daysBefore, 3);
    const emailDays = clampLeadDays(settings.emailDaysBefore ?? settings.daysBefore, 3);
    const whatsappDays = clampLeadDays(settings.whatsappDaysBefore ?? settings.daysBefore, 3);
    const smsDays = clampLeadDays(settings.smsDaysBefore ?? settings.daysBefore, 3);

    for (const user of users || []) {
      if (!user?.id || user.membershipStatus !== 'Active') continue;

      // Subscription expiry: same scope, lead-window, legacy-token, opt-in and entitlement checks as the scheduler.
      const subscriptionsMonitored = scopes.employerSubscriptions !== false && scopes.subscriptions !== false &&
        featureSelected('candidate_premium_membership');
      const expiry = Date.parse(String(user.subscriptionExpiresAt || ''));
      if (subscriptionsMonitored && Number.isFinite(expiry) && expiry > nowMs) {
        const expiryKey = new Date(expiry).toISOString();
        const tokens: Record<string, string> = { ...(user.subscriptionReminderTokens || {}) };
        const expiryChannels = { email: false, whatsapp: false, sms: false, inApp: false };

        if (inAppEnabled && withinLeadDays(expiry, inAppDays)) {
          const token = `${expiryKey}:${inAppDays}`;
          const legacyMatch = String(user.subscriptionReminderSentFor || '') === token && inAppDays === clampLeadDays(settings.daysBefore, 3);
          expiryChannels.inApp = tokens.inApp !== token && !legacyMatch;
        }
        if (emailEnabled && withinLeadDays(expiry, emailDays) && tokens.email !== `${expiryKey}:${emailDays}` &&
            user.emailAlertsEnabled === true && activeFeature(user, 'email_alerts')) expiryChannels.email = true;
        if (whatsappEnabled && withinLeadDays(expiry, whatsappDays) && tokens.whatsapp !== `${expiryKey}:${whatsappDays}` &&
            user.whatsappAlertsEnabled === true && activeFeature(user, 'whatsapp_alerts')) expiryChannels.whatsapp = true;
        if (smsEnabled && withinLeadDays(expiry, smsDays) && tokens.sms !== `${expiryKey}:${smsDays}` &&
            user.smsAlertsEnabled === true && activeFeature(user, 'sms_alerts')) expiryChannels.sms = true;

        if (Object.values(expiryChannels).some(Boolean)) record('subscription-expiry', undefined, user, expiryChannels);

        const remainingPercent = getRemainingSubscriptionPercent(user, nowMs);
        if (remainingPercent !== null && remainingPercent > 0) {
          const percentageChannels = [
            { channel: 'email' as const, enabled: emailEnabled, thresholds: normalizePercentThresholds(settings.emailPercentRemaining), optedIn: user.emailAlertsEnabled === true, feature: 'email_alerts' },
            { channel: 'whatsapp' as const, enabled: whatsappEnabled, thresholds: normalizePercentThresholds(settings.whatsappPercentRemaining), optedIn: user.whatsappAlertsEnabled === true, feature: 'whatsapp_alerts' },
            { channel: 'sms' as const, enabled: smsEnabled, thresholds: normalizePercentThresholds(settings.smsPercentRemaining), optedIn: user.smsAlertsEnabled === true, feature: 'sms_alerts' }
          ];
          for (const item of percentageChannels) {
            if (!item.enabled) continue;
            for (const threshold of item.thresholds) {
              if (remainingPercent > threshold) continue;
              const tokenKey = `${item.channel}Percent${threshold}`;
              const token = `${expiryKey}:remaining:${threshold}`;
              if (tokens[tokenKey] === token || !item.optedIn || !activeFeature(user, item.feature)) continue;
              record('subscription-expiry-percentage', String(threshold), user, {
                email: item.channel === 'email', whatsapp: item.channel === 'whatsapp', sms: item.channel === 'sms'
              });
            }
          }
        }
      }

      // Existing message quota reminders: count every due milestone, as the scheduler can send each one.
      const quotaThresholds = Array.isArray(settings.quotaPercentTriggers)
        ? settings.quotaPercentTriggers
        : (Array.isArray(settings.percentTriggers) ? settings.percentTriggers : [80, 90, 100]);
      const quotaChannels = [
        { id: 'email_alerts', channel: 'email' as const, scope: 'emailPackages', enabled: emailEnabled, optedIn: user.emailAlertsEnabled === true },
        { id: 'whatsapp_alerts', channel: 'whatsapp' as const, scope: 'whatsappPackages', enabled: whatsappEnabled, optedIn: user.whatsappAlertsEnabled === true },
        { id: 'sms_alerts', channel: 'sms' as const, scope: 'smsPackages', enabled: smsEnabled, optedIn: user.smsAlertsEnabled === true }
      ];
      const quotaTokens = user.quotaUsageReminderTokens || {};
      for (const snapshot of getQuotaUsageSnapshots(user, now)) {
        const channel = quotaChannels.find(item => item.id === snapshot.featureId);
        if (!channel || scopes[channel.scope] === false || !featureSelected(channel.id) ||
            !channel.enabled || !channel.optedIn || !activeFeature(user, channel.id)) continue;
        const fallbackRepeatOffset = settings.repeatMode === 'percent' ? Number(settings.repeatIntervalPercent) || 0 : 0;
        const milestones = getQuotaMilestoneStages(snapshot, quotaThresholds, settings.milestoneRepeatOffsets || {}, fallbackRepeatOffset);
        for (const milestone of milestones) {
          const dayRepeat = settings.repeatMode === 'days' && milestone.repeatOffset === 0;
          const tokenKey = `${snapshot.featureId}:${snapshot.period}:${snapshot.periodKey}:${milestone.threshold}${dayRepeat ? ':days' : `:stage:${milestone.stage}`}`;
          if (!repeatIsDue(quotaTokens[tokenKey], milestone.repeatOffset)) continue;
          record('message-quota', snapshot.period, user, {
            email: channel.channel === 'email', whatsapp: channel.channel === 'whatsapp', sms: channel.channel === 'sms'
          });
        }
      }

      // Campaign credit reminders use the campaign entitlement and the same channel opt-in rules as dispatch.
      if (scopes.adCampaignsPlcSic !== false && scopes.campaigns !== false && featureSelected('campaign_credits') &&
          activeFeature(user, 'campaign_credits')) {
        for (const credit of getCampaignCreditUsageSnapshots(user)) {
          const creditSnapshot = {
            featureId: 'campaign_credits', period: 'monthly' as const,
            used: credit.used, limit: credit.total, remaining: credit.remaining,
            consumedPercent: credit.consumedPercent, periodKey: now.toISOString().slice(0, 7)
          };
          const repeatOffset = settings.repeatMode === 'percent' ? Number(settings.repeatIntervalPercent) || 0 : 0;
          const milestones = getQuotaMilestoneStages(creditSnapshot, quotaThresholds, settings.milestoneRepeatOffsets || {}, repeatOffset);
          const campaignChannels = [
            { channel: 'email' as const, enabled: emailEnabled, optedIn: user.emailAlertsEnabled === true, hasRecipient: Boolean(String(user.email || '').trim()) },
            { channel: 'whatsapp' as const, enabled: whatsappEnabled, optedIn: user.whatsappAlertsEnabled === true, hasRecipient: Boolean(String(user.whatsappNumber || user.phone || '').trim()) },
            { channel: 'sms' as const, enabled: smsEnabled, optedIn: user.smsAlertsEnabled === true, hasRecipient: Boolean(String(user.phone || user.whatsappNumber || '').trim()) }
          ];
          for (const item of campaignChannels) {
            if (!item.enabled || !item.optedIn || !item.hasRecipient) continue;
            for (const milestone of milestones) {
              const dayRepeat = settings.repeatMode === 'days' && milestone.repeatOffset === 0;
              const tokenKey = `campaign_credits:${credit.placement}:${credit.durationHours}h:${creditSnapshot.periodKey}:${milestone.threshold}${dayRepeat ? ':days' : `:stage:${milestone.stage}`}:${item.channel}`;
              if (!repeatIsDue(quotaTokens[tokenKey], milestone.repeatOffset)) continue;
              record('campaign-credit', `${credit.placement}:${credit.durationHours}h`, user, {
                email: item.channel === 'email', whatsapp: item.channel === 'whatsapp', sms: item.channel === 'sms'
              });
            }
          }
        }
      }
    }

    return res.json({
      success: true,
      previewOnly: true,
      scannedAccounts: (users || []).length,
      eligibleReminderGroups: breakdown.reduce((sum, item) => sum + item.eligibleAccounts, 0),
      channelCounts: counts,
      breakdown,
      message: 'Dry-run only. No notification was sent, no wallet or package data was changed, and no quota was reserved.'
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not simulate reminder eligibility.' });
  }
});

// 5. Manual Reminder Dispatch (Early Access Immediate Reminder or Full Scheduled Tick)
pricingRouter.post('/reminders/dispatch', requireAdminPermission('finance.manage'), async (req, res) => {
  try {
    const scope = String(req.body?.scope || 'early-access');
    if (scope === 'early-access') {
      const customSubject = typeof req.body?.customSubject === 'string' ? req.body.customSubject.trim().slice(0, 140) : undefined;
      const customMessage = typeof req.body?.customMessage === 'string' ? req.body.customMessage.trim().slice(0, 400) : undefined;
      const rawChannels = req.body?.channels && typeof req.body.channels === 'object' ? req.body.channels : undefined;
      const channels = rawChannels
        ? {
            inApp: rawChannels.inApp !== undefined ? Boolean(rawChannels.inApp) : undefined,
            email: rawChannels.email !== undefined ? Boolean(rawChannels.email) : undefined,
            whatsapp: rawChannels.whatsapp !== undefined ? Boolean(rawChannels.whatsapp) : undefined,
            sms: rawChannels.sms !== undefined ? Boolean(rawChannels.sms) : undefined
          }
        : undefined;

      const summary = await dispatchEarlyAccessReminderNow({
        customSubject,
        customMessage,
        channels,
        manualTrigger: true
      });

      await AuditRepository.addAfterPrimaryOperation({
        user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
        role: (req as any).user?.role || 'Admin',
        action: 'Early Access Reminder Dispatched',
        target: `${summary.eligibleMembers} Early Access members · ${summary.jobsCount} jobs`,
        status: 'Success'
      }, 'POST /api/pricing/reminders/dispatch');

      return res.json({
        success: true,
        scope,
        summary,
        message: summary.jobsCount === 0
          ? 'No active Early Access jobs are currently locked. Reminder skipped.'
          : `Dispatched to ${summary.eligibleMembers} Early Access member(s) for ${summary.jobsCount} job(s) (In-App: ${summary.inAppSent}, Email: ${summary.emailSent}, WhatsApp: ${summary.whatsappSent}, SMS: ${summary.smsSent}).`
      });
    }

    if (scope === 'all-scheduled') {
      const result = await runSubscriptionReminderTick(new Date());
      return res.json({
        success: true,
        scope,
        summary: result,
        message: result.skipped
          ? 'Reminder scheduler is already running.'
          : `Processed ${result.scanned} account(s); dispatched ${result.notified} scheduled notification(s)/alert(s).`
      });
    }

    return res.status(400).json({ success: false, message: 'Unsupported reminder dispatch scope.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error dispatching reminders' });
  }
});
