/**
 * Loads the neighborhood data repo: a local directory or a git URL cloned into the cache.
 * The repo is the agent's entire memory. Everything here is plain files a steward can edit by hand.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import YAML from "yaml";
import { parseFrontmatter } from "./frontmatter.js";
import { localDate } from "./index.js";
import { parseLabels, resolveLabel } from "../labels/labels.js";
import type { Block, BlockNote, Constituent, Correction, DataRepo, FrontmatterDoc, Person, Place, Profile, RecsFile, Door, Resource, SourceDef, WelcomeConfig } from "./types.js";

const exec = promisify(execFile);

export function isGitUrl(s: string): boolean {
  return /^(https?:\/\/|git@|ssh:\/\/)/.test(s);
}

async function readText(file: string): Promise<string> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return "";
  }
}

async function listMd(dir: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => n.endsWith(".md") && !n.startsWith("_") && n.toLowerCase() !== "readme.md").sort();
  } catch {
    return [];
  }
}

/** dreams/*.json: each file is a Neighborhood API dreams list, `{ meta, dreams: [...] }` or a bare array. */
async function readDreams(dir: string, loadErrors: string[]): Promise<DataRepo["dreams"]> {
  const out: DataRepo["dreams"] = [];
  let names: string[] = [];
  try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).sort(); } catch { return out; }
  for (const file of names) {
    try {
      const doc = JSON.parse(await readText(path.join(dir, file))) as unknown;
      const body = (Array.isArray(doc) ? { dreams: doc } : doc) as { meta?: Record<string, unknown>; dreams?: unknown };
      const items = (Array.isArray(body?.dreams) ? body.dreams : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && Boolean((x as Record<string, unknown>).name));
      out.push({ file, meta: body?.meta ?? {}, items });
    } catch (err) {
      console.warn(`[repo] could not parse dreams/${file}:`, (err as Error).message);
      loadErrors.push(`dreams/${file}: ${(err as Error).message.split("\n")[0]}`);
    }
  }
  return out;
}

async function readDocs(dir: string): Promise<FrontmatterDoc[]> {
  const out: FrontmatterDoc[] = [];
  for (const name of await listMd(dir)) {
    const text = await readText(path.join(dir, name));
    const { data, body } = parseFrontmatter(text);
    out.push({ file: name, data, body: body.trim() });
  }
  return out;
}

function yamlList<T>(text: string, key: string, file: string, errors: string[]): T[] {
  if (!text.trim()) return [];
  try {
    const doc = YAML.parse(text);
    const list = doc?.[key];
    return Array.isArray(list) ? (list as T[]) : [];
  } catch (err) {
    const msg = `${file}: ${(err as Error).message.split("\n")[0]}`;
    console.warn(`[repo] could not parse ${msg}`);
    errors.push(msg);
    return [];
  }
}

/** `key: value` lines in place.md become settings (e.g. `daily_note: off`). */
function parseSettings(placeMd: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const line of placeMd.split("\n")) {
    const m = line.match(/^([a-z_]+):\s*(.+?)\s*$/);
    if (m) settings[m[1]] = m[2];
  }
  return settings;
}

/**
 * Ensure the repo is on disk. Returns its root path.
 * A git URL is cloned with git when it is available; otherwise (serverless hosts like Vercel) a
 * public GitHub repo is fetched file by file through the GitHub API into the cache.
 */
export async function ensureRepo(dataRepo: string, cacheDir: string, branch = "main"): Promise<string> {
  if (!isGitUrl(dataRepo)) return path.resolve(dataRepo);
  const root = path.join(cacheDir, "data-repo");
  const gh = dataRepo.match(/github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?\/?$/);
  const useApi = process.env.DATA_REPO_FETCH === "api" || (gh && !(await hasGit()));
  if (useApi && gh) {
    await fetchRepoViaGithubApi(`${gh[1]}/${gh[2]}`, branch, root);
    return root;
  }
  try {
    await fs.access(path.join(root, ".git"));
    await exec("git", ["-C", root, "fetch", "--depth", "1", "origin", branch], { timeout: 60_000 });
    await exec("git", ["-C", root, "reset", "--hard", `origin/${branch}`], { timeout: 30_000 });
  } catch {
    await fs.rm(root, { recursive: true, force: true });
    await fs.mkdir(cacheDir, { recursive: true });
    await exec("git", ["clone", "--depth", "1", "--branch", branch, dataRepo, root], { timeout: 120_000 });
  }
  return root;
}

async function hasGit(): Promise<boolean> {
  try { await exec("git", ["--version"], { timeout: 5_000 }); return true; } catch { return false; }
}

