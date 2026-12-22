// Waypage's shell (1.14.0): moving between screens, the
// reader around the page (brightness, contents, Read aloud, highlights,
// its sheets) and the image viewer. See app.js for how the parts share.
// ---- Screens ----
// The reader and Settings are pushed over the library, which stays laid
// out underneath (covered, not hidden) so its scroll position survives. Each
// push is a history entry, so Android's back gesture pops it.

// The reader can open over a folder's screen; everything else is over the library.
// Settings can open over a clip too (Narrate's More speech engines).
const below = (screen) => ((screen.id === "readerView" || screen.id === "batchView") && state.folder ? $("folderView")
  : screen.id === "settingsView" && state.open ? $("readerView")
  : screen.id === "sectionView" ? $("settingsView")
  : screen.id === "newsView" && state.section ? $("sectionView")
  : screen.id === "newsView" && state.settings ? $("settingsView") : $("libraryView"));

// Big screens (1.5.0). From 700 px wide (a tablet) the save field moves
// up beside the menu button, Settings' menu stays beside the section it
// opened, and sheets open as dialogs and panels. From 1024 px (a laptop,
// a tablet held sideways) the sidebar stays open beside the library.
const mq = (q) => (window.matchMedia ? matchMedia(q) : { matches: false, addEventListener() {} });
const wide = mq("(min-width: 700px)");
const pinned = mq("(min-width: 1024px)");
// The sidebar is drawn when it's open over the page or pinned beside it.
const sideShown = () => state.side || pinned.matches;

// A screen underneath another is covered (1.28.2): hidden from assistive
// tech, and focus that lands in it is sent back up. It was `inert`, which
// restyles every card in the library (50 ms and more on a phone with a
// big library) each time a screen or the sidebar opened or closed. Taps
// can't reach it anyway: the screen above, a catch or a sheet covers it.
function cover(node, on) {
  if (!!node.dataset.covered === on) return;
  if (on) { node.dataset.covered = "1"; node.setAttribute("aria-hidden", "true"); }
  else { delete node.dataset.covered; node.removeAttribute("aria-hidden"); }
}
const covered = (node) => !!node.dataset.covered;
document.addEventListener("focusin", (e) => {
  if (!e.target.closest || !e.target.closest("[data-covered]")) return;
  const tops = [...document.querySelectorAll(".screen:not([hidden]):not([data-covered]), #sidebar:not([hidden]):not([data-covered]), #menuSheet:not([hidden])")];
  const top = tops[tops.length - 1];
  // A sheet on its way down (state.menu already gone) gives focus back
  // at once: a tap in the screen it uncovers isn't sent into its fields.
  if (top && top.id === "menuSheet" && !state.menu) return;
  const first = top && [...top.querySelectorAll("button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex=\"-1\"])")].find((n) => n.getClientRects().length);
  if (first) first.focus({ preventScroll: true }); else e.target.blur();
});

// Each push counts, so a pop's animation ending after the same screen
// was pushed again (back, then a quick tap on it) doesn't hide it and
// leave the screen underneath covered.
const pushes = new WeakMap();

// The panel just tapped (a card, a collection, Continue reading, a
// collection's Continue button), so the screen it opens grows out of
// it. Opening a page reads its file first, hence the second's grace.
let tapped = null;
const zoomed = new WeakMap();
document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest(".card-open, .folder-go, .folder-narrate, .post-open");
  const panel = t && (t.classList.contains("folder-go") ? t : t.closest(".folder-go-row, .card, .tile, .post"));
  tapped = panel ? { rect: panel.getBoundingClientRect(), radius: parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0, at: Date.now(), panel, key: panelKey(panel) } : null;
}, true);
// The same panel after the library is drawn again (1.11.1), so Back
// shrinks into where it is now and as it looks now.
function panelKey(n) {
  const q = (a, v) => "[" + a + '="' + CSS.escape(v) + '"]';
  const sec = n.closest("#library > [data-key]");
  const pre = sec && sec !== n ? q("data-key", sec.dataset.key) + " " : "";
  if (n.dataset.ids) return pre + "." + n.classList[0] + q("data-ids", n.dataset.ids);
  if (n.dataset.name) return ".tile" + q("data-name", n.dataset.name);
  if (n.dataset.key) return q("data-key", n.dataset.key);
  if (n.classList.contains("folder-go")) return ".folder-go";
  if (n.classList.contains("folder-go-row")) return ".folder-go-row";
  return n.id ? "#" + CSS.escape(n.id) : "";
}
function panelNow(from, under) {
  let n = from.panel;
  if ((!n || !n.isConnected) && from.key && under) n = under.querySelector(from.key);
  if (!n || !n.isConnected || !n.offsetParent) return null;
  const r = n.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight && r.width ? { rect: r, panel: n } : null;
}
function zoomFrom(screen) {
  const t = tapped;
  tapped = null;
  if (!t || Date.now() - t.at > 1500 || (screen.id !== "readerView" && screen.id !== "folderView")) return null;
  return t;
}

// On a big screen (1.5.0) Save with options opens as a dialog and
// Downloads and Sync (1.28.0) as panels under their buttons, each over a catch that closes
// it; a post opened from Feeds at 1280 px reads in a pane beside them.
const DIALOGS = { batchView: "dialog", downloadsView: "panel", syncView: "panel" };
const asDialog = (screen) => (wide.matches && DIALOGS[screen.id]) || "";
// The button a dialog or panel grows out of (1.11.0).
const ANCHORS = { batchView: "severalBtn", downloadsView: "downloadsBtn", syncView: "syncBtn" };
const anchorOf = (screen) => { const b = ANCHORS[screen.id] && $(ANCHORS[screen.id]); return b && b.offsetParent ? b : null; };
const asPane = (screen) => screen.id === "readerView" && pinned.matches && innerWidth >= 1280 && state.place !== "library" && !state.folder;

function pushScreen(screen) {
  pushes.set(screen, (pushes.get(screen) || 0) + 1);
  // In Settings' window a section takes the pane at once, like a tab.
  if (screen.id === "sectionView" && wide.matches) {
    screen.dataset.beside = "1";
    screen.hidden = false;
    return Promise.resolve();
  }
  if (screen.id === "settingsView" && wide.matches) return openWin(screen);
  delete screen.dataset.beside;
  const dialog = asDialog(screen);
  if (dialog || asPane(screen)) {
    const again = !screen.hidden && !screen.dataset.leaving;
    delete screen.dataset.leaving;
    if (dialog) {
      screen.dataset.dialog = dialog;
      const c = $("screenCatch");
      c.classList.toggle("clear", dialog === "panel");
      c.hidden = false;
      M.dim(c, true);
      const n = pushes.get(screen);
      afterSettle(() => { if (pushes.get(screen) === n && !screen.hidden && !screen.dataset.leaving) cover(below(screen), true); });
    } else screen.dataset.pane = "1";
    screen.hidden = false;
    showAloudBar();
    if (again) return Promise.resolve();
    const from = dialog && anchorOf(screen);
    return dialog ? M.dialogIn(screen, from && from.getBoundingClientRect()) : M.push(screen);
  }
  delete screen.dataset.dialog;
  delete screen.dataset.pane;
  delete screen.dataset.leaving;
  const under = below(screen);
  screen.hidden = false;
  showAloudBar();
  const from = zoomFrom(screen);
  if (from) zoomed.set(screen, from); else zoomed.delete(screen);
  const moved = from ? M.grow(screen, from.rect, from.radius, from.panel) : M.push(screen, under);
  // The screen underneath goes inert once this one covers it: in a big
  // library that restyles every card, which held the push's first frame
  // back by a tenth of a second on a phone (0.30.4).
  const n = pushes.get(screen);
  moved.then(() => { if (pushes.get(screen) === n && !screen.hidden && !screen.dataset.leaving) cover(under, true); });
  return moved;
}
// Settings on a big screen (1.49.0): a window over the library that
// fades in by the gear it was opened from, like Downloads and Sync. Until then the whole screen slid in from the
// right and its menu crossed the window to land on the left. Its menu
// and section are still the two screens they are on a phone, inside
// #settingsWin, which is their box (display: contents on a phone).
let winGone = Promise.resolve(), winTurn = 0;
const gear = () => ($("settingsBtn").offsetParent ? $("settingsBtn") : null);
function openWin(screen) {
  const win = $("settingsWin"), c = $("screenCatch");
  const again = !!win.dataset.open && !win.dataset.leaving;
  winTurn++;
  delete win.dataset.leaving;
  win.dataset.open = "1";
  screen.hidden = false;
  c.classList.remove("clear");
  c.hidden = false;
  M.dim(c, true);
  const n = pushes.get(screen);
  afterSettle(() => {
    if (pushes.get(screen) !== n || win.dataset.leaving) return;
    cover(below(screen), true);
    cover($("sidebar"), true);
  });
  if (again) return Promise.resolve();
  const from = gear();
  $("settingsBack").focus({ preventScroll: true });
  return M.dialogIn(win, from && from.getBoundingClientRect());
}
function closeWin(screen, hide) {
  const win = $("settingsWin"), c = $("screenCatch"), n = pushes.get(screen), t = ++winTurn;
  win.dataset.leaving = "1";
  M.dim(c, false).then(() => { if (winTurn === t) c.hidden = true; });
  cover(below(screen), false);
  cover($("sidebar"), false);
  const to = gear();
  winGone = M.dialogOut(win, to && to.getBoundingClientRect()).then(() => {
    if (pushes.get(screen) !== n || winTurn !== t) return;
    delete win.dataset.open;
    delete win.dataset.leaving;
    hide();
    const b = gear();
    const a = document.activeElement;
    if (b && (!a || a === document.body || a.closest("#settingsWin"))) b.focus({ preventScroll: true });
  });
  return winGone;
}

// Heavy work after an animation's first frame, so it starts at once.
const afterStart = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));
// Work after a spring has all but landed (0.30.8).
const afterSettle = (fn) => setTimeout(fn, M.reduced() ? 130 : 300);

function popScreen(screen) {
  const n = pushes.get(screen);
  const hide = () => { if (pushes.get(screen) === n) screen.hidden = true; };
  // A section closing with the window goes when the window has gone.
  if (screen.dataset.beside) return ($("settingsWin").dataset.leaving ? winGone : Promise.resolve()).then(hide);
  if (screen.id === "settingsView" && $("settingsWin").dataset.open) return closeWin(screen, hide);
  if (screen.dataset.dialog || screen.dataset.pane) {
    screen.dataset.leaving = "1";
    if (screen.dataset.dialog) {
      const c = $("screenCatch"), under = below(screen);
      M.dim(c, false).then(() => { if (screen.dataset.leaving) c.hidden = true; });
      afterSettle(() => { if (pushes.get(screen) === n) cover(under, false); });
    }
    const to = screen.dataset.dialog && anchorOf(screen);
    return (screen.dataset.dialog ? M.dialogOut(screen, to && to.getBoundingClientRect()) : M.pop(screen)).then(hide).then(() => showAloudBar());
  }
  const under = below(screen);
  screen.dataset.leaving = "1";
  const from = zoomed.get(screen);
  zoomed.delete(screen);
  // Back shrinks it into the panel it grew from, where that panel is now,
  // hidden in the same frame it lands so the panel shows at once.
  const to = from && panelNow(from, under);
  const moved = to ? M.shrink(screen, to.rect, from.radius, to.panel, hide) : M.pop(screen, under);
  afterSettle(() => { if (pushes.get(screen) === n) cover(under, false); });
  return moved.then(hide).then(() => showAloudBar());
}

function showOffline() {
  $("offlinePill").hidden = navigator.onLine;
}

let opening = null;
// A book or a PDF (1.16.0) opens the reader at once, a spinner where the
// text goes, and shows the text once it's laid out and in place: a big
// EPUB showed nothing for seconds, then half-styled text.
let waiting = null;
function readerWait(p, fromHistory) {
  waiting = p.id;
  const swap = state.open && $("readerView").dataset.pane && !$("readerView").dataset.leaving;
  if (state.open) { closeSheet(true); hideReadHere(); brightClose(); closeFind(true); stopGlide(); inkClose(); state.open = null; volumeWatch(); sysMenuWatch(); }
  C.reader.close();
  C.files.closeHeld();
  $("readerView").classList.add("waiting");
  $("readerView").classList.remove("bar-away");
  $("bright").hidden = true;
  $("readerContents").hidden = true;
  $("readerTranslate").hidden = true;
  $("readerNow").textContent = t("Contents");
  $("readerContents").setAttribute("aria-label", t("Contents"));
  paintReaderName(p);
  if (!fromHistory) swap ? history.replaceState(readerState(p), "") : history.pushState(readerState(p), "");
  pushScreen($("readerView"));
}
function stopWaiting() {
  waiting = null;
  $("readerView").classList.remove("waiting");
}
async function openPage(id, fromHistory) {
  const p = state.pages.find((x) => x.id === id);
  if (!p || (!fromHistory && opening === id)) return;
  // An audiobook read along with a book opens the book (app-listen.js).
  const to = listenRedirect(p);
  if (to) return openPage(to, fromHistory);
  let html, trouble = null;
  opening = id;
  const wait = !!p.file;
  if (wait) readerWait(p, fromHistory);
  try {
    html = p.link || p.note ? await openLinked(p) : await C.store.readPage(id);
  } catch (e) {
    html = null;
    trouble = e instanceof C.files.FileError ? e.message : null;
  } finally { opening = null; }
  // Gone back, or on to another clip, while it was coming.
  if (wait && waiting !== id) return;
  if (!html) {
    toast(trouble || t("This clip's file is missing. Delete it and save it again."));
    if (wait) { stopWaiting(); popScreen($("readerView")); if (history.state && history.state.view === "reader") history.back(); }
    return;
  }
  // Another post in the Feeds pane takes the place of the one there.
  const swap = state.open && $("readerView").dataset.pane && !$("readerView").dataset.leaving;
  if (!fromHistory && !wait) swap ? history.replaceState(readerState(p), "") : history.pushState(readerState(p), "");
  timingNote("open " + (html ? html.length : 0) + " characters" + (p.file ? ", a file" : ""));
  const shown = show(p, html);
  if (!wait) pushScreen($("readerView"));
  // A big book shows its place before the rest of it is in (reader.js).
  await Promise.race([shown, C.reader.shown()]);
  timingNote("shown" + (C.reader.filling ? ", the rest filling in" : ""));
  C.reader.whole().then(() => setTimeout(() => { const g = C.reader.geometry(); if (g) timingNote("book: " + g); }, 1500));
  if (C.reader.filling) C.reader.whole().then(() => timingNote("whole book in"));
  if (wait) {
    const d = $("readerFrame").contentDocument;
    await Promise.race([Promise.all([
      d && d.fonts ? d.fonts.ready : null,
      p.link || p.note ? new Promise((first) => C.files.drawNear($("readerFrame"), first)) : null,
    ]), new Promise((r) => setTimeout(r, 4000))]);
    // The place it was left is set the frame after the fonts are in.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (waiting !== id) return;
    stopWaiting();
  } else if (p.link || p.note) C.files.drawNear($("readerFrame"));
  $("readerFrame").focus();
  if (markAfterOpen) {
    const id = markAfterOpen, d = $("readerFrame").contentDocument;
    markAfterOpen = null;
    // After the reader has gone back to where it was left.
    await (d && d.fonts ? d.fonts.ready : null);
    await C.reader.whole();
    const m = (p.marks || []).find((x) => x.id === id);
    requestAnimationFrame(() => { if (state.open === p && m) jumpToMark(p, m); });
  }
  furtherRead(p);
  liveOnOpen(p);
}

// The furthest-read check (1.3.0): a look at the library on GitHub as a
// clip opens, and when another device read it further and later, a
// toast offers to go there. The open never waits for it.
let openedPlaceAt = 0;
// When the place itself last moved (1.30.2): placeAt, or readAt from
// before there was one.
const placeTime = (p) => p.placeAt || p.readAt || 0;
// Each device names itself for that toast (1.4.2): what you typed in
// Settings, Sync, the name Android knows it by, or what kind of device
// it is. A guessed name reads
// "your phone", one you typed reads as you typed it.
const GUESSED_NAMES = ["phone", "tablet", "iPhone", "iPad", "computer"];
function guessedName() {
  if (C.platform.deviceName) return C.platform.deviceName;
  const ios = C.platform.ios || /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const big = Math.min(screen.width, screen.height) >= 600;
  if (ios) return big ? "iPad" : "iPhone";
  if (C.platform.native || /Android/.test(navigator.userAgent)) return big ? "tablet" : "phone";
  return "computer";
}
const deviceName = () => String(load(DEVICE_KEY, "") || "").trim().slice(0, 40) || guessedName();
function onDevice(name) {
  if (!name) return t("on your other device");
  const mine = name === deviceName();
  if (GUESSED_NAMES.includes(name)) {
    const word = { tablet: t("tablet"), phone: t("phone"), computer: t("computer") }[name] || name;
    return mine ? t("on your other {device}", { device: word }) : t("on your {device}", { device: word });
  }
  return mine ? t("on your other device") : t("on {device}", { device: name });
}
async function furtherRead(p) {
  if (!C.sync.on || C.sync.paused || !navigator.onLine || p.link || p.note) return;
  let got;
  try { got = await C.sync.peek(); } catch (e) { got = null; }
  if (!got || state.open !== p) return;
  const other = got.pages.find((x) => x && x.id === p.id) || got.pages.find((x) => x && sameUrl(x.url, p.url));
  if (!other || !(placeTime(other) > openedPlaceAt) || typeof other.at !== "number") return;
  if (Math.abs(other.at - (p.at || 0)) < 0.01 && (!other.spot || other.spot === p.spot)) return;
  const pct = Math.round(other.at * 100);
  const where = onDevice(typeof other.readOn === "string" ? other.readOn : "");
  toast(other.finished || other.at >= 0.97 ? t("Read to the end {where}.", { where: where }) : t("Read to {pct}% {where}.", { pct: pct, where: where }), t("Go there"), () => {
    if (state.open !== p) return;
    p.at = other.at;
    if (other.spot) p.spot = other.spot;
    if (other.finished) p.finished = true;
    p.readAt = p.placeAt = Math.max(placeTime(other), Date.now());
    p.readOn = deviceName();
    C.reader.jump(other.at, other.spot || "");
    savePositions();
  });
}

// A linked PDF from before 1.2.1 gets its cover a moment after it opens
// (1.2.2, 1.2.4): the card learns of it here.
const openLinked = (p) => (p.note ? C.files.openNoteItem(p) : C.files.openLinked(p));
C.files.onCover = async (p) => {
  if (!state.pages.includes(p)) return;
  await C.store.writeIndex(state.pages);
  if (!C.platform.native) await loadThumbs();
  renderLibrary();
};
// The PDF sandbox and its library take a moment to come up; with a PDF
// in the library they come up after launch, not at the first open (1.2.4).
let warmed = false;
function warmPdf() {
  if (warmed || !state.pages.some((p) => p.link && p.file && p.file.kind === "pdf")) return;
  warmed = true;
  setTimeout(() => C.pdf.warm(), 2500);
}

// The history entry for a page in the reader (and the sheet over it).
const readerState = (p, sheet, image) => ({ view: "reader", page: p.id, folder: state.folder || undefined, sheet: sheet || undefined, image: image || undefined, pack: (p.zim && p.zim.at) || undefined });

function show(p, html) {
  // Another clip opened by hand, not by reading aloud going on, stops it
  // when "Keep reading when you leave the clip" is off (1.25.0).
  if (aloud.key && aloud.key !== p.id && !aloudAuto && !load(KEEP_KEY, true)) stopAloud();
  if (skim) { C.reader.settle(); skimDrop(); }
  closeSkim();
  state.open = p;
  sysMenuWatch();
  paintReading(false);
  paintTheme();
  $("aloudPlay").style.visibility = "";
  // Opening counts as reading for the order of things (sort by read, the
  // sidebar, Continue reading). The place has a time of its own,
  // placeAt (1.30.2), set only when you move (notePosition), and sync
  // goes by that: a device that opened a clip at an older place stamped
  // readAt and sent the older place everywhere. furtherRead compares
  // with the time from before this open.
  // Only once it's been open a few seconds (1.21.0): a clip that flashed
  // up on the way somewhere else (Back through history, a wrong tap)
  // became Continue reading.
  openedPlaceAt = placeTime(p);
  movedHere = false;
  openedAt = Date.now();
  clearTimeout(openStamp);
  openStamp = setTimeout(() => {
    if (state.open !== p) return;
    p.readAt = Date.now();
    p.readOn = deviceName();
    clearTimeout(positionTimer);
    positionTimer = setTimeout(savePositions, 1500);
  }, OPEN_COUNTS);
  showOffline();
  $("readProgress").dir = $("skimTrack").dir = p.dir || "ltr";
  $("readerContents").hidden = true;
  $("readerTranslate").hidden = true;
  // A comic has no text to narrate: its button is Auto-scroll (1.49.0).
  stopGlide();
  wordless = false;
  narrateOrScroll(p);
  $("readerNow").textContent = t("Contents");
  $("readerContents").setAttribute("aria-label", t("Contents"));
  $("readerFolder").hidden =!(p.folder && !p.preview && folderPages(p.folder).length > 1);
  $("readerView").classList.remove("bar-away");
  jumpFrom = null;
  $("jumpBack").hidden = true;
  closeFind(true);
  // The rail is kept from the last clip while this one loads, so the
  // text isn't laid out twice; fitRail settles it once it's in.
  $("readerView").classList.toggle("railed", pinned.matches && readingPrefs().rail && !asPane($("readerView")));
  $("readerRail").hidden = !$("readerView").classList.contains("railed");
  fill($("railList"));
  paintReaderName(p);
  readerScrolled(p.at || 0, 0);
  if (!p.preview) C.stats.opened(p.id);
  filterScope = "";
  applyFilter(p);
  return C.reader.open($("readerFrame"), html, p, {
    at: p.at || 0, spot: p.spot || "", spotWords: p.spotWords || "", next: endLink(p), prev: startLink(p), end: spentLines(p),
    onPosition: (f, s) => notePosition(p, f, s),
    onScroll: readerScrolled,
    onImage: openImage,
    onTap: toggleBar,
    // While Narrate plays here, a double tap reads from its sentence.
    onTwice: { on: () => (aloud.state === "playing" || (aloud.state === "paused" && !audioFor(state.open))) && aloudHere() && !C.ink.on && !pictureBook(), go: aloudTwice },
    onMark: openMark,
    onSelect: showReadHere,
    pages: pagesOn(p),
    turn: turnOf(p),
    wide: readingPrefs().wide,
    top: () => $("readerView").querySelector(".reader-bar").offsetHeight,
    bottom: () => $("readFoot").offsetHeight,
    onKey: onKeys,
    onEdge: brightEdge,
    pullNext: () => pictureBook() && !!load(PULL_KEY, false),
    onPinch: textPinch,
    onSwipe: clipSwipe,
    onLink: openLink,
    onNote: openNote,
    onJump: jumped,
  }).then(() => {
    lostMarks = new Set();
    brightOpen();
    paintDim();
    volumeWatch();
    paintMarks(p);
    loadTranslation(p).then(() => autoTranslate(p));
    inkSync(p);
    paintNote();
    fitContents();
    wordless = C.reader.wordless();
    narrateOrScroll(p);
    showSection();
    fitRail();
    loadOutline(p);
    // Reading aloud carries on across clips (1.4.0): its light and
    // player show again when its clip is the one open.
    setAloud(aloud.state, aloud.index);
    // Auto-scroll went on from the chapter before (1.49.0).
    if (glide.carry && Date.now() - glide.carry < 15000 && state.open === p && scrollButtonOn(p)) startGlide();
    glide.carry = 0;
    if (aloudAuto === "here") { aloudAuto = false; C.reader.placed().then(() => { if (state.open === p) startAloud(); }); }
    else if (aloudAuto) { aloudAuto = false; startAloud(0); }
    listenOpened(p);
    lookForNarration(p);
  });
}

// ---- Dim page ----
// A slider in Layout (clips and notes) that lays a black layer over the
// page, 0 to 90 %, for reading in the dark; the bars follow at 60 % of it.
// One level for the whole app. CSS only, so the web copy has it too.
const DIM_PAGE_KEY = "waypage.pageDim";
const DIM_MAX = 0.9;
const pageDim = () => clamp(Number(load(DIM_PAGE_KEY, 0)) || 0, 0, DIM_MAX);
const dimText = (v) => (v ? Math.round(v * 100) + "%" : t("Off"));
function paintDim() {
  const v = pageDim(), view = $("readerView");
  if (v) view.style.setProperty("--page-dim", v); else view.style.removeProperty("--page-dim");
  view.classList.toggle("dimmed", v > 0);
  document.querySelectorAll('.range[data-pref="pageDim"]').forEach((r) => {
    r.value = Math.round(v * 100);
    r.setAttribute("aria-valuetext", dimText(v));
  });
  document.querySelectorAll('[data-value="pageDim"]').forEach((n) => { n.textContent = dimText(v); });
}
function setDim(v) { store(DIM_PAGE_KEY, clamp(v, 0, DIM_MAX)); paintDim(); }
function dimRow() {
  const v = pageDim();
  const r = slider(t("Dim page"), 0, 90, 5, (n) => setDim(n / 100), "pageDim");
  r.value = Math.round(v * 100);
  r.setAttribute("aria-valuetext", dimText(v));
  return el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Dim page"), el("span", { class: "rc-value", "data-value": "pageDim" }, dimText(v))),
    el("div", { class: "stepper" }, r));
}

// ---- Brightness while reading (1.10.0) ----
// A swipe up or down along the left edge of the text sets the screen's
// brightness, with a slider on the left while it moves; the slider also
// shows with the bars, to drag. The level is kept for the next clip and
// let go when the reader closes. In the app only (the Brightness plugin):
// a browser can't change the screen. Off in Settings or the Aa sheet.
const BRIGHT_KEY = "waypage.brightness";
const BRIGHT_SWIPE_KEY = "waypage.brightSwipe";
// Which side the slider and the swipe are on (1.16.0): hold the slider half a
// second, then swipe it across.
const BRIGHT_SIDE_KEY = "waypage.brightSide";
const brightSide = () => (load(BRIGHT_SIDE_KEY, "left") === "right" ? "right" : "left");
const brightOn = () => C.platform.brightness.available && load(BRIGHT_SWIPE_KEY, true) !== false;
let bright = 0.5, brightFrom = 0.5, brightSet = false, brightQueued = false, brightTimer = 0;
function paintBright() {
  const pct = Math.round(bright * 100);
  $("brightAuto").setAttribute("aria-pressed", String(!brightSet));
  $("brightFill").style.transform = "scaleY(" + bright + ")";
  $("brightTrack").setAttribute("aria-valuenow", pct);
  $("brightTrack").setAttribute("aria-valuetext", pct + "%");
}
function setBright(v) {
  bright = clamp(v, 0.01, 1);
  brightSet = true;
  paintBright();
  if (brightQueued) return;
  brightQueued = true;
  requestAnimationFrame(() => { brightQueued = false; C.platform.brightness.set(bright).catch(() => {}); });
}
function placeBright() {
  const f = $("readerFrame").getBoundingClientRect(), v = $("readerView").getBoundingClientRect();
  $("bright").style.setProperty("--frame-left", Math.max(0, f.left - v.left) + "px");
  $("bright").style.setProperty("--frame-right", Math.max(0, v.right - f.right) + "px");
  $("bright").classList.toggle("right", brightSide() === "right");
}
// To the other side, from where it was let go (`dx` along), so it glides
// the rest of the way.
function setBrightSide(side, dx = 0) {
  const box = $("bright"), was = box.getBoundingClientRect().left;
  store(BRIGHT_SIDE_KEY, side);
  box.style.transition = "none";
  box.classList.toggle("right", side === "right");
  if (brightOn()) document.querySelectorAll('input[name$="-brightSide"]').forEach((i) => { i.checked = i.value === side; });
  const now = box.getBoundingClientRect().left;
  box.style.translate = (was + dx - now) + "px 0";
  void box.offsetWidth;
  box.style.transition = "";
  box.style.translate = "";
}
async function brightOpen() {
  $("bright").hidden = !brightOn();
  if (!brightOn()) return;
  placeBright();
  const kept = Number(load(BRIGHT_KEY, 0));
  if (kept > 0) {
    bright = clamp(kept, 0.01, 1);
    brightSet = true;
    C.platform.brightness.set(bright).catch(() => {});
  } else {
    try { bright = clamp(Number((await C.platform.brightness.get()).level) || 0.5, 0.01, 1); } catch (e) { bright = 0.5; }
  }
  paintBright();
}
// Auto, under the slider (1.14.0): the phone's own level again, and kept
// so, until the next swipe.
async function brightAuto() {
  clearTimeout(brightTimer);
  if (brightSet) await C.platform.brightness.set(null).catch(() => {});
  brightSet = false;
  store(BRIGHT_KEY, 0);
  try { bright = clamp(Number((await C.platform.brightness.get()).level) || 0.5, 0.01, 1); } catch (e) { bright = 0.5; }
  paintBright();
  brightTimer = setTimeout(() => $("readerView").classList.remove("brightening"), 700);
}
function brightClose() {
  clearTimeout(brightTimer);
  $("readerView").classList.remove("brightening");
  if (brightSet) C.platform.brightness.set(null).catch(() => {});
  brightSet = false;
}
const brightEdge = {
  on: () => brightOn() && !state.sheet,
  side: brightSide,
  start() {
    clearTimeout(brightTimer);
    brightFrom = bright;
    $("readerView").classList.add("brightening");
  },
  move: (d) => setBright(brightFrom + d),
  end() {
    store(BRIGHT_KEY, bright);
    brightTimer = setTimeout(() => $("readerView").classList.remove("brightening"), 700);
  },
};
(() => {
  const track = $("brightTrack"), box = $("bright");
  let dragging = false, press = null;
  const at = (y) => { const r = track.getBoundingClientRect(); return 1 - (y - r.top) / r.height; };
  track.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    // Moves over the text keep coming here, not to the page's frame.
    try { track.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
    dragging = true;
    clearTimeout(brightTimer);
    $("readerView").classList.add("brightening");
    brightFrom = bright;
    setBright(at(e.clientY));
  });
  // Held still for half a second (1.16.1), anywhere on it, it lifts and follows the
  // finger across; let go past the middle and it stays on that side.
  box.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const id = e.pointerId, x = e.clientX, y = e.clientY;
    press = { id, x, y, lifted: false, timer: setTimeout(() => {
      if (!press || press.id !== id) return;
      press.lifted = true;
      try { box.setPointerCapture(id); } catch (err) { /* let go */ }
      if (dragging) { dragging = false; setBright(brightFrom); }
      clearTimeout(brightTimer);
      $("readerView").classList.add("brightening");
      box.classList.add("lifted");
      if (navigator.vibrate) navigator.vibrate(10);
    }, 500) };
  });
  addEventListener("pointermove", (e) => {
    if (press && press.id === e.pointerId) {
      if (press.lifted) {
        e.preventDefault();
        box.style.translate = (e.clientX - press.x) + "px 0";
        return;
      }
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; }
    }
    if (dragging) setBright(at(e.clientY));
  });
  const up = (e) => {
    if (press && press.id === e.pointerId) {
      const p = press;
      clearTimeout(p.timer);
      press = null;
      if (p.lifted) {
        box.classList.remove("lifted");
        const v = $("readerView").getBoundingClientRect();
        const side = e.type === "pointerup" && e.clientX > v.left + v.width / 2 ? "right" : e.type === "pointerup" ? "left" : brightSide();
        // The tap that ends a hold isn't an Auto.
        const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
        addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", swallow, true), 0);
        setBrightSide(side, e.clientX - p.x);
        brightTimer = setTimeout(() => $("readerView").classList.remove("brightening"), 700);
        return;
      }
    }
    if (!dragging) return;
    dragging = false;
    store(BRIGHT_KEY, bright);
    brightTimer = setTimeout(() => $("readerView").classList.remove("brightening"), 700);
  };
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
  track.addEventListener("keydown", (e) => {
    const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
    const to = e.key === "Home" ? 0.01 : e.key === "End" ? 1 : step != null ? bright + step : null;
    if (to == null) return;
    e.preventDefault();
    setBright(to);
    store(BRIGHT_KEY, bright);
  });
  $("brightAuto").addEventListener("click", brightAuto);
  addEventListener("resize", () => { if (state.open && !$("bright").hidden) placeBright(); });
})();
// One row (1.48.3, was a switch and a side): Off, or the slider's side.
// Off keeps the chosen side for when it's back.
function brightSwitch(id) {
  if (!C.platform.brightness.available) return null;
  return [el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Brightness slider")),
    seg(id + "-brightSide", t("Brightness slider"), [
      { value: "off", label: t("Off") }, { value: "left", label: t("Left") }, { value: "right", label: t("Right") },
    ], brightOn() ? brightSide() : "off", (v) => {
      store(BRIGHT_SWIPE_KEY, v !== "off");
      if (v !== "off") { setBrightSide(v); placeBright(); }
      document.querySelectorAll('input[name$="-brightSide"]').forEach((i) => { i.checked = i.value === v; });
      if (!state.open) return;
      if (v !== "off") brightOpen();
      else { brightClose(); $("bright").hidden = true; }
    }))];
}

