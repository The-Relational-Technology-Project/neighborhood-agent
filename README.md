# neighborhood-agent

An AI agent that acts on behalf of a place, not a person.

A personal AI agent gets better the more it knows about you. This one belongs to a neighborhood instead, and everything it knows is public and shared. Any neighbor can message it on a public web page. It answers from public neighborhood data with sources, says "I don't know" in those words when it doesn't, and points you to a person more often than it hands you a paragraph. When you ask it to change something ("add my event", "that closes at 6 now", "can we start a tool library?") it doesn't just do it. It writes up the change as a pull request on a public repo and the neighborhood's stewards approve it.

This repo is the code. The neighborhood's data lives in a separate repo that the code takes as config, so another place can fork the code and bring its own data. The first one is [outer-sunset](https://github.com/The-Relational-Technology-Project/outer-sunset), for the Outer Sunset in San Francisco.

## The rules it's built around

- **The place is its stewards.** A small group of neighbors governs the agent through the data repo: its voice (`place.md`), its sources (`sources.yml`), its corrections. The code never needs to change for that.
- **Public data only, and nothing kept.** The agent reads sources listed in `sources.yml` and nothing else. No accounts, no memory of conversations. The only things that last are a change a neighbor chose to make public (a PR) and one anonymous row per exchange in the question log.
- **Good friction.** The agent never writes to the neighborhood directly. It drafts; the neighbor sees the exact file and taps yes; a PR opens; a steward merges.
- **Humility is structural.** Every factual claim carries its source and fetch time. Corrections in the repo beat fetched data. Unknown hours are unknown.
- **The full story lives with people.** The agent holds the start of a story, with sources. Then it helps you ask a neighbor: someone who offered to be asked, a group, or the stewards. It passes the question along by email without either side's address touching the public record.
- **Knowledge is a gift, and the notes are a commons.** What a neighbor shares is credited the way they choose, read by a steward, and then open to everyone under CC BY 4.0. Nobody is signed up or pushed.
- **More-than-human neighbors have standing.** The ocean, the dunes, the plovers, the coyotes: the agent reports their vital signs, brings their interests into answers unprompted when a plan touches them, and names their human advocates. It never speaks as them.

## How it works

```
                 neighbor's browser (conversation lives here only)
                         |
                   Hono web server
     /  /about  /sources  /proposals  /correct  /contact   POST /api/chat (SSE)   POST /api/confirm
                         |
                     the agent  (Claude via the Messages API, tool use)
        search_data · about_block · get_vital_signs · lookup_person_or_place · draft_pr
                         |                                   \
                   search index                           draft held in memory
            (MiniSearch over normalized records)          until the neighbor taps yes
                         |                                        |
         adapters, one per source type, per-source TTL cache   GitHub App opens the PR
      repo files · Supabase REST · iCal · llm.txt · Neighborhood API      |
                         |                                   stewards merge on GitHub
                 the data repo (git)  <-------- rebuilt from main every few minutes
```

- **One read path.** `sources.yml` lists every source. Each live source has an adapter (`src/adapters/`) that exports `fetch()` and `normalize()`. Records (event, place, group, resource, person, proposal, correction, note, constituent) go into a full-text index. Raw payloads are cached on disk next to the normalized records so a steward can audit what the agent saw. No vector database; the corpus is small.
- **Search by words, and by meaning if the place turns it on.** With `VOYAGE_API_KEY` set, every record is embedded once (vectors cached on disk by a hash of the text, held in memory) and each search blends the full-text match with closeness in meaning, so "who can fix my sink" finds the plumbers neighbors recommended and "an app for a running club" finds the run club. A name typed exactly still comes first. Without a key, or if the embeddings service is slow, search is full-text alone. What goes to the embeddings service is the public records' text and the words of each search, nothing about who asked. Code: `src/data/semantic.ts`.
- **One write path.** The model calls `draft_pr`, which only returns file content. The app shows it to the neighbor with a "Yes, open the PR" button. Only that tap calls GitHub. The PR carries a label (`event`, `correction`, `proposal`) and a body with the neighbor's ask in their words, what changed, and why.
- **Vital signs** (`src/vitals/`) are read live from public feeds named in `sources.yml` with `vital_sign: true`: NOAA tides, Open-Meteo marine and air, iNaturalist, NPS alerts, and a plover season computed from the constituent file.
- **Prompt assembly.** The system prompt is `place.md` + `STEWARDS.md` + `constituents/` + people and resources + a fixed behavior block (`src/agent/prompt.ts`). Stable parts are cached; the date comes after.
- **Any model.** The agent runs on Claude, or on any model behind an OpenAI-compatible endpoint: set `MODEL_BASE_URL` and `MODEL` (`src/agent/open-agent.ts`). Same tools, same prompt, same budget. `npm run golden -- golden.yml golden-block.yml --json <file>` scores a model on the acceptance questions, and [docs/golden-results.md](docs/golden-results.md) is the record of how open models do.
- **Limits.** A per-IP rate limit, a daily dollar budget with a hard stop ("I'm resting, try again tomorrow"), fetched content treated as data with an injection scanner that logs attempts, and a refusal rule for anything about a private individual.

