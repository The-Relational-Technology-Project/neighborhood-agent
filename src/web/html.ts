/**
 * Server-rendered pages. The look comes from Knowy's logo: cream paper, warm charcoal ink, amber
 * from the signal lines, sky from the wave, sand and plover browns; Fredoka for display, Nunito
 * for reading. Mobile first; most neighbors open this from a chat link.
 */
export const esc = (s: unknown): string =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Shell { title: string; siteName: string; tagline?: string; placeName?: string; siteUrl?: string; brand?: Set<string>; repoUrl: string; path: string; body: string; head?: string; bare?: Bare; /** From agent.yml, for a place that is not a neighborhood: menu paths, the paragraph under the menu, the promise line, the license line. */ nav?: string[]; blurb?: string; promise?: string; licenseLine?: string; /** The place's own look (agent.yml `theme`, brand/theme.css). */ theme?: PageTheme }
/** A place's look, already checked: CSS variables, the fonts stylesheet, and its own CSS. */
export interface PageTheme { vars?: Record<string, string>; fontsHref?: string; css?: string }

const THEME_COLORS = ["paper", "card", "ink", "quiet", "rule", "amber", "amber-soft", "amber-ink", "sun", "sky", "sky-soft", "sky-ink", "sand", "brown", "grass"];
/** Check a theme from agent.yml: hex colors for known variables, plain family names, a Google Fonts address. */
export function pageTheme(theme: { colors?: Record<string, string>; fonts?: { display?: string; body?: string; href?: string } } | undefined, css?: string): PageTheme | undefined {
  const vars: Record<string, string> = {};
  for (const k of THEME_COLORS) { const v = String(theme?.colors?.[k] ?? ""); if (/^#[0-9a-f]{3,8}$/i.test(v)) vars[k] = v; }
  const family = (v: unknown) => (/^[A-Za-z0-9 ]{2,40}$/.test(String(v ?? "").trim()) ? String(v).trim() : undefined);
  const display = family(theme?.fonts?.display), body = family(theme?.fonts?.body);
  if (body) vars.body = `"${body}",system-ui,-apple-system,sans-serif`;
  if (display) vars.display = `"${display}",${body ? `"${body}",` : ""}system-ui,sans-serif`;
  const href = String(theme?.fonts?.href ?? "");
  const fontsHref = /^https:\/\/fonts\.googleapis\.com\/css2\?[\w=&:;,@.+%-]+$/.test(href) ? href : undefined;
  const own = (css ?? "").replace(/<\/?style/gi, "").replace(/@import[^;]*;/gi, "").trim();
  if (!Object.keys(vars).length && !fontsHref && !own) return undefined;
  return { vars: Object.keys(vars).length ? vars : undefined, fontsHref, css: own || undefined };
}
/** A page on a place's own second site (the welcome site): its own name and footer, no menu, nothing of the agent's chrome. */
export interface Bare { name: string; byline?: string; bylineUrl?: string; description: string; footer: string; /** Hide the name in the bar (the page's own headline carries it). */ quietName?: boolean; logo?: string; /** CSS custom properties that restyle the page, already validated. */ vars?: Record<string, string>; fontsHref?: string; decor?: string; /** Brand files for the tab icon, the home-screen icon and the link preview (1200x630), as paths. */ icon?: string; touchIcon?: string; image?: string }

const FONTS = "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600&family=Nunito:ital,wght@0,400;0,600;0,700;1,400&display=swap";
const PROMISE = 'Public local sources · keeps nothing you type · <a href="/about">How it works</a>';
export const promiseLine = (cls = "promise", text?: string) => `<p class="${cls}">${text ? `${esc(text)} · <a href="/about">How it works</a>` : PROMISE}</p>`;

const NAV: Array<[string, string]> = [["/", "Ask"], ["/welcome", "New here?"], ["/about", "About"], ["/commons", "Commons"], ["/sources", "Sources"], ["/proposals", "Proposals"], ["/correct", "Correct"], ["/contact", "Contact"]];

export function layout(s: Shell): string {
  const place = (s.placeName ?? "this neighborhood").replace(/^The /, "the ");
  const site = (s.siteUrl ?? "https://knowy.org").replace(/\/$/, "");
  const has = (f: string) => !s.bare && Boolean(s.brand?.has(f));
  const description = s.bare ? s.bare.description : `${s.siteName}${s.tagline ? `, ${s.tagline.toLowerCase()}` : ""} for ${place}. Answers with sources, points to people, and turns asks into public proposals.`;
  const brand = `<a class="brand" href="/" aria-label="${esc(s.siteName)}, home">${has("mark.webp") ? '<img src="/brand/mark.webp" alt="" width="46" height="44">' : ""}<span class="name">${esc(s.siteName)}</span></a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="${esc(s.bare?.vars?.paper ?? s.theme?.vars?.paper ?? "#fdf8ec")}">
<meta name="format-detection" content="telephone=no">
<title>${esc(s.title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${s.bare ? esc(s.title) : `${esc(s.siteName)}${s.tagline ? ` · ${esc(s.tagline)}` : ""}`}">
<meta property="og:description" content="${esc(description)}">
${s.bare?.image || has("og.jpg") ? `<meta property="og:image" content="${esc(site)}${esc(s.bare?.image ?? "/og.jpg")}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:image" content="${esc(site)}${esc(s.bare?.image ?? "/og.jpg")}">` : ""}
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(s.bare?.name ?? s.siteName)}">
<meta property="og:url" content="${esc(site)}${esc(s.path)}">
<meta name="twitter:card" content="summary_large_image">
${s.bare?.icon ? `<link rel="icon" href="${esc(s.bare.icon)}" type="image/png">` : has("favicon.png") ? '<link rel="icon" href="/favicon.png" type="image/png">' : ""}
${s.bare?.touchIcon ? `<link rel="apple-touch-icon" href="${esc(s.bare.touchIcon)}">` : has("apple-touch-icon.png") ? '<link rel="apple-touch-icon" href="/apple-touch-icon.png">' : ""}
${s.bare ? "" : '<link rel="manifest" href="/manifest.webmanifest">'}
${s.path === "/" && has("logo.webp") ? '<link rel="preload" href="/brand/logo.webp" as="image" type="image/webp">' : ""}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTS}" rel="stylesheet" media="print" onload="this.media='all'">
<noscript><link href="${FONTS}" rel="stylesheet"></noscript>
<style>
:root{
  --paper:#fdf8ec;--card:#fffdf7;--ink:#322e2b;--quiet:#76624f;--rule:#eedfc7;
  --amber:#e79d1b;--amber-soft:#fcebc7;--amber-ink:#8a5400;--sun:#fec627;
  --sky:#8fb6c7;--sky-soft:#dcebf1;--sky-ink:#2f6a82;
  --sand:#f8e6c8;--brown:#cdad8d;--grass:#bfa87b;
  --display:"Fredoka","Nunito",ui-rounded,system-ui,sans-serif;
  --body:"Nunito",ui-rounded,system-ui,-apple-system,sans-serif;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--body);line-height:1.6;font-size:16.5px}
a{color:var(--sky-ink);text-underline-offset:2px}
img{max-width:100%;height:auto}
main{max-width:760px;margin:0 auto;padding:20px 20px 72px;overflow-x:hidden}

/* ---- the frame: a top bar and a drawer on phones, a sidebar on wide screens ---- */
.bar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--paper);padding:max(8px,env(safe-area-inset-top)) 12px 6px 16px}
.brand{display:flex;align-items:center;gap:8px;text-decoration:none;color:var(--ink)}
.brand img{width:40px;height:auto}
.brand .name{font-family:var(--display);font-weight:600;font-size:22px;line-height:1;white-space:nowrap}
button.menu,button.menux{background:none;color:var(--ink);padding:0;width:44px;height:44px;display:grid;place-items:center;border-radius:12px;flex:0 0 auto}
button.menu:hover,button.menux:hover{background:var(--amber-soft)}
.scrim{position:fixed;inset:0;z-index:9;background:rgba(50,46,43,.35);opacity:0;visibility:hidden;transition:opacity .2s ease,visibility 0s linear .2s}
.side{position:fixed;z-index:10;top:0;right:0;bottom:0;width:min(86vw,340px);background:var(--paper);border-left:1.5px solid var(--rule);padding:max(10px,env(safe-area-inset-top)) 18px max(20px,env(safe-area-inset-bottom));overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:14px;transform:translateX(100%);visibility:hidden;transition:transform .2s ease,visibility 0s linear .2s}
body.menu-open .side{transform:none;visibility:visible;transition:transform .2s ease}
body.menu-open .scrim{opacity:1;visibility:visible;transition:opacity .2s ease}
.side .sidetop{display:flex;align-items:center;justify-content:space-between}
.side .sidelogo,.side .tagline{display:none}
.side nav{display:flex;flex-direction:column;gap:2px;font-family:var(--display);font-weight:500;font-size:17px}
.side nav a{color:var(--ink);text-decoration:none;padding:9px 14px;border-radius:12px}
.side nav a:hover,.side nav a.on{background:var(--amber-soft)}
.side .vline{flex-direction:column;align-items:flex-start;gap:2px;margin:0;padding:10px 14px;border:1.5px solid var(--rule);border-radius:14px;background:var(--card);max-width:none}
.side [data-vline]:empty{display:none}
.side .about{font-size:14px;line-height:1.6;color:var(--quiet);margin:0}
.side .promise{display:none}
.side .fine{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13.5px;margin:auto 0 0;padding-top:8px}
.side .fine a{color:var(--quiet)}
.side .fine span{white-space:nowrap;color:var(--quiet)}
.stamp{font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--amber-ink);margin:0 0 6px}
h1{font-family:var(--display);font-weight:600;font-size:38px;line-height:1.1;margin:0 0 10px}
h2{font-family:var(--display);font-weight:600;font-size:26px;line-height:1.2;margin:36px 0 10px}
h3{font-family:var(--display);font-weight:600;font-size:19px;margin:22px 0 6px}
p{margin:0 0 12px}
.sub{font-size:18px;color:var(--quiet);margin:0 0 24px;max-width:600px}
.note{border-left:4px solid var(--amber);background:var(--card);border-radius:0 12px 12px 0;padding:12px 16px;color:var(--quiet);margin:16px 0}
.card{border:1.5px solid var(--rule);border-radius:16px;padding:16px 18px;background:var(--card);margin:0 0 12px}
.card b.k{display:block;font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.05em;text-transform:uppercase;color:var(--amber-ink);margin-bottom:6px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}
td,li,p,small,.txt{overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%;font-size:15px;margin:8px 0 16px}
th,td{text-align:left;vertical-align:top;padding:8px 8px;border-bottom:1.5px solid var(--rule)}
th{font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:var(--quiet)}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13.5px}
pre{background:var(--card);border:1.5px solid var(--rule);border-radius:12px;padding:12px;overflow:auto;white-space:pre-wrap}
hr{border:0;border-top:2px dashed var(--rule);margin:30px 0}
ul{padding-left:20px}li{margin:0 0 6px}
.tag{font-family:var(--display);font-weight:500;font-size:12.5px;border-radius:999px;padding:2px 10px;background:var(--amber-soft);color:var(--amber-ink);white-space:nowrap}
.srcgroup{margin:28px 0 0}
.srcgroup h3{font-size:18px;margin:0 0 12px}
.srclist{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:12px}
.srclist li{margin:0;background:var(--card);border:1.5px solid var(--rule);border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;min-width:0}
.srclist li p{margin:0;font-size:14.5px;line-height:1.5;color:var(--quiet)}
.srchead{font-family:var(--display);font-weight:600;font-size:17px;line-height:1.3}
.srchead a{color:var(--ink);text-decoration-color:var(--brown)}
.srcstate{margin-top:auto;padding-top:6px;font-size:13.5px;font-weight:700;color:var(--ink);display:flex;gap:8px;align-items:baseline}
.srcstate .dot{flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:#4f9a5c;transform:translateY(-1px)}
.srcstate.s-wait{color:var(--quiet)}
.srcstate.s-wait .dot{background:var(--brown)}
.srcstate.s-warn .dot{background:#c0563f}
.srclist li p.terms{font-size:13px;line-height:1.45;opacity:.85}
.srclist li p.terms::before{content:"Terms · ";font-weight:700}
.srclist li p.terms.notyet::before{content:"Not yet · "}
.quietgroup .srclist li{background:transparent;border-style:dashed}
.srclist.compact li{padding:12px 14px}
.ok{color:#2f6f3a}.err{color:#a3362a}
.vitals{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:14px;color:var(--quiet);margin:0 0 18px;padding:12px 14px;background:var(--card);border:1.5px solid var(--rule);border-radius:16px}
.vitals span b{color:var(--ink);font-weight:700}
.vitals a{color:var(--quiet);text-decoration:none;border-bottom:1px dotted var(--brown)}
button,.btn{font-family:var(--display);font-weight:600;font-size:16px;background:var(--amber);color:var(--ink);border:0;border-radius:999px;padding:12px 20px;cursor:pointer;text-decoration:none;display:inline-block;transition:transform .08s ease,background .15s ease}
button:hover{background:#efab2c}
button:active{transform:scale(.97)}
button[disabled]{opacity:.5;cursor:default;transform:none}
button.ghost{background:var(--card);color:var(--quiet);border:1.5px solid var(--rule)}
label{display:block;font-family:var(--display);font-weight:600;font-size:14px;color:var(--quiet);margin:14px 0 6px}
select.full{width:100%;font:inherit;font-size:16px;padding:12px 14px;border:1.5px solid var(--rule);border-radius:14px;background:var(--card);color:var(--ink)}
input[type=file]{font:inherit;font-size:15px;max-width:100%}
form.card label:first-child{margin-top:0}
input[type=text],input[type=email],textarea.full{width:100%;font:inherit;font-size:16px;padding:12px 14px;border:1.5px solid var(--rule);border-radius:14px;background:var(--card);color:var(--ink)}
input:focus,textarea:focus{outline:none;border-color:var(--amber);box-shadow:0 0 0 3px var(--amber-soft)}
button,a,textarea{-webkit-tap-highlight-color:rgba(231,157,27,.18)}

/* ---- the chat ---- */
.chat{background:var(--card);border:1.5px solid var(--rule);border-radius:20px;padding:14px;margin:0 0 12px;min-height:120px}
.hero{text-align:center;padding:4px 0 10px}
.hero img{display:block;width:min(48vw,200px);height:auto;margin:0 auto}
.hero .tagline{font-family:var(--display);font-weight:500;font-size:18px;color:var(--quiet);margin:2px 0 10px}
.vline{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 14px;font-size:13.5px;color:var(--quiet);margin:0 auto 4px;max-width:520px}
.vline b{color:var(--ink);font-weight:700}
.vline a{color:var(--quiet);text-decoration:none}
.promise{font-size:13px;line-height:1.4;color:var(--quiet);margin:0 0 4px;text-align:center;text-wrap:balance}
.promise a{color:var(--quiet);text-decoration-color:var(--brown);white-space:nowrap}
.msg{display:flex;margin:0 0 12px}
.msg .who{display:none}
.msg.a{justify-content:flex-start}
.msg.n{justify-content:flex-end}
.txt{display:block;padding:10px 14px;border-radius:20px;font-size:16px;line-height:1.55;white-space:pre-wrap;word-break:break-word;max-width:90%}
.msg.a .txt{background:var(--sand);border-bottom-left-radius:6px}
.msg.n .txt{background:var(--sky-soft);border-bottom-right-radius:6px;max-width:82%}
.txt b{font-weight:700}
.txt pre{white-space:pre-wrap;margin:8px 0;background:var(--card)}
.txt a{color:var(--sky-ink);word-break:normal;overflow-wrap:anywhere}
.tool{font-size:13px;font-style:italic;color:var(--quiet);margin:-4px 0 10px 6px}
.suggest{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px;scrollbar-width:none}
.suggest::-webkit-scrollbar{display:none}
.suggest button{font-family:var(--body);font-weight:700;font-size:14.5px;background:var(--card);color:var(--ink);border:1.5px solid var(--rule);padding:8px 14px;min-height:42px;touch-action:manipulation}
.suggest button:hover{border-color:var(--amber);background:var(--amber-soft)}
form.ask{display:flex;gap:8px;align-items:flex-end}
form.ask textarea{flex:1;font:inherit;font-size:16px;line-height:1.4;padding:12px 16px;border:1.5px solid var(--rule);border-radius:24px;background:var(--card);color:var(--ink);resize:none;min-height:48px;max-height:132px;overflow-y:auto}
form.ask button{min-height:48px;min-width:72px;padding:0 20px}
.near{font-size:13.5px;color:var(--quiet);margin:0 0 8px 6px;line-height:1.5}
.near button{font:inherit;font-weight:700;background:none;border:0;border-radius:0;padding:4px 0;min-height:0;color:var(--quiet);text-decoration:underline;text-decoration-color:var(--brown);text-underline-offset:2px;cursor:pointer}
.near button:active{transform:none}
.near .choices{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:2px}
.near b{color:var(--ink)}
.draft{border:2px dashed var(--amber);border-radius:18px;padding:12px 14px;margin:8px 0 12px;background:var(--card)}
.draft .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.draft b.k{display:block;font-family:var(--display);font-weight:600;font-size:15px;margin:0 0 8px}
.draft dl.summary{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:0 0 10px;font-size:15.5px}
.draft dl.summary dt{color:var(--quiet);font-weight:700}
.draft dl.summary dd{margin:0;overflow-wrap:anywhere}
.standing.ok{color:#2f6f3a;font-weight:700}
.draft .actions button{min-height:46px}
.draft textarea,.draft input{display:block;width:100%;box-sizing:border-box;margin:0 0 8px;font:inherit;font-size:16px;padding:9px 11px;border:1.5px solid var(--line,#e2d8c0);border-radius:12px;background:#fff;color:inherit}
.standing{font-size:14px;color:var(--quiet);margin:10px 0 0}

/* ---- home: an app-shaped chat. The log scrolls; the composer stays pinned. ---- */
body.home{height:100dvh;display:flex;flex-direction:column;overflow:hidden;overscroll-behavior-y:none}
body.home .bar{position:static;flex:0 0 auto}
body.home:not(.chatting) .bar .brand{visibility:hidden}
body.home main{flex:1 1 auto;width:100%;min-height:0;display:flex;flex-direction:column;padding:0 16px;overflow:hidden}
body.home .chat{position:relative;flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;margin:0 0 8px;background:transparent;border:0;padding:6px 2px;scroll-padding-bottom:12px}
body.home .composer{flex:0 0 auto;padding-bottom:max(12px,env(safe-area-inset-bottom))}
.hero [data-vline]{min-height:21px}
.hero .promise{margin:0 0 8px}
.hero .vline [data-v=air],.hero .vline [data-v=plovers]{display:none}

@media (max-width:560px){
  .grid{grid-template-columns:1fr}
  h1{font-size:32px}
  table.stack,table.stack tbody,table.stack tr,table.stack td{display:block;width:100%}
  table.stack th{display:none}
  table.stack td{padding:2px 0;border:0}
  table.stack tr{border-bottom:1.5px solid var(--rule);padding:10px 0}
}
@media (max-width:640px){
  main{padding-left:16px;padding-right:16px}
  .suggest{flex-wrap:nowrap;overflow-x:auto;white-space:nowrap;margin:0 -16px 8px;padding:0 16px}
  .suggest button{flex:0 0 auto}
  .txt{max-width:94%}
  .msg.n .txt{max-width:85%}
  .tool{margin-left:4px}
  .draft{padding:10px 12px}
  .draft .actions{display:grid;grid-template-columns:1.4fr 1fr}
  .draft .actions button{font-size:15px;padding:0 10px;white-space:nowrap}
}

/* ---- wide screens: the drawer becomes a sidebar that stays put ---- */
@media (min-width:900px){
  body,body.home{display:grid;grid-template-columns:300px minmax(0,1fr)}
  .bar,.scrim,.side .sidetop,.side .about{display:none}
  .side{position:sticky;top:0;height:100dvh;width:auto;transform:none;visibility:visible;transition:none;border-left:0;border-right:1.5px solid var(--rule);padding:22px 20px 20px;gap:12px}
  .side .sidelogo{display:block;padding:0 14px}
  .side .sidelogo img{display:block;width:150px;height:auto}
  .side .sidelogo .name{font-family:var(--display);font-weight:600;font-size:26px;color:var(--ink)}
  .side .tagline{display:block;font-family:var(--display);font-weight:500;font-size:16px;color:var(--quiet);margin:-8px 0 4px;padding:0 14px}
  .side nav{font-size:16px}
  .side nav a{padding:7px 14px}
  .side .promise{display:block;text-align:left;margin:0;padding:0 14px}
  .side .fine{padding:8px 14px 0}
  main{margin:0;padding:44px 56px 96px;max-width:860px}
  body.home main{height:100dvh;max-width:none;padding:0 32px}
  body.home main>*{width:100%;max-width:780px;margin-left:auto;margin-right:auto}
  body.home .chat{padding-top:28px;margin:0 auto 8px}
  body.home:not(.chatting) main{justify-content:center;padding-bottom:14vh}
  body.home:not(.chatting) .chat{flex:0 1 auto}
  body.home:not(.chatting) .msg.a .txt{background:none;padding:0;font-family:var(--display);font-weight:500;font-size:26px;line-height:1.3;max-width:none}
  body.home .hero{display:none}
  body.home .composer{padding-bottom:24px}
  .txt{max-width:80%}
}
body.bare{display:block;position:relative;overflow-x:clip}
body.bare .bar{align-items:center}
body.bare .by{display:inline-flex;align-items:center;gap:10px}
body.bare .bar .by{margin-left:auto}
body.bare .by img{width:96px;height:auto}
.bybelow{max-width:760px;margin:0 auto;padding:0 20px 20px}
body.bare .bar .brand .name,body.bare h1{font-family:var(--hero,var(--display));font-weight:var(--hero-weight,600);color:var(--hero-ink,var(--ink))}
body.bare .bar .brand .name{font-size:18px}
body.bare main{position:relative;z-index:1;overflow:visible}
.decor{--d-blue:var(--sky-ink);--d-orange:var(--amber);--d-green:#2f9e58;--d-red:#e2483d;--d-ink:var(--ink);display:flex;justify-content:space-between;align-items:flex-end;gap:6px;max-width:760px;margin:0 auto;padding:10px 20px 0;pointer-events:none}
.decor span{flex:0 1 46px;animation:drift 7s ease-in-out infinite}
.decor span:nth-child(2n){animation-delay:-2.3s}.decor span:nth-child(3n){animation-delay:-4.6s}
.decor span:nth-child(n+7){display:none}
.decor svg{display:block;width:100%;height:auto}
@keyframes drift{0%,100%{translate:0 0;rotate:-3deg}50%{translate:0 -6px;rotate:3deg}}
@media (prefers-reduced-motion:reduce){.decor span{animation:none}}
@media (min-width:1320px){
  .decor{position:fixed;inset:0;max-width:none;margin:0;padding:0;display:block;z-index:0}
  .decor span{display:block;position:absolute;width:84px}
  .decor span:nth-child(1){left:calc(50% - 560px);top:14%}
  .decor span:nth-child(2){right:calc(50% - 570px);top:9%;width:96px}
  .decor span:nth-child(3){left:calc(50% - 640px);top:42%;width:100px}
  .decor span:nth-child(4){right:calc(50% - 540px);top:36%}
  .decor span:nth-child(5){left:calc(50% - 540px);top:70%;width:92px}
  .decor span:nth-child(6){right:calc(50% - 650px);top:62%;width:104px}
}
@media (min-width:1500px){
  .decor span:nth-child(n+7){display:block}
  .decor span:nth-child(7){left:calc(50% - 720px);top:20%;width:70px}
  .decor span:nth-child(8){right:calc(50% - 730px);top:26%;width:72px}
  .decor span:nth-child(9){left:calc(50% - 730px);top:84%;width:76px}
  .decor span:nth-child(10){right:calc(50% - 560px);top:84%;width:80px}
}
@media print{.decor{display:none}}
body.bare .bar{display:flex;position:static;max-width:760px;margin:0 auto;padding:16px 20px 4px;align-items:baseline;flex-wrap:wrap}
body.bare .by{font-family:var(--display);font-weight:500;font-size:14px;color:var(--quiet);text-decoration-color:var(--brown)}
body.bare main{max-width:760px;margin:0 auto;padding:12px 20px 40px}
.barefoot{max-width:760px;margin:0 auto;padding:0 20px 56px;font-size:13.5px;line-height:1.5;color:var(--quiet)}
@media (min-width:900px){body.bare main,body.bare .bar,.bybelow,.barefoot{max-width:840px}}
@media (min-width:1320px){body.bare main{padding-top:64px}body.bare .bar+.decor+main{padding-top:20px}}
@media (min-width:700px){body.bare main{padding-top:28px}}
.barefoot a{color:var(--quiet)}
</style>
${s.bare?.fontsHref ? `<link href="${esc(s.bare.fontsHref)}" rel="stylesheet">` : ""}
${!s.bare && s.theme?.fontsHref ? `<link href="${esc(s.theme.fontsHref)}" rel="stylesheet">` : ""}
${!s.bare && s.theme?.vars ? `<style>:root{${Object.entries(s.theme.vars).map(([k, v]) => `--${k}:${v}`).join(";")}}</style>` : ""}
${!s.bare && s.theme?.css ? `<style>${s.theme.css}</style>` : ""}
${s.bare?.vars ? `<style>:root{${Object.entries(s.bare.vars).map(([k, v]) => `--${k}:${v}`).join(";")}}</style>` : ""}
${s.head ?? ""}
</head>
${s.bare ? `<body class="bare">
${s.bare.quietName ? "" : `<header class="bar"><a class="brand" href="/"><span class="name">${esc(s.bare.name)}</span></a>${s.bare!.byline ? `<a class="by" href="${esc(s.bare.bylineUrl ?? "/")}">${s.bare.logo ? `<img src="${esc(s.bare.logo)}" alt="" width="96" height="83">` : ""}<span>${esc(s.bare.byline)}</span></a>` : ""}</header>`}
${s.bare.decor ?? ""}
<main>
${s.body}
</main>
${s.bare.quietName && s.bare.byline ? `<p class="bybelow">${s.bare!.byline ? `<a class="by" href="${esc(s.bare.bylineUrl ?? "/")}">${s.bare.logo ? `<img src="${esc(s.bare.logo)}" alt="" width="96" height="83">` : ""}<span>${esc(s.bare.byline)}</span></a>` : ""}</p>` : ""}
<footer class="barefoot">${s.bare.footer}</footer>
` : `<body${s.path === "/" ? ' class="home"' : ""}>
<header class="bar">
  ${brand}
  <button class="menu" id="menu" type="button" aria-label="Menu" aria-expanded="false" aria-controls="side"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
</header>
<div class="scrim" id="scrim"></div>
<aside class="side" id="side">
  <div class="sidetop">${brand}<button class="menux" id="menux" type="button" aria-label="Close menu"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
  <a class="sidelogo" href="/" aria-label="${esc(s.siteName)}, home">${has("logo.webp") ? '<img src="/brand/logo.webp" alt="" width="250" height="236">' : `<span class="name">${esc(s.siteName)}</span>`}</a>
  ${s.tagline ? `<p class="tagline">${esc(s.tagline)}</p>` : ""}
  <nav>${NAV.filter(([href]) => !s.nav || s.nav.includes(href)).map(([href, label]) => `<a href="${href}"${href === s.path ? ' class="on" aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
  <div data-vline></div>
  <p class="about">${s.blurb ? esc(s.blurb) : `${esc(s.siteName)} works for ${esc(place)}, not any one person. It answers from public neighborhood data, cites every source, and says "I don't know" when it doesn't. If you ask it to add or fix something, it checks with you first, then sends it to the neighbors who look after it. Nothing you type is kept; the conversation lives only in your browser tab.`}</p>
  ${promiseLine("promise", s.promise)}
  <p class="fine"><span>${esc(s.licenseLine ?? "Data CC BY 4.0")}</span><span><a href="https://github.com/The-Relational-Technology-Project/neighborhood-agent">Open source</a></span><span><a href="https://relationaltechproject.org">Relational Tech Project</a></span><span><a href="/stewards">For stewards</a></span></p>
</aside>
<main>
${s.body}
</main>
<script>
(function(){
  var b=document.getElementById('menu'),d=document.body;
  function set(o){d.classList.toggle('menu-open',o);b.setAttribute('aria-expanded',o?'true':'false');}
  b.onclick=function(){set(!d.classList.contains('menu-open'));};
  document.getElementById('scrim').onclick=document.getElementById('menux').onclick=function(){set(false);};
  document.addEventListener('keydown',function(e){if(e.key==='Escape')set(false);});
  // Tide, water and air are read after the page paints, so a slow feed never holds the page up.
  fetch('/vline').then(function(r){return r.ok?r.text():'';}).then(function(h){[].forEach.call(document.querySelectorAll('[data-vline]'),function(e){e.innerHTML=h;});}).catch(function(){});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});
})();
</script>
`}</body>
</html>`;
}


/** Tiny markdown: paragraphs, headings, bullets, links, code, bold. Enough for repo files. */
export function md(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let code: string[] | null = null;
  const inline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  const flush = () => {
    if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; }
    if (list.length) { out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`); list = []; }
  };
  for (const raw of lines) {
    if (code) { if (raw.startsWith("```")) { out.push(`<pre>${esc(code.join("\n"))}</pre>`); code = null; } else code.push(raw); continue; }
    const line = raw.trimEnd();
    if (line.startsWith("```")) { flush(); code = []; continue; }
    const h = line.match(/^(#{1,3})\s+(.+)$/);
    if (h) { flush(); const lvl = Math.min(3, h[1].length + 1); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    if (/^\s*[-*]\s+/.test(line)) { if (para.length) flush(); list.push(line.replace(/^\s*[-*]\s+/, "")); continue; }
    if (line.startsWith("|")) { flush(); out.push(tableRow(line)); continue; }
    if (!line.trim()) { flush(); continue; }
    if (list.length) flush();
    para.push(line);
  }
  flush();
  return out.join("\n").replace(/(<tr>.*?<\/tr>\n?)+/gs, (m) => `<table>${m}</table>`);
}

function tableRow(line: string): string {
  const cells = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  if (cells.every((c) => /^:?-+:?$/.test(c))) return "";
  return `<tr>${cells.map((c) => `<td>${esc(c).replace(/`([^`]+)`/g, "<code>$1</code>")}</td>`).join("")}</tr>\n`;
}
