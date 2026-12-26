// Discussion and code sites, saved in a browser from saved copies of the
// sites' own answers (test/fixtures/sites/), since the sites change:
// `node test/sites.test.js`. Every request to the site is answered from
// a fixture, so nothing goes out. Needs Playwright, like ui.test.js.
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
const FIX = path.join(__dirname, "fixtures", "sites");
const fixture = (name) => fs.readFileSync(path.join(FIX, name), "utf8");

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

// Saves `url` with `answers` ([test, fixture name or null for a 404])
// standing in for the network, and returns { meta, doc } with the clip's
// HTML parsed in the page, plus the addresses that were asked for.
async function saveWith(browser, url, answers) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const p = await ctx.newPage();
  const asked = [];
  await ctx.route((u) => !u.href.startsWith(ROOT), (route) => {
    // The web copy asks the fetch proxy (worker/) for a page; it's
    // answered as the page's site would, the way the proxy passes it on.
    const raw = new URL(route.request().url());
    const u = /\.workers\.dev$/.test(raw.hostname) && raw.searchParams.get("url") || raw.href;
    asked.push(u);
    const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "X-Final-Url", "x-final-url": u };
    const hit = answers.find(([t]) => (typeof t === "string" ? u.startsWith(t) : t.test(u)));
    if (!hit || !hit[1]) return route.fulfill({ status: 404, body: "", headers: cors });
    const type = /\.json$/.test(hit[1]) ? "application/json" : /\.txt$/.test(hit[1]) ? "text/plain" : "text/html";
    route.fulfill({ status: 200, body: fixture(hit[1]), headers: { "content-type": type + "; charset=utf-8", ...cors } });
  });
  await p.goto(ROOT);
  await p.waitForFunction(() => window.Waypage && window.Waypage.save && window.Waypage.store);
  const got = await p.evaluate(async (url) => {
    try {
      const meta = await window.Waypage.save.save(url);
      return { meta, html: await window.Waypage.store.readPage(meta.id) };
    } catch (e) { return { error: String(e && e.message) }; }
  }, url);
  await ctx.close();
  if (got.error) throw new Error(got.error);
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP + "/" + got.meta.title.replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + ".html", got.html);
  return { meta: got.meta, html: got.html, asked };
}

// Runs `fn(arg)` in the app with `answers` standing in for the network,
// as saveWith does, for the calls that aren't a whole save (Find chapters).
// `setup(page)` runs before the app loads (a function the page may call).
async function inPage(browser, answers, fn, arg, setup) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const p = await ctx.newPage();
  if (setup) await setup(p);
  const asked = [];
  await ctx.route((u) => !u.href.startsWith(ROOT), (route) => {
    const raw = new URL(route.request().url());
    const u = /\.workers\.dev$/.test(raw.hostname) && raw.searchParams.get("url") || raw.href;
    asked.push(u);
    const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "X-Final-Url", "x-final-url": u };
    const hit = answers.find(([t]) => (typeof t === "string" ? u.startsWith(t) : t.test(u)));
    if (!hit || !hit[1]) return route.fulfill({ status: 404, body: "", headers: cors });
    // A function answers with the page itself, or a status to fail with.
    if (typeof hit[1] === "function") {
      const got = hit[1](u);
      return route.fulfill({ status: typeof got === "number" ? got : 200, body: typeof got === "number" ? "" : got, headers: { "content-type": "text/html; charset=utf-8", ...cors } });
    }
    route.fulfill({ status: 200, body: fixture(hit[1]), headers: { "content-type": (/\.json$/.test(hit[1]) ? "application/json" : "text/html") + "; charset=utf-8", ...cors } });
  });
  await p.goto(ROOT);
  await p.waitForFunction(() => window.Waypage && window.Waypage.save && window.Waypage.store);
  const got = await p.evaluate(fn, arg);
  await ctx.close();
  return { got, asked };
}

// What the saved page says, worked out in Node without a DOM: enough to
// check the shape of a thread.
const count = (html, re) => (html.match(re) || []).length;
const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ");

// Wuxiaworld's API speaks gRPC-web text: base64 of a framed protobuf.
// Built here from scratch, as the site's replies are, so the app's
// reader is checked against bytes it didn't write.
const pb = {
  v: (n) => { const b = []; while (n >= 128) { b.push((n % 128) | 128); n = Math.floor(n / 128); } b.push(n); return b; },
  s: (f, x) => { const u = [...Buffer.from(x, "utf8")]; return [...pb.v(f * 8 + 2), ...pb.v(u.length), ...u]; },
  m: (f, b) => [...pb.v(f * 8 + 2), ...pb.v(b.length), ...b],
  n: (f, n) => [...pb.v(f * 8), ...pb.v(n)],
  dec: (f, units) => pb.m(f, pb.n(1, units)),
};
const grpcText = (msg) => Buffer.from([0, (msg.length >>> 24) & 255, (msg.length >>> 16) & 255, (msg.length >>> 8) & 255, msg.length & 255, ...msg]).toString("base64");
const wwChapterMsg = (name, slug, number, extra = []) => [...pb.s(2, name), ...pb.s(3, slug), ...pb.dec(4, number), ...pb.n(17, number), ...extra];
const WW_NOVEL = [...pb.n(1, 77), ...pb.s(2, "A Long Road"), ...pb.s(3, "a-long-road"), ...pb.n(4, 1), ...pb.m(10, pb.s(1, "https://cdn.example/cover.jpg")), ...pb.m(13, pb.s(1, "Some Author")), ...pb.m(14, pb.dec(3, 2)), ...pb.s(16, "Fantasy"), ...pb.s(16, "Action")];
const WW_LIST = [
  // out of order and in two groups, with the third chapter locked and the fourth past the free ones
  ...pb.m(1, [...pb.n(1, 1), ...pb.s(2, "Book 1"), ...pb.m(6, wwChapterMsg("Chapter 2", "chapter-2", 2)), ...pb.m(6, wwChapterMsg("Chapter 1", "chapter-1", 1))]),
  ...pb.m(1, [...pb.n(1, 2), ...pb.s(2, "Book 2"), ...pb.m(6, wwChapterMsg("Chapter 3", "chapter-3", 3, pb.m(16, pb.m(1, pb.n(1, 0))))), ...pb.m(6, wwChapterMsg("Chapter 4", "chapter-4", 4))]),
];
async function wwRoute(ctx, asked) {
  await ctx.route((u) => u.hostname === "api2.wuxiaworld.com", (route) => {
    const req = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const call = new URL(req.url()).pathname.replace("/wuxiaworld.api.v2.", "");
    const sent = Buffer.from(req.postData() || "", "base64").toString("latin1");
    asked.push(call + (/chapter-3/.test(sent) ? " chapter-3" : ""));
    const reply = (msg) => route.fulfill({ status: 200, body: grpcText(msg), headers: { ...cors, "content-type": "application/grpc-web-text" } });
    if (call === "Novels/GetNovel") return reply(pb.m(1, WW_NOVEL));
    if (call === "Chapters/GetChapterList") return reply(WW_LIST);
    if (call === "Chapters/GetChapter") {
      const locked = /chapter-3/.test(sent);
      const item = [...pb.s(2, locked ? "Chapter 3" : "Chapter 1"), ...pb.s(3, locked ? "chapter-3" : "chapter-1"),
        ...(locked ? [] : [...pb.m(5, pb.s(1, "<p>The road was long, and it was a good one to walk down.</p>")), ...pb.m(19, pb.s(1, "<p>Thanks for reading, more soon.</p>"))])];
      return reply(pb.m(1, item));
    }
    route.fulfill({ status: 404, body: "", headers: cors });
  });
}

