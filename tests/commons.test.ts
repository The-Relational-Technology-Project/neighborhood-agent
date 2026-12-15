/** A place that is not a neighborhood: the Civic Commons pack, with its own behavior and tools. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commonsAdapter, creditOf } from "../src/adapters/commons.js";
import { makeDraft } from "../src/agent/drafts.js";
import { BEHAVIOR, CORE, buildSystem, ownBehavior } from "../src/agent/prompt.js";
import { QuestionLog } from "../src/agent/questionlog.js";
import { draftKindsFor, runTool, toolDefinitions, toolsFor } from "../src/agent/tools.js";
import { SearchIndex } from "../src/data/index.js";
import { loadRepo } from "../src/data/repo.js";
import type { NRecord } from "../src/data/types.js";
import { loadFixture, tmpCache } from "./helpers.js";

const PACK = path.resolve(process.cwd(), "places/civic-commons");
// Made up for the test. Nothing here is a real item.
const RAW = {
  studios: [{ slug: "test-shelf", display_name: "Test Shelf" }, { slug: "house", display_name: "House Label" }],
  items: [
    { id: "1", slug: "seed-swap", kind: "story", title: "Seed swap on a folding table", summary: "Twenty neighbors traded seeds.", body: "## What happened\n\nThey traded seeds and starts.", attribution: { name: "Pat Example", neighborhood: "Elsewhere" }, source_studio_slug: "test-shelf", source_url: "https://example.org/seed-swap", tags: ["garden"], license: "RCL-1.0", status: "canonical" },
    { id: "2", slug: "seed-swap", kind: "recipe", title: "Run a seed swap", summary: null, body: "1. Pick a day.\n2. Bring envelopes.", attribution: { source_repo: "recipes" }, source_studio_slug: "house", source_url: null, tags: null, license: null, status: "community" },
    { id: "3", slug: "hidden", kind: "story", title: "Still waiting", summary: "x", body: "", attribution: {}, source_studio_slug: null, source_url: null, tags: [], license: null, status: "pending" },
    { id: "4", slug: "odd", kind: "zine", title: "An unknown kind", summary: "Lands as a reference.", body: "", attribution: null, source_studio_slug: null, source_url: "javascript:alert(1)", tags: [], license: "MIT", status: "canonical" },
  ],
};

async function pack() {
  const repo = await loadRepo(PACK);
  const source = repo.sources.find((s) => s.id === "commons")!;
  const records = commonsAdapter.normalize(RAW, { repo, source, fetchedAt: "2026-01-01T00:00:00.000Z", secret: () => undefined, http: fetch });
  return { repo, source, records, index: new SearchIndex(records, repo.corrections) };
}

describe("the commons pack", () => {
  it("loads with its own behavior and no parse errors", async () => {
    const { repo } = await pack();
    expect(repo.loadErrors).toEqual([]);
    expect(ownBehavior(repo)).toBe(true);
    expect(repo.profile?.contribute?.url).toMatch(/^https:\/\//);
    for (const f of ["place.md", "behavior.md", "about.md", "agent.yml", "STEWARDS.md", "README.md"]) {
      expect((await import("node:fs/promises")).readFile(path.join(PACK, f), "utf8")).resolves.not.toContain("—");
    }
  });

  it("builds its prompt from behavior.md and the fixed core, without the neighborhood behavior", async () => {
    const { repo } = await pack();
    const text = buildSystem(repo).map((b) => b.text).join("\n");
    expect(text).toContain("You are the agent for the Civic Commons");
    expect(text).toContain(CORE);
    expect(text).not.toContain("Welcoming a new neighbor");
    expect(text).not.toContain("More-than-human neighbors");
    expect(text).toContain("humans@relationaltechproject.org");
  });

  it("leaves a neighborhood exactly as it was", async () => {
    const { repo, index } = await loadFixture();
    expect(ownBehavior(repo)).toBe(false);
    expect(toolsFor(repo, index)).toBe(toolDefinitions);
    expect(buildSystem(repo)[0].text).toContain(BEHAVIOR);
  });

  it("offers only the tools the place has data for", async () => {
    const { repo, index } = await pack();
    const tools = toolsFor(repo, index);
    expect(tools.map((t) => t.name)).toEqual(["search_data", "read_record", "draft_pr", "ask_a_neighbor"]);
    expect(draftKindsFor(repo)).toEqual(["correction", "source", "contribution"]);
    const kinds = (tools[0].input_schema as { properties: { kinds: { items: { enum: string[] } } } }).properties.kinds.items.enum;
    expect(kinds).toEqual(["recipe", "reference", "story"]);
  });
});

describe("the commons adapter", () => {
  it("credits a name first, then the collection, then where it was drawn from", () => {
    expect(creditOf({ name: "Pat", neighborhood: "Elsewhere" })).toBe("Pat (Elsewhere)");
    expect(creditOf({ source_repo: "recipes" }, "Test Shelf")).toBe("Test Shelf");
    expect(creditOf({ source: "a-kb" })).toBe("a-kb");
    expect(creditOf(null)).toBe("");
  });

  it("turns rows into records with credit, license and a card link, and skips what is not public", async () => {
    const { records } = await pack();
    expect(records.map((r) => r.id)).toEqual(["commons:story:seed-swap", "commons:recipe:seed-swap", "commons:reference:odd"]);
    const story = records[0];
    expect(story.text).toMatch(/^Credit: Pat Example \(Elsewhere\)\. Collection: Test Shelf\. License: RCL-1\.0\. Card: https:\/\/relationalbuilder\.org\/gallery\?item=commons:seed-swap Original: https:\/\/example\.org\/seed-swap/);
    expect(story.url).toBe("https://relationalbuilder.org/gallery?item=commons:seed-swap");
    expect(records[1].text).toContain("License: not stated.");
    expect(records[2].text).not.toContain("javascript:");
  });

  it("reads a whole record by id", async () => {
    const { repo, index } = await pack();
    const ctx = { repo, index, log: new QuestionLog(await tmpCache()) };
    expect(await runTool("read_record", { id: "commons:recipe:seed-swap" }, ctx)).toContain("2. Bring envelopes.");
    expect(await runTool("read_record", { id: "nope" }, ctx)).toContain("No record has that id");
  });
});

describe("giving to the commons", () => {
  it("needs a type, a summary and a credit before it drafts", async () => {
    const { repo, index } = await pack();
    const made: unknown[] = [];
    const ctx = { repo, index, log: new QuestionLog(await tmpCache()), onDraft: (d: unknown) => made.push(d) };
    const fields = { type: "story", title: "Seed swap", summary: "We traded seeds." };
    expect(await runTool("draft_pr", { kind: "contribution", ask: "share it", fields: { ...fields, type: "essay" } }, ctx)).toContain("Pick a type");
    expect(await runTool("draft_pr", { kind: "contribution", ask: "share it", fields }, ctx)).toContain("credited");
    expect(await runTool("draft_pr", { kind: "event", ask: "x", fields: {} }, ctx)).toBe("Unknown kind.");
    expect(made).toHaveLength(0);
    expect(await runTool("draft_pr", { kind: "contribution", ask: "share it", fields: { ...fields, credit: "Sam" } }, ctx)).toContain("a commons steward");
    expect(made).toHaveLength(1);
  });

  it("carries the JSON the review queue takes, and nothing the person did not give", () => {
    const d = makeDraft({ kind: "contribution", ask: "share it", fields: { type: "community_note", title: "It rained", summary: "Have a tent.", credit: "Sam", related: "seed-swap", source_url: "not a link", tags: "garden, rain" } });
    expect(JSON.parse(d.content)).toEqual({ contribution_type: "community_note", title: "It rained", summary: "Have a tent.", builder_name: "Sam", related_item_slug: "seed-swap", tags: ["garden", "rain"] });
    expect(d.summary.map(([k]) => k)).toEqual(["Offering", "Kind", "In short", "Credited to", "Link", "Builds on"]);
  });

  it("stays out of a neighborhood's chat", async () => {
    const { repo, index, cacheDir } = await loadFixture();
    expect(await runTool("draft_pr", { kind: "contribution", ask: "x", fields: {} }, { repo, index, log: new QuestionLog(cacheDir) })).toBe("Unknown kind.");
  });
});

describe("the commons pages", () => {
  it("speak in the place's words and show only its menu", async () => {
    const { AppState } = await import("../src/state.js");
    const pages = await import("../src/web/pages.js");
    const cfg = { ...(await import("../src/config.js")).loadConfig(), dataRepo: PACK, cacheDir: await tmpCache(), anthropicConfigured: false, modelBaseUrl: undefined, embed: { url: "", model: "", dims: 0 } };
    const state = new AppState(cfg);
    await state.rebuild();
    const home = pages.homePage(state);
    expect(home).toContain("Commons Knowy");
    expect(home).toContain('href="/sources"');
    expect(home).not.toContain('href="/proposals"');
    expect(home).not.toContain('href="/welcome"');
    expect(home).toContain("Each item keeps its own license");
    const about = pages.aboutPage(state);
    expect(about).toContain("It credits.");
    expect(about).not.toContain("have standing");
    expect(pages.sourcesPage(state, [])).not.toContain("Who it speaks for");
  });
});
