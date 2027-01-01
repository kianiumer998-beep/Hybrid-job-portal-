import { SEO_CATEGORIES, matchesSeoCategory } from '../../src/shared/seoCategoryMatching';
import { enhanceSeoPage } from '../services/seoInteractivePage';
import { applyPublicSeoPageStyles } from '../services/publicSeoPageStyles';
import { Router } from 'express';
import { JobRepository, checkJobExpired } from '../db/repositories/JobRepository';
import { SeoRepository } from '../db/repositories/SeoRepository';
import { AuditRepository } from '../db/repositories/AuditRepository';
import { requireAdminPermission } from '../auth/authManager';
import { buildSeoLandingContent } from '../services/seoLandingContent';
import { enqueueGoogleIndexingNotification, getGoogleIndexingQueueStatus, retryFailedGoogleIndexingNotifications, getGoogleIndexingEligibilityReasons, isEligibleGoogleIndexingJob, isRemoteGoogleJob, getGoogleJobCountryCode, getGoogleJobCountryCodes, normalizeGoogleJobDeadline } from '../services/googleIndexingService';
import { CAREER_GUIDES } from '../services/careerGuidanceContent';
import { PricingRepository } from '../db/repositories/PricingRepository';
import { buildEarlyAccessDisplayJob, isEarlyAccessJobLocked } from '../services/earlyAccessPolicy';
import { renderSeoJobTierBadges, renderSeoSponsoredPlacements } from '../services/seoAdRenderer';
import { SEO_PROVINCES, getSeoProvince, jobMatchesSeoProvince } from '../services/seoProvince';

export const seoRouter = Router();

/**
 * Shared public-visibility eligibility helper for SEO metadata, public crawlable HTML, and sitemaps.
 * Rejects:
 * - Missing jobs (null, undefined, non-objects).
 * - Jobs whose status is Pending, Rejected, Suspended, or Expired.
 * - Jobs with isSuspended === true.
 * - Jobs with isDuplicate === true.
 * - Jobs with isExpired === true.
 * - Jobs whose deadline has expired (via checkJobExpired helper).
 *
 * Only Approved jobs are eligible for public indexing. Legacy records with omitted status
 * that are otherwise clean and non-expired are normalized as Approved.
 */
export function isJobEligibleForPublicSeo(job: any): boolean {
  if (!job || typeof job !== 'object') {
    return false;
  }

  // Reject explicitly flagged duplicate or suspended jobs
  if (job.isDuplicate === true || job.isSuspended === true) {
    return false;
  }

  // Reject explicitly flagged expired jobs
  if (job.isExpired === true) {
    return false;
  }

  // Strict status validation:
  // Legacy compatibility: accept missing status property, undefined, null, or empty/whitespace-only string as Approved.
  // Explicit valid status: string that after trimming equals 'approved' (case-insensitive).
  // Explicit invalid status: non-approved strings, and any non-string value (numbers, booleans, objects, arrays, etc.) fail closed.
  let isApprovedStatus = false;

  if (job.status === undefined || job.status === null) {
    // Missing property, undefined, or null: legacy compatibility treated as Approved
    isApprovedStatus = true;
  } else if (typeof job.status === 'string') {
    const trimmedStatus = job.status.trim();
    if (trimmedStatus === '') {
      // Empty string or whitespace-only string: legacy compatibility treated as Approved
      isApprovedStatus = true;
    } else if (trimmedStatus.toLowerCase() === 'approved') {
      // Explicit 'Approved' (case-insensitive)
      isApprovedStatus = true;
    } else {
      // Explicit non-Approved strings ('Pending', 'Rejected', 'Suspended', 'Expired', 'Draft', etc.)
      return false;
    }
  } else {
    // Explicitly malformed non-string values (numbers 123/0, booleans true/false, objects {}, arrays [], etc.) fail closed
    return false;
  }

  if (!isApprovedStatus) {
    return false;
  }

  // Evaluate deadline-based expiration using JobRepository's checkJobExpired helper
  if (checkJobExpired(job)) {
    return false;
  }

  return true;
}

// Helper to sanitize XML text
function escapeXml(unsafe: string): string {
  return (unsafe || '').replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

// Validates and normalizes an explicit HTTP/HTTPS base URL
function normalizeHttpBaseUrl(rawUrl?: string): string {
  const cleaned = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
    return '';
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.username || parsed.password) {
      return '';
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const SAFE_HOST_PATTERN =
  /^(?:localhost|127\.0\.0\.1|\[::1\]|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?::\d{1,5})?$/i;

function isRenderBackendHost(host: string): boolean {
  return /\.onrender\.com(?::\d+)?$/i.test(host.trim());
}

function isLocalLoopbackHost(host: string): boolean {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host.trim());
}

// Domain-neutral base URL resolver:
// 1) process.env.SITE_BASE_URL when configured and valid (authoritative canonical base URL)
// 2) Configured canonicalUrl in site SEO config or FRONTEND_URL when valid and non-Render
// 3) Validated request-derived origin (never trusting arbitrary raw X-Forwarded-Host or Render backend host)
// 4) http://localhost:3000 only for genuine local development; otherwise empty string for domain-neutral paths
async function resolveRequestBaseUrl(req: any): Promise<string> {
  // Production canonical domain is fixed to Job Markaz; legacy environment and
  // admin SEO values must not override the registered production host.
  if (process.env.NODE_ENV === 'production' || process.env.RENDER) {
    return 'https://jobmarkaz.pk';
  }

  const configuredBase = normalizeHttpBaseUrl(process.env.SITE_BASE_URL);
  if (configuredBase) {
    return configuredBase;
  }

  const seoConfig = await SeoRepository.getConfig();
  const seoConfigBase = normalizeHttpBaseUrl(seoConfig?.canonicalUrl);
  if (seoConfigBase && !isRenderBackendHost(new URL(seoConfigBase).host)) {
    return seoConfigBase;
  }

  const configuredFrontend = normalizeHttpBaseUrl(process.env.FRONTEND_URL);
  if (configuredFrontend && !isRenderBackendHost(new URL(configuredFrontend).host)) {
    return configuredFrontend;
  }

  const rawReqHost = (
    typeof req?.get === 'function' ? req.get('host') : req?.headers?.host || ''
  )
    .trim()
    .toLowerCase();

  const isProductionEnv =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RENDER) ||
    isRenderBackendHost(rawReqHost);

  // Build allowlist of explicitly configured trusted hosts for any forwarded-host comparison
  const trustedHosts = new Set<string>();
  if (!isProductionEnv && (!rawReqHost || isLocalLoopbackHost(rawReqHost))) {
    trustedHosts.add('localhost');
    trustedHosts.add('127.0.0.1');
    trustedHosts.add('[::1]');
  }
  for (const rawOrigin of (process.env.CORS_ALLOWED_ORIGINS || '').split(',')) {
    const normalized = normalizeHttpBaseUrl(rawOrigin);
    if (normalized) {
      try {
        const parsedHost = new URL(normalized).host.toLowerCase();
        if (!isRenderBackendHost(parsedHost) && (!isProductionEnv || !isLocalLoopbackHost(parsedHost))) {
          trustedHosts.add(parsedHost);
        }
      } catch {
        // Ignore invalid origin entry
      }
    }
  }

  const protocol = req?.protocol === 'https' ? 'https' : 'http';

  // Only honor X-Forwarded-Host when it matches an explicitly trusted host (never arbitrary raw input)
  const forwardedHostHeader = req?.headers?.['x-forwarded-host'];
  const rawForwardedHost = (
    Array.isArray(forwardedHostHeader)
      ? forwardedHostHeader[0]
      : typeof forwardedHostHeader === 'string'
        ? forwardedHostHeader.split(',')[0]
        : ''
  )
    .trim()
    .toLowerCase();

  if (
    rawForwardedHost &&
    SAFE_HOST_PATTERN.test(rawForwardedHost) &&
    !isRenderBackendHost(rawForwardedHost) &&
    (!isProductionEnv || !isLocalLoopbackHost(rawForwardedHost))
  ) {
    const forwardedHostOnly = rawForwardedHost.replace(/:\d+$/, '');
    if (trustedHosts.has(rawForwardedHost) || trustedHosts.has(forwardedHostOnly)) {
      const candidate = normalizeHttpBaseUrl(`${protocol}://${rawForwardedHost}`);
      if (candidate) {
        return candidate;
      }
    }
  }

  // Safe direct request host (excluding Render backend host, and excluding loopback in production)
  if (
    rawReqHost &&
    SAFE_HOST_PATTERN.test(rawReqHost) &&
    !isRenderBackendHost(rawReqHost) &&
    (!isProductionEnv || !isLocalLoopbackHost(rawReqHost))
  ) {
    const candidate = normalizeHttpBaseUrl(`${protocol}://${rawReqHost}`);
    if (candidate) {
      return candidate;
    }
  }

  // Only use http://localhost:3000 as a genuine local-development fallback
  if (!isProductionEnv && (!rawReqHost || isLocalLoopbackHost(rawReqHost)) && !rawForwardedHost) {
    return 'http://localhost:3000';
  }

  return '';
}

