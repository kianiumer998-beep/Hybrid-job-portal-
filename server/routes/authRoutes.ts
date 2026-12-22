import { Router } from 'express';
import crypto from 'crypto';
import { getMongoDb } from '../db/mongodb';
import { SystemSettingsRepository } from '../db/repositories/SystemSettingsRepository';
import { normalizeSmsE164 } from '../services/smsOperationsPolicy';
import { Database } from '../db/database';
import { UserRepository, AuditRepository, NotificationRepository, FeatureFlagsRepository } from '../db/repositories';
import { 
  hashPassword, 
  verifyPassword, 
  createToken, 
  requireAuth,
  requireAdminPermission,
  getPermissionsForRole
} from '../auth/authManager';
import { deliverChannelMessageWithDetails } from '../services/communicationDeliveryService';
import { getTransactionalMessageConfig, sendConfiguredTransactionalEvent } from '../services/transactionalMessageService';
import { createRegistrationFingerprint, generatePhoneOtp, hashPhoneOtp, hashPhoneVerificationToken, safeEqualHex } from '../services/phoneOtpSecurity';
import { triggerUnifiedEvent } from '../services/unifiedNotificationScheduler';

export const authRouter = Router();

const ADMIN_ROLES = [
  'Super Admin',
  'Admin',
  'Job Moderator',
  'Scraper Manager',
  'Payment Manager',
  'Finance Manager',
  'SEO Manager',
  'Advertisement Manager'
];

// In-memory brute-force protection / rate limiter for admin and auth endpoints
const loginAttempts = new Map<string, { count: number; firstAttempt: number; lockedUntil?: number }>();
const MAX_ATTEMPTS = 10; // Max failed attempts before temporary lockout
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes window
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout

function checkRateLimit(ip: string): { blocked: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { blocked: false };

  if (entry.lockedUntil && now < entry.lockedUntil) {
    return { blocked: true, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
  }

  if (now - entry.firstAttempt > WINDOW_MS) {
    loginAttempts.delete(ip);
    return { blocked: false };
  }

  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
    return { blocked: true, retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000) };
  }

  return { blocked: false };
}

function recordFailedAttempt(ip: string) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || (now - entry.firstAttempt > WINDOW_MS)) {
    loginAttempts.set(ip, { count: 1, firstAttempt: now });
  } else {
    entry.count += 1;
    if (entry.count >= MAX_ATTEMPTS) {
      entry.lockedUntil = now + LOCKOUT_MS;
    }
  }
}

function clearAttempts(ip: string) {
  loginAttempts.delete(ip);
}

function getRequestIp(req: any): string | undefined {
  const candidate = typeof req?.ip === 'string'
    ? req.ip
    : typeof req?.socket?.remoteAddress === 'string'
      ? req.socket.remoteAddress
      : '';
  const normalized = candidate.trim().replace(/^::ffff:/i, '');
  return normalized && normalized !== 'unknown-client' ? normalized : undefined;
}

async function recordFailedLoginAudit(
  req: any,
  action: string,
  attemptedEmail: string,
  reason: string
): Promise<void> {
  const ip = getRequestIp(req);
  await AuditRepository.addAfterPrimaryOperation({
    user: 'Unverified Login',
    role: 'Anonymous',
    action,
    target: attemptedEmail || 'Unknown account',
    status: 'Error',
    ...(ip ? { ip, ipAddress: ip } : {}),
    details: { reason, source: 'Authentication Security Monitor' }
  }, 'POST /api/auth/login security event');
}

// Dedicated in-memory rate limiter exclusively for POST /api/auth/register
const registerAttempts = new Map<string, { count: number; firstAttempt: number; lockedUntil?: number }>();
const REGISTER_MAX_ATTEMPTS = 5; // Max registration attempts per window
const REGISTER_WINDOW_MS = 15 * 60 * 1000; // 15 minutes window

