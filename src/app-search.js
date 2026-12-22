// Waypage's shell (1.45.11 split): finding things in the library.
// Search over titles and text, the filters, the sort orders and the
// dropdown control they share. See app.js for how the parts share.
// ---- Search ----
// Titles, sites, tags and folders as you type; the pages' words after a
// pause. Matching ignores case, accents, Hebrew niqqud and Arabic
// harakat, and every word typed has to be there.

const fold = (s) => String(s || "").normalize("NFKD").replace(/[\p{M}\u0640]/gu, "").toLocaleLowerCase();
const terms = () => fold(state.query).split(/\s+/).filter(Boolean);
// id → { text, folded } once read; filled the first time a search needs it.
const texts = new Map();
let reading = null, searching = false;

function metaMatch(p, ts) {
  const hay = fold([p.title, siteOf(p), p.folder, ...(p.tags || []).map((t) => "#" + t)].join(" "));
  return ts.every((t) => hay.includes(t));
}

// The sentence the words were found in, trimmed to a line or two.
function snippet(p, ts) {
  const got = texts.get(p.id);
  if (!got) return null;
  if (!ts.every((t) => got.folded.includes(t))) return null;
  const lines = got.text.split("\n");
  for (const line of lines) {
    const f = fold(line);
    if (!f.includes(ts[0])) continue;
    const sentences = line.split(/(?<=[.!?\u05C3\u06D4])\s+/);
    const s = sentences.find((x) => fold(x).includes(ts[0])) || line;
    if (s.length <= 160) return s;
    const at = Math.max(0, fold(s).indexOf(ts[0]) - 60);
    return (at ? "…" : "") + s.slice(at, at + 150).trim() + "…";
  }
  return null;
}

// Reads every page's text that isn't in memory yet: text.txt, or for a
// page saved before 0.16.0 its page.html, writing text.txt for next time.
function readTexts() {
  if (reading) return reading;
  const todo = state.pages.filter((p) => !texts.has(p.id));
  if (!todo.length) return Promise.resolve();
  reading = (async () => {
    let done = 0;
    for (const p of todo) {
      let text = await C.store.readText(p.id);
      if (text == null) {
        try {
          const html = await C.store.readPage(p.id);
          text = html ? C.save.plainText(new DOMParser().parseFromString(html, "text/html").body) : "";
          if (html) C.store.writeText(p.id, text).catch(() => {});
        } catch (e) { text = ""; }
      }
      texts.set(p.id, { text, folded: fold(text) });
      done++;
      if (todo.length > 10 && done % 5 === 0) searchNote(t("Searching the text of your clips · {done} of {total}", { done, total: todo.length }));
    }
  })().finally(() => { reading = null; });
  return reading;
}

function searchNote(text) {
  const note = $("searchNote");
  note.textContent = text || "";
  note.hidden = !text;
}

let searchTimer = null;
function onSearch() {
  state.query = $("librarySearch").value;
  $("searchClear").hidden = !state.query;
  renderLibrary();
  clearTimeout(searchTimer);
  if (!terms().length) { searching = false; searchNote(""); return; }
  searching = true;
  searchTimer = setTimeout(async () => {
    await readTexts();
    searching = false;
    searchNote("");
    if (terms().length) renderLibrary();
  }, 300);
}

function clearSearch() {
  $("librarySearch").value = "";
  onSearch();
}

// The search field is always at the top of every place that has
// something to search (2026-11, Daniel: no search icon, no option).
function paintSearch() {
  if (postPlace() || state.place === "discover") return;
  $("searchBox").hidden = !state.pages.length;
}
function openSearch() {
  paintSearch();
  window.scrollTo({ top: 0, behavior: M.reduced() ? "auto" : "smooth" });
  $("librarySearch").focus({ preventScroll: true });
}