const PAKISTAN_SEO_PROVINCES = new Set(SEO_PROVINCES.map(province => normalizeSeoCitySlug(province.name)));

function isPakistanSeoJob(job: any): boolean {
  const countryCodes = getGoogleJobCountryCodes(job);
  if (countryCodes.length) return countryCodes.length === 1 && countryCodes[0] === 'PK';
  // Only use province-only legacy inference when no country/region was supplied.
  // An explicit but unrecognized country/region is ambiguous and must not be
  // silently rewritten as Pakistan.
  if (job?.country || job?.addressCountry || job?.region) return false;
  return PAKISTAN_SEO_PROVINCES.has(normalizeSeoCitySlug(job?.province || job?.state));
}

function getSeoJobLocationLabel(job: any): string {
  const parts = [job?.city, job?.province].map(value => String(value || '').trim()).filter(Boolean);
  const countryCodes = getGoogleJobCountryCodes(job);
  const displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = [...new Set(countryCodes.map(code => displayNames.of(code) || code))];
  if (countries.length > 1 && isRemoteGoogleJob(job)) {
    parts.push('Remote (' + countries.join(', ') + ')');
  } else if (countries.length) {
    parts.push(countries.join(', '));
  } else {
    const fallbackRegion = String(job?.region || '').trim();
    const fallbackCountry = String(job?.country || job?.addressCountry || '').trim();
    const fallback = fallbackRegion && !/^(global|worldwide)$/i.test(fallbackRegion)
      ? fallbackRegion
      : fallbackCountry && !/^(global|worldwide)$/i.test(fallbackCountry)
        ? fallbackCountry
        : '';
    if (fallback) parts.push(fallback);
    else if (isRemoteGoogleJob(job)) parts.push('Remote');
  }
  return parts.join(', ') || 'Location not specified';
}

