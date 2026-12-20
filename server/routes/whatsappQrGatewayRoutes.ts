import { Router } from 'express';
import { requireAdminPermission } from '../auth/authManager';
import { disconnectWhatsAppQrGateway, getWhatsAppQrGatewayStatus, isWhatsAppQrGatewayAutoStartAllowed, startWhatsAppQrGateway } from '../services/whatsappQrGateway';

export const whatsappQrGatewayRouter=Router();

// The gateway is a server-side session, not a browser-tab session. Reopening the
// admin page restores a saved session automatically only when it has not been logged out.
// A logged-out session requires an explicit Clear Saved Session action before pairing again.
whatsappQrGatewayRouter.get('/status',requireAdminPermission('settings.manage'),async(_req,res)=>{
 res.setHeader('Cache-Control','no-store');
 let startupError:string|undefined;
 const current=getWhatsAppQrGatewayStatus();
 if(current.status==='disconnected' && await isWhatsAppQrGatewayAutoStartAllowed()){
  try{await startWhatsAppQrGateway();}
  catch(error:any){startupError=error?.message||'Could not restore WhatsApp QR gateway.';}
 }
 return res.json({success:true,...getWhatsAppQrGatewayStatus(),...(startupError?{startupError}:{})});
});

whatsappQrGatewayRouter.post('/start',requireAdminPermission('settings.manage'),async(_req,res)=>{
 try{await startWhatsAppQrGateway();return res.json({success:true,...getWhatsAppQrGatewayStatus()});}
 catch(error:any){return res.status(503).json({success:false,message:error?.message||'Could not start WhatsApp QR gateway.',...getWhatsAppQrGatewayStatus()});}
});

// Reconnect is intentionally non-destructive: it reuses the saved Baileys auth
// credentials and never clears the MongoDB session.
whatsappQrGatewayRouter.post('/reconnect',requireAdminPermission('settings.manage'),async(_req,res)=>{
 try{
  const current=getWhatsAppQrGatewayStatus();
  if(current.status==='connected')return res.json({success:true,...current});
  await startWhatsAppQrGateway();
  return res.json({success:true,...getWhatsAppQrGatewayStatus()});
 }catch(error:any){
  return res.status(503).json({success:false,message:error?.message||'Could not reconnect WhatsApp gateway.',...getWhatsAppQrGatewayStatus()});
 }
});

whatsappQrGatewayRouter.post('/disconnect',requireAdminPermission('settings.manage'),async(req,res)=>{
 try{
  await disconnectWhatsAppQrGateway(req.body?.clearSession===true);
  return res.json({success:true,...getWhatsAppQrGatewayStatus()});
 }catch(error:any){
  return res.status(503).json({success:false,message:error?.message||'Could not disconnect WhatsApp gateway.'});
 }
});