/**
 * The landing page's plan for someone who just arrived: built from the same notes and calendars
 * the chat reads, with no model in the loop. Cross streets in, a short plan out: what is on today,
 * tomorrow and this week, how to reach the host on the block, where neighbors hang out, and groups
 * for the interests they picked. Everything the place can change lives in welcome.yml in the data
 * repo. Nothing about the neighbor is kept.
 */
import type { SearchIndex } from "../data/index.js";
import { localDate } from "../data/index.js";
import type { DataRepo, NRecord, WelcomeInterest } from "../data/types.js";
import { eventPoint, oncePerTitle, placeOf, plusDays } from "../agent/welcome.js";
import { aboutBlock, distanceM, howFar, resolveWhere } from "../blocks/geo.js";

const CLOSE_M = 1300;
const HANGOUT_M = 2600;
const DEFAULT_HANGOUT_TAGS = ["coffee", "cafe", "books", "library", "park", "garden", "playground", "beach", "bar", "gathering", "third space"];

type Point = { lat: number; lng: number };

export interface PlanEvent { title: string; when: string; location?: string; far?: string; url: string; source: string }
export interface PlanGroup { name: string; what: string; how?: string; url?: string; chat?: string }
/** A note pinned on or near the block: a piece of history, the ground underfoot, an old photograph. */
export interface PlanNote { title: string; text: string; far?: string; years?: string; url?: string; source?: string }
export interface PlanSpot { name: string; what: string; where?: string; far?: string; url?: string }
export interface PlanInterest { id: string; label: string; groups: PlanGroup[]; events: PlanEvent[] }

