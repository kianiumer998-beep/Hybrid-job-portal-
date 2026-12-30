import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enhanceSeoPage } from '../services/seoInteractivePage';

const originalCwd = process.cwd();
const originalNodeEnv = process.env.NODE_ENV;
const originalRender = process.env.RENDER;
const tempRoot = mkdtempSync(join(tmpdir(), 'jobmarkaz-seo-handoff-'));

try {
  mkdirSync(join(tempRoot, 'dist'), { recursive: true });
  writeFileSync(
    join(tempRoot, 'dist', 'index.html'),
    '<!doctype html><html><head><link rel="stylesheet" href="/assets/app.css"></head><body><div id="root"></div><script type="module" crossorigin src="/assets/app.js"></script></body></html>',
    'utf8'
  );
  process.chdir(tempRoot);
  process.env.NODE_ENV = 'production';
  process.env.RENDER = 'true';

  const source = '<!doctype html><html><head><title>SEO page</title></head><body><main><h1>Latest jobs in Lahore</h1></main></body></html>';
  const enhanced = enhanceSeoPage(source);

  assert.match(enhanced, /data-seo-landing="true"/);
  assert.ok(enhanced.includes('history.scrollRestoration="manual"'), 'SSR SEO pages disable restored scroll before rendering');
  assert.match(enhanced, /data-seo-fallback="true"/);
  assert.match(enhanced, /root\.style\.visibility = "hidden"/, 'JavaScript hides the fallback before React handoff');
  assert.doesNotMatch(enhanced, /data-seo-landing="true" style="visibility:hidden"/, 'the HTML fallback remains visible when JavaScript is disabled');
  assert.match(enhanced, /setTimeout/, 'the fallback is restored if the client bundle fails to start');
  assert.match(enhanced, /app\.js/, 'the production client bundle is attached even when Vite places it in the body');
  assert.match(enhanced, /app\.css/, 'the production stylesheet is retained');
  assert.match(enhanced, /getElementById\("jm-public-seo-fallback-styles"\)/, 'fallback-only styles are removed after the real React page mounts');
  const injectedModuleIndex = enhanced.indexOf('<script type="module" crossorigin src="/assets/app.js"></script>');
  assert.ok(injectedModuleIndex > -1 && injectedModuleIndex < enhanced.indexOf('</head>'), 'the Vite module entry is moved into the head for reliable SSR handoff');
  assert.equal((enhanced.match(/src="\/assets\/app\.js"/g) || []).length, 1, 'the module entry is injected exactly once');
  console.log('SEO interactive handoff tests passed.');
} finally {
  process.chdir(originalCwd);
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalRender === undefined) delete process.env.RENDER;
  else process.env.RENDER = originalRender;
  rmSync(tempRoot, { recursive: true, force: true });
}
