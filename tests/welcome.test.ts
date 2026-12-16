import { describe, expect, it } from "vitest";
import { FIXTURE, loadFixture, tmpCache } from "./helpers.js";
import { buildPlan, interestsFor, keepOnly, planKeys, planText, type WelcomePlan } from "../src/welcome/plan.js";

describe("the landing page for a new neighbor", () => {
  it("makes bubbles from the notes' own groups when the place wrote no settings", async () => {
    const { repo, index } = await loadFixture();
    expect(repo.welcome.interests ?? []).toEqual([]);
    const bubbles = interestsFor(repo, index);
    for (const b of bubbles) { expect(b.id).toMatch(/^[a-z0-9-]+$/); expect(b.groups?.length).toBeGreaterThan(0); }
  });

  it("builds a plan from a block, and says so plainly when it can't place the streets", async () => {
    const { repo, index } = await loadFixture();
    const lost = await buildPlan({ repo, index }, { where: "Nowhere Street and Nothing Avenue" });
    expect(lost.found).toBe(false);
    if (!repo.blocks.length) return;
    const b = repo.blocks[0];
    const picked = interestsFor(repo, index).slice(0, 1).map((i) => i.id);
    const plan = await buildPlan({ repo, index }, { where: b.id, interests: picked });
    expect(plan.found).toBe(true);
    expect(plan.label).toBe(b.name);
    expect(plan.interests.map((i) => i.id)).toEqual(picked);
    const text = planText(plan, { siteName: "Agent", placeName: "Elsewhere", planUrl: "https://x.org/welcome?where=a", followUp: false });
    expect(text).toContain("https://x.org/welcome?where=a");
    expect(text).toContain("did not keep your address");
    expect(text).toContain("nobody will write");

    // A group's chat link shows only when the place wrote one, and only an https link.
    expect(plan.chats).toEqual([]);
    const withChat = { ...repo, doors: [{ group: "Dog Walkers", moments: ["new-to-neighborhood"], what: "Morning walks.", chat: "https://chat.example.org/invite/abc" }, { group: "Bad Link", moments: ["new-to-neighborhood"], chat: "javascript:alert(1)" }] };
    const chatty = await buildPlan({ repo: withChat, index }, { where: b.id });
    expect(chatty.chats.map((g) => g.name)).toEqual(["Dog Walkers"]);
    expect(planText(chatty, { siteName: "Agent", placeName: "Elsewhere", planUrl: "https://x.org/welcome", followUp: true })).toContain("https://chat.example.org/invite/abc");
  });

  it("serves the page, sends the plan once, and tells stewards only when the box is ticked", async () => {
    const { AppState } = await import("../src/state.js");
    const { createApp } = await import("../src/app.js");
    const cfg = { ...(await import("../src/config.js")).loadConfig(), dataRepo: FIXTURE, cacheDir: await tmpCache() };
    const state = new AppState({ ...cfg, siteUrl: "https://example.org", email: { apiKey: "re_test", from: "Agent <a@example.org>", to: ["steward@example.org"] } });
    await state.rebuild();
    const app = createApp(state);
    const form = await app.request("/welcome");
    expect(form.status).toBe(200);
    expect(await form.text()).toContain('name="where"');
    if (!state.repo.blocks.length) return;
    const where = state.repo.blocks[0].id;

    // On the page's own domain it is the front door, under its own name, with a club to join first.
    state.repo.welcome.site = { host: ["welcome.example"], name: "Elsewhere Welcome", by: "Elsewhere Club", by_url: "https://club.example" };
    state.repo.welcome.join = { title: "Join the club", text: "Free.", url: "https://club.example/join" };
    const front = await (await app.request("/", { headers: { host: "www.welcome.example" } })).text();
    expect(front).toContain("Elsewhere Welcome");
    expect(front).toContain("a service of the Elsewhere Club");
    expect(front).toContain('<form method="get" action="/"');
    expect(front).not.toContain('id="menu"');
    // Its own tab icon and link preview, when the place's brand folder has them; never the agent's.
    expect(front).not.toContain('href="/favicon.png"');
    const anyBrand = [...state.brand].find((f) => /\.(png|jpg)$/.test(f));
    if (anyBrand) {
      state.repo.welcome.site = { ...state.repo.welcome.site, icon: anyBrand, social_image: anyBrand, touch_icon: "../nope.png" };
      const branded = await (await app.request("/", { headers: { host: "welcome.example" } })).text();
      expect(branded).toContain(`<link rel="icon" href="/brand/${anyBrand}"`);
      expect(branded).toContain(`<meta property="og:image" content="https://welcome.example/brand/${anyBrand}">`);
      expect(branded).toContain(`<link rel="apple-touch-icon" href="/brand/${anyBrand}">`);
      expect((await app.request("/favicon.ico", { headers: { host: "welcome.example" } })).status).toBe(200);
    }
    const ownPlan = await (await app.request(`/?where=${encodeURIComponent(where)}`, { headers: { host: "welcome.example" } })).text();
    expect(ownPlan).toContain('href="https://club.example/join"');
    expect(ownPlan).toContain('action="/send#send"');
    expect(ownPlan).toContain('href="https://example.org/"');
    expect(await (await app.request("/")).text()).not.toContain("Elsewhere Welcome");
    expect((await app.request("/send", { method: "POST" })).status).toBe(404);
    const page = await (await app.request(`/welcome?where=${encodeURIComponent(where)}`)).text();
    expect(page).toContain("Your plan");
    expect(page).toContain('action="/welcome/send#send"');
    expect(page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ")).not.toMatch(/pull request|GitHub|\.ya?ml\b/i);

    const sent: Array<{ to: string | string[]; subject: string; text: string; reply_to?: string | string[] }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).startsWith("https://api.resend.com/emails")) { sent.push(JSON.parse(String(init?.body))); return new Response("{}", { status: 200 }); }
      return realFetch(url as never, init);
    }) as typeof fetch;
    try {
      const post = (fields: Record<string, string>, ip: string) => app.request("/welcome/send", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip }, body: new URLSearchParams({ where, i: "", ...fields }).toString() });
      const quiet = await (await post({ email: "new@example.com" }, "1.1.1.1")).text();
      expect(quiet).toContain("Sent. Check your inbox.");
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe("new@example.com");
      expect(sent[0].text).toContain("https://example.org/welcome?where=");

      const hello = await (await post({ email: "hi@example.com", name: "Sam", hello: "yes" }, "2.2.2.2")).text();
      expect(hello).toContain("A neighbor will write to say hello");
      expect(sent).toHaveLength(3);
      expect(sent[2].to).toEqual(["steward@example.org"]);
      expect(sent[2].reply_to).toBe("hi@example.com");
      expect(sent[2].text).toContain("did not keep their address");

      const bad = await (await post({ email: "not-an-email" }, "3.3.3.3")).text();
      expect(bad).toContain("doesn't look right");
      const bot = await post({ email: "bot@example.com", website: "http://spam" }, "4.4.4.4");
      expect(await bot.text()).toContain("Sent.");
      expect(sent).toHaveLength(3);

      // The same plan as data, for a welcome site kept in its own repo. Reading is open; sending needs the shared key.
      const data = await (await app.request(`/api/welcome?where=${encodeURIComponent(where)}`)).json() as { place: string; example: string; interests: Array<{ id: string; label: string }>; plan?: { found: boolean; label: string } };
      expect(data.plan?.found).toBe(true);
      expect(Array.isArray(data.interests)).toBe(true);
      expect(JSON.stringify(data.interests)).not.toContain("search");
      expect((await (await app.request("/api/welcome")).json() as { plan?: unknown }).plan).toBeUndefined();
      const api = (key: string | undefined, body: Record<string, unknown>) => app.request("/api/welcome/send", { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ where, ...body }) });
      expect((await api("anything", { email: "api@example.com" })).status).toBe(401);
      state.cfg.welcomeSiteKey = "test-key";
      expect((await api(undefined, { email: "api@example.com" })).status).toBe(401);
      expect((await api("wrong-key", { email: "api@example.com" })).status).toBe(401);
      const viaApi = await api("test-key", { email: "api@example.com", name: "Lee", hello: true, ip: "5.5.5.5" });
      expect(viaApi.status).toBe(200);
      expect(((await viaApi.json()) as { told: boolean }).told).toBe(true);
      expect(sent).toHaveLength(5);
      expect(sent[3].to).toBe("api@example.com");
      expect(sent[3].text).toContain("https://welcome.example/?where=");
      expect(sent[4].text).toContain("asked Elsewhere Welcome for a welcome plan");
      // Only the lines a neighbor picked: the email carries those and says so.
      const whole = ((await (await app.request(`/api/welcome?where=${encodeURIComponent(where)}`)).json()) as { plan: WelcomePlan }).plan;
      const spot = whole.hangouts[0];
      if (spot) {
        const some = await api("test-key", { email: "picks@example.com", keep: [planKeys.spot(spot), "not a key"] });
        expect(some.status).toBe(200);
        const text = sent[sent.length - 1].text;
        expect(text).toContain("Here is what you picked");
        expect(text).toContain(spot.name);
        for (const other of whole.hangouts.slice(1)) expect(text).not.toContain(`- ${other.name}`);
        expect(text).not.toContain("HISTORY AROUND YOUR CORNER");
      }
      expect((await api("test-key", { email: "nope" })).status).toBe(400);
      expect((await api("test-key", { where: "nowhere at all", email: "api2@example.com" })).status).toBe(404);
    } finally { globalThis.fetch = realFetch; }
  });
});

