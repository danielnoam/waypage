// Waypage's shell (2026-11): Page view of a note. Every sheet of the open
// note drawn small in one column, with the place you are (3/5) at the top.
// Tap one to go there; hold one to select, then tap more. Selected pages
// can be copied, pasted below, deleted, shared, saved (PDF or picture) or
// given another paper. The data work is notes.js arrange and ink.js arrange
// (strokes are kept by sheet number, so the two always change together);
// the open reader's slots are made again by files.js resheet.
const PV_PAPERS = [["blank", t("Blank note")], ["lines", t("Lines note")], ["squares", t("Squares note")]];
const PV_ICONS = {
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  paste: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  save: '<path d="M12 4v11M8 11l4 4 4-4M5 19h14"/>',
  move: '<path d="M8 4v16M4.5 7.5L8 4l3.5 3.5M16 20V4M12.5 16.5L16 20l3.5-3.5"/>',
  paper: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};
const pvIcon = (name, size) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ width: size || 22, height: size || 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  s.innerHTML = PV_ICONS[name];
  return s;
};
// Copied pages, kept until the app closes: { from: the note's id, list: [...] }.
let pvBoard = null;
const pvToUrl = (bytes, type) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(new Blob([bytes], { type })); });

// A file for the person: saved where they choose in the app, a download on the web.
async function pvSave(blob, name, mime, share) {
  if (!C.platform.canSaveFiles) {
    if (share && navigator.canShare) {
      const f = new File([blob], name, { type: mime });
      if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    }
    C.platform.download(name, blob);
    return;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const cache = await C.store.cacheFile(name);
  for (let i = 0; i < bytes.length; i += 1 << 20) await cache.append(bytes.subarray(i, i + (1 << 20)));
  const uri = await cache.uri();
  if (share) { await C.platform.shareFile(uri, name); return; }
  const saved = await C.platform.saveFile(uri, name, mime);
  if (saved === null) await C.platform.shareFile(uri, name);
  else if (saved) toast(t("Saved {name}", { name }));
}

function pageViewSheet() {
  const p = state.open;
  const held = () => C.files.noteHeld();
  const sel = new Set();
  const undos = [];
  let thumbs = new Map(), seen = null, mode = "", menuOpen = false, busy = false;
  const box = el("div", { class: "pageview" });
  const head = el("div", { class: "pv-head" });
  const list = el("ol", { class: "pv-list" });
  const bar = el("div", { class: "pv-bar" });
  const count = () => (held() ? held().handle.count : 0);
  let at = Math.min(Math.max(1, C.reader.printedNow()), Math.max(1, count()));

  const sizeOf = (n) => (held().handle.sizes[n - 1] || [C.notes.W, C.notes.H]);
  const closeView = () => history.back();
  const goTo = async (n) => { await back(); C.reader.toPrinted(n); };

  // ---- Drawing ----
  function paintHead() {
    const picking = sel.size > 0;
    fill(head,
      picking
        ? el("button", { class: "icon-btn pv-x", type: "button", "aria-label": t("Done"), title: t("Done"), onclick: () => { sel.clear(); mode = ""; paint(); } }, pvIcon("close"))
        : el("button", { class: "icon-btn pv-x", type: "button", "aria-label": t("Close"), title: t("Close"), onclick: closeView }, pvIcon("back")),
      el("h2", { class: "pv-count", "aria-live": "polite" },
        ...(picking ? [t("{n} selected", { n: sel.size })] : [el("strong", {}, String(at)), el("span", { class: "pv-of" }, "/" + count())])),
      el("button", { class: "icon-btn pv-undo", type: "button", "aria-label": t("Undo"), title: t("Undo"), disabled: undos.length ? null : "", onclick: pvUndo }, pvIcon("undo")),
      el("button", { class: "icon-btn pv-more", type: "button", "aria-label": t("More"), "aria-expanded": String(menuOpen), title: t("More"), onclick: () => { menuOpen = !menuOpen; if (mode === "move") mode = ""; paint(); } }, pvIcon("more")));
    if (menuOpen) {
      head.append(el("div", { class: "pv-menu group", role: "menu" },
        menuRow(t("Select all"), () => { menuOpen = false; mode = ""; for (let n = 1; n <= count(); n++) sel.add(n); paint(); }),
        menuRow(t("Background for new pages"), () => { menuOpen = false; sel.clear(); mode = "default"; paint(); }),
        pvBoard && pvBoard.list.length ? menuRow(t("Paste at the end"), () => { menuOpen = false; paint(); pvPaste(count()); }) : null));
    }
  }
  function paintBar() {
    if (mode === "default" && !sel.size) {
      bar.hidden = false;
      const now = (p.note && p.note.paper) || "blank";
      fill(bar, el("p", { class: "pv-ask" }, t("Background for new pages")),
        el("p", { class: "meta" }, t("The pages you have keep theirs.")),
        el("div", { class: "pv-choices" },
          ...PV_PAPERS.map(([k, label]) => el("button", { class: "pv-choice", type: "button", "aria-pressed": String(k === now), onclick: () => { mode = ""; paintBar(); pvDefault(k); } }, label)),
          el("button", { class: "pv-choice quiet", type: "button", onclick: () => { mode = ""; paintBar(); } }, t("Cancel"))));
      return;
    }
    if (mode === "default") mode = "";
    bar.hidden = sel.size === 0;
    if (!sel.size) { if (mode === "move") { mode = ""; paintMarks(); } fill(bar); return; }
    if (mode === "move") {
      fill(bar, el("p", { class: "pv-ask" }, tn(sel.size, "Move 1 page", "Move {n} pages")),
        el("p", { class: "meta" }, t("Tap Move here under a page to put them after it.")),
        el("div", { class: "pv-choices" },
          el("button", { class: "pv-choice", type: "button", onclick: () => pvMove(0) }, t("To the start")),
          el("button", { class: "pv-choice quiet", type: "button", onclick: () => { mode = ""; paint(); } }, t("Cancel"))));
      return;
    }
    if (mode === "save") {
      fill(bar, el("p", { class: "pv-ask" }, t("Save as")),
        el("div", { class: "pv-choices" },
          el("button", { class: "pv-choice", type: "button", onclick: () => { mode = ""; paintBar(); pvExport("pdf", false); } }, "PDF"),
          el("button", { class: "pv-choice", type: "button", onclick: () => { mode = ""; paintBar(); pvExport("png", false); } }, t("Image")),
          el("button", { class: "pv-choice quiet", type: "button", onclick: () => { mode = ""; paintBar(); } }, t("Cancel"))));
      return;
    }
    if (mode === "paper") {
      const pdf = [...sel].some((n) => held().handle.sheets[n - 1].bg === "pdf");
      fill(bar, el("p", { class: "pv-ask" }, t("Background")),
        pdf ? el("p", { class: "meta" }, t("The PDF page under it goes; your drawings stay.")) : null,
        el("div", { class: "pv-choices" },
          ...PV_PAPERS.map(([k, label]) => el("button", { class: "pv-choice", type: "button", onclick: () => { mode = ""; paintBar(); pvPaper(k); } }, label)),
          el("button", { class: "pv-choice quiet", type: "button", onclick: () => { mode = ""; paintBar(); } }, t("Cancel"))));
      return;
    }
    const tool = (icon, label, fn, off) => {
      const b = el("button", { class: "tile-btn pv-tool", type: "button", onclick: fn }, el("span", { class: "tile-icon", "aria-hidden": "true" }, pvIcon(icon)), label);
      if (off) b.disabled = true;
      return b;
    };
    fill(bar, el("div", { class: "tile-row pv-tools" },
      tool("copy", t("Copy"), pvCopy),
      tool("paste", t("Paste"), () => pvPaste(Math.max(...sel)), !(pvBoard && pvBoard.list.length)),
      tool("trash", t("Delete"), pvDelete),
      tool("share", t("Share"), () => pvExport("pdf", true)),
      tool("save", t("Save as"), () => { mode = "save"; paintBar(); }),
      tool("move", t("Move"), () => { mode = "move"; paint(); }, sel.size === count()),
      tool("paper", t("Background"), () => { mode = "paper"; paintBar(); })));
  }
  function paintList() {
    if (seen) seen.disconnect();
    seen = new IntersectionObserver((hits) => {
      for (const x of hits) {
        if (!x.isIntersecting) continue;
        seen.unobserve(x.target);
        pvThumb(Number(x.target.dataset.n)).then((url) => { if (url && x.target.isConnected) { x.target.src = url; x.target.classList.add("in"); } });
      }
    }, { root: box, rootMargin: "400px 0px" });
    fill(list, ...Array.from({ length: count() }, (_, i) => {
      const n = i + 1, [w, h] = sizeOf(n);
      const img = el("img", { class: "pv-thumb", alt: "", "data-n": n, style: "aspect-ratio:" + w + "/" + h });
      seen.observe(img);
      const b = el("button", { class: "pv-sheet", type: "button", "data-n": n, "aria-label": t("Page {n}", { n }), "aria-pressed": String(sel.has(n)), "aria-current": n === at ? "true" : null },
        el("span", { class: "pv-page" }, img, el("span", { class: "pv-tick", "aria-hidden": "true" })), el("span", { class: "pv-num" }, String(n)));
      return el("li", { class: "pv-item" + (sel.has(n) ? " on" : "") }, b);
    }));
  }
  const paint = () => { paintHead(); paintBar(); paintMarks(); };
  function paintMarks() {
    const moving = mode === "move" && sel.size > 0;
    list.classList.toggle("moving", moving);
    for (const li of list.children) {
      const n = Number(li.firstChild.dataset.n), on = sel.has(n);
      li.classList.toggle("on", on);
      li.firstChild.setAttribute("aria-pressed", String(on));
      // While moving: a place to put the selected pages, after each of the others.
      const spot = li.querySelector(".pv-spot");
      if (moving && !on && !spot) li.append(el("button", { class: "pv-spot", type: "button", "aria-label": t("Move here, after page {n}", { n }), onclick: () => pvMove(n) }, t("Move here")));
      else if ((!moving || on) && spot) spot.remove();
    }
  }
  function pvThumb(n) {
    if (!thumbs.has(n)) {
      const dpr = Math.min(2, devicePixelRatio || 1);
      thumbs.set(n, (async () => {
        try {
          const bytes = await C.notes.sheetPicture(held().handle, n, Math.round(Math.min(box.clientWidth || 360, 480) * dpr), C.ink.strokes(n));
          return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        } catch (e) { thumbs.delete(n); return null; }
      })());
    }
    return thumbs.get(n);
  }
  function redraw(keepAt) {
    for (const u of thumbs.values()) u.then((x) => x && URL.revokeObjectURL(x));
    thumbs = new Map();
    if (keepAt) at = Math.min(at, Math.max(1, count()));
    paintList();
    paint();
  }

  // ---- Choosing ----
  let hold = null, held_ = false;
  const sheetOf = (e) => e.target.closest && e.target.closest(".pv-sheet");
  list.addEventListener("pointerdown", (e) => {
    const b = sheetOf(e);
    held_ = false;
    if (!b || e.button) return;
    const start = { x: e.clientX, y: e.clientY };
    clearTimeout(hold);
    hold = setTimeout(() => {
      held_ = true;
      if (navigator.vibrate) navigator.vibrate(10);
      sel.add(Number(b.dataset.n));
      paint();
    }, 480);
    const move = (m) => { if (Math.hypot(m.clientX - start.x, m.clientY - start.y) > 10) { clearTimeout(hold); off(); } };
    const off = () => { clearTimeout(hold); list.removeEventListener("pointermove", move); };
    list.addEventListener("pointermove", move);
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) list.addEventListener(ev, off, { once: true });
  });
  list.addEventListener("contextmenu", (e) => {
    const b = sheetOf(e);
    if (!b) return;
    e.preventDefault();
    clearTimeout(hold);
    if (!held_) { held_ = true; sel.add(Number(b.dataset.n)); paint(); }
  });
  list.addEventListener("click", (e) => {
    const b = sheetOf(e);
    if (!b) return;
    if (held_) { held_ = false; e.preventDefault(); return; }
    const n = Number(b.dataset.n);
    if (mode === "move") return;
    if (!sel.size) { goTo(n); return; }
    if (sel.has(n)) sel.delete(n); else sel.add(n);
    paint();
  });
  box.addEventListener("scroll", () => {
    const top = box.getBoundingClientRect().top + head.offsetHeight + 24;
    for (const li of list.children) {
      if (li.getBoundingClientRect().bottom > top) { const n = Number(li.firstChild.dataset.n); if (n !== at) { at = n; if (!sel.size) paintHead(); } break; }
    }
  }, { passive: true });

  // ---- Changing the note ----
  // Both files change together, then the open reader's slots are made again.
  async function change(work, keepAt, undo) {
    if (busy) return false;
    busy = true;
    try {
      await C.ink.flush();
      const marks = p.marks;
      const snap = undo ? null : { ink: C.ink.sheetsNow(), sheets: held().data.sheets.map((s) => ({ ...s })), marks: (marks || []).map((m) => ({ ...m })) };
      const out = await work();
      if (snap && out) undos.push(snap);
      await C.ink.flush();
      C.files.resheet();
      if (snap) snap.after = new Set((p.marks || []).map((m) => m.id));
      if (p.marks !== marks) await saveMarks(p);
      if (state.finding) runFind();
      keepNoteWords(p).catch(() => {});
      if (typeof fitRail === "function") fitRail();
      redraw(keepAt !== false);
      return out;
    } catch (e) {
      console.error(e);
      toast(t("Couldn't do that. Try again."));
      redraw(true);
      return false;
    } finally { busy = false; }
  }
  // The sheets in a new order: drawings, highlights and note.json together.
  async function arrange(h, order) {
    const marks = await marksIn(h, order);
    C.ink.arrange(order);
    await C.notes.arrange(p.id, h.data, order);
    if (marks) p.marks = marks;
    return true;
  }
  // The note's highlights once its sheets are in `order` (2026-12): each goes
  // with its sheet, and goes when the sheet does. One over two sheets that
  // aren't together any more is one on each. null when none change.
  async function marksIn(h, order) {
    const to = new Map(), out = [];
    order.forEach((o, i) => { if (o.from && !(o.sheet && o.sheet.bg !== h.data.sheets[o.from - 1].bg)) to.set(o.from, i + 1); });
    for (const m of p.marks || []) {
      if (!m.page) { out.push(m); continue; }
      const on = [];
      for (let n = m.page; n <= m.endPage; n++) on.push(n);
      if (on.every((n) => to.get(n) === to.get(m.page) + n - m.page)) { out.push(to.get(m.page) === m.page ? m : movedMark(m, to.get(m.page))); continue; }
      let first = true;
      for (const n of on.filter((x) => to.has(x))) {
        const words = await C.files.pagePlain(n), start = n === m.page ? m.start : 0, end = n === m.endPage ? m.end : words.length;
        const text = C.reader.pageWords(words.slice(start, end));
        if (!text) continue;
        const part = { ...m, page: n, endPage: n, start, end, text, rects: (m.rects || []).filter((r) => r[0] === n) };
        if (!first) { part.id = C.save.newId(); delete part.note; }
        first = false;
        out.push(movedMark(part, to.get(n)));
      }
    }
    // A sheet pasted into its own note brings copies of its highlights.
    order.forEach((o, i) => { for (const m of (!o.from && o.marks) || []) out.push({ ...movedMark(m, i + 1), id: C.save.newId() }); });
    const was = p.marks || [];
    return out.length === was.length && out.every((m, i) => m === was[i]) ? null : out.sort(byPlace);
  }
  const all = () => Array.from({ length: count() }, (_, i) => i + 1);

  async function pvCopy() {
    const h = held();
    const ns = [...sel].sort((a, b) => a - b);
    try {
      const out = [];
      for (const n of ns) {
        const s = h.handle.sheets[n - 1], one = C.ink.sheetCopy(n);
        const e = { sheet: { ...s }, strokes: one.strokes, images: one.images,
          marks: (p.marks || []).filter((m) => m.page === n && m.endPage === n).map((m) => ({ ...m })) };
        // Into another note a PDF's page can only go as a picture of it.
        if (s.bg === "pdf") {
          const [w, hh] = sizeOf(n), url = await pvToUrl(await h.handle.draw(n, 1240), "image/jpeg");
          const strokes = [{ id: "bg-" + C.save.newId(), t: "i", f: "pic", x: 0, y: 0, w: 1, h: Math.round(hh / w * 1e5) / 1e5 }, ...one.strokes.filter((x) => !C.ink.isBack(x))];
          e.flat = { strokes, images: { ...one.images, pic: url } };
        }
        out.push(e);
      }
      pvBoard = { from: p.id, list: out };
      toast(tn(ns.length, "Copied 1 page", "Copied {n} pages"));
      paintBar();
    } catch (e) { console.error(e); toast(t("Couldn't do that. Try again.")); }
  }
  // After page `n` (the end when it is the last).
  async function pvPaste(n) {
    if (!pvBoard || !pvBoard.list.length) return;
    const h = held(), items = pvBoard.list, same = pvBoard.from === p.id;
    if (count() + items.length > C.notes.MAX_SHEETS) { toast(t("A note holds {n} pages at most.", { n: C.notes.MAX_SHEETS })); return; }
    const order = [...all().slice(0, n).map((i) => ({ from: i })),
      ...items.map((x) => (x.flat && !same ? { sheet: { bg: "paper" }, strokes: x.flat.strokes, images: x.flat.images } : { sheet: x.sheet, strokes: x.strokes, images: x.images, marks: same ? x.marks : null })),
      ...all().slice(n).map((i) => ({ from: i }))];
    const ok = await change(async () => { return arrange(h, order); });
    if (ok) {
      sel.clear();
      for (let i = 0; i < items.length; i++) sel.add(n + 1 + i);
      paint();
      toast(tn(items.length, "Pasted 1 page", "Pasted {n} pages"));
    }
  }
  async function pvDelete() {
    const h = held(), gone = [...sel].sort((a, b) => a - b);
    const order = all().filter((n) => !sel.has(n)).map((n) => ({ from: n }));
    const ok = await change(async () => { return arrange(h, order); });
    if (!ok) return;
    sel.clear();
    paint();
    toast(tn(gone.length, "Deleted 1 page", "Deleted {n} pages"));
  }
  // The selected pages, in their order, put after page `after` (0: first).
  async function pvMove(after) {
    const h = held(), ns = [...sel].sort((a, b) => a - b);
    const rest = all().filter((n) => !sel.has(n)), i = rest.filter((n) => n <= after).length;
    const nums = [...rest.slice(0, i), ...ns, ...rest.slice(i)];
    mode = "";
    if (nums.every((n, k) => n === k + 1)) { paint(); return; }
    const was = at;
    const ok = await change(async () => { return arrange(h, nums.map((n) => ({ from: n }))); });
    if (!ok) return;
    at = nums.indexOf(was) + 1 || at;
    sel.clear();
    for (let k = 0; k < ns.length; k++) sel.add(i + 1 + k);
    paint();
    const li = list.children[i];
    if (li) li.scrollIntoView({ block: "center" });
    toast(tn(ns.length, "Moved 1 page", "Moved {n} pages"));
  }
  // The last change to the note taken back (Move, Paste, Delete, Background).
  async function pvUndo() {
    const snap = undos[undos.length - 1], h = held();
    if (!snap || !h || busy) return;
    const ok = await change(async () => {
      C.ink.unarrange(snap.ink);
      h.data.sheets.splice(0, h.data.sheets.length, ...snap.sheets);
      await C.notes.keep(p.id, h.data);
      // The highlights as they were, and any that came by sync since.
      const were = new Set(snap.marks.map((m) => m.id)), since = (p.marks || []).filter((m) => !were.has(m.id) && !snap.after.has(m.id));
      if ((p.marks || []).length || snap.marks.length) p.marks = [...snap.marks.map((m) => ({ ...m, at: Date.now() })), ...since].sort(byPlace);
      return true;
    }, true, true);
    if (ok) { undos.pop(); sel.clear(); paint(); }
  }
  async function pvPaper(kind) {
    const h = held(), ns = [...sel];
    const own = (p.note && p.note.paper) || "blank";
    await change(async () => {
      const pic = kind === own ? null : await pvToUrl(await C.notes.paper(kind, 1000), "image/jpeg");
      const order = all().map((n) => (sel.has(n) && h.handle.sheets[n - 1].bg === "pdf" ? { from: n, sheet: { bg: "paper" } } : { from: n }));
      for (const n of ns) C.ink.setBack(n, kind === own ? "" : kind, pic, C.notes.H / C.notes.W);
      C.ink.backsDone();
      // A PDF's page made paper has no words, so no highlights either.
      const marks = await marksIn(h, order);
      await C.notes.arrange(p.id, h.data, order);
      if (marks) p.marks = marks;
      return true;
    });
  }
  // The paper new pages take. The pages already there keep how they look:
  // one on the old paper is given it as its own, one whose own paper is
  // the new one no longer needs it.
  async function pvDefault(kind) {
    const h = held(), old = (p.note && p.note.paper) || "blank";
    if (kind === old) return;
    const ok = await change(async () => {
      let pic = null;
      for (const n of all()) {
        if (h.handle.sheets[n - 1].bg === "pdf") continue;
        const own = C.ink.backKind(n);
        // The empty page at the end is the next new page, so it takes the new paper.
        if (!own && n === count() && !C.ink.strokes(n).length) continue;
        if (!own) {
          if (!pic) pic = await pvToUrl(await C.notes.paper(old, 1000), "image/jpeg");
          C.ink.setBack(n, old, pic, C.notes.H / C.notes.W);
        } else if (own === kind) C.ink.setBack(n, "");
      }
      C.ink.backsDone();
      p.note = { ...p.note, paper: kind };
      await C.store.writeIndex(state.pages);
      return true;
    });
    if (ok) toast(t("New pages: {paper}", { paper: PV_PAPERS.find((x) => x[0] === kind)[1] }));
  }
  async function pvExport(type, share) {
    const h = held(), ns = [...sel].sort((a, b) => a - b);
    toast(type === "pdf" ? t("Making the PDF…") : t("Making the pictures…"));
    try {
      await C.ink.flush();
      const base = (p.title || "Note").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100);
      if (type === "pdf") {
        const { blob, name } = await C.notes.toPdf(p, C.files.heldPdf(), C.ink.strokes, null, null, ns);
        await pvSave(blob, name, "application/pdf", share);
      } else {
        for (const n of ns) {
          const bytes = await C.notes.sheetPicture(h.handle, n, 1240, C.ink.strokes(n), null, "image/png");
          await pvSave(new Blob([bytes], { type: "image/png" }), base + " " + n + ".png", "image/png", false);
        }
      }
    } catch (e) {
      console.error(e);
      toast(type === "pdf" ? t("Couldn't make the PDF. Try again.") : t("Couldn't make the pictures. Try again."));
    }
  }

  fill(box, head, list, bar);
  box.setAttribute("tabindex", "-1");
  paintList();
  paint();
  // The page you were on is brought into view.
  requestAnimationFrame(() => { const li = list.children[at - 1]; if (li && at > 1) li.scrollIntoView({ block: "start" }); });
  return box;
}
SHEETS.pageview = { label: t("Page view"), build: pageViewSheet };
const openPageView = () => openSheet("pageview");
