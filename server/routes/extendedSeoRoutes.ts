import { Router } from 'express';
import { JobRepository, checkJobExpired } from '../db/repositories/JobRepository';
import { CAREER_GUIDES, getCareerGuide } from '../services/careerGuidanceContent';

export const extendedSeoRouter = Router();

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char] as string));
}
function slugify(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function publicJobsOnly(jobs: any[]): any[] {
  return (Array.isArray(jobs) ? jobs : []).filter(job => {
    if (!job || typeof job !== 'object' || job.isDuplicate === true || job.isSuspended === true || job.isExpired === true) return false;
    if (job.status && String(job.status).trim().toLowerCase() !== 'approved') return false;
    return !checkJobExpired(job);
  });
}
let publicEmployerJobsCache: { expiresAt: number; jobs: any[] } | null = null;
async function getPublicJobs(): Promise<any[]> {
  if (publicEmployerJobsCache && publicEmployerJobsCache.expiresAt > Date.now()) return publicEmployerJobsCache.jobs;
  const limit = 1000;
  const first = await JobRepository.getAll({ status: 'Approved', page: 1, limit, includeExpired: false });
  const pages = Math.min(49, Math.max(1, Math.ceil(Number(first.total || first.jobs?.length || 0) / limit)));
  const jobs = [...(first.jobs || [])];
  for (let page = 2; page <= pages; page += 1) {
    const result = await JobRepository.getAll({ status: 'Approved', page, limit, includeExpired: false });
    jobs.push(...(result.jobs || []));
  }
  const eligibleJobs = publicJobsOnly(jobs);
  publicEmployerJobsCache = { expiresAt: Date.now() + 60_000, jobs: eligibleJobs };
  return eligibleJobs;
}
function baseUrl(req: any): string {
  if (process.env.NODE_ENV === 'production' || process.env.RENDER) return 'https://jobmarkaz.pk';
  const configured = String(process.env.SITE_BASE_URL || process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(configured) && !/\.onrender\.com/i.test(configured)) return configured;
  const host = String(req?.get?.('host') || '');
  return host && !/\.onrender\.com/i.test(host) ? (req.protocol === 'https' ? 'https://' : 'http://') + host : 'https://jobmarkaz.pk';
}

extendedSeoRouter.get('/public-career-guidance', (_req, res) => {
  const cards = CAREER_GUIDES.map(guide => `<article><h2><a href="/career-guidance/${escapeHtml(guide.slug)}">${escapeHtml(guide.title)}</a></h2><p>${escapeHtml(guide.description)}</p></article>`).join('');
  const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Career Guidance in Pakistan | JobMarkaz</title><meta name="description" content="Original practical guides for job search, CV writing, government applications, development careers and interviews in Pakistan."><meta name="robots" content="index,follow"><link rel="canonical" href="https://jobmarkaz.pk/career-guidance"></head><body><main style="font-family:Arial,sans-serif;max-width:850px;margin:32px auto;padding:0 20px;line-height:1.7"><a href="/">JobMarkaz</a><h1>Career Guidance</h1><p>Practical guides to help candidates prepare accurate applications, check vacancies and organize a job search. Always confirm current requirements with the employer's official vacancy notice.</p>${cards}<p><a href="/jobs">Browse current jobs</a></p></main></body></html>`;
  res.type('html').send(html);
});

extendedSeoRouter.get('/public-career-guidance/:slug', (req, res) => {
  const guide = getCareerGuide(req.params.slug);
  if (!guide) { res.setHeader('X-Robots-Tag', 'noindex,follow'); return res.status(404).send('Career guide not found.'); }
  const canonical = 'https://jobmarkaz.pk/career-guidance/' + guide.slug;
  const sections = guide.sections.map(section => `<section><h2>${escapeHtml(section.heading)}</h2>${(section.paragraphs || []).map(p => `<p>${escapeHtml(p)}</p>`).join('')}${section.bullets?.length ? '<ul>' + section.bullets.map(item => `<li>${escapeHtml(item)}</li>`).join('') + '</ul>' : ''}</section>`).join('');
  const links = guide.categoryLinks.map(link => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join('');
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: guide.title, description: guide.description, mainEntityOfPage: canonical, publisher: { '@type': 'Organization', name: 'JobMarkaz', url: 'https://jobmarkaz.pk' } }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(guide.title)} | JobMarkaz</title><meta name="description" content="${escapeHtml(guide.description)}"><meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${escapeHtml(canonical)}"><script type="application/ld+json">${schema}</script></head><body><main style="font-family:Arial,sans-serif;max-width:850px;margin:32px auto;padding:0 20px;line-height:1.7;color:#0f172a"><header><a href="/">JobMarkaz</a> / <a href="/career-guidance">Career Guidance</a></header><article><h1>${escapeHtml(guide.title)}</h1><p>${escapeHtml(guide.description)}</p>${sections}</article><aside><h2>Related job categories</h2><ul>${links}</ul></aside><footer><a href="/jobs">Browse current jobs</a></footer></main></body></html>`;
  res.type('html').send(html);
});

