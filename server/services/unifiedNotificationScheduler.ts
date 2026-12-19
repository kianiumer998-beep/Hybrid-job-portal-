import cron from 'node-cron';
import { randomUUID } from 'crypto';
import { getMongoDb, isMongoConfigured } from '../db/mongodb';
import { UserRepository, NotificationRepository } from '../db/repositories';
import { deliverChannelMessageWithDetails } from './communicationDeliveryService';
import { hasEmailBroadcastConsent, hasSmsBroadcastConsent, hasWhatsAppBroadcastConsent } from './smsConsentPolicy';

export type SmartScheduleChannel = 'in-app' | 'email' | 'sms' | 'whatsapp';
export type SmartScheduleFrequency = 'once' | 'daily' | 'weekly' | 'monthly' | 'custom';
export interface SmartScheduleInput {
  title: string; category: string; message: string; subject?: string;
  channels: SmartScheduleChannel[]; audience?: { roles?: string[]; country?: string; province?: string; city?: string; userIds?: string[] };
  scheduledAt: string; timezone?: string; frequency?: SmartScheduleFrequency; intervalMinutes?: number;
  endAt?: string; enabled?: boolean; eventKey?: string; delayMinutes?: number;
}
const COLLECTION = 'unified_notification_schedules';
const TZ_DEFAULT = 'Asia/Karachi';
let task: ReturnType<typeof cron.schedule> | null = null;
let running = false;

function clean(v: unknown, max = 1000): string { return String(v ?? '').trim().slice(0, max); }
function validDate(v: unknown): string {
  const d = new Date(String(v || ''));
  if (!Number.isFinite(d.getTime())) throw new Error('scheduledAt must be a valid ISO date.');
  return d.toISOString();
}
function normalize(input: SmartScheduleInput) {
  const channels = Array.isArray(input.channels) ? [...new Set(input.channels)].filter(c => ['in-app','email','sms','whatsapp'].includes(c)) : [];
  if (!clean(input.title, 120) || !clean(input.message, 5000) || !channels.length) throw new Error('Title, message and at least one valid channel are required.');
  const frequency = input.frequency || 'once';
  if (!['once','daily','weekly','monthly','custom'].includes(frequency)) throw new Error('Invalid recurrence.');
  return {
    title: clean(input.title,120), subject: clean(input.subject || input.title,160), category: clean(input.category || 'custom',60),
    message: clean(input.message,5000), channels, audience: {
      roles: Array.isArray(input.audience?.roles) ? input.audience!.roles!.map(x=>clean(x,60)).filter(Boolean) : [],
      country: clean(input.audience?.country,80), province: clean(input.audience?.province,80), city: clean(input.audience?.city,80),
      userIds: Array.isArray(input.audience?.userIds) ? input.audience!.userIds!.map(x=>clean(x,120)).filter(Boolean).slice(0,5000) : []
    },
    scheduledAt: validDate(input.scheduledAt), timezone: clean(input.timezone || TZ_DEFAULT,80),
    frequency, intervalMinutes: Math.max(15, Math.min(525600, Math.floor(Number(input.intervalMinutes)||1440))),
    endAt: input.endAt ? validDate(input.endAt) : null, enabled: input.enabled !== false,
    eventKey: clean(input.eventKey,120), delayMinutes: Math.max(0,Math.min(43200,Math.floor(Number(input.delayMinutes)||0)))
  };
}
function matches(user:any, a:any):boolean {
  if (a.userIds.length && !a.userIds.includes(String(user.id))) return false;
  if (a.roles.length && !a.roles.includes(String(user.role||'Candidate'))) return false;
  for (const key of ['country','province','city']) if (a[key] && clean(user[key] || (key==='country'?user.countryName:''),80).toLowerCase() !== a[key].toLowerCase()) return false;
  return true;
}
function render(template:string,user:any):string {
  const website=String(process.env.FRONTEND_URL||'https://hybrid-job-portal.vercel.app').replace(/\/+$/,'');
  return template.replace(/\{\{\s*(candidate_name|user_name)\s*\}\}/gi,clean(user.name||'User',120))
    .replace(/\{\{\s*website_url\s*\}\}/gi,website)
    .replace(/\{\{\s*user_email\s*\}\}/gi,clean(user.email,180));
}
function zonedParts(date:Date, timezone:string) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const value=(type:string)=>Number(parts.find(p=>p.type===type)?.value||0);
  return {year:value('year'),month:value('month'),day:value('day'),hour:value('hour'),minute:value('minute'),second:value('second')};
}
function zonedLocalToUtc(parts:{year:number;month:number;day:number;hour:number;minute:number;second:number},timezone:string):Date {
  const target=Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
  let guess=target;
  for(let i=0;i<3;i++){
    const actual=zonedParts(new Date(guess),timezone);
    const represented=Date.UTC(actual.year,actual.month-1,actual.day,actual.hour,actual.minute,actual.second);
    const delta=target-represented;
    if(!delta) break;
    guess+=delta;
  }
  return new Date(guess);
}
function nextDate(current:string, frequency:string, interval:number, timezone=TZ_DEFAULT):string|null {
  if(frequency==='once') return null;
  const source=new Date(current);
  if(frequency==='custom') return new Date(source.getTime()+interval*60000).toISOString();
  const local=zonedParts(source,timezone);
  const day=new Date(Date.UTC(local.year,local.month-1,local.day));
  if(frequency==='daily') day.setUTCDate(day.getUTCDate()+1);
  else if(frequency==='weekly') day.setUTCDate(day.getUTCDate()+7);
  else if(frequency==='monthly') {
    const wanted=local.day;
    day.setUTCDate(1); day.setUTCMonth(day.getUTCMonth()+1);
    day.setUTCDate(Math.min(wanted,new Date(Date.UTC(day.getUTCFullYear(),day.getUTCMonth()+1,0)).getUTCDate()));
  }
  return zonedLocalToUtc({year:day.getUTCFullYear(),month:day.getUTCMonth()+1,day:day.getUTCDate(),hour:local.hour,minute:local.minute,second:local.second},timezone).toISOString();
}
async function collection(){ if(!isMongoConfigured()) throw new Error('MongoDB is not configured.'); const c=(await getMongoDb()).collection(COLLECTION); await c.createIndex({id:1},{unique:true}); await c.createIndex({status:1,nextRunAt:1,leaseUntil:1}); await c.createIndex({eventKey:1,status:1}); return c; }