function getSeoCities(jobs: any[]) {
  const cities = new Map<string, { slug: string; name: string }>();
  for (const job of jobs || []) {
    if (!isPakistanSeoJob(job)) continue;
    const name = String(job.city || '').trim();
    const slug = normalizeSeoCitySlug(name);
    if (name && slug && !cities.has(slug)) cities.set(slug, { slug, name });
  }
  return [...cities.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function getSeoDistricts(jobs: any[]) {
  const districts = new Map<string, { slug: string; name: string }>();
  for (const job of jobs || []) {
    if (!isPakistanSeoJob(job)) continue;
    const name = String(job.district || '').trim();
    const slug = normalizeSeoCitySlug(name);
    if (name && slug && !districts.has(slug)) districts.set(slug, { slug, name });
  }
  return [...districts.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeSeoCountrySlug(value: unknown): string {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getSeoCountries(jobs: any[]) {
  const countries = new Map<string, { code: string; slug: string; name: string }>();
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const job of jobs || []) {
    const codes = getGoogleJobCountryCodes(job);
    if (!codes.length && isPakistanSeoJob(job)) codes.push('PK');
    for (const code of codes) {
      const name = names.of(code) || code;
      const slug = normalizeSeoCountrySlug(name);
      if (slug && !countries.has(code)) countries.set(code, { code, slug, name });
    }
  }
  return [...countries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeSeoCitySlug(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function buildCanonicalJobUrl(baseUrl: string, job: any): string {
  const identifier = String(job?.slug || job?.id || '').trim();
  return identifier ? baseUrl.replace(/\\/+$/, '') + '/jobs/' + encodeURIComponent(identifier) : '';
}

function normalizeSeoCompanySlug(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getSeoCategories(jobs: any[]) {
  const categories = new Map<string, { slug: string; title: string; description: string; pattern?: RegExp; custom?: boolean }>();
  for (const item of SEO_CATEGORIES) categories.set(item.slug, item);
  for (const job of jobs || []) {
    const title = String(job.jobCategory || '').trim();
    const slug = normalizeSeoCitySlug(title);
    if (title && slug && !categories.has(slug)) {
      categories.set(slug, { slug, title: title + ' Jobs', description: 'Explore current approved ' + title + ' job opportunities across the locations represented in current JobMarkaz listings.', custom: true });
    }
  }
  return [...categories.values()];
}

function matchesSeoLandingCategory(job: any, category: { slug: string; title: string }): boolean {
  const pakistanOnly = /pakistan/i.test(category.title);
  return matchesSeoCategory(job, category.slug) && (!pakistanOnly || isPakistanSeoJob(job));
}

function departmentsForSeo(jobs: any[]): string {
  const values = [...new Set((jobs || []).map(job => String(job.govtDepartment || job.department || '').trim()).filter(Boolean))].slice(0, 6);
  return values.length ? '<p style="color:#94a3b8;line-height:1.5;margin-top:6px"><strong style="color:#e2e8f0">Departments in current listings:</strong> ' + values.map(escapeXml).join(', ') + '.</p>' : '';
}

async function renderSeoLandingPage(title: string, description: string, canonicalUrl: string, jobs: any[], headingLabel: string, kind: 'category' | 'city' | 'province' | 'district' | 'country'): Promise<string> {
  const sponsored = await renderSeoSponsoredPlacements('jobs');
  const indexable = jobs.length >= 3;
  const origin = new URL(canonicalUrl).origin;
  // Open the full interactive landing feed with the location already selected.
  // Keep the crawlable page and its canonical URL intact.
  const locationFeedParams = new URLSearchParams();
  if (kind === 'city' && jobs.length > 0 && jobs.every(job => job.region === 'Pakistan')) locationFeedParams.set('city', headingLabel.replace(/ jobs$/, ''));
  if (kind === 'province') locationFeedParams.set('province', headingLabel.replace(/ jobs$/, ''));
  const locationFeedLink = locationFeedParams.size
    ? '<p><a style="color:#6ee7b7;font-weight:700" href="/jobs?' + escapeXml(locationFeedParams.toString()) + '">Open filtered interactive job feed →</a></p>'
    : '';
  const visibleJobs = jobs.slice(0, 100);
  const seoContent = buildSeoLandingContent({ kind, title, description, keyword: headingLabel, jobs });
  const employerCounts = new Map<string, number>();
  for (const job of jobs) {
    const slug = normalizeSeoCompanySlug(job.company);
    if (slug) employerCounts.set(slug, (employerCounts.get(slug) || 0) + 1);
  }
  const breadcrumbJsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: origin + '/' },
      { '@type': 'ListItem', position: 2, name: 'Jobs', item: origin + '/jobs' },
      { '@type': 'ListItem', position: 3, name: headingLabel, item: canonicalUrl }
    ]
  }).replace(/</g, '\\u003c');
  const jobCards = visibleJobs.map((job, index) => {
    const jobUrl = '/jobs/' + encodeURIComponent(String(job.slug || job.id));
    const location = [job.city, job.province, job.region].filter(Boolean).join(', ');
    const excerpt = String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    const employerSlug = normalizeSeoCompanySlug(job.company);
    const employerLink = employerSlug && (employerCounts.get(employerSlug) || 0) >= 3 ? ` · <a style="color:#6ee7b7;text-decoration:none" href="/employers/${escapeXml(employerSlug)}">Employer profile</a>` : '';
    const inlineAd = (index + 1) % 4 === 0 ? (sponsored.inlineAds[Math.floor(index / 4)] || '') : '';
    const tierBadges = renderSeoJobTierBadges(job, sponsored.jobTierLabels, sponsored.jobTierEnabled);
    return `<article style="padding:18px 0;border-bottom:1px solid #334155"><h2 style="margin:0 0 6px;font-size:18px"><a style="color:#6ee7b7;text-decoration:none" href="${escapeXml(jobUrl)}">${escapeXml(job.title || 'Job opportunity')}</a></h2>${tierBadges}<p style="margin:4px 0;color:#94a3b8">${escapeXml(job.company || 'Employer not specified')}${employerLink} · ${escapeXml(location || 'Location not specified')}</p><p style="margin:6px 0;color:#cbd5e1">${escapeXml(excerpt)}</p><a style="color:#34d399;text-decoration:none;font-weight:700" href="${escapeXml(jobUrl)}">View job details →</a></article>${inlineAd}`;
  }).join('');
  const introHtml = seoContent.paragraphs.map(paragraph => `<p style="color:#cbd5e1;line-height:1.6">${escapeXml(paragraph)}</p>`).join('');
  const governmentDetailsHtml = kind === 'category' && /government/i.test(headingLabel) ? `
    <div class="seo-government-details" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px;margin-top:16px;padding-top:14px;border-top:1px solid #334155">
      <section><h2 style="color:#6ee7b7;font-size:16px;line-height:1.35;font-weight:800">Federal Government Jobs in Pakistan</h2><p style="color:#cbd5e1;line-height:1.8">Federal recruitment may include ministries, divisions, attached departments, federal agencies and public-sector organizations. Some vacancies are advertised through the Federal Public Service Commission (FPSC), while others are announced directly by the recruiting department. Follow the application channel stated in the original notice.</p></section>
      <section><h2 style="color:#6ee7b7;font-size:19px;font-weight:800">Provincial Government Jobs</h2><p style="color:#cbd5e1;line-height:1.8">Provincial opportunities may be advertised by departments and commissions such as PPSC, SPSC, KPPSC and BPSC. Domicile, quota, age limits and district eligibility can differ by post, province and recruitment notice.</p></section>
      <section><h2 style="color:#6ee7b7;font-size:19px;font-weight:800">Government Departments, Positions &amp; BPS Scales</h2><p style="color:#cbd5e1;line-height:1.8">Public-sector vacancies can cover administration, education, health, engineering, law enforcement, finance and technical services. Where supplied by the recruiting body, a vacancy may show its department, designation and Basic Pay Scale (BPS); not every public-sector role uses a BPS grade.</p>${departmentsForSeo(jobs)}</section>
      <section><h2 style="color:#6ee7b7;font-size:19px;font-weight:800">Eligibility, Documents &amp; How to Apply</h2><p style="color:#cbd5e1;line-height:1.8">Check education, experience, age limit, domicile, quota, required documents, test or interview process, fee (if any) and closing date in the official advertisement. Apply only through the official portal or address named in that notice. JobMarkaz is an independent job listing platform, not a government department.</p></section>
    </div>` : '';
  const highlightsHtml = seoContent.highlights.map(item => `<li><strong>${escapeXml(item.label)}:</strong> ${escapeXml(item.value)}</li>`).join('');
  return enhanceSeoPage(applyPublicSeoPageStyles(`<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(seoContent.pageTitle)}</title><meta name="description" content="${escapeXml(seoContent.metaDescription)}"><meta name="robots" content="${indexable ? 'index,follow' : 'noindex,follow'},max-image-preview:large"><link rel="canonical" href="${escapeXml(canonicalUrl)}"><script type="application/ld+json">${breadcrumbJsonLd}</script><meta property="og:site_name" content="Job Markaz"><meta property="og:title" content="${escapeXml(seoContent.pageTitle)}"><meta property="og:description" content="${escapeXml(seoContent.metaDescription)}"><meta property="og:url" content="${escapeXml(canonicalUrl)}"><meta property="og:type" content="website"></head><body style="margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"><div style="min-height:100vh;background:radial-gradient(ellipse at top,#064e3b 0%,#020617 48%);padding:24px 16px"><div style="max-width:1120px;margin:0 auto"><main><header class="jm-site-header" style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:12px 0 22px;border-bottom:1px solid #1e293b"><a href="/" style="font-weight:900;font-size:22px;letter-spacing:-.03em;color:#34d399;text-decoration:none">JobMarkaz</a><nav aria-label="Main navigation" style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;font-weight:700"><a href="/jobs" style="color:#cbd5e1;text-decoration:none">Browse Jobs</a><a href="/job-discovery" style="color:#cbd5e1;text-decoration:none">Categories &amp; Locations</a><a href="/career-guidance" style="color:#cbd5e1;text-decoration:none">Career Guidance</a></nav></header>${sponsored.announcement}${sponsored.top}${sponsored.mini}<nav aria-label="Breadcrumb" style="margin:22px 0;color:#94a3b8;font-size:13px"><a style="color:#6ee7b7" href="/">Home</a> / <a style="color:#6ee7b7" href="/jobs">Jobs</a> / ${escapeXml(headingLabel)}</nav><section style="margin-top:24px;background:rgba(15,23,42,.86);border:1px solid #1e293b;border-radius:22px;padding:clamp(18px,4vw,36px);box-shadow:0 24px 70px rgba(0,0,0,.28)"><div style="display:inline-flex;padding:6px 10px;border:1px solid #047857;border-radius:999px;color:#6ee7b7;background:#064e3b55;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase">JobMarkaz Career & Jobs</div><h1 style="font-size:clamp(28px,5vw,42px);line-height:1.15;margin:18px 0 12px;color:#f8fafc;font-weight:900">${escapeXml(title)}</h1><section aria-label="About these job listings" style="color:#cbd5e1;line-height:1.8">${introHtml}${governmentDetailsHtml}</section>${locationFeedLink}<section aria-label="Current hiring snapshot" style="margin:24px 0;padding:18px;background:#0b1220;border:1px solid #334155;border-radius:16px"><h2 style="font-size:18px;color:#6ee7b7;margin-top:0">Current hiring snapshot</h2><ul style="line-height:1.8;color:#cbd5e1">${highlightsHtml}</ul></section><p style="color:#94a3b8;font-size:13px">${jobs.length} current matching opportunities are available. Showing the first ${visibleJobs.length}; check each vacancy for eligibility and its application deadline.</p>${sponsored.promos}<section style="margin-top:20px">${jobCards || '<div style="padding:24px;border:1px dashed #475569;border-radius:14px;color:#cbd5e1">No active approved vacancies are available right now. Please check again soon.</div>'}</section><footer style="margin-top:32px;padding-top:18px;border-top:1px solid #334155;display:flex;gap:18px;flex-wrap:wrap"><a style="color:#6ee7b7;text-decoration:none" href="/jobs">Browse all jobs on JobMarkaz</a><a style="color:#6ee7b7;text-decoration:none" href="/career-guidance">Career guidance</a></footer></section></main></div></div>${sponsored.trackingScript}</body></html>`));
}
let publicSeoJobsCache: { expiresAt: number; jobs: any[] } | null = null;

export async function getPublicSeoJobs(): Promise<any[]> {
  if (publicSeoJobsCache && publicSeoJobsCache.expiresAt > Date.now()) return publicSeoJobsCache.jobs;
  const pageSize = 1000;
  const first = await JobRepository.getAll({ status: 'Approved', page: 1, limit: pageSize, includeExpired: false });
  const total = Math.max(Number(first.total || first.jobs?.length || 0), (first.jobs || []).length);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const allJobs = [...(first.jobs || [])];
  // Fetch every reported page; do not silently omit approved jobs after the first 49,000.
  for (let page = 2; page <= totalPages; page += 1) {
    const result = await JobRepository.getAll({ status: 'Approved', page, limit: pageSize, includeExpired: false });
    allJobs.push(...(result.jobs || []));
    if (!(result.jobs || []).length) break;
  }
  const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
  const eligibleJobs = allJobs.filter((job: any) => isJobEligibleForPublicSeo(job) && !isEarlyAccessJobLocked(job, pricing?.earlyAccess));
  publicSeoJobsCache = { expiresAt: Date.now() + 60_000, jobs: eligibleJobs };
  return eligibleJobs;
}

interface SitemapEntry {
  url: string;
  priority: string;
  changefreq: string;
  lastmod?: string;
}

async function buildPublicSitemapEntries(): Promise<SitemapEntry[]> {
  const seoJobs = await getPublicSeoJobs();
  const staticPages: SitemapEntry[] = [
    { url: '/', priority: '1.0', changefreq: 'hourly' },
    { url: '/jobs', priority: '0.9', changefreq: 'hourly' },
    ...(seoJobs.length >= 3 ? [{ url: '/job-discovery', priority: '0.8', changefreq: 'daily' }] : []),
    { url: '/career-guidance', priority: '0.7', changefreq: 'monthly' },
    ...CAREER_GUIDES.map(guide => ({ url: '/career-guidance/' + guide.slug, priority: '0.6', changefreq: 'monthly' }))
  ];
  const categoryPages: SitemapEntry[] = getSeoCategories(seoJobs)
    .filter(category => seoJobs.filter(job => matchesSeoLandingCategory(job, category)).length >= 3)
    .map(category => ({ url: `/jobs/category/${category.slug}`, priority: '0.8', changefreq: 'daily' }));
  const cityPages: SitemapEntry[] = getSeoCities(seoJobs)
    .filter(city => seoJobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.city) === city.slug).length >= 3)
    .map(city => ({ url: `/jobs/city/${city.slug}`, priority: '0.8', changefreq: 'daily' }));
  const provincePages: SitemapEntry[] = SEO_PROVINCES
    .filter(province => seoJobs.filter(job => isPakistanSeoJob(job) && jobMatchesSeoProvince(job, province)).length >= 3)
    .map(province => ({ url: `/jobs/province/${province.slug}`, priority: '0.8', changefreq: 'daily' }));
  const districtPages: SitemapEntry[] = getSeoDistricts(seoJobs)
    .filter(district => seoJobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.district) === district.slug).length >= 3)
    .map(district => ({ url: `/jobs/district/${district.slug}`, priority: '0.8', changefreq: 'daily' }));
  // Country landing pages are created only for countries with enough current,
  // approved vacancies to provide useful content; the picker still lists every ISO country.
  const countryPages: SitemapEntry[] = getSeoCountries(seoJobs)
    .filter(country => seoJobs.filter(job => getGoogleJobCountryCodes(job).includes(country.code) || (country.code === 'PK' && isPakistanSeoJob(job))).length >= 3)
    .map(country => ({ url: `/jobs/country/${country.slug}`, priority: '0.8', changefreq: 'daily' }));
  const employerGroups = new Map<string, { name: string; count: number }>();
  for (const job of seoJobs) {
    const name = String(job.company || '').trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!name || !slug) continue;
    const group = employerGroups.get(slug) || { name, count: 0 };
    group.count += 1;
    employerGroups.set(slug, group);
  }
  const employerPages: SitemapEntry[] = [...employerGroups.entries()]
    .filter(([, group]) => group.count >= 3)
    .map(([slug]) => ({ url: '/employers/' + slug, priority: '0.7', changefreq: 'daily' }));
  const careerGuidePages: SitemapEntry[] = CAREER_GUIDES.map(guide => ({ url: '/career-guidance/' + guide.slug, priority: '0.6', changefreq: 'monthly' }));
  const jobEntries: SitemapEntry[] = seoJobs.map((job: any) => {
    // A scrape timestamp is not evidence that the public job content changed.
    const modifiedValue = job.updatedAt || job.createdAt;
    const modifiedDate = modifiedValue ? new Date(modifiedValue) : null;
    return {
      url: `/jobs/${encodeURIComponent(String(job.slug || job.id))}`,
      lastmod: modifiedDate && !Number.isNaN(modifiedDate.getTime()) ? modifiedDate.toISOString().slice(0, 10) : undefined,
      priority: job.featured ? '0.9' : '0.7',
      changefreq: 'daily'
    };
  });
  const combinedEntries = [...staticPages, ...categoryPages, ...cityPages, ...provincePages, ...districtPages, ...countryPages, ...employerPages, ...careerGuidePages, ...jobEntries];
  const uniqueEntries = new Map<string, SitemapEntry>();
  for (const entry of combinedEntries) {
    if (!uniqueEntries.has(entry.url)) uniqueEntries.set(entry.url, entry);
  }
  return [...uniqueEntries.values()];
}

