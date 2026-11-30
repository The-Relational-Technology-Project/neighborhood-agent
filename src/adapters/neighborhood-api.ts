/**
 * A Neighborhood API feed (events, groups, assets, plans, notices, dreams, menus, news_items).
 *
 * Config, either:
 *   base_url: https://feed.example.org      → GET {base_url}/events, /groups, …
 *   endpoints: { events: https://…/get-public-events }   → only the endpoints listed
 * plus optional `query` appended to every request. {today}, {today+N} and {today-N} are filled
 * in (in the query and in endpoint URLs) as YYYY-MM-DD in the neighborhood's time zone.
 * Responses may be a bare array, { data: [...] }, or { <collection>: [...] } as the spec's
 * reference implementations return. Endpoint names are labels: a response that carries a known
 * collection key is filed under that collection, so two menu feeds can both land in `menus`.
 */
import type { NRecord, RecordKind } from "../data/types.js";
import { localDate } from "../data/index.js";
import { toLocalIso } from "./ics.js";
import { sourceRef, type Adapter, type AdapterContext } from "./types.js";

const COLLECTIONS: Array<[string, RecordKind]> = [
  ["events", "event"],
  ["groups", "group"],
  ["assets", "resource"],
  ["plans", "proposal"],
  ["notices", "note"],
  ["dreams", "proposal"],
  ["menus", "note"],
  ["news_items", "archive-note"],
];
const KNOWN = new Set(COLLECTIONS.map(([c]) => c));

export function fillDates(q: string, now = new Date()): string {
  return q.replace(/\{today(?:([+-])(\d+))?\}/g, (_m, sign, n) => {
    const d = new Date(now);
    if (n) d.setDate(d.getDate() + (sign === "-" ? -1 : 1) * Number(n));
    return localDate(d);
  });
}

function urls(ctx: AdapterContext): Array<[string, string]> {
  const c = ctx.source.config ?? {};
  const query = c.query ? fillDates(String(c.query)) : "";
  const withQuery = (u: string) => (query ? `${u}${u.includes("?") ? "&" : "?"}${query}` : u);
  const endpoints = c.endpoints as Record<string, string> | undefined;
  if (endpoints && Object.keys(endpoints).length) return Object.entries(endpoints).map(([name, u]) => [name, withQuery(fillDates(String(u)))]);
  const base = String(c.base_url ?? "").replace(/\/$/, "");
  if (!base) return [];
  return COLLECTIONS.map(([coll]) => [coll, withQuery(`${base}/${coll}`)]);
}

export const neighborhoodApiAdapter: Adapter = {
  id: "neighborhood-api",
  async fetch(ctx) {
    const list = urls(ctx);
    if (!list.length) throw new Error("neighborhood-api: set base_url or endpoints");
    const out: Record<string, unknown[]> = {};
    let lastErr: unknown;
    for (const [name, url] of list) {
      try {
        const res = await ctx.http(url);
        if (!res.ok) throw new Error(`${name} ${res.status}`);
        const body = (await res.json()) as unknown;
        const b = body as Record<string, unknown>;
        const keyed = !Array.isArray(body) && b ? Object.keys(b).find((k) => KNOWN.has(k) && Array.isArray(b[k])) : undefined;
        const coll = KNOWN.has(name) ? name : (keyed ?? name);
        const items = Array.isArray(body) ? body : ((b?.[coll] ?? b?.data ?? []) as unknown[]);
        out[coll] = [...(out[coll] ?? []), ...items];
      } catch (err) {
        lastErr = err; // a missing collection is fine as long as one works
      }
    }
    if (!Object.keys(out).length) throw new Error(`neighborhood-api: nothing readable (${(lastErr as Error)?.message ?? "no response"})`);
    return out;
  },
  normalize(raw, ctx): NRecord[] {
    const src = sourceRef(ctx);
    const data = (raw ?? {}) as Record<string, Record<string, unknown>[]>;
    const out: NRecord[] = [];
    for (const [coll, kind] of COLLECTIONS) {
      for (const item of data[coll] ?? []) {
        if (coll === "dreams" || coll === "plans") {
          out.push(wishRecord(item, coll, src, ctx.fetchedAt));
          continue;
        }
        if (coll === "menus" || coll === "news_items") {
          out.push(coll === "menus" ? menuRecord(item, src, ctx.fetchedAt) : newsRecord(item, src, ctx.fetchedAt));
          continue;
        }
        const loc = item.location as Record<string, unknown> | undefined;
        // Spec times carry an offset; show them on the neighborhood's wall clock.
        const startIso = item.start ? String(item.start) : undefined;
        const endIso = item.end ? String(item.end) : undefined;
        const start = startIso && !Number.isNaN(Date.parse(startIso)) ? toLocalIso(new Date(startIso)) : startIso;
        const end = endIso && !Number.isNaN(Date.parse(endIso)) ? toLocalIso(new Date(endIso)) : endIso;
        const category = Array.isArray(item.category) ? item.category.map(String) : item.category ? [String(item.category)] : [];
        out.push({
          id: `${src.id}:${coll}:${String(item.id ?? item.name)}`,
          kind,
          title: String(item.name ?? item.title ?? ""),
          text: [item.description ? String(item.description) : "", category.length ? `Type: ${category.join(", ")}.` : "", item.cost ? `Cost: ${String(item.cost)}.` : ""].filter(Boolean).join(" "),
          date: start ? start.slice(0, 10) : undefined,
          start,
          end,
          location: loc ? [loc.name, loc.address].filter(Boolean).join(", ") || undefined : undefined,
          url: item.url ? String(item.url) : src.url,
          source: src,
          fetched_at: ctx.fetchedAt,
          tags: category,
          extra: item,
        });
      }
    }
    return out;
  },
};

