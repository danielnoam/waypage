// Progress in its own files (2026-11; alone since format 3, 2026-12):
// `node test/syncprogress.test.js`. Reading on writes progress/<device>.json,
// not library.json; other devices take it; library.json carries no places,
// and progress/sharedplaces.json holds them all once folded.
const assert = require("assert");
require("./lang.js");

const devices = { A: new Map(), B: new Map() };
let mem = devices.A;
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, stats: { device: "aaaaaaaaaaaa" },
  backup: { cleanMeta: (p) => ({ ...p }) },
  store: { readPage: async () => "text", writePage: async () => 10, removePage: async () => {}, toBase64: (b) => Buffer.from(b).toString("base64") } } };
global.DOMParser = class { parseFromString(html) { return { querySelectorAll: () => [], documentElement: { outerHTML: html } }; } };
global.btoa = (s) => Buffer.from(s, "binary").toString("base64");
global.atob = (s) => Buffer.from(s, "base64").toString("binary");

let gh = new Map(), shas = 0, failList = false;
const puts = [];
const res = (status, j) => ({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => "" } });
const putFile = (path, text) => { const sha = "sha" + ++shas; gh.set(path, { text, sha }); return sha; };
global.fetch = async (url, opts = {}) => {
  const path = decodeURIComponent(url.split("/contents/")[1] || "").split("?")[0];
  if (opts.method === "PUT") {
    const body = JSON.parse(opts.body);
    const f = gh.get(path);
    if (f ? body.sha !== f.sha : body.sha) return res(f ? 409 : 422, { message: "sha" });
    puts.push(path);
    return res(200, { content: { sha: putFile(path, Buffer.from(body.content, "base64").toString("utf8")) } });
  }
  if (path === "progress") {
    if (failList) return res(500, { message: "down" });
    const list = [...gh].filter(([k]) => k.startsWith("progress/")).map(([k, f]) => ({ name: k.slice(9), sha: f.sha, type: "file" }));
    return list.length ? res(200, list) : res(404, { message: "Not Found" });
  }
  const f = gh.get(path);
  if (!f) return res(404, { message: "Not Found" });
  return res(200, { content: Buffer.from(f.text, "utf8").toString("base64"), sha: f.sha });
};

const CFG = JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", looked: Date.now(), scoped: true, what: { stats: false } });
mem.set("waypage.sync", CFG);
require("../src/keel/github.js");
require("../src/sync.js");
const S = window.Waypage.sync;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.stack); process.exitCode = 1; }
}
const page = (id, more) => ({ id, url: "https://example.com/" + id, title: id, savedAt: 100, ...more });
const library = () => JSON.parse(gh.get("library.json").text);
const file = (name) => JSON.parse(gh.get("progress/" + name + ".json").text);
const PLACE = ["at", "finished", "readAt", "readOn", "placeAt", "spot"];
const noPlaces = () => library().pages.every((p) => PLACE.every((k) => p[k] === undefined)) && library().feedsSeen === undefined;
const lib = {};
// Both devices synced with GitHub: clips, unread, library.json at `format`.
function start(format = 3, pages = [page("aaaa"), page("bbbb")]) {
  gh = new Map();
  const doc = { format, pages, deleted: {}, files: {} };
  for (const p of doc.pages) doc.files[p.id] = { at: 100, sha: putFile("pages/" + p.id + ".html", "text") };
  putFile("library.json", JSON.stringify(doc));
  for (const d of ["A", "B"]) {
    devices[d] = new Map([["waypage.sync", CFG], ["waypage.syncBase", JSON.stringify(doc)]]);
    lib[d] = doc.pages.map((p) => ({ ...p }));
  }
}
async function sync(d) {
  mem = devices[d];
  window.Waypage.stats.device = d === "A" ? "aaaaaaaaaaaa" : "bbbbbbbbbbbb";
  await S.run({ getPages: () => lib[d], setPages: async (list) => { lib[d] = list; } });
}
const read = (d, id, at, t) => { const p = lib[d].find((x) => x.id === id); Object.assign(p, { at, readAt: t, placeAt: t, spot: "b3" }); };
const at = (d, id) => lib[d].find((x) => x.id === id).at;

