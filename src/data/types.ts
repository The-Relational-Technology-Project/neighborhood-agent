/** The small set of record types every adapter normalizes into. */
export type RecordKind =
  | "event"
  | "place"
  | "group"
  | "resource"
  | "person"
  | "proposal"
  | "correction"
  | "archive-note"
  | "note"
  | "constituent"
  | "recommendation"
  | "development"
  /** A neighbor who offered to be asked: a public description, never a name or address. */
  | "knower"
  /** Something a neighbor shared into the commons, in their own account. */
  | "knowledge"
  /** A note or an old photograph pinned to a spot on the map (blocks/). */
  | "block-note"
  /** Items of a shared library (the commons adapter): how-tos, stories, tools, references. */
  | "recipe"
  | "story"
  | "tool"
  | "reference"
  | "framework"
  | "prompt"
  | "methodology";

/** The kinds a shared library holds. Their text is long, so answers get more of it. */
export const LIBRARY_KINDS: RecordKind[] = ["recipe", "story", "tool", "reference", "framework", "prompt", "methodology"];

/**
 * How the agent behaves for a place that is not a neighborhood (agent.yml, optional). A place with
 * no agent.yml is a neighborhood and nothing here applies.
 */
export interface Profile {
  /** What the agent calls the people it talks with. Default: neighbor, neighbors. */
  words?: { person?: string; people?: string; notes?: string };
  home?: { greeting?: string; placeholder?: string; suggestions?: string[]; promise?: string };
  /** Pages to show in the menu, by path. Default: all of them. */
  nav?: string[];
  /** The paragraph under the menu. */
  blurb?: string;
  /** The license line in the footer. Default: "Data CC BY 4.0". */
  license_line?: string;
  /** What search covers here, for the model: one or two plain sentences. */
  search_about?: string;
  /** Topics for the question log, in place of the neighborhood list. */
  topics?: string[];
  /** What a person can send in through the chat. Default: correction and source. */
  drafts?: string[];
  /**
   * The place's own look. `colors` sets the page's CSS variables by name (paper, card, ink, quiet,
   * rule, amber, amber-soft, amber-ink, sun, sky, sky-soft, sky-ink, sand, brown, grass), hex only.
   * `fonts.display` and `fonts.body` are family names; `fonts.href` is the Google Fonts stylesheet
   * that loads them. For anything more, the data repo's brand/theme.css is added after the page's
   * own styles.
   */
  theme?: { colors?: Record<string, string>; fonts?: { display?: string; body?: string; href?: string } };
  /** Where a contribution goes when the person taps yes: a review queue that takes a JSON POST. */
  contribute?: { url?: string; types?: string[]; reviewed_by?: string };
}

import type { LabelNote, LabelSet, RecordLabel } from "../labels/labels.js";

export interface SourceRef {
  id: string;
  name: string;
  url: string;
}

export interface Correction {
  target: string;
  field: string;
  was?: string;
  now: string;
  how_known?: string;
  by?: string;
  date: string;
  note?: string;
  file: string;
}

export interface NRecord {
  /** `${source.id}:${collection}:${localId}` so corrections can target it. */
  id: string;
  kind: RecordKind;
  title: string;
  text: string;
  url?: string;
  /** ISO date (YYYY-MM-DD) for events, menus, notes with a day. */
  date?: string;
  /** ISO datetime for events. */
  start?: string;
  end?: string;
  location?: string;
  tags?: string[];
  source: SourceRef;
  fetched_at: string;
  /** When a human last verified this (places, people). */
  verified_at?: string | null;
  corrections?: Correction[];
  /** The place's label on this memory (labels.yml): what it means, when to look again, who decides. */
  label?: RecordLabel;
  /** Flagged by the injection scanner. The text is still data; this just marks it. */
  suspicious?: boolean;
  extra?: Record<string, unknown>;
}

export interface SourceTable {
  table: string;
  kind: RecordKind;
  select: string;
  filter?: string;
}

export interface SourceDef {
  id: string;
  name: string;
  url: string;
  type: "api" | "feed" | "page" | "repo-file";
  adapter?: string;
  refresh?: string;
  license?: string;
  status: "live" | "planned" | "excluded";
  note?: string;
  /** One plain line for neighbors on the sources page. */
  about?: string;
  vital_sign?: boolean;
  config?: Record<string, unknown> & { tables?: SourceTable[] };
}

