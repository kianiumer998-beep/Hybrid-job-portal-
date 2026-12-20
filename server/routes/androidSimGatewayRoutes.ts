import { Router } from 'express';
import { decryptSensitiveSmsPayload } from '../services/phoneOtpSecurity';
import crypto from 'crypto';
import { ObjectId } from 'mongodb';
import { getMongoDb } from '../db/mongodb';
import { requireAdminPermission } from '../auth/authManager';
import { BroadcastRecipientRepository } from '../db/repositories/BroadcastRecipientRepository';
import { getSmsOperationsPolicy, getSmsCountryAllowlist, saveSmsCountryAllowlist, isSmsCountryAllowed, isSmsNumberOptedOut, normalizeSmsE164, releaseSmsRateSlot, reserveSmsRateSlot } from '../services/smsOperationsPolicy';

export const androidSimGatewayRouter = Router();
const DEVICES = 'android_sms_devices', QUEUE = 'android_sms_queue';
const hash = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
async function recordStage(queue:any,id:ObjectId,stage:string,fields:Record<string,any>={}) {
 const at=new Date().toISOString();
 await queue.updateOne({_id:id},{$set:{[stage+'At']:at,...fields},$push:{stageEvents:{$each:[{stage,at}],$slice:-40}}});
 return at;
}
async function reconcileBroadcastOutcome(broadcast:any,outcome:'Sent'|'Delivered'|'Failed',providerMessageId?:string,failureReason?:string) {
 const campaignId=String(broadcast?.campaignId||broadcast?.broadcastCampaignId||'');
 const subscriberId=String(broadcast?.subscriberId||broadcast?.broadcastSubscriberId||'');
 if(!campaignId||!subscriberId)return;
 try {
  await BroadcastRecipientRepository.recordProviderOutcome({campaignId,subscriberId,channel:'SMS',outcome,providerMessageId,failureReason});
 } catch(error:any) {
  console.error('[Android SIM Gateway] Broadcast ledger reconciliation failed:',error?.message||error);
 }
}
let deviceTokenIndexMigration: Promise<void> | null = null;
let singleDeviceMigration: Promise<void> | null = null;
async function ensureSingleActiveDevice(devices:any,settings:any) {
 if(!singleDeviceMigration){
  singleDeviceMigration=(async()=>{
   const control=await settings.findOne({_id:'control'});
   if(control?.singleDeviceEnforcedAt)return;
   const existing=control?.activeDeviceId
    ? await devices.findOne({_id:ObjectId.isValid(String(control.activeDeviceId))?new ObjectId(String(control.activeDeviceId)):null,active:true})
    : null;
   const latest=existing||await devices.findOne({active:true},{sort:{pairedAt:-1,createdAt:-1}});
   const now=new Date().toISOString();
   const activeDeviceId=latest?String(latest._id):'';
   await settings.updateOne({_id:'control'},{$set:{singleDeviceEnforcedAt:now,...(activeDeviceId?{activeDeviceId,activeDeviceChangedAt:control?.activeDeviceChangedAt||now}:{})}},{upsert:true});
   const canonical=await settings.findOne({_id:'control'});
   if(canonical?.activeDeviceId&&ObjectId.isValid(String(canonical.activeDeviceId))){
    await devices.updateMany({_id:{$ne:new ObjectId(String(canonical.activeDeviceId))},active:true},{$set:{active:false,revokedAt:now,revocationReason:'Only one active Android SMS Gateway device is allowed'}});
   }
  })().catch(error=>{singleDeviceMigration=null;throw error;});
 }
 return singleDeviceMigration;
}
async function ensureDeviceTokenHashIndex(devices: any) {
 if (!deviceTokenIndexMigration) {
  deviceTokenIndexMigration = (async () => {
   const indexes = await devices.listIndexes().toArray();
   const tokenIndexes = indexes.filter((index: any) =>
    index?.key && index.key.tokenHash === 1 && Object.keys(index.key).length === 1
   );
   const correct = tokenIndexes.some((index: any) =>
    index.unique === true &&
    index.partialFilterExpression?.tokenHash?.$type === 'string'
   );
   if (correct) return;

   // Preserve every device document. Only replace the incompatible index definition.
   // Before creating a unique partial index, fail safely if actual string hashes collide.
   const duplicates = await devices.aggregate([
    { $match: { tokenHash: { $type: 'string' } } },
    { $group: { _id: '$tokenHash', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 1 }
   ]).toArray();
   if (duplicates.length) {
    throw new Error('Android device token migration stopped: duplicate non-empty token hashes exist. Device records were not changed.');
   }

   for (const index of tokenIndexes) {
    if (index.name && index.name !== '_id_') {
     try { await devices.dropIndex(index.name); }
     catch (error: any) {
      if (error?.codeName !== 'IndexNotFound' && error?.code !== 27) throw error;
     }
    }
   }
   await devices.createIndex(
    { tokenHash: 1 },
    { unique: true, name: 'tokenHash_1', partialFilterExpression: { tokenHash: { $type: 'string' } } }
   );
  })().catch((error) => {
   deviceTokenIndexMigration = null;
   throw error;
  });
 }
 return deviceTokenIndexMigration;
}
async function store() {
 const db = await getMongoDb();
 const devices = db.collection(DEVICES), queue = db.collection(QUEUE), settings = db.collection<{_id:string;paused?:boolean;updatedAt?:string;updatedBy?:string;activeDeviceId?:string;activeDeviceChangedAt?:string;singleDeviceEnforcedAt?:string}>('android_sms_gateway_settings');
 await Promise.all([
  ensureDeviceTokenHashIndex(devices),
  ensureSingleActiveDevice(devices,settings),
  queue.createIndex({status:1,createdAt:1}),
  queue.createIndex({idempotencyKey:1},{unique:true,sparse:true})
 ]);
 return {devices,queue,settings};
}
async function deviceAuth(req:any,res:any) {
 const token=String(req.headers['x-device-token']||'');
 if(token.length<32){res.status(401).json({success:false,message:'Device token required.'});return null;}
 const {devices,queue,settings}=await store(), device=await devices.findOne({tokenHash:hash(token),active:true});
 if(!device){res.status(401).json({success:false,message:'Invalid or revoked device.'});return null;}
 const control=await settings.findOne({_id:'control'});
 // Once a phone is paired, only its device ID may authenticate. This also
 // immediately blocks older app installs even if a stale active flag remains.
 if(control?.activeDeviceId && String(control.activeDeviceId)!==String(device._id)){
  res.status(401).json({success:false,message:'This device was replaced by another paired SMS Gateway phone.'});return null;
 }
 await devices.updateOne({_id:device._id},{$set:{lastSeenAt:new Date().toISOString()}});
 return {devices,queue,settings,device};
}
androidSimGatewayRouter.get('/status',requireAdminPermission('settings.manage'),async(_req,res)=>{
 try{const {devices,queue,settings}=await store();const [list,queued,sending,sent,failed,control]=await Promise.all([devices.find({},{projection:{tokenHash:0,pairingCodeHash:0}}).sort({createdAt:-1}).limit(30).toArray(),queue.countDocuments({status:'queued'}),queue.countDocuments({status:'sending'}),queue.countDocuments({status:'sent'}),queue.countDocuments({status:'failed'}),settings.findOne({_id:'control'})]);res.setHeader('Cache-Control','no-store');const now=Date.now();const devicesWithPresence=list.map((device:any)=>{const lastSeen=Date.parse(String(device.lastSeenAt||device.pairedAt||''));const online=device.active===true&&Number.isFinite(lastSeen)&&now-lastSeen<=45000;return {...device,online,connectionState:!device.active?'disconnected':online?'connected':'offline'};});res.json({success:true,paused:control?.paused===true,devices:devicesWithPresence,queue:{queued,sending,sent,failed}});}catch(e:any){res.status(503).json({success:false,message:e.message||'Gateway unavailable.'});}
});
androidSimGatewayRouter.get('/country-allowlist',requireAdminPermission('settings.manage'),async(_req,res)=>{
 try{
  const {queue}=await store();
  const allowlist=await getSmsCountryAllowlist();
  const rows=await queue.find({}).project({to:1}).toArray();
  let allowed=0,disallowed=0,invalid=0;
  for(const row of rows){const phone=normalizeSmsE164(row.to);if(!phone){invalid++;continue;}if(isSmsCountryAllowed(phone,allowlist.allowedCallingCodes))allowed++;else disallowed++;}
  res.setHeader('Cache-Control','private, no-store');
  res.json({success:true,allowlist,counts:{total:rows.length,allowed,disallowed,invalid}});
 }catch(e:any){res.status(503).json({success:false,message:e.message||'Could not read SMS country allowlist.'});}
});
androidSimGatewayRouter.post('/country-allowlist',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const allowlist=await saveSmsCountryAllowlist(req.body,String((req as any).user?.userId||(req as any).user?.id||'admin'));res.setHeader('Cache-Control','no-store');res.json({success:true,allowlist});}
 catch(e:any){res.status(400).json({success:false,message:e.message||'Invalid SMS country allowlist.'});}
});
androidSimGatewayRouter.post('/pairing',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const code=crypto.randomBytes(4).toString('hex').toUpperCase(),expiresAt=new Date(Date.now()+600000).toISOString(),{devices}=await store();await devices.insertOne({label:String(req.body?.label||'Android SIM').slice(0,60),pairingCodeHash:hash(code),pairingExpiresAt:expiresAt,active:false,createdAt:new Date().toISOString()});res.setHeader('Cache-Control','no-store');res.json({success:true,pairingCode:code,expiresAt});}catch(e:any){res.status(503).json({success:false,message:e.message||'Pairing code creation failed.'});}
});
androidSimGatewayRouter.post('/device/pair',async(req,res)=>{
 try{
  const code=String(req.body?.pairingCode||'').toUpperCase(),{devices,settings}=await store();
  if(!/^[A-F0-9]{8}$/.test(code))return res.status(400).json({success:false,message:'Invalid pairing code.'});
  const now=new Date().toISOString(),codeHash=hash(code);
  const candidate=await devices.findOne({pairingCodeHash:codeHash,active:false,pairingExpiresAt:{$gt:now}});
  if(!candidate)return res.status(410).json({success:false,message:'Pairing code expired or already used.'});
  const token=crypto.randomBytes(32).toString('base64url');
  const paired=await devices.updateOne({_id:candidate._id,pairingCodeHash:codeHash,active:false,pairingExpiresAt:{$gt:now}},{$set:{tokenHash:hash(token),active:true,deviceName:String(req.body?.deviceName||'Android SIM').slice(0,60),pairedAt:now},$unset:{pairingCodeHash:'',pairingExpiresAt:''}});
  if(!paired.modifiedCount)return res.status(410).json({success:false,message:'Pairing code expired or already used.'});
  // The control document is the single authoritative active-device pointer.
  // Old paired apps are rejected immediately, and their records are marked inactive.
  await settings.updateOne({_id:'control'},{$set:{activeDeviceId:String(candidate._id),activeDeviceChangedAt:now,singleDeviceEnforcedAt:now}},{upsert:true});
  await devices.updateMany({_id:{$ne:candidate._id},active:true},{$set:{active:false,revokedAt:now,revocationReason:'Replaced by a newly paired SMS Gateway device'}});
  res.setHeader('Cache-Control','no-store');
  res.json({success:true,deviceToken:token,activeDeviceOnly:true});
 }catch(e:any){res.status(503).json({success:false,message:e.message||'Pairing failed.'});}
});
androidSimGatewayRouter.get('/device/next',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const control=await a.settings.findOne({_id:'control'});const smsPolicy=await getSmsOperationsPolicy();if(control?.paused===true||!smsPolicy.enabled){res.setHeader('Cache-Control','no-store');return res.json({success:true,paused:true,job:null});}const now=new Date().toISOString();const activeForDevice=await a.queue.findOne({status:'sending',deviceId:String(a.device._id),leaseUntil:{$gt:now}},{projection:{_id:1}});if(activeForDevice){res.setHeader('Cache-Control','no-store');return res.json({success:true,paused:false,job:null,waitingForSubmission:true});}await a.queue.updateMany({status:'sending',leaseUntil:{$lte:now},attempts:{$gte:3}},{$set:{status:'failed',completedAt:now,error:'Delivery lease expired after maximum attempts.'},$unset:{deviceId:'',leaseUntil:''}});const claimed=await a.queue.findOneAndUpdate({$or:[{status:'queued',scheduledAt:{$lte:now}},{status:'sending',leaseUntil:{$lte:now},attempts:{$lt:3}}]},{$set:{status:'sending',deviceId:String(a.device._id),claimedAt:now,leaseUntil:new Date(Date.now()+120000).toISOString()},$unset:{submissionPartCount:'',submissionPartIndexes:'',submissionFailed:'',submissionError:'',deliveryPartCount:'',deliveryPartIndexes:'',deliveryReceiptComplete:'',deliveryStatus:'',deliveryError:'',deliveryReportedAt:'',deliveredAt:''},$inc:{attempts:1}},{sort:{createdAt:1},returnDocument:'after'});const item=(claimed as any)?.value||claimed;if(item?._id)await recordStage(a.queue,item._id,'devicePolled');let deliverable:any=item;
if(item?._id){
 const allowlist=await getSmsCountryAllowlist();
 if(!isSmsCountryAllowed(item.to,allowlist.allowedCallingCodes)){
  const reason='Recipient country is blocked by the SMS country allowlist.';
  await a.queue.updateOne({_id:item._id,status:'sending',deviceId:String(a.device._id)},{$set:{status:'failed',completedAt:new Date().toISOString(),error:reason},$unset:{deviceId:'',leaseUntil:''}});
  await recordStage(a.queue,item._id,'countryAllowlistBlocked',{countryAllowlistBlocked:true});
  await reconcileBroadcastOutcome(item.broadcastDelivery,'Failed',undefined,reason);
  deliverable=null;
 }
}
res.setHeader('Cache-Control','no-store');res.json({success:true,job:deliverable?{id:String(deliverable._id),to:deliverable.to,message:deliverable.messageEncrypted?decryptSensitiveSmsPayload(deliverable.messageEncrypted,String(process.env.JWT_SECRET||process.env.AUTH_SECRET||process.env.ENCRYPTION_KEY||'')):deliverable.message}:null,countryAllowlistBlocked:Boolean(item&&!deliverable)});}catch(e:any){res.status(503).json({success:false,message:e.message||'Queue unavailable.'});}
});
androidSimGatewayRouter.post('/device/received',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const id=String(req.body?.jobId||'');if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});const filter={_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)};const row=await a.queue.findOne(filter);if(!row)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});if(!row.deviceReceivedAt)await recordStage(a.queue,new ObjectId(id),'deviceReceived',{deviceAppVersion:String(req.body?.appVersion||'').slice(0,30)});return res.json({success:true,stage:'device_received'});}catch(e:any){return res.status(503).json({success:false,message:e.message||'Could not acknowledge received SMS job.'});}
});
androidSimGatewayRouter.post('/device/submission-started',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const id=String(req.body?.jobId||'');if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});const filter={_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)};const row=await a.queue.findOne(filter);if(!row)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});if(!row.submissionStartedAt)await recordStage(a.queue,new ObjectId(id),'submissionStarted');return res.json({success:true,stage:'submission_started'});}catch(e:any){return res.status(503).json({success:false,message:e.message||'Could not record SMS submission start.'});}
});
androidSimGatewayRouter.post('/device/result',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const id=String(req.body?.jobId||'');if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});const ok=req.body?.success===true;const current=await a.queue.findOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)});if(!current)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});const retry= !ok && Number(current.attempts||0)<3;const r=await a.queue.updateOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)},{$set:{status:ok?'sent':retry?'queued':'failed',...(ok?{completedAt:new Date().toISOString(),providerMessageId:String(req.body?.providerMessageId||'').slice(0,120)}:{error:String(req.body?.error||'SMS send failed').slice(0,300),...(retry?{scheduledAt:new Date(Date.now()+Math.min(300000,Number(current.attempts||1)*30000)).toISOString(),lastRetryAt:new Date().toISOString()}:{completedAt:new Date().toISOString()})})},$unset:retry?{deviceId:'',leaseUntil:''}:{}});if(!r.modifiedCount)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});if(ok||!retry)await reconcileBroadcastOutcome(current.broadcastDelivery,ok?'Sent':'Failed',String(req.body?.providerMessageId||''),ok?undefined:String(req.body?.error||'Android SIM send failed'));const premium=current.premiumDelivery;if(premium&&typeof premium.eventId==='string'&&typeof premium.userId==='string'&&typeof premium.featureId==='string'&&(ok||!retry)){try{const {SubscriptionUsageRepository}=await import('../db/repositories/SubscriptionUsageRepository');await SubscriptionUsageRepository.logMessageDelivery({eventId:premium.eventId,userId:premium.userId,featureId:premium.featureId,channel:'sms',provider:'android-sim',status:ok?'SENT':'FAILED'});}catch(logError:any){console.error('[Android SIM Gateway] Subscription delivery log reconciliation failed:',logError?.message||logError);}}res.json({success:true});}catch(e:any){res.status(400).json({success:false,message:e.message||'Invalid result.'});}
});
/** Android's SMS_SENT callbacks are authoritative. Wait for every multipart segment before marking a message sent. */
androidSimGatewayRouter.post('/device/submission',async(req,res)=>{
 try{
  const a=await deviceAuth(req,res);if(!a)return;
  const id=String(req.body?.jobId||'');
  if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});
  const current=await a.queue.findOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)});
  if(!current)return res.status(409).json({success:false,message:'Job is not assigned to this device or is no longer awaiting submission.'});
  const partIndex=Math.max(0,Math.min(255,Number(req.body?.partIndex)||0));
  const partCount=Math.max(1,Math.min(256,Number(req.body?.partCount)||1));
  const ok=req.body?.success===true;
  const now=new Date().toISOString();
  await a.queue.updateOne(
   {_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)},
   {$addToSet:{submissionPartIndexes:partIndex},$set:{submissionPartCount:partCount,...(!ok?{submissionFailed:true,submissionError:String(req.body?.error||'Android rejected an SMS segment.').slice(0,300)}:{})}}
  );
  const progress=await a.queue.findOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)});
  if(!progress)return res.status(409).json({success:false,message:'SMS job changed before submission result was recorded.'});
  const receivedParts=Array.isArray(progress.submissionPartIndexes)?progress.submissionPartIndexes.length:0;
  if(receivedParts<partCount)return res.json({success:true,status:'sending',submittedParts:receivedParts,totalParts:partCount});
  const submissionOk=progress.submissionFailed!==true;
  const retry=!submissionOk&&Number(progress.attempts||0)<3;
  const update=submissionOk
   ? {$set:{status:'sent',completedAt:now,submissionAcceptedAt:now,deliveryStatus:progress.deliveryReceiptComplete===true?'delivered':String(progress.deliveryStatus||'pending'),...(progress.deliveryReceiptComplete===true?{deliveredAt:now}:{})},$unset:{leaseUntil:''}}
   : {$set:{status:retry?'queued':'failed',error:String(progress.submissionError||req.body?.error||'Android rejected one or more SMS segments.').slice(0,300),...(retry?{scheduledAt:new Date(Date.now()+Math.min(300000,Number(progress.attempts||1)*30000)).toISOString(),lastRetryAt:now}:{completedAt:now})},$unset:{deviceId:'',leaseUntil:'',submissionPartCount:'',submissionPartIndexes:'',submissionFailed:'',submissionError:'',deliveryPartCount:'',deliveryPartIndexes:'',deliveryReceiptComplete:'',deliveryStatus:'',deliveryError:'',deliveryReportedAt:'',deliveredAt:''}};
  const changed=await a.queue.updateOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)},update);
  if(changed.modifiedCount)await recordStage(a.queue,new ObjectId(id),submissionOk?'smsSubmissionAccepted':'smsSubmissionFailed');
  if(!changed.modifiedCount)return res.status(409).json({success:false,message:'SMS submission result was already finalized.'});
  if(submissionOk){
   const latest=await a.queue.findOne({_id:new ObjectId(id),status:'sent',deviceId:String(a.device._id)});
   if(latest?.deliveryReceiptComplete===true&&latest.deliveryStatus!=='delivered'){
    await a.queue.updateOne({_id:new ObjectId(id),status:'sent'},{$set:{deliveryStatus:'delivered',deliveredAt:now}});
    await recordStage(a.queue,new ObjectId(id),'carrierDelivered');
   }
  }
  if(submissionOk||!retry){
   const finalOutcome=(progress.deliveryStatus==='delivery_failed'||progress.deliveryStatus==='submission_failed')?'Failed':progress.deliveryReceiptComplete===true?'Delivered':submissionOk?'Sent':'Failed';
   await reconcileBroadcastOutcome(progress.broadcastDelivery,finalOutcome,undefined,finalOutcome==='Failed'?String(progress.deliveryError||req.body?.error||'Android SIM submission failed'):undefined);
  }
  const premium=progress.premiumDelivery;
  if(premium&&typeof premium.eventId==='string'&&typeof premium.userId==='string'&&typeof premium.featureId==='string'&&(submissionOk||!retry)){
   try{const {SubscriptionUsageRepository}=await import('../db/repositories/SubscriptionUsageRepository');await SubscriptionUsageRepository.logMessageDelivery({eventId:premium.eventId,userId:premium.userId,featureId:premium.featureId,channel:'sms',provider:'android-sim',status:submissionOk?'SENT':'FAILED'});}
   catch(error:any){console.error('[Android SIM Gateway] Subscription submission reconciliation failed:',error?.message||error);}
  }
  return res.json({success:true,status:submissionOk?'sent':retry?'queued':'failed'});
 }catch(e:any){return res.status(400).json({success:false,message:e.message||'Invalid SMS submission result.'});}
});

