// Piper's Cori voice (UK English) mumbled around a sentence of one or two
// words ending in a full stop ("The Premas."). Kokoro.java and its Swift
// twin end those with a semicolon for that voice; both read the same
// pattern, run here on the sentences that mumbled.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

let failed = 0;
function test(name, fn) {
  try { fn(); console.log("ok   " + name); } catch (e) { failed++; console.log("FAIL " + name + "\n     " + e.message); }
}

const ROOT = path.join(__dirname, "..");
const java = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "Kokoro.java"), "utf8");
const swift = fs.readFileSync(path.join(ROOT, "native", "share", "ios", "Sources", "KokoroPlugin", "Kokoro.swift"), "utf8");
const javaPattern = /SHORT_STOP = java\.util\.regex\.Pattern\.compile\(\s*"((?:[^"\\]|\\.)*)"\)/.exec(java);
const swiftPattern = /shortStop = try\? NSRegularExpression\(pattern:\s*"((?:[^"\\]|\\.)*)"\)/.exec(swift);
const unescape = (s) => s.replace(/\\\\/g, "\\");

test("Android and iOS end Cori's short sentences the same way", () => {
  assert.ok(javaPattern && swiftPattern, "both patterns found");
  assert.strictEqual(swiftPattern[1], javaPattern[1]);
  assert.ok(/if \(SHORT_STOPS\.equals\(p\.id\)\) text = shortStops\(text\);/.test(java), "make() uses it for Cori");
  assert.ok(/SHORT_STOPS = "en_GB-cori-medium"/.test(java) && /shortStopsIn = "en_GB-cori-medium"/.test(swift));
  assert.ok(/pack\.id == Self\.shortStopsIn \? Self\.shortStops\(/.test(swift), "generate() uses it for Cori");
});

test("a sentence of one or two words ending in a full stop ends in a semicolon instead", () => {
  const re = new RegExp(unescape(javaPattern[1]), "g");
  const fix = (s) => s.replace(re, "$1;");
  const cases = [
    ["I will take you there so you can make your proposal to the, er, city captains. The Premas.",
      "I will take you there so you can make your proposal to the, er, city captains. The Premas;"],
    ["Yes.", "Yes;"],
    ["Yes. I will take it.", "Yes; I will take it."],
    ["He came. The bus. It went away.", "He came; The bus; It went away."],
    ["Really? Yes. Fine!", "Really? Yes; Fine!"],
    // Left alone: three words or more, other endings, numbers, titles, initials.
    ["The city captains.", "The city captains."],
    ["Yes? No! Wait…", "Yes? No! Wait…"],
    ["Yes...", "Yes..."],
    ["It cost 3.5 dollars.", "It cost 3.5 dollars."],
    ["Then Mr. Smith came in.", "Then Mr. Smith came in."],
    ["Dr. Watson came in.", "Dr. Watson came in."],
    ["J. R. R. Tolkien wrote it.", "J. R. R. Tolkien wrote it."],
  ];
  for (const [said, heard] of cases) assert.strictEqual(fix(said), heard);
});

if (failed) process.exitCode = 1;
