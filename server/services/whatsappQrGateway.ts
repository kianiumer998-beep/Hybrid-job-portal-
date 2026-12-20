import crypto from 'crypto';
import { makeWASocket, BufferJSON, initAuthCreds, makeCacheableSignalKeyStore, DisconnectReason } from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { getMongoDb } from '../db/mongodb';
import { encryptSensitiveSmsPayload, decryptSensitiveSmsPayload } from './phoneOtpSecurity';
const AUTH_COLLECTION='whatsapp_qr_auth', CONTROL_COLLECTION='whatsapp_qr_gateway_control', LEASE_KEY='primary', INSTANCE_ID=crypto.randomUUID(), LEASE_MS=45_000;
type GatewayStatus='disconnected'|'connecting'|'qr_pending'|'connected'|'error';
let socket:any=null, status:GatewayStatus='disconnected', qrDataUrl:string|null=null, connectedNumber:string|null=null, lastError:string|null=null, qrUpdatedAt:string|null=null, lastConnectedAt:string|null=null, leaseTimer:ReturnType<typeof setInterval>|null=null, starting:Promise<void>|null=null, restartTimer:ReturnType<typeof setTimeout>|null=null, manualDisconnect=false, restartCount=0, reauthRequired=false, socketConnectPromise:Promise<void>|null=null;

// Detailed diagnostics go to Render logs only. Never log QR payloads, auth credentials, message bodies, or full phone numbers.
function safeDiagnosticError(error:any){
 const rawMessage=String(error?.message||error||'Unknown error');
 const message=rawMessage
  .replace(/(https?:\/\/\S+)/gi,'[url-redacted]')
  .replace(/\b\d{8,15}\b/g,'[number-redacted]')
  .replace(/(token|secret|password|authorization|cookie)(\s*[:=]\s*)[^\s,;]+/gi,'$1$2[redacted]')
  .slice(0,1000);
 const rawStack=typeof error?.stack==='string'?error.stack:'';
 const stack=rawStack.split('\n').slice(0,8).map((line:string)=>line.replace(/\b\d{8,15}\b/g,'[number-redacted]').slice(0,300));
 const providerErrorCode=typeof error?.data==='number'&&Number.isFinite(error.data)?error.data:undefined;
 const statusCode=Number(error?.output?.statusCode||error?.statusCode)||undefined;
 return {name:String(error?.name||'Error').slice(0,100),message,...(providerErrorCode!==undefined?{providerErrorCode}:{}),...(statusCode?{statusCode}:{}),...(stack.length?{stack}:{})};
}
function logQrDiagnostic(event:string,details:Record<string,unknown>={}){
 console.error('[WhatsApp QR Gateway]',JSON.stringify({event,at:new Date().toISOString(),instanceId:INSTANCE_ID,...details}));
}
const WA_WEB_VERSION_URL='https://web.whatsapp.com/sw.js';
const WA_WEB_VERSION_CACHE_MS=30*60*1000;
let cachedWaWebVersion:{version:[number,number,number];fetchedAt:number}|null=null;
let activeWaWebVersion:[number,number,number]|null=null;
let versionRetryUsed=false;