function checkAndRecordRegisterRateLimit(ip: string): { blocked: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = registerAttempts.get(ip);

  if (entry) {
    if (entry.lockedUntil && now < entry.lockedUntil) {
      return { blocked: true, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
    }

    if (now - entry.firstAttempt > REGISTER_WINDOW_MS) {
      registerAttempts.set(ip, { count: 1, firstAttempt: now });
      return { blocked: false };
    }

    if (entry.count >= REGISTER_MAX_ATTEMPTS) {
      const remainingMs = Math.max(1000, REGISTER_WINDOW_MS - (now - entry.firstAttempt));
      entry.lockedUntil = now + remainingMs;
      return { blocked: true, retryAfterSeconds: Math.ceil(remainingMs / 1000) };
    }

    entry.count += 1;
    if (entry.count >= REGISTER_MAX_ATTEMPTS) {
      entry.lockedUntil = entry.firstAttempt + REGISTER_WINDOW_MS;
    }
    return { blocked: false };
  }

  registerAttempts.set(ip, { count: 1, firstAttempt: now });
  return { blocked: false };
}


const OTP_POLICY_KEY = 'phone_otp_policy';
const DEFAULT_PHONE_OTP_POLICY = { mode: 'optional' as 'required' | 'optional' | 'disabled' };
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS = 5;
const otpIpWindows = new Map<string, { count: number; resetAt: number }>();
const otpPhoneWindows = new Map<string, { count: number; resetAt: number }>();

function otpSecret(): string {
  return String(process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY || '').trim();
}
const SMS_CONSENT_POLICY_KEY = 'sms_consent_registration_policy';
const DEFAULT_SMS_CONSENT_POLICY = {
  registrationEnabled: true,
  requireChoice: false,
  consentText: 'I agree to receive optional promotional SMS updates about jobs, ads and offers. I can opt out anytime by replying STOP.',
  version: '1'
};
const COMMUNICATION_REGISTRATION_CONSENT_POLICY_KEY = 'communication_consent_registration_policy';
const DEFAULT_COMMUNICATION_REGISTRATION_CONSENT_POLICY = {
  email: { registrationEnabled: true, requireChoice: false, consentText: 'I agree to receive optional email updates about jobs, account activity and offers.', version: '1' },
  whatsapp: { registrationEnabled: true, requireChoice: false, consentText: 'I agree to receive optional WhatsApp updates about jobs, account activity and offers.', version: '1' }
};
async function getCommunicationRegistrationConsentPolicy() {
  const saved = await SystemSettingsRepository.getSetting<any>(
    COMMUNICATION_REGISTRATION_CONSENT_POLICY_KEY,
    DEFAULT_COMMUNICATION_REGISTRATION_CONSENT_POLICY
  );
  const cleanChannel = (key: 'email' | 'whatsapp') => {
    const raw = saved?.[key] || DEFAULT_COMMUNICATION_REGISTRATION_CONSENT_POLICY[key];
    return {
      registrationEnabled: raw?.registrationEnabled === true,
      requireChoice: raw?.requireChoice === true,
      consentText: typeof raw?.consentText === 'string' && raw.consentText.trim()
        ? raw.consentText.trim().slice(0, 500)
        : DEFAULT_COMMUNICATION_REGISTRATION_CONSENT_POLICY[key].consentText,
      version: typeof raw?.version === 'string' && raw.version.trim() ? raw.version.trim().slice(0, 40) : '1'
    };
  };
  return { email: cleanChannel('email'), whatsapp: cleanChannel('whatsapp') };
}

authRouter.get('/communication-consent-policy', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [sms, otherChannels] = await Promise.all([
      getSmsConsentRegistrationPolicy(),
      getCommunicationRegistrationConsentPolicy()
    ]);
    return res.json({ success: true, policy: { sms, ...otherChannels } });
  } catch {
    return res.status(503).json({ success: false, message: 'Communication permission settings are temporarily unavailable.' });
  }
});

authRouter.put('/communication-consent-policy', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const input = req.body?.policy || {};
    for (const channel of ['email', 'whatsapp'] as const) {
      const value = input[channel];
      if (!value || typeof value.registrationEnabled !== 'boolean' || typeof value.requireChoice !== 'boolean' ||
          typeof value.consentText !== 'string' || !value.consentText.trim() || value.consentText.length > 500) {
        return res.status(400).json({ success: false, message: 'Provide valid Email and WhatsApp registration consent settings.' });
      }
    }
    const current = await getCommunicationRegistrationConsentPolicy();
    const next: any = {};
    for (const channel of ['email', 'whatsapp'] as const) {
      next[channel] = {
        registrationEnabled: input[channel].registrationEnabled,
        requireChoice: input[channel].requireChoice,
        consentText: input[channel].consentText.trim(),
        version: String(Number(current[channel].version) + 1 || Date.now()).slice(0, 40),
        updatedAt: new Date().toISOString(),
        updatedBy: String(req.user?.email || req.user?.name || 'Administrator').slice(0, 160)
      };
    }
    await SystemSettingsRepository.saveSetting(COMMUNICATION_REGISTRATION_CONSENT_POLICY_KEY, next);
    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: 'Email and WhatsApp Registration Consent Policy Updated',
      target: 'Communication Consent Settings',
      status: 'Success',
      metadata: { email: next.email, whatsapp: next.whatsapp }
    }, 'PUT /api/auth/communication-consent-policy');
    return res.json({ success: true, policy: next });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not save communication consent settings.' });
  }
});

async function getSmsConsentRegistrationPolicy() {
  const saved = await SystemSettingsRepository.getSetting<any>(SMS_CONSENT_POLICY_KEY, DEFAULT_SMS_CONSENT_POLICY);
  return {
    registrationEnabled: saved?.registrationEnabled === true,
    requireChoice: saved?.requireChoice === true,
    consentText: typeof saved?.consentText === 'string' && saved.consentText.trim()
      ? saved.consentText.trim().slice(0, 500) : DEFAULT_SMS_CONSENT_POLICY.consentText,
    version: typeof saved?.version === 'string' && saved.version.trim()
      ? saved.version.trim().slice(0, 40) : DEFAULT_SMS_CONSENT_POLICY.version
  };
}

authRouter.get('/sms-consent-policy', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, policy: await getSmsConsentRegistrationPolicy() });
  } catch {
    return res.status(503).json({ success: false, message: 'SMS permission settings are temporarily unavailable.' });
  }
});

