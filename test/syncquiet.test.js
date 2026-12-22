// A sync that brings nothing leaves the library alone: `node test/syncquiet.test.js`.
// Every sync wrote the whole library and drew it again twice, whatever
// came in, because a clip built from GitHub's copy never stringified like
// the one here: 3 to 4 s of a phone's time with 2,500 clips (2026-12).
const assert = require("assert");
require("./lang.js");

const mem = new Map();
let merges = 0; // clips put through the merge (no Worker here, so it runs in this thread)
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, stats: { device: "aaaaaaaaaaaa" },
  backup: { cleanMeta: (p) => { merges++; return { ...p }; } },
  store: { readPage: async () => "text", writePage: async () => 10, removePage: async () => {}, toBase64: (b) => Buffer.from(b).toString("base64") } } };
global.DOMParser = class { parseFromString(html) { return { querySelectorAll: () => [], documentElement: { outerHTML: html } }; } };
global.btoa = (s) => Buffer.from(s, "binary").toString("base64");
global.atob = (s) => Buffer.from(s, "base64").toString("binary");

let gh = new Map(), shas = 0;
const res = (status, j) => ({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => "" } });
const putFile = (path, text) => { const sha = "sha" + ++shas; gh.set(path, { text, sha }); return sha; };
global.fetch = async (url, opts = {}) => {
  const path = decodeURIComponent(url.split("/contents/")[1] || "").split("?")[0];
  if (opts.method === "PUT") {
    const body = JSON.parse(opts.body);
    const f = gh.get(path);
    if (f ? body.sha !== f.sha : body.sha) return res(f ? 409 : 422, { message: "sha" });
    return res(200, { content: { sha: putFile(path, Buffer.from(body.content, "base64").toString("utf8")) } });
  }
  if (path === "progress") {
    const list = [...gh].filter(([k]) => k.startsWith("progress/")).map(([k, f]) => ({ name: k.slice(9), sha: f.sha, type: "file" }));
    return list.length ? res(200, list) : res(404, { message: "Not Found" });
  }
  const f = gh.get(path);
  if (!f) return res(404, { message: "Not Found" });
  return res(200, { content: Buffer.from(f.text, "utf8").toString("base64"), sha: f.sha });
};

mem.set("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", looked: Date.now(), scoped: true, what: { stats: false } }));
require("../src/keel/github.js");
require("../src/sync.js");
const S = window.Waypage.sync;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.stack); process.exitCode = 1; }
}
// Fields in another order than GitHub's, as a clip saved here has them.
const page = (id, more) => ({ title: id, id, savedAt: 100, url: "https://example.com/" + id, tags: ["a"], folder: "Box", folderNo: 1, ...more });
let lib = [], sets = 0;
const sync = () => S.run({ getPages: () => lib, setPages: async (list) => { sets++; lib = list; } });

(async () => {
  lib = [page("aaaa"), page("bbbb", { folderNo: 2, at: 0.4, readAt: 500, placeAt: 500 })];
  await sync();
  await sync();

  await test("a sync with nothing new doesn't set the library again", async () => {
    const was = lib;
    sets = 0;
    await sync();
    assert.strictEqual(sets, 0);
    assert.strictEqual(lib, was);
  });

  await test("a sync from the same place as the last quiet one stops before the merge", async () => {
    assert.ok(mem.get("waypage.syncQuiet"));
    merges = 0;
    sets = 0;
    await sync();
    assert.strictEqual(merges, 0);
    assert.strictEqual(sets, 0);
  });

  await test("a change here after a quiet sync still goes up", async () => {
    lib.find((p) => p.id === "aaaa").tags = ["a", "b"];
    merges = 0;
    await sync();
    assert.ok(merges > 0);
    assert.deepStrictEqual(JSON.parse(gh.get("library.json").text).pages.find((p) => p.id === "aaaa").tags, ["a", "b"]);
    await sync();
    merges = 0;
    await sync();
    assert.strictEqual(merges, 0);
  });

  await test("a place read on another device after a quiet sync still comes in", async () => {
    const t = Date.now();
    putFile("progress/bbbbbbbbbbbb.json", JSON.stringify({ places: { aaaa: { at: 0.8, readAt: t, placeAt: t } } }));
    await sync();
    assert.strictEqual(lib.find((p) => p.id === "aaaa").at, 0.8);
  });

  await test("a clip changed on GitHub still comes in", async () => {
    const doc = JSON.parse(gh.get("library.json").text);
    doc.pages.find((p) => p.id === "aaaa").title = "Renamed elsewhere";
    putFile("library.json", JSON.stringify(doc));
    sets = 0;
    await sync();
    assert.ok(sets > 0);
    assert.strictEqual(lib.find((p) => p.id === "aaaa").title, "Renamed elsewhere");
  });

  await test("a clip deleted on GitHub still goes", async () => {
    const doc = JSON.parse(gh.get("library.json").text);
    doc.pages = doc.pages.filter((p) => p.id !== "bbbb");
    doc.deleted = { ...doc.deleted, bbbb: Date.now() };
    putFile("library.json", JSON.stringify(doc));
    await sync();
    assert.deepStrictEqual(lib.map((p) => p.id), ["aaaa"]);
  });

  console.log(`\n${passed} passed`);
})();
