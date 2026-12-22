import { Router } from 'express';
import crypto from 'crypto';
import { CommunicationProviderRepository, AuditRepository, SubscriptionUsageRepository, SystemSettingsRepository } from '../db/repositories';
import { requireAdminPermission } from '../auth/authManager';
import { sendProviderTestMessage } from '../services/communicationDeliveryService';
import { JOB_MARKAZ_NAME } from '../services/brandIdentity';
import { getSmsOperationsPolicy, getSmsOperationsReport, listSmsOptOuts, saveSmsOperationsPolicy, setSmsOptOut } from '../services/smsOperationsPolicy';

export const communicationProviderRouter = Router();
const providerTestLastSentAt = new Map<string, number>();



const PHONE_OTP_POLICY_KEY = 'phone_otp_policy';
const DEFAULT_PHONE_OTP_POLICY = { mode: 'optional' as 'required' | 'optional' | 'disabled' };

communicationProviderRouter.get('/phone-otp-policy', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const policy = await SystemSettingsRepository.getSetting<any>(PHONE_OTP_POLICY_KEY, DEFAULT_PHONE_OTP_POLICY);
    const mode = ['required', 'optional', 'disabled'].includes(policy?.mode) ? policy.mode : 'optional';
    return res.json({ success: true, policy: { mode } });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not load phone verification policy.' });
  }
});

communicationProviderRouter.put('/phone-otp-policy', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const mode = String(req.body?.mode || '');
    if (!['required', 'optional', 'disabled'].includes(mode)) {
      return res.status(400).json({ success: false, message: 'mode must be required, optional, or disabled.' });
    }
    await SystemSettingsRepository.saveSetting(PHONE_OTP_POLICY_KEY, { mode, updatedAt: new Date().toISOString(), updatedBy: String(req.user?.userId || req.user?.email || 'admin') });
    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: 'Phone OTP Policy Updated',
      target: 'Registration Phone Verification',
      status: 'Success',
      metadata: { mode }
    }, 'PUT /api/settings/communication/providers/phone-otp-policy');
    return res.json({ success: true, policy: { mode } });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not save phone verification policy.' });
  }
});

/** Admin-managed SMS safety controls: hard pause, UTC daily cap and per-minute throttle. */
communicationProviderRouter.get('/sms-policy', requireAdminPermission('settings.manage'), async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, policy: await getSmsOperationsPolicy() });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not load SMS policy.' });
  }
});

communicationProviderRouter.put('/sms-policy', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const actor = String(req.user?.userId || req.user?.id || req.user?.email || 'admin');
    const policy = await saveSmsOperationsPolicy(req.body, actor);
    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: 'SMS Operations Policy Updated',
      target: 'SMS Gateway',
      status: 'Success',
      metadata: { enabled: policy.enabled, dailyLimit: policy.dailyLimit, perMinuteLimit: policy.perMinuteLimit }
    }, 'PUT /api/settings/communication/providers/sms-policy');
    return res.json({ success: true, policy });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error?.message || 'Could not save SMS policy.' });
  }
});

communicationProviderRouter.get('/sms-policy/report', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const days = Number(req.query.days || 14);
    return res.json({ success: true, report: await getSmsOperationsReport(days) });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not load SMS report.' });
  }
});

communicationProviderRouter.get('/sms-policy/opt-outs', requireAdminPermission('settings.manage'), async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, optOuts: await listSmsOptOuts(Number(req.query.limit || 100)) });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not load SMS opt-out records.' });
  }
});

communicationProviderRouter.post('/sms-policy/opt-outs', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    if (typeof req.body?.active !== 'boolean') return res.status(400).json({ success: false, message: 'active must be true (opt out) or false (clear opt out).' });
    const phone = String(req.body?.phone || '');
    const saved = await setSmsOptOut(phone, 'admin-managed', req.body.active);
    if (!saved) return res.status(400).json({ success: false, message: 'Enter a valid international phone number.' });
    const digits = phone.replace(/[^0-9]/g, '');
    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: req.body.active ? 'SMS Number Opted Out' : 'SMS Opt-out Cleared',
      target: '***' + digits.slice(-4),
      status: 'Success'
    }, 'POST /api/settings/communication/providers/sms-policy/opt-outs');
    return res.json({ success: true, active: req.body.active, message: req.body.active ? 'Number blocked from SMS delivery.' : 'Opt-out block cleared; account-level SMS preference still applies.' });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || 'Could not update SMS opt-out record.' });
  }
});

