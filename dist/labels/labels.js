/**
 * Labels: what travels with each memory a place keeps. Inspired by Local Contexts
 * (localcontexts.org), where a community writes its own labels saying how its knowledge may be
 * seen and used. These are not the TK or BC Labels, which belong to Indigenous communities; a
 * place here writes its own, in its own words, in labels.yml in the data repo.
 *
 * A label answers four things about a memory:
 *   see          who may see it. "everyone", or "stewards" (kept back: the agent, the index and the
 *                pack never carry it).
 *   revisit      when to look at it again: "1y", "6m", "90d", or "never". Counted from the day the
 *                memory was labelled, shared or added. An item can set its own date (`revisit:`).
 *   then         what happens on that day. "ask": it stays in use and the stewards are told it is
 *                due. "let-go": the agent stops using it that day, and the stewards are told to
 *                take the file out.
 *   decides      who decides, in the place's words.
 *   outside_use  what someone outside the place may do with it, in the place's words.
 *
 * A place with no labels.yml loses nothing: no record carries a label and nothing is held back.
 */
import YAML from "yaml";
export const NO_LABELS = { defs: [], by_folder: {} };
const idOf = (v) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
const dur = (v) => { const s = String(v ?? "").trim().toLowerCase(); return /^\d+\s*[dwmy]$/.test(s) ? s.replace(/\s+/g, "") : undefined; };
/** labels.yml. A bad file is reported and no label is used, so nothing is half-applied. */
export function parseLabels(text, errors) {
    if (!text.trim())
        return NO_LABELS;
    try {
        const doc = YAML.parse(text);
        if (!doc || typeof doc !== "object" || !Array.isArray(doc.labels))
            return NO_LABELS;
        const defs = [];
        for (const raw of doc.labels) {
            const l = raw;
            const id = idOf(l?.id);
            if (!id)
                continue;
            const revisit = dur(l.revisit);
            if (l.revisit !== undefined && !revisit && String(l.revisit).toLowerCase() !== "never")
                errors.push(`labels.yml: label "${id}" has revisit "${String(l.revisit)}"; write it like 1y, 6m, 90d or never`);
            defs.push({
                id,
                name: String(l.name ?? id),
                means: l.means ? String(l.means).trim() : undefined,
                // Anything but a plain "everyone" is kept back: a typo must never open a memory.
                see: l.see === undefined || String(l.see).toLowerCase() === "everyone" ? "everyone" : "stewards",
                revisit,
                then: String(l.then ?? "ask").toLowerCase().replace(/[^a-z]/g, "") === "letgo" ? "let-go" : "ask",
                decides: l.decides ? String(l.decides).trim() : undefined,
                outside_use: l.outside_use ? String(l.outside_use).trim() : undefined,
            });
        }
        const by_folder = {};
        for (const [k, v] of Object.entries(doc.by_folder ?? {}))
            by_folder[k.replace(/\/$/, "")] = idOf(v);
        const set = { defs, default: doc.default ? idOf(doc.default) : undefined, by_folder };
        for (const [where, id] of [["default", set.default], ...Object.entries(by_folder).map(([k, v]) => [`by_folder.${k}`, v])]) {
            if (id && !defs.some((d) => d.id === id))
                errors.push(`labels.yml: ${where} names "${id}", which is not one of the labels`);
        }
        return set;
    }
    catch (err) {
        errors.push(`labels.yml: ${err.message.split("\n")[0]}`);
        return NO_LABELS;
    }
}
const day = (v) => {
    if (v instanceof Date && !Number.isNaN(v.getTime()))
        return v.toISOString().slice(0, 10);
    const m = String(v ?? "").match(/^\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : undefined;
};
/** A day plus "1y", "6m", "2w" or "90d". Month ends clamp (Jan 31 + 1m is the end of February). */
export function addDuration(from, d) {
    const n = Number.parseInt(d, 10);
    const unit = d.slice(-1);
    const [y, m, dd] = from.split("-").map(Number);
    if (unit === "d" || unit === "w")
        return new Date(Date.UTC(y, m - 1, dd + n * (unit === "w" ? 7 : 1))).toISOString().slice(0, 10);
    const months = unit === "y" ? n * 12 : n;
    const first = new Date(Date.UTC(y, m - 1 + months, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(dd, last))).toISOString().slice(0, 10);
}
/** The fields that say when a memory came in, in the order they are trusted. */
const SINCE = ["labelled", "shared", "added", "opened", "since", "listed", "date"];
/**
 * The label on one memory. `data` is its frontmatter or its entry in a list; `file` is its file
 * name, used for a leading date when no field gives one.
 */
export function resolveLabel(set, folder, data, today, file = "") {
    if (!set.defs.length)
        return { use: true };
    const named = data?.label === undefined || data.label === null ? undefined : idOf(data.label);
    const id = named ?? set.by_folder[folder] ?? set.default;
    if (!id)
        return { use: true };
    const def = set.defs.find((d) => d.id === id);
    // A memory someone labelled on purpose, under a label nobody wrote down: hold it until a steward looks.
    if (!def)
        return named ? { use: false, note: { label: id, state: "unknown-label" } } : { use: true };
    if (def.see !== "everyone")
        return { use: false, note: { label: def.id, state: "kept-back" } };
    const since = SINCE.map((k) => day(data?.[k])).find(Boolean) ?? day(file);
    const revisit_on = day(data?.revisit) ?? (def.revisit && since ? addDuration(since, def.revisit) : undefined);
    const label = { id: def.id, name: def.name, means: def.means, then: def.then, decides: def.decides, outside_use: def.outside_use, ...(revisit_on ? { revisit_on } : {}) };
    if (!revisit_on)
        return { use: true, label, ...(def.revisit ? { note: { label: def.id, state: "no-date" } } : {}) };
    if (revisit_on > today)
        return { use: true, label };
    if (def.then === "let-go")
        return { use: false, note: { label: def.id, state: "let-go", on: revisit_on } };
    return { use: true, label: { ...label, due: true }, note: { label: def.id, state: "due", on: revisit_on } };
}
/** One line a model or a person can read beside a record. */
export function labelLine(l) {
    return [
        `label: ${l.name}${l.means ? ` (${l.means})` : ""}`,
        l.revisit_on ? (l.due ? `was due a second look on ${l.revisit_on}; the stewards have not decided yet` : `${l.then === "let-go" ? "to be let go on" : "to be looked at again on"} ${l.revisit_on}`) : "",
        l.decides ? `who decides: ${l.decides}` : "",
        l.outside_use ? `outside use: ${l.outside_use}` : "",
    ].filter(Boolean).join(". ");
}
/** The labels as the pack publishes them. */
export function labelsJson(set) {
    return set.defs.map((d) => ({ id: d.id, name: d.name, means: d.means ?? null, see: d.see, revisit: d.revisit ?? "never", then: d.then, decides: d.decides ?? null, outside_use: d.outside_use ?? null }));
}
const STATE_WORDS = {
    "let-go": "Let go. No longer in use; take the file or entry out",
    "due": "Due a second look. Still in use until you decide: keep (set a new revisit date), relabel, or let go",
    "kept-back": "Kept back. Its label says not everyone may see it, so it is not in use. This repo may be public: consider whether it belongs here",
    "unknown-label": "Not in use: it names a label that labels.yml does not have",
    "no-date": "No day to count from. Add `labelled: YYYY-MM-DD` or `revisit: YYYY-MM-DD`",
};
/** The stewards' list, as plain text. */
export function formatLabelNotes(notes) {
    if (!notes.length)
        return "Nothing needs a second look today.";
    const order = ["let-go", "due", "kept-back", "unknown-label", "no-date"];
    return order.filter((s) => notes.some((n) => n.state === s)).map((s) => `${STATE_WORDS[s]}:\n${notes.filter((n) => n.state === s).map((n) => `  - ${n.title} [${n.label}]${n.on ? ` since ${n.on}` : ""}  (${n.where})`).join("\n")}`).join("\n\n");
}
//# sourceMappingURL=labels.js.map