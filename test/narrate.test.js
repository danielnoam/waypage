// Narrate's Mark: Sentence, its pure parts (2026-12, src/narrate.js):
// `node test/narrate.test.js`. Where sentences start (abbreviations and
// initials kept inside one, Hebrew), which sentence of a piece the voice
// is on from the time it has spent there, the pace learned from pieces
// heard through, and made-up voices read through to check the reckoning
// lands on the sentence being said most of the time.
const assert = require("assert");

global.window = { Waypage: {} };
require("../src/narrate.js");
const N = window.Waypage.narrate;

let passed = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }
const split = (t) => { const s = N.sentenceStarts(t); return s.map((x, i) => t.slice(x, s[i + 1] ?? t.length).trim()); };

test("sentences end at . ! ? and the quotes after them", () => {
  assert.deepStrictEqual(split("One here. Two there! Three? \"Four,\" he said. Five."), ["One here.", "Two there!", "Three?", "\"Four,\" he said.", "Five."]);
  assert.deepStrictEqual(split("He said \"Stop.\" Then he left."), ["He said \"Stop.\"", "Then he left."]);
  assert.deepStrictEqual(split("No stop at the end"), ["No stop at the end"]);
});

test("titles, initials and short forms stay inside a sentence", () => {
  assert.deepStrictEqual(split("Dr. Hale met Mr. Patel at St. Ives. They talked."), ["Dr. Hale met Mr. Patel at St. Ives.", "They talked."]);
  assert.deepStrictEqual(split("J. R. R. Tolkien wrote it. The U.S. Navy read it."), ["J. R. R. Tolkien wrote it.", "The U.S. Navy read it."]);
  assert.deepStrictEqual(split("Cities, e.g. Paris, grew. It took approx. five years, i.e. long."), ["Cities, e.g. Paris, grew.", "It took approx. five years, i.e. long."]);
  assert.deepStrictEqual(split("Bring bread, cheese, etc. The rest is fine."), ["Bring bread, cheese, etc.", "The rest is fine."]);
  assert.deepStrictEqual(split("See fig. 3 and vol. 2 here. Then go."), ["See fig. 3 and vol. 2 here.", "Then go."]);
});

test("a small letter after a stop goes on with the sentence", () => {
  assert.deepStrictEqual(split("\"Wait!\" she said. \"Why?\" asked he."), ["\"Wait!\" she said.", "\"Why?\" asked he."]);
  assert.deepStrictEqual(split("It was 3.5 km away... and then more. End."), ["It was 3.5 km away... and then more.", "End."]);
  assert.deepStrictEqual(split("It trailed off... Then it stopped."), ["It trailed off...", "Then it stopped."]);
});

test("Hebrew sentences", () => {
  assert.deepStrictEqual(split("המגדלור נבנה לפני מאתיים שנה. השומרים עלו כל לילה! למה דווקא כאן?"), ["המגדלור נבנה לפני מאתיים שנה.", "השומרים עלו כל לילה!", "למה דווקא כאן?"]);
});

test("sentenceAt finds the start of the sentence holding a point", () => {
  const t = "Dr. Hale came. She stayed. Then left.";
  assert.strictEqual(N.sentenceAt(t, 5), 0);
  assert.strictEqual(N.sentenceAt(t, 16), t.indexOf("She"));
  assert.strictEqual(N.sentenceAt(t, t.length - 1), t.indexOf("Then"));
});

test("the sentence said moves on with the time, never back, and holds the last", () => {
  const piece = "The first sentence is here. The second one is a little longer than that. Third.";
  const p = N.pace(1);
  let last = 0;
  const seen = new Set();
  for (let ms = 0; ms < 20000; ms += 50) {
    const s = N.sentenceSaid(piece, ms, p);
    assert.ok(s.index >= last, "never back");
    last = s.index;
    seen.add(s.index);
    assert.strictEqual(piece.slice(s.from, s.to).trim(), split(piece)[s.index]);
  }
  assert.deepStrictEqual([...seen], [0, 1, 2]);
  assert.strictEqual(N.sentenceSaid(piece, 1e9, p).index, 2);
  assert.strictEqual(N.sentenceSaid(piece, 0, p).index, 0);
});

test("the pace is learned from pieces heard through, and follows the speed", () => {
  const pieces = ["The first sentence is here, and it goes on. The second one is a little longer than that.", "Short one. Another short one. And a third one, with a comma.", "A piece with only one long sentence that keeps going and going for quite a while before it ends."];
  // A voice twice as quick as the guess.
  const p = N.pace(1);
  const quick = (s) => { const f = N.features(s); return (f[0] * 31 + f[1] * 150 + f[2] * 60 + 225); };
  for (let i = 0; i < 12; i++) for (const s of pieces) N.learn(p, s, quick(s));
  assert.ok(Math.abs(p.unit - 31) < 6, "unit " + p.unit);
  // A stall (ten times as long) teaches nothing.
  const before = p.unit;
  N.learn(p, pieces[0], quick(pieces[0]) * 10);
  assert.strictEqual(p.unit, before);
  // Twice the speed: the letters take half as long.
  const q = N.retime(p, 2);
  assert.ok(Math.abs(q.unit - p.unit / 2) < 0.01);
  // Kept and made again; nonsense gives the guess.
  const again = N.paceFrom(N.paceSaved(p), 1);
  assert.ok(Math.abs(again.unit - p.unit) < 0.01);
  assert.strictEqual(N.paceFrom({ unit: "x" }, 1).unit, N.pace(1).unit);
  assert.strictEqual(N.paceFrom(null, 2).unit, N.pace(2).unit);
});