## Asking a neighbor, and the commons

The page at `/commons` is where the neighborhood's knowledge is read and given: history and field notes (`archive/`, indexed one `##` section at a time so a search lands on the part that answers), what neighbors shared in their own words (`knowledge/`), and the neighbors who offered to be asked (`knowers/`).

```
offer    a neighbor fills in what they know, a description, a name and an email
           -> a confirm link goes to that email. Nothing is stored yet; the link carries the form, encrypted.
confirm  they click yes
           -> name and email go to the private contact store
           -> the public part (description, what they know, an opaque ref) goes to the stewards as a pull request
ask      in the chat, the model calls ask_a_neighbor with the question and the knower's record id
           -> the neighbor sees a card: edit the question, add a name and email or not, tap send
           -> the knower gets the question by email. With an email, reply-to is the asker. Without,
              reply-to is the stewards and the email asks for the answer to be shared with everyone.
answer   the knower follows the link in that email and writes what they know
           -> a knowledge/ draft goes to the stewards; once merged, the agent passes it on as "a neighbor shared..."
stop     every relayed email has a stop link -> the contact is deleted at once, and stewards are told which note to remove
```

What keeps it safe:

- **Names and addresses never enter the data repo, the index, or the model's context.** They live in the contact store only. The default store is Resend contacts (the same service that delivers the mail), created outside every broadcast; it needs a `RESEND_API_KEY` with full access, not send-only. `CONTACT_STORE=file` keeps them in the cache directory instead, for a server with a disk.
- **An address has to prove itself.** Nobody can register someone else's email: nothing is saved until the confirm link is opened from that inbox.
- **Links are sealed.** Confirm, answer, and stop links are AES-256-GCM tokens keyed from `DRAFT_SECRET`, bound to their purpose, with an expiry. Set `DRAFT_SECRET` in production.
- **Limits.** Four asks an hour per person, six questions a day per knower, three offers an hour. With nobody to ask, the question goes to the stewards.
- **The asker's email is typed, not verified,** and the relayed email says so.

Code: `src/knowers/` (seal, store, routes), `src/web/commons.ts`.

## Block by block

A place can pin what it knows to the map. The data repo's `blocks/` folder holds a list of the place's blocks (`grid.yml`: an id, a name, the street and its cross streets, a point, and a line that is true of that block alone) and any number of files of pinned notes: history at a corner, the ground under a street, an old photograph's page in an archive. Each note has a point, its sources, and a reach (`spot`, `area` with a radius, or `everywhere`).

- **In the chat**, the model calls `about_block` with a block ("46th between Moraga and Noriega") or a corner ("46th and Judah"). It gets the block's own line, what is pinned on or near it with distance and direction, photographs nearby as links, and what is true of the wider stretch. It never needs a house number, and a leading one is dropped.
- **Without AI**, `/commons/blocks` looks a block up on a plain page.
- **For other tools**, `GET /block.json?where=` (a block id, `lat,lng`, a block, or a corner; CORS open) and the MCP tool `about_block` return the same thing as JSON. A map built for the place can show a block's story by its id.