export interface Constituent {
  slug: string;
  name: string;
  kind: string;
  feeds: string[];
  advocates: string[];
  body: string;
  frontmatter: Record<string, unknown>;
}

export interface Person {
  name: string;
  org?: string;
  role?: string;
  reach?: string;
  topics?: string[];
  listed?: string;
  consent?: string;
  source?: string;
}

export interface Place {
  name: string;
  address?: string;
  /** A corner or block near it, in words the block grid knows ("46th Ave and Judah"), when the address alone can't be placed. */
  near?: string;
  what?: string;
  url?: string;
  hours?: string | null;
  hours_source?: string | null;
  last_verified?: string | null;
  tags?: string[];
}

/** A group that's glad to meet people at a life change (doors.yml). */
export interface Door {
  group: string;
  moments: string[];
  what?: string;
  how_to_join?: string;
  url?: string;
  /** The group's own invite link to its group chat, only when its organizers said it may be shared openly. */
  chat?: string;
  ok_to_point?: string | boolean;
  confirmed?: string;
}

/** One bubble on the welcome page (welcome.yml `interests`). */
export interface WelcomeInterest {
  id: string;
  label: string;
  /** 1 to 3: how big the bubble is drawn. */
  size?: number;
  /** Words to look for in the place's groups, resources and events. */
  search?: string[];
  /** Groups to name first, by the name the notes use. */
  groups?: string[];
}

/** How the place's landing page for new neighbors behaves (welcome.yml). All of it optional. */
export interface WelcomeConfig {
  /** One or two lines under the page's title. */
  intro?: string;
  interests?: WelcomeInterest[];
  /** Place tags that count as somewhere to hang out. */
  hangout_tags?: string[];
  /** Recommendation categories (recs/) that count as hangouts: "Cafes", "Places to work or sit". */
  hangout_recs?: string[];
  /** The group every welcome names first, by its name in doors.yml. */
  first_door?: string;
  /** How a neighbor reaches the host on their block: a title, a few plain lines, and the link. */
  host?: { title?: string; text?: string; url?: string; link_label?: string };
  /**
   * The landing page's own site, when it has one: a second domain pointed at this server. On that
   * host the page is served at "/" under this name, without the agent's menu or brand.
   */
  site?: {
    host?: string | string[]; name?: string; by?: string; by_url?: string; about?: string;
    /** The big line on the front door. Default: the name. */
    headline?: string;
    /** A file in brand/ to show beside the byline: the logo of who runs it. */
    by_logo?: string;
    /** Files in brand/: the tab icon (square png), the home-screen icon (180px png), the link preview picture (1200x630). */
    icon?: string;
    touch_icon?: string;
    social_image?: string;
    /** The site's own colors (hex) and fonts (Google Fonts family names). Any left out keep the agent's. */
    theme?: Record<string, string>;
    /** Which built-in margin drawings to show, by name (src/web/doodles.ts). */
    doodles?: string[];
  };
  /** The first thing to do: join the place's club. Shown as its own step near the top of every plan. */
  join?: { title?: string; text?: string; url?: string; link_label?: string };
  /** The one small thing the place asks a new neighbor to consider. */
  invitation?: { title?: string; text?: string };
  /** What the follow-up is, in the stewards' words, shown next to the email box. */
  follow_up?: string;
}

export interface Resource {
  name: string;
  what: string;
  url: string;
  answers?: string[];
  how_to_use?: string;
  source?: string;
}

/** One block of the place (blocks/grid.yml): a stretch of street between two cross streets. */
export interface Block {
  id: string;
  /** "46th Ave, Moraga to Noriega" */
  name: string;
  /** The street and its cross streets, for matching what a neighbor types. */
  streets: string[];
  lat: number;
  lng: number;
  /** A line or two that is true of this block alone (height above the sea, when its homes were built). */
  about?: string;
  elev_ft?: number;
  built?: number;
}