(async () => {
  await test("a library from before format 3 moves its places into the shared file, then drops them", async () => {
    start(2, [page("aaaa", { at: 0.3, readAt: 500, placeAt: 500, spot: "b1" }), page("bbbb", { at: 0.9, finished: true })]);
    puts.length = 0;
    await sync("A");
    assert.deepStrictEqual(puts, ["progress/sharedplaces.json", "library.json"], "places first, then library.json");
    assert.strictEqual(library().format, 3);
    assert.ok(noPlaces());
    const shared = file("sharedplaces");
    assert.strictEqual(shared.places.aaaa.at, 0.3);
    assert.strictEqual(shared.places.aaaa.spot, "b1");
    // A place with no time on it (from early releases) is kept too.
    assert.strictEqual(shared.places.bbbb.finished, true);
    assert.strictEqual(at("A", "aaaa"), 0.3, "this device keeps its places");
    await sync("B");
    assert.strictEqual(at("B", "aaaa"), 0.3, "and the other one too");
    assert.strictEqual(at("B", "bbbb"), 0.9);
    puts.length = 0;
    await sync("A");
    await sync("B");
    assert.deepStrictEqual(puts, [], "then nothing more goes up");
  });

  await test("the shared file is named like a device's, so 1.72.0 to 1.76.0 read it as one", () => {
    assert.ok(/^[a-z0-9]{12}$/.test("sharedplaces"));
  });

  await test("reading on sends a small progress file, not library.json", async () => {
    start();
    read("A", "aaaa", 0.4, 1000);
    puts.length = 0;
    await sync("A");
    assert.deepStrictEqual(puts, ["progress/aaaaaaaaaaaa.json"]);
    const f = file("aaaaaaaaaaaa");
    assert.strictEqual(f.places.aaaa.at, 0.4);
    assert.ok(!f.places.bbbb);
    puts.length = 0;
    await sync("A");
    assert.deepStrictEqual(puts, []);
  });

  await test("another device takes the place, spot and all, and doesn't copy it into its own file", async () => {
    puts.length = 0;
    await sync("B");
    const p = lib.B.find((x) => x.id === "aaaa");
    assert.strictEqual(p.at, 0.4);
    assert.strictEqual(p.spot, "b3");
    assert.deepStrictEqual(puts, []);
  });

  await test("a newer place here beats an older one in a file", async () => {
    read("B", "aaaa", 0.7, 2000);
    await sync("B");
    await sync("A");
    assert.strictEqual(at("A", "aaaa"), 0.7);
    assert.ok(noPlaces(), "library.json still not written with places");
  });

  await test("library.json written for anything else carries no places", async () => {
    lib.A.find((x) => x.id === "bbbb").tags = ["trip"];
    puts.length = 0;
    await sync("A");
    assert.deepStrictEqual(puts, ["library.json"]);
    assert.ok(noPlaces());
    assert.deepStrictEqual(library().pages.find((x) => x.id === "bbbb").tags, ["trip"]);
    await sync("B");
    assert.strictEqual(at("B", "aaaa"), 0.7, "the places stay where they were");
    assert.deepStrictEqual(lib.B.find((x) => x.id === "bbbb").tags, ["trip"]);
  });

  await test("a device's file past 40 places folds into the shared file and starts again", async () => {
    const many = Array.from({ length: 45 }, (_, i) => page("c" + String(i).padStart(3, "0")));
    start(3, many);
    many.forEach((p, i) => read("A", p.id, 0.5, 1000 + i));
    puts.length = 0;
    await sync("A");
    assert.ok(puts.includes("progress/sharedplaces.json"));
    assert.ok(!puts.includes("library.json"));
    assert.strictEqual(Object.keys(file("sharedplaces").places).length, 45);
    assert.ok(!gh.has("progress/aaaaaaaaaaaa.json"), "nothing left for its own file");
    read("A", "c001", 0.8, 9000);
    await sync("A");
    assert.deepStrictEqual(Object.keys(file("aaaaaaaaaaaa").places), ["c001"]);
    await sync("B");
    assert.strictEqual(at("B", "c001"), 0.8);
    assert.strictEqual(at("B", "c044"), 0.5);
  });

  await test("places an older release put back into library.json are folded and taken out, the newest winning", async () => {
    start();
    read("A", "aaaa", 0.6, 3000);
    await sync("A");
    // An older device, Sync anyway: library.json with an older place on aaaa and a new one on bbbb.
    const doc = library();
    doc.pages = doc.pages.map((p) => (p.id === "aaaa" ? { ...p, at: 0.2, placeAt: 1000, readAt: 1000 } : { ...p, at: 0.5, placeAt: 4000, readAt: 4000 }));
    putFile("library.json", JSON.stringify(doc));
    puts.length = 0;
    await sync("B");
    assert.ok(puts.includes("progress/sharedplaces.json") && puts.includes("library.json"));
    assert.ok(puts.indexOf("progress/sharedplaces.json") < puts.indexOf("library.json"));
    assert.ok(noPlaces());
    assert.strictEqual(at("B", "aaaa"), 0.6);
    assert.strictEqual(at("B", "bbbb"), 0.5);
    await sync("A");
    assert.strictEqual(at("A", "bbbb"), 0.5);
  });

  await test("a device without an id writes library.json with places, which the next device folds", async () => {
    start();
    const was = window.Waypage.stats;
    window.Waypage.stats = undefined;
    read("A", "aaaa", 0.5, 1000);
    puts.length = 0;
    mem = devices.A;
    await S.run({ getPages: () => lib.A, setPages: async (list) => { lib.A = list; } });
    window.Waypage.stats = was;
    assert.deepStrictEqual(puts, ["library.json"]);
    assert.strictEqual(library().format, 3, "never lowered");
    await sync("B");
    assert.strictEqual(at("B", "aaaa"), 0.5);
    assert.ok(noPlaces());
  });

  await test("a sync that can't read the progress files stops before anything goes up", async () => {
    start();
    read("A", "aaaa", 0.4, 1000);
    await sync("A");
    await sync("B");
    lib.B.find((x) => x.id === "bbbb").tags = ["x"];
    failList = true;
    puts.length = 0;
    try { await sync("B"); } catch (e) { /* the error is the sync's */ }
    failList = false;
    assert.deepStrictEqual(puts, []);
    assert.strictEqual(at("B", "aaaa"), 0.4, "this device's places are untouched");
  });

  await test("a look at GitHub (furthest read) sees the progress files", async () => {
    start();
    read("A", "aaaa", 0.45, 1000);
    await sync("A");
    mem = devices.B;
    window.Waypage.stats.device = "bbbbbbbbbbbb";
    const got = await S.peek();
    assert.strictEqual(got.pages.find((p) => p.id === "aaaa").at, 0.45);
  });

  await test("listening goes in the progress file too, the one heard last winning", async () => {
    start();
    const p = lib.A.find((x) => x.id === "aaaa");
    p.listen = { t: 120, tAt: 5000, dur: 600, bookmarks: [{ t: 3 }] };
    puts.length = 0;
    await sync("A");
    // The bookmark isn't progress: it changed library.json, which keeps it.
    assert.ok(puts.includes("library.json"));
    assert.deepStrictEqual(library().pages.find((x) => x.id === "aaaa").listen, { bookmarks: [{ t: 3 }] });
    const q = lib.A.find((x) => x.id === "aaaa");
    q.listen = { ...q.listen, t: 300, tAt: 6000 };
    puts.length = 0;
    await sync("A");
    assert.deepStrictEqual(puts, ["progress/aaaaaaaaaaaa.json"]);
    await sync("B");
    const b = lib.B.find((x) => x.id === "aaaa");
    assert.strictEqual(b.listen.t, 300);
    assert.deepStrictEqual(b.listen.bookmarks, [{ t: 3 }]);
  });

  await test("where you are in a file read from outside rides the progress files by its fingerprint", () => {
    const fp = "0123456789abcdef0123456789abcdef";
    const theirs = { format: 3, pages: [], deleted: {}, files: {}, outside: { [fp]: { name: "Book.pdf", ids: ["x1"], tags: ["t"] } } };
    const doc = { ...theirs, outside: { [fp]: { ...theirs.outside[fp], at: 0.6, placeAt: 20 } } };
    const fresh = S.progressChanged(doc, theirs);
    assert.deepStrictEqual(Object.keys(fresh), ["fp:" + fp]);
    const back = S.progressOver(theirs, { got: { d: { places: fresh } } });
    assert.strictEqual(back.outside[fp].at, 0.6);
    assert.deepStrictEqual(back.outside[fp].tags, ["t"]);
    assert.deepStrictEqual(S.lean(doc).outside[fp], theirs.outside[fp]);
  });

  await test("Feeds looked at goes in the progress files, the latest winning, and not in library.json", () => {
    const theirs = { format: 3, pages: [], deleted: {}, files: {} };
    assert.strictEqual(S.progressOf({ ...theirs, feedsSeen: 500 }).seen, 500);
    assert.strictEqual(S.progressOver(theirs, { got: { a: { places: {}, seen: 500 }, b: { places: {}, seen: 300 } } }).feedsSeen, 500);
    assert.strictEqual(S.lean({ ...theirs, feedsSeen: 500 }).feedsSeen, undefined);
    assert.ok(S.carries({ ...theirs, feedsSeen: 500 }));
    assert.ok(!S.carries(theirs));
  });

  console.log(passed + " passed");
})();