/**
 * A dream or a plan, in the spec's Dream shape (schema/dream.json in the neighborhood-api repo).
 * What it is waiting on is the whole point of it, so that goes in the text Knowy reads: a number
 * of neighbors by a date, or a plain "looking for". Also who shared it, and where.
 */
export function wishLine(item: Record<string, unknown>): string {
  const s = item.seeking as Record<string, unknown> | undefined;
  const who = ((item.dreamer ?? item.organizer) as Record<string, unknown> | undefined)?.name;
  const shared = item.shared as Record<string, unknown> | undefined;
  const ways = Array.isArray(item.ways_in) ? item.ways_in.map(String) : [];
  const made = ["in_motion", "happening", "sent", "live"].includes(str(item.status));
  const parts: string[] = [];
  if (s && Number(s.goal) > 0) {
    const by = s.by ? ` by ${str(s.by)}` : "";
    const backed = s.backed === undefined || s.backed === null ? "" : `; ${Number(s.backed)} in so far`;
    parts.push(made ? `Reached its number: ${Number(s.backed ?? s.goal)} of ${Number(s.goal)} ${str(s.unit)}.` : `Needs ${Number(s.goal)} ${str(s.unit)}${by}${backed}.`);
  } else if (s?.summary) {
    parts.push(`Looking for ${str(s.summary).replace(/[.\s]+$/, "")}.`);
  }
  if (ways.length) parts.push(`Ways in: ${ways.join(", ")}.`);
  if (who || shared?.at || shared?.date) {
    parts.push(`Shared${who ? ` by ${str(who)}` : ""}${shared?.at ? ` at ${str(shared.at)}` : ""}${shared?.date ? ` on ${str(shared.date)}` : ""}.`);
  }
  return parts.join(" ");
}

/** One dream or plan as a proposal record. `idBase` and `fallbackUrl` let the place's own repo file dreams too. */
export function wishRecord(item: Record<string, unknown>, coll: "dreams" | "plans", src: NRecord["source"], fetchedAt: string, idBase = `${src.id}:${coll}`, fallbackUrl = src.url): NRecord {
  const category = cats(item);
  const loc = item.location as Record<string, unknown> | undefined;
  const shared = item.shared as Record<string, unknown> | undefined;
  const status = str(item.status);
  return {
    id: `${idBase}:${str(item.id ?? item.name)}`,
    kind: "proposal",
    title: str(item.name ?? item.title),
    text: [str(item.description), wishLine(item), category.length ? `Type: ${category.join(", ")}.` : ""].filter(Boolean).join(" "),
    date: shared?.date ? str(shared.date).slice(0, 10) : undefined,
    location: loc ? [loc.name, loc.address].filter(Boolean).map(String).join(", ") || undefined : undefined,
    url: item.url ? str(item.url) : fallbackUrl,
    source: src,
    fetched_at: fetchedAt,
    tags: [...category, coll === "dreams" ? "dream" : "plan", ...(status ? [status] : [])],
    extra: item,
  };
}

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function cats(item: Record<string, unknown>): string[] {
  return Array.isArray(item.category) ? item.category.map(String) : item.category ? [String(item.category)] : [];
}

/** A dated menu: Arizmendi's pizza of the day, the SFUSD school lunch. */
function menuRecord(item: Record<string, unknown>, src: NRecord["source"], fetchedAt: string): NRecord {
  const category = cats(item);
  const name = str(item.name);
  const date = str(item.date).slice(0, 10);
  const isPizza = category.includes("pizza");
  const loc = item.location as Record<string, unknown> | undefined;
  const where = loc ? [loc.name, loc.address].filter(Boolean).map(String).join(", ") : "";
  const items = Array.isArray(item.items) ? item.items.map(String) : [];
  const what = items.length > 1 ? items.join("; ") : str(item.description) || items[0] || "";
  return {
    id: `${src.id}:menus:${str(item.id) || `${name}:${date}`}`,
    kind: "note",
    title: isPizza ? `${name} daily pizza, ${date}` : `${name}, ${date}`,
    text: [what + (item.price ? ` (${str(item.price)})` : ""), str(item.hours), where].filter(Boolean).join(". "),
    date: date || undefined,
    location: where || undefined,
    url: str(item.url) || src.url,
    source: src,
    fetched_at: fetchedAt,
    tags: [...category, "menu"],
    extra: item,
  };
}

/** A local news headline, with the outlet it came from. */
function newsRecord(item: Record<string, unknown>, src: NRecord["source"], fetchedAt: string): NRecord {
  const outlet = str((item.source as Record<string, unknown> | undefined)?.name);
  const published = str(item.published_at);
  const date = published && !Number.isNaN(Date.parse(published)) ? toLocalIso(new Date(published)).slice(0, 10) : published.slice(0, 10);
  return {
    id: `${src.id}:news_items:${str(item.id) || str(item.url)}`,
    kind: "archive-note",
    title: str(item.name ?? item.title),
    text: `${str(item.description)}${outlet ? ` (${outlet})` : ""}`.trim(),
    date: date || undefined,
    url: str(item.url) || src.url,
    source: src,
    fetched_at: fetchedAt,
    tags: [...cats(item), "news"],
    extra: item,
  };
}