// Made-up voices read made-up paragraphs: each word takes its syllables'
// time, with a pause at commas, after sentences and between pieces, and
// some wobble. The reckoning should be on the sentence being said (or,
// in the pause after one, either side of it) most of the time, and beat
// counting letters at the pace of whole pieces, the small window's way.
test("made-up voices: the mark is on the sentence being said", () => {
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const paras = [
    "The great leap was a lens made of rings of glass prisms, which bent the light of a single lamp into a narrow, powerful beam. Turned on a bed of mercury, it swept the horizon. Keepers wound the clockwork every few hours.",
    "In 1867, Dr. Margaret Hale arrived with two trunks and a letter from the U.S. Lighthouse Board. She stayed for 23 years. Nobody expected her to last a winter, least of all the men who had kept the light before her.",
    "Why do towns build bridges where they do? The answer is rarely engineering alone. Rivers narrow, trade routes bend, and a ford becomes the place where stone goes up.",
    "Bread needs four things: flour, water, salt and time. Most recipes ask for 500 g of flour. Knead it, or don't, and let a long, cold rise do the work instead.",
    "השועלים הגיעו לערים לאט, ואז בבת אחת. הם אוכלים את מה שאנחנו זורקים, ישנים מתחת למחסנים וחוצים כבישים בשלוש בלילה. למה דווקא כאן? אף אחד לא יודע.",
  ];
  const syll = (w) => /\d/.test(w) ? w.replace(/\D/g, "").length * 1.3 + 1 : /[\u0590-\u05ff]/.test(w) ? Math.max(1, Math.round(w.length * 0.55)) : Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) || [1]).length);
  const voices = [{ syl: 190, comma: 160, gap: 420, tail: 650 }, { syl: 170, comma: 120, gap: 280, tail: 380 }, { syl: 210, comma: 220, gap: 600, tail: 900 }, { syl: 140, comma: 50, gap: 150, tail: 300 }];
  const truth = (piece, v) => {
    const st = N.sentenceStarts(piece), line = [];
    let t = 0;
    st.forEach((a, i) => {
      const s = piece.slice(a, st[i + 1] ?? piece.length);
      let ms = 0;
      for (const w of s.split(/\s+/).filter(Boolean)) ms += syll(w) * v.syl + (/[,:]$/.test(w) ? v.comma : 0);
      ms *= 0.9 + rnd() * 0.2;
      line.push({ a: t, b: t + ms });
      t += ms + (i < st.length - 1 ? v.gap : 0);
    });
    return { line, total: t + v.tail };
  };
  const score = (est, learn, init) => {
    let ok = 0, all = 0;
    for (const v of voices) {
      const st = init();
      for (let pass = 0; pass < 2; pass++) for (const piece of paras) {
        const tr = truth(piece, v);
        if (pass) for (let ms = 0; ms < tr.total; ms += 100) {
          let i = tr.line.findIndex((x) => ms < x.b); if (i < 0) i = tr.line.length - 1;
          const e = est(piece, ms, st);
          all++;
          if (e === i || (i > 0 && ms < tr.line[i].a && e === i - 1)) ok++;
        }
        learn(st, piece, tr.total);
      }
    }
    return ok / all;
  };
  const ours = score((p, ms, st) => N.sentenceSaid(p, ms, st).index, (st, p, ms) => N.learn(st, p, ms), () => N.pace(1));
  const letters = score((p, ms, st) => { const at = ms / 1000 * (st.perSec || 14); let i = 0; N.sentenceStarts(p).forEach((x, k) => { if (x <= at) i = k; }); return i; },
    (st, p, ms) => { const x = p.length / (ms / 1000); st.perSec = st.perSec ? st.perSec * 0.6 + x * 0.4 : x; }, () => ({ perSec: 0 }));
  // Measured when written: 84% against 78%.
  assert.ok(ours >= 0.8, "on the sentence " + (ours * 100).toFixed(1) + "% of the time");
  assert.ok(ours >= letters + 0.03, (ours * 100).toFixed(1) + "% vs counting letters " + (letters * 100).toFixed(1) + "%");
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("  ok - " + name); }
    catch (e) { console.error("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
  }
  console.log(`${passed}/${tests.length} passed`);
})();
