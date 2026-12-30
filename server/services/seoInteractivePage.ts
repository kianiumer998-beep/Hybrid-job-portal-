import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Keep the crawlable HTML as a no-JavaScript fallback. In production, mount
// the same client bundle as the homepage only after its build assets exist.
// Hide the fallback only during the client handoff to prevent a visible flash.
export function enhanceSeoPage(html: string): string {
  if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) return html;
  try {
    const shell = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const head = shell.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
    // Vite normally emits the entry module in the body, not the head. Collect
    // styles/preloads from the head and the module entry from the whole shell.
    const headLinks = head.match(/<link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*>/gi) || [];
    const entryScripts = shell.match(/<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["'][^"']+["'])[^>]*>\s*<\/script>/gi) || [];
    if (entryScripts.length === 0) return html;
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