authRouter.put('/sms-consent-policy', requireAdminPermission('settings.manage'), async (req: any, res) => {
  try {
    const input = req.body?.policy || {};
    if (typeof input.registrationEnabled !== 'boolean' || typeof input.requireChoice !== 'boolean' ||
        typeof input.consentText !== 'string' || !input.consentText.trim() || input.consentText.length > 500) {
      return res.status(400).json({ success: false, message: 'Provide valid registration visibility, choice requirement and consent text.' });
    }
    const current = await getSmsConsentRegistrationPolicy();
    const policy = {
      registrationEnabled: input.registrationEnabled,
      requireChoice: input.requireChoice,
      consentText: input.consentText.trim(),
      version: String(Number(current.version) + 1 || Date.now()).slice(0, 40),
      updatedAt: new Date().toISOString(),
      updatedBy: String(req.user?.email || req.user?.name || 'Administrator').slice(0, 160)
    };
    await SystemSettingsRepository.saveSetting(SMS_CONSENT_POLICY_KEY, policy);
    await AuditRepository.addAfterPrimaryOperation({
      user: req.user?.name || req.user?.email || 'Administrator',
      role: req.user?.role || 'Administrator',
      action: 'SMS Registration Consent Policy Updated',
      target: 'SMS Consent Settings',
      status: 'Success',
      metadata: { registrationEnabled: policy.registrationEnabled, requireChoice: policy.requireChoice, version: policy.version }
    }, 'PUT /api/auth/sms-consent-policy');
    return res.json({ success: true, policy });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Could not save SMS permission settings.' });
  }
});

async function getPhoneOtpMode(): Promise<'required' | 'optional' | 'disabled'> {
  const saved = await SystemSettingsRepository.getSetting<any>(OTP_POLICY_KEY, DEFAULT_PHONE_OTP_POLICY);
  return ['required', 'optional', 'disabled'].includes(saved?.mode) ? saved.mode : 'optional';
}

authRouter.get('/phone-otp/mode', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, mode: await getPhoneOtpMode() });
  } catch {
    return res.status(503).json({ success: false, mode: 'optional', message: 'Verification settings are temporarily unavailable.' });
  }
});

authRouter.post('/phone-otp/send', async (req: any, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const secret = otpSecret();
    if (secret.length < 32) return res.status(503).json({ success: false, message: 'Phone verification security is not configured. Please contact support.' });
    const mode = await getPhoneOtpMode();
    if (mode === 'disabled') return res.status(403).json({ success: false, message: 'Phone verification is currently disabled.' });
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 100);
    const now = Date.now();
    const window = otpIpWindows.get(ip);
    if (window && now < window.resetAt && window.count >= 5) return res.status(429).json({ success: false, message: 'Too many verification requests. Please try again later.' });
    if (!window || now >= window.resetAt) otpIpWindows.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    else window.count += 1;

    const phone = normalizeSmsE164(req.body?.phone);
    if (!phone || !/^\+[1-9][0-9]{7,14}$/.test(phone)) return res.status(400).json({ success: false, message: 'Enter a valid international phone number, e.g. +923001234567.' });
    const fingerprint = createRegistrationFingerprint(req.body?.registration || { phone }, otpSecret());
    const db = await getMongoDb();
    const collection = db.collection<any>('phone_otp_challenges');
    await Promise.all([
      collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      collection.createIndex({ phone: 1, registrationFingerprint: 1, status: 1, createdAt: -1 })
    ]).catch(() => {});
    const previous = await collection.find({ phone, registrationFingerprint: fingerprint, status: 'pending' }).sort({ createdAt: -1 }).limit(1).next();
    if (previous?.resendAfter && new Date(previous.resendAfter).getTime() > now) {
      return res.status(429).json({ success: false, message: 'Please wait before requesting another code.', retryAfterSeconds: Math.ceil((new Date(previous.resendAfter).getTime() - now) / 1000) });
    }
    if (previous?.sendCount >= OTP_MAX_SENDS) return res.status(429).json({ success: false, message: 'Maximum resend limit reached. Start again later.' });

    if (previous) await collection.updateOne({ _id: previous._id, status: 'pending' }, { $set: { status: 'replaced', replacedAt: new Date(now) } });
    const code = generatePhoneOtp();
    const challengeId = crypto.randomBytes(24).toString('hex');
    const otpHash = hashPhoneOtp(challengeId, code, secret);
    const doc = {
      _id: challengeId, phone, registrationFingerprint: fingerprint, otpHash,
      status: 'pending', attempts: 0, sendCount: Number(previous?.sendCount || 0) + 1,
      createdAt: new Date(now), expiresAt: new Date(now + OTP_TTL_MS),
      resendAfter: new Date(now + OTP_RESEND_MS)
    };
    await collection.replaceOne({ _id: challengeId }, doc, { upsert: true });
    const delivery = await deliverChannelMessageWithDetails(
      { phone, smsAlertsEnabled: true }, 'sms', 'Phone verification code',
      'Your verification code is ' + code + '. It expires in 5 minutes. Do not share this code.',
      'phone-otp:' + challengeId,
      { sensitiveMessage: true }
    );
    if (!delivery.ok) {
      await collection.deleteOne({ _id: challengeId });
      return res.status(503).json({ success: false, message: delivery.error || 'SMS could not be sent. Check SMS gateway settings and limits.' });
    }
    return res.json({ success: true, challengeId, retryAfterSeconds: 60, expiresInSeconds: 300 });
  } catch (error: any) {
    console.error('[Phone OTP] Send failed:', error?.message || 'unknown error');
    return res.status(503).json({ success: false, message: 'Could not send verification code. Please try again later.' });
  }
});

authRouter.post('/phone-otp/verify', async (req: any, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (await getPhoneOtpMode() === 'disabled') return res.status(403).json({ success: false, message: 'Phone verification is currently disabled.' });
    const challengeId = String(req.body?.challengeId || '').trim();
    const code = String(req.body?.code || '').trim();
    const phone = normalizeSmsE164(req.body?.phone);
    if (!/^[a-f0-9]{48}$/.test(challengeId) || !/^\d{6}$/.test(code) || !phone) return res.status(400).json({ success: false, message: 'Verification details are invalid.' });
    const db = await getMongoDb();
    const collection = db.collection<any>('phone_otp_challenges');
    const challenge = await collection.findOne({ _id: challengeId, phone, status: 'pending', expiresAt: { $gt: new Date() } });
    if (!challenge) return res.status(400).json({ success: false, message: 'Code expired or invalid. Request a new code.' });
    if (Number(challenge.attempts || 0) >= OTP_MAX_ATTEMPTS) {
      await collection.updateOne({ _id: challengeId, status: 'pending' }, { $set: { status: 'locked' } });
      return res.status(429).json({ success: false, message: 'Too many incorrect attempts. Request a new code.' });
    }
    const actualHash = hashPhoneOtp(challengeId, code, otpSecret());
    if (!safeEqualHex(challenge.otpHash, actualHash)) {
      const attempts = Number(challenge.attempts || 0) + 1;
      await collection.updateOne({ _id: challengeId, status: 'pending', attempts: Number(challenge.attempts || 0) }, { $set: { attempts, ...(attempts >= OTP_MAX_ATTEMPTS ? { status: 'locked' } : {}) } });
      return res.status(400).json({ success: false, message: attempts >= OTP_MAX_ATTEMPTS ? 'Too many incorrect attempts. Request a new code.' : 'Incorrect verification code.' });
    }
    const registration = req.body?.registration || { phone };
    const fingerprint = createRegistrationFingerprint(registration, otpSecret());
    if (fingerprint !== challenge.registrationFingerprint) return res.status(400).json({ success: false, message: 'Verification request does not match the registration details.' });
    const grant = crypto.randomBytes(32).toString('hex');
    const grantHash = hashPhoneVerificationToken(grant);
    const claimed = await collection.updateOne(
      { _id: challengeId, phone, status: 'pending', otpHash: challenge.otpHash, expiresAt: { $gt: new Date() } },
      { $set: { status: 'verified', grantHash, verifiedAt: new Date(), grantExpiresAt: new Date(Date.now() + 10 * 60 * 1000), expiresAt: new Date(Date.now() + 10 * 60 * 1000) }, $unset: { otpHash: '' } }
    );
    if (!claimed.modifiedCount) return res.status(409).json({ success: false, message: 'Code has already been used or expired. Request a new code.' });
    return res.json({ success: true, verificationToken: grant, message: 'Phone number verified.' });
  } catch (error: any) {
    console.error('[Phone OTP] Verify failed:', error?.message || 'unknown error');
    return res.status(503).json({ success: false, message: 'Could not verify phone number. Please try again.' });
  }
});

