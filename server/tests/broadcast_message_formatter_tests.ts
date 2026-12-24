import assert from 'node:assert/strict';
import { renderBroadcastMessage } from '../services/broadcastMessageFormatter';

const raw = [
  'Hello {{candidate_name}},',
  '',
  'Here are the latest updates selected for you:',
  'Welcome to Hybrid Job Portal, CareerPak and Hire Job.',
  'Legacy alias: HybridJobs.pk',
  '',
  'JOB OPPORTUNITIES',
  '',
  '1. SDO / Jr. Engineers',
  'Company: Peshawar Electric Supply Company (PESCO)',
  'Description: Full-length job description must remain available in the outgoing WhatsApp message.',
  'View job details: https://jobmarkaz.pk/jobs/sdo-jr-engineers-peshawar-job-1',
  '',
  '2. Personal Assistant to Faculty Member / Research Officer (BPS-16)',
  'Company: Sindh Judicial Academy',
  'Description: Second selected job description must also remain in the outgoing WhatsApp message.',
  'View job details: https://jobmarkaz.pk/jobs/personal-assistant-sindh-judicial-academy-job-2'
].join('\\n');

const rendered = renderBroadcastMessage('whatsapp', raw, 'Test Candidate', 'https://jobmarkaz.pk');
assert.match(rendered.text, /Hello Test Candidate,/);
assert.match(rendered.text, /JOB MARKAZ/i, 'outgoing messages use the new brand');
assert.match(rendered.text, /Welcome to Job Markaz, Job Markaz and Job Markaz\./i, 'all former portal names are normalized');
assert.match(rendered.text, /Legacy alias: Job Markaz/i, 'legacy .pk brand alias is normalized');
assert.ok(!/CAREERPAK|CAREER\s*PAK|HYBRIDJOBS|HYBRID\s*JOB\s*PORTAL|HIRE\s*JOB/i.test(rendered.text), 'legacy brand labels must not leak');
assert.match(rendered.text, /1\. SDO \/ Jr\. Engineers/);
assert.match(rendered.text, /2\. Personal Assistant to Faculty Member \/ Research Officer \(BPS-16\)/);
assert.match(rendered.text, /Full-length job description must remain available/);
assert.match(rendered.text, /Second selected job description must also remain/);
assert.match(rendered.text, /job-1/);
assert.match(rendered.text, /job-2/);
assert.ok(!rendered.text.includes('\\n'), 'escaped newline sequences must be converted to actual line breaks');
console.log('Broadcast formatter tests passed: all selected jobs, descriptions and links are preserved.');

assert.match(rendered.text, /https:\/\/jobmarkaz\\.pk\/jobs\/sdo-jr-engineers-peshawar-job-1/);
assert.match(rendered.text, /https:\/\/jobmarkaz\\.pk\/jobs\/personal-assistant-sindh-judicial-academy-job-2/);
