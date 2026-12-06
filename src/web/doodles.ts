/**
 * Small line drawings for a welcome site's margins: things a neighbor would recognize from a
 * coastal neighborhood of gatherings out front. A place picks which ones in welcome.yml
 * (`site.doodles`). Drawn for this project; plain strokes, so they take the site's colors.
 */
const svg = (color: string, inner: string) =>
  `<svg viewBox="0 0 64 64" fill="none" stroke="var(--d-${color})" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const DOODLES: Record<string, string> = {
  wave: svg("blue", '<path d="M4 42c6-18 20-28 34-22 9 4 9 15 1 17-6 1-9-6-4-9"/><path d="M4 54c9 0 12-6 19-6s10 6 18 6 11-5 19-5"/>'),
  sun: svg("orange", '<path d="M14 44a18 18 0 0 1 36 0"/><path d="M4 44h56M10 52h44M20 59h24M32 12v8M11 22l6 5M53 22l-6 5"/>'),
  donut: svg("red", '<circle cx="32" cy="32" r="22"/><circle cx="32" cy="32" r="7"/><path d="M20 22l3 3M40 17l-1 4M47 30l4-1M43 44l3 3M26 46l-2 4M16 34l4 1"/>'),
  coffee: svg("blue", '<path d="M14 28h30v12a13 13 0 0 1-13 13h-4a13 13 0 0 1-13-13z"/><path d="M44 32h4a6 6 0 0 1 0 12h-5M10 58h38M24 20c-3-4 3-6 0-11M34 20c-3-4 3-6 0-11"/>'),
  plover: svg("ink", '<path d="M10 38c0-11 11-17 24-14 4-9 17-7 17 2l7 2-7 2c0 3-1 5-3 7-5 8-13 10-22 10-10 0-16-3-16-9z"/><path d="M36 25c3 3 8 4 13 3M28 47v10m-4 0h8M37 47v10m-4 0h8"/><circle cx="46" cy="24" r="1.2" fill="var(--d-ink)"/>'),
  tubeman: svg("orange", '<path d="M25 60V27c0-9 14-9 14 0v33"/><path d="M25 36c-9-2-13-11-10-21M39 36c9 1 15-3 18-11M28 20l-3-11M32 19V6M36 20l4-11"/><path d="M28 33q4 4 8 0"/><circle cx="29" cy="28" r="1" fill="var(--d-orange)"/><circle cx="35" cy="28" r="1" fill="var(--d-orange)"/>'),
  pole: svg("ink", '<path d="M32 60V8M21 15l22 3M23 24l18 3M2 20q18 9 20-5M43 18q12 9 20 0M2 36q20 4 22-12M41 27q12 8 22 5"/>'),
  stool: svg("green", '<ellipse cx="32" cy="16" rx="17" ry="5"/><path d="M17 19l-6 39M47 19l6 39M26 21l-2 37M38 21l2 37M14 42h36"/>'),
  cypress: svg("green", '<path d="M30 60c0-13 2-21 7-28"/><path d="M37 32c-13 2-23-2-30-9 11-1 19-8 31-6 10-2 19 2 23 9-8 4-16 6-24 6z"/><path d="M24 60h14"/>'),
  table: svg("blue", '<path d="M6 30h52l-6 8H12zM14 38v20M50 38v20"/><circle cx="20" cy="24" r="4"/><circle cx="32" cy="22" r="4"/><circle cx="44" cy="24" r="4"/>'),
};

/** The chosen doodles as one decorative block. Unknown names are skipped. */
export function doodleStrip(names: string[]): string {
  const picked = names.map((n) => DOODLES[String(n).toLowerCase()]).filter(Boolean).slice(0, 10);
  return picked.length ? `<div class="decor" aria-hidden="true">${picked.map((s) => `<span>${s}</span>`).join("")}</div>` : "";
}
