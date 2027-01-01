import { enhanceSeoPage } from '../services/seoInteractivePage';
import { applyPublicSeoPageStyles } from '../services/publicSeoPageStyles';
import { Router } from 'express';
import { getPublicSeoJobs } from './seoRoutes';
import { CAREER_GUIDES, getCareerGuide } from '../services/careerGuidanceContent';
import { renderSeoJobTierBadges, renderSeoSponsoredPlacements } from '../services/seoAdRenderer';

export const extendedSeoRouter = Router();

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char] as string));
}
function slugify(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
async function getPublicJobs(): Promise<any[]> {
  return getPublicSeoJobs();
}
function baseUrl(req: any): string {
  if (process.env.NODE_ENV === 'production' || process.env.RENDER) return 'https://jobmarkaz.pk';
  const configured = String(process.env.SITE_BASE_URL || process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(configured) && !/\.onrender\.com/i.test(configured)) return configured;
  const host = String(req?.get?.('host') || '');
  return host && !/\.onrender\.com/i.test(host) ? (req.protocol === 'https' ? 'https://' : 'http://') + host : 'https://jobmarkaz.pk';
}

extendedSeoRouter.get('/public-career-guidance', async (_req, res) => {
  const sponsored = await renderSeoSponsoredPlacements('career');
  const cards = CAREER_GUIDES.map(guide => `<article><h2><a style="color:#6ee7b7;text-decoration:none" href="/career-guidance/${escapeHtml(guide.slug)}">${escapeHtml(guide.title)}</a></h2><p>${escapeHtml(guide.description)}</p></article>`).join('');
  const canonical = 'https://jobmarkaz.pk/career-guidance';
  const guideListSchema = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': canonical + '#webpage',
        name: 'Career Guidance for Pakistan and Global Job Seekers: CV, International Applications and Interviews',
        description: 'Free practical guides for job searching in Pakistan and overseas, country eligibility, remote work, government job applications, CV writing and interviews.',
        url: canonical,
        inLanguage: 'en-PK',
        isPartOf: { '@type': 'WebSite', '@id': 'https://jobmarkaz.pk/#website', name: 'JobMarkaz', url: 'https://jobmarkaz.pk/' },
        publisher: { '@type': 'Organization', name: 'JobMarkaz', url: 'https://jobmarkaz.pk/' },
        mainEntity: {
          '@type': 'ItemList',
          name: 'Free career guidance for Pakistan and international job seekers',
          numberOfItems: CAREER_GUIDES.length,
          itemListElement: CAREER_GUIDES.map((guide, index) => ({
            '@type': 'ListItem', position: index + 1, name: guide.title, url: canonical + '/' + guide.slug
          }))
        }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://jobmarkaz.pk/' },
          { '@type': 'ListItem', position: 2, name: 'Career Guidance', item: canonical }
        ]
      }
    ]
  }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Career Guidance for Pakistan &amp; Global Job Seekers | CV, Jobs &amp; Interview Guides | JobMarkaz</title><meta name="description" content="Free career guidance for Pakistan and global job seekers: learn country eligibility, remote work, job applications, CV writing and interviews."><meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${canonical}"><meta property="og:site_name" content="JobMarkaz"><meta property="og:locale" content="en_PK"><meta property="og:type" content="website"><meta property="og:title" content="Career Guidance for Pakistan &amp; Global Job Seekers | JobMarkaz"><meta property="og:description" content="Free practical guides for job searching in Pakistan and overseas, remote work, CV writing and international applications."><meta property="og:url" content="${canonical}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="Career Guidance for Pakistan &amp; Global Job Seekers | JobMarkaz"><meta name="twitter:description" content="Free guides for job searching in Pakistan and overseas, remote work, CV writing and international applications."><script type="application/ld+json">${guideListSchema}</script></head><body style="margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,sans-serif"><div style="min-height:100vh;background:radial-gradient(ellipse at top,#064e3b 0%,#020617 48%);padding:24px 16px"><main style="max-width:1000px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:22px;padding:clamp(18px,4vw,36px);line-height:1.8"><header class="jm-site-header"><a class="jm-site-brand" href="/" aria-label="JobMarkaz Home">JobMarkaz</a><nav class="jm-site-nav" aria-label="Main navigation"><a href="/">Home</a><a href="/jobs">Browse Jobs</a><a href="/job-discovery">Explore Job Directory</a><a href="/career-guidance" aria-current="page">Career Guidance &amp; Free Guides</a></nav></header>${sponsored.announcement}${sponsored.top}${sponsored.mini}<h1 style="font-size:clamp(28px,5vw,42px);font-weight:900;color:#f8fafc">Career Guidance</h1><p>Free career guides for Pakistan and global job seekers covering country eligibility, international applications, remote work, job search, government applications, CV writing and interviews. Always confirm current requirements in the employer’s official vacancy notice.</p>${sponsored.promos}${cards}<p><a style="color:#6ee7b7" href="/jobs">Browse current jobs</a></p></main></div>${sponsored.trackingScript}</body></html>`;
  res.type('html').send(await enhanceSeoPage(applyPublicSeoPageStyles(html)));
});

extendedSeoRouter.get('/career-guide/:slug', (req, res) => {
  const guide = getCareerGuide(req.params.slug);
  if (!guide) {
    res.setHeader('X-Robots-Tag', 'noindex,follow');
    return res.status(404).json({ success: false, message: 'Career guide not found.' });
  }
  return res.json({ success: true, guide });
});

extendedSeoRouter.get('/public-career-guidance/:slug', async (req, res) => {
  const sponsored = await renderSeoSponsoredPlacements('career');
  const guide = getCareerGuide(req.params.slug);
  if (!guide) { res.setHeader('X-Robots-Tag', 'noindex,follow'); return res.status(404).send('Career guide not found.'); }
  const canonical = 'https://jobmarkaz.pk/career-guidance/' + guide.slug;
  const sections = guide.sections.map(section => `<section><h2>${escapeHtml(section.heading)}</h2>${(section.paragraphs || []).map(p => `<p>${escapeHtml(p)}</p>`).join('')}${section.bullets?.length ? '<ul>' + section.bullets.map(item => `<li>${escapeHtml(item)}</li>`).join('') + '</ul>' : ''}</section>`).join('');
  const links = guide.categoryLinks.map(link => `<li><a style="color:#6ee7b7;text-decoration:none" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join('');
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: guide.title, description: guide.description, mainEntityOfPage: canonical, author: { '@type': 'Organization', name: 'JobMarkaz' }, publisher: { '@type': 'Organization', name: 'JobMarkaz', url: 'https://jobmarkaz.pk' } }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(guide.title)} | JobMarkaz</title><meta name="description" content="${escapeHtml(guide.description)}"><meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:site_name" content="JobMarkaz"><meta property="og:type" content="article"><meta property="og:title" content="${escapeHtml(guide.title)}"><meta property="og:description" content="${escapeHtml(guide.description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><script type="application/ld+json">${schema}</script></head><body style="margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,sans-serif"><div style="min-height:100vh;background:radial-gradient(ellipse at top,#064e3b 0%,#020617 48%);padding:24px 16px"><main style="max-width:1000px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:22px;padding:clamp(18px,4vw,36px);line-height:1.8"><header class="jm-site-header"><div><a class="jm-site-brand" href="/" aria-label="JobMarkaz Home">JobMarkaz</a><span class="jm-header-separator"> / </span><a class="jm-header-current" href="/career-guidance">Career Guidance</a></div><nav class="jm-site-nav" aria-label="Main navigation"><a href="/">Home</a><a href="/jobs">Browse Jobs</a><a href="/job-discovery">Explore Job Directory</a><a href="/career-guidance" aria-current="page">Career Guidance &amp; Free Guides</a></nav></header>${sponsored.announcement}${sponsored.top}${sponsored.mini}${sponsored.promos}<article><h1>${escapeHtml(guide.title)}</h1><p>${escapeHtml(guide.description)}</p>${sections}</article><aside><h2>Related job categories</h2><ul>${links}</ul></aside><footer><a style="color:#6ee7b7" href="/jobs">Browse current jobs</a></footer></main></div>${sponsored.trackingScript}</body></html>`;
  res.type('html').send(await enhanceSeoPage(applyPublicSeoPageStyles(html)));
});

extendedSeoRouter.get('/public-employer/:companySlug', async (req, res) => {
  try {
    const slug = slugify(req.params.companySlug);
    const jobs = (await getPublicJobs()).filter(job => slugify(job.company) === slug);
    if (!slug || jobs.length === 0) {
      res.setHeader('X-Robots-Tag', 'noindex,follow');
      return res.status(404).send('This employer profile is not currently available.');
    }
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const company = String(jobs[0].company || '').trim();
    const employerPageTitle = ('Jobs at ' + company + ' in Pakistan | JobMarkaz').slice(0, 70);
    let employerMetaDescription = 'Browse ' + jobs.length + ' current approved job listings associated with ' + company + '. Check roles, locations and application details on JobMarkaz.';
    if (employerMetaDescription.length > 160) employerMetaDescription = employerMetaDescription.slice(0, 157).trimEnd() + '...';
    const canonical = baseUrl(req) + '/employers/' + slug;
    const sponsored = await renderSeoSponsoredPlacements('jobs');
    const websiteRaw = jobs.find(job => job.companyWebsite)?.companyWebsite;
    let officialWebsite = '';
    try {
      const parsed = new URL(String(websiteRaw || ''));
      if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) officialWebsite = parsed.toString();
    } catch {}
    const locations = [...new Set(jobs.map(job => [job.city, job.province].filter(Boolean).join(', ')).filter(Boolean))].slice(0, 8);
    const cards = jobs.slice(0, 100).map((job, index) => {
      const href = '/jobs/' + encodeURIComponent(String(job.slug || job.id));
      const description = String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
      const inlineAd = (index + 1) % 4 === 0 ? (sponsored.inlineAds[Math.floor(index / 4)] || '') : '';
      const tierBadges = renderSeoJobTierBadges(job, sponsored.jobTierLabels, sponsored.jobTierEnabled);
      return `<article style="padding:15px 0;border-bottom:1px solid #334155"><h2><a style="color:#6ee7b7;text-decoration:none" href="${escapeHtml(href)}">${escapeHtml(job.title || 'Job opportunity')}</a></h2>${tierBadges}<p>${escapeHtml([job.city, job.province].filter(Boolean).join(', ') || 'Location not specified')}</p><p>${escapeHtml(description)}</p><a href="${escapeHtml(href)}">View job details</a></article>${inlineAd}`;
    }).join('');
    const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: company }).replace(/</g, '\\u003c');
    const html = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(employerPageTitle)}</title><meta name="description" content="${escapeHtml(employerMetaDescription)}"><meta property="og:site_name" content="JobMarkaz"><meta property="og:type" content="website"><meta property="og:title" content="${escapeHtml(employerPageTitle)}"><meta property="og:description" content="Explore current approved vacancies associated with ${escapeHtml(company)} on JobMarkaz."><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="robots" content="${jobs.length >= 3 ? 'index,follow' : 'noindex,follow'},max-image-preview:large"><link rel="canonical" href="${escapeHtml(canonical)}"><script type="application/ld+json">${schema}</script></head><body style="margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,sans-serif"><div style="min-height:100vh;background:radial-gradient(ellipse at top,#064e3b 0%,#020617 48%);padding:24px 16px"><main style="max-width:1080px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:22px;padding:clamp(18px,4vw,36px);line-height:1.8"><header style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap"><div><a style="color:#34d399;font-weight:900;text-decoration:none" href="/">JobMarkaz</a> / <a style="color:#6ee7b7" href="/jobs">Jobs</a></div><nav aria-label="Main navigation" style="display:flex;gap:14px;flex-wrap:wrap;font-size:13px"><a style="color:#cbd5e1" href="/job-discovery">Categories &amp; Locations</a><a style="color:#cbd5e1" href="/career-guidance">Career Guidance</a></nav></header>${sponsored.announcement}${sponsored.top}${sponsored.mini}<h1>Jobs at ${escapeHtml(company)}</h1><p>${jobs.length} active, approved vacancies are currently associated with this employer name in JobMarkaz listings.</p><p style="color:#64748b;font-size:13px">Employer details are based on published job records and are not an independent verification or endorsement.</p>${officialWebsite ? `<p>Website supplied with job listings (please verify independently): <a style="color:#6ee7b7;text-decoration:none" rel="nofollow noopener" href="${escapeHtml(officialWebsite)}">${escapeHtml(officialWebsite)}</a></p>` : ''}${locations.length ? `<p>Locations in current listings: ${escapeHtml(locations.join('; '))}</p>` : ''}${sponsored.promos}<section>${cards}</section><footer><a style="color:#6ee7b7" href="/jobs">Browse all jobs</a> · <a style="color:#6ee7b7" href="/career-guidance">Career guidance</a></footer></main></div>${sponsored.trackingScript}</body></html>`;
    return res.type('html').send(await enhanceSeoPage(html));
  } catch (error: any) {
    return res.status(500).send('Error rendering employer page');
  }
});