const SITEMAP_URL_LIMIT = 45_000;

function renderSitemapUrlSet(entries: SitemapEntry[], baseUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(entry => `  <url>
    <loc>${escapeXml(baseUrl + entry.url)}</loc>
    ${entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ''}
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`).join('\n')}
</urlset>`;
}

// Sitemap index keeps each child sitemap below Google's 50,000-URL limit.
seoRouter.get('/sitemap.xml', async (req, res) => {
  try {
    const baseUrl = await resolveRequestBaseUrl(req);
    const entries = await buildPublicSitemapEntries();
    const pageCount = Math.max(1, Math.ceil(entries.length / SITEMAP_URL_LIMIT));
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Array.from({ length: pageCount }, (_, index) => `  <sitemap><loc>${escapeXml(baseUrl + '/sitemap-' + (index + 1) + '.xml')}</loc></sitemap>`).join('\n')}
</sitemapindex>`;
    res.header('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  } catch {
    res.status(500).send('Error generating sitemap index');
  }
});

seoRouter.get('/sitemap-:page.xml', async (req, res) => {
  try {
    const page = Number(req.params.page);
    if (!Number.isSafeInteger(page) || page < 1) return res.status(404).send('Sitemap not found');
    const baseUrl = await resolveRequestBaseUrl(req);
    const entries = await buildPublicSitemapEntries();
    const start = (page - 1) * SITEMAP_URL_LIMIT;
    if (start >= entries.length) return res.status(404).send('Sitemap not found');
    res.header('Content-Type', 'application/xml; charset=utf-8');
    res.send(renderSitemapUrlSet(entries.slice(start, start + SITEMAP_URL_LIMIT), baseUrl));
  } catch {
    res.status(500).send('Error generating sitemap');
  }
});

// 2. Authoritative Robots.txt Generator
seoRouter.get('/robots.txt', async (req, res) => {
  try {
    const baseUrl = await resolveRequestBaseUrl(req);
    const robots = `User-agent: *
Allow: /
Allow: /jobs
Allow: /jobs/*
Allow: /government-jobs
Allow: /remote-jobs
Allow: /pakistan-jobs
Disallow: /admin
Disallow: /admin/*
Disallow: /account
Disallow: /account/*
Disallow: /api/auth/*
Disallow: /api/admin/*
Disallow: /api/applications/cv/*
Disallow: /api/scraper/*
Disallow: /api/transactions/*

Sitemap: ${baseUrl}/sitemap.xml
`;
    res.header('Content-Type', 'text/plain; charset=utf-8');
    res.send(robots);
  } catch (err: any) {
    res.status(500).send('Error generating robots.txt');
  }
});

