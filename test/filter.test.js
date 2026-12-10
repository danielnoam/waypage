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
  assert.deepStrictEqual(r.cut, { at: 10, to: "page" });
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
console.log(passed + " passed");
