// Shared responsive shell for server-rendered public SEO pages.
// The content stays server-rendered for SEO, while the global chrome mirrors the main app.
export function applyPublicSeoPageStyles(html: string): string {
  const styles = `
    <style id="jm-public-seo-fallback-styles">
      *{box-sizing:border-box}
      html,body{margin:0!important;min-height:100%;background:#07111f!important;color:#e2e8f0!important;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;line-height:1.7}
      body>div{min-height:100vh;background:radial-gradient(ellipse at 50% 0,#064e3b35 0,transparent 42%)!important;padding:0!important}
      .jm-public-page-root,.jm-public-shell{width:100%;min-width:0;min-height:100vh}
      .jm-public-shell{display:block}
      .jm-public-top-slot{width:100%;margin:0 auto;padding:0;min-width:0}
      .jm-public-top-slot:empty{display:none}
      .jm-public-top-slot>[data-jm-placement="top-header"]{box-sizing:border-box;overflow:hidden}
      .jm-app-header-inner{min-width:0}
      .jm-app-actions{flex-shrink:0}
      .jm-main-menu nav{max-width:calc(100vw - 24px);max-height:min(65vh,620px);overflow-y:auto;overscroll-behavior:contain}
      .jm-main-menu>summary{min-height:40px;display:inline-flex;align-items:center;gap:6px;cursor:pointer}
      .jm-public-shell .jm-sponsored{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere}
      .jm-public-top-slot .jm-sponsored-link{min-width:0;max-width:100%}
      .jm-public-top-slot img{max-width:100%;object-fit:contain}
      .jm-public-shell .jm-app-actions details:not([open]) nav{display:none}
      .jm-public-shell .jm-main-menu:not([open]) nav{display:none}
      .jm-public-ticker{max-width:100%;min-width:0}
      @media(max-width:680px){
        .jm-app-header-inner{padding:6px 10px;gap:4px}
        .jm-app-actions{gap:4px}
        .jm-app-actions a,.jm-app-actions summary{min-height:36px;padding:5px 6px}
        .jm-app-actions .jm-globe,.jm-app-actions .jm-bell{width:34px}
        .jm-app-brand{gap:6px}
        .jm-app-logo{width:32px;height:32px;flex-basis:32px}
        .jm-app-brand strong{font-size:16px}
        .jm-main-menu nav{right:0;max-height:65vh;overflow-y:auto}
      }
      .jm-seo-announcement{width:100%;margin:0!important;border-radius:0!important}
      .jm-public-top-slot>[data-jm-placement="top-header"]{margin:0!important;width:100%;max-width:var(--jm-desktop-width,100%)!important;min-height:var(--jm-desktop-height,auto)!important;border-radius:0 0 14px 14px!important}
      .jm-app-header{position:sticky;top:0;z-index:40;width:100%;background:rgba(15,23,42,.97);backdrop-filter:blur(12px);border-top:1px solid #1e293b;border-bottom:1px solid #1e293b;box-shadow:0 8px 24px #0003;color:#f8fafc}
      .jm-app-header-inner{width:min(1280px,100%);min-height:64px;margin:0 auto;padding:8px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px}
      .jm-app-brand{display:inline-flex;align-items:center;gap:10px;min-width:0;color:#f8fafc!important;text-decoration:none!important}
      .jm-app-logo{width:40px;height:40px;flex:0 0 40px;display:inline-flex;align-items:center;justify-content:center;border-radius:13px;background:linear-gradient(135deg,#10b981,#0d9488,#4f46e5);padding:2px;color:#34d399;box-shadow:0 0 18px #10b98122}
      .jm-app-logo svg{width:23px;height:23px;background:#020617;border-radius:10px;padding:4px;box-sizing:content-box}
      .jm-app-brand strong{font-size:21px;line-height:1.1;font-weight:850;letter-spacing:-.03em;white-space:nowrap}
      .jm-app-brand-copy{display:flex;flex-direction:column;gap:2px;min-width:0}
      .jm-app-brand-copy small{font-size:10px;line-height:1.2;font-weight:500;color:#94a3b8;white-space:nowrap}
      .jm-main-menu{position:relative}
      .jm-main-menu nav{position:absolute;right:0;top:calc(100% + 8px);z-index:60;padding:8px;border:1px solid #334155;border-radius:14px;background:#0f172a;box-shadow:0 18px 38px #0008}
      .jm-main-menu nav a{display:flex;align-items:center;color:#e2e8f0!important;text-decoration:none!important}
      .jm-main-menu nav a:hover{background:#1e293b;color:#6ee7b7!important}
      .jm-desktop-nav{display:none;align-items:center;gap:4px}
      .jm-desktop-nav a{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:8px;font-size:14px;font-weight:600;color:#cbd5e1!important;text-decoration:none!important}
      .jm-desktop-nav a:hover,.jm-desktop-nav a[aria-current="page"]{background:#064e3b;color:#6ee7b7!important}
      .jm-main-menu>summary{list-style:none}
      .jm-main-menu>summary::-webkit-details-marker{display:none}
      .jm-main-menu[open]>summary{border-color:#10b981;background:#064e3b;color:#6ee7b7!important}
      .jm-main-menu nav{width:min(340px,calc(100vw - 24px));max-height:min(76vh,620px);overflow-y:auto}
      .jm-main-menu nav .jm-menu-heading{padding:8px 10px 6px;color:#34d399;font-size:10px;font-weight:900;letter-spacing:.12em;text-transform:uppercase}
      .jm-main-menu nav a{min-height:36px;justify-content:space-between;padding:8px 10px;border-radius:9px;font-size:12px}
      .jm-main-menu nav a[aria-current="page"]{background:#064e3b;color:#6ee7b7!important}
      .jm-menu-group{margin:4px 0;border-top:1px solid #1e293b;padding-top:4px}
      .jm-menu-group h3{margin:0;padding:7px 10px 2px;color:#cbd5e1;font-size:11px;font-weight:800}
      .jm-menu-group a{color:#94a3b8!important;font-size:11px!important}
      .jm-menu-group a span{color:#34d399;font-weight:900}
      .jm-menu-group a:hover{background:#1e293b;color:#6ee7b7!important}

      @media(min-width:1280px){.jm-desktop-nav{display:flex}}
      .jm-app-actions{display:flex;align-items:center;justify-content:flex-end;gap:7px;min-width:0}
      .jm-app-actions a,.jm-app-actions summary{min-height:42px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:7px 11px;border:1px solid #334155;border-radius:13px;background:#1e293b;color:#e2e8f0!important;text-decoration:none!important;font-size:13px;font-weight:800;white-space:nowrap;cursor:pointer}
      .jm-app-actions .jm-globe,.jm-app-actions .jm-bell{width:42px;padding:0;font-size:17px}
      .jm-app-actions .jm-login{background:#064e3b;border-color:#047857;color:#34d399!important}
      .jm-app-actions details{position:relative}
      .jm-app-actions details nav{position:absolute;right:0;top:calc(100% + 8px);z-index:60;display:grid;min-width:245px;padding:8px;border:1px solid #334155;border-radius:14px;background:#0f172a;box-shadow:0 18px 38px #0008}
      .jm-app-actions details nav strong{padding:8px 10px;color:#6ee7b7;font-size:11px;text-transform:uppercase;letter-spacing:.08em}
      .jm-app-actions details nav a{justify-content:flex-start;border:0;background:transparent;font-size:13px}
      .jm-app-actions details nav a:hover{background:#1e293b;color:#6ee7b7!important}
      .jm-site-nav{display:none}
      .jm-public-ticker{position:relative;z-index:30;width:100%;height:var(--jm-mini-height,28px);overflow:hidden;border-bottom:1px solid #0f766e;background:linear-gradient(90deg,#063c38,#102044);color:#e2e8f0}
      .jm-public-ticker-track{display:flex;align-items:center;width:max-content;height:100%;white-space:nowrap;animation:jmPublicTickerMove var(--jm-mini-duration,18s) linear infinite;animation-direction:var(--jm-mini-direction,normal)}
      .jm-public-ticker:hover .jm-public-ticker-track,.jm-public-ticker:focus-within .jm-public-ticker-track{animation-play-state:paused}
      .jm-public-ticker-copy{display:flex;align-items:center;flex:0 0 auto;height:100%;padding:0 24px}
      .jm-public-ticker .jm-sponsored{display:flex!important;align-items:center!important;gap:10px!important;margin:0!important;padding:0 12px!important;border:0!important;border-radius:0!important;background:transparent!important;white-space:nowrap!important;min-width:0}
      .jm-public-ticker .jm-sponsored-link{display:inline-flex!important;align-items:center!important;gap:10px!important;white-space:nowrap!important;text-decoration:none!important}
      .jm-public-ticker .jm-sponsored small{display:inline!important;margin:0 4px 0 0!important;font-size:9px!important}
      .jm-public-ticker .jm-sponsored strong{display:inline!important;font-size:12px!important;white-space:nowrap!important}
      .jm-public-ticker .jm-sponsored span{display:inline!important;font-size:11px!important;white-space:nowrap!important}
      .jm-public-ticker .jm-sponsored img{display:none!important}
      .jm-public-ticker .jm-sponsored[data-jm-mini-sponsored="false"] small{display:none!important}
      .jm-public-ticker .jm-sponsored strong{font-size:var(--jm-mini-mobile-font,10px)!important}
      .jm-public-ticker .jm-sponsored span{font-size:var(--jm-mini-mobile-font,10px)!important}
      @media(min-width:640px){.jm-public-ticker .jm-sponsored strong,.jm-public-ticker .jm-sponsored span{font-size:var(--jm-mini-desktop-font,11px)!important}}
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
        .jm-public-top-slot>[data-jm-placement="top-header"]{border-radius:0!important;max-width:var(--jm-mobile-width,100%)!important;min-height:var(--jm-mobile-height,auto)!important}
        .jm-app-header-inner{min-height:60px;padding:8px 12px;gap:7px}
        .jm-app-logo{width:38px;height:38px;flex-basis:38px;border-radius:12px}
        .jm-app-brand{gap:9px}
        .jm-app-brand strong{font-size:19px}.jm-app-brand-copy small{display:none}
        .jm-app-actions{gap:6px}
        .jm-app-actions a,.jm-app-actions summary{min-height:40px;padding:6px 8px;font-size:12px;border-radius:12px}
        .jm-app-actions .jm-globe{width:42px;padding:0;font-size:18px}
        .jm-app-actions .jm-bell{width:42px;padding:0;font-size:17px}
        .jm-app-actions .jm-login{padding-left:11px;padding-right:11px}
        .jm-public-ticker{height:var(--jm-mini-height,28px)}
        .jm-public-ticker-copy{padding:0 16px}
        .jm-public-content{width:calc(100% - 28px)!important;margin:14px auto 28px!important;padding:18px!important;border-radius:20px!important}
        .jm-public-content.jm-discovery-page section ul,.jm-public-content aside ul{grid-template-columns:1fr}
      }
      @media(max-width:390px){.jm-app-brand strong{font-size:17px}.jm-app-brand-copy small{display:none}.jm-app-actions a,.jm-app-actions summary{padding-left:7px;padding-right:7px}.jm-app-actions .jm-login{padding-left:9px;padding-right:9px}}
      @media(prefers-reduced-motion:reduce){.jm-public-ticker-track{animation:none!important;transform:none!important}}
    </style>`;
  const scrollBootstrap = '<script>try{if("scrollRestoration" in history)history.scrollRestoration="manual";if(window.scrollY>0)window.scrollTo(0,0)}catch{}</script>';

  // Move the legacy page-local header and placements into the same global order as the app:
  // site announcement -> paid top banner -> navigation -> scrolling ticker -> page content.
  const mainMatch = html.match(/<main\b([^>]*)>([\s\S]*?)<\/main>/i);
  if (mainMatch) {
    let inner = mainMatch[2];
    const take = (pattern: RegExp) => {
      const match = inner.match(pattern);
      if (!match) return '';
      inner = inner.replace(match[0], '');
      return match[0];
    };
    take(/<header class="jm-site-header">[\s\S]*?<\/header>/i);
    const announcement = take(/<aside class="jm-seo-announcement"[^>]*>[\s\S]*?<\/aside>/i);
    const topAd = take(/<section class="jm-sponsored"[^>]*data-jm-placement="top-header"[^>]*>[\s\S]*?<\/section>/i);
    const miniAd = take(/<section class="jm-sponsored"[^>]*data-jm-placement="top-header-mini-bar"[^>]*>[\s\S]*?<\/section>/i);
    const isDirectory = /class="jm-discovery-page"/.test(mainMatch[1]);
    const activeDirectory = isDirectory ? ' aria-current="page"' : '';
    const activeCareer = !isDirectory ? ' aria-current="page"' : '';
    const appHeader = `<header class="jm-app-header"><div class="jm-app-header-inner"><a class="jm-app-brand" href="/" aria-label="JobMarkaz Home"><span class="jm-app-logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></svg></span><span class="jm-app-brand-copy"><strong>Job Markaz</strong><small>Pakistan Jobs &amp; Career Platform</small></span></a><nav class="jm-desktop-nav" aria-label="Main navigation"><a href="/jobs">Explore Jobs</a><a href="/job-discovery"${activeDirectory}>Explore Job Directory</a><a href="/career-guidance"${activeCareer}>Career Resources</a></nav><div class="jm-app-actions"><a class="jm-globe" href="/jobs" aria-label="Country and job browsing" title="Browse jobs">🌐</a><a class="jm-bell" href="/login" aria-label="Live announcements and notifications" title="Notifications">♧</a><a class="jm-login" href="/login">Login</a><details class="jm-main-menu"><summary><span aria-hidden="true">☰</span> Menu</summary><nav aria-label="Guest site navigation"><div class="jm-menu-heading">Quick Navigation</div><a class="jm-menu-primary" href="/jobs">Explore Jobs</a><a class="jm-menu-primary" href="/job-discovery"${activeDirectory}>Explore Job Directory</a><section class="jm-menu-group"><h3>Jobs by Category</h3><a href="/job-discovery#categories">Browse all job categories <span>→</span></a></section><section class="jm-menu-group"><h3>Jobs by City</h3><a href="/job-discovery#cities">Browse jobs by city <span>→</span></a></section><section class="jm-menu-group"><h3>Jobs by Province</h3><a href="/job-discovery#provinces">Browse jobs by province <span>→</span></a></section><section class="jm-menu-group"><h3>Jobs by District</h3><a href="/job-discovery#districts">Browse jobs by district <span>→</span></a></section><section class="jm-menu-group"><h3>Employers</h3><a href="/job-discovery#employers">Explore employers <span>→</span></a></section><a class="jm-menu-primary" href="/career-guidance"${activeCareer}>Career Guidance &amp; Free Guides</a></nav></details></div></div></header>`;
    const miniLocation = miniAd.match(/data-jm-mini-location="(top-header|below-announcement|below-top-header|below-navbar)"/)?.[1] || "below-navbar";
    const miniHeight = Number(miniAd.match(/data-jm-mini-height="(\d+)"/)?.[1] || 28);
    const miniDuration = Number(miniAd.match(/data-jm-mini-duration="(\d+)"/)?.[1] || 18);
    const miniDirection = miniAd.match(/data-jm-mini-direction="(left-to-right|right-to-left)"/)?.[1] || "right-to-left";
    const miniDesktopFont = miniAd.match(/data-jm-mini-desktop-font="(standard|compact)"/)?.[1] === "standard" ? "13px" : "11px";
    const miniMobileFont = miniAd.match(/data-jm-mini-mobile-font="(standard|compact)"/)?.[1] === "standard" ? "12px" : "10px";
    const ticker = miniAd ? `<div class="jm-public-ticker" role="region" aria-label="Sponsored job and site ticker" style="--jm-mini-height:${miniHeight}px;--jm-mini-duration:${miniDuration}s;--jm-mini-direction:${miniDirection === "left-to-right" ? "reverse" : "normal"};--jm-mini-desktop-font:${miniDesktopFont};--jm-mini-mobile-font:${miniMobileFont}"><div class="jm-public-ticker-track"><div class="jm-public-ticker-copy">${miniAd}</div><div class="jm-public-ticker-copy" aria-hidden="true">${miniAd.replace(/data-jm-ad-impression="[^"]*"/, '').replace(/data-jm-ad-click="[^"]*"/, '')}</div></div></div>` : '';
    const miniAtTop = miniLocation === 'top-header' ? ticker : '';
    const miniBelowAnnouncement = miniLocation === 'below-announcement' ? ticker : '';
    const miniBelowTop = miniLocation === 'below-top-header' ? ticker : '';
    const miniBelowNav = miniLocation === 'below-navbar' ? ticker : '';
    const pageMain = `<main class="jm-public-content${isDirectory ? ' jm-discovery-page' : ''}">${inner}</main>`;
    const shell = `<div class="jm-public-shell">${miniAtTop}${announcement}${miniBelowAnnouncement}<div class="jm-public-top-slot">${topAd}</div>${miniBelowTop}${appHeader}${miniBelowNav}${pageMain}</div>`;
    // Both directory routes wrap their original main in a padded, centred card.
    // Remove that legacy wrapper styling after extracting the shared chrome;
    // otherwise the header, ad slots and ticker inherit a narrower viewport.
    const replaced = html.replace(mainMatch[0], shell).replace(
      /<div style="min-height:100vh;background:radial-gradient\(ellipse at top,#064e3b 0%,#020617 48%\);padding:24px 16px">/i,
      '<div class="jm-public-page-root">'
    );
    return replaced.replace(/<\/head>/i, scrollBootstrap + styles + '</head>');
  }
  return html.replace(/<\/head>/i, scrollBootstrap + styles + '</head>');
}
