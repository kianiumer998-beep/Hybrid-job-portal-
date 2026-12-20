import crypto from 'crypto';
import { makeWASocket, BufferJSON, initAuthCreds, makeCacheableSignalKeyStore, DisconnectReason } from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { getMongoDb } from '../db/mongodb';
import { encryptSensitiveSmsPayload, decryptSensitiveSmsPayload } from './phoneOtpSecurity';
const AUTH_COLLECTION='whatsapp_qr_auth', CONTROL_COLLECTION='whatsapp_qr_gateway_control', LEASE_KEY='primary', INSTANCE_ID=crypto.randomUUID(), LEASE_MS=45_000;
type GatewayStatus='disconnected'|'connecting'|'qr_pending'|'connected'|'error';
let socket:any=null, status:GatewayStatus='disconnected', qrDataUrl:string|null=null, connectedNumber:string|null=null, lastError:string|null=null, qrUpdatedAt:string|null=null, lastConnectedAt:string|null=null, leaseTimer:ReturnType<typeof setInterval>|null=null, starting:Promise<void>|null=null, restartTimer:ReturnType<typeof setTimeout>|null=null, manualDisconnect=false, restartCount=0;

// Detailed diagnostics go to Render logs only. Never log QR payloads, auth credentials, message bodies, or full phone numbers.
function safeDiagnosticError(error:any){
 const rawMessage=String(error?.message||error||'Unknown error');
 const message=rawMessage
  .replace(/(https?:\/\/\S+)/gi,'[url-redacted]')
  .replace(/\b\\d{8,15}\b/g,'[number-redacted]')
  .replace(/(token|secret|password|authorization|cookie)(\s*[:=]\s*)[^\s,;]+/gi,'$1$2[redacted]')
  .slice(0,1000);
 const rawStack=typeof error?.stack==='string'?error.stack:'';
 const stack=rawStack.split('\n').slice(0,8).map((line:string)=>line.replace(/\b\\d{8,15}\b/g,'[number-redacted]').slice(0,300));
 return {name:String(error?.name||'Error').slice(0,100),message, ...(stack.length?{stack}:{})};
}
function logQrDiagnostic(event:string,details:Record<string,unknown>={}){
 console.error('[WhatsApp QR Gateway]',JSON.stringify({event,at:new Date().toISOString(),instanceId:INSTANCE_ID,...details}));
}
function clearRestartTimer(){if(restartTimer){clearTimeout(restartTimer);restartTimer=null;}}
function encryptionSecret(){const secret=String(process.env.JWT_SECRET||process.env.AUTH_SECRET||process.env.ENCRYPTION_KEY||'');if(secret.length<32)throw new Error('Set JWT_SECRET, AUTH_SECRET, or ENCRYPTION_KEY (minimum 32 characters) to encrypt WhatsApp session credentials.');return secret;}
function encode(value:unknown){return encryptSensitiveSmsPayload(JSON.stringify(value,BufferJSON.replacer),encryptionSecret());}
function decode(value:any):any{return JSON.parse(decryptSensitiveSmsPayload(value,encryptionSecret()),BufferJSON.reviver);}
async function authState(){
 const db=await getMongoDb(),collection=db.collection(AUTH_COLLECTION);
 await collection.createIndex({kind:1},{unique:true,partialFilterExpression:{kind:'creds'}});
 await collection.createIndex({kind:1,type:1,id:1},{unique:true,partialFilterExpression:{kind:'key'}});
 const stored=await collection.findOne({kind:'creds'}),creds=stored?.payload?decode(stored.payload):initAuthCreds();
 const keys={get:async(type:string,ids:string[])=>{const rows=await collection.find({kind:'key',type,id:{$in:ids}}).toArray(),result:Record<string,any>={};for(const row of rows)result[row.id]=decode(row.payload);return result;},set:async(data:Record<string,Record<string,any>>)=>{const ops:any[]=[];for(const [type,entries] of Object.entries(data))for(const [id,value] of Object.entries(entries)){if(value==null)ops.push({deleteOne:{filter:{kind:'key',type,id}}});else ops.push({updateOne:{filter:{kind:'key',type,id},update:{$set:{kind:'key',type,id,payload:encode(value),updatedAt:new Date()}},upsert:true}});}if(ops.length)await collection.bulkWrite(ops,{ordered:false});}};
 return {state:{creds,keys:makeCacheableSignalKeyStore(keys as any,pino({level:'silent'}))},saveCreds:async()=>collection.updateOne({kind:'creds'},{$set:{kind:'creds',payload:encode(creds),updatedAt:new Date()}},{upsert:true})};
}
async function acquireLease(){const db=await getMongoDb(),control=db.collection(CONTROL_COLLECTION);await control.createIndex({key:1},{unique:true});const now=new Date();try{const result=await control.findOneAndUpdate({key:LEASE_KEY,$or:[{owner:INSTANCE_ID},{expiresAt:{$lt:now}},{expiresAt:{$exists:false}}]},{$set:{key:LEASE_KEY,owner:INSTANCE_ID,expiresAt:new Date(Date.now()+LEASE_MS),updatedAt:now}},{upsert:true,returnDocument:'after'});return (result as any)?.owner===INSTANCE_ID||(result as any)?.value?.owner===INSTANCE_ID;}catch(error:any){logQrDiagnostic('lease_acquire_failed',{error:safeDiagnosticError(error)});return false;}}
async function releaseLease(){if(leaseTimer)clearInterval(leaseTimer);leaseTimer=null;try{const db=await getMongoDb();await db.collection(CONTROL_COLLECTION).deleteOne({key:LEASE_KEY,owner:INSTANCE_ID});}catch(error:any){logQrDiagnostic('lease_release_failed',{error:safeDiagnosticError(error)});lastError='Could not release WhatsApp session lease.';}}
async function renewLease(){const db=await getMongoDb(),result=await db.collection(CONTROL_COLLECTION).updateOne({key:LEASE_KEY,owner:INSTANCE_ID},{$set:{expiresAt:new Date(Date.now()+LEASE_MS),updatedAt:new Date()}});if(!result.matchedCount){logQrDiagnostic('lease_ownership_lost');if(socket){try{socket.end(undefined);}catch{}socket=null;}status='error';lastError='WhatsApp session ownership was lost. Reconnect from the admin panel.';await releaseLease();}}
export function getWhatsAppQrGatewayStatus(){return {status,qrDataUrl,connectedNumber,lastError,qrUpdatedAt,lastConnectedAt,provider:'qr-gateway' as const};}
async function connectSocket(){
 logQrDiagnostic('socket_connect_start',{restartCount});
 const auth=await authState();
 logQrDiagnostic('auth_state_ready');
 const wa=makeWASocket({auth:auth.state,printQRInTerminal:false,logger:pino({level:'silent'}),browser:['Hybrid Job Portal','Chrome','1.0.0'],markOnlineOnConnect:false});
 socket=wa;
 wa.ev.on('creds.update',()=>{void auth.saveCreds().catch((e:any)=>{logQrDiagnostic('credentials_persist_failed',{error:safeDiagnosticError(e)});lastError='Could not persist WhatsApp session credentials.';});});
 wa.ev.on('connection.update',async(update:any)=>{
  if(socket!==wa)return;
  if(update.qr){
   logQrDiagnostic('qr_received',{connection:update.connection||null,isNewLogin:Boolean(update.isNewLogin)});
   try{
    qrDataUrl=await QRCode.toDataURL(update.qr,{width:280,margin:2});
    qrUpdatedAt=new Date().toISOString();
    status='qr_pending';
    lastError=null;
    logQrDiagnostic('qr_rendered',{qrUpdatedAt});
   }catch(e:any){
    logQrDiagnostic('qr_render_failed',{error:safeDiagnosticError(e)});
    lastError='Could not render WhatsApp QR code.';
   }
  }
  if(update.connection==='open'){
   logQrDiagnostic('connection_open',{hasUser:Boolean(wa.user),platform:wa.user?.platform||null});
   status='connected';
   qrDataUrl=null;
   qrUpdatedAt=null;
   connectedNumber=String(wa.user?.id||'').split(':')[0]||null;
   lastConnectedAt=new Date().toISOString();
   lastError=null;
   restartCount=0;
  }
  if(update.connection==='close'){
   const closeError=update.lastDisconnect?.error;
   const closeCode=closeError?.output?.statusCode??closeError?.statusCode??null;
   logQrDiagnostic('connection_closed',{code:closeCode,disconnectReason:closeCode===DisconnectReason.restartRequired?'restart_required':closeCode===DisconnectReason.loggedOut?'logged_out':'other',error:closeError?safeDiagnosticError(closeError):null,willRestart:closeCode===DisconnectReason.restartRequired&&restartCount<2,manualDisconnect});
   socket=null;
   if(manualDisconnect)return;
   const code=update.lastDisconnect?.error?.output?.statusCode;
   // WhatsApp normally closes with restartRequired (515) immediately after QR scan; reconnect once with saved creds.
   if(code===DisconnectReason.restartRequired&&restartCount<2){
    restartCount+=1;
    status='connecting';
    qrDataUrl=null;
    qrUpdatedAt=null;
    lastError=null;
    clearRestartTimer();
    logQrDiagnostic('pairing_restart_scheduled',{restartCount,delayMs:1000});\n    logQrDiagnostic('pairing_restart_scheduled',{restartCount,delayMs:1000});
    restartTimer=setTimeout(()=>{
     restartTimer=null;
     if(manualDisconnect)return;
     void connectSocket().catch(async(err:any)=>{
      await releaseLease();
      status='error';
      qrDataUrl=null;
      qrUpdatedAt=null;
      connectedNumber=null;
      logQrDiagnostic('pairing_restart_failed',{error:safeDiagnosticError(err)});\n      logQrDiagnostic('pairing_restart_failed',{error:safeDiagnosticError(err)});
      lastError='Could not complete WhatsApp pairing reconnect. Check Render logs.';
     });
    },1000);
    return;
   }
   status=code===DisconnectReason.loggedOut?'disconnected':'error';
   qrDataUrl=null;
   qrUpdatedAt=null;
   connectedNumber=null;
   lastError=code===DisconnectReason.loggedOut
    ?'WhatsApp session logged out. Clear the saved session and pair again.'
    :'WhatsApp connection closed. Click Start / Get QR to reconnect.';
   await releaseLease();
  }
 });
}
export async function startWhatsAppQrGateway():Promise<void>{
 if(status==='connected'||status==='connecting'||status==='qr_pending')return;
 if(starting)return starting;
 clearRestartTimer();
 manualDisconnect=false;
 restartCount=0;
 starting=(async()=>{
  encryptionSecret();
  if(!(await acquireLease()))throw new Error('Another application instance currently owns the WhatsApp QR session. Try again shortly.');
  if(leaseTimer)clearInterval(leaseTimer);
  leaseTimer=setInterval(()=>{void renewLease().catch((error:any)=>{logQrDiagnostic('lease_renew_failed',{error:safeDiagnosticError(error)});});},15_000);
  status='connecting';
  qrDataUrl=null;
  qrUpdatedAt=null;
  lastError=null;
  await connectSocket();
 })().catch(async(e:any)=>{
  const failedSocket=socket;
  socket=null;
  if(failedSocket){try{failedSocket.end(undefined);}catch{}}
  await releaseLease();
  logQrDiagnostic('gateway_start_failed',{error:safeDiagnosticError(e)});
  status='error';
  qrDataUrl=null;
  qrUpdatedAt=null;
  connectedNumber=null;
  lastError='Could not start WhatsApp QR gateway. Check Render logs for the diagnostic reason.';
  throw e;
 }).finally(()=>{starting=null;});
 return starting;
}
export async function sendWhatsAppViaQr(to:string,message:string):Promise<{messageId:string}>{if(status!=='connected'||!socket)throw new Error('WhatsApp QR gateway is not connected.');const digits=String(to||'').replace(/\D/g,'');if(digits.length<8||digits.length>15)throw new Error('Recipient phone number is invalid.');const result=await socket.sendMessage(digits+'@s.whatsapp.net',{text:String(message||'').slice(0,4000)});return {messageId:String(result?.key?.id||'')};}
export async function disconnectWhatsAppQrGateway(clearSession=false):Promise<void>{
 manualDisconnect=true;
 restartCount=0;
 clearRestartTimer();
 const current=socket;
 socket=null;
 status='disconnected';
 qrDataUrl=null;
 qrUpdatedAt=null;
 connectedNumber=null;
 if(current){try{if(clearSession)await current.logout();else current.end(undefined);}catch(error:any){logQrDiagnostic('disconnect_failed',{clearSession,error:safeDiagnosticError(error)});}}
 await releaseLease();
 if(clearSession){const db=await getMongoDb();await db.collection(AUTH_COLLECTION).deleteMany({});lastConnectedAt=null;}
 lastError=null;
}