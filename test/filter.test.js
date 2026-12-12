// The enhanced filter (src/filter.js): `node test/filter.test.js`. Matching
// whole words, Hebrew, cuts to the paragraph or the page, the global list
// plus a clip's own, and that painting leaves the text as it was.
const assert = require("assert");
const store = {};
global.window = { Waypage: {}, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } } };
require("../src/filter.js");
const F = window.Waypage.filter;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + (e.stack || e.message)); process.exitCode = 1; }
}
const rules = (words, cuts, mode) => ({ mode: mode || "hide", words, cuts: cuts || [] });
const hits = (str, r) => F.ranges(str, F.compile(r)).words.map(([a, b]) => str.slice(a, b));

test("whole words only, any case", () => {
  assert.deepStrictEqual(hits("A class of Hell and hello, hell!", rules(["hell"])), ["Hell", "hell"]);
  assert.deepStrictEqual(hits("a bass and an ass", rules(["ass"])), ["ass"]);
});
test("a phrase, with any spaces between its words", () => {
  assert.deepStrictEqual(hits("the old   keeper left", rules(["old keeper"])), ["old   keeper"]);
});
test("Hebrew words, with their marks, are whole words", () => {
  assert.deepStrictEqual(hits("שלום עולם, והשלום", rules(["שלום"])), ["שלום"]);
  assert.deepStrictEqual(hits("שָׁלוֹם וְשָׁלוֹם", rules(["שָׁלוֹם"])), ["שָׁלוֹם"]);
});
test("punctuation in a word is matched as written", () => {
  assert.deepStrictEqual(hits("What (a) c++ day", rules(["c++", "(a)"])), ["(a)", "c++"]);
});
test("a cut stops later words and starts at the earliest expression", () => {
  const c = F.compile(rules(["hell"], [{ find: "A/N", to: "page" }]));
  const r = F.ranges("hell then A/N: hell and more", c);
  assert.deepStrictEqual(r.cut, { at: 10, to: "page", find: "A/N" });
  assert.strictEqual(r.words.length, 1);
});
test("nothing to filter compiles to nothing", () => { assert.strictEqual(F.compile(rules([])), null); });
test("the global list and a clip's own add up; the clip can turn the global one off", () => {
  F.setGlobal({ on: true, mode: "stars", words: ["damn"], cuts: [{ find: "A/N", to: "page" }] });
  const p = {};
  F.setOwn(p, { global: true, words: ["keeper"], cuts: [], mode: "" });
  let r = F.rulesFor(p);
  assert.deepStrictEqual(r.words, ["damn", "keeper"]);
  assert.strictEqual(r.mode, "stars");
  assert.strictEqual(r.cuts.length, 1);
  F.setOwn(p, { global: false, words: ["keeper"], cuts: [], mode: "hide" });
  r = F.rulesFor(p);
  assert.deepStrictEqual(r.words, ["keeper"]);
  assert.strictEqual(r.mode, "hide");
  F.setGlobal({ on: false, words: ["damn"], cuts: [] });
  assert.deepStrictEqual(F.rulesFor({}).words, []);
});
test("an empty own list is dropped, and the time kept for sync", () => {
  const p = { filter: { words: ["a"] } };
  F.setOwn(p, { global: true, words: [], cuts: [], mode: "" });
  assert.strictEqual(p.filter, undefined);
  assert.ok(p.filterAt > 0);
});
test("clean keeps only what the filter knows", () => {
  const c = F.clean({ words: ["a", "a", " b  c ", 5, ""], cuts: [{ find: "x", to: "nope" }, { find: "" }, null], mode: "weird", extra: 1 });
  assert.deepStrictEqual(c.words, ["a", "b c"]);
  assert.deepStrictEqual(c.cuts, [{ find: "x", to: "para" }]);
  assert.strictEqual(c.mode, "");
  assert.strictEqual(c.extra, undefined);
});
test("setGlobal keeps a synced time and stamps its own", () => {
  F.setGlobal({ words: ["a"], at: 5 }, true);
  assert.strictEqual(F.global().at, 5);
  F.setGlobal({ words: ["a"] });
  assert.ok(F.global().at > 5);
  assert.deepStrictEqual(JSON.parse(store[F.KEY]).words, ["a"]);
});
const WM = "p-A- n-d-A-n-0-v-e-1、(c)om";
const loose = (words, more) => ({ mode: "hide", words, cuts: [], loose: words, ...more });
test("a disguised spelling is caught when the word catches them: separators, capitals, look-alikes, full width, invisible and Cyrillic letters", () => {
  const r = loose(["pandanovel.com"]);
  for (const s of ["Read at " + WM + " now", "PANDANOVEL.COM", "ｐａｎｄａｎｏｖｅｌ．ｃｏｍ", "pan\u200bda novel . com", "раndanovel.com", "p@nd4n0v3l.c0m"]) {
    assert.deepStrictEqual(hits(s, r).length, 1, s);
  }
  assert.deepStrictEqual(hits("Read at " + WM + " now", r), [WM]);
});
test("a word taken from a disguised selection catches the plain spelling too", () => {
  assert.deepStrictEqual(hits("go to pandanovel.com today", loose([WM])), ["pandanovel.com"]);
});
test("without the option only exact copies match", () => {
  assert.deepStrictEqual(hits("PANDANOVEL.COM and " + WM, rules(["pandanovel.com"])), ["PANDANOVEL.COM"]);
});
test("short words stay exact, and ordinary words don't match a disguised one", () => {
  assert.deepStrictEqual(hits("a s s and ass", loose(["ass"])), ["ass"]);
  assert.deepStrictEqual(hits("a pan and a novel come, pandanovels.com", loose(["pandanovel.com"])), []);
});
test("an exact word inside a disguised phrase is one range", () => {
  const c = F.compile({ mode: "hide", words: ["panda", "pandanovel.com"], cuts: [], loose: ["pandanovel.com"] });
  assert.deepStrictEqual(F.ranges("see panda novel.com", c).words.length, 1);
});
test("a cut can catch disguised spellings", () => {
  const c = F.compile({ mode: "hide", words: [], cuts: [{ find: "pandanovel.com", to: "para", loose: true }] });
  assert.deepStrictEqual(F.ranges("Story ends. " + WM + " more", c).cut, { at: 12, to: "para", find: "pandanovel.com" });
});
test("looksDisguised: spaced-out letters or digits for letters, not plain words or A/N", () => {
  assert.strictEqual(F.looksDisguised(WM), true);
  assert.strictEqual(F.looksDisguised("n0vel b1n"), true);
  assert.strictEqual(F.looksDisguised("hello world"), false);
  assert.strictEqual(F.looksDisguised("A/N"), false);
  assert.strictEqual(F.skeleton(WM), "pandanovelcom");
});
test("clean keeps loose words only if they are in the list, and the clip's own list keeps them", () => {
  assert.deepStrictEqual(F.clean({ words: ["a b c d", "x"], loose: ["a b c d", "gone", 3] }).loose, ["a b c d"]);
  assert.strictEqual(F.clean({ words: ["x"] }).loose, undefined);
  const p = {};
  F.setOwn(p, { global: true, words: ["pandanovel.com"], loose: ["pandanovel.com"], cuts: [{ find: "zz", to: "page", loose: true }] });
  assert.deepStrictEqual(p.filter.loose, ["pandanovel.com"]);
  assert.strictEqual(p.filter.cuts[0].loose, true);
  F.setGlobal({ on: true, words: [], cuts: [] });
  assert.deepStrictEqual(F.rulesFor(p).loose, ["pandanovel.com"]);
});
test("a collection's list (2026-12) adds to the global one and the clip's own, only while the clip is in the collection", () => {
  F.setGlobal({ on: true, mode: "hide", words: ["g"], cuts: [] });
  const a = { id: "aaaa", folder: "Trip" }, b = { id: "bbbb", folder: "Trip" };
  F.setCollection([a, b], { global: true, mode: "stars", words: ["s"], cuts: [{ find: "A/N", to: "page" }] });
  assert.ok(a.folderFilterAt && a.folderFilterAt === b.folderFilterAt);
  assert.notStrictEqual(a.folderFilter, b.folderFilter, "each chapter carries its own copy");
  F.setOwn(b, { global: true, words: ["c"], cuts: [], mode: "" });
  assert.deepStrictEqual(F.rulesFor(a).words, ["g", "s"]);
  assert.deepStrictEqual(F.rulesFor(b).words, ["g", "s", "c"]);
  assert.strictEqual(F.rulesFor(a).mode, "stars", "the collection's mode before the global one");
  assert.deepStrictEqual(F.rulesFor(a).cuts.map((x) => x.find), ["A/N"]);
  // Turned off the everywhere list for the whole collection.
  F.setCollection([a, b], { global: false, mode: "", words: ["s"], cuts: [] });
  assert.deepStrictEqual(F.rulesFor(a).words, ["s"]);
  // A series is a collection too; out of the collection, its list stops applying.
  assert.deepStrictEqual(F.rulesFor({ ...a, folderSeries: true }).words, ["s"]);
  assert.deepStrictEqual(F.rulesFor({ ...a, folder: undefined }).words, ["g"]);
  // Emptied: the list goes, its time stays, so the clear syncs.
  F.setCollection([a], { global: true, mode: "", words: [], cuts: [] });
  assert.strictEqual(a.folderFilter, undefined);
  assert.ok(a.folderFilterAt);
});
console.log(passed + " passed");
