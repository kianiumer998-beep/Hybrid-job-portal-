import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Keep the crawlable HTML as a no-JavaScript fallback. In production, mount
// the same client bundle as the homepage only after its build assets exist.
export function enhanceSeoPage(html: string): string {
  if (process.env.NODE_ENV !== 'production' && !process.env.RENDER) return html;
  try {
    const shell = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const head = shell.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
    const assets = (head.match(/<(?:script\b[^>]*\bsrc=["'][^"']+["'][^>]*>\s*<\/script>|link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*>)/gi) || []).join('');
    if (!assets || !/<script\b[^>]*\bsrc=/i.test(assets)) return html;
    return html.replace(/<\/head>/i, assets + '</head>')
      .replace(/(<body\b[^>]*>)/i, '$1<div id="root" data-seo-landing="true">')
      .replace(/<\/body>/i, '</div></body>');
  } catch {
    // A missing build must not break the crawlable page.
    return html;
  }
}