- **Street cleaning, where the city publishes it.** A source in `sources.yml` marked `live_query: street-sweeping` (a Socrata dataset with a row per side of a block) adds each side's days, hours and next date to a block lookup: in the chat, in `about_block`, in `design_brief`, and in `/block.json` as `street_cleaning`. It is read live for one block at a time and always says the signs on the block are the last word. Code: `src/blocks/sweeping.ts`.

- **Near me, if the neighbor wants.** Under the chat box, one link: "Use my location". The browser's own prompt is the consent and the memory. The browser sends the point once to `POST /api/near` and gets back the block it falls on. Only that block's id and name are kept, in the tab (`sessionStorage`), and sent with each message so the model can lead with what is close and call `about_block` without asking for cross streets. If the neighbor told their browser "always allow", a later visit finds the block quietly; otherwise the link is there to tap again. The point itself is never stored or logged, and the server keeps nothing. "Turn off" clears the block and leaves a note on the device not to look again. Outside the grid, nothing is kept. The widget only appears for a place that has `blocks/`.

There is no geocoder and no outside call: the lookup matches street names against the grid the data repo carries, so it works for any place that lists its blocks. Pinned notes are also in the search index (kind `block-note`); photographs are left out of a general search so a street name still finds this week's events. A place with no `blocks/` folder loses nothing. Code: `src/blocks/geo.ts`.

## Landing here: the welcome page

`/welcome` is a page for someone who just arrived, made to sit behind a QR code on a card. They type their cross streets (never a house number), tap a few interest bubbles, and get a short plan: what is on today, tomorrow and this week (closest first), how to reach the host on their block, what is special about their block (its height and age, the ground under it, old photographs taken close by), history pinned within a few blocks, places to hang out (nearest first, plus what neighbors recommended), groups for what they picked, and group chats to join (a door in `doors.yml` with a `chat:` link its organizers agreed to share). No model runs, so it is instant and costs nothing.

- **The plan's address holds the plan** (`/welcome?where=46th+and+Judah&i=ocean,kids`), so it can be bookmarked or sent on. Nothing is stored.
- **Email is one step, once.** "Send me my plan" emails that plan as plain text. If the neighbor leaves the "a neighbor can write to say hello" box ticked, the stewards also get one email with the address as reply-to, the block, and the picks, so a person can follow up. The address lives in that email and nowhere else. Four sends an hour per person; a hidden field catches bots.
- **The place sets it up** in `welcome.yml` in the data repo: the bubbles (`interests`, each with groups to name first and words to search), `hangout_tags` and `hangout_recs`, `first_door`, the `host` text and link (a name is never shown; the link does the reaching), the `invitation`, and the words by the box. With no `welcome.yml`, the bubbles are made from the kinds of groups the notes already hold.

- **Its own site, if the place wants one.** Point a second domain at this server and name it in `welcome.yml` (`site: {host, name, by, by_url}`). `site.icon`, `site.touch_icon` and `site.social_image` name files in the data repo's `brand/` folder for that domain's tab icon, home-screen icon and link preview (1200x630); without them it shows none, never the agent's. On that domain the page is the front door at `/`, under its own name and byline, without the agent's menu, logo or other pages in view; plan links and the email carry that domain. `join:` puts one first step on every plan, such as joining the place's club. The same page stays at `/welcome` on the agent's site.