const GH_HEADERS: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "neighborhood-agent" };

/** GitHub API GET: with GITHUB_TOKEN when set (higher rate limit), falling back to anonymous if that token is rejected. */
async function ghGet(url: string): Promise<Response> {
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    const res = await fetch(url, { headers: { ...GH_HEADERS, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    if (res.status !== 401 && res.status !== 403) return res;
  }
  return fetch(url, { headers: GH_HEADERS, signal: AbortSignal.timeout(20_000) });
}

/**
 * Fetch a public repo at a branch through the GitHub API. One call to learn the branch's commit;
 * when it moved, one more for the tree, then raw files pinned to that commit (raw.githubusercontent
 * caches by branch name for minutes, so a branch URL can serve stale files right after a merge).
 * Anonymous API calls are limited to 60 an hour per IP; set GITHUB_TOKEN on shared hosts.
 */
export async function fetchRepoViaGithubApi(ownerRepo: string, branch: string, root: string): Promise<string> {
  const commitRes = await ghGet(`https://api.github.com/repos/${ownerRepo}/commits/${encodeURIComponent(branch)}`);
  if (!commitRes.ok) throw new Error(`GitHub ${ownerRepo}@${branch}: ${commitRes.status}${commitRes.status === 403 ? " (rate limited; set GITHUB_TOKEN)" : ""}`);
  const commit = (await commitRes.json()) as { sha: string; commit: { tree: { sha: string } } };
  const sha = commit.sha;
  const shaFile = path.join(root, ".sha");
  try { if ((await fs.readFile(shaFile, "utf8")).trim() === sha) return sha; } catch { /* first fetch */ }
  const treeRes = await ghGet(`https://api.github.com/repos/${ownerRepo}/git/trees/${commit.commit.tree.sha}?recursive=1`);
  if (!treeRes.ok) throw new Error(`GitHub tree ${ownerRepo}@${sha.slice(0, 7)}: ${treeRes.status}`);
  const body = (await treeRes.json()) as { tree: Array<{ path: string; type: string; size?: number }> };
  const files = body.tree.filter((t) => t.type === "blob" && (t.size ?? 0) < 2_000_000 && !t.path.startsWith(".git"));
  const fresh = `${root}.next`;
  await fs.rm(fresh, { recursive: true, force: true });
  await fs.mkdir(fresh, { recursive: true });
  const queue = [...files];
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const res = await fetch(`https://raw.githubusercontent.com/${ownerRepo}/${sha}/${f.path.split("/").map(encodeURIComponent).join("/")}`, { headers: { "User-Agent": "neighborhood-agent" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`raw ${f.path}: ${res.status}`);
      const dest = path.join(fresh, f.path);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await fs.writeFile(path.join(fresh, ".sha"), sha);
  await fs.rm(root, { recursive: true, force: true });
  await fs.rename(fresh, root);
  return sha;
}

export async function repoSha(root: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec("git", ["-C", root, "rev-parse", "HEAD"], { timeout: 10_000 });
    return stdout.trim();
  } catch {
    try { return (await fs.readFile(path.join(root, ".sha"), "utf8")).trim(); } catch { return undefined; }
  }
}

/** welcome.yml: one mapping of settings for the landing page. A bad file is reported and ignored. */
function parseWelcome(text: string, errors: string[]): WelcomeConfig {
  if (!text.trim()) return {};
  try {
    const doc = YAML.parse(text) as WelcomeConfig | null;
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {};
    const interests = (Array.isArray(doc.interests) ? doc.interests : []).filter((i) => i && i.id && i.label).map((i) => ({
      id: String(i.id).toLowerCase().replace(/[^a-z0-9-]+/g, "-"), label: String(i.label), size: Math.min(3, Math.max(1, Number(i.size) || 2)),
      search: Array.isArray(i.search) ? i.search.map(String) : [], groups: Array.isArray(i.groups) ? i.groups.map(String) : [],
    }));
    return { ...doc, interests, hangout_tags: Array.isArray(doc.hangout_tags) ? doc.hangout_tags.map((t) => String(t).toLowerCase()) : undefined, hangout_recs: Array.isArray(doc.hangout_recs) ? doc.hangout_recs.map(String) : undefined };
  } catch (err) {
    errors.push(`welcome.yml: ${(err as Error).message.split("\n")[0]}`);
    return {};
  }
}

/** agent.yml: one mapping. Absent means a neighborhood. A bad file is reported, never half-used. */
function parseProfile(text: string, errors: string[]): Profile | undefined {
  if (!text.trim()) return undefined;
  try {
    const doc = YAML.parse(text) as Profile | null;
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {};
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
    return { ...doc, nav: list(doc.nav), topics: list(doc.topics), drafts: list(doc.drafts), home: doc.home ? { ...doc.home, suggestions: list(doc.home.suggestions) } : undefined, contribute: doc.contribute ? { ...doc.contribute, types: list(doc.contribute.types) } : undefined };
  } catch (err) {
    errors.push(`agent.yml: ${(err as Error).message.split("\n")[0]}`);
    return undefined;
  }
}

export async function loadRepo(root: string): Promise<DataRepo> {
  const loadErrors: string[] = [];
  const placeMd = await readText(path.join(root, "place.md"));
  const sources = yamlList<SourceDef>(await readText(path.join(root, "sources.yml")), "sources", "sources.yml", loadErrors);
  const peopleText = await readText(path.join(root, "people.yml"));

  const constituents: Constituent[] = [];
  for (const name of await listMd(path.join(root, "constituents"))) {
    const text = await readText(path.join(root, "constituents", name));
    const { data, body } = parseFrontmatter(text);
    constituents.push({
      slug: name.replace(/\.md$/, ""),
      name: String(data.name ?? name.replace(/\.md$/, "")),
      kind: String(data.kind ?? ""),
      feeds: Array.isArray(data.feeds) ? data.feeds.map(String) : [],
      advocates: Array.isArray(data.advocates) ? data.advocates.map(String) : [],
      body: body.trim(),
      frontmatter: data,
    });
  }

  const corrections: Correction[] = (await readDocs(path.join(root, "corrections"))).map((d) => ({
    target: String(d.data.target ?? ""),
    field: String(d.data.field ?? "other"),
    was: d.data.was === undefined ? undefined : String(d.data.was),
    now: String(d.data.now ?? ""),
    how_known: d.data.how_known === undefined ? undefined : String(d.data.how_known),
    by: d.data.by === undefined ? undefined : String(d.data.by),
    date: String(d.data.date ?? ""),
    note: d.body || undefined,
    file: d.file,
  }));

  const recs: RecsFile[] = [];
  try {
    for (const name of (await fs.readdir(path.join(root, "recs"))).filter((n) => /\.ya?ml$/.test(n)).sort()) {
      try {
        const doc = YAML.parse(await readText(path.join(root, "recs", name))) as Partial<RecsFile> | null;
        recs.push({ file: `recs/${name}`, meta: doc?.meta ?? {}, recs: Array.isArray(doc?.recs) ? doc!.recs! : [] });
      } catch (err) {
        console.warn(`[repo] could not parse recs/${name}:`, (err as Error).message);
        loadErrors.push(`recs/${name}: ${(err as Error).message.split("\n")[0]}`);
      }
    }
  } catch { /* no recs folder */ }

  // blocks/: one file with the list of blocks (a `blocks:` list), any number with pinned notes (`notes:`).
  const blocks: Block[] = [];
  const blockNotes: BlockNote[] = [];
  let blocksSources: string | undefined;
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v));
  try {
    for (const name of (await fs.readdir(path.join(root, "blocks"))).filter((n) => /\.ya?ml$/.test(n)).sort()) {
      try {
        const doc = YAML.parse(await readText(path.join(root, "blocks", name))) as { meta?: { sources?: string }; blocks?: unknown[]; notes?: unknown[] } | null;
        for (const raw of Array.isArray(doc?.blocks) ? doc!.blocks! : []) {
          const b = raw as Partial<Block>;
          if (!b?.id || !b.name || !Number.isFinite(num(b.lat)) || !Number.isFinite(num(b.lng))) continue;
          blocks.push({ ...b, id: String(b.id), name: String(b.name), streets: Array.isArray(b.streets) ? b.streets.map(String) : [], lat: num(b.lat), lng: num(b.lng) } as Block);
        }
        if (Array.isArray(doc?.blocks) && doc?.meta?.sources) blocksSources = String(doc.meta.sources);
        const seen = new Set(blockNotes.map((n) => n.id));
        for (const raw of Array.isArray(doc?.notes) ? doc!.notes! : []) {
          const n = raw as Partial<BlockNote>;
          if (!n?.title || !n.text || !Number.isFinite(num(n.lat)) || !Number.isFinite(num(n.lng))) continue;
          let id = String(n.id ?? n.title).toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "") || "note";
          while (seen.has(id)) id += "-2";
          seen.add(id);
          blockNotes.push({ ...n, id, title: String(n.title), text: String(n.text).trim(), lat: num(n.lat), lng: num(n.lng), file: `blocks/${name}` } as BlockNote);
        }
      } catch (err) {
        console.warn(`[repo] could not parse blocks/${name}:`, (err as Error).message);
        loadErrors.push(`blocks/${name}: ${(err as Error).message.split("\n")[0]}`);
      }
    }
  } catch { /* no blocks folder */ }

  const repo: DataRepo = {
    root,
    sha: await repoSha(root),
    placeMd,
    profile: parseProfile(await readText(path.join(root, "agent.yml")), loadErrors),
    behaviorMd: await readText(path.join(root, "behavior.md")),
    aboutMd: await readText(path.join(root, "about.md")),
    themeCss: await readText(path.join(root, "brand", "theme.css")),
    stewardsMd: await readText(path.join(root, "STEWARDS.md")),
    welcomeMd: await readText(path.join(root, "welcome.md")),
    welcome: parseWelcome(await readText(path.join(root, "welcome.yml")), loadErrors),
    readmeMd: await readText(path.join(root, "README.md")),
    sources,
    constituents,
    people: yamlList<Person>(peopleText, "people", "people.yml", loadErrors),
    orgs: yamlList<Person>(peopleText, "orgs", "people.yml", loadErrors),
    places: yamlList<Place>(await readText(path.join(root, "places.yml")), "places", "places.yml", loadErrors),
    resources: yamlList<Resource>(await readText(path.join(root, "resources.yml")), "resources", "resources.yml", loadErrors),
    doors: yamlList<Door>(await readText(path.join(root, "doors.yml")), "doors", "doors.yml", loadErrors).filter((d) => d && d.group && (d.ok_to_point === true || String(d.ok_to_point).toLowerCase() === "yes")).map((d) => ({ ...d, moments: Array.isArray(d.moments) ? d.moments.map(String) : d.moments ? [String(d.moments)] : [] })),
    loadErrors,
    events: await readDocs(path.join(root, "events")),
    proposals: await readDocs(path.join(root, "proposals")),
    dreams: await readDreams(path.join(root, "dreams"), loadErrors),
    corrections,
    archive: await readDocs(path.join(root, "archive")),
    suggestions: await readDocs(path.join(root, "suggestions")),
    knowers: await readDocs(path.join(root, "knowers")),
    knowledge: await readDocs(path.join(root, "knowledge")),
    recs,
    blocks,
    blockNotes,
    blocksSources,
    questionLogMd: await readText(path.join(root, "log", "questions.md")),
    settings: parseSettings(placeMd),
    labels: parseLabels(await readText(path.join(root, "labels.yml")), loadErrors),
    labelOf: new Map(),
    labelNotes: [],
  };
  applyLabels(repo);
  return repo;
}