/** Twilio inbound STOP/START webhook. Configure the exact public URL in Twilio Console. */
communicationProviderRouter.post('/inbound/sms', async (req: any, res) => {
  try {
    const authToken = await CommunicationProviderRepository.getDecryptedSecret('twilioAuthToken');
    const publicBase = String(process.env.PUBLIC_API_URL || process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
    const supplied = String(req.headers['x-twilio-signature'] || '');
    if (!authToken || !publicBase || !supplied) {
      return res.status(503).type('text/xml').send('<Response><Message>SMS preference service is temporarily unavailable.</Message></Response>');
    }
    const callbackUrl = new URL(String(req.originalUrl || '/api/settings/communication/providers/inbound/sms'), publicBase).toString();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const canonical = callbackUrl + Object.keys(body).sort().map((key) => key + String(body[key] ?? '')).join('');
    const expected = crypto.createHmac('sha1', authToken).update(canonical, 'utf8').digest('base64');
    const a = Buffer.from(expected);
    const b = Buffer.from(supplied);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).type('text/xml').send('<Response></Response>');
    }
    const from = String(body.From || '');
    const keyword = String(body.Body || '').trim().toUpperCase().split(/\\s+/)[0];
    let reply = 'Reply STOP to opt out of SMS alerts, or START to re-enable messages.';
    if (['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'].includes(keyword)) {
      const saved = await setSmsOptOut(from, 'twilio-inbound-stop', true);
      if (!saved) return res.status(400).type('text/xml').send('<Response><Message>We could not process this phone number.</Message></Response>');
      reply = 'You are unsubscribed and will no longer receive SMS messages from this service. Reply START to opt in again.';
    } else if (['START', 'UNSTOP'].includes(keyword)) {
      const saved = await setSmsOptOut(from, 'twilio-inbound-start', false);
      if (!saved) return res.status(400).type('text/xml').send('<Response><Message>We could not process this phone number.</Message></Response>');
      reply = 'Your SMS opt-out has been cleared. Promotional alerts still require SMS alerts to be enabled in your account.';
    } else if (keyword === 'HELP') {
      reply = 'Job Markaz SMS support: reply STOP to unsubscribe or START to re-enable. Contact support for help.';
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).type('text/xml').send('<Response><Message>' + reply + '</Message></Response>');
  } catch (error: any) {
    console.error('[SMS Inbound Webhook] Could not process preference keyword:', error?.message || error);
    return res.status(503).type('text/xml').send('<Response><Message>SMS preference service is temporarily unavailable.</Message></Response>');
  }
});

// GET /api/settings/communication/providers (Admin only)
communicationProviderRouter.get('/', requireAdminPermission('settings.manage'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const config = await CommunicationProviderRepository.getConfig();
    return res.json({
      success: true,
      config
    });
  } catch (err: any) {
    console.error('[CommunicationProviderRoutes] Error fetching provider configuration:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to fetch communication provider settings.'
    });
  }
});

// GET /api/settings/communication/providers/logs (Admin only)
communicationProviderRouter.get('/logs', requireAdminPermission('settings.manage'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const limit = Number(req.query?.limit || 50);
    const logs = await SubscriptionUsageRepository.getRecentMessageDeliveryLogs(limit);
    return res.json({ success: true, logs });
  } catch (error: any) {
    console.error('[CommunicationProviderRoutes] Failed to fetch delivery logs:', error?.message || error);
    return res.status(500).json({ success: false, message: 'Failed to fetch communication delivery logs.' });
  }
});