// WhatsApp returns 405 when the client revision advertised during the handshake is too old.
export function parseWhatsAppWebVersion(source:string):[number,number,number]|null{
 const match=String(source||'').match(/\\?["']?client_revision\\?["']?\s*:\s*\\?["']?(\d{6,})["']?/i);
 if(!match)return null;
 const revision=Number(match[1]);
 return Number.isSafeInteger(revision)&&revision>0?[2,3000,revision]:null;
}
async function resolveWhatsAppWebVersion(forceRefresh=false):Promise<[number,number,number]|null>{
 if(!forceRefresh&&cachedWaWebVersion&&Date.now()-cachedWaWebVersion.fetchedAt<WA_WEB_VERSION_CACHE_MS)return cachedWaWebVersion.version;
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),10_000);
 try{
  const response=await fetch(WA_WEB_VERSION_URL,{method:'GET',redirect:'follow',signal:controller.signal,headers:{
   'accept':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
   'accept-language':'en-US,en;q=0.9','cache-control':'no-cache',
   'sec-fetch-dest':'document','sec-fetch-mode':'navigate','sec-fetch-site':'none',
   'upgrade-insecure-requests':'1',
   'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  }});
  if(!response.ok)throw new Error(`WhatsApp Web version endpoint returned HTTP ${response.status}.`);
  const version=parseWhatsAppWebVersion(await response.text());
  if(!version)throw new Error('WhatsApp Web client_revision was not found in sw.js.');
  cachedWaWebVersion={version,fetchedAt:Date.now()};
  logQrDiagnostic('wa_version_resolved',{version:version.join('.'),source:'whatsapp_sw_js',cached:false});
  return version;
 }catch(error:any){
  logQrDiagnostic('wa_version_fetch_failed',{error:safeDiagnosticError(error),hasCachedVersion:Boolean(cachedWaWebVersion)});
  return cachedWaWebVersion?.version||null;
 }finally{clearTimeout(timeout);}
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
async function acquireLease(){
 const db=await getMongoDb(),control=db.collection(CONTROL_COLLECTION);
 await control.createIndex({key:1},{unique:true});
 const now=new Date();
 try{
  // Seed the singleton row separately. Never upsert against an ownership filter:
  // an existing but currently-owned row would fail the filter and race into E11000.
  try{
   await control.updateOne({key:LEASE_KEY},{$setOnInsert:{key:LEASE_KEY,owner:null,expiresAt:new Date(0),createdAt:now,updatedAt:now}},{upsert:true});
  }catch(seedError:any){
   if(seedError?.code!==11000)throw seedError;
  }
  const result=await control.findOneAndUpdate(
   {key:LEASE_KEY,$or:[{owner:INSTANCE_ID},{owner:null},{expiresAt:{$lt:now}},{expiresAt:{$exists:false}}]},
   {$set:{owner:INSTANCE_ID,expiresAt:new Date(Date.now()+LEASE_MS),updatedAt:now}},
   {returnDocument:'after'}
  );
  const owner=(result as any)?.owner||(result as any)?.value?.owner;
  if(owner===INSTANCE_ID)return true;
  logQrDiagnostic('lease_owned_by_other_instance');
  return false;
 }catch(error:any){
  logQrDiagnostic('lease_acquire_failed',{error:safeDiagnosticError(error)});
  return false;
 }
}
async function releaseLease(){if(leaseTimer)clearInterval(leaseTimer);leaseTimer=null;try{const db=await getMongoDb();await db.collection(CONTROL_COLLECTION).deleteOne({key:LEASE_KEY,owner:INSTANCE_ID});}catch(error:any){logQrDiagnostic('lease_release_failed',{error:safeDiagnosticError(error)});lastError='Could not release WhatsApp session lease.';}}
async function renewLease(){const db=await getMongoDb(),result=await db.collection(CONTROL_COLLECTION).updateOne({key:LEASE_KEY,owner:INSTANCE_ID},{$set:{expiresAt:new Date(Date.now()+LEASE_MS),updatedAt:new Date()}});if(!result.matchedCount){logQrDiagnostic('lease_ownership_lost');if(socket){try{socket.end(undefined);}catch{}socket=null;}status='error';lastError='WhatsApp session ownership was lost. Reconnect from the admin panel.';await releaseLease();}}
export function getWhatsAppQrGatewayStatus(){return {status,qrDataUrl,connectedNumber,lastError,qrUpdatedAt,lastConnectedAt,provider:'qr-gateway' as const};}
export function shouldAutoStartWhatsAppQrGateway(preference:any):boolean{return preference?.enabled!==false&&preference?.reauthRequired!==true;}
export async function isWhatsAppQrGatewayAutoStartAllowed():Promise<boolean>{
 const db=await getMongoDb();
 const preference=await db.collection(CONTROL_COLLECTION).findOne({_id:'admin-preference'} as any);
 reauthRequired=preference?.reauthRequired===true;
 return shouldAutoStartWhatsAppQrGateway(preference);
}
async function connectSocketInternal(){
 logQrDiagnostic('socket_connect_start',{restartCount,versionRetryUsed});
 const version=await resolveWhatsAppWebVersion();
 activeWaWebVersion=version||activeWaWebVersion;
 logQrDiagnostic('wa_version_selected',{version:version?.join('.')||'baileys_package_default',source:version?'whatsapp_sw_js':'baileys_package_default'});
 const auth=await authState();
 logQrDiagnostic('auth_state_ready');
 const wa=makeWASocket({auth:auth.state,printQRInTerminal:false,logger:pino({level:'silent'}),browser:['Hybrid Job Portal','Chrome','1.0.0'],markOnlineOnConnect:false,...(version?{version}:{})});
 socket=wa;
 wa.ev.on('creds.update',()=>{void auth.saveCreds().catch((e:any)=>{logQrDiagnostic('credentials_persist_failed',{error:safeDiagnosticError(e)});lastError='Could not persist WhatsApp session credentials.';});});
 wa.ev.on('connection.update',async(update:any)=>{
  if(socket!==wa)return;
  logQrDiagnostic('connection_update',{connection:update.connection||'pending',hasQr:Boolean(update.qr),hasLastDisconnect:Boolean(update.lastDisconnect)});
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
   logQrDiagnostic('connection_open',{hasUser:Boolean(wa.user),platform:(wa.user as any)?.platform||null});
   status='connected';
   qrDataUrl=null;
   qrUpdatedAt=null;
   connectedNumber=String(wa.user?.id||'').split(':')[0]||null;
   lastConnectedAt=new Date().toISOString();
   lastError=null;
   restartCount=0;
   versionRetryUsed=false;
  }
  if(update.connection==='close'){
   const closeError=update.lastDisconnect?.error;
   const closeCode=closeError?.output?.statusCode??closeError?.statusCode??null;
   logQrDiagnostic('connection_closed',{code:closeCode,disconnectReason:closeCode===DisconnectReason.restartRequired?'restart_required':closeCode===DisconnectReason.loggedOut?'logged_out':'other',error:closeError?safeDiagnosticError(closeError):null,willRestart:closeCode===DisconnectReason.restartRequired&&restartCount<2,manualDisconnect});
   socket=null;
   if(manualDisconnect)return;
   const code=closeCode;
   // A 405 is a client-revision rejection. Refresh the live WA Web revision and retry once only if it changed.
   if(code===405&&!versionRetryUsed){
    versionRetryUsed=true;
    const refreshedVersion=await resolveWhatsAppWebVersion(true);
    if(refreshedVersion&&(!activeWaWebVersion||refreshedVersion.join('.')!==activeWaWebVersion.join('.'))){
     activeWaWebVersion=refreshedVersion;status='connecting';qrDataUrl=null;qrUpdatedAt=null;lastError=null;
     logQrDiagnostic('wa_version_retry_scheduled',{version:refreshedVersion.join('.'),delayMs:1000});
     clearRestartTimer();
     restartTimer=setTimeout(()=>{restartTimer=null;if(manualDisconnect)return;void connectSocket().catch(async(err:any)=>{await releaseLease();status='error';qrDataUrl=null;qrUpdatedAt=null;connectedNumber=null;logQrDiagnostic('wa_version_retry_failed',{error:safeDiagnosticError(err)});lastError='WhatsApp rejected the connection again. Check Render logs.';});},1000);
     return;
    }
    logQrDiagnostic('wa_version_retry_not_possible',{refreshedVersion:refreshedVersion?.join('.')||null,activeVersion:activeWaWebVersion?.join('.')||null});
   }
   // WhatsApp normally closes with restartRequired (515) immediately after QR scan; reconnect once with saved creds.
   if(code===DisconnectReason.restartRequired&&restartCount<2){
    restartCount+=1;
    status='connecting';
    qrDataUrl=null;
    qrUpdatedAt=null;
    lastError=null;
    clearRestartTimer();
    logQrDiagnostic('pairing_restart_scheduled',{restartCount,delayMs:1000});
    restartTimer=setTimeout(()=>{
     restartTimer=null;
     if(manualDisconnect)return;
     void connectSocket().catch(async(err:any)=>{
      await releaseLease();
      status='error';
      qrDataUrl=null;
      qrUpdatedAt=null;
      connectedNumber=null;
      logQrDiagnostic('pairing_restart_failed',{error:safeDiagnosticError(err)});
      lastError='Could not complete WhatsApp pairing reconnect. Check Render logs.';
     });
    },1000);
    return;
   }
   if(code===DisconnectReason.loggedOut){
    reauthRequired=true;
    try{const db=await getMongoDb();await db.collection(CONTROL_COLLECTION).updateOne({_id:'admin-preference'} as any,{$set:{enabled:false,reauthRequired:true,updatedAt:new Date().toISOString()}},{upsert:true});}
    catch(prefError:any){logQrDiagnostic('reauth_state_persist_failed',{error:safeDiagnosticError(prefError)});}
   }
   status=code===DisconnectReason.loggedOut?'disconnected':'error';
   qrDataUrl=null;
   qrUpdatedAt=null;
   connectedNumber=null;
   lastError=code===DisconnectReason.loggedOut
    ?'WhatsApp session logged out. Clear the saved session and pair again.'
    :code===405
     ?'WhatsApp rejected the Web client version (405). Refresh failed or the current revision is not accepted. Check Render logs.'
     :'WhatsApp connection closed. Click Start / Get QR to reconnect.';
   await releaseLease();
  }
 });
}
async function connectSocket():Promise<void>{
 if(socket)return;
 if(socketConnectPromise)return socketConnectPromise;
 const attempt=connectSocketInternal();
 socketConnectPromise=attempt;
 try{await attempt;}finally{if(socketConnectPromise===attempt)socketConnectPromise=null;}
}
export async function startWhatsAppQrGateway():Promise<void>{
 if(starting)return starting;
 if(status==='connected'||status==='connecting'||status==='qr_pending')return;
 starting=(async()=>{
  const db=await getMongoDb();
  const preference=await db.collection(CONTROL_COLLECTION).findOne({_id:'admin-preference'} as any);
  if(preference?.reauthRequired===true||reauthRequired){reauthRequired=true;throw new Error('WhatsApp session was logged out. Select Clear Saved Session, then start the gateway and scan a fresh QR code.');}
  await db.collection(CONTROL_COLLECTION).updateOne({_id:'admin-preference'} as any,{$set:{enabled:true,updatedAt:new Date().toISOString()}},{upsert:true});
  clearRestartTimer();
  manualDisconnect=false;
  restartCount=0;
  versionRetryUsed=false;
  activeWaWebVersion=null;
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
// Baileys v6.7.24 USync can return both a phone-number JID and its LID mapping.
// Prefer the LID when WhatsApp supplies a valid @lid address: using the PN JID
// can make assertSessions request encryption sessions for the wrong address space.
export function resolveWhatsAppRecipientJid(recipient:any):{jid:string;addressingMode:'lid'|'pn'}|null{
 if(!recipient||recipient.exists!==true||typeof recipient.jid!=='string'||!recipient.jid.includes('@'))return null;
 const lid=typeof recipient.lid==='string'?recipient.lid.trim():'';
 if(lid.endsWith('@lid')&&/^[^@]+@lid$/.test(lid))return {jid:lid,addressingMode:'lid'};
 return {jid:recipient.jid.trim(),addressingMode:'pn'};
}
export async function sendWhatsAppViaQr(to:string,message:string):Promise<{messageId:string}>{
 if(status!=='connected'||!socket)throw new Error('WhatsApp QR gateway is not connected.');
 // Normalize both 923... and +923... to the same E.164 digits before asking WhatsApp.
 const digits=String(to||'').trim().replace(/\D/g,'');
 if(digits.length<8||digits.length>15)throw new Error('Recipient phone number is invalid.');
 const countryCode=digits.startsWith('92')?'92':digits.startsWith('1')?'1':'other';
 logQrDiagnostic('message_send_start',{recipientDigitsLength:digits.length,recipientCountryCode:countryCode,messageLength:String(message||'').length});
 try{
  // USync resolves the registered account and, where available, its LID mapping.
  const lookup=await socket.onWhatsApp(digits);
  const recipient=Array.isArray(lookup)?lookup.find((item:any)=>item?.exists===true&&typeof item?.jid==='string'):null;
  const resolved=resolveWhatsAppRecipientJid(recipient);
  if(!resolved){
   logQrDiagnostic('recipient_lookup_not_registered',{recipientDigitsLength:digits.length,recipientCountryCode:countryCode,lookupReturned:Array.isArray(lookup),lookupCount:Array.isArray(lookup)?lookup.length:0});
   throw new Error('This phone number was not confirmed as a registered WhatsApp recipient. Check the country code and number.');
  }
  logQrDiagnostic('recipient_lookup_confirmed',{recipientDigitsLength:digits.length,recipientCountryCode:countryCode,addressingMode:resolved.addressingMode,jidDomain:resolved.jid.split('@')[1]||'unknown',lidAvailable:resolved.addressingMode==='lid'});
  const result=await socket.sendMessage(resolved.jid,{text:String(message||'').slice(0,4000)});
  logQrDiagnostic('message_send_accepted',{hasMessageId:Boolean(result?.key?.id),addressingMode:resolved.addressingMode});
  return {messageId:String(result?.key?.id||'')};
 }catch(error:any){
  logQrDiagnostic('message_send_failed',{error:safeDiagnosticError(error),recipientDigitsLength:digits.length,recipientCountryCode:countryCode});
  throw error;
 }
}
export async function disconnectWhatsAppQrGateway(clearSession=false):Promise<void>{
 manualDisconnect=true;
 const db=await getMongoDb();
 await db.collection(CONTROL_COLLECTION).updateOne({_id:'admin-preference'} as any,{$set:{enabled:false,updatedAt:new Date().toISOString()}},{upsert:true});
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
 if(clearSession){const db=await getMongoDb();await db.collection(AUTH_COLLECTION).deleteMany({});lastConnectedAt=null;reauthRequired=false;await db.collection(CONTROL_COLLECTION).updateOne({_id:'admin-preference'} as any,{$set:{enabled:false,reauthRequired:false,updatedAt:new Date().toISOString()}},{upsert:true});}
 lastError=null;
}