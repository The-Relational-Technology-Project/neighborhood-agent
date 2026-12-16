/** The public channel: one site, a few pages, one streaming chat endpoint. */
import fs from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { classify } from "./agent/classify.js";
import { drafts, makeDraft, signDraft, verifyDraft } from "./agent/drafts.js";
import { ALLOWED_UPLOAD, MAX_UPLOAD_BYTES } from "./agent/suggest.js";
import { RESTING } from "./agent/agent.js";
import { verifyWebhook } from "./github/app.js";
import { emailConfigured, emailStewards, sendEmail, stewardAddresses } from "./notify/email.js";
import { isoWeek } from "./agent/questionlog.js";
import { getVitalSigns } from "./vitals/index.js";
import { sweepingForBlocks } from "./blocks/sweeping.js";
import { blockExamples, blockJson, handleRpc, lookedUp, recordsJson, mcpTools, placePack, PACK_VERSION } from "./place/pack.js";
import { aboutBlock, resolveWhere } from "./blocks/geo.js";
import { RateLimiter } from "./agent/budget.js";
import { chatScript } from "./web/chat.js";
import { swScript } from "./web/sw.js";
import { askCard, registerCommons, relayOn } from "./knowers/routes.js";
import { buildPlan, interestsFor, keepOnly, planText } from "./welcome/plan.js";
import { example, planHref, welcomePage } from "./web/welcome.js";
import { aboutPage, contactPage, correctPage, homePage, proposalsPage, sourcesPage, stewardsPage, vitalLine } from "./web/pages.js";
export function createApp(state) {
    const app = new Hono();
    // Serverless hosts: make sure the index exists, and refresh it in the background when stale.
    app.use("*", async (_c, next) => {
        await state.ready();
        state.refreshIfStale();
        await next();
    });
    const clientIp = (c) => (c.req.header("x-forwarded-for") ?? "").split(",")[0].trim() || c.req.header("x-real-ip") || "local";
    app.get("/health", (c) => c.json({ ok: true, records: state.index.size, built: state.lastBuild, model: state.agent ? state.cfg.model : null, budget: { spent: Number(state.budget.spent.toFixed(4)), limit: state.budget.limit } }));
    const BRAND_TYPES = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" };
    async function brandFile(c, file) {
        if (!/^[\w.-]+\.(webp|png|jpg|svg)$/.test(file) || !state.brand.has(file))
            return c.notFound();
        const data = await fs.readFile(path.join(state.repo.root, "brand", file));
        return c.body(new Uint8Array(data), 200, { "content-type": BRAND_TYPES[file.split(".").pop()], "cache-control": "public, max-age=86400, stale-while-revalidate=604800" });
    }
    app.get("/brand/:file", (c) => brandFile(c, c.req.param("file")));
    /** On the welcome site's own host the icons are its own, at the addresses browsers ask for unprompted. */
    const OWN_ICON = { "favicon.png": "icon", "favicon.ico": "icon", "apple-touch-icon.png": "touchIcon", "apple-touch-icon-precomposed.png": "touchIcon" };
    for (const f of ["favicon.png", "favicon.ico", "apple-touch-icon.png", "apple-touch-icon-precomposed.png", "og.jpg"])
        app.get(`/${f}`, (c) => {
            const own = OWN_ICON[f] ? ownSite(c)?.[OWN_ICON[f]] : undefined;
            return brandFile(c, own ? own.replace("/brand/", "") : f);
        });
    app.get("/manifest.webmanifest", (c) => {
        const name = state.repo.placeMd.match(/Working name:\s*\*\*(.+?)\*\*/)?.[1] ?? "Neighborhood agent";
        const icons = [["apple-touch-icon.png", "180x180"], ["icon-512.png", "512x512"]].filter(([f]) => state.brand.has(f)).map(([f, sizes]) => ({ src: `/brand/${f}`, sizes, type: "image/png" }));
        return c.json({ name, short_name: name.split(" ")[0], start_url: "/", display: "standalone", background_color: "#fdf8ec", theme_color: "#fdf8ec", icons }, 200, { "content-type": "application/manifest+json" });
    });
    app.get("/chat.js", (c) => c.body(chatScript, 200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300" }));
    app.get("/sw.js", (c) => c.body(swScript, 200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" }));
    /* The tide-and-air line, fetched by the page after it paints so a slow feed never delays the page. */
    app.get("/vline", async (c) => c.html(vitalLine(await safeVitals()), 200, { "cache-control": "public, max-age=120" }));
    app.get("/", (c) => (ownSite(c) ? welcomeGet(c) : c.html(homePage(state))));
    app.get("/about", (c) => c.html(aboutPage(state)));
    app.get("/sources", async (c) => c.html(sourcesPage(state, await safeVitals(), { mode: contactMode(), pending: await pendingFor("source") })));
    app.get("/proposals", async (c) => c.html(proposalsPage(state, await pendingFor("proposal"))));
    app.get("/correct", async (c) => c.html(correctPage(state, await pendingFor("correction"))));
    const contactMode = () => (emailConfigured(state.cfg, state.repo) ? "email" : state.github.configured ? "public" : "none");
    app.get("/contact", (c) => c.html(contactPage(state, contactMode())));
    app.get("/stewards", async (c) => {
        let queue = [];
        let queueError;
        try {
            queue = (await cachedPrs("")).filter((p) => p.labels.some((l) => ["event", "correction", "proposal", "source", "knowledge", "knower", "log", "contact"].includes(l)) || /^(Event|Correction|Proposal|Source|Knowledge|Neighbor to ask|Question log):/.test(p.title));
        }
        catch (err) {
            queueError = err.message;
        }
        const week = isoWeek();
        const gh = await state.github.check();
        return c.html(stewardsPage(state, queue, queueError, {
            github: gh.ok, githubDetail: gh.detail, email: emailConfigured(state.cfg, state.repo), emailTo: stewardAddresses(state.cfg, state.repo),
            model: state.agent ? state.cfg.model : undefined, spent: state.budget.spent, limit: state.budget.limit,
            contacts: relayOn(state) ? await state.contacts.check() : { ok: false, detail: "needs RESEND_API_KEY, and DRAFT_SECRET or the model key" }, knowers: state.repo.knowers.length,
            sha: state.repo.sha, built: state.lastBuild, loadErrors: state.loadErrors, log: state.log.all()[week] ?? {}, week,
        }));
    });
    app.post("/contact", async (c) => {
        const form = await c.req.parseBody();
        const mode = contactMode();
        if (String(form.website ?? ""))
            return c.html(contactPage(state, mode, { ok: "Thanks." }));
        const subject = String(form.subject ?? "").trim().slice(0, 140);
        const message = String(form.message ?? "").trim().slice(0, 4000);
        const reach = String(form.reach ?? "").trim().slice(0, 140);
        if (!subject || !message)
            return c.html(contactPage(state, mode, { error: "Subject and message are both needed." }));
        if (!state.limiter.allow("contact:" + clientIp(c)))
            return c.html(contactPage(state, mode, { error: "Too many in a row. Try again in a few minutes." }));
        try {
            if (mode === "email") {
                await emailStewards(state.cfg, state.repo, { subject: `Note from a neighbor: ${subject}`, text: `${message}\n\n${reach ? `How to reach them: ${reach}\n\n` : "They didn't leave a way to reach them.\n\n"}Sent from the contact page.`, replyTo: /@/.test(reach) ? reach : undefined });
            }
            else if (mode === "public") {
                await state.github.openIssue({ title: subject, body: `${message}\n\n${reach ? `Reach: ${reach}\n\n` : ""}_Sent from the contact page._`, labels: ["contact"] });
            }
            else {
                return c.html(contactPage(state, mode));
            }
            return c.html(contactPage(state, mode, { ok: "A steward will see it soon." }));
        }
        catch (err) {
            console.error("[contact]", err);
            return c.html(contactPage(state, mode, { error: "That didn't go through. Try again in a little while." }));
        }
    });
    /*
     * The landing page for a new neighbor: cross streets and a few picks in, a short plan out. No model
     * runs and nothing is stored. The email step sends that plan once; a neighbor's address reaches the
     * stewards only when they tick the box asking for a hello, and then only by email.
     */
    const welcomeSends = new RateLimiter(4, 60 * 60 * 1000);
    const welcomeReads = new RateLimiter(300);
    const WELCOME_CORS = { "access-control-allow-origin": "*" };
    const welcomeBase = (c) => (state.cfg.siteUrl ?? new URL(c.req.url).origin).replace(/\/$/, "");
    const picksOf = (raw) => [...new Set(raw.flatMap((v) => v.split(",")).map((v) => v.trim().toLowerCase()).filter((v) => /^[a-z0-9-]{1,40}$/.test(v)))].slice(0, 14);
    const siteName = () => state.repo.placeMd.match(/Working name:\s*\*\*(.+?)\*\*/)?.[1] ?? "Neighborhood agent";
    const placeName = () => state.repo.placeMd.match(/^#\s+(.+)$/m)?.[1] ?? "the neighborhood";
    /** The landing page's own site: a second domain pointed here, named in welcome.yml (`site.host`). */
    const hostOf = (c) => (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
    const ownSite = (c) => {
        const site = state.repo.welcome.site;
        const hosts = (Array.isArray(site?.host) ? site.host : site?.host ? [site.host] : []).map((h) => String(h).toLowerCase().replace(/^www\./, ""));
        const host = hostOf(c);
        if (!site || !host || !hosts.includes(host))
            return undefined;
        const file = (f) => (f && /^[\w.-]+\.(webp|png|jpg|svg)$/.test(f) && state.brand.has(f) ? `/brand/${f}` : undefined);
        const logo = file(site.by_logo);
        return { name: site.name ?? "Welcome", headline: site.headline, by: site.by, byUrl: site.by_url, byLogo: logo, icon: file(site.icon), touchIcon: file(site.touch_icon) ?? file(site.icon), socialImage: file(site.social_image), about: site.about, theme: site.theme, doodles: Array.isArray(site.doodles) ? site.doodles.map(String) : undefined, agentUrl: (state.cfg.siteUrl ?? "https://knowy.org").replace(/\/$/, ""), agentName: siteName(), origin: new URL(c.req.url).protocol === "http:" && /^(localhost|127\.)/.test(host) ? new URL(c.req.url).origin : `https://${host}` };
    };
    const welcomeGet = async (c) => {
        const own = ownSite(c);
        const where = (c.req.query("where") ?? "").slice(0, 200);
        const picked = picksOf(c.req.queries("i") ?? []);
        const interests = interestsFor(state.repo, state.index);
        const plan = where.trim() ? await buildPlan(state, { where, interests: picked }) : undefined;
        return c.html(welcomePage(state, interests, plan, picked, { own, canEmail: Boolean(state.cfg.email.apiKey) }), 200, { "cache-control": "no-store" });
    };
    async function sendPlan(whole, ask) {
        if (!whole.found)
            return { notFound: true };
        const picksOnly = Boolean(ask.keep?.length);
        const plan = picksOnly ? keepOnly(whole, ask.keep ?? []) : whole;
        const { email, name, hello, sender, planUrl } = ask;
        if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(email))
            return { error: "That email doesn't look right. Check it and try again.", status: 400 };
        if (!state.cfg.email.apiKey)
            return { error: "Email isn't set up here yet. Bookmark this page instead; the link holds your plan.", status: 503 };
        if (!welcomeSends.allow("welcome:" + ask.ip) || !welcomeSends.allow("welcome:" + email.toLowerCase()))
            return { error: "That's a few in a row. Try again in an hour, or bookmark this page; the link holds your plan.", status: 429 };
        try {
            await sendEmail(state.cfg, { to: email, subject: `Your first week in ${placeName().replace(/^The /, "the ")}`, text: `${name ? `Hi ${name},\n\n` : ""}${planText(plan, { siteName: sender, placeName: placeName(), planUrl, followUp: hello && emailConfigured(state.cfg, state.repo), picksOnly })}`, replyTo: stewardAddresses(state.cfg, state.repo) });
        }
        catch (err) {
            console.error("[welcome] plan email", err);
            return { error: "That didn't go through. Try again in a little while, or bookmark this page; the link holds your plan.", status: 502 };
        }
        let told = false;
        if (hello && emailConfigured(state.cfg, state.repo)) {
            try {
                await emailStewards(state.cfg, state.repo, {
                    subject: `A new neighbor near ${plan.label} would like a hello`,
                    text: [
                        `Someone new near ${plan.label} asked ${sender} for a welcome plan and ticked the box to hear from a neighbor.`, "",
                        `Name: ${name || "(not given)"}`, `Email: ${email}`, `Near: ${plan.label}${plan.blockId ? ` (block ${plan.blockId})` : ""}`,
                        `Picked: ${plan.interests.map((i) => i.label).join(", ") || "(nothing)"}`, `Their plan: ${planUrl}`, "",
                        "Reply to this email to write to them; it goes straight to their address. One short, personal note is the whole follow-up: say hello, and if a neighbor on their block is hosting, offer to introduce them.", "",
                        `${sender} did not keep their address. It is only in this email. The email is typed, not verified.`,
                    ].join("\n"),
                    replyTo: email,
                });
                told = true;
            }
            catch (err) {
                console.error("[welcome] steward email", err);
            }
        }
        return { ok: told ? "Sent. Check your inbox. A neighbor will write to say hello." : "Sent. Check your inbox.", told };
    }
    const cleanName = (v) => String(v ?? "").replace(/[\r\n<>]/g, " ").trim().slice(0, 60);
    const welcomeSend = async (c) => {
        const own = ownSite(c);
        const base = own ? "/" : "/welcome";
        const form = await c.req.parseBody();
        const where = String(form.where ?? "").slice(0, 200);
        const picked = picksOf([String(form.i ?? "")]);
        const interests = interestsFor(state.repo, state.index);
        const plan = await buildPlan(state, { where, interests: picked });
        const page = (result) => c.html(welcomePage(state, interests, plan, picked, { own, canEmail: Boolean(state.cfg.email.apiKey), result }), 200, { "cache-control": "no-store" });
        if (!plan.found)
            return c.redirect(planHref(where, picked, base));
        if (String(form.website ?? ""))
            return page({ ok: "Sent. Check your inbox." });
        const out = await sendPlan(plan, { where, picked, email: String(form.email ?? "").trim().slice(0, 200), name: cleanName(form.name), hello: String(form.hello ?? "") === "yes", ip: clientIp(c), sender: own?.name ?? siteName(), planUrl: (own ? own.origin : siteBase(c)) + planHref(where, picked, base) });
        return "notFound" in out ? c.redirect(planHref(where, picked, base)) : page("ok" in out ? { ok: out.ok } : { error: out.error });
    };
    app.get("/welcome", welcomeGet);
    app.post("/welcome/send", welcomeSend);
    // On the welcome site's own domain the page is the front door, and nothing else of the agent's is.
    app.post("/send", (c) => (ownSite(c) ? welcomeSend(c) : c.notFound()));
    /*
     * The same plan as data, for a welcome site a place keeps in its own repo and on its own domain: that
     * site draws the page, this server reads the notes and calendars. Reading is open, like the page.
     * Sending email is not: it needs WELCOME_SITE_KEY, and it writes only as a site welcome.yml names
     * (`site.host`, `site.name`), so nobody can borrow this server to send mail under another name.
     */
    app.get("/api/welcome", async (c) => {
        if (!welcomeReads.allow(clientIp(c)))
            return c.json({ error: "Too many requests. Try again in a few minutes." }, 429, WELCOME_CORS);
        const where = (c.req.query("where") ?? "").slice(0, 200);
        const picked = picksOf(c.req.queries("i") ?? []);
        const cfg = state.repo.welcome;
        return c.json({
            place: placeName(), agent: { name: siteName(), url: welcomeBase(c) }, example: example(state), intro: cfg.intro, followUp: cfg.follow_up,
            canEmail: Boolean(state.cfg.email.apiKey && state.cfg.welcomeSiteKey),
            interests: interestsFor(state.repo, state.index).map((i) => ({ id: i.id, label: i.label, size: i.size })), picked,
            plan: where.trim() ? await buildPlan(state, { where, interests: picked }) : undefined,
        }, 200, { ...WELCOME_CORS, "cache-control": "no-store" });
    });
    app.post("/api/welcome/send", async (c) => {
        const key = state.cfg.welcomeSiteKey;
        const given = Buffer.from((c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""));
        if (!key || given.length !== Buffer.byteLength(key) || !timingSafeEqual(given, Buffer.from(key)))
            return c.json({ error: "Not allowed." }, 401);
        const site = state.repo.welcome.site;
        const host = [site?.host].flat().map((h) => String(h ?? "").toLowerCase().replace(/^www\./, "")).find((h) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h));
        if (!site || !host)
            return c.json({ error: "No welcome site is named in welcome.yml." }, 404);
        const body = (await c.req.json().catch(() => ({})));
        const where = String(body.where ?? "").slice(0, 200);
        const picked = picksOf([body.i].flat().map((v) => String(v ?? "")));
        const plan = await buildPlan(state, { where, interests: picked });
        const keep = [...new Set([body.keep].flat().map((v) => String(v ?? "")).filter((v) => /^[egcns]-[a-z0-9-]{1,48}$/.test(v)))].slice(0, 80);
        const out = await sendPlan(plan, { where, picked, keep, email: String(body.email ?? "").trim().slice(0, 200), name: cleanName(body.name), hello: body.hello === true, ip: String(body.ip ?? "").slice(0, 60) || "welcome-site", sender: site.name ?? "Welcome", planUrl: `https://${host}${planHref(where, picked, "/")}` });
        if ("notFound" in out)
            return c.json({ error: "Those cross streets aren't on the map." }, 404);
        return "ok" in out ? c.json({ ok: out.ok, told: out.told }) : c.json({ error: out.error }, out.status);
    });
    /* The place pack: the neighborhood's public data for other tools (see src/place/pack.ts). */
    const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id, accept", "access-control-max-age": "86400" };
    const packReads = new RateLimiter(300);
    const packWrites = new RateLimiter(5, 60 * 60 * 1000);
    const siteBase = (c) => (state.cfg.siteUrl ?? new URL(c.req.url).origin).replace(/\/$/, "");
    for (const p of ["/place.json", "/mcp", "/block.json"])
        app.options(p, (c) => c.body(null, 204, CORS));
    app.get("/place.json", async (c) => c.json(await placePack(state, siteBase(c)), 200, { ...CORS, "cache-control": "public, max-age=300" }));
    // The place's public records as plain JSON, for apps built for the place: a calendar, a directory, a search box.
    app.get("/records.json", async (c) => {
        if (!packReads.allow(clientIp(c)))
            return c.json({ error: "Too many requests. Try again in a few minutes." }, 429, CORS);
        const out = await recordsJson(state, { q: c.req.query("q"), kind: c.req.query("kind") ?? c.req.query("kinds"), upcoming: c.req.query("upcoming"), on: c.req.query("on"), limit: c.req.query("limit") });
        return "error" in out ? c.json(out, 400, CORS) : c.json(out, 200, { ...CORS, "cache-control": "public, max-age=300" });
    });
    // One block, as data: what the notes hold about it and what is pinned nearby. For maps and other tools.
    app.get("/block.json", async (c) => {
        if (!packReads.allow(clientIp(c)))
            return c.json({ error: "Too many requests. Try again in a few minutes." }, 429, CORS);
        const where = (c.req.query("where") ?? c.req.query("id") ?? "").slice(0, 200);
        if (!where) {
            const ex = blockExamples(state);
            return c.json({ error: `Give ?where= a block id, 'lat,lng', a block ('${ex.block}') or a corner ('${ex.corner}').`, blocks: state.repo.blocks.length }, 400, CORS);
        }
        const looked = aboutBlock(state.repo, where);
        const about = blockJson(looked, state.repo.blocksSources, looked.resolved.lat !== undefined ? await sweepingForBlocks(state.repo, lookedUp(looked)) : []);
        return c.json(about, about.found ? 200 : 404, { ...CORS, "cache-control": "public, max-age=300" });
    });
    app.get("/mcp", (c) => c.json({ name: "knowy-place-pack", version: PACK_VERSION, transport: "POST JSON-RPC 2.0 here (initialize, tools/list, tools/call). No auth.", tools: mcpTools(state).map((t) => t.name), about: `${siteBase(c)}/place.json` }, 200, CORS));
    app.post("/mcp", async (c) => {
        if (!packReads.allow(clientIp(c)))
            return c.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a few minutes." } }, 429, CORS);
        let body;
        try {
            body = await c.req.json();
        }
        catch {
            return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400, CORS);
        }
        const deps = { state, base: siteBase(c), send: (d) => sendToStewards(d), allowWrite: () => packWrites.allow(clientIp(c)) };
        if (Array.isArray(body)) {
            const out = (await Promise.all(body.slice(0, 20).map((m) => handleRpc(m, deps)))).filter(Boolean);
            return out.length ? c.json(out, 200, CORS) : c.body(null, 202, CORS);
        }
        const res = await handleRpc(body, deps);
        return res ? c.json(res, 200, CORS) : c.body(null, 202, CORS);
    });
    // "Near me": the browser sends a point once, we answer with the block it falls on, and the browser
    // keeps only that block. The point is in the request body, not the address, and is never stored or logged.
    app.post("/api/near", async (c) => {
        if (!packReads.allow(clientIp(c)))
            return c.json({ found: false, error: "Too many requests. Try again in a few minutes." }, 429);
        let body;
        try {
            body = await c.req.json();
        }
        catch {
            return c.json({ found: false }, 400);
        }
        const lat = Number(body.lat), lng = Number(body.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
            return c.json({ found: false }, 400);
        const r = resolveWhere(state.repo.blocks, `${lat.toFixed(6)},${lng.toFixed(6)}`);
        const b = r.status === "point" ? r.blocks[0] : undefined;
        return c.json(b ? { found: true, id: b.id, label: b.name } : { found: false }, 200, { "cache-control": "no-store" });
    });
    app.get("/api/vitals", async (c) => c.json(await safeVitals()));
    app.get("/api/sources", (c) => c.json(state.statuses));
    app.post("/api/chat", async (c) => {
        if (!state.agent)
            return c.json({ error: "The model isn't configured on this server." }, 503);
        if (!state.limiter.allow(clientIp(c)))
            return c.json({ error: "Easy there. Twenty messages every ten minutes per person, so there's room for everyone." }, 429);
        if (!state.budget.canSpend())
            return c.json({ error: RESTING }, 503);
        let body;
        try {
            body = await c.req.json();
        }
        catch {
            return c.json({ error: "Bad request." }, 400);
        }
        const messages = (body.messages ?? []).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
        if (!messages.length || messages[messages.length - 1].role !== "user")
            return c.json({ error: "Say something first." }, 400);
        return streamSSE(c, async (stream) => {
            const send = (event, data) => stream.writeSSE({ event, data: JSON.stringify(data) });
            try {
                // The block the neighbor chose to share, by id. Checked against the grid; anything else is ignored.
                const near = typeof body.near === "string" ? state.repo.blocks.find((b) => b.id === body.near) : undefined;
                const result = await state.agent.respond(messages, { repo: state.repo, index: state.index, log: state.log, relay: relayOn(state), near }, {
                    onText: (d) => void send("text", d),
                    onTool: (name) => void send("tool", name),
                    onAsk: (a) => void send("ask", askCard(a)),
                    onDraft: (d) => void send("draft", { id: d.id, kind: d.kind, summary: d.summary, token: signDraft(d) }),
                });
                await send("done", { tools: result.tools_used });
                const question = messages[messages.length - 1].content;
                classify(state.classifier, state.cfg.classifyModel, question, result.text, state.repo.profile?.topics)
                    .then((cls) => state.log.add(cls.topic, cls.referral, cls.dont_know, undefined, state.repo.profile?.topics))
                    .catch(() => undefined);
            }
            catch (err) {
                console.error("[chat]", err);
                await send("error", "Something went wrong on my side. Try again in a moment.");
            }
        });
    });
    app.post("/api/confirm", async (c) => {
        let body;
        try {
            body = await c.req.json();
        }
        catch {
            return c.json({ error: "Bad request." }, 400);
        }
        const draft = drafts.get(String(body.draft_id ?? "")) ?? verifyDraft(body.token);
        if (!draft)
            return c.json({ error: "That draft expired. Ask again and I'll redraft it." }, 404);
        if (!state.limiter.allow("confirm:" + clientIp(c)))
            return c.json({ error: "Too many in a row. Try again in a few minutes." }, 429);
        if (await sendToStewards(draft)) {
            drafts.delete(draft.id);
            return c.json({ ok: true });
        }
        return c.json({ error: "I couldn't reach the stewards just now. Try again in a little while, or write to them on the contact page." });
    });
    /** The sources page form: suggest a link or upload a file for Knowy to read. */
    app.post("/suggest", async (c) => {
        const mode = contactMode();
        const page = async (result) => c.html(sourcesPage(state, await safeVitals(), { mode, pending: await pendingFor("source"), result }));
        let form;
        try {
            form = (await c.req.parseBody());
        }
        catch {
            return page({ error: "That didn't come through. If you attached a file, it may be too big (4 MB at most)." });
        }
        if (String(form.website ?? ""))
            return page({ ok: "Thanks." });
        if (!state.limiter.allow("suggest:" + clientIp(c)))
            return page({ error: "Too many in a row. Try again in a few minutes." });
        const url = String(form.url ?? "").trim().slice(0, 500);
        const what = String(form.what ?? "").trim().slice(0, 2000);
        const upload = form.file instanceof File && form.file.size > 0 ? form.file : undefined;
        if (!url && !upload)
            return page({ error: "Add a link or a file." });
        if (url && !/^(https?|webcal):\/\//i.test(url))
            return page({ error: "The link should start with https://." });
        if (!what)
            return page({ error: "Say a little about what it is." });
        let attachment;
        if (upload) {
            if (mode !== "email")
                return page({ error: "Files can't be sent from here yet. Share a link instead." });
            if (upload.size > MAX_UPLOAD_BYTES)
                return page({ error: "That file is too big (4 MB at most). Share a link instead." });
            if (!ALLOWED_UPLOAD.test(upload.name))
                return page({ error: "That kind of file can't be sent. A PDF, Word doc, spreadsheet, CSV, or text file works." });
            attachment = { filename: upload.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120), content: Buffer.from(await upload.arrayBuffer()) };
        }
        const draft = makeDraft({
            kind: "source",
            ask: `${what}${url ? ` (${url})` : ""}`,
            fields: { url, file: attachment?.filename, title: String(form.title ?? "").trim().slice(0, 120), what, kept_by: String(form.kept_by ?? "").trim().slice(0, 200), ok_to_share: String(form.ok_to_share ?? "").trim().slice(0, 80), updates: String(form.updates ?? "").trim().slice(0, 80), suggested_by: String(form.reach ?? "").trim() ? "a neighbor (left a way to reach them)" : "a neighbor" },
        });
        const reach = String(form.reach ?? "").trim().slice(0, 140);
        if (await sendToStewards(draft, attachment, reach))
            return page({ ok: "Thank you. A steward will look at it and decide how Knowy should use it." });
        return page({ error: "That didn't go through. Try again in a little while, or write to the stewards on the contact page." });
    });
    /**
     * Neighbors only ever hear "sent". Stewards get a pull request when GitHub is connected, and an
     * email either way; without the pull request, the email carries everything plus a one-click add.
     * Uploaded files and contact details travel by email only, never into the public repo.
     */
    async function sendToStewards(draft, attachment, reach) {
        if (draft.kind === "contribution")
            return sendContribution(draft);
        let prUrl;
        let prError;
        if (state.github.configured) {
            try {
                prUrl = (await state.github.openPr({ path: draft.path, content: draft.content, title: draft.title, body: draft.body, labels: draft.labels, base: state.cfg.dataRepoBranch })).url;
            }
            catch (err) {
                prError = err.message;
                console.error("[send] pull request", err);
            }
        }
        let emailed = false;
        if (emailConfigured(state.cfg, state.repo)) {
            const addUrl = `${state.github.repoUrl}/new/${state.cfg.dataRepoBranch}?filename=${encodeURIComponent(draft.path)}&value=${encodeURIComponent(draft.content)}`;
            const noun = { event: "New event", correction: "Correction", proposal: "Proposal", source: "Suggested source", knowledge: "Something to share", knower: "An offer to be asked", contribution: "Contribution" }[draft.kind];
            const lines = [
                `A neighbor sent this through Knowy.`, "", ...draft.summary.map(([k, v]) => `${k}: ${v}`), "", `In their words: ${draft.ask}`,
                ...(reach ? ["", `How to reach them (not stored anywhere public): ${reach}`] : []),
                ...(attachment ? ["", `Attached: ${attachment.filename}. It's only in this email.`] : []),
                ...(draft.hint ? ["", `How to bring it in: ${draft.hint}`] : []),
                "", prUrl ? `Review and merge: ${prUrl}` : `GitHub action needed. ${prError ? `The pull request couldn't be opened (${prError}).` : "The GitHub App isn't connected, so no pull request was opened."} Add it in one click (opens GitHub with the file filled in): ${addUrl}`,
                "", "The file:", `${draft.path}`, "", draft.content,
            ];
            try {
                await emailStewards(state.cfg, state.repo, { subject: `${noun} from a neighbor: ${draft.title.replace(/^(Event|Correction|Proposal|Source|Knowledge|Neighbor to ask):\s*/, "")}${prUrl ? "" : " (GitHub action needed)"}`, text: lines.join("\n"), replyTo: reach && /@/.test(reach) ? reach : undefined, attachments: attachment ? [attachment] : undefined }, state.mail);
                emailed = true;
            }
            catch (err) {
                console.error("[send] email", err);
            }
        }
        return Boolean(prUrl || emailed);
    }
    /**
     * A contribution to a shared library goes to that library's own review queue (agent.yml
     * `contribute.url`), as the JSON the draft carries. The queue's stewards are told by the queue.
     */
    async function sendContribution(draft) {
        const url = state.repo.profile?.contribute?.url;
        if (!url || !/^https:\/\//.test(url))
            return false;
        try {
            const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: draft.content, signal: AbortSignal.timeout(20_000) });
            if (!res.ok)
                console.error("[send] contribution", res.status, (await res.text()).slice(0, 300));
            return res.ok;
        }
        catch (err) {
            console.error("[send] contribution", err);
            return false;
        }
    }
    registerCommons(app, state, { clientIp, siteBase, sendToStewards: (d) => sendToStewards(d), canSend: () => contactMode() !== "none" });
    /** GitHub webhook: rebuild when the data repo's branch moves. */
    app.post("/api/webhook/github", async (c) => {
        const raw = await c.req.text();
        const secret = state.cfg.github.webhookSecret;
        if (secret && !verifyWebhook(secret, raw, c.req.header("x-hub-signature-256")))
            return c.text("bad signature", 401);
        if (!secret && c.req.header("x-hub-signature-256"))
            return c.text("no secret configured", 401);
        state.rebuild().catch(() => undefined);
        return c.json({ ok: true });
    });
    async function safeVitals() {
        try {
            return await getVitalSigns(state.repo);
        }
        catch {
            return [];
        }
    }
    async function pendingFor(label) {
        try {
            return (await cachedPrs(label)).map((p) => ({ title: p.title, created_at: p.created_at }));
        }
        catch {
            return [];
        }
    }
    const prCache = new Map();
    async function cachedPrs(label) {
        const hit = prCache.get(label);
        if (hit && Date.now() - hit.at < 5 * 60_000)
            return hit.list;
        const list = await state.github.listPrs("open", label);
        prCache.set(label, { at: Date.now(), list });
        return list;
    }
    return app;
}
//# sourceMappingURL=app.js.map