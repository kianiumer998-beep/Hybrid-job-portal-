import { matchesSeoCategory, normalizeSeoCitySlug } from './seoCategoryMatching';
import { getSeoProvince, jobMatchesSeoProvince } from '../../server/services/seoProvince';

export type SeoFeedScope = { kind: 'category' | 'city' | 'province' | 'employer'; slug: string; title: string; description?: string };

const SEO_CATEGORY_PATH_ALIASES: Record<string, string> = {
  '/government-jobs': 'government',
  '/remote-jobs': 'remote'
};

export function getSeoFeedScopeFromPath(pathname: string, title = 'Job opportunities'): SeoFeedScope | null {
  const path = String(pathname || '').split('?')[0].replace(/\\/+$/, '') || '/';
  const aliasCategory = SEO_CATEGORY_PATH_ALIASES[path.toLowerCase()];
  if (aliasCategory) return { kind: 'category', slug: aliasCategory, title };

  const parts = path.split('/').filter(Boolean);
  let kind: SeoFeedScope['kind'] | undefined;
  let slug = '';
  if (parts.length === 3 && parts[0] === 'jobs' && ['category', 'city', 'province'].includes(parts[1])) {
    kind = parts[1] as SeoFeedScope['kind'];
    slug = parts[2];
  } else if (parts.length === 2 && parts[0] === 'employers') {
    kind = 'employer';
    slug = parts[1];
  }
  if (!kind || !slug) return null;
  try { slug = decodeURIComponent(slug); } catch { return null; }
  return { kind, slug, title };
}

export function readSeoFeedScope(): SeoFeedScope | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const root = document.getElementById('root');
  if (root?.dataset.seoLanding !== 'true') return null;
  const scope = getSeoFeedScopeFromPath(window.location.pathname, root.querySelector('h1')?.textContent?.trim() || 'Job opportunities');
  if (!scope) return null;
  const metaDescription = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content?.trim();
  return { ...scope, ...(metaDescription ? { description: metaDescription } : {}) };
}

export function matchesSeoFeedScope(job: any, scope: SeoFeedScope | null): boolean {
  if (!scope) return true;
  if (scope.kind === 'category') return matchesSeoCategory(job, scope.slug);
  if (scope.kind === 'city') return normalizeSeoCitySlug(job.city) === scope.slug;
  if (scope.kind === 'employer') return normalizeSeoCitySlug(job.company) === scope.slug;
  const province = getSeoProvince(scope.slug);
  return Boolean(province && jobMatchesSeoProvince(job, province));
}
