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
      if (find && !cuts.some((x) => x.find === find) && cuts.length < MAX) cuts.push({ find, to: c.to === "page" ? "page" : "para", ...(c.loose === true ? { loose: true } : {}) });
    }
    // The words that catch disguised spellings too (2026-12), of those in the list.
    const loose = Array.isArray(o.loose) ? [...new Set(o.loose.map(text))].filter((w) => words.includes(w)) : [];
    const out = { on: o.on !== false, mode: MODES.includes(o.mode) ? o.mode : "", words, cuts };
    if (loose.length) out.loose = loose;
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
  // A clip's or a series' list as kept on the clip; null when it says nothing.
  function listOf(f) {
    const c = clean(f);
    if (!c.words.length && !c.cuts.length && !c.mode && c.global !== false) return null;
    return { global: c.global !== false, mode: c.mode, words: c.words, cuts: c.cuts, ...(c.loose ? { loose: c.loose } : {}) };
  }
  function setOwn(p, f) {
    const l = listOf(f);
    if (l) p.filter = l; else delete p.filter;
    p.filterAt = Date.now();
  }
  // A collection's list (2026-12), a series' too, on every clip of it like
  // its other settings (folderFav, folderNoShare): folderFilter and
  // folderFilterAt. It applies while the clip is in that collection.
  function collectionOf(p) {
    if (!p || !p.folder || !p.folderFilter) return null;
    return clean(p.folderFilter);
  }
  function setCollection(pages, f) {
    const l = listOf(f), at = Date.now();
    for (const p of pages) {
      if (l) p.folderFilter = JSON.parse(JSON.stringify(l)); else delete p.folderFilter;
      p.folderFilterAt = at;
    }
  }

  // What applies to a clip: the global list (unless it is off, or the
  // clip or its collection turned it off), its collection's list and its own.
  function rulesFor(p) {
    const g = global(), s = collectionOf(p), c = own(p);
    const useG = g.on && (!c || c.global !== false) && (!s || s.global !== false);
    const words = [], cuts = [], loose = [];
    const add = (l) => {
      for (const w of l.words) if (!words.includes(w)) words.push(w);
      for (const w of l.loose || []) if (!loose.includes(w)) loose.push(w);
      for (const x of l.cuts) if (!cuts.some((y) => y.find === x.find)) cuts.push(x);
    };
    if (useG) add(g);
    if (s) add(s);
    if (c) add(c);
    return { mode: (c && c.mode) || (s && s.mode) || g.mode || "hide", words, cuts, loose };
  }

  const LETTER = "[\\p{L}\\p{N}\\p{M}_]";
  const edge = (t) => ({ pre: /^[\p{L}\p{N}]/u.test(t) ? "(?<!" + LETTER + ")" : "", post: /[\p{L}\p{N}]$/u.test(t) ? "(?!" + LETTER + ")" : "" });
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const one = (t) => { const e = edge(t); return e.pre + esc(t) + e.post; };
  const make = (src) => { try { return new RegExp(src, "giu"); } catch (e) { return null; } };

  // Disguised spellings (2026-12): a site's watermark written to slip past
  // an exact match, p-A- n-d-A-n-0-v-e-1、(c)om for pandanovel.com. Each
  // group is one letter and what stands in for it (Greek and Cyrillic
  // look-alikes too); its first is the letter.
  const GROUPS = ["o0οо°º", "l1i|!ıłíìîïĺ", "e3€εеéèêë", "a4@αаáàâäãå", "s5$ѕ", "t7+т", "b8вβ", "g9", "cс©¢ç", "pрρ", "xхχ", "yуүý", "kкκ", "hһн", "mм", "uυúùûü", "nñη"];
  const LOOK = new Map();
  for (const g of GROUPS) for (const ch of g) LOOK.set(ch, g[0]);
  const LOOSE_MIN = 4;
  // Its letters and digits as one run, each look-alike as its letter:
  // pandanovel.com, p-A- n-d-A-n-0-v-e-1、(c)om and ＰＡＮＤＡ… all give pandanovelcom.
  function skeleton(t) {
    let out = "";
    for (const ch of String(t).normalize("NFKC").toLowerCase()) {
      if (LOOK.has(ch)) out += LOOK.get(ch);
      else if (/[\p{L}\p{N}]/u.test(ch)) out += ch;
    }
    return out;
  }
  const inClass = (ch) => ch.replace(/[\\\]\[^-]/g, "\\$&");
  const wide = (ch) => (/^[a-z0-9]$/.test(ch) ? String.fromCharCode(ch.toUpperCase().charCodeAt(0) + 0xFEE0) + String.fromCharCode(ch.charCodeAt(0) + 0xFEE0) : "");
  function variants(ch) {
    const g = GROUPS.find((x) => x[0] === ch) || ch;
    let out = "";
    for (const v of g) out += v + v.toUpperCase() + wide(v);
    return "[" + [...new Set(out)].map(inClass).join("") + "]";
  }
  // Up to three of anything that isn't a letter or digit between two letters.
  const SEP = "[^\\p{L}\\p{N}]{0,3}";
  const EDGE = "[\\p{L}\\p{N}\\p{M}]";
  function loosePattern(t) {
    const sk = skeleton(t);
    if (sk.length < LOOSE_MIN) return null;
    return "(?<!" + EDGE + ")" + [...sk].map(variants).join(SEP) + "(?!" + EDGE + ")";
  }
  // Selected words that look written to slip past: single letters split by
  // dashes or dots, or a digit standing in for a letter.
  function looksDisguised(t) {
    if (skeleton(t).length < LOOSE_MIN) return false;
    const singles = String(t).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length === 1).length;
    return singles >= 3 || /\p{L}[0-9@$€|]+\p{L}/u.test(t) || /\p{L}{2}[0-9]+(?![\p{L}\p{N}])/u.test(t);
  }
  const canLoose = (t) => skeleton(t).length >= LOOSE_MIN;

  // The rules as patterns: whole words (Hebrew and other scripts too,
  // with their marks), longest first so a phrase beats its parts.
  function compile(rules) {
    if (!rules || (!rules.words.length && !rules.cuts.length)) return null;
    const isLoose = new Set((rules.loose || []).filter(canLoose));
    const words = [...rules.words].sort((a, b) => b.length - a.length);
    const exact = words.filter((w) => !isLoose.has(w)), fuzzy = words.filter((w) => isLoose.has(w));
    const word = exact.length ? make(exact.map(one).join("|")) : null;
    const loose = fuzzy.length ? make(fuzzy.sort((a, b) => skeleton(b).length - skeleton(a).length).map(loosePattern).join("|")) : null;
    const cuts = rules.cuts.map((c) => ({ re: make((c.loose && loosePattern(c.find)) || one(c.find)), to: c.to, find: c.find })).filter((c) => c.re);
    if (!word && !loose && !cuts.length) return null;
    return { mode: rules.mode === "stars" ? "stars" : "hide", word, loose, cuts, page: cuts.some((c) => c.to === "page") };
  }

  // Where each match starts and ends in a text, and the earliest cut.
  function ranges(str, c) {
    const out = { cut: null, words: [] };
    for (const x of c.cuts) {
      x.re.lastIndex = 0;
      const m = x.re.exec(str);
      if (m && m[0] && (!out.cut || m.index < out.cut.at)) out.cut = { at: m.index, to: x.to, find: x.find };
    }
    const found = [];
    for (const re of [c.word, c.loose]) {
      if (!re) continue;
      re.lastIndex = 0;
      for (const m of str.matchAll(re)) if (m[0] && (!out.cut || m.index < out.cut.at)) found.push([m.index, Math.min(m.index + m[0].length, out.cut ? out.cut.at : Infinity)]);
    }
    // An exact word inside a disguised phrase: one range for both.
    found.sort((a, b) => a[0] - b[0]);
    for (const r of found) {
      const last = out.words[out.words.length - 1];
      if (last && r[0] < last[1]) last[1] = Math.max(last[1], r[1]);
      else out.words.push(r);
    }
    return out;
  }

  const LEAVES = "p, li, h1, h2, h3, h4, h5, h6, figcaption, blockquote, pre, td, th, dt, dd, caption, summary, .co-run";
  // The app's own parts and what it adds stay as they are.
  const OURS = ".co-flt-sign, .co-head, .co-licence, .co-next, .co-credit, .co-placeholder, .co-full, .co-spent, .co-tr, script, style, noscript, [hidden]";

  function textOf(leaf) {
    const nodes = [];
    let str = "";
    const walk = leaf.ownerDocument.createTreeWalker(leaf, 4,
      { acceptNode: (t) => (t.parentElement && t.parentElement.closest(OURS) ? 2 : 1) });
    for (let t = walk.nextNode(); t; t = walk.nextNode()) { nodes.push([t, str.length]); str += t.data; }
    return { nodes, str };
  }
  // From the end, so the offsets of what's before stay true while nodes split.
  // A cut's tail carries its number (`k`); returns the first span made.
  function wrap(doc, nodes, from, to, stars, touched, k) {
    let first = null;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const [n, o] = nodes[i];
      const a = Math.max(from, o) - o, b = Math.min(to, o + n.data.length) - o;
      if (b <= a) continue;
      let mid = n;
      if (a > 0) mid = n.splitText(a);
      if (b - a < mid.data.length) mid.splitText(b - a);
      const span = doc.createElement("span");
      span.className = k == null ? "co-flt" : "co-flt co-flt-tail";
      span.dataset.stars = stars ? mid.data.replace(/\S/g, "*") : "";
      if (k != null) span.dataset.cut = k;
      mid.replaceWith(span);
      span.append(mid);
      touched.add(span.parentNode);
      first = span;
    }
    return first;
  }

  // A cut collapses into a ⋯ sign where it starts (2026-12): a button with
  // no text of its own (the dots are CSS), so no offset moves. Tapping it
  // opens what the cut hides, and closes it again (setOpen).
  function sign(doc, k, find, c) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "co-flt-sign";
    b.dataset.cut = k;
    b.dataset.find = find;
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-label", c && c.label ? c.label(find, false) : find);
    return b;
  }
  function setOpen(doc, k, on, c) {
    if (!doc) return;
    for (const el of doc.querySelectorAll('[data-cut="' + Number(k) + '"]')) {
      el.classList.toggle("co-flt-open", !!on);
      if (el.classList.contains("co-flt-sign")) {
        el.setAttribute("aria-expanded", on ? "true" : "false");
        el.setAttribute("aria-label", c && c.label ? c.label(el.dataset.find, !!on) : el.dataset.find);
      }
    }
  }
  const opened = (doc) => (doc ? [...doc.querySelectorAll(".co-flt-sign.co-flt-open")].map((b) => Number(b.dataset.cut)) : []);

  function clear(doc) {
    const touched = new Set();
    for (const s of [...doc.querySelectorAll(".co-flt")]) {
      const up = s.parentNode;
      s.replaceWith(...s.childNodes);
      touched.add(up);
    }
    for (const b of [...doc.querySelectorAll(".co-flt-sign")]) b.remove();
    for (const p of touched) p.normalize();
    for (const n of doc.querySelectorAll(".co-flt-cut, .co-flt-whole, [data-cut]")) { n.classList.remove("co-flt-cut", "co-flt-whole", "co-flt-open"); delete n.dataset.cut; }
    doc.documentElement.classList.remove("co-stars");
  }

  // The rest of the page after a leaf: every later block, up through its
  // parents, except the app's own lines (the end of the clip).
  function cutRest(leaf, doc, k) {
    for (let a = leaf; a && a !== doc.body; a = a.parentElement) {
      for (let s = a.nextElementSibling; s; s = s.nextElementSibling) {
        if (s.matches(OURS)) continue;
        s.classList.add("co-flt-cut");
        s.dataset.cut = k;
        for (const b of s.querySelectorAll(LEAVES)) { b.classList.add("co-flt-cut"); b.dataset.cut = k; }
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
    let n = 0, done = false, k = 0;
    for (const leaf of top.querySelectorAll(LEAVES)) {
      if (done) break;
      if (leaf.closest(OURS) || leaf.querySelector(LEAVES) || leaf.closest(".co-flt-cut")) continue;
      const { nodes, str } = textOf(leaf);
      if (!str) continue;
      const r = ranges(str, c);
      if (!r.cut && !r.words.length) continue;
      // The cut first: it is the last thing in the text, and wrapping
      // from the end keeps the earlier offsets true.
      // Its sign goes where it starts; a whole block cut keeps its sign
      // inside, the rest of it (pictures too) hidden by reader.css.
      if (r.cut) {
        const first = wrap(doc, nodes, r.cut.at, str.length, false, touched, k);
        if (!str.slice(0, r.cut.at).trim()) { leaf.classList.add("co-flt-whole"); leaf.dataset.cut = k; }
        if (first) first.before(sign(doc, k, r.cut.find, c));
        n++;
        if (r.cut.to === "page") { cutRest(leaf, doc, k); done = true; }
        k++;
      }
      for (const [a, b] of r.words.reverse()) { wrap(doc, nodes, a, b, c.mode === "stars", touched); n++; }
    }
    return n;
  }
  const count = (doc) => (doc ? doc.querySelectorAll(".co-flt:not(.co-flt-tail)").length + doc.querySelectorAll(".co-flt-sign").length : 0);

  C.filter = { KEY, global, setGlobal, own, setOwn, collectionOf, setCollection, rulesFor, compile, ranges, paint, clear, setOpen, opened, clean, count, skeleton, looksDisguised, canLoose };
})();
