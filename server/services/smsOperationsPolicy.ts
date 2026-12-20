import { getMongoDb } from '../db/mongodb';

let rateCounterTtlReady = false;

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

export function normalizeSmsCallingCode(value: unknown): string {
  let code = String(value || '').trim().replace(/[^0-9+]/g, '');
  if (code.startsWith('00')) code = '+' + code.slice(2);
  if (!code.startsWith('+')) code = '+' + code;
  return /^\\+[1-9][0-9]{0,2}$/.test(code) && ALLOCATED_CALLING_CODES.has(code.slice(1)) ? code : '';
}

const ALLOCATED_CALLING_CODES = new Set([
  '1','7','20','27','30','31','32','33','34','36','39','40','41','43','44','45','46','47','48','49',
  '51','52','53','54','55','56','57','58','60','61','62','63','64','65','66','81','82','84','86',
  '90','91','92','93','94','95','98','211','212','213','216','218','220','221','222','223','224',
  '225','226','227','228','229','230','231','232','233','234','235','236','237','238','239','240',
  '241','242','243','244','245','246','248','249','250','251','252','253','254','255','256','257',
  '258','260','261','262','263','264','265','266','267','268','269','290','291','297','298','299',
  '350','351','352','353','354','355','356','357','358','359','370','371','372','373','374','375',
  '376','377','378','379','380','381','382','383','385','386','387','389','420','421','423','500',
  '501','502','503','504','505','506','507','508','509','590','591','592','593','594','595','596',
  '597','598','599','670','672','673','674','675','676','677','678','679','680','681','682','683',
  '685','686','687','688','689','690','691','692','850','852','853','855','856','880','886','960',
  '961','962','963','964','965','966','967','968','970','971','972','973','974','975','976','977',
  '992','993','994','995','996','998'
]);

export function isSmsCountryAllowed(value: unknown, allowedCallingCodes: string[] = ['+92']): boolean {
  const phone = normalizeSmsE164(value);
  if (!phone) return false;
  const codes = allowedCallingCodes
    .map(normalizeSmsCallingCode)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  return codes.some(code => phone.startsWith(code));
}

export interface SmsCountryAllowlist {
  allowedCallingCodes: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export async function getSmsCountryAllowlist(): Promise<SmsCountryAllowlist> {
  const db = await getMongoDb();
  const saved = await db.collection('sms_country_allowlist').findOne({ _id: 'global' } as any);
  const raw = Array.isArray(saved?.allowedCallingCodes) ? saved.allowedCallingCodes : ['+92'];
  const normalizedCodes: string[] = raw.map((value: unknown) => normalizeSmsCallingCode(value)).filter((code: string) => Boolean(code) && ALLOCATED_CALLING_CODES.has(code.slice(1)));
  const allowedCallingCodes: string[] = Array.from(new Set<string>(normalizedCodes));
  return {
    allowedCallingCodes: allowedCallingCodes.length ? allowedCallingCodes : ['+92'],
    ...(saved?.updatedAt ? { updatedAt: String(saved.updatedAt) } : {}),
    ...(saved?.updatedBy ? { updatedBy: String(saved.updatedBy) } : {})
  };
}

export async function saveSmsCountryAllowlist(input: unknown, updatedBy: string): Promise<SmsCountryAllowlist> {
  const raw = Array.isArray((input as any)?.allowedCallingCodes) ? (input as any).allowedCallingCodes : [];
  const normalizedCodes: string[] = raw.map((value: unknown) => normalizeSmsCallingCode(value)).filter((code: string) => Boolean(code) && ALLOCATED_CALLING_CODES.has(code.slice(1)));
  const allowedCallingCodes: string[] = Array.from(new Set<string>(normalizedCodes));
  if (!allowedCallingCodes.length || allowedCallingCodes.length !== raw.length) {
    throw new Error('Select at least one valid country calling code. Example: +92.');
  }
  const doc = {
    _id: 'global',
    allowedCallingCodes: allowedCallingCodes.sort((a, b) => a.localeCompare(b)),
    updatedAt: new Date().toISOString(),
    updatedBy: String(updatedBy || 'admin').slice(0, 120)
  };
  const db = await getMongoDb();
  await db.collection('sms_country_allowlist').updateOne({ _id: 'global' } as any, { $set: doc }, { upsert: true });
  return doc;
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
  if (!rateCounterTtlReady) {
    await coll.createIndex({ createdAt: 1 }, { expireAfterSeconds: 45 * 24 * 60 * 60, name: 'ttl_sms_rate_counters_45d' });
    rateCounterTtlReady = true;
  }
  try {
    const result = await coll.findOneAndUpdate(
      { _id: key, count: { $lt: limit } } as any,
      { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date().toISOString() } },
      { upsert: true, returnDocument: 'after' }
    );
    const document = result && typeof result === 'object' && 'value' in (result as any) ? (result as any).value : result;
    return Boolean(document);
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

export async function getSmsOperationsReport(days = 14): Promise<any> {
  const db = await getMongoDb();
  const safeDays = Math.max(1, Math.min(30, Math.floor(Number(days) || 14)));
  const start = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [dailyUsage, queueRows, optOutCount, todayMinuteRows] = await Promise.all([
    db.collection('sms_rate_counters').find({ _id: { $regex: '^day:' + start } } as any).sort({ _id: -1 }).limit(safeDays).toArray(),
    db.collection('android_sms_queue').aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray().catch(() => []),
    db.collection('sms_opt_outs').countDocuments({ active: true }),
    db.collection('sms_rate_counters').find({ _id: { $regex: '^minute:' + new Date().toISOString().slice(0, 10) } } as any).toArray()
  ]);
  const queueCounts: Record<string, number> = {};
  for (const row of queueRows) queueCounts[String(row._id || 'unknown')] = Number(row.count) || 0;
  return {
    generatedAt: new Date().toISOString(),
    windowDays: safeDays,
    dailyUsage: dailyUsage.map((row: any) => ({ date: String(row._id).replace(/^day:/, ''), accepted: Number(row.count) || 0 })),
    todayAccepted: todayMinuteRows.reduce((sum: number, row: any) => sum + (Number(row.count) || 0), 0),
    androidQueue: queueCounts,
    activeOptOuts: optOutCount
  };
}

export async function listSmsOptOuts(limit = 100): Promise<any[]> {
  const db = await getMongoDb();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
  const rows = await db.collection('sms_opt_outs').find({ active: true }).sort({ updatedAt: -1 }).limit(safeLimit).toArray();
  return rows.map((row: any) => {
    const phone = String(row.phone || '');
    return {
      phoneMasked: phone.length > 4 ? '***' + phone.slice(-4) : '***',
      source: String(row.source || 'unknown'),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  });
}
