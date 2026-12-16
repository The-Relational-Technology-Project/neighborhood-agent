/**
 * The landing page for someone who just arrived (/welcome): cross streets and a few bubbles in, a
 * short plan out. No AI runs here and nothing is kept. The plan's address carries the streets and
 * the picks, so it can be bookmarked or sent on; the email step sends that same plan once.
 */
import type { AppState } from "../state.js";
import type { WelcomeInterest } from "../data/types.js";
import type { PlanEvent, PlanGroup, PlanNote, PlanSpot, WelcomePlan } from "../welcome/plan.js";
import { esc, layout } from "./html.js";
import { shell } from "./pages.js";
import { doodleStrip } from "./doodles.js";

const STYLE = `<style>
.wel-form{max-width:640px}
.bubbles{border:0;padding:0;margin:16px 0 0;min-width:0}
.wel-form .go{position:sticky;bottom:0;z-index:2;margin:0;padding:10px 0 calc(12px + env(safe-area-inset-bottom));background:linear-gradient(transparent,var(--paper) 40%)}
body.bare .sub{margin-bottom:16px}
@media (min-width:700px){body.bare .sub{max-width:720px;margin-bottom:30px}body.bare .wel-form{max-width:720px}body.bare .bubbles{margin-top:30px}body.bare .wel-form .go{padding-top:20px;padding-bottom:20px}}
.bubbles legend{font-family:var(--display);font-weight:600;font-size:14px;color:var(--quiet);padding:0;margin-bottom:10px}
.bubwrap{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px 6px;padding:6px 0 8px}
.bub{--d:84px;position:relative;width:var(--d);height:var(--d);border-radius:50%;display:grid;place-items:center;text-align:center;margin:-3px 0;padding:10px;cursor:pointer;
  font-family:var(--display);font-weight:600;font-size:13px;line-height:1.15;color:var(--ink);background:var(--amber-soft);border:2px solid transparent;
  transition:transform .15s ease,background .15s ease,box-shadow .15s ease;animation:bob 6s ease-in-out infinite;user-select:none;-webkit-user-select:none}
.bub.s1{--d:70px;font-size:12px}.bub.s3{--d:98px;font-size:14px}
@media (min-width:700px){.bub{--d:96px;font-size:14px}.bub.s1{--d:80px;font-size:12.5px}.bub.s3{--d:112px;font-size:15.5px}}
.bub:nth-child(4n+2){background:var(--sky-soft);animation-delay:-1.5s}
.bub:nth-child(4n+3){background:var(--sand);animation-delay:-3s;margin-top:8px}
.bub:nth-child(4n){background:#fbe3d6;animation-delay:-4.5s}
.bub:nth-child(5n+1){margin-top:-8px}
.bub input{position:absolute;opacity:0;width:100%;height:100%;inset:0;margin:0;cursor:pointer}
.bub:hover{transform:scale(1.05)}
.bub:has(input:checked){background:var(--sun);border-color:var(--amber-ink);box-shadow:0 4px 0 var(--amber);transform:scale(1.08);animation-play-state:paused}
.bub:has(input:focus-visible){outline:3px solid var(--sky-ink);outline-offset:2px}
@keyframes bob{0%,100%{translate:0 0}50%{translate:0 -5px}}
@media (prefers-reduced-motion:reduce){.bub{animation:none}}
.wel h2{margin-top:30px}
.wel h2 small{font-family:var(--body);font-weight:400;font-size:14px;color:var(--quiet)}
.evs,.spots{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.evs li,.spots li{background:var(--card);border:1.5px solid var(--rule);border-radius:14px;padding:10px 14px;margin:0}
.evs b.t{font-family:var(--display);font-weight:600;color:var(--amber-ink);margin-right:6px;white-space:nowrap}
.evs small,.spots small{display:block;color:var(--quiet);font-size:13.5px;line-height:1.45}
.spots b{font-family:var(--display);font-weight:600}
.joincard{background:var(--amber-soft);border-color:var(--amber)}
.hostcard{background:var(--sky-soft);border-color:var(--sky)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.chips span{font-family:var(--display);font-weight:600;font-size:13px;background:var(--sun);border-radius:999px;padding:4px 12px}
.check{display:flex;gap:10px;align-items:flex-start;font-family:var(--body);font-weight:400;font-size:15px;color:var(--ink);margin:14px 0 0}
.check input{width:20px;height:20px;margin:2px 0 0;accent-color:var(--amber);flex:0 0 auto}
.hp{position:absolute;left:-9999px}
@media print{.bar,.side,.scrim,.noprint{display:none!important}main{padding:0}}
</style>`;

