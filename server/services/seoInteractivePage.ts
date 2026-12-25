import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Keep the crawlable HTML as a no-JavaScript fallback. In production, mount
// the same client bundle as the homepage only after its build assets exist.
// The fallback stays visible when JavaScript is unavailable. When the app
// bundle takes over, hide the fallback during the handoff so visitors never
// see the old SEO template flash before the shared landing-page UI.
export function enhanceSeoPage(html: string): string {
  if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) return html;
  try {
    const shell = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const head = shell.match(/<head[^>]*>([\\s\\S]*?)<\\/head>/i)?.[1] || '';
    const assets = (head.match(/<(?:script\\b[^>]*\\bsrc=["'][^"']+["'][^>]*>\\s*<\\/script>|link\\b[^>]*\\brel=["'](?:stylesheet|modulepreload)["'][^>]*>)/gi) || []).join('');
    if (!assets || !/<script\\b[^>]*\\bsrc=/i.test(assets)) return html;

    const handoffScript = `<script>
      (function () {
        var root = document.getElementById('root');
        if (!root) return;
        var revealTimer;
        var observer = new MutationObserver(function () {
          // Do not reveal while the server-rendered fallback is still present.
          // React removes it when createRoot takes over and commits the app UI.
          if (!root.querySelector('[data-seo-fallback="true"]') && root.childElementCount > 0) {
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                root.style.visibility = 'visible';
                observer.disconnect();
                if (revealTimer) clearTimeout(revealTimer);
              });
            });
          }
        });
        observer.observe(root, { childList: true, subtree: true });
        // If the client bundle is blocked or fails, restore the crawlable HTML.
        revealTimer = window.setTimeout(function () {
          root.style.visibility = 'visible';
          observer.disconnect();
        }, 4500);
      })();
    </script>`;

    return html.replace(/<\\/head>/i, assets + '</head>')
      .replace(/(<body\\b[^>]*>)/i, '$1<div id="root" data-seo-landing="true" style="visibility:hidden">' + handoffScript + '<div data-seo-fallback="true">')
      .replace(/<\\/body>/i, '</div></div></body>');
  } catch {
    // A missing build must not break the crawlable page.
    return html;
  }
}
