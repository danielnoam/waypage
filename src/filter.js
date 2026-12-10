// Enhanced filter (2026-12): words hidden, or shown as stars, while a clip
// is read. The saved clip is never changed: the words are wrapped in
// <span class="co-flt"> and hidden by CSS (reader.css), so every offset
// highlights and the reading place count stays as it was, and turning the
// filter off brings them back.
//
// Two lists: the global one (localStorage waypage.filter, synced as
// library.json's `filter`) and each clip's own (p.filter, p.filterAt),
// which add to it. A cut hides everything after an expression, to the end
// of its paragraph or to the end of the page (A/N: and the author's note
// that follows).
//
// window.Waypage.filter: global(), setGlobal(f, quiet), own(p), setOwn(p, f),
// rulesFor(p), compile(rules), paint(doc, compiled, root), clear(doc),
// clean(f), count(doc), KEY.
(function () {
  "use strict";
  const C = window.Waypage;
  const KEY = "waypage.filter";
  const MODES = ["hide", "stars"];
  const MAX = 500;

  const text = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 80) : "");
  // A list as kept: words, cuts and mode, anything else dropped.
  function clean(f) {
    const o = f && typeof f === "object" ? f : {};
    const words = [], cuts = [];
    for (const w of Array.isArray(o.words) ? o.words : []) { const t = text(w); if (t && !words.includes(t) && words.length < MAX) words.push(t); }
    for (const c of Array.isArray(o.cuts) ? o.cuts : []) {
      const find = text(c && c.find);
      if (find && !cuts.some((x) => x.find === find) && cuts.length < MAX) cuts.push({ find, to: c.to === "page" ? "page" : "para" });
    }
    const out = { on: o.on !== false, mode: MODES.includes(o.mode) ? o.mode : "", words, cuts };
    if (typeof o.global === "boolean") out.global = o.global;
    if (typeof o.at === "number" && o.at > 0) out.at = o.at;
    return out;
  }

  let cached = null;
  function global() {
    if (cached) return cached;
    let raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(KEY)); } catch (e) { /* none yet */ }
    cached = clean(raw);
    if (!cached.mode) cached.mode = "hide";
    return cached;
  }
  // `at` is when it last changed, so the newer copy wins in sync;
  // `quiet` keeps the time a sync brought.
  function setGlobal(f, quiet) {
    cached = clean(f);
    if (!cached.mode) cached.mode = "hide";
    if (!quiet) cached.at = Date.now();
    try { window.localStorage.setItem(KEY, JSON.stringify(cached)); } catch (e) { /* full */ }
    return cached;
  }
  // A clip's own list, or null when it has none.
  function own(p) {
    if (!p || !p.filter) return null;
    return clean(p.filter);
  }
  function setOwn(p, f) {
    const c = clean(f);
    if (!c.words.length && !c.cuts.length && !c.mode && c.global !== false) delete p.filter;
    else p.filter = { global: c.global !== false, mode: c.mode, words: c.words, cuts: c.cuts };
    p.filterAt = Date.now();
  }

  // What applies to a clip: the global list (unless the clip turned it
  // off for itself, or it is off) plus the clip's own.
  function rulesFor(p) {
    const g = global(), c = own(p);
    const useG = g.on && (!c || c.global !== false);
    const words = [], cuts = [];
    const add = (l) => { for (const w of l.words) if (!words.includes(w)) words.push(w); for (const x of l.cuts) if (!cuts.some((y) => y.find === x.find)) cuts.push(x); };
    if (useG) add(g);
    if (c) add(c);
    return { mode: (c && c.mode) || g.mode || "hide", words, cuts };
  }

  const LETTER = "[\\p{L}\\p{N}\\p{M}_]";
  const edge = (t) => ({ pre: /^[\p{L}\p{N}]/u.test(t) ? "(?<!" + LETTER + ")" : "", post: /[\p{L}\p{N}]$/u.test(t) ? "(?!" + LETTER + ")" : "" });
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const one = (t) => { const e = edge(t); return e.pre + esc(t) + e.post; };
  const make = (src) => { try { return new RegExp(src, "giu"); } catch (e) { return null; } };

  // The rules as patterns: whole words (Hebrew and other scripts too,
  // with their marks), longest first so a phrase beats its parts.
  function compile(rules) {
    if (!rules || (!rules.words.length && !rules.cuts.length)) return null;
    const words = [...rules.words].sort((a, b) => b.length - a.length);
    const word = words.length ? make(words.map(one).join("|")) : null;
    const cuts = rules.cuts.map((c) => ({ re: make(one(c.find)), to: c.to })).filter((c) => c.re);
    if (!word && !cuts.length) return null;
    return { mode: rules.mode === "stars" ? "stars" : "hide", word, cuts, page: cuts.some((c) => c.to === "page") };
  }

  // Where each match starts and ends in a text, and the earliest cut.
  function ranges(str, c) {
    const out = { cut: null, words: [] };
    for (const x of c.cuts) {
      x.re.lastIndex = 0;
      const m = x.re.exec(str);
      if (m && m[0] && (!out.cut || m.index < out.cut.at)) out.cut = { at: m.index, to: x.to };
    }
    if (c.word) {
      c.word.lastIndex = 0;
      for (const m of str.matchAll(c.word)) if (m[0] && (!out.cut || m.index < out.cut.at)) out.words.push([m.index, m.index + m[0].length]);
    }
    return out;
  }

  const LEAVES = "p, li, h1, h2, h3, h4, h5, h6, figcaption, blockquote, pre, td, th, dt, dd, caption, summary, .co-run";
  // The app's own parts and what it adds stay as they are.
  const OURS = ".co-head, .co-licence, .co-next, .co-credit, .co-placeholder, .co-full, .co-spent, .co-tr, script, style, noscript, [hidden]";

  function textOf(leaf) {
    const nodes = [];
    let str = "";
    const walk = leaf.ownerDocument.createTreeWalker(leaf, 4,
      { acceptNode: (t) => (t.parentElement && t.parentElement.closest(OURS) ? 2 : 1) });
    for (let t = walk.nextNode(); t; t = walk.nextNode()) { nodes.push([t, str.length]); str += t.data; }
    return { nodes, str };
  }
  // From the end, so the offsets of what's before stay true while nodes split.
  function wrap(doc, nodes, from, to, stars, touched) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const [n, o] = nodes[i];
      const a = Math.max(from, o) - o, b = Math.min(to, o + n.data.length) - o;
      if (b <= a) continue;
      let mid = n;
      if (a > 0) mid = n.splitText(a);
      if (b - a < mid.data.length) mid.splitText(b - a);
      const span = doc.createElement("span");
      span.className = "co-flt";
      span.dataset.stars = stars ? mid.data.replace(/\S/g, "*") : "";
      mid.replaceWith(span);
      span.append(mid);
      touched.add(span.parentNode);
    }
  }

  function clear(doc) {
    const touched = new Set();
    for (const s of [...doc.querySelectorAll(".co-flt")]) {
      const up = s.parentNode;
      s.replaceWith(...s.childNodes);
      touched.add(up);
    }
    for (const p of touched) p.normalize();
    for (const n of doc.querySelectorAll(".co-flt-cut")) n.classList.remove("co-flt-cut");
    doc.documentElement.classList.remove("co-stars");
  }

  // The rest of the page after a leaf: every later block, up through its
  // parents, except the app's own lines (the end of the clip).
  function cutRest(leaf, doc) {
    for (let a = leaf; a && a !== doc.body; a = a.parentElement) {
      for (let s = a.nextElementSibling; s; s = s.nextElementSibling) {
        if (s.matches(OURS)) continue;
        s.classList.add("co-flt-cut");
        for (const b of s.querySelectorAll(LEAVES)) b.classList.add("co-flt-cut");
      }
    }
  }

  // Paints the compiled rules into a document, or only under `root` (a
  // chapter just filled in). Returns how many words were hidden.
  function paint(doc, c, root) {
    if (!doc || !c) return 0;
    const top = root || doc.body;
    doc.documentElement.classList.toggle("co-stars", c.mode === "stars");
    const touched = new Set();
    let n = 0, done = false;
    for (const leaf of top.querySelectorAll(LEAVES)) {
      if (done) break;
      if (leaf.closest(OURS) || leaf.querySelector(LEAVES) || leaf.closest(".co-flt-cut")) continue;
      const { nodes, str } = textOf(leaf);
      if (!str) continue;
      const r = ranges(str, c);
      if (!r.cut && !r.words.length) continue;
      // The cut first: it is the last thing in the text, and wrapping
      // from the end keeps the earlier offsets true.
      if (r.cut) {
        if (!str.slice(0, r.cut.at).trim()) leaf.classList.add("co-flt-cut");
        else wrap(doc, nodes, r.cut.at, str.length, false, touched);
        n++;
        if (r.cut.to === "page") { cutRest(leaf, doc); done = true; }
      }
      for (const [a, b] of r.words.reverse()) { wrap(doc, nodes, a, b, c.mode === "stars", touched); n++; }
    }
    return n;
  }
  const count = (doc) => (doc ? doc.querySelectorAll(".co-flt").length + doc.querySelectorAll(".co-flt-cut").length : 0);

  C.filter = { KEY, global, setGlobal, own, setOwn, rulesFor, compile, ranges, paint, clear, clean, count };
})();