// ---- Searching Feeds and Newsletters ----
// The posts (or emails) the place lists, in the feed or address picked:
// titles, summaries, feed names, sites and senders, every word typed.
// The field sits at the top of the list. Leaving the place empties it.
let postQuery = "";
const postPlace = () => state.place === "feeds" || state.place === "newsletters";
const postTerms = () => fold(postQuery).split(/\s+/).filter(Boolean);
function postMatch(f, it, ts) {
  const mail = state.place === "newsletters";
  const hay = fold([it.title, it.summary, f.title, mail ? senderOf(f, it) : hostOf(it.url)].join(" "));
  return ts.every((t) => hay.includes(t));
}
const renderPosts = () => (state.place === "feeds" ? renderFeeds() : state.place === "newsletters" ? renderNewsletters() : null);
const postBoxes = {};
function postSearchBox() {
  const place = state.place;
  let box = postBoxes[place];
  if (!box) {
    const label = place === "feeds" ? t("Search your feeds") : t("Search your newsletters");
    const input = el("input", { type: "search", placeholder: label, "aria-label": label, autocomplete: "off", autocapitalize: "off",
      spellcheck: "false", enterkeyhint: "search", dir: "auto" });
    const clear = el("button", { class: "icon-btn search-clear", type: "button", "aria-label": t("Clear search") });
    clear.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
    input.addEventListener("input", () => { postQuery = input.value; renderPosts(); });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (postQuery) { postQuery = ""; renderPosts(); }
      else input.blur();
    });
    clear.addEventListener("click", () => { postQuery = ""; renderPosts(); input.focus(); });
    box = el("div", { class: "search post-search", role: "search" }, input, clear);
    box.insertAdjacentHTML("afterbegin", '<svg class="search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="M16 16l4.5 4.5"></path></svg>');
    postBoxes[place] = box;
  }
  const input = box.querySelector("input");
  if (input.value !== postQuery) input.value = postQuery;
  box.querySelector(".search-clear").hidden = !postQuery;
  return box;
}
// The list under the field is rebuilt; the field stays, keeping its focus.
function fillPosts(root, box, nodes) {
  for (const n of [...root.children]) if (n !== box) n.remove();
  if (root.firstChild !== box) root.prepend(box);
  root.append(...nodes);
}
function openPostSearch() {
  window.scrollTo({ top: 0, behavior: M.reduced() ? "auto" : "smooth" });
  const box = postBoxes[state.place];
  if (box) box.querySelector("input").focus({ preventScroll: true });
}
function leavePostSearch() {
  postQuery = "";
}

// ---- Filters and order ----

const unread = (p) => !p.finished && !(p.at > 0.02);
function shown(p) {
  const f = state.filter;
  if (f === "unread") return unread(p);
  if (f === "finished") return !!p.finished;
  if (f === "favourites") return !!p.fav;
  if (f === "highlights") return !!(p.marks && p.marks.length) || hasDrawnMarks(p);
  if (f === "notes") return !!p.note;
  if (f === "here") return fileWhere(p) === "here";
  if (f.startsWith("#")) return (p.tags || []).some((t) => sameTag(t, f.slice(1)));
  return true;
}

const FILTER_NAMES = { unread: t("Unread"), finished: t("Finished"), favourites: t("Favourites"), highlights: t("Highlighted"), notes: t("Notes"), here: t("Only on this phone") };
const filterName = () => FILTER_NAMES[state.filter] || state.filter;

function setFilter(f) {
  if (typeof f !== "string" || !f) f = "all";
  state.filter = f;
  store(FILTER_KEY, f);
  renderLibrary();
}

// Show and Order (0.28.0), over everything the library lists: one
// dropdown each, so a long tag list waits in a menu instead of a row of
// capsules. Rebuilt only when what they show changes, so a save landing
// doesn't close a menu that's open.
function renderTools() {
  const tags = allTags();
  const sig = [state.pages.length > 0, state.filter, state.sort, state.pages.some((p) => p.marks && p.marks.length), state.pages.some((p) => p.note), state.pages.some((p) => fileWhere(p) === "here"), tags.join("\u0000"), load(TAG_ROW_KEY, true)].join("|");
  if (libTools.dataset.sig === sig) return;
  libTools.dataset.sig = sig;
  libTools.hidden = !state.pages.length;
  if (libTools.hidden) { $("libTags").hidden = true; return; }
  fill(libTools, dropdown({
    label: t("Show"), cls: "start show-wrap" + (state.filter === "all" ? "" : " on"),
    icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    options: [{ value: "all", label: t("All") },
      // Once there is a note (2.0.0), all of them in one list, right under All clips.
      ...(state.pages.some((p) => p.note) || state.filter === "notes" ? [{ value: "notes", label: t("All notes") }] : []),
      ...(state.pages.some((p) => fileWhere(p) === "here") || state.filter === "here" ? [{ value: "here", label: t("Only on this phone") }] : []),
      { value: "unread", label: t("Unread") }, { value: "finished", label: t("Finished") }, { value: "favourites", label: t("Favourites") },
      ...(state.pages.some((p) => p.marks && p.marks.length) || state.filter === "highlights" ? [{ value: "highlights", label: t("Highlighted") }] : []),
      ...(tags.length ? [{ head: t("Tags") }, ...tags.map((t) => ({ value: "#" + t, label: "#" + t }))] : [])],
    value: state.filter,
    onpick: setFilter,
  }), el("div", { class: "lib-tools-end" }, sortControl()));
  renderTagRow(tags);
}