/** Carrier receipts can arrive before every multipart SMS_SENT callback; retain them while submission is still in progress. */
androidSimGatewayRouter.post('/device/delivery',async(req,res)=>{
 try{
  const a=await deviceAuth(req,res);if(!a)return;
  const id=String(req.body?.jobId||'');
  if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});
  const kind=String(req.body?.kind||'');
  if(!['delivered','delivery_failed','submission_failed'].includes(kind))return res.status(400).json({success:false,message:'Invalid delivery receipt.'});
  const filter={_id:new ObjectId(id),status:{$in:['sending','sent']},deviceId:String(a.device._id)};
  const row=await a.queue.findOne(filter);
  if(!row)return res.status(409).json({success:false,message:'SMS submission record not found for this device.'});
  const now=new Date().toISOString();
  if(kind==='delivery_failed'||kind==='submission_failed'){
   await a.queue.updateOne(filter,{$set:{deliveryStatus:kind,deliveryError:String(req.body?.error||'Android or carrier reported SMS failure.').slice(0,240),deliveryReportedAt:now}});
   await recordStage(a.queue,new ObjectId(id),kind==='delivery_failed'?'carrierDeliveryFailed':'androidSubmissionFailed');
   await reconcileBroadcastOutcome(row.broadcastDelivery,'Failed',undefined,String(req.body?.error||(kind==='delivery_failed'?'Carrier reported SMS delivery failure.':'Android reported SMS submission failure.')));
   return res.json({success:true,deliveryStatus:kind});
  }
  const partIndex=Math.max(0,Math.min(255,Number(req.body?.partIndex)||0));
  const partCount=Math.max(1,Math.min(256,Number(req.body?.partCount)||1));
  await a.queue.updateOne(filter,{$addToSet:{deliveryPartIndexes:partIndex},$set:{deliveryPartCount:partCount,deliveryReportedAt:now}});
  const updated=await a.queue.findOne(filter);
  if(!updated)return res.status(409).json({success:false,message:'SMS record changed while recording carrier receipt.'});
  const indexes=Array.isArray(updated.deliveryPartIndexes)?updated.deliveryPartIndexes:[];
  const delivered=indexes.length>=partCount;
  if(updated.status==='sending'){
   await a.queue.updateOne(filter,{$set:{deliveryStatus:'pending',deliveryReceiptComplete:delivered}});
   return res.json({success:true,deliveryStatus:'pending',receiptParts:indexes.length,totalParts:partCount});
  }
  await a.queue.updateOne(filter,{$set:{deliveryStatus:delivered?'delivered':'pending',...(delivered?{deliveredAt:now}:{})}});
  if(delivered){
   await recordStage(a.queue,new ObjectId(id),'carrierDelivered');
   await reconcileBroadcastOutcome(updated.broadcastDelivery,'Delivered',String(updated.providerMessageId||''));
  }
  res.json({success:true,deliveryStatus:delivered?'delivered':'pending'});
 }catch(e:any){res.status(400).json({success:false,message:e.message||'Delivery receipt rejected.'});}
});
androidSimGatewayRouter.post('/device/heartbeat',async(req,res)=>{const a=await deviceAuth(req,res);if(!a)return;await a.devices.updateOne({_id:a.device._id},{$set:{simReady:req.body?.simReady===true,batteryLevel:Math.max(0,Math.min(100,Number(req.body?.batteryLevel)||0)),appVersion:String(req.body?.appVersion||'').slice(0,30),lastSeenAt:new Date().toISOString()}});res.json({success:true});});
androidSimGatewayRouter.get('/queue',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const {queue}=await store();const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));const items=await queue.find({}).sort({createdAt:-1}).limit(limit).project({to:1,message:1,status:1,attempts:1,error:1,createdAt:1,completedAt:1,scheduledAt:1}).toArray();res.setHeader('Cache-Control','no-store');res.json({success:true,items});}catch(e:any){res.status(503).json({success:false,message:e.message||'Could not read queue.'});}
});
/** Read-only, privacy-filtered SMS history. Queue documents are retained after completion. */
androidSimGatewayRouter.get('/history',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{
  const {queue}=await store();
  const limit=Math.max(1,Math.min(200,Number(req.query.limit)||100));
  const status=String(req.query.status||'').trim().toLowerCase();
  const allowedStatuses=['queued','sending','sent','failed','cancelled'];
  const filter=status&&allowedStatuses.includes(status)?{status}:{};
  const rows=await queue.find(filter).sort({createdAt:-1}).limit(limit).project({
   to:1,message:1,messageEncrypted:1,status:1,submissionAcceptedAt:1,devicePolledAt:1,deviceReceivedAt:1,submissionStartedAt:1,queuedAt:1,stageEvents:1,deliveryStatus:1,deliveryError:1,deliveryReportedAt:1,attempts:1,error:1,createdAt:1,completedAt:1,scheduledAt:1,lastRetryAt:1,retriedAt:1,adminRetryReason:1,adminCompletedReason:1,providerMessageId:1
  }).toArray();
  const items=rows.map((row:any)=>({
   id:String(row._id),
   recipientMasked: (()=>{const digits=String(row.to||'').replace(/\D/g,'');return digits.length>=4?'***'+digits.slice(-4):'***';})(),
   messagePreview:row.messageEncrypted?'Sensitive message — content hidden':String(row.message||'').replace(/\b\d{4,8}\b/g,'••••').slice(0,120),
   status:String(row.status||'unknown'),
   timeline:Array.isArray(row.stageEvents)?row.stageEvents.slice(-40):[],
   queuedAt:row.queuedAt||row.createdAt||null,devicePolledAt:row.devicePolledAt||null,deviceReceivedAt:row.deviceReceivedAt||null,submissionStartedAt:row.submissionStartedAt||null,submissionAcceptedAt:row.submissionAcceptedAt||null,
   deliveryStatus:String(row.deliveryStatus||'pending'),
   deliveryError:row.deliveryError?String(row.deliveryError).slice(0,240):'',
   deliveryReportedAt:row.deliveryReportedAt||null,
   attempts:Number(row.attempts)||0,
   error:row.error?String(row.error).slice(0,240):'',
   createdAt:row.createdAt||null,
   completedAt:row.completedAt||null,
   scheduledAt:row.scheduledAt||null,
   lastRetryAt:row.lastRetryAt||row.retriedAt||null,
   adminRetryReason:row.adminRetryReason?String(row.adminRetryReason).slice(0,240):'',
   adminCompletedReason:row.adminCompletedReason?String(row.adminCompletedReason).slice(0,240):'',
   providerMessageId:row.providerMessageId?String(row.providerMessageId).slice(0,120):''
  }));
  res.setHeader('Cache-Control','private, no-store, no-cache, max-age=0, must-revalidate');
  return res.json({success:true,items});
 }catch(e:any){return res.status(503).json({success:false,message:e.message||'Could not read SMS delivery history.'});}
});