// PUT /api/settings/communication/providers (Admin only)
communicationProviderRouter.put('/', requireAdminPermission('settings.manage'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const user = (req as any).user;
    const body = req.body || {};

    // Input Validation: Provider selections
    if (body.emailProvider && !['smtp', 'sendgrid', 'resend'].includes(body.emailProvider)) {
      return res.status(400).json({
        success: false,
        message: 'Validation Error: emailProvider must be one of "smtp", "sendgrid", or "resend".'
      });
    }

    if (body.whatsappProvider && !['meta-cloud', 'twilio', 'qr-gateway', 'android-assisted'].includes(body.whatsappProvider)) {
      return res.status(400).json({
        success: false,
        message: 'Validation Error: whatsappProvider must be one of "meta-cloud", "twilio", "qr-gateway", or "android-assisted".'
      });
    }
    if (body.smsProvider && !['disabled', 'twilio'].includes(body.smsProvider)) {
      return res.status(400).json({
        success: false,
        message: 'Validation Error: smsProvider must be one of "disabled" or "twilio".'
      });
    }
    if (body.smsFromNumber && typeof body.smsFromNumber === 'string' &&
        !/^\+?[1-9][0-9]{7,14}$/.test(body.smsFromNumber.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Validation Error: smsFromNumber must be a valid international sender number.'
      });
    }

    // SMTP Port Validation
    if (body.smtpPort !== undefined && body.smtpPort !== null && body.smtpPort !== '') {
      const portNum = Number(body.smtpPort);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return res.status(400).json({
          success: false,
          message: 'Validation Error: smtpPort must be an integer between 1 and 65535.'
        });
      }
    }

    // Email format validation for sender address if provided and non-empty
    if (body.smtpSenderEmail && typeof body.smtpSenderEmail === 'string' && body.smtpSenderEmail.trim() !== '') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(body.smtpSenderEmail.trim())) {
        return res.status(400).json({
          success: false,
          message: 'Validation Error: Invalid smtpSenderEmail format.'
        });
      }
    }

    const clearSecrets = Array.isArray(body.clearSecrets) ? body.clearSecrets : [];

    const updatedConfig = await CommunicationProviderRepository.saveConfig(body, clearSecrets);

    // Audit log change containing ONLY field names (never secret values or credentials)
    const changedFieldNames = Object.keys(body).filter(k => k !== 'clearSecrets');
    if (clearSecrets.length > 0) {
      changedFieldNames.push(`cleared:${clearSecrets.join(',')}`);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: user?.name || user?.email || 'Administrator',
      role: user?.role || 'System Manager',
      action: 'Communication Provider Settings Updated',
      target: 'System Settings',
      status: 'Success',
      metadata: {
        updatedFields: changedFieldNames
      }
    }, 'PUT /api/settings/communication/providers');

    return res.json({
      success: true,
      config: updatedConfig,
      message: 'Communication provider settings saved successfully.',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    if (err?.message?.includes('Validation Error') || err?.message?.includes('Unknown configuration field')) {
      return res.status(400).json({
        success: false,
        message: err.message
      });
    }
    if (err?.message?.includes('Encryption Key Missing') || err?.message?.includes('Invalid Encryption Key')) {
      return res.status(500).json({
        success: false,
        message: `Security Configuration Error: ${err.message}`
      });
    }
    console.error('[CommunicationProviderRoutes] Error updating provider configuration:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to update communication provider settings.'
    });
  }
});


/** POST /api/settings/communication/providers/test — one rate-limited admin test send. */
communicationProviderRouter.post('/test', requireAdminPermission('settings.manage'), async (req: any, res) => {
  const channel = String(req.body?.channel || '');
  const recipient = String(req.body?.recipient || '').trim();
  const adminKey = String(req.user?.userId || req.user?.id || req.user?.email || 'admin');
  if (!['email', 'whatsapp', 'sms'].includes(channel)) {
    return res.status(400).json({ success: false, message: 'Channel must be email, whatsapp or sms.' });
  }
  if (channel === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.length > 254) {
      return res.status(400).json({ success: false, message: 'Enter a valid test email address.' });
    }
  } else {
    const digits = recipient.replace(/[^0-9]/g, '');
    if (digits.length < 8 || digits.length > 15) {
      return res.status(400).json({ success: false, message: 'Enter a valid international phone number for the test recipient.' });
    }
  }
  const lastSentAt = providerTestLastSentAt.get(adminKey) || 0;
  if (Date.now() - lastSentAt < 30000) {
    return res.status(429).json({ success: false, message: 'Please wait 30 seconds before sending another provider test.' });
  }
  providerTestLastSentAt.set(adminKey, Date.now());
  const subject = 'Job Markaz — Provider Test';
  const message = 'This is a test message from Job Markaz. Your selected communication provider accepted this test.';
  try {
    const delivery = await sendProviderTestMessage(channel as 'email' | 'whatsapp' | 'sms', recipient, subject, message);
    const maskedRecipient = channel === 'email'
      ? recipient.replace(/^(.{1,2})[^@]*(@.*)$/, '$1***$2')
      : '***' + recipient.replace(/[^0-9]/g, '').slice(-4);
    const audit = await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: 'Communication Provider Test',
      target: channel,
      status: delivery.ok ? 'Success' : 'Warning',
      metadata: { channel, recipient: maskedRecipient, acceptedByProvider: delivery.ok, queued: delivery.queued === true, provider: delivery.provider || 'unknown' }
    }, 'POST /api/settings/communication/providers/test');
    if (!delivery.ok) return res.status(502).json({ success: false, message: delivery.error || 'The provider did not accept the test. Check its enabled state, sender details and saved credentials.' });
    const successMessage = delivery.queued
      ? 'Test SMS queued on Android SIM Gateway. It will show SENT only after the handset confirms SMS submission; carrier delivery is tracked separately.'
      : `Test message accepted by ${delivery.provider || 'the selected provider'}.`;
    return res.json({ success: true, queued: delivery.queued === true, provider: delivery.provider || 'unknown', message: successMessage, ...(audit.persisted ? {} : { auditPersisted: false, auditWarning: audit.auditWarning }) });
  } catch (error: any) {
    return res.status(502).json({ success: false, message: error?.message || 'Provider test failed.' });
  }
});