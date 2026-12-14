import crypto from 'crypto';
import { normalizeSmsE164 } from './smsOperationsPolicy';

export function generatePhoneOtp(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

export function hashPhoneOtp(challengeId: string, code: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(challengeId + ':' + code).digest('hex');
}

export function safeEqualHex(left: unknown, right: unknown): boolean {
  const aText = String(left || '');
  const bText = String(right || '');
  if (!/^[a-f0-9]{64}$/i.test(aText) || !/^[a-f0-9]{64}$/i.test(bText)) return false;
  const a = Buffer.from(aText, 'hex');
  const b = Buffer.from(bText, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createRegistrationFingerprint(input: any, secret: string): string {
  const payload = JSON.stringify({
    name: String(input?.name || '').trim(),
    email: String(input?.email || '').trim().toLowerCase(),
    phone: normalizeSmsE164(input?.phone),
    role: String(input?.role || 'Job Seeker').trim(),
    companyName: String(input?.companyName || '').trim(),
    password: String(input?.password || '')
  });
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function hashPhoneVerificationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface EncryptedSensitiveSmsPayload {
  iv: string;
  tag: string;
  ciphertext: string;
}

export function encryptSensitiveSmsPayload(message: string, secret: string): EncryptedSensitiveSmsPayload {
  if (secret.length < 32) throw new Error('Sensitive SMS encryption requires a configured 32-character secret.');
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(message, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}

export function decryptSensitiveSmsPayload(payload: EncryptedSensitiveSmsPayload, secret: string): string {
  if (secret.length < 32 || !payload?.iv || !payload?.tag || !payload?.ciphertext) {
    throw new Error('Sensitive SMS payload or encryption secret is invalid.');
  }
  const key = crypto.createHash('sha256').update(secret).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(payload.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
