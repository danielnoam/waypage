// The sync format guard (2026-11): `node test/syncformat.test.js`.
// A device whose release is older than the format library.json says stops
// before it sends anything, unless told Sync anyway, and never lowers the
// number; a release that bumps the format writes it up even with nothing
// else new. An ordinary version difference never stops a sync.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
require("./lang.js");

const mem = new Map();
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, stats: undefined, version: "1.0.0",
  backup: { cleanMeta: (p) => ({ ...p }), filterOf: (f) => ({ ...f }) },
  store: { readPage: async () => "text", writePage: async () => 10, removePage: async () => {}, toBase64: (b) => Buffer.from(b).toString("base64") } } };
global.DOMParser = class { parseFromString(html) { return { querySelectorAll: () => [], documentElement: { outerHTML: html } }; } };
global.btoa = (s) => Buffer.from(s, "binary").toString("base64");
global.atob = (s) => Buffer.from(s, "base64").toString("binary");

let gh = new Map(), shas = 0;
const puts = [];
const res = (status, j) => ({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => "" } });
const putFile = (p, text) => { const sha = "sha" + ++shas; gh.set(p, { text, sha }); return sha; };
global.fetch = async (url, opts = {}) => {
  const p = decodeURIComponent(url.split("/contents/")[1] || "").split("?")[0];
  if (opts.method === "PUT") {
    const body = JSON.parse(opts.body);
    const f = gh.get(p);
    if (f ? body.sha !== f.sha : body.sha) return res(f ? 409 : 422, { message: "sha" });
    puts.push(p);
    return res(200, { content: { sha: putFile(p, Buffer.from(body.content, "base64").toString("utf8")) } });
  }
  const f = gh.get(p);
  if (!f) return res(404, { message: "Not Found" });
  return res(200, { content: Buffer.from(f.text, "utf8").toString("base64"), sha: f.sha });
};

const CFG = JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", looked: Date.now(), scoped: true, what: { stats: false } });
mem.set("waypage.sync", CFG);
require("../src/keel/github.js");
// The same code as a release before this format, and this release.
// Format 2 (2026-12) is needed only by a library with word filters. These
// run with no device id, so library.json still carries progress; format 3
// (library.json without it) is in syncprogress.test.js.
const src = fs.readFileSync(path.join(__dirname, "../src/sync.js"), "utf8");
assert.ok(/const FORMAT = \d+;/.test(src), "sync.js names its FORMAT");
eval(src.replace(/const FORMAT = (\d+);/, (m, n) => "const FORMAT = " + (Number(n) - 1) + ";"));
const Old = window.Waypage.sync;
eval(src.replace(/const FORMAT = (\d+);/, (m, n) => "const FORMAT = " + (Number(n) - 2) + ";"));
const Older = window.Waypage.sync; // from before filters, never told Sync anyway
eval(src);
const New = window.Waypage.sync;
const NEXT = New.FORMAT;
const FILTERS = 2;
const FILTER = { global: true, mode: "", words: ["spoiler"], cuts: [] };

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.stack); process.exitCode = 1; }
}
const page = (id, more) => ({ id, url: "https://example.com/" + id, title: id, savedAt: 100, ...more });
const library = () => JSON.parse(gh.get("library.json").text);
let pages = [];
function start(more) {
  gh = new Map();
  const doc = { format: 1, pages: [page("aaaa")], deleted: {}, files: {}, ...more };
  doc.files.aaaa = { at: 100, sha: putFile("pages/aaaa.html", "text") };
  putFile("library.json", JSON.stringify(doc));
  mem.set("waypage.syncBase", JSON.stringify(doc));
  pages = doc.pages.map((p) => ({ ...p }));
  puts.length = 0;
}
const run = (S) => S.run({ getPages: () => pages, setPages: async (list) => { pages = list; } });

(async () => {
  await test("today's library syncs, and nothing changed sends nothing", async () => {
    start();
    await run(Old);
    assert.deepStrictEqual(puts, []);
    assert.strictEqual(Old.last.error, "");
  });

  await test("a different release of the same format never stops a sync", async () => {
    start({ format: Old.FORMAT, app: "99.0.0" });
    pages.push(page("bbbb", { savedAt: 200 }));
    await run(Old);
    assert.ok(puts.includes("library.json"));
    assert.strictEqual(library().format, Old.FORMAT);
    assert.strictEqual(library().app, "1.0.0");
  });

  await test("a library from a newer format stops it before anything goes up", async () => {
    start({ format: NEXT, app: "9.9.9" });
    pages.push(page("bbbb", { savedAt: 200 }));
    await assert.rejects(run(Old), (e) => e instanceof Old.TooOld && e.need === NEXT && e.app === "9.9.9");
    assert.deepStrictEqual(puts, []);
    assert.ok(Old.last.error);
  });

  await test("Sync anyway goes through and keeps the newer format and release", async () => {
    Old.anyway = NEXT;
    await run(Old);
    assert.ok(puts.includes("library.json"));
    assert.strictEqual(library().format, NEXT);
    assert.strictEqual(library().app, "9.9.9");
    assert.ok(library().pages.some((p) => p.id === "bbbb"));
  });

  await test("a library with no word filters stays at format 1 on this release", async () => {
    start();
    pages[0].title = "renamed";
    await run(New);
    assert.strictEqual(library().format, 1);
    assert.strictEqual(library().app, "1.0.0");
  });

  await test("a library with word filters is written up to their format with nothing else new", async () => {
    start({ pages: [page("aaaa", { filter: FILTER, filterAt: 50 })] });
    await run(New);
    assert.deepStrictEqual(puts, ["library.json"]);
    assert.strictEqual(library().format, FILTERS);
    assert.strictEqual(library().app, "1.0.0");
    puts.length = 0;
    await run(New);
    assert.deepStrictEqual(puts, []);
  });

  await test("the global filter list alone needs the format too", async () => {
    start({ filter: { on: true, mode: "hide", words: ["x"], cuts: [], at: 50 } });
    await run(New);
    assert.strictEqual(library().format, FILTERS);
    assert.deepStrictEqual(library().filter.words, ["x"]);
  });

  await test("a release from before filters is stopped by a library that has them", async () => {
    start({ pages: [page("aaaa", { filter: FILTER, filterAt: 50 })] });
    await run(New);
    puts.length = 0;
    pages[0].title = "renamed";
    await assert.rejects(run(Older), (e) => e instanceof Older.TooOld && e.need === FILTERS);
    assert.deepStrictEqual(puts, []);
  });

  await test("a library written by an older release still syncs on a newer one", async () => {
    start({ format: 1, pages: [page("aaaa", { filter: FILTER, filterAt: 50 })] });
    pages[0].title = "renamed";
    await run(New);
    assert.strictEqual(library().format, FILTERS);
    assert.strictEqual(library().pages[0].title, "renamed");
  });

  console.log(passed + " passed");
})();