// Text size from a pinch on a clip's words (1.16.0); pictures and a
// PDF's printed pages zoom as they did.
const PINCH_KEY = "waypage.pinchText";
const pinchOn = () => load(PINCH_KEY, true) !== false;
// The text keeping its place under the fingers scrolls it, which isn't
// reading on: the bars stay as they were.
let pinchedAt = -1e9;
const textPinch = {
  on: () => pinchOn() && !state.sheet,
  size: () => readingPrefs().size,
  set: (px) => { pinchedAt = performance.now(); px = clamp(px, SIZE_MIN, SIZE_MAX); if (px !== readingPrefs().size) setReading({ size: px }); },
};
// A sideways swipe goes to the clip before or after in its collection
// (Daniel's ask). The page follows the finger; let go past a quarter of
// the screen, or with a flick, and the next one comes in from that side.
// With nothing that way it gives a little and comes back. Off in Layout.
const SWIPE_KEY = "waypage.swipeClips";
const swipeOn = () => load(SWIPE_KEY, true) !== false;
const swipeTo = (d) => (state.open && !state.open.preview ? neighbour(state.open, d) : null);
const clipSwipe = {
  on: () => swipeOn() && !state.sheet && !!state.open && !!state.open.folder && !heading && !skim,
  move: (dx, d) => {
    if (M.reduced()) return;
    $("readerFrame").style.transform = "translateX(" + (swipeTo(d) ? dx : dx / 4) + "px)";
  },
  end: (dx, d, far) => {
    const frame = $("readerFrame"), to = swipeTo(d);
    if (to && far) { goTo(to, d, M.reduced() ? null : dx); return; }
    frame.style.transform = "";
    if (dx && !M.reduced()) M.pageBack(frame, to ? dx : dx / 4);
  },
};
// Volume buttons turn pages (1.32.0, Android): down for the next page,
// up for the one before, while the reader shows Pages and nothing is
// read aloud. Off by default, as the buttons are the volume.
const VOLUME_KEY = "waypage.volumePages";
const volumeOn = () => !!load(VOLUME_KEY, false);
let volumeTaken = null;
function volumeWatch() {
  const keys = C.platform.volumeKeys;
  if (!keys.available) return;
  const want = volumeOn() && !!state.open && !!C.reader && C.reader.paged && !aloudOn();
  if (want === volumeTaken) return;
  volumeTaken = want;
  keys.watch(want);
}
if (C.platform.volumeKeys.available) C.platform.volumeKeys.onKey((k) => { if (volumeTaken && state.open && !state.sheet) C.reader.turn(k === "down" ? 1 : -1); });
// Your time in a clip at its very end (1.39.0), from the reading stats:
// every device's added up. Nothing before a minute, and nothing with the
// switch off.
const SPENT_KEY = "waypage.spentLine";
const spentOn = () => load(SPENT_KEY, true) !== false;
let spentAt = 0;
function spentLines(p) {
  if (!spentOn() || !p || p.preview) return null;
  const c = C.stats.clip(p.id);
  if (!c || c.readMs + c.aloudMs < C.stats.READ_DAY) return null;
  const first = [c.readMs >= 60000 ? t("{time} here", { time: spanText(c.readMs) }) : null, c.aloudMs >= 60000 ? (isAudiobook(p) ? t("{time} listened", { time: spanText(c.aloudMs) }) : t("{time} narrated", { time: spanText(c.aloudMs) })) : null].filter(Boolean).join(" · ");
  const words = c.words >= 1000 ? t("About {n} words", { n: Math.round(c.words / 100) * 100 }) : c.words >= 50 ? t("About {n} words", { n: Math.round(c.words / 10) * 10 }) : null;
  const opened = c.opened > 1 ? t("opened {n} times", { n: c.opened }) : null;
  const done = c.finished ? t("finished {date}", { date: new Date(c.finished).toLocaleDateString(i18n.lang, { day: "numeric", month: "short" }) }) : null;
  const second = [words, opened, done].filter(Boolean).join(" · ");
  return [first || t("Under a minute here"), second ? second.replace(/^./, (x) => x.toUpperCase()) : null].filter(Boolean);
}
// "4 h 12 min", "38 min".
function spanText(ms) {
  const m = Math.round(ms / 60000);
  return m < 60 ? t("{n} min", { n: m }) : m % 60 ? t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 }) : t("{h} h", { h: Math.floor(m / 60) });
}
function spentSwitch() {
  return el("label", { class: "rc-row switch-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Time at the end of a clip")),
      el("span", { class: "choice-note" }, t("How long you've spent on it, under its last line"))),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "spentLine", checked: spentOn(),
      onchange: (e) => {
        store(SPENT_KEY, e.target.checked);
        document.querySelectorAll('input[data-pref="spentLine"]').forEach((i) => { i.checked = e.target.checked; });
        if (state.open && C.reader) C.reader.setEnd(spentLines(state.open));
      } }));
}

// Dark PDF pages (1.49.0): a switch at the foot of Layout, shown while a
// PDF's printed pages are open. In a dark theme the pages take its colours
// (reader.js, pdfDarkFilter); in a light one there's nothing to darken.
const PDF_DARK_KEY = "waypage.pdfDark";
const pdfDarkOn = () => (state.open && state.open.note ? noteLook().dark : !!load(PDF_DARK_KEY, false));
const pdfPages = () => !!(state.open && (state.open.note || C.files.printed(state.open)));
function paintPdfDark() {
  const root = document.documentElement;
  const dark = pdfDarkOn() && pdfPages() && !!(themeOf(root.dataset.theme) || {}).dark;
  root.toggleAttribute("data-pdf-dark", dark);
  // The rail's small pages are in the app's own document, so they get a copy.
  const css = getComputedStyle(root);
  C.reader.pdfDarkFilter(document, "pdf-dark", dark ? css.getPropertyValue("--bg") : "", css.getPropertyValue("--ink"));
}
function pdfDarkSwitch() {
  const row = el("label", { class: "rc-row switch-row pdf-dark-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, state.open && state.open.note ? t("Dark note") : t("Dark PDF pages")),
      el("span", { class: "choice-note" }, state.open && state.open.note ? t("In a dark theme, the paper takes its colours") : t("In a dark theme, pages take its colours"))),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "pdfDark", checked: pdfDarkOn(),
      onchange: (e) => {
        if (state.open && state.open.note) setNoteLook({ dark: e.target.checked });
        else store(PDF_DARK_KEY, e.target.checked);
        document.querySelectorAll('input[data-pref="pdfDark"]').forEach((i) => { i.checked = e.target.checked; });
        paintPdfDark();
        C.reader.applyTheme();
      } }));
  row.hidden = !pdfPages();
  return row;
}

// Shown only with Pages picked (1.35.1): in Scroll there's nothing to turn.
function volumeSwitch() {
  if (!C.platform.volumeKeys.available) return null;
  const row = el("label", { class: "rc-row switch-row volume-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Volume buttons turn pages")),
      el("span", { class: "choice-note" }, t("Down for next, up for back. Not while narrating."))),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "volumePages", checked: volumeOn(),
      onchange: (e) => {
        store(VOLUME_KEY, e.target.checked);
        document.querySelectorAll('input[data-pref="volumePages"]').forEach((i) => { i.checked = e.target.checked; });
        volumeWatch();
      } }));
  row.style.display = pagesOn() ? "" : "none";
  return row;
}

// Which way a comic's pages turn in Pages (1.53.0): right to left for
// a manga, as its ComicInfo says, unless picked otherwise for this comic.
const turnOf = (p) => (p && (p.turn === "rtl" || p.turn === "ltr") ? p.turn : p && p.manga ? "rtl" : "ltr");
async function setTurn(v) {
  const p = state.open;
  if (!p) return;
  if (v === (p.manga ? "rtl" : "ltr")) delete p.turn; else p.turn = v;
  C.reader.setPicsDir(v);
  await C.store.writeIndex(state.pages);
  syncSoon();
}

function swipeSwitch() {
  return el("label", { class: "rc-row switch-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Swipe between clips")),
      el("span", { class: "choice-note" }, t("Sideways, to the next or previous clip in a collection"))),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "swipeClips", checked: swipeOn(),
      onchange: (e) => {
        store(SWIPE_KEY, e.target.checked);
        document.querySelectorAll('input[data-pref="swipeClips"]').forEach((i) => { i.checked = e.target.checked; });
      } }));
}

function pinchSwitch() {
  return el("label", { class: "rc-row switch-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Pinch for text size")),
      el("span", { class: "choice-note" }, t("Pictures and PDF pages still zoom"))),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "pinchText", checked: pinchOn(),
      onchange: (e) => {
        store(PINCH_KEY, e.target.checked);
        document.querySelectorAll('input[data-pref="pinchText"]').forEach((i) => { i.checked = e.target.checked; });
      } }));
}

// A tap on the text brings the bar back, or hides it for reading.
function toggleBar() {
  if (state.sheet) return;
  const away = !$("readerView").classList.contains("bar-away");
  $("readerView").classList.toggle("bar-away", away);
  if (away) closeSkim();
  lastY = readerY;
  if (!away) readerFoot(C.reader.position());
}

// Under the bar's line along the bottom, shown with the bar: the minutes
// left (in Pages under the page, 4/20) and how far through, in percent.
function readerFoot(at) {
  const p = state.open;
  if (!p) return;
  const left = narrateLeft(p) || (at >= 0.995 ? t("End") : partLeft(p, at) || t("{n} min left", { n: clipLeft(p, at) }));
  paintTicks();
  const pg = C.reader.pageInfo();
  $("readLeft").textContent = Math.round(Math.min(1, Math.max(0, at)) * 100) + "%";
  const foot = (pg ? pg.page + "/" + pg.pages : "") + "|" + left;
  if ($("readSection").dataset.at !== foot) {
    $("readSection").dataset.at = foot;
    fill($("readSection"), pg ? el("span", { class: "read-page" }, pg.page + "/" + pg.pages) : null, el("span", null, left));
  }
  showSection();
}
// The section being read names the Contents button (1.37.0), "Contents"
// above the first heading.
function showSection() {
  const section = C.reader.section();
  if ($("readerNow").textContent === (section || contentsName())) return;
  $("readerNow").textContent = section || contentsName();
  timingNote("chapter shown: " + (section || "Contents"));
  $("readerContents").setAttribute("aria-label", section ? t("Contents, now {section}", { section: section }) : contentsName());
  paintPart();
}
// On a phone the name hangs under the bar in a bubble, with the chapter
// being read under it.
function paintPart() {
  const now = $("readerNow").textContent, part = $("readerName").querySelector(".reader-part");
  const text = now && now !== contentsName() ? now : "";
  if (part) { part.textContent = text; part.hidden = !text; }
}

// The bar along the bottom fills as the page is read. The top bar slides
// away on any scroll, up or down, and a tap brings it back; it stays at
// the top, at the end, and while a sheet is up. Read aloud's own
// scrolling, following the voice, leaves it as it is; auto-scroll keeps
// the top bar on (.gliding, 1.49.0) while bar-away moves only the bottom.
let lastY = 0, readerY = 0;
function readerScrolled(at, y) {
  readerY = y;
  C.stats.active();
  if (state.open && (state.open.link || state.open.note)) C.files.drawNear($("readerFrame"));
  if (readHere && !readHere.hidden) showReadHere();
  if (!(skim && skim.dragging)) skimShow(at);
  backCheck(at, y);
  railNow();
  if (!$("readerView").classList.contains("bar-away") || aloudHere()) readerFoot(at);
  if (skim && (skim.dragging || performance.now() - (skim.end || 0) < 600)) { lastY = y; return; }
  const bar = $("readerView").querySelector(".reader-bar").offsetHeight;
  let away = $("readerView").classList.contains("bar-away");
  if (y <= bar || at >= 0.999 || state.sheet) away = false;
  else if (C.reader.following() || performance.now() - pinchedAt < 400) { lastY = y; return; }
  else if (Math.abs(y - lastY) > 12) away = true;
  else return;
  lastY = y;
  $("readerView").classList.toggle("bar-away", away);
  if (away) closeSkim();
  else readerFoot(at);
}

// ---- The contents rail (1.5.0) ----
// From 1024 px the contents sit beside the text, the section being read
// marked, with Back, and the licence and the original link at the foot.
// Reader settings has a switch to keep it away.
// A book of pictures (a scan, a PDF read from its file, a comic) has its
// pages there instead, drawn small (1.5.1).
const railPages = () => C.reader.contents().length >= 2 ? [] : C.reader.printedPages();
const railOn = () => pinned.matches && readingPrefs().rail && !!state.open && !$("readerView").dataset.pane
  && (C.reader.contents().length >= 2 || C.reader.printedPages().length >= 2);
const RAIL_THUMB = 112;
let railSeen = null, railOutline = null;
// Each small page is drawn as it scrolls into `root`.
function thumbDrawer(root, pages) {
  const seen = new IntersectionObserver((all) => {
    for (const x of all) {
      if (!x.isIntersecting) continue;
      seen.unobserve(x.target);
      const img = x.target, at = pages[Number(img.dataset.n) - 1];
      const put = (url) => { if (url && img.isConnected) { img.src = url; img.classList.add("in"); } };
      if (at.page) C.files.pageThumb(at.page, Math.round(RAIL_THUMB * (devicePixelRatio || 1))).then(put);
      else put(C.reader.printedPages()[at.n - 1].src);
    }
  }, { root, rootMargin: "200px 0px" });
  const draw = (img) => { seen.observe(img); return img; };
  draw.stop = () => seen.disconnect();
  return draw;
}
function fitRail() {
  const on = railOn(), view = $("readerView");
  const was = view.classList.contains("railed");
  view.classList.toggle("railed", on);
  $("readerRail").hidden = !on;
  if (on) paintRail();
  if (was !== on && state.open) C.reader.refit();
}
function paintRail() {
  const p = state.open;
  $("railBackLabel").textContent = state.folder || (state.place === "feeds" ? t("Feeds") : state.place === "newsletters" ? t("Newsletters") : state.place === "highlights" ? t("Highlights") : state.place === "reading" ? t("Stats") : C.ext.place(state.place) ? C.ext.place(state.place).place.title() : t("Library"));
  const pages = railPages();
  $("readerRail").classList.toggle("paged", pages.length > 0);
  $("readerRail").setAttribute("aria-label", pages.length ? t("Pages") : t("Contents"));
  $("railOver").textContent = pages.length ? t("Pages") : t("Contents");
  if (railSeen) railSeen.stop();
  railSeen = railOutline = null;
  if (pages.length) {
    railSeen = thumbDrawer($("railList"), pages);
    fill($("railList"), ...pages.map((x) => {
      const img = railSeen(el("img", { class: "rail-thumb", alt: "", "data-n": x.n }));
      return el("li", null, el("button", { class: "rail-page", type: "button", "aria-label": t("Page {n}", { n: x.n }), onclick: () => C.reader.toPrinted(x.n) },
        img, el("span", { class: "rail-num" }, String(x.n))));
    }));
  } else if (C.reader.outline()) {
    railOutline = outlineView((i) => C.reader.toContents(i), $("railList"));
    fill($("railList"), el("li", { class: "outline" }, railOutline.body));
  } else {
    fill($("railList"), ...C.reader.headings().map((h, i) => el("li", null,
      el("button", { class: "rail-row" + (h.level === 3 ? " sub" : ""), type: "button", dir: "auto", onclick: () => C.reader.toContents(i) }, h.text))));
  }
  fill($("railFind"), railOutline ? railOutline.find : null);
  const link = /^https?:/.test(p.url || "") ? el("button", { class: "rail-original", type: "button", onclick: () => C.platform.openOutside(p.url) }) : null;
  if (link) link.innerHTML = "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5\"/></svg>" + t("Read the original");
  fill($("railFoot"),
    p.licence === "wikipedia" ? el("p", { class: "rail-licence" }, t("Text from Wikipedia, CC BY-SA 4.0, by Wikipedia contributors."))
      : p.licence === "stackexchange" ? el("p", { class: "rail-licence" }, t("Text from {site}, CC BY-SA, by the people named in it.", { site: p.site })) : null, link);
  railNow();
}
function railNow() {
  const rail = $("readerRail");
  if (rail.hidden) return;
  const current = rail.classList.contains("paged") ? C.reader.printedNow() - 1 : C.reader.contentsNow();
  if (railOutline) {
    const row = railOutline.mark(current);
    if (row) keepInRail(row);
    return;
  }
  rail.querySelectorAll(".rail-row, .rail-page").forEach((b, i) => {
    if (i !== current) { b.removeAttribute("aria-current"); return; }
    if (b.hasAttribute("aria-current")) return;
    b.setAttribute("aria-current", "location");
    keepInRail(b);
  });
}
function keepInRail(b) {
  const r = b.getBoundingClientRect(), box = $("railList").getBoundingClientRect();
  if (r.top < box.top || r.bottom > box.bottom) b.scrollIntoView({ block: "center" });
}
$("railBack").addEventListener("click", () => $("readerBack").click());

// The clips in this one's collection, in order (1.23.0); a tap turns to
// that clip, the one open marked.
function folderList() {
  const p = state.open;
  const list = p && p.folder ? folderPages(p.folder) : [];
  const rows = list.map((q, i) => {
    const b = el("button", { class: "row contents-row folder-row", type: "button", onclick: () => { if (q !== state.open) goTo(q, i < list.indexOf(state.open) ? -1 : 1); else history.back(); } },
      el("span", { class: "folder-n", "aria-hidden": "true" }, String(i + 1)),
      el("span", { class: "choice-text" },
        el("span", { class: "row-label", dir: "auto" }, q.title),
        el("span", { class: "choice-note" }, q.finished ? t("Finished") : readingLine(q))));
    if (q === p) b.setAttribute("aria-current", "page");
    return el("li", null, b);
  });
  const nav = el("nav", { class: "contents", "aria-label": p ? p.folder : t("Collection") },
    el("p", { class: "menu-title", dir: "auto" }, p ? p.folder : ""),
    el("ol", { class: "group contents-list" }, ...rows));
  requestAnimationFrame(() => centreIn(nav.querySelector("[aria-current]")));
  return nav;
}

// The open row in the middle of the sheet (1.23.1). scrollIntoView moved
// every scroller above it too, the reader's page with them, while the
// sheet was still rising: the whole page dropped in from the top.
function centreIn(row) {
  const box = $("readingBody");
  if (!row || !box.contains(row)) return;
  const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
}

// What the Contents button opens (Unreleased): "list" (headings, or a
// PDF's outline), "pages" (a PDF with no outline: its pages, drawn small),
// or "" for nothing, and no button.
let contentsKind = "";
const contentsName = () => (contentsKind === "pages" ? t("Pages") : t("Contents"));
function fitContents() {
  const p = state.open;
  contentsKind = !p ? "" : C.reader.contents().length >= 2 ? "list"
    : !p.note && C.reader.printedPages().filter((x) => x.page).length >= 2 ? "pages" : "";
  $("readerContents").hidden = !contentsKind;
}
// A PDF's whole outline is read from its file once the page is up, so
// opening never waits for it; until then its marked pages are the list.
function loadOutline(p) {
  if (!p.link || p.note || !C.files.heldPdf()) return;
  C.files.outline().then((list) => {
    if (state.open !== p || list.length < 2) return;
    C.reader.setOutline(list);
    fitContents();
    showSection();
    fitRail();
    if (state.sheet === "contents") $("readingBody").replaceChildren(contentsSheet());
  });
}
const contentsSheet = () => (contentsKind === "pages" ? pagesList() : C.reader.outline() ? outlineSheet() : contentsList());

// Fills `ol` with n rows. A book of 900 chapters took 0.5 s at 6x to show
// its list. The rows around `at` come first, those after it follow a few
// hundred a frame, and those before it only once the list is scrolled up
// near them: a row put in above the others restyles every row after it
// (the stylesheet's li + li rules), so they go in once, together. `box`
// is what scrolls.
function growRows(ol, n, row, at, box) {
  const some = (from, to) => Array.from({ length: to - from }, (_, i) => row(from + i));
  const lo = Math.max(0, at - 40);
  let hi = Math.min(n, Math.max(at, 0) + 60);
  ol.append(...some(lo, hi));
  if (!lo && hi >= n) return;
  requestAnimationFrame(() => {
    const more = () => {
      if (!ol.isConnected || hi >= n) return;
      const to = Math.min(n, hi + 200);
      ol.append(...some(hi, to));
      hi = to;
      requestAnimationFrame(more);
    };
    requestAnimationFrame(more);
    if (!lo) return;
    const near = new IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      near.disconnect();
      if (!ol.isConnected) return;
      const tall = box.scrollHeight;
      ol.prepend(...some(0, lo));
      box.scrollTop += box.scrollHeight - tall;
    }, { root: box, rootMargin: "1200px 0px 0px 0px" });
    near.observe(ol.firstElementChild);
  });
}

// The page's h2 and h3 headings; a tap goes there.
function contentsList() {
  const list = C.reader.contents(), current = C.reader.contentsNow();
  const row = (i) => {
    const h = list[i];
    const b = el("button", { class: "row contents-row" + (h.level === 3 ? " sub" : ""), type: "button",
      onclick: () => { history.back(); C.reader.toContents(i); } }, el("span", { class: "row-label", dir: "auto" }, h.text));
    if (i === current) b.setAttribute("aria-current", "location");
    return el("li", null, b);
  };
  const ol = el("ol", { class: "group contents-list" });
  const nav = el("nav", { class: "contents", "aria-label": t("Contents") }, ol);
  requestAnimationFrame(() => { if (current > 0) centreIn(nav.querySelector("[aria-current]")); });
  growRows(ol, list.length, row, current, $("readingBody"));
  return nav;
}

// A PDF's outline (Unreleased): chapters that fold, each entry's page, and
// a search from OUTLINE_FIND entries on. A chapter's own rows are made the
// first time it opens, so a book of thousands shows at once. The chapter
// being read is open and folds again once it's left (`auto`); one opened or
// folded by hand (`shut`) stays so while the clip is open.
const OUTLINE_FIND = 20;
let outlineOpen = { of: null };
function outlineView(go, box) {
  const list = C.reader.outline(), up = [], under = new Map([[-1, []]]), rows = new Map();
  const trail = [];
  list.forEach((o, i) => {
    while (trail.length && list[trail[trail.length - 1]].depth >= o.depth) trail.pop();
    const p = trail.length ? trail[trail.length - 1] : -1;
    up.push(p);
    if (!under.has(p)) under.set(p, []);
    under.get(p).push(i);
    trail.push(i);
  });
  // A title over everything starts open.
  if (outlineOpen.of !== list) outlineOpen = { of: list, open: new Set(under.get(-1).length === 1 ? under.get(-1) : []), auto: new Set(), shut: new Set() };
  const { open, auto, shut } = outlineOpen, folds = new Map();
  let now = -1, marked = null;
  const turn = (i, out) => {
    if (out) open.add(i); else open.delete(i);
    if (folds.has(i)) folds.get(i)(out);
  };
  const follow = (i) => {
    const path = [];
    for (let p = i; p >= 0; p = up[p]) if (under.has(p)) path.unshift(p);
    for (const p of [...auto]) if (!path.includes(p)) { auto.delete(p); turn(p, false); }
    for (const p of path) if (!open.has(p) && !shut.has(p)) { auto.add(p); turn(p, true); }
  };
  // On the entry being read, or the closed chapter it is in.
  const mark = (i) => {
    if (i !== now) follow(i);
    now = i;
    const shown = (k) => { if (!rows.has(k)) return false; for (let p = up[k]; p >= 0; p = up[p]) if (!open.has(p)) return false; return true; };
    while (i >= 0 && !shown(i)) i = up[i];
    const row = i < 0 ? null : rows.get(i);
    if (row === marked) return null;
    if (marked) marked.removeAttribute("aria-current");
    marked = row;
    if (row) row.setAttribute("aria-current", "location");
    return row;
  };
  const line = (i, title) => {
    const b = el("button", { class: "outline-go", type: "button", onclick: () => go(i) },
      title || el("span", { class: "outline-title", dir: "auto" }, list[i].text),
      el("span", { class: "outline-page", "aria-label": t("Page {n}", { n: list[i].page }) }, String(list[i].page)));
    return b;
  };
  const branch = (ol, p, level) => {
    const kids = under.get(p), at = kids.findIndex((i, k) => i <= now && (k + 1 === kids.length || kids[k + 1] > now));
    growRows(ol, kids.length, (k) => {
      const i = kids[k], b = line(i), li = el("li", { style: "--level:" + Math.min(5, level) });
      rows.set(i, b);
      const head = el("div", { class: "outline-row" + (level ? " sub" : "") }, b);
      li.append(head);
      if (!under.has(i)) return li;
      let sub = null;
      const show = () => { if (!sub) { sub = el("ol"); branch(sub, i, level + 1); li.append(sub); } sub.hidden = false; };
      const chev = el("button", { class: "side-fold outline-fold", type: "button", "aria-expanded": String(open.has(i)), "aria-label": t("Sections of {title}", { title: list[i].text }),
        onclick: () => {
          const out = !open.has(i);
          auto.delete(i);
          if (out) shut.delete(i); else shut.add(i);
          turn(i, out);
          mark(now);
        } });
      folds.set(i, (out) => { if (out) show(); else if (sub) sub.hidden = true; chev.setAttribute("aria-expanded", String(out)); });
      chev.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
      head.append(chev);
      if (open.has(i)) show();
      return li;
    }, at, box);
  };
  const tree = el("ol", { class: "group outline-list" });
  const at = C.reader.contentsNow();
  follow(at);
  now = at;
  branch(tree, -1, 0);
  mark(at);
  const body = el("div", { class: "outline-body" }, tree);
  if (list.length < OUTLINE_FIND) return { find: null, body, mark };

  // Each one found says which chapter it is in.
  const found = (q) => {
    const hits = [];
    list.forEach((o, i) => { if (fold(o.text).includes(q)) hits.push(i); });
    if (!hits.length) return el("p", { class: "footnote", role: "status" }, t("Nothing matches “{query}”.", { query: input.value.trim() }));
    const ol = el("ol", { class: "group outline-list found" });
    growRows(ol, hits.length, (k) => {
      const i = hits[k], text = list[i].text, low = text.toLocaleLowerCase(), raw = input.value.trim().toLocaleLowerCase();
      const at = low.length === text.length ? low.indexOf(raw) : -1, path = [];
      for (let p = up[i]; p >= 0; p = up[p]) path.unshift(list[p].text);
      const name = el("span", { class: "outline-name", dir: "auto" }, ...(at < 0 ? [text] : [text.slice(0, at), el("b", null, text.slice(at, at + raw.length)), text.slice(at + raw.length)]));
      return el("li", null, el("div", { class: "outline-row" }, line(i, el("span", { class: "outline-title" }, name,
        path.length ? el("span", { class: "outline-in", dir: "auto" }, path.join(" › ")) : null))));
    }, -1, box);
    return ol;
  };
  const input = el("input", { type: "search", placeholder: t("Search contents"), "aria-label": t("Search contents"), autocomplete: "off", autocapitalize: "off",
    spellcheck: "false", enterkeyhint: "search", dir: "auto" });
  const clear = el("button", { class: "icon-btn search-clear", type: "button", "aria-label": t("Clear search"), hidden: "" });
  clear.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
  const look = () => {
    const q = fold(input.value).trim();
    clear.hidden = !input.value;
    body.replaceChildren(q ? found(q) : tree);
    box.scrollTop = 0;
    if (!q) { mark(now); centreIn(marked); }
  };
  input.addEventListener("input", look);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const first = body.querySelector(".found .outline-go"); if (first) { e.preventDefault(); first.click(); } return; }
    if (e.key !== "Escape" || !input.value) return;
    e.preventDefault();
    e.stopPropagation();
    input.value = "";
    look();
  });
  clear.addEventListener("click", () => { input.value = ""; look(); input.focus(); });
  const find = el("div", { class: "search outline-find", role: "search" }, input, clear);
  find.insertAdjacentHTML("afterbegin", '<svg class="search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="M16 16l4.5 4.5"></path></svg>');
  return { find, body, mark };
}
function outlineSheet() {
  const view = outlineView((i) => { history.back(); C.reader.toContents(i); }, $("readingBody"));
  requestAnimationFrame(() => centreIn(view.body.querySelector("[aria-current]")));
  return el("nav", { class: "contents outline", "aria-label": t("Contents") }, view.find, view.body);
}

// A PDF with no outline: its pages, three across (Unreleased). On a big
// screen the rail beside the text has them.
function pagesList() {
  const pages = C.reader.printedPages(), now = C.reader.printedNow();
  const draw = thumbDrawer($("readingBody"), pages);
  const nav = el("nav", { class: "contents", "aria-label": t("Pages") }, el("ol", { class: "page-grid" }, ...pages.map((x) => {
    const b = el("button", { class: "page-pick", type: "button", "aria-label": t("Page {n}", { n: x.n }),
      onclick: () => { history.back(); jumped(C.reader.spot()); C.reader.toPrinted(x.n); } },
      draw(el("img", { class: "page-thumb", alt: "", "data-n": x.n })), el("span", { class: "rail-num" }, String(x.n)));
    if (x.n === now) b.setAttribute("aria-current", "location");
    return el("li", null, b);
  })));
  requestAnimationFrame(() => centreIn(nav.querySelector("[aria-current]")));
  return nav;
}

// What the end of a page offers: the next page in its folder, else the
// site's next page (saved already, or to save now and open).
function endLink(p) {
  if (p.preview) return null;
  // A note goes on to the next one in the library's Notes (2.0.0).
  if (p.note) {
    const notes = state.pages.filter((x) => x.note), i = notes.findIndex((x) => x.id === p.id);
    const nx = i >= 0 ? notes[i + 1] : null;
    return nx ? { over: t("Next note"), title: nx.title, go: () => goTo(nx, true) } : null;
  }
  const next = neighbour(p, 1);
  if (next) return { over: t("Next in {folder}", { folder: p.folder }), title: next.title, go: () => goTo(next, true) };
  if (!p.next) return null;
  const had = savedAs(p.next);
  if (had) return { over: t("Next on {site}", { site: p.site }), title: had.title, go: () => goTo(had, true) };
  return { over: t("Next on {site}", { site: p.site }), title: t("Save it and read on"), go: () => followAndOpen(p) };
}

