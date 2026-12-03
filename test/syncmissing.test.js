// Many clips missing here (2026-12): `node test/syncmissing.test.js`.
// A library read as empty after an update made sync take every clip for
// deleted on this device, and it began deleting them from GitHub. A sync
// where a big share of the last synced clips is missing here, and GitHub
// still has them, now stops before anything goes up: Get them back brings
// them down again, Delete them everywhere lets the next run go on.
const assert = require("assert");
require("./lang.js");

const mem = new Map();
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, stats: { device: "aaaaaaaaaaaa" }, version: "1.0.0",
  backup: { cleanMeta: (p) => ({ ...p }) },
  store: { readPage: async () => "<p>text</p>", writePage: async () => 10, removePage: async () => {}, toBase64: (b) => Buffer.from(b).toString("base64") } } };
global.DOMParser = class { parseFromString(html) { return { querySelectorAll: () => [], documentElement: { outerHTML: html } }; } };
global.btoa = (s) => Buffer.from(s, "binary").toString("base64");
global.atob = (s) => Buffer.from(s, "base64").toString("binary");

let gh = new Map(), shas = 0;
const writes = [];
const res = (status, j) => ({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => "" } });
global.fetch = async (url, opts = {}) => {
  const p = decodeURIComponent(url.split("/contents/")[1] || "").split("?")[0];
  if (opts.method === "PUT") {
    const body = JSON.parse(opts.body);
    const f = gh.get(p);
    if (f ? body.sha !== f.sha : body.sha) return res(f ? 409 : 422, { message: "sha" });
    writes.push("put " + p);
    const sha = "sha" + ++shas;
    gh.set(p, { text: Buffer.from(body.content, "base64").toString("utf8"), sha });
    return res(200, { content: { sha } });
  }
  if (opts.method === "DELETE") { writes.push("delete " + p); gh.delete(p); return res(200, {}); }
  const f = gh.get(p);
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
const page = (id) => ({ id, url: "https://example.com/" + id, title: id, savedAt: 100 });
const ids = (n) => Array.from({ length: n }, (_, i) => "clip" + String(i).padStart(3, "0"));
// GitHub and this device's base both hold `n` clips, with their text.
function start(n) {
  gh = new Map();
  writes.length = 0;
  const all = ids(n).map(page);
  const doc = { format: 1, pages: all, deleted: {}, files: {} };
  for (const p of all) { gh.set("pages/" + p.id + ".html", { text: "<p>text</p>", sha: "t" + p.id }); doc.files[p.id] = { at: 100, sha: "t" + p.id }; }
  gh.set("library.json", { text: JSON.stringify(doc), sha: "lib0" });
  mem.set("waypage.syncBase", JSON.stringify(doc));
  return all;
}
const run = (state) => S.run({ getPages: () => state.list, setPages: async (list) => { state.list = list; } });

(async () => {
  await test("an empty library here stops sync before anything is deleted or sent", async () => {
    start(40);
    const state = { list: [] };
    await assert.rejects(run(state), (e) => e instanceof S.Missing && e.ids.length === 40);
    assert.deepStrictEqual(writes, []);
    assert.strictEqual(JSON.parse(gh.get("library.json").text).pages.length, 40);
  });

  await test("Get them back brings every clip down again, and deletes nothing", async () => {
    start(40);
    const state = { list: [] };
    const e = await run(state).catch((x) => x);
    S.restoreMissing(e.ids);
    await run(state);
    assert.strictEqual(state.list.length, 40);
    assert.ok(!writes.some((w) => w.startsWith("delete")));
    assert.strictEqual(JSON.parse(gh.get("library.json").text).pages.length, 40);
  });

  await test("a few clips deleted here still sync as deleted", async () => {
    const all = start(40);
    const state = { list: all.slice(3) };
    await run(state);
    const lib = JSON.parse(gh.get("library.json").text);
    assert.strictEqual(lib.pages.length, 37);
    assert.ok(lib.deleted.clip000 && lib.deleted.clip002);
  });

  await test("a big share deleted here stops; Delete them everywhere lets the next run send it", async () => {
    const all = start(40);
    const state = { list: all.slice(15) };
    const e = await run(state).catch((x) => x);
    assert.ok(e instanceof S.Missing);
    assert.strictEqual(e.ids.length, 15);
    S.dropMissing = e.ids.length;
    await run(state);
    assert.strictEqual(JSON.parse(gh.get("library.json").text).pages.length, 25);
  });

  await test("clips another device already deleted on GitHub don't stop it", async () => {
    const all = start(40);
    const doc = JSON.parse(gh.get("library.json").text);
    doc.pages = doc.pages.slice(20);
    for (const p of all.slice(0, 20)) doc.deleted[p.id] = Date.now();
    gh.set("library.json", { text: JSON.stringify(doc), sha: "lib1" });
    const state = { list: all.slice(20) };
    await run(state);
    assert.strictEqual(state.list.length, 20);
  });

  console.log(passed + " passed");
})();
