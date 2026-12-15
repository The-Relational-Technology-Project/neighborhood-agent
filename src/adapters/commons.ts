/**
 * Reads a shared library kept in a Supabase table in the commons shape (commons_items): how-tos,
 * stories, tools, references, each with a credit, a license and the collection it came from.
 * Only rows the project's row-level security shows to anyone, with its publishable key.
 *
 * config:
 *   project_url  https://<ref>.supabase.co
 *   key_env      the environment variable holding the publishable (anon) key
 *   table        default commons_items
 *   item_url     a page for one item, with {slug} in it
 *   collections  names for collections, by slug, where the stored name is not one to credit
 */
import { LIBRARY_KINDS, type NRecord, type RecordKind } from "../data/types.js";
import { sourceRef, type Adapter, type AdapterContext } from "./types.js";

interface Row {
  id?: string; slug?: string; kind?: string; title?: string; summary?: string | null; body?: string | null;
  attribution?: Record<string, unknown> | null; source_studio_slug?: string | null; source_url?: string | null;
  tags?: string[] | null; license?: string | null; status?: string; parent_slug?: string | null; updated_at?: string;
}
interface Raw { items: Row[]; studios?: Array<{ slug: string; display_name?: string | null; home_url?: string | null }> }

const COLUMNS = "id,slug,kind,title,summary,body,attribution,source_studio_slug,source_url,tags,license,status,parent_slug,updated_at";
const PAGE = 500;

function cfg(ctx: AdapterContext) {
  const c = ctx.source.config ?? {};
  return {
    projectUrl: String(c.project_url ?? "").replace(/\/$/, ""),
    key: ctx.secret(c.key_env ? String(c.key_env) : undefined),
    table: String(c.table ?? "commons_items").replace(/[^a-z0-9_]/gi, ""),
    itemUrl: c.item_url ? String(c.item_url) : undefined,
    collections: (c.collections && typeof c.collections === "object" ? c.collections : {}) as Record<string, unknown>,
  };
}

const s = (v: unknown): string => (v == null ? "" : String(v).trim());

/** Who to credit, from the attribution the library keeps. A name first; else where it was drawn from. */
export function creditOf(a: Record<string, unknown> | null | undefined, studio?: string): string {
  const name = s(a?.name);
  if (name) return s(a?.neighborhood) ? `${name} (${s(a?.neighborhood)})` : name;
  return studio || s(a?.source) || s(a?.source_repo) || "";
}

export const commonsAdapter: Adapter = {
  id: "commons",
  async fetch(ctx) {
    const { projectUrl, key, table } = cfg(ctx);
    if (!projectUrl) throw new Error("commons: project_url missing");
    if (!key) throw new Error(`commons: no key in env ${String(ctx.source.config?.key_env ?? "")}`);
    const headers = { apikey: key, Authorization: `Bearer ${key}` };
    const items: Row[] = [];
    for (let offset = 0; offset < 20_000; offset += PAGE) {
      const res = await ctx.http(`${projectUrl}/rest/v1/${table}?select=${COLUMNS}&status=in.(canonical,community)&order=slug&limit=${PAGE}&offset=${offset}`, { headers });
      if (!res.ok) throw new Error(`commons: ${table} ${res.status}`);
      const page = (await res.json()) as Row[];
      items.push(...page);
      if (page.length < PAGE) break;
    }
    // The collections' names, so an answer can say where an item came from. Best effort.
    let studios: Raw["studios"];
    try {
      const res = await ctx.http(`${projectUrl}/rest/v1/commons_studios?select=slug,display_name,home_url`, { headers });
      if (res.ok) studios = (await res.json()) as Raw["studios"];
    } catch { /* the items are enough */ }
    return { items, studios } satisfies Raw;
  },
  normalize(raw, ctx): NRecord[] {
    const { itemUrl, collections } = cfg(ctx);
    const data = (raw ?? {}) as Raw;
    const src = sourceRef(ctx);
    const studioName = new Map((data.studios ?? []).map((x) => [x.slug, s(x.display_name)]));
    const out: NRecord[] = [];
    for (const row of data.items ?? []) {
      const title = s(row.title);
      const slug = s(row.slug);
      if (!title || !slug || (row.status && !["canonical", "community"].includes(row.status))) continue;
      const kind: RecordKind = LIBRARY_KINDS.includes(row.kind as RecordKind) ? (row.kind as RecordKind) : "reference";
      const studio = s(collections[s(row.source_studio_slug)]) || studioName.get(s(row.source_studio_slug)) || "";
      const credit = creditOf(row.attribution, studio);
      const page = itemUrl?.replace("{slug}", encodeURIComponent(slug));
      const own = /^https?:\/\//i.test(s(row.source_url)) ? s(row.source_url) : "";
      const summary = s(row.summary);
      const body = s(row.body);
      const head = [
        credit ? `Credit: ${credit}.` : "",
        studio && studio !== credit ? `Collection: ${studio}.` : "",
        `License: ${s(row.license) || "not stated"}.`,
        page ? `Card: ${page}` : "",
        own && page ? `Original: ${own}` : "",
      ].filter(Boolean).join(" ");
      out.push({
        id: `${src.id}:${kind}:${slug}`,
        kind,
        title,
        text: [head, summary && !body.includes(summary.slice(0, 80)) ? summary : "", body].filter(Boolean).join("\n\n"),
        url: page ?? (own || src.url),
        tags: [...new Set([...(row.tags ?? []).map(String), s(row.source_studio_slug)].filter(Boolean))],
        source: src,
        fetched_at: ctx.fetchedAt,
        extra: { slug, credit, studio: s(row.source_studio_slug), license: s(row.license) || null, original: own || null, parent: s(row.parent_slug) || null, updated_at: row.updated_at },
      });
    }
    return out;
  },
};