// What the top of a page offers (1.23.0): the page before it in its
// folder, else the site's previous page (saved already, or to save now).
function startLink(p) {
  if (p.preview) return null;
  const prev = neighbour(p, -1);
  if (prev) return { over: t("Previous in {folder}", { folder: p.folder }), title: prev.title, go: () => goTo(prev, -1) };
  if (typeof p.prev !== "string" || !p.prev) return null;
  const had = savedAs(p.prev);
  if (had) return { over: t("Previous on {site}", { site: p.site }), title: had.title, go: () => goTo(had, -1) };
  return { over: t("Previous on {site}", { site: p.site }), title: t("Save it and read it"), go: async () => {
    if (!navigator.onLine) { toast(t("You're offline. The page before saves when you're back online.")); return; }
    toast(t("Saving the page before…"));
    const got = await follow(p, 1, true, true);
    if (got && state.open === p) goTo(got, -1);
  } };
}

async function followAndOpen(p) {
  if (!navigator.onLine) { toast(t("You're offline. The next page saves when you're back online.")); return; }
  toast(t("Saving the next page…"));
  const got = await follow(p, 1, true);
  if (got && state.open === p) goTo(got, true);
}

// Next or previous in a folder: the reader stays and its page changes,
// in the same history entry, so back still leaves the reader.
// From the end link (0.28.2) the page turns: the one read slides away
// to the left and the next comes in from the right; turn -1 (1.23.1) is
// backwards, the page before coming in from the left or the top.
// The clip the reader is turning to, while it turns (1.26.3).
let heading = "";
// From a sideways swipe (swiped, the px it was dragged) the page goes on
// from where the finger left it, sideways in Scroll too.
async function goTo(p, turn, swiped = null) {
  heading = p.id;
  let html;
  // A file read from where it is opens its own file for its pictures and
  // pages: read as a saved page, the one before's were looked up instead.
  try { html = p.note || p.link ? await openLinked(p) : await C.store.readPage(p.id); } catch (e) { html = null; }
  const frame = $("readerFrame");
  if (swiped != null && !html) { frame.style.transform = ""; if (!M.reduced()) M.pageBack(frame, swiped); }
  if (!html) {
    if (heading === p.id) { heading = ""; showAloudBar(); }
    toast(t("This clip's file is missing. Delete it and save it again."));
    return;
  }
  if (state.sheet) await new Promise((resolve) => { addEventListener("popstate", () => resolve(), { once: true }); history.back(); });
  C.reader.settle();
  if (positionTimer) savePositions();
  history.replaceState(readerState(p), "");
  const side = swiped != null || C.reader.paged;
  // dir for keel's pageOut/pageIn, which mirror sideways moves in a Hebrew
  // UI: a swipe goes the finger's way; a turn goes the clip's reading way,
  // whatever the UI's language.
  const back = turn === -1 ? -1 : 1, rtlClip = p.dir === "rtl";
  const dir = swiped ? M.x(swiped < 0 ? 1 : -1) : side ? M.x(rtlClip ? -back : back) : back;
  try {
    if (turn) {
      const out = M.pageOut(frame, side, dir, swiped || 0);
      frame.style.transform = "";
      await out;
    }
    try { await show(p, html); } finally { if (turn) await M.pageIn(frame, side, dir); }
  } finally { if (heading === p.id) heading = ""; }
  frame.focus();
}

// Where each page was left (`at`, 0 to 1) and whether it was ever read to
// the end, kept in the library index; written a moment after scrolling
// stops, and when the page is closed.
let positionTimer = null;
let openStamp = null;
// Whether the open clip was moved on this device since it opened: until
// it is, a newer place that sync brings is followed (setPages).
let movedHere = false;
// When the open clip opened, and how long after it a place sync brings
// is still followed.
let openedAt = 0;
const FOLLOW_MS = 15000;
const OPEN_COUNTS = 3000;
// About how many words a clip has, for the stats (1.38.0): its reading
// time was counted from them when it was saved.
const clipWords = (p) => (p.comic ? 0 : (p.minutes || 0) * C.save.WORDS_PER_MINUTE);
function notePosition(p, f, s) {
  if (skimHolds(p, f, s)) return;
  const at = Math.round(f * 1000) / 1000;
  // Read just now only when the place really moved (1.10.1): pictures
  // coming in or the text laid out again shift the fraction a little
  // with no reading, and that made another clip Continue reading (on
  // this device, or on another one through sync).
  // A spot from before the reading line (1.30.2) names another block for
  // the same place, so the fraction decides between the two.
  const moved = s && p.spot && /c$/.test(s) === /c$/.test(p.spot) ? s !== p.spot : Math.abs(at - (p.at || 0)) >= 0.01;
  p.at = at;
  // An empty spot (Pages, with no block starting on this page) clears
  // the old one, so the fraction decides the place.
  if (s) p.spot = s; else delete p.spot;
  if (moved) delete p.spotWords;
  if (!p.preview) { C.stats.position(p.id, at, clipWords(p)); C.stats.screen(clipWords(p) * C.reader.screenShare()); }
  if (f >= 0.97 && !p.finished && !p.preview) C.stats.finished(p.id);
  // The time at the end keeps up while it's near (1.39.0).
  if (f >= 0.8 && Date.now() - spentAt > 10000) { spentAt = Date.now(); C.reader.setEnd(spentLines(p)); }
  if (f >= 0.97) p.finished = true;
  if (p === state.open) movedHere = true;
  if (moved) { p.readAt = p.placeAt = Date.now(); p.readOn = deviceName(); }
  clearTimeout(positionTimer);
  positionTimer = setTimeout(savePositions, 1500);
}
function savePositions() {
  clearTimeout(positionTimer);
  positionTimer = null;
  updateWidgets();
  return C.store.writeIndexOnly(state.pages).then(placeSoon).catch(() => {});
}

function closeReader() {
  if (state.open) timingNote("leave");
  if (waiting && !state.open) { stopWaiting(); C.reader.close(); C.files.closeHeld(); popScreen($("readerView")); return; }
  stopWaiting();
  if (!state.open) return;
  C.reader.settle();
  skimDrop();
  closeSkim();
  C.stats.closed();
  if (positionTimer) savePositions();
  // Where you got to goes to GitHub now, not in four seconds (1.3.0).
  if (C.sync.on && navigator.onLine) syncNow();
  closeSheet(true);
  if (state.image) { state.image = false; $("imageViewer").hidden = true; $("viewerImg").removeAttribute("src"); }
  // Reading aloud goes on (1.4.0): the bar along the bottom carries it,
  // unless "Keep reading when you leave the clip" is off (1.25.0).
  if (!load(KEEP_KEY, true)) stopAloud();
  hideReadHere();
  brightClose();
  closeFind(true);
  $("jumpBack").hidden = true;
  // The play button flies out as the card (1.26.2); the rest of the
  // player leaves with the reader.
  const player = $("aloudPlay");
  const from = aloudHere() && !$("aloudPlayer").hidden ? player.getBoundingClientRect() : null;
  if (from) player.style.visibility = "hidden";
  stopGlide();
  inkClose();
  state.open = null;
  sysMenuWatch();
  listenClosed();
  paintReading(false);
  paintTheme();
  volumeWatch();
  showAloudBar(from);
  // The library redraws (where you got to) before the reader shrinks
  // into its card (1.11.1), so the card it lands on is already the new
  // one; after it, the card changed a frame late. Only what changed is
  // drawn again, so a big library no longer holds Back up (0.30.4).
  renderLibrary();
  if (state.folder) renderFolder();
  popScreen($("readerView")).then(() => {
    if (state.open) return;
    player.style.visibility = "";
    C.reader.close();
    C.files.closeHeld();
  });
}

// ---- Read aloud (0.27.0) ----
// The page's blocks go to the phone's speech engine (platform.js) as
// pieces of a sentence or few, from the block at the top of the screen.
// The app reads on with the screen off; a browser while the page is open.
// `map` is each piece's block, which the reader lights up.

const speech = C.platform.speech;
const aloud = { key: "", map: [], items: [], places: [], state: "stopped", index: -1, arrived: false };
// Whether the clip being read aloud is the one open in the reader; when
// it isn't (another clip, the library, Settings), the bar along the
// bottom of the app shows it instead (1.4.0).
const aloudOn = () => aloud.state === "playing" || aloud.state === "paused";
const aloudHere = () => (aloudOn() || aloud.state === "ended") && !!state.open && state.open.id === aloud.key;
const aloudPage = () => state.pages.find((x) => x.id === aloud.key) || null;
let aloudAuto = false;

