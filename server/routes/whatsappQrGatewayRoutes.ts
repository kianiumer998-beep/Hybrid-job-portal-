import { Router } from 'express';
import { requireAdminPermission } from '../auth/authManager';
import { disconnectWhatsAppQrGateway, getWhatsAppQrGatewayStatus, startWhatsAppQrGateway } from '../services/whatsappQrGateway';
export const whatsappQrGatewayRouter=Router();
whatsappQrGatewayRouter.get('/status',requireAdminPermission('settings.manage'),(_req,res)=>{res.setHeader('Cache-Control','no-store');return res.json({success:true,...getWhatsAppQrGatewayStatus()});});
whatsappQrGatewayRouter.post('/start',requireAdminPermission('settings.manage'),async(_req,res)=>{try{await startWhatsAppQrGateway();return res.json({success:true,...getWhatsAppQrGatewayStatus()});}catch(error:any){return res.status(503).json({success:false,message:error?.message||'Could not start WhatsApp QR gateway.',...getWhatsAppQrGatewayStatus()});}});
whatsappQrGatewayRouter.post('/disconnect',requireAdminPermission('settings.manage'),async(req,res)=>{try{await disconnectWhatsAppQrGateway(req.body?.clearSession===true);return res.json({success:true,...getWhatsAppQrGatewayStatus()});}catch(error:any){return res.status(503).json({success:false,message:error?.message||'Could not disconnect WhatsApp gateway.'});}});
