import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadRepo } from "../src/data/repo.js";
import { loadSources } from "../src/data/loader.js";
import { addDuration, formatLabelNotes, parseLabels, resolveLabel } from "../src/labels/labels.js";
import { formatRecord } from "../src/agent/tools.js";
import { recordJson } from "../src/place/pack.js";
import { FIXTURE, tmpCache } from "./helpers.js";

const LABELS = `
default: open
by_folder:
  knowledge: neighbors-account
labels:
  - id: open
    name: Open
    see: everyone
  - id: neighbors-account
    name: A neighbor's account
    means: One neighbor's own words.
    see: everyone
    revisit: 1y
    then: ask
    decides: The neighbor who shared it, then the stewards.
    outside_use: Ask before training a model on it.
  - id: for-a-season
    name: For a season
    see: everyone
    revisit: 6m
    then: let-go
  - id: held
    name: Held by the stewards
    see: stewards
`;

describe("labels", () => {
  const set = parseLabels(LABELS, []);

  it("counts a revisit day from when the memory came in, and clamps month ends", () => {
    expect(addDuration("2026-01-31", "1m")).toBe("2026-02-28");
    expect(addDuration("2024-02-29", "1y")).toBe("2025-02-28");
    expect(addDuration("2026-12-18", "2w")).toBe("2027-01-01");
    const r = resolveLabel(set, "knowledge", { shared: "2026-06-01" }, "2026-12-18");
    expect(r).toMatchObject({ use: true, label: { id: "neighbors-account", revisit_on: "2027-06-01", then: "ask" } });
    expect(r.label?.due).toBeUndefined();
  });

  it("keeps a memory in use when it is due and the label says ask, and tells the stewards", () => {
    const r = resolveLabel(set, "knowledge", { shared: "2025-06-01" }, "2026-12-18");
    expect(r).toMatchObject({ use: true, label: { due: true }, note: { state: "due", on: "2026-06-01" } });
  });

  it("stops using a memory on its day when the label says let go", () => {
    expect(resolveLabel(set, "events", { label: "for-a-season", date: "2026-06-17" }, "2026-12-16").use).toBe(true);
    expect(resolveLabel(set, "events", { label: "for-a-season", date: "2026-06-17" }, "2026-12-17")).toMatchObject({ use: false, note: { state: "let-go", on: "2026-12-17" } });
    // An item's own day wins over the label's
    expect(resolveLabel(set, "events", { label: "for-a-season", date: "2020-01-01", revisit: "2030-01-01" }, "2026-12-18").use).toBe(true);
  });

  it("keeps back what not everyone may see, and anything under a label nobody wrote", () => {
    expect(resolveLabel(set, "places", { label: "held" }, "2026-12-18")).toMatchObject({ use: false, note: { state: "kept-back" } });
    expect(resolveLabel(set, "places", { label: "made-up" }, "2026-12-18")).toMatchObject({ use: false, note: { state: "unknown-label" } });
    // A typo in `see` never opens a memory
    expect(parseLabels("labels:\n  - id: x\n    see: evryone\n", []).defs[0].see).toBe("stewards");
  });

  it("changes nothing for a place with no labels.yml", async () => {
    expect(resolveLabel(parseLabels("", []), "knowledge", { label: "anything" }, "2026-12-18")).toEqual({ use: true });
    const repo = await loadRepo(FIXTURE);
    expect(repo.labels.defs).toEqual([]);
    expect(repo.labelNotes).toEqual([]);
  });

  it("reports a label file it can't read, and a default that names no label", () => {
    const errors: string[] = [];
    parseLabels("default: nope\nlabels:\n  - id: a\n    revisit: soon\n", errors);
    expect(errors.join(" ")).toMatch(/revisit "soon"/);
    expect(errors.join(" ")).toMatch(/default names "nope"/);
  });

  it("acts on a whole repo: let-go and kept-back memories leave every list, labels ride on records", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "labels-"));
    await fs.cp(FIXTURE, dir, { recursive: true });
    await fs.writeFile(path.join(dir, "labels.yml"), LABELS);
    await fs.mkdir(path.join(dir, "knowledge"), { recursive: true });
    await fs.writeFile(path.join(dir, "knowledge", "2020-01-05-the-flood.md"), "---\ntitle: The flood\nshared_by: a neighbor\n---\nThe river came up to the mill door.\n");
    await fs.writeFile(path.join(dir, "knowledge", "2020-02-01-old-phone-tree.md"), "---\ntitle: Old phone tree\nlabel: for-a-season\n---\nCall the diner.\n");
    await fs.writeFile(path.join(dir, "knowledge", "2020-03-01-keys.md"), "---\ntitle: Who has the hall keys\nlabel: held\n---\nAsk at the desk.\n");
    const repo = await loadRepo(dir);
    expect(repo.loadErrors).toEqual([]);
    const kept = repo.knowledge.map((k) => k.file);
    expect(kept).toContain("2020-01-05-the-flood.md");
    expect(kept).not.toContain("2020-02-01-old-phone-tree.md");
    expect(kept).not.toContain("2020-03-01-keys.md");
    expect(repo.labelNotes.map((n) => `${n.state} ${n.where}`)).toEqual(expect.arrayContaining([
      "due knowledge/2020-01-05-the-flood.md", "let-go knowledge/2020-02-01-old-phone-tree.md", "kept-back knowledge/2020-03-01-keys.md",
    ]));
    expect(formatLabelNotes(repo.labelNotes)).toMatch(/Let go[\s\S]*Old phone tree/);

    const { index } = await loadSources(repo, await tmpCache());
    const flood = index.get("repo:knowledge:2020-01-05-the-flood")!;
    expect(flood.label).toMatchObject({ id: "neighbors-account", due: true, revisit_on: "2021-01-05" });
    expect(formatRecord(flood)).toMatch(/label: A neighbor's account[\s\S]*was due a second look on 2021-01-05[\s\S]*Ask before training/);
    expect(recordJson(flood).label?.outside_use).toMatch(/training/);
    expect(index.get("repo:knowledge:2020-02-01-old-phone-tree")).toBeUndefined();
    expect(index.get("repo:knowledge:2020-03-01-keys")).toBeUndefined();
    expect((await index.find("hall keys")).some((r) => /keys/i.test(r.title))).toBe(false);
    // Unlabelled things take the default
    expect(index.all().find((r) => r.kind === "place")?.label?.id).toBe("open");
  });
});