// Auto-scroll for a comic (1.49.0), in Narrate's place: the page moves by
// itself at Speed (its own, kept apart from the voice's) and, with Go on to
// the next clip, the next chapter starts at the end. Keep the screen on is
// Narrate's switch too. A finger on the page holds it (C.reader.glide).
const SCROLL_PX = 60;
const glide = { on: false, carry: 0 };
// A scan or a PDF's printed pages with no words of their own is a comic
// here too: Narrate would read only the title.
let wordless = false;
const pictureBook = () => !!state.open && (!!state.open.comic || wordless);
function narrateOrScroll(p) {
  const pics = !!p.comic || wordless;
  $("readerAloud").hidden = !speech.available || pics;
  // A comic or scan has no words to highlight (1.56.0), but can be drawn
  // on, from Highlights (2026-11).
  // A Kiwix pack shows one article after another: its highlights would
  // land on whichever is open, so they're made on a saved article.
  const noMarks = !!p.zim || (pics && !C.files.printed(p) && !C.files.drawable(p));
  $("readerMarks").hidden = noMarks;
  if (noMarks && state.sheet === "marks") closeSheet(true);
  // Pages turn rather than scroll.
  const shown = scrollButtonOn(p) && !pagesOn(p);
  if (!shown && glide.on) stopGlide();
  $("readerScroll").hidden = !shown;
}
// Whether the Auto-scroll button (and its tab in Aa) is on: one switch in
// Layout for each kind, on for comics and off for clips, notes and PDFs.
const SCROLL_BTN_KEY = "waypage.scrollButton";
const SCROLL_BTN_DEFAULT = { comic: true, clip: false, note: false, pdf: false };
function scrollKind(p) {
  // A scan with no words of its own is a comic here too.
  return p.note ? "note" : p.comic || wordless ? "comic" : C.files.printed(p) ? "pdf" : "clip";
}
// One switch for each kind of clip, kept apart, for Auto-scroll's button.
// The Narrate button and Filter tab had theirs too until Daniel took them
// out (2026-12-15): both are always there.
function kindSwitchOn(key, defaults, p) {
  if (!p) return false;
  const k = scrollKind(p), mine = load(key, null);
  return mine && typeof mine[k] === "boolean" ? mine[k] : defaults[k];
}
function setKindSwitch(key, on) {
  const p = state.open;
  if (p) store(key, { ...(load(key, null) || {}), [scrollKind(p)]: on });
}
// Its tab (and button) comes or goes with the switch; the sheet is built again in place.
const rebuildSheet = () => { if (state.sheet === "reading") $("readingBody").replaceChildren(SHEETS.reading.build()); };
const scrollButtonOn = (p) => kindSwitchOn(SCROLL_BTN_KEY, SCROLL_BTN_DEFAULT, p);
function setScrollButton(on) {
  if (!state.open) return;
  setKindSwitch(SCROLL_BTN_KEY, on);
  narrateOrScroll(state.open);
  rebuildSheet();
}
function kindSwitchRow(pref, label, note, on, set) {
  return el("label", { class: "rc-row switch-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, label), el("span", { class: "choice-note" }, note)),
    el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": pref, checked: on, onchange: (e) => set(e.target.checked) }));
}
const scrollButtonSwitch = () => kindSwitchRow("scrollButton", t("Auto-scroll button"), t("In the bar, with its own settings in Aa"), scrollButtonOn(state.open), setScrollButton);
const scrollRate = () => clamp(Number(load(SCROLL_RATE_KEY, 1)) || 1, RATE_MIN, RATE_MAX);
function paintGlide() {
  const b = $("readerScroll"), label = glide.on ? t("Stop auto-scrolling") : "Auto-scroll";
  b.setAttribute("aria-pressed", String(glide.on));
  b.setAttribute("aria-label", label);
  b.title = t("{label} (S)", { label: label });
}
function startGlide() {
  if (!state.open || !scrollButtonOn(state.open) || pagesOn(state.open)) return;
  // Narrate moves the page too: one at a time.
  if (aloudOn() && aloudHere()) stopAloud();
  glide.on = true;
  paintGlide();
  keepAwake();
  // The top bar stays on while it scrolls (1.49.0), so Stop is always there.
  $("readerView").classList.add("gliding");
  closeSkim();
  C.reader.glide(SCROLL_PX * scrollRate(), glideEnded);
}
function stopGlide() {
  if (!glide.on) return;
  glide.on = false;
  C.reader.glide(0);
  $("readerView").classList.remove("gliding");
  paintGlide();
  keepAwake();
}
// At the bottom: on to the next chapter when asked, else it stops.
function glideEnded() {
  const p = state.open, link = p && load(GO_ON_KEY, false) && endLink(p);
  glide.on = false;
  $("readerView").classList.remove("gliding");
  paintGlide();
  keepAwake();
  if (!link) return;
  setTimeout(() => { if (state.open === p && !glide.on) { glide.carry = Date.now(); link.go(); } }, 800);
}
document.addEventListener("visibilitychange", () => { if (document.hidden) stopGlide(); });
// Opens a clip and reads it aloud from where it was left (1.25.0).
function aloudFrom(id) {
  if (aloud.key === id && aloud.state === "playing") { if (!state.open || state.open.id !== id) openPage(id); return; }
  if (state.open && state.open.id === id) { startAloud(); return; }
  aloudAuto = "here";
  openPage(id);
}
// Speed is a slider since 0.34.0, from half to four times (1.53.0).
const RATE_MIN = 0.5, RATE_MAX = 4;
const FOOTNOTES_KEY = "waypage.aloudFootnotes";
const EDGES_KEY = "waypage.aloudSkipEdges";
// Read next by itself at the end of a clip (1.6.0), when there's a next.
const GO_ON_KEY = "waypage.aloudGoOn";
// A comic: hold past its end to open the next one (2026-11).
const PULL_KEY = "waypage.comicPullNext";
const AWAKE_KEY = "waypage.aloudScreenOn";
const PIP_KEY = "waypage.aloudPip";
const KEEP_KEY = "waypage.aloudKeepGoing";
// Allow mixing (1.42.0): other apps' sound goes on under the voice.
const MIX_KEY = "waypage.aloudMix";
// Its volume (2026-11), 0 to 2 with 1 the voice as it is; only while mixing.
const MIX_VOLUME_KEY = "waypage.aloudVolume";
const aloudVolume = () => (load(MIX_KEY, false) ? clamp(Number(load(MIX_VOLUME_KEY, 1)), 0, 2) : 1);
let wentOnFrom = "";
const PIECE = 600;
// Mark: Sentence (2026-12, Daniel's ask): Narrate lights the sentence
// being said, not its paragraph. The voice says only which piece it's
// on, so the sentence is reckoned from the time it has spent there
// (src/narrate.js), at a pace learned per voice and kept on this device
// (PACE_KEY). Paragraph, the default, uses none of it.
const MARK_KEY = "waypage.aloudMark";
const PACE_KEY = "waypage.aloudPace";
const bySentence = () => load(MARK_KEY, "paragraph") === "sentence" && !!C.narrate;

// The sleep timer (1.32.0): pause after a while, or stop at the end of
// this clip. For this reading only, not kept; a pause, so Play goes on.
const SLEEPS = [{ value: "", label: t("Off") }, { value: "15", label: t("15 minutes") }, { value: "30", label: t("30 minutes") },
  { value: "45", label: t("45 minutes") }, { value: "60", label: t("1 hour") }, { value: "end", label: t("End of this clip") }];
const sleep = { pick: "", at: 0, timer: 0 };
const sleepEnd = () => sleep.pick === "end";
function setSleep(v) {
  clearTimeout(sleep.timer);
  sleep.pick = v;
  sleep.at = v && v !== "end" ? Date.now() + Number(v) * 60000 : 0;
  const at = sleep.at;
  speech.sleep(at ? (at - Date.now()) / 1000 : 0).then((phone) => {
    if (phone || !at || sleep.at !== at) return;
    sleep.timer = setTimeout(() => {
      sleep.pick = ""; sleep.at = 0;
      if (aloud.state === "playing") { speech.pause(); setAloud("paused", aloud.index); }
      paintSleep();
    }, at - Date.now());
  });
  queueNext();
  paintSleep();
}
// The moon on the player (1.36.0): each tap is the next choice, off at
// the end, and it shows the minutes left. A timer set from the lock
// screen goes on from the nearest choice above what's left.
const SLEEP_STEPS = ["15", "30", "45", "60", "end", ""];
let sleepTick = 0;
function nextSleep() {
  if (sleepEnd()) return "";
  if (!(sleep.at > Date.now())) return "15";
  const i = SLEEP_STEPS.indexOf(sleep.pick);
  if (i >= 0) return SLEEP_STEPS[i + 1];
  const left = (sleep.at - Date.now()) / 60000;
  return SLEEP_STEPS.find((v) => Number(v) > left + 1) || "end";
}
function tapSleep() {
  setSleep(nextSleep());
  toast(sleepEnd() ? t("Stops at the end of this clip.") : sleep.at ? t("Pauses in {label}.", { label: SLEEPS.find((o) => o.value === sleep.pick).label }) : t("Sleep timer off."));
}
function paintSleep() {
  const btn = $("aloudSleep");
  const left = sleep.at - Date.now();
  const on = sleepEnd() || left > 0;
  btn.classList.toggle("on", on);
  $("aloudSleepLeft").textContent = sleepEnd() ? t("End") : left > 0 ? t("{n}m", { n: Math.max(1, Math.ceil(left / 60000)) }) : "";
  btn.setAttribute("aria-label", sleepEnd() ? t("Sleep timer: end of this clip") : left > 0 ? tn(Math.ceil(left / 60000), "Sleep timer: 1 minute left", "Sleep timer: {n} minutes left") : t("Sleep timer: off"));
  clearInterval(sleepTick);
  if (left > 0) sleepTick = setInterval(paintSleep, 20000);
}
$("aloudSleep").addEventListener("click", tapSleep);
speech.onSleep((at) => {
  if (at > Date.now()) {
    clearTimeout(sleep.timer);
    if (sleep.at !== at) sleep.pick = SLEEP_STEPS.includes(String(Math.round((at - Date.now()) / 60000))) ? String(Math.round((at - Date.now()) / 60000)) : "lock";
    sleep.at = at;
  } else if (!sleepEnd()) { sleep.pick = ""; sleep.at = 0; }
  paintSleep();
});

// `parts` is [{ text, block }]; a block can be in two parts when the
// reading starts partway through it.
function pieces(parts) {
  const items = [], map = [];
  let first = -1;
  // A sentence longer than a piece breaks after a comma, else a space.
  const cut = (x) => {
    const out = [];
    while (x.length > PIECE) {
      let at = x.lastIndexOf(", ", PIECE);
      if (at < PIECE / 2) at = x.lastIndexOf(" ", PIECE);
      if (at < PIECE / 2) at = PIECE;
      out.push(x.slice(0, at + 1));
      x = x.slice(at + 1);
    }
    return x ? out.concat(x) : out;
  };
  parts.forEach(({ text: t, block: b, from }) => {
    if (from) first = items.length;
    const sentences = (t.match(/[^.!?。！？]+(?:[.!?。！？]+["'”’)\]]*\s*|$)/g) || [t]).flatMap(cut);
    let cur = "";
    for (const x of sentences) {
      if (cur && (cur + x).length > PIECE) { items.push(cur.trim()); map.push(b); cur = ""; }
      cur += x;
    }
    if (cur.trim()) { items.push(cur.trim()); map.push(b); }
  });
  return { items, map, first };
}

const langOf = (p) => ((p && p.lang) || navigator.language || "en").toLowerCase().replace(/^iw\b/, "he");
const primary = (lang) => String(lang || "").toLowerCase().split(/[-_]/)[0].replace(/^iw$/, "he");
// The speech engine (1.33.0, Android): "" for the phone's default. Each
// engine keeps its own voice for each language.
// One engine per language, so Kokoro can read English while
// Hebrew stays with Google. Before, one engine for all: kept as "*".
const ENGINE_KEY = "waypage.aloudEngine";
const enginePicks = () => { const v = load(ENGINE_KEY, ""); return v && typeof v === "object" ? v : { "*": String(v || "") }; };
const engineOf = (lang) => { const all = enginePicks(); return String((lang in all ? all[lang] : all["*"]) || ""); };
const engineFor = (p) => engineOf(primary(langOf(p)));
const voiceKey = (lang) => (engineOf(lang) ? engineOf(lang) + "|" : "") + lang;
const voiceFor = (p) => load(VOICE_KEY, {})[voiceKey(primary(langOf(p)))] || "";
// All in the engine list (Daniel's ask): the voice list shows every
// engine's voices, and picking one switches to its engine.
const ALL_ENGINES_KEY = "waypage.aloudAll";

// A double tap while Narrate is paused (2026-12, Daniel's ask): the place
// moves to the sentence and it stays paused; Play reads from there. The
// phone keeps its paused reading (the lock screen still shows it) until
// Play, here or there, starts the new one (`playPending`).
let pendingPlay = null;
// From a block, or from a word in it (`spot` from a selection). `paused`:
// moved to, but not read until Play.
async function startAloud(from, spot, paused) {
  const p = state.open;
  if (!p) return;
  // One voice at a time: Narrate stops an audiobook (app-listen.js).
  if (lis.key) listenStop();
  // Pressed just after opening: from the place, once the clip is back at it.
  if (from == null && !spot) { await C.reader.placed(); if (state.open !== p) return; }
  const texts = C.reader.readable({ footnotes: !!load(FOOTNOTES_KEY, false), edges: !!load(EDGES_KEY, false) });
  if (!texts.length) { toast(C.files.printed(p) ? t("Switch this PDF to Show as text, in ⋯, to narrate it.") : t("There's no text in this clip to narrate.")); return; }
  // From the selected word, the sentence on the reading line, or the one
  // double tapped (spot.sentence).
  const at = spot ? { ...C.reader.spotIn(spot), sentence: !!spot.sentence } : from == null ? C.reader.firstShown() : { index: from, offset: 0 };
  const block = at.index;
  const parts = [];
  texts.forEach((text, b) => {
    if (b !== block) { parts.push({ text, block: b }); return; }
    let cut = !at.offset ? 0 : at.sentence ? sentenceAt(text, at.offset) : wordAt(text, { offset: at.offset, word: spot.word });
    if (cut > 0) parts.push({ text: text.slice(0, cut), block: b });
    parts.push({ text: text.slice(cut), block: b, from: true });
  });
  const { items, map, first } = pieces(parts);
  const start = Math.max(0, first);
  Object.assign(aloud, { key: p.id, map, items, places: C.reader.places() });
  queued = null;
  const run = (at) => speech.play({ items, start: at, lang: p.lang || "", voice: voiceFor(p), engine: engineFor(p), rate: load(RATE_KEY, 1), mix: !!load(MIX_KEY, false), volume: aloudVolume(),
    key: p.id, blocks: map, ...mediaInfo(p) });
  if (paused) {
    pendingPlay = { key: p.id, items, run };
    Object.assign(pipClock, { key: p.id, index: start, spent: 0, since: 0 });
    setAloud("paused", start);
    return;
  }
  pendingPlay = null;
  setAloud("playing", start);
  try {
    await run(start);
    queueNext();
  } catch (e) {
    setAloud("stopped", -1);
    toast(t("Couldn't narrate. Check the phone's text-to-speech settings."));
  }
}
// Play after a paused double tap: the new reading, from where it moved to
// (previous and next while paused move it too).
async function playPending() {
  const go = pendingPlay;
  pendingPlay = null;
  if (!go || go.key !== aloud.key || go.items !== aloud.items) { setAloud("playing", aloud.index); speech.resume(); return; }
  setAloud("playing", aloud.index);
  try {
    await go.run(aloud.index);
    queueNext();
  } catch (e) {
    setAloud("stopped", -1);
    toast(t("Couldn't narrate. Check the phone's text-to-speech settings."));
  }
}

// What the phone shows of the reading (1.26.0), on the lock screen and
// over Bluetooth in a car or on earbuds: the clip as the track, its
// collection as the artist and album, and its place in the collection.
// Its number in its collection, as on the collection's page (2026-12;
// was its place in the list), and the highest; none for a decimal one.
function mediaInfo(p) {
  const list = p.folder ? folderPages(p.folder) : [];
  const whole = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
  const track = list.includes(p) ? whole(p.folderNo) : 0;
  return { title: p.title, subtitle: p.folder || siteOf(p), album: p.folder || siteOf(p),
    track, tracks: track ? Math.max(...list.map((q) => whole(q.folderNo))) : 0, cover: thumbUrl(p) || "", fav: !!p.fav };
}

// Going on with the app put away (1.23.0). At the end of a clip the app
// opened the next one in the reader to read it, which a page in the
// background can't draw, so nothing went on until the app was looked at.
// Now, while a clip is read with Go on to the next clip on, the next one
// (already saved) is read from its file and handed to the phone, which
// goes straight on to it; the app catches up when it's back.
let queued = null, openOnReturn = "";
async function queueNext() {
  const p = aloudPage();
  let next = p && aloudOn() && load(GO_ON_KEY, false) && !sleepEnd() ? neighbour(p, 1) || (p.next ? savedAs(p.next) : null) : null;
  if (next && (next.file || next.link || next.preview)) next = null;
  if (!next) {
    if (queued) { queued = null; speech.queue({ after: "", items: [] }); }
    return;
  }
  if (queued && queued.key === next.id && queued.after === p.id) return;
  let html;
  try { html = await C.store.readPage(next.id); } catch (e) { html = null; }
  if (!html || aloud.key !== p.id) return;
  const { texts, places } = C.reader.readableAt(html, { footnotes: !!load(FOOTNOTES_KEY, false), edges: !!load(EDGES_KEY, false) });
  if (!texts.length) return;
  const { items, map } = pieces(texts.map((text, block) => ({ text, block })));
  queued = { key: next.id, after: p.id, map, items, places };
  const ok = await speech.queue({ after: p.id, items, start: 0, lang: next.lang || "", voice: voiceFor(next), engine: engineFor(next), mix: !!load(MIX_KEY, false), volume: aloudVolume(),
    key: next.id, blocks: map, ...mediaInfo(next) });
  if (!ok) queued = null;
}
// The phone went on to the queued clip: the one before is finished, and
// the reader turns to the new one now, or when the app is back.
function wentOn(key) {
  if (!queued || queued.key !== key) return false;
  const was = aloudPage();
  const next = state.pages.find((x) => x.id === key);
  if (!next) return false;
  if (was) { was.finished = true; was.at = 1; delete was.spot; savePositions(); }
  Object.assign(aloud, { key, map: queued.map, items: queued.items, places: queued.places });
  queued = null;
  wentOnFrom = "";
  if (was && state.open && state.open.id === was.id) {
    if (document.hidden) openOnReturn = key;
    else goTo(next, true);
  }
  return true;
}

// Where the sentence holding a point in a block's spoken text starts.
function sentenceAt(text, offset) {
  if (bySentence()) return C.narrate.sentenceAt(text, offset);
  const end = /[.!?。！？]["'”’)\]]*\s+/g;
  let start = 0;
  for (let m = end.exec(text); m && m.index + m[0].length <= offset; m = end.exec(text)) start = m.index + m[0].length;
  return start;
}
// Where the selected word starts in the block's spoken text: the copy of
// the word nearest the selection's offset, else the word at the offset.
function wordAt(text, spot) {
  const near = (i) => (i < 0 ? Infinity : Math.abs(i - spot.offset));
  let best = -1;
  if (spot.word) for (let i = text.indexOf(spot.word); i >= 0; i = text.indexOf(spot.word, i + 1)) if (near(i) < near(best)) best = i;
  if (best >= 0 && near(best) < 40) return best;
  const at = Math.min(spot.offset, text.length);
  const space = text.lastIndexOf(" ", at - 1);
  return space < 0 ? 0 : space + 1;
}

// The bar's buttons are an icon over a word, the phone's own Copy and
// Share folded in (2026-12, Daniel's ask): its bar is kept away in the
// reader (sysMenuWatch).
const selSvg = (icon) => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon + "</svg>";
const SEL_COPY = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>';
function selCopy(text) {
  hideReadHere();
  C.reader.clearSelection();
  copyText(text, t("Copied"));
}
// The words in quotes, then where they're from, with the link back.
function selShare(text) {
  const p = state.open;
  hideReadHere();
  C.reader.clearSelection();
  const from = p ? [p.title, p.url].filter(Boolean).join("\n") : "";
  const all = "“" + text.trim() + "”" + (from ? "\n\n" + from : "");
  // No share sheet (a computer's browser): it's copied instead.
  C.platform.shareText(p ? p.title : t("Share"), all).then((ok) => ok || copyText(all, t("Copied")), () => copyText(all, t("Copied")));
}
// The words searched on the web (2026-12, Daniel's ask), in the browser.
function selSearch(text) {
  hideReadHere();
  C.reader.clearSelection();
  if (!navigator.onLine) { toast(t("You're offline. Search when you're back online.")); return; }
  C.platform.openOutside("https://www.google.com/search?q=" + encodeURIComponent(text.replace(/\s+/g, " ").trim().slice(0, 300)));
}
let sysMenuHidden = false;
function sysMenuWatch() {
  const a = document.activeElement;
  const typing = !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  const want = !!state.open && !typing;
  if (want === sysMenuHidden) return;
  sysMenuHidden = want;
  C.platform.selectionMenu.hide(want);
}
document.addEventListener("focusin", sysMenuWatch);
document.addEventListener("focusout", () => setTimeout(sysMenuWatch));

// Under a selection while one is up: Highlight (1.7.0), Read from here
// when the phone can read aloud, and Translate (1.8.0). Look up, which
// searched Wiktionary, went in 1.11.1; it came back in 1.45.0 looking in
// your own dictionaries on the device, shown only once there's one.
let readHere = null, quietUntil = 0;
const myLang = () => (navigator.language || "en").split("-")[0].toLowerCase().replace(/^iw$/, "he");
// Translate hands the words to the phone's translate app where it can
// (1.8.1): Google Translate took the web address but dropped the words.
async function translate(text) {
  hideReadHere();
  C.reader.clearSelection();
  if (await C.platform.translateText(text)) return;
  if (!navigator.onLine) { toast(t("You're offline. Translate opens on the web.")); return; }
  C.platform.openOutside(translateUrl(text));
}
const translateUrl = (text) => "https://translate.google.com/?sl=auto&tl=" + myLang() + "&op=translate&text=" + encodeURIComponent(text.slice(0, 1500));
function showReadHere() {
  const p = state.open;
  const mark = p && !p.preview && !state.sheet && Date.now() > quietUntil ? C.reader.selectionMark() : null;
  // Not on printed pages or a comic, which Narrate doesn't read (1.56.0).
  const heard = !!audioFor(p);
  const spot = p && (speech.available || heard) && !state.sheet && !pictureBook() ? C.reader.selectionSpot() : null;
  const picked = p && !state.sheet && Date.now() > quietUntil ? C.reader.selectionText() : null;
  const box = (mark && mark.box) || spot || (picked && picked.box);
  if (!box) { hideReadHere(); return; }
  if (!readHere) {
    const aloudBtn = el("button", { class: "sel-aloud", type: "button", "aria-label": t("Narrate"), onclick: () => {
      const s = C.reader.selectionSpot();
      hideReadHere();
      C.reader.clearSelection();
      // An audiobook's clip plays its sound from there instead.
      if (s && audioFor(state.open)) listenFrom(s);
      else if (s) startAloud(null, s);
    } });
    aloudBtn.innerHTML = $("readerAloud").innerHTML;
    aloudBtn.append(el("span", { class: "sel-label" }, t("Narrate")));
    const markBtn = el("button", { class: "sel-mark", type: "button", onclick: (e) => {
      // A hold already opened the colours: its click doesn't highlight too.
      if (markHeld) { markHeld = false; e.preventDefault(); return; }
      if (markBtn.dataset.remove) removeMarks(markBtn.dataset.remove.split(",")); else addMark();
    } });
    markBtn.innerHTML = selSvg(ICONS.mark);
    markBtn.append(el("span", { class: "sel-mark-dot", "aria-hidden": "true" }), el("span", { class: "sel-label sel-mark-label" }, t("Mark")));
    markHold(markBtn);
    // The colour the next highlight takes (1.42.0). With a mouse its dot
    // opens the five; a touch screen holds Highlight instead (styles.css).
    const colorBtn = el("button", { class: "sel-color sel-icon", type: "button", "aria-label": t("Mark colour"), title: t("Mark colour"),
      onclick: () => (selColors && !selColors.hidden ? closeSelColors() : openSelColors()) }, swatchDot(markColor()));
    markBtn.addEventListener("contextmenu", (e) => { e.preventDefault(); openSelColors(); });
    const outBtn = (cls, label, icon, act) => {
      const b = el("button", { class: cls, type: "button", "aria-label": label, title: label, onclick: () => {
        const s = C.reader.selectionText();
        if (s) act(s.text);
      } });
      b.innerHTML = selSvg(icon);
      b.append(el("span", { class: "sel-label" }, label));
      return b;
    };
    // Draw from here (2026-11): the words stay selected while you draw.
    const drawBtn = el("button", { class: "sel-draw", type: "button", "aria-label": t("Draw"), title: t("Draw (D)"), onclick: () => { hideReadHere(); inkStart(); } });
    drawBtn.append(inkIcon("pen"), el("span", { class: "sel-label" }, t("Draw")));
    drawBtn.querySelector("svg").setAttribute("width", "22");
    drawBtn.querySelector("svg").setAttribute("height", "22");
    const filterBtn = outBtn("sel-filter", t("Filter"), '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', (words) => filterAsk(words));
    readHere = el("div", { class: "read-here", role: "toolbar", "aria-label": t("Selection") }, markBtn, colorBtn, drawBtn, aloudBtn,
      outBtn("sel-copy", t("Copy"), SEL_COPY, selCopy),
      outBtn("sel-share", t("Share"), ICONS.share, selShare),
      outBtn("sel-lookup", t("Look up"), ICONS.lookup, lookUp),
      outBtn("sel-search", t("Search"), '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', selSearch),
      outBtn("sel-translate", t("Translate"), ICONS.translate, translate), filterBtn);
    $("readerView").append(readHere);
  }
  const markBtn = readHere.querySelector(".sel-mark");
  markBtn.hidden = !mark;
  readHere.querySelector(".sel-color").hidden = !mark;
  readHere.querySelector(".sel-color").replaceChildren(swatchDot(markColor()));
  markBtn.querySelector(".sel-mark-dot").dataset.c = markColor();
  if (!mark || !markHeld) closeSelColors();
  // Words already highlighted (1.7.1): the button takes the highlight off.
  const on = mark ? C.reader.selectionMarks() : { all: false };
  if (on.all) markBtn.dataset.remove = on.ids.join(","); else delete markBtn.dataset.remove;
  markBtn.querySelector(".sel-mark-label").textContent = on.all ? t("Unmark") : t("Mark");
  markBtn.setAttribute("aria-label", on.all ? t("Unmark") : t("Mark"));
  readHere.querySelector(".sel-draw").hidden = !mark || !inkReady() || C.ink.on;
  readHere.querySelector(".sel-aloud").hidden = !spot;
  readHere.querySelector(".sel-aloud .sel-label").textContent = heard ? t("Play") : t("Narrate");
  readHere.querySelector(".sel-aloud").setAttribute("aria-label", heard ? t("Play") : t("Narrate"));
  listenSelection(readHere, picked);
  if (typeof ankiSelection === "function") ankiSelection(readHere, picked);
  readHere.querySelector(".sel-translate").hidden = !picked;
  readHere.querySelector(".sel-copy").hidden = !picked;
  readHere.querySelector(".sel-share").hidden = !picked;
  readHere.querySelector(".sel-search").hidden = !picked;
  // Not over highlighted words: the bar has Unmark and the colours there, and no room.
  readHere.querySelector(".sel-filter").hidden = !picked || on.all;
  readHere.querySelector(".sel-lookup").hidden = !picked || !C.dict.any() || picked.text.trim().split(/\s+/).length > 4;
  readHere.hidden = false;
  readHere.style.maxWidth = innerWidth - 16 + "px";
  const frame = $("readerFrame").getBoundingClientRect();
  const h = readHere.offsetHeight, room = frame.bottom - 72;
  const bar = $("readerView").classList.contains("bar-away") ? 0 : $("readerView").querySelector(".reader-bar").offsetHeight;
  // Under the selection, else over it; a selection taller than the
  // screen pins it to the bottom (1.7.1), since at the top it sat under
  // the reader's bar and the phone's own Copy and Share bar.
  let top = frame.top + box.bottom + 12;
  if (top + h > room) top = frame.top + box.top - h - 12;
  if (top < frame.top + bar + 8) top = room - h;
  readHere.style.top = top + "px";
  // Wider than the screen, the bar scrolls sideways (2026-12).
  const half = readHere.offsetWidth / 2;
  // Inside the reader, clear of the page rail beside a PDF (1.56.0).
  readHere.style.left = Math.max(Math.max(0, frame.left) + 8 + half, Math.min(frame.left + (box.left + box.right) / 2, innerWidth - 8 - half)) + "px";
  // The reader can be scrolled a little itself, under the frame, which
  // moves the bar with it: it's put back where it was meant to go.
  const off = readHere.getBoundingClientRect().top - top;
  if (Math.abs(off) > 1) readHere.style.top = top - off + "px";
}
// Filter on a selection: where the words go. A clip's own list adds to
// the everywhere one.
function filterAsk(words) {
  hideReadHere();
  C.reader.clearSelection();
  const w = words.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!w || !state.open) return;
  const pop = el("div", { class: "filter-ask", role: "dialog", "aria-label": t("Filter {word}", { word: w }) },
    el("p", { class: "filter-ask-title", dir: "auto" }, "“" + w + "”"),
    el("button", { class: "row", type: "button", onclick: () => { pop.remove(); filterAdd(w, false); } }, el("span", { class: "row-label accent" }, t("Filter everywhere"))),
    inFolder(state.open) ? el("button", { class: "row", type: "button", onclick: () => { pop.remove(); filterAdd(w, "folder"); } },
      el("span", { class: "row-label accent" }, folderWord(state.open) === "series" ? t("Filter in this series") : t("Filter in this collection"))) : null,
    el("button", { class: "row", type: "button", onclick: () => { pop.remove(); filterAdd(w, true); } }, el("span", { class: "row-label accent" }, t("Filter in this clip only"))),
    el("button", { class: "row", type: "button", onclick: () => pop.remove() }, el("span", { class: "row-label" }, t("Cancel"))));
  $("readerView").append(pop);
}
// The list a selection goes into: the everywhere one, the collection's
// (2026-12) or this clip's own. `where` is "all", "folder" or "clip" (true and false
// for the clip's and everywhere, as before).
function filterListFor(where) {
  const was = filterScope;
  filterScope = where === true ? "clip" : where === false || !where ? "all" : where;
  try { return filterList(false); } finally { filterScope = was; }
}
function filterAdd(w, where) {
  const p = state.open;
  const { f, keep, where: into } = filterListFor(where);
  const added = !f.words.some((x) => x.toLowerCase() === w.toLowerCase());
  // Words written to slip past (p-A-n-d-A-n-0-v-e-1) catch their other spellings too.
  const loose = added && C.filter.looksDisguised(w);
  if (added) f.words.push(w);
  if (loose) f.loose = [...(f.loose || []), w];
  keep();
  const series = folderWord(p) === "series";
  const said = into === "folder" ? (series ? (loose ? t("Filtered in this series, disguised spellings too") : t("Filtered in this series"))
      : loose ? t("Filtered in this collection, disguised spellings too") : t("Filtered in this collection"))
    : into === "clip" ? (loose ? t("Filtered in this clip, disguised spellings too") : t("Filtered in this clip"))
    : loose ? t("Filtered everywhere, disguised spellings too") : t("Filtered everywhere");
  if (!added) { toast(said); return; }
  // Undo takes the word out again, from the same list, while that clip is open.
  toast(said, t("Undo"), () => {
    if (state.open !== p) return;
    const { f: now, keep: save } = filterListFor(into);
    const i = now.words.indexOf(w);
    if (i >= 0) { now.words.splice(i, 1); if (now.loose) now.loose = now.loose.filter((x) => x !== w); save(); }
  });
}
function hideReadHere() { if (readHere) readHere.hidden = true; closeSelColors(); }
// A double tap on a sentence while Narrate plays reads on from its start,
// as the selection's Narrate does from a word. Paused, it moves there and
// stays paused (2026-12): Play reads from it.
function aloudTwice(spot) {
  hideReadHere();
  quietUntil = Date.now() + 400;
  if (audioFor(state.open)) listenFrom(spot);
  else startAloud(null, spot, aloud.state === "paused");
}

// The five colours (2026-11, Daniel's ask): one Highlight button. A tap
// highlights in the last colour; a hold opens the five in a row under the
// bar (over it when there's no room), and the finger slides to one and
// lets go. A mouse has the dot beside it, or a right-click; keys 1 to 5.
let selColors = null, markHeld = false;
const HOLD_MS = 380;
function openSelColors() {
  if (!readHere || readHere.hidden || readHere.querySelector(".sel-mark").hidden) return;
  if (!selColors) {
    selColors = el("div", { class: "sel-colors", role: "group", "aria-label": t("Highlight colours"), hidden: true },
      ...MARK_COLORS.map((c) => el("button", { class: "sel-swatch", type: "button", "aria-label": markName(c), title: markName(c), "data-c": c,
        onclick: () => pickMarkColor(c) }, swatchDot(c))));
    $("readerView").append(selColors);
  }
  for (const b of selColors.children) b.setAttribute("aria-pressed", String(b.dataset.c === markColor()));
  selColors.hidden = false;
  const bar = readHere.getBoundingClientRect(), from = readHere.querySelector(".sel-mark").getBoundingClientRect();
  const frame = $("readerFrame").getBoundingClientRect();
  const w = selColors.offsetWidth, h = selColors.offsetHeight;
  let top = bar.bottom + 8;
  if (top + h > frame.bottom - 8) top = bar.top - h - 8;
  selColors.style.top = top + "px";
  selColors.style.left = Math.max(8, Math.min(from.left, innerWidth - 8 - w)) + "px";
  M.dropIn(selColors, from);
}
function closeSelColors() {
  if (!selColors || selColors.hidden) return;
  selColors.hidden = true;
  for (const b of selColors.children) b.classList.remove("over");
}
const swatchAt = (x, y) => { const t = document.elementFromPoint(x, y); return t && t.closest && t.closest(".sel-colors .sel-swatch"); };
function markHold(btn) {
  let timer = 0, over = null;
  const end = () => { clearTimeout(timer); timer = 0; };
  btn.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    markHeld = false;
    end();
    timer = setTimeout(() => {
      timer = 0;
      markHeld = true;
      openSelColors();
    }, HOLD_MS);
    try { btn.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
  });
  btn.addEventListener("pointermove", (e) => {
    if (!markHeld || !selColors) return;
    const s = swatchAt(e.clientX, e.clientY);
    if (s === over) return;
    if (over) over.classList.remove("over");
    over = s;
    if (over) over.classList.add("over");
  });
  btn.addEventListener("pointerup", (e) => {
    end();
    if (!markHeld) return;
    const s = swatchAt(e.clientX, e.clientY);
    if (over) over.classList.remove("over");
    over = null;
    // Let go off the colours: they stay open for a tap.
    if (s) pickMarkColor(s.dataset.c);
  });
  btn.addEventListener("pointercancel", () => { end(); if (over) over.classList.remove("over"); over = null; });
}
// Keys 1 to 5 highlight the selected words in that colour.
function markKey(n) {
  if (!readHere || readHere.hidden || readHere.querySelector(".sel-mark").hidden || !MARK_COLORS[n]) return false;
  pickMarkColor(MARK_COLORS[n]);
  return true;
}

// ---- Highlights (1.7.0) ----
// Colours (1.42.0): yellow is a highlight with no `color`.
const MARK_COLORS = ["yellow", "green", "blue", "pink", "purple"];
const MARK_NAMES = { yellow: t("Yellow"), green: t("Green"), blue: t("Blue"), pink: t("Pink"), purple: t("Purple") };
// A colour can carry your own label (2026-11), kept on this device: "Important" in place of "Pink".
const MARK_LABELS_KEY = "waypage.markNames";
const markLabels = () => { const v = load(MARK_LABELS_KEY, {}); return v && typeof v === "object" ? v : {}; };
const markName = (c) => { const v = markLabels()[c]; return typeof v === "string" && v ? v : MARK_NAMES[c]; };
const MARK_COLOR_KEY = "waypage.markColor";
const markColor = () => { const c = load(MARK_COLOR_KEY, "yellow"); return MARK_COLORS.includes(c) ? c : "yellow"; };
const colorOf = (m) => (MARK_COLORS.includes(m.color) ? m.color : "yellow");
const swatchDot = (c) => el("span", { class: "swatch-dot", "data-c": c, "aria-hidden": "true" });
function setMarkColor(m, c) {
  if (c === "yellow") delete m.color; else m.color = c;
  m.at = Date.now();
}
// "All" and a chip for each colour in use, when more than one is.
function colorChips(list, current, onpick) {
  const used = MARK_COLORS.filter((c) => list.some((m) => colorOf(m) === c));
  if (used.length < 2) return null;
  const chip = (c, label) => el("button", { class: "chip" + (current === c ? " on" : ""), type: "button", "aria-pressed": String(current === c),
    onclick: () => onpick(c && current === c ? "" : c) }, c ? swatchDot(c) : null, label);
  return el("div", { class: "chips mark-filters", role: "group", "aria-label": t("Show highlights by colour") },
    chip("", t("All")), ...used.map((c) => chip(c, markName(c))));
}
// Kept on the clip's index entry as `marks`, so they sync, back up and
// export with it: [{ id, block, start, endBlock, end, text, note, tags, at }].
// One made on a PDF's printed pages (1.56.0) is kept by page instead:
// { id, page, start, endPage, end, rects, text, note, at }, where start
// and end are in the page's words and rects are boxes on the page.
// reader.js finds and paints them; a tap on one opens it here.
const byPlace = (a, b) => (a.page ? 1 : 0) - (b.page ? 1 : 0) || (a.page ? a.page - b.page : a.block - b.block) || a.start - b.start;
// Whether two highlights cover any of the same words, by block or by page.
function overlaps(x, m) {
  const [b, eb] = m.page ? ["page", "endPage"] : ["block", "endBlock"];
  if (!x[b] && x[b] !== 0) return false;
  if (!!x.page !== !!m.page) return false;
  return !(x[eb] < m[b] || (x[eb] === m[b] && x.end <= m.start) || x[b] > m[eb] || (x[b] === m[eb] && x.start >= m.end));
}
// Goes to a highlight in the open clip. One made in Show as text, on a
// PDF's printed pages, is looked for by its words first.
async function jumpToMark(p, m, back) {
  let page = m.page || 0;
  if (!page && C.files.printed(p)) page = await C.files.findPage(m.text);
  if (state.open !== p) return;
  if (!C.reader.toMark(m.id, back, page) && C.files.printed(p)) toast(t("Not found on these pages. Show as text finds it in the words."));
}
// Ids of the open clip's highlights that this copy of it has no place for.
let lostMarks = new Set();
function paintMarks(p) {
  if (state.open !== p) return;
  const found = new Set(C.reader.paintMarks(p.marks || []));
  lostMarks = new Set((p.marks || []).map((m) => m.id).filter((id) => !found.has(id)));
  // One brought in by its words alone (Kindle, 2026-11) keeps the place it
  // was found at, so it sorts and jumps like the rest.
  if (C.files.printed(p)) return;
  let placed = false;
  for (const m of p.marks || []) {
    if (m.page || m.end || !found.has(m.id)) continue;
    const at = C.reader.locate(m);
    if (at) { Object.assign(m, at); placed = true; }
  }
  if (placed) { p.marks.sort(byPlace); C.store.writeIndex(state.pages); }
}
async function saveMarks(p) {
  if (p.marks && !p.marks.length) delete p.marks;
  await C.store.writeIndex(state.pages);
  paintMarks(p);
  renderLibrary();
  updateWidgets();
}
async function addMark(color = markColor()) {
  const p = state.open;
  const m = C.reader.selectionMark();
  hideReadHere();
  C.reader.clearSelection();
  // The selection change the new highlight makes doesn't bring the bar back.
  quietUntil = Date.now() + 600;
  if (!p || !m) return;
  // A highlight over one already there takes its place, keeping its note.
  const over = (p.marks || []).filter((x) => overlaps(x, m));
  const keep = m.page
    ? { id: C.save.newId(), page: m.page, start: m.start, endPage: m.endPage, end: m.end, rects: m.rects, text: m.text.slice(0, 4000), at: Date.now() }
    : { id: C.save.newId(), block: m.block, start: m.start, endBlock: m.endBlock, end: m.end, text: m.text.slice(0, 4000), at: Date.now() };
  if (color !== "yellow") keep.color = color;
  const notes = over.map((x) => x.note).filter(Boolean);
  if (notes.length) keep.note = notes.join("\n\n");
  const tags = over.reduce((a, x) => withTags(a, x.tags || []), []);
  if (tags.length) keep.tags = tags;
  p.marks = [...(p.marks || []).filter((x) => !over.includes(x)), keep].sort(byPlace);
  await saveMarks(p);
  // A hold is found by being told (2026-11): once, on a touch screen.
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches && !load("waypage.holdHint", false)) {
    store("waypage.holdHint", true);
    toast(t("Highlighted. Hold Highlight to pick a colour."));
  } else toast(t("Highlighted. Tap it to add a note."));
}
async function removeMarks(ids) {
  const p = state.open;
  hideReadHere();
  C.reader.clearSelection();
  quietUntil = Date.now() + 600;
  if (!p) return;
  p.marks = (p.marks || []).filter((x) => !ids.includes(x.id));
  await saveMarks(p);
  toast(ids.length === 1 ? t("Highlight removed") : t("{n} highlights removed", { n: ids.length }));
}
// A colour picked on the selection bar: words already highlighted take it,
// others are highlighted in it, and it stays the colour for the next.
async function pickMarkColor(c) {
  store(MARK_COLOR_KEY, c);
  const remove = readHere && readHere.querySelector(".sel-mark").dataset.remove;
  if (!remove) { addMark(c); return; }
  const p = state.open, ids = remove.split(",");
  hideReadHere();
  C.reader.clearSelection();
  quietUntil = Date.now() + 600;
  if (!p) return;
  for (const m of p.marks || []) if (ids.includes(m.id)) setMarkColor(m, c);
  await saveMarks(p);
}
// A tap on a highlight in the text.
let markFocus = null;
function openMark(id) {
  if (!state.open) return;
  markFocus = id;
  if (state.sheet === "marks") { $("readingBody").replaceChildren(SHEETS.marks.build()); return; }
  openSheet("marks");
}
// The colour the clip's list shows, "" for all (1.42.0).
let sheetColor = "";
// After opening a clip from its highlights in the library, go to one.
let markAfterOpen = null;

// A highlight's tags as small #tags under its note, for lists.
const markTagsLine = (m) => (m.tags && m.tags.length
  ? el("span", { class: "mark-tags", dir: "auto" }, ...m.tags.map((x) => el("span", { class: "card-tag" }, "#" + x))) : null);
// The tags on one highlight: its own as chips to remove, a field to add,
// and the other highlight tags to add with a tap.
// `put(tags)`, when given, keeps them in place of saving a highlight (a comment bubble's).
function markTagsEditor(p, m, draw, put) {
  const write = (tags) => {
    if (put) { put(tags); if (tags.length) m.tags = tags; else delete m.tags; draw(); return; }
    if (tags.length) m.tags = tags; else delete m.tags;
    m.at = Date.now();
    return saveMarks(p).then(draw);
  };
  const add = (raw) => {
    const x = cleanTag(raw);
    if (!x) return;
    write(withTags(m.tags, [allMarkTags().find((y) => sameTag(y, x)) || x]));
  };
  const input = el("input", { class: "tag-input", type: "text", placeholder: t("Add a tag"), "aria-label": t("Add a tag"),
    maxlength: "32", enterkeyhint: "done", autocapitalize: "off", dir: "auto" });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(input.value); } });
  const mine = m.tags || [];
  const rest = allMarkTags().filter((x) => !mine.some((y) => sameTag(x, y))).slice(0, 12);
  return el("div", { class: "mark-tags-edit" },
    el("p", { class: "overline" }, t("Tags")),
    mine.length || rest.length ? el("div", { class: "chips" },
      ...mine.map((x) => el("button", { class: "chip on", type: "button", "aria-label": t("{tag}, remove", { tag: x }),
        onclick: () => write(mine.filter((y) => !sameTag(x, y))) }, x, el("span", { class: "chip-x", "aria-hidden": "true" }, "×"))),
      ...rest.map((x) => el("button", { class: "chip some", type: "button", "aria-label": t("{tag}, add", { tag: x }), onclick: () => add(x) }, x))) : null,
    input);
}

// The clip's highlights: a list to jump from, or one with its note.
// `back` (from the clip's sheet) returns to it.
function marksView(p, back) {
  const box = el("div", { class: "marks" });
  const inReader = state.open === p;
  const draw = () => {
    const one = markFocus && (p.marks || []).find((m) => m.id === markFocus);
    if (!one) markFocus = null;
    fill(box, one ? markOne(p, one, draw) : markList(p, back, draw));
  };
  const markList = (p, back, draw) => {
    const all = p.marks || [];
    if (sheetColor && !all.some((m) => colorOf(m) === sheetColor) && !inkNotes(p).some((nt) => nt.c === sheetColor)) sheetColor = "";
    const list = sheetColor ? all.filter((m) => colorOf(m) === sheetColor) : all;
    const rows = list.map((m) => {
      const lost = inReader && lostMarks.has(m.id);
      const go = () => {
        if (lost) { markFocus = m.id; draw(); return; }
        if (inReader) { history.back(); setTimeout(() => jumpToMark(p, m, true), 0); return; }
        markAfterOpen = m.id;
        back(true);
      };
      const row = el("li", { class: "mark-item" },
        el("button", { class: "row mark-row", type: "button", onclick: go },
          el("span", { class: "mark-quote", "data-c": colorOf(m), dir: "auto" }, m.text),
          m.note ? el("span", { class: "mark-note", dir: "auto" }, m.note) : null,
          markTagsLine(m),
          lost ? el("span", { class: "meta" }, t("Not found in this copy of the clip")) : null),
        el("button", { class: "icon-btn mark-edit", type: "button", "aria-label": t("Note and more"), onclick: () => { markFocus = m.id; draw(); } },
          svgIcon("rename", 18)));
      return { at: m.page ? m.page : m.block || 0, row };
    });
    // What was drawn (2026-11) goes among the highlights, in the order of
    // the clip; a colour picked shows highlights alone.
    const groups = sheetColor ? [] : inkGroups(p);
    for (const g of groups) {
      const lost = inReader && !g.page && !C.reader.inkBlock(g.n);
      const go = () => {
        if (lost) { toast(t("Not found in this copy of the clip.")); return; }
        if (inReader) { history.back(); setTimeout(() => inkGoTo(p, g), 0); return; }
        inkBack().then(() => inkGoTo(p, g));
      };
      const row = inkRow(p, g, go, () => inkRemoveGroup(p, g).then(draw));
      if (lost) row.querySelector(".ink-row-text").append(el("span", { class: "meta" }, t("Not found in this copy of the clip")));
      rows.push({ at: inkOrder(g) + 0.5, row });
    }
    // Comment bubbles (2026-11) are listed as what they say, with the highlights.
    const notes = inkNotes(p).filter((nt) => !sheetColor || nt.c === sheetColor);
    for (const nt of notes) {
      const go = () => inkBack().then(() => inkNoteGo(p, nt));
      rows.push({ at: inkOrder(nt) + 0.25, row: noteRow(p, nt, go, go) });
    }
    rows.sort((a, b) => a.at - b.at);
    const drawings = groups.reduce((a, g) => a + inkGroupCount(g), 0);
    // A drawn highlight with a comment (2026-12) counts as a highlight, not a note.
    const marked = notes.filter((nt) => nt.h).length, bubbles = notes.length - marked, hl = list.length + marked;
    const title = [hl || (!drawings && !bubbles) ? tn(hl, "1 highlight", "{n} highlights") : null, bubbles ? noteWord(bubbles) : null, drawings ? inkWord(drawings) : null].filter(Boolean).join(" · ");
    const canDraw = inReader && inkReady();
    return el("div", { class: "marks-list" },
      el("div", { class: "export-top" },
        back ? el("button", { class: "btn-quiet export-back", type: "button", onclick: () => back() }, t("Back")) : null,
        el("p", { class: "menu-title" }, title),
        hl ? el("button", { class: "btn-quiet marks-copy", type: "button", onclick: () => copyText(C.backup.marksMarkdown({ ...p, marks: list }), t("Highlights copied")) }, t("Copy all")) : null),
      // A note has its pen in the reader bar already.
      canDraw && !p.note ? el("button", { class: "row ink-start", type: "button", onclick: inkStart },
        inkIcon("pen"), el("span", { class: "row-label" }, p.file ? t("Draw on this file") : t("Draw on this clip"))) : null,
      colorChips([...all, ...inkNotes(p)], sheetColor, (c) => { sheetColor = c; draw(); }),
      rows.length ? el("ol", { class: "group marks-rows" }, ...rows.map((r) => r.row))
        : el("p", { class: "footnote" }, t("{x} Highlights and drawings go with the clip to your other devices.", { x: pictureBook() && state.open === p ? (p.file ? t("Tap Draw on this file to draw on its pictures.") : t("Tap Draw on this clip to draw on its pictures."))
          : t("Select words in the text and tap Mark or Draw.") })),
      // What was on ⋯ Drawings (2026-11): drawings are highlights now.
      drawings && !sheetColor ? el("div", { class: "group" },
        menuRow(t("Remove all drawings"), () => {
          if (confirm(t("Remove all drawings from “{title}”? This can't be undone.", { title: p.title }))) inkRemoveAll(p, groups).then(draw);
        }, "warn")) : null);
  };
  const markOne = (p, m, draw) => {
    const note = el("textarea", { class: "mark-note-field", rows: "3", placeholder: t("Add a note"), "aria-label": t("Note"), dir: "auto" });
    note.value = m.note || "";
    let timer = 0;
    const keepNote = () => {
      clearTimeout(timer);
      const v = note.value.trim().slice(0, 4000);
      if ((m.note || "") === v) return;
      if (v) m.note = v; else delete m.note;
      m.at = Date.now();
      saveMarks(p);
    };
    note.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(keepNote, 800); });
    note.addEventListener("blur", keepNote);
    return el("div", { class: "mark-one" },
      el("div", { class: "export-top" },
        el("button", { class: "btn-quiet export-back", type: "button", onclick: () => { keepNote(); markFocus = null; draw(); } }, t("All highlights"))),
      el("blockquote", { class: "mark-quote big", "data-c": colorOf(m), dir: "auto" }, m.text),
      el("div", { class: "mark-colors", role: "radiogroup", "aria-label": t("Colour") },
        ...MARK_COLORS.map((c) => el("button", { class: "mark-swatch", type: "button", role: "radio", "aria-checked": String(colorOf(m) === c),
          "aria-label": markName(c), title: markName(c), onclick: () => {
            if (colorOf(m) === c) return;
            keepNote();
            setMarkColor(m, c);
            store(MARK_COLOR_KEY, c);
            saveMarks(p).then(draw);
          } }, swatchDot(c)))),
      note,
      markTagsEditor(p, m, draw),
      el("div", { class: "group" },
        inReader && !lostMarks.has(m.id) ? menuRow(t("Go to it"), () => { keepNote(); markFocus = null; history.back(); setTimeout(() => jumpToMark(p, m, true), 0); }) : null,
        menuRow(t("Copy"), () => copyText(m.text + (m.note ? "\n\n" + m.note : ""), t("Copied"))),
        menuRow(t("Remove highlight"), () => {
          clearTimeout(timer);
          p.marks = (p.marks || []).filter((x) => x !== m);
          markFocus = null;
          saveMarks(p).then(draw);
        }, "warn")));
  };
  draw();
  return box;
}
async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch (e) { toast(t("Couldn't copy. Try Export instead.")); }
}

function stopAloud() {
  if (aloud.state === "stopped") return;
  const was = aloud.state;
  setAloud("stopped", -1);
  if (was !== "ended") speech.stop();
}
// Read the next clip (1.4.0): the next chapter in the collection, or the
// page the clip links to as its next, saved first when it isn't yet. It
// opens in the reader and starts reading from the top.
async function readNext() {
  const p = aloudPage();
  const link = p && endLink(p);
  if (!link) return;
  aloudAuto = true;
  if (state.open === p) { link.go(); return; }
  let next = neighbour(p, 1) || (p.next ? savedAs(p.next) : null);
  if (!next && p.next) {
    if (!navigator.onLine) { aloudAuto = false; toast(t("You're offline. The next page saves when you're back online.")); return; }
    toast(t("Saving the next page…"));
    next = await follow(p, 1, true);
  }
  if (!next) { aloudAuto = false; return; }
  await toLibrary();
  openPage(next.id);
}

// The block that piece `i` is in, and the first piece of a block.
const blockAt = (i) => aloud.map[i] ?? -1;
// Previous or next counts even while the paragraph is still being made
// (Daniel 2026-11-29, undoing 11-26's drop): the paragraph it went to
// lights up and comes into view at once, its streak running until its
// sound comes, so each press is seen.
function moveAloud(d) {
  const b = blockAt(aloud.index) + d;
  const i = aloud.map.indexOf(b);
  if (i < 0) return;
  setAloud(aloud.state, i);
  // Moved by a paused double tap: the phone's reading is the old one.
  if (!pendingPlay) speech.seek(i);
}

// With "Keep the screen on" (1.24.0), only while the voice is speaking:
// paused or done, the phone dims as it would.
function keepAwake() { speech.keepScreen((aloud.state === "playing" || glide.on) && !!load(AWAKE_KEY, false)); }

