import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const html = readFileSync(join(root, 'index.html'), 'utf8');
const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
const css = readFileSync(join(root, 'src', 'index.css'), 'utf8');
const seoIntro = readFileSync(join(root, 'src', 'components', 'SeoLandingIntro.tsx'), 'utf8');
const seoRoutes = readFileSync(join(root, 'server', 'routes', 'seoRoutes.ts'), 'utf8');

const bootstrapIndex = html.indexOf("history.scrollRestoration = 'manual'");
const moduleIndex = html.indexOf('type="module"');
assert.ok(bootstrapIndex > -1 && moduleIndex > bootstrapIndex, 'scroll restoration is disabled in the document head before the app bundle loads');
assert.match(html, /data-initial-page-pending/);
assert.match(html, /addEventListener\('pageshow'/, 'scroll is reset after browser restoration before content is revealed');
assert.match(css, /html\[data-initial-page-pending="true"\] body[\s\S]*visibility:\s*hidden/, 'footer cannot flash while the browser restores the previous scroll position');
assert.match(app, /useLayoutEffect\(\(\) => \{/);
assert.match(app, /behavior: 'auto' as ScrollBehavior/, 'React navigation uses a non-animated top reset');
assert.match(app, /if \(!pendingScrollTargetRef\.current\)/, 'explicit in-page navigation targets are preserved');
assert.match(css, /overflow-anchor:\s*none/, 'late-loading ads and job cards cannot anchor the viewport at the footer');
assert.match(app, /seoFeedScope \? \([\s\S]*<SeoLandingIntro scope=\{seoFeedScope\}/, 'SEO pages use their own purpose-specific introduction instead of the generic homepage hero');
assert.match(app, /!seoFeedScope && <Filters/, 'SEO pages do not show redundant region and recent filters');
assert.match(seoIntro, /Federal Government Jobs in Pakistan/);
assert.match(seoIntro, /text-xl font-black leading-tight text-white sm:text-3xl/, 'SEO H1 is visually more compact without changing its text');
assert.match(seoIntro, /seo-intro-card[\s\S]*p-4[\s\S]*sm:p-5/, 'SEO intro card uses compact padding');
assert.match(seoIntro, /break-words/, 'dynamic SEO tags wrap inside the card rather than overflowing');
assert.match(seoIntro, /Provincial Government Jobs/);
assert.match(seoIntro, /Eligibility.*How to Apply/);
assert.match(seoRoutes, /Federal Government Jobs in Pakistan/);
assert.match(seoRoutes, /Provincial Government Jobs/);
assert.match(seoRoutes, /departmentsForSeo\(jobs\)/);

const publicPages = readFileSync(join(root, 'src', 'components', 'PublicSeoLandingPages.tsx'), 'utf8');
const server = readFileSync(join(root, 'server.ts'), 'utf8');
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
assert.match(app, /import \{ Header \} from '\.\/components\/Header';/, 'public landing pages keep the original shared React Header');
assert.match(app, /import \{ TopBannerAd \} from '\.\/components\/ads\/TopBannerAd';/, 'public landing pages keep the original paid top banner component');
assert.match(app, /import \{ MiniBarTicker \} from '\.\/components\/ads\/MiniBarTicker';/, 'public landing pages keep the original ticker component');
assert.match(app, /publicSeoLandingPage \? <PublicSeoLandingPages page=\{publicSeoLandingPage\} \/>/, 'only the two public landing routes switch their content inside the existing app shell');
assert.match(app, /siteSeoConfig\.announcementBanner\?\.enabled/, 'announcement bar still follows the authoritative admin enable switch');
assert.match(app, /topSectionEnabled && !isAdsLoading/, 'paid top banner still follows the existing landing placement and inventory gates');
assert.match(app, /!isPricingReady \|\| isAdsLoading \|\| !miniBarEnabled \|\| !miniBarLocations\.includes\(location\)/, 'ticker still follows admin placement locations and waits for authoritative settings');
assert.match(publicPages, /fetch\('\/api\/seo\/directory'/, 'directory content uses the existing live public directory API');
assert.match(publicPages, /data-public-seo-page="directory"/, 'directory content is purpose-specific');
assert.match(publicPages, /data-public-seo-page="career"/, 'career guidance content is purpose-specific');
assert.match(publicPages, /CAREER_GUIDES\.map/, 'career guidance page renders the six existing guide destinations');
assert.match(server, /if \(pathname === '\/job-discovery' \|\| pathname === '\/career-guidance'\)[\s\S]*?return next\(\);/, 'the two landing pages fall through to the React app instead of a duplicate server-rendered shell');
assert.ok(server.includes("else if (/^[/]career-guidance[/][^/]+$/.test(pathname))"), 'individual guide detail pages retain their existing SEO route');
for (const route of ['/job-discovery', '/career-guidance']) {
  assert.equal(vercel.rewrites.find((rewrite: any) => rewrite.source === route)?.destination, '/index.html', route + ' loads the shared React app on Vercel too');
}
assert.equal(vercel.rewrites.find((rewrite: any) => rewrite.source === '/career-guidance/:slug')?.destination, 'https://hybrid-job-portal.onrender.com/api/seo/public-career-guidance/:slug', 'individual guide detail SEO routing remains unchanged');

assert.match(publicPages, /link\[rel="canonical"\]/, 'the React-rendered landing pages update their canonical URL');
assert.match(publicPages, /document\.title = isDirectory/, 'the React-rendered landing pages set purpose-specific page titles');

console.log('Public page navigation and SEO intro tests passed.');