export interface WelcomePlan {
  /** What they typed. */
  asked: string;
  /** Whether the cross streets landed on a block or corner in the notes. */
  found: boolean;
  hint?: string;
  /** "46th Ave & Judah", or the block's name. */
  label: string;
  /** The block's id in the grid, when one block (or the first at a corner). */
  blockId?: string;
  about: string[];
  aboutSources?: string;
  sweeping: string[];
  /** True of this block or the ground under it, and old photographs taken close by. */
  special: PlanNote[];
  photos: PlanNote[];
  /** History pinned within a few blocks, nearest first. */
  history: PlanNote[];
  /** Groups whose organizers shared an open invite link to their chat. */
  chats: PlanGroup[];
  today: PlanEvent[];
  tomorrow: PlanEvent[];
  week: PlanEvent[];
  hangouts: PlanSpot[];
  picks: PlanSpot[];
  picksFrom?: string;
  first?: PlanGroup;
  interests: PlanInterest[];
  doors: PlanGroup[];
  host?: { title: string; text: string; url?: string; linkLabel: string };
  invitation?: { title: string; text: string };
  join?: { title: string; text: string; url: string; linkLabel: string };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const slug = (s: string) => norm(s).replace(/ /g, "-");
const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/[\s,;:.]+\S*$/, "")}…` : t; };

/**
 * The bubbles. A place that wrote welcome.yml gets its own; otherwise one bubble per kind of group
 * the notes already hold, so a fork has a working page before a steward writes a line.
 */
export function interestsFor(repo: DataRepo, index: SearchIndex): WelcomeInterest[] {
  if (repo.welcome.interests?.length) return repo.welcome.interests;
  const byTag = new Map<string, string[]>();
  for (const g of index.byKind("group", { limit: 400 })) {
    const tag = (g.tags ?? []).find((t) => t !== "group");
    if (!tag) continue;
    byTag.set(tag, [...(byTag.get(tag) ?? []), g.title]);
  }
  return [...byTag].slice(0, 12).map(([tag, groups]) => ({ id: slug(tag), label: tag, size: Math.min(3, Math.max(1, groups.length - 1)), search: [], groups }));
}

/** "9am", "6:30pm". The calendars' times are already the place's local time. */
function clock(start: string): string {
  const m = start.match(/T(\d{2}):(\d{2})/);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === "00" ? "" : `:${m[2]}`}${h < 12 ? "am" : "pm"}`;
}
function weekday(day: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

function toEvent(r: NRecord, far: string | undefined, withDay: boolean): PlanEvent {
  const day = (r.start ?? r.date ?? "").slice(0, 10);
  const time = r.start ? clock(r.start) : "";
  const label = !withDay ? "" : day === localDate() ? "Today" : day === plusDays(localDate(), 1) ? "Tomorrow" : weekday(day);
  return { title: clip(r.title, 90), when: [label, time].filter(Boolean).join(" ") || "all day", location: r.location ? clip(r.location.replace(/,\s*San Francisco.*$/i, ""), 70) : undefined, far, url: r.url ?? r.source.url, source: r.source.name };
}

export interface PlanArgs { where?: string; interests?: string[] }

export async function buildPlan(ctx: { repo: DataRepo; index: SearchIndex }, args: PlanArgs = {}): Promise<WelcomePlan> {
  const { repo, index } = ctx;
  const cfg = repo.welcome;
  const asked = (args.where ?? "").trim().slice(0, 200);
  const resolved = asked ? resolveWhere(repo.blocks, asked) : undefined;
  const here: Point | undefined = resolved && resolved.lat !== undefined && resolved.lng !== undefined ? { lat: resolved.lat, lng: resolved.lng } : undefined;
  const plan: WelcomePlan = {
    asked, found: Boolean(here), hint: resolved && !here ? resolved.hint : undefined,
    label: here && resolved ? (resolved.status === "corner" ? resolved.label : resolved.blocks[0]?.name ?? resolved.label) : asked,
    blockId: here ? resolved?.blocks[0]?.id : undefined,
    about: [], sweeping: [], special: [], photos: [], history: [], chats: [], today: [], tomorrow: [], week: [], hangouts: [], picks: [], interests: [], doors: [],
  };

  if (here && resolved) {
    const mine = resolved.blocks.slice(0, 1);
    plan.about = mine.filter((b) => b.about).map((b) => (resolved.status === "corner" ? `${b.name}: ${b.about}` : b.about!));
    if (plan.about.length) plan.aboutSources = repo.blocksSources;
    // What the notes pin here: history within a few blocks, the ground underfoot, and old photographs.
    const a = aboutBlock(repo, asked, { notes: 8, photos: 2 });
    const note = (n: (typeof a.everywhere)[number], far?: string): PlanNote => ({ title: n.title, text: clip(n.text, 170), far, years: n.years, url: n.photo?.page ?? n.sources?.[0]?.url, source: n.sources?.[0]?.name });
    const isHistory = (k?: string) => (k ?? "history") === "history";
    plan.history = a.near.filter((x) => isHistory(x.note.kind)).slice(0, 3).map((x) => note(x.note, x.far));
    plan.special = [...a.near.filter((x) => !isHistory(x.note.kind)).slice(0, 1).map((x) => note(x.note, x.far)), ...a.everywhere.slice(0, 2).map((n) => note(n)), ...a.area.slice(0, 1).map((x) => note(x.note, x.far))].slice(0, 3);
    plan.photos = a.photos.slice(0, 2).map((x) => note(x.note, x.far));
    try {
      const { sweepingForBlocks } = await import("../blocks/sweeping.js");
      const hour = (h: number) => (h === 12 ? "noon" : h === 0 || h === 24 ? "midnight" : `${h % 12}${h < 12 ? "am" : "pm"}`);
      plan.sweeping = (await sweepingForBlocks(repo, mine)).filter((s) => s.sides.length)
        .map((s) => `Street cleaning on ${s.block}: ${s.sides.map((d) => `${d.side.toLowerCase()} side ${d.days}, ${hour(d.from)} to ${hour(d.to)}`).join("; ")}. The signs on the block are the last word.`);
    } catch { /* the city's schedule is a nice-to-have */ }
  }

  // What is on: today, tomorrow, and the rest of the week. Close to their block first, then soonest.
  const places = repo.places.map((p) => ({ p, at: placeOf(repo, p.near ?? p.address) }));
  const today = localDate();
  const tomorrow = plusDays(today, 1);
  const weekEnd = plusDays(today, 7);
  const nowLocal = new Intl.DateTimeFormat("sv-SE", { timeZone: process.env.TZ_NAME ?? "America/Los_Angeles", dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
  const dayOf = (r: NRecord) => (r.date ?? r.start ?? "").slice(0, 10);
  const upcoming = oncePerTitle(index.byKind("event", { upcoming: true, limit: 800 }).filter((r) => dayOf(r) && dayOf(r) <= weekEnd && (!r.start || r.start.slice(0, 16) >= nowLocal)))
    .map((r) => { const at = eventPoint(repo, places, r.location); const m = here && at ? distanceM(here, at) : undefined; return { r, at, m }; });
  const pick = (list: typeof upcoming, max: number, withDay: boolean): PlanEvent[] =>
    [...list].sort((a, b) => Number(!(a.m !== undefined && a.m <= CLOSE_M)) - Number(!(b.m !== undefined && b.m <= CLOSE_M)) || (a.r.start ?? a.r.date ?? "").localeCompare(b.r.start ?? b.r.date ?? ""))
      .slice(0, max)
      .sort((a, b) => (a.r.start ?? a.r.date ?? "").localeCompare(b.r.start ?? b.r.date ?? ""))
      .map((x) => toEvent(x.r, here && x.at && x.m !== undefined && x.m <= HANGOUT_M ? howFar(here, x.at) : undefined, withDay));
  plan.today = pick(upcoming.filter((x) => dayOf(x.r) === today), 5, false);
  plan.tomorrow = pick(upcoming.filter((x) => dayOf(x.r) === tomorrow), 5, false);
  plan.week = pick(upcoming.filter((x) => dayOf(x.r) > tomorrow), 6, true);

  // Where neighbors hang out: places in the notes with a hangout tag, nearest first.
  const tags = new Set(cfg.hangout_tags?.length ? cfg.hangout_tags : DEFAULT_HANGOUT_TAGS);
  const spots = places.filter((x) => (x.p.tags ?? []).some((t) => tags.has(String(t).toLowerCase())));
  const ranked = here
    ? spots.filter((x) => x.at).map((x) => ({ ...x, m: distanceM(here, x.at!) })).filter((x) => x.m <= HANGOUT_M).sort((a, b) => a.m - b.m)
    : spots.map((x) => ({ ...x, m: 0 }));
  plan.hangouts = ranked.slice(0, 6).map((x) => ({ name: x.p.name, what: clip(x.p.what ?? "", 140), where: x.p.address, far: here && x.at ? howFar(here, x.at) : undefined, url: x.p.url }));

  // Neighbors' picks: recommendations in the categories the place counts as hangouts, most vouched first.
  const recCats = new Set((cfg.hangout_recs ?? []).map(norm));
  if (recCats.size) {
    const compact = (n: string) => norm(n).replace(/ /g, "").slice(0, 9);
    const seen = new Set(plan.hangouts.map((h) => compact(h.name)));
    const order = (cfg.hangout_recs ?? []).map(norm);
    const cat = (r: { category?: string; subcategory?: string }) => (recCats.has(norm(r.subcategory ?? "")) ? norm(r.subcategory ?? "") : norm(r.category ?? ""));
    const all = repo.recs.flatMap((f) => f.recs.filter((r) => recCats.has(norm(r.category ?? "")) || recCats.has(norm(r.subcategory ?? ""))).map((r) => ({ r, from: f.meta.title })))
      .filter((x) => !seen.has(compact(x.r.name))).sort((a, b) => (Number(b.r.vouches) || 0) - (Number(a.r.vouches) || 0));
    // One from each kind in turn, so a page isn't five bars.
    const top: typeof all = [];
    for (let round = 0; top.length < 5 && round < 5; round++) for (const c of order) { const x = all.filter((y) => cat(y.r) === c)[round]; if (x && top.length < 5) top.push(x); }
    plan.picks = top.map((x) => ({ name: x.r.name, what: clip(x.r.what ?? "", 140), where: x.r.subcategory ?? x.r.category, url: x.r.links?.[0]?.url }));
    plan.picksFrom = [...new Set(top.map((x) => x.from).filter(Boolean))].join(", ") || undefined;
  }

  // Groups. The place's first door, then one short list per interest picked.
  const doors = repo.doors.filter((d) => d.moments.includes("new-to-neighborhood"));
  const doorGroup = (d: (typeof doors)[number]): PlanGroup => ({ name: d.group, what: d.what ?? "", how: d.how_to_join, url: d.url, chat: d.chat && /^https:\/\//.test(String(d.chat)) ? String(d.chat) : undefined });
  const firstDoor = cfg.first_door ? repo.doors.find((d) => norm(d.group) === norm(cfg.first_door!)) : undefined;
  if (firstDoor && !cfg.join?.url) plan.first = doorGroup(firstDoor);
  const groupRecords = index.byKind("group", { limit: 400 });
  const named = (name: string): PlanGroup | undefined => {
    const n = norm(name);
    const door = repo.doors.find((d) => norm(d.group) === n);
    if (door) return doorGroup(door);
    const g = groupRecords.find((r) => norm(r.title) === n);
    return g ? { name: g.title, what: clip(g.text.replace(/\s*Category:.*$/i, ""), 160), url: g.url ?? g.source.url } : undefined;
  };
  const all = interestsFor(repo, index);
  const picked = [...new Set((args.interests ?? []).map((s) => String(s).toLowerCase().trim()))].map((id) => all.find((i) => i.id === id)).filter((i): i is WelcomeInterest => Boolean(i)).slice(0, 14);
  const shownGroups = new Set<string>(firstDoor ? [norm(firstDoor.group)] : []);
  const shownEvents = new Set<string>();
  for (const it of picked) {
    const groups: PlanGroup[] = [];
    const add = (g?: PlanGroup) => { if (g && !shownGroups.has(norm(g.name)) && groups.length < 4) { shownGroups.add(norm(g.name)); groups.push(g); } };
    for (const name of it.groups ?? []) add(named(name));
    for (const words of it.search ?? []) {
      if (groups.length >= 4) break;
      for (const r of await index.find(words, { kinds: ["group"], limit: 2, close: true })) add({ name: r.title, what: clip(r.text.replace(/\s*Category:.*$/i, ""), 160), url: r.url ?? r.source.url });
    }
    const words = [...(it.search ?? []), it.label].map(norm).filter(Boolean);
    const events = upcoming.filter((x) => { const hay = ` ${norm(`${x.r.title} ${(x.r.tags ?? []).join(" ")}`)} `; return !shownEvents.has(x.r.id) && words.some((w) => hay.includes(` ${w} `) || hay.includes(` ${w}s `)); }).slice(0, 2);
    for (const e of events) shownEvents.add(e.r.id);
    plan.interests.push({ id: it.id, label: it.label, groups, events: events.map((x) => toEvent(x.r, here && x.at && x.m !== undefined && x.m <= HANGOUT_M ? howFar(here, x.at) : undefined, true)) });
  }
  // Chats to join: the groups already on this plan first, then any other door for someone new.
  const onPlan = [plan.first, ...plan.interests.flatMap((i) => i.groups)].filter((g): g is PlanGroup => Boolean(g?.chat));
  plan.chats = [...onPlan, ...doors.map(doorGroup).filter((g) => g.chat && !onPlan.some((o) => norm(o.name) === norm(g.name)))].slice(0, 6);
  plan.doors = doors.map(doorGroup).filter((g) => !shownGroups.has(norm(g.name))).slice(0, picked.length ? 3 : 5);

  if (cfg.host?.text) plan.host = { title: cfg.host.title ?? "A host on your block", text: cfg.host.text, url: cfg.host.url, linkLabel: cfg.host.link_label ?? "Find your block" };
  if (cfg.join?.url && /^https:\/\//.test(cfg.join.url)) plan.join = { title: cfg.join.title ?? "Join the neighborhood club", text: cfg.join.text ?? "", url: cfg.join.url, linkLabel: cfg.join.link_label ?? "Join" };
  if (cfg.invitation?.text) plan.invitation = { title: cfg.invitation.title ?? "One small invitation", text: cfg.invitation.text };
  return plan;
}

/**
 * A short name for one line of a plan, so a page can say "just these" and both sides mean the same
 * line: the kind (e an event, g a group, c a group chat, n a note, s a spot) and its name, plainly.
 */
export const itemKey = (kind: "e" | "g" | "c" | "n" | "s", ...parts: (string | undefined)[]): string =>
  `${kind}-${parts.filter(Boolean).join(" ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}`;
export const planKeys = {
  event: (e: PlanEvent) => itemKey("e", e.title, e.when),
  group: (g: PlanGroup) => itemKey("g", g.name),
  chat: (g: PlanGroup) => itemKey("c", g.name),
  note: (n: PlanNote) => itemKey("n", n.title),
  spot: (s: PlanSpot) => itemKey("s", s.name),
};

/** The same plan with only the lines a neighbor picked. The club, the host and the invitation stay: they are the welcome itself. */
export function keepOnly(plan: WelcomePlan, keys: string[]): WelcomePlan {
  const on = new Set(keys);
  const k = planKeys;
  return {
    ...plan, about: [], sweeping: [],
    special: plan.special.filter((n) => on.has(k.note(n))), photos: plan.photos.filter((n) => on.has(k.note(n))), history: plan.history.filter((n) => on.has(k.note(n))),
    today: plan.today.filter((e) => on.has(k.event(e))), tomorrow: plan.tomorrow.filter((e) => on.has(k.event(e))), week: plan.week.filter((e) => on.has(k.event(e))),
    hangouts: plan.hangouts.filter((s) => on.has(k.spot(s))), picks: plan.picks.filter((s) => on.has(k.spot(s))),
    first: plan.first && on.has(k.group(plan.first)) ? plan.first : undefined,
    interests: plan.interests.map((i) => ({ ...i, groups: i.groups.filter((g) => on.has(k.group(g))), events: i.events.filter((e) => on.has(k.event(e))) })),
    doors: plan.doors.filter((g) => on.has(k.group(g))), chats: plan.chats.filter((g) => on.has(k.chat(g))),
  };
}

/** The plan as a plain-text email: what the page showed, with its links, and nothing else. */
export function planText(plan: WelcomePlan, o: { siteName: string; placeName: string; planUrl: string; followUp: boolean; picksOnly?: boolean }): string {
  const out: string[] = [];
  const ev = (e: PlanEvent) => `- ${e.when}: ${e.title}${e.location ? `, ${e.location}` : ""}${e.far ? ` (${e.far})` : ""}\n  ${e.url}`;
  const gr = (g: PlanGroup) => `- ${g.name}: ${g.what}${g.how ? ` ${g.how}` : ""}${g.url ? `\n  ${g.url}` : ""}`;
  out.push(`Welcome to ${o.placeName.replace(/^The /, "the ")}.`, "", o.picksOnly ? `Here is what you picked from your plan for ${plan.label}, as of today. The whole plan, kept fresh, is here:` : plan.found ? `Here is your plan for ${plan.label}, as of today. The calendars move, so the page stays fresher than this email:` : "Here is your plan, as of today. The calendars move, so the page stays fresher than this email:", o.planUrl);
  if (plan.join) out.push("", `FIRST: ${plan.join.title.toUpperCase()}`, plan.join.text.trim(), plan.join.url);
  const nt = (n: PlanNote) => `- ${n.title}${n.years ? ` (${n.years})` : ""}${n.far ? `, ${n.far}` : ""}: ${n.text}${n.url ? `\n  ${n.url}` : ""}`;
  if (plan.about.length || plan.special.length || plan.photos.length) out.push("", "WHAT'S SPECIAL ABOUT YOUR BLOCK", ...plan.about, ...plan.special.map(nt), ...plan.photos.map(nt), ...plan.sweeping);
  if (plan.history.length) out.push("", "HISTORY AROUND YOUR CORNER", ...plan.history.map(nt));
  if (plan.today.length) out.push("", "TODAY", ...plan.today.map(ev));
  if (plan.tomorrow.length) out.push("", "TOMORROW", ...plan.tomorrow.map(ev));
  if (plan.week.length) out.push("", "THIS WEEK", ...plan.week.map(ev));
  if (plan.host) out.push("", plan.host.title.toUpperCase(), plan.host.text, ...(plan.host.url ? [plan.host.url] : []));
  if (plan.hangouts.length) out.push("", "PLACES TO HANG OUT", ...plan.hangouts.map((h) => `- ${h.name}${h.far ? ` (${h.far})` : h.where ? ` (${h.where})` : ""}: ${h.what}${h.url ? `\n  ${h.url}` : ""}`));
  if (plan.picks.length) out.push("", "NEIGHBORS ALSO SPOKE WELL OF", ...plan.picks.map((h) => `- ${h.name}: ${h.what}${h.url ? `\n  ${h.url}` : ""}`));
  if (plan.first || plan.interests.some((i) => i.groups.length || i.events.length) || plan.doors.length) {
    out.push("", "GROUPS TO JOIN");
    if (plan.first) out.push(gr(plan.first));
    for (const i of plan.interests) if (i.groups.length || i.events.length) out.push("", `For ${i.label.toLowerCase()}:`, ...i.groups.map(gr), ...i.events.map(ev));
    if (plan.doors.length) out.push("", "Glad to meet someone new:", ...plan.doors.map(gr));
  }
  if (plan.chats.length) out.push("", "GROUP CHATS TO JOIN", ...plan.chats.map((g) => `- ${g.name}: ${g.what}\n  ${g.chat}`));
  if (plan.invitation) out.push("", plan.invitation.title.toUpperCase(), plan.invitation.text);
  out.push("", o.followUp ? "You said a neighbor could write to say hello, so one of the stewards will, from their own email." : "You didn't ask to hear from anyone, so nobody will write.",
    `${o.siteName} did not keep your address. If you didn't ask for this, someone typed your email by mistake; nothing more will come.`);
  return out.join("\n");
}