// 3. Factual, Non-Invented JobPosting JSON-LD & Crawler Endpoint
seoRouter.get('/job-meta/:id', async (req, res) => {
  try {
    const job = (await JobRepository.getById(req.params.id)) || (await JobRepository.getBySlug(req.params.id));
    const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
    if (!job || !isJobEligibleForPublicSeo(job) || isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    const baseUrl = await resolveRequestBaseUrl(req);
    const cleanTitle = (job.title || '').replace(/[^\w\s-]/gi, '').trim();
    const locationStr = getSeoJobLocationLabel(job);
    const scaleStr = job.govtScale ? ` (${job.govtScale})` : '';

    const generatedMetaTitle = `${job.title}${scaleStr} at ${job.company} - ${locationStr} | Apply Online`;
    const metaTitle = String(job.seoTitle || generatedMetaTitle).slice(0, 120);
    const cleanDesc = (job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const excerpt = cleanDesc.slice(0, 160);
    const generatedMetaDescription = excerpt ? `${excerpt}... Apply for ${cleanTitle} at ${job.company}.` : `Apply online for ${cleanTitle} at ${job.company} in ${locationStr}.`;
    const metaDescription = String(job.seoDescription || generatedMetaDescription).slice(0, 320);

    // Only emit salary when both the numeric amount and an explicit, recognized
    // ISO currency are present. A bare "$" or missing currency is ambiguous and
    // must not be silently labelled PKR or USD on an international vacancy.
    let baseSalary: any = undefined;
    const supportedCurrencyCodes = new Set<string>((Intl as any).supportedValuesOf('currency'));
    if (job.salary && !['salary not disclosed', 'negotiable', 'confidential'].includes(String(job.salary).toLowerCase().trim())) {
      const numbers = String(job.salary).replace(/,/g, '').match(/\d+/g);
      const salaryCurrencyToken = String(job.salary).match(/\b[A-Z]{3}\b/i)?.[0] || '';
      const currency = String(job.currency || salaryCurrencyToken).trim().toUpperCase();
      if (numbers && numbers.length > 0 && supportedCurrencyCodes.has(currency)) {
        const minVal = parseInt(numbers[0], 10);
        const maxVal = numbers.length > 1 ? parseInt(numbers[1], 10) : minVal;
        if (minVal > 0) {
          baseSalary = {
            '@type': 'MonetaryAmount',
            currency,
            value: {
              '@type': 'QuantitativeValue',
              minValue: minVal,
              maxValue: maxVal,
              unitText: String(job.salary).toLowerCase().includes('hour') ? 'HOUR' : String(job.salary).toLowerCase().includes('year') ? 'YEAR' : 'MONTH'
            }
          };
        }
      }
    }

    // STRICT FACTUAL JSON-LD: DO NOT invent dates, validThrough, or fake locations
    const jsonLd: Record<string, any> = {
      '@context': 'https://schema.org/',
      '@type': 'JobPosting',
      title: job.title,
      description: job.description || metaDescription,
      datePosted: job.datePosted && !Number.isNaN(new Date(job.datePosted).getTime()) ? new Date(job.datePosted).toISOString().slice(0, 10) : undefined
    };

    // Valid identifier if available
    if (job.id || job.sourceJobId) {
      jsonLd.identifier = {
        '@type': 'PropertyValue',
        name: job.company || 'Job Portal',
        value: String(job.sourceJobId || job.id)
      };
    }

    // Emit the same validated deadline format used by Google indexing eligibility.
    const normalizedDeadline = normalizeGoogleJobDeadline(job.deadline || job.deadlineDate || job.closingDeadline);
    if (normalizedDeadline) jsonLd.validThrough = normalizedDeadline;
    jsonLd.url = buildCanonicalJobUrl(baseUrl, job);

    // Only emit employmentType if specified
    if (job.jobType) {
      if (job.jobType === 'Part-time') jsonLd.employmentType = 'PART_TIME';
      else if (job.jobType === 'Contract') jsonLd.employmentType = 'CONTRACTOR';
      else if (job.jobType === 'Internship') jsonLd.employmentType = 'INTERN';
      else if (job.jobType === 'Full-time') jsonLd.employmentType = 'FULL_TIME';
    }

    // Emit location data only when the country can be normalized to a recognized ISO 3166-1 alpha-2 code.
    const metaCountryCode = getGoogleJobCountryCode(job);
    if (isRemoteGoogleJob(job)) {
      jsonLd.jobLocationType = 'TELECOMMUTE';
      const applicantCountryRequirements = getGoogleJobCountryCodes(job).map(code => ({ '@type': 'Country', name: new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code }));
      if (applicantCountryRequirements.length === 1) jsonLd.applicantLocationRequirements = applicantCountryRequirements[0];
      else if (applicantCountryRequirements.length > 1) jsonLd.applicantLocationRequirements = applicantCountryRequirements;
    } else if ((job.city || job.province || job.location) && metaCountryCode) {
      jsonLd.jobLocation = {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          ...(job.city ? { addressLocality: job.city } : {}),
          ...(job.province ? { addressRegion: job.province } : {}),
          addressCountry: metaCountryCode
        }
      };
    }

    // Google supports confidential employers when the organization is not disclosed.
    jsonLd.hiringOrganization = {
      '@type': 'Organization',
      name: String(job.company || '').trim() || 'confidential',
      ...(job.companyWebsite ? { sameAs: job.companyWebsite } : {})
    };

    if (baseSalary) {
      jsonLd.baseSalary = baseSalary;
    }

    res.json({
      success: true,
      metaTitle,
      metaDescription,
      canonicalUrl: buildCanonicalJobUrl(baseUrl, job),
      jsonLd: isEligibleGoogleIndexingJob(job) ? jsonLd : null
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error generating job metadata' });
  }
});

// 4. Crawlable Public Job SSR HTML Page for Search Engines & Social Bots
seoRouter.get('/public-job/:idOrSlug', async (req, res) => {
  try {
    const job = (await JobRepository.getById(req.params.idOrSlug)) || (await JobRepository.getBySlug(req.params.idOrSlug));
    const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
    if (!job || !isJobEligibleForPublicSeo(job)) {
      return res.status(404).send(`<!DOCTYPE html><html><head><title>Job Not Found</title></head><body><h1>404 - Job Vacancy Not Found</h1><p>The requested vacancy may have been filled or expired.</p><p><a href="/">Return to Home</a></p></body></html>`);
    }

    if (isEarlyAccessJobLocked(job, pricing?.earlyAccess)) {
      const preview = buildEarlyAccessDisplayJob(job, pricing?.earlyAccess || {});
      const baseUrl = await resolveRequestBaseUrl(req);
      const canonicalUrl = buildCanonicalJobUrl(baseUrl, job);
      const previewFields = Object.entries(preview).filter(([key, value]) => key !== 'id' && key !== 'earlyAccessEndsAt' && value !== undefined && value !== null && value !== '');
      const previewHtml = previewFields.map(([key, value]) => `<p><strong>${escapeXml(key.replace(/([A-Z])/g, ' $1'))}:</strong> ${escapeXml(String(value))}</p>`).join('');
      const releaseAt = preview.earlyAccessEndsAt ? `<p>Public release: ${escapeXml(new Date(preview.earlyAccessEndsAt).toLocaleString('en-PK'))}</p>` : '';
      const gatedHtml = `<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Premium Early Access Opportunity | JobMarkaz</title><meta name="description" content="This vacancy is currently in Premium Early Access. Open JobMarkaz to view access options and available details."><meta name="robots" content="noindex,follow"><link rel="canonical" href="${escapeXml(canonicalUrl)}"></head><body style="font-family:Arial,sans-serif;max-width:820px;margin:32px auto;padding:0 20px;line-height:1.7;color:#0f172a"><a href="/">JobMarkaz</a><h1>${escapeXml(String(preview.title || 'Premium Early Access Opportunity'))}</h1><p>This vacancy is currently in Premium Early Access. Full details are shown only according to the site's access rules.</p>${previewHtml}${releaseAt}<p><a href="/?jobId=${encodeURIComponent(String(job.id || ''))}">Open this opportunity in JobMarkaz</a></p><p><a href="/jobs">Browse public jobs</a></p></body></html>`;
      res.setHeader('X-Robots-Tag', 'noindex,follow');
      res.header('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(gatedHtml);
    }

    const baseUrl = await resolveRequestBaseUrl(req);
    const canonicalUrl = `${baseUrl}/jobs/${job.slug || job.id}`;
    const cleanTitle = (job.title || '').replace(/[^\w\s-]/gi, '').trim();
    const locationStr = getSeoJobLocationLabel(job);
    const employerSlug = normalizeSeoCompanySlug(job.company);
    const employerJobs = employerSlug ? (await getPublicSeoJobs()).filter(item => normalizeSeoCompanySlug(item.company) === employerSlug) : [];
    const employerProfileLink = employerSlug && employerJobs.length >= 3 ? `<p><a href="/employers/${escapeXml(employerSlug)}">View ${escapeXml(job.company)} employer profile and current vacancies</a></p>` : '';
    const generatedPageTitle = `${job.title} at ${job.company} - ${locationStr} | Job Markaz`;
    const pageTitle = String(job.seoTitle || generatedPageTitle).slice(0, 120);
    const cleanDesc = (job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const generatedMetaDesc = cleanDesc.slice(0, 160) || `Apply online for ${job.title} at ${job.company}.`;
    const metaDesc = String(job.seoDescription || generatedMetaDesc).slice(0, 320);
    const metaKeywords = Array.isArray(job.seoKeywords)
      ? job.seoKeywords.filter((value: unknown) => typeof value === 'string').map((value: string) => value.trim()).filter(Boolean).slice(0, 20).join(', ')
      : '';
    // Only the original source posting date qualifies for JobPosting.
    const rawPostedDate = job.datePosted;
    const parsedPostedDate = rawPostedDate ? new Date(rawPostedDate) : null;
    const postedDate = parsedPostedDate && !Number.isNaN(parsedPostedDate.getTime())
      ? parsedPostedDate.toISOString().slice(0, 10)
      : '';
    const rawDeadline = job.deadline || job.deadlineDate || job.closingDeadline;
    const normalizedDeadline = normalizeGoogleJobDeadline(rawDeadline);
    const deadlineDate = normalizedDeadline || '';
    const employerName = String(job.company || '').trim() || 'confidential';
    const jobPosting: Record<string, any> = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: job.title,
      description: cleanDesc || metaDesc,
      url: canonicalUrl,
      identifier: {
        '@type': 'PropertyValue',
        name: employerName,
        value: String(job.sourceJobId || job.id || job.slug)
      },
      hiringOrganization: { '@type': 'Organization', name: employerName }
    };
    if (postedDate) jobPosting.datePosted = postedDate;
    if (normalizedDeadline) jobPosting.validThrough = normalizedDeadline;
    const isRemoteJob = isRemoteGoogleJob(job);
    const applicantCountryCodes = getGoogleJobCountryCodes(job);
    const countryCode = getGoogleJobCountryCode(job);
    if (isRemoteJob) {
      jobPosting.jobLocationType = 'TELECOMMUTE';
      const applicantCountryRequirements = applicantCountryCodes.map(code => ({ '@type': 'Country', name: new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code }));
      if (applicantCountryRequirements.length === 1) jobPosting.applicantLocationRequirements = applicantCountryRequirements[0];
      else if (applicantCountryRequirements.length > 1) jobPosting.applicantLocationRequirements = applicantCountryRequirements;
    } else if ((job.city || job.province || job.location) && countryCode) {
      jobPosting.jobLocation = {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          ...(job.city ? { addressLocality: job.city } : {}),
          ...(job.province ? { addressRegion: job.province } : {}),
          addressCountry: countryCode
        }
      };
    }
    const employmentTypes: Record<string, string> = {
      'Full-time': 'FULL_TIME',
      'Part-time': 'PART_TIME',
      Contract: 'CONTRACTOR',
      Internship: 'INTERN'
    };
    if (job.jobType && employmentTypes[job.jobType]) jobPosting.employmentType = employmentTypes[job.jobType];
    const jobPostingJsonLd = isEligibleGoogleIndexingJob(job) && postedDate && (isRemoteJob || Boolean(jobPosting.jobLocation))
      ? JSON.stringify(jobPosting).replace(/</g, '\\u003c')
      : '';

    const breadcrumbJsonLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl + '/' },
        { '@type': 'ListItem', position: 2, name: 'Jobs', item: baseUrl + '/jobs' },
        { '@type': 'ListItem', position: 3, name: job.title, item: canonicalUrl }
      ]
    }).replace(/</g, '\\u003c');

    const sponsored = await renderSeoSponsoredPlacements('jobs');
    const tierBadges = renderSeoJobTierBadges(job, sponsored.jobTierLabels, sponsored.jobTierEnabled);
    const html = `<!doctype html>
<html lang="en-PK">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeXml(pageTitle)}</title>
  <meta name="description" content="${escapeXml(metaDesc)}">
  ${metaKeywords ? `<meta name="keywords" content="${escapeXml(metaKeywords)}">` : ''}
  <meta name="robots" content="index,follow,max-image-preview:large">
  <link rel="canonical" href="${escapeXml(canonicalUrl)}">
  ${jobPostingJsonLd ? `<script type="application/ld+json">${jobPostingJsonLd}</script>` : ''}
  <script type="application/ld+json">${breadcrumbJsonLd}</script>
  <meta property="og:site_name" content="JobMarkaz">
  <meta property="og:title" content="${escapeXml(pageTitle)}">
  <meta property="og:description" content="${escapeXml(metaDesc)}">
  <meta property="og:url" content="${escapeXml(canonicalUrl)}">
  <meta property="og:type" content="article">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeXml(pageTitle)}">
  <meta name="twitter:description" content="${escapeXml(metaDesc)}">
  <style>
    *{box-sizing:border-box}body{margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.7}
    a{color:#6ee7b7} .jm-wrap{max-width:1120px;margin:0 auto;padding:18px 16px 48px}.jm-header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 0;border-bottom:1px solid #1e293b}
    .jm-brand{font-size:22px;font-weight:900;color:#34d399;text-decoration:none;letter-spacing:-.04em}.jm-nav{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;font-weight:700}.jm-nav a{text-decoration:none;color:#cbd5e1}
    .jm-card{background:#0f172a;border:1px solid #1e293b;border-radius:20px;padding:clamp(20px,4vw,38px);box-shadow:0 18px 55px rgba(15,23,42,.08);margin-top:22px}
    .jm-eyebrow{display:inline-block;padding:5px 10px;border-radius:999px;background:#064e3b;color:#a7f3d0;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
    .jm-title{font-size:clamp(28px,5vw,42px);line-height:1.15;letter-spacing:-.035em;margin:14px 0 8px;color:#f8fafc}.jm-meta{color:#94a3b8;font-size:14px}
    .jm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:22px 0}.jm-fact{padding:14px;border:1px solid #334155;border-radius:12px;background:#0b1220}.jm-fact strong{display:block;color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.05em}.jm-fact span{display:block;color:#f8fafc;font-weight:700;margin-top:3px}
    .jm-cta{display:inline-flex;align-items:center;justify-content:center;padding:12px 20px;background:#047857;color:#fff;border-radius:10px;text-decoration:none;font-weight:800}.jm-footer{margin-top:26px;padding-top:18px;border-top:1px solid #334155;color:#94a3b8;font-size:13px}
    @media(max-width:640px){.jm-grid{grid-template-columns:1fr}.jm-nav{gap:10px}.jm-wrap{padding-left:12px;padding-right:12px}}
  </style>
</head>
<body>
  <div class="jm-wrap">
    <header class="jm-header">
      <a class="jm-brand" href="/">JobMarkaz</a>
      <nav class="jm-nav" aria-label="Main navigation"><a href="/jobs">Browse Jobs</a><a href="/job-discovery">Categories &amp; Locations</a><a href="/career-guidance">Career Guidance</a></nav>
    </header>
    ${sponsored.announcement}${sponsored.top}${sponsored.mini}
    <nav aria-label="Breadcrumb" class="jm-meta" style="margin:18px 0"><a href="/">Home</a> / <a href="/jobs">Jobs</a> / ${escapeXml(job.title)}</nav>
    <main class="jm-card">
      <span class="jm-eyebrow">Verified public listing · JobMarkaz</span>
      <h1 class="jm-title">${escapeXml(job.title)}</h1>
      ${tierBadges}
      <p class="jm-meta"><strong>${escapeXml(job.company || 'Employer not specified')}</strong> · ${escapeXml(locationStr)}</p>
      ${employerProfileLink}
      <div class="jm-grid">
        <div class="jm-fact"><strong>Location</strong><span>${escapeXml(locationStr)}</span></div>
        <div class="jm-fact"><strong>Job Type</strong><span>${escapeXml(job.jobType || job.employmentType || 'Not specified')}</span></div>
        <div class="jm-fact"><strong>Salary</strong><span>${escapeXml(job.salary || 'Not disclosed')}</span></div>
        <div class="jm-fact"><strong>Application Deadline</strong><span>${escapeXml(deadlineDate || 'Check vacancy notice')}</span></div>
      </div>
      ${sponsored.promos}
      <section aria-labelledby="job-description-heading">
        <h2 id="job-description-heading">Job Description</h2>
        <div style="white-space:pre-line;color:#cbd5e1">${escapeXml(cleanDesc || 'Please open the listing in JobMarkaz to review the full vacancy information.')}</div>
      </section>
      <p style="margin-top:28px"><a class="jm-cta" href="/?jobId=${encodeURIComponent(String(job.id || ''))}">View Details &amp; Apply</a></p>
      <footer class="jm-footer"><a href="/jobs">Browse more jobs</a> · <a href="/job-discovery">Explore job categories, cities and provinces</a> · <a href="/career-guidance">Career guidance</a><p>Always confirm eligibility and application instructions from the employer's official vacancy notice.</p></footer>
    </main>
  </div>
  ${sponsored.trackingScript}
</body>
</html>`;

    res.header('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err: any) {
    res.status(500).send('Error rendering job page');
  }
});

