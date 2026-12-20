import assert from 'node:assert/strict';
import { makeWASocket } from '@whiskeysockets/baileys';
import { getWhatsAppQrGatewayStatus, sendWhatsAppViaQr } from '../services/whatsappQrGateway';
async function run(){assert.equal(typeof makeWASocket,'function','Baileys named socket export must be callable in the production CJS bundle.');const status=getWhatsAppQrGatewayStatus();assert.equal(status.provider,'qr-gateway');assert.equal(status.status,'disconnected');assert.equal(status.qrDataUrl,null);await assert.rejects(()=>sendWhatsAppViaQr('+923001234567','This must not send while disconnected.'),/not connected/i);console.log('WhatsApp QR gateway fail-closed tests passed (4 assertions).');}
run().catch(error=>{console.error(error);process.exitCode=1;});