// Picture in picture (1.25.0): while reading aloud, going home leaves a
// small window with the clip's name, the paragraph being read and the
// window's own previous, pause and next. On unless switched off.
function floatOut() {
  const on = aloud.state === "playing" || aloud.state === "paused";
  speech.pip(on && !!load(PIP_KEY, true), aloud.state !== "paused");
  if (document.body.classList.contains("pip")) paintPip();
  pipTurning();
}
function paintPip() {
  // An audiobook playing has the window (app-listen.js).
  const heard = typeof listenPipView === "function" ? listenPipView() : null;
  if (heard) {
    $("pipText").textContent = heard.text;
    $("pipTitle").textContent = heard.title;
    $("pipOver").textContent = heard.over;
    $("pipView").classList.toggle("has-text", !!heard.text);
    $("pipState").textContent = heard.paused ? t("Paused") : "";
    return;
  }
  const p = aloudPage();
  let text = "", b = -1;
  if (p && state.open && state.open.id === p.id) {
    const texts = C.reader.readable({ footnotes: !!load(FOOTNOTES_KEY, false), edges: !!load(EDGES_KEY, false) });
    b = blockAt(aloud.index);
    text = texts[b] || "";
  }
  pipFollow(text, b);
  $("pipTitle").textContent = p ? p.title : "";
  $("pipOver").textContent = p ? p.folder || siteOf(p) : "";
  // A small window shows only the words being read (1.27.0).
  $("pipView").classList.toggle("has-text", !!text);
  $("pipState").textContent = aloud.state === "paused" ? t("Paused") : "";
  pipStreak();
}
// A long paragraph is cut off after a few lines (Daniel 2026-11-30):
// once the voice reaches words below the cut, the window turns to the
// rest, after "…" so it reads as the same paragraph going on. The
// engine only says which piece (up to a few sentences) it's on, so where
// it is inside one is reckoned from the time it's been speaking it, at
// the pace the pieces before took.
const pipAt = { key: "", block: -1, from: 0, text: "" };
const pipClock = { key: "", index: -1, spent: 0, since: 0, perSec: 0, rate: 0 };
function pipTick(key, index, running) {
  const c = pipClock, now = Date.now();
  if (c.since) c.spent += now - c.since;
  if (key !== c.key || index !== c.index) {
    const len = (aloud.items[c.index] || "").length;
    // A piece heard through to the next one gives the pace.
    if (key === c.key && index === c.index + 1 && c.spent > 2000 && len) {
      const pace = len / (c.spent / 1000);
      c.perSec = c.perSec ? c.perSec * 0.6 + pace * 0.4 : pace;
    }
    if (key === c.key && index === c.index + 1 && c.spent > 0 && bySentence()) learnPace(aloud.items[c.index], c.spent);
    Object.assign(c, { key, index, spent: 0 });
  }
  c.since = running ? now : 0;
  const rate = Number(load(RATE_KEY, 1)) || 1;
  if (c.rate && c.rate !== rate && c.perSec) c.perSec *= rate / c.rate;
  c.rate = rate;
}
// Mark: Sentence's pace, for the voice reading now at its speed.
let saidPace = { key: "", pace: null }, paceSaveTimer = 0;
function paceFor() {
  const p = aloudPage(), rate = Number(load(RATE_KEY, 1)) || 1;
  const key = engineFor(p) + "|" + voiceFor(p) + "|" + primary(langOf(p));
  if (saidPace.key !== key || !saidPace.pace) saidPace = { key, pace: C.narrate.paceFrom(load(PACE_KEY, {})[key], rate) };
  else if (saidPace.pace.rate !== rate) saidPace.pace = C.narrate.retime(saidPace.pace, rate);
  return saidPace.pace;
}
function learnPace(piece, ms) {
  if (!piece) return;
  C.narrate.learn(paceFor(), piece, ms);
  clearTimeout(paceSaveTimer);
  paceSaveTimer = setTimeout(() => { if (saidPace.pace) store(PACE_KEY, { ...load(PACE_KEY, {}), [saidPace.key]: C.narrate.paceSaved(saidPace.pace) }); }, 3000);
}
// The sentence of the piece being said, in the piece: { from, to }.
function sentenceNow() {
  const c = pipClock, item = aloud.items[aloud.index] || "";
  const ms = c.key === aloud.key && c.index === aloud.index ? c.spent + (c.since ? Date.now() - c.since : 0) : 0;
  return C.narrate.sentenceSaid(item, ms, paceFor());
}
// Lights the sentence being said in the open clip, again and again while
// the voice plays (the mark moves between the voice's reports).
let saidCache = { items: null, b: -1, text: "" }, saidTimer = 0;
function paintSaid() {
  const on = aloudOn() && bySentence() && !!state.open && state.open.id === aloud.key && !(skim && skim.dragging);
  C.reader.bySentence = on;
  clearInterval(saidTimer);
  saidTimer = 0;
  if (!on) return;
  const b = blockAt(aloud.index);
  if (saidCache.items !== aloud.items || saidCache.b !== b) {
    const texts = C.reader.readable({ footnotes: !!load(FOOTNOTES_KEY, false), edges: !!load(EDGES_KEY, false) });
    saidCache = { items: aloud.items, b, text: texts[b] || "" };
  }
  const text = saidCache.text, piece = text ? pieceIn(text, aloud.index) : null;
  if (!piece) C.reader.markSentence(b, 0, text.length);
  else {
    const s = sentenceNow();
    let end = piece.from + s.to;
    while (end > piece.from + s.from && /\s/.test(text[end - 1])) end--;
    C.reader.markSentence(b, piece.from + s.from, end);
  }
  if (aloud.state === "playing" && !document.hidden) saidTimer = setInterval(paintSaidAgain, 150);
}
function paintSaidAgain() {
  if (aloud.state !== "playing" || document.hidden || !bySentence()) { clearInterval(saidTimer); saidTimer = 0; return; }
  const text = saidCache.text, piece = text && saidCache.items === aloud.items ? pieceIn(text, aloud.index) : null;
  if (!piece) return;
  const s = sentenceNow();
  let end = piece.from + s.to;
  while (end > piece.from + s.from && /\s/.test(text[end - 1])) end--;
  C.reader.markSentence(saidCache.b, piece.from + s.from, end);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && saidTimer === 0 && aloudOn()) paintSaid(); });
// How far into the piece being said the voice is, in letters.
function pipSaid() {
  const c = pipClock;
  const ms = c.spent + (c.since ? Date.now() - c.since : 0);
  return Math.floor((ms / 1000) * (c.perSec || 14 * (c.rate || 1)));
}
function pipFollow(text, b) {
  const el = $("pipText");
  if (pipAt.key !== aloud.key || pipAt.block !== b) Object.assign(pipAt, { key: aloud.key, block: b, from: 0 });
  pipAt.text = text;
  const piece = text && pipClock.key === aloud.key && pipClock.index === aloud.index ? pieceIn(text, aloud.index) : null;
  const show = (from) => { const want = from ? "… " + text.slice(from) : text; const had = el.firstChild; if (!had || had.nodeType !== 3 || had.data !== want) el.textContent = want; };
  if (!piece) { pipAt.from = 0; show(0); return; }
  // Mark: Sentence: the window turns at a sentence, to start with it,
  // when the one being said doesn't fit in what shows.
  if (bySentence()) {
    const s = sentenceNow(), from = piece.from + s.from, to = piece.from + s.to;
    if (from < pipAt.from) pipAt.from = 0;
    show(pipAt.from);
    const cut = pipCut(el, pipAt.from);
    if (cut >= 0 && cut < to && from > pipAt.from) { pipAt.from = from; show(from); }
    return;
  }
  // The letter being said; it shows on the first page that has it.
  const at = Math.min(piece.from + pipSaid(), piece.to - 1);
  if (at < pipAt.from) pipAt.from = 0;
  show(pipAt.from);
  for (let n = 0; n < 200; n++) {
    const cut = pipCut(el, pipAt.from);
    if (cut < 0 || cut > at) break;
    pipAt.from = cut;
    show(cut);
  }
}
// Where the piece being said is in its block's text: [from, to).
function pieceIn(text, index) {
  const b = aloud.map[index];
  let at = 0;
  for (let i = aloud.map.indexOf(b); i >= 0 && i <= index && aloud.map[i] === b; i++) {
    const piece = aloud.items[i] || "";
    const found = text.indexOf(piece, at);
    if (found < 0) return null;
    if (i === index) return { from: found, to: found + piece.length };
    at = found + piece.length;
  }
  return null;
}
// The first word below the cut, as a place in the block's text, or -1
// when it all shows. `from` is where the window's text starts.
function pipCut(el, from) {
  const node = el.firstChild;
  if (!node || node.nodeType !== 3) return -1;
  const lead = from ? 2 : 0, box = el.getBoundingClientRect(), css = getComputedStyle(el);
  const line = parseFloat(css.lineHeight) || 18, dots = (parseFloat(css.fontSize) || 14) * 1.5, rtl = css.direction === "rtl";
  const r = document.createRange();
  // Below the last line, or under the "…" at its end.
  const below = (i) => {
    r.setStart(node, i); r.setEnd(node, i + 1);
    const c = r.getBoundingClientRect();
    if (!c.height) return false;
    if (c.bottom > box.bottom + 1) return true;
    return c.bottom > box.bottom - line + 1 && (rtl ? c.left < box.left + dots : c.right > box.right - dots);
  };
  const n = node.length;
  if (n <= lead || !below(n - 1)) return -1;
  let lo = lead, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (below(mid)) hi = mid; else lo = mid + 1; }
  const txt = node.data;
  let i = lo;
  while (i > lead && !/\s/.test(txt[i - 1])) i--;
  while (i < n && /\s/.test(txt[i])) i++;
  if (i <= lead) return -1;
  return from + i - lead;
}
// While the window shows, it turns its page as the voice goes on.
let pipTimer = 0;
function pipTurning() {
  clearInterval(pipTimer);
  if (document.body.classList.contains("pip") && aloud.state === "playing" && !(typeof listenPipView === "function" && listenPipView()))
    pipTimer = setInterval(() => { if (document.body.classList.contains("pip") && pipAt.text) pipFollow(pipAt.text, pipAt.block); else clearInterval(pipTimer); }, 1000);
}
let pipCheck = null;
function checkPip() {
  clearTimeout(pipCheck);
  pipCheck = setTimeout(async () => {
    const on = await speech.inPip();
    document.body.classList.toggle("pip", on);
    $("pipView").hidden = !on;
    C.reader.hold(on);
    if (on) paintPip();
    pipTurning();
  }, 120);
}
addEventListener("resize", checkPip);
document.addEventListener("visibilitychange", checkPip);

function setAloud(st, index) {
  const on = st === "playing" || st === "paused";
  // At the end, the clip stays "being read" while there's a next clip
  // to offer (1.4.0); otherwise the reading is over.
  const p = aloudPage();
  const ended = st === "ended" && !!(p && endLink(p));
  aloud.state = on ? st : ended ? "ended" : "stopped";
  if (!on) pendingPlay = null;
  if (index >= 0 || !on) aloud.index = index;
  C.stats.aloud(st === "playing", aloud.key);
  const here = aloudHere();
  const btn = $("readerAloud");
  btn.setAttribute("aria-pressed", String(on && here));
  btn.setAttribute("aria-label", on && here ? t("Stop narrating") : t("Narrate"));
  $("aloudPlayer").hidden = !(on && here);
  $("aloudReadNext").hidden = !(ended && here);
  $("readerView").classList.toggle("aloud", here);
  if (here && state.open) readerFoot(C.reader.position());
  const play = $("aloudPlay");
  play.classList.toggle("paused", st === "paused");
  play.setAttribute("aria-label", st === "paused" ? t("Play") : t("Pause"));
  const b = blockAt(aloud.index);
  $("aloudPrev").disabled = !on || b <= 0;
  $("aloudNext").disabled = !on || b >= (aloud.map[aloud.map.length - 1] ?? 0);
  if (state.open && state.open.id === aloud.key && !(skim && skim.dragging)) {
    C.reader.bySentence = on && bySentence();
    C.reader.light(on ? b : -1);
    paintSaid();
  }
  if (st === "playing") wentOnFrom = "";
  if (ended && st === "ended" && load(GO_ON_KEY, false) && !sleepEnd() && wentOnFrom !== aloud.key) {
    wentOnFrom = aloud.key;
    setTimeout(() => { if (aloud.state === "ended" && aloud.key === wentOnFrom) readNext(); }, 800);
  }
  if (!on && !ended) aloud.key = "";
  for (const n of document.querySelectorAll(".card-narrate")) n.hidden = on && (n.dataset.clip || n.closest(".card").dataset.ids) === aloud.key;
  if (st !== "playing" && st !== "paused" && sleep.pick) setSleep("");
  else if (sleep.at && Date.now() >= sleep.at - 1000) { sleep.pick = ""; sleep.at = 0; paintSleep(); }
  keepAwake();
  floatOut();
  volumeWatch();
  showAloudBar();
  if (st === "error") toast(t("The phone's voice stopped. Try again, or pick another voice in Aa."));
}

// The bar along the bottom of the app while a clip is read aloud away
// from its page (1.4.0): pause or play, the clip's name (a tap opens
// it), and Stop; at the end, Read next.
// `from` is where the reader's player was as its clip closed: the bar
// comes out of it (1.26.1).
function showAloudBar(from) {
  const bar = $("aloudBar");
  const p = aloudPage();
  // Not while the reader is on its way to the clip being read: reading
  // on to the next chapter showed the card for a moment (1.26.3).
  const going = !!state.open && (!!aloudAuto || heading === aloud.key);
  const show = !!p && (aloudOn() || aloud.state === "ended") && !aloudHere() && !going;
  if (!show) {
    if (!bar.hidden && !bar.dataset.leaving) {
      bar.dataset.leaving = "1";
      document.body.classList.remove("aloud-bar-up", "aloud-docked");
      // Opening the clip being read, the bar goes back into the player's
      // play button, which shows once it has landed.
      const player = $("aloudPlay");
      const into = aloudHere() && aloud.state !== "ended" && playerSpot();
      if (into) player.style.visibility = "hidden";
      (into ? M.morph(bar, into, true, $("aloudBarPlay")) : M.edgeOut(bar, nearEdge(bar))).then(() => {
        if (into) player.style.visibility = "";
        if (bar.dataset.leaving) { bar.hidden = true; delete bar.dataset.leaving; }
      });
    }
    return;
  }
  const ended = aloud.state === "ended";
  $("aloudBarTitle").textContent = p.title;
  bar.setAttribute("aria-label", (ended ? t("Read to the end: {title}", { title: p.title }) : aloud.state === "paused" ? t("Paused: {title}", { title: p.title }) : t("Narrating: {title}", { title: p.title })));
  $("aloudBarPlay").hidden = ended;
  $("aloudBarPlay").classList.toggle("paused", aloud.state === "paused");
  $("aloudBarPlay").setAttribute("aria-label", aloud.state === "paused" ? t("Play") : t("Pause"));
  $("aloudBarNext").hidden = !ended;
  document.body.classList.add("aloud-bar-up");
  const coming = bar.hidden || bar.dataset.leaving;
  if (coming) { delete bar.dataset.leaving; bar.hidden = false; }
  placeAloudBar();
  if (coming) from && !bar.classList.contains("docked") ? M.morph(bar, from, false, $("aloudBarPlay")) : M.edgeIn(bar, nearEdge(bar));
}
// Where the reader's player will sit, laid out ahead of setAloud so the
// bar has somewhere to go; null when the reader isn't on screen.
function playerSpot() {
  if ($("readerView").hidden) return null;
  $("readerView").classList.add("aloud");
  $("aloudPlayer").hidden = false;
  const r = $("aloudPlay").getBoundingClientRect();
  return r.width ? r : null;
}

// Which edge of the screen a floating bar is nearer, to come and go by.
function nearEdge(el) {
  const r = el.getBoundingClientRect();
  return r.top + r.height / 2 < innerHeight / 2 ? "top" : "bottom";
}

// Where the bar sits (1.4.1): a compact card you can drag anywhere. It
// snaps to the left or right edge when let go, and the side and height
// are remembered; until it's moved it sits at the bottom right, above
// the library's bottom field when that's what's on screen.
const ALOUD_BAR_KEY = "waypage.aloudBar";
function placeAloudBar(bar = $("aloudBar")) {
  if (bar.hidden) return;
  const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gutter")) || 16;
  const safe = parseFloat(getComputedStyle(bar).getPropertyValue("--safe-bottom")) || 0;
  const w = bar.offsetWidth, h = bar.offsetHeight;
  // Docked at the foot of the pinned sidebar (1.5.0), when the sidebar
  // is what's beside it.
  const docked = pinned.matches && !document.querySelector("#readerView:not([hidden]), #settingsView:not([hidden])");
  bar.classList.toggle("docked", docked);
  document.body.classList.toggle("aloud-docked", docked);
  if (docked) {
    const foot = innerHeight - gutter;
    bar.style.left = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s-4")) + "px";
    bar.style.top = foot - h - 8 + "px";
    return;
  }
  const put = load(ALOUD_BAR_KEY, null);
  let left, top;
  if (put && typeof put.y === "number") {
    left = put.side === "left" ? gutter : innerWidth - gutter - w;
    top = Math.round(put.y * innerHeight);
  } else {
    const screen = document.querySelector(".screen:not([hidden]):not([data-leaving])");
    const lift = screen ? 0 : $("libraryView").querySelector(".save-bar").offsetHeight;
    left = innerWidth - gutter - w;
    top = innerHeight - lift - safe - 8 - h;
  }
  top = Math.max(gutter, Math.min(top, innerHeight - safe - 8 - h));
  bar.style.left = left + "px";
  bar.style.top = top + "px";
}
{
  const bar = $("aloudBar");
  let drag = null;
  bar.addEventListener("pointerdown", (e) => {
    if (e.button || bar.classList.contains("docked")) return;
    const r = bar.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
  });
  // The moves are heard on the window: a quick drag leaves the card
  // before its first move event, and capturing the pointer on the card
  // would take the tap from its buttons.
  addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { drag.moved = true; bar.classList.add("dragging"); }
    bar.style.left = drag.left + dx + "px";
    bar.style.top = drag.top + dy + "px";
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const was = drag;
    drag = null;
    if (!was.moved) return;
    bar.classList.remove("dragging");
    // A drag isn't a tap: the click that follows it does nothing.
    bar.dataset.dragged = "1";
    setTimeout(() => delete bar.dataset.dragged, 0);
    const r = bar.getBoundingClientRect();
    const side = r.left + r.width / 2 < innerWidth / 2 ? "left" : "right";
    store(ALOUD_BAR_KEY, { side, y: Math.max(0, Math.min(1, r.top / innerHeight)) });
    bar.classList.add("snapping");
    placeAloudBar();
    setTimeout(() => bar.classList.remove("snapping"), 400);
  };
  addEventListener("pointerup", drop);
  addEventListener("pointercancel", drop);
  addEventListener("click", (e) => { if (bar.dataset.dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
}
$("aloudBarPlay").addEventListener("click", () => $("aloudPlay").click());
$("aloudBarStop").addEventListener("click", stopAloud);
$("aloudBarNext").addEventListener("click", readNext);
$("aloudReadNext").addEventListener("click", readNext);
$("aloudBarOpen").addEventListener("click", async () => {
  const p = aloudPage();
  if (!p) return;
  if (state.open === p) return;
  if (state.open) { await toLibrary(); }
  openPage(p.id);
});
addEventListener("resize", () => { if (!$("aloudBar").hidden) placeAloudBar(); });

function heardProgress({ key, index, state: st, thinking }) {
  if (!key) return;
  const moved = key !== aloud.key;
  if (moved && !wentOn(key)) return;
  // Moved while paused: the phone's old reading says nothing that counts,
  // and Play on the lock screen starts the new one.
  if (pendingPlay && key === pendingPlay.key) {
    if (st === "playing") { playPending(); return; }
    if (st === "paused") return;
    pendingPlay = null;
  }
  pipTick(key, index, st === "playing" && !thinking);
  setAloud(st, index);
  keepAloudPlace(index);
  if (moved) queueNext();
  aloudThinking(!!thinking && st === "playing");
}
speech.onProgress(heardProgress);
// The reading place follows the voice (2026-11) where the page can't:
// with the clip closed (the bar on Home) or the phone locked. An open
// page on screen scrolls with it and keeps its own place.
function keepAloudPlace(index) {
  const p = aloudPage(), b = aloud.map[index];
  const at = b != null ? aloud.places[b] : null;
  if (!p || !at || p.preview || (state.open === p && !document.hidden)) return;
  if (p.at === at.at && (p.spot || "") === at.spot) return;
  p.at = at.at;
  if (at.spot) { p.spot = at.spot; p.spotWords = at.words; } else { delete p.spot; delete p.spotWords; }
  p.readAt = p.placeAt = Date.now();
  p.readOn = deviceName();
  clearTimeout(positionTimer);
  positionTimer = setTimeout(savePositions, 1500);
}

// Narrate on Continue reading (2026-11, Daniel's ask): opens the clip at
// its place and narrates from there, as the reader's own button does.
// Not for what Narrate can't read, nor while it's this clip being read.
const narratable = (p) => !!speech.available && !isAudiobook(p) && !p.comic && !p.note && !C.files.printed(p);
const narratingNow = (p) => aloudOn() && aloud.key === p.id;
// A finished clip (a collection read through, read again) is narrated
// from its start.
// A big book still filling in waits for the whole of it first, as the
// reader's own Narrate does: its place moves while chapters come in.
async function narrateFrom(p) {
  const again = !!p.finished;
  await openPage(p.id);
  const here = () => state.open && state.open.id === p.id;
  if (!here() || narratingNow(p)) return;
  if (C.reader.filling) {
    toast(t("Opening the rest of the book…"));
    await C.reader.whole();
    if (!here() || narratingNow(p)) return;
  }
  voicedSound(state.open) ? voicedPlay() : startAloud(again ? 0 : undefined);
}
// The speaker beside a collection's Continue (2026-11, Daniel's pick):
// one blue button in two, like Save and its list. Its clip is in
// data-clip: data-ids is for what can be picked (paintPicks, longPress).
function narrateHalf(p) {
  const b = el("button", { class: "card-narrate folder-narrate", type: "button", "data-clip": p.id, "aria-label": t("Narrate"), title: t("Narrate"), hidden: narratingNow(p) ? "" : null,
    onclick: () => narrateFrom(p) });
  b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  return b;
}

// The ring round Pause while the engine makes the piece (Daniel's ask);
// a quick one never shows it.
// The paragraph being made has a streak over its words too, in the
// reader and the small window.
let thinkTimer = 0, thinkingShown = false;
function aloudThinking(on) {
  clearTimeout(thinkTimer);
  const b = $("aloudPlay");
  if (!on) {
    b.classList.remove("thinking");
    b.removeAttribute("aria-busy");
    if (thinkingShown) { thinkingShown = false; C.reader.loading(false); C.reader.streak($("pipText"), false); }
    return;
  }
  thinkTimer = setTimeout(() => {
    b.classList.add("thinking");
    b.setAttribute("aria-busy", "true");
    thinkingShown = true;
    C.reader.loading(state.open && state.open.id === aloud.key);
    pipStreak();
  }, 250);
}
function pipStreak() {
  const el = $("pipText");
  C.reader.streak(el, thinkingShown && !$("pipView").hidden && !!el.textContent && !(typeof listenPipView === "function" && listenPipView()));
}
// Back from the lock screen: the reading may have moved on or ended
// while the page slept.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !aloudOn()) return;
  const now = await speech.state();
  aloudThinking(false);
  if (now.key && (now.key === aloud.key || wentOn(now.key))) {
    setAloud(now.state, now.index);
    queueNext();
  } else setAloud("stopped", -1);
  // Gone on to the next clip while the app was away: the reader turns to it.
  const p = openOnReturn && openOnReturn === aloud.key ? aloudPage() : null;
  openOnReturn = "";
  if (p && state.open && state.open.id !== p.id && !document.hidden) goTo(p, true);
});

$("readerAloud").hidden = !speech.available;
// A clip with its own made sound plays that instead (app-listen.js).
$("readerAloud").addEventListener("click", () => (aloudOn() && aloudHere() ? stopAloud() : voicedSound(state.open) ? voicedPlay() : startAloud()));
$("readerScroll").addEventListener("click", () => (glide.on ? stopGlide() : startGlide()));
$("aloudPlay").addEventListener("click", () => {
  if (aloud.state === "playing") { setAloud("paused", aloud.index); speech.pause(); }
  else if (pendingPlay) playPending();
  else { setAloud("playing", aloud.index); speech.resume(); }
});
$("aloudPrev").addEventListener("click", () => moveAloud(-1));
$("aloudNext").addEventListener("click", () => moveAloud(1));

// Voices told apart (0.34.2): grouped by country, the best first, coded
// names ("en-us-x-iol-local") shown as Voice 1, 2… with what sets each
// apart. Google lists most voices twice, on the phone and online; the
// online twin is left out unless it's the only one or already picked.
function voiceOptions(list, saved) {
  const coded = (v) => /-x-|#|^[a-z]{2,3}[-_]/i.test(v.name);
  const twin = (v) => { const m = /^(.+-x-[a-z0-9]+)-(local|network)$/i.exec(v.name); return m ? m[1].toLowerCase() : ""; };
  const local = new Set(list.filter((v) => !v.online && twin(v)).map(twin));
  const kept = list.filter((v) => !(v.online && local.has(twin(v)) && v.id !== saved));
  const region = (v) => { try { return new Intl.Locale(v.lang.replace("_", "-")).region || ""; } catch (e) { return ""; } };
  const named = (code) => {
    for (const l of [navigator.language, "en"]) { try { return new Intl.DisplayNames([l], { type: "region" }).of(code); } catch (e) { /* next */ } }
    return code;
  };
  const groups = new Map();
  for (const v of kept) { const k = region(v); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(v); }
  const order = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length || a.localeCompare(b));
  const out = [];
  for (const k of order) {
    const vs = groups.get(k).sort((a, b) => (a.online - b.online) || ((b.quality || 0) - (a.quality || 0)) || coded(a) - coded(b));
    if (order.length > 1) out.push({ head: k ? named(k) : t("Other") });
    let n = 0;
    for (const v of vs) {
      // Kokoro's (kokoro-af_heart): Heart, and f or m for female or
      // male; Piper's the same (piper-m_thorsten).
      const k = /^(?:kokoro-[a-z]|piper-)([fm])_(.+)$/.exec(v.name);
      const name = k ? (/^\d+$/.test(k[2]) ? t("Voice {n}", { n: Number(k[2]) }) : k[2].charAt(0).toUpperCase() + k[2].slice(1).replace(/_/g, " ")) : /-language$/i.test(v.name) ? t("Standard") : coded(v) ? t("Voice {n}", { n: ++n }) : v.name;
      // Kokoro 1.0 and Piper both have a French Siwis: Piper's says so.
      const tags = [/^piper-/.test(v.name) ? "Piper" : "", k ? (k[1] === "f" ? t("female") : t("male")) : v.gender, (v.quality || 0) >= 400 ? t("natural") : "", v.online ? t("online") : ""].filter(Boolean);
      out.push({ value: v.id, label: [name, ...tags].join(" · ") });
    }
  }
  return out;
}

