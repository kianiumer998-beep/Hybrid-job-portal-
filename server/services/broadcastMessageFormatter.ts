export type BroadcastRenderChannel = 'sms' | 'whatsapp' | 'email';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function linkifyHtml(value: string): string {
  const escaped = escapeHtml(value);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#2563eb;font-weight:700;text-decoration:none">View details</a>');
}

function personalize(body: string, name: string, websiteUrl: string): string {
  return String(body || '')
    .replace(/\{\{\s*candidate_name\s*\}\}/gi, name || 'there')
    .replace(/\{\{\s*website_url\s*\}\}/gi, websiteUrl)
    // Legacy saved drafts are normalized at send time so old brand labels do not leak.
    .replace(/\b(?:CAREER\s*PAK|CAREERPAK|HYBRID\s*JOBS?(?:\.PK)?|HYBRID\s*JOB\s*PORTAL|HIRE\s*JOB)\b/gi, 'Job Markaz');
}

export function renderBroadcastMessage(
  channel: BroadcastRenderChannel,
  rawBody: string,
  recipientName: string,
  websiteUrl: string
): { text: string; html?: string } {
  const personalizedBody = personalize(rawBody, recipientName, websiteUrl)
    // Older composer drafts/templates may store escaped newline sequences instead of real line breaks.
    // Normalize them before splitting so every selected job and field remains a separate readable line.
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\r\n?/g, '\n')
    .trim();
  const body = channel === 'email' || /^JOB MARKAZ\b/i.test(personalizedBody)
    ? personalizedBody
    : 'JOB MARKAZ\n\n' + personalizedBody;
  const lines = body.split('\n').map(line => line.trim()).filter((line, index, all) => line || (index > 0 && all[index - 1] !== ''));
  if (channel === 'sms') {
    const text = lines
      .map(line => line.replace(/[━─═]{3,}/g, '----------------').replace(/^#{1,4}\s*/, '').replace(/\*\*(.*?)\*\*/g, '$1'))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return { text };
  }
  if (channel === 'whatsapp') {
    const text = lines.map(line => {
      if (/^(JOB OPPORTUNITIES|ANNOUNCEMENTS & OFFERS|IMPORTANT UPDATE|JOB DETAILS|JOB MARKAZ(?:\s*\|[^]*)?|CAREER OPPORTUNITY)$/i.test(line)) return '*' + line + '*';
      if (/^\d+[.)]\s+/.test(line)) return '*' + line + '*';
      if (/^(Job title|Position|Company|Organization|Location|Job Type|Category|Salary|Education|Experience|Description|Apply before|Apply link|View job details):/i.test(line)) {
        const at = line.indexOf(':');
        return '*' + line.slice(0, at + 1) + '*' + line.slice(at + 1);
      }
      return line;
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return { text };
  }

  const sections = lines.map(line => {
    if (!line) return '';
    if (/^(JOB OPPORTUNITIES|ANNOUNCEMENTS & OFFERS|IMPORTANT UPDATE|JOB DETAILS)$/i.test(line)) {
      return '<div style="margin:22px 0 10px;padding:10px 14px;background:#eaf2ff;border-left:4px solid #2563eb;border-radius:8px;color:#1e40af;font-size:13px;font-weight:800;letter-spacing:.5px">' + escapeHtml(line) + '</div>';
    }
    if (/^\d+[.)]\s+/.test(line)) {
      return '<div style="margin:16px 0 8px;padding:13px 15px;background:#f8fafc;border:1px solid #dbeafe;border-radius:10px;color:#0f172a;font-size:16px;font-weight:800">' + escapeHtml(line) + '</div>';
    }
    const colon = line.indexOf(':');
    if (colon > 0 && colon < 32) {
      return '<p style="margin:6px 0;color:#334155;font-size:14px"><strong style="color:#0f172a">' + escapeHtml(line.slice(0, colon + 1)) + '</strong> ' + linkifyHtml(line.slice(colon + 1).trim()) + '</p>';
    }
    if (/^https?:\/\//i.test(line)) return '<p style="margin:12px 0">' + linkifyHtml(line) + '</p>';
    return '<p style="margin:8px 0;color:#334155;font-size:14px;line-height:1.65">' + linkifyHtml(line) + '</p>';
  }).filter(Boolean).join('');
  const html = '<!doctype html><html><body style="margin:0;padding:24px 10px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif"><div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden"><div style="padding:22px 26px;background:linear-gradient(120deg,#0f172a,#1d4ed8);color:#ffffff"><div style="font-size:21px;font-weight:800;letter-spacing:.4px">JOB MARKAZ</div><div style="margin-top:5px;font-size:12px;color:#dbeafe">Career opportunities and important updates</div></div><div style="padding:22px 26px">' + sections + '</div><div style="padding:16px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.6">You are receiving this message from Job Markaz.<br><a href="' + escapeHtml(websiteUrl) + '" style="color:#2563eb;text-decoration:none;font-weight:700">Visit Job Markaz</a></div></div></body></html>';
  return { text: body, html };
}