androidSimGatewayRouter.post('/queue/:id/retry',requireAdminPermission('settings.manage'),async(req,res)=>{
 let reservation:any=null;
 try{
  if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false,message:'Invalid queue id.'});
  const {queue}=await store(),id=new ObjectId(req.params.id),item=await queue.findOne({_id:id,status:'failed'});
  if(!item)return res.status(409).json({success:false,message:'Only failed SMS can be retried.'});
  const phone=normalizeSmsE164(item.to);
  if(!phone)return res.status(400).json({success:false,message:'The saved recipient number is invalid; edit or recreate this SMS.'});
  const allowlist=await getSmsCountryAllowlist();
  if(!isSmsCountryAllowed(phone,allowlist.allowedCallingCodes))return res.status(403).json({success:false,message:'This recipient country is not enabled in the SMS country allowlist.'});
  if(await isSmsNumberOptedOut(phone))return res.status(403).json({success:false,message:'This number has opted out of SMS and cannot be retried.'});
  const rate=await reserveSmsRateSlot();
  if(rate.ok === false)return res.status(429).json({success:false,message:rate.reason});
  reservation=rate.reservation;
  const r=await queue.updateOne({_id:id,status:'failed'},{$set:{status:'queued',scheduledAt:new Date().toISOString(),retriedAt:new Date().toISOString(),to:phone},$unset:{error:'',deviceId:'',leaseUntil:'',submissionPartCount:'',submissionPartIndexes:'',submissionFailed:'',submissionError:'',deliveryPartCount:'',deliveryPartIndexes:'',deliveryReceiptComplete:'',deliveryStatus:'',deliveryError:'',deliveryReportedAt:'',deliveredAt:''}});
  if(!r.modifiedCount){await releaseSmsRateSlot(reservation);reservation=null;return res.status(409).json({success:false,message:'SMS status changed before retry; refresh the queue.'});}
  reservation=null;
  res.json({success:true,message:'SMS queued for retry.'});
 }catch(e:any){
  if(reservation)await releaseSmsRateSlot(reservation).catch(()=>{});
  res.status(503).json({success:false,message:e.message||'Retry failed.'});
 }
});
androidSimGatewayRouter.post('/queue',requireAdminPermission('settings.manage'),async(req,res)=>{
 let reservation:any=null;
 try{
  const to=normalizeSmsE164(req.body?.to),message=String(req.body?.message||'').trim(),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,160);
  const scheduledDate=req.body?.scheduledAt?new Date(req.body.scheduledAt):new Date();
  if(!to)return res.status(400).json({success:false,message:'Use a valid international phone number, e.g. +923001234567.'});
  if(!message||message.length>1200)return res.status(400).json({success:false,message:'Message must be 1–1200 characters.'});
  if(Number.isNaN(scheduledDate.getTime()))return res.status(400).json({success:false,message:'Scheduled date is invalid.'});
  const allowlist=await getSmsCountryAllowlist();
  if(!isSmsCountryAllowed(to,allowlist.allowedCallingCodes))return res.status(403).json({success:false,message:'This recipient country is not enabled in the SMS country allowlist.'});
  if(await isSmsNumberOptedOut(to))return res.status(403).json({success:false,message:'This number has opted out of SMS and cannot receive messages.'});
  const {queue}=await store(),existing=await queue.findOne({idempotencyKey:key});
  if(existing)return res.json({success:true,duplicate:true,jobId:String(existing._id),status:existing.status});
  const rate=await reserveSmsRateSlot();
  if(rate.ok === false)return res.status(429).json({success:false,message:rate.reason});
  reservation=rate.reservation;
  try{
   const createdAt=new Date().toISOString();const result=await queue.insertOne({to,message,idempotencyKey:key,status:'queued',attempts:0,createdAt,queuedAt:createdAt,stageEvents:[{stage:'adminSubmitted',at:createdAt},{stage:'backendQueued',at:createdAt}],scheduledAt:scheduledDate.toISOString(),createdBy:String((req as any).user?.userId||(req as any).user?.id||'admin')});
   reservation=null;
   res.status(201).json({success:true,jobId:String(result.insertedId),status:'queued'});
  }catch(error:any){
   if(error?.code===11000){
    await releaseSmsRateSlot(reservation);reservation=null;
    const duplicate=await queue.findOne({idempotencyKey:key});
    if(duplicate)return res.json({success:true,duplicate:true,jobId:String(duplicate._id),status:duplicate.status});
   }
   throw error;
  }
 }catch(e:any){
  if(reservation)await releaseSmsRateSlot(reservation).catch(()=>{});
  res.status(503).json({success:false,message:e.message||'Could not queue SMS.'});
 }
});
androidSimGatewayRouter.post('/devices/:id/revoke',requireAdminPermission('settings.manage'),async(req,res)=>{try{if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false});const {devices}=await store();const r=await devices.updateOne({_id:new ObjectId(req.params.id)},{$set:{active:false,revokedAt:new Date().toISOString()},$unset:{tokenHash:''}});res.json({success:r.modifiedCount>0});}catch{res.status(400).json({success:false,message:'Invalid device.'});}});