/**
 * Read each memory's label and act on it before anything else sees the repo: a memory that is kept
 * back, let go, or under a label nobody defined leaves the lists here, so the chat, the index, the
 * pages and the pack all go without it. What the stewards need to look at is kept in labelNotes.
 */
export function applyLabels(repo: DataRepo, today = localDate()): void {
  const set = repo.labels;
  repo.labelOf = new Map();
  repo.labelNotes = [];
  if (!set.defs.length) return;
  const keep = <T extends object>(folder: string, list: T[], read: (t: T) => { data: Record<string, unknown>; title: string; where: string; file?: string }): T[] =>
    list.filter((item) => {
      const { data, title, where, file } = read(item);
      const r = resolveLabel(set, folder, data, today, file);
      if (r.note) repo.labelNotes.push({ ...r.note, where, title });
      if (r.label) repo.labelOf.set(item, r.label);
      return r.use;
    });
  const doc = (folder: string) => (d: FrontmatterDoc) => ({ data: d.data, title: String(d.data.title ?? d.data.described_as ?? d.file), where: `${folder}/${d.file}`, file: d.file });
  const entry = (file: string) => (e: object) => ({ data: e as Record<string, unknown>, title: String((e as { name?: string; title?: string }).name ?? (e as { title?: string }).title ?? ""), where: file });
  repo.events = keep("events", repo.events, doc("events"));
  repo.proposals = keep("proposals", repo.proposals, doc("proposals"));
  repo.archive = keep("archive", repo.archive, doc("archive"));
  repo.knowers = keep("knowers", repo.knowers, doc("knowers"));
  repo.knowledge = keep("knowledge", repo.knowledge, doc("knowledge"));
  repo.people = keep("people", repo.people, entry("people.yml"));
  repo.orgs = keep("people", repo.orgs, entry("people.yml"));
  repo.places = keep("places", repo.places, entry("places.yml"));
  repo.resources = keep("resources", repo.resources, entry("resources.yml"));
  repo.blockNotes = keep("blocks", repo.blockNotes, (n) => ({ data: n as unknown as Record<string, unknown>, title: n.title, where: n.file }));
}
