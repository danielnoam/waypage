// Waypage: shows a saved page. The page's HTML is untrusted (CLAUDE.md),
// so it goes into an iframe sandboxed without allow-scripts, under its own
// CSP, never into the app's document: a script there could reach the
// Capacitor plugins. allow-same-origin stays, which without allow-scripts
// only lets this file reach in to theme it and handle taps; nothing inside
// can run.
(function () {
  const C = window.Waypage;

  const CSP = "default-src 'none'; img-src 'self' https: data: blob:; style-src 'self'; font-src 'self'; base-uri 'self'; form-action 'none'";
  const TOKENS = ["bg", "surface", "ink", "muted", "accent", "line", "preview", "mark", "mark-green", "mark-blue", "mark-pink", "mark-purple", "page-mark", "page-mark-green", "page-mark-blue", "page-mark-pink", "page-mark-purple", "page-select", "page-select-dark", "video", "on-video", "scrim",
    "serif", "sans", "measure", "s-1", "s-2", "s-3", "s-4", "s-5", "s-6", "s-7", "r-sm", "r-md", "r-full",
    "fs-title", "lh-title", "fs-heading", "lh-heading", "fs-body", "lh-body", "fs-label", "lh-label", "fs-meta", "lh-meta",
    "reader-fs", "reader-lh", "reader-font", "reader-pad", "reader-measure",
    "reader-ls", "reader-ws", "reader-ps", "reader-wt"];
  const NEAR = 2;

  let frame = null, doc = null, scrollTimer = null, scrollFrame = 0, topSpace = null, bottomSpace = null;
  // Pages (0.29.0): the text in columns a screen wide, turned instead of
  // scrolled. `paged` is the reader's choice. A comic in Pages (Unreleased,
  // from Kavita) is a row of its pages, one a screen (picsLayout).
  let paged = false, comic = false;
  const isPaged = () => paged && !!doc;
  const picsPaged = () => isPaged() && comic;
  // A comic's way of turning ("rtl" for manga) and what a two-page spread
  // does on one screen: "split" in halves, or "whole".
  let picsDir = "ltr", wideMode = "split";
  // The "Next" link this file adds at the end of a page in a folder; only
  // that element (not a look-alike in the page) moves on.
  let nextLink = null, onNext = null, prevLink = null, onPrev = null, onImage = null, onTap = null, onMark = null, onTwice = null;
  let onLink = null, onNote = null, onJump = null;
  // The page's h2 and h3 headings, found once it's shown.
  let heads = [];
  // A page saved with full images already has them: nothing to swap in.
  let savedFull = false;
  // Each missing image's placeholder, which sits before the image's link
  // when it has one, so the link's underline doesn't run through it.
  let placeholders = new WeakMap();

  const appUrl = (rel) => new URL(rel + "?v=" + C.version, location.href).href;

  // Pictures on tap (1.30.1): nothing in the clip loads from the web by
  // itself, so a site doesn't learn when its page is read. A picture's
  // link goes to data-full and it waits behind its placeholder; the
  // viewer loads a preview's full size when it's tapped, as always.
  let onTapOnly = false;
  const holdPictures = (html) => html.replace(/<img\b([^>]*?)\ssrc="(https:[^"]*)"/gi, '<img$1 data-full="$2" class="co-missing"');
  const boxes = new WeakMap();

  // `lazyPictures` has a long clip's pictures fetched as they're reached
  // (1.29.0): a book's hundred pictures were all read from its file and
  // decoded as the page parsed. Not in Pages, whose columns would move as
  // each arrived.
  function srcdoc(html, base, lazyPictures) {
    const head = '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">' +
      (base ? '<base href="' + base + '">' : "") +
      '<link rel="stylesheet" href="' + appUrl("src/fonts.css") + '">' +
      '<link rel="stylesheet" href="' + appUrl("src/reader.css") + '">';
    if (onTapOnly) html = holdPictures(html);
    if (lazyPictures) html = html.replace(/<img(?=[\s>])(?![^>]*\sloading=)/gi, '<img loading="lazy"');
    // While a long clip parses, Chrome lays out what it has so far again
    // and again: a 47 MB book took 54 s at 6x to parse, 7 s with its parts
    // skipped from the start. chunkUp takes over once it's in.
    if (lazyPictures) html = html.replace(/<html\b([^>]*)>/i, (m, attrs) => /\sclass="/i.test(attrs) ? m.replace(/\sclass="/i, ' class="co-parsing ') : '<html class="co-parsing"' + attrs + ">");
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + head) : head + html;
  }

  // Dark PDF pages (1.49.0): a colour map that sends a page's white to the
  // theme's background and its black to the theme's ink, so a printed page
  // reads like the text around it. A filter on the shown picture, so
  // switching it or the theme redraws nothing. Pass an empty bg to remove it.
  function pdfDarkFilter(into, id, bg, ink) {
    const old = into.getElementById(id + "-svg");
    const rgb = (c) => {
      const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c).trim());
      if (!m) return null;
      const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    };
    const b = rgb(bg), k = rgb(ink);
    if (!b || !k) { if (old) old.remove(); return; }
    const svgNs = "http://www.w3.org/2000/svg";
    const funcs = ["R", "G", "B"].map((ch, i) =>
      '<feFunc' + ch + ' type="linear" slope="' + (b[i] - k[i]).toFixed(4) + '" intercept="' + k[i].toFixed(4) + '"/>').join("");
    const html = '<filter id="' + id + '" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">' +
      '<feColorMatrix type="hueRotate" values="180"/><feComponentTransfer>' + funcs + '</feComponentTransfer></filter>';
    const svg = old || into.createElementNS(svgNs, "svg");
    svg.setAttribute("id", id + "-svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute";
    svg.innerHTML = html;
    if (!old) (into.body || into.documentElement).append(svg);
  }

  function applyTheme() {
    if (!doc) return;
    const at = isPaged() ? position() : 0;
    const css = getComputedStyle(document.documentElement);
    for (const t of TOKENS) doc.documentElement.style.setProperty("--" + t, css.getPropertyValue("--" + t).trim());
    doc.documentElement.style.colorScheme = css.colorScheme;
    doc.documentElement.toggleAttribute("data-co-dim", document.documentElement.hasAttribute("data-dim-pictures"));
    const dark = document.documentElement.hasAttribute("data-pdf-dark");
    doc.documentElement.toggleAttribute("data-co-pdf-dark", dark);
    pdfDarkFilter(doc, "co-pdf-dark", dark ? css.getPropertyValue("--bg") : "", css.getPropertyValue("--ink"));
    if (window.Waypage.fontsInto) window.Waypage.fontsInto(doc);
    const align = document.documentElement.dataset.readAlign;
    if (align && align !== "auto") doc.documentElement.setAttribute("data-co-align", align);
    else doc.documentElement.removeAttribute("data-co-align");
    doc.documentElement.toggleAttribute("data-co-hyph", document.documentElement.hasAttribute("data-read-hyphens"));
    // A new text size or margin moves the columns: back to the same place.
    if (isPaged()) requestAnimationFrame(() => { if (isPaged()) relayout(at); });
    else if (chunks.length) requestAnimationFrame(guessHeights);
  }

  function placeholder(img) {
    const box = doc.createElement("span");
    box.className = "co-placeholder";
    const alt = (img.getAttribute("alt") || "").trim();
    if (alt) {
      const a = doc.createElement("span");
      a.textContent = alt;
      box.append(a);
    }
    const note = doc.createElement("span");
    note.className = "co-placeholder-note";
    box.append(note);
    boxes.set(box, img);
    return box;
  }

  // The full image replaces the preview once it's near the screen and has
  // loaded, so a slow connection never blanks what's already there.
  function swapNearImages() {
    if (!doc || !navigator.onLine || onTapOnly) return;
    const h = frame.contentWindow.innerHeight;
    for (const img of doc.querySelectorAll("img[data-full]:not([data-swapped])")) {
      const full = img.getAttribute("data-full");
      if (img.getAttribute("src") === full || (savedFull && !img.classList.contains("co-missing"))) { img.setAttribute("data-swapped", ""); continue; }
      const r = (placeholders.get(img) || img).getBoundingClientRect();
      const w = frame.contentWindow.innerWidth;
      if (isPaged() ? r.right < -w * NEAR || r.left > w * (1 + NEAR) : r.bottom < -h * NEAR || r.top > h * (1 + NEAR)) continue;
      img.setAttribute("data-swapped", "");
      const probe = new Image();
      probe.onload = () => {
        img.src = full;
        img.hidden = false;
        const box = placeholders.get(img);
        if (box) { box.remove(); placeholders.delete(img); }
      };
      probe.onerror = () => img.removeAttribute("data-swapped");
      probe.src = full;
    }
  }

  function applyConnection() {
    if (!doc) return;
    const online = navigator.onLine;
    doc.documentElement.classList.toggle("offline", !online);
    for (const note of doc.querySelectorAll(".co-video-note")) {
      note.textContent = online ? (note.getAttribute("data-site") ? t("Tap to play on {site}", { site: note.getAttribute("data-site") }) : t("Tap to play on the site")) : t("Plays when you're back online");
    }
    for (const img of doc.querySelectorAll("img.co-missing:not([data-swapped])")) {
      if (!placeholders.has(img)) {
        const box = placeholder(img);
        (img.closest("a") || img).before(box);
        placeholders.set(img, box);
      }
      const note = placeholders.get(img).querySelector(".co-placeholder-note");
      if (note) note.textContent = online && onTapOnly ? t("Tap to load the image") : t("Image loads when you're online");
      img.hidden = true;
    }
    for (const cap of doc.querySelectorAll("figure:not(.co-video) > figcaption")) {
      const img = cap.parentElement.querySelector("img[data-full]");
      let label = cap.querySelector(".co-full");
      if (!online && !savedFull && img && !img.hasAttribute("data-swapped") && !img.classList.contains("co-missing")) {
        if (!label) {
          label = doc.createElement("span");
          label.className = "co-full";
          label.textContent = t("Full size online");
          cap.prepend(label);
        }
      } else if (label) label.remove();
    }
    swapNearImages();
  }

  // What a tapped image hands the viewer: where it is on screen, what to
  // show now, the full image to swap in when online, and its words.
  function imageInfo(img) {
    const r = img.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const fig = img.closest("figure");
    const cap = fig && fig.querySelector("figcaption");
    let caption = "";
    if (cap) {
      const c = cap.cloneNode(true);
      c.querySelectorAll(".co-full").forEach((n) => n.remove());
      c.querySelectorAll(".co-credit").forEach((n) => n.before(" · "));
      caption = c.textContent.replace(/\s+/g, " ").replace(/^ · /, "").trim();
    } else if (img.hasAttribute("data-credit")) caption = img.getAttribute("data-credit");
    return {
      src: img.currentSrc || img.src,
      full: /^https:/.test(img.getAttribute("data-full") || "") && !(savedFull && !img.classList.contains("co-missing")) ? img.getAttribute("data-full") : "",
      alt: (img.getAttribute("alt") || "").trim(),
      caption,
      rect: { left: f.left + r.left, top: f.top + r.top, width: r.width, height: r.height },
    };
  }

  // The page's pictures in order, for the viewer's previous and next
  // (1.5.0); icons and the like are left out.
  const images = () => (doc ? [...doc.body.querySelectorAll("img")].filter((img) => !img.closest(".co-next") && (img.closest("figure") || img.width >= 120)) : []);

  // In an image chapter a tap shows or hides the bar, as text does, and a
  // double tap zooms in on that spot, or back out (1.2.2).
  let tapTimer = 0;
  // While Narrate plays (Unreleased), a double tap on the text reads on from
  // the start of the sentence tapped: a tap waits 280 ms for a second one
  // before it shows or hides the bar, or opens a highlight. `twiceAt` is
  // where the first tap was and what it does if no second comes.
  let twiceAt = null;
  const twiceOn = () => !!(onTwice && onTwice.on());
  // Only while its own timer runs: a pinch or a swipe clears tapTimer.
  const waiting = () => !!(tapTimer && twiceAt && twiceAt.timer === tapTimer);
  const secondTap = (e) => !!(waiting() && Math.hypot(e.clientX - twiceAt.x, e.clientY - twiceAt.y) < 30);
  function twice(e, then) {
    if (secondTap(e)) {
      clearTimeout(tapTimer);
      tapTimer = 0;
      twiceAt = null;
      const s = pointSpot(e.clientX, e.clientY);
      clearSelection();
      if (s) onTwice.go(s);
      return;
    }
    // A tap somewhere else: the one before does what it does now.
    if (waiting()) { clearTimeout(tapTimer); tapTimer = 0; twiceAt.then(); }
    tapTimer = setTimeout(() => { tapTimer = 0; twiceAt = null; then(); }, 280);
    twiceAt = { x: e.clientX, y: e.clientY, then, timer: tapTimer };
  }
  function loadHeld(img) {
    const full = img.getAttribute("data-full");
    if (!full || img.hasAttribute("data-swapped")) return;
    img.setAttribute("data-swapped", "");
    img.onload = () => {
      img.hidden = false;
      const box = placeholders.get(img);
      if (box) { box.remove(); placeholders.delete(img); }
    };
    img.onerror = () => img.removeAttribute("data-swapped");
    img.src = full;
  }
  function onClick(e) {
    // A filter cut's ⋯ sign (2026-12) opens what it hides, and closes it.
    const cutSign = e.target.closest && e.target.closest(".co-flt-sign");
    if (cutSign && C.filter) {
      e.preventDefault();
      e.stopPropagation();
      C.filter.setOpen(doc, cutSign.dataset.cut, !cutSign.classList.contains("co-flt-open"), filt);
      spans = [];
      return;
    }
    // The click that follows a pen stroke is not a tap (1.56.0).
    if (inkHook && inkHook.click(e)) { e.preventDefault(); e.stopPropagation(); return; }
    const held = onTapOnly && navigator.onLine && e.target.closest && e.target.closest(".co-placeholder");
    if (held && boxes.has(held)) { e.preventDefault(); loadHeld(boxes.get(held)); return; }
    // A tap on a printed page's words (1.56.0) is a tap on the page, or
    // on the highlight under it; while words are selected it's neither.
    const onWords = layerAt(e.target) || (e.target.closest && e.target.closest(".co-ink"));
    if (onWords) {
      const sel = doc.getSelection();
      if (sel && !sel.isCollapsed) return;
      const id = printedMarkAt(e.clientX, e.clientY);
      if (id && onMark) { e.preventDefault(); onMark(id); return; }
    }
    const img = e.target.closest && (e.target.closest("img") || (onWords && pageImg(onWords.dataset.page)));
    if (img && img.closest(".co-comic") && picsPaged()) {
      // Pages: a side third turns, the middle shows the bar, a double tap
      // opens the page in the viewer to zoom.
      const w = frame.contentWindow.innerWidth, x = e.clientX;
      e.preventDefault();
      if (tapTimer) {
        clearTimeout(tapTimer);
        tapTimer = 0;
        if (onImage) onImage(imageInfo(picsAt(x) || img));
        return;
      }
      if (pz.s === 1 && x < w * 0.3) { turn(rtl() ? 1 : -1); return; }
      if (pz.s === 1 && x > w * 0.7) { turn(rtl() ? -1 : 1); return; }
      tapTimer = setTimeout(() => { tapTimer = 0; if (onTap) onTap(); }, 280);
      return;
    }
    if (img && img.closest(".co-comic")) {
      if (tapTimer) {
        clearTimeout(tapTimer);
        tapTimer = 0;
        if (zoom > 1) setZoom(1, e.clientX, e.clientY); else setZoom(2.5, e.clientX, e.clientY);
      } else tapTimer = setTimeout(() => { tapTimer = 0; if (onTap) onTap(); }, 280);
      e.preventDefault();
      return;
    }
    if (img && !img.hidden && !img.closest(".co-video") && img.naturalWidth) {
      e.preventDefault();
      onImage(imageInfo(img));
      return;
    }
    const a = e.target.closest && e.target.closest("a[href]");
    const mk = !a && e.target.closest && e.target.closest("mark.co-mark");
    // The second tap of a double tap while Narrate plays, even if the
    // phone selected a word on it.
    if (!a && secondTap(e) && twiceOn() && !(e.target.closest && e.target.closest("button, summary, input, label"))) { twice(e, null); return; }
    if (mk && onMark && doc.getSelection().isCollapsed) {
      const id = mk.dataset.mark;
      if (twiceOn()) twice(e, () => { if (onMark) onMark(id); }); else onMark(id);
      return;
    }
    if (!a) {
      const sel = doc.getSelection();
      if ((sel && !sel.isCollapsed) || (e.target.closest && e.target.closest("button, summary, input, label"))) return;
      // In pages, a tap at either side turns, in the middle it's the bar.
      const w = frame.contentWindow.innerWidth;
      if (isPaged() && e.clientX < w * 0.3) { turn(rtl() ? 1 : -1); return; }
      if (isPaged() && e.clientX > w * 0.7) { turn(rtl() ? -1 : 1); return; }
      if (twiceOn()) twice(e, () => { if (onTap) onTap(); });
      else if (onTap) onTap();
      return;
    }
    e.preventDefault();
    if (a === nextLink) { onNext(); return; }
    if (a === prevLink) { onPrev(); return; }
    const href = a.getAttribute("href");
    if (href.startsWith("#")) {
      let id = href.slice(1);
      try { id = decodeURIComponent(id); } catch (err) { /* as is */ }
      const target = doc.getElementById(id);
      // In a chapter of a big book that isn't in yet.
      if (!target && rest) { const d = doc; wholeP.then(() => { const t = doc === d && doc.getElementById(id); if (t) goTo(t); }); return; }
      if (!target) return;
      const note = onNote && noteOf(a, target);
      if (note) { onNote(note); return; }
      if (onJump) onJump(spot());
      goTo(target);
      return;
    }
    // Another page (1.14.0): the app asks whether to open or save it.
    if (/^https?:/.test(a.href) && onLink) { onLink(a.href, a.textContent.replace(/\s+/g, " ").trim()); return; }
    if (/^(https?|mailto):/.test(a.href)) C.platform.openOutside(a.href);
  }

  function goTo(target) {
    if (isPaged()) goPage(pageOf(target));
    else target.scrollIntoView({ block: "start", behavior: C.motion.reduced() ? "auto" : "smooth" });
  }

  // A note mark (1.14.0): [3] in a Wikipedia article, a site's footnote
  // number. Its note, as text and links, for a sheet over the page, so
  // the reader stays where they were. The links back to the mark go.
  const NOTE_REF = "sup, .reference, [role=doc-noteref], .footnote-ref, a.fn, a[rel=footnote]";
  const BACKLINKS = ".mw-cite-backlink, [role=doc-backlink], a[href^='#cite_ref'], a.footnote-backref, a.reversefootnote, a[rev=footnote], a.fn-back";
  function noteOf(a, target) {
    if (!a.closest(NOTE_REF) && !target.closest(NOTES)) return null;
    let box = target;
    if (!box.textContent.trim() || box.tagName === "A") box = target.closest("li, p, aside, dd, div") || target;
    const copy = box.cloneNode(true);
    copy.querySelectorAll(BACKLINKS + ", a[href^='#']").forEach((n) => n.remove());
    const text = copy.textContent.replace(/\s+/g, " ").replace(/^[\s↑^↩︎]+/, "").trim();
    if (!text) return null;
    const links = [...copy.querySelectorAll("a[href]")].map((l) => ({ href: l.href, text: l.textContent.replace(/\s+/g, " ").trim() }))
      .filter((l) => /^https?:/.test(l.href)).slice(0, 3);
    return { label: a.textContent.replace(/\s+/g, " ").trim(), text: text.slice(0, 4000), links, go: () => { if (onJump) onJump(spot()); goTo(box); } };
  }

  // Find in this clip (1.14.0): every match marked in the frame, the one
  // being looked at lit, the reader moved to it. Matches are found in the
  // text as read, across highlights and links.
  let finds = [], findAt = -1;
  function clearFind() {
    finds = [];
    findAt = -1;
    pageFinds = []; findWait = false;
    if (!doc) return;
    for (const b of doc.querySelectorAll(".co-fp")) b.remove();
    const parents = new Set();
    for (const m of doc.querySelectorAll("mark.co-find")) { parents.add(m.parentNode); m.replaceWith(...m.childNodes); }
    for (const p of parents) p.normalize();
  }
  const findWords = (query) => String(query || "").replace(/\s+/g, " ").trim().toLowerCase();
  // Where `q` is in a text, [[start, end]]: lower case, any run of white
  // space read as one space; map[i] is where the i-th letter of that sits.
  function matches(text, q, most) {
    let flat = "";
    const map = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\s/.test(ch)) { if (flat.endsWith(" ")) continue; flat += " "; }
      else { const lo = ch.toLowerCase(); flat += lo.length === 1 ? lo : ch; }
      map.push(i);
    }
    const out = [];
    for (let i = flat.indexOf(q); i >= 0 && out.length < most; i = flat.indexOf(q, i + q.length)) out.push([map[i], map[i + q.length - 1] + 1]);
    return out;
  }
  // Find on printed pages (2026-12): only the pages near the screen have
  // their words laid out, so the matches are found in every page's words
  // (`pages`, files.js allPlain) and each is painted, as a box over it,
  // when its page is drawn.
  let pageFinds = [], findWait = false;
  function findInPages(query, pages) {
    clearFind();
    const q = findWords(query);
    if (!doc || !q) return 0;
    for (const [page, text] of pages) for (const [start, end] of matches(text, q, 500 - pageFinds.length)) pageFinds.push({ page, start, endPage: page, end });
    paintFinds(null);
    return pageFinds.length;
  }
  function paintFinds(n) {
    if (!doc || !pageFinds.length) return;
    for (const b of doc.querySelectorAll(n == null ? ".co-fp" : '.co-tl[data-page="' + n + '"] .co-fp')) b.remove();
    for (const [i, f] of pageFinds.entries()) {
      const l = (n == null || f.page === n) && layers.get(f.page);
      if (!l) continue;
      for (const [, x, y, w, h] of rectsOf([l], f)) {
        const b = doc.createElement("mark");
        b.className = "co-fp" + (i === findAt ? " co-here" : "");
        b.dataset.find = String(i);
        b.style.cssText = "left:" + x * 100 + "%;top:" + y * 100 + "%;width:" + w * 100 + "%;height:" + h * 100 + "%";
        l.prepend(b);
      }
    }
    if (findWait) showPageFind();
  }
  // The match itself in view, once its page's words are there.
  function showPageFind() {
    const b = doc.querySelector(".co-fp.co-here");
    if (!b) return;
    findWait = false;
    if (!isPaged()) b.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
  }
  function pageFindGo(i) {
    findAt = ((i % pageFinds.length) + pageFinds.length) % pageFinds.length;
    for (const b of doc.querySelectorAll(".co-fp")) b.classList.toggle("co-here", Number(b.dataset.find) === findAt);
    findWait = true;
    const img = pageImg(pageFinds[findAt].page);
    if (isPaged()) { if (img) goPage(pageOf(img), true); }
    else if (img && !doc.querySelector(".co-fp.co-here")) img.scrollIntoView({ block: "start", behavior: "auto" });
    showPageFind();
    return findAt;
  }
  function find(query) {
    clearFind();
    const q = findWords(query);
    if (!doc || !q) return 0;
    const nodes = [];
    let text = "";
    const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT,
      { acceptNode: (t) => (t.parentElement.closest("script, style, noscript, [hidden], .co-next, .co-placeholder, .co-full, .co-spent, .co-flt:not(.co-flt-open), .co-flt-cut:not(.co-flt-open)") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let t = walk.nextNode(); t; t = walk.nextNode()) { nodes.push([t, text.length]); text += t.data; }
    const ranges = matches(text, q, 500);
    if (!ranges.length) return 0;
    const cuts = new Map();
    ranges.forEach(([s, e], k) => {
      for (const [t, at] of nodes) {
        const a = Math.max(s, at), b = Math.min(e, at + t.length);
        if (b > a) { if (!cuts.has(t)) cuts.set(t, []); cuts.get(t).push([a - at, b - at, k]); }
        if (at >= e) break;
      }
    });
    finds = ranges.map(() => []);
    for (const [t, list] of cuts) {
      for (const [a, b, k] of list.sort((x, y) => y[0] - x[0])) {
        let piece = t;
        if (b < piece.length) piece.splitText(b);
        if (a > 0) piece = piece.splitText(a);
        const m = doc.createElement("mark");
        m.className = "co-find";
        piece.before(m);
        m.append(piece);
        finds[k].push(m);
      }
    }
    for (const f of finds) f.sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return finds.length;
  }
  function findGo(i) {
    if (pageFinds.length && doc) return pageFindGo(i);
    if (!finds.length || !doc) return -1;
    const n = ((i % finds.length) + finds.length) % finds.length;
    if (findAt >= 0 && finds[findAt]) finds[findAt].forEach((m) => m.classList.remove("co-here"));
    findAt = n;
    finds[n].forEach((m) => m.classList.add("co-here"));
    const first = finds[n][0];
    if (isPaged()) goPage(pageOf(first));
    else first.scrollIntoView({ block: "center", behavior: C.motion.reduced() ? "auto" : "smooth" });
    return n;
  }

  // Where the reader is, as text (1.3.0): the block (paragraph, heading,
  // list item, panel) on the reading line and how far into it, "12/37c"
  // for block 12, 37% in. A fraction of the scroll height (position) is
  // not the same place at another width or type size; this is.
  // The reading line runs across the middle of the text on screen
  // (1.30.2, the "c"), where the eye is; before, it was the top edge
  // under the bar, and those spots ("12/37") still go back there.
  let anchors = [];
  const anchorsUnder = (root) => [...root.querySelectorAll(BLOCKS + ", .co-comic img")].filter((el) => !el.closest(SKIP) && (!el.firstElementChild || !el.querySelector(BLOCKS)));
  function findAnchors() {
    if (rest) { fillAnchors(); return; }
    anchors = doc ? anchorsUnder(doc.body) : [];
  }
  // A spot's block as words (1.38.0), read from a clip's saved HTML, and
  // the same block found again in a new copy of it: Update from the site
  // keeps the place wherever that paragraph still is.
  const anchorsIn = (d) => [...d.body.querySelectorAll(BLOCKS + ", .co-comic img")].filter((el) => !el.closest(SKIP) && !el.querySelector(BLOCKS));
  const blockWords = (el) => el.textContent.replace(/\s+/g, " ").trim().slice(0, 160);
  function spotWords(html, s) {
    const m = /^(\d+)\//.exec(s || "");
    if (!m || !html) return "";
    const el = anchorsIn(new DOMParser().parseFromString(html, "text/html"))[Number(m[1])];
    return el ? blockWords(el) : "";
  }
  function respot(s, words) {
    const m = /^(\d+)(\/.*)$/.exec(s || "");
    if (!m || !words) return s;
    const i = Number(m[1]);
    if (anchors[i] && blockWords(anchors[i]) === words) return s;
    let best = -1;
    anchors.forEach((el, j) => { if (blockWords(el) === words && (best < 0 || Math.abs(j - i) < Math.abs(best - i))) best = j; });
    return best < 0 ? "" : best + m[2];
  }
  let restoredAt = 0, tell = null, touched = false;
  // Settles once the page is back where it was left (1.26.1): reading
  // aloud from there waits for it, or it starts from the top.
  let placed = Promise.resolve();
  const topEdge = () => (topSpace ? topSpace() : 0) + 8;
  function midLine() {
    const top = topSpace ? topSpace() : 0, bottom = bottomSpace ? bottomSpace() : 0;
    return top + Math.max(0, frame.contentWindow.innerHeight - top - bottom) / 2;
  }
  function spot() {
    if (rest) fillAnchors();
    if (!doc || !anchors.length || (rest && rest.base == null)) return "";
    const base = rest ? rest.base : 0;
    if (isPaged()) {
      const p = page();
      const i = anchors.findIndex((el) => pageOf(el) === p);
      return i < 0 ? "" : base + i + "/0";
    }
    const edge = midLine();
    // Measuring every block up to the one on screen would lay out every
    // chunk before it (chunkUp): the anchors are in reading order, so the
    // first past the line is found by halving.
    let lo = 0, hi = anchors.length - 1;
    if (chunks.length) {
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (above(anchors[mid], edge, "bottom")) lo = mid + 1; else hi = mid;
      }
    }
    for (let i = lo; i < anchors.length; i++) {
      const rct = anchors[i].getBoundingClientRect();
      if (rct.bottom <= edge || !rct.height) continue;
      return base + i + "/" + Math.max(0, Math.min(99, Math.round((edge - rct.top) / rct.height * 100))) + "c";
    }
    return "";
  }
  // Scrolls (or turns) to a spot; false when it names nothing here.
  function toSpot(s, smooth) {
    const m = /^(\d+)\/(\d+)(c?)$/.exec(s || "");
    if (rest) { if (rest.base == null) return false; fillAnchors(); }
    const el = m && anchors[Number(m[1]) - (rest ? rest.base : 0)];
    if (!el || !doc) return false;
    const w = frame.contentWindow;
    if (isPaged()) { goPage(pageOf(el), true); return true; }
    const edge = m[3] ? midLine() : topEdge();
    const rct = el.getBoundingClientRect();
    w.scrollTo({ top: Math.max(0, w.scrollY + rct.top + rct.height * Number(m[2]) / 100 - edge), behavior: smooth ? "smooth" : "auto" });
    // A long clip's chunks get their real height on the way, so it's
    // put right once it's there.
    if (smooth) w.addEventListener("scrollend", () => toSpot(s), { once: true });
    return true;
  }
  // Goes to where another device got to (app.js, the furthest-read
  // toast), or back to where you were, gliding there in Scroll (1.45.3).
  function jump(at, s, smooth) {
    if (!doc) return;
    if (rest) { const d = doc; wholeP.then(() => { if (doc === d) jump(at, s, smooth); }); return; }
    smooth = !!smooth && !C.motion.reduced();
    if (toSpot(s, smooth)) return;
    const w = frame.contentWindow;
    if (isPaged()) relayout(at); else w.scrollTo({ top: at * (doc.documentElement.scrollHeight - w.innerHeight), behavior: smooth ? "smooth" : "auto" });
  }

  // How far down the page the reader is, 0 to 1; a page shorter than the
  // screen counts as read to the end.
  function position() {
    const w = frame && frame.contentWindow;
    if (!w || !doc) return 0;
    if (isPaged()) { const n = pages(); return n <= 1 ? 1 : Math.min(1, page() / (n - 1)); }
    const room = doc.documentElement.scrollHeight - w.innerHeight;
    return room <= 0 ? 1 : Math.min(1, Math.max(0, w.scrollY / room));
  }

  // A book's own contents (1.27.2) name each entry in data-toc-t.
  const clean = (h) => (h.getAttribute("data-toc-t") || h.textContent).replace(/\s+/g, " ").trim();

  function headsOf() {
    const marked = [...doc.body.querySelectorAll("[data-toc]")].filter((h) => clean(h));
    return marked.length > 1 ? marked : [...doc.body.querySelectorAll("h2, h3")].filter((h) => clean(h));
  }
  function headings() {
    return heads.map((h) => ({ level: h.hasAttribute("data-toc") ? (Number(h.getAttribute("data-toc")) > 1 ? 3 : 2) : h.tagName === "H3" ? 3 : 2, text: clean(h) }));
  }

  // The readable() block each chapter (a level 2 heading) starts at, for
  // Narrate's time left in the chapter.
  function partBlocks() {
    if (!doc || !blocks.length) return [];
    const list = headings();
    const out = [];
    let i = 0;
    heads.forEach((h, k) => {
      if (list[k].level !== 2) return;
      while (i < blocks.length && blocks[i].el !== h && !h.contains(blocks[i].el) && !(h.compareDocumentPosition(blocks[i].el) & 4)) i++;
      out.push(i);
    });
    return out;
  }

  // The heading of the part being read: the last one above the bar's edge,
  // or in pages, the last one on this page or before it.
  // It runs on every scroll. Measuring each heading laid out every chapter
  // above the one read (chunkUp): a 900-chapter book took 22 s at 6x to
  // open at chapter 800. The headings are in reading order, so it halves,
  // and a heading in a chapter the reader skips is placed by that
  // chapter's own box.
  // Whether an element's `side` (top or bottom) is at or above the line
  // `edge`, judged by its skipped chapter's box when the chapter is wholly
  // on one side of the line: measuring inside it would lay it out.
  function above(el, edge, side = "top") {
    const box = chunks.length && el.closest(".co-lazy");
    if (box) {
      const r = box.getBoundingClientRect();
      if (r.top > edge) return false;
      if (r.bottom <= edge) return true;
    }
    return el.getBoundingClientRect()[side] <= edge;
  }
  function section() {
    const edge = (topSpace ? topSpace() : 0) + 24;
    const p = isPaged() ? page() : 0;
    let lo = 0, hi = heads.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (isPaged() ? pageOf(heads[mid]) <= p : above(heads[mid], edge)) lo = mid + 1; else hi = mid;
    }
    return lo ? clean(heads[lo - 1]) : "";
  }

  // Where each heading sits along the progress line (1.45.0), in
  // position()'s own units, for its ticks, the skim's names and the
  // minutes left in a chapter. A heading in a long clip's chunk that may
  // not be laid out (chunkUp) is put by its share of the chunk's letters
  // from the chunk's own box, so nothing inside it is laid out for this.
  let partsKey = "", partsAt = [], shares = null;
  const NO_PARTS = [];
  function parts() {
    if (!doc || !frame || heads.length < 2) return NO_PARTS;
    const w = frame.contentWindow, root = doc.documentElement;
    const key = (isPaged() ? "p" + pages() : root.scrollHeight) + "/" + w.innerWidth + "/" + w.innerHeight;
    if (key === partsKey) return partsAt;
    const list = headings();
    if (isPaged()) {
      const n = pages();
      partsAt = heads.map((h, i) => ({ ...list[i], at: n <= 1 ? 0 : pageOf(h) / (n - 1) }));
    } else {
      const room = root.scrollHeight - w.innerHeight;
      const lift = (topSpace ? topSpace() : 0) + 8;
      if (chunks.length && !shares) {
        shares = heads.map((h) => {
          const box = h.closest(".co-lazy");
          if (!box) return null;
          const r = doc.createRange();
          r.setStart(box, 0);
          r.setEndBefore(h);
          const all = (chunks.find((c) => c.el === box) || {}).chars || box.textContent.length;
          return { box, share: r.toString().length / Math.max(1, all) };
        });
      }
      partsAt = heads.map((h, i) => {
        const c = shares && shares[i];
        let y;
        if (c) { const b = c.box.getBoundingClientRect(); y = b.top + b.height * c.share; } else y = h.getBoundingClientRect().top;
        return { ...list[i], at: room <= 0 ? 0 : Math.min(1, Math.max(0, (y + w.scrollY - lift) / room)) };
      });
    }
    partsKey = key;
    return partsAt;
  }
  // Skimming (1.45.0): straight to a point along the progress line, a
  // page in Pages.
  function skimTo(f) {
    if (!doc || !frame) return;
    const w = frame.contentWindow, at = Math.min(1, Math.max(0, f));
    if (isPaged()) { goPage(Math.round(at * (pages() - 1)), true); return; }
    w.scrollTo(0, at * Math.max(0, doc.documentElement.scrollHeight - w.innerHeight));
  }

  // Straight to a heading, just under the bar. Back to where you were
  // (1.45.0) comes up, as after a link in the text.
  function jumpTo(i) {
    const h = heads[i];
    if (!h || !frame) return;
    if (onJump) onJump(spot());
    if (isPaged()) { goPage(pageOf(h), true); return; }
    fitEnd();
    const w = frame.contentWindow, d = doc;
    const want = () => (topSpace ? topSpace() : 0) + 8;
    w.scrollTo(0, h.getBoundingClientRect().top + w.scrollY - want());
    // A long book's chapters around it take their real heights over the
    // next frames and can push it off the screen, so it's held in place
    // for a moment, until the reader touches the page.
    if (!chunks.length) return;
    let stop = false;
    const off = () => { stop = true; };
    for (const t of ["pointerdown", "wheel", "keydown"]) d.addEventListener(t, off, { once: true, capture: true });
    const until = performance.now() + 1500;
    const hold = () => {
      if (stop || doc !== d || performance.now() > until) return;
      const by = h.getBoundingClientRect().top - want();
      // Like Narrate's scrolling, it leaves the bar where it is.
      if (Math.abs(by) > 2) { followUntil = Date.now() + 250; w.scrollTo(0, w.scrollY + by); }
      requestAnimationFrame(hold);
    };
    requestAnimationFrame(hold);
  }

  // A book of pictures (1.5.1): a scan or a PDF read from its file, or a
  // comic. Its pages, the one at the top of the screen, and a jump to one,
  // for the rail of pages beside it.
  const printed = () => (doc ? [...doc.querySelectorAll(".co-comic > img")] : []);
  // The page under x on the screen shown now (Pages).
  const picsAt = (x) => printed().find((img) => { const r = img.getBoundingClientRect(); return r.left <= x && r.right >= x && r.right > 0 && r.left < width(); }) || null;
  function printedPages() {
    return printed().map((img, i) => ({ n: i + 1, page: Number(img.getAttribute("data-page")) || 0,
      src: /^(blob|data:image\/(?!svg)|https?|capacitor|file)/.test(img.getAttribute("src") || "") ? img.src : "" }));
  }
  function printedNow() {
    if (picsPaged()) { const p = page(), i = printed().findIndex((img) => pageOf(img) === p); return i < 0 ? 1 : i + 1; }
    const edge = (topSpace ? topSpace() : 0) + 24;
    let cur = 1;
    for (const [i, img] of printed().entries()) {
      if (img.getBoundingClientRect().top > edge) break;
      cur = i + 1;
    }
    return cur;
  }
  function toPrinted(n) {
    const img = printed()[n - 1];
    if (!img || !frame) return;
    const w = frame.contentWindow;
    if (picsPaged()) { goPage(pageOf(img), true); return; }
    w.scrollTo(w.scrollX, img.getBoundingClientRect().top + w.scrollY - (topSpace ? topSpace() : 0) - 8);
  }

  // Read aloud (0.27.0): the page's text as blocks in reading order, and
  // the one being read lit up and kept in view.
  const BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, figcaption, dt, dd, td, th";
  let blocks = [], lit = null, followUntil = 0;
  // What is read of a block: no citation marks, buttons or placeholders.
  function spoken(c) {
    for (const x of c.querySelectorAll("sup")) if (/^\s*\[[^\]]*\]\s*$/.test(x.textContent)) x.remove();
    // Filtered words and blocks (filter.js) aren't said.
    // An opened cut (its ⋯ sign tapped) is read like the rest.
    if (c.classList && c.classList.contains("co-flt-cut") && !c.classList.contains("co-flt-open")) return "";
    for (const x of c.querySelectorAll("style, script, button, .co-placeholder, .co-tr, .co-flt:not(.co-flt-open)")) x.remove();
    return c.textContent.replace(/\s+/g, " ");
  }
  const speechText = (el) => spoken(el.cloneNode(true)).trim();
  // How far into a block's spoken text a point in it is (1.40.1): counted
  // on the text as read, so the citation marks before it in a Wikipedia
  // paragraph no longer push the start a few words on.
  function spokenOffset(el, node, off) {
    const r = doc.createRange();
    r.setStart(el, 0);
    r.setEnd(node, off);
    const box = doc.createElement("div");
    box.append(r.cloneContents());
    return spoken(box).replace(/^ /, "").length;
  }
  const SKIP = ".co-meta, .co-licence, .co-next, .co-spent, .co-video, nav, aside";

  // ---- A big book opens at its place first (Unreleased) ----
  // Parsing a 47 MB book's HTML took 7 s at 6x before anything showed.
  // A book whose chapters are <section id="cN"> straight under .co-body
  // (EPUBs, files.js) is cut apart as a string instead: the chapter the
  // place is in and the ones either side go in the page, the rest as
  // empty sections (their contents names kept on them), and the rest
  // are put in a few at a time once it shows, nearest first. The place
  // is a block number counted over the whole book, so which chapter it
  // is in comes from a map of each chapter's first block, kept on this
  // device the first time the book is open whole. Anything that needs
  // the whole book (Narrate, Find, highlights, Pages) waits for whole().
  const SLIM = 2000000, MAPS = "waypage.bookMaps";
  let rest = null, wholeP = Promise.resolve(), shownP = Promise.resolve();
  function readMaps() {
    try { return JSON.parse(localStorage.getItem(MAPS) || "{}") || {}; } catch (e) { return {}; }
  }
  function keepMap(id, len, first) {
    const maps = readMaps();
    maps[id] = { len, first, t: Date.now() };
    // Only the last few books opened.
    const ids = Object.keys(maps).sort((a, b) => maps[b].t - maps[a].t);
    for (const old of ids.slice(6)) delete maps[old];
    try { localStorage.setItem(MAPS, JSON.stringify(maps)); } catch (e) { /* not kept: opens whole */ }
  }
  // The book's chapters as strings: { head, parts: [{ tag, inner, length }], tail }, or null.
  function chaptersOf(html) {
    const starts = [];
    for (let at = html.indexOf('<section id="c'); at >= 0; at = html.indexOf('<section id="c', at + 14)) {
      let j = at + 14;
      while (j < html.length && html.charCodeAt(j) >= 48 && html.charCodeAt(j) <= 57) j++;
      if (j > at + 14 && html[j] === '"') starts.push(at);
    }
    if (starts.length < 4) return null;
    const parts = [];
    for (let k = 0; k < starts.length; k++) {
      const end = k + 1 < starts.length ? starts[k + 1] : html.lastIndexOf("</section>") + 10;
      const open = html.indexOf(">", starts[k]) + 1, close = html.lastIndexOf("</section>", end - 1);
      if (!open || close < open || /\S/.test(html.slice(close + 10, end))) return null;
      parts.push({ tag: html.slice(starts[k], open), inner: html.slice(open, close), length: close - open });
    }
    return { head: html.slice(0, starts[0]), parts, tail: html.slice(starts[starts.length - 1] + parts[parts.length - 1].tag.length + parts[parts.length - 1].length + 10) };
  }
  // The page to show first, or null for the whole book as before.
  function slimmed(html, meta, at, spotAt) {
    if (html.length < SLIM) return null;
    const book = chaptersOf(html);
    if (!book) return null;
    const map = readMaps()[meta.id];
    const fits = map && map.len === html.length && map.first.length === book.parts.length;
    const m = /^(\d+)\//.exec(spotAt || "");
    let k;
    if (m && fits) {
      const n = Number(m[1]);
      k = 0;
      while (k + 1 < map.first.length && map.first[k + 1] <= n) k++;
    } else if (!at && !m) k = 0;
    else return null;
    const lo = Math.max(0, k - 1), hi = Math.min(book.parts.length - 1, k + 1);
    const out = [book.head];
    book.parts.forEach((p, i) => out.push(i >= lo && i <= hi ? p.tag + p.inner : "<section data-co-wait" + p.tag.slice(8), "</section>"));
    out.push(book.tail);
    return { html: out.join(""), parts: book.parts, lo, hi, map: fits ? map : null, len: html.length, id: meta.id, els: [], made: [], base: null };
  }
  // The page's blocks while it fills: the chapters in so far, which run
  // without a gap, numbered from the first's place in the whole book.
  function fillAnchors() {
    if (!rest.stale) return;
    rest.stale = false;
    const out = [];
    for (let i = rest.lo; i <= rest.hi; i++) {
      if (!rest.made[i]) rest.made[i] = anchorsUnder(rest.els[i]);
      for (const a of rest.made[i]) out.push(a);
    }
    anchors = out;
  }
  // One chapter put in from its string, as the page's own were.
  // Enhanced filter (2026-12): the compiled rules for the clip open here,
  // painted when the page loads, when a chapter fills in and when they
  // change. The words are hidden by CSS, never taken out (filter.js).
  let filt = null;
  function paintFilter(root) {
    if (!doc || !C.filter) return;
    // A cut to the end of the page reaches chapters filled in later, and
    // new rules replace the old: those paint the whole page again.
    const all = !root || (filt && filt.page);
    // A cut opened stays open through a repaint (a chapter filling in).
    const open = all ? C.filter.opened(doc) : [];
    if (all) C.filter.clear(doc);
    if (filt) C.filter.paint(doc, filt, all ? null : root);
    for (const k of open) C.filter.setOpen(doc, k, true, filt);
    spans = [];
  }
  function setFilter(c) { filt = c; paintFilter(); }
  function fillOne(i) {
    const el = rest.els[i];
    let inner = rest.parts[i].inner;
    if (onTapOnly) inner = holdPictures(inner);
    inner = inner.replace(/<img(?=[\s>])(?![^>]*\sloading=)/gi, '<img loading="lazy"');
    el.innerHTML = inner;
    el.removeAttribute("data-co-wait");
    wrapLoose(el);
    if (filt) paintFilter(el);
    // Its guessed height stays until it's reached: a new one for a
    // chapter above would move the text being read.
    const c = chunks[i];
    if (c) { c.chars = lettersIn(el); c.imgs = el.querySelectorAll("img").length; }
    rest.made[i] = anchorsUnder(el);
    if (i < rest.lo) {
      rest.lo = i;
      if (rest.base != null) rest.base -= rest.made[i].length;
    } else rest.hi = i;
    rest.stale = true;
  }
  // A plain task between turns, so taps, scrolling and drawing go first.
  // A message, not a timer: timers are clamped, and slowed in the background.
  const breather = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  // The rest, a few chapters a turn, from the side the reader is nearer.
  async function fillRest(r) {
    const tall = () => frame.contentWindow.innerHeight || 800;
    while (rest === r && doc && (r.lo > 0 || r.hi < r.parts.length - 1)) {
      const t0 = performance.now();
      let up = r.lo > 0;
      if (up && r.hi < r.parts.length - 1) up = -r.els[r.lo].getBoundingClientRect().top < r.els[r.hi].getBoundingClientRect().bottom - tall();
      do fillOne(up ? r.lo - 1 : r.hi + 1);
      while (performance.now() - t0 < 30 && (up ? r.lo > 0 : r.hi < r.parts.length - 1));
      await breather();
    }
  }
  // Each chapter's first block, by halving over the blocks in order.
  function mapOf() {
    const els = chunks.map((c) => c.el);
    let lo = 0;
    return els.map((el) => {
      let hi = anchors.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (el.compareDocumentPosition(anchors[mid]) & Node.DOCUMENT_POSITION_PRECEDING) lo = mid + 1; else hi = mid;
      }
      return lo;
    });
  }
  // Once the whole book is in: blocks and headings again, and the place
  // put right if the reader hasn't moved.
  function wholeAgain(r, spotAt) {
    if (rest !== r || !doc) return;
    rest = null;
    // The blocks as findAnchors finds them, from each chapter's own.
    const first = [];
    anchors = r.head.slice();
    r.made.forEach((m) => { first.push(anchors.length); for (const a of m) anchors.push(a); });
    for (const a of r.tail) anchors.push(a);
    heads = headsOf();
    partsKey = "";
    if (!r.map || first.join() !== r.map.first.join()) keepMap(r.id, r.len, first);
    if (r.base == null && !touched) toSpot(spotAt);
    else if (r.base == null && tell) tell();
  }

  // ---- Long clips lay out as they're reached (1.29.0) ----
  // A book is one document of hundreds of chapters, and laying all of it
  // out before the first page showed took a 400-chapter EPUB 12 to 20 s
  // on a slow phone, twice (once more when its font arrived). Past LONG
  // characters each chapter (or, in a flat clip such as a PDF's words,
  // each run of PIECE blocks) gets content-visibility: auto, so the
  // browser lays out only what's on or near the screen and keeps the
  // rest at a guessed height: the chunk's characters at the rate the
  // chunk on screen takes, and a screen's width per picture. Chrome
  // moves the scroll to keep what's read in place as guesses are
  // corrected. Pages mode needs the whole book laid out for its columns,
  // so there the guesses are taken off.
  const LONG = 150000, PIECE = 24;
  let chunks = [], lastPerChar = 0.85;
  // How many characters of text an element holds, counting no further than
  // `upTo`: textContent on a whole book builds a 40 MB string to measure.
  function leadingText(el, upTo) {
    let out = "";
    const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t && out.length < upTo; t = walk.nextNode()) out += t.data;
    return out;
  }
  function lettersIn(el, upTo = Infinity) {
    let n = 0;
    const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t && n < upTo; t = walk.nextNode()) n += t.data.length;
    return n;
  }
  function chunkUp() {
    chunks = [];
    squeeze = 1;
    guessedWith = null;
    if (!doc) return;
    // Nothing is laid out before this runs out, so the chunks take over
    // from the parse's rule without the whole book being laid out between.
    doc.documentElement.classList.remove("co-parsing");
    if (comic) return;
    const body = doc.querySelector(".co-body") || doc.body;
    if (!rest && lettersIn(body, LONG) < LONG) return;
    let parts = [...body.children].filter((el) => el.localName === "section");
    if (rest) {
      // The chapters still to come are guessed from their HTML's length
      // at the rate of the ones already in.
      parts = rest.els;
      let chars = 0, len = 0;
      chunks = parts.map((el, i) => {
        if (i < rest.lo || i > rest.hi) return { el, chars: 0, imgs: 0 };
        const c = { el, chars: lettersIn(el), imgs: el.querySelectorAll("img").length };
        chars += c.chars;
        len += rest.parts[i].length;
        return c;
      });
      const rate = len ? chars / len : 0.9;
      chunks.forEach((c, i) => { if (i < rest.lo || i > rest.hi) c.chars = Math.round(rest.parts[i].length * rate); });
      lazy(true);
      return;
    }
    if (parts.length < 4) {
      parts = [];
      let run = [];
      const close = () => {
        if (!run.length) return;
        const d = doc.createElement("div");
        d.className = "co-chunk";
        run[0].before(d);
        d.append(...run);
        parts.push(d);
        run = [];
      };
      for (const n of [...body.childNodes]) { run.push(n); if (run.length >= PIECE && n.nodeType === 1) close(); }
      close();
    }
    chunks = parts.map((el) => ({ el, chars: lettersIn(el), imgs: el.querySelectorAll("img").length }));
    lazy(!isPaged());
  }
  // content-visibility: auto still keeps a chunk in the accessibility
  // tree, and with any accessibility service on (a password manager is
  // enough) Android's WebView described the whole 47 MB book on every
  // tap: 5 s to open Contents on a Pixel 8. Chunks two screens away are
  // hidden instead, which leaves them out of it.
  let far = null, hideFar = true;
  function lazy(on) {
    const w = (frame && frame.contentWindow && frame.contentWindow.innerWidth) || 390;
    // About 35 characters a line and a 30 px line until a chunk's measured.
    let perChar = lastPerChar = 0.85;
    if (far) { far.disconnect(); far = null; }
    for (const c of chunks) {
      c.el.classList.toggle("co-lazy", on);
      if (!on) { c.el.classList.remove("co-far"); c.el.style.containIntrinsicBlockSize = ""; }
    }
    if (on) guessAll(perChar, w);
    if (!on || !chunks.length || !hideFar) return;
    far = new IntersectionObserver((seen) => { for (const x of seen) x.target.classList.toggle("co-far", !x.isIntersecting); },
      { root: doc, rootMargin: "200% 0px" });
    for (const c of chunks) far.observe(c.el);
    requestAnimationFrame(guessHeights);
  }
  // The chunk on screen is laid out for real: its height per character
  // becomes every unseen chunk's guess.
  function guessHeights() {
    if (!doc || !chunks.length || isPaged()) return;
    const w = frame.contentWindow.innerWidth || 390;
    const tall = frame.contentWindow.innerHeight || 800;
    const shown = chunks.find((c) => { const r = c.el.getBoundingClientRect(); return r.bottom > 0 && r.top < tall && c.chars > 2000; });
    if (!shown) return;
    const perChar = (shown.el.offsetHeight - shown.imgs * w * 0.75) / shown.chars;
    if (!(perChar > 0.2 && perChar < 5)) return;
    lastPerChar = perChar;
    guessAll(perChar, w);
  }
  // Chrome lays nothing out past 33,554,431 px (its largest length), so a
  // book guessed taller than that ended there: a Contents jump to chapter
  // 800 of 900 stopped at 772, and on Daniel's phone the scroll ended at
  // 600 of 840. On Android that's in the screen's own pixels, so a third
  // of it on a Pixel 8 (11,184,811 px). No fixed height can be trusted,
  // so after each guess the end is looked at: while the last chapters pile
  // up at one height, every unseen chapter is guessed shorter. Each takes
  // its real height as it's reached.
  const TALLEST = 30000000;
  let squeeze = 1, endCheck = 0, guessedWith = null, noteHook = null;
  function guessAll(perChar, w) {
    guessedWith = [perChar, w];
    sizeChunks();
    cancelAnimationFrame(endCheck);
    const d = doc;
    endCheck = requestAnimationFrame(() => { if (doc === d) fitEnd(); });
  }
  function sizeChunks() {
    const [perChar, w] = guessedWith;
    const tall = chunks.map((c) => c.chars * perChar + c.imgs * w * 0.75);
    const most = TALLEST / ((frame && frame.contentWindow && frame.contentWindow.devicePixelRatio) || 1);
    const fit = Math.min(1, most / tall.reduce((a, b) => a + b, 0)) * squeeze;
    chunks.forEach((c, i) => { c.el.style.containIntrinsicBlockSize = "auto " + Math.max(1, Math.round(tall[i] * fit)) + "px"; });
  }
  // Called after a guess, before a jump, and when a scroll settles.
  function fitEnd() {
    for (let k = 0; k < 8 && guessedWith && chunks.length > 1 && !isPaged() && squeeze > 0.02; k++) {
      const n = chunks.length, a = chunks[n - 2].el.getBoundingClientRect(), b = chunks[n - 1].el.getBoundingClientRect();
      if (b.top >= a.top + a.height / 2 || chunks[n - 2].el.contains(chunks[n - 1].el)) return;
      squeeze *= 0.6;
      if (noteHook) noteHook("squeezed to " + squeeze.toFixed(2) + ": " + (chunks[n - 2].el.id || "?") + " at " + Math.round(a.top) + " + " + Math.round(a.height) + ", " + (chunks[n - 1].el.id || "?") + " at " + Math.round(b.top));
      sizeChunks();
    }
  }
  // How a long clip is laid out, for Record timings (app-settings.js).
  function geometry() {
    if (!doc || !chunks.length) return "";
    const n = chunks.length, last = chunks[n - 1].el.getBoundingClientRect(), w = frame.contentWindow;
    return n + " chunks, " + Math.round(doc.documentElement.scrollHeight) + " px tall, last starts at " + Math.round(last.top + w.scrollY) + ", " + lastPerChar.toFixed(2) + " px a letter, squeezed " + squeeze.toFixed(2);
  }

  const BREAKS = new Set(("BR HR P DIV SECTION ARTICLE HEADER FOOTER MAIN FIGURE TABLE UL OL DL LI BLOCKQUOTE PRE " +
    "H1 H2 H3 H4 H5 H6 DETAILS SUMMARY FIGCAPTION DT DD").split(" "));
  // Text that sits straight in a div between <br>s (Blogger posts, old
  // sites), or beside a nested block (an author's note's text after its
  // heading, a list item with a sublist), has no paragraph of its own to
  // read or light, so each run of it between line breaks is wrapped in an
  // inline span.co-run, which changes nothing on screen.
  const LEAF = new Set(BLOCKS.split(", "));
  function wrapLoose(root) {
    if (!root) {
      if (doc.body.dataset.coRuns) return;
      doc.body.dataset.coRuns = "1";
    }
    const holders = new Set();
    const walk = doc.createTreeWalker(root || doc.body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const up = t.parentElement;
      // A paragraph of plain words, most of a book, is a block of its own.
      if ((!up.firstElementChild && LEAF.has(up.localName)) || !/[\p{L}\p{N}]/u.test(t.data)) continue;
      const block = up.closest(BLOCKS);
      if ((block && !block.querySelector(BLOCKS)) || up.closest(SKIP)) continue;
      let h = up;
      while (h !== doc.body && !BREAKS.has(h.tagName)) h = h.parentElement;
      holders.add(h);
    }
    const SEL = [...BREAKS].join(",");
    for (const h of holders) {
      let run = [];
      const close = () => {
        if (run.some((n) => /[\p{L}\p{N}]/u.test(n.textContent))) {
          const span = doc.createElement("span");
          span.className = "co-run";
          run[0].before(span);
          span.append(...run);
        }
        run = [];
      };
      // An inline element holding line breaks (a <span> around the whole
      // post) is split inside itself.
      const split = (el) => {
        for (const n of [...el.childNodes]) {
          if (n.nodeType === 1 && BREAKS.has(n.tagName)) close();
          else if (n.nodeType === 1 && n.querySelector(SEL)) { close(); split(n); close(); }
          else run.push(n);
        }
      };
      split(h);
      close();
    }
  }
  // Inside a closed spoiler: not read, as it isn't shown.
  const hidden = (el) => { const d = el.closest("details:not([open])"); return !!d && !el.closest("summary"); };

  // What Read aloud leaves out (0.34.0). `footnotes`: the notes at the end
  // (a Wikipedia reflist, a site's footnotes, a "Notes" or "References"
  // heading and what follows it) are read only when asked. `edges`: the
  // clip's own title, the site's header and footer left in the page,
  // captions, and a PDF's page marks are skipped when asked.
  let readOpts = { footnotes: false, edges: false };
  const NOTES = ".references, .reflist, .mw-references-wrap, .footnotes, .footnote, #footnotes, .endnotes, [role=doc-endnotes], [role=doc-footnote], aside.fn";
  const NOTES_HEAD = /^(notes?|footnotes?|end ?notes|references|citations|sources|bibliography)$/i;
  const EDGES = ".co-head, header, footer, [role=banner], [role=contentinfo], figcaption, .co-credit, .co-page";
  function notesFrom() {
    // A heading named for notes, and everything up to the next heading of
    // its rank or higher.
    const out = new Set();
    for (const h of doc.body.querySelectorAll("h2, h3, h4")) {
      if (!NOTES_HEAD.test(h.textContent.trim())) continue;
      out.add(h);
      const rank = Number(h.tagName[1]);
      for (let n = h.nextElementSibling; n; n = n.nextElementSibling) {
        if (/^H[1-6]$/.test(n.tagName) && Number(n.tagName[1]) <= rank) break;
        const inner = n.querySelector && n.querySelector("h1, h2, h3, h4, h5, h6");
        if (inner && Number(inner.tagName[1]) <= rank) break;
        out.add(n);
      }
    }
    return out;
  }
  function readable(opts) {
    if (!doc) return [];
    if (opts) readOpts = { ...readOpts, ...opts };
    wrapLoose();
    const notes = readOpts.footnotes ? null : notesFrom();
    const inNotes = (el) => !!notes && (!!el.closest(NOTES) || [...notes].some((n) => n === el || n.contains(el)));
    blocks = [...doc.body.querySelectorAll(BLOCKS + ", .co-run")].filter((el) => !el.closest(SKIP)
      && !el.querySelector(BLOCKS) && !hidden(el) && !inNotes(el) && !(readOpts.edges && el.closest(EDGES)))
      .map((el) => ({ el, text: speechText(el) })).filter((b) => /[\p{L}\p{N}]/u.test(b.text));
    return blocks.map((b) => b.text);
  }
  // Pictures with nothing to read but the clip's head (a scan, a PDF's
  // printed pages): Narrate would read only the title.
  const wordless = () => !!doc && comic && ![...doc.body.querySelectorAll(BLOCKS + ", .co-run")]
    .some((el) => !el.closest(SKIP + ", .co-comic, " + EDGES) && /[\p{L}\p{N}]/u.test(el.textContent));
  // The blocks of a clip that isn't open, from its saved HTML (1.23.0):
  // Read aloud going on to the next clip while the app is put away, where
  // the reader can't draw it. The same blocks the open clip would have.
  function readableIn(html, opts) {
    const was = { doc, blocks };
    try {
      doc = new DOMParser().parseFromString(html, "text/html");
      blocks = [];
      return readable(opts);
    } finally {
      doc = was.doc;
      blocks = was.blocks;
    }
  }
  // Each block's reading place (2026-11): Narrate keeps the place where
  // the voice is with the clip closed or the phone locked, where the
  // page isn't there to scroll. A block's place is the last spot at or
  // before it, and how much of the text comes before it.
  function placesOf(list, base) {
    const total = blocks.reduce((n, b) => n + b.text.length, 0) || 1;
    let j = -1, before = 0;
    return blocks.map((b) => {
      while (j + 1 < list.length && (list[j + 1] === b.el || b.el.compareDocumentPosition(list[j + 1]) & 2)) j++;
      const a = list[Math.max(0, j)], at = Math.round(before / total * 1000) / 1000;
      before += b.text.length;
      return a ? { spot: base + Math.max(0, j) + "/0", words: blockWords(a), at } : { spot: "", words: "", at };
    });
  }
  // For the blocks readable() found just now in the open clip.
  function places() {
    if (!doc || (rest && rest.base == null)) return [];
    findAnchors();
    return placesOf(anchors, rest ? rest.base : 0);
  }
  // readableIn, with each block's place.
  function readableAt(html, opts) {
    const was = { doc, blocks };
    try {
      doc = new DOMParser().parseFromString(html, "text/html");
      blocks = [];
      const texts = readable(opts);
      return { texts, places: placesOf(anchorsIn(doc), 0) };
    } finally {
      doc = was.doc;
      blocks = was.blocks;
    }
  }
  // The same, with each block's heading rank (1 to 3, 0 for text): where
  // Make audiobook starts its chapters.
  function readableRanks(html, opts) {
    const was = { doc, blocks };
    try {
      doc = new DOMParser().parseFromString(html, "text/html");
      blocks = [];
      const texts = readable(opts);
      const ranks = blocks.map((b) => { const h = b.el.closest("h1, h2, h3"); return h ? Number(h.tagName[1]) : 0; });
      return { texts, ranks };
    } finally {
      doc = was.doc;
      blocks = was.blocks;
    }
  }
  // Where the play button starts reading (1.40.1): the sentence on the
  // reading line across the middle of the screen, where the place is kept,
  // or the top of the clip when it's scrolled to the top. Before, it was
  // the first block not yet scrolled past the top edge, a long paragraph
  // or more above where you were reading.
  function firstShown() {
    if (!blocks.length) return { index: 0, offset: 0 };
    if (isPaged()) {
      const p = page();
      return { index: Math.max(0, blocks.findIndex((b) => pageOf(b.el) >= p)), offset: 0 };
    }
    const w = frame.contentWindow;
    if (w.scrollY < 4) return { index: 0, offset: 0 };
    const line = midLine();
    let lo = 0, hi = blocks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (blocks[mid].el.getBoundingClientRect().bottom <= line) lo = mid + 1; else hi = mid;
    }
    const b = blocks[lo], r = b.el.getBoundingClientRect();
    if (r.top >= line) return { index: lo, offset: 0 };
    const at = doc.caretRangeFromPoint ? doc.caretRangeFromPoint(Math.min(w.innerWidth - 1, Math.max(0, r.left + r.width / 2)), line) : null;
    const offset = at && b.el.contains(at.startContainer) ? spokenOffset(b.el, at.startContainer, at.startOffset) : 0;
    return { index: lo, offset, sentence: true };
  }
  // Where a selection starts, found in the blocks read aloud now
  // (1.40.1): the list is made afresh when reading starts (with or
  // without notes and headers), so a block number taken earlier could
  // name another paragraph. Its text node is kept instead. One left out,
  // a title under Skip headers say, starts at the next block.
  function spotIn(s) {
    const i = blocks.findIndex((b) => b.el.contains(s.node));
    if (i >= 0) return { index: i, offset: spokenOffset(blocks[i].el, s.node, s.nodeOffset) };
    const after = blocks.findIndex((b) => s.node.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { index: after < 0 ? Math.max(0, blocks.length - 1) : after, offset: 0 };
  }
  function light(i) {
    // Opened again while it's read aloud (1.4.1): the blocks are found
    // afresh, so the one being read lights up and comes into view.
    if (!blocks.length && doc && i >= 0) readable();
    const was = lit;
    if (lit) lit.classList.remove("co-speaking", "co-inline", "co-painted", "co-by-sentence");
    litLines(null);
    lit = blocks[i] ? blocks[i].el : null;
    if (was !== lit || !lit) markSentence(-1);
    if (was !== lit) { if (was) streak(was, false); if (lit && loadingOn) streak(lit, true); }
    // Narrate is on in the page: no double-tap zoom (reader.css), so a
    // double tap can read from its sentence.
    if (doc) doc.documentElement.toggleAttribute("data-co-aloud", i >= 0);
    if (!lit || !frame) return;
    lit.classList.add("co-speaking");
    // Mark: Sentence: the block keeps its light for everything else, but
    // shows none; markSentence lights the sentence and follows it.
    if (bySentence && highlights()) { lit.classList.add("co-by-sentence"); return; }
    if (frame.contentWindow.getComputedStyle(lit).display === "inline") {
      lit.classList.add("co-inline");
      if (litLines(lit)) lit.classList.add("co-painted");
    }
    if (!stillHeld) follow();
  }
  const highlights = () => {
    const w = frame && frame.contentWindow;
    return w && w.CSS && w.CSS.highlights && w.Highlight ? w.CSS.highlights : null;
  };
  // Narrate's Mark: Sentence (2026-12): only the sentence being said is
  // lit, by ::highlight(co-sent) (reader.css), `start` and `end` counted
  // on the block's text as read, as say() counts them. The page follows
  // the sentence, not the top of its block, so a paragraph taller than
  // the screen is read down it. markSentence(-1) clears it. Without the
  // Highlight API (an old WebView) the paragraph is lit as before.
  let bySentence = false, sentAt = "";
  function setBySentence(on) {
    if (bySentence === !!on) return;
    bySentence = !!on;
    markSentence(-1);
    if (lit) light(blocks.findIndex((b) => b.el === lit));
  }
  function markSentence(i, start, end) {
    const hl = highlights();
    if (i == null || i < 0 || !hl || !bySentence || !blocks[i] || blocks[i].el !== lit) {
      if (hl) hl.delete("co-sent");
      glow("sent", null);
      sentAt = "";
      return false;
    }
    const key = i + ":" + start + ":" + end;
    if (key === sentAt && hl.has("co-sent")) return true;
    const r = rangeIn(blocks[i].el, start, end);
    if (!r) { hl.delete("co-sent"); glow("sent", null); sentAt = ""; return false; }
    hl.set("co-sent", new frame.contentWindow.Highlight(r));
    glow("sent", r);
    sentAt = key;
    if (!stillHeld) followSentence(r);
    return true;
  }
  function followSentence(r) {
    const first = [...r.getClientRects()].find((q) => q.width > 1) || r.getBoundingClientRect();
    if (isPaged()) {
      const n = pageOf({ getBoundingClientRect: () => first });
      if (n !== page()) { followUntil = Date.now() + 1000; goPage(n); }
      return;
    }
    const w = frame.contentWindow, box = r.getBoundingClientRect();
    const edge = (topSpace ? topSpace() : 0) + 8, bottom = w.innerHeight - 48;
    if (first.top >= edge && box.bottom <= bottom) return;
    // From its first line, unless the paragraph's top fits above it too.
    const top = lit.getBoundingClientRect().top;
    const to = box.bottom - top <= bottom - edge - 16 ? top : first.top;
    followUntil = Date.now() + 1000;
    w.scrollTo({ top: to + w.scrollY - edge - 16, behavior: C.motion.reduced() ? "auto" : "smooth" });
  }
  // A block that's only words between line breaks (wrapLoose's .co-run,
  // most of some books) is inline, and so is a sentence: a background or a
  // ::highlight is drawn line by line, each line's over the bottom of the
  // line above wherever the font is taller than the line (Merriweather's
  // descenders, cut off on a phone). The light is drawn instead as boxes
  // in a layer under all the words (glow). The ranges stay registered as
  // highlights (co-lit, co-sent), unpainted, so they can still be found.
  function litLines(el) {
    const w = frame && frame.contentWindow;
    const hl = w && w.CSS && w.CSS.highlights && w.Highlight ? w.CSS.highlights : null;
    if (!el) { if (hl) hl.delete("co-lit"); glow("lit", null); return false; }
    const r = el.ownerDocument.createRange();
    r.selectNodeContents(el);
    if (hl) hl.set("co-lit", new w.Highlight(r));
    glow("lit", r);
    return true;
  }
  // The lines a range covers on screen, one box each, merged across the
  // pieces of a line (words in a link, a bold word) but not across Pages'
  // columns, whose lines share their tops.
  function lineBoxes(r) {
    const lines = [];
    for (const q of r.getClientRects()) {
      if (q.width < 2 || q.height < 2) continue;
      const near = q.height / 2;
      const same = lines.find((l) => Math.abs(l.top - q.top) < near && q.left <= l.left + l.width + near && q.right >= l.left - near);
      if (same) { const right = Math.max(same.left + same.width, q.right); same.left = Math.min(same.left, q.left); same.width = right - same.left; same.height = Math.max(same.height, q.height); }
      else lines.push({ top: q.top, left: q.left, width: q.width, height: q.height });
    }
    return lines.sort((a, b) => a.top - b.top);
  }
  // The layer sits in <html>, beside <body> and under it (z-index -1), so
  // it's out of Pages' columns and out of the clip's words: highlights,
  // finding and Narrate's blocks look only in <body>. Boxes are placed in
  // page coordinates and drawn again when the block they light is laid
  // out again (a new text size, the phone turned).
  const glowing = { lit: null, sent: null };
  let glowEl = null, glowSeen = null, glowWatch = null;
  function glow(slot, r) {
    glowing[slot] = r;
    drawGlow();
  }
  function drawGlow() {
    const ranges = [glowing.lit, glowing.sent].filter((r) => r && doc && r.startContainer.ownerDocument === doc);
    if (!ranges.length) {
      if (glowEl) glowEl.remove();
      glowEl = null;
      watchGlow(null);
      return;
    }
    if (!glowEl || glowEl.ownerDocument !== doc || !glowEl.isConnected) {
      glowEl = doc.createElement("div");
      glowEl.className = "co-glow";
      glowEl.setAttribute("aria-hidden", "true");
      doc.documentElement.append(glowEl);
    }
    const w = doc.defaultView, x = w.scrollX, y = w.scrollY;
    const boxes = [];
    for (const r of ranges) for (const l of lineBoxes(r)) {
      const b = doc.createElement("span");
      b.style.cssText = `left:${l.left + x}px;top:${l.top + y}px;width:${l.width}px;height:${l.height}px`;
      boxes.push(b);
    }
    glowEl.replaceChildren(...boxes);
    watchGlow(lit);
  }
  function watchGlow(el) {
    const block = el ? (el.closest(BLOCKS) || el.parentElement) : null;
    if (block === glowSeen) return;
    if (glowWatch) glowWatch.disconnect();
    glowWatch = null;
    glowSeen = block;
    const RO = block && block.ownerDocument.defaultView.ResizeObserver;
    if (!RO) return;
    let first = true;
    glowWatch = new RO(() => { if (first) { first = false; return; } drawGlow(); });
    glowWatch.observe(block);
  }
  // In the small window outside the app the page is laid out at the
  // window's width, many times longer: following the voice there left
  // the page that far down once it was full size again. It holds still
  // until the window's gone, then comes to the paragraph being read.
  let stillHeld = false;
  function holdStill(on) {
    if (stillHeld === !!on) return;
    stillHeld = !!on;
    if (!stillHeld && lit && frame) follow(true);
  }
  function follow(now) {
    if (isPaged()) {
      if (pageOf(lit) !== page()) { followUntil = Date.now() + 1000; goPage(pageOf(lit)); }
      return;
    }
    const w = frame.contentWindow;
    const r = lit.getBoundingClientRect();
    const edge = (topSpace ? topSpace() : 0) + 8;
    if (r.top < edge || r.bottom > w.innerHeight - 48) {
      followUntil = Date.now() + 1000;
      w.scrollTo({ top: r.top + w.scrollY - edge - 16, behavior: now || C.motion.reduced() ? "auto" : "smooth" });
    }
  }

  // While Narrate's voice is still making the paragraph it's on (Daniel
  // 2026-11-29): a light streak runs through its letters (only them, his
  // ask), line by line in reading order, again until the sound comes. Drawn over
  // the block, not in it, so the text and its selection stay as they
  // are; none when animations are off (the ring round Pause stays).
  let loadingOn = false;
  function loading(on) {
    loadingOn = !!on;
    if (lit) streak(lit, loadingOn);
  }
  function streak(el, on) {
    const old = el.querySelector(":scope > .co-streaks");
    if (old) old.remove();
    el.classList.toggle("co-loading", !!on);
    if (!on || C.motion.reduced()) return;
    const d = el.ownerDocument;
    const r = d.createRange();
    r.selectNodeContents(el);
    const lines = lineBoxes(r);
    if (!lines.length) return;
    const rtl = d.defaultView.getComputedStyle(el).direction === "rtl";
    const band = 72, speed = 0.8, rest = 300;
    const spans = lines.map((l) => (l.width + band) / speed);
    const period = spans.reduce((a, b) => a + b, 0) + rest;
    const wrap = d.createElement("span");
    wrap.className = "co-streaks";
    wrap.setAttribute("aria-hidden", "true");
    // Placed from where the overlay itself lands: an inline run's box
    // starts where its first line does.
    el.append(wrap);
    const box = wrap.getBoundingClientRect();
    let at = 0;
    // Each line shows a copy of the block's words, laid out as the block
    // lays them out, with the band painted only into its letters
    // (background-clip: text) and cut to that line.
    const cs = d.defaultView.getComputedStyle(el);
    const words = d.createElement("div");
    words.className = "co-streak-text";
    Object.assign(words.style, { width: el.clientWidth + "px", paddingTop: cs.paddingTop, paddingRight: cs.paddingRight, paddingBottom: cs.paddingBottom, paddingLeft: cs.paddingLeft, backgroundSize: band + "px 100%" });
    for (const n of el.childNodes) if (n !== wrap) words.append(n.cloneNode(true));
    for (const n of words.querySelectorAll("[id]")) n.removeAttribute("id");
    lines.forEach((l, k) => {
      const lx = l.left - box.left, ly = l.top - box.top;
      const line = d.createElement("span");
      line.className = "co-streak-line";
      Object.assign(line.style, { left: lx + "px", top: ly + "px", width: l.width + "px", height: l.height + "px" });
      const w = words.cloneNode(true);
      Object.assign(w.style, { left: -lx + "px", top: -ly + "px" });
      line.append(w);
      wrap.append(line);
      const from = (rtl ? lx + l.width : lx - band) + "px 0", to = (rtl ? lx - band : lx + l.width) + "px 0";
      const a = at / period, z = (at + spans[k]) / period;
      at += spans[k];
      w.animate([
        { backgroundPosition: from, opacity: 0, offset: 0 },
        { backgroundPosition: from, opacity: 0, offset: a },
        { backgroundPosition: from, opacity: 1, offset: Math.min(z, a + 0.0001) },
        { backgroundPosition: to, opacity: 1, offset: z },
        { backgroundPosition: to, opacity: 0, offset: Math.min(1, z + 0.0001) },
        { backgroundPosition: to, opacity: 0, offset: 1 },
      ], { duration: period, iterations: Infinity });
    });
  }
  addEventListener("resize", () => { if (loadingOn && lit) streak(lit, true); });

  // An audiobook read along (2026-11): the block being heard lit as
  // Narrate lights it, and the word being said in it underlined through
  // the CSS Custom Highlight API (::highlight(co-say), reader.css). `start`
  // and `end` count the block's text as read (speechText). say(-1) clears.
  const SAID = "style, script, button, .co-placeholder, .co-tr, .co-flt:not(.co-flt-open)";
  function rangeIn(el, start, end) {
    const unsaid = (t) => {
      const up = t.parentElement;
      if (!up || up.closest(SAID)) return true;
      const sup = up.closest("sup");
      return !!sup && /^\s*\[[^\]]*\]\s*$/.test(sup.textContent);
    };
    const r = doc.createRange();
    const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n = 0, space = true, began = false, last = null;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (unsaid(t)) continue;
      const d = t.data;
      for (let k = 0; k < d.length; k++) {
        const sp = /\s/.test(d[k]);
        if (sp && space) continue;
        if (!began && n === start) { r.setStart(t, k); began = true; }
        if (began && n === end) { r.setEnd(t, k); return r; }
        n++; space = sp; last = t;
      }
    }
    if (!began || !last) return null;
    r.setEnd(last, last.data.length);
    return r;
  }
  let saidAt = -1;
  function say(i, start, end) {
    const w = frame && frame.contentWindow;
    const hl = w && w.CSS && w.CSS.highlights && w.Highlight ? w.CSS.highlights : null;
    if (i == null || i < 0) { if (hl) hl.delete("co-say"); if (saidAt >= 0) light(-1); saidAt = -1; return; }
    if (i !== saidAt || !lit) { light(i); saidAt = i; }
    if (!hl || !blocks[i] || start == null) return;
    const r = rangeIn(blocks[i].el, start, end);
    if (r) hl.set("co-say", new w.Highlight(r)); else hl.delete("co-say");
  }
  // Where an element of the clip is among the blocks: the block it's in
  // (or the first one in it), and its words' place in that block's text.
  function spotOfId(id) {
    const el = doc && doc.getElementById(id);
    if (!el) return null;
    let b = blocks.findIndex((x) => x.el === el || x.el.contains(el));
    if (b >= 0) {
      const o = spokenOffset(blocks[b].el, el, 0);
      return { b, o, l: Math.max(1, speechText(el).length) };
    }
    b = blocks.findIndex((x) => el.contains(x.el));
    return b >= 0 ? { b, o: 0, l: blocks[b].text.length } : null;
  }
  // The block a tap or selection is in, for Play from here: { index, offset }.
  const blockCount = () => blocks.length;

  // Where a selection starts, for "Read from here": its block, how far
  // into the block's text, and where it is on screen (the frame's own
  // coordinates).
  function selectionSpot() {
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) return null;
    const r = sel.getRangeAt(0);
    const at = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    if (!at || at.closest(SKIP)) return null;
    const box = r.getBoundingClientRect();
    // Started at an element's edge: the child it starts before.
    const inside = r.startContainer.nodeType === 1 && r.startContainer.childNodes[r.startOffset];
    return { node: inside || r.startContainer, nodeOffset: inside ? 0 : r.startOffset,
      word: sel.toString().trim().split(/\s+/)[0], top: box.top, bottom: box.bottom, left: box.left, right: box.right };
  }
  // The text under a point (the frame's own coordinates), for a double
  // tap while Narrate plays: the same shape as selectionSpot, from the
  // start of its sentence. Not in what Narrate skips or a closed cut.
  function pointSpot(x, y) {
    if (!doc) return null;
    let node = null, off = 0;
    if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(x, y);
      if (r) { node = r.startContainer; off = r.startOffset; }
    } else if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(x, y);
      if (p) { node = p.offsetNode; off = p.offset; }
    }
    if (!node || node.nodeType !== 3 || !node.parentElement) return null;
    const at = node.parentElement;
    if (!at.closest(BLOCKS + ", .co-run") || at.closest(SKIP) || at.closest(".co-flt:not(.co-flt-open), .co-flt-cut:not(.co-flt-open)")) return null;
    const box = at.getBoundingClientRect();
    return { node, nodeOffset: off, word: "", sentence: true, top: box.top, bottom: box.bottom, left: box.left, right: box.right };
  }
  // Android's WebView can leave its Copy and Share bar up after a script
  // clears the selection (1.7.1): taking focus out of the frame ends it.
  function clearSelection() {
    const sel = doc && doc.getSelection();
    if (sel) sel.removeAllRanges();
    if (frame && document.activeElement === frame) frame.blur();
  }

  // ---- Highlights (1.7.0) ----
  // A highlight is kept by the text blocks it starts and ends in (spot's
  // anchors, the same at any width or type size), where in each block's
  // text, and its words: a clip saved again whose blocks moved finds it
  // by its words instead. A block's text leaves out what this file adds
  // (the "Image loads when you're online" placeholders), so it's the same
  // online and off.
  const ADDED = ".co-placeholder, .co-full, .co-spent, .co-tr";
  function textNodes(el) {
    const out = [];
    const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) if (!t.parentElement.closest(ADDED)) out.push(t);
    return out;
  }
  const blockText = (el) => textNodes(el).map((t) => t.data).join("");
  const words = (s) => s.replace(/\s+/g, " ").trim();
  // How far into a block's text a range boundary is.
  function offsetIn(el, node, off) {
    const at = doc.createRange();
    at.setStart(node, off);
    let n = 0;
    for (const t of textNodes(el)) {
      if (t === node) return n + off;
      if (at.comparePoint(t, 0) >= 0) return n;
      n += t.length;
    }
    return n;
  }
  const marked = () => (doc ? [...doc.querySelectorAll("mark.co-mark")] : []);
  // Highlights have a list of text blocks of their own (1.7.1): the leaf
  // blocks, plus the loose runs of text wrapLoose wraps (a post's lines
  // between <br>s, text beside a nested list), which have no block of
  // their own and so couldn't be highlighted in 1.7.0. Spot keeps its
  // anchors, so places already kept don't move.
  let spans = [];
  function markBlocks() {
    if (!spans.length && doc) {
      wrapLoose();
      spans = [...doc.body.querySelectorAll(BLOCKS + ", .co-run")].filter((el) => !el.closest(SKIP) && !el.querySelector(BLOCKS));
    }
    return spans;
  }
  const textAnchors = () => markBlocks().map((el, i) => ({ el, i }));

  // The highlights a selection touches (1.7.1), and whether every word in
  // it is highlighted already, when the button under it removes instead.
  function selectionMarks() {
    const onPages = layers.size ? printedSelectionMarks() : null;
    if (onPages) return onPages;
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return { ids: [], all: false };
    const r = sel.getRangeAt(0);
    const top = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentNode;
    const ids = new Set();
    let all = true;
    const walk = doc.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!r.intersectsNode(t) || t.parentElement.closest(ADDED)) continue;
      const a = t === r.startContainer ? r.startOffset : 0, b = t === r.endContainer ? r.endOffset : t.length;
      if (!t.data.slice(a, b).trim()) continue;
      const mk = t.parentElement.closest("mark.co-mark");
      if (mk) ids.add(mk.dataset.mark); else all = false;
    }
    return { ids: [...ids], all: all && ids.size > 0 };
  }

  // The selected words and where they are, for Translate and Look up (1.8.0).
  function selectionText() {
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = words(sel.toString());
    if (!text) return null;
    const b = sel.getRangeAt(0).getBoundingClientRect();
    return { text, box: { top: b.top, bottom: b.bottom, left: b.left, right: b.right } };
  }

  // The sentence the selection sits in (2026-11, for Anki's cards): its
  // block's text out to the nearest sentence ends, "" when it can't be found.
  function selectionContext() {
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
    let n = sel.getRangeAt(0).startContainer;
    n = n.nodeType === 1 ? n : n.parentElement;
    const block = n && n.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6, td, dd, div");
    if (!block) return "";
    const full = words(block.textContent), picked = words(sel.toString());
    const at = picked ? full.indexOf(picked) : -1;
    if (at < 0) return "";
    const before = full.slice(0, at), after = full.slice(at + picked.length);
    const head = before.match(/^[sS]*[.!?…]["'”’)]]*s/);
    const tail = /[.!?…]["'”’)]]*(?=s|$)/.exec(after);
    const out = (head ? before.slice(head[0].length) : before) + picked + (tail ? after.slice(0, tail.index + tail[0].length) : after);
    return out.length > 400 ? "" : out.trim();
  }

  // The selection as a highlight to keep: { block, start, endBlock, end, text }.
  function selectionMark() {
    const onPages = layers.size ? printedSelection(true) : null;
    if (onPages) return onPages;
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !words(sel.toString())) return null;
    const r = sel.getRangeAt(0);
    const hit = textAnchors().filter((a) => r.intersectsNode(a.el) && blockText(a.el).trim());
    if (!hit.length) return null;
    const first = hit[0], last = hit[hit.length - 1];
    let start = first.el.contains(r.startContainer) ? offsetIn(first.el, r.startContainer, r.startOffset) : 0;
    let end = last.el.contains(r.endContainer) ? offsetIn(last.el, r.endContainer, r.endOffset) : blockText(last.el).length;
    // Out to whole words, as a pen would go.
    const word = /[\p{L}\p{N}'’-]/u;
    const a = blockText(first.el), z = blockText(last.el);
    while (start > 0 && word.test(a[start - 1]) && word.test(a[start] || "")) start--;
    while (end < z.length && end > 0 && word.test(z[end]) && word.test(z[end - 1])) end++;
    const m = { block: first.i, start, endBlock: last.i, end };
    m.text = textOf(m);
    const box = r.getBoundingClientRect();
    m.box = { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    return m.text ? m : null;
  }
  function textOf(m) {
    const parts = [];
    for (let i = m.block; i <= m.endBlock; i++) {
      const el = markBlocks()[i];
      if (!el) continue;
      const t = blockText(el);
      parts.push(t.slice(i === m.block ? m.start : 0, i === m.endBlock ? m.end : t.length));
    }
    return words(parts.join(" "));
  }
  // Where a kept highlight is in this copy of the clip, or null.
  function locate(m) {
    const list = markBlocks();
    if (list[m.block] && list[m.endBlock] && m.endBlock >= m.block && textOf(m) === m.text) return m;
    for (const a of textAnchors()) {
      const t = blockText(a.el);
      const flat = t.replace(/\s/g, " ");
      const at = flat.indexOf(m.text);
      if (at >= 0 && !/\s\s/.test(t.slice(at, at + m.text.length))) return { block: a.i, start: at, endBlock: a.i, end: at + m.text.length };
    }
    return looseLocate(m);
  }
  // A last try (Recover): the words alone, across blocks and past doubled
  // spaces, taken only when they are in the clip exactly once.
  function looseLocate(m) {
    if (!m.text) return null;
    let flat = "";
    const from = [];
    markBlocks().forEach((el, i) => {
      const t = blockText(el);
      for (let k = 0; k < t.length; k++) {
        const space = /\s/.test(t[k]);
        if (space && (!flat || flat.endsWith(" "))) continue;
        flat += space ? " " : t[k];
        from.push([i, k]);
      }
      if (flat && !flat.endsWith(" ")) { flat += " "; from.push([i, t.length]); }
    });
    const at = flat.indexOf(m.text);
    if (at < 0 || flat.indexOf(m.text, at + 1) >= 0) return null;
    const a = from[at], b = from[at + m.text.length - 1];
    return { block: a[0], start: a[1], endBlock: b[0], end: b[1] + 1 };
  }
  // How each of a clip's highlights sits in its saved HTML, without opening
  // it (Recover): { marks: [{ id, state }], blocks }, a state "ok", "moved"
  // (found elsewhere, `at` says where) or "lost".
  function locateIn(html, marks) {
    const was = { doc, spans };
    try {
      doc = new DOMParser().parseFromString(html, "text/html");
      spans = [];
      const out = (marks || []).map((m) => {
        const list = markBlocks();
        if (list[m.block] && list[m.endBlock] && m.endBlock >= m.block && textOf(m) === m.text) return { id: m.id, state: "ok" };
        const at = locate(m);
        return at ? { id: m.id, state: "moved", at } : { id: m.id, state: "lost" };
      });
      // `blocks`: how many places a drawing can be anchored to (Draw's blocks).
      return { marks: out, blocks: anchorsIn(doc).length };
    } finally {
      doc = was.doc;
      spans = was.spans;
    }
  }
  function unpaint() {
    const parents = new Set();
    for (const mk of marked()) { parents.add(mk.parentNode); mk.replaceWith(...mk.childNodes); }
    for (const p of parents) p.normalize();
  }
  // Paints the clip's highlights; returns the ids it found a place for.
  function paintMarks(list) {
    if (!doc) return [];
    // A PDF's printed pages: every highlight counts as found, as most of
    // its pages aren't drawn yet; each paints as its page is.
    if (doc.querySelector(".co-printed")) {
      printedMarks = (list || []).slice();
      paintPage(null);
      return printedMarks.map((m) => m.id);
    }
    unpaint();
    const found = [];
    for (const m of list || []) {
      const at = locate(m);
      if (!at) continue;
      found.push(m.id);
      for (let i = at.block; i <= at.endBlock; i++) {
        const el = markBlocks()[i];
        if (!el) continue;
        const s = i === at.block ? at.start : 0, e = i === at.endBlock ? at.end : Infinity;
        let n = 0;
        const cuts = [];
        for (const t of textNodes(el)) {
          const a = Math.max(s, n), b = Math.min(e, n + t.length);
          if (b > a && t.data.slice(a - n, b - n).trim()) cuts.push([t, a - n, b - n]);
          n += t.length;
        }
        for (const [t, a, b] of cuts) {
          let piece = t;
          if (a > 0) piece = piece.splitText(a);
          if (b - a < piece.length) piece.splitText(b - a);
          const mk = doc.createElement("mark");
          mk.className = "co-mark" + (m.color ? " co-c-" + m.color : "") + (m.note ? " co-noted" : "");
          mk.dataset.mark = m.id;
          piece.before(mk);
          mk.append(piece);
        }
      }
    }
    return found;
  }
  // ---- Words over a PDF's printed pages (1.56.0) ----
  // A PDF read from its file shows its pages as pictures. Each drawn page
  // gets a layer of its words, where they sit on it, in see-through type
  // (files.js asks pdf.js for them as the page is drawn), so they can be
  // selected and highlighted. The layers sit at the end of the pages'
  // row, in page order, each placed over its picture by placeText: a
  // wrapper round the picture would break everything that walks
  // `.co-comic > img` (the page rail, Pages, zoom). A highlight on them
  // is kept by page, where in the page's words, and boxes on the page as
  // fractions of it, so it paints again at any zoom or width.
  const layers = new Map();
  let measure = null, printedMarks = [];
  const pageImg = (n) => (doc ? doc.querySelector('.co-comic > img[data-page="' + n + '"]') : null);
  const layerAt = (node) => { const e = node && (node.nodeType === 1 ? node : node.parentElement); return (e && e.closest && e.closest(".co-tl")) || null; };
  const hasText = (n) => layers.has(Number(n));
  // Whether the page shows two pieces apart, so the words a selection
  // gives don't run together. A highlight's place counts these spaces.
  const apart = (it, next, aspect) => !!next && !/\s$/.test(it.s) && !/^\s/.test(next.s) && (it.eol || Math.abs(next.y - it.y) > it.h * 0.5 || next.x - (it.x + it.w) > it.h * 0.18 / aspect);
  // A page's words as its layer has them, for a page with no layer yet.
  function pageText(items, size) {
    const aspect = size ? size[0] / size[1] : 3 / 4;
    return items.map((it, i) => it.s + (apart(it, items[i + 1], aspect) ? " " : "")).join("");
  }
  // How far under its box's top a kind of type stands, in its own size.
  const stands = new Map();
  function standOf(kind) {
    if (!stands.has(kind)) {
      const m = measure.measureText("x"), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
      stands.set(kind, up > 0 && down >= 0 ? (1 + (up - down) / 100) / 2 : 0.85);
    }
    return stands.get(kind);
  }
  function textLayer(n, items) {
    n = Number(n);
    const root = doc && doc.querySelector(".co-printed");
    const img = pageImg(n);
    if (!root || !img || !items || !items.length) return;
    dropText(n);
    const aspect = (Number(img.getAttribute("width")) || 3) / (Number(img.getAttribute("height")) || 4);
    if (!measure) measure = document.createElement("canvas").getContext("2d");
    const layer = doc.createElement("div");
    layer.className = "co-tl";
    layer.dataset.page = String(n);
    layer.setAttribute("aria-label", i18n.t("Page {n}", { n }));
    const pct = (v) => (Math.round(v * 100000) / 1000) + "%";
    for (const [i, it] of items.entries()) {
      const span = doc.createElement("span");
      span.textContent = it.s;
      if (it.rtl) span.setAttribute("dir", "rtl");
      span.style.left = pct(it.x);
      // The kind of type the page has, standing on the page's own line
      // (2026-12): with another's widths and height a highlight sat too high
      // and stopped short of its last letter.
      const kind = it.f || "sans-serif";
      measure.font = "100px " + kind;
      if (it.f) span.style.fontFamily = kind;
      span.style.top = pct(it.y + it.h * (1 - standOf(kind)));
      span.style.fontSize = "calc(" + (Math.round(it.h * 100000) / 1000) + "cqh)";
      // Stretched to the item's width on the page, the way pdf.js lays
      // its own text over a page; the ratio holds at any size.
      const natural = measure.measureText(it.s).width / 100;
      if (natural > 0 && it.h > 0) span.style.transform = "scaleX(" + (Math.round((it.w * aspect) / (natural * it.h) * 1000) / 1000) + ")";
      layer.append(span);
      if (apart(it, items[i + 1], aspect)) layer.append(" ");
    }
    // In page order, so a selection from one page to the next runs on.
    const after = [...root.querySelectorAll(":scope > .co-tl")].find((l) => Number(l.dataset.page) > n);
    root.insertBefore(layer, after || null);
    layers.set(n, layer);
    placeText(layer);
    paintPage(n);
    paintFinds(n);
  }
  // One page's words, or every page's with no number.
  function dropText(n) {
    if (n == null) { for (const k of [...layers.keys()]) dropText(k); return; }
    const l = layers.get(Number(n));
    if (l) l.remove();
    layers.delete(Number(n));
  }
  // Each layer over its picture, wherever the layout put it (zoom, two
  // side by side, Pages). Only the pages near the screen have one.
  function placeText(only) {
    for (const l of only ? [only] : layers.values()) {
      const img = pageImg(l.dataset.page);
      if (!img) { dropText(l.dataset.page); continue; }
      const b = pageBox(img);
      l.style.left = b.left + "px";
      l.style.top = b.top + "px";
      l.style.width = b.width + "px";
      l.style.height = b.height + "px";
    }
    if (!only && inkHook) inkHook.place();
  }
  // Where a page is drawn within its picture's box. In Pages a page is
  // fitted into its box (object-fit: contain) and pushed to one side of
  // it: a layer goes over the page drawn.
  function pageBox(img) {
    const bw = img.offsetWidth, bh = img.offsetHeight;
    const nw = Number(img.getAttribute("width")) || bw, nh = Number(img.getAttribute("height")) || bh;
    const k = picsPaged() && nw && nh ? Math.min(bw / nw, bh / nh) : 0;
    const w = k ? nw * k : bw, h = k ? nh * k : bh;
    const side = (img.style.objectPosition || "center").split(" ")[0];
    const dx = side === "left" ? 0 : side === "right" ? bw - w : (bw - w) / 2;
    return { left: img.offsetLeft + dx, top: img.offsetTop + (bh - h) / 2, width: w, height: h };
  }
  // Drawing on a clip's words and pictures (ink.js, 2026-11): block n is
  // anchors[n - 1], the numbering highlights use, so a drawing stays with
  // its paragraph at any width or type size. A block's layer runs the width
  // of the text and halfway to the blocks above and below, so the layers
  // tile the clip and a stroke in a gap still has a home.
  function inkRoot() {
    if (!doc) return null;
    let r = doc.querySelector(":scope > body > .co-inkroot");
    if (!r) { r = doc.createElement("div"); r.className = "co-inkroot"; doc.body.append(r); }
    return r;
  }
  const inkBlock = (n) => anchors[Number(n) - 1] || null;
  const inkBlocks = () => anchors.length;
  const shownRect = (el) => { const r = el && el.getBoundingClientRect(); return r && (r.width || r.height) ? r : null; };
  function inkBlockBox(n) {
    n = Number(n);
    const el = anchors[n - 1], root = inkRoot(), r = shownRect(el);
    if (!r || !root) return null;
    const o = root.getBoundingClientRect(), cs = doc.defaultView.getComputedStyle(doc.body), b = doc.body.getBoundingClientRect();
    const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    // In Pages the text runs in columns: the column the block is in.
    const paged = isPaged();
    const left = paged ? r.left : b.left + padL, width = paged ? r.width : Math.max(r.width, b.width - padL - padR);
    const sameCol = (q) => q && Math.abs(q.left - r.left) < width * 0.5;
    let pr = null, nx = null;
    for (let i = n - 2; i >= 0 && !pr; i--) pr = shownRect(anchors[i]);
    for (let i = n; i < anchors.length && !nx; i++) nx = shownRect(anchors[i]);
    const top = sameCol(pr) && pr.bottom <= r.top ? (pr.bottom + r.top) / 2 : r.top - 12;
    const bottom = sameCol(nx) && nx.top >= r.bottom ? (r.bottom + nx.top) / 2 : r.bottom + 12;
    return { left: left - o.left, top: top - o.top, width, height: bottom - top };
  }
  // The block whose layer is at a point in the frame (client y), or 0.
  function inkBlockAt(y) {
    let lo = 0, hi = anchors.length - 1, best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, r = shownRect(anchors[mid]);
      if (!r) { lo = mid + 1; continue; }
      if (r.bottom < y) lo = mid + 1; else { best = mid + 1; hi = mid - 1; }
    }
    return best;
  }
  // The block numbers on screen now, give or take a screen either way.
  function inkBlocksNear() {
    if (!doc || !anchors.length) return [];
    const h = doc.defaultView.innerHeight, w = doc.defaultView.innerWidth, out = [];
    const first = isPaged() ? 1 : Math.max(1, inkBlockAt(-h) - 1);
    for (let i = first - 1; i < anchors.length; i++) {
      const r = shownRect(anchors[i]);
      if (!r) continue;
      if (isPaged() ? (r.right < -w || r.left > 2 * w) : r.bottom < -h) continue;
      if (!isPaged() && r.top > 2 * h) break;
      out.push(i + 1);
    }
    return out;
  }
  // What a block is, for a list of drawings: its words, or a picture.
  function inkBlockWords(n) {
    const el = anchors[Number(n) - 1];
    if (!el) return null;
    if (el.tagName === "IMG") return { picture: true, text: "" };
    return { picture: false, text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 160) };
  }
  // Pen drawing over the pages (1.56.0, ink.js): told when a page gets or
  // loses its picture, and when the layers should be put in place.
  let inkHook = null;
  const pageShown = (n) => { if (inkHook) inkHook.show(Number(n)); };
  const pageGone = (n) => { if (inkHook) inkHook.hide(Number(n)); };
  const layerText = (l) => blockText(l);
  // Out to whole words, and a word broken over two lines put back
  // together as the text view has it (pdf.js blocksOf).
  const pdfWords = (s) => words(s).replace(/([a-zà-ɏ])- (?=[a-zà-ɏ])/g, "$1");
  // The selection on printed pages, as a highlight to keep:
  // { page, start, endPage, end, text, rects, box }.
  function printedSelection(widen) {
    const sel = doc && doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !layers.size) return null;
    const r = sel.getRangeAt(0);
    const hit = [...layers.values()].filter((l) => r.intersectsNode(l) && layerText(l).trim()).sort((a, b) => a.dataset.page - b.dataset.page);
    if (!hit.length) return null;
    const first = hit[0], last = hit[hit.length - 1];
    let start = first.contains(r.startContainer) ? offsetIn(first, r.startContainer, r.startOffset) : 0;
    let end = last.contains(r.endContainer) ? offsetIn(last, r.endContainer, r.endOffset) : layerText(last).length;
    const a = layerText(first), z = layerText(last);
    if (widen) {
      const word = /[\p{L}\p{N}'’-]/u;
      while (start > 0 && word.test(a[start - 1]) && word.test(a[start] || "")) start--;
      while (end < z.length && end > 0 && word.test(z[end]) && word.test(z[end - 1])) end++;
    }
    const m = { page: Number(first.dataset.page), start, endPage: Number(last.dataset.page), end };
    const parts = hit.map((l) => { const t = layerText(l); return t.slice(l === first ? start : 0, l === last ? end : t.length); });
    m.text = pdfWords(parts.join(" "));
    if (!m.text) return null;
    m.rects = rectsOf(hit, m);
    // Where the words are on screen: the spaces between pieces sit at a
    // layer's corner with no size, and are left out.
    const boxes = [...r.getClientRects()].filter((b) => b.width >= 1 && b.height >= 1);
    if (!boxes.length) return null;
    m.box = { top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)),
      left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) };
    return m;
  }
  // The boxes a stretch of a layer's words covers, as [page, x, y, w, h]
  // fractions of the page, one a line, at most 60.
  function rectsOf(list, m) {
    const out = [];
    for (const l of list) {
      const n = Number(l.dataset.page), t = layerText(l);
      const s = n === m.page ? m.start : 0, e = n === m.endPage ? m.end : t.length;
      const range = doc.createRange();
      const at = (off) => {
        let k = 0;
        for (const node of textNodes(l)) { if (off <= k + node.length) return [node, off - k]; k += node.length; }
        return null;
      };
      const a = at(s), b = at(e);
      if (!a || !b) continue;
      range.setStart(a[0], a[1]);
      range.setEnd(b[0], b[1]);
      const box = l.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const lines = [];
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        const x = (r.left - box.left) / box.width, y = (r.top - box.top) / box.height, w = r.width / box.width, h = r.height / box.height;
        const same = lines.find((q) => Math.abs(q[1] - y) < h * 0.5 && Math.abs(q[3] - h) < h * 0.5 && x <= q[0] + q[2] + h && x + w >= q[0] - h);
        if (same) {
          const x2 = Math.max(same[0] + same[2], x + w), y2 = Math.max(same[1] + same[3], y + h);
          same[0] = Math.min(same[0], x); same[1] = Math.min(same[1], y);
          same[2] = x2 - same[0]; same[3] = y2 - same[1];
        } else lines.push([x, y, w, h]);
      }
      for (const q of lines) out.push([n, ...q.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000)]);
    }
    return out.slice(0, 60);
  }
  // A highlight made in Show as text has no boxes: it's found on a page
  // shown now by its words.
  function findRects(text) {
    for (const l of layers.values()) {
      const t = layerText(l);
      // Letter by letter, any run of space read as one and a broken word
      // put together, with where each letter is in the layer's text.
      let flat = "";
      const map = [];
      for (let i = 0; i < t.length; i++) {
        if (/\s/.test(t[i])) { if (!flat.endsWith(" ")) { flat += " "; map.push(i); } continue; }
        if (t[i] === "-" && /[a-zà-ɏ]/.test(t[i - 1] || "") && /^\s+[a-zà-ɏ]/.test(t.slice(i + 1, i + 3))) { while (/\s/.test(t[i + 1] || "")) i++; continue; }
        flat += t[i];
        map.push(i);
      }
      const at = flat.indexOf(text);
      if (at < 0) continue;
      const n = Number(l.dataset.page);
      return rectsOf([l], { page: n, start: map[at], endPage: n, end: map[at + text.length - 1] + 1 });
    }
    return null;
  }
  // Where a highlight is on a page, from its words there: one kept before
  // 2026-12 has boxes that sit too high. null when they aren't its words,
  // and its own boxes are used.
  const bare = (s) => s.replace(/[\s-]+/g, "");
  function boxesOn(m, l) {
    const n = Number(l.dataset.page), t = layerText(l);
    const part = bare(t.slice(n === m.page ? m.start : 0, n === m.endPage ? m.end : t.length));
    if (!part || !bare(m.text || "").includes(part)) return null;
    const got = rectsOf([l], m);
    return got.length ? got : null;
  }
  // Paints the printed highlights that fall on page n (all when n is null).
  function paintPage(n) {
    for (const b of doc ? doc.querySelectorAll(n == null ? ".co-pm" : '.co-tl[data-page="' + n + '"] .co-pm') : []) b.remove();
    for (const m of printedMarks) {
      let rects = m.rects || (m.page ? null : findRects(m.text));
      if (m.page) {
        for (const [pg, l] of layers) {
          if (pg < m.page || pg > m.endPage || (n != null && pg !== n)) continue;
          const now = boxesOn(m, l);
          if (now) rects = [...(rects || []).filter((q) => q[0] !== pg), ...now];
        }
      }
      for (const [pg, x, y, w, h] of rects || []) {
        if (n != null && pg !== n) continue;
        const l = layers.get(pg);
        if (!l) continue;
        const mk = doc.createElement("mark");
        mk.className = "co-mark co-pm" + (m.color ? " co-c-" + m.color : "") + (m.note ? " co-noted" : "");
        mk.dataset.mark = m.id;
        mk.style.cssText = "left:" + x * 100 + "%;top:" + y * 100 + "%;width:" + w * 100 + "%;height:" + h * 100 + "%";
        l.prepend(mk);
      }
    }
  }
  // The printed highlight under a point on a page, if any.
  function printedMarkAt(x, y) {
    for (const mk of doc.querySelectorAll(".co-pm")) {
      const r = mk.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return mk.dataset.mark;
    }
    return null;
  }
  const beforeOrAt = (p1, o1, p2, o2) => p1 < p2 || (p1 === p2 && o1 <= o2);
  // The printed highlights a selection touches, and whether one holds all of it.
  function printedSelectionMarks() {
    const m = printedSelection(false);
    if (!m) return null;
    const on = printedMarks.filter((x) => x.page && !(beforeOrAt(x.endPage, x.end, m.page, m.start) || beforeOrAt(m.endPage, m.end, x.page, x.start)));
    const all = on.some((x) => beforeOrAt(x.page, x.start, m.page, m.start) && beforeOrAt(m.endPage, m.end, x.endPage, x.end));
    return { ids: on.map((x) => x.id), all };
  }

  // The other pages this clip links to (1.38.0), once each, in the
  // order they come: for saving them too. Its own address, links within
  // it and its next and previous links are left out, and so are a
  // wiki's pages about the wiki (Special:, Help:, a picture's page).
  const WIKI_META = /\/wiki\/(Special|Help|Talk|User|User_talk|File|Template|Template_talk|Category|Portal|Wikipedia|Draft|Module|MediaWiki):/i;
  function links(own) {
    if (!doc) return [];
    const seen = new Set(), out = [];
    const key = (u) => u.replace(/#.*$/, "").replace(/\/$/, "");
    if (own) seen.add(key(own));
    for (const a of doc.body.querySelectorAll("a[href]")) {
      if (a === nextLink || a === prevLink || a.closest(ADDED) || a.getAttribute("href").startsWith("#")) continue;
      const href = a.href;
      if (!/^https?:/.test(href) || WIKI_META.test(href)) continue;
      const k = key(href);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ href: href.replace(/#.*$/, ""), text: a.textContent.replace(/\s+/g, " ").trim() });
    }
    return out;
  }

  // A clip's translation (1.42.0): the text blocks highlights use, each
  // with a short print of its words, so a translation made for another
  // copy of the clip only lands where the words are the same.
  const print = (text) => text.length + ":" + text.slice(0, 40);
  function translatable() {
    if (!doc) return [];
    return markBlocks().map((el, i) => {
      const text = words(blockText(el));
      return { i, text, print: print(text) };
    }).filter((b) => /[\p{L}]/u.test(b.text));
  }
  // Each translated block gets its translation under its own words, left
  // out of highlights, places and Narrate like the other added parts.
  // `list` is [{ i, print, text }], or null to take them away.
  // mode "replace" hides each translated block's own words (1.42.1).
  function paintTranslation(list, lang, mode) {
    if (!doc) return 0;
    const at = isPaged() ? position() : null;
    for (const n of [...doc.querySelectorAll(".co-tr")]) n.remove();
    for (const n of [...doc.querySelectorAll(".co-trd")]) n.classList.remove("co-trd");
    doc.documentElement.classList.toggle("co-replace", mode === "replace" && !!(list && list.length));
    const all = markBlocks();
    let n = 0;
    for (const t of list || []) {
      const el = all[t.i];
      if (!el || !t.text || print(words(blockText(el))) !== t.print) continue;
      const tr = doc.createElement("span");
      tr.className = "co-tr";
      tr.setAttribute("dir", "auto");
      if (lang) tr.setAttribute("lang", lang);
      tr.textContent = t.text;
      el.append(tr);
      el.classList.add("co-trd");
      n++;
    }
    if (isPaged()) requestAnimationFrame(() => { if (isPaged()) relayout(at); });
    else if (chunks.length) requestAnimationFrame(guessHeights);
    return n;
  }

  // Scrolls (or turns) to a highlight; false when it isn't in the page.
  // On printed pages `page` is the highlight's page, to go to when it
  // isn't painted yet.
  function toMark(id, back, page) {
    if (doc && frame && doc.querySelector(".co-printed")) {
      const box = [...doc.querySelectorAll(".co-pm")].find((x) => x.dataset.mark === id);
      const img = box ? pageImg(box.closest(".co-tl").dataset.page) : page ? pageImg(page) : null;
      if (!img) return false;
      if (back && onJump) onJump(spot());
      if (isPaged()) { goPage(pageOf(img), true); return true; }
      const w = frame.contentWindow;
      const top = box ? box.getBoundingClientRect().top - 48 : img.getBoundingClientRect().top - 8;
      w.scrollTo(w.scrollX, Math.max(0, top + w.scrollY - (topSpace ? topSpace() : 0)));
      return true;
    }
    const mk = marked().find((x) => x.dataset.mark === id);
    if (!mk || !frame) return false;
    if (back && onJump) onJump(spot());
    if (isPaged()) { goPage(pageOf(mk), true); return true; }
    const w = frame.contentWindow;
    w.scrollTo(0, Math.max(0, mk.getBoundingClientRect().top + w.scrollY - (topSpace ? topSpace() : 0) - 48));
    return true;
  }

  // Whether the page is scrolling itself to follow the reading, which
  // shouldn't put the bars away.
  const following = () => Date.now() < followUntil;

  // Room at the top of the page for the reader bar, which floats over it,
  // and at the bottom for the line under it (1.1.0), so the end of a page
  // (its Next card) clears it.
  function applyTop() {
    // A PDF's printed pages go two side by side as the text does (1.5.0).
    if (doc) doc.documentElement.classList.toggle("co-spread", !!doc.querySelector(".co-printed") && twoUp(width()));
    if (doc && topSpace) doc.documentElement.style.setProperty("--co-top", topSpace() + "px");
    if (doc && bottomSpace) doc.documentElement.style.setProperty("--co-bottom", bottomSpace() + "px");
    if (isPaged()) relayout();
    placeText();
  }

  // ---- Pages ----

  const rtl = () => !!doc && getComputedStyle(doc.body).direction === "rtl";
  // The frame's real width, which a phone's isn't a whole number of px
  // (1080 px at 2.625x is 411.43), where innerWidth is. The columns repeat
  // at the real one, so stepping a page by innerWidth slid the text 0.4 px
  // further off each page: a margin growing as you went, and far in a long
  // clip (1.53.0).
  const width = () => doc.documentElement.getBoundingClientRect().width || frame.contentWindow.innerWidth;
  const pages = () => Math.max(1, Math.round(doc.documentElement.scrollWidth / width()));
  // While a turn runs, the page is the one it's going to, so quick taps add up.
  const page = () => (turning ? turning.to : Math.round(Math.abs(frame.contentWindow.scrollX) / width()));
  // The page an element starts on, from where it sits on screen now and
  // how far the frame has really scrolled (mid-turn, page() is the one
  // the turn is going to, so it can't be the base).
  // A zoom in Pages (pz) scales the row of pages, and with it every rect and
  // the row's width: the page is read with the zoom off for the moment, or a
  // jump from Page view went to the wrong screen and Draw kept only one of
  // two facing pages.
  function pageOf(el) {
    const zoomed = pz.s > 1 && doc.querySelector(".co-comic"), was = zoomed ? zoomed.style.transform : "";
    if (zoomed) zoomed.style.transform = "";
    const r = el.getBoundingClientRect(), w = width();
    const x = rtl() ? w - r.right : r.left;
    const n = Math.max(0, Math.min(pages() - 1, Math.floor((x + Math.abs(frame.contentWindow.scrollX) + 1) / w)));
    if (zoomed) zoomed.style.transform = was;
    return n;
  }
  // A turn runs on a spring of its own (1.11.0; an ease-out before): the
  // WebView's smooth scroll takes most of a second for a screen's width.
  // Critically damped, so the next page never overshoots into the one
  // after; quicker on a desktop. A flick hands it its speed (v, px/ms).
  let turning = null;
  // Pages with Draw on is locked to the screen shown (`lock`, a page number
  // from 0); only a turn changes it. -1: not set yet, it's the page in view.
  let lock = -1, pagedDrag = false;
  function goPage(n, now, v = 0) {
    const w = frame.contentWindow;
    // Out of a zoom, the layers (words, drawings and their margins) are put
    // back over the pages at 1, as endPz does.
    if (pz.s > 1) { resetPz(); placeText(); }
    const to = Math.max(0, Math.min(pages() - 1, n));
    lock = to;
    const x = to * width() * (rtl() ? -1 : 1);
    endTurn();
    if (now || C.motion.reduced()) { w.scrollTo(x, 0); return; }
    const k = matchMedia("(min-width: 1024px) and (pointer: fine)").matches ? 1000 : 800, c = 2 * Math.sqrt(k);
    let at = w.scrollX, speed = v * 1000, last = w.performance.now();
    const me = { to };
    const step = (t) => {
      if (turning !== me) return;
      let dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      for (; dt > 0; dt -= 1 / 240) { const h = Math.min(dt, 1 / 240); speed += (-k * (at - x) - c * speed) * h; at += speed * h; }
      if (Math.abs(at - x) < 2 && Math.abs(speed) < 60) { w.scrollTo(x, 0); endTurn(); return; }
      w.scrollTo(at, 0);
      me.raf = w.requestAnimationFrame(step);
    };
    me.raf = w.requestAnimationFrame(step);
    // A frame that isn't painted (a sheet over it) may never run the spring:
    // the turn must still end, on its page, or `turning` sticks and page()
    // counts from a page that was never reached.
    me.dog = setTimeout(() => { if (turning === me) { w.cancelAnimationFrame(me.raf); turning = null; w.scrollTo(x, 0); } }, 1000);
    turning = me;
  }
  function endTurn() {
    if (!turning) return;
    clearTimeout(turning.dog);
    frame.contentWindow.cancelAnimationFrame(turning.raf);
    turning = null;
  }
  // Whatever moved Pages off a page boundary (a stray scroll, a cut-off turn)
  // is put back on the nearest page.
  function realign() {
    if (!isPaged() || turning || pagedDrag || pz.s > 1 || !frame) return;
    const sx = Math.abs(frame.contentWindow.scrollX), at = Math.round(sx / width());
    if (Math.abs(sx - at * width()) > 1) goPage(at, true);
  }
  function turn(d, now) {
    if (!isPaged()) return false;
    const n = page() + d;
    if (n < 0 || n >= pages()) return false;
    goPage(n, now);
    return true;
  }
  // Which side of the screen the next page is on is the reading direction's.
  const turnSide = (side, now) => turn((side === "right") !== rtl() ? 1 : -1, now);
  // The printed pages on the locked screen (data-page numbers), or null
  // when this isn't a PDF or note in Pages.
  function lockedPages() {
    if (!doc || !picsPaged()) return null;
    if (lock < 0) lock = page();
    return printed().filter((img) => pageOf(img) === lock).map((img) => Number(img.getAttribute("data-page")));
  }

  // Two pages side by side on a wide window (1.5.0): "one", "two", or
  // "auto", which goes two-up from 1000 px.
  let spread = "auto";
  const twoUp = (w) => (spread === "two" ? w >= 640 : spread === "auto" ? w >= 1000 : false);
  function setSpread(v) {
    spread = v;
    if (doc) applyTop();
  }

  // Column sizes for this width: a column as wide as the reading measure
  // allows, centred, so a column and its gap are one screen. Two-up, each
  // half of the screen is laid out the same way.
  function relayout(at) {
    if (comic) { picsLayout(at); return; }
    const root = doc.documentElement;
    const keep = at == null ? position() : at;
    const probe = doc.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--reader-measure, var(--measure));padding-inline:var(--reader-pad, 20px)";
    doc.body.append(probe);
    const measure = probe.getBoundingClientRect().width, pad = parseFloat(getComputedStyle(probe).paddingLeft) || 20;
    probe.remove();
    const w = width();
    const half = twoUp(w) ? w / 2 : w;
    // Two pages keep a margin of at least 40 px each side, so they read as two.
    const edge = half < w ? Math.max(pad, 40) : pad;
    const col = Math.floor(Math.min(measure - 2 * pad, half - 2 * edge));
    const side = (half - col) / 2;
    root.classList.toggle("co-two", half < w);
    root.style.setProperty("--co-col", col + "px");
    root.style.setProperty("--co-side", side + "px");
    root.style.setProperty("--co-gap", 2 * side + "px");
    // The last column ends short of a whole screen (no side after it), so
    // the last page couldn't be scrolled to and sat a side's width off.
    // A speck at the end of the last page makes the clip a whole number of
    // pages wide.
    const end = doc.getElementById("co-end") || doc.createElement("i");
    end.id = "co-end";
    end.style.cssText = "position:absolute;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none;left:auto;right:auto";
    end.style[rtl() ? "right" : "left"] = "0px";
    if (!end.parentNode) doc.body.append(end);
    const n = pages();
    end.style[rtl() ? "right" : "left"] = (n * w - 1) + "px";
    goPage(Math.round(keep * (n - 1)), true);
    drawGlow();
  }

  // A comic in Pages: its pages in a row, each as wide as a screen and
  // fitted into it. Two-up, a page is half a screen, its edge against the
  // spine; the cover and a two-page spread take the whole screen, a spread
  // starting on a new screen. On one screen a spread is two screens wide
  // with Wide pages on Split, so it's read in halves. Turning is the text's
  // own (goPage), so swipes, taps, keys and the volume keys all work.
  function picsLayout(at) {
    const root = doc.documentElement, w = width();
    // Each page keeps out from under the bars, as text pages do.
    const top = topSpace ? topSpace() : 0, bottom = bottomSpace ? bottomSpace() : 0;
    const h = Math.max(200, frame.contentWindow.innerHeight - top - bottom);
    const keepImg = at == null ? printed().find((img) => pageOf(img) === page()) : null;
    const keep = at == null ? position() : at;
    const two = twoUp(w), unit = two ? w / 2 : w, back = picsDir === "rtl";
    root.classList.add("co-pics");
    root.classList.toggle("co-two", two);
    let pos = 0;
    for (const [i, img] of printed().entries()) {
      const nw = img.naturalWidth || Number(img.getAttribute("width")) || 2;
      const nh = img.naturalHeight || Number(img.getAttribute("height")) || 3;
      const wide = nw > nh * 1.15;
      img.dataset.coWide = wide ? "1" : "";
      let span = 1, skip = 0, hug = "center";
      if (two) {
        if (i === 0 || wide) { span = 2; skip = pos % 2; }
        else hug = (pos % 2 === 0) !== back ? "right" : "left";
      } else if (wide && wideMode === "split") span = 2;
      img.style.marginInlineStart = skip ? unit + "px" : "";
      img.style.width = span * unit + "px";
      img.style.height = h + "px";
      img.style.objectPosition = hug + " center";
      pos += skip + span;
    }
    const per = two ? 2 : 1;
    root.style.setProperty("--co-tail", ((per - pos % per) % per) * unit + "px");
    root.style.setProperty("--co-screen", w + "px");
    placeText();
    if (keepImg) goPage(pageOf(keepImg), true);
    else goPage(Math.round(keep * (pages() - 1)), true);
  }
  // A page whose size wasn't known until it loaded lays the row out again
  // only when it turns out to be a spread.
  function picsLoaded(e) {
    const img = e.target;
    if (!picsPaged() || !img || img.tagName !== "IMG" || !img.closest(".co-comic")) return;
    if ((img.naturalWidth > img.naturalHeight * 1.15) !== (img.dataset.coWide === "1")) picsLayout();
  }
  function setPicsDir(v) {
    v = v === "rtl" ? "rtl" : "ltr";
    if (v === picsDir) return;
    picsDir = v;
    if (doc && comic) picsDirApply();
  }
  function picsDirApply() {
    const at = picsPaged() ? position() : null;
    if (picsPaged()) doc.body.setAttribute("dir", picsDir); else doc.body.removeAttribute("dir");
    if (at != null) picsLayout(at);
  }
  function setWide(v) {
    wideMode = v === "whole" ? "whole" : "split";
    if (picsPaged()) picsLayout();
  }

  // ---- Zoom on an image chapter (1.2.2) ----
  // Printed pages and panels zoom in place, as in a PDF viewer: a pinch
  // scales the chapter under the fingers and, once the fingers lift, the
  // chapter is laid out at that width, so a pan is the page's own scroll,
  // and the pages are drawn again at the new width (files.drawNear). A
  // double tap goes to 2.5x on that spot, or back; Ctrl and the wheel do
  // the same on a desktop.
  const ZOOM_MAX = 4;
  let zoom = 1, pinch = null;
  const comicRoot = () => (doc && comic && !paged ? doc.querySelector(".co-comic") : null);
  // The chapter's top left corner in the page's own coordinates, with any
  // transform taken off it first.
  function origin(root) {
    const w = frame.contentWindow;
    root.style.transform = "";
    const r = root.getBoundingClientRect();
    return { x: r.left + w.scrollX, y: r.top + w.scrollY, w };
  }
  // The page or panel under screen point (x, y), and where on it as
  // fractions of its size: what a zoom keeps under the fingers. Working
  // from the page, not from the chapter's corner, keeps the gaps between
  // a PDF's pages from moving the spot further off the deeper you are.
  function pageAt(root, x, y) {
    const hit = doc.elementFromPoint(x, y);
    const el = hit && hit.closest && (hit.closest("img, .co-placeholder") || (layerAt(hit) && pageImg(layerAt(hit).dataset.page)));
    if (!el || !root.contains(el)) return null;
    const r = el.getBoundingClientRect();
    return r.width && r.height ? { el, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height } : null;
  }
  // Lays the chapter out at `s` times its width, keeping the spot `at`
  // (pageAt) under screen point (mx, my); without one, the content that
  // was at page point (px, py).
  function setZoom(s, mx, my, px, py, at) {
    const root = comicRoot();
    if (!root) return;
    const { x: ox, y: oy, w } = origin(root);
    root.style.transformOrigin = "";
    root.style.willChange = "";
    if (px == null) { px = w.scrollX + mx; py = w.scrollY + my; at = at || pageAt(root, mx, my); }
    s = Math.min(ZOOM_MAX, Math.max(1, s));
    if (s < 1.05) s = 1;
    const base = root.offsetWidth / zoom;
    const q = s / zoom;
    zoom = s;
    root.style.width = s === 1 ? "" : Math.round(base * s) + "px";
    root.style.setProperty("--co-zoom", String(s));
    if (at && at.el.isConnected) {
      const r = at.el.getBoundingClientRect();
      w.scrollTo(w.scrollX + r.left + at.fx * r.width - mx, w.scrollY + r.top + at.fy * r.height - my);
    } else w.scrollTo(ox + (px - ox) * q - mx, oy + (py - oy) * q - my);
    placeText();
  }
  // Zoom in Pages while Draw is on (the viewer can't be drawn in): the whole
  // row is scaled about the screen's centre and shifted, kept so the page in
  // view still covers the screen. Layers follow, as they read their own rects.
  let pz = { s: 1, x: 0, y: 0 }, pzPinch = null, pzPan = null;
  const inking = () => !!doc && doc.documentElement.hasAttribute("data-co-inking");
  const drawingNow = () => !!(inkHook && inkHook.drawing && inkHook.drawing());
  // The locked page's rect on screen at zoom 1.
  let pzBox = null;
  function applyPz() {
    const root = doc && doc.querySelector(".co-comic");
    if (!root) return;
    // Only the transform goes at 1: the origin is the locked page's middle, set
    // at the start of the gesture (resetPz clears it).
    if (pz.s === 1 || !pzBox) { root.style.transform = ""; return; }
    const w = frame.contentWindow, b = pzBox, s = pz.s;
    // The page's edges never come in from the screen's (or, when it's the
    // smaller, never go out): the zoom can't show what's beside it.
    const bound = (lo, hi, c, len, v) => {
      const a = -c - s * (lo - c), z = len - c - s * (hi - c);
      return Math.max(Math.min(a, z), Math.min(Math.max(a, z), v));
    };
    const cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2;
    const rx = pz.x, ry = pz.y;
    pz.x = bound(b.l, b.r, cx, w.innerWidth, rx);
    pz.y = bound(b.t, b.b, cy, w.innerHeight, ry);
    pz.pushX = rx - pz.x;
    root.style.transform = "translate(" + pz.x + "px," + pz.y + "px) scale(" + s + ")";
  }
  // At the start of a gesture: the locked page's rect, the origin of the
  // scale (its middle), and every other page out of sight while zoomed.
  function setPzOrigin() {
    const root = doc.querySelector(".co-comic"), w = frame.contentWindow;
    root.style.transform = "";
    const r = root.getBoundingClientRect(), keep = new Set(lockedPages() || []);
    let l = Infinity, t = Infinity, rt = -Infinity, bt = -Infinity;
    for (const img of printed()) {
      if (!keep.has(Number(img.getAttribute("data-page")))) continue;
      const q = img.getBoundingClientRect(), k = pageBox(img);
      const left = q.left + (k.left - img.offsetLeft), top = q.top + (k.top - img.offsetTop);
      l = Math.min(l, left); t = Math.min(t, top); rt = Math.max(rt, left + k.width); bt = Math.max(bt, top + k.height);
    }
    pzBox = isFinite(l) ? { l, t, r: rt, b: bt } : { l: 0, t: 0, r: w.innerWidth, b: w.innerHeight };
    root.style.transformOrigin = ((pzBox.l + pzBox.r) / 2 - r.left) + "px " + ((pzBox.t + pzBox.b) / 2 - r.top) + "px";
    root.style.willChange = "transform";
    doc.documentElement.classList.add("co-zoomed");
    for (const el of doc.querySelectorAll(".co-comic > [data-page]")) el.toggleAttribute("data-co-lock", keep.has(Number(el.getAttribute("data-page"))));
    applyPz();
  }
  // Fingers up: a zoom near 1 goes back to 1; the pages are drawn at the new size.
  function endPz() {
    const root = doc && doc.querySelector(".co-comic");
    if (pz.s < 1.05) { resetPz(); placeText(); if (C.files && C.files.drawNear && frame) C.files.drawNear(frame); return; }
    applyPz();
    if (root) root.style.willChange = "";
    placeText();
    if (C.files && C.files.drawNear && frame) C.files.drawNear(frame);
  }
  function resetPz() {
    pz = { s: 1, x: 0, y: 0 };
    pzPinch = null;
    pzPan = null;
    pzBox = null;
    const root = doc && doc.querySelector(".co-comic");
    if (root) { root.style.transform = ""; root.style.transformOrigin = ""; root.style.willChange = ""; }
    if (doc) {
      doc.documentElement.classList.remove("co-zoomed");
      for (const el of doc.querySelectorAll("[data-co-lock]")) el.removeAttribute("data-co-lock");
    }
  }
  function zoomInput() {
    // Pages with Draw on stays on its screen: whatever moved the frame
    // (a pinch, a leftover drag) is put back unless a turn is under way.
    doc.defaultView.addEventListener("scroll", () => {
      if (!picsPaged() || !inking() || turning || pagedDrag || !frame) return;
      const w = frame.contentWindow, x = lock * width() * (rtl() ? -1 : 1);
      if (lock >= 0 && Math.abs(w.scrollX - x) > 1) w.scrollTo(x, w.scrollY);
    }, { passive: true });
    doc.addEventListener("touchstart", (e) => {
      // Draw on in Pages: a pinch zooms the page where it is. A pen, or a
      // palm beside it, is not a pinch.
      if (picsPaged() && inking()) {
        if (e.touches.length === 2) {
          const [a, b] = e.touches;
          if (a.touchType === "stylus" || b.touchType === "stylus" || (inkHook && inkHook.penDown && inkHook.penDown())) { pzPan = null; return; }
          setPzOrigin();
          pzPinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, from: pz.s, x0: pz.x, y0: pz.y, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, cx: 0, cy: 0, ratio: 1, push: 0 };
          pzPinch.cx = pzPinch.mx; pzPinch.cy = pzPinch.my;
          pzPan = null;
          if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; }
          e.preventDefault();
          return;
        }
        pzPinch = null;
        pzPan = e.touches.length === 1 && pz.s > 1 && !e.defaultPrevented && !drawingNow() ? { x: e.touches[0].clientX, y: e.touches[0].clientY, x0: pz.x, y0: pz.y } : null;
        return;
      }
      // In Pages the page is opened in the viewer to zoom, as a double tap does.
      if (e.touches.length === 2 && picsPaged()) {
        const [a, b] = e.touches;
        const img = picsAt((a.clientX + b.clientX) / 2);
        if (img && onImage) { e.preventDefault(); onImage(imageInfo(img)); }
        return;
      }
      if (e.touches.length !== 2 || !comicRoot()) { if (e.touches.length !== 2) pinch = null; return; }
      const root = comicRoot();
      const [a, b] = e.touches;
      const { x: ox, y: oy, w } = origin(root);
      const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
      pinch = { root, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), from: zoom, s: zoom, mx, my, x: mx, y: my,
        px: w.scrollX + mx, py: w.scrollY + my, ox, oy, sx: w.scrollX, sy: w.scrollY, at: pageAt(root, mx, my) };
      root.style.transformOrigin = (pinch.px - ox) + "px " + (pinch.py - oy) + "px";
      // Its own layer while the fingers are down, so each move is the
      // compositor scaling what's drawn, not every page painted again
      // (and filtered, with Dark PDF pages) at the new size.
      root.style.willChange = "transform";
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; }
      e.preventDefault();
    }, { passive: false });
    doc.addEventListener("touchmove", (e) => {
      if (pzPinch && e.touches.length === 2) {
        const [a, b] = e.touches;
        const f = Math.min(ZOOM_MAX, Math.max(1, pzPinch.from * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pzPinch.d)) / pzPinch.from;
        const cx = (a.clientX + b.clientX) / 2, cy = (a.clientY + b.clientY) / 2, w = frame.contentWindow;
        // The spot under the fingers' start stays under their midpoint.
        pz.s = pzPinch.from * f;
        // About the scale's origin, the locked page's middle: the spot that was
        // under the fingers' start stays under their midpoint.
        const ox = (pzBox.l + pzBox.r) / 2, oy = (pzBox.t + pzBox.b) / 2;
        pz.x = (cx - ox) - f * (pzPinch.mx - ox - pzPinch.x0);
        pz.y = (cy - oy) - f * (pzPinch.my - oy - pzPinch.y0);
        pzPinch.cx = cx; pzPinch.cy = cy;
        pzPinch.ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pzPinch.d;
        applyPz();
        pzPinch.push = pz.pushX || 0;
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (pzPan && e.touches.length === 1 && !drawingNow()) {
        pz.x = pzPan.x0 + e.touches[0].clientX - pzPan.x;
        pz.y = pzPan.y0 + e.touches[0].clientY - pzPan.y;
        applyPz();
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (!pinch || e.touches.length !== 2) return;
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      pinch.s = Math.min(ZOOM_MAX, Math.max(1, pinch.from * d / pinch.d));
      pinch.x = (a.clientX + b.clientX) / 2;
      pinch.y = (a.clientY + b.clientY) / 2;
      // A first finger that was already scrolling keeps the page moving
      // (its moves can't be held back once a scroll starts): the scroll
      // since the pinch began is put back, so the spot stays under the fingers.
      const w = frame.contentWindow;
      pinch.root.style.transform = "translate(" + (pinch.x - pinch.mx + w.scrollX - pinch.sx) + "px," + (pinch.y - pinch.my + w.scrollY - pinch.sy) + "px) scale(" + (pinch.s / pinch.from) + ")";
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    const done = (e) => {
      if (pzPinch && e.touches.length < 2) {
        const g = pzPinch, dx = g.cx - g.mx, dy = g.cy - g.my;
        pzPinch = null;
        // Two fingers swept sideways turn the page: on the page as it is, the
        // sweep itself; zoomed, what the page's edge held back.
        const still = Math.abs(g.ratio - 1) < 0.15;
        const along = g.from === 1 && pz.s < 1.2 ? dx : g.push;
        if (still && Math.abs(along) > 60 && (g.from > 1 || Math.abs(along) > 1.5 * Math.abs(dy))) {
          const side = along < 0 ? "right" : "left";
          resetPz();
          if (turnSide(side)) { placeText(); return; }
        }
        endPz();
        return;
      }
      if (pzPan && e.touches.length === 0) { pzPan = null; endPz(); return; }
      if (!pinch || e.touches.length >= 2) return;
      const p = pinch;
      pinch = null;
      setZoom(p.s, p.x, p.y, p.px, p.py, p.at);
    };
    doc.addEventListener("touchend", done);
    doc.addEventListener("touchcancel", done);
    doc.addEventListener("wheel", (e) => {
      if (e.ctrlKey && picsPaged() && inking()) {
        e.preventDefault();
        const w = frame.contentWindow, f = Math.min(ZOOM_MAX, Math.max(1, pz.s * Math.exp(-e.deltaY / 300))) / pz.s;
        if (pz.s === 1) setPzOrigin();
        const ox = (pzBox.l + pzBox.r) / 2, oy = (pzBox.t + pzBox.b) / 2;
        pz.x = (e.clientX - ox) - f * (e.clientX - ox - pz.x);
        pz.y = (e.clientY - oy) - f * (e.clientY - oy - pz.y);
        pz.s *= f;
        applyPz();
        clearTimeout(pz.t);
        pz.t = setTimeout(endPz, 150);
        return;
      }
      if (!e.ctrlKey || !comicRoot()) return;
      e.preventDefault();
      setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
    }, { passive: false });
  }

  // Auto-scroll for an image chapter (1.49.0): glide(v, onEnd) moves the
  // page v pixels a second, glide(0) stops it. A finger on the page holds it
  // (to look back at a panel) and lifting lets it go on; onEnd() is told
  // once the bottom is reached, and the glide is over. A tap pauses it
  // (1.50.0, Daniel's ask) until another tap or a scroll of your own.
  let glideV = 0, glideEnd = null, glideRaf = 0, glideAt = 0, glideRest = 0, touching = 0, held = false;
  function glide(v, onEnd) {
    held = false;
    glideV = v > 0 && doc ? v : 0;
    glideEnd = glideV ? onEnd || null : null;
    cancelAnimationFrame(glideRaf);
    glideRaf = 0;
    glideRest = 0;
    if (!glideV) return;
    glideAt = performance.now();
    const step = (now) => {
      glideRaf = 0;
      if (!glideV || !doc || !frame) return;
      const dt = Math.min(0.25, (now - glideAt) / 1000);
      glideAt = now;
      const w = frame.contentWindow;
      if (!touching && !pinch && !held) {
        glideRest += glideV * dt;
        const whole = Math.floor(glideRest);
        if (whole) { glideRest -= whole; w.scrollBy(0, whole); }
        if (w.scrollY + w.innerHeight >= doc.documentElement.scrollHeight - 2) {
          const done = glideEnd;
          glideV = 0;
          glideEnd = null;
          if (done) done();
          return;
        }
      }
      glideRaf = requestAnimationFrame(step);
    };
    glideRaf = requestAnimationFrame(step);
  }
  function glideInput() {
    touching = 0;
    held = false;
    const down = (e) => { touching = e.touches.length; };
    doc.addEventListener("touchstart", down, { passive: true });
    doc.addEventListener("touchend", down, { passive: true });
    doc.addEventListener("touchcancel", () => { touching = 0; }, { passive: true });
    // A tap (finger or mouse, short and still) pauses or goes on; a drag
    // or the wheel, your own scroll, lets it go on.
    let tap = null;
    doc.addEventListener("pointerdown", (e) => {
      // A filter cut's ⋯ sign is its own tap, not a pause.
      const onSign = e.target.closest && e.target.closest(".co-flt-sign");
      tap = e.isPrimary && !onSign ? { x: e.clientX, y: e.clientY, at: performance.now(), moved: false } : null;
    }, { passive: true });
    doc.addEventListener("pointermove", (e) => {
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) tap.moved = true;
    }, { passive: true });
    // The page taking a finger over to scroll cancels the pointer: a drag.
    doc.addEventListener("pointercancel", () => { if (tap && glideV) held = false; tap = null; }, { passive: true });
    doc.addEventListener("pointerup", () => {
      const t = tap;
      tap = null;
      if (!t || !glideV || pinch) return;
      if (t.moved) held = false;
      else if (performance.now() - t.at < 350) held = !held;
    }, { passive: true });
    doc.addEventListener("wheel", (e) => { if (!e.ctrlKey) held = false; }, { passive: true });
  }

  // Hold at the end of a comic to go on (2026-11): scrolling down past the
  // bottom and holding for half a second opens the next chapter, the card's bar
  // filling as it goes. A touch drag or a wheel / trackpad stream; both
  // listeners are passive, so ordinary scrolling is untouched. onPullNext()
  // says whether Settings has it on.
  let onPullNext = null, pullDone = false, pullRaf = 0;
  const PULL_MS = 500, PULL_PX = 40, PULL_GAP = 250;
  function pullInput() {
    if (!comic) return;
    const w = frame.contentWindow, page = doc;
    const atEnd = () => w.scrollY + w.innerHeight >= page.documentElement.scrollHeight - 2;
    // Only while its own page is the open one: a page being left still gets
    // the wheel and the finger while the next one loads (doc is null then).
    const usable = () => !!(doc === page && onPullNext && onPullNext() && onNext && nextLink && !paged && !pullDone && !pinch);
    let from = 0, last = 0, edgeY = null;
    const paint = (v) => {
      if (!nextLink) return;
      nextLink.style.setProperty("--pull", String(v));
      nextLink.classList.toggle("co-pulling", v > 0);
    };
    const stop = () => { cancelAnimationFrame(pullRaf); pullRaf = 0; from = 0; edgeY = null; paint(0); };
    const tick = (now) => {
      pullRaf = 0;
      if (!from) return;
      if (doc !== page) { from = 0; return; }
      const v = Math.min(1, (now - from) / PULL_MS);
      paint(v);
      if (v >= 1) { pullDone = true; from = 0; onNext(); return; }
      if (now - last > PULL_GAP && last) { stop(); return; }
      pullRaf = requestAnimationFrame(tick);
    };
    // Touch: past the end by a drag up, then held there; lifting or moving
    // back cancels. `held` while the finger rests keeps the timer going.
    let ty = null, touchHold = false;
    doc.addEventListener("touchstart", (e) => { ty = e.touches.length === 1 ? e.touches[0].clientY : null; edgeY = null; touchHold = false; }, { passive: true });
    doc.addEventListener("touchmove", (e) => {
      if (e.touches.length !== 1 || ty == null || !usable()) { if (touchHold) { touchHold = false; stop(); } return; }
      const y = e.touches[0].clientY;
      if (!atEnd()) { edgeY = null; if (touchHold) { touchHold = false; stop(); } return; }
      if (edgeY == null) edgeY = y;
      if (!touchHold && edgeY - y > PULL_PX) {
        touchHold = true;
        from = performance.now();
        last = 0;
        pullRaf = requestAnimationFrame(tick);
      } else if (touchHold && y - (edgeY - PULL_PX) > 20) { touchHold = false; stop(); }
    }, { passive: true });
    const lift = () => { ty = null; if (touchHold) { touchHold = false; stop(); } edgeY = null; };
    doc.addEventListener("touchend", lift, { passive: true });
    doc.addEventListener("touchcancel", lift, { passive: true });
    // Wheel and trackpad: a stream of down-scrolls at the end; a gap or an
    // upward scroll cancels.
    doc.addEventListener("wheel", (e) => {
      if (e.ctrlKey) return;
      if (e.deltaY <= 0 || !usable() || !atEnd()) { if (from && !touchHold) stop(); return; }
      const now = performance.now();
      last = now;
      if (!from) { from = now; pullRaf = requestAnimationFrame(tick); }
    }, { passive: true });
  }

  // Brightness from the left edge (1.10.0): a touch that starts in the
  // left part of the page and goes up or down is the brightness, not a
  // scroll. onEdge: { start(), move(d) with d the change, -1 to 1, end() }.
  let onEdge = null, edging = false;
  // A touch that starts on a comment bubble is the bubble's (held, it is carried): the
  // reader's own swipes, page turns and brightness leave it alone.
  const onBubble = (e) => !!(e.target && e.target.closest && e.target.closest(".co-ink .note"));
  function edgeInput() {
    let e0 = null;
    doc.addEventListener("touchstart", (e) => {
      e0 = null;
      if (!onEdge || !onEdge.on() || e.touches.length !== 1 || pinch || onBubble(e)) return;
      const t = e.touches[0], w = frame.contentWindow;
      const x = onEdge.side && onEdge.side() === "right" ? w.innerWidth - t.clientX : t.clientX;
      if (x > Math.max(56, w.innerWidth * 0.18)) return;
      e0 = { x: t.clientX, y: t.clientY, on: false, h: w.innerHeight };
    }, { passive: true });
    doc.addEventListener("touchmove", (e) => {
      if (!e0) return;
      if (e.touches.length !== 1) { if (e0.on) onEdge.end(); e0 = null; return; }
      const t = e.touches[0], dx = t.clientX - e0.x, dy = t.clientY - e0.y;
      if (!e0.on) {
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) { e0 = null; return; }
        if (e.cancelable) e.preventDefault();
        if (Math.abs(dy) < 10) return;
        e0.on = edging = true;
        e0.y = t.clientY;
        if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; }
        onEdge.start();
        return;
      }
      if (e.cancelable) e.preventDefault();
      onEdge.move(-(t.clientY - e0.y) / (e0.h * 0.6));
    }, { passive: false });
    const end = () => { if (e0 && e0.on) onEdge.end(); e0 = null; edging = false; };
    doc.addEventListener("touchend", end);
    doc.addEventListener("touchcancel", end);
  }

  // A sideways swipe goes to the clip before or after in its collection
  // (Daniel's ask). In Scroll it's any clear sideways swipe on the text;
  // in Pages it's a turn past the first or the last page. It stays out of
  // the other gestures' way: not from the screen's edges (the phone's own
  // Back), not once the brightness swipe has the finger, not with two
  // fingers, a selection, a long press (selecting), Draw on, a zoomed
  // picture, or on anything that scrolls sideways (a table, code).
  // onSwipe: { on(), move(dx, d), end(dx, d, far) }, d 1 for the next clip.
  let onSwipe = null;
  const SWIPE_EDGE = 24;
  const swipeFree = () => !!onSwipe && onSwipe.on() && !pinch && zoom === 1 && pz.s === 1 && !edging
    && !doc.documentElement.hasAttribute("data-co-inking")
    && !(frame.contentWindow.getSelection() && !frame.contentWindow.getSelection().isCollapsed);
  function sideways(node) {
    for (let x = node && node.nodeType === 1 ? node : node && node.parentElement; x && x !== doc.body; x = x.parentElement) {
      if (x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(frame.contentWindow.getComputedStyle(x).overflowX)) return true;
    }
    return false;
  }
  const swipeFar = (s, dx) => {
    const a = s.last[0], b = s.last[s.last.length - 1], v = (b.x - a.x) / Math.max(1, b.t - a.t);
    return Math.abs(dx) > width() / 4 || (Math.abs(v) > 0.3 && Math.abs(dx) > 24 && Math.sign(v) === Math.sign(dx));
  };
  function swipeInput() {
    let s = null;
    // screenX: the frame moves with the finger, so its own clientX would too.
    doc.addEventListener("touchstart", (e) => {
      s = null;
      if (isPaged() || e.touches.length !== 1 || !swipeFree() || onBubble(e)) return;
      const t = e.touches[0], W = frame.contentWindow.innerWidth;
      if (t.clientX < SWIPE_EDGE || t.clientX > W - SWIPE_EDGE || sideways(e.target)) return;
      s = { x: t.screenX, y: t.screenY, at: e.timeStamp, on: false, dx: 0, last: [{ x: t.screenX, t: e.timeStamp }] };
    }, { passive: true });
    doc.addEventListener("touchmove", (e) => {
      if (!s) return;
      if (e.touches.length !== 1) { if (s.on) onSwipe.end(0, 1, false); s = null; return; }
      const t = e.touches[0], dx = t.screenX - s.x, dy = t.screenY - s.y;
      if (!s.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) * 1.5 > Math.abs(dx)) { s = null; return; }
        if (Math.abs(dx) < 16) return;
        if (e.timeStamp - s.at > 500 || Math.abs(dx) < Math.abs(dy) * 2 || !swipeFree()) { s = null; return; }
        s.on = true;
        s.x = t.screenX;
        if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; }
      }
      if (e.cancelable) e.preventDefault();
      s.dx = t.screenX - s.x;
      s.last.push({ x: t.screenX, t: e.timeStamp });
      if (s.last.length > 5) s.last.shift();
      onSwipe.move(s.dx, (s.dx < 0) !== rtl() ? 1 : -1);
    }, { passive: false });
    doc.addEventListener("touchend", () => {
      const g = s;
      s = null;
      if (!g || !g.on) return;
      onSwipe.end(g.dx, (g.dx < 0) !== rtl() ? 1 : -1, swipeFar(g, g.dx));
    });
    doc.addEventListener("touchcancel", () => { if (s && s.on) onSwipe.end(0, 1, false); s = null; });
  }

  // Text size from a pinch (1.16.0): two fingers apart or together set the
  // size as they go, the line under the fingers kept under them. Pictures
  // and a PDF's printed pages zoom as before. onPinch: { on(), size(),
  // set(px) }.
  let onPinch = null;
  function textPinchInput() {
    let p0 = null;
    const span = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    doc.addEventListener("touchstart", (e) => {
      p0 = null;
      if (e.touches.length !== 2 || comic || !onPinch || !onPinch.on()) return;
      const my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const el = !isPaged() && anchors.find((a) => a.getBoundingClientRect().bottom > my);
      const r = el && el.getBoundingClientRect();
      p0 = { d: span(e) || 1, from: onPinch.size(), size: onPinch.size(), my, el, f: r && r.height ? (my - r.top) / r.height : 0 };
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; }
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    doc.addEventListener("touchmove", (e) => {
      if (!p0 || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const size = Math.round(p0.from * span(e) / p0.d);
      if (size === p0.size) return;
      onPinch.set(size);
      p0.size = onPinch.size();
      if (!p0.el) return;
      const r = p0.el.getBoundingClientRect(), w = frame.contentWindow;
      w.scrollTo(0, Math.max(0, w.scrollY + r.top + r.height * p0.f - p0.my));
    }, { passive: false });
    const done = (e) => { if (p0 && e.touches.length < 2) p0 = null; };
    doc.addEventListener("touchend", done);
    doc.addEventListener("touchcancel", done);
    // Safari's own page zoom, which would take the pinch first.
    doc.addEventListener("gesturestart", (e) => { if (!comic && onPinch && onPinch.on()) e.preventDefault(); });
  }

  // Turns pages with a swipe and the arrow keys. The page can't scroll on
  // its own (overflow hidden), so a sideways swipe is all a page turn.
  // Since 1.11.0 the page follows the finger as it's dragged; let go past
  // a quarter of the screen, or with a flick, and it turns, carrying the
  // flick's speed; otherwise it springs back. At the first page and the
  // last it gives a little and comes back.
  function pagedInput() {
    let start = null;
    const w = () => frame.contentWindow;
    doc.addEventListener("touchstart", (e) => {
      const t0 = e.touches[0];
      // A second finger ends a drag that had begun: the page goes back.
      if (e.touches.length > 1 && start && start.on) { goPage(start.n, true); pagedDrag = false; }
      // A touch that draws, or a zoomed page, is not a page turn: this scrolls by
      // hand, so ink's preventDefault doesn't stop it.
      const mine = e.defaultPrevented || pz.s > 1 || (inkHook && inkHook.drawing && inkHook.drawing());
      start = !mine && e.touches.length === 1 && isPaged() && !onBubble(e) ? { x: t0.clientX, y: t0.clientY, sx: t0.screenX, on: false, n: page(), last: [{ x: t0.clientX, t: e.timeStamp }] } : null;
      // Not from the screen's edges, the phone's own Back; a page still turns from there.
      if (start && (t0.clientX < SWIPE_EDGE || t0.clientX > frame.contentWindow.innerWidth - SWIPE_EDGE)) start.give = true;
    }, { passive: true });
    doc.addEventListener("touchmove", (e) => {
      if (!start || e.touches.length !== 1) return;
      // A stroke that began after this touch (a pen seen late): the page stays.
      if (inkHook && inkHook.drawing && inkHook.drawing()) { if (start.on) goPage(start.n, true); start = null; return; }
      const t = e.touches[0], dx = t.clientX - start.x, dy = t.clientY - start.y;
      if (!start.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
        if (Math.abs(dx) < 10) return;
        start.on = true;
        pagedDrag = true;
        endTurn();
      }
      const fwd = (dx < 0) !== rtl(), next = start.n + (fwd ? 1 : -1);
      const past = next < 0 || next >= pages();
      // Past the first or last page, the clip before or after (onSwipe).
      if (start.clip || (past && !start.give && swipeFree())) {
        if (!start.clip) { start.clip = true; start.last = []; }
        start.dx = t.screenX - start.sx;
        start.last.push({ x: t.screenX, t: e.timeStamp });
        if (start.last.length > 5) start.last.shift();
        onSwipe.move(start.dx, (start.dx < 0) !== rtl() ? 1 : -1);
        return;
      }
      start.give = start.give || past;
      w().scrollTo(start.n * width() * (rtl() ? -1 : 1) - dx * (past ? 0.2 : 1), 0);
      start.last.push({ x: t.clientX, t: e.timeStamp });
      if (start.last.length > 5) start.last.shift();
    }, { passive: true });
    doc.addEventListener("touchend", (e) => {
      pagedDrag = false;
      if (e.touches.length > 0) { start = null; return; }
      if (!start || !isPaged()) { start = null; return; }
      if (inkHook && inkHook.drawing && inkHook.drawing()) { if (start.on) goPage(start.n, true); start = null; return; }
      const t = e.changedTouches[0], dx = t.clientX - start.x, dy = t.clientY - start.y;
      const s = start;
      start = null;
      if (!s.on) {
        if (Math.abs(dx) < 48 || Math.abs(dy) > Math.abs(dx)) return;
        turn((dx < 0) !== rtl() ? 1 : -1);
        return;
      }
      if (s.clip) { onSwipe.end(s.dx, (s.dx < 0) !== rtl() ? 1 : -1, swipeFar(s, s.dx)); return; }
      const a = s.last[0], b = s.last[s.last.length - 1], v = (b.x - a.x) / Math.max(1, b.t - a.t);
      const far = Math.abs(dx) > width() / 4 || (Math.abs(v) > 0.3 && Math.abs(dx) > 24 && Math.sign(v) === Math.sign(dx));
      const d = far ? ((dx < 0) !== rtl() ? 1 : -1) : 0;
      goPage(s.n + d, false, d ? -v : 0);
    }, { passive: true });
    doc.addEventListener("touchcancel", () => { pagedDrag = false; if (start && start.clip) onSwipe.end(0, 1, false); start = null; }, { passive: true });
    doc.addEventListener("keydown", (e) => {
      if (!isPaged() || e.altKey || e.ctrlKey || e.metaKey) return;
      const fwd = { ArrowRight: !rtl(), ArrowLeft: rtl(), PageDown: true, " ": !e.shiftKey }[e.key];
      const bwd = { ArrowLeft: !rtl(), ArrowRight: rtl(), PageUp: true, " ": e.shiftKey }[e.key];
      if (fwd) { e.preventDefault(); turn(1); } else if (bwd) { e.preventDefault(); turn(-1); }
    });
  }

  // Which page of how many, in pages mode; null when scrolling.
  const pageInfo = () => (doc && isPaged() ? { page: page() + 1, pages: pages() } : null);
  // How much of the clip one screen (or page) shows (1.41.0), for how
  // long reading it should take.
  function screenShare() {
    if (!doc) return 0;
    if (isPaged()) return 1 / Math.max(1, pages());
    const w = frame.contentWindow;
    return Math.min(1, w.innerHeight / Math.max(1, doc.documentElement.scrollHeight));
  }

  // Scroll or pages, kept where the reader was.
  function setPaged(on) {
    const at = doc ? position() : 0;
    paged = !!on;
    if (!doc) return;
    if (comic) { picsPaging(at); return; }
    doc.documentElement.classList.toggle("co-paged", paged);
    lazy(!paged);
    if (paged) relayout(at);
    else {
      const end = doc.getElementById("co-end");
      if (end) end.remove();
      const w = frame.contentWindow;
      w.scrollTo(0, at * (doc.documentElement.scrollHeight - w.innerHeight));
    }
  }

  // A comic between Scroll and Pages, kept on the same page.
  function picsPaging(at) {
    const root = doc.documentElement, w = frame.contentWindow;
    const keep = root.classList.contains("co-pics") ? printed().find((img) => pageOf(img) === page())
      : printed().find((img) => img.getBoundingClientRect().bottom > w.innerHeight / 2);
    root.classList.toggle("co-paged", paged);
    root.classList.toggle("co-pics", paged);
    if (paged) { doc.body.setAttribute("dir", picsDir); picsLayout(at); if (keep) goPage(pageOf(keep), true); return; }
    doc.body.removeAttribute("dir");
    root.classList.remove("co-two");
    for (const img of printed()) { img.style.cssText = ""; delete img.dataset.coWide; }
    if (keep) keep.scrollIntoView(); else w.scrollTo(0, at * (root.scrollHeight - w.innerHeight));
  }

  // Renders `html` (a page.html) into `iframe`, scrolled to `at` (0 to 1),
  // and reports the position as the reader scrolls: onScroll(at, y) every
  // frame, onPosition(at) once it stops. Resolves once it's shown.
  // `next` ({ over, title, go }) adds a link to the next page at the end;
  // `top` () gives the height the bar covers; onImage(info) opens a tapped
  // image.
  function open(iframe, html, meta, { at = 0, spot: spotAt = "", onPosition, onScroll, next, prev, top, onImage: image, onTap: tap, onTwice: tapTwice, onMark: mark, onSelect, pages: asPages, turn: turnWay, wide: wideWay, bottom, onKey, onEdge: edge, pullNext, onPinch: pinchTo, onSwipe: swipeTo, onLink: link, onNote: note, onJump: jumped, spotWords: wordsAt, end } = {}) {
    // The clip before tells where it was left before this one comes in.
    settle();
    // Not while a big book fills without knowing its blocks' numbers.
    tell = onPosition ? () => { if (!(rest && rest.base == null)) onPosition(position(), spot()); } : null;
    touched = false;
    frame = iframe;
    turning = null;
    paged = !!asPages;
    comic = false;
    picsDir = turnWay === "rtl" ? "rtl" : "ltr";
    wideMode = wideWay === "whole" ? "whole" : "split";
    zoom = 1;
    pinch = null;
    lock = -1;
    pz = { s: 1, x: 0, y: 0 };
    pzPinch = null;
    blocks = [];
    anchors = [];
    spans = [];
    layers.clear();
    if (inkHook) inkHook.reset();
    printedMarks = [];
    lit = null;
    onImage = image || null;
    onTap = tap || null;
    onTwice = tapTwice || null;
    onMark = mark || null;
    onEdge = edge || null;
    onPullNext = pullNext || null;
    pullDone = false;
    onPinch = pinchTo || null;
    onSwipe = swipeTo || null;
    onLink = link || null;
    onNote = note || null;
    onJump = jumped || null;
    finds = [];
    findAt = -1;
    heads = [];
    partsKey = "";
    partsAt = [];
    shares = null;
    topSpace = top || null;
    bottomSpace = bottom || null;
    savedFull = meta.mode === "full";
    doc = null;
    nextLink = null;
    onNext = next ? next.go : null;
    prevLink = null;
    onPrev = prev ? prev.go : null;
    placeholders = new WeakMap();
    const whole = html;
    rest = asPages ? null : slimmed(html, meta, at, spotAt);
    if (rest) html = rest.html;
    const r = rest;
    let shown;
    shownP = new Promise((s) => { shown = s; });
    const opened = new Promise((resolve) => {
      iframe.onload = () => {
        doc = iframe.contentDocument;
        // Pages saved before 0.4.0 may not carry their direction.
        if (!doc.documentElement.hasAttribute("dir") && C.save.textDir(doc, leadingText(doc.body, 4000)) === "rtl") doc.documentElement.dir = "rtl";
        applyTheme();
        applyConnection();
        applyTop();
        // The next page at the end, and the one before at the top (1.23.0).
        const stepLink = (to, cls) => {
          const a = doc.createElement("a");
          a.href = "#";
          a.className = "co-next " + cls;
          const over = doc.createElement("span");
          over.className = "co-next-over";
          over.textContent = to.over;
          const title = doc.createElement("span");
          title.className = "co-next-title";
          title.dir = "auto";
          title.textContent = to.title;
          a.append(over, title);
          return a;
        };
        if (next) doc.body.append(nextLink = stepLink(next, "co-after"));
        // Where it was saved from goes with the stats, last of all.
        const foot = doc.querySelector("body > .co-licence");
        if (foot) doc.body.append(foot);
        spentEl = null;
        if (end) setEnd(end);
        if (prev) doc.body.prepend(prevLink = stepLink(prev, "co-before"));
        // A book's own table of contents when it came with one (1.27.2),
        // else the page's h2 and h3 headings.
        heads = headsOf();
        doc.addEventListener("click", onClick);
        // A double click while Narrate plays reads from its sentence; it
        // doesn't select a word too.
        doc.addEventListener("mousedown", (e) => { if (e.detail > 1 && twiceOn()) e.preventDefault(); });
        // The line over the title is where it's from and when it was
        // saved; clips saved before 1.37.0 also carry "· 18 min", which
        // the bottom line says better.
        const metaLine = doc.querySelector(".co-head > .co-meta");
        if (metaLine) metaLine.textContent = metaLine.textContent.replace(/ · \d+ min$/, "");
        // A file copied into a clip before 1.45.8 still names its kind
        // and file: shown like any clip now.
        if (meta && meta.file && !meta.link) {
          if (metaLine) metaLine.textContent = metaLine.textContent.replace(/^[^·]+ · added (.+)$/, "Saved $1");
          const foot = doc.querySelector(".co-licence");
          if (foot && /^Opened from /.test(foot.textContent)) foot.remove();
        }
        // An audiobook says what it is in the player under it (1.58.2).
        if (meta && meta.audio && !meta.audio.overlay && !meta.audio.voiced) {
          const foot = doc.querySelector(".co-licence");
          if (foot && /^Opened from /.test(foot.textContent)) foot.remove();
        }
        // Where it's from and when is said once, in the line under the
        // stats: not over the title too.
        const source = doc.querySelector("body > .co-licence");
        if (metaLine && source) {
          const on = /saved (.+)$/.exec(metaLine.textContent);
          if (on && !/\bSaved\b|^From /.test(source.textContent)) source.insertBefore(doc.createTextNode("Saved on " + on[1] + ". "), source.querySelector("a"));
          metaLine.hidden = true;
        }
        // Loose text is wrapped now, not on the first selection (1.11.1):
        // wrapping the words being selected dropped that selection.
        wrapLoose();
        if (filt) paintFilter();
        comic = !!doc.querySelector(".co-comic");
        if (isPaged()) doc.documentElement.classList.add("co-paged");
        if (picsPaged()) { doc.documentElement.classList.add("co-pics"); doc.body.setAttribute("dir", picsDir); }
        if (comic) doc.addEventListener("load", picsLoaded, true);
        if (rest) {
          rest.els = rest.parts.map((p) => doc.getElementById(p.tag.slice(13, p.tag.indexOf('"', 13))));
          // Not the chapters that were cut: the whole book after all.
          if (rest.els.some((el) => !el || el.parentElement !== rest.els[0].parentElement)) {
            rest = null;
            iframe.srcdoc = srcdoc(whole, C.store.pageDirUrl(meta.id), true);
            return;
          }
        }
        chunkUp();
        if (rest) {
          // The blocks outside the chapters (the title) are all here already.
          const all = anchorsUnder(doc.body), first = rest.els[0], last = rest.els[rest.els.length - 1];
          rest.head = all.filter((el) => first.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);
          rest.tail = all.filter((el) => last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !last.contains(el));
          rest.base = rest.map ? rest.map.first[rest.lo] : rest.lo === 0 ? rest.head.length : null;
          rest.stale = true;
        }
        pagedInput();
        zoomInput();
        glideInput();
        pullInput();
        // A pen on the page, the first time it's seen (1.56.0): the app offers Draw.
        doc.addEventListener("pointerdown", (e) => { if (e.pointerType === "pen" && inkHook && inkHook.pen) inkHook.pen(); }, { passive: true });
        edgeInput();
        swipeInput();
        textPinchInput();
        // Keys pressed in the page that it doesn't use itself go to the
        // app's shortcuts (1.5.0).
        if (onKey) doc.addEventListener("keydown", (e) => {
          if (e.defaultPrevented) return;
          if (rest) { const d = doc; wholeP.then(() => { if (doc === d) onKey(e); }); return; }
          onKey(e);
        });
        if (onSelect) {
          let selTimer = 0;
          doc.addEventListener("selectionchange", () => {
            clearTimeout(selTimer);
            // Not while a big book is still coming in: a highlight is
            // kept by its block in the whole book.
            selTimer = setTimeout(() => { if (doc && !rest) onSelect(selectionSpot()); }, 250);
          });
        }
        iframe.contentWindow.addEventListener("scroll", () => {
          if (onScroll && !scrollFrame) {
            scrollFrame = requestAnimationFrame(() => {
              scrollFrame = 0;
              if (doc) onScroll(position(), isPaged() ? Math.abs(iframe.contentWindow.scrollX) : iframe.contentWindow.scrollY);
            });
          }
          // Scrolled by hand, or by anything but putting the page back.
          if (performance.now() - restoredAt > 400) touched = true;
          clearTimeout(scrollTimer);
          scrollTimer = setTimeout(() => {
            scrollTimer = null;
            swapNearImages();
            realign();
            scrollEnded();
            // The scroll that put the page back where it was isn't a move.
            if (tell && performance.now() - restoredAt > 400) tell();
          }, 150);
        }, { passive: true });
        // Back to where the page was left, once the fonts have set the
        // text's height; the end of a finished page isn't worth returning to.
        const ready = doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve();
        placed = ready.then(() => {
          if (!doc) return;
          const w = iframe.contentWindow;
          findAnchors();
          if (wordsAt && !rest) spotAt = respot(spotAt, wordsAt);
          // A finished clip starts again from the top, but only when it was
          // left at the very end (1.30.2): 97% of a long book is still many
          // screens from it, and 1% of one is a chapter in.
          if (isPaged()) relayout(at);
          const left = isPaged() ? (1 - at) * (pages() - 1) : (1 - at) * (doc.documentElement.scrollHeight - w.innerHeight) / w.innerHeight;
          const back = at > 0 && !(at >= 0.97 && left < 1) ? at : 0;
          // By the text's spot where there is one (1.3.0), else by the
          // fraction, as before. Pages lays the columns out first, so the
          // spot's page is measured on the real layout.
          if (isPaged() && !back) relayout(0);
          const there = back && toSpot(spotAt);
          if (!there && back && !isPaged()) w.scrollTo(0, back * (doc.documentElement.scrollHeight - w.innerHeight));
          restoredAt = performance.now();
          // A long page's chunks around the spot lay out for real once
          // they're on screen, which moves the text a little: once more,
          // two frames on, puts the line back on it.
          if (there && chunks.length && !isPaged()) {
            return new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r))).then(() => {
              if (!doc || frame !== iframe) return;
              toSpot(spotAt);
              restoredAt = performance.now();
              if (onScroll) onScroll(position(), w.scrollY);
            });
          }
          if (!back && onPosition && position() === 1) onPosition(1, spot());
          if (onScroll) onScroll(position(), isPaged() ? 0 : w.scrollY);
        }).finally(() => { iframe.classList.remove("unready"); shown(); });
        if (r && rest === r) {
          const d = doc;
          placed.then(() => fillRest(r)).then(() => wholeAgain(r, spotAt)).then(() => { if (doc === d) resolve(); });
        } else {
          resolve();
          if (whole.length >= SLIM && !paged) {
            const d = doc;
            placed.then(() => setTimeout(() => {
              if (doc !== d || rest || !chunks.length || chunks[0].el.localName !== "section") return;
              const map = readMaps()[meta.id];
              const first = mapOf();
              if (!map || map.len !== whole.length || map.first.join() !== first.join()) keepMap(meta.id, whole.length, first);
            }, 1500));
          }
        }
      };
      // Kept out of sight until it's themed and back at its place
      // (1.26.4): before, its first frame showed unstyled, on white.
      iframe.classList.add("unready");
      iframe.srcdoc = srcdoc(html, C.store.pageDirUrl(meta.id), !paged && (!!rest || html.length > LONG));
    });
    wholeP = opened;
    return opened;
  }

  // A move not yet told (the scroll stopped under 150 ms ago) is told
  // now, before the reader closes or the app goes away (1.30.2): a Back,
  // a widget or the home button right after a scroll lost it.
  // When a scroll settles: the end still fits (fitEnd), and for Record
  // timings, a note when the scroll ran out before the last chapters.
  function scrollEnded() {
    if (!(doc && frame && frame.clientHeight)) return;
    fitEnd();
    const w = frame.contentWindow, root = doc.documentElement;
    if (noteHook && chunks.length && heads.length > 2 && w.scrollY + w.innerHeight >= root.scrollHeight - 2) {
      const now = section(), i = heads.findIndex((h) => clean(h) === now);
      if (i >= 0 && i < heads.length - 2) noteHook("end of the page at " + now + " (" + (i + 1) + " of " + heads.length + "): " + geometry() + ", hidden " + doc.querySelectorAll(".co-far").length + ", waiting " + doc.querySelectorAll("[data-co-wait]").length);
    }
  }

  function settle() {
    if (!scrollTimer) return;
    clearTimeout(scrollTimer);
    scrollTimer = null;
    // Not once the reader is out of sight (Back after Narrate): the hidden
    // frame measures as the end of the page, and that was kept as the place.
    if (doc && tell && frame && frame.getClientRects().length && frame.clientHeight && performance.now() - restoredAt > 400) tell();
  }

  function close() {
    glide(0);
    settle();
    tell = null;
    if (frame) { frame.onload = null; frame.srcdoc = ""; }
    if (far) { far.disconnect(); far = null; }
    rest = null;
    frame = null;
    doc = null;
    topSpace = null;
    bottomSpace = null;
    onImage = null;
    onTap = null;
    onTwice = null;
    onMark = null;
    onLink = null;
    onNote = null;
    onJump = null;
    finds = [];
    findAt = -1;
    heads = [];
    partsKey = "";
    partsAt = [];
    shares = null;
    nextLink = null;
    onNext = null;
    prevLink = null;
    onPrev = null;
    blocks = [];
    anchors = [];
    spans = [];
    layers.clear();
    if (inkHook) inkHook.reset();
    printedMarks = [];
    lit = null;
    loadingOn = false;
  }

  addEventListener("online", applyConnection);
  addEventListener("resize", applyTop);
  addEventListener("offline", applyConnection);

  // Your time in this clip at its very end (1.39.0), from the app; null
  // takes it away. Not part of the clip: never read aloud, found or kept.
  let spentEl = null;
  function setEnd(lines) {
    if (!doc) return;
    if (!lines || !lines.length) { if (spentEl) spentEl.remove(); spentEl = null; return; }
    if (!spentEl || !spentEl.isConnected) {
      spentEl = doc.createElement("div");
      spentEl.className = "co-spent";
      doc.body.insertBefore(spentEl, doc.querySelector("body > .co-licence"));
    }
    const text = lines.join("\n");
    if (spentEl.dataset.text === text) return;
    spentEl.dataset.text = text;
    spentEl.replaceChildren(...lines.map((t, i) => {
      const line = doc.createElement("p");
      line.className = i ? "co-spent-more" : "co-spent-time";
      line.textContent = t;
      return line;
    }));
  }
  C.reader = { pageText, findInPages, pageWords: pdfWords, get filling() { return !!rest; }, whole: () => wholeP, shown: () => shownP, say, markSentence, set bySentence(v) { setBySentence(v); }, spotOfId, blockCount, pdfDarkFilter, setEnd, set tapPictures(v) { onTapOnly = !!v; }, set hideFar(v) { hideFar = !!v; }, set note(f) { noteHook = f; }, geometry, open, placed: () => placed, touched: () => touched, settle, close, find, findGo, clearFind, position, spot, jump, setPaged, setPicsDir, setWide, turn, get paged() { return isPaged(); }, pageInfo, screenShare, headings, section, parts, partBlocks, skimTo, jumpTo, readable, readableIn, readableAt, places, readableRanks, locateIn, wordless, firstShown, spotIn, light, hold: holdStill, loading, streak, following, selectionSpot, pointSpot, clearSelection, selectionText, selectionContext, selectionMark, selectionMarks, paintMarks, locate, toMark, textLayer, dropText, hasText, placeText, pageBox, pageImg, pageShown, pageGone, inkRoot, inkBlock, inkBlocks, inkBlockBox, inkBlockAt, inkBlocksNear, inkBlockWords, set inkHook(h) { inkHook = h; }, get frameDoc() { return doc; }, get frameWin() { return frame && frame.contentWindow; }, translatable, paintTranslation, setFilter, links, spotWords, applyTheme, applyConnection, srcdoc, CSP, setSpread, refit: applyTop, images, imageInfo, printedPages, printedNow, toPrinted, glide, turnSide, lockedPages, repage() { if (doc && picsPaged()) picsLayout(); }, pageZoom: () => pz.s, unzoomPage() { if (pz.s > 1) { resetPz(); placeText(); } } };
})();