// The tags as a row of chips under Show and Order (2026-11, Daniel's ask:
// tags were hard to find behind Show). A tap shows a tag's clips and
// another goes back to all; Edit tags opens Settings › Library › Tags.
// Phone width only: a big screen has them in the sidebar.
function renderTagRow(tags) {
  const row = $("libTags");
  row.hidden = !tags.length || !load(TAG_ROW_KEY, true);
  if (row.hidden) return;
  const at = state.filter.startsWith("#") ? tags.find((x) => sameTag(x, state.filter.slice(1))) : null;
  const chip = (x) => {
    const on = x === at;
    return el("button", { class: "chip" + (on ? " on" : ""), type: "button", "aria-pressed": String(on), dir: "auto",
      onclick: () => setFilter(on ? "all" : "#" + x) }, x, on ? el("span", { class: "chip-x", "aria-hidden": "true" }, "×") : null);
  };
  fill(row, ...(at ? [at] : []).concat(tags.filter((x) => x !== at)).map(chip),
    el("button", { class: "chip chip-quiet", type: "button", onclick: () => openSettings(false, "tags") }, t("Edit tags")));
  if (at) row.scrollLeft = 0;
}


const SORTS = [["saved", t("Newest saved")], ["read", t("Last read")], ["length", t("Longest")], ["site", t("Site")]];
const BY = {
  saved: (a, b) => (b.savedAt || 0) - (a.savedAt || 0),
  read: (a, b) => (b.readAt || 0) - (a.readAt || 0) || (b.savedAt || 0) - (a.savedAt || 0),
  length: (a, b) => (b.minutes || 0) - (a.minutes || 0),
  site: (a, b) => siteOf(a).localeCompare(siteOf(b)) || a.title.localeCompare(b.title),
};
const sorted = (list) => [...list].sort(BY[state.sort] || BY.saved);

function sortControl() {
  return dropdown({
    label: t("Order"), cls: "end sort-wrap",
    icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>',
    options: SORTS.map(([value, label]) => ({ value, label })),
    value: BY[state.sort] ? state.sort : "saved",
    onpick: (v) => { state.sort = v; store(SORT_KEY, v); renderLibrary(); },
  });
}

const tagRowSwitch = () => switchRow(t("Tag row"), t("Your tags under Show and Order"), load(TAG_ROW_KEY, true), (on) => { store(TAG_ROW_KEY, on); renderLibrary(); });

