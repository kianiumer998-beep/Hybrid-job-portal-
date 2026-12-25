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
assert.match(seoIntro, /seo-intro-card[\\s\\S]*p-4[\\s\\S]*sm:p-5/, 'SEO intro card uses compact padding');
assert.match(seoIntro, /break-words/, 'dynamic SEO tags wrap inside the card rather than overflowing');
assert.match(seoIntro, /Provincial Government Jobs/);
assert.match(seoIntro, /Eligibility.*How to Apply/);
assert.match(seoRoutes, /Federal Government Jobs in Pakistan/);
assert.match(seoRoutes, /Provincial Government Jobs/);
assert.match(seoRoutes, /departmentsForSeo\(jobs\)/);

console.log('Public page navigation and SEO intro tests passed.');
