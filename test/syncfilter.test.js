// Word filters survive updates (2026-12): `node test/syncfilter.test.js`.
// The global list and each clip's own must never be written away: not by a
// release from before filters (format 2 stops it; if it wrote anyway, the
// next sync here brings them back), not by filter.js failing to load (they
// go through as they came), and a backup carries the global list too.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
require("./lang.js");

const mem = new Map();
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, version: "1.0.0", localStorage: global.localStorage,
  store: { readCover: async () => null, toBase64: (b) => Buffer.from(b).toString("base64") } } };
window.localStorage = global.localStorage;
require("../src/keel/github.js");
require("../src/filter.js");
require("../src/backup.js");
require("../src/sync.js");
const C = window.Waypage, S = C.sync, B = C.backup, F = C.filter;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.stack); process.exitCode = 1; }
}
const page = (id, more) => ({ id, url: "https://example.com/" + id, title: id, savedAt: 100, ...more });
const lib = (pages, more) => ({ format: 1, pages, deleted: {}, files: {}, ...more });
const FILTER = { global: true, mode: "stars", words: ["spoiler", "pandanovel.com"], loose: ["pandanovel.com"], cuts: [{ find: "A/N", to: "page" }] };
const withFilter = (id) => page(id, { filter: FILTER, filterAt: 500 });
// What a release from before filters writes of a clip: the same, without them.
const oldApp = ({ filter, filterAt, ...p }) => p;
const NOW = 1e12;