// Crawlable category landing pages are emitted only when real inventory is available.
seoRouter.get('/public-category/:slug', async (req, res) => {
  try {
    const slug = String(req.params.slug || '').toLowerCase();
    const allJobs = await getPublicSeoJobs();
    const category = getSeoCategories(allJobs).find(item => item.slug === slug);
    if (!category) return res.status(404).send('Category not found');
    const jobs = allJobs.filter(job => matchesSeoLandingCategory(job, category));
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const baseUrl = await resolveRequestBaseUrl(req);
    res.header('Content-Type', 'text/html; charset=utf-8');
    return res.send(await renderSeoLandingPage(category.title, category.description, `${baseUrl}/jobs/category/${slug}`, jobs, category.title, 'category'));
  } catch {
    return res.status(500).send('Error rendering category page');
  }
});

// City landing pages are emitted only when at least three active approved vacancies exist.
seoRouter.get('/public-city/:city', async (req, res) => {
  try {
    const citySlug = normalizeSeoCitySlug(req.params.city);
    const allJobs = await getPublicSeoJobs();
    const cityConfig = getSeoCities(allJobs).find(item => item.slug === citySlug);
    if (!cityConfig) return res.status(404).send('City not found');
    const jobs = allJobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.city) === citySlug);
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const title = `Latest Jobs in ${cityConfig.name}`;
    const description = `Explore current job vacancies in ${cityConfig.name}. Review employer, location and application details on JobMarkaz.`;
    const baseUrl = await resolveRequestBaseUrl(req);
    res.header('Content-Type', 'text/html; charset=utf-8');
    return res.send(await renderSeoLandingPage(title, description, `${baseUrl}/jobs/city/${citySlug}`, jobs, `${cityConfig.name} jobs`, 'city'));
  } catch {
    return res.status(500).send('Error rendering city page');
  }
});

// District pages use the same approved, active inventory and shared public SEO shell.
seoRouter.get('/public-district/:district', async (req, res) => {
  try {
    const districtSlug = normalizeSeoCitySlug(req.params.district);
    const allJobs = await getPublicSeoJobs();
    const districtConfig = getSeoDistricts(allJobs).find(item => item.slug === districtSlug);
    if (!districtConfig) return res.status(404).send('District not found');
    const jobs = allJobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.district) === districtSlug);
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const title = `Latest Jobs in ${districtConfig.name}, Pakistan`;
    const description = `Explore current approved job vacancies in ${districtConfig.name}, Pakistan. Review employer, location and application details on JobMarkaz.`;
    const baseUrl = await resolveRequestBaseUrl(req);
    res.header('Content-Type', 'text/html; charset=utf-8');
    return res.send(await renderSeoLandingPage(title, description, `${baseUrl}/jobs/district/${districtSlug}`, jobs, `${districtConfig.name} jobs`, 'district'));
  } catch {
    return res.status(500).send('Error rendering district page');
  }
});

// International country pages use only the matching ISO country code and active public inventory.
seoRouter.get('/public-country/:country', async (req, res) => {
  try {
    const countrySlug = normalizeSeoCountrySlug(req.params.country);
    const allJobs = await getPublicSeoJobs();
    const countryConfig = getSeoCountries(allJobs).find(item => item.slug === countrySlug);
    if (!countryConfig) return res.status(404).send('Country not found');
    const jobs = allJobs.filter(job => getGoogleJobCountryCodes(job).includes(countryConfig.code) || (countryConfig.code === 'PK' && isPakistanSeoJob(job)));
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const title = `Latest Jobs in ${countryConfig.name}`;
    const description = `Explore current approved job vacancies in ${countryConfig.name}. Review employer, work location and application details on JobMarkaz.`;
    const baseUrl = await resolveRequestBaseUrl(req);
    res.header('Content-Type', 'text/html; charset=utf-8');
    return res.send(await renderSeoLandingPage(title, description, `${baseUrl}/jobs/country/${countrySlug}`, jobs, `${countryConfig.name} jobs`, 'country'));
  } catch {
    return res.status(500).send('Error rendering country page');
  }
});