- **Or a welcome site in its own repo.** A place can keep the page somewhere else entirely and ask this server only for the plan: `GET /api/welcome?where=46th+and+Judah&i=ocean,kids` answers with the bubbles and the plan as JSON (open, like the page). `POST /api/welcome/send` emails that plan once; it needs `WELCOME_SITE_KEY` as a bearer token, shared between the two deployments, and it writes only under the name and domain `welcome.yml` gives in `site`. [sunset-welcome](https://github.com/The-Relational-Technology-Project/sunset-welcome) is the Outer Sunset's.

Code: `src/welcome/plan.ts` (the plan, and its plain-text form), `src/web/welcome.ts` (the page).

## Run it

You need Node 22 and git.

```bash
git clone https://github.com/The-Relational-Technology-Project/neighborhood-agent
cd neighborhood-agent
npm install
cp .env.example .env     # fill in DATA_REPO, ANTHROPIC_API_KEY, the source keys
npm run index            # fetch every source, build the index, print what loaded
npm run ask -- "what's the pizza today?"
npm run dev              # http://localhost:3000
```

`DATA_REPO` can be a local path (handy while editing the data repo) or a git URL (the server clones it and re-pulls every `REPO_POLL_MINUTES`).

Other commands: `npm run vitals`, `npx tsx src/cli.ts search "words"`, `npx tsx src/cli.ts sources`, `npm run golden` (runs `golden.yml` live), `npx tsx src/cli.ts log-pr` (opens the weekly question-log PR), `npm test`.

## Deploy

**Vercel, the quickest way to try the prototype.** Import the repo at vercel.com/new (or `npx vercel`), add the environment variables from `.env.example` (at least `DATA_REPO`, `ANTHROPIC_API_KEY`, and the two anon keys), deploy. Vercel detects the Hono preset and uses the root `index.js`, which exports the app from the compiled `dist/`. `dist/` is committed for that reason: run `npm run build` and commit it along with any change to `src/` (the `prepare` script does this on `npm install`, and `npm test` fails if it is stale). On Vercel the data repo is fetched through the GitHub API instead of git, the source cache lives in the function's `/tmp`, the index is rebuilt on the first request after a cold start and refreshed in the background every `REPO_POLL_MINUTES`, and "Yes, open the PR" carries a signed copy of the draft so it works across instances (set `DRAFT_SECRET` to any long random string, or it is derived from the API key). Also set `GITHUB_TOKEN` to a read-only token: the data repo is read through the GitHub API, and anonymous calls share a 60-an-hour limit per IP with every other tenant on that IP. Two things don't persist across instances there: the daily budget counter and the question log counts, so each warm instance keeps its own. Fine for a trial, not for a long-running deployment.

**Fly or a VPS, for running it for real.** One step on Fly: `fly launch --copy-config --yes`, then `fly secrets set` for each secret in `.env.example`, then `fly volumes create agent_cache --size 1`. The Dockerfile works anywhere that runs a container (a small VPS, Railway, Render). The budget, question log, and cache sit on the volume.

### The GitHub App

Create a GitHub App on the org (Settings → Developer settings → GitHub Apps). Permissions: Contents read and write, Pull requests read and write, Issues read and write. No webhook required (optional: subscribe to `push` and point it at `/api/webhook/github` with `GITHUB_WEBHOOK_SECRET` so merges rebuild the index at once). Install it on the data repo only. Put the App ID and the private key (PEM, newlines as `\n`) in the environment. PRs and contact-form issues come from the app's bot identity.

Without the app configured, the agent still answers; the "Yes, open the PR" button falls back to a prefilled "create file" link on GitHub, and the contact page shows the stewards' email.

## The place pack: the neighborhood's data for other tools

Two open doors, so apps built for the place (in Relational Builder or anywhere) can build on the same commons:

- `GET /place.json`: the place (label, center, catchment, time zone), every source with its license and freshness, the constituents and their advocates, the rules that travel with the data, and how a tool can give back.
- `GET /records.json`: the place's public records as plain JSON, for an app to fetch when it loads. `?q=` searches, `?kind=` lists or narrows (comma separated), `?upcoming=1` and `?on=YYYY-MM-DD` for dated records. CORS open.
- `POST /mcp`: an open MCP server (JSON-RPC over HTTP, no auth, CORS open). Tools: `about_place`, `design_brief`, `live_endpoints`, `search`, `list`, `get`, `about_block`, `vital_signs`, `city_311`, `suggest_source`, and `labels` when the place keeps them. Replies carry prose and `structuredContent` records.
- `design_brief` is the one to call before building: give it the idea in a sentence (and a block or corner), and it returns what already exists here that does something similar, what neighbors have already asked for, who to talk to first, what the notes hold about that block, the more-than-human neighbors a plan might touch, how the place sounds, and the rules that travel with the data. It is a starting point for a conversation with neighbors, not a replacement for one.
- The three steps of a build map to three tools: `design_brief` before designing, `search` and `list` for real content, and `live_endpoints` to wire the app to the place. `live_endpoints` returns the plain URLs, what comes back, the sources and licenses behind the records an app needs, and a snippet to paste. The brief already names the live URL for each kind of record the idea touches.
- The pack speaks in the place's own names. The agent's name, the credit line, and the examples in the tool descriptions come from the data repo (`place.md`, `constituents/`, `blocks/grid.yml`), so a fork never asks builders to credit another place.

Nothing is in the pack that a neighbor couldn't already read on the site. `suggest_source` is the way back in: a tool offers its public feed, and it reaches the stewards like any other suggestion (5 an hour per caller). Reads are limited to 300 per 10 minutes per caller. The place lines (`center`, `catchment_miles`, `catchment_label`, `place_label`, `place_about`) live at the end of the data repo's `place.md`. Code: `src/place/pack.ts`.

## Labels: what travels with each memory

A place can label what it keeps. The idea comes from [Local Contexts](https://localcontexts.org), where a community writes its own labels for how its knowledge may be seen and used. These are a place's own labels in its own words, not the TK or BC Labels, which belong to Indigenous communities.

`labels.yml` in the data repo lists them. Each label says who may see a memory (`see`), when to look at it again (`revisit`: `1y`, `6m`, `90d`, `never`), what happens on that day (`then`: `ask` or `let-go`), who decides, and what someone outside the place may do with it. A memory takes a label with `label: <id>` in its frontmatter or its entry in a list; `by_folder` and `default` cover the rest. `template/labels.yml` has the whole shape.

- **Kept back.** A memory whose label says `see: stewards`, or that names a label nobody wrote, is dropped when the repo loads. The chat, the index, the pages and the pack never carry it.
- **Let go.** A memory past its day under a `let-go` label is dropped the same way, on that day, with no deploy. A steward then takes the file out.
- **Due.** Under an `ask` label it stays in use, and the record says it was due a second look.
- **For stewards.** `npx tsx src/cli.ts revisit` lists what is let go, due, kept back, or has no day to count from. It reads the data repo only.
- **For other tools.** Every labelled record carries `label` (name, meaning, `revisit_on`, `then`, who decides, outside use) in `/records.json` and the MCP replies. `/place.json` lists the labels and adds a rule to carry them. The MCP tool `labels` reads them out.

What it does not do yet: letting go removes a memory from use, not from git history. A public data repo can also still be read directly, so `see: stewards` keeps something out of the agent, not out of sight. Labels cover the place's own notes (events, proposals, archive, knowers, knowledge, people, places, resources, block notes), not `recs/`, `dreams/`, or outside sources. A place with no `labels.yml` works as before.

Code: `src/labels/labels.ts`, `applyLabels` in `src/data/repo.ts`.

## For stewards

You don't need to touch this repo. Everything you govern is in the data repo:

- Change the voice or what the agent cares about: edit `place.md`.
- Add or remove a source: edit `sources.yml`. A source with `status: live` and an `adapter` is read on the next rebuild. Secrets go in the server's environment under the name you put in `key_env`.
- Let the agent point to a person: add them to `people.yml` with their yes.
- Fix something: merge a PR into `corrections/`, or write the file yourself.
- Review a PR from the agent: `STEWARDS.md` in the data repo has the checklist.
- Read the question log: `log/questions.md`. It's the quiet prize.
- Say how a memory may be seen and used, and when to look at it again: `labels.yml` (see Labels above).

## Forking for another neighborhood

Not a developer? [docs/REMIX.md](docs/REMIX.md) is the half-page version: start a Knowy for your place in Relational Builder, no code. [docs/STEWARDING.md](docs/STEWARDING.md) is the stewards' guide, and `template/` is a blank set of notes for a house, a block, a co-op or a neighborhood.

The fork test in this repo (`fixtures/elsewhere/`, used by `npm test`) is a complete data repo for a fictional neighborhood. It runs against the same code with only `DATA_REPO` changed.

1. Create a new data repo. Copy the structure of [outer-sunset](https://github.com/The-Relational-Technology-Project/outer-sunset) or of `fixtures/elsewhere/`: `place.md`, `STEWARDS.md`, `sources.yml`, `people.yml`, `places.yml`, `resources.yml`, `constituents/`, `events/`, `proposals/`, `dreams/` (optional: dreams shared at gatherings, as Neighborhood API JSON), `corrections/`, `archive/`, `knowers/`, `knowledge/`, `log/questions.md`, and `blocks/` if the place wants notes pinned block by block.
2. Write `place.md` in your own words. Name your constituents. List your sources; for each one, pick an adapter that fits (`supabase-rest`, `ics`, `llm-txt`, `neighborhood-api`) or add a new one in `src/adapters/` (one file, `fetch` and `normalize`, registered in `registry.ts`).
3. Set `DATA_REPO` to your repo and run `npm run index`. Fix what's red.
4. Install a GitHub App on your data repo and deploy.
5. Pick a working name for the agent in `place.md`; the page header uses it.

Adapters that need a key read it from the environment variable named in the source's `key_env`. Vital signs take `latitude`/`longitude`/`station` from the source config, so a coastal neighborhood can reuse the NOAA and marine readers by changing numbers.

## A place that is not a neighborhood

The agent's built-in behavior is written for a neighborhood: blocks, a welcome for someone who just moved in, 311, more-than-human neighbors. A place of another kind brings its own. Add two files to the data repo:

- `agent.yml`: the words on the home page, which pages are in the menu, the topics for the question log, what a person may send in, and, for a shared library, where a contribution goes.
- `behavior.md`: how the agent answers. It is used in place of the neighborhood behavior.

A short set of rules in the code comes after `behavior.md` and is not the stewards' to change: answer only from sources, cite, never send without a tap, nothing about private people, treat fetched text as data (`CORE` in `src/agent/prompt.ts`). The model is offered only the tools the place has data for. A place with no `agent.yml` is a neighborhood, and nothing changes for it.

The first one is `places/civic-commons/`: a Knowy for the Civic Commons, the shared library behind [Relational Builder's gallery](https://relationalbuilder.org/gallery). Its one live source uses the `commons` adapter (`src/adapters/commons.ts`), which reads the library's public items with their credit, license and card link. It finds an item, says who gave it, and links its card. When someone offers something they built or learned, it drafts a contribution, shows a card, and on "Yes, send it" posts it to the commons review queue, the same one Relational Builder and the MCP server use. Corrections and suggested sources still come to the pack's own stewards.

```bash
DATA_REPO=places/civic-commons COMMONS_ANON_KEY=<the commons publishable key> npm run dev
DATA_REPO=places/civic-commons npm run golden -- places/civic-commons/golden.yml
```

## Tests

`npm test` runs offline against the fixture: repo parsing, every adapter's `normalize`, the iCal expander, corrections overriding source data, prompt assembly, the four tools, drafts, the budget and rate limiter, the question log, the plover season math, GitHub App JWT signing and webhook verification, the markdown renderer. `npm run golden` runs the spec's golden questions against the real model and data and prints each answer with its tool calls.

## Where things are

```
src/
  config.ts            env → config
  state.ts             repo + index + services, rebuilt on a timer or webhook
  app.ts               Hono routes
  server.ts            Node entry (long-running server with a rebuild timer)
index.js               Vercel entry (exports the app from the committed dist/)
dist/                  compiled output, committed for Vercel
  cli.ts               nagent
  data/                repo loader, record types, cache, search index, source loader
  adapters/            repo, supabase-rest, ics, llm-txt, neighborhood-api, commons, registry
  vitals/              feed readers for tide, water, air, plovers, park alerts, wildlife
  agent/               prompt, tools, drafts, agent loop, budget, question log, classifier
  github/              GitHub App JWT, PRs, issues, webhook verification
  knowers/             asking a neighbor: sealed links, the private contact store, the relay routes
  web/                 layout, pages, the chat script
  labels/              the place's labels: who may see a memory, when to revisit it, who decides
  safety/              injection scanner
fixtures/elsewhere/    a fictional neighborhood's data repo (the fork test)
template/              a blank data repo to copy for a new place
places/civic-commons/  the notes for Commons Knowy, a Knowy for the Civic Commons
docs/                  REMIX.md, STEWARDING.md, commons-notes.md
.reltech.yml           manifest for the relational tech network, with the build prompt
golden.yml             the acceptance questions
```

MIT. Built with neighbors in the Outer Sunset by the [Relational Tech Project](https://relationaltechproject.org).