(async () => {
  await test("a clip's filter goes through cleanMeta, share, clean and merge whole", () => {
    const m = B.cleanMeta(withFilter("a1b2"), "a1b2");
    assert.deepStrictEqual(m.filter, FILTER);
    assert.strictEqual(m.filterAt, 500);
    const shared = S.share(m);
    assert.deepStrictEqual(shared.filter, FILTER);
    const doc = S.clean(lib([shared]));
    assert.deepStrictEqual(doc.pages[0].filter, FILTER);
    const r = S.merge(doc, lib([shared]), doc, NOW);
    assert.deepStrictEqual(r.pages[0].filter, FILTER);
    assert.strictEqual(r.pages[0].filterAt, 500);
  });

  await test("the global list goes through clean with its time", () => {
    const doc = S.clean(lib([], { filter: { on: true, mode: "hide", words: ["x"], cuts: [], at: 9 } }));
    assert.deepStrictEqual(doc.filter.words, ["x"]);
    assert.strictEqual(doc.filter.at, 9);
  });

  await test("a library written by a release from before filters doesn't erase a clip's here", () => {
    const base = S.clean(lib([withFilter("a1b2")]));
    const remote = S.clean(lib([oldApp(withFilter("a1b2"))]));
    const r = S.merge(base, lib([withFilter("a1b2")]), remote, NOW);
    assert.deepStrictEqual(r.pages[0].filter, FILTER);
    assert.strictEqual(r.pages[0].filterAt, 500);
  });

  await test("nor when this device lost its copy too: the base's comes back", () => {
    const base = S.clean(lib([withFilter("a1b2")]));
    const here = page("a1b2", { title: "renamed" });
    const remote = S.clean(lib([oldApp(withFilter("a1b2"))]));
    const r = S.merge(base, lib([here]), remote, NOW);
    assert.deepStrictEqual(r.pages[0].filter, FILTER);
    assert.strictEqual(r.pages[0].title, "renamed");
  });

  await test("a filter cleared on purpose stays cleared: clearing stamps the time", () => {
    const base = S.clean(lib([withFilter("a1b2")]));
    const p = withFilter("a1b2");
    F.setOwn(p, { global: true, words: [], cuts: [] });
    assert.ok(!p.filter && p.filterAt > 500);
    const r = S.merge(base, lib([S.share(p)]), base, NOW);
    assert.strictEqual(r.pages[0].filter, undefined);
    const r2 = S.merge(base, lib([withFilter("a1b2")]), r, NOW);
    assert.strictEqual(r2.pages[0].filter, undefined, "the other device takes the clear");
  });

  await test("a library with filters needs format 2, one without stays at 1", () => {
    assert.ok(S.FORMAT >= 2);
    assert.strictEqual(S.needed(lib([page("a1b2")])), 1);
    assert.strictEqual(S.needed(lib([withFilter("a1b2")])), 2);
    assert.strictEqual(S.needed(lib([], { filter: { words: ["x"], cuts: [] } })), 2);
    assert.strictEqual(S.needed(lib([], { filter: { words: [], cuts: [] } })), 1);
    // Without progress in it (2026-12), any library needs format 3.
    assert.strictEqual(S.needed(lib([withFilter("a1b2")]), true), 3);
  });

  await test("the merge off the main thread loads filter.js, and stops without it", () => {
    const src = fs.readFileSync(path.join(__dirname, "../src/sync-worker.js"), "utf8");
    assert.ok(/importScripts\("filter\.js"/.test(src));
    assert.ok(/if \(!self\.Waypage\.filter\) throw/.test(src));
  });

  await test("without filter.js, filters go through as they came, never dropped", () => {
    const keep = C.filter;
    delete C.filter;
    try {
      const m = B.cleanMeta(withFilter("a1b2"), "a1b2");
      assert.deepStrictEqual(m.filter, FILTER);
      const doc = S.clean(lib([m], { filter: { on: true, words: ["x"], cuts: [], at: 9 } }));
      assert.deepStrictEqual(doc.pages[0].filter, FILTER);
      assert.deepStrictEqual(doc.filter.words, ["x"]);
      assert.strictEqual(B.filterOf("bad"), null);
      assert.strictEqual(B.filterOf([1]), null);
    } finally { C.filter = keep; }
  });

  await test("a collection's filter list (2026-12) goes through cleanMeta, clean and merge, the later change winning", () => {
    const SER = { global: true, mode: "", words: ["s"], cuts: [{ find: "A/N", to: "page" }] };
    const ch = (more) => page("a1b2", { folder: "Trip", folderFilter: SER, folderFilterAt: 700, ...more });
    const m = B.cleanMeta(ch(), "a1b2");
    assert.deepStrictEqual(m.folderFilter, SER);
    assert.strictEqual(m.folderFilterAt, 700);
    assert.strictEqual(B.cleanMeta(page("a1b2", { folderFilter: SER, folderFilterAt: 700 }), "a1b2").folderFilter, undefined, "not outside a collection");
    assert.deepStrictEqual(B.cleanMeta(ch({ folderSeries: true }), "a1b2").folderFilter, SER, "a series is a collection too");
    const base = S.clean(lib([S.share(m)]));
    assert.deepStrictEqual(base.pages[0].folderFilter, SER);
    const newer = { ...SER, words: ["s", "t"] };
    const r = S.merge(base, lib([S.share(B.cleanMeta(ch({ title: "renamed" }), "a1b2"))]), S.clean(lib([ch({ folderFilter: newer, folderFilterAt: 800 })])), NOW);
    assert.deepStrictEqual(r.pages[0].folderFilter.words, ["s", "t"]);
    assert.strictEqual(r.pages[0].title, "renamed");
    // An older release wrote it away: this side's copy stays.
    const r2 = S.merge(base, lib([S.share(m)]), lib([oldApp((({ folderFilter, folderFilterAt, ...p }) => p)(m))]), NOW);
    assert.deepStrictEqual(r2.pages[0].folderFilter, SER);
    assert.strictEqual(S.needed(lib([ch()])), 2);
  });

  await test("a backup carries the global list, taken back only when newer", async () => {
    F.setGlobal({ on: true, mode: "stars", words: ["spoiler"], cuts: [{ find: "A/N", to: "para" }] });
    const at = F.global().at;
    const head = await B.headFiles([], []);
    const meta = JSON.parse(head.find((f) => f.name === "waypage.json").text);
    assert.deepStrictEqual(meta.filter.words, ["spoiler"]);
    const parts = [];
    const z = B.zipWriter(async (b) => { parts.push(b); });
    for (const f of head) await z.add(f.name, new TextEncoder().encode(f.text));
    await z.finish();
    const blob = new Blob(parts);
    // Lost (a reinstall): the backup brings it back, with its time.
    mem.clear();
    F.setGlobal({ on: true, words: [], cuts: [], at: 1 }, true);
    await B.restoreLibrary(blob, [], (a, b) => a === b);
    assert.deepStrictEqual(F.global().words, ["spoiler"]);
    assert.strictEqual(F.global().at, at);
    // Changed here since: the backup's older copy doesn't win.
    F.setGlobal({ on: true, words: ["newer"], cuts: [] });
    await B.restoreLibrary(blob, [], (a, b) => a === b);
    assert.deepStrictEqual(F.global().words, ["newer"]);
  });

  await test("an empty global list isn't written into a backup", async () => {
    F.setGlobal({ on: true, words: [], cuts: [] });
    const head = await B.headFiles([], []);
    assert.strictEqual(JSON.parse(head.find((f) => f.name === "waypage.json").text).filter, undefined);
  });

  console.log(passed + " passed");
})();