(async () => {
  const server = await startServer();
  const browser = await pw.chromium.launch();
  try {
    await test("GitHub: a pull request saves its post and every comment", async () => {
      const { meta, html } = await saveWith(browser, "https://github.com/danielnoam/waypage/pull/182", [
        ["https://api.github.com/repos/danielnoam/waypage/issues/182/comments", "github-issue-comments.json"],
        ["https://api.github.com/repos/danielnoam/waypage/issues/182", "github-issue.json"],
      ]);
      assert.strictEqual(meta.title, "docs: architecture, formats, pipeline, developing and user guide #182");
      assert.strictEqual(meta.site, "GitHub");
      assert.strictEqual(meta.byline, "danielnoam/waypage · Pull request, closed");
      assert.strictEqual(meta.url, "https://github.com/danielnoam/waypage/pull/182");
      assert.strictEqual(count(html, /class="co-comment"/g), 1);
      assert.ok(/<h2[^>]*>Comments \(1\)<\/h2>/.test(html), "a Comments heading with the count");
      assert.ok(/class="co-who"><strong>omri-ehud<\/strong>/.test(html), "the author over the post");
    });

    await test("GitHub: a code file is saved as code, from its raw copy", async () => {
      const { meta, html, asked } = await saveWith(browser, "https://github.com/danielnoam/waypage/blob/main/server.js", [
        ["https://raw.githubusercontent.com/danielnoam/waypage/main/server.js", "github-server.js.txt"],
      ]);
      assert.strictEqual(meta.title, "server.js");
      assert.strictEqual(meta.byline, "danielnoam/waypage");
      assert.ok(!asked.some((u) => u.startsWith("https://github.com/danielnoam/waypage/blob/")), "the page itself isn't fetched");
      assert.strictEqual(count(html, /<pre>/g), 1);
      assert.ok(plain(html).includes("createServer"), "the code is there");
    });

    await test("GitHub: a repo is its README, titled by the repo", async () => {
      const { meta, html } = await saveWith(browser, "https://github.com/danielnoam/waypage", [
        ["https://github.com/danielnoam/waypage", "github-repo.html"],
      ]);
      assert.strictEqual(meta.title, "danielnoam/waypage");
      assert.strictEqual(meta.site, "GitHub");
      assert.ok(/<h2[^>]*>Library<\/h2>/.test(html), "the README's headings");
      assert.ok(!/Go to file|Latest commit/.test(plain(html)), "no file list");
    });

    await test("GitHub: a release is its notes, titled by the release", async () => {
      const { meta, html } = await saveWith(browser, "https://github.com/danielnoam/waypage/releases/tag/app-v1.65.1", [
        ["https://github.com/danielnoam/waypage/releases/tag/app-v1.65.1", "github-release.html"],
      ]);
      assert.strictEqual(meta.title, "Waypage 1.65.1");
      assert.strictEqual(meta.site, "GitHub");
      assert.strictEqual(meta.byline, "danielnoam/waypage");
      assert.ok(/<h3[^>]*>Added<\/h3>/.test(html), "the notes' headings");
      assert.ok(plain(html).includes("Live clips"), "the notes");
      assert.ok(!/Choose a tag to compare|commits to main since this release/.test(plain(html)), "none of GitHub's header");
    });

    await test("GitHub: when the API fails, the page is read as before", async () => {
      const { meta } = await saveWith(browser, "https://github.com/danielnoam/waypage/pull/182", [
        ["https://api.github.com/", null],
        ["https://github.com/danielnoam/waypage/pull/182", "github-repo.html"],
      ]);
      assert.strictEqual(meta.site, "GitHub");
    });
    await test("Hacker News: the story link and every comment, nested in HN's order", async () => {
      const { meta, html } = await saveWith(browser, "https://news.ycombinator.com/item?id=50331957", [
        ["https://news.ycombinator.com/item?id=50331957", "hn-item.html"],
      ]);
      assert.strictEqual(meta.title, "Bones may release proteins that slow aging and extend life span");
      assert.strictEqual(meta.site, "Hacker News");
      assert.ok(count(html, /class="co-comment"/g) >= 85, "about 89 comments, a few may be deleted: " + count(html, /class="co-comment"/g));
      assert.ok(count(html, /class="co-replies"/g) > 10, "replies nested");
      const first = html.indexOf("<strong>Qem</strong>");
      assert.ok(first > 0 && first === html.indexOf('class="co-who"><strong>', html.indexOf("co-thread")) + 'class="co-who">'.length, "HN's top comment comes first");
      assert.ok(!/>reply</.test(html), "no reply links");
      assert.ok(!/>next</.test(html) && meta.next === "", "no next-chapter guess from HN's own 'next' links");
    });

    await test("Hacker News: an Ask HN keeps its question's text", async () => {
      const { meta, html } = await saveWith(browser, "https://news.ycombinator.com/item?id=50306776", [
        ["https://news.ycombinator.com/item?id=50306776", "hn-ask.html"],
      ]);
      assert.ok(meta.title.startsWith("Ask HN: What's it like working at Google nowadays?"), meta.title);
      const thread = html.indexOf("co-thread");
      assert.ok(plain(html.slice(0, thread)).trim().length > 200, "the question's text above the comments");
    });

    await test("Stack Overflow: the question, the accepted answer first, then the best, five in all", async () => {
      const { meta, html } = await saveWith(browser, "https://stackoverflow.com/questions/1642028/what-is-the-operator-in-c-c", [
        [/^https:\/\/api\.stackexchange\.com\/2\.3\/questions\/1642028\/answers\?site=stackoverflow\.com&/, "se-a-other.json"],
        [/^https:\/\/api\.stackexchange\.com\/2\.3\/questions\/1642028\?site=stackoverflow\.com&/, "se-q-other.json"],
      ]);
      assert.strictEqual(meta.title, "What is the '-->' operator in C/C++?");
      assert.strictEqual(meta.site, "Stack Overflow");
      assert.strictEqual(meta.licence, "stackexchange");
      assert.strictEqual(count(html, /class="co-comment( co-accepted)?"/g), 5);
      assert.ok(/<article class="co-comment co-accepted"><p class="co-who"><strong>Charles Salvia<\/strong> · Accepted answer · 9,981 votes/.test(html), "the accepted answer, named, first");
      assert.ok(html.indexOf("Charles Salvia") < html.indexOf("unsynchronized"), "then by votes");
      assert.ok(/21 more answers on Stack Overflow/.test(html));
      assert.ok(/CC BY-SA, by the people named above/.test(html), "the licence line");
      assert.ok(/<pre><code>/.test(html), "code blocks kept");
    });

    await test("Stack Overflow: a browser check in front of the page doesn't matter, the API answers", async () => {
      const { meta } = await saveWith(browser, "https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array", [
        [/^https:\/\/api\.stackexchange\.com\/2\.3\/questions\/11227809\/answers\?/, "se-a-sorted.json"],
        [/^https:\/\/api\.stackexchange\.com\/2\.3\/questions\/11227809\?/, "se-q-sorted.json"],
        ["https://stackoverflow.com/", "so-challenge.html"],
      ]);
      assert.strictEqual(meta.title, "Why is conditional processing of a sorted array faster than of an unsorted array?");
      assert.ok(meta.minutes >= 5, "the answers are long: " + meta.minutes);
    });

    await test("Reddit: the post's picture, then the comment tree, best first", async () => {
      const { meta, html, asked } = await saveWith(browser, "https://www.reddit.com/r/starcitizen/comments/1xlzyn3/olli_says_hes_departing_from_cig/", [
        ["https://www.reddit.com/comments/1xlzyn3/.json?raw_json=1", "reddit-post.json"],
      ]);
      assert.strictEqual(meta.title, "Olli says he's departing from CIG");
      assert.strictEqual(meta.site, "Reddit");
      assert.ok(meta.byline.startsWith("r/starcitizen · u/"), meta.byline);
      assert.ok(!asked.some((u) => u.startsWith("https://www.reddit.com/r/")), "the page itself isn't fetched");
      assert.ok(/<img[^>]*>/.test(html.slice(0, html.indexOf("co-thread"))), "the picture above the comments");
      assert.ok(count(html, /class="co-comment"/g) > 100, "comments: " + count(html, /class="co-comment"/g));
      assert.ok(count(html, /class="co-replies"/g) > 20, "replies nested");
      assert.ok(!/&lt;div class="md"/.test(html), "comment HTML isn't shown as text");
      assert.ok(/class="co-who"><strong>u\/[^<]+<\/strong> · [\d,]+ points?/.test(html), "who and points over each comment");
    });

    await test("Discourse: a forum known by its page saves the topic's posts from its JSON", async () => {
      const page = "https://users.rust-lang.org/t/official-way-to-read-the-raw-bytes-of-a-struct-i-didnt-define/143341";
      const { meta, html } = await saveWith(browser, page, [
        ["https://users.rust-lang.org/t/143341.json", "discourse-topic.json"],
        [page, "discourse-topic.html"],
      ]);
      assert.strictEqual(meta.title, "“Official” way to read the raw bytes of a `struct` I didn’t define");
      assert.strictEqual(meta.site, "users.rust-lang.org");
      assert.strictEqual(count(html, /class="co-comment"/g), 39);
      assert.ok(/<h2[^>]*>Replies \(39\)<\/h2>/.test(html));
      assert.ok(!/\d+×\d+ [\d.]+ [KM]B/.test(plain(html)), "no picture size captions");
    });

    await test("Bluesky: the post and its replies, from the public API", async () => {
      const { meta, html } = await saveWith(browser, "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l", [
        ["https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle", "bsky-handle.json"],
        ["https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread", "bsky-thread.json"],
      ]);
      assert.strictEqual(meta.site, "Bluesky");
      assert.ok(meta.title.startsWith("👋 Bluesky is an open social network"), meta.title);
      assert.ok(meta.title.length <= 81, "a post's title is its first words");
      assert.ok(meta.byline.includes("@bsky.app"), meta.byline);
      assert.ok(count(html, /class="co-comment"/g) >= 10, "replies: " + count(html, /class="co-comment"/g));
    });

    await test("Mastodon: any server's post, known by its address, with the replies as a tree", async () => {
      const { meta, html } = await saveWith(browser, "https://mastodon.social/@Gargron/117547414168269934", [
        ["https://mastodon.social/api/v1/statuses/117547414168269934/context", "mastodon-context.json"],
        ["https://mastodon.social/api/v1/statuses/117547414168269934", "mastodon-status.json"],
      ]);
      assert.strictEqual(meta.site, "mastodon.social");
      assert.ok(meta.byline.includes("@Gargron"), meta.byline);
      assert.strictEqual(count(html, /class="co-comment"/g), 20);
      assert.ok(count(html, /class="co-replies"/g) >= 1, "replies to replies nested");
    });

    await test("arXiv: an abstract link saves the paper's own web version, formulas as LaTeX", async () => {
      const { meta, html } = await saveWith(browser, "https://arxiv.org/abs/1706.03762", [
        ["https://arxiv.org/html/1706.03762", "arxiv-html.html"],
        ["https://arxiv.org/abs/1706.03762", "arxiv-abs.html"],
      ]);
      assert.strictEqual(meta.title, "Attention Is All You Need");
      assert.strictEqual(meta.site, "arXiv");
      assert.strictEqual(meta.url, "https://arxiv.org/abs/1706.03762");
      assert.ok(meta.byline.startsWith("Ashish Vaswani"), meta.byline);
      assert.ok(meta.minutes > 15, "the whole paper: " + meta.minutes);
      assert.ok(/softmax/.test(html) && /<code>[^<]*\\/.test(html), "formulas as LaTeX");
    });

    await test("arXiv: a paper with no web version is its abstract page, as before", async () => {
      const { meta } = await saveWith(browser, "https://arxiv.org/abs/hep-th/9711200", [
        ["https://arxiv.org/html/hep-th/9711200", null],
        ["https://arxiv.org/abs/hep-th/9711200", "arxiv-old-abs.html"],
      ]);
      assert.ok(/Large N Limit/.test(meta.title), meta.title);
    });

    await test("Lobsters: the story link and the comment tree", async () => {
      const { meta, html } = await saveWith(browser, "https://lobste.rs/s/lt44rt/introducing_kwi_new_kde", [
        ["https://lobste.rs/s/lt44rt.json", "lobsters-story.json"],
      ]);
      assert.strictEqual(meta.title, "Introducing Kwi, a new KDE terminal emulator");
      assert.strictEqual(meta.site, "Lobsters");
      assert.ok(count(html, /class="co-comment"/g) >= 45, "comments: " + count(html, /class="co-comment"/g));
      assert.ok(count(html, /class="co-replies"/g) > 3);
      assert.ok(/The article, on /.test(html));
    });

    await test("Lemmy: the post, its link and the comment tree, from any server's API", async () => {
      const { meta, html } = await saveWith(browser, "https://lemmy.world/post/4242", [
        ["https://lemmy.world/api/v3/post?id=4242", "lemmy-post.json"],
        ["https://lemmy.world/api/v3/comment/list?post_id=4242", "lemmy-comments.json"],
      ]);
      assert.strictEqual(meta.title, "What's the best offline reader?");
      assert.strictEqual(meta.site, "Books · lemmy.world");
      assert.match(meta.byline, /Frequent Flyer · 128 points/);
      assert.strictEqual(count(html, /class="co-comment"/g), 3);
      assert.strictEqual(count(html, /class="co-replies"/g), 1, "Bob's reply sits under Alice's comment");
      assert.match(html, /<strong>something<\/strong>/, "Markdown becomes HTML");
      assert.match(plain(html), /The link, on example\.org/);
      assert.match(plain(html), /\[deleted\]/);
    });

    await test("Substack: the post from its API, on the publication's own domain, with comments", async () => {
      const { meta, html, asked } = await saveWith(browser, "https://www.example-letters.com/p/why-we-read-on-paper", [
        ["https://www.example-letters.com/api/v1/posts/why-we-read-on-paper", "substack-post.json"],
        ["https://www.example-letters.com/api/v1/post/987/comments", "substack-comments.json"],
      ]);
      assert.strictEqual(meta.title, "Why we read on paper");
      assert.match(meta.byline, /^Rosa Field · /);
      assert.ok(!meta.cut);
      assert.match(plain(html), /And why screens are catching up/);
      assert.match(plain(html), /Where screens win/);
      assert.strictEqual(count(html, /class="co-comment"/g), 2);
      assert.match(plain(html), /5 likes/);
      assert.ok(!asked.includes("https://www.example-letters.com/p/why-we-read-on-paper"), "the page itself isn't fetched");
    });

    await test("LessWrong: the post and its comments from the forum's GraphQL API", async () => {
      const { meta, html, asked } = await saveWith(browser, "https://www.lesswrong.com/posts/AbCdEfGhIjKlMnOpQ/notes-on-careful-reading", [
        [/^https:\/\/www\.lesswrong\.com\/graphql\?query=/, "lesswrong.json"],
      ]);
      assert.strictEqual(meta.title, "Notes on careful reading");
      assert.strictEqual(meta.site, "LessWrong");
      assert.match(meta.byline, /^Quill · 87 points/);
      assert.strictEqual(count(html, /class="co-comment"/g), 2);
      assert.strictEqual(count(html, /class="co-replies"/g), 1);
      assert.ok(decodeURIComponent(asked[0]).includes('postId:"AbCdEfGhIjKlMnOpQ"'));
    });

    await test("SpaceBattles: a threadmarked post is a chapter, its thread's threadmarks the contents", async () => {
      const { meta, html } = await saveWith(browser, "https://forums.spacebattles.com/posts/1002/", [
        ["https://forums.spacebattles.com/posts/1002/", "xf-post.html"],
      ]);
      assert.strictEqual(meta.title, "Arc 1.2");
      assert.strictEqual(meta.series, "A Quiet Hive (Worm AU)");
      assert.strictEqual(meta.site, "SpaceBattles");
      assert.strictEqual(meta.byline, "Ashwin");
      assert.strictEqual(meta.next, "https://forums.spacebattles.com/posts/1003/");
      assert.strictEqual(meta.prev, "https://forums.spacebattles.com/posts/1001/");
      assert.match(plain(html), /The bugs were quiet/);
      assert.ok(!/Great chapter/.test(plain(html)), "only the marked post, not the replies under it");
      const { got } = await inPage(browser, [
        [/\/threads\/112233\/threadmarks$/, "xf-threadmarks.html"],
        [/\/threads\/a-quiet-hive-worm-au\.112233\/$/, "xf-post.html"],
      ], async () => {
        const found = await Waypage.save.findChapters("https://forums.spacebattles.com/threads/a-quiet-hive-worm-au.112233/");
        let thrown = null;
        try { await Waypage.save.save("https://forums.spacebattles.com/threads/a-quiet-hive-worm-au.112233/"); } catch (e) { thrown = e.contents ? e.contents.links.length : String(e.message); }
        return { found, thrown };
      });
      assert.strictEqual(got.found.title, "A Quiet Hive (Worm AU)");
      assert.deepStrictEqual(got.found.links, [1001, 1002, 1003].map((n) => "https://forums.spacebattles.com/posts/" + n + "/"));
      assert.strictEqual(got.thrown, 3, "a thread's own link opens its chapters to check");
    });

    await test("Wikisource: a work's subpages are its chapters; a chapter keeps its text and next part", async () => {
      const { meta, html } = await saveWith(browser, "https://en.wikisource.org/wiki/The_Time_Machine_(Wells)/Chapter_2", [
        ["https://en.wikisource.org/wiki/The_Time_Machine_(Wells)/Chapter_2", "ws-chapter.html"],
      ]);
      assert.strictEqual(meta.title, "Chapter 2");
      assert.strictEqual(meta.series, "The Time Machine");
      assert.strictEqual(meta.byline, "H. G. Wells");
      assert.strictEqual(meta.next, "https://en.wikisource.org/wiki/The_Time_Machine_(Wells)/Chapter_3");
      assert.match(plain(html), /none of us quite believed/);
      assert.ok(!/public domain/.test(plain(html)), "the licence box goes");
      const { got } = await inPage(browser, [["https://en.wikisource.org/wiki/The_Time_Machine_(Wells)", "ws-work.html"]],
        () => Waypage.save.findChapters("https://en.wikisource.org/wiki/The_Time_Machine_(Wells)"));
      assert.deepStrictEqual(got.links.map((u) => decodeURIComponent(u).replace(/^.*\//, "")), ["Chapter_1", "Chapter_2", "Chapter_3"]);
    });

    await test("Royal Road behind Cloudflare's browser check: read through the hidden browser", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const p = await ctx.newPage();
      await p.goto(ROOT);
      await p.waitForFunction(() => window.Waypage && window.Waypage.save);
      const found = await p.evaluate(() => {
        const P = Waypage.platform;
        P.fetchText = async (url) => ({ status: 403, url, text: "<html><head><title>Just a moment...</title></head></html>" });
        Object.defineProperty(P, "canRender", { get: () => true, configurable: true });
        window.drawn = [];
        const rows = Array.from({ length: 8 }, (_, i) => '<tr class="chapter-row"><td><a href="/fiction/1/s/chapter/' + (i + 1) + '/c">Chapter ' + (i + 1) + "</a></td></tr>").join("");
        P.render = async (url) => { window.drawn.push(url); return { url, text: "<html><head><title>A Story | Royal Road</title></head><body><h1>A Story</h1><span class=\"tags\"><a class=\"fiction-tag\" href=\"/fictions/search?tagsAdd=fantasy\">Fantasy</a> <a class=\"fiction-tag\" href=\"/fictions/search?tagsAdd=litrpg\">  LitRPG </a><a class=\"fiction-tag\" href=\"/fictions/search?tagsAdd=fantasy\">fantasy</a></span><table id=\"chapters\"><tbody>" + rows + "</tbody></table></body></html>" }; };
        return Waypage.save.findChapters("https://www.royalroad.com/fiction/1/a-story");
      });
      assert.strictEqual(found.links.length, 8);
      // Its tags, offered in Save with options (each once).
      assert.deepStrictEqual(found.siteTags, { site: "Royal Road", tags: ["Fantasy", "LitRPG"] });
      assert.deepStrictEqual(await p.evaluate(() => window.drawn), ["https://www.royalroad.com/fiction/1/a-story"]);
      await ctx.close();
    });

    // Where a story stands (2026-11): Royal Road's label, AO3's chapter
    // count (12/? still going), FanFiction.net's "Status: Complete".
    await test("a story's status: Royal Road, AO3 and FanFiction.net say whether it's finished", async () => {
      const read = (answers, url) => inPage(browser, answers, (u) => Waypage.save.findChapters(u).then((f) => ({ n: f.links.length, status: f.status })), url).then((r) => r.got);
      assert.deepStrictEqual(await read([["https://www.royalroad.com/fiction/5", "rr-fiction.html"]], "https://www.royalroad.com/fiction/5/a-long-road"), { n: 2, status: "hiatus" });
      assert.deepStrictEqual(await read([["https://archiveofourown.org/works/7/navigate", "ao3-navigate.html"], ["https://archiveofourown.org/works/7", "ao3-work.html"]], "https://archiveofourown.org/works/7"), { n: 2, status: "ongoing" });
      assert.deepStrictEqual(await read([["https://www.fanfiction.net/s/42", "ff-story.html"]], "https://www.fanfiction.net/s/42/1/A-Tale"), { n: 2, status: "completed" });
      // A site with no rule says nothing.
      assert.strictEqual((await read([["https://example.com/story", "toc-named.html"]], "https://example.com/story")).status, "");
    });

    // Status from more sites (2026-12): pageStatus reads a site rule's word,
    // else schema.org's creativeWorkStatus, the page's own app data, or a
    // row labelled "Status"; only exact words count, sidebars and footers
    // never do.
    await test("a story's status: sites with no rule are read from JSON-LD, app data or a Status row", async () => {
      const read = (file) => inPage(browser, [["https://example.com/story", file]], (u) => Waypage.save.findChapters(u).then((f) => f.status), "https://example.com/story").then((r) => r.got);
      assert.strictEqual(await read("status-ld.html"), "completed");
      assert.strictEqual(await read("status-data.html"), "ongoing");
      assert.strictEqual(await read("status-dl.html"), "hiatus");
      assert.strictEqual(await read("status-li.html"), "ongoing");
      assert.strictEqual(await read("status-madara.html"), "completed");
      assert.strictEqual(await read("status-side.html"), "", "a sidebar's or footer's Status is not the story's");
      assert.strictEqual(await read("status-unknown.html"), "", "a word we don't know is no status");
    });

    // Syosetu (2026-11): its contents page a hundred to a page, behind the
    // pager's next link; an episode keeps the author's notes before and
    // after it, set apart.
    await test("Syosetu: every page of a serial's episodes, and an episode with its notes", async () => {
      const { got, asked } = await inPage(browser, [["https://ncode.syosetu.com/n1234ab/?p=2", "syosetu-toc-2.html"], ["https://ncode.syosetu.com/n1234ab/", "syosetu-toc.html"]],
        () => Waypage.save.findChapters("https://ncode.syosetu.com/n1234ab/"));
      assert.strictEqual(got.title, "塩の道");
      assert.deepStrictEqual(got.links, [1, 2, 3].map((n) => "https://ncode.syosetu.com/n1234ab/" + n + "/"));
      assert.strictEqual(got.status, "ongoing");
      assert.ok(asked.includes("https://ncode.syosetu.com/n1234ab/?p=2"));
      const { meta, html } = await saveWith(browser, "https://ncode.syosetu.com/n1234ab/2/", [["https://ncode.syosetu.com/n1234ab/2/", "syosetu-ep.html"]]);
      assert.strictEqual(meta.title, "港");
      assert.match(plain(html), /朝の港は静かだった。/);
      assert.strictEqual(count(html, /<blockquote/g), 2, "the notes before and after, set apart");
      assert.ok(plain(html).indexOf("読んでくれて") < plain(html).indexOf("朝の港"), "the note before comes first");
    });

    // Wuxiaworld (1.75.0): the page holds neither the chapter list nor the
    // text, both come from its gRPC-web API. Free chapters only.
    await test("Wuxiaworld: the free chapters, oldest first, then a chapter with its translator's thoughts", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const p = await ctx.newPage();
      const asked = [];
      await wwRoute(ctx, asked);
      await p.goto(ROOT);
      await p.waitForFunction(() => window.Waypage && window.Waypage.save && window.Waypage.store);
      const found = await p.evaluate(() => Waypage.save.findChapters("https://www.wuxiaworld.com/novel/a-long-road"));
      assert.deepStrictEqual(found.links, ["chapter-1", "chapter-2"].map((c) => "https://www.wuxiaworld.com/novel/a-long-road/" + c));
      assert.strictEqual(found.title, "A Long Road");
      assert.strictEqual(found.status, "ongoing");
      assert.strictEqual(found.cover, "https://cdn.example/cover.jpg");
      assert.deepStrictEqual(found.siteTags, { site: "Wuxiaworld", tags: ["Fantasy", "Action"] });
      const got = await p.evaluate(async () => {
        const meta = await Waypage.save.save("https://www.wuxiaworld.com/novel/a-long-road/chapter-1");
        return { meta, html: await Waypage.store.readPage(meta.id) };
      });
      assert.strictEqual(got.meta.title, "Chapter 1");
      assert.strictEqual(got.meta.series, "A Long Road");
      assert.strictEqual(got.meta.byline, "Some Author");
      assert.match(plain(got.html), /The road was long/);
      assert.strictEqual(count(got.html, /<blockquote/g), 1);
      assert.ok(plain(got.html).indexOf("The road was long") < plain(got.html).indexOf("Thanks for reading"));
      // A chapter that comes back empty is locked, and says so.
      const locked = await p.evaluate(() => Waypage.save.save("https://www.wuxiaworld.com/novel/a-long-road/chapter-3").then(() => "", (e) => e.message));
      assert.match(locked, /locked/);
      assert.ok(asked.includes("Chapters/GetChapterList") && asked.includes("Chapters/GetChapter"), asked.join());
      await ctx.close();
    });

    // Any page's own tags (2026-11): schema.org keywords first (machine
    // labels and repeats left out), else the post's rel="tag" links but not
    // a sidebar's tag cloud. Kept on the clip as suggestions.
    await test("a page's own tags: schema.org keywords, or the post's rel=tag links", async () => {
      const { got } = await inPage(browser, [["https://blog.example/ld", "tags-ld.html"], ["https://blog.example/rel", "tags-rel.html"]], async () => {
        const a = await Waypage.save.save("https://blog.example/ld", { mode: "links" });
        const b = await Waypage.save.save("https://blog.example/rel", { mode: "links" });
        return [a.siteTags, b.siteTags];
      });
      assert.deepStrictEqual(got[0], { site: "blog.example", tags: ["Rail travel", "Europe"] });
      assert.deepStrictEqual(got[1], { site: "blog.example", tags: ["Sleeper trains"] });
    });

    // Website sync reads a collection's chapters from any site's contents
    // page, not only the ones with rules of their own.
    await test("Website sync: a contents page with each chapter in a block of its own", async () => {
      const { got } = await inPage(browser, [["https://wanderinginn.example/table-of-contents/", "toc-divs.html"]],
        () => Waypage.save.findChapters("https://wanderinginn.example/table-of-contents/"));
      assert.strictEqual(got.links.length, 24, "every volume's chapters, not the book links or the side's");
      assert.match(got.links[0], /\/01\/01\/1-01\/$/);
      assert.match(got.links[23], /\/02\/24\/2-24\/$/);
      assert.ok(got.links.some((u) => /interlude/.test(u)), "an interlude without a number keeps its place");
      assert.strictEqual(got.cover, "https://wanderinginn.example/cover.jpg");
      assert.strictEqual(got.siteTags, null, "a page with no tags offers none");
    });

    await test("Website sync: arcs in paragraphs of their own are one list", async () => {
      const { got } = await inPage(browser, [["https://parahumans.example/table-of-contents/", "toc-arcs.html"]],
        () => Waypage.save.findChapters("https://parahumans.example/table-of-contents/"));
      assert.strictEqual(got.links.length, 24);
      assert.match(got.links[0], /gestation-1-1\/$/);
      assert.match(got.links[23], /interlude-4\/$/);
      assert.ok(!got.links.some((u) => /donate/.test(u)));
    });

    await test("Website sync: books marked up each their own way are one list", async () => {
      const { got } = await inPage(browser, [["https://guide.example/table-of-contents/", "toc-mixed.html"]],
        () => Waypage.save.findChapters("https://guide.example/table-of-contents/"));
      assert.strictEqual(got.links.length, 15, "the nested first book, the flat second, both prologues");
      assert.match(got.links[0], /\/prologue\/$/);
      assert.match(got.links[14], /chapter-8-y\/$/);
      assert.ok(!got.links.some((u) => /donate/.test(u)));
    });

    await test("Website sync: a chapter list over several pages is read to its end", async () => {
      const { got, asked } = await inPage(browser, [
        ["https://novels.example/a-tale.html?page=2", "toc-paged-2.html"],
        ["https://novels.example/a-tale.html?page=3", "toc-paged-3.html"],
        ["https://novels.example/a-tale.html", "toc-paged-1.html"],
      ], () => Waypage.save.findChapters("https://novels.example/a-tale.html"));
      assert.deepStrictEqual(got.links, Array.from({ length: 16 }, (_, i) => "https://novels.example/a-tale/chapter-" + (i + 1) + ".html"));
      assert.strictEqual(asked.length, 3, "each page once");
    });

    // The NovelFull family: the title page holds the first 30 chapters
    // (readnovelfull) or none (novelbin, a <template> its script copies
    // out), and the whole list comes from /ajax/chapter-archive.
    // Saved from the sites (2026-12), the lists cut to 40 and the last 3.
    const NOVEL = "mmorpg-rebirth-as-an-alchemist";
    await test("Find chapters: readnovelfull's whole list from its chapter archive, not the page's first 30", async () => {
      const { got, asked } = await inPage(browser, [
        ["https://readnovelfull.com/ajax/chapter-archive", "novelfull-archive.html"],
        ["https://readnovelfull.com/" + NOVEL, "novelfull-title.html"],
      ], (u) => Waypage.save.findChapters(u), "https://readnovelfull.com/" + NOVEL + ".html");
      assert.strictEqual(got.links.length, 43);
      assert.strictEqual(got.links[0], "https://readnovelfull.com/" + NOVEL + "/chapter-1-ren.html");
      assert.strictEqual(got.links[42], "https://readnovelfull.com/" + NOVEL + "/chapter-913-escape-zone-a.html");
      assert.ok(asked.includes("https://readnovelfull.com/ajax/chapter-archive?novelId=1701"), asked.join(" "));
    });

    await test("Find chapters: novelbin's list from its chapter archive, its rows inside a template", async () => {
      const { got, asked } = await inPage(browser, [
        ["https://novelbin.me/ajax/chapter-archive", "novelbin-archive.html"],
        ["https://novelbin.me/novel-book/", "novelbin-title.html"],
      ], (u) => Waypage.save.findChapters(u), "https://novelbin.me/novel-book/" + NOVEL);
      assert.strictEqual(got.links.length, 43);
      assert.strictEqual(got.links[0], "https://novelbin.me/novel-book/" + NOVEL + "/chapter-1");
      assert.strictEqual(got.links[42], "https://novelbin.me/novel-book/" + NOVEL + "/chapter-913-escape-zone-a");
      assert.ok(asked.includes("https://novelbin.me/ajax/chapter-archive?novelId=" + NOVEL), asked.join(" "));
    });

    await test("Find chapters: a story's page whose list didn't come gives no chapters, not its tag links", async () => {
      const { got } = await inPage(browser, [
        ["https://novelbin.me/ajax/chapter-archive", null],
        ["https://novelbin.me/novel-book/", "novelbin-title.html"],
      ], (u) => Waypage.save.findChapters(u), "https://novelbin.me/novel-book/" + NOVEL);
      assert.deepStrictEqual(got.links, []);
    });

    await test("Find chapters: NovelCodex's chapters from the site's own list", async () => {
      const { got } = await inPage(browser, [
        ["https://novelcodex.org/api/chapters/" + NOVEL, "novelcodex-chapters.json"],
        ["https://novelcodex.org/novel/", "novelcodex-novel.html"],
      ], (u) => Waypage.save.findChapters(u), "https://novelcodex.org/novel/" + NOVEL);
      assert.deepStrictEqual(got.links, Array.from({ length: 40 }, (_, i) => "https://novelcodex.org/novel/" + NOVEL + "/read/" + (i + 1)));
      assert.strictEqual(got.title, "MMORPG: Rebirth as an Alchemist");
    });

    await test("Website sync: reading a list's page links says which page it is on", async () => {
      const { got } = await inPage(browser, [
        ["https://novels.example/a-tale.html?page=2", "toc-paged-2.html"],
        ["https://novels.example/a-tale.html?page=3", "toc-paged-3.html"],
        ["https://novels.example/a-tale.html", "toc-paged-1.html"],
      ], async () => {
        const said = [];
        const found = await Waypage.save.findChapters("https://novels.example/a-tale.html", false, { onProgress: (e) => said.push(e) });
        return { n: found.links.length, said };
      });
      assert.strictEqual(got.n, 16);
      assert.deepStrictEqual(got.said.map((e) => e.text), ["Reading the list's page 2 of about 3, 6 chapters", "Reading the list's page 3 of about 3, 12 chapters"]);
      assert.ok(got.said.every((e) => e.share > 0 && e.share < 1));
    });

    // Lists over pages in other shapes, made here: ten chapters a page,
    // `foot(n)` what page n has under its list.
    const LIST = "https://lists.example/novel/a-tale/chapters";
    const chapterUrls = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => "https://lists.example/novel/a-tale/chapter-" + (a + i));
    const listPage = (urls, foot, head = "") => `<!doctype html><html><head><title>A Tale</title></head><body><main><div class="wrap"><h1>A Tale</h1><div>${head}</div>
      <div class="grid">${urls.map((u) => `<a class="row" href="${u}"><p>Chapter ${u.split("-").pop()}</p></a>`).join("")}</div>${foot}</div></main></body></html>`;
    const numberOf = (u) => Number((/[?&]page=(\d+)|\/page\/(\d+)/.exec(u) || []).slice(1).find(Boolean) || 1);
    const paged = (last, foot, head) => (u) => { const n = numberOf(u); return listPage(chapterUrls(n * 10 - 9, Math.min(n * 10, last)), foot(n), head); };
    const findIn = (answer, url = LIST) => inPage(browser, [["https://lists.example/", answer]], (u) => {
      // The waits between tries (200 ms at a time) pass at once.
      const real = window.setTimeout;
      let now = Date.now();
      Date.now = () => (now += 5000);
      window.setTimeout = (fn, ms, ...a) => real(fn, ms === 200 ? 1 : ms, ...a);
      const said = [];
      return Waypage.save.findChapters(u, false, { onProgress: (e) => said.push(e.text) }).then((f) => ({ ...f, said }));
    }, url);

    await test("Find chapters: a Next link in a plain box is followed, and the list's order and Next links aren't chapters (NovelNice)", async () => {
      const { got } = await findIn(paged(30, (n) => `<div class="mt-6"><span>Page ${n} / 3</span>${n < 3 ? `<a href="${LIST}?page=${n + 1}&sort=asc">Next <svg></svg></a>` : ""}</div>`,
        `<a href="${LIST}?page=1&sort=desc">Order: Oldest First</a>`));
      assert.deepStrictEqual(got.links, chapterUrls(1, 30));
      assert.strictEqual(got.partial, false);
    });

    await test("Find chapters: a story's page with its newest chapters leads to its whole list, and keeps its own title", async () => {
      const list = paged(30, (n) => (n < 3 ? `<div><a href="${LIST}?page=${n + 1}">Next</a></div>` : ""));
      const story = listPage(chapterUrls(21, 30).reverse(), `<a href="${LIST}">Full index</a>`).replace("<title>A Tale", "<title>The Story").replace("<h1>A Tale", "<h1>The Story");
      const { got } = await findIn((u) => (u.includes("/chapters") ? list(u) : story), "https://lists.example/novel/a-tale");
      assert.deepStrictEqual(got.links, chapterUrls(1, 30));
      assert.strictEqual(got.page, LIST);
      assert.strictEqual(got.title, "The Story");
      // The whole list can't be read: the page's own chapters, said to be partial.
      const { got: less } = await findIn((u) => (u.includes("/chapters") ? 404 : story), "https://lists.example/novel/a-tale");
      assert.deepStrictEqual([less.links, less.partial], [chapterUrls(21, 30), true]);
    });

    await test("Find chapters: a list whose sharing title is the site's own name is named after the story", async () => {
      const named = async (title, h1, og = "Lists — Read Free Novels") => (await findIn(() => listPage(chapterUrls(1, 10), "")
        .replace("<title>A Tale</title>", `<title>${title}</title><meta property="og:title" content="${og}"><meta property="og:site_name" content="Lists">`)
        .replace("<h1>A Tale</h1>", h1))).got.title;
      const got = await Promise.all([
        named("All Chapters — A Tale | Lists", "<h1>A Tale<!-- --> — Chapters</h1>"),
        named("All Chapters — A Tale | Lists", ""),
        named("Table of Contents | Lists", "<h1>Table of Contents</h1>"),
        named("A Tale | Lists", "<h1>Something else</h1>", "A Tale: Chapters"),
      ]);
      // Nothing better: the title as it was. A title that isn't the site's is left alone.
      assert.deepStrictEqual(got, ["A Tale", "A Tale", "Lists — Read Free Novels", "A Tale: Chapters"]);
    });

    await test("Find chapters: page numbers, a drop-down, an icon, Load more and /page/2 all lead on", async () => {
      const three = [1, 2, 3];
      const next = (n, a) => (n < 3 ? a(n + 1) : "");
      const feet = {
        numbers: () => `<div>${three.map((i) => `<a href="${LIST}?page=${i}">${i}</a>`).join("")}</div>`,
        "numbers in a pager": () => `<div class="pagination">${three.map((i) => `<a href="${LIST}?page=${i}">${i}</a>`).join("")}</div>`,
        "a drop-down": () => `<select>${three.map((i) => `<option value="/novel/a-tale/chapters?page=${i}">${i * 10 - 9} - ${i * 10}</option>`).join("")}</select>`,
        "an icon": (n) => next(n, (i) => `<div class="pagination"><a title="Next page" href="${LIST}?page=${i}"><svg></svg></a></div>`),
        "Next chapters": (n) => next(n, (i) => `<div class="pagination"><a href="${LIST}?page=${i}">Next chapters</a></div>`),
        "Load more": (n) => next(n, (i) => `<div><a href="${LIST}?page=${i}">Load more</a></div>`),
        "/page/2": (n) => next(n, (i) => `<div><a href="${LIST}/page/${i}">Next</a></div>`),
      };
      await Promise.all(Object.entries(feet).map(async ([name, foot]) => {
        const { got } = await findIn(paged(30, foot));
        assert.deepStrictEqual(got.links, chapterUrls(1, 30), name);
      }));
    });

    await test("Find chapters: a last page of two chapters counts, and a list made of ?page= links stays whole", async () => {
      const { got } = await findIn(paged(22, (n) => (n < 3 ? `<div class="pagination"><a href="${LIST}?page=${n + 1}">Next</a></div>` : "")));
      assert.deepStrictEqual(got.links, chapterUrls(1, 22));
      const comic = Array.from({ length: 12 }, (_, i) => LIST + "?page=" + (i + 2));
      const { got: own } = await findIn(() => listPage([], comic.map((u, i) => `<a href="${u}">Chapter ${i + 1}</a>`).join("")));
      assert.deepStrictEqual(own.links, comic);
    });

    await test("Find chapters: a list page that fails is tried again; one that never comes is said, and past 40 pages is read", async () => {
      const foot = (last) => (n) => (n < last ? `<div class="pagination"><a href="${LIST}?page=${n + 1}">Next</a></div>` : "");
      let failed = 0;
      const once = paged(30, foot(3));
      const { got } = await findIn((u) => (numberOf(u) === 2 && !failed++ ? 500 : once(u)));
      assert.deepStrictEqual([got.links, got.partial], [chapterUrls(1, 30), false]);
      assert.ok(got.said.includes("Page 2 didn't load. Trying again in 2 s"), got.said.join(" | "));
      const { got: cut, asked } = await findIn((u) => (numberOf(u) === 3 ? 429 : once(u)));
      assert.deepStrictEqual([cut.links, cut.partial], [chapterUrls(1, 20), true]);
      assert.ok(cut.said.includes("The site asked to slow down. Trying page 3 again in 5 s"), cut.said.join(" | "));
      assert.strictEqual(asked.filter((u) => numberOf(u) === 3).length, 4);
      const { got: long } = await findIn(paged(450, foot(45)));
      assert.deepStrictEqual([long.links.length, long.partial], [450, false]);
    });

    await test("Find chapters: Stop ends the wait before another try, keeping what was read", async () => {
      const { got } = await inPage(browser, [["https://lists.example/", (u) => (numberOf(u) === 2 ? 500 : listPage(chapterUrls(1, 10), `<a href="${LIST}?page=2">Next</a>`))]], async (u) => {
        const signal = { stopped: false };
        const at = Date.now();
        const found = await Waypage.save.findChapters(u, false, { signal, onProgress: (e) => { if (/Trying again/.test(e.text)) signal.stopped = true; } });
        return { n: found.links.length, partial: found.partial, ms: Date.now() - at };
      }, LIST);
      assert.deepStrictEqual([got.n, got.partial], [10, false]);
      assert.ok(got.ms < 1900, got.ms + " ms");
    });

    // A list whose pager is buttons the page's script answers (no address
    // to fetch): drawn in the hidden browser and clicked through by
    // PAGER_WALK. Here the "hidden browser" is a frame holding such a page,
    // the walker run in it as PageRender runs it, ten chapters a page
    // (toc-buttons.html; -newest lists them newest first).
    // The app's own page allows no eval, so the walk runs in a page of its
    // own (as PageRender's WebView is), driven from here, and its replies are
    // passed back to the app's onProgress.
    const walkIn = async (html, collect, stopAfter) => {
      const ctx = await browser.newContext();
      const w = await ctx.newPage();
      await w.setContent(html);
      const replies = [];
      let r = { done: false };
      for (let i = 0; i < 2000 && !r.done; i++) {
        r = JSON.parse(await w.evaluate(collect));
        replies.push(r);
        if (stopAfter && r.n >= stopAfter) break;
        await new Promise((go) => setTimeout(go, 5));
      }
      const collected = await w.evaluate(() => window.__wpOut);
      await ctx.close();
      return { replies, collected };
    };
    const buttons = (opts = {}) => {
      const page = opts.newest ? "toc-buttons-newest.html" : "toc-buttons.html";
      return inPage(browser, [["https://serial.example/story/", page]], async ({ canRender }) => {
        Object.defineProperty(Waypage.platform, "canRender", { get: () => canRender, configurable: true });
        const drawn = [];
        Waypage.platform.render = async (u, o) => {
          drawn.push({ u, list: o.collect && JSON.parse(o.collect.slice(o.collect.lastIndexOf(")(") + 2, -1)).list });
          if (o.onId) o.onId("r1");
          if (!o.collect || !o.collect.startsWith("(" + Waypage.save.PAGER_WALK.toString() + ")(")) throw new Error("not the walker");
          const { replies, collected } = await window.__walk(o.collect);
          if (o.onProgress) replies.forEach(o.onProgress);
          return { url: u, text: "<html></html>", collected };
        };
        const said = [];
        const signal = { stopped: false, current: "" };
        const found = await Waypage.save.findChapters("https://serial.example/story/", false, { signal, onProgress: (e) => said.push(e.text) });
        return { links: found.links, drawn, said, current: signal.current };
      }, { canRender: opts.canRender !== false }, (p) => p.exposeFunction("__walk", (collect) => walkIn(fixture(page), collect, opts.stopAfter || 0)));
    };
    const serial = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => "https://serial.example/story/chapter-" + (a + i));

    await test("Find chapters: a pager of buttons is clicked through in the hidden browser, every page's chapters", async () => {
      const { got } = await buttons();
      assert.deepStrictEqual(got.links, serial(1, 25));
      assert.strictEqual(got.drawn.length, 1, "one draw, clicked through");
      assert.strictEqual(got.drawn[0].list, "#chapters", "the list's own block is read, not the page around it");
      assert.strictEqual(got.current, "r1", "Stop can reach the walk");
      assert.ok(got.said.includes("Reading the list's page 2 of about 3, 10 chapters"), got.said.join(" | "));
    });

    await test("Find chapters: a newest-first pager of buttons comes back in reading order", async () => {
      const { got } = await buttons({ newest: true });
      assert.deepStrictEqual(got.links, serial(1, 25));
    });

    await test("Find chapters: stopped part way, a pager of buttons keeps the pages read", async () => {
      const { got } = await buttons({ stopAfter: 2 });
      assert.deepStrictEqual(got.links, serial(1, 20));
    });

    await test("Find chapters: without the hidden browser, a pager of buttons gives the first page only", async () => {
      const { got } = await buttons({ canRender: false });
      assert.deepStrictEqual(got.links, serial(1, 10));
      assert.strictEqual(got.drawn.length, 0, "nothing drawn");
    });

    await test("Find chapters: a pager is told apart as links or buttons", async () => {
      const { got } = await inPage(browser, [], () => {
        const read = (pager) => {
          const doc = new DOMParser().parseFromString('<!doctype html><html><body><main><ul id="c">' +
            [1, 2, 3, 4].map((n) => '<li><a href="https://s.example/c/' + n + '">Chapter ' + n + "</a></li>").join("") + "</ul>" + pager + "</main></body></html>", "text/html");
          const links = [...doc.querySelectorAll("#c a")].map((a) => ({ url: a.href, text: a.textContent, a }));
          const p = Waypage.save.pagerOf(doc, "https://s.example/list", links);
          return { next: p.next, button: p.button, total: p.total };
        };
        return {
          link: read('<div class="pagination"><a href="https://s.example/list?page=2">2</a><a href="https://s.example/list?page=2">Next</a></div>'),
          hash: read('<div class="pagination"><a href="#">Next</a></div>'),
          script: read('<nav><a href="javascript:void(0)">›</a></nav>'),
          numbers: read('<div class="pager"><button>1</button><button>2</button><button>7</button></div>'),
          off: read('<div class="pagination"><button disabled>Next</button></div>'),
          none: read("<p>No more.</p>"),
        };
      });
      assert.deepStrictEqual(got.link, { next: "https://s.example/list?page=2", button: false, total: 2 });
      assert.strictEqual(got.hash.button, true);
      assert.strictEqual(got.script.button, true);
      assert.deepStrictEqual(got.numbers, { next: null, button: true, total: 7 });
      assert.strictEqual(got.off.button, false, "a Next that is turned off is no pager to walk");
      assert.deepStrictEqual(got.none, { next: null, button: false, total: 0 });
    });

    // comix.to: the title page is drawn in the hidden browser, five rows
    // to a page here (twenty on the site), by a stand-in for it that answers
    // from a made-up catalogue: Official has 1-12, Violet Scans 1-30,
    // Hades Scans 1-29.
    // comix.to: the title's list is walked in the hidden browser by the
    // app's own script (PageRender `collect`). Here the "hidden browser" is a
    // frame holding a page like the site's: five rows a page, newest first,
    // a pager of eight numbers around the one on show, and a click that
    // swaps the rows a moment later. `refuse` pages ignore their first click,
    // as the site's firewall does now and then. `book`: group → [name,
    // chapters], a chapter a number or [number, label].
    const comix = (url, { canRender = true, title = "comix-title.html", book, refuse = [], answers = [], find = {} }) => inPage(browser, [
      ...answers,
      ["https://comix.to/title/1w0v-the-perks", title],
    ], async ({ url, canRender, book, refuse, find }) => {
      const drawn = [];
      const said = [];
      window.__wpClicks = 0;
      Object.defineProperty(Waypage.platform, "canRender", { get: () => canRender, configurable: true });
      const rowsFor = (group) => {
        const rows = [];
        for (const g of Object.keys(book)) {
          if (group != null && group !== g) continue;
          for (const c of book[g][1]) {
            const [n, label] = Array.isArray(c) ? c : [c, "Ch." + c];
            rows.push({ g, n, label });
          }
        }
        return rows.sort((a, b) => b.n - a.n || Number(b.g) - Number(a.g));
      };
      Waypage.platform.render = async (u, opts) => {
        drawn.push({ u, opts });
        if (/\/browse\?q=/.test(u)) return { url: u, text: "<body>" + "A result. ".repeat(60) + (window.__found || "") + "</body>" };
        if (!opts.collect) return null;
        const q = new URL(u).searchParams;
        const rows = rowsFor(q.get("group_id"));
        // The script sent is the walker's own source, with its options.
        if (!opts.collect.startsWith("(" + Waypage.save.COMIX_WALK.toString() + ")(")) throw new Error("not the walker");
        const o = JSON.parse(opts.collect.slice(opts.collect.lastIndexOf(")(") + 2, -1));
        const box = document.createElement("div");
        document.body.append(box);
        sessionStorage.removeItem("__wpC");
        delete window.__wpC;
        const pages = Math.max(1, Math.ceil(rows.length / 5));
        // The site's firewall: a refused page shows a 403 in the request's
        // timing, ignores clicks on it (the page caches its answer), and
        // comes when its address is loaded (`__wpLoad`) after a pause.
        const blocked = new Set(), fake = [], loads = [];
        const entries = performance.getEntriesByType.bind(performance);
        performance.getEntriesByType = (t) => (t === "resource" ? [...entries(t), ...fake] : entries(t));
        window.__wpTune = { delays: [20, 40, 80], gap: 4 };
        let cleared = new Set();
        window.__wpLoad = (href) => {
          const k = Number(new URL(href).searchParams.get("page"));
          loads.push(k);
          for (let i = fake.length - 1; i >= 0; i--) if (fake[i].name.includes("page=" + k + "&")) fake.splice(i, 1);
          blocked.delete(k); cleared.add(k);
          setTimeout(() => show(k), 5);
        };
        const show = (n) => {
          // As the site's: eight numbers, the page on show and three after it.
          const from = Math.max(1, Math.min(n - 4, pages - 7));
          box.innerHTML = rows.slice((n - 1) * 5, n * 5).map((r) =>
            '<div class="mchap-row"><a class="mchap-row__primary" href="/title/1w0v-the-perks/' + r.g + String(r.n).replace(".", "") + "-chapter-" + r.n + '"><span class="mchap-row__ch">' + r.label + '</span></a>' +
            '<a class="mchap-row__group" href="/groups/' + r.g + '">' + book[r.g][0] + "</a></div>").join("") +
            '<div class="npager">' + Array.from({ length: Math.min(8, pages) }, (_, i) => from + i).map((k) => '<button class="npager__num' + (k === n ? " is-active" : "") + '">' + k + "</button>").join("") + "</div>";
          box.querySelectorAll(".npager__num").forEach((b) => b.addEventListener("click", () => {
            const k = Number(b.textContent);
            if (blocked.has(k)) return;
            if (refuse.includes(k) && !cleared.has(k)) { blocked.add(k); fake.push({ name: "https://comix.to/api/v1/manga/x/chapters?page=" + k + "&limit=20", responseStatus: 403 }); return; }
            window.__wpClicks++;
            fake.push({ name: "https://comix.to/api/v1/manga/x/chapters?page=" + k + "&limit=20", responseStatus: 200 });
            setTimeout(() => show(k), 5);
          }));
        };
        show(Math.min(pages, Number(q.get("page") || 1)));
        let r = { done: false };
        for (let i = 0; i < 5000 && !r.done; i++) {
          r = JSON.parse(Waypage.save.COMIX_WALK(o));
          if (opts.onProgress) opts.onProgress(r);
          await new Promise((go) => setTimeout(go, 2));
        }
        performance.getEntriesByType = entries;
        delete window.__wpTune; delete window.__wpLoad;
        window.__wpLoads = loads;
        const collected = window.__wpOut;
        box.remove();
        return { url: u, text: "<html></html>", collected };
      };
      let found = null, error = null;
      const progress = [];
      try { found = await Waypage.save.findChapters(url, false, { ...find, onProgress: find.progress ? (e) => progress.push(e) : undefined }); } catch (e) { error = e.message; }
      return { found, error, err: error, progress, clicks: window.__wpClicks, loads: window.__wpLoads || [], drawn: drawn.map((d) => ({ u: d.u, walk: d.opts.collect ? d.opts.collect.slice(d.opts.collect.lastIndexOf(")(") + 2, -1) : "", collect: !!d.opts.collect, maxMs: d.opts.maxMs, retryMs: d.opts.retryMs })) };
    }, { url, canRender, book, refuse, find });
    const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const chapters = (g, nums) => nums.map((n) => "https://comix.to/title/1w0v-the-perks/" + g + String(n).replace(".", "") + "-chapter-" + n);
    const BOOK = { 9897: ["Official", range(1, 12)], 307: ["Violet Scans", range(1, 30)], 10728: ["Hades Scans", range(1, 29)] };

    await test("comix.to: a link with a group reads that group's whole list in the hidden browser, in reading order", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: BOOK });
      assert.ok(got.found, "found: " + got.error);
      assert.deepStrictEqual(got.found.links, chapters(307, range(1, 30)));
      assert.strictEqual(got.found.page, "https://comix.to/title/1w0v-the-perks?group_id=307", "kept to the group for the next sync");
      assert.strictEqual(got.found.status, "ongoing", "the title's status, from its page's data");
      assert.strictEqual(got.found.title, "The Perks of Being an S-Class Heroine");
      assert.strictEqual(got.drawn.length, 1, "one walk of six pages, not a load a page");
      assert.ok(got.drawn[0].collect && got.drawn[0].maxMs >= 120000 && got.drawn[0].retryMs > 0, "walked, with time for a long list and loads again when turned away");
    });

    await test("comix.to: no group takes the most complete of Official and the newest's group", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks", { book: BOOK });
      assert.deepStrictEqual(got.found.links, chapters(307, range(1, 30)), "Official has 12 of 30: Violet's");
      assert.strictEqual(got.found.page, "https://comix.to/title/1w0v-the-perks?group_id=307");
    });

    await test("comix.to: an official group with nine in ten of the chapters is taken", async () => {
      const book = { ...BOOK, 9897: ["Official", range(1, 28)] };
      const { got } = await comix("https://comix.to/title/1w0v-the-perks", { book });
      assert.strictEqual(got.found.page, "https://comix.to/title/1w0v-the-perks?group_id=9897");
      assert.deepStrictEqual(got.found.links.slice(-3), [...chapters(9897, [28]), ...chapters(307, [29, 30])], "and its last two from Violet: " + got.found.links.slice(-3).join(" "));
    });

    await test("comix.to: chapters the group skipped come from Official, then the busiest group; a whole volume is left out", async () => {
      const book = {
        9897: ["Official", [7, 12]],
        307: ["Violet Scans", [...range(1, 30).filter((n) => n !== 7 && n !== 8 && n !== 12), [0, "Vol.3"]]],
        10728: ["Hades Scans", [...range(1, 29), 8.5]],
        5: ["Tiny Scans", [8]],
      };
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book });
      const want = range(1, 30).map((n) => n === 7 || n === 12 ? chapters(9897, [n])[0] : n === 8 ? chapters(10728, [8])[0] : chapters(307, [n])[0]);
      assert.deepStrictEqual(got.found.links, want, "7 and 12 Official's, 8 Hades' (more chapters than Tiny's), no 8.5, no Vol.3");
    });

    await test("comix.to: a page the site turned away is seen at once and sent again by its address, not by a second click", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: BOOK, refuse: [2, 4, 5] });
      assert.deepStrictEqual(got.found.links, chapters(307, range(1, 30)), "none missed");
      assert.strictEqual(got.loads[0], 2, "the refused page is sent again by its address, not by a second click");
      assert.deepStrictEqual(got.loads, [2, 3, 4, 5, 6], "and, the clicks being turned away from then on, so is each page after it, once");
      assert.strictEqual(got.clicks, 0, "the one click made was the refused one");
    });

    await test("comix.to: a check with the links found last time reads only the newest page and keeps the rest", async () => {
      const known = chapters(307, range(1, 27));
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: BOOK, find: { known } });
      assert.deepStrictEqual(got.found.links, chapters(307, range(1, 30)), "the three new ones after the known ones");
      assert.strictEqual(got.clicks, 0, "page 1 only: no page turned");
      assert.strictEqual(got.found.page, "https://comix.to/title/1w0v-the-perks?group_id=307");
    });

    await test("comix.to: a cover is read from the title page alone, without reading the list", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: BOOK, find: { coverOnly: true } });
      assert.deepStrictEqual(got.found.links, []);
      assert.strictEqual(got.drawn.length, 0, "no hidden browser");
    });

    await test("comix.to: the read says how it stands, in words and a share that only rises", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: BOOK, find: { progress: true } });
      const texts = got.progress.map((e) => e.text);
      assert.strictEqual(texts[0], "Reading the title page");
      assert.ok(texts.some((x) => /^Reading Violet Scans: page \d+ of \d+, \d+ chapters$/.test(x)), "of its real length once its end is in sight: " + texts.join(" | "));
      assert.strictEqual(texts[texts.length - 1], "Found 30 chapters");
      const shares = got.progress.map((e) => e.share);
      assert.strictEqual(shares[shares.length - 1], 1);
      assert.ok(shares.every((x, i) => i === 0 || x >= shares[i - 1] - 1e-9), "never back: " + shares.join(","));
    });

    await test("comix.to: the bar follows the pages read, also through a long gap fill, never back, never full before the end", async () => {
      const many = range(1, 30);
      const book = {
        9897: ["Official", [7, 12]],
        307: ["Violet Scans", many.filter((n) => n < 5 || n > 16)],
        10728: ["Hades Scans", range(1, 29)],
        5: ["Tiny Scans", range(1, 20)],
        6: ["Small Scans", range(1, 20)],
      };
      const { got } = await comix("https://comix.to/title/1w0v-the-perks", { book, find: { progress: true } });
      const p = got.progress;
      const at = (re) => p.findIndex((e) => re.test(e.text));
      const filling = at(/^Filling in/);
      assert.ok(filling > 0, p.map((e) => e.text).join(" | "));
      assert.ok(p[filling].share < 0.75, "the gap fill is still ahead when it starts: " + p[filling].share);
      const during = new Set(p.slice(filling, -1).map((e) => e.share));
      assert.ok(during.size >= 3, "and the bar moves while it reads: " + [...during].join(","));
      assert.ok(p.every((e, i) => i === 0 || e.share >= p[i - 1].share), "never back");
      assert.ok(p[p.length - 2].share < 0.99 && p[p.length - 1].share === 1, "full only when found");
      assert.ok(got.found.links.length === 30, "and the chapters are all there");
    });

    await test("comix.to: the status says 'of about' while the list's end is out of sight", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { book: { 307: ["Violet Scans", range(1, 60)] }, title: "comix-title.html", find: { progress: true } });
      const texts = got.progress.map((e) => e.text);
      assert.ok(texts.some((x) => /^Reading Violet Scans: page 1 of about \d+, 5 chapters$/.test(x)), texts.join(" | "));
      assert.ok(texts.some((x) => x === "Reading Violet Scans: page 12 of 12, 60 chapters"), "then its real length: " + texts.join(" | "));
    });

    await test("comix.to: page turns draw on an allowance, so the firewall isn't hit", async () => {
      const { got } = await inPage(browser, [], async () => {
        const box = document.createElement("div");
        document.body.append(box);
        box.innerHTML = '<div class="mchap-row"><a class="mchap-row__primary" href="/title/1w0v-the-perks/1-chapter-3"></a></div><div class="npager"><button class="npager__num is-active">1</button><button class="npager__num">2</button></div>';
        let clicks = 0;
        box.querySelectorAll(".npager__num")[1].addEventListener("click", () => clicks++);
        window.__wpTune = { gap: 60 };
        sessionStorage.removeItem("__wpC"); delete window.__wpC;
        const first = JSON.parse(Waypage.save.COMIX_WALK({ tokens: 0 }));
        const at0 = clicks;
        await new Promise((go) => setTimeout(go, 90));
        const second = JSON.parse(Waypage.save.COMIX_WALK({ tokens: 0 }));
        box.remove(); delete window.__wpTune; sessionStorage.removeItem("__wpC"); delete window.__wpC;
        return { first, at0, second, clicks };
      });
      assert.strictEqual(got.at0, 0, "no turn without an allowance");
      assert.ok(got.first.wait >= 1 && !got.first.done, "says it is waiting: " + JSON.stringify(got.first));
      assert.strictEqual(got.clicks, 1, "one turn once it had come");
    });

    await test("Find chapters: a read is a run in Downloads and in Android's notification, with its status and a bar, and Stop ends it", async () => {
      const { got } = await inPage(browser, [], async () => {
        const told = [];
        Waypage.platform.downloads.update = (o) => told.push(o);
        Waypage.platform.downloads.stop = () => told.push("stop");
        let seen = null, signal = null;
        Waypage.save.findChapters = async (u, led, opts) => {
          signal = opts.signal;
          opts.onProgress({ text: "Reading Official: page 3 of 9, 60 chapters", share: 0.4 });
          seen = { runs: [...runs].map((r) => ({ finding: r.finding, now: r.now, part: r.part, total: r.total, label: r.label })) };
          stopRun([...runs][0]);
          return { title: "T", links: ["https://comix.to/title/1w0v-the-perks/1-chapter-1"], page: u };
        };
        const found = await findWithProgress("https://comix.to/title/1w0v-the-perks?group_id=9897");
        return { found: found.links.length, seen, told, stopped: signal.stopped, left: [...runs].length };
      });
      assert.strictEqual(JSON.stringify(got.seen.runs), JSON.stringify([{ finding: true, now: "Reading Official: page 3 of 9, 60 chapters", part: 0.4, total: 1, label: "comix.to" }]));
      const note = got.told.find((o) => o && o.text === "Reading Official: page 3 of 9, 60 chapters");
      assert.ok(note, "the notification says the stage: " + JSON.stringify(got.told));
      assert.strictEqual(note.title, "Finding the chapters of comix.to");
      assert.strictEqual(note.done, 400, "and its bar");
      assert.strictEqual(got.stopped, true, "Stop reaches the read");
      assert.strictEqual(got.left, 0, "the run is gone once it ends");
      assert.strictEqual(got.told[got.told.length - 1], "stop", "and so is the notification");
    });

    await test("comix.to: a chapter's own address reads its title's list", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks/3071-chapter-1", { book: BOOK });
      assert.deepStrictEqual(got.found.links, chapters(307, range(1, 30)));
    });

    await test("comix.to: without the hidden browser nothing is guessed from the page's links", async () => {
      const { got } = await comix("https://comix.to/title/1w0v-the-perks?group_id=307", { canRender: false, book: BOOK });
      assert.deepStrictEqual(got.found.links, []);
      assert.strictEqual(got.drawn.length, 0);
    });

    await test("comix.to: a title given a new id is found by its name, and read there", async () => {
      const { got } = await inPage(browser, [["https://comix.to/title/53qnl-the-perks", "comix-title.html"]], async () => {
        Object.defineProperty(Waypage.platform, "canRender", { get: () => true, configurable: true });
        const asked = [];
        Waypage.platform.render = async (u, opts) => {
          asked.push(u);
          if (/\/browse\?q=/.test(u)) return { url: u, text: "<body>" + "A result. ".repeat(60) + '<a href="/title/9zz9-the-perks-2">Another</a><a href="/title/53qnl-the-perks">The Perks</a></body>' };
          return null;
        };
        const moved = await Waypage.save.siteRule("https://comix.to/title/1w0v-the-perks").moved("https://comix.to/title/1w0v-the-perks/3071-chapter-1?x=1");
        let error = null;
        try { await Waypage.save.findChapters("https://comix.to/title/1w0v-the-perks?group_id=307"); } catch (e) { error = e.message; }
        Waypage.platform.render = async (u) => (/\/browse\?q=/.test(u) ? { url: u, text: "<body>" + "Nothing. ".repeat(60) + "</body>" } : null);
        let none = null;
        try { await Waypage.save.findChapters("https://comix.to/title/1w0v-the-perks?group_id=307"); } catch (e) { none = e.message; }
        return { asked, moved, error, none };
      });
      assert.strictEqual(got.moved, "https://comix.to/title/53qnl-the-perks/3071-chapter-1?x=1", "the chapter keeps its id, which the site sends on");
      assert.ok(got.asked.some((u) => u === "https://comix.to/browse?q=the%20perks"), "looked up by its name");
      assert.ok(!got.error || !/doesn't exist/.test(got.error), "the old address read at its new one: " + got.error);
      assert.ok(/doesn't exist/.test(got.none || ""), "nothing found: the old error");
    });

    // A comix.to chapter: drawn and scrolled in the hidden browser, whose
    // reader has put in `.rpage-page__img` for each page by the end.
    await test("comix.to: a chapter is drawn scrolled, and every panel is kept in order", async () => {
      const { got } = await inPage(browser, [["https://comix.to/title/1w0v-the-perks", "comix-chapter.html"]], async () => {
        Object.defineProperty(Waypage.platform, "canRender", { get: () => true, configurable: true });
        const calls = [];
        Waypage.platform.render = async (u, opts) => {
          calls.push(opts);
          const pages = Array.from({ length: 12 }, (_, i) => '<div class="rpage-page" data-page="' + (i + 1) + '"><img class="rpage-page__img" width="800" height="1500" src="https://wyr.host' + (i % 3) + '.site/hi/p' + (i + 1) + '"></div>').join("");
          return { url: u, expected: 12, ready: 12, text: '<html><head><meta property="og:title" content="The Perks of Being an S-Class Heroine · Ch.7"><title>x</title></head><body><div class="rpage">' + pages + '<a class="rpage-chap-ending__title" href="/title/1w0v-the-perks">The Perks</a></div></body></html>' };
        };
        const meta = await Waypage.save.save("https://comix.to/title/1w0v-the-perks/1234-chapter-7");
        const html = await Waypage.store.readPage(meta.id);
        return { calls, meta, srcs: [...html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]) };
      });
      assert.strictEqual(got.calls.length, 1);
      assert.strictEqual(got.calls[0].scroll, true, "scrolled to the end, so the reader puts every picture in");
      assert.strictEqual(got.calls[0].expect, ".rpage-page", "until every slot has its picture");
      assert.strictEqual(got.calls[0].ready, ".rpage-page__img[src^=http], [data-wp-src]", "a slot with its picture, or marked with its address");
      assert.deepStrictEqual(got.srcs.filter((s) => /\/hi\/p/.test(s)), Array.from({ length: 12 }, (_, i) => "https://wyr.host" + (i % 3) + ".site/hi/p" + (i + 1)));
      assert.strictEqual(got.meta.title, "Ch.7");
      assert.strictEqual(got.meta.series, "The Perks of Being an S-Class Heroine");
    });

    // The reader makes a slot for every panel and fills only the ones the
    // scroll has reached; a render that ran out of time comes back short.
    const comixDraw = (answers) => inPage(browser, [["https://comix.to/title/1w0v-the-perks", "comix-chapter.html"]], async (answers) => {
      Object.defineProperty(Waypage.platform, "canRender", { get: () => true, configurable: true });
      let n = 0;
      Waypage.platform.render = async (u, opts) => {
        const a = answers[Math.min(n++, answers.length - 1)];
        const pages = Array.from({ length: a.ready }, (_, i) => '<div class="rpage-page"><img class="rpage-page__img" src="https://wyr.host0.site/hi/p' + (i + 1) + '"></div>').join("");
        return { url: u, expected: a.expected, ready: a.ready, text: '<html><head><meta property="og:title" content="Series · Ch.7"><title>x</title></head><body><div class="rpage">' + pages + '</div></body></html>' };
      };
      let error = null, meta = null, drawing = 0;
      const onProgress = (p) => { if (p.stage === "drawing") drawing++; };
      try { meta = await Waypage.save.save("https://comix.to/title/1w0v-the-perks/1234-chapter-7", { onProgress }); } catch (e) { error = { message: e.message, again: e.again }; }
      return { error, saved: !!meta, draws: n, drawing };
    }, answers);

    await test("comix.to: a chapter drawn short is drawn once more, and kept when that is whole", async () => {
      const { got } = await comixDraw([{ expected: 12, ready: 5 }, { expected: 12, ready: 12 }]);
      assert.strictEqual(got.draws, 2);
      assert.strictEqual(got.saved, true);
    });

    // The card counts the tries ("Letting the page draw itself, try 2"),
    // so a chapter on its second draw doesn't look stuck on its first.
    await test("comix.to: each draw of a chapter is told, so its card can count the tries", async () => {
      const { got } = await comixDraw([{ expected: 12, ready: 5 }, { expected: 12, ready: 12 }]);
      assert.strictEqual(got.drawing, 2, "one drawing stage a draw");
    });

    // A draw that came back slow, short or not at all goes in the device's
    // log (Report a problem); a quick, whole one writes nothing.
    await test("a hidden draw that was slow, short or never answered is noted in the log", async () => {
      const { got } = await inPage(browser, [], () => {
        const P = Waypage.platform, before = P.log.list().length;
        const u = "https://comix.to/title/1w0v-the-perks/1234-chapter-7";
        P.renderNote(u, 4000, 160000, { html: "x", expected: 12, ready: 12, ended: "done" }, "", true);
        const quiet = P.log.list().length === before;
        P.renderNote(u, 150000, 160000, { html: "x", expected: 161, ready: 3, ended: "late", reloads: 2 }, "", true);
        P.renderNote(u, 160000, 160000, null, "Timed out", true);
        P.renderNote(u, 900000, 160000, null, "Timed out", true);
        return { quiet, notes: P.log.list().slice(-3).map((x) => x.kind + ": " + x.msg) };
      });
      assert.ok(got.quiet, "a quick, whole draw writes nothing");
      assert.ok(/^render: comix\.to: drawn in 150 s of 160 s, 3 of 161 pictures, loaded again 2 times, taken: late$/.test(got.notes[0]), got.notes[0]);
      assert.ok(/no answer from the hidden browser/.test(got.notes[1]) && !/held up/.test(got.notes[1]), got.notes[1]);
      assert.ok(/drawn in 900 s of 160 s, the app's timers were held up, no answer/.test(got.notes[2]), got.notes[2]);
    });

    await test("comix.to: a chapter still short fails to be tried again, never saved half done", async () => {
      const { got } = await comixDraw([{ expected: 12, ready: 5 }]);
      assert.strictEqual(got.draws, 2);
      assert.strictEqual(got.saved, false);
      assert.strictEqual(got.error.again, true);
      assert.ok(/Only 5 of 12/.test(got.error.message), got.error.message);
    });

    await test("comix.to: a chapter whose slots never appeared fails to be tried again", async () => {
      const { got } = await comixDraw([{ expected: 0, ready: 0 }]);
      assert.strictEqual(got.saved, false);
      assert.strictEqual(got.error.again, true);
    });

    // comix.to's reader keeps every panel's address in each slot's React
    // props from the start, with a stand-in host and its own host beside it;
    // COMIX_MARK writes it on the slot, so the hidden page needn't scroll a
    // picture into every slot (it can't with the screen off).
    await test("comix.to: every slot is marked with its panel's address from the reader's own data", async () => {
      const { got } = await inPage(browser, [], () => {
        const box = document.createElement("div");
        const props = (n) => ({ page: { lA: "https://wyr.stand" + n + ".site/hi/p" + n, Zw: ["a.site", "b.site"], kc: "kkplayer.wtf", lQ: "rxn", xL: 800, dZ: 1200, vA: n - 1 }, total: 4, loaded: n === 1 });
        for (let n = 1; n <= 4; n++) {
          const slot = document.createElement("div");
          slot.className = "rpage-page";
          slot.innerHTML = n === 1 ? '<img class="rpage-page__img" src="https://wyr.kkplayer.wtf/hi/p1">' : '<div class="rpage-page__loader"></div>';
          slot["__reactFiber$test"] = { memoizedProps: { className: "rpage-page" }, return: { memoizedProps: props(n) } };
          box.append(slot);
        }
        box.append(Object.assign(document.createElement("div"), { className: "rpage-page" }));
        document.body.append(box);
        const n = Waypage.save.COMIX_MARK();
        const marks = [...box.children].map((s) => s.getAttribute("data-wp-src"));
        const R = ".rpage-page__img[src^=http], [data-wp-src]";
        const ready = [...box.children].filter((s) => s.matches(R) || s.querySelector(R)).length;
        box.remove();
        return { n, marks, ready };
      });
      assert.strictEqual(got.n, 4, "a slot with no data is left alone");
      assert.deepStrictEqual(got.marks, ["https://wyr.kkplayer.wtf/hi/p1", "https://wyr.kkplayer.wtf/hi/p2", "https://wyr.kkplayer.wtf/hi/p3", "https://wyr.kkplayer.wtf/hi/p4", null], "on the reader's own host, as the shown picture is");
      assert.strictEqual(got.ready, 4);
    });

    await test("comix.to: a chapter keeps the marked panels of slots the scroll never reached, in order", async () => {
      const { got } = await inPage(browser, [["https://comix.to/title/1w0v-the-perks", "comix-chapter.html"]], async () => {
        Object.defineProperty(Waypage.platform, "canRender", { get: () => true, configurable: true });
        const calls = [];
        Waypage.platform.render = async (u, opts) => {
          calls.push(opts);
          const pages = Array.from({ length: 6 }, (_, i) => i < 2
            ? '<div class="rpage-page" data-wp-src="https://wyr.kkplayer.wtf/hi/p' + (i + 1) + '"><img class="rpage-page__img" src="https://wyr.kkplayer.wtf/hi/p' + (i + 1) + '"></div>'
            : '<div class="rpage-page" data-wp-src="https://wyr.kkplayer.wtf/hi/p' + (i + 1) + '"><div class="rpage-page__loader"></div></div>').join("");
          return { url: u, expected: 6, ready: 6, text: '<html><head><meta property="og:title" content="Series · Ch.7"><title>x</title></head><body><div class="rpage">' + pages + '</div></body></html>' };
        };
        const meta = await Waypage.save.save("https://comix.to/title/1w0v-the-perks/1234-chapter-7");
        const html = await Waypage.store.readPage(meta.id);
        return { mark: calls[0].mark, ready: calls[0].ready, srcs: [...html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).filter((s) => /\/hi\/p/.test(s)) };
      });
      assert.ok(got.mark.startsWith("(" + "function COMIX_MARK"), "the hidden page marks the slots");
      assert.ok(/\[data-wp-src\]/.test(got.ready), "a marked slot counts as ready");
      assert.deepStrictEqual(got.srcs, [1, 2, 3, 4, 5, 6].map((n) => "https://wyr.kkplayer.wtf/hi/p" + n));
    });

    await test("comix.to: its pictures are downloaded without a Referer, other sites' with one", async () => {
      const { got } = await inPage(browser, [], async () => {
        const S = Waypage.store, sent = [];
        S.readPage = async () => '<html><body><img class="co-missing" data-full="https://wyr.host0.site/hi/p1"><img class="co-missing" data-full="https://img.example/p.jpg"></body></html>';
        S.writePage = async () => 0;
        S.download = async (id, rel, url, page) => { sent.push([url, page]); return 10; };
        S.squeeze = async (id, rel, size) => ({ rel, bytes: size });
        S.shrink = async (id, rel, size) => ({ rel, bytes: size });
        await Waypage.save.retryMissing({ id: "x", mode: "full", url: "https://comix.to/title/1w0v-the-perks/1234-chapter-7" });
        await Waypage.save.retryMissing({ id: "y", mode: "full", url: "https://other.example/comic/1" });
        return sent;
      });
      assert.deepStrictEqual(got, [
        ["https://wyr.host0.site/hi/p1", null], ["https://img.example/p.jpg", null],
        ["https://wyr.host0.site/hi/p1", "https://other.example/comic/1"], ["https://img.example/p.jpg", "https://other.example/comic/1"],
      ]);
    });

    await test("Website sync: a chapter's own link finds its contents page", async () => {
      const { got } = await inPage(browser, [
        ["https://wanderinginn.example/table-of-contents/", "toc-divs.html"],
        ["https://wanderinginn.example/2017/01/02/1-01/", "toc-chapter.html"],
      ], () => Waypage.save.findChapters("https://wanderinginn.example/2017/01/02/1-01/"));
      assert.strictEqual(got.links.length, 24);
      assert.strictEqual(got.page, "https://wanderinginn.example/table-of-contents/", "says which page it read");
    });

    await test("Website sync: chapters with names and no numbers", async () => {
      const { got } = await inPage(browser, [["https://serial.example/story/", "toc-named.html"]],
        () => Waypage.save.findChapters("https://serial.example/story/"));
      assert.deepStrictEqual(got.links.map((u) => u.split("/")[4]), ["prologue", "the-long-road", "ashes", "a-quiet-town", "the-well", "strangers", "night-market", "embers", "homecoming"]);
    });

    await test("a page's release date: meta, JSON-LD, Royal Road's unixtime, never a comment's", async () => {
      const ctx = await browser.newContext({ serviceWorkers: "block" });
      const p = await ctx.newPage();
      await p.goto(ROOT);
      await p.waitForFunction(() => window.Waypage && window.Waypage.save);
      const got = await p.evaluate(() => {
        const at = (html) => Waypage.save.publishedAt(new DOMParser().parseFromString(html, "text/html"), html);
        return [
          at('<meta property="article:published_time" content="2026-03-01T10:00:00Z"><p>x</p>'),
          at('<script type="application/ld+json">{"datePublished":"2025-12-24T08:00:00Z"}</script>'),
          at('<div class="fic-header"><time unixtime="1700000000">x</time></div>'),
          at('<div class="comments"><time unixtime="1700000000">x</time></div>'),
          at('<meta property="article:published_time" content="2999-01-01T00:00:00Z">'),
        ];
      });
      assert.deepStrictEqual(got, [Date.parse("2026-03-01T10:00:00Z"), Date.parse("2025-12-24T08:00:00Z"), 1700000000000, 0, 0]);
      await ctx.close();
    });

    // A newsletter's email (Kill the Newsletter), saved the way the
    // Newsletters screen saves one (mailPage): given whole, with its sender.
    const saveMail = (html, from, title, site) => inPage(browser, [], async (a) => {
      const url = "https://kill-the-newsletter.com/feeds/abc/entries/def.html";
      const given = mailPage({ title: "James Clear" }, { url, title: a.title, from: a.from }, a.html);
      if (a.site) given.site = a.site;
      const meta = await window.Waypage.save.save(url, { given });
      return { meta, html: await window.Waypage.store.readPage(meta.id) };
    }, { html, from, title, site });

    await test("James Clear's 3-2-1: no logo, greeting, banners, blank lines or empty section", async () => {
      const { got } = await saveMail(fixture("mail-jamesclear-321.html"), "james@send.jamesclear.com", "3-2-1: On following your dreams", "Jamesclear");
      const { meta, html } = got;
      if (process.env.DUMP) fs.writeFileSync(process.env.DUMP + "/jc.html", html);
      assert.strictEqual(meta.site, "James Clear");
      assert.strictEqual(meta.byline, "James Clear");
      const text = plain(html);
      assert.ok(!/wisdom per word|Happy 3-2-1 Thursday|Here are 3 ideas|What else am I working on/.test(text), text.slice(0, 300));
      assert.ok(!/\u200b/.test(html));
      assert.strictEqual(count(html, /<table/g), 0);
      assert.strictEqual(count(html, /<img/g), 0);
      assert.ok(/<h2>3 Ideas From Me<\/h2>/.test(html) && /<h2>2 Quotes From Others<\/h2>/.test(html) && /<h2>1 Question For You<\/h2>/.test(html));
      assert.ok(/<p>II\.<\/p>/.test(html));
      assert.ok(text.includes("Talent is a gift") && text.includes("What is the first right thing I can do?"));
    });

    await test("James Clear's 3-2-1 from a mailer's address is known by its subject and links", async () => {
      const { got } = await saveMail(fixture("mail-jamesclear-321.html"), "bounce-123@ckespa.com", "3-2-1: On following your dreams", "James Clear");
      assert.strictEqual(got.meta.site, "James Clear");
      assert.ok(!/Happy 3-2-1 Thursday/.test(plain(got.html)));
    });

    await test("James Clear's 3-2-1 as Kill the Newsletter serves it: a Kit email inside its page", async () => {
      const { got } = await saveMail(fixture("mail-jamesclear-321-raw.html"), "bounces+e5ur7ex443@ckespa.jamesclear.com", "3-2-1: On following your dreams, making the first right choice, and how to\thandle a storm", "Jamesclear");
      const { meta, html } = got;
      if (process.env.DUMP) fs.writeFileSync(process.env.DUMP + "/jc-raw.html", html);
      assert.strictEqual(meta.site, "James Clear");
      const text = plain(html);
      assert.ok(text.includes("Talent is a gift") && text.includes("Endeavor to live") && text.includes("What is the first right thing I can do?"), text.slice(0, 400));
      assert.ok(!/wisdom per word|Happy 3-2-1 Thursday|Here are 3 ideas|What else am I working on|JAMESCLEAR\.COM|NOVEMBER 12|Get my book|habit calendar|Follow me on social|About this newsletter|unsubscribe|Example Street|feed settings/i.test(text), text);
      assert.strictEqual(count(html, /<table/g), 0);
      assert.strictEqual(count(html, /<img/g), 0);
      assert.ok(/<h2>3 Ideas From Me<\/h2>/.test(html) && /<h2>2 Quotes From Others<\/h2>/.test(html) && /<h2>1 Question For You<\/h2>/.test(html));
      assert.ok(!/\u200b/.test(html));
    });

    await test("any newsletter: layout tables open up, a data table stays", async () => {
      const html = '<!doctype html><html><body><table><tr><td></td><td><div><h2>News</h2><p>\u200b</p><p>Lead story here, long enough to read as the article body of this email, and then some more words.</p>'
        + '<table><tr><th>Team</th><th>Score</th></tr><tr><td>A</td><td>3</td></tr><tr><td>B</td><td>1</td></tr></table>'
        + '<p>More text follows the table so it reads as one article, with plenty of words in it. Another sentence, and another, so the reader takes this as the story of the email and keeps all of it together, the way a real one reads.</p><p>One more paragraph of plain words about the news of the week, how it went, and what comes next for everyone reading this letter.</p><h3>Elsewhere</h3></div></td><td></td></tr></table></body></html>';
      const { got } = await saveMail(html, "news@example.com", "News", "Example");
      assert.strictEqual(got.meta.site, "Example");
      assert.strictEqual(count(got.html, /<table/g), 1);
      assert.ok(/<th>Team<\/th>/.test(got.html));
      assert.ok(!/Elsewhere/.test(got.html));
      assert.ok(!/<p>\s*<\/p>/.test(got.html));
    });

  } finally {
    await browser.close();
    server.kill();
  }
  console.log(passed + " passed");
})();