// The library's View button: its layout, here as in Settings, Library.
// Since 2026-12-15 (Daniel's pick) each layout is a small drawing of it,
// and what the library shows are chips that turn on and off, not switches.
const LAYOUT_DRAWINGS = (() => {
  const box = (x, y, w, h) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="currentColor" opacity=".55"/>';
  const line = (x, y, w) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="3" rx="1.5" fill="currentColor" opacity=".35"/>';
  const row = (y, a, b) => box(2, y, 8, 10) + line(13, y + 1, a) + line(13, y + 6, b);
  return {
    shelf: box(2, 2, 12, 17) + box(17, 2, 12, 17) + box(32, 2, 12, 17) + box(47, 2, 12, 17) + row(26, 40, 26) + row(40, 44, 30),
    list: row(2, 44, 28) + row(15, 40, 24) + row(28, 46, 30) + row(41, 38, 22),
    grid: [2, 23, 44].map((x) => box(x, 2, 18, 22) + box(x, 28, 18, 22)).join(""),
  };
})();
function layoutFace(l) {
  const f = document.createDocumentFragment(), pic = el("span", { class: "layout-pic", "aria-hidden": "true" });
  pic.innerHTML = '<svg viewBox="0 0 64 52" width="64" height="52">' + LAYOUT_DRAWINGS[l.value] + "</svg>";
  f.append(pic, el("span", null, l.label));
  return f;
}
function showChip(icon, label, on, set) {
  const b = el("button", { class: "chip show-chip" + (on ? " on" : ""), type: "button", "aria-pressed": String(on) }, svgIcon(icon, 18), label);
  b.addEventListener("click", () => {
    on = !on;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    set(on);
  });
  return b;
}
function libViewSheet() {
  return el("div", { class: "page-controls lib-view" },
    el("h2", { class: "menu-title" }, t("View options")),
    seg("libViewLayout", t("Layout"), LAYOUTS.map((l) => ({ value: l.value, label: layoutFace(l) })), layout(), (v) => {
      store(LAYOUT_KEY, v);
      renderLibrary();
    }, "layout-tiles"),
    el("h3", { class: "overline" }, t("Show")),
    el("div", { class: "show-chips", role: "group", "aria-label": t("Show") },
      showChip("continue", t("Continue"), load(CONTINUE_KEY, true), (on) => { store(CONTINUE_KEY, on); renderLibrary(); }),
      allFolders().some(isSeriesFolder) ? showChip("shelves", t("Series"), load(SERIES_APART_KEY, true), (on) => { store(SERIES_APART_KEY, on); renderLibrary(); if (pinned.matches) renderSide(); }) : null,
      allTags().length ? showChip("tag", t("Tags"), load(TAG_ROW_KEY, true), (on) => { store(TAG_ROW_KEY, on); renderLibrary(); }) : null));
}