/** A note or a photograph pinned to a spot (blocks/*.yml). */
export interface BlockNote {
  id: string;
  title: string;
  text: string;
  /** history, geology, ecology, photo, or anything a steward writes. */
  kind?: string;
  /** The corner or block in words: "48th Ave & Judah". */
  at?: string;
  lat: number;
  lng: number;
  /** spot: this corner and the blocks beside it. area: a wider stretch (radius_m). everywhere: every block. */
  reach?: "spot" | "area" | "everywhere";
  radius_m?: number;
  /** For an area that isn't round (a strip of beach, a band of avenues): [south, west, north, east]. */
  box?: [number, number, number, number];
  extent?: string;
  years?: string;
  tags?: string[];
  sources?: Array<{ name: string; url: string }>;
  photo?: { page: string; credit?: string };
  file: string;
}

export interface RecLink { label: string; url: string }

export interface Rec {
  name: string;
  category?: string;
  subcategory?: string;
  kind?: string;
  what?: string;
  vouches?: number | string;
  when?: string;
  links?: RecLink[];
  contact?: string;
  from_earlier_knowledge_base?: boolean;
}

export interface RecsFile {
  file: string;
  meta: { title?: string; from?: string; as_of?: string; caveat?: string; privacy?: string; how_to_reach?: string; how_to_read?: string; highlights?: string[] };
  recs: Rec[];
}

export interface DataRepo {
  root: string;
  sha?: string;
  placeMd: string;
  /** agent.yml: set when the place is not a neighborhood and brings its own behavior. */
  profile?: Profile;
  /** behavior.md: the place's own behavior, used in place of the neighborhood one when agent.yml is present. */
  behaviorMd: string;
  /** brand/theme.css: the place's own styles, added after the page's. Empty when it has none. */
  themeCss: string;
  /** about.md: the place's own about page, when it has one. */
  aboutMd: string;
  stewardsMd: string;
  /** The place's own welcome for someone who just moved in (welcome.md). Empty when the place has none. */
  welcomeMd: string;
  /** The landing page's settings (welcome.yml). Empty when the place has none. */
  welcome: WelcomeConfig;
  readmeMd: string;
  sources: SourceDef[];
  constituents: Constituent[];
  people: Person[];
  orgs: Person[];
  places: Place[];
  resources: Resource[];
  /** Groups that welcome people at life changes, from doors.yml. Only ok_to_point: yes are used. */
  doors: Door[];
  events: FrontmatterDoc[];
  proposals: FrontmatterDoc[];
  /** Dreams the place keeps itself (dreams/*.json), in the Neighborhood API Dream shape. */
  dreams: Array<{ file: string; meta: Record<string, unknown>; items: Record<string, unknown>[] }>;
  corrections: Correction[];
  archive: FrontmatterDoc[];
  /** Sources neighbors suggested, with the stewards' decisions. Shown, never used for answers. */
  suggestions: FrontmatterDoc[];
  /** Neighbors who offered to be asked (knowers/). Public description and an opaque contact ref only. */
  knowers: FrontmatterDoc[];
  /** What neighbors shared into the commons (knowledge/). */
  knowledge: FrontmatterDoc[];
  /** The place's blocks, from blocks/grid.yml. Empty when the place keeps none. */
  blocks: Block[];
  /** Notes and photographs pinned to a spot, from the other files under blocks/. */
  blockNotes: BlockNote[];
  /** Where the block figures came from (blocks/grid.yml meta.sources). */
  blocksSources?: string;
  /** Neighbors' recommendations, one file per source under recs/. */
  recs: RecsFile[];
  questionLogMd: string;
  /** The place's own labels (labels.yml). Empty when it keeps none. */
  labels: LabelSet;
  /** The label each labelled memory carries, by the doc or list entry it was read from. */
  labelOf: Map<object, RecordLabel>;
  /** What the labels ask of the stewards today: memories due a second look, let go, or kept back. */
  labelNotes: LabelNote[];
  /** Files that failed to parse on this load (e.g. "sources.yml: bad indentation at line 4"). */
  loadErrors: string[];
  /** Settings parsed from place.md (`key: value` lines at the end). */
  settings: Record<string, string>;
}

export interface FrontmatterDoc {
  file: string;
  data: Record<string, unknown>;
  body: string;
}
