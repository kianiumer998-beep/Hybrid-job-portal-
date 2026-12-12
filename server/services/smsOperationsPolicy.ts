import { getMongoDb } from '../db/mongodb';

export interface SmsOperationsPolicy {
  enabled: boolean;
  dailyLimit: number;
  perMinuteLimit: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SmsRateReservation {
  dayKey: string;
  minuteKey: string;
}

export function normalizeSmsE164(value: unknown): string {
  let phone = String(value || '').trim().replace(/[^0-9+]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (/^03[0-9]{9}$/.test(phone)) phone = '+92' + phone.slice(1);
  else if (/^3[0-9]{9}$/.test(phone)) phone = '+92' + phone;
  else if (/^92[0-9]{10}$/.test(phone)) phone = '+' + phone;
  return /^\+[1-9][0-9]{7,14}$/.test(phone) ? phone : '';
}

const clampLimit = (value: unknown, fallback: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
};

export async function getSmsOperationsPolicy(): Promise<SmsOperationsPolicy> {
  const db = await getMongoDb();
  const saved = await db.collection('sms_operations_policy').findOne({ _id: 'global' } as any);
  return {
    enabled: saved?.enabled !== false && process.env.SMS_GLOBAL_PAUSE !== 'true',
    dailyLimit: clampLimit(saved?.dailyLimit ?? process.env.SMS_DAILY_LIMIT, 2000, 1000000),
    perMinuteLimit: clampLimit(saved?.perMinuteLimit ?? process.env.SMS_PER_MINUTE_LIMIT, 30, 10000),
    ...(saved?.updatedAt ? { updatedAt: String(saved.updatedAt) } : {}),
    ...(saved?.updatedBy ? { updatedBy: String(saved.updatedBy) } : {})
  };
}

export async function saveSmsOperationsPolicy(input: any, updatedBy: string): Promise<SmsOperationsPolicy> {
  const dailyLimit = clampLimit(input?.dailyLimit, 0, 1000000);
  const perMinuteLimit = clampLimit(input?.perMinuteLimit, 0, 10000);
  if (!dailyLimit || !perMinuteLimit || typeof input?.enabled !== 'boolean') {
    throw new Error('enabled, dailyLimit (1–1,000,000) and perMinuteLimit (1–10,000) are required.');
  }
  const db = await getMongoDb();
  const doc = { _id: 'global', enabled: input.enabled, dailyLimit, perMinuteLimit, updatedAt: new Date().toISOString(), updatedBy: String(updatedBy || 'admin').slice(0, 120) };
  await db.collection('sms_operations_policy').updateOne({ _id: 'global' } as any, { $set: doc }, { upsert: true });
  return doc;
}

export async function isSmsNumberOptedOut(phone: unknown): Promise<boolean> {
  const normalized = normalizeSmsE164(phone);
  if (!normalized) return true;
  const db = await getMongoDb();
  return Boolean(await db.collection('sms_opt_outs').findOne({ phone: normalized, active: true }));
}

export async function setSmsOptOut(phone: unknown, source: string, active = true): Promise<boolean> {
  const normalized = normalizeSmsE164(phone);
  if (!normalized) return false;
  const db = await getMongoDb();
  await db.collection('sms_opt_outs').updateOne(
    { phone: normalized },
    { $set: { active, source: String(source || 'unknown').slice(0, 80), updatedAt: new Date().toISOString() }, $setOnInsert: { createdAt: new Date().toISOString() } },
    { upsert: true }
  );
  return true;
}

async function incrementWindow(key: string, limit: number): Promise<boolean> {
  const db = await getMongoDb();
  const coll = db.collection('sms_rate_counters');
  try {
    const result = await coll.findOneAndUpdate(
      { _id: key, count: { $lt: limit } } as any,
      { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date().toISOString() } },
      { upsert: true, returnDocument: 'after' }
    );
    const document = result && typeof result === 'object' && 'value' in (result as any) ? (result as any).value : result;\n    return Boolean(document);
  } catch (error: any) {
    if (error?.code === 11000) return false;
    throw error;
  }
}

export async function reserveSmsRateSlot(now = new Date()): Promise<{ ok: true; reservation: SmsRateReservation } | { ok: false; reason: string }> {
  const policy = await getSmsOperationsPolicy();
  if (!policy.enabled) return { ok: false, reason: 'SMS sending is paused by administrator.' };
  const dayKey = 'day:' + now.toISOString().slice(0, 10);
  const minuteKey = 'minute:' + now.toISOString().slice(0, 16);
  if (!(await incrementWindow(dayKey, policy.dailyLimit))) return { ok: false, reason: 'Configured daily SMS limit reached.' };
  if (!(await incrementWindow(minuteKey, policy.perMinuteLimit))) {
    const db = await getMongoDb();
    await db.collection('sms_rate_counters').updateOne({ _id: dayKey } as any, { $inc: { count: -1 } });
    return { ok: false, reason: 'SMS per-minute rate limit reached. Retry shortly.' };
  }
  return { ok: true, reservation: { dayKey, minuteKey } };
}

export async function releaseSmsRateSlot(reservation: SmsRateReservation): Promise<void> {
  const db = await getMongoDb();
  await db.collection('sms_rate_counters').updateMany(
    { _id: { $in: [reservation.dayKey, reservation.minuteKey] } } as any,
    { $inc: { count: -1 } }
  );
}
