// Shared responsive styling for public SEO content pages that intentionally remain
// server-rendered (career guides and the job discovery directory).
export function applyPublicSeoPageStyles(html: string): string {
  const styles = `
    <style>
      *{box-sizing:border-box}
      body{margin:0!important;background:#07111f!important;color:#e2e8f0!important;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;line-height:1.7}
      body>div{min-height:100vh;background:radial-gradient(ellipse at 50% 0,#064e3b55 0,transparent 48%)!important;padding:clamp(12px,3vw,28px)!important}
      main{width:min(1120px,100%);margin:0 auto!important;background:#101c2d!important;border:1px solid #2b3b4e!important;border-radius:22px!important;padding:clamp(18px,4vw,38px)!important;line-height:1.75;box-shadow:0 20px 60px #0004}
      header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:8px 0 20px!important;border-bottom:1px solid #2b3b4e!important}
      .jm-site-header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:10px 0 18px!important;border-bottom:1px solid #2b3b4e!important;margin-bottom:18px}
      .jm-site-brand{color:#34d399!important;font-size:clamp(20px,3vw,24px);font-weight:900;letter-spacing:-.04em;text-decoration:none!important;white-space:nowrap}
      .jm-site-nav{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap}
      .jm-site-nav a{color:#cbd5e1!important;text-decoration:none!important;font-size:13px;font-weight:750;padding:7px 9px;border-radius:8px}
      .jm-site-nav a:hover,.jm-site-nav a[aria-current="page"]{color:#a7f3d0!important;background:#064e3b66}
      .jm-header-separator{color:#64748b;margin:0 5px}
      .jm-header-current{color:#a7f3d0!important;text-decoration:none!important;font-weight:750}

      nav{display:flex;gap:12px 18px;flex-wrap:wrap}
      nav a{color:#cbd5e1!important;text-decoration:none!important;font-size:13px;font-weight:750}
      nav a:hover,a:hover{color:#a7f3d0!important}
      h1{font-size:clamp(29px,5vw,44px)!important;line-height:1.14!important;letter-spacing:-.035em;color:#f8fafc!important;margin:24px 0 12px!important}
      h2{font-size:clamp(18px,3vw,22px)!important;line-height:1.3;color:#f1f5f9!important;margin:24px 0 8px!important}
      p,li{color:#bac8d7;line-height:1.8}
      main>article{padding:18px!important;margin:14px 0!important;border:1px solid #34465b!important;border-radius:16px!important;background:#132338!important}
      main>article h2{margin-top:0!important}
      main>article p{margin-bottom:8px}
      main section{margin:24px 0}
      main.jm-discovery-page section ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;list-style:none;padding:0}
      main.jm-discovery-page section li{margin:0;padding:11px 13px;border:1px solid #34465b;border-radius:12px;background:#132338}
      main.jm-discovery-page section li a{text-decoration:none;font-weight:750}
      @media(max-width:680px){main.jm-discovery-page section ul{grid-template-columns:1fr}}
      main aside{padding:18px;margin-top:24px;border:1px solid #34465b;border-radius:16px;background:#0b1727}
      main aside ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;list-style:none;padding:0}
      main aside li a{display:block;padding:10px 12px;border:1px solid #34465b;border-radius:11px;text-decoration:none;font-weight:700}
      main footer{display:flex;gap:14px;flex-wrap:wrap;margin-top:28px;padding-top:18px;border-top:1px solid #34465b}
      main footer a{font-weight:800;text-decoration:none}
      @media(max-width:680px){body>div{padding:10px!important}main{padding:18px!important;border-radius:16px!important}header{align-items:flex-start}main aside ul{grid-template-columns:1fr}}
    </style>`;
  const scrollBootstrap = '<script>try{if("scrollRestoration" in history)history.scrollRestoration="manual";if(window.scrollY>0)window.scrollTo(0,0)}catch{}</script>';
  return html.replace(/<\/head>/i, scrollBootstrap + styles + '</head>');
}