// In the Aa sheet: the voice for this page's language and the speed.
function aloudControls() {
  const p = state.open;
  const lang = primary(langOf(p));
  const name = (() => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "language" }).of(lang); } catch (e) { return lang; } })();
  const voiceRow = el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Voice")), el("span", { class: "meta" }, t("Looking…")));
  const note = el("p", { class: "footnote aloud-note" }, speech.background ? t("Keeps reading with the screen off. Pause it from the lock screen.") : p ? t("Reads while this clip is open.") : "");
  note.hidden = !note.textContent;
  const restart = () => { if (aloud.state !== "stopped" && state.open && aloud.key === state.open.id) startAloud(blockAt(aloud.index)); };
  // Another speech engine (1.33.0, Android), when the phone has more than
  // one. Kept out until the phone says it has engines: a row's own display
  // would show it through `hidden`.
  const engineSlot = el("span", { hidden: true }), moreSlot = el("span", { hidden: true });
  const engineRow = el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Speech engine")));
  // More speech engines: Kokoro and Piper, and each phone engine's own page
  // for adding voices (Get more voices moved there, Daniel's ask).
  const more = el("button", { class: "btn-quiet aloud-more", type: "button",
    onclick: () => { if (state.settings) openSection("kokoro", false, true); else { closeSheet(); openSettings(false, "kokoro"); } } }, t("More speech engines"));
  const kokoro = speech.kokoro().catch(() => null);
  const enginesP = speech.engines();
  const allOn = !!load(ALL_ENGINES_KEY, false);
  // Filled again in place, once the new rows are in: the reader sheet's
  // tab keeps this box (and its heading), so a new one in its place showed
  // nothing, and rows arriving one by one jumped.
  const refresh = async () => {
    const box = engineRow.closest(".aloud-controls");
    if (!box) return;
    const fresh = aloudControls();
    await fresh.ready;
    box.replaceChildren(...box.querySelectorAll(":scope > h2.overline"), ...fresh.childNodes);
  };
  const enginesIn = Promise.all([enginesP, kokoro]).then(([{ engines, default: def }, k]) => {
    if (engines.length || k || speech.hasPersonalVoice) moreSlot.replaceWith(more);
    if (engines.length < 2) return;
    const dflt = engines.find((e) => e.name === def);
    // Each downloaded Kokoro version is its own option (Daniel's ask),
    // engine#version; the phone has one Kokoro engine, speaking the one in
    // use. This language's Piper voice is one more, engine#piper: the
    // same engine, with that voice picked.
    const packs = k ? k.packs.filter((x) => x.ready) : [];
    const piperHere = k ? (k.piper || []).filter((x) => x.ready && primary(x.lang) === lang) : [];
    const piper = piperHere.find((x) => x.voice === voiceFor(p)) || piperHere[0];
    const ours = (e) => [...packs.map((x) => ({ value: e.name + "#" + x.id, label: x.title })), ...(piper ? [{ value: e.name + "#piper", label: t("Piper") }] : [])];
    const listed = (e) => (k && e.name === k.engine && ours(e).length ? ours(e) : [{ value: e.name, label: e.label }]);
    // The phone's default engine is the first option, not listed again.
    const options = [{ value: "*all", label: t("All") }, { value: "", label: t("Phone's default{x}", { x: dflt ? " (" + dflt.label + ")" : "" }) }, ...engines.filter((e) => e.name !== def).flatMap(listed)];
    const engine = engineOf(lang) === def ? "" : engineOf(lang);
    const picked = !k || engine !== k.engine ? engine
      : piper && voiceFor(p) === piper.voice ? engine + "#piper"
      : k.use ? engine + "#" + k.use : engine;
    engineRow.append(dropdown({ label: t("Speech engine"), cls: "field-pick font-pick", options,
      value: allOn ? "*all" : options.some((o) => o.value === picked) ? picked : "",
      onpick: async (v) => {
        store(ALL_ENGINES_KEY, v === "*all");
        if (v === "*all") { await refresh(); return; }
        const [name, pack] = v.split("#");
        if (pack && pack !== "piper") { try { await speech.kokoro("use", pack); } catch (e) { toast(e && e.message || t("Couldn't switch. Try again.")); } }
        store(ENGINE_KEY, { ...enginePicks(), [lang]: name });
        if (pack) {
          const voices = load(VOICE_KEY, {});
          if (pack === "piper") voices[name + "|" + lang] = piper.voice;
          else if (/^piper-/.test(voices[name + "|" + lang] || "")) delete voices[name + "|" + lang];
          store(VOICE_KEY, voices);
        }
        await refresh();
        restart();
      } }));
    engineSlot.replaceWith(engineRow);
  });
  // Waypage's engine is one phone engine holding Kokoro's and Piper's
  // voices, but the engine list shows them apart: the voice list keeps to
  // the side picked there, else picking Kokoro still listed Piper's.
  const ownSide = (k) => /^piper-/.test(voiceFor(p)) || !(k.packs || []).some((x) => x.ready) ? "piper" : "kokoro";
  const voicesIn = Promise.all([enginesP, kokoro]).then(([{ engines, default: def }, k]) => allOn && engines.length >= 2 ? allVoices(engines, def)
    : speech.voices(engineOf(lang)).then((all) => oneEngine(all, k && engineOf(lang) === k.engine ? ownSide(k) : "")));
  // Under All: each engine's voices under its name, one engine at a time
  // (the phone lists one engine's at a time). Kokoro's are the version in use.
  async function allVoices(engines, def) {
    const groups = [];
    for (const e of [...engines.filter((x) => x.name === def), ...engines.filter((x) => x.name !== def)]) {
      const mine = (await speech.voices(e.name === def ? "" : e.name)).filter((v) => primary(v.lang) === lang);
      if (mine.length) groups.push({ engine: e.name === def ? "" : e.name, label: e.label, mine });
    }
    if (!groups.length) return oneEngine([]);
    const curEngine = engineOf(lang) === def ? "" : engineOf(lang);
    const curVoice = voiceFor(p);
    const picks = new Map([["", { engine: "", voice: "" }]]);
    const options = [{ value: "", label: t("Phone's default") }];
    const add = (engine, voice, label) => { const k = "v" + picks.size; picks.set(k, { engine, voice }); options.push({ value: k, label }); return k; };
    let value = "";
    for (const g of groups) {
      const opts = voiceOptions(g.mine, g.engine === curEngine ? curVoice : "");
      if (!opts[0] || !opts[0].head) options.push({ head: g.label });
      if (g.engine && g.engine === curEngine && !curVoice) value = add(g.engine, "", t("Default"));
      for (const o of opts) {
        if (o.head) { options.push({ head: g.label + " · " + o.head }); continue; }
        const k = add(g.engine, o.value, o.label);
        if (g.engine === curEngine && o.value === curVoice) value = k;
      }
    }
    voiceRow.lastChild.replaceWith(dropdown({ label: t("Voice"), cls: "field-pick font-pick voice-pick", options, value,
      onpick: (v) => {
        const m = picks.get(v);
        store(ENGINE_KEY, { ...enginePicks(), [lang]: m.engine });
        const all = load(VOICE_KEY, {});
        const key = (m.engine ? m.engine + "|" : "") + lang;
        if (m.voice) all[key] = m.voice; else delete all[key];
        store(VOICE_KEY, all);
        restart();
      } }));
  }
  function oneEngine(all, side) {
    const mine = all.filter((v) => primary(v.lang) === lang && (!side || /^piper-/.test(v.name) === (side === "piper")));
    if (!mine.length) {
      voiceRow.lastChild.replaceWith(el("span", { class: "meta" }, t("Phone's default")));
      note.textContent = t("No {name} voice {x}. {x2}, then come back.", { name: name, x: engineOf(lang) ? t("in this engine") : t("on this phone"), x2: speech.background ? t("More speech engines adds one") : t("Add one in the text-to-speech settings") });
      note.hidden = false;
      return;
    }
    const saved = voiceFor(p);
    // Piper has no default of its own: clearing the voice went to Kokoro.
    const options = [...(side === "piper" ? [] : [{ value: "", label: t("Phone's default") }]), ...voiceOptions(mine, saved)];
    voiceRow.lastChild.replaceWith(dropdown({ label: t("Voice"), cls: "field-pick font-pick voice-pick", options,
      value: options.some((o) => o.value === saved) ? saved : side === "piper" ? (options.find((o) => o.value) || {}).value || "" : "",
      onpick: (v) => {
        const all = load(VOICE_KEY, {});
        if (v) all[voiceKey(lang)] = v; else delete all[voiceKey(lang)];
        store(VOICE_KEY, all);
        restart();
      } }));
  }
  const rate = clamp(Number(load(RATE_KEY, 1)) || 1, RATE_MIN, RATE_MAX);
  const shown = el("span", { class: "rc-value" }, rateText(rate));
  const speed = el("input", { class: "range", type: "range", min: RATE_MIN, max: RATE_MAX, step: 0.1, value: rate, "aria-label": t("Speed"),
    "aria-valuetext": rateText(rate),
    oninput: (e) => { const v = Number(e.target.value); shown.textContent = rateText(v); e.target.setAttribute("aria-valuetext", rateText(v)); },
    // Applied when the thumb is let go: a phone's voice restarts its sentence on each change.
    onchange: (e) => { const v = Number(e.target.value); store(RATE_KEY, v); if (aloud.state !== "stopped") speech.rate(v); if (aloudHere()) readerFoot(C.reader.position()); } });
  speed.value = rate;
  // Pauses (Daniel 2026-11-29): how long Kokoro and Piper stop after a
  // sentence and a paragraph. Only for Waypage's own engine: a phone's
  // engine sets its own pauses. Kept by the native side, since the car and
  // Save the narration make the sound without the app.
  const pausesSlot = el("span", { hidden: true });
  const pausesIn = Promise.all([enginesP, kokoro]).then(([{ default: def }, k]) => {
    if (!k || (engineOf(lang) || def) !== k.engine) return;
    const v0 = clamp(Number(k.pauses) || 1, 0.5, 2);
    const shownP = el("span", { class: "rc-value" }, rateText(v0));
    const input = el("input", { class: "range", type: "range", min: 0.5, max: 2, step: 0.1, value: v0, "aria-label": t("Pauses"), "aria-valuetext": rateText(v0),
      oninput: (e) => { const v = Number(e.target.value); shownP.textContent = rateText(v); e.target.setAttribute("aria-valuetext", rateText(v)); },
      onchange: async (e) => { await speech.pauses(Number(e.target.value)); restart(); } });
    input.value = v0;
    pausesSlot.replaceWith(el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Pauses"), shownP), el("div", { class: "stepper" }, input)));
  });
  const check = aloudSwitch;
  const mixRow = speech.background ? check(MIX_KEY, t("Allow mixing"), t("Music or a podcast in another app keeps playing under the voice. Off: they pause while it narrates.")) : null;
  const volRow = speech.background ? volumeRow(Number(load(MIX_VOLUME_KEY, 1)), (v) => { store(MIX_VOLUME_KEY, v); if (aloud.state !== "stopped") speech.volume(aloudVolume()); }, "rc-row") : null;
  if (mixRow) {
    volRow.hidden = !load(MIX_KEY, false);
    mixRow.querySelector("input").addEventListener("change", (e) => { volRow.hidden = !e.target.checked; });
  }
  const box = el("div", { class: "aloud-controls" },
    engineSlot,
    voiceRow,
    moreSlot,
    el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Speed"), shown),
      el("div", { class: "stepper" }, speed)),
    pausesSlot,
    markRow(),
    check(FOOTNOTES_KEY, t("Read footnotes"), t("The notes at the end, as part of the clip.")),
    check(EDGES_KEY, t("Skip headers and footers"), t("Just the body: no title, captions or page heads.")),
    check(GO_ON_KEY, t("Go on to the next clip"), t("At the end, the next chapter or the page it links to starts by itself."), false),
    check(AWAKE_KEY, t("Keep the screen on"), t("While narrating, so you can follow along."), false),
    check(KEEP_KEY, t("Keep reading when you leave the clip"), t("Off: it stops when you go back or open another clip."), false, true),
    mixRow,
    volRow,
    speech.background ? check(PIP_KEY, t("Small window outside the app"), t("Going home, the reading stays in a window you can move. Off: only in the app."), false, true) : null,
    note);
  box.ready = Promise.all([enginesIn, voicesIn, kokoro, pausesIn]).catch(() => {});
  return box;
}
const rateText = (v) => (Math.round(v * 10) / 10) + "×";
// Volume under Allow mixing (2026-11, Narrate and audiobooks): 0 to 2,
// normal in the middle; past it the app lifts the sound (Android).
function volumeRow(value, set, cls) {
  const v0 = clamp(Number(value) || 0, 0, 2);
  const shown = el("span", { class: "rc-value" }, rateText(v0));
  const input = el("input", { class: "range volume-range", type: "range", min: 0, max: 2, step: 0.1, value: v0, "aria-label": t("Volume"), "aria-valuetext": rateText(v0),
    oninput: (e) => { const v = Number(e.target.value); shown.textContent = rateText(v); e.target.setAttribute("aria-valuetext", rateText(v)); },
    onchange: (e) => set(Number(e.target.value)) });
  input.value = v0;
  return cls === "rc-row"
    ? el("div", { class: "rc-row volume-row" }, el("span", { class: "rc-label" }, t("Volume"), shown), el("div", { class: "stepper" }, input))
    : el("div", { class: "row volume-row" }, el("span", { class: "choice-text" }, el("span", { class: "choice-label" }, t("Volume")), el("span", { class: "choice-note" }, shown)), el("div", { class: "stepper" }, input));
}
// Mark (2026-12): what Narrate lights as it reads, the paragraph or the
// sentence. Every copy of the row (the Aa sheet, Settings) shows the pick.
let markRows = 0;
function markRow() {
  return el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Mark")),
    seg("aloudMark-" + ++markRows, t("Mark"), [
      { value: "paragraph", label: t("Paragraph") }, { value: "sentence", label: t("Sentence") },
    ], load(MARK_KEY, "paragraph") === "sentence" ? "sentence" : "paragraph", (v) => {
      store(MARK_KEY, v);
      document.querySelectorAll('input[name^="aloudMark-"]').forEach((i) => { i.checked = i.value === v; });
      if (!aloudOn() || !state.open || aloud.key !== state.open.id) return;
      C.reader.bySentence = v === "sentence";
      C.reader.light(blockAt(aloud.index));
      paintSaid();
    }));
}
function aloudSwitch(key, text, note, restart = true, on = false) {
  const input = el("input", { class: "switch", type: "checkbox", role: "switch", checked: !!load(key, on),
    onchange: () => {
      store(key, input.checked);
      if (key === GO_ON_KEY) queueNext();
      if (key === AWAKE_KEY) keepAwake();
      if (key === PIP_KEY) floatOut();
      if (restart && aloud.state !== "stopped" && state.open && aloud.key === state.open.id) startAloud(blockAt(aloud.index));
    } });
  return el("label", { class: "rc-row switch-row" },
    el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, text), el("span", { class: "choice-note" }, note)), input);
}
// A comic's Narrate tab (1.49.0): only what auto-scroll uses, Speed (its
// own), Go on to the next clip and Keep the screen on.
function scrollControls() {
  const rate = scrollRate();
  const shown = el("span", { class: "rc-value" }, rateText(rate));
  const speed = el("input", { class: "range", type: "range", min: RATE_MIN, max: RATE_MAX, step: 0.1, value: rate, "aria-label": t("Speed"),
    "aria-valuetext": rateText(rate),
    oninput: (e) => {
      const v = Number(e.target.value);
      shown.textContent = rateText(v);
      e.target.setAttribute("aria-valuetext", rateText(v));
      store(SCROLL_RATE_KEY, v);
      if (glide.on) C.reader.glide(SCROLL_PX * v, glideEnded);
    } });
  speed.value = rate;
  return el("div", { class: "aloud-controls" },
    el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Speed"), shown),
      el("div", { class: "stepper" }, speed)),
    state.open && state.open.note ? aloudSwitch(GO_ON_KEY, t("Go on to the next note"), t("At the end, the next note starts scrolling by itself."), false)
      : aloudSwitch(GO_ON_KEY, t("Go on to the next clip"), t("At the end, the next chapter starts scrolling by itself."), false),
    aloudSwitch(PULL_KEY, t("Hold at the end to go on"), state.open && state.open.note ? t("Scroll down past the end and hold for half a second to open the next note.") : t("Scroll down past the end and hold for half a second to open the next chapter."), false),
    aloudSwitch(AWAKE_KEY, t("Keep the screen on"), t("While it scrolls, so you can follow along."), false));
}


// The same controls in the Aa sheet and in Settings. A change is applied
// at once and every copy on screen follows it in place, so focus stays put.
function seg(name, label, options, current, onpick, cls) {
  return el("div", { class: "seg" + (cls ? " " + cls : ""), role: "radiogroup", "aria-label": label },
    ...options.map((o) => el("label", { class: "seg-item" },
      el("input", { class: "visually-hidden", type: "radio", name, value: o.value, checked: o.value === current,
        onchange: () => onpick(o.value) }),
      el("span", { class: "seg-face", style: o.style || null }, o.swatch ? swatch(o.swatch, o.auto ? "auto" : "") : null, o.label, o.sample || null))));
}

// A choice in a segmented control slides to the one picked, like a
// switch's knob (2026-12), on the same control spring: a pill moves from
// the old face to the new. Where the faces change width (the Aa tabs, the
// open one with its name), the widths move with it, the new name showing
// as its tab opens and the old one going as its tab closes. The "before"
// is read when the finger or key goes down: by the change, the new choice
// is already drawn.
const segFrom = new WeakMap();
const segMoves = new WeakMap();
const segOf = (n) => n && n.closest && n.closest(".seg:not(.layout-tiles)");
function segPlace(seg, r) {
  const b = seg.getBoundingClientRect();
  return { left: r.left - b.left - seg.clientLeft + seg.scrollLeft, top: r.top - b.top - seg.clientTop, width: r.width, height: r.height };
}
function segBefore(e) {
  const seg = segOf(e.target);
  if (!seg || M.reduced()) return;
  const face = seg.querySelector("input:checked + .seg-face");
  if (!face) return;
  const was = segMoves.get(seg);
  segFrom.set(seg, { at: segPlace(seg, (was ? was.pill : face).getBoundingClientRect()), item: face.parentElement,
    widths: new Map([...seg.children].filter((x) => x.classList.contains("seg-item")).map((x) => [x, x.getBoundingClientRect().width])) });
}
function segSettle(seg) {
  const was = segMoves.get(seg);
  if (!was) return;
  segMoves.delete(seg);
  was.anims.forEach((a) => a.cancel());
  was.pill.remove();
  if (was.leaving) was.leaving.classList.remove("seg-leaving");
  // The face takes the pill's place at once: its own 120 ms fade of
  // ground and ring flashed like a second press as the slide ended.
  seg.classList.add("seg-landed");
  seg.classList.remove("seg-moving");
  void seg.offsetWidth;
  seg.classList.remove("seg-landed");
}
document.addEventListener("pointerdown", segBefore, true);
document.addEventListener("keydown", (e) => { if (/^(Arrow|Home$|End$| $)/.test(e.key)) segBefore(e); }, true);
document.addEventListener("change", (e) => {
  const seg = segOf(e.target);
  const was = seg && segFrom.get(seg);
  if (!was) return;
  segFrom.delete(seg);
  segSettle(seg);
  const face = seg.querySelector("input:checked + .seg-face");
  if (!face || M.reduced()) return;
  const to = segPlace(seg, face.getBoundingClientRect());
  if (Math.abs(to.left - was.at.left) < 1 && Math.abs(to.top - was.at.top) < 1 && Math.abs(to.width - was.at.width) < 1) return;
  const t = { ...M.timing("control"), fill: "both" };
  const pill = el("span", { class: "seg-pill", "aria-hidden": "true" });
  seg.prepend(pill);
  seg.classList.add("seg-moving");
  const px = (o) => ({ left: o.left + "px", top: o.top + "px", width: o.width + "px", height: o.height + "px" });
  Object.assign(pill.style, px(to));
  const anims = [pill.animate([px(was.at), px(to)], t)];
  let leaving = null;
  const grows = [...was.widths].map(([item, w]) => [item, w, item.getBoundingClientRect().width]).filter(([item, a, b]) => item.isConnected && Math.abs(a - b) >= 1);
  if (grows.length) {
    for (const [item, a, b] of grows) anims.push(item.animate([{ flex: "0 0 " + a + "px", minWidth: 0 }, { flex: "0 0 " + b + "px", minWidth: 0 }], t));
    const name = face.querySelector(".tab-name");
    if (name) anims.push(name.animate([{ opacity: 0 }, { opacity: 1 }], t));
    const gone = was.item !== face.parentElement && was.item.isConnected && was.item.querySelector(".tab-name");
    if (gone) {
      leaving = was.item;
      leaving.classList.add("seg-leaving");
      anims.push(gone.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], t));
    }
  }
  const me = { pill, anims, leaving };
  segMoves.set(seg, me);
  Promise.all(anims.map((a) => a.finished)).then(() => { if (segMoves.get(seg) === me) segSettle(seg); }, () => {});
}, true);

const themeOptions = (list, short) => list.map((t) => ({ value: t.value, label: (short && t.short) || t.label, swatch: [t.value] }));

function slider(label, min, max, step, onvalue, pref) {
  return el("input", { class: "range", type: "range", min, max, step, "aria-label": label, "data-pref": pref,
    oninput: (e) => onvalue(Number(e.target.value)) });
}

const TEXT_PREFS = ["font", "hebrew", "size", "weight", "align", "hyphens", "spacing", "letters", "words", "paras"];
const prefsOf = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

// Settings per clip (1.51.0): one row at the top of the Aa sheet's
// Layout and Text, where the open clip's settings come from.
function scopeRow() {
  const p = state.open;
  const d = dropdown({ label: t("Applies to"), cls: "field-pick font-pick scope-pick", value: readingScope(p), onpick: setScope, options: [
    { value: "all", label: t("Everywhere") },
    { value: "clip", label: isBook(p) ? t("This book") : t("This clip") },
    ...(p.folder ? [{ value: "set", label: t("This collection") }] : [])] });
  return el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Applies to")), d);
}


// Enhanced filter (2026-12): words hidden or starred while reading, the
// saved clip untouched (filter.js). The Aa sheet's Filter tab sets the
// everywhere list or the open clip's own, which adds to it; Settings ›
// Reading › Filter sets the everywhere list.
let filterScope = "";
// Which list the Filter tab edits: everywhere, the collection the clip is
// in (2026-12; a series is one) or the clip's own. Opened on the closest
// one that has words.
const inFolder = (p) => !!p && !!p.folder;
const folderWord = (p) => (inFolder(p) && isSeriesFolder(p.folder) ? "series" : "collection");
function filterWhere() {
  const p = state.open;
  if (!p) return "all";
  const w = filterScope || (p.filter ? "clip" : inFolder(p) && p.folderFilter ? "folder" : "all");
  return w === "folder" && !inFolder(p) ? "all" : w;
}
// The page painted again with what applies to the open clip.
function applyFilter(p = state.open) {
  if (!p || !C.reader.setFilter) return;
  const c = C.filter.compile(C.filter.rulesFor(p));
  // A cut's ⋯ sign says what it hides to a screen reader (2026-12).
  if (c) c.label = (find, open) => (open ? t("Hide again what's after “{find}”", { find }) : t("Show what's hidden after “{find}”", { find }));
  C.reader.setFilter(c);
}
// The list being edited, and what keeps and applies a change to it.
function filterList(all) {
  const where = all ? "all" : filterWhere();
  if (where === "all") return { own: false, where, f: C.filter.global(), keep: () => { C.filter.setGlobal(C.filter.global()); applyFilter(); } };
  const p = state.open;
  if (where === "folder") {
    const f = C.filter.collectionOf(p) || { global: true, mode: "", words: [], cuts: [] };
    return { own: true, where, f, keep: () => { C.filter.setCollection(folderPages(p.folder), f); C.store.writeIndex(state.pages); applyFilter(); } };
  }
  const f = C.filter.own(p) || { global: true, mode: "", words: [], cuts: [] };
  return { own: true, where, f, keep: () => { C.filter.setOwn(p, f); C.store.writeIndex(state.pages); applyFilter(); } };
}
function filterControls(all) {
  const { own, where, f, keep } = filterList(all);
  const scoped = !all && !!state.open;
  const wrap = el("div", { class: "rc-part filter-part", "data-part": "filter" });
  const again = () => wrap.replaceWith(filterControls(all));
  const change = (fn) => { fn(); keep(); again(); };
  const modeOpts = [{ value: "hide", label: t("Hidden") }, { value: "stars", label: t("Stars (*)") }];
  // A word, whether it catches disguised spellings too (2026-12), and Remove.
  const isLoose = (w) => (f.loose || []).includes(w);
  const setLoose = (w, on) => { f.loose = (f.loose || []).filter((x) => x !== w); if (on) f.loose.push(w); if (!f.loose.length) delete f.loose; };
  const word = (i) => {
    const w = f.words[i], can = C.filter.canLoose(w);
    return el("div", { class: "rc-row filter-word" },
      el("span", { class: "choice-text" }, el("span", { class: "rc-label", dir: "auto" }, w),
        !can ? el("span", { class: "choice-note" }, t("Too short to catch disguised")) : isLoose(w) ? el("span", { class: "choice-note" }, t("Disguised spellings too")) : null),
      el("input", { class: "switch", type: "checkbox", role: "switch", checked: can && isLoose(w), ...(can ? {} : { disabled: "" }), "aria-label": t("Catch disguised spellings of {word}", { word: w }),
        onchange: (e) => change(() => setLoose(w, e.target.checked)) }),
      el("button", { class: "btn-quiet", type: "button", "aria-label": t("Remove {word}", { word: w }), onclick: () => change(() => { f.words.splice(i, 1); setLoose(w, false); }) }, t("Remove")));
  };
  const adder = (label, hint, push) => {
    const input = el("input", { class: "feed-input", type: "text", autocomplete: "off", spellcheck: "false", dir: "auto", placeholder: hint, "aria-label": label,
      onkeydown: (e) => { if (e.key === "Enter") go(); } });
    const go = () => { const v = input.value.trim(); if (v) change(() => push(v)); };
    return el("div", { class: "rc-row stack" }, el("label", { class: "rc-label" }, label),
      el("div", { class: "filter-add" }, input, el("button", { class: "btn-quiet", type: "button", onclick: go }, t("Add"))));
  };
  const cut = (i) => el("div", { class: "rc-row stack filter-cut" },
    el("div", { class: "filter-cut-top" }, el("span", { class: "rc-label", dir: "auto" }, f.cuts[i].find),
      el("button", { class: "btn-quiet", type: "button", "aria-label": t("Remove {word}", { word: f.cuts[i].find }), onclick: () => change(() => f.cuts.splice(i, 1)) }, t("Remove"))),
    seg("filter-cut-" + i, t("Cut after {word}", { word: f.cuts[i].find }), [{ value: "para", label: t("Rest of the paragraph") }, { value: "page", label: t("Rest of the page") }], f.cuts[i].to, (v) => { f.cuts[i].to = v; keep(); }),
    C.filter.canLoose(f.cuts[i].find) ? el("label", { class: "filter-loose" }, el("span", { class: "rc-label" }, t("Catch disguised spellings")),
      el("input", { class: "switch", type: "checkbox", role: "switch", checked: !!f.cuts[i].loose, onchange: (e) => { if (e.target.checked) f.cuts[i].loose = true; else delete f.cuts[i].loose; keep(); } })) : null);
  const n = !all && state.open && C.reader.frameDoc ? C.filter.count(C.reader.frameDoc) : 0;
  wrap.append(...[
    el("h2", { class: "overline" }, t("Filter")),
    scoped ? el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Applies to")),
      dropdown({ label: t("Applies to"), cls: "field-pick font-pick scope-pick", value: where, onpick: (v) => { filterScope = v; again(); },
        options: [{ value: "all", label: t("Everywhere") }, ...(inFolder(state.open) ? [{ value: "folder", label: folderWord(state.open) === "series" ? t("This series") : t("This collection") }] : []),
          { value: "clip", label: state.open && isBook(state.open) ? t("This book") : t("This clip") }] })) : null,
    where === "folder" ? el("p", { class: "footnote", dir: "auto" }, t("Applies to every clip in {name}, and to clips added to it later.", { name: state.open.folder })) : null,
    el("label", { class: "rc-row" }, el("span", { class: "rc-label" }, own ? t("Also use the everywhere list") : t("Filter words")),
      el("input", { class: "switch", type: "checkbox", role: "switch", checked: own ? f.global !== false : f.on !== false, onchange: (e) => { if (own) f.global = e.target.checked; else f.on = e.target.checked; keep(); } })),
    el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Filtered words")),
      dropdown({ label: t("Filtered words"), cls: "field-pick font-pick", value: f.mode || (own ? "" : "hide"), onpick: (v) => { f.mode = v; keep(); },
        options: [...(own ? [{ value: "", label: t("Same as everywhere") }] : []), ...modeOpts] })),
    el("h3", { class: "rc-sub overline" }, t("Words")),
    ...f.words.map((_, i) => word(i)),
    adder(t("Add a word"), t("A word or phrase"), (v) => f.words.push(v)),
    f.words.length ? el("p", { class: "footnote" }, t("Disguised spellings: letters split by dots, dashes or spaces, 0 for o, 1 for l, and the like.")) : null,
    el("h3", { class: "rc-sub overline" }, t("Cut after")),
    ...f.cuts.map((_, i) => cut(i)),
    adder(t("Add an expression"), "A/N", (v) => f.cuts.push({ find: v, to: "para" })),
    el("p", { class: "footnote" }, own ? t("These add to the words you filter everywhere.") : t("The saved clip stays as it is. Turn the filter off to read it all.")),
    n ? el("p", { class: "footnote", role: "status" }, tn(n, "1 place filtered on this page", "{n} places filtered on this page")) : null,
  ].filter(Boolean));
  return wrap;
}

let readingGroups = 0;
function readingControls(withTheme) {
  // Settings' own copy always sets the defaults; the Aa sheet sets
  // wherever the open clip's settings come from.
  const all = !withTheme;
  const r = readingPrefs(all ? null : state.open);
  const id = "rc" + ++readingGroups;
  const set = (change) => setReading(change, all);
  const scoped = !all && ownable(state.open);
  const label = (text, key) => el("span", { class: "rc-label" }, text, key ? el("span", { class: "rc-value", "data-value": key }) : null);
  const row = (text, control, key) => el("div", { class: "rc-row" }, label(text, key), control);
  const stack = (text, control) => el("div", { class: "rc-row stack" }, label(text), control);
  const nudge = (d) => set({ size: clamp(readingPrefs(all ? null : state.open).size + d, SIZE_MIN, SIZE_MAX) });
  const part = (name, title, ...rows) => el("div", { class: "rc-part", "data-part": name },
    el("h2", { class: "overline" }, title), ...rows);
  // Fonts are drop-downs (0.34.0), each name set in its own face.
  const fontPick = (pref, label, options) => {
    const d = dropdown({ label, cls: "field-pick font-pick", options, value: r[pref], onpick: (v) => set({ [pref]: v }) });
    d.dataset.pref = pref;
    return d;
  };
  // A comic in the reader's sheet (1.53.0) has its own Show as, which
  // way its pages turn and what a spread does; margins and time left don't
  // touch its pages.
  const comic = withTheme && !!state.open && !!state.open.comic;
  const note = (text) => el("span", { class: "choice-note rc-note" }, text);
  const layout = part("layout", t("Layout"),
    scoped ? scopeRow() : null,
    comic ? row(t("Show as"), seg(id + "-comicLayout", t("Show as"), [
      { value: "scroll", label: t("Scroll") }, { value: "pages", label: t("Pages") },
    ], r.comicLayout, (v) => set({ comicLayout: v })))
      : row(t("Show as"), seg(id + "-layout", t("Show as"), [
        { value: "scroll", label: t("Scroll") }, { value: "pages", label: t("Pages") },
      ], r.layout, (v) => set({ layout: v }))),
    comic ? el("div", { class: "comic-rows" },
      row(t("Turn pages"), seg(id + "-turn", t("Turn pages"), [
        { value: "ltr", label: t("Left to right") }, { value: "rtl", label: t("Right to left") },
      ], turnOf(state.open), setTurn)),
      state.open.manga ? note(t("This comic says it’s manga, read right to left")) : null,
      row(t("Wide pages"), seg(id + "-wide", t("Wide pages"), [
        { value: "split", label: t("Split") }, { value: "whole", label: t("Whole") },
      ], r.wide, (v) => set({ wide: v }))),
      note(t("A two-page spread on one screen: in halves, or whole"))) : null,
    volumeSwitch(),
    swipeSwitch(),
    withTheme ? scrollButtonSwitch() : null,
    comic ? null : row(t("Margins"), seg(id + "-margins", t("Margins"), [
      { value: "narrow", label: t("Narrow") }, { value: "normal", label: t("Normal") }, { value: "wide", label: t("Wide") },
    ], r.margins, (v) => set({ margins: v }))),
    ...(brightSwitch(id) || []),
    dimRow(),
    // Under Layout since 1.47.0: it adds a line to the page, not to the type.
    comic ? null : row(t("Time left in"), seg(id + "-leftIn", t("Time left in"), [
      { value: "part", label: t("Section") }, { value: "clip", label: t("Whole") },
    ], leftIn(state.open), setLeftIn)),
    spentSwitch(),
    // Big screens (1.5.0): two pages side by side, and the contents
    // beside the text.
    wide.matches ? stack(t("Pages on a wide window"), seg(id + "-spread", t("Pages on a wide window"), [
      { value: "one", label: t("One") }, { value: "two", label: t("Two") }, { value: "auto", label: t("Auto") },
    ], r.spread, (v) => set({ spread: v }))) : null,
    wide.matches ? el("label", { class: "rc-row switch-row" },
      el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Contents beside the text")),
        el("span", { class: "choice-note" }, t("On windows 1024 px and wider"))),
      el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "rail", checked: r.rail,
        onchange: (e) => set({ rail: e.target.checked }) })) : null,
    withTheme ? stack(t("Theme"), seg(id + "-theme", t("Theme"),
      [{ value: "system", label: t("Auto"), swatch: autoSwatch(), auto: true }, ...themeOptions(THEMES)],
      readerThemeOn() ? state.readerTheme : state.theme, (v) => { (readerThemeOn() ? setReaderTheme : setTheme)(v); syncThemeInputs(); }, "themes scroll")) : null,
    // Only in the reader's own sheet, where a PDF is open.
    withTheme ? pdfDarkSwitch() : null);
  const text = part("text", t("Text"),
    scoped ? scopeRow() : null,
    row(t("Font"), fontPick("font", t("Font"),
      FONTS.map((f) => ({ value: f.value, label: f.label, style: "font-family: " + f.family + ", var(--sans)" })))),
    row(t("Hebrew"), fontPick("hebrew", t("Hebrew font"),
      HEBREW.map((f) => ({ value: f.value, label: f.label,
        sample: f.family ? el("span", { class: "seg-sample", lang: "he", dir: "rtl", style: "font-family: " + f.family, "aria-hidden": "true" }, "עברית") : null })))),
    row(t("Alignment"), fontPick("align", t("Alignment"), ALIGNS)),
    row(t("Text size"), el("div", { class: "stepper" },
      el("button", { class: "step-btn small", type: "button", "data-step": "-1", "aria-label": t("Smaller text"), onclick: () => nudge(-1) }, "A"),
      slider(t("Text size"), SIZE_MIN, SIZE_MAX, 1, (v) => set({ size: v }), "size"),
      el("button", { class: "step-btn large", type: "button", "data-step": "1", "aria-label": t("Larger text"), onclick: () => nudge(1) }, "A")), "size"),
    // Text weight (1.45.0), for thin fonts on a dark theme or a dim
    // screen. Fonts made only as regular and bold go in one step.
    row(t("Weight"), el("div", { class: "stepper" },
      slider(t("Text weight"), SPACES.weight.min, SPACES.weight.max, SPACES.weight.step, (v) => set({ weight: v }), "weight")), "weight"),
    el("label", { class: "rc-row switch-row" },
      el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Hyphenate")),
        el("span", { class: "choice-note" }, t("Breaks long words at the line's end, in the clip's language"))),
      el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "hyphens", checked: r.hyphens,
        onchange: (e) => set({ hyphens: e.target.checked }) })),
    pinchSwitch(),
    // Spacing (1.19.0), headed on its own so the labels stay one word.
    el("h2", { class: "overline rc-sub" }, t("Spacing")),
    row(t("Lines"), el("div", { class: "stepper" },
      slider(t("Line spacing"), SPACING_MIN, SPACING_MAX, 0.05, (v) => set({ spacing: v }), "spacing")), "spacing"),
    ...[["letters", t("Letters"), t("Letter spacing")], ["words", t("Words"), t("Word spacing")], ["paras", t("Paragraphs"), t("Paragraph spacing")]].map(([k, name, aria]) =>
      row(name, el("div", { class: "stepper" },
        slider(aria, SPACES[k].min, SPACES[k].max, SPACES[k].step, (v) => set({ [k]: v }), k)), k)),
    el("button", { class: "btn-quiet reset", type: "button", onclick: () => set(prefsOf(READING_DEFAULT, TEXT_PREFS)) }, t("Reset text")));
  const box = el("div", { class: "reading-controls" }, layout, text);
  if (all) box.dataset.all = "";
  syncReadingControls(box);
  requestAnimationFrame(() => box.querySelectorAll(".seg.scroll").forEach(showPicked));
  return box;
}

// A row that scrolls sideways opens with its picked item in view.
function showPicked(row) {
  const item = row.querySelector("input:checked");
  if (item) row.scrollLeft = item.parentElement.offsetLeft - (row.clientWidth - item.parentElement.offsetWidth) / 2;
}