// Our own dropdown (0.26.0), in place of the system's <select>: a
// button showing the choice, and a small menu that arrives under it.
// Arrow keys move through it, Escape or a tap outside puts it away.
// One drop-down open at a time (Daniel's ask): opening one closes the
// other, as a tap anywhere else does.
let dropdownOpen = null;
// A drag or wheel in a menu moves only the menu (2026-11, Daniel: the
// page behind scrolled with it). overscroll-behavior covers a menu that
// scrolls, but not one too short to, nor an iPhone before iOS 16.
function holdScroll(m) {
  let y = 0;
  const stuck = (dy) => m.scrollHeight <= m.clientHeight + 1 || (dy > 0 && m.scrollTop <= 0) || (dy < 0 && m.scrollTop + m.clientHeight >= m.scrollHeight - 1);
  m.addEventListener("touchstart", (e) => { y = e.touches[0].clientY; }, { passive: true });
  m.addEventListener("touchmove", (e) => {
    const dy = e.touches[0].clientY - y;
    y = e.touches[0].clientY;
    if (e.cancelable && stuck(dy)) e.preventDefault();
  }, { passive: false });
  m.addEventListener("wheel", (e) => { if (stuck(-e.deltaY)) e.preventDefault(); }, { passive: false });
}
// A list longer than its menu shows it (2026-11, Daniel's pick): a thin
// bar on the inner edge, its handle where you are and as long as what's
// in view, and a fade over the edge that has more past it.
function scrollHints(m) {
  if (m.scrollHeight <= m.clientHeight + 1) return;
  m.classList.add("scrolls");
  const rail = el("div", { class: "dropdown-rail", "aria-hidden": "true" },
    el("span", { class: "dropdown-fade top" }), el("span", { class: "dropdown-fade end" }), el("span", { class: "dropdown-track" }, el("span", { class: "dropdown-thumb" })));
  m.append(rail);
  const [top, end, track] = rail.children, thumb = track.firstChild;
  const paint = () => {
    const h = m.clientHeight, room = h - 8, span = m.scrollHeight - h;
    const th = Math.max(28, room * h / m.scrollHeight);
    track.style.height = room + "px";
    thumb.style.height = th + "px";
    thumb.style.transform = "translateY(" + (span > 0 ? (room - th) * m.scrollTop / span : 0) + "px)";
    top.style.bottom = h - 40 + "px";
    top.classList.toggle("on", m.scrollTop > 1);
    end.classList.toggle("on", m.scrollTop < span - 1);
  };
  m.addEventListener("scroll", paint, { passive: true });
  paint();
}
// A sideways row (feed, newsletter and tag chips, collections, covers)
// hides its scroll bar, so a mouse had no way along it (2026-12, Daniel).
// With a mouse the wheel moves it sideways and a drag pulls it; at its
// end the wheel goes back to the page. Touch is left as it was.
const SIDE_ROWS = ".filters, .lib-tags, .folder-strip, .dz-covers, .cover-grid, .seg.scroll";
const sideRoom = (s) => s.scrollWidth - s.clientWidth;
document.addEventListener("wheel", (e) => {
  if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  const s = e.target.closest && e.target.closest(SIDE_ROWS);
  if (!s || sideRoom(s) < 2) return;
  const rtl = getComputedStyle(s).direction === "rtl";
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? s.clientWidth : 1);
  const at = Math.abs(s.scrollLeft);
  if ((dy < 0 && at <= 0) || (dy > 0 && at >= sideRoom(s) - 1)) return;
  e.preventDefault();
  s.scrollBy({ left: rtl ? -dy : dy });
}, { passive: false });
let sideDrag = null;
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  const s = e.target.closest(SIDE_ROWS);
  if (s && sideRoom(s) > 1) sideDrag = { s, x: e.clientX, left: s.scrollLeft, on: false };
});
document.addEventListener("pointermove", (e) => {
  const d = sideDrag;
  if (!d) return;
  if (!(e.buttons & 1)) { sideDrag = null; return; }
  const dx = e.clientX - d.x;
  if (!d.on && Math.abs(dx) < 6) return;
  if (!d.on) { d.on = true; d.s.classList.add("side-dragging"); }
  d.s.scrollLeft = d.left - dx;
});
document.addEventListener("pointerup", () => {
  const d = sideDrag;
  sideDrag = null;
  if (!d || !d.on) return;
  d.s.classList.remove("side-dragging");
  // The button let go at the end of a drag isn't a tap on it.
  const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
  addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", eat, true));
});
// A cover's picture would start the browser's own drag instead.
document.addEventListener("dragstart", (e) => { if (e.target.closest && e.target.closest(SIDE_ROWS) && !e.target.closest("[draggable=true]")) e.preventDefault(); });
function dropdown(o) {
  let value = o.value;
  const face = el("span", { class: "dropdown-face" });
  const btn = el("button", { class: "dropdown-btn", type: "button", "aria-haspopup": "listbox", "aria-expanded": "false" }, face);
  if (o.icon) btn.insertAdjacentHTML("afterbegin", o.icon);
  btn.insertAdjacentHTML("beforeend", '<svg class="dropdown-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
  const wrap = el("div", { class: "dropdown " + (o.cls || "") }, btn);
  const show = () => {
    const at = o.options.find((x) => !x.head && x.value === value) || (o.placeholder ? { label: o.placeholder } : o.options[0]);
    const empty = !!o.placeholder && at.label === o.placeholder;
    face.textContent = at.label;
    // A mark after the words (a sort's ↑ or ↓), and what it means to a screen reader.
    if (at.mark) face.append(at.mark.cloneNode(true));
    face.style.cssText = at.style || "";
    face.classList.toggle("unset", empty);
    btn.setAttribute("aria-label", empty ? o.label : o.label + ": " + at.label + (at.markLabel ? ", " + at.markLabel : ""));
  };
  let menu = null;
  const outside = (e) => { if (!wrap.contains(e.target)) close(false); };
  function close(focus) {
    if (!menu) return;
    const m = menu;
    menu = null;
    if (dropdownOpen === close) dropdownOpen = null;
    m.style.pointerEvents = "none";
    btn.setAttribute("aria-expanded", "false");
    const g = wrap.closest(".group");
    document.removeEventListener("pointerdown", outside, true);
    M.dropOut(m, btn.getBoundingClientRect()).then(() => {
      m.remove();
      if (g && !menu) g.classList.remove("menu-open");
    });
    if (focus) btn.focus();
  }
  // In a sheet or other scrolling box (0.34.1), a menu fits inside it:
  // it opens upward when there's more room above and scrolls in itself,
  // so the box under it doesn't scroll and stay moved. On the page, a
  // menu opened low on the screen scrolls the page up instead.
  // In a sheet too short for it (Export, 1.50.0), the menu leaves the
  // sheet and drops up (or down) over the screen, the sheet left as it is.
  function fit(m) {
    let box = null, sc = null;
    for (let p = wrap.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowY)) { sc = p; box = p.getBoundingClientRect(); break; }
    }
    if (!box) { m.scrollIntoView({ block: "nearest" }); return false; }
    const b = btn.getBoundingClientRect(), gap = 8, need = m.scrollHeight;
    const safe = safeInsets(), foot = innerHeight - safe.bottom;
    const roomIn = Math.max(Math.min(box.bottom, foot) - b.bottom, b.top - Math.max(box.top, safe.top)) - gap;
    if (need > roomIn && sc.closest(".sheet")) {
      const w = m.getBoundingClientRect(), upRoom = b.top - safe.top - gap * 2, downRoom = foot - b.bottom - gap * 2;
      const up = need > downRoom && upRoom > downRoom;
      Object.assign(m.style, { position: "fixed", left: w.left + "px", width: w.width + "px", right: "auto",
        top: up ? "auto" : b.bottom + gap + "px", bottom: up ? innerHeight - b.top + gap + "px" : "auto" });
      if (need > (up ? upRoom : downRoom)) m.style.maxHeight = (up ? upRoom : downRoom) + "px";
      // The sheet's will-change: transform makes "fixed" count from the
      // sheet, not the screen: move it by what's measured.
      const r = m.getBoundingClientRect();
      if (up) m.style.bottom = innerHeight - b.top + gap + (r.bottom - (b.top - gap)) + "px";
      else m.style.top = b.bottom + gap - (r.top - (b.bottom + gap)) + "px";
      m.style.left = w.left - (r.left - w.left) + "px";
      m.classList.toggle("up", up);
      return up;
    }
    const below = Math.min(box.bottom, foot) - b.bottom - gap;
    const above = b.top - Math.max(box.top, safe.top) - gap;
    const up = need > below && above > below;
    m.classList.toggle("up", up);
    if (need > (up ? above : below)) m.style.maxHeight = Math.max(up ? above : below, 132) + "px";
    return up;
  }
  function open() {
    if (dropdownOpen) dropdownOpen(false);
    dropdownOpen = close;
    const nodes = o.options.map((x) => {
      if (x.head) return el("div", { class: "dropdown-head", role: "presentation" }, x.head);
      const check = el("span", { class: "dropdown-check", "aria-hidden": "true" });
      if (x.value === value) check.innerHTML = CHECK;
      return el("button", { class: "dropdown-item", type: "button", role: "option", "aria-selected": String(x.value === value),
        onclick: () => {
          const changed = x.value !== value;
          value = x.value;
          show();
          // The new choice pops into the face (1.48.0).
          if (changed) { face.classList.remove("changed"); void face.offsetWidth; face.classList.add("changed"); }
          close(true);
          // `again`: picking the chosen one again counts too (a sort turns round).
          if (changed || o.again) o.onpick(x.value);
        } },
        el("span", { class: "dropdown-text", dir: "auto", style: x.style || null }, x.label, x.sample || null, x.mark ? x.mark.cloneNode(true) : null), check);
    });
    const items = nodes.filter((x) => x.tagName === "BUTTON");
    menu = el("div", { class: "dropdown-menu", role: "listbox", "aria-label": o.label }, ...nodes);
    menu.addEventListener("keydown", (e) => {
      const i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus(); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); items[e.key === "Home" ? 0 : items.length - 1].focus(); }
      else if (e.key === "Tab") close(false);
    });
    holdScroll(menu);
    wrap.append(menu);
    btn.setAttribute("aria-expanded", "true");
    const g = wrap.closest(".group");
    if (g) g.classList.add("menu-open");
    fit(menu);
    scrollHints(menu);
    M.dropIn(menu, btn.getBoundingClientRect());
    document.addEventListener("pointerdown", outside, true);
    (items.find((b) => b.getAttribute("aria-selected") === "true") || items[0]).focus({ preventScroll: true });
  }
  btn.addEventListener("click", () => (menu ? close(true) : open()));
  btn.addEventListener("keydown", (e) => { if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !menu) { e.preventDefault(); open(); } });
  show();
  wrap.set = (v) => { value = v; show(); };
  return wrap;
}