extendedSeoRouter.get('/public-employer/:companySlug', async (req, res) => {
  try {
    const slug = slugify(req.params.companySlug);
    const jobs = (await getPublicJobs()).filter(job => slugify(job.company) === slug);
    if (!slug || jobs.length < 3) {
      res.setHeader('X-Robots-Tag', 'noindex,follow');
      return res.status(404).send('This employer profile is not currently available.');
    }
    const company = String(jobs[0].company || '').trim();
    const canonical = baseUrl(req) + '/employers/' + slug;
    const websiteRaw = jobs.find(job => job.companyWebsite)?.companyWebsite;
    let officialWebsite = '';
    try {
      const parsed = new URL(String(websiteRaw || ''));
      if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) officialWebsite = parsed.toString();
    } catch {}
    const locations = [...new Set(jobs.map(job => [job.city, job.province].filter(Boolean).join(', ')).filter(Boolean))].slice(0, 8);
    const cards = jobs.slice(0, 100).map(job => {
      const href = '/jobs/' + encodeURIComponent(String(job.slug || job.id));
      const description = String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
      return `<article style="padding:15px 0;border-bottom:1px solid #e2e8f0"><h2><a href="${escapeHtml(href)}">${escapeHtml(job.title || 'Job opportunity')}</a></h2><p>${escapeHtml([job.city, job.province].filter(Boolean).join(', ') || 'Location not specified')}</p><p>${escapeHtml(description)}</p><a href="${escapeHtml(href)}">View job details</a></article>`;
    }).join('');
    const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: company }).replace(/</g, '\\u003c');
    const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jobs at ${escapeHtml(company)} | JobMarkaz</title><meta name="description" content="Explore ${jobs.length} current approved job listings associated with ${escapeHtml(company)} on JobMarkaz."><meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${escapeHtml(canonical)}"><script type="application/ld+json">${schema}</script></head><body><main style="font-family:Arial,sans-serif;max-width:900px;margin:32px auto;padding:0 20px;line-height:1.7;color:#0f172a"><header><a href="/">JobMarkaz</a> / <a href="/jobs">Jobs</a></header><h1>Jobs at ${escapeHtml(company)}</h1><p>${jobs.length} active, approved vacancies are currently associated with this employer name in JobMarkaz listings.</p><p style="color:#64748b;font-size:13px">Employer details are based on published job records and are not an independent verification or endorsement.</p>${officialWebsite ? `<p>Website supplied with job listings (please verify independently): <a rel="nofollow noopener" href="${escapeHtml(officialWebsite)}">${escapeHtml(officialWebsite)}</a></p>` : ''}${locations.length ? `<p>Locations in current listings: ${escapeHtml(locations.join('; '))}</p>` : ''}<section>${cards}</section><footer><a href="/jobs">Browse all jobs</a> · <a href="/career-guidance">Career guidance</a></footer></main></body></html>`;
    return res.type('html').send(html);
  } catch (error: any) {
    return res.status(500).send('Error rendering employer page');
  }
});
