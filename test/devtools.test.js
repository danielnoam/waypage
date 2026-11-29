// The dev scripts the merge and release skills run: tools/note.js writes a
// note release.js can read, and tools/cut-release.js raises the right part.
const assert = require("assert");
const { add } = require("../tools/note");
const { raise } = require("../tools/cut-release");
const { mergeNotes } = require("../tools/release");

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.message); process.exitCode = 1; }
}

test("note.js keeps the headings in CHANGELOG's order and a run-on line with its item", () => {
  let t = add("", "Fixed", "One.");
  t = add(t, "Added", "Two\n  continued.");
  t = add(t, "Fixed", "- Three.");
  assert.strictEqual(t, "### Added\n- Two\n  continued.\n\n### Fixed\n- One.\n- Three.\n");
  assert.strictEqual(mergeNotes([t]), t);
});

test("cut-release.js raises the part asked for", () => {
  assert.strictEqual(raise("1.72.3", "patch"), "1.72.4");
  assert.strictEqual(raise("1.72.3", "minor"), "1.73.0");
  assert.strictEqual(raise("1.72.3", "major"), "2.0.0");
});

console.log(passed + " passed");