// Province pages are generated from the same approved, active and non-Early-Access inventory.
seoRouter.get('/public-province/:province', async (req, res) => {
  try {
    const province = getSeoProvince(req.params.province);
    if (!province) return res.status(404).send('Province not found');
    const allJobs = await getPublicSeoJobs();
    const jobs = allJobs.filter(job => isPakistanSeoJob(job) && jobMatchesSeoProvince(job, province));
    if (jobs.length < 3) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const title = `Latest Jobs in ${province.name}, Pakistan`;
    const description = `Explore current approved job vacancies across ${province.name}, Pakistan. Review city, employer and application details on JobMarkaz.`;
    const baseUrl = await resolveRequestBaseUrl(req);
    res.header('Content-Type', 'text/html; charset=utf-8');
    return res.send(await renderSeoLandingPage(title, description, `${baseUrl}/jobs/province/${province.slug}`, jobs, `${province.name} jobs`, 'province'));
  } catch {
    return res.status(500).send('Error rendering province page');
  }
});

// Compact live directory data for the themed guest navigation. Counts use the same
// approved, active, non-expired and non-early-access inventory as public SEO pages.
seoRouter.get('/directory', async (_req, res) => {
  try {
    const jobs = await getPublicSeoJobs();
    const categories = getSeoCategories(jobs).map(category => ({
      label: category.title,
      href: '/jobs/category/' + category.slug,
      count: jobs.filter(job => matchesSeoLandingCategory(job, category)).length
    })).filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const cities = getSeoCities(jobs).map(city => ({
      label: city.name,
      href: '/jobs/city/' + city.slug,
      count: jobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.city) === city.slug).length
    })).filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const countries = getSeoCountries(jobs).map(country => ({
      label: country.name,
      href: '/jobs/country/' + country.slug,
      count: jobs.filter(job => getGoogleJobCountryCodes(job).includes(country.code) || (country.code === 'PK' && isPakistanSeoJob(job))).length
    })).filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const employerCounts = new Map<string, { label: string; count: number }>();
    for (const job of jobs) {
      const label = String(job.company || '').trim();
      const slug = normalizeSeoCompanySlug(label);
      if (!label || !slug) continue;
      const item = employerCounts.get(slug) || { label, count: 0 };
      item.count += 1;
      employerCounts.set(slug, item);
    }
    const provinces = SEO_PROVINCES.map(province => ({ label: province.name, href: '/jobs/province/' + province.slug, count: jobs.filter(job => isPakistanSeoJob(job) && jobMatchesSeoProvince(job, province)).length }))
      .filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const districts = getSeoDistricts(jobs).map(district => ({ label: district.name, href: '/jobs/district/' + district.slug, count: jobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.district) === district.slug).length }))
      .filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const employers = [...employerCounts.entries()]
      .filter(([, item]) => item.count >= 3)
      .map(([slug, item]) => ({ label: item.label, href: '/employers/' + slug, count: item.count }))
      .sort((a, b) => b.count - a.count);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.json({ success: true, totals: { jobs: jobs.length, categories: categories.length, cities: cities.length, countries: countries.length, provinces: provinces.length, districts: districts.length, employers: employers.length }, categories, cities, countries, provinces, districts, employers });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Could not load public job directory.' });
  }
});

// Public directory makes eligible category, city and employer pages discoverable to guest visitors.
seoRouter.get('/public-discovery', async (req, res) => {
  try {
    const sponsored = await renderSeoSponsoredPlacements('jobs');
    const jobs = await getPublicSeoJobs();
    const baseUrl = await resolveRequestBaseUrl(req);
    const discoveryIndexable = jobs.length >= 3;
    if (!discoveryIndexable) res.setHeader('X-Robots-Tag', 'noindex,follow');
    const categoryLinks = getSeoCategories(jobs).map(category => ({
      label: category.title,
      href: '/jobs/category/' + category.slug,
      count: jobs.filter(job => matchesSeoLandingCategory(job, category)).length
    })).filter(item => item.count >= 3);
    const cityLinks = getSeoCities(jobs).map(city => ({
      label: 'Jobs in ' + city.name,
      href: '/jobs/city/' + city.slug,
      count: jobs.filter(job => normalizeSeoCitySlug(job.city) === city.slug).length
    })).filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const countryLinks = getSeoCountries(jobs).map(country => ({
      label: 'Jobs in ' + country.name,
      href: '/jobs/country/' + country.slug,
      count: jobs.filter(job => getGoogleJobCountryCodes(job).includes(country.code) || (country.code === 'PK' && isPakistanSeoJob(job))).length
    })).filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const provinceLinks = SEO_PROVINCES.map(province => ({ label: 'Jobs in ' + province.name, href: '/jobs/province/' + province.slug, count: jobs.filter(job => isPakistanSeoJob(job) && jobMatchesSeoProvince(job, province)).length }))
      .filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const districtLinks = getSeoDistricts(jobs).map(district => ({ label: 'Jobs in ' + district.name, href: '/jobs/district/' + district.slug, count: jobs.filter(job => isPakistanSeoJob(job) && normalizeSeoCitySlug(job.district) === district.slug).length }))
      .filter(item => item.count >= 3).sort((a, b) => b.count - a.count);
    const employers = new Map<string, { name: string; count: number }>();
    for (const job of jobs) {
      const name = String(job.company || '').trim();
      const slug = normalizeSeoCompanySlug(name);
      if (!name || !slug) continue;
      const current = employers.get(slug) || { name, count: 0 };
      current.count += 1;
      employers.set(slug, current);
    }
    const employerLinks = [...employers.entries()].filter(([, item]) => item.count >= 3)
      .map(([slug, item]) => ({ label: item.name + ' jobs', href: '/employers/' + slug, count: item.count }))
      .sort((a, b) => b.count - a.count);
    const renderLinks = (items: Array<{ label: string; href: string; count: number }>) => items.length
      ? '<ul>' + items.map(item => '<li><a style="color:#6ee7b7;text-decoration:none" href="' + escapeXml(item.href) + '">' + escapeXml(item.label) + '</a> (' + item.count + ')</li>').join('') + '</ul>'
      : '<p>Only sections with at least three active approved jobs are listed here. Thin pages remain available directly but are not linked for indexing.</p>';
    const directoryItems = [...categoryLinks, ...cityLinks, ...countryLinks, ...provinceLinks, ...districtLinks, ...employerLinks];
    const directoryCanonical = baseUrl + '/job-discovery';
    const directorySchema = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          '@id': directoryCanonical + '#webpage',
          name: 'Global & Pakistan Job Directory: Jobs by Country, City, District and Category',
          description: 'Explore current approved jobs across countries, including Pakistan, by country, category, city, district, province and employer.',
          url: directoryCanonical,
          inLanguage: 'en-PK',
          isPartOf: { '@type': 'WebSite', '@id': baseUrl + '/#website', name: 'JobMarkaz', url: baseUrl + '/' },
          publisher: { '@type': 'Organization', name: 'JobMarkaz', url: baseUrl + '/' },
          mainEntity: {
            '@type': 'ItemList',
            name: 'Pakistan jobs by category, city, district, province and employer',
            numberOfItems: directoryItems.length,
            itemListElement: directoryItems.map((item, index) => ({
              '@type': 'ListItem', position: index + 1, name: item.label, url: baseUrl + item.href
            }))
          }
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl + '/' },
            { '@type': 'ListItem', position: 2, name: 'Job Directory', item: directoryCanonical }
          ]
        }
      ]
    }).replace(/</g, '\\u003c');
    const html = '<!doctype html><html lang="en-PK"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Global &amp; Pakistan Job Directory by Country, City &amp; Category | JobMarkaz</title><meta name="description" content="Explore current approved jobs in Pakistan by category, city, district, province and employer. Browse updated vacancy counts and discover job listings on JobMarkaz."><meta name="robots" content="' + (discoveryIndexable ? 'index,follow,max-image-preview:large' : 'noindex,follow') + '"><link rel="canonical" href="' + escapeXml(directoryCanonical) + '"><meta property="og:site_name" content="JobMarkaz"><meta property="og:locale" content="en_PK"><meta property="og:title" content="Pakistan Job Directory: Jobs by City, District &amp; Category | JobMarkaz"><meta property="og:description" content="Explore current approved jobs in Pakistan by category, city, district, province and employer."><meta property="og:url" content="' + escapeXml(directoryCanonical) + '"><meta property="og:type" content="website"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="Global Job Directory by Country and City | JobMarkaz"><meta name="twitter:description" content="Browse approved jobs across countries by country, category, city, district, province and employer."><script type="application/ld+json">' + directorySchema + '</script></head><body style="margin:0;background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,sans-serif"><div style="min-height:100vh;background:radial-gradient(ellipse at top,#064e3b 0%,#020617 48%);padding:24px 16px"><main class="jm-discovery-page" style="max-width:1120px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:22px;padding:clamp(18px,4vw,36px);line-height:1.8"><header class="jm-site-header"><a class="jm-site-brand" href="/" aria-label="JobMarkaz Home">JobMarkaz</a><nav class="jm-site-nav" aria-label="Main navigation"><a href="/">Home</a><a href="/jobs">Browse Jobs</a><a href="/job-discovery" aria-current="page">Explore Job Directory</a><a href="/career-guidance">Career Guidance &amp; Free Guides</a></nav></header>' + sponsored.announcement + sponsored.top + sponsored.mini + '<h1 style="font-size:clamp(28px,5vw,42px);font-weight:900;color:#f8fafc">Explore Jobs by Country, Category, City, District &amp; Province</h1><p style="color:#cbd5e1">Explore current approved job opportunities in Pakistan and worldwide by country, category, city, district, province and employer. Counts update from active public listings. Only sections with enough current approved vacancies are linked here, helping visitors reach useful job listings.</p><section id="categories"><h2 style="color:#6ee7b7">Jobs by Category</h2>' + renderLinks(categoryLinks) + '</section>' + sponsored.promos + '<section id="countries"><h2 style="color:#6ee7b7">Jobs by Country</h2>' + renderLinks(countryLinks) + '</section><section id="cities"><h2 style="color:#6ee7b7">Jobs by City</h2>' + renderLinks(cityLinks) + '</section><section id="provinces"><h2 style="color:#6ee7b7">Jobs by Province</h2>' + renderLinks(provinceLinks) + '</section><section id="districts"><h2 style="color:#6ee7b7">Jobs by District</h2>' + renderLinks(districtLinks) + '</section><section id="employers"><h2 style="color:#6ee7b7">Employer Job Pages</h2>' + renderLinks(employerLinks) + '</section><section><h2 style="color:#6ee7b7">Career Guidance</h2><p><a style="color:#6ee7b7" href="/career-guidance">View free career guides</a></p></section><footer style="margin-top:28px;border-top:1px solid #334155;padding-top:18px"><a style="color:#6ee7b7" href="/jobs">Browse all jobs</a></footer></main></div>' + sponsored.trackingScript + '</body></html>';
    return res.type('html').send(await enhanceSeoPage(applyPublicSeoPageStyles(html)));
  } catch {
    return res.status(500).send('Error rendering public job directory');
  }
});