// 1. User Registration (Public - Admin roles strictly blocked)
authRouter.post('/register', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkAndRecordRegisterRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many registration attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`,
        retryAfterSeconds: rateCheck.retryAfterSeconds || 60
      });
    }

    const { name, email, password, role, phone, companyName } = req.body || {};
    const smsConsentPolicy = await getSmsConsentRegistrationPolicy();
    const smsConsentChoiceProvided = typeof req.body?.smsAlertsEnabled === 'boolean';
    if (smsConsentPolicy.registrationEnabled && smsConsentPolicy.requireChoice && !smsConsentChoiceProvided) {
      return res.status(400).json({ success: false, message: 'Please choose whether you want to receive optional SMS updates.' });
    }
    const smsMarketingConsent = smsConsentPolicy.registrationEnabled && req.body?.smsAlertsEnabled === true;
    const communicationConsentPolicy = await getCommunicationRegistrationConsentPolicy();
    const emailConsentChoiceProvided = typeof req.body?.emailAlertsEnabled === 'boolean';
    const whatsappConsentChoiceProvided = typeof req.body?.whatsappAlertsEnabled === 'boolean';
    if (communicationConsentPolicy.email.registrationEnabled && communicationConsentPolicy.email.requireChoice && !emailConsentChoiceProvided) {
      return res.status(400).json({ success: false, message: 'Please choose whether you want to receive optional Email updates.' });
    }
    if (communicationConsentPolicy.whatsapp.registrationEnabled && communicationConsentPolicy.whatsapp.requireChoice && !whatsappConsentChoiceProvided) {
      return res.status(400).json({ success: false, message: 'Please choose whether you want to receive optional WhatsApp updates.' });
    }
    const emailMarketingConsent = communicationConsentPolicy.email.registrationEnabled && req.body?.emailAlertsEnabled === true;
    const whatsappMarketingConsent = communicationConsentPolicy.whatsapp.registrationEnabled && req.body?.whatsappAlertsEnabled === true;
    const otpMode = await getPhoneOtpMode();
    const normalizedPhone = normalizeSmsE164(phone);
    if (otpMode === 'required' && !normalizedPhone) {
      return res.status(400).json({ success: false, message: 'A valid phone number and OTP verification are required before registration.' });
    }
    if (otpMode === 'required' || (otpMode === 'optional' && req.body?.verificationToken)) {
      const verificationToken = String(req.body?.verificationToken || '');
      if (!/^[a-f0-9]{64}$/.test(verificationToken) || !normalizedPhone) {
        return res.status(400).json({ success: false, message: 'Please verify your phone number before completing registration.' });
      }
      const grantHash = hashPhoneVerificationToken(verificationToken);
      const fingerprint = createRegistrationFingerprint({ name, email, password, phone, role, companyName }, otpSecret());
      const db = await getMongoDb();
      const consumed = await db.collection<any>('phone_otp_challenges').updateOne(
        { phone: normalizedPhone, registrationFingerprint: fingerprint, grantHash, status: 'verified', grantExpiresAt: { $gt: new Date() } },
        { $set: { status: 'consumed', consumedAt: new Date() }, $unset: { grantHash: '' } }
      );
      if (!consumed.modifiedCount) return res.status(400).json({ success: false, message: 'Phone verification is missing, expired, or does not match these registration details.' });
    }


    const cleanName = (name || '').toString().trim();
    const cleanEmail = (email || '').toString().toLowerCase().trim();
    const rawPassword = (password || '').toString();

    if (!cleanName || !cleanEmail || !rawPassword) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }

    if (rawPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
    }

    const existing = await UserRepository.getByEmailAsync(cleanEmail);
    if (existing) {
      return res.status(409).json({ success: false, message: 'An account with this email address already exists.' });
    }

    const { hash, salt } = hashPassword(rawPassword);

    const requestedRole = (role || '').toString().trim();
    const safeRegistrationRole = ADMIN_ROLES.includes(requestedRole) ? 'Job Seeker' : (requestedRole || 'Job Seeker');

    const newUser = await UserRepository.createAsync({
      name: cleanName,
      email: cleanEmail,
      passwordHash: hash,
      salt,
      role: safeRegistrationRole,
      phone: (phone || '').toString().trim(),
      phoneVerified: otpMode !== 'disabled' && Boolean(req.body?.verificationToken),
      ...(otpMode !== 'disabled' && req.body?.verificationToken ? { phoneVerifiedAt: new Date().toISOString() } : {}),
      emailAlertsEnabled: emailMarketingConsent,
      whatsappAlertsEnabled: whatsappMarketingConsent,
      smsAlertsEnabled: smsMarketingConsent,
      ...(emailMarketingConsent ? {
        emailAlertsConsentAt: new Date().toISOString(),
        emailAlertsConsentSource: 'registration',
        emailAlertsConsentVersion: communicationConsentPolicy.email.version,
        emailAlertsConsentText: communicationConsentPolicy.email.consentText
      } : {}),
      ...(whatsappMarketingConsent ? {
        whatsappAlertsConsentAt: new Date().toISOString(),
        whatsappAlertsConsentSource: 'registration',
        whatsappAlertsConsentVersion: communicationConsentPolicy.whatsapp.version,
        whatsappAlertsConsentText: communicationConsentPolicy.whatsapp.consentText
      } : {}),
      ...(smsMarketingConsent ? {
        smsAlertsConsentAt: new Date().toISOString(),
        smsAlertsConsentSource: 'registration',
        smsAlertsConsentVersion: smsConsentPolicy.version,
        smsAlertsConsentText: smsConsentPolicy.consentText
      } : {}),
      companyName: (companyName || '').toString().trim(),
      plan: 'Free',
      walletBalance: 0,
      membershipStatus: 'Active',
      autoRenew: false
    });

    try { await triggerUnifiedEvent('account.registered', { userId: String(newUser.id), eventId: String(newUser.id) }); }
    catch (eventError: any) { console.warn('[Unified Notification Scheduler] Account registration event failed:', eventError?.message || eventError); }

    if (smsConsentPolicy.registrationEnabled && smsConsentChoiceProvided) {
      try {
        const db = await getMongoDb();
        await db.collection('sms_consent_audit').insertOne({
          userId: String(newUser.id),
          phone: normalizeSmsE164(newUser.phone) || '',
          enabled: smsMarketingConsent,
          source: 'registration',
          wording: smsConsentPolicy.consentText,
          policyVersion: smsConsentPolicy.version,
          changedAt: new Date().toISOString()
        });
      } catch (consentAuditError: any) {
        console.warn('[SMS Consent Audit] Registration audit write failed:', consentAuditError?.message || consentAuditError);
      }
    }

    if ((communicationConsentPolicy.email.registrationEnabled && emailConsentChoiceProvided) ||
        (communicationConsentPolicy.whatsapp.registrationEnabled && whatsappConsentChoiceProvided)) {
      try {
        const db = await getMongoDb();
        await db.collection('communication_consent_audit').insertMany([
          ...(communicationConsentPolicy.email.registrationEnabled && emailConsentChoiceProvided ? [{
            userId: String(newUser.id), channel: 'email', enabled: emailMarketingConsent, source: 'registration',
            wording: communicationConsentPolicy.email.consentText, policyVersion: communicationConsentPolicy.email.version,
            changedAt: new Date().toISOString()
          }] : []),
          ...(communicationConsentPolicy.whatsapp.registrationEnabled && whatsappConsentChoiceProvided ? [{
            userId: String(newUser.id), channel: 'whatsapp', enabled: whatsappMarketingConsent, source: 'registration',
            wording: communicationConsentPolicy.whatsapp.consentText, policyVersion: communicationConsentPolicy.whatsapp.version,
            changedAt: new Date().toISOString()
          }] : [])
        ]);
      } catch (consentAuditError: any) {
        console.warn('[Communication Consent Audit] Registration audit write failed:', consentAuditError?.message || consentAuditError);
      }
    }

    // Welcome notification and optional channel messages use a stable event ID to prevent duplicates.
    try {
      const welcomeEventId = `welcome-registration:${String(newUser.id)}`;
      await NotificationRepository.createAsync({
        userId: String(newUser.id),
        title: 'Welcome to Job Markaz',
        message: 'Your account is ready. Complete your profile and set your job preferences to receive relevant opportunities.',
        type: 'success',
        channel: 'in-app',
        eventId: welcomeEventId,
        idempotencyKey: welcomeEventId
      }, 'System - User Registration');
      void (async () => {
        try {
          const transactionalConfig = await getTransactionalMessageConfig();
          if (transactionalConfig.masterEnabled === true) {
            if (transactionalConfig.events?.welcome?.enabled === true) {
              await sendConfiguredTransactionalEvent(newUser, 'welcome', {
                message: 'Your account is ready. Complete your profile and set your job preferences to discover relevant opportunities.',
                eventKey: welcomeEventId
              });
            }
            return;
          }
          // Backward-compatible legacy welcome delivery remains active while the new transactional master is OFF.
          const flags = await FeatureFlagsRepository.getFlags();
          if (flags.enableEmailAlerts === true && String(newUser.email || '').trim()) {
            await deliverChannelMessageWithDetails(
              newUser, 'email', 'Welcome to Job Markaz',
              'Welcome! Your account is ready. Complete your profile and set your job preferences to discover relevant opportunities.',
              welcomeEventId + ':email'
            );
          }
          if (newUser.smsAlertsEnabled === true && flags.enableSmsAlerts === true && String(newUser.phone || '').trim()) {
            await deliverChannelMessageWithDetails(
              newUser, 'sms', 'Welcome to Job Markaz',
              'Welcome! Your Job Markaz account is ready. Manage your SMS preferences anytime from your account settings. Reply STOP to opt out.',
              welcomeEventId + ':sms'
            );
          }
        } catch (deliveryError: any) {
          console.warn('[Welcome Message] Optional delivery failed:', deliveryError?.message || deliveryError);
        }
      })();
    } catch (welcomeError: any) {
      console.warn('[Welcome Notification] Could not create in-app welcome:', welcomeError?.message || welcomeError);
    }

    const token = createToken({
      userId: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role
    });

    const { passwordHash, salt: _, password: _p, ...safeUser } = newUser;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Registered',
      target: safeUser.email,
      status: 'Success'
    }, 'POST /api/auth/register');

    try {
      const adminRegisterEventId = `admin-user-reg-${newUser.id}`;
      await NotificationRepository.createAsync({
        userId: 'admin',
        forAdmin: true,
        recipientRole: 'admin',
        title: `New User Registration: ${safeUser.name}`,
        message: `${safeUser.name} (${safeUser.email}) joined as ${safeUser.role}.`,
        type: 'info',
        channel: 'in-app',
        eventId: adminRegisterEventId,
        idempotencyKey: adminRegisterEventId,
        metadata: {
          actionType: 'view_users',
          actionLabel: 'View Users',
          actionTab: 'user-audit',
          targetId: newUser.id,
          userId: newUser.id,
          userName: safeUser.name,
          userEmail: safeUser.email
        }
      }, 'System - User Management');
    } catch (adminRegErr) {
      console.error('[Admin Notification Register Error]:', adminRegErr);
    }

    res.status(201).json({
      success: true,
      message: 'Account created successfully!',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Internal registration error' });
  }
});

// 2. User Login
authRouter.post('/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed login attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const { email, password } = req.body || {};
    const cleanEmail = (email || '').toString().toLowerCase().trim();
    const rawPassword = (password || '').toString();

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const user = await UserRepository.getByEmailAsync(cleanEmail);
    if (!user) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Login Attempt', cleanEmail, 'Invalid credentials');
      return res.status(401).json({ success: false, message: 'Invalid email address or password.' });
    }

    let isValid = false;
    if (user.passwordHash && user.salt) {
      isValid = verifyPassword(rawPassword, user.passwordHash, user.salt);
    }

    if (!isValid) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Login Attempt', cleanEmail, 'Invalid credentials');
      return res.status(401).json({ success: false, message: 'Invalid email address or password.' });
    }

    clearAttempts(ip);

    const token = createToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    });

    const { passwordHash, salt, password: _, ...safeUser } = user;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Login',
      target: safeUser.email,
      status: 'Success'
    }, 'POST /api/auth/login');

    res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Login error' });
  }
});

// 3. Admin Login (Requires real administrative account email & password)
authRouter.post('/admin-login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed login attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const { email, password, passkey } = req.body || {};
    const adminEmail = (email || 'admin@jobportal.com').toString().trim().toLowerCase();
    const adminPassword = (password || passkey || '').toString();

    if (!adminPassword) {
      return res.status(400).json({ success: false, message: 'Admin email and password are required.' });
    }

    // Locate administrative account in authoritative store
    const user = await UserRepository.getByEmailAsync(adminEmail);

    if (!user || !ADMIN_ROLES.includes(user.role)) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Admin Login Attempt', adminEmail, 'Invalid administrative credentials');
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials.'
      });
    }

    // Verify password strictly against stored hash and salt
    let isValid = false;
    if (user.passwordHash && user.salt) {
      isValid = verifyPassword(adminPassword, user.passwordHash, user.salt);
    }

    if (!isValid) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Admin Login Attempt', adminEmail, 'Invalid administrative credentials');
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials.'
      });
    }

    // Successful login: reset brute-force counter
    clearAttempts(ip);

    const resolvedPermissions = getPermissionsForRole(user.role);
    const token = createToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: resolvedPermissions
    }, 168);

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = user;
    safeUser.permissions = resolvedPermissions;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Admin Panel Authenticated',
      target: 'System Management Suite',
      status: 'Success'
    }, 'POST /api/auth/admin-login');

    return res.json({
      success: true,
      message: 'Admin access authorized successfully.',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: 'Admin authentication error.' });
  }
});

// 4. Change Password (Authenticated user - Admin or Member)
authRouter.post('/change-password', requireAuth, async (req: any, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const { currentPassword, newPassword } = req.body || {};
    const rawCurrent = (currentPassword || '').toString();
    const rawNew = (newPassword || '').toString();

    if (!rawCurrent || !rawNew) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
    }

    if (rawNew.length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters.' });
    }

    const user = await UserRepository.getByIdAsync(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User record not found.' });
    }

    let isCurrentValid = false;
    if (user.passwordHash && user.salt) {
      isCurrentValid = verifyPassword(rawCurrent, user.passwordHash, user.salt);
    }

    if (!isCurrentValid) {
      recordFailedAttempt(ip);
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    clearAttempts(ip);

    // Hash new password securely
    const { hash: newHash, salt: newSalt } = hashPassword(rawNew);

    const updatedUser = await UserRepository.updateAsync(user.id, {
      passwordHash: newHash,
      salt: newSalt,
      password: null,
      updatedAt: new Date().toISOString()
    });

    if (!updatedUser) {
      return res.status(500).json({ success: false, message: 'Failed to update password.' });
    }

    // Generate a fresh signed token
    const resolvedPermissions = getPermissionsForRole(updatedUser.role);
    const freshToken = createToken({
      userId: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      role: updatedUser.role,
      permissions: resolvedPermissions
    }, ADMIN_ROLES.includes(updatedUser.role) ? 168 : 72);

    try {
      const transactionalConfig = await getTransactionalMessageConfig();
      if (transactionalConfig.masterEnabled === true && transactionalConfig.events?.security_alert?.enabled === true) {
        await sendConfiguredTransactionalEvent(updatedUser, 'security_alert', {
          message: 'Your account password was changed successfully. If you did not make this change, contact portal support immediately.',
          eventKey: `password-changed:${String(updatedUser.id)}:${String(updatedUser.updatedAt || Date.now())}`
        });
      }
    } catch (securityNoticeError: any) {
      console.warn('[Security Transactional Notice] Could not send password-change alert:', securityNoticeError?.message || securityNoticeError);
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: updatedUser.name,
      role: updatedUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Password Changed',
      target: updatedUser.email,
      status: 'Success'
    }, 'POST /api/auth/change-password');

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = updatedUser;

    return res.json({
      success: true,
      message: 'Password changed successfully.',
      token: freshToken,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error updating password.' });
  }
});

// 5. Admin Bootstrap (Controlled one-time bootstrap via environment key)
authRouter.post('/admin-bootstrap', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const isEnabled = process.env.ADMIN_BOOTSTRAP_ENABLED === 'true';
    if (!isEnabled) {
      return res.status(403).json({
        success: false,
        message: 'Admin bootstrap is disabled. Set ADMIN_BOOTSTRAP_ENABLED=true in environment variables to enable.'
      });
    }

    const envKey = (process.env.ADMIN_BOOTSTRAP_KEY || '').trim();
    if (!envKey) {
      return res.status(403).json({
        success: false,
        message: 'ADMIN_BOOTSTRAP_KEY is not configured in server environment.'
      });
    }

    const requestKey = (req.headers['x-bootstrap-key'] || req.body?.bootstrapKey || '').toString().trim();
    if (requestKey !== envKey) {
      recordFailedAttempt(ip);
      return res.status(401).json({ success: false, message: 'Invalid bootstrap key.' });
    }

    clearAttempts(ip);

    const bootstrapEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || req.body?.email || 'admin@jobportal.com').toString().trim().toLowerCase();
    const bootstrapPassword = (process.env.ADMIN_BOOTSTRAP_PASSWORD || req.body?.password || '').toString().trim();
    const bootstrapName = (process.env.ADMIN_BOOTSTRAP_NAME || req.body?.name || 'Super Administrator').toString().trim();

    if (!bootstrapPassword || bootstrapPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Valid bootstrap password (min 8 characters) must be configured via ADMIN_BOOTSTRAP_PASSWORD or request body.'
      });
    }

    const { hash, salt } = hashPassword(bootstrapPassword);

    const existingAdmin = await UserRepository.getByEmailAsync(bootstrapEmail);

    let finalAdmin: any;
    if (existingAdmin) {
      finalAdmin = await UserRepository.updateAsync(existingAdmin.id, {
        name: bootstrapName || existingAdmin.name,
        role: 'Super Admin',
        passwordHash: hash,
        salt,
        password: null,
        permissions: ['all'],
        membershipStatus: 'Active',
        updatedAt: new Date().toISOString()
      });
    } else {
      finalAdmin = await UserRepository.createAsync({
        name: bootstrapName,
        email: bootstrapEmail,
        role: 'Super Admin',
        passwordHash: hash,
        salt,
        permissions: ['all'],
        membershipStatus: 'Active',
        plan: 'Premium',
        walletBalance: 100000
      });
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: 'System Bootstrap',
      role: 'Super Admin',
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Admin Account Bootstrapped',
      target: bootstrapEmail,
      status: 'Success'
    }, 'POST /api/auth/admin-bootstrap');

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = finalAdmin;

    return res.json({
      success: true,
      message: 'Super Admin account successfully bootstrapped! Disable ADMIN_BOOTSTRAP_ENABLED in production.',
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Bootstrap failed.' });
  }
});

// 6. Current Authenticated User Session
authRouter.get('/me', requireAuth, async (req: any, res) => {
  try {
    const user = await UserRepository.getByIdAsync(req.user.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User record not found.' });
    }

    const { passwordHash, salt, password, ...safeUser } = user;
    safeUser.permissions = getPermissionsForRole(user.role);
    res.json({ success: true, user: safeUser });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Session error' });
  }
});

// 7. Admin Role Management (Requires users.manage; restricted to Super Admin / Admin)
const VALID_ASSIGNABLE_ROLES = [
  'Job Seeker',
  'Employer',
  'Job Moderator',
  'Scraper Manager',
  'Payment Manager',
  'Finance Manager',
  'SEO Manager',
  'Advertisement Manager',
  'Admin',
  'Super Admin'
];

authRouter.patch('/users/:id/role', requireAdminPermission('users.manage'), async (req: any, res) => {
  try {
    const targetUserId = (req.params.id || '').toString().trim();
    const newRole = (req.body?.role || '').toString().trim();

    if (!targetUserId || !newRole) {
      return res.status(400).json({ success: false, message: 'Target user ID and role are required.' });
    }

    if (!VALID_ASSIGNABLE_ROLES.includes(newRole)) {
      return res.status(400).json({ success: false, message: `Invalid role '${newRole}'.` });
    }

    const actorId = (req.user?.userId || req.user?.id || '').toString().trim();
    const updatedPermissions = getPermissionsForRole(newRole);

    const mutation = await UserRepository.updateRoleWithLastSuperAdminGuard({
      targetUserId,
      newRole,
      actorId,
      actorRoleFallback: req.user?.role,
      newPermissions: updatedPermissions
    });

    if (!mutation.ok || !mutation.user) {
      return res.status(mutation.status).json({
        success: false,
        message: mutation.message
      });
    }

    const updatedUser = mutation.user;
    const oldRole = mutation.oldRole || 'Job Seeker';
    const actorRole = mutation.actorRole || req.user?.role;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: mutation.actor?.name || req.user?.name || req.user?.email || 'Administrator',
      role: actorRole,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Role Updated',
      target: `${updatedUser.email} (${oldRole} -> ${newRole})`,
      status: 'Success',
      metadata: {
        actorId,
        actorRole,
        targetUserId: updatedUser.id,
        targetUserEmail: updatedUser.email,
        oldRole,
        newRole,
        permissions: updatedPermissions
      }
    }, 'PATCH /api/auth/users/:id/role');

    const { passwordHash, salt, password, ...safeUser } = updatedUser;
    safeUser.permissions = updatedPermissions;

    return res.json({
      success: true,
      message: `Role for ${safeUser.name || safeUser.email} updated from '${oldRole}' to '${newRole}'.`,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'Error updating user role.' });
  }
});

// 7. Logout
authRouter.post('/logout', async (req: any, res) => {
  let auditOutcome: { persisted: boolean; auditWarning?: string } = { persisted: true };
  if (req.user) {
    auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: req.user.name || 'User',
      role: req.user.role || 'Member',
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Session Logged Out',
      target: req.user.email || 'App Client',
      status: 'Success'
    }, 'POST /api/auth/logout');
  }
  res.json({
    success: true,
    message: 'Logged out successfully.',
    ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
  });
});
