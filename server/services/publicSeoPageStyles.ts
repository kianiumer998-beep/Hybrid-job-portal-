// Shared responsive shell for server-rendered public SEO pages.
// The content stays server-rendered for SEO, while the global chrome mirrors the main app.
export function applyPublicSeoPageStyles(html: string): string {
  const styles = `
    <style>
      *{box-sizing:border-box}
      html,body{margin:0!important;min-height:100%;background:#07111f!important;color:#e2e8f0!important;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;line-height:1.7}
      body>div{min-height:100vh;background:radial-gradient(ellipse at 50% 0,#064e3b35 0,transparent 42%)!important;padding:0!important}
      .jm-public-top-slot{width:min(1280px,100%);margin:0 auto;padding:8px 16px 0}
      .jm-public-top-slot .jm-seo-announcement{margin:0 0 8px!important;border-radius:0 0 12px 12px!important}
      .jm-public-top-slot>[data-jm-placement="top-header"]{margin:0!important;width:100%;border-radius:0 0 14px 14px!important}
      .jm-app-header{position:relative;z-index:40;width:100%;background:rgba(15,23,42,.97);border-top:1px solid #1e293b;border-bottom:1px solid #26364a;box-shadow:0 8px 24px #0003;color:#f8fafc}
      .jm-app-header-inner{width:min(1280px,100%);min-height:76px;margin:0 auto;padding:10px 20px;display:flex;align-items:center;justify-content:space-between;gap:14px}
      .jm-app-brand{display:inline-flex;align-items:center;gap:12px;min-width:0;color:#f8fafc!important;text-decoration:none!important}
      .jm-app-logo{width:48px;height:48px;flex:0 0 48px;display:inline-flex;align-items:center;justify-content:center;border:2px solid #10b981;border-radius:16px;color:#34d399;box-shadow:0 0 18px #10b98122}
      .jm-app-logo svg{width:27px;height:27px}
      .jm-app-brand strong{font-size:23px;line-height:1.1;font-weight:900;letter-spacing:-.04em;white-space:nowrap}
      .jm-app-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:0}
      .jm-app-actions a,.jm-app-actions summary{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:8px 13px;border:1px solid #334155;border-radius:13px;background:#1e293b;color:#e2e8f0!important;text-decoration:none!important;font-weight:800;white-space:nowrap;cursor:pointer}
      .jm-app-actions .jm-login{background:#064e3b;border-color:#047857;color:#34d399!important}
      .jm-app-actions details{position:relative}
      .jm-app-actions details nav{position:absolute;right:0;top:calc(100% + 8px);z-index:60;display:grid;min-width:220px;padding:8px;border:1px solid #334155;border-radius:14px;background:#0f172a;box-shadow:0 18px 38px #0008}
      .jm-app-actions details nav a{justify-content:flex-start;border:0;background:transparent;font-size:13px}
      .jm-site-nav{display:none}
      .jm-public-ticker{position:relative;z-index:30;width:100%;height:42px;overflow:hidden;border-bottom:1px solid #0f766e;background:linear-gradient(90deg,#063c38,#102044);color:#e2e8f0}
      .jm-public-ticker-track{display:flex;align-items:center;width:max-content;height:100%;white-space:nowrap;animation:jmPublicTickerMove 28s linear infinite}
      .jm-public-ticker:hover .jm-public-ticker-track,.jm-public-ticker:focus-within .jm-public-ticker-track{animation-play-state:paused}
      .jm-public-ticker-copy{display:flex;align-items:center;flex:0 0 auto;height:100%;padding:0 24px}
      .jm-public-ticker .jm-sponsored{display:flex!important;align-items:center!important;gap:10px!important;margin:0!important;padding:0 12px!important;border:0!important;border-radius:0!important;background:transparent!important;white-space:nowrap!important;min-width:0}
      .jm-public-ticker .jm-sponsored-link{display:inline-flex!important;align-items:center!important;gap:10px!important;white-space:nowrap!important;text-decoration:none!important}
      .jm-public-ticker .jm-sponsored small{display:inline!important;margin:0 4px 0 0!important;font-size:9px!important}
      .jm-public-ticker .jm-sponsored strong{display:inline!important;font-size:12px!important;white-space:nowrap!important}
      .jm-public-ticker .jm-sponsored span{display:inline!important;font-size:11px!important;white-space:nowrap!important}
      .jm-public-ticker .jm-sponsored img{display:none!important}
      @keyframes jmPublicTickerMove{from{transform:translateX(0)}to{transform:translateX(-50%)}}
      .jm-public-content{width:min(1120px,calc(100% - 32px))!important;margin:16px auto 32px!important;padding:clamp(18px,3.5vw,30px)!important;background:#101c2d!important;border:1px solid #2b3b4e!important;border-radius:22px!important;line-height:1.75;box-shadow:0 20px 60px #0004}
      .jm-public-content h1{font-size:clamp(29px,5vw,44px)!important;line-height:1.14!important;letter-spacing:-.035em;color:#f8fafc!important;margin:8px 0 12px!important}
      .jm-public-content h2{font-size:clamp(18px,3vw,22px)!important;line-height:1.3;color:#f1f5f9!important;margin:24px 0 8px!important}
      .jm-public-content p,.jm-public-content li{color:#bac8d7;line-height:1.8}
      .jm-public-content>article{padding:18px!important;margin:14px 0!important;border:1px solid #34465b!important;border-radius:16px!important;background:#132338!important}
      .jm-public-content>article h2{margin-top:0!important}
      .jm-public-content>article p{margin-bottom:8px}
      .jm-public-content section{margin:24px 0}
      .jm-public-content.jm-discovery-page section ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;list-style:none;padding:0}
      .jm-public-content.jm-discovery-page section li{margin:0;padding:11px 13px;border:1px solid #34465b;border-radius:12px;background:#132338}
      .jm-public-content.jm-discovery-page section li a{text-decoration:none;font-weight:750}
      .jm-public-content aside{padding:18px;margin-top:24px;border:1px solid #34465b;border-radius:16px;background:#0b1727}
      .jm-public-content aside ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;list-style:none;padding:0}
      .jm-public-content aside li a{display:block;padding:10px 12px;border:1px solid #34465b;border-radius:11px;text-decoration:none;font-weight:700}
      .jm-public-content footer{display:flex;gap:14px;flex-wrap:wrap;margin-top:28px;padding-top:18px;border-top:1px solid #34465b}
      .jm-public-content footer a{font-weight:800;text-decoration:none}
      .jm-public-content a{color:#6ee7b7}
      @media(max-width:680px){
        .jm-public-top-slot{padding:0}
        .jm-public-top-slot>[data-jm-placement="top-header"]{border-radius:0!important}
        .jm-app-header-inner{min-height:72px;padding:9px 14px;gap:8px}
        .jm-app-logo{width:44px;height:44px;flex-basis:44px;border-radius:14px}
        .jm-app-brand{gap:9px}
        .jm-app-brand strong{font-size:20px}
        .jm-app-actions{gap:6px}
        .jm-app-actions a,.jm-app-actions summary{min-height:42px;padding:7px 9px;font-size:12px;border-radius:12px}
        .jm-app-actions .jm-globe{width:42px;padding:0;font-size:18px}
        .jm-app-actions .jm-bell{width:42px;padding:0;font-size:17px}
        .jm-app-actions .jm-login{padding-left:11px;padding-right:11px}
        .jm-public-ticker{height:40px}
        .jm-public-ticker-copy{padding:0 16px}
        .jm-public-content{width:calc(100% - 28px)!important;margin:14px auto 28px!important;padding:18px!important;border-radius:20px!important}
        .jm-public-content.jm-discovery-page section ul,.jm-public-content aside ul{grid-template-columns:1fr}
      }
      @media(max-width:390px){.jm-app-brand strong{font-size:18px}.jm-app-actions a,.jm-app-actions summary{padding-left:7px;padding-right:7px}.jm-app-actions .jm-login{padding-left:9px;padding-right:9px}}
      @media(prefers-reduced-motion:reduce){.jm-public-ticker-track{animation:none!important;transform:none!important}}
    </style>`;
  const scrollBootstrap = '<script>try{if("scrollRestoration" in history)history.scrollRestoration="manual";if(window.scrollY>0)window.scrollTo(0,0)}catch{}</script>';

  // Move the legacy page-local header and placements into the same global order as the app:
  // site announcement -> paid top banner -> navigation -> scrolling ticker -> page content.
  const mainMatch = html.match(/<main\\b([^>]*)>([\\s\\S]*?)<\\/main>/i);
  if (mainMatch) {
    let inner = mainMatch[2];
    const take = (pattern: RegExp) => {
      const match = inner.match(pattern);
      if (!match) return '';
      inner = inner.replace(match[0], '');
      return match[0];
    };
    const oldHeader = take(/<header class="jm-site-header">[\\s\\S]*?<\\/header>/i);
    const announcement = take(/<aside class="jm-seo-announcement"[^>]*>[\\s\\S]*?<\\/aside>/i);
    const topAd = take(/<section class="jm-sponsored"[^>]*data-jm-placement="top-header"[^>]*>[\\s\\S]*?<\\/section>/i);
    const miniAd = take(/<section class="jm-sponsored"[^>]*data-jm-placement="top-header-mini-bar"[^>]*>[\\s\\S]*?<\\/section>/i);
    const isDirectory = /class="jm-discovery-page"/.test(mainMatch[1]);
    const activeDirectory = isDirectory ? ' aria-current="page"' : '';
    const activeCareer = !isDirectory ? ' aria-current="page"' : '';
    const appHeader = `<header class="jm-app-header"><div class="jm-app-header-inner"><a class="jm-app-brand" href="/" aria-label="JobMarkaz Home"><span class="jm-app-logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></svg></span><strong>Job Markaz</strong></a><div class="jm-app-actions"><a class="jm-globe" href="/jobs" aria-label="Browse jobs" title="Browse jobs">🌐</a><a class="jm-bell" href="/login" aria-label="Login for notifications" title="Notifications">♧</a><a class="jm-login" href="/login">Login</a><details><summary>☰ Menu</summary><nav aria-label="Main menu"><a href="/">Home</a><a href="/jobs">Browse Jobs</a><a href="/job-discovery"${activeDirectory}>Explore Job Directory</a><a href="/career-guidance"${activeCareer}>Career Guidance &amp; Free Guides</a></nav></details></div></div></header>`;
    const ticker = miniAd ? `<div class="jm-public-ticker" role="region" aria-label="Sponsored job and site ticker"><div class="jm-public-ticker-track"><div class="jm-public-ticker-copy">${miniAd}</div><div class="jm-public-ticker-copy" aria-hidden="true">${miniAd.replace(/data-jm-ad-impression="[^"]*"/, '').replace(/data-jm-ad-click="[^"]*"/, '')}</div></div></div>` : '';
    const pageMain = `<main class="jm-public-content${isDirectory ? ' jm-discovery-page' : ''}">${inner}</main>`;
    const shell = `<div class="jm-public-shell"><div class="jm-public-top-slot">${announcement}${topAd}</div>${appHeader}${ticker}${pageMain}</div>`;
    const replaced = html.replace(mainMatch[0], shell);
    return replaced.replace(/<\\/head>/i, scrollBootstrap + styles + '</head>');
  }
  return html.replace(/<\\/head>/i, scrollBootstrap + styles + '</head>');
}
