import { Router } from 'express';
import crypto from 'crypto';
import { ObjectId } from 'mongodb';
import { getMongoDb } from '../db/mongodb';
import { requireAdminPermission } from '../auth/authManager';

export const androidSimGatewayRouter = Router();
const DEVICES = 'android_sms_devices', QUEUE = 'android_sms_queue';
const hash = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
async function store() {
 const db = await getMongoDb(), devices = db.collection(DEVICES), queue = db.collection(QUEUE);
 await Promise.all([devices.createIndex({tokenHash:1},{unique:true}), queue.createIndex({status:1,createdAt:1}), queue.createIndex({idempotencyKey:1},{unique:true,sparse:true})]);
 return {devices,queue};
}
async function deviceAuth(req:any,res:any) {
 const token=String(req.headers['x-device-token']||'');
 if(token.length<32){res.status(401).json({success:false,message:'Device token required.'});return null;}
 const {devices,queue}=await store(), device=await devices.findOne({tokenHash:hash(token),active:true});
 if(!device){res.status(401).json({success:false,message:'Invalid or revoked device.'});return null;}
 await devices.updateOne({_id:device._id},{$set:{lastSeenAt:new Date().toISOString()}});
 return {devices,queue,device};
}
androidSimGatewayRouter.get('/status',requireAdminPermission('settings.manage'),async(_req,res)=>{
 try{const {devices,queue}=await store();const [list,queued,sending,sent,failed]=await Promise.all([devices.find({},{projection:{tokenHash:0,pairingCodeHash:0}}).sort({createdAt:-1}).limit(30).toArray(),queue.countDocuments({status:'queued'}),queue.countDocuments({status:'sending'}),queue.countDocuments({status:'sent'}),queue.countDocuments({status:'failed'})]);res.setHeader('Cache-Control','no-store');res.json({success:true,devices:list,queue:{queued,sending,sent,failed}});}catch(e:any){res.status(503).json({success:false,message:e.message||'Gateway unavailable.'});}
});
androidSimGatewayRouter.post('/pairing',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const code=crypto.randomBytes(4).toString('hex').toUpperCase(),expiresAt=new Date(Date.now()+600000).toISOString(),{devices}=await store();await devices.insertOne({label:String(req.body?.label||'Android SIM').slice(0,60),pairingCodeHash:hash(code),pairingExpiresAt:expiresAt,active:false,createdAt:new Date().toISOString()});res.setHeader('Cache-Control','no-store');res.json({success:true,pairingCode:code,expiresAt});}catch(e:any){res.status(503).json({success:false,message:e.message||'Pairing code creation failed.'});}
});
androidSimGatewayRouter.post('/device/pair',async(req,res)=>{
 try{const code=String(req.body?.pairingCode||'').toUpperCase(),{devices}=await store();if(!/^[A-F0-9]{8}$/.test(code))return res.status(400).json({success:false,message:'Invalid pairing code.'});const d=await devices.findOne({pairingCodeHash:hash(code),active:false,pairingExpiresAt:{$gt:new Date().toISOString()}});if(!d)return res.status(410).json({success:false,message:'Pairing code expired or already used.'});const token=crypto.randomBytes(32).toString('base64url');await devices.updateOne({_id:d._id},{$set:{tokenHash:hash(token),active:true,deviceName:String(req.body?.deviceName||'Android SIM').slice(0,60),pairedAt:new Date().toISOString()},$unset:{pairingCodeHash:'',pairingExpiresAt:''}});res.setHeader('Cache-Control','no-store');res.json({success:true,deviceToken:token});}catch(e:any){res.status(503).json({success:false,message:e.message||'Pairing failed.'});}
});
androidSimGatewayRouter.get('/device/next',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const now=new Date().toISOString();const claimed=await a.queue.findOneAndUpdate({$or:[{status:'queued',scheduledAt:{$lte:now}},{status:'sending',leaseUntil:{$lte:now},attempts:{$lt:3}}]},{$set:{status:'sending',deviceId:String(a.device._id),claimedAt:now,leaseUntil:new Date(Date.now()+120000).toISOString()},$inc:{attempts:1}},{sort:{createdAt:1},returnDocument:'after'});const item=(claimed as any)?.value||claimed;res.setHeader('Cache-Control','no-store');res.json({success:true,job:item?{id:String(item._id),to:item.to,message:item.message}:null});}catch(e:any){res.status(503).json({success:false,message:e.message||'Queue unavailable.'});}
});
androidSimGatewayRouter.post('/device/result',async(req,res)=>{
 try{const a=await deviceAuth(req,res);if(!a)return;const id=String(req.body?.jobId||'');if(!ObjectId.isValid(id))return res.status(400).json({success:false,message:'Invalid job id.'});const ok=req.body?.success===true;const current=await a.queue.findOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)});if(!current)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});const retry= !ok && Number(current.attempts||0)<3;const r=await a.queue.updateOne({_id:new ObjectId(id),status:'sending',deviceId:String(a.device._id)},{$set:{status:ok?'sent':retry?'queued':'failed',...(ok?{completedAt:new Date().toISOString(),providerMessageId:String(req.body?.providerMessageId||'').slice(0,120)}:{error:String(req.body?.error||'SMS send failed').slice(0,300),...(retry?{scheduledAt:new Date(Date.now()+Math.min(300000,Number(current.attempts||1)*30000)).toISOString(),lastRetryAt:new Date().toISOString()}:{completedAt:new Date().toISOString()})})},$unset:retry?{deviceId:'',leaseUntil:''}:{}});if(!r.modifiedCount)return res.status(409).json({success:false,message:'Job is not assigned to this device.'});res.json({success:true});}catch(e:any){res.status(400).json({success:false,message:e.message||'Invalid result.'});}
});
androidSimGatewayRouter.post('/device/heartbeat',async(req,res)=>{const a=await deviceAuth(req,res);if(!a)return;await a.devices.updateOne({_id:a.device._id},{$set:{simReady:req.body?.simReady===true,batteryLevel:Math.max(0,Math.min(100,Number(req.body?.batteryLevel)||0)),appVersion:String(req.body?.appVersion||'').slice(0,30),lastSeenAt:new Date().toISOString()}});res.json({success:true});});
androidSimGatewayRouter.get('/queue',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const {queue}=await store();const limit=Math.max(1,Math.min(100,Number(req.query.limit)||50));const items=await queue.find({}).sort({createdAt:-1}).limit(limit).project({to:1,message:1,status:1,attempts:1,error:1,createdAt:1,completedAt:1,scheduledAt:1}).toArray();res.setHeader('Cache-Control','no-store');res.json({success:true,items});}catch(e:any){res.status(503).json({success:false,message:e.message||'Could not read queue.'});}
});
androidSimGatewayRouter.post('/queue/:id/retry',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false,message:'Invalid queue id.'});const {queue}=await store();const r=await queue.updateOne({_id:new ObjectId(req.params.id),status:'failed'},{$set:{status:'queued',scheduledAt:new Date().toISOString(),retriedAt:new Date().toISOString()},$unset:{error:'',deviceId:'',leaseUntil:''}});res.json({success:r.modifiedCount>0,message:r.modifiedCount?'SMS queued for retry.':'Only failed items can be retried.'});}catch(e:any){res.status(503).json({success:false,message:e.message||'Retry failed.'});}
});
androidSimGatewayRouter.post('/queue',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{const to=String(req.body?.to||'').replace(/[^0-9+]/g,''),message=String(req.body?.message||'').trim(),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,160),scheduledAt=req.body?.scheduledAt?new Date(req.body.scheduledAt).toISOString():new Date().toISOString();if(!/^\+?[1-9][0-9]{7,14}$/.test(to))return res.status(400).json({success:false,message:'Use an international phone number.'});if(!message||message.length>1200)return res.status(400).json({success:false,message:'Message must be 1–1200 characters.'});const {queue}=await store(),existing=await queue.findOne({idempotencyKey:key});if(existing)return res.json({success:true,duplicate:true,jobId:String(existing._id)});const result=await queue.insertOne({to,message,idempotencyKey:key,status:'queued',attempts:0,createdAt:new Date().toISOString(),scheduledAt,createdBy:String(req.user?.userId||req.user?.id||'admin')});res.status(201).json({success:true,jobId:String(result.insertedId),status:'queued'});}catch(e:any){res.status(503).json({success:false,message:e.message||'Could not queue SMS.'});}
});
androidSimGatewayRouter.post('/devices/:id/revoke',requireAdminPermission('settings.manage'),async(req,res)=>{try{if(!ObjectId.isValid(req.params.id))return res.status(400).json({success:false});const {devices}=await store();const r=await devices.updateOne({_id:new ObjectId(req.params.id)},{$set:{active:false,revokedAt:new Date().toISOString()},$unset:{tokenHash:''}});res.json({success:r.modifiedCount>0});}catch{res.status(400).json({success:false,message:'Invalid device.'});}});
