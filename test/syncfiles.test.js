// Sync's files list (2026-12): `node test/syncfiles.test.js`. What goes
// up and how two devices' lists of files become one: the newer entry,
// and a deletion everywhere that sticks.
const assert = require("assert");
require("./lang.js");

const mem = new Map();
global.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
global.window = { Waypage: { platform: {}, backup: { cleanMeta: (p) => ({ ...p }) }, store: {} } };
require("../src/keel/github.js");
require("../src/sync.js");
const S = window.Waypage.sync;

const fp = (c) => c.repeat(32);
const e = (at, more) => ({ name: "b.epub", title: "B", kind: "epub", ext: "epub", size: 10, asset: 7, at, ...more });
const now = Date.now();
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok - " + name); }
  catch (x) { console.error("  FAIL - " + name); console.error("    " + x.stack.split("\n").slice(0, 4).join("\n    ")); process.exitCode = 1; }
}

test("the newer entry for a file wins", () => {
  const m = S.mergeFiles({ files: { [fp("a")]: e(1, { title: "Old" }) } }, { files: { [fp("a")]: e(2, { title: "New" }) } }, now);
  assert.strictEqual(m.files[fp("a")].title, "New");
});
test("both devices' files are kept", () => {
  const m = S.mergeFiles({ files: { [fp("a")]: e(1) } }, { files: { [fp("b")]: e(1) } }, now);
  assert.deepStrictEqual(Object.keys(m.files).sort(), [fp("a"), fp("b")]);
});
test("a deletion everywhere beats an older entry from another device", () => {
  const m = S.mergeFiles({ files: { [fp("a")]: e(now - 10) } }, { files: {}, gone: { [fp("a")]: now - 5 } }, now);
  assert.ok(!m.files[fp("a")]);
  assert.strictEqual(m.gone[fp("a")], now - 5);
});
test("a file sent again after its deletion is back", () => {
  const m = S.mergeFiles({ files: { [fp("a")]: e(now - 1) } }, { gone: { [fp("a")]: now - 5 } }, now);
  assert.ok(m.files[fp("a")]);
});
test("deletions are forgotten after 90 days", () => {
  const m = S.mergeFiles({ gone: { [fp("a")]: now - 91 * 864e5 } }, {}, now);
  assert.deepStrictEqual(m.gone, {});
});
test("a broken list reads as nothing, bad entries dropped", () => {
  assert.deepStrictEqual(S.cleanFiles("x"), { v: 1, files: {}, gone: {}, bin: {} });
  const c = S.cleanFiles({ files: { nope: e(1), [fp("a")]: { at: 1 }, [fp("b")]: e(1) }, gone: { [fp("c")]: "x" } });
  assert.deepStrictEqual(Object.keys(c.files), [fp("b")]);
  assert.deepStrictEqual(c.gone, {});
});
test("only books, PDFs and comics read from outside can go up", () => {
  const f = (file, more) => ({ link: "content://x", file: { fp: fp("a"), size: 10, kind: "epub", ...file }, ...more });
  assert.ok(S.fileSyncable(f({})));
  assert.ok(S.fileSyncable(f({ kind: "pdf" })));
  assert.ok(S.fileSyncable(f({ kind: "cbz" })));
  assert.ok(!S.fileSyncable(f({ kind: "audio" })), "never audiobooks");
  assert.ok(!S.fileSyncable(f({}, { audio: { parts: [] } })), "never an audiobook folder");
  assert.ok(!S.fileSyncable(f({ kind: "zim" })), "never a Kiwix pack");
  assert.ok(!S.fileSyncable(f({}, { remote: { kind: "abs" } })), "never a streamed book");
  assert.ok(S.fileSyncable(f({}, { watched: "w1" })), "a watched folder's too (its switch is in app-sync)");
  assert.ok(!S.fileSyncable(f({}, { note: { paper: "plain" } })), "never a note");
  assert.ok(!S.fileSyncable(f({}, { link: null })), "a copy is a clip, it syncs as one");
  assert.ok(!S.fileSyncable(f({ fp: "" })), "needs its fingerprint");
  assert.ok(!S.fileSyncable(f({ size: S.FILE_MAX + 1 })), "at most 2 GB");
});
test("the bin holds a file once, however often it was deleted", () => {
  const a = { bin: { [fp("a")]: e(now - 50, { gone: now - 40 }) } };
  const b = { bin: { [fp("a")]: e(now - 20, { gone: now - 10 }) } };
  const m = S.mergeFiles(a, b, now);
  assert.deepStrictEqual(Object.keys(m.bin), [fp("a")]);
  assert.strictEqual(m.bin[fp("a")].gone, now - 10, "the later deletion");
});
test("a file added again after its deletion leaves the bin", () => {
  const m = S.mergeFiles({ bin: { [fp("a")]: e(now - 50, { gone: now - 40 }) }, gone: { [fp("a")]: now - 40 } }, { files: { [fp("a")]: e(now - 5) } }, now);
  assert.ok(m.files[fp("a")]);
  assert.ok(!m.bin[fp("a")]);
});
test("a bin entry isn't dropped by age in a merge, so its asset is never left behind", () => {
  const m = S.mergeFiles({ bin: { [fp("a")]: e(1, { gone: 2 }) } }, {}, now);
  assert.ok(m.bin[fp("a")]);
});
test("cleanFiles drops a bin entry with no deletion time", () => {
  assert.deepStrictEqual(S.cleanFiles({ bin: { [fp("a")]: e(1) } }).bin, {});
});
test("off until turned on", () => {
  assert.strictEqual(S.what.files, false);
});
console.log("syncfiles: " + passed + " passed");