function syncReadingControls(box) {
  const p = "all" in box.dataset ? null : state.open;
  const r = readingPrefs(p);
  const scope = readingScope(p);
  box.querySelectorAll(".scope-pick").forEach((d) => d.set(scope));
  box.querySelectorAll(".volume-row").forEach((n) => { n.style.display = (p ? pagesOn(p, r) : r.layout === "pages") ? "" : "none"; });
  const shown = {
    size: r.size + " px", spacing: r.spacing.toFixed(2),
    letters: r.letters ? (r.letters > 0 ? "+" : "") + r.letters.toFixed(2) + " em" : t("Normal"),
    words: r.words ? "+" + r.words.toFixed(2) + " em" : t("Normal"),
    paras: r.paras === 1 ? t("Normal") : r.paras + "×",
    weight: r.weight === 400 ? t("Normal") : String(r.weight),
  };
  for (const [k, text] of Object.entries(shown)) {
    const range = box.querySelector('.range[data-pref="' + k + '"]');
    range.value = r[k];
    range.setAttribute("aria-valuetext", k === "size" ? tn(r.size, "1 pixel", "{n} pixels") : text);
    box.querySelector('[data-value="' + k + '"]').textContent = text;
  }
  box.querySelector('[data-step="-1"]').disabled = r.size <= SIZE_MIN;
  box.querySelector('[data-step="1"]').disabled = r.size >= SIZE_MAX;
  const rail = box.querySelector('[data-pref="rail"]');
  if (rail) rail.checked = r.rail;
  box.querySelector('[data-pref="hyphens"]').checked = r.hyphens;
  box.querySelectorAll(".comic-rows").forEach((n) => { n.hidden = !(p && pagesOn(p, r)); });
  for (const k of ["layout", "margins", "spread", "comicLayout", "wide"]) {
    box.querySelectorAll('input[name$="-' + k + '"]').forEach((i) => { i.checked = i.value === r[k]; });
  }
  box.querySelectorAll(".font-pick[data-pref]").forEach((d) => d.set(r[d.dataset.pref]));
  // Reset text leaves the layout as it is.
  box.querySelector(".reset").disabled = TEXT_PREFS.every((k) => r[k] === READING_DEFAULT[k]);
}

// The theme lives in two places (Aa and Settings); keep both radios true.
function syncThemeInputs() {
  const inReader = readerThemeOn() ? state.readerTheme : state.theme;
  document.querySelectorAll('input[name$="-theme"]').forEach((i) => { i.checked = i.value === inReader; });
  document.querySelectorAll('input[name="' + THEME_KEY + '"]').forEach((i) => { i.checked = i.value === state.theme; });
}

// The Aa sheet's tabs as icons, the open one with its name beside it
// (2026-12-15, Daniel's pick: six words didn't fit). The others' names
// stay for screen readers. Each icon is its button's in the bar.
function sheetTabs(parts, names, tab, show, audio) {
  const icons = { filter: "hide", layout: "layout", text: "text", aloud: audio ? "listen" : "narrate", scroll: "scroll", draw: "draw" };
  const face = (v) => { const f = document.createDocumentFragment(); f.append(svgIcon(icons[v], 22), el("span", { class: "tab-name" }, names[v])); return f; };
  return seg("sheet-tab", t("Settings"), parts.map((x) => ({ value: x.dataset.part, label: face(x.dataset.part) })), tab, show, "sheet-tabs");
}

// The reader's settings (0.34.0): Layout, Text and Read aloud, one at a
// time behind tabs, the last one opened coming back.
const SHEET_TAB_KEY = "waypage.sheetTab";
function readerSettings() {
  if (state.open && state.open.note) return noteSettings();
  const box = readingControls(true);
  const parts = [...box.querySelectorAll(".rc-part")];
  // A comic has no Narrate; Auto-scroll has a tab of its own while its
  // button is on (1.49.0; the switch is in Layout, 2026-12).
  const comic = pictureBook();
  // An audiobook gets its own listening settings there instead.
  const audio = state.open && state.open.audio && typeof listenSheetPart === "function";
  if (audio || (!comic && speech.available)) {
    const a = audio ? listenSheetPart() : aloudControls();
    a.classList.add("rc-part");
    a.dataset.part = "aloud";
    if (!audio) a.prepend(el("h2", { class: "overline" }, t("Narrate")));
    box.append(a);
    parts.push(a);
  }
  if (scrollButtonOn(state.open)) {
    const a = scrollControls();
    a.classList.add("rc-part");
    a.dataset.part = "scroll";
    a.prepend(el("h2", { class: "overline" }, t("Auto-scroll")));
    box.append(a);
    parts.push(a);
  }
  if (state.open && C.files.drawable(state.open)) { const d = drawPart(); box.append(d); parts.push(d); }
  const fl = filterControls(false);
  box.append(fl);
  parts.push(fl);
  const names = { filter: t("Filter"), layout: t("Layout"), text: t("Text"), aloud: audio ? t("Audiobook") : t("Narrate"), scroll: t("Auto-scroll"), draw: t("Draw") };
  let tab = load(SHEET_TAB_KEY, "text");
  // A comic's Auto-scroll tab was "aloud" before it had a part of its own.
  if (tab === "aloud" && comic) tab = "scroll";
  if (!parts.some((x) => x.dataset.part === tab)) tab = "text";
  const show = (v) => {
    tab = v;
    store(SHEET_TAB_KEY, v);
    for (const x of parts) x.hidden = x.dataset.part !== v;
  };
  const tabs = sheetTabs(parts, names, tab, show, audio);
  show(tab);
  return el("div", { class: "reader-settings" }, tabs, box);
}

// ---- The reader's sheets ----
// "reading" (Aa) and "page" (tags, delete) share one sheet. Each is a
// history entry of its own, so Android's back closes it before the page.

const SHEETS = {
  reading: { button: "readerAa", label: t("Reader settings"), build: readerSettings },
  page: { button: "readerMore", label: t("This clip"), build: () => state.open.preview ? previewSheet(state.open) : pageSheet(state.open, "reader") },
  contents: { button: "readerContents", get label() { return contentsName(); }, build: () => contentsSheet() },
  folder: { button: "readerFolder", label: t("Clips in this collection"), build: folderList },
  marks: { button: "readerMarks", label: t("Highlights"), build: () => marksView(state.open) },
  // From the text itself (1.14.0), with no button of their own.
  note: { label: t("Note"), build: () => noteSheet(noteNow) },
  lookup: { label: t("Look up"), build: () => lookupSheet(lookNow) },
  link: { label: t("Link"), build: () => linkSheet(linkNow) },
  // From This clip's More (1.38.0).
  // Under ⋯, which they're opened from, on a big screen (1.42.0).
  links: { button: "readerMore", label: t("Linked pages"), build: () => linksSheet(state.open) },
  translate: { button: "readerTranslate", label: t("Translation"), build: () => translateSheet(state.open) },
  // A PDF's pen drawings (1.56.0), from This clip's More.
  ink: { button: "readerMore", label: t("Try your pen"), build: () => inkSheet() },
};

function openSheet(kind, fromHistory) {
  if (state.sheet === kind || !state.open || !SHEETS[kind]) return;
  timingNote("sheet " + kind);
  if (state.sheet) closeSheet(true);
  state.sheet = kind;
  closeSkim();
  const s = SHEETS[kind];
  $("readingBody").replaceChildren(s.build());
  $("readingSheet").setAttribute("aria-label", s.label);
  $("readingSheet").dataset.kind = kind;
  if (!fromHistory) history.pushState(readerState(state.open, kind), "");
  if (s.button) $(s.button).setAttribute("aria-expanded", "true");
  $("readerView").classList.remove("bar-away");
  $("sheetCatch").hidden = false;
  const sheet = $("readingSheet");
  sheet.hidden = false;
  // From 700 px the sheet is a panel under its button (1.5.0).
  if (wide.matches && s.button) {
    const at = $(s.button).getBoundingClientRect(), box = $("readerView").getBoundingClientRect();
    const left = at.left + at.width / 2 < box.left + box.width / 2;
    sheet.dataset.pop = left ? "start" : "end";
    sheet.style.top = at.bottom - box.top + 4 + "px";
    sheet.style.left = left ? Math.max(8, at.left - box.left) + "px" : "";
    sheet.style.right = left ? "" : Math.max(8, box.right - at.right) + "px";
    M.dropIn(sheet, at);
  } else if (wide.matches) {
    // A link, note or look-up has no button to hang under: the middle (1.53.0).
    sheet.dataset.pop = "center";
    sheet.style.top = sheet.style.left = sheet.style.right = "";
    M.dialogIn(sheet);
  } else {
    delete sheet.dataset.pop;
    sheet.style.top = sheet.style.left = sheet.style.right = "";
    M.rise(sheet);
  }
  const first = kind === "contents" || kind === "folder" ? $("readingSheet").querySelector("[aria-current]") || $("readingSheet").querySelector("button:not([hidden])")
    : $("readingSheet").querySelector("button:not(:disabled), input:checked");
  if (first && kind !== "page") afterStart(() => { if (state.sheet === kind) first.focus({ preventScroll: true }); });
}

function closeSheet(now) {
  if (!state.sheet) return;
  const button = SHEETS[state.sheet].button ? $(SHEETS[state.sheet].button) : null;
  state.sheet = false;
  if (button) button.setAttribute("aria-expanded", "false");
  $("sheetCatch").hidden = true;
  const sheet = $("readingSheet");
  if (now) { sheet.hidden = true; return; }
  (sheet.dataset.pop === "center" ? M.dialogOut(sheet) : sheet.dataset.pop && button ? M.dropOut(sheet, button.getBoundingClientRect()) : M.sink(sheet, sheetDrop(sheet))).then(() => { if (!state.sheet) sheet.hidden = true; delete sheet.dataset.drop; });
  if (button) afterStart(() => button.focus({ preventScroll: true }));
}

// ---- Notes, links and jumps inside a clip (1.14.0) ----
// A note mark ([3]) opens its note over the page; a link to another page
// asks whether to open it or save it for later; a jump within the clip
// (its own contents, "see below") leaves a way back.
let noteNow = null, linkNow = null, jumpFrom = null;
function openNote(note) {
  noteNow = note;
  if (state.sheet === "note") { $("readingBody").replaceChildren(SHEETS.note.build()); return; }
  openSheet("note");
}
function noteSheet(n) {
  if (!n) return el("p", { class: "meta" }, t("That note isn't here any more."));
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" }, el("p", { class: "menu-title" }, n.label ? t("Note {replace}", { replace: n.label.replace(/^\[|\]$/g, "") }) : t("Note"))),
    el("p", { class: "note-text", dir: "auto" }, n.text),
    n.links.length ? el("div", { class: "group" }, ...n.links.map((l) => el("button", { class: "row", type: "button", onclick: () => openLink(l.href, l.text) },
      el("span", { class: "choice-text" },
        el("span", { class: "row-label accent", dir: "auto" }, l.text || hostOf(l.href)),
        el("span", { class: "choice-note" }, hostOf(l.href)))))) : null,
    el("div", { class: "group" }, menuRow(t("Go to the note"), () => back().then(() => n.go()))));
}
// ---- Look up (1.45.0) ----
// The selected words in your own dictionaries, in a sheet over the page
// like a note. Nothing leaves the device; when none has the word,
// Translate is offered, which may (it says so there).
let lookNow = null;
function lookUp(text) {
  hideReadHere();
  C.reader.clearSelection();
  lookNow = { text: text.replace(/\s+/g, " ").trim(), found: null };
  const me = lookNow;
  C.dict.lookup(me.text).then((found) => { me.found = found; }, () => { me.found = []; }).then(() => {
    if (lookNow === me && state.sheet === "lookup") $("readingBody").replaceChildren(SHEETS.lookup.build());
  });
  if (state.sheet === "lookup") { $("readingBody").replaceChildren(SHEETS.lookup.build()); return; }
  openSheet("lookup");
}
function lookupSheet(l) {
  if (!l) return el("p", { class: "meta" }, t("Select a word to look it up."));
  const head = el("div", { class: "menu-head" }, el("p", { class: "menu-title", dir: "auto" }, l.text));
  if (!l.found) return el("div", { class: "page-controls" }, head, el("p", { class: "meta", role: "status" }, t("Looking it up…")));
  const offer = el("div", { class: "group" }, menuRow(t("Translate"), () => back().then(() => translate(l.text))));
  if (!l.found.length) {
    return el("div", { class: "page-controls" }, head,
      el("p", { class: "meta" }, C.dict.list().length > 1 ? t("It isn't in your dictionaries.") : t("It isn't in {name}.", { name: C.dict.list()[0].name })), offer);
  }
  let last = "";
  return el("div", { class: "page-controls" }, head,
    el("div", { class: "dict-list" }, ...l.found.map((x) => {
      const over = x.dict !== last ? el("h3", { class: "overline dict-from", dir: "auto" }, x.dict) : null;
      last = x.dict;
      return el("section", { class: "dict-entry" }, over,
        x.word !== l.text ? el("p", { class: "dict-word", dir: "auto" }, x.word) : null,
        ...x.parts.map((part) => { const n = C.dict.show(part); n.dir = "auto"; return n; }));
    })), offer);
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return url; } };
function openLink(href, text) {
  if (packLink(href)) return;
  linkNow = { href, text };
  if (state.sheet === "link") { $("readingBody").replaceChildren(SHEETS.link.build()); return; }
  openSheet("link");
}
function linkSheet(l) {
  if (!l) return el("p", { class: "meta" }, t("That link isn't here any more."));
  const saved = savedAs(l.href);
  const go = (f) => () => back().then(f);
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title", dir: "auto" }, saved ? saved.title : l.text && l.text.length > 2 ? l.text : hostOf(l.href)),
      el("p", { class: "link-url" }, l.href)),
    el("div", { class: "group" },
      saved ? menuRow(t("Open the saved clip"), go(() => openPage(saved.id))) : null,
      saved ? null : el("button", { class: "row", type: "button", onclick: go(() => saveLater(l.href)) },
        el("span", { class: "choice-text" },
          el("span", { class: "row-label accent" }, t("Save for later")),
          el("span", { class: "choice-note" }, navigator.onLine ? t("Into your library, to read offline") : t("It saves when you're back online")))),
      saved || !/^https?:/i.test(l.href) ? null : menuRow(t("Read it here"), go(() => previewPost(null, { url: l.href }))),
      menuRow(t("Open in the browser"), go(() => C.platform.openOutside(l.href))),
      menuRow(t("Copy the link"), go(() => copyText(l.href, t("Link copied"))))));
}
// ---- Linked pages (1.38.0) ----
// The pages a clip links to, to save as clips of their own: a Wikipedia
// article's links, a story's other parts, a post's sources. Ticked ones
// save one at a time like a pasted list; ones already saved show as
// saved. Optionally into a collection: the clip's own, or one named
// after it.
const LINKS_FILTER_AT = 12;
// ---- Translating a clip (1.42.0) ----
// The whole clip, a block at a time, on this device only (platform.js's
// translator: ML Kit on Android, the browser's own in Chrome). Kept beside
// the clip on this device and shown under each block's own words; never
// synced. A stop keeps what's done, and translating again goes on from it.
const TR_LANGS = ("af ar be bg bn ca cs cy da de el en eo es et fa fi fr ga gl gu he hi hr ht hu id is it ja ka kn ko lt lv mk mr ms mt "
  + "nl no pl pt ro ru sk sl sq sv sw ta te th tl tr uk ur vi zh").split(" ");
const TR_KEY = "waypage.translateTo";
const TR_BATCH = 20;
const langName = (code) => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "language" }).of(code) || code; } catch (e) { return code; } };
let trans = { id: null, data: null };
let translating = null; // { id, from, to, line, stop }
async function loadTranslation(p) {
  const data = await C.store.readTranslation(p.id);
  if (state.open !== p) return;
  trans = { id: p.id, data };
  translateButton(p);
  if (trMode(data) !== "off") C.reader.paintTranslation(data.blocks, data.to, trMode(data));
}
// Off, under each block's own words, or in their place (1.42.1); 1.42.0
// kept a show switch.
const trMode = (data) => !data ? "off" : data.mode || (data.show === false ? "off" : "under");
// Its own button beside Highlights (1.42.1), where the clip has text to
// translate and this device can, or a translation is already kept.
function translateButton(p) {
  const b = $("readerTranslate");
  b.hidden = !(p && !p.note && !C.files.printed(p) && !p.comic && (C.platform.translator.available || translationOf(p))) || (typeof audioWordless === "function" && audioWordless(p));
  const label = translationOf(p) ? t("Translation") : t("Translate this clip");
  b.setAttribute("aria-label", label);
  b.title = t("{label} (L)", { label: label });
}
const translationOf = (p) => (p && trans.id === p.id ? trans.data : null);
async function keepTranslation(p, data) {
  await C.store.writeTranslation(p.id, data);
  trans = { id: p.id, data };
  if (state.open === p) translateButton(p);
  if (state.open === p) C.reader.paintTranslation(trMode(data) !== "off" ? data.blocks : null, data && data.to, trMode(data));
}
// A chapter of a collection set to translate its chapters (2026-11)
// starts on its own when it opens, quietly, unless it's done already.
function autoTranslate(p) {
  const want = p && p.folder ? chaptersTranslateFor(p.folder) : null;
  if (!want || state.open !== p || translating || !C.platform.translator.available) return;
  const tr = translationOf(p);
  if (tr && tr.to === want.to && tr.blocks.length >= C.reader.translatable().length) return;
  startTranslate(p, want.to, () => {}, { mode: want.mode, quiet: true });
}
// opts: mode, the way to show it ("under" or "replace"); quiet, no word
// when it's done or there's nothing to do (a chapter that translates
// itself).
async function startTranslate(p, to, redraw, opts = {}) {
  const T = C.platform.translator;
  if (state.open !== p || translating) return;
  const blocks = C.reader.translatable();
  if (!blocks.length) { if (!opts.quiet) toast(t("There's no text in this clip to translate.")); return; }
  const job = translating = { id: p.id, to, from: primary(p.lang), stop: false, line: t("Getting ready…") };
  redraw();
  try {
    if (!job.from) job.from = primary(await T.detect(blocks.slice(0, 30).map((b) => b.text).join(" ")));
    if (!job.from) { toast(t("Couldn't tell what language this clip is in.")); return; }
    if (job.from === to) { if (!opts.quiet) toast(t("This clip is in {langName} already.", { langName: langName(to) })); return; }
    const can = await T.ready(job.from, to);
    if (can === "unavailable") { toast(t("Translating {langName} into {langName2} isn't possible here.", { langName: langName(job.from), langName2: langName(to) })); return; }
    if (can === "downloadable") {
      if (!navigator.onLine) { toast(t("Connect once to download {langName} and {langName2}. After that it works offline.", { langName: langName(job.from), langName2: langName(to) })); return; }
      job.line = t("Downloading the languages, once…");
      redraw();
    }
    await T.prepare(job.from, to, (f) => { job.line = t("Downloading the languages, once…") + " " + Math.round(f * 100) + "%"; redraw(); });
    const was = translationOf(p);
    const same = was && was.from === job.from && was.to === to ? was.blocks : [];
    const done = new Map(same.map((b) => [b.i + "|" + b.print, b]));
    const kept = blocks.filter((b) => done.has(b.i + "|" + b.print)).map((b) => done.get(b.i + "|" + b.print));
    const todo = blocks.filter((b) => !done.has(b.i + "|" + b.print));
    const data = { from: job.from, to, at: Date.now(), mode: opts.mode || (trMode(was) === "replace" ? "replace" : "under"), blocks: kept.slice() };
    for (let k = 0; k < todo.length && !job.stop; k += TR_BATCH) {
      const part = todo.slice(k, k + TR_BATCH);
      const got = await T.translate(part.map((b) => b.text.slice(0, 5000)), job.from, to);
      part.forEach((b, j) => { if (got[j]) data.blocks.push({ i: b.i, print: b.print, text: String(got[j]).slice(0, 20000) }); });
      job.line = t("Translated {pct}%", { pct: Math.round(100 * (kept.length + k + part.length) / blocks.length) });
      redraw();
      // Kept as it goes, so a long book shows what's done.
      if ((k / TR_BATCH) % 5 === 4) { data.blocks.sort((a, b) => a.i - b.i); await keepTranslation(p, data); }
    }
    data.blocks.sort((a, b) => a.i - b.i);
    await keepTranslation(p, data);
    if (!opts.quiet || job.stop) toast(job.stop ? t("Stopped. What's translated is kept.") : t("Translated into {langName}", { langName: langName(to) }));
  } catch (e) {
    toast(t("Couldn't translate this clip{x}", { x: e && e.message ? ": " + String(e.message).slice(0, 80) : "." }));
  } finally {
    if (translating === job) translating = null;
    redraw();
  }
}
function translateSheet(p) {
  const box = el("div", { class: "page-controls" });
  const T = C.platform.translator;
  const draw = () => {
    if (!box.isConnected && box.childNodes.length) return;
    const tr = translationOf(p);
    if (translating && translating.id === p.id) {
      fill(box,
        el("div", { class: "menu-head" }, el("p", { class: "menu-title" }, t("Translating into {langName}", { langName: langName(translating.to) }))),
        el("p", { class: "meta", role: "status" }, translating.line),
        el("div", { class: "group" }, menuRow(t("Stop"), () => { translating.stop = true; translating.line = t("Stopping…"); draw(); })));
      return;
    }
    let to = TR_LANGS.includes(load(TR_KEY, "")) ? load(TR_KEY, "") : TR_LANGS.includes(myLang()) ? myLang() : "en";
    if (tr && to === tr.from) to = tr.to;
    const options = TR_LANGS.map((c) => ({ value: c, label: langName(c) })).sort((a, b) => a.label.localeCompare(b.label));
    const pick = dropdown({ label: t("Into"), cls: "field-pick", options, value: to, onpick: (v) => { store(TR_KEY, v); draw(); } });
    const show = tr ? dropdown({ label: t("Show"), value: trMode(tr),
      options: [{ value: "off", label: t("Off") }, { value: "under", label: t("Under the text") }, { value: "replace", label: t("Instead of the text") }],
      onpick: (v) => { const { show: _, ...rest } = tr; keepTranslation(p, { ...rest, mode: v }); } }) : null;
    fill(box,
      el("div", { class: "menu-head" }, el("p", { class: "menu-title" }, t("Translation")),
        tr ? el("p", { class: "meta" }, t("{langName} into {langName2}, {n} of {n2} paragraphs", { langName: langName(tr.from), langName2: langName(tr.to), n: tr.blocks.length, n2: C.reader.translatable().length })) : null),
      tr ? el("div", { class: "group" },
        el("div", { class: "row tr-show" }, el("span", { class: "row-label" }, t("Show")), show)) : null,
      T.available ? el("h3", { class: "overline" }, tr ? t("Translate again") : t("Translate this clip")) : null,
      T.available ? el("div", { class: "group" }, el("div", { class: "row tr-into" }, el("span", { class: "row-label" }, t("Into")), pick)) : null,
      T.available && !(tr && tr.to === to && tr.blocks.length >= C.reader.translatable().length)
        ? el("button", { class: "btn-primary", type: "button", onclick: () => startTranslate(p, to, draw) },
          tr && tr.to === to ? t("Translate the rest") : t("Translate")) : null,
      el("p", { class: "footnote" }, T.available
        ? t("{x} The translation stays on this device.", { x: T.byApple ? t("Translated on this iPhone; the words aren't sent anywhere. The first time for a language, iOS asks to download it.")
          : T.onPhone ? t("Translated on this phone; the words aren't sent anywhere. The first time for a language, the phone downloads it from Google (about 30 MB).")
          : t("Translated by this browser on this computer; the words aren't sent anywhere. The first time for a language, the browser downloads it.") })
        : t("Translating a clip works in the app (on iPhone, iOS 18 and later) and in Chrome on a computer.")),
      tr ? el("div", { class: "group" }, menuRow(t("Remove the translation"), () => keepTranslation(p, null).then(draw), "warn")) : null);
  };
  draw();
  return box;
}

function linksSheet(p) {
  const all = p ? C.reader.links(p.url) : [];
  if (!all.length) return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" }, el("p", { class: "menu-title" }, t("Linked pages"))),
    el("p", { class: "meta" }, t("This clip doesn't link to any other pages.")));
  const home = hostOf(p.url || "");
  const picked = new Set();
  let which = "all", words = "";
  const into = p.folder || folderName(p.title);
  const intoSwitch = el("input", { class: "switch", type: "checkbox", role: "switch", "aria-label": t("Into a collection") });
  const go = el("button", { class: "btn-primary links-go", type: "button" });
  const list = el("div", { class: "group links-list", role: "group", "aria-label": t("Linked pages") });
  const count = el("p", { class: "meta", role: "status" });
  const shown = () => all.filter((l) => (which === "all" || (which === "here") === (hostOf(l.href) === home))
    && (!words || (l.text + " " + l.href).toLowerCase().includes(words)));
  const paint = () => {
    const n = picked.size;
    go.textContent = n ? t("Save {countLine}", { countLine: countLine(n) }) : t("Pick pages to save");
    go.disabled = !n;
  };
  const draw = () => {
    const rows = shown();
    const fresh = rows.filter((l) => !savedAs(l.href));
    count.textContent = tn(rows.length, "1 page", "{n} pages") + (rows.length - fresh.length ? ", " + t("{n} saved already", { n: rows.length - fresh.length }) : "");
    allBtn.textContent = fresh.length && fresh.every((l) => picked.has(l.href)) ? t("Clear") : t("Pick all");
    allBtn.disabled = !fresh.length;
    fill(list, ...rows.map((l) => {
      const saved = savedAs(l.href);
      const check = el("span", { class: "choice-check", "aria-hidden": "true" });
      check.innerHTML = CHECK;
      const box = el("input", { class: "visually-hidden", type: "checkbox", checked: picked.has(l.href) || !!saved, disabled: !!saved,
        onchange: (e) => { if (e.target.checked) picked.add(l.href); else picked.delete(l.href); allBtnText(); paint(); } });
      return el("label", { class: "choice" + (saved ? " done" : "") },
        box,
        el("span", { class: "choice-text" },
          el("span", { class: "choice-label", dir: "auto" }, l.text && l.text.length > 1 ? l.text : hostOf(l.href)),
          noteFor(l, saved)),
        check);
    }));
  };
  const allBtnText = () => {
    const fresh = shown().filter((l) => !savedAs(l.href));
    allBtn.textContent = fresh.length && fresh.every((l) => picked.has(l.href)) ? t("Clear") : t("Pick all");
  };
  const allBtn = el("button", { class: "btn-small", type: "button", onclick: () => {
    const fresh = shown().filter((l) => !savedAs(l.href));
    const clear = fresh.every((l) => picked.has(l.href));
    for (const l of fresh) { if (clear) picked.delete(l.href); else picked.add(l.href); }
    draw();
    paint();
  } });
  const others = all.some((l) => hostOf(l.href) !== home) && all.some((l) => hostOf(l.href) === home);
  const chips = others ? el("div", { class: "chips" }, ...[["all", t("All")], ["here", t("On {site}", { site: home })], ["away", t("Other sites")]].map(([v, label]) =>
    el("button", { class: "chip" + (v === which ? " on" : ""), type: "button", "aria-pressed": String(v === which), onclick: (e) => {
      which = v;
      for (const c of e.target.parentNode.children) { c.classList.toggle("on", c === e.currentTarget); c.setAttribute("aria-pressed", String(c === e.currentTarget)); }
      draw();
    } }, label))) : null;
  const filter = all.length > LINKS_FILTER_AT ? el("input", { class: "tag-input links-filter", type: "search", placeholder: t("Find a page"), "aria-label": t("Find a page"),
    autocomplete: "off", spellcheck: "false", oninput: (e) => { words = e.target.value.trim().toLowerCase(); draw(); } }) : null;
  go.addEventListener("click", () => {
    const urls = all.map((l) => l.href).filter((u) => picked.has(u));
    if (!urls.length) return;
    const folder = intoSwitch.checked ? into : null;
    if (urls.length > LONG_LIST && !confirm(t("Save {n} clips? They save one at a time, so a list this long takes a while. Pause and Stop are on its card.", { n: urls.length }))) return;
    back().then(() => saveLinked(urls, folder));
  });
  draw();
  paint();
  return el("div", { class: "page-controls links-sheet" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title" }, t("Linked pages")),
      el("p", { class: "meta" }, t("Pick the pages this clip links to, to read them offline too."))),
    chips, filter,
    el("div", { class: "links-bar" }, count, allBtn),
    list,
    el("div", { class: "group" }, el("label", { class: "row" },
      el("span", { class: "choice-text" },
        el("span", { class: "choice-label" }, t("Into a collection")),
        el("span", { class: "choice-note", dir: "auto" }, into)),
      intoSwitch)),
    el("div", { class: "links-foot" }, go));
}
// Under a link's words: Saved, the other site's name, or on the clip's
// own site the end of the address when the words don't already say it.
function noteFor(l, saved) {
  const home = state.open ? hostOf(state.open.url || "") : "";
  const host = hostOf(l.href);
  const tail = host === home ? decodeTail(l.href) : host;
  const same = tail.toLowerCase() === (l.text || "").toLowerCase();
  return saved ? el("span", { class: "choice-note" }, t("Saved")) : same ? null : el("span", { class: "choice-note", dir: "auto" }, tail);
}
function decodeTail(href) {
  try {
    const u = new URL(href);
    const tail = decodeURIComponent(u.pathname.replace(/\/$/, "").split("/").pop() || u.hostname);
    return tail.replace(/_/g, " ");
  } catch (e) { return href; }
}
// Saves the picked pages; offline, they wait in Downloads until the
// connection is back, like Save for later.
function saveLinked(urls, folder) {
  if (navigator.onLine) { saveAll(urls, folder, [], undefined, true); return; }
  const list = load(LATER_KEY, []);
  for (const url of urls) if (!savedAs(url) && !list.some((x) => sameUrl(x.url, url))) list.push({ url, folder: folder || null });
  store(LATER_KEY, list);
  showWaiting();
  toast(t("They save when you're back online. They're in Downloads."));
}