const placeOfState = (state: AppState) => (state.repo.placeMd.match(/^#\s+(.+)$/m)?.[1] ?? "the neighborhood").replace(/^The /, "the ");
const siteOf = (state: AppState) => state.repo.placeMd.match(/Working name:\s*\*\*(.+?)\*\*/)?.[1] ?? "Neighborhood agent";

/** The page on its own site: its name, who runs it, and where the agent lives (for the two links back). */
export interface OwnSite { name: string; headline?: string; by?: string; byUrl?: string; byLogo?: string; icon?: string; touchIcon?: string; socialImage?: string; about?: string; theme?: Record<string, string>; doodles?: string[]; agentUrl: string; agentName: string; origin: string }

/** welcome.yml theme keys → the page's CSS variables. Colors must be hex; fonts are Google Fonts family names. */
const COLOR_KEYS: Record<string, string> = { paper: "paper", card: "card", ink: "ink", quiet: "quiet", rule: "rule", accent: "amber", accent_soft: "amber-soft", accent_ink: "amber-ink", sun: "sun", sky: "sky", sky_soft: "sky-soft", link: "sky-ink", sand: "sand", line: "brown", hero_ink: "hero-ink" };
function themeOf(theme: Record<string, string> | undefined): { vars?: Record<string, string>; fontsHref?: string } {
  if (!theme || typeof theme !== "object") return {};
  const vars: Record<string, string> = {};
  for (const [key, to] of Object.entries(COLOR_KEYS)) { const v = String(theme[key] ?? ""); if (/^#[0-9a-f]{3,8}$/i.test(v)) vars[to] = v; }
  const font = (k: string) => { const v = String(theme[k] ?? "").trim(); return /^[A-Za-z0-9 ]{2,40}$/.test(v) ? v : undefined; };
  const hero = font("hero_font"), body = font("body_font");
  if (body) { vars.body = `"${body}",ui-rounded,system-ui,sans-serif`; vars.display = vars.body; }
  if (hero) { vars.hero = `"${hero}",${vars.body ?? "system-ui,sans-serif"}`; vars["hero-weight"] = "400"; }
  const families = [hero ? `family=${hero.replace(/ /g, "+")}` : "", body ? `family=${body.replace(/ /g, "+")}:wght@400;500;600;700` : ""].filter(Boolean);
  return { vars: Object.keys(vars).length ? vars : undefined, fontsHref: families.length ? `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap` : undefined };
}

export function planHref(where: string, interests: string[], base = "/welcome"): string {
  const q = new URLSearchParams();
  if (where) q.set("where", where);
  if (interests.length) q.set("i", interests.join(","));
  return `${base}${q.size ? `?${q}` : ""}`;
}

export function example(state: AppState): string {
  const b = state.repo.blocks[Math.floor(state.repo.blocks.length / 2)];
  return b && b.streets.length >= 2 ? `${b.streets[0]} and ${b.streets[1]}` : "Your street and the nearest cross street";
}

/** Keep a name on one line: its spaces become non-breaking wherever it appears in already-escaped text. */
const keepTogether = (html: string, names: Array<string | undefined>) => names.filter((n): n is string => Boolean(n && n.includes(" "))).reduce((t, n) => t.split(esc(n)).join(esc(n).replace(/ /g, "&nbsp;")), html);

function formHtml(state: AppState, interests: WelcomeInterest[], where: string, picked: string[], base: string, error?: string): string {
  const on = new Set(picked);
  return `<form method="get" action="${base}" class="wel-form">
${error ? `<p class="err">${esc(error)}</p>` : ""}
<label for="w-where">Your cross streets <small>(no house number)</small></label>
<input type="text" id="w-where" name="where" maxlength="200" required value="${esc(where)}" placeholder="${esc(example(state))}" autocomplete="off" enterkeyhint="go">
${interests.length ? `<fieldset class="bubbles"><legend>Tap into what interests you. Or skip it!</legend>
<div class="bubwrap">${interests.map((i) => `<label class="bub s${i.size ?? 2}"><input type="checkbox" name="i" value="${esc(i.id)}"${on.has(i.id) ? " checked" : ""}><span>${esc(i.label)}</span></label>`).join("")}</div></fieldset>` : ""}
<p class="go"><button type="submit">Make my plan</button></p>
</form>`;
}

const evItem = (e: PlanEvent) => `<li><b class="t">${esc(e.when)}</b><a href="${esc(e.url)}">${esc(e.title)}</a><small>${esc([e.location, e.far].filter(Boolean).join(" · "))}${e.location || e.far ? " · " : ""}${esc(e.source)}</small></li>`;
const evList = (title: string, list: PlanEvent[], empty?: string) => (list.length ? `<h2>${esc(title)}</h2><ul class="evs">${list.map(evItem).join("")}</ul>` : empty ? `<h2>${esc(title)}</h2><p>${empty}</p>` : "");
const spotItem = (s: PlanSpot) => `<li><b>${s.url ? `<a href="${esc(s.url)}">${esc(s.name)}</a>` : esc(s.name)}</b>${s.far ? ` <small style="display:inline">· ${esc(s.far)}</small>` : ""}<small>${esc(s.what)}${s.where && !s.far ? ` · ${esc(s.where)}` : ""}</small></li>`;
const groupItem = (g: PlanGroup) => `<li><b>${g.url ? `<a href="${esc(g.url)}">${esc(g.name)}</a>` : esc(g.name)}</b><small>${esc(g.what)}${g.how ? ` ${esc(g.how)}` : ""}</small></li>`;
const noteItem = (n: PlanNote) => `<li><b>${n.url ? `<a href="${esc(n.url)}">${esc(n.title)}</a>` : esc(n.title)}</b>${n.years ? ` <small style="display:inline">· ${esc(n.years)}</small>` : ""}<small>${esc(n.text)}</small>${n.far || n.source ? `<small>${esc([n.far, n.source].filter(Boolean).join(" · "))}</small>` : ""}</li>`;
const chatItem = (g: PlanGroup) => `<li><b>${esc(g.name)}</b><small>${esc(g.what)}</small><p style="margin:8px 0 2px"><a class="btn" href="${esc(g.chat)}" rel="noopener">Join the chat</a></p></li>`;
const paras = (text: string) => text.trim().split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join("");

export interface WelcomeOpts { own?: OwnSite; canEmail: boolean; result?: { ok?: string; error?: string }; eventsUrl?: string }

export function welcomePage(state: AppState, interests: WelcomeInterest[], plan: WelcomePlan | undefined, picked: string[], opts: WelcomeOpts): string {
  const cfg = state.repo.welcome;
  const place = placeOfState(state);
  const own = opts.own;
  const base = own ? "/" : "/welcome";
  const agent = own ? own.agentUrl : "";
  const front = !plan || !plan.found;
  const wrap = (title: string, body: string, head: string) => own
    ? layout({ title: title === own.name ? title : `${title} · ${own.name}`, siteName: own.name, siteUrl: own.origin, repoUrl: "", path: "/", body, head, bare: {
        ...themeOf(own.theme), decor: doodleStrip(own.doodles ?? []), logo: own.byLogo, icon: own.icon, touchIcon: own.touchIcon, image: own.socialImage, quietName: front,
        name: own.name, byline: own.by ? `a service of the ${own.by}` : undefined, bylineUrl: own.byUrl,
        description: own.about ?? `A first-week plan for new neighbors in ${place}, by cross streets: what's on, your block, places to hang out and groups to join.`,
        footer: `${esc(own.name)} is ${own.by ? `a service of the ${own.byUrl ? `<a href="${esc(own.byUrl)}">${esc(own.by)}</a>` : esc(own.by)}, ` : ""}run by neighbors. It reads the neighborhood's shared notes and public calendars through <a href="${esc(own.agentUrl)}">${esc(own.agentName)}</a>. Nothing you type is kept.`,
      } })
    : shell(state, "/welcome", title, body, head);
  if (!plan || !plan.found) {
    const body = `<div class="wel">
<p class="stamp">New here?</p>
<h1>${own ? esc(own.headline ?? own.name) : `Welcome to ${esc(place)}`}</h1>
<p class="sub">${keepTogether(esc(cfg.intro ?? "Tell us your cross streets and what you're into. You'll get a short plan: what's on this week, how to meet the people on your block, where neighbors hang out, and a few groups to try."), [own?.by, own?.name])}</p>
${formHtml(state, interests, plan?.asked ?? "", picked, base, plan ? `Couldn't place "${plan.asked}". ${plan.hint ?? ""} Try a corner, like ${example(state)}.` : undefined)}
<p class="note">Nothing you type here is kept. Your streets and picks only make the page.</p>
</div>`;
    return wrap(own ? own.name : "Welcome", body, STYLE);
  }
  const labels = plan.interests.map((i) => i.label);
  const anyEvents = plan.today.length || plan.tomorrow.length || plan.week.length;
  const groups = `${plan.first ? `<ul class="spots">${groupItem(plan.first)}</ul>` : ""}
${plan.interests.filter((i) => i.groups.length || i.events.length).map((i) => `<h3>For ${esc(i.label.toLowerCase())}</h3><ul class="spots">${i.groups.map(groupItem).join("")}</ul>${i.events.length ? `<ul class="evs" style="margin-top:8px">${i.events.map(evItem).join("")}</ul>` : ""}`).join("")}
${plan.doors.length ? `<h3>Glad to meet someone new</h3><ul class="spots">${plan.doors.map(groupItem).join("")}</ul>` : ""}`;
  const emailCard = !opts.canEmail ? "" : opts.result?.ok
    ? `<div class="card noprint" id="send"><p class="ok" style="margin:0"><b>${esc(opts.result.ok)}</b></p></div>`
    : `<form method="post" action="${base === "/" ? "" : base}/send#send" class="card noprint" id="send">
<b class="k">Keep this plan</b>
${opts.result?.error ? `<p class="err">${esc(opts.result.error)}</p>` : ""}
<input type="hidden" name="where" value="${esc(plan.asked)}"><input type="hidden" name="i" value="${esc(picked.join(","))}">
<label for="w-email">Your email</label><input type="email" id="w-email" name="email" maxlength="200" required autocomplete="email" placeholder="you@example.com">
<label for="w-name">First name <small>(optional)</small></label><input type="text" id="w-name" name="name" maxlength="60" autocomplete="given-name">
<label class="check"><input type="checkbox" name="hello" value="yes" checked><span>${esc(cfg.follow_up ?? "A neighbor who looks after this page can write to me once to say hello.")}</span></label>
<input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<p style="margin:16px 0 0"><button type="submit">Send me my plan</button></p>
<p style="margin:10px 0 0"><small>${esc(own?.name ?? siteOf(state))} sends the plan and does not keep your address. If you tick the box, your address goes to the stewards by email so one of them can write, and nowhere else.</small></p>
</form>`;
  const body = `<div class="wel">
<p class="stamp">Your plan</p>
<h1>Welcome to ${esc(plan.label)}</h1>
${labels.length ? `<div class="chips">${labels.map((l) => `<span>${esc(l)}</span>`).join("")}</div>` : ""}
${plan.join ? `<div class="card joincard"><b class="k">First things first</b><h2 style="margin:0 0 6px">${esc(plan.join.title)}</h2>${paras(plan.join.text)}<p style="margin-bottom:0"><a class="btn" href="${esc(plan.join.url)}">${esc(plan.join.linkLabel)}</a></p></div>` : ""}
${anyEvents ? `${evList("Today", plan.today, "Nothing more on the calendars today.")}${evList("Tomorrow", plan.tomorrow)}${evList("This week", plan.week)}` : `<h2>This week</h2><p>Nothing is on the calendars for the next few days.</p>`}
${plan.host ? `<h2>${esc(plan.host.title)}</h2><div class="card hostcard">${paras(plan.host.text)}${plan.host.url ? `<p style="margin-bottom:0"><a class="btn" href="${esc(plan.host.url)}">${esc(plan.host.linkLabel)}</a></p>` : ""}</div>` : ""}
${plan.about.length || plan.special.length || plan.photos.length ? `<h2>What's special about your block</h2>
${plan.about.map((a) => `<p class="sub" style="margin-bottom:10px">${esc(a)}</p>`).join("")}
${plan.special.length || plan.photos.length ? `<ul class="spots">${[...plan.special, ...plan.photos].map(noteItem).join("")}</ul>` : ""}
${plan.sweeping.length ? `<p><small>${plan.sweeping.map(esc).join("<br>")}</small></p>` : ""}` : ""}
${plan.history.length ? `<h2>History around your corner</h2><ul class="spots">${plan.history.map(noteItem).join("")}</ul><p><small><a href="${esc(agent)}/commons/blocks?where=${encodeURIComponent(plan.asked)}">More of this block's story</a></small></p>` : ""}
${plan.hangouts.length ? `<h2>Places to hang out <small>nearest first</small></h2><ul class="spots">${plan.hangouts.map(spotItem).join("")}</ul>` : ""}
${plan.picks.length ? `<h3>Neighbors also spoke well of</h3><ul class="spots">${plan.picks.map(spotItem).join("")}</ul>${plan.picksFrom ? `<p><small>From ${esc(plan.picksFrom)}: neighbors' own experiences, not endorsements.</small></p>` : ""}` : ""}
${plan.first || plan.interests.length || plan.doors.length ? `<h2>Groups to join</h2>${groups}` : ""}
${plan.chats.length ? `<h2>Group chats to join</h2><ul class="spots">${plan.chats.map(chatItem).join("")}</ul><p><small>Each link is the group's own, shared with its organizers' yes.</small></p>` : ""}
${plan.invitation ? `<h2>${esc(plan.invitation.title)}</h2><div class="note">${paras(plan.invitation.text)}</div>` : ""}
${emailCard}
<p class="noprint"><a href="${esc(planHref("", picked, base))}">Change my streets or picks</a> · <a href="${esc(agent)}/">Ask ${esc(siteOf(state))} anything</a></p>
<p><small>From public calendars and the neighborhood's own notes, read just now. Times move; the link on each line is the last word. ${plan.aboutSources ? esc(plan.aboutSources) : ""}</small></p>
</div>`;
  return wrap(`Welcome to ${plan.label}`, body, `${STYLE}<meta name="robots" content="noindex">`);
}
