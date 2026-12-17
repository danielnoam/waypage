// A clip deleted or renamed while a sync runs stays that way: `node test/syncdelete.test.js`.
// The sync's last step put back every clip it had decided on, so one
// deleted meanwhile came straight back and had to be deleted again.
const assert = require("assert");
require("./lang.js");

const mem = new Map();
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const written = [];
global.window = { Waypage: { platform: {},
  backup: { cleanMeta: (p) => ({ ...p }) },
  store: {
    readPage: async () => "<p>text</p>",
    writePage: async (id) => { written.push(id); return 10; },
    removePage: async () => {},
    toBase64: (b) => Buffer.from(b).toString("base64"),
  } } };
// Pages here have no pictures: a parser that finds none is enough.
global.DOMParser = class { parseFromString(html) { return { querySelectorAll: () => [], documentElement: { outerHTML: html } }; } };
global.btoa = (s) => Buffer.from(s, "binary").toString("base64");
global.atob = (s) => Buffer.from(s, "base64").toString("binary");

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
let remote = null;
let during = null;
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => j, headers: { get: () => "" } });
let puts = 0;
global.fetch = async (url, opts = {}) => {
  const path = decodeURIComponent(url.split("/contents/")[1] || "").split("?")[0];
  if (during) await during(path);
  if (opts.method === "PUT") return ok({ content: { sha: "n" + ++puts }, commit: { sha: "c" + puts } });
  if (path === "progress") return { ok: false, status: 404, json: async () => ({}), text: async () => "", headers: { get: () => "" } };
  if (path === "library.json") return ok({ content: b64(JSON.stringify(remote)), sha: "s1" });
  if (path.startsWith("pages/")) return ok("<p>new text</p>");
  throw new Error("unexpected " + url);
};

mem.set("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", looked: Date.now(), scoped: true, what: { stats: false } }));
require("../src/keel/github.js");
require("../src/sync.js");
const S = window.Waypage.sync;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.message); process.exitCode = 1; }
}
const page = (id, savedAt = 100) => ({ id, url: "https://example.com/" + id, title: "Page " + id, savedAt });
const doc = (pages) => ({ format: 1, pages, deleted: {}, files: Object.fromEntries(pages.map((p) => [p.id, { at: p.savedAt, sha: "x" + p.id }])) });
const ids = (list) => list.map((p) => p.id).sort();


(async () => {
  await test("a clip deleted while sync reads GitHub stays deleted", async () => {
    remote = doc([page("aaaa"), page("bbbb")]);
    mem.set("waypage.syncBase", JSON.stringify(remote));
    let state = [page("aaaa"), page("bbbb")];
    during = async (path) => { if (path === "library.json") state = state.filter((p) => p.id !== "aaaa"); };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    assert.deepStrictEqual(ids(state), ["bbbb"]);
  });

  await test("a clip deleted while its new text comes down stays deleted, its text not written", async () => {
    remote = doc([page("aaaa", 200), page("bbbb")]);
    mem.set("waypage.syncBase", JSON.stringify(doc([page("aaaa"), page("bbbb")])));
    written.length = 0;
    let state = [page("aaaa"), page("bbbb")];
    during = async (path) => { if (path === "pages/aaaa.html") state = state.filter((p) => p.id !== "aaaa"); };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    assert.deepStrictEqual(ids(state), ["bbbb"]);
    assert.ok(!written.includes("aaaa"));
  });

  await test("a clip that came down in this sync and was deleted before it ended stays deleted", async () => {
    const fresh = Array.from({ length: 14 }, (_, i) => page("new" + String(i).padStart(2, "0")));
    remote = doc([page("bbbb"), ...fresh]);
    mem.set("waypage.syncBase", JSON.stringify(doc([page("bbbb")])));
    let state = [page("bbbb")];
    during = async (path) => { if (path === "pages/new13.html") state = state.filter((p) => p.id !== "new00"); };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    assert.ok(!state.some((p) => p.id === "new00"));
    assert.strictEqual(state.length, 14);
  });

  await test("the next sync sends the deletion", async () => {
    remote = doc([page("aaaa"), page("bbbb")]);
    mem.set("waypage.syncBase", JSON.stringify(remote));
    let state = [page("aaaa"), page("bbbb")];
    during = async (path) => { if (path === "library.json") state = state.filter((p) => p.id !== "aaaa"); };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    const merged = S.merge(JSON.parse(mem.get("waypage.syncBase")), { pages: state }, remote, Date.now());
    assert.deepStrictEqual(ids(merged.pages), ["bbbb"]);
    assert.ok(merged.deleted.aaaa);
  });

  // Renamed in the reader (or edited in Edit clips) while a sync sent
  // library.json: the sync's older copy of the clip put the old name back
  // when it ended, and the bar showed it only after leaving (2026-12).
  await test("a clip renamed while sync sends its changes keeps its new name", async () => {
    const r = { ...page("aaaa"), at: 0.5, placeAt: 500, readAt: 500 };
    remote = doc([r, page("bbbb")]);
    mem.set("waypage.syncBase", JSON.stringify(doc([page("aaaa"), page("bbbb")])));
    let state = [page("aaaa"), { ...page("bbbb"), tags: ["plane"] }];
    let reads = 0;
    during = async (path) => { if (path === "library.json" && reads++ === 1) { state[0].title = "New name"; state[0].editedAt = 900; } };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    const a = state.find((p) => p.id === "aaaa");
    assert.strictEqual(a.title, "New name");
    assert.strictEqual(a.editedAt, 900, "the edit time that sends it on the next sync");
  });

  await test("a clip renamed while older text from another device comes down keeps its new name", async () => {
    remote = doc([page("aaaa", 200), page("bbbb")]);
    mem.set("waypage.syncBase", JSON.stringify(doc([page("aaaa"), page("bbbb")])));
    let state = [page("aaaa"), page("bbbb")];
    during = async (path) => { if (path === "pages/aaaa.html") { state[0].title = "New name"; state[0].editedAt = 900; } };
    await S.run({ getPages: () => state, setPages: async (list) => { state = list; } });
    during = null;
    assert.strictEqual(state.find((p) => p.id === "aaaa").title, "New name");
  });

  console.log(passed + " passed");
})();