androidSimGatewayRouter.post('/control',requireAdminPermission('settings.manage'),async(req,res)=>{try{const paused=req.body?.paused===true;const {settings}=await store();await settings.updateOne({_id:'control'},{$set:{paused,updatedAt:new Date().toISOString(),updatedBy:String((req as any).user?.userId||(req as any).user?.id||'admin')}},{upsert:true});res.setHeader('Cache-Control','no-store');res.json({success:true,paused});}catch(e:any){res.status(503).json({success:false,message:e.message||'Could not update gateway control.'});}});
/** Explicit administrator retry or resend. Sent rows require duplicate-risk confirmation because the carrier/recipient may already have received the original SMS. */
androidSimGatewayRouter.post('/queue/:id/retry-manual',requireAdminPermission('settings.manage'),async(req,res)=>{
 let reservation:any=null;
 try{
  if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false,message:'Invalid queue id.'});
  const {queue}=await store(),id=new ObjectId(req.params.id);
  const item=await queue.findOne({_id:id});
  if(!item)return res.status(404).json({success:false,message:'SMS history item not found.'});
  const isResend=item.status==='sent';
  if(item.status!=='failed'&&!isResend)return res.status(409).json({success:false,message:'Only failed or sent SMS can be retried or resent.'});
  if(isResend&&req.body?.confirmPossibleDuplicate!==true)return res.status(409).json({success:false,confirmationRequired:true,message:'This SMS was already sent. Confirm possible duplicate delivery before resending.'});
  const phone=normalizeSmsE164(item.to);
  if(!phone)return res.status(400).json({success:false,message:'The saved recipient number is invalid; recreate this SMS.'});
  const allowlist=await getSmsCountryAllowlist();
  if(!isSmsCountryAllowed(phone,allowlist.allowedCallingCodes))return res.status(403).json({success:false,message:'This recipient country is not enabled in the SMS country allowlist.'});
  if(await isSmsNumberOptedOut(phone))return res.status(403).json({success:false,message:'This number has opted out of SMS and cannot be retried.'});
  const rate=await reserveSmsRateSlot();
  if(rate.ok===false)return res.status(429).json({success:false,message:rate.reason});
  reservation=rate.reservation;
  const now=new Date().toISOString();
  const stageName=isResend?'adminManualResend':'adminManualRetry';
  const reasonText=isResend?'Resent by administrator (duplicate-delivery risk confirmed)':'Previously failed';
  const changed=await queue.updateOne({_id:id,status:item.status},{$set:{status:'queued',scheduledAt:now,retriedAt:now,lastRetryAt:now,to:phone,adminRetryRequested:true,adminRetryReason:reasonText},$push:{stageEvents:{$each:[{stage:stageName,at:now}],$slice:-40}},$unset:{error:'',deviceId:'',leaseUntil:'',submissionPartCount:'',submissionPartIndexes:'',submissionFailed:'',submissionError:'',deliveryPartCount:'',deliveryPartIndexes:'',deliveryReceiptComplete:'',deliveryStatus:'',deliveryError:'',deliveryReportedAt:'',deliveredAt:'',adminCompletedAt:'',adminCompletedReason:''}} as any);
  if(!changed.modifiedCount){await releaseSmsRateSlot(reservation);reservation=null;return res.status(409).json({success:false,message:'SMS status changed before retry. Refresh history.'});}
  reservation=null;
  return res.json({success:true,message:isResend?'SMS queued for resend. It will be sent by the normal queue worker.':'SMS queued for manual retry. It will be sent by the normal queue worker.'});
 }catch(e:any){if(reservation)await releaseSmsRateSlot(reservation).catch(()=>{});return res.status(503).json({success:false,message:e.message||'Manual retry failed.'});}
});
/** Mark an item complete without sending it again. Active transmission cannot be force-completed. */
androidSimGatewayRouter.post('/queue/:id/complete',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{
  if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false,message:'Invalid queue id.'});
  const {queue}=await store(),id=new ObjectId(req.params.id),item=await queue.findOne({_id:id});
  if(!item)return res.status(404).json({success:false,message:'SMS history item not found.'});
  if(item.status==='sending')return res.status(409).json({success:false,message:'This SMS is currently being submitted. Wait for the handset result, then refresh history.'});
  if(item.status==='cancelled'||item.deliveryStatus==='admin_completed')return res.json({success:true,message:'SMS is already completed.'});
  const now=new Date().toISOString();
  const queued=item.status==='queued';
  const update=await queue.updateOne({_id:id,status:item.status},{$set:{...(queued?{status:'cancelled',cancelledAt:now}:{deliveryStatus:'admin_completed',adminCompletedAt:now}),adminCompletedReason:String(req.body?.reason||'Completed manually by administrator').slice(0,240)},$push:{stageEvents:{$each:[{stage:'adminMarkedComplete',at:now}],$slice:-40}},$unset:queued?{scheduledAt:''}:{}} as any);
  if(!update.modifiedCount)return res.status(409).json({success:false,message:'SMS status changed before completion. Refresh history.'});
  if(item.broadcastDelivery?.campaignId&&item.broadcastDelivery?.subscriberId){
   await reconcileBroadcastOutcome(item.broadcastDelivery,'Failed',undefined,'Administrator marked SMS complete without retrying.');
  }
  return res.json({success:true,message:'SMS marked complete. It will not be sent again.'});
 }catch(e:any){return res.status(503).json({success:false,message:e.message||'Could not complete SMS.'});}
});
androidSimGatewayRouter.post('/queue/:id/cancel',requireAdminPermission('settings.manage'),async(req,res)=>{try{if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false,message:'Invalid queue id.'});const {queue}=await store();const id=new ObjectId(req.params.id);const item=await queue.findOne({_id:id,status:'queued'});if(!item)return res.json({success:false,message:'Only queued SMS can be cancelled.'});const r=await queue.updateOne({_id:id,status:'queued'},{$set:{status:'cancelled',cancelledAt:new Date().toISOString()},$unset:{scheduledAt:''}});if(r.modifiedCount){const broadcast=item.broadcastDelivery;if(broadcast?.campaignId&&broadcast?.subscriberId){try{await BroadcastRecipientRepository.recordProviderOutcome({campaignId:String(broadcast.campaignId),subscriberId:String(broadcast.subscriberId),channel:'SMS',outcome:'Skipped',failureReason:'SMS cancelled by administrator before dispatch.'});}catch(err:any){console.error('[Android SIM Gateway] Could not reconcile cancelled broadcast:',err?.message||err);}}const premium=item.premiumDelivery;if(premium?.eventId&&premium?.userId&&premium?.featureId){try{const {SubscriptionUsageRepository}=await import('../db/repositories/SubscriptionUsageRepository');await SubscriptionUsageRepository.logMessageDelivery({eventId:String(premium.eventId),userId:String(premium.userId),featureId:String(premium.featureId),channel:'sms',provider:'android-sim',status:'FAILED'});}catch(err:any){console.error('[Android SIM Gateway] Could not reconcile cancelled subscription SMS:',err?.message||err);}}}res.json({success:r.modifiedCount>0,message:r.modifiedCount?'Queued SMS cancelled.':'Only queued SMS can be cancelled.'});}catch(e:any){res.status(503).json({success:false,message:e.message||'Cancel failed.'});}});
