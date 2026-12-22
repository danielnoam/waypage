// Waypage: Narrate's pure parts for Mark: Sentence (2026-12). Where a
// text's sentences start, with abbreviations and initials kept inside one
// ("Dr. Lee", "U.S. ships"), and which sentence the voice is on inside the
// piece it's saying. The engines only say which piece (up to 600 letters,
// a few sentences) they're on, so the sentence is reckoned from the time
// the voice has spent on the piece, at a pace learned from the pieces it
// has finished: so long a letter, so long a pause after a sentence and a
// comma, so long between pieces. Mark: Paragraph uses none of this.
(function () {
  const C = window.Waypage;

  // Never end a sentence: titles before a name.
  const TITLES = new Set(["mr", "mrs", "ms", "mx", "dr", "prof", "st", "jr", "sr", "rev", "fr", "gen", "col", "lt", "sgt", "capt", "cmdr", "adm", "gov", "sen", "rep", "hon", "pres", "mt", "ft", "messrs", "mme", "mlle"]);
  // End one only before a capital: "approx. five" goes on, "etc. The" ends.
  const SHORT = new Set(["vs", "etc", "eg", "ie", "cf", "al", "approx", "ca", "no", "nos", "vol", "vols", "fig", "figs", "p", "pp", "ch", "sec", "inc", "ltd", "co", "corp", "dept", "est", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "op", "ed", "eds", "min", "max", "km", "kg", "lb", "lbs", "oz", "ft", "in"]);
  const END = /[.!?。！？…]+["'”’»)\]]*(?=\s|$)/g;

  // Where each sentence of `text` starts (the first at 0).
  function sentenceStarts(text) {
    const s = String(text || "");
    const out = [0];
    END.lastIndex = 0;
    for (let m = END.exec(s); m; m = END.exec(s)) {
      let next = m.index + m[0].length;
      while (next < s.length && /\s/.test(s[next])) next++;
      if (next >= s.length) break;
      if (!ends(s, m.index, m[0], next)) continue;
      out.push(next);
    }
    return out;
  }
  // Whether the stop at `at` (its marks `marks`) ends the sentence that
  // `next` would start after.
  function ends(s, at, marks, next) {
    // "Wait!" she said: a small letter goes on with the sentence.
    const after = s[next];
    if (/\p{Ll}/u.test(after)) return false;
    if (marks[0] !== ".") return true;
    if (/[\d,;:]/.test(after)) return false;
    if (marks.length > 1 && /^\.+$/.test(marks)) return true;
    // The word before the dot: "Dr", "e.g", "U.S".
    let w = at;
    while (w > 0 && /[\p{L}.]/u.test(s[w - 1])) w--;
    const word = s.slice(w, at);
    if (!word) return true;
    const key = word.toLowerCase().replace(/\./g, "");
    if (TITLES.has(key)) return false;
    // An initial or a dotted short form (J. Smith, U.S., e.g.).
    if (/^\p{Lu}$/u.test(word) || /^(\p{L}\.)+\p{L}$/u.test(word)) return false;
    if (SHORT.has(key) && !/\p{Lu}/u.test(after)) return false;
    return true;
  }
  // The start of the sentence holding `offset`.
  function sentenceAt(text, offset) {
    let start = 0;
    for (const x of sentenceStarts(text)) { if (x <= offset) start = x; else break; }
    return start;
  }

  // What a stretch of text costs to say: `units` (a letter is one, a digit
  // more, since "1867" is said as four words, a word a little for its
  // breath) and `commas`, the short pauses inside it.
  function cost(s) {
    const t = String(s || "");
    const letters = (t.match(/\p{L}/gu) || []).length;
    const digits = (t.match(/\p{N}/gu) || []).length;
    const words = (t.match(/\S+/g) || []).length;
    const commas = (t.match(/[,;:—–]|\s-\s|[()]/g) || []).length;
    return { units: letters + digits * TUNE.digit + words * TUNE.word, commas };
  }
  // A piece as its sentences: where each starts and ends in the piece,
  // and its cost.
  function timeline(piece) {
    const s = String(piece || "");
    const starts = sentenceStarts(s);
    return starts.map((from, i) => {
      const to = i + 1 < starts.length ? starts[i + 1] : s.length;
      return { from, to, ...cost(s.slice(from, to)) };
    });
  }

  // The pace (per voice and speed): ms a unit, after a sentence, at a
  // comma, and from a piece's last word to the next piece's first sound.
  // Learned by least squares over the pieces heard through, the older
  // ones counting less. Each is held to its guess by a weight of its own
  // (the pauses and the tail trade off against each other in a piece's
  // length, so on their own they swing); the pace of the letters, which
  // moves the mark most, is held least.
  const GUESS = { unit: 62, gap: 300, comma: 120, tail: 450 };
  const TUNE = { digit: 2.6, word: 1.5, hold: [0.02, 1, 8, 50], keep: 0.93, mid: 0.6 };
  const HOLD = () => [250 * 250 * TUNE.hold[0], 2 * 2 * TUNE.hold[1], 4 * 4 * TUNE.hold[2], 1 * TUNE.hold[3]];
  function pace(rate) {
    const r = Number(rate) || 1;
    const p = { rate: r, n: 0, ...scaled(GUESS, r) };
    p.guess = [p.unit, p.gap, p.comma, p.tail];
    p.A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    p.b = [0, 0, 0, 0];
    return p;
  }
  function scaled(x, r) { return { unit: x.unit / r, gap: x.gap / Math.sqrt(r), comma: x.comma / Math.sqrt(r), tail: x.tail }; }
  const dot = (x, w) => x.reduce((a, v, i) => a + v * w[i], 0);
  // The features of a piece: its units, the pauses after its sentences
  // (not the last), its commas, and the one tail.
  function features(piece) {
    const line = timeline(piece);
    return [line.reduce((a, x) => a + x.units, 0), line.length - 1, line.reduce((a, x) => a + x.commas, 0), 1];
  }
  // A piece heard through, from its first sound to the next one's.
  function learn(p, piece, ms) {
    const x = features(piece);
    if (!(ms > 0) || x[0] < 8) return p;
    // A piece far off the guess (the phone stalled, a pause pressed
    // between) teaches nothing.
    const guess = dot(x, [p.unit, p.gap, p.comma, p.tail]);
    if (ms > guess * 3 || ms < guess / 3) return p;
    for (let i = 0; i < 4; i++) {
      p.b[i] = p.b[i] * TUNE.keep + x[i] * ms;
      for (let j = 0; j < 4; j++) p.A[i][j] = p.A[i][j] * TUNE.keep + x[i] * x[j];
    }
    p.n++;
    const hold = HOLD();
    const A = p.A.map((r, i) => r.map((v, j) => v + (i === j ? hold[i] : 0)));
    const b = p.b.map((v, i) => v + hold[i] * p.guess[i]);
    const w = solve(A, b);
    if (w && w[0] > 5 && w[0] < 400) {
      p.unit = w[0];
      p.gap = Math.max(0, Math.min(1500, w[1]));
      p.comma = Math.max(0, Math.min(800, w[2]));
      p.tail = Math.max(0, Math.min(3000, w[3]));
    }
    return p;
  }
  // The voice's speed changed: the letters go faster, the pauses a little,
  // and what was learned starts again from there.
  function retime(p, rate) {
    const r = Number(rate) || 1;
    if (!p || r === p.rate) return p;
    const f = p.rate / r;
    const q = pace(r);
    Object.assign(q, { unit: p.unit * f, gap: p.gap * Math.sqrt(f), comma: p.comma * Math.sqrt(f), tail: p.tail });
    q.guess = [q.unit, q.gap, q.comma, q.tail];
    return q;
  }
  // What's kept of a pace between readings (per voice, on this device),
  // and a pace made from it at a speed.
  const paceSaved = (p) => ({ rate: p.rate, unit: p.unit, gap: p.gap, comma: p.comma, tail: p.tail });
  function paceFrom(saved, rate) {
    const ok = saved && [saved.rate, saved.unit, saved.gap, saved.comma, saved.tail].every((v) => Number.isFinite(v) && v >= 0) && saved.unit > 5 && saved.rate > 0;
    if (!ok) return pace(rate);
    const q = pace(saved.rate);
    Object.assign(q, { unit: saved.unit, gap: saved.gap, comma: saved.comma, tail: saved.tail });
    q.guess = [q.unit, q.gap, q.comma, q.tail];
    return retime(q, rate);
  }
  // Gaussian elimination, for the 4 x 4 above.
  function solve(A0, b0) {
    const n = b0.length;
    const A = A0.map((r) => r.slice());
    const b = b0.slice();
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-9) return null;
      [A[c], A[piv]] = [A[piv], A[c]];
      [b[c], b[piv]] = [b[piv], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
      x[r] = s / A[r][r];
    }
    return x;
  }

  // The sentence being said `ms` after the piece's first sound:
  // { index, from, to } in the piece. Past the reckoned end it holds the
  // last one; it never goes back while the time goes on.
  function sentenceSaid(piece, ms, p) {
    const line = timeline(piece);
    const q = p || pace(1);
    let t = 0;
    for (let i = 0; i < line.length; i++) {
      const x = line[i];
      const said = x.units * q.unit + x.commas * q.comma;
      // The mark moves on halfway through the pause after it: the pause
      // is the likeliest place for the guess to be off.
      if (ms < t + said + q.gap * TUNE.mid || i === line.length - 1) return { index: i, from: x.from, to: x.to };
      t += said + q.gap;
    }
    return { index: 0, from: 0, to: String(piece || "").length };
  }

  C.narrate = { TUNE, sentenceStarts, sentenceAt, cost, timeline, pace, paceFrom, paceSaved, learn, retime, sentenceSaid, features };
})();
