// Discover: the hand-picked list, Royal Road's lists read from hand-made
// pages (test/fixtures/discover/), and the place itself in a phone-sized
// browser with the phone's fetch stood in for. `node test/discover.test.js`.
// Needs Playwright, like ui.test.js.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

function playwright() {
  const tries = ["playwright", "/opt/node-tools/node_modules/playwright"];
  if (process.env.PLAYWRIGHT_MODULE) tries.unshift(process.env.PLAYWRIGHT_MODULE);
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  return null;
}
const pw = playwright();
if (!pw) {
  console.log("  skip - Playwright isn't installed here (set PLAYWRIGHT_MODULE to its path)");
  process.exit(0);
}

// fetch and Chromium refuse some ports (5060, 6000, 6566, 6665 to 6669...): keep them out of the range.
const PORT = 7600 + Math.floor(Math.random() * 500);
const ROOT = "http://localhost:" + PORT + "/";
const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", "discover", name), "utf8");
const SOURCE = fs.readFileSync(path.join(__dirname, "..", "src", "discover-list.js"), "utf8");

let passed = 0;
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + String(e.message).split("\n").slice(0, 4).join("\n    ")); process.exitCode = 1; }
}

function startServer() {
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => fetch(ROOT).then(() => resolve(child), () => (Date.now() - t0 > 5000 ? reject(new Error("server didn't start")) : setTimeout(poll, 100)));
    poll();
  });
}

// A phone: page fetches answered from the fixtures (Royal Road) instead
// of the network, as CapacitorHttp would.
async function phone(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await ctx.route((u) => !u.href.startsWith(ROOT), (r) => r.fulfill({ status: 404, body: "" }));
  const p = await ctx.newPage();
  await p.goto(ROOT);
  await p.waitForFunction(() => window.Waypage && window.Waypage.discover && typeof goPlace === "function");
  await p.evaluate(([list, search]) => {
    const P = window.Waypage.platform;
    Object.defineProperty(P, "canFetchPages", { get: () => true });
    Object.defineProperty(P, "canReadPages", { get: () => true, configurable: true });
    window.asked = [];
    P.fetchText = async (url) => {
      window.asked.push(url);
      return { status: 200, url, text: /search\?title=/.test(url) ? search : list };
    };
  }, [fixture("rr-list.html"), fixture("rr-bare.html")]);
  return { ctx, p };
}