// Where Back would take you, as a mark on the skim track (1.48.4).
function paintFrom() {
  const mark = $("skimFrom");
  mark.hidden = !jumpFrom;
  if (jumpFrom) mark.style.insetInlineStart = (jumpFrom.at * 100).toFixed(2) + "%";
}
function jumped(spot) {
  if (!jumpFrom) jumpFrom = { spot, at: C.reader.position() };
  showBack();
}
// Back goes once it has nothing left to do: you came back to the old spot
// yourself, or read on BACK_AWAY screens away from it from where the jump
// put you. Scrolling toward the old spot keeps it. Scrolls in the first
// BACK_SETTLE ms are the jump's own (a glide, a chunk growing).
const BACK_SETTLE = 900, BACK_AWAY = 3;
let backLand = null;
function showBack() {
  $("jumpBack").hidden = false;
  backLand = { t: performance.now() };
}
function hideBack() {
  jumpFrom = null;
  backLand = null;
  $("jumpBack").hidden = true;
  paintFrom();
}
const spotIndex = (s) => { const m = /^(\d+)\//.exec(s || ""); return m ? Number(m[1]) : -1; };
function backCheck(at, y) {
  if (!jumpFrom || !backLand || $("jumpBack").hidden || (skim && skim.dragging)) return;
  if (performance.now() - backLand.t < BACK_SETTLE) { backLand.at = at; backLand.y = y; return; }
  if (backLand.y === undefined) { backLand.at = at; backLand.y = y; }
  const from = spotIndex(jumpFrom.spot), now = spotIndex(C.reader.spot());
  if (from >= 0 && now >= 0 ? Math.abs(now - from) <= 1 : Math.abs(at - jumpFrom.at) < 0.005) { hideBack(); return; }
  const w = $("readerFrame").contentWindow, screen = C.reader.paged ? w.innerWidth : w.innerHeight;
  if ((y - backLand.y) * Math.sign(backLand.at - jumpFrom.at) > BACK_AWAY * screen) hideBack();
}
$("jumpBack").addEventListener("click", () => {
  const from = jumpFrom;
  skimDrop();
  closeSkim();
  hideBack();
  if (from && state.open) { C.reader.jump(from.at, from.spot, true); voiceHere(1000); }
});

// ---- Skim (1.45.0, from KOReader; in the bar since 1.45.2) ----
// A tap on the bottom row, with the bar up, grows the bar upward:
// the chapter and where, a slider that goes anywhere in the clip with a
// tick where each chapter starts, and the chapter before and after. A
// drag on the row itself sat on the phone's own swipe along the bottom
// edge and switched apps. Back to where you were comes up after. The
// place isn't kept or synced while you look: it stays where it was
// until you read on from there (a scroll or a turn), or after SKIM_HOLD,
// so a look at the last chapter doesn't move your place on every
// device. While Narrate reads this clip the voice moves to where you
// let go (and to where Back takes you), from the line across the middle.
const SKIM_HOLD = 60000;
let skim = null;
const skimOn = () => !!state.open && !state.sheet;
let voiceTimer = 0;
function voiceHere(wait = 400) {
  clearTimeout(voiceTimer);
  if (!aloudHere() || !aloudOn()) return;
  voiceTimer = setTimeout(() => { if (aloudHere() && aloudOn() && !(skim && skim.dragging)) startAloud(); }, wait);
}
const skimUp = () => !$("skimBar").hidden;
function skimHolds(p, f, s) {
  if (!skim || skim.p !== p) return false;
  if (skim.dragging || performance.now() - (skim.end || 0) < 600 || skim.spot === undefined) return true;
  if (s === skim.spot && Math.abs(f - skim.f) < 0.005) return true;
  skimDrop();
  return false;
}
function skimDrop() {
  if (!skim) return;
  clearTimeout(skim.timer);
  skim = null;
  $("readerView").classList.remove("skimming");
}
function openSkim() {
  if (!skimOn()) return;
  $("skimBar").hidden = false;
  $("readerView").classList.add("skim-open");
  $("readerView").classList.remove("bar-away");
  const top = C.reader.parts().filter((x) => x.level === 2).length >= 2;
  $("skimPrev").hidden = $("skimNext").hidden = !top;
  ticksOf = null;
  paintTicks();
  skimShow(C.reader.position());
}
function closeSkim() {
  if (!skimUp()) return;
  $("skimBar").hidden = true;
  $("readerView").classList.remove("skim-open");
  if (document.activeElement && $("skimBar").contains(document.activeElement)) document.activeElement.blur();
}
function skimStart() {
  const p = state.open;
  if (!skim || skim.p !== p) {
    if (skim) { clearTimeout(skim.timer); skim = null; }
    skim = { p };
    if (!jumpFrom) jumpFrom = { spot: C.reader.spot(), at: C.reader.position() };
  }
  clearTimeout(skim.timer);
  skim.dragging = true;
  movedHere = true;
  $("readerView").classList.add("skimming");
  $("readerView").classList.remove("bar-away");
}
function skimEnd() {
  if (!skim) return;
  const me = skim;
  me.dragging = false;
  me.end = performance.now();
  $("readerView").classList.remove("skimming");
  showBack();
  voiceHere();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (skim !== me) return;
    me.spot = C.reader.spot();
    me.f = C.reader.position();
    skimShow(me.f);
  }));
  me.timer = setTimeout(() => {
    if (skim !== me) return;
    skimDrop();
    if (state.open === me.p) notePosition(me.p, C.reader.position(), C.reader.spot());
  }, SKIM_HOLD);
}
// The line's fill, and with the skim bar up its slider, name and place.
function skimShow(at) {
  $("readProgress").firstElementChild.style.transform = "scaleX(" + at + ")";
  if (skimUp()) skimPaint(at);
}
function skimPaint(at) {
  $("skimFill").style.transform = "scaleX(" + at + ")";
  $("skimKnob").style.insetInlineStart = (at * 100).toFixed(2) + "%";
  paintFrom();
  const [a, b] = skimText(at);
  $("skimPart").textContent = b ? a : "";
  const track = $("skimTrack");
  track.setAttribute("aria-valuenow", String(Math.round(at * 100)));
  track.setAttribute("aria-valuetext", skimText(at).join(", "));
}
// The chapter at `at` and where that is: page 12 of 340, or 42%.
function skimText(at) {
  const parts = C.reader.parts();
  let part = null;
  for (const x of parts) { if (x.at > at + 0.0005) break; part = x; }
  const pg = C.reader.pageInfo();
  const where = pg ? t("Page {n} of {total}", { n: Math.round(at * (pg.pages - 1)) + 1, total: pg.pages }) : Math.round(at * 100) + "%";
  return part ? [part.text, where] : [where];
}
function skimAt(x) {
  const r = $("skimTrack").getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width)));
  return $("skimTrack").dir === "rtl" ? 1 - f : f;
}
let skimFrame = 0, skimWant = 0;
function skimMove(x) {
  const f = skimWant = skimAt(x);
  $("readProgress").firstElementChild.style.transform = "scaleX(" + f + ")";
  skimPaint(f);
  if (!skimFrame) skimFrame = requestAnimationFrame(() => { skimFrame = 0; if (skim && skim.dragging) C.reader.skimTo(skimWant); });
}
// Straight to `f`, from a button or a key.
function skimGo(f) {
  skimStart();
  C.reader.skimTo(Math.min(1, Math.max(0, f)));
  skimEnd();
  skimPaint(Math.min(1, Math.max(0, f)));
}
// The start of the chapter before (or of this one, once a little in)
// and after.
function skimPart(by) {
  const at = C.reader.position(), top = C.reader.parts().filter((x) => x.level === 2);
  if (by > 0) {
    const next = top.find((x) => x.at > at + 0.002);
    if (next) skimGo(next.at);
    return;
  }
  const before = top.filter((x) => x.at < at - 0.002);
  const here = before[before.length - 1];
  const to = here && at - here.at < 0.004 ? before[before.length - 2] : here;
  skimGo(to ? to.at : 0);
}
// While a big book's other chapters come in (reader.js, Unreleased),
// what needs the whole book (Narrate, Find, Highlights, Aa, skimming)
// waits for it: a tap is kept and acted on once it's in.
for (const bar of [$("readerView").querySelector(".reader-bar"), $("readFoot")]) {
  bar.addEventListener("click", (e) => {
    // The collection's clips don't need the book: its list opens at once.
    if (!C.reader.filling || !e.isTrusted || e.target.closest("#readerBack, #jumpBack, #readerFolder")) return;
    const b = e.target.closest("button") || e.target.closest(".read-left");
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!b) return;
    const p = state.open;
    toast(t("Opening the rest of the book…"));
    C.reader.whole().then(() => { if (state.open === p && b.isConnected) b.click(); });
  }, true);
}
$("skimTrack").addEventListener("pointerdown", (e) => { if (C.reader.filling) e.stopImmediatePropagation(); }, true);
$("readFoot").querySelector(".read-left").addEventListener("click", (e) => {
  if (e.target.closest("button, a, input, .aloud-player") || !skimOn()) return;
  if (skimUp()) closeSkim();
  else openSkim();
});
$("skimPrev").addEventListener("click", () => skimPart($("skimTrack").dir === "rtl" ? 1 : -1));
$("skimNext").addEventListener("click", () => skimPart($("skimTrack").dir === "rtl" ? -1 : 1));
{
  const track = $("skimTrack");
  let down = null;
  track.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || !skimOn()) return;
    down = e.pointerId;
    try { track.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
    e.preventDefault();
    skimStart();
    skimMove(e.clientX);
  });
  track.addEventListener("pointermove", (e) => {
    if (down !== e.pointerId) return;
    e.preventDefault();
    skimMove(e.clientX);
  });
  const end = (e) => {
    if (down !== e.pointerId) return;
    down = null;
    if (skimFrame) { cancelAnimationFrame(skimFrame); skimFrame = 0; }
    C.reader.skimTo(skimWant);
    skimEnd();
  };
  track.addEventListener("pointerup", end);
  track.addEventListener("pointercancel", end);
  // From the keyboard: arrows a page or a percent, Page Up and Down ten,
  // Escape puts it away.
  track.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSkim(); return; }
    if (!skimOn()) return;
    const pg = C.reader.pageInfo(), one = pg ? 1 / Math.max(1, pg.pages - 1) : 0.01;
    const back = track.dir === "rtl" ? -1 : 1;
    const by = { ArrowRight: one * back, ArrowLeft: -one * back, ArrowUp: one, ArrowDown: -one, PageUp: 0.1, PageDown: -0.1 }[e.key];
    const now = C.reader.position();
    const to = e.key === "Home" ? 0 : e.key === "End" ? 1 : by != null ? now + by : null;
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation();
    skimGo(to);
  });
}

// ---- Minutes left in this chapter (1.45.0, from KOReader) ----
// A book's bottom line counts down to the end of the chapter being read,
// at your own pace; a clip's to the end of the clip. A tap on the line
// switches, kept for books and clips apart.
const LEFT_KEY = "waypage.leftIn";
const isBook = (p) => !!(p && p.file);
function leftIn(p) {
  const v = load(LEFT_KEY, {})[isBook(p) ? "book" : "clip"];
  return v || (isBook(p) ? "part" : "clip");
}
function partLeft(p, at) {
  if (leftIn(p) !== "part") return "";
  const parts = C.reader.parts().filter((x) => x.level === 2);
  if (parts.length < 2) return "";
  const next = parts.find((x) => x.at > at + 0.001);
  const mins = Math.max(1, Math.ceil(clipMinutes(p) * Math.max(0, (next ? next.at : 1) - at)));
  return isBook(p) ? t("{n} min left in chapter", { n: mins }) : t("{n} min left in section", { n: mins });
}
// While Narrate reads the open clip, the time left is the voice's, on
// the same footing as the phone's player, the car and the earbuds
// (SpeechService.msFor): the characters still to say at 15 a second at
// 1x, over the speed. Reading pace (often twice as fast) is for reading.
const NARRATE_CPS = 15;
function narrateLeft(p) {
  if (!aloudHere() || aloud.state === "ended" || !(aloud.index >= 0 && aloud.index < (aloud.items || []).length)) return "";
  let end = aloud.items.length;
  const chapter = leftIn(p) === "part" && C.reader.parts().filter((x) => x.level === 2).length >= 2;
  if (chapter) {
    const b = aloud.map[aloud.index];
    const next = C.reader.partBlocks().find((x) => x > b);
    if (next != null) { end = aloud.map.findIndex((x) => x >= next); if (end < 0) end = aloud.items.length; }
  }
  let chars = 0;
  for (let i = aloud.index; i < end; i++) chars += String(aloud.items[i] || "").length;
  const mins = Math.max(1, Math.ceil(chars / (NARRATE_CPS * Math.max(0.25, Number(load(RATE_KEY, 1)) || 1)) / 60));
  return !chapter ? t("{n} min left", { n: mins }) : isBook(p) ? t("{n} min left in chapter", { n: mins }) : t("{n} min left in section", { n: mins });
}
// Settings › Reading › Layout "Time left in" (1.48.4; a button on the
// skim bar before). One choice for books and clips alike.
function setLeftIn(v) {
  store(LEFT_KEY, { book: v, clip: v });
  document.querySelectorAll('input[name$="-leftIn"]').forEach((i) => { i.checked = i.value === v; });
  if (!state.open) return;
  $("readSection").dataset.at = "";
  readerFoot(C.reader.position());
  if (skimUp()) skimPaint(C.reader.position());
}
// A tick on the line where each chapter starts, while they fit apart.
let ticksOf = null;
function paintTicks() {
  const parts = C.reader.parts();
  if (parts === ticksOf) return;
  ticksOf = parts;
  const top = parts.filter((x) => x.level === 2);
  const fit = top.length >= 2 && top.length <= $("readProgress").offsetWidth / 6;
  const ticks = () => fit ? top.filter((x) => x.at > 0.002).map((x) => el("i", { style: "inset-inline-start: " + (x.at * 100).toFixed(2) + "%" })) : [];
  fill($("readTicks"), ...ticks());
  fill($("skimTicks"), ...ticks());
}

// ---- Find in this clip (1.14.0) ----
// A bar over the reader's own: every match marked, Enter or the arrows
// for the next and previous, the count between. Its own history entry,
// so Back closes it before the clip.
let findTimer = 0, findCount = 0, findAt = -1;
function openFind() {
  if (!state.open) return;
  if (state.open.zim) { if (state.sheet) back().then(() => openSheet("packSearch")); else openSheet("packSearch"); return; }
  if (findsTranscript(state.open)) { if (state.sheet) back().then(() => openSheet("listenSearch")); else openSheet("listenSearch"); return; }
  if (state.finding) { $("findInput").focus(); return; }
  if (state.sheet) { back().then(openFind); return; }
  state.finding = true;
  closeSkim();
  history.pushState({ ...readerState(state.open), find: true }, "");
  $("findBar").hidden = false;
  M.edgeIn($("findBar"), "top");
  $("readerView").classList.remove("bar-away");
  $("findInput").value = "";
  paintFind();
  $("findInput").focus();
}
// fromHistory: Back closed it, so it slides away without going back again.
function closeFind(now, fromHistory) {
  clearTimeout(findTimer);
  if (state.open || now) C.reader.clearFind();
  findCount = 0;
  findAt = -1;
  const bar = $("findBar");
  if (now || !state.finding) bar.hidden = true;
  else M.edgeOut(bar, "top").then(() => { if (!state.finding) bar.hidden = true; });
  if (!state.finding) return;
  state.finding = false;
  if (!now && !fromHistory) history.back();
}
function paintFind() {
  const q = $("findInput").value.trim();
  $("findCount").textContent = !q ? "" : findCount ? t("{findAt} of {findCount}", { findAt: findAt + 1, findCount: findCount }) : t("None");
  $("findPrev").disabled = $("findNext").disabled = findCount < 2;
}
function runFind() {
  findCount = C.reader.find($("findInput").value);
  findAt = findCount ? C.reader.findGo(0) : -1;
  paintFind();
}
function stepFind(d) {
  if (!findCount) return;
  findAt = C.reader.findGo(findAt + d);
  paintFind();
}
$("findInput").addEventListener("input", () => { clearTimeout(findTimer); findTimer = setTimeout(runFind, 250); });
$("findInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); clearTimeout(findTimer); if ($("findInput").value.trim() && !findCount) runFind(); else stepFind(e.shiftKey ? -1 : 1); }
  else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
});
$("findPrev").addEventListener("click", () => stepFind(-1));
$("findNext").addEventListener("click", () => stepFind(1));
$("findDone").addEventListener("click", () => closeFind());

// A sheet from the bottom drags down to close (1.11.0, touch only): it
// follows the finger, the dimming behind it follows the sheet, and let
// go past a third of its height, or with a flick, it goes; otherwise it
// springs back. A drag that starts in a list scrolled down scrolls it.
const sheetDrop = (sheet) => +(sheet.dataset.drop || 0);
function dragToClose(sheet, catcher, canDrag, close) {
  let d = null;
  sheet.addEventListener("touchstart", (e) => {
    d = null;
    if (e.touches.length !== 1 || !canDrag() || M.reduced()) return;
    if (e.target.closest("input, textarea, select, [role=slider], .dropdown-menu")) return;
    let scroller = null;
    for (let n = e.target; n && n !== sheet; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) { scroller = n; break; }
    const t = e.touches[0];
    d = { x: t.clientX, y: t.clientY, on: false, dy: 0, scroller, last: [{ y: t.clientY, t: e.timeStamp }] };
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (!d) return;
    const t = e.touches[0], dy = t.clientY - d.y, dx = t.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { d = null; return; }
      if (dy < 8) { if (dy < -8) d = null; return; }
      if (d.scroller && d.scroller.scrollTop > 0) { d = null; return; }
      d.on = true;
      d.h = sheet.offsetHeight;
      sheet.getAnimations().forEach((a) => a.cancel());
    }
    e.preventDefault();
    d.dy = Math.max(0, dy);
    sheet.style.transform = "translateY(" + d.dy + "px)";
    if (catcher) catcher.style.opacity = String(Math.max(0, 1 - d.dy / d.h));
    d.last.push({ y: t.clientY, t: e.timeStamp });
    if (d.last.length > 5) d.last.shift();
  }, { passive: false });
  const end = () => {
    if (!d || !d.on) { d = null; return; }
    const a = d.last[0], b = d.last[d.last.length - 1], v = (b.y - a.y) / Math.max(1, b.t - a.t);
    const dy = d.dy;
    d = null;
    sheet.style.transform = "";
    if (dy > sheet.offsetHeight / 3 || v > 0.5) { sheet.dataset.drop = dy; close(); return; }
    M.settle(sheet, dy);
    if (catcher) M.dim(catcher, true);
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
}

// ---- Image viewer ----
// A tapped image, full screen, in its own history entry so back closes
// it. It grows from where it sat in the page (a fade under reduced
// motion), shows the preview at once and the full image when online.

const V = { s: 1, x: 0, y: 0, drag: 0, pointers: new Map(), start: null, tap: null };
const MAX_ZOOM = 5;

function openImage(info) {
  if (state.image || !state.open) return;
  state.image = true;
  history.pushState(readerState(state.open, undefined, true), "");
  const viewer = $("imageViewer"), img = $("viewerImg");
  V.list = C.reader.images();
  V.at = V.list.findIndex((x) => (x.currentSrc || x.src) === info.src);
  viewImage(info);
  viewer.hidden = false;
  $("readerView").classList.remove("bar-away");
  afterStart(() => { if (state.image) $("viewerClose").focus({ preventScroll: true }); });
  V.from = info.rect;
  const grow = () => {
    const small = imageSpot(info.rect);
    if (M.reduced() || !small) return M.appear(viewer);
    // The backdrop darkens with the picture's growing, on its spring.
    const t = M.timing("sheet");
    viewer.animate([{ opacity: 0 }, { opacity: 1 }], { ...t, pseudoElement: "::before" });
    img.animate([{ transform: small }, { transform: "none" }], t);
  };
  if (img.complete && img.naturalWidth) grow(); else img.addEventListener("load", grow, { once: true });
}

// Where the viewer's picture would sit to cover the one in the page.
function imageSpot(rect) {
  const r = $("viewerImg").getBoundingClientRect();
  if (!rect || !rect.width || !r.width) return null;
  const k = rect.width / r.width;
  const dx = rect.left + rect.width / 2 - (r.left + r.width / 2);
  const dy = rect.top + rect.height / 2 - (r.top + r.height / 2);
  return "translate(" + dx + "px," + dy + "px) scale(" + k + ")";
}

function viewImage(info) {
  const img = $("viewerImg");
  img.alt = info.alt || info.caption || "";
  img.src = info.src;
  $("viewerCaption").textContent = info.caption;
  $("viewerCaption").hidden = !info.caption;
  if (info.full && info.full !== info.src && navigator.onLine) {
    const probe = new Image();
    probe.onload = () => { if (state.image && img.getAttribute("src") === info.src) img.src = info.full; };
    probe.src = info.full;
  }
  resetView(false);
  const many = V.list && V.list.length > 1 && V.at >= 0;
  $("viewerPrev").hidden = $("viewerNext").hidden = !many;
  if (many) { $("viewerPrev").disabled = V.at === 0; $("viewerNext").disabled = V.at === V.list.length - 1; }
}
// The page's other pictures, by arrow buttons and keys (1.5.0).
function stepImage(d) {
  if (!state.image || !V.list || V.at < 0) return;
  const to = V.at + d;
  if (to < 0 || to >= V.list.length) return;
  V.at = to;
  viewImage(C.reader.imageInfo(V.list[to]));
  M.edgeIn($("viewerImg"), d > 0 ? "end" : "start");
}
function zoomStep(d) {
  const r = $("viewerStage").getBoundingClientRect();
  zoomAt(d > 0 ? V.s * 1.5 : V.s / 1.5, r.left + r.width / 2, r.top + r.height / 2);
  paintView(true);
}

function closeImage() {
  if (!state.image) return;
  state.image = false;
  const viewer = $("imageViewer"), img = $("viewerImg");
  // It shrinks back into the picture in the page, from wherever a drag
  // or a zoom left it (1.11.0).
  const now = V.list && V.at >= 0 && V.list[V.at] && V.list[V.at].isConnected ? C.reader.imageInfo(V.list[V.at]).rect : V.from;
  const small = M.reduced() ? null : (img.style.transform = "", imageSpot(now));
  const at = "translate(" + V.x + "px," + (V.y + V.drag) + "px) scale(" + V.s + ")";
  const gone = small
    ? Promise.all([img.animate([{ transform: at }, { transform: small }], { ...M.timing("sheet"), fill: "forwards" }).finished,
      viewer.animate([{ opacity: viewer.style.getPropertyValue("--dim") || 1 }, { opacity: 0 }], { ...M.timing("sheet"), pseudoElement: "::before", fill: "forwards" }).finished]).catch(() => {})
    : M.vanish(viewer);
  gone.then(() => {
    img.getAnimations().forEach((a) => a.cancel());
    viewer.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    if (state.image) return;
    viewer.hidden = true;
    $("viewerImg").removeAttribute("src");
    resetView(false);
  });
  afterStart(() => $("readerFrame").focus({ preventScroll: true }));
}

function paintView(settle) {
  const img = $("viewerImg");
  img.classList.toggle("settle", !!settle);
  img.style.transform = "translate(" + V.x + "px," + (V.y + V.drag) + "px) scale(" + V.s + ")";
  $("imageViewer").classList.toggle("zoomed", V.s > 1);
  const fade = V.s === 1 ? Math.max(0.3, 1 - Math.abs(V.drag) / 400) : 1;
  // The backdrop lightens as a drag down takes the picture away.
  if (fade < 1) $("imageViewer").style.setProperty("--dim", fade); else $("imageViewer").style.removeProperty("--dim");
}
function resetView(settle) {
  V.s = 1; V.x = 0; V.y = 0; V.drag = 0;
  paintView(settle);
}
// Keeps a zoomed image covering the stage: no panning off into black.
function clampView() {
  const stage = $("viewerStage").getBoundingClientRect();
  const img = $("viewerImg");
  const w = img.offsetWidth * V.s, h = img.offsetHeight * V.s;
  const mx = Math.max(0, (w - stage.width) / 2), my = Math.max(0, (h - stage.height) / 2);
  V.x = Math.min(mx, Math.max(-mx, V.x));
  V.y = Math.min(my, Math.max(-my, V.y));
}
// Zooms to `s` keeping the point under (px, py) (stage coordinates) still.
function zoomAt(s, px, py) {
  const stage = $("viewerStage").getBoundingClientRect();
  const cx = px - stage.left - stage.width / 2, cy = py - stage.top - stage.height / 2;
  s = Math.min(MAX_ZOOM, Math.max(1, s));
  const k = s / V.s;
  V.x = cx - (cx - V.x) * k;
  V.y = cy - (cy - V.y) * k;
  V.s = s;
  if (s === 1) { V.x = 0; V.y = 0; }
  clampView();
}

const stage = $("viewerStage");
const pts = () => [...V.pointers.values()];
stage.addEventListener("pointerdown", (e) => {
  stage.setPointerCapture(e.pointerId);
  V.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const p = pts();
  if (p.length === 2) {
    V.start = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s: V.s, x: V.x, y: V.y, mx: (p[0].x + p[1].x) / 2, my: (p[0].y + p[1].y) / 2, pinch: true };
    V.drag = 0;
  } else if (p.length === 1) {
    V.start = { px: e.clientX, py: e.clientY, x: V.x, y: V.y, t: Date.now(), moved: false };
  }
});
stage.addEventListener("pointermove", (e) => {
  if (!V.pointers.has(e.pointerId) || !V.start) return;
  V.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const p = pts();
  if (V.start.pinch && p.length === 2) {
    const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
    V.x = V.start.x + (mx - V.start.mx); V.y = V.start.y + (my - V.start.my);
    zoomAt(V.start.s * d / V.start.d, mx, my);
    paintView(false);
    return;
  }
  if (V.start.pinch) return;
  const dx = e.clientX - V.start.px, dy = e.clientY - V.start.py;
  if (Math.hypot(dx, dy) > 6) V.start.moved = true;
  if (V.s > 1) { V.x = V.start.x + dx; V.y = V.start.y + dy; clampView(); }
  else V.drag = dy;
  paintView(false);
});
const lift = (e) => {
  if (!V.pointers.has(e.pointerId)) return;
  V.pointers.delete(e.pointerId);
  const start = V.start;
  if (V.pointers.size) { if (start && start.pinch) V.start = null; return; }
  V.start = null;
  if (!start || start.pinch) { clampView(); paintView(true); return; }
  if (V.drag) {
    const far = Math.abs(V.drag) > 120 || Math.abs(V.drag) / Math.max(1, Date.now() - start.t) > 0.6;
    if (far) { history.back(); return; }
    V.drag = 0;
    paintView(true);
    return;
  }
  if (start.moved || e.type === "pointercancel") return;
  // A double tap zooms in on that spot, or back out.
  const now = Date.now();
  if (V.tap && now - V.tap.t < 300 && Math.hypot(e.clientX - V.tap.x, e.clientY - V.tap.y) < 30) {
    V.tap = null;
    if (V.s > 1) resetView(true); else { zoomAt(2.5, e.clientX, e.clientY); paintView(true); }
    return;
  }
  V.tap = { t: now, x: e.clientX, y: e.clientY };
};
stage.addEventListener("pointerup", lift);
stage.addEventListener("pointercancel", lift);
stage.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoomAt(V.s * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
  paintView(false);
}, { passive: false });
$("viewerClose").addEventListener("click", () => history.back());
$("viewerPrev").addEventListener("click", () => stepImage(-1));
$("viewerNext").addEventListener("click", () => stepImage(1));
$("viewerZoomIn").addEventListener("click", () => zoomStep(1));
$("viewerZoomOut").addEventListener("click", () => zoomStep(-1));

// The Draw tab of the settings sheet: for a note and for anything drawn on.
function drawPart() {
  const part = el("div", { class: "rc-part", "data-part": "draw" }, el("h2", { class: "overline" }, t("Draw")),
    el("label", { class: "rc-row switch-row" },
      el("span", { class: "choice-text" }, el("span", { class: "rc-label" }, t("Straighten lines and circles")),
        el("span", { class: "choice-note" }, t("Draw a line or circle and hold the pen still for a moment"))),
      el("input", { class: "switch", type: "checkbox", role: "switch", "data-pref": "inkShapes", checked: inkShapesOn(), onchange: (e) => inkShapes(e.target.checked) })));
  return part;
}

// A note's own settings (2.0.0): only Layout (where they apply, Scroll or
// Pages, margins, brightness slider, theme, dark note) and Auto-scroll. A
// note is sheets, so it has no text to set.
function noteSettings() {
  const p = state.open, id = "nc" + ++readingGroups, r = noteLook(p);
  const row = (text, control) => el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, text), control);
  const stack = (text, control) => el("div", { class: "rc-row stack" }, el("span", { class: "rc-label" }, text), control);
  const scope = el("div", { class: "rc-row" }, el("span", { class: "rc-label" }, t("Applies to")),
    dropdown({ label: t("Applies to"), cls: "field-pick font-pick scope-pick", value: noteScope(p), onpick: setNoteScope,
      options: [{ value: "all", label: t("All notes") }, { value: "note", label: t("This note") }] }));
  const layout = el("div", { class: "rc-part", "data-part": "layout" }, el("h2", { class: "overline" }, t("Layout")),
    scope,
    row(t("Show as"), seg(id + "-layout", t("Show as"), [
      { value: "scroll", label: t("Scroll") }, { value: "pages", label: t("Pages") },
    ], r.layout, (v) => setNoteLook({ layout: v }))),
    row(t("Margins"), seg(id + "-margins", t("Margins"), [
      { value: "narrow", label: t("Narrow") }, { value: "normal", label: t("Normal") }, { value: "wide", label: t("Wide") },
    ], r.margins, (v) => setNoteLook({ margins: v }))),
    scrollButtonSwitch(),
    ...(brightSwitch(id) || []),
    dimRow(),
    stack(t("Theme"), seg(id + "-theme", t("Theme"),
      [{ value: "system", label: t("Auto"), swatch: autoSwatch(), auto: true }, ...themeOptions(THEMES)],
      readerThemeOn() ? state.readerTheme : state.theme, (v) => { (readerThemeOn() ? setReaderTheme : setTheme)(v); syncThemeInputs(); }, "themes scroll")),
    pdfDarkSwitch());
  const parts = [layout];
  if (scrollButtonOn(p)) {
    const a = scrollControls();
    a.classList.add("rc-part");
    a.dataset.part = "scroll";
    a.prepend(el("h2", { class: "overline" }, t("Auto-scroll")));
    parts.push(a);
  }
  parts.push(drawPart());
  const names = { layout: t("Layout"), scroll: t("Auto-scroll"), draw: t("Draw") };
  let tab = load(SHEET_TAB_KEY, "layout");
  if (tab === "aloud") tab = "scroll";
  if (!names[tab]) tab = "layout";
  const show = (v) => { tab = v; store(SHEET_TAB_KEY, v); for (const x of parts) x.hidden = x.dataset.part !== v; };
  const tabs = sheetTabs(parts, names, tab, show);
  show(tab);
  return el("div", { class: "reader-settings" }, tabs, el("div", { class: "reading-controls" }, ...parts));
}

// ---- Renaming from the reader's bar (2.0.0) ----

// The clip's name in the bar: a button that renames it in place. A page read
// without saving (a preview) has nothing to rename.
function paintReaderName(p) {
  const title = p.preview ? el("span", { class: "reader-title" }, p.title)
    : el("button", { class: "reader-title", type: "button", "aria-label": t("Rename"), title: t("Rename"), onclick: () => renameInReader(p) }, p.title);
  fill($("readerName"), siteOf(p) ? el("span", { class: "reader-site" }, siteOf(p)) : null, title, el("span", { class: "reader-part", dir: "auto", hidden: "" }));
  paintPart();
}
// The open clip's name changed elsewhere (a sync, Sync history, Edit
// clips, Rename from the library beside a pane): the bar shows it at once,
// never over a name being typed there. Run on every library draw (2026-12).
function freshReaderName() {
  const p = state.open, box = $("readerName");
  if (!p || box.querySelector(".reader-title-input")) return;
  const title = box.querySelector(".reader-title"), site = box.querySelector(".reader-site");
  if (title && title.textContent === p.title && (site ? site.textContent : "") === (siteOf(p) || "")) return;
  paintReaderName(p);
}
// The name becomes a field where it is: Enter or tapping away saves, Escape
// leaves it as it was.
function renameInReader(p) {
  const btn = $("readerName").querySelector("button.reader-title");
  if (!btn) return;
  const input = el("input", { class: "reader-title-input", type: "text", value: p.title, maxlength: "300", dir: "auto", enterkeyhint: "done", "aria-label": t("Name") });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.replace(/\s+/g, " ").trim();
    if (save && name && name !== p.title) await renameClip(p, name);
    if (state.open === p) paintReaderName(p);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener("blur", () => finish(true));
  btn.replaceWith(input);
  input.focus();
  input.select();
}
// A clip or note under a new name: the index and the saved page's heading both
// say it, and the edit time sends it to the other devices with the clip.
async function renameClip(p, name) {
  name = name.slice(0, 300);
  try {
    const html = await C.store.readPage(p.id);
    if (!html) throw new Error("no page");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const h1 = doc.querySelector(".co-head h1");
    if (h1) h1.textContent = name;
    p.title = name;
    await rewriteClip(p, "<!doctype html>\n" + doc.documentElement.outerHTML, html);
    await C.store.writeIndex(state.pages);
  } catch (e) {
    console.error(e);
    toast(t("Couldn't rename. Try again."));
    return;
  }
  renderLibrary();
  if (state.folder) renderFolder();
}

