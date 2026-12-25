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
assert.match(html, /window\.scrollTo\(0, 0\)/, 'landing document resets restored browser scroll before paint');
assert.match(app, /useLayoutEffect\(\(\) => \{/);
assert.match(app, /behavior: 'auto' as ScrollBehavior/, 'React navigation uses a non-animated top reset');
assert.match(app, /if \(!pendingScrollTargetRef\.current\)/, 'explicit in-page navigation targets are preserved');
assert.match(css, /overflow-anchor:\s*none/, 'late-loading ads and job cards cannot anchor the viewport at the footer');

console.log('Public page navigation scroll tests passed.');