describe("keeping only what a neighbor picked", () => {
  it("drops every line that wasn't picked and leaves the welcome itself", () => {
    const g = (name: string) => ({ name, what: "A group." });
    const plan = { asked: "x", found: true, label: "X", about: ["About."], sweeping: ["Tue"], special: [], photos: [], history: [{ title: "Old Story", text: "t" }, { title: "Other", text: "t" }], chats: [{ ...g("Chatty"), chat: "https://example.org/c" }], today: [{ title: "Potluck", when: "6pm", url: "u", source: "s" }], tomorrow: [], week: [{ title: "Potluck", when: "Thu 6pm", url: "u", source: "s" }], hangouts: [{ name: "Cafe", what: "w" }], picks: [], first: g("Club"), interests: [{ id: "a", label: "A", groups: [g("Dawn"), g("Dusk")], events: [] }], doors: [g("Door")], join: { title: "Join", text: "t", url: "https://example.org", linkLabel: "Join" } } as WelcomePlan;
    const kept = keepOnly(plan, [planKeys.note(plan.history[0]), planKeys.event(plan.week[0]), planKeys.group(g("Dusk"))]);
    expect(kept.history.map((n) => n.title)).toEqual(["Old Story"]);
    expect(kept.today).toEqual([]);
    expect(kept.week).toHaveLength(1);
    expect(kept.interests[0].groups.map((x) => x.name)).toEqual(["Dusk"]);
    expect(kept.first).toBeUndefined();
    expect(kept.chats).toEqual([]);
    expect(kept.join?.title).toBe("Join");
    expect(planKeys.group(g("Sunset Social Club!"))).toBe("g-sunset-social-club");
  });
});
