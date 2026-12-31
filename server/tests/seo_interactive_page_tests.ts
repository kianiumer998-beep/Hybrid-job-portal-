import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enhanceSeoPage } from '../services/seoInteractivePage';
import { SeoRepository, resetSeoTestStore } from '../db/repositories/SeoRepository';

async function run(): Promise<void> {
  const originalCwd = process.cwd();
  const originalNodeEnv = process.env.NODE_ENV;
  const originalRender = process.env.RENDER;
  const originalIsTest = process.env.IS_TEST;
  const tempRoot = mkdtempSync(join(tmpdir(), 'jobmarkaz-seo-handoff-'));

  try {
    process.env.IS_TEST = 'true';
    resetSeoTestStore();
    await SeoRepository.saveConfig({
      ogImageUrl: 'https://cdn.jobmarkaz.pk/social-preview.png',
      twitterHandle: '@JobMarkaz',
      googleSearchConsoleVerification: 'google-verification-token',
      bingWebmasterVerification: 'bing-verification-token'
    });
    mkdirSync(join(tempRoot, 'dist'), { recursive: true });
    writeFileSync(
      join(tempRoot, 'dist', 'index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="/assets/app.css"></head><body><div id="root"></div><script type="module" crossorigin src="/assets/app.js"></script></body></html>',
      'utf8'
    );
    process.chdir(tempRoot);
    process.env.NODE_ENV = 'production';
    process.env.RENDER = 'true';

    const source = '<!doctype html><html><head><title>SEO page</title><meta property="og:title" content="Existing title"><meta property="og:image" content="https://old.example/image.png"><meta property="og:image" content="https://duplicate.example/image.png"><meta name="twitter:card" content="summary"><link rel="canonical" href="https://jobmarkaz.pk/jobs/lahore"></head><body><main><h1>Latest jobs in Lahore</h1></main></body></html>';
    const enhanced = await enhanceSeoPage(source);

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

    assert.match(enhanced, /property="og:image" content="https:\/\/cdn\.jobmarkaz\.pk\/social-preview\.png"/, 'configured HTTPS OG image is included');
    assert.match(enhanced, /name="twitter:image" content="https:\/\/cdn\.jobmarkaz\.pk\/social-preview\.png"/, 'the same configured image is included for Twitter');
    assert.match(enhanced, /name="twitter:card" content="summary_large_image"/, 'Twitter card expands when an image is configured');
    assert.match(enhanced, /name="twitter:site" content="@JobMarkaz"/, 'configured Twitter handle is normalized');
    assert.match(enhanced, /name="google-site-verification" content="google-verification-token"/, 'Google verification token is included');
    assert.match(enhanced, /name="msvalidate\.01" content="bing-verification-token"/, 'Bing verification token is included');
    assert.match(enhanced, /property="og:title" content="Existing title"/, 'page-specific OG title is preserved');
    assert.match(enhanced, /rel="canonical" href="https:\/\/jobmarkaz\.pk\/jobs\/lahore"/, 'canonical URL is preserved exactly');
    assert.equal((enhanced.match(/property="og:image"/g) || []).length, 1, 'OG image metadata is not duplicated');
    console.log('SEO interactive handoff and configured metadata tests passed.');
  } finally {
    process.chdir(originalCwd);
    resetSeoTestStore();
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = originalRender;
    if (originalIsTest === undefined) delete process.env.IS_TEST;
    else process.env.IS_TEST = originalIsTest;
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