(async () => {
  const server = await startServer();
  const browser = await pw.chromium.launch();
  try {
    await test("the hand-picked list is strict JSON between its markers, and every entry is whole", async () => {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto(ROOT);
      await p.waitForFunction(() => window.Waypage && window.Waypage.discover);
      const got = await p.evaluate((src) => {
        const D = window.Waypage.discover;
        const parsed = D.fromSource(src), bundled = D.clean(window.Waypage.discoverList);
        return { parsed, raw: window.Waypage.discoverList.entries.length, same: JSON.stringify(parsed) === JSON.stringify(bundled) };
      }, SOURCE);
      await ctx.close();
      assert.ok(got.parsed, "fromSource read the file");
      assert.ok(got.same, "the markers hold the same list the script sets");
      assert.strictEqual(got.parsed.entries.length, got.raw, "no entry was dropped as malformed");
      const urls = new Set();
      for (const e of got.parsed.entries) {
        assert.ok(e.about, e.name + " has a line about it");
        assert.ok(!urls.has(e.url), e.name + " isn't listed twice");
        urls.add(e.url);
        if (e.kind === "newsletter") assert.ok(e.signup, e.name + " has a sign-up page");
      }
    });

    await test("Royal Road's list rows read as stories, with cover, tags, chapters and rating", async () => {
      const { ctx, p } = await phone(browser);
      const items = await p.evaluate((html) => window.Waypage.discover.parseList(html, "https://www.royalroad.com/fictions/rising-stars"), fixture("rr-list.html"));
      await ctx.close();
      assert.strictEqual(items.length, 2);
      const [a, b] = items;
      assert.strictEqual(a.title, "The Ninth Lantern");
      assert.strictEqual(a.url, "https://www.royalroad.com/fiction/101/the-ninth-lantern");
      assert.strictEqual(a.cover, "https://www.royalroad.com/img/covers/101.jpg");
      assert.deepStrictEqual(a.tags, ["LitRPG", "Progression"]);
      assert.strictEqual(a.chapters, 212);
      assert.strictEqual(a.followers, 1234);
      assert.strictEqual(a.rating, 4.72);
      assert.match(a.about, /ninth lantern/);
      assert.strictEqual(b.title, "Salt and Static", "a chapter link in the row doesn't become its title");
      assert.strictEqual(b.chapters, 64);
    });

    await test("with none of Royal Road's classes, a story is still its link and title", async () => {
      const { ctx, p } = await phone(browser);
      const items = await p.evaluate((html) => window.Waypage.discover.parseList(html, "https://www.royalroad.com/fictions/search"), fixture("rr-bare.html"));
      const ids = await p.evaluate(() => ["https://www.royalroad.com/fiction/12/x", "https://royalroad.com/fiction/12", "https://www.royalroad.com/fiction/12/x/chapter/3/y", "https://example.com/fiction/12"].map(window.Waypage.discover.isStory));
      await ctx.close();
      assert.deepStrictEqual(items.map((s) => s.title), ["Moth Season", "A Quiet Siege"]);
      assert.strictEqual(items[0].cover, "https://www.royalroad.com/c/303.png");
      assert.strictEqual(items[0].chapters, 33);
      assert.strictEqual(items[1].cover, "", "a row with no picture has no cover");
      assert.deepStrictEqual(ids, [true, true, false, false]);
    });

    await test("Discover lists sites, newsletters and Royal Road; + opens the sheet that adds it", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-book").first().waitFor();
      assert.strictEqual(await p.locator("#placeTitle").textContent(), "Discover");
      assert.ok(await p.locator("#discover .dz-row").count() > 20);
      assert.deepStrictEqual((await p.locator("#discover .section-head .overline").allTextContents()).map((t) => t.replace("›", "")), ["Sites", "Feeds", "Newsletters"]);
      assert.ok(!(await p.locator("#saveForm").isVisible()), "no field at the bottom");
      assert.strictEqual(await p.locator("#discover .dz-search input").getAttribute("placeholder"), "Search Discover");
      // A site: the Add a feed sheet, its address filled in.
      await p.locator('#discover .dz-row:has-text("Quanta Magazine") .post-save').click();
      await p.locator('#menuSheet[data-kind="addFeed"]:not([hidden])').waitFor();
      assert.strictEqual(await p.locator("#menuSheet .feed-input").inputValue(), "https://www.quantamagazine.org/feed/");
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.menu);
      // An email-only newsletter: the sign-up sheet.
      await p.locator('#discover .dz-row:has-text("Money Stuff") .post-save').click();
      await p.locator('#menuSheet[data-kind="signup"]:not([hidden])').waitFor();
      assert.match(await p.locator("#menuSheet").textContent(), /Comes by email only/);
      assert.strictEqual(await p.locator('#menuSheet .chip.on').textContent(), "New address", "a new address is picked first");
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.menu);
      // A story: its sheet, then Save opens its chapters to check.
      await p.locator('#discover .dz-book:has-text("The Ninth Lantern")').click();
      await p.locator('#menuSheet[data-kind="story"]:not([hidden])').waitFor();
      const sheet = await p.locator("#menuSheet").textContent();
      assert.match(sheet, /212 chapters/);
      assert.doesNotMatch(sheet, /Save as a collection/);
      await ctx.close();
    });

    await test("a story's Save asks: a collection or series (picked on Save with options), or one EPUB file that's in no collection", async () => {
      const { ctx, p } = await phone(browser);
      p.errors = [];
      p.on("pageerror", (e) => p.errors.push(e.message));
      await p.evaluate(() => {
        const S = Waypage.save;
        S.findChapters = async (url) => ({ title: "The Ninth Lantern", links: [1, 2, 3].map((n) => url.replace(/\/?$/, "/chapter/" + n + "/c" + n)) });
        S.save = async (url) => {
          const n = /chapter\/(\d+)/.exec(url)[1], id = "ch" + n + "-" + Math.random().toString(36).slice(2, 7);
          const meta = { id, url, title: "Chapter " + n, site: "Royal Road", savedAt: Date.now(), words: 3 };
          await Waypage.store.writePage(id, '<!doctype html><html lang="en"><body><div class="co-body"><p>Chapter ' + n + " text.</p></div></body></html>", meta);
          return meta;
        };
        Waypage.platform.saveLinked = async () => ({ saved: null, ref: null });
        goPlace("discover");
      });
      const openSave = async () => {
        await p.locator('#discover .dz-book:has-text("The Ninth Lantern")').click();
        await p.locator('#menuSheet[data-kind="story"]:not([hidden])').waitFor();
        await p.locator("#menuSheet .btn-primary", { hasText: /^Save$/ }).click();
        await p.locator('#menuSheet[data-kind="saveStory"]:not([hidden])').waitFor();
      };
      await openSave();
      const pick = p.locator("#menuSheet .pick-row", { hasText: "Save as" }).locator(".dropdown-btn");
      assert.match(await pick.textContent(), /Collection or series/, "clips at first");
      assert.strictEqual(await p.evaluate(() => { const r = dzWhereRow(() => "app", () => {}); r.hidden = true; document.body.append(r); const d = getComputedStyle(r).display; r.remove(); return d; }), "none", "a hidden Save in row doesn't show");
      await pick.click();
      assert.deepStrictEqual((await p.locator('[role="option"]').allTextContents()).map((x) => x.trim()), ["Collection or series", "EPUB file"]);
      await p.locator('[role="option"]', { hasText: /^Collection or series$/ }).last().click();
      await p.locator("#menuSheet .btn-primary", { hasText: /^Save$/ }).click();
      await p.locator("#batchView .batch-links").waitFor();
      assert.strictEqual(await p.locator("#batchView .batch-folder .dropdown-btn").textContent(), "New collection…");
      await p.locator("#batchView .batch-folder .dropdown-btn").click();
      const opts = (await p.locator('[role="option"]').allTextContents()).map((x) => x.trim());
      assert.deepStrictEqual(opts.slice(-2), ["New collection…", "New series…"], opts.join(", "));
      await p.locator('[role="option"]', { hasText: /^New series…$/ }).last().click();
      await p.locator("#batchView .batch-go").click();
      await p.waitForFunction(() => state.pages.filter((x) => x.folder === "The Ninth Lantern").length === 3 && isSeriesFolder("The Ninth Lantern"), null, { timeout: 15000 });
      // As one book: nothing in a collection, one EPUB file in Files.
      await p.evaluate(() => { state.pages.length = 0; goPlace("discover"); });
      await openSave();
      await pick.click();
      await p.locator('[role="option"]', { hasText: /^EPUB file$/ }).last().click();
      await p.locator("#menuSheet .btn-primary", { hasText: /^Save$/ }).click();
      await p.waitForFunction(() => state.pages.length === 1, null, { timeout: 20000 });
      const got = await p.evaluate(() => ({ kind: state.pages[0].file && state.pages[0].file.name, folder: state.pages[0].folder || null, title: state.pages[0].title }));
      assert.match(got.kind || "", /\.epub$/, JSON.stringify(got));
      assert.strictEqual(got.folder, null, "in no collection");
      assert.deepStrictEqual(p.errors, [], p.errors.join(" | "));
      await ctx.close();
    });

    await test("a following site says so; chips narrow the list; the top field searches what's shown", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(() => {
        feeds.push({ url: "https://aeon.co/feed.rss", title: "Aeon", link: "https://aeon.co/", days: 7, mode: "show", items: [] });
        goPlace("discover");
      });
      await p.locator("#discover .dz-row").first().waitFor();
      assert.match(await p.locator('#discover .dz-row:has-text("Aeon")').textContent(), /Following/);
      await p.locator('#discover .chip:has-text("Newsletters")').click();
      assert.strictEqual(await p.locator("#discover .dz-book").count(), 0, "no stories under Newsletters");
      assert.ok(await p.locator('#discover .dz-row:has-text("Quanta")').count() === 0);
      assert.ok(await p.locator('#discover .dz-row:has-text("Slow Boring")').count() === 0, "a newsletter with a feed is under Feeds, not Newsletters");
      assert.ok(await p.locator('#discover .dz-row:has-text("Money Stuff")').count() === 1);
      await p.locator('#discover .chip:has-text("Feeds")').click();
      assert.ok(await p.locator('#discover .dz-row:has-text("Quanta")').count() === 1);
      assert.deepStrictEqual(await p.locator("#discover .chip").allTextContents(), ["All", "Sites", "Feeds", "Newsletters"]);
      // Under Feeds the field narrows the feeds as you type.
      await p.fill("#discover .dz-search input", "quanta");
      assert.strictEqual(await p.locator("#discover .dz-row").count(), 1);
      assert.strictEqual(await p.locator("#discover .dz-search input").getAttribute("placeholder"), "Search feeds");
      // Under All, Enter asks Royal Road too.
      await p.locator('#discover .chip:has-text("All")').click();
      await p.fill("#discover .dz-search input", "moth");
      await p.press("#discover .dz-search input", "Enter");
      await p.locator('#discover .section-head:has-text("Royal Road · moth")').waitFor();
      assert.ok((await p.evaluate(() => window.asked)).some((u) => u.endsWith("/fictions/search?title=moth")));
      assert.strictEqual(await p.locator("#discover .dz-book").count(), 2);
      await ctx.close();
    });

    await test("when Royal Road's page has no stories, Discover says why and shows no stray text", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(() => { Waypage.platform.fetchText = async (url) => ({ status: 200, url, text: "<html><head><title>Just a moment...</title></head><body></body></html>" }); goPlace("discover"); });
      await p.locator("#discover .dz-src.warn").waitFor();
      const text = await p.locator("#discover").textContent();
      await ctx.close();
      assert.ok(!/null|undefined/.test(text), "no null or undefined in the page");
      assert.match(text, /no stories were found/);
      assert.match(text, /Just a moment/);
    });

    await test("turned away by Cloudflare, Royal Road's list is read through the hidden browser", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate((list) => {
        const P = Waypage.platform;
        P.fetchText = async (url) => ({ status: 403, url, text: "<html><head><title>Just a moment...</title></head></html>" });
        Object.defineProperty(P, "canRender", { get: () => true, configurable: true });
        window.drawn = [];
        P.render = async (url) => { window.drawn.push(url); return { text: list, url }; };
        goPlace("discover");
      }, fixture("rr-list.html"));
      await p.locator("#discover .dz-book").first().waitFor();
      assert.strictEqual(await p.evaluate(() => window.drawn[0]), "https://www.royalroad.com/fictions/rising-stars");
      assert.strictEqual(await p.locator('#discover .dz-book:has-text("Royal Road")').count(), 2);
      await ctx.close();
    });

    await test("Royal Road's heading opens Sites: a grid with lists, genres and more pages", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-book").first().waitFor();
      await p.locator('#discover .section-link:has-text("Sites")').click();
      // Sites opens on every site as a tile, grouped by kind.
      assert.deepStrictEqual((await p.locator("#discover .section-head .overline").allTextContents()), ["Web fiction", "Fan fiction", "Comics", "Libraries"]);
      await p.locator('#discover [data-key="site:rr"]').click();
      await p.locator("#discover .dz-grid .dz-book").first().waitFor();
      assert.strictEqual(await p.locator("#discover .dz-site-head h2").textContent(), "Royal Road");
      // A site's page has the room: the Discover chips step aside until Back.
      assert.ok(await p.locator("#discover .feed-chips").isHidden());
      assert.strictEqual(await p.locator("#discover .feed-chips .chip.on").textContent(), "Sites");
      assert.strictEqual(await p.locator("#discover .dz-row").count(), 0, "only stories under Sites");
      // Page 2 is the same fixture: nothing new, so the list says it's all.
      await p.locator("#discover .dz-more").click();
      await p.locator('#discover .footnote:has-text("all of them")').waitFor();
      let asked = await p.evaluate(() => window.asked);
      assert.ok(asked.some((u) => u === "https://www.royalroad.com/fictions/rising-stars?page=2"), asked.join(" "));
      // A genre reads Royal Road's search with that tag.
      await p.locator("#discover .dz-genre .dropdown-btn").click();
      await p.locator('[role="option"]:has-text("Horror")').click();
      await p.locator("#discover .dz-grid .dz-book").first().waitFor();
      asked = await p.evaluate(() => window.asked);
      assert.ok(asked.some((u) => /\/fictions\/search\?tagsAdd=horror&orderBy=popularity$/.test(u)), asked.join(" "));
      // FictionPress: its own lists by category.
      await p.evaluate((fp) => { const P = Waypage.platform, rr = P.fetchText; P.fetchText = async (url) => (/fictionpress/.test(url) ? (window.asked.push(url), { status: 200, url, text: fp }) : rr(url)); }, fixture("fp-list.html"));
      // Back goes to the tiles, then FictionPress.
      await p.evaluate(() => history.back());
      await p.locator("#discover .feed-chips").waitFor();
      await p.locator('#discover [data-key="site:fp"]').click();
      await p.locator('#discover .dz-grid .dz-book:has-text("The Salt Road")').waitFor();
      asked = await p.evaluate(() => window.asked);
      assert.ok(asked.some((u) => u.startsWith("https://www.fictionpress.com/fiction/Fantasy/")), asked.join(" "));
      await p.locator('#discover .dz-book:has-text("The Salt Road")').click();
      assert.match(await p.locator("#menuSheet").textContent(), /34 chapters[\s\S]*FictionPress|FictionPress[\s\S]*34 chapters/);
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.menu);
      // Web serials: the hand-picked ones, narrowed by the field.
      await p.locator("#discover .dz-back").click();
      await p.locator('#discover [data-key="site:serials"]').click();
      assert.ok(await p.locator("#discover .dz-serials .dz-row").count() >= 5);
      await p.fill("#discover .dz-search input", "katalepsis");
      assert.strictEqual(await p.locator("#discover .dz-serials .dz-row").count(), 1);
      await ctx.close();
    });

    await test("All's Sites row mixes the story sites; a web serial's whole contents page is read", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate((fp) => { const P = Waypage.platform, rr = P.fetchText; P.fetchText = async (url) => (/fictionpress/.test(url) ? { status: 200, url, text: fp } : rr(url)); goPlace("discover"); }, fixture("fp-list.html"));
      await p.locator('#discover .dz-book:has-text("FictionPress")').first().waitFor();
      const metas = await p.locator("#discover .dz-covers .dz-bm").allTextContents();
      assert.deepStrictEqual(metas.slice(0, 3).map((m) => m.split(" · ")[0]), ["Royal Road", "FictionPress", "Web serial"]);
      // Two arcs in two lists: both, in order, and not the blog's own links.
      const got = await p.evaluate(() => Waypage.discover.serialLinks('<html><head><meta property="og:site_name" content="Worm"></head><body><nav><a href="/about/">About</a></nav><div class="entry-content"><p>Arc 1</p><ul><li><a href="/2011/06/11/gestation-1-1/">1.1</a></li><li><a href="/2011/06/14/gestation-1-2/">1.2</a></li></ul><p>Arc 2</p><ul><li><a href="/2011/06/25/insinuation-2-1/">2.1</a></li><li><a href="https://parahumans.wordpress.com/2011/06/28/insinuation-2-2/#more">2.2</a></li></ul><a href="/category/stories-arcs-1-10/">Arcs</a><a href="https://twitter.com/x">Share</a></div></body></html>', "https://parahumans.wordpress.com/table-of-contents/"));
      await ctx.close();
      assert.strictEqual(got.title, "Worm");
      assert.deepStrictEqual(got.links, ["https://parahumans.wordpress.com/2011/06/11/gestation-1-1/", "https://parahumans.wordpress.com/2011/06/14/gestation-1-2/",
        "https://parahumans.wordpress.com/2011/06/25/insinuation-2-1/", "https://parahumans.wordpress.com/2011/06/28/insinuation-2-2/"]);
    });

    await test("every story site's pages read as stories", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate((f) => {
        const D = Waypage.discover, pick = (l) => l.map((s) => [s.id, s.url, s.title, s.chapters, !!s.cover, s.tags.join("/"), s.stat || ""]);
        return {
          wp: pick(D.parseWattpad(f.wp)),
          wtRank: pick(D.parseWebtoon(f.wtRank, "https://m.webtoons.com/en/ranking")),
          wtRankAction: D.parseWebtoon(f.wtRank, "https://m.webtoons.com/en/ranking", "ACTION").map((s) => s.title),
          wtGenre: D.parseWebtoon(f.wtGenre, "https://m.webtoons.com/en/genres/fantasy").map((s) => [s.title, s.about.slice(0, 12)]),
          tapas: pick(D.parseTapas(f.tapas, "https://m.tapas.io/search")),
          ao3: pick(D.parseAO3(f.ao3, "https://archiveofourown.org/works")),
          ao3By: D.parseAO3(f.ao3)[0].by,
          sh: pick(D.parseSH(f.sh, "https://www.scribblehub.com/series-ranking/")),
          ffn: pick(D.parseFFN(f.fp.replace(/fictionpress/g, "fanfiction"), "https://www.fanfiction.net/book/Harry-Potter/")),
          ids: ["https://www.wattpad.com/story/26327373-x", "https://archiveofourown.org/works/1001/chapters/9", "https://m.webtoons.com/en/fantasy/osora/list?title_no=6202",
            "https://tapas.io/series/JetDragon/info", "https://www.scribblehub.com/series/501/the-slow-tower/", "https://www.fanfiction.net/s/42/3/x"].map(D.storyId),
        };
      }, { wp: fixture("wp-search.json"), wtRank: fixture("wt-rank.html"), wtGenre: fixture("wt-genre.html"), tapas: fixture("tapas-search.html"),
        ao3: fixture("ao3-works.html"), sh: fixture("sh-list.html"), fp: fixture("fp-list.html") });
      await ctx.close();
      if (process.env.DUMP) console.log(JSON.stringify(got, null, 1));
      assert.deepStrictEqual(got.wp[0], ["wp26327373", "https://www.wattpad.com/story/26327373-the-dragon-and-the-princess", "The Dragon and the Princess", 34, true, "betrayal/complete/danger", "619K reads"]);
      assert.strictEqual(got.wp.length, 3);
      assert.deepStrictEqual(got.wtRank.map((s) => s[2]), ["Jungle Juice", "Who Made Me a Princess", got.wtRank[2][2]]);
      assert.deepStrictEqual(got.wtRank[0].slice(0, 2), ["wt2480", "https://www.webtoons.com/en/action/jungle-juice/list?title_no=2480"]);
      assert.ok(got.wtRank.every((s) => s[4]), "covers");
      assert.deepStrictEqual(got.wtRankAction, ["Jungle Juice"]);
      assert.deepStrictEqual(got.wtGenre[0], ["Osora", "Prince Osora"]);
      assert.strictEqual(got.tapas.length, 3);
      assert.deepStrictEqual(got.tapas[0].slice(0, 3), ["tpdragonvsdragon", "https://tapas.io/series/DragonvsDragon", "Dragon vs. Dragon"]);
      assert.deepStrictEqual(got.ao3, [["ao31001", "https://archiveofourown.org/works/1001", "The Cartographer's Oath", 27, false, "Original Work/Fantasy/Maps", "4,812 kudos"],
        ["ao31002", "https://archiveofourown.org/works/1002", "Low Tide", 1, false, "", "90 kudos"]]);
      assert.strictEqual(got.ao3By, "ink");
      assert.deepStrictEqual(got.sh, [["sh501", "https://www.scribblehub.com/series/501/the-slow-tower/", "The Slow Tower", 88, true, "Fantasy/Isekai", ""],
        ["sh502", "https://www.scribblehub.com/series/502/salt/", "Salt", 0, false, "", ""]]);
      assert.deepStrictEqual(got.ffn[0].slice(0, 3), ["ffn3001", "https://www.fanfiction.net/s/3001/1/", "The Salt Road"]);
      assert.deepStrictEqual(got.ids, ["wp26327373", "ao31001", "wt6202", "tpjetdragon", "sh501", "ffn42"]);
    });

    await test("Syosetu's API reads as stories; its serials' addresses are story ids", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate((json) => {
        const D = Waypage.discover;
        return {
          list: D.parseSyosetu(json).map((s) => [s.id, s.url, s.title, s.chapters, s.followers, s.by, s.tags.join("/")]),
          bad: D.parseSyosetu("<html>nope</html>"),
          ids: ["https://ncode.syosetu.com/n1234ab/", "https://ncode.syosetu.com/N1234AB", "https://ncode.syosetu.com/n1234ab/3/"].map(D.storyId),
          url: D.syBrowseUrl("hyoka", "2", 2),
        };
      }, fixture("sy-api.json"));
      await ctx.close();
      assert.deepStrictEqual(got.list, [["syn1234ab", "https://ncode.syosetu.com/n1234ab/", "塩の道", 3, 420, "海辺", "ファンタジー/海/R15"],
        ["syn5678cd", "https://ncode.syosetu.com/n5678cd/", "灯台守", 12, 0, "灯", ""]]);
      assert.deepStrictEqual(got.bad, []);
      assert.deepStrictEqual(got.ids, ["syn1234ab", "syn1234ab", ""], "a chapter isn't the story");
      const u = new URL(got.url);
      assert.deepStrictEqual([u.origin + u.pathname, u.searchParams.get("order"), u.searchParams.get("biggenre"), u.searchParams.get("st"), u.searchParams.get("type")],
        ["https://api.syosetu.com/novelapi/api/", "hyoka", "2", "21", "re"]);
    });

    // New chapters with the app closed (2026-11): the phone's job is told
    // the path a collection's chapters share and every one it knows.
    await test("a linked collection hands the phone the shape of its chapters", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(() => ({
        rr: chapterShape(["https://www.royalroad.com/fiction/1/s/chapter/10/one", "https://royalroad.com/fiction/1/s/chapter/11/two/"]),
        sy: chapterShape(["https://ncode.syosetu.com/n1234ab/1/", "https://ncode.syosetu.com/n1234ab/2/"]),
        blog: chapterShape(["https://blog.example/2024/01/one/", "https://blog.example/2024/02/two/"]),
        one: chapterShape(["https://a.example/s/1"]),
        mixed: chapterShape(["https://a.example/s/1", "https://b.example/s/2"]),
        key: chapterKey("https://WWW.RoyalRoad.com/fiction/1/s/chapter/11/two/#comments"),
      }));
      await ctx.close();
      assert.deepStrictEqual(got.rr, { host: "royalroad.com", prefix: "/fiction/1/s/chapter/", depths: [7] });
      assert.deepStrictEqual(got.sy, { host: "ncode.syosetu.com", prefix: "/n1234ab/", depths: [3] });
      assert.strictEqual(got.blog, null, "a blog's dated posts share only their year");
      assert.strictEqual(got.one, null);
      assert.strictEqual(got.mixed, null);
      assert.strictEqual(got.key, "royalroad.com/fiction/1/s/chapter/11/two");
    });

    await test("FictionPress's mobile site (no div.z-list) reads as stories too", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate((html) => Waypage.discover.parseFP(html, "https://m.fictionpress.com/fiction/Fantasy/"), fixture("fp-mobile.html"));
      await ctx.close();
      assert.deepStrictEqual(got.map((s) => [s.id, s.url, s.title, s.chapters, s.followers, s.tags.join("/")]),
        [["fp4001", "https://www.fictionpress.com/s/4001/1/", "Glass Harbour", 22, 310, "Fantasy/Mystery"], ["fp4002", "https://www.fictionpress.com/s/4002/1/", "Ash", 3, 0, "Fantasy"]]);
      assert.match(got[0].about, /^A town built on a frozen sea/);
    });

    await test("FictionPress's list rows read as stories", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate((html) => Waypage.discover.parseFP(html, "https://www.fictionpress.com/fiction/Fantasy/"), fixture("fp-list.html"));
      await ctx.close();
      assert.strictEqual(got.length, 2);
      assert.deepStrictEqual([got[0].id, got[0].url, got[0].title, got[0].chapters, got[0].followers], ["fp3001", "https://www.fictionpress.com/s/3001/1/", "The Salt Road", 34, 1204]);
      assert.deepStrictEqual(got[0].tags, ["Fantasy", "Adventure"]);
      assert.strictEqual(got[0].cover, "https://www.fictionpress.com/image/101/75/");
      assert.match(got[0].about, /^Two couriers/);
      assert.strictEqual(got[1].cover, "");
    });

    await test("a swipe moves to the next chip, as in Feeds", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-row").first().waitFor();
      const swipe = async (x0, x1, on, hold) => p.evaluate(([a, b, on, hold]) => {
        const root = document.getElementById("discover");
        const row = root.querySelector(on || ".dz-tools, .section-head");
        const r = row.getBoundingClientRect(), y = r.top + 20;
        const t = (x) => new Touch({ identifier: 1, target: row, clientX: x, clientY: y });
        row.dispatchEvent(new TouchEvent("touchstart", { touches: [t(a)], changedTouches: [t(a)], bubbles: true }));
        for (let i = 1; i <= 6; i++) row.dispatchEvent(new TouchEvent("touchmove", { touches: [t(a + (b - a) * i / 6)], changedTouches: [t(a + (b - a) * i / 6)], bubbles: true }));
        if (hold) return { head: root.querySelector(".dz-head").style.transform, body: root.querySelector(".dz-body").style.transform };
        row.dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [t(b)], bubbles: true }));
      }, [x0, x1, on, hold]);
      // Mid-swipe the list slides; the search field and chips stay.
      const mid = await swipe(320, 200, null, true);
      assert.strictEqual(mid.head, "");
      assert.match(mid.body, /translateX/);
      await p.evaluate(() => document.querySelector("#discover .section-head").dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [], bubbles: true })));
      await p.waitForTimeout(400);
      await swipe(320, 40);
      await p.waitForFunction(() => document.querySelector("#discover .chip.on").textContent === "Sites");
      // Over Sites' tiles too.
      await p.locator("#discover .dz-tile").first().waitFor();
      await swipe(320, 40, "#discover .dz-tile");
      await p.waitForFunction(() => document.querySelector("#discover .chip.on").textContent === "Feeds");
      await swipe(40, 320);
      await p.waitForFunction(() => document.querySelector("#discover .chip.on").textContent === "Sites");
      await ctx.close();
    });

    await test("books, texts and story forums read as stories from their sites' answers", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(([pg, se, ws, xf, wiki]) => {
        const D = window.Waypage.discover;
        return {
          pg: D.parseGutendex(pg), se: D.parseSE(se, "https://standardebooks.org/ebooks"), ws: D.parseWsList(ws),
          xf: D.parseXf(xf, "https://forums.spacebattles.com/forums/creative-writing.18/", "sb"),
          wiki: D.parseWikiToday(wiki, "en"),
          ids: ["https://forums.spacebattles.com/threads/a-quiet-hive-worm-au.112233/", "https://forums.sufficientvelocity.com/threads/9/"].map(D.storyId),
          urls: [D.pgBrowseUrl("popular", "fiction", 2), D.seBrowseUrl("popularity", "horror", 1), D.xfBrowseUrl("sv", "post_date", 3)],
        };
      }, [fixture("gutendex.json"), fixture("se-list.html"), fixture("ws-cat.json"), fixture("xf-board.html"), fixture("wiki-featured.json")]);
      await ctx.close();
      assert.strictEqual(got.pg.length, 2);
      assert.strictEqual(got.pg[0].title, "Pride and Prejudice");
      assert.strictEqual(got.pg[0].by, "Jane Austen");
      assert.strictEqual(got.pg[0].epub, "https://www.gutenberg.org/ebooks/1342.epub3.images");
      assert.ok(got.pg[0].book);
      assert.strictEqual(got.pg[0].about, "A novel of manners about Elizabeth Bennet and Mr Darcy.");
      assert.strictEqual(got.pg[0].stat, "78K downloads");
      assert.strictEqual(got.pg[1].epub, "https://www.gutenberg.org/ebooks/84.epub3.images", "a book with no formats gets Gutenberg's own EPUB address");
      assert.deepStrictEqual(got.se.map((b) => [b.title, b.by]), [["Pride and Prejudice", "Jane Austen"], ["War and Peace", "Leo Tolstoy"]]);
      assert.strictEqual(got.se[0].epub, "https://standardebooks.org/ebooks/jane-austen/pride-and-prejudice/downloads/jane-austen_pride-and-prejudice.epub");
      assert.strictEqual(got.se[1].epub, "https://standardebooks.org/ebooks/leo-tolstoy/war-and-peace/louise-maude_aylmer-maude/downloads/leo-tolstoy_war-and-peace_louise-maude_aylmer-maude.epub");
      assert.strictEqual(got.se[1].tr, "Louise Maude, Aylmer Maude", "a translation names its translators");
      assert.strictEqual(got.se[0].cover, "https://standardebooks.org/images/covers/pride-cover-thumbnail.jpg");
      assert.deepStrictEqual(got.ws.items.map((t) => t.title), ["The Time Machine (Wells)", "A Modest Proposal"], "categories inside a category are left out");
      assert.strictEqual(got.ws.next, "page|4b49|123");
      assert.strictEqual(got.ws.items[0].url, "https://en.wikisource.org/wiki/The_Time_Machine_(Wells)");
      assert.deepStrictEqual(got.xf.map((t) => t.title), ["A Quiet Hive (Worm AU)", "Salt Crown"], "the pinned rules thread is left out");
      assert.strictEqual(got.xf[0].url, "https://forums.spacebattles.com/threads/a-quiet-hive-worm-au.112233/");
      assert.strictEqual(got.xf[0].chapters, 42);
      assert.strictEqual(got.xf[0].stat, "310k words");
      assert.deepStrictEqual(got.xf[0].tags, ["Worm"]);
      assert.strictEqual(got.xf[1].chapters, 7);
      assert.deepStrictEqual(got.ids, ["sb112233", "sv9"]);
      assert.strictEqual(got.wiki.featured.title, "Sea otter");
      assert.deepStrictEqual(got.wiki.most.map((a) => a.title), ["Halley's Comet", "Ada Lovelace"], "the Main Page isn't an article to read");
      assert.match(got.urls[0], /^https:\/\/gutendex\.com\/books\/\?sort=popular&languages=en&topic=fiction&page=2$/);
      assert.strictEqual(got.urls[1], "https://standardebooks.org/subjects/horror?sort=popularity&per-page=48");
      assert.strictEqual(got.urls[2], "https://forums.sufficientvelocity.com/forums/user-fiction.2/page-3?order=post_date&direction=desc");
    });

    await test("LibriVox reads its books, archive.org's lists and an item's MP3 parts", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(async ([lv, scrape, files]) => {
        const D = window.Waypage.discover;
        const asked = [];
        Waypage.platform.fetchText = async (url) => {
          asked.push(url);
          if (/librivox\.org\/api/.test(url)) return { status: 404, url, text: '{"error":"Audiobooks could not be found"}' };
          if (/\/metadata\//.test(url)) return { status: 200, url, text: files };
          return { status: 200, url, text: scrape };
        };
        const src = D.sources.find((x) => x.key === "lv");
        const page1 = await src.browse("popular", "", 1);
        const page2 = await src.browse("popular", "", 2);
        const found = await src.search('pride "and" (prejudice)');
        const full = await D.lvDetails(page1[0]);
        return { lv: D.parseLibriVox(lv), ia: D.parseIaScrape(scrape), parts: D.iaParts(files, "pride_and_prejudice_librivox"), page1: page1.length, page2: page2.length, found: found.length,
          full: { parts: full.parts.length, secs: full.secs }, asked, pg: [D.pgNumber("https://www.gutenberg.org/etext/1342"), D.pgNumber("http://www.gutenberg.org/ebooks/84"), D.pgNumber("https://en.wikisource.org/")],
          books: D.sources.filter((x) => x.books).map((x) => x.key) };
      }, [fixture("librivox.json"), fixture("ia-scrape.json"), fixture("ia-files.json")]);
      await ctx.close();
      const [pp, mc] = got.lv;
      assert.strictEqual(pp.title, "Pride and Prejudice");
      assert.strictEqual(pp.by, "Jane Austen");
      assert.strictEqual(pp.id, "lv:pride_and_prejudice_librivox", "a book is known by its archive.org item, as archive.org's lists know it");
      assert.ok(pp.audiobook && !pp.book, "an audiobook isn't a book to read along with");
      assert.strictEqual(pp.about, "A novel of manners about Elizabeth Bennet & Mr Darcy.");
      assert.deepStrictEqual(pp.parts.map((x) => [x.title, x.dur]), [["Chapters 1-3", 1133], ["Chapters 4-6", 1250]], "parts in section order");
      assert.strictEqual(pp.secs, 47204);
      assert.strictEqual(pp.text, "https://www.gutenberg.org/etext/1342");
      assert.strictEqual(pp.cover, "https://archive.org/download/pride_and_prejudice_librivox/Pride_Prejudice_1104_thumb.jpg");
      assert.match(pp.zip, /formats=64KBPS%20MP3&file=/);
      assert.deepStrictEqual(pp.tags, ["Romance"]);
      assert.strictEqual(mc.id, "lv:lv47", "no item: its LibriVox number");
      assert.strictEqual(mc.parts, null);
      assert.strictEqual(mc.stat, "49 h 43 min · 128 parts");
      assert.deepStrictEqual(got.ia.map((x) => [x.title, x.by]), [["Alice's Adventures in Wonderland", "Lewis Carroll"], ["Aesop's Fables", "Aesop"], ["Short Poetry Collection 1", ""]]);
      assert.strictEqual(got.ia[0].cover, "https://archive.org/services/img/alice_in_wonderland_librivox");
      assert.strictEqual(got.ia[0].stat, "24M downloads");
      assert.deepStrictEqual(got.parts.map((x) => [x.title, x.dur]), [["Chapters 1-3", 1132], ["Chapters 4-6", 1250]], "the 64 kbps copies only, by track");
      assert.strictEqual(got.parts[0].url, "https://archive.org/download/pride_and_prejudice_librivox/prideandprejudice_01-03_austen_64kb.mp3");
      assert.strictEqual(got.page1, 3);
      assert.strictEqual(got.page2, 3, "page 2 follows archive.org's cursor");
      assert.match(got.asked[0], /scrape\?fields=identifier%2Ctitle%2Ccreator%2Cdownloads&q=collection%3Alibrivoxaudio&sorts=downloads\+desc&count=100$/);
      assert.match(got.asked[1], /&cursor=W3siaWQiOjF9XQ%3D%3D$/);
      assert.match(decodeURIComponent(got.asked[2].replace(/\+/g, " ")), /collection:librivoxaudio AND \(title:\(pride and prejudice\) OR creator:\(pride and prejudice\)\)/, "search words lose archive.org's own signs");
      assert.ok(got.asked.some((u) => /librivox\.org\/api\/feed\/audiobooks\?.*title=%5EAlice/.test(u)), "details asked of LibriVox by title first");
      assert.deepStrictEqual(got.full, { parts: 2, secs: 2382 }, "then archive.org's file list");
      assert.deepStrictEqual(got.pg, ["1342", "84", ""]);
      assert.ok(!got.books.includes("lv"));
    });

    await test("A LibriVox book's sheet: the zip in a browser; on Android its parts download as one audiobook with its Gutenberg book", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(([lv]) => {
        const s = Waypage.discover.parseLibriVox(lv)[0];
        window.book = s;
        openMenu("story", s);
      }, [fixture("librivox.json")]);
      await p.locator("#menuSheet .dz-story").waitFor();
      const web = await p.evaluate(() => ({ text: document.querySelector("#menuSheet .dz-story").textContent, zip: !![...document.querySelectorAll("#menuSheet .dz-story .btn-primary")].find((b) => b.textContent === "Download the zip") }));
      assert.ok(web.zip, "a browser offers the zip");
      assert.match(web.text, /13 h 7 min · 2 parts/);
      assert.match(web.text, /on Android/);
      await p.evaluate(() => history.back());
      await p.waitForTimeout(400);
      // The app: Save in, as for any download, then Add.
      await p.evaluate(() => { canGetAudiobooks = () => true; openMenu("story", window.book); });
      await p.locator("#menuSheet .dz-story").waitFor();
      const app = await p.evaluate(() => document.querySelector("#menuSheet .dz-story").textContent);
      assert.match(app, /Save in/);
      assert.match(app, /Read along with the book/);
      assert.match(app, /Wait for Wi-Fi/, "a 13-hour book (about 380 MB) can wait for Wi-Fi");
      await p.evaluate(() => history.back());
      await p.waitForTimeout(400);
      const made = await p.evaluate(async ([pg]) => {
        const P = Waypage.platform;
        P.audio.probe = async () => null;
        P.keepFile = async (url, name, where, progress, tree) => {
          window.kept = (window.kept || []).concat([[url, name, where]]);
          progress(5000, 10000);
          return "file:///phone/Download/" + name;
        };
        P.files.info = async () => ({ ok: true, name: "x.mp3", size: 5000 });
        P.dropKept = async (ref) => { window.dropped = (window.dropped || []).concat([ref]); return true; };
        P.fetchBytes = async () => { throw new Error("no cover here"); };
        P.fetchText = async (url) => ({ status: 200, url, text: pg });
        window.saved = [];
        saveFileLink = async (url, name) => { window.saved.push([url, name]); };
        await getAudiobook(window.book, { where: "downloads", wifi: false, book: true });
        const a = state.pages.find((x) => x.audio && x.audio.from === window.book.id);
        const out = { kept: window.kept, a: a && { title: a.title, by: a.byline, site: a.site, url: a.url, link: a.link, fp: a.file.fp, ours: a.audio.ours, parts: a.audio.parts.map((x) => [x.ref, x.name, x.dur, x.size]), chapters: a.audio.chapters, dur: a.audio.dur },
          saved: window.saved, have: dzSavedStory(window.book), runs: runs.size };
        dropAudioFiles(a);
        await new Promise((r) => setTimeout(r, 50));
        out.dropped = window.dropped;
        return out;
      }, [fixture("gutendex.json")]);
      await ctx.close();
      assert.deepStrictEqual(made.kept.map((x) => x.slice(1)), [["Pride and Prejudice/001 Chapters 1-3.mp3", "downloads"], ["Pride and Prejudice/002 Chapters 4-6.mp3", "downloads"]], "parts in a folder named for the book, where picked");
      assert.strictEqual(made.runs, 0, "its Downloads card is gone once it's in");
      assert.strictEqual(made.a.link, made.a.parts[0][0]);
      assert.ok(made.a.ours);
      assert.deepStrictEqual(made.dropped, made.a.parts.map((x) => x[0]), "removing it deletes the parts Waypage kept");
      assert.strictEqual(made.a.title, "Pride and Prejudice");
      assert.strictEqual(made.a.by, "Jane Austen");
      assert.strictEqual(made.a.site, "LibriVox");
      assert.deepStrictEqual(made.a.parts.map((x) => x.slice(1)), [["Chapters 1-3", 1133, 10000], ["Chapters 4-6", 1250, 10000]]);
      assert.deepStrictEqual(made.a.chapters, [{ t: 0, title: "Chapters 1-3" }, { t: 1133, title: "Chapters 4-6" }]);
      assert.strictEqual(made.a.dur, 2383);
      assert.ok(made.a.fp, "a fingerprint from the recording, so its place syncs");
      assert.ok(made.have, "Discover marks it as in the library");
      assert.deepStrictEqual(made.saved, [["https://www.gutenberg.org/ebooks/1342.epub3.images", "Pride and Prejudice - Jane Austen.epub"]], "its Gutenberg book downloads to read along with");
    });

    await test("Wikipedia today sits at the top of All; a book's + downloads its EPUB into the Library", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(([wiki, pg, list]) => {
        const P = Waypage.platform;
        P.fetchText = async (url) => {
          window.asked.push(url);
          if (/wikipedia\.org\/api\/rest_v1\/feed\/featured\//.test(url)) return { status: 200, url, text: wiki };
          if (/gutendex/.test(url)) return { status: 200, url, text: pg };
          return { status: 200, url, text: list };
        };
        // A zip's first bytes, as an EPUB starts.
        window.fetched = [];
        P.fetchBytes = async (url) => { window.fetched.push(url); return { status: 200, url, type: "application/epub+zip", blob: new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])]) }; };
        window.opened = [];
        window.openFile = async (file, btn, open, ref, forced) => { window.opened.push({ name: file.name, size: file.size, forced: !!forced }); };
        // No save picker in the test: the book is copied in.
        P.saveLinked = async () => ({ saved: null, ref: null });
        goPlace("discover");
      }, [fixture("wiki-featured.json"), fixture("gutendex.json"), fixture("rr-list.html")]);
      await p.locator('#discover .section-head:has-text("Wikipedia today")').waitFor();
      const heads = (await p.locator("#discover .section-head .overline").allTextContents()).map((t) => t.replace("›", ""));
      assert.strictEqual(heads[0], "Wikipedia today");
      assert.strictEqual(await p.locator("#discover .dz-wiki .dz-row").count(), 3);
      assert.match(await p.locator("#discover .dz-wiki .dz-row").first().textContent(), /Sea otter[\s\S]*Featured article/);
      // Sites: Project Gutenberg, a book's sheet, then Add the book.
      await p.locator('#discover .chip:has-text("Sites")').click();
      await p.locator('#discover [data-key="site:pg"]').click();
      await p.locator('#discover .dz-grid .dz-book:has-text("Pride and Prejudice")').click();
      await p.locator('#menuSheet[data-kind="story"]:not([hidden])').waitFor();
      const sheet = await p.locator("#menuSheet").textContent();
      assert.match(sheet, /Jane Austen/);
      assert.match(sheet, /78K downloads/);
      await p.locator('#menuSheet .btn-primary:has-text("Add the book")').click();
      // The + always asks: an EPUB file (the default) or clips.
      await p.locator('#menuSheet[data-kind="addBook"]:not([hidden])').waitFor();
      assert.match(await p.locator("#menuSheet").textContent(), /Add as[\s\S]*EPUB file/);
      await p.locator('#menuSheet[data-kind="addBook"] .btn-primary').click();
      await p.waitForFunction(() => window.opened.length === 1);
      const got = await p.evaluate(() => ({ fetched: window.fetched, opened: window.opened, asked: window.asked }));
      await ctx.close();
      assert.deepStrictEqual(got.fetched, ["https://www.gutenberg.org/ebooks/1342.epub3.images"]);
      assert.deepStrictEqual(got.opened, [{ name: "Pride and Prejudice - Jane Austen.epub", size: 6, forced: true }]);
      assert.ok(got.asked.some((u) => u.startsWith("https://gutendex.com/books/?sort=popular")), got.asked.join(" "));
    });

    await test("Kiwix's catalog: packs with their size and language; + asks where, then downloads", async () => {
      const { ctx, p } = await phone(browser);
      const parsed = await p.evaluate((xml) => Waypage.discover.parseKiwix(xml, "https://library.kiwix.org/catalog/v2/entries"), fixture("kiwix.xml"));
      assert.strictEqual(parsed.length, 2, "an entry with no file is left out");
      assert.strictEqual(parsed[0].file, "https://download.kiwix.org/zim/wikipedia/wikipedia_en_100_maxi_2026-10.zim");
      assert.strictEqual(parsed[0].size, 331350016);
      assert.strictEqual(parsed[0].by, "English");
      assert.strictEqual(parsed[0].cover, "https://library.kiwix.org/catalog/v2/illustration/11111111-2222-3333-4444-555555555555/?size=48");
      assert.strictEqual(parsed[1].pictures, false);
      assert.match(await p.evaluate(() => Waypage.discover.kxUrl("wikipedia", "heb", 2)), /category=wikipedia&lang=heb&start=40&count=40$/);
      await p.evaluate((xml) => {
        const P = Waypage.platform;
        P.fetchText = async (url) => { window.asked.push(url); return { status: 200, url, text: /kiwix/.test(url) ? xml : "" }; };
        window.kept = [];
        P.keepFile = async (url, name, where) => { window.kept.push({ url, name, where }); return "file:///kept/" + name; };
        window.opened = [];
        window.openFile = async (file, btn, open, ref, forced) => { window.opened.push({ ref, forced: forced && forced.ref }); };
        P.files.blob = async () => new Blob([new Uint8Array(8)]);
        Object.defineProperty(P, "native", { value: true, configurable: true });
        dzSource = "kx";
        dz.grid = dzGrid0();
        goPlace("discover");
      }, fixture("kiwix.xml"));
      await p.locator('#discover .chip:has-text("Sites")').click();
      await p.locator('#discover [data-key="site:kx"]').click();
      await p.locator("#discover .dz-packs .dz-row").first().waitFor();
      const rows = await p.locator("#discover .dz-packs .dz-row").allTextContents();
      assert.match(rows[0], /Wikipedia 100[\s\S]*English · with pictures · 331 MB/);
      assert.match(rows[1], /49 GB/);
      assert.ok((await p.evaluate(() => window.asked)).some((u) => /lang=eng/.test(u)), "English first, the app's language");
      await p.locator("#discover .dz-packs .dz-row").first().locator(".post-save").click();
      await p.locator('#menuSheet[data-kind="addBook"]:not([hidden])').waitFor();
      const sheet = await p.locator("#menuSheet").textContent();
      assert.match(sheet, /Save in/);
      assert.match(sheet, /Wait for Wi-Fi/);
      assert.doesNotMatch(sheet, /Add as/, "a pack is always a file");
      await p.locator('#menuSheet[data-kind="addBook"] .btn-primary').click();
      await p.waitForFunction(() => window.opened.length === 1);
      const got = await p.evaluate(() => ({ kept: window.kept, opened: window.opened }));
      await ctx.close();
      assert.deepStrictEqual(got.kept, [{ url: "https://download.kiwix.org/zim/wikipedia/wikipedia_en_100_maxi_2026-10.zim", name: "wikipedia_en_100_maxi_2026-10.zim", where: "app" }]);
      assert.deepStrictEqual(got.opened, [{ ref: "file:///kept/wikipedia_en_100_maxi_2026-10.zim", forced: "file:///kept/wikipedia_en_100_maxi_2026-10.zim" }]);
    });

    await test("Stop on a pack waiting for Wi-Fi stops it then, not once Wi-Fi comes", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(async (xml) => {
        const P = Waypage.platform;
        const s = Waypage.discover.parseKiwix(xml, "https://library.kiwix.org/catalog/v2/entries")[0];
        window.kept = [];
        P.keepFile = async (url) => { window.kept.push(url); return "file:///kept/x.zim"; };
        Object.defineProperty(P, "native", { value: true, configurable: true });
        Object.defineProperty(P, "metered", { get: () => true, configurable: true });
        const going = packDownload(s, { where: "app", wifi: true });
        await new Promise((r) => setTimeout(r, 100));
        const run = [...runs][0];
        const waiting = run && run.now;
        stopRun(run);
        const ended = await Promise.race([going.then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]);
        return { waiting, ended, runs: runs.size, kept: window.kept, toast: document.getElementById("toast").textContent };
      }, fixture("kiwix.xml"));
      await ctx.close();
      assert.strictEqual(got.waiting, "Waiting for Wi-Fi");
      assert.ok(got.ended, "the download ends at Stop");
      assert.strictEqual(got.runs, 0, "its card leaves Downloads");
      assert.deepStrictEqual(got.kept, [], "nothing is fetched");
      assert.match(got.toast, /^Stopped\./);
    });

    await test("tapping a Wikipedia today row reads it without saving; its + saves it", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(([wiki]) => {
        const P = Waypage.platform;
        P.fetchText = async (url) => ({ status: 200, url, text: /wikipedia\.org\/api\/rest_v1\/feed\/featured\//.test(url) ? wiki : "" });
        window.previewed = [];
        Waypage.save.preview = async (url) => {
          window.previewed.push(url);
          return { meta: { id: "preview:w1", preview: true, url, title: "Sea otter", site: "Wikipedia", minutes: 3, mode: "links", next: "", prev: "" },
            html: "<!doctype html><html><body><article><p>Sea otters are marine mammals.</p></article></body></html>" };
        };
        window.saved = [];
        window.savePage = async (url) => { window.saved.push(url); };
        goPlace("discover");
      }, [fixture("wiki-featured.json")]);
      const rows = p.locator("#discover .dz-wiki .dz-row");
      await rows.first().waitFor();
      await rows.first().locator(".post-open").click();
      await p.waitForFunction(() => state.open && state.open.preview);
      await p.locator("#readerMore").click();
      await p.locator('#readingSheet:not([hidden]) .tile-row').waitFor();
      assert.match(await p.locator("#readingSheet").textContent(), /Not saved[\s\S]*Save[\s\S]*Browser/);
      await p.locator('#readingSheet .tile-row button:has-text("Save")').click();
      await p.waitForFunction(() => window.saved.length === 1);
      const first = await p.evaluate(() => ({ previewed: window.previewed, saved: window.saved.slice() }));
      assert.strictEqual(first.previewed.length, 1);
      assert.deepStrictEqual(first.saved, first.previewed, "Save in the reader saves the row's own link");
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.open);
      await rows.nth(1).locator(".post-save").click();
      await p.waitForFunction(() => window.saved.length === 2);
      const got = await p.evaluate(() => ({ previewed: window.previewed.length, saved: window.saved }));
      await ctx.close();
      assert.strictEqual(got.previewed, 1, "+ saves straight away, with no reading first");
      assert.match(got.saved[1], /wikipedia\.org\/wiki\//);
    });

    await test("a link in a page read without saving reads the same way, and Back comes to the page it was on", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(([wiki]) => {
        Waypage.platform.fetchText = async (url) => ({ status: 200, url, text: /wikipedia\.org/.test(url) ? wiki : "" });
        window.previewed = [];
        let n = 0;
        Waypage.save.preview = async (url) => {
          window.previewed.push(url);
          const title = n++ ? "Otter" : "Sea otter";
          return { meta: { id: "preview:p" + n, preview: true, url, title, site: "Wikipedia", minutes: 3, mode: "links", next: "", prev: "" },
            html: "<!doctype html><html><body><article><h1>" + title + "</h1><p>About <a href='https://en.wikipedia.org/wiki/Otter'>otters</a>.</p></article></body></html>" };
        };
        goPlace("discover");
      }, [fixture("wiki-featured.json")]);
      await p.locator("#discover .dz-wiki .dz-row .post-open").first().click();
      await p.waitForFunction(() => state.open && state.open.id === "preview:p1");
      await p.evaluate(() => openLink("https://en.wikipedia.org/wiki/Otter", "otters"));
      const read = p.locator('#readingSheet:not([hidden]) button:has-text("Read it here")');
      await read.waitFor();
      await read.click();
      await p.waitForFunction(() => state.open && state.open.id === "preview:p2");
      assert.strictEqual(await p.evaluate(() => state.open.title), "Otter");
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => state.open && state.open.id === "preview:p1");
      assert.match(await p.frameLocator("#readerFrame").locator("body").textContent(), /Sea otter/);
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.open);
      const got = await p.evaluate(() => ({ previewed: window.previewed, pages: state.pages.length }));
      await ctx.close();
      assert.strictEqual(got.previewed.length, 2);
      assert.strictEqual(got.pages, 0, "nothing was saved");
    });

    await test("a page read without saving shows no saved date, not Invalid Date", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(() => {
        const out = document.implementation.createHTMLDocument("");
        const page = (meta) => {
          const root = out.createElement("article");
          root.textContent = "Sea otters are marine mammals.";
          return Waypage.save.savedPageHtml(meta, root, out);
        };
        const head = (html) => new DOMParser().parseFromString(html, "text/html");
        const wiki = head(page({ preview: true, url: "https://en.wikipedia.org/wiki/Sea_otter", title: "Sea otter", site: "Wikipedia", licence: "wikipedia" }));
        const other = head(page({ preview: true, url: "https://example.com/a", title: "A", site: "Example" }));
        const saved = head(page({ url: "https://example.com/a", title: "A", site: "Example", savedAt: Date.UTC(2026, 10, 7, 12) }));
        return { wiki: wiki.querySelector(".co-meta").textContent, other: other.body.textContent,
          saved: saved.querySelector(".co-meta").textContent, savedFoot: saved.querySelector(".co-licence").textContent };
      });
      await ctx.close();
      assert.strictEqual(got.wiki, "Wikipedia");
      assert.doesNotMatch(got.other, /Invalid|saved|Saved/);
      assert.match(got.other, /From Example\. Read the original/);
      assert.match(got.saved, /^Example · saved .*2026/);
      assert.match(got.savedFoot, /^Saved from Example on .*2026/);
    });

    await test("Discover's view options turn Wikipedia today off, and it stays off", async () => {
      const { ctx, p } = await phone(browser);
      await p.evaluate(([wiki]) => {
        window.asked = [];
        Waypage.platform.fetchText = async (url) => { window.asked.push(url); return { status: 200, url, text: /wikipedia\.org/.test(url) ? wiki : "" }; };
        goPlace("library");
      }, [fixture("wiki-featured.json")]);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-wiki").waitFor();
      await p.locator("#viewBtn").click();
      const sw = p.locator('#menuSheet:not([hidden]) .row', { hasText: "Wikipedia today" }).locator(".switch");
      await sw.waitFor();
      assert.strictEqual(await sw.isChecked(), true);
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/view-sheet.png" });
      await sw.click();
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.menu);
      assert.strictEqual(await p.locator("#discover .dz-wiki").count(), 0);
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/wiki-off.png" });
      const asked = await p.evaluate(() => { window.asked = []; goPlace("library"); goPlace("discover"); return window.asked.filter((u) => /wikipedia/.test(u)).length; });
      assert.strictEqual(asked, 0, "off, Wikipedia isn't asked");
      assert.strictEqual(await p.evaluate(() => localStorage.getItem("waypage.discover.showWiki")), "false");
      // Back on, it shows again (its switch has a key of its own, apart from Wikipedia's kept answer).
      await p.locator("#viewBtn").click();
      await sw.waitFor();
      await sw.click();
      await p.evaluate(() => history.back());
      await p.locator("#discover .dz-wiki .dz-row").first().waitFor();
      await ctx.close();
    });

    await test("every place shows its search field, with no search icon or switch for it", async () => {
      const { ctx, p } = await phone(browser);
      const shown = (sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
      assert.strictEqual(await p.locator("#searchBtn").count(), 0);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-search").waitFor();
      assert.strictEqual(await shown("#discover .dz-search"), true);
      await p.locator("#viewBtn").click();
      await p.locator("#menuSheet:not([hidden]) .row").first().waitFor();
      assert.strictEqual(await p.locator('#menuSheet:not([hidden]) .row', { hasText: "Search icon" }).count(), 0);
      await p.evaluate(() => history.back());
      await p.waitForFunction(() => !state.menu);
      await p.evaluate(() => { feeds = [{ url: "https://example.org/feed.xml", title: "Slow Air", days: 7, mode: "show", checkedAt: Date.now(), items: [{ id: "a", url: "https://example.org/a", title: "A post", date: Date.now() }] }]; goPlace("feeds"); });
      assert.strictEqual(await shown("#feeds .post-search"), true);
      await ctx.close();
    });

    await test("a pasted link to an EPUB file is downloaded, not read as a page", async () => {
      const { ctx, p } = await phone(browser);
      const got = await p.evaluate(async () => {
        const names = ["https://www.gutenberg.org/ebooks/84.epub3.images", "https://example.com/books/Moby%20Dick.epub", "https://example.com/a.pdf?x=1", "https://arxiv.org/pdf/2401.00001.pdf", "https://example.com/post"].map(fileLinkName);
        window.opened = [];
        window.openFile = async (file) => { window.opened.push(file.name); };
        let calls = 0;
        // A thank-you page first, which links the file.
        Waypage.platform.fetchBytes = async (url) => (calls++ === 0
          ? { status: 200, url, type: "text/html", blob: new Blob(['<html><body><a href="/downloads/moby_compatible.kepub.epub">Kobo</a> <a href="/downloads/moby.epub">EPUB</a></body></html>'], { type: "text/html" }) }
          : { status: 200, url, type: "application/epub+zip", blob: new Blob([new Uint8Array([0x50, 0x4b, 3, 4])]) });
        await savePage("https://example.com/books/Moby%20Dick.epub");
        return { names, opened: window.opened, saving: state.saving.length };
      });
      await ctx.close();
      assert.deepStrictEqual(got.names, ["Gutenberg 84.epub", "Moby Dick.epub", "a.pdf", "", ""]);
      assert.deepStrictEqual(got.opened, ["Moby Dick.epub"]);
      assert.strictEqual(got.saving, 0, "no page save was started");
    });

    await test("the web copy hides Royal Road and says where it works", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const p = await ctx.newPage();
      await p.goto(ROOT);
      await p.waitForFunction(() => typeof goPlace === "function" && window.Waypage.discover);
      await p.evaluate(() => goPlace("discover"));
      await p.locator("#discover .dz-row").first().waitFor();
      assert.strictEqual(await p.locator("#discover .dz-book").count(), 0);
      await p.locator('#discover .chip:has-text("Sites")').click();
      assert.match(await p.locator("#discover").textContent(), /on your phone/);
      // The books and texts are read here too, through the fetch proxy.
      const sites = await p.locator("#discover .dz-tile-name").allTextContents();
      assert.deepStrictEqual(sites, ["Web serials", "Project Gutenberg", "Standard Ebooks", "Wikisource", "LibriVox", "Kiwix"]);
      await ctx.close();
    });
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(passed + " passed");
})();
