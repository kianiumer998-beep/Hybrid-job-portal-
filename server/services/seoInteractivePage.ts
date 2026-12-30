import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SeoRepository } from '../db/repositories/SeoRepository';

function escapeMetaContent(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char] as string));
}

function setMetaTag(html: string, attribute: 'name' | 'property', key: string, value: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\// Keep the crawlable HTML as a no-JavaScript fallback.');
  const matcher = new RegExp('<meta\\b(?=[^>]*\\b' + attribute + '\\s*=\\s*([\\"\\'])' + escapedKey + '\\1)[^>]*>', 'i');
  const tag = '<meta ' + attribute + '="' + escapeMetaContent(key) + '" content="' + escapeMetaContent(value) + '">';
  return matcher.test(html)
    ? html.replace(matcher, tag)
    : html.replace(/<\\/head>/i, tag + '</head>');
}

async function applyConfiguredSocialMetadata(html: string): Promise<string> {
  try {
    const config = await SeoRepository.getConfig();
    let output = html;
    const rawImage = String(config?.ogImageUrl || '').trim();
    let imageUrl = '';
    try {
      const parsed = new URL(rawImage);
      if (parsed.protocol === 'https:' && parsed.hostname && !parsed.username && !parsed.password) imageUrl = parsed.toString();
    } catch {}

    if (imageUrl) {
      output = setMetaTag(output, 'property', 'og:image', imageUrl);
      output = setMetaTag(output, 'name', 'twitter:image', imageUrl);
      output = setMetaTag(output, 'name', 'twitter:card', 'summary_large_image');
    }

    const rawHandle = String(config?.twitterHandle || '').trim().replace(/^@+/, '');
    if (/^[A-Za-z0-9_]{1,15}$/.test(rawHandle)) {
      output = setMetaTag(output, 'name', 'twitter:site', '@' + rawHandle);
    }

    const googleToken = String(config?.googleSearchConsoleVerification || '').trim().slice(0, 512);
    if (googleToken && !/[<>]/.test(googleToken)) {
      output = setMetaTag(output, 'name', 'google-site-verification', googleToken);
    }

    const bingToken = String(config?.bingWebmasterVerification || '').trim().slice(0, 512);
    if (bingToken && !/[<>]/.test(bingToken)) {
      output = setMetaTag(output, 'name', 'msvalidate.01', bingToken);
    }
    return output;
  } catch {
    // Metadata enrichment must never make an otherwise valid public SEO page fail.
    return enrichedHtml;
  }
}

// Keep the crawlable HTML as a no-JavaScript fallback. In production, mount
// the same client bundle as the homepage only after its build assets exist.
// Hide the fallback only during the client handoff to prevent a visible flash.
export async function enhanceSeoPage(html: string): Promise<string> {
  const enrichedHtml = await applyConfiguredSocialMetadata(html);
  if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) return enrichedHtml;
  try {
    const shell = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const head = shell.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
    // Vite normally emits the entry module in the body, not the head. Collect
    // styles/preloads from the head and the module entry from the whole shell.
    const headLinks = head.match(/<link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*>/gi) || [];
    const entryScripts = shell.match(/<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["'][^"']+["'])[^>]*>\s*<\/script>/gi) || [];
    if (entryScripts.length === 0) return enrichedHtml;
    const assets = [...headLinks, ...entryScripts].join('');

    const handoffScript = '<script>' +
      '(function () {' +
      'var root = document.getElementById("root");' +
      'if (!root || typeof MutationObserver === "undefined" || typeof requestAnimationFrame === "undefined") return;' +
      'root.style.visibility = "hidden";' +
      'var revealTimer;' +
      'var observer = new MutationObserver(function () {' +
      'if (!root.querySelector("[data-seo-fallback=true]") && root.childElementCount > 0) {' +
      'requestAnimationFrame(function () { requestAnimationFrame(function () {' +
      'var fallbackStyles = document.getElementById("jm-public-seo-fallback-styles");' +
      'if (fallbackStyles) fallbackStyles.remove();' +
      'root.style.visibility = "visible"; observer.disconnect();' +
      'if (revealTimer) clearTimeout(revealTimer);' +
      '}); });' +
      '}' +
      '});' +
      'observer.observe(root, { childList: true, subtree: true });' +
      'revealTimer = window.setTimeout(function () {' +
      'root.style.visibility = "visible"; observer.disconnect();' +
      '}, 4500);' +
      '})();' +
      '</script>';

    const scrollBootstrap = '<script>try{if("scrollRestoration" in history)history.scrollRestoration="manual";if(window.scrollY>0)window.scrollTo(0,0)}catch{}</script>';
    return html.replace(/<\/head>/i, scrollBootstrap + assets + '</head>')
      .replace(/(<body\b[^>]*>)/i, '$1<div id="root" data-seo-landing="true">' + handoffScript + '<div data-seo-fallback="true">')
      .replace(/<\/body>/i, '</div></div></body>');
  } catch {
    // A missing build must not break the crawlable page.
    return html;
  }
}