export async function listUnifiedSchedules(limit=200) {
  const rows=await (await collection()).find({}, {projection:{_id:0}}).sort({updatedAt:-1}).limit(Math.max(1,Math.min(500,limit))).toArray();
  return rows;
}
export async function createUnifiedSchedule(input:SmartScheduleInput, actor='Administrator') {
  const data=normalize(input); const now=new Date().toISOString(); const id='uns-'+randomUUID();
  const doc={id,...data,status:!data.enabled?'paused':data.eventKey?'waiting_event':'scheduled',nextRunAt:new Date(Date.parse(data.scheduledAt)+data.delayMinutes*60000).toISOString(),runCount:0,createdAt:now,updatedAt:now,createdBy:clean(actor,160),lastRunAt:null,lastResult:null};
  await (await collection()).insertOne(doc as any); return doc;
}
export async function updateUnifiedSchedule(id:string,input:Partial<SmartScheduleInput>) {
  const c=await collection(); const old=await c.findOne({id} as any); if(!old) return null;
  const data=normalize({...old,...input,scheduledAt:input.scheduledAt||old.scheduledAt,channels:input.channels||old.channels} as SmartScheduleInput);
  const nextRunAt=input.scheduledAt ? data.scheduledAt : old.nextRunAt;
  await c.updateOne({id} as any,{$set:{...data,nextRunAt,status:data.enabled?(old.status==='paused'?'scheduled':old.status):'paused',updatedAt:new Date().toISOString()}});
  return c.findOne({id},{projection:{_id:0}});
}
export async function controlUnifiedSchedule(id:string, action:'pause'|'resume'|'cancel'|'delete'|'run') {
  const c=await collection(); const row=await c.findOne({id} as any); if(!row) return null;
  if(action==='delete'){await c.deleteOne({id} as any);return {id,deleted:true};}
  const status=action==='pause'?'paused':action==='resume'?(row.eventKey&&Number(row.runCount||0)===0?'waiting_event':'scheduled'):action==='cancel'?'cancelled':action==='run'?'scheduled':row.status;
  await c.updateOne({id} as any,{$set:{status,...(action==='run'?{nextRunAt:new Date().toISOString()}:{}) ,updatedAt:new Date().toISOString()}});
  return c.findOne({id},{projection:{_id:0}});
}
async function dispatch(row:any) {
  const users=await UserRepository.getAllAsync(); let sent=0,skipped=0,failed=0;
  for(const user of users||[]) {
    if(!user?.id||!matches(user,row.audience||{})) continue;
    const name=clean(user.name||'User',120), subject=render(row.subject||row.title,user), message=render(row.message,user);
    for(const channel of row.channels as SmartScheduleChannel[]) {
      if(channel==='in-app') {
        try { await NotificationRepository.createAsync({userId:String(user.id),title:subject,message,type:'info',channel:'in-app',eventId:row.id+':'+user.id,idempotencyKey:row.id+':'+user.id,metadata:{scheduleId:row.id,category:row.category}}); sent++; } catch(e:any){ if(e?.code===11000) skipped++; else failed++; }
        continue;
      }
      const consent=channel==='email'?hasEmailBroadcastConsent(user):channel==='sms'?hasSmsBroadcastConsent(user):hasWhatsAppBroadcastConsent(user);
      const contact=channel==='email'?user.email:channel==='sms'? (user.phone||user.phoneNumber):(user.whatsappNumber||user.phone||user.phoneNumber);
      if(!consent||!contact){skipped++;stats.skipped++;continue;}
      try {
        const result=await deliverChannelMessageWithDetails(user,channel,subject,message,row.id+':'+user.id+':'+channel,{sensitiveMessage:false});
        if(result.ok||result.queued) sent++; else failed++;
      } catch { failed++; }
    }
  }
  return {sent,skipped,failed};
}
export async function triggerUnifiedEvent(eventKey:string) {
  const key=clean(eventKey,120); if(!key) throw new Error('eventKey is required.');
  const result=await (await collection()).updateMany({eventKey:key,status:'scheduled'},{$set:{nextRunAt:new Date().toISOString(),updatedAt:new Date().toISOString(),lastResult:{note:'Triggered by matching event.'}}});
  return {matched:result.matchedCount,queued:result.modifiedCount};
}
export async function processUnifiedSchedules(now=new Date()):Promise<number> {
  if(running||!isMongoConfigured()) return 0; running=true; let processed=0;
  try {
    const c=await collection(); const iso=now.toISOString();
    for(let i=0;i<5;i++){
      const raw=await c.findOneAndUpdate({$and:[{nextRunAt:{$lte:iso}},{ $or:[{status:'scheduled'},{status:'processing',leaseUntil:{$lte:iso}}] }]},{$set:{status:'processing',leaseUntil:new Date(now.getTime()+10*60000).toISOString(),updatedAt:iso}},{sort:{nextRunAt:1},returnDocument:'after'});
      const row=raw&&'value' in (raw as any)?(raw as any).value:raw; if(!row) break;
      try {
        const result=await dispatch(row); const next=nextDate(row.nextRunAt,row.frequency,row.intervalMinutes,row.timezone||TZ_DEFAULT);
        const withinEnd=!row.endAt||!next||Date.parse(next)<=Date.parse(row.endAt);
        await c.updateOne({id:row.id,status:'processing'},{$set:{status:next&&withinEnd?'scheduled':'completed',nextRunAt:next&&withinEnd?next:null,lastRunAt:iso,lastResult:result,runCount:Number(row.runCount||0)+1,updatedAt:new Date().toISOString()},$unset:{leaseUntil:''}});
      } catch(error:any) {
        await c.updateOne({id:row.id,status:'processing'},{$set:{status:'scheduled',nextRunAt:new Date(now.getTime()+5*60000).toISOString(),lastResult:{error:clean(error?.message||error,300)},updatedAt:new Date().toISOString()},$unset:{leaseUntil:''}});
      }
      processed++;
    }
  } catch(error:any){console.error('[Unified Notification Scheduler] Tick failed:',error?.message||error);}
  finally{running=false;}
  return processed;
}
export function initUnifiedNotificationScheduler():void {
  if(task) return;
  task=cron.schedule('* * * * *',()=>{void processUnifiedSchedules();},{timezone:TZ_DEFAULT});
  void processUnifiedSchedules();
  console.log('[Unified Notification Scheduler] Durable schedule worker initialized (minute cadence, Asia/Karachi).');
}