// Google Indexing API is restricted to eligible JobPosting detail URLs; secrets stay in server environment variables.
seoRouter.get('/indexing/status', requireAdminPermission('seo.manage'), async (_req, res) => {
  try {
    res.json({ success: true, status: await getGoogleIndexingQueueStatus() });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not read Google Indexing queue status.' });
  }
});

seoRouter.post('/indexing/queue-active', requireAdminPermission('seo.manage'), async (req, res) => {
  try {
    // Public SEO source already excludes Pending, Rejected, Suspended and expired jobs.
    // Process a small, visible batch so the admin can see genuine progress on mobile.
    const jobs = await getPublicSeoJobs();
    const offset = Math.max(0, Math.min(jobs.length, Math.floor(Number(req.body?.offset) || 0)));
    const batch = jobs.slice(offset, offset + 50);
    const { pricing } = await PricingRepository.getResilientReadOnlyConfig();
    const reasonCounts: Record<string, number> = {};
    let schemaEligible = 0;
    let earlyAccessSkipped = 0;
    let queued = 0;
    let notQueued = 0;

    for (let index = 0; index < batch.length; index += 25) {
      const chunk = batch.slice(index, index + 25);
      const results = await Promise.all(chunk.map(async (job) => {
        const reasons = getGoogleIndexingEligibilityReasons(job);
        if (reasons.length) return { queued: false, reasons };
        if (isEarlyAccessJobLocked(job, pricing?.earlyAccess)) return { queued: false, reasons: ['early_access_policy_locked'] };
        schemaEligible += 1;
        const added = await enqueueGoogleIndexingNotification(job, 'URL_UPDATED');
        return { queued: added, reasons: added ? [] : ['already_queued_submitted_or_enqueue_skipped'] };
      }));
      for (const result of results) {
        if (result.queued) queued += 1;
        else notQueued += 1;
        for (const reason of result.reasons) reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
        if (result.reasons.includes('early_access_policy_locked')) earlyAccessSkipped += 1;
      }
    }

    const nextOffset = offset + batch.length;
    res.json({
      success: true,
      publicActiveApproved: jobs.length,
      checked: batch.length,
      schemaEligible,
      queued,
      notQueued,
      earlyAccessSkipped,
      reasonCounts,
      offset,
      nextOffset: nextOffset < jobs.length ? nextOffset : 0,
      hasMore: nextOffset < jobs.length,
      message: 'This batch was checked. Pending and non-public jobs are excluded. Google notifications are sent later by the scheduled worker.'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not queue active job URLs.' });
  }
});

seoRouter.post('/indexing/retry-failed', requireAdminPermission('seo.manage'), async (_req, res) => {
  try {
    const retried = await retryFailedGoogleIndexingNotifications();
    res.json({ success: true, retried, message: retried + ' failed Google Indexing notification(s) returned to the queue.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Could not retry failed Google Indexing notifications.' });
  }
});

// Read-only inventory report. Counts use the same public, approved, non-expired
// inventory as landing pages; this is not a Google indexing-status report.
seoRouter.get('/coverage', requireAdminPermission('seo.manage'), async (_req, res) => {
  try {
    const jobs = await getPublicSeoJobs();
    const summarize = (key: (job: any) => string[]) => {
      const groups = new Map<string, { jobs: number; employers: Set<string> }>();
      for (const job of jobs) {
        for (const name of new Set(key(job).filter(Boolean))) {
          const group = groups.get(name) || { jobs: 0, employers: new Set<string>() };
          group.jobs++;
          const employer = normalizeSeoCompanySlug(job.company);
          if (employer) group.employers.add(employer);
          groups.set(name, group);
        }
      }
      return [...groups.entries()].map(([name, group]) => ({
        name, jobs: group.jobs, employers: group.employers.size,
        meetsLandingJobCount: group.jobs >= 3
      })).sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
    };
    const clean = (value: unknown) => String(value || '').trim();
    const categories = getSeoCategories(jobs).map(category => ({
      name: category.title,
      slug: category.slug,
      jobs: jobs.filter(job => matchesSeoLandingCategory(job, category)).length,
      employers: new Set(jobs.filter(job => matchesSeoLandingCategory(job, category))
        .map(job => normalizeSeoCompanySlug(job.company)).filter(Boolean)).size
    }));
    res.json({
      success: true,
      publicActiveApproved: jobs.length,
      pakistanCities: summarize(job => isPakistanSeoJob(job) ? [clean(job.city)] : []),
      pakistanDistricts: summarize(job => isPakistanSeoJob(job) ? [clean(job.district)] : []),
      pakistanProvinces: SEO_PROVINCES.map(province => {
        const matches = jobs.filter(job => isPakistanSeoJob(job) && jobMatchesSeoProvince(job, province));
        return { name: province.name, slug: province.slug, jobs: matches.length,
          employers: new Set(matches.map(job => normalizeSeoCompanySlug(job.company)).filter(Boolean)).size };
      }),
      countries: getSeoCountries(jobs).map(country => {
        const matches = jobs.filter(job => getGoogleJobCountryCodes(job).includes(country.code) || (country.code === 'PK' && isPakistanSeoJob(job)));
        return { ...country, jobs: matches.length,
          employers: new Set(matches.map(job => normalizeSeoCompanySlug(job.company)).filter(Boolean)).size };
      }),
      categories,
      note: 'Counts are inventory only; Google indexing and page quality require separate verification.'
    });
  } catch {
    res.status(500).json({ success: false, message: 'Could not load SEO coverage.' });
  }
});

// 5. Site SEO Config (GET / PUT)
seoRouter.get('/config', async (req, res) => {
  try {
    const config = await SeoRepository.getConfig();
    res.json({ success: true, config });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error fetching SEO config' });
  }
});

seoRouter.put('/config', requireAdminPermission('seo.manage'), async (req, res) => {
  try {
    const updated = await SeoRepository.saveConfig(req.body);
    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
      role: (req as any).user?.role || 'SEO Manager',
      action: 'SEO Configuration Updated',
      target: updated.siteTitle || 'Meta Settings',
      status: 'Success'
    }, 'PUT /api/seo/config');
    res.json({
      success: true,
      config: updated,
      message: 'SEO configuration updated successfully!',
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    const isValidationError = Boolean(err?.message && err.message.startsWith('Validation Error'));
    res.status(isValidationError ? 400 : 500).json({ success: false, message: err.message || 'Error saving SEO config' });
  }
});
