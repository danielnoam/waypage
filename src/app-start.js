// Waypage's shell (1.14.0): wiring the page up, what other
// apps share in, the app updating itself and What's new. The last part,
// so what runs here at load can use anything above. See app.js.
// ---- Wiring ----

// Which Android the library's folder setting is on (placeGroup, app-settings.js).
if (C.platform.android && C.platform.plugin("Files") && C.platform.plugin("Files").where) {
  C.platform.plugin("Files").where().then((w) => { androidSdk = (w && w.sdk) || 0; if (!state.pages.length) renderLibrary(); }).catch(() => {});
}

function route(s) {
  if (s && s.view && s.launch !== LAUNCH) { history.replaceState(null, ""); s = null; }
  const view = s && s.view;
  const inSettings = view === "settings" || (view === "news" && s.over === "settings");
  // Settings (and What's new from it) opened over a clip keep it under them.
  const overClip = s && s.reader && state.open && state.open.id === s.reader && (inSettings || (view === "news" && s.over === "settings"));
  if (view !== "reader" && !overClip) closeReader();
  if (view !== "menu") closeMenu();
  if (view !== "side") closeSide();
  if (view === "side" && !state.side) history.back();
  if (view !== "select" && !(view === "menu" && s.select)) endSelect();
  if (view !== "markPick" && !(view === "menu" && s.markPick)) endMarkPick();
  if (view === "markPick" && !state.markPick) history.back();
  if (view !== "feedPick") endFeedPick();
  if (view === "feedPick" && !state.feedPick) history.back();
  if (view !== "news") closeNews();
  if (view !== "downloads") closeDownloads();
  if (view !== "sync") closeSyncPage();
  if (!inSettings) closeSettings();
  else if (!s.section) {
    // Back from a section beside the menu leaves Settings altogether.
    // The section stays in the window until the window has gone.
    if (state.section && state.settings && wide.matches && view === "settings") { history.back(); return; }
    closeSection();
  }
  if (!view) dzBackHome();
  if (view !== "batch") closeBatch();
  if (view === "batch") openBatch("", true, s.folder);
  const part = (view === "part" && s.part) || (["folder", "reader", "menu", "select"].includes(view) && state.part) || null;
  if (part !== state.part) { if (view === "part" || !part) changePart(part); else { state.part = part; renderLibrary(); } }
  const folder = ["folder", "reader", "batch", "select", "menu"].includes(view) && s.folder;
  if (!folder) closeFolder();
  else if (!state.folder || !sameTag(state.folder, folder)) openFolder(folder, true);
  if (view === "select") startSelect([], true);
  // A sheet isn't rebuilt going forward: step back off it instead.
  if (view === "menu" && !state.menu) history.back();
  if (view === "reader" && String(s.page).startsWith("preview:") && !(state.open && state.open.id === s.page)) {
    // Back from a link read here to the page it was on, if that's still kept.
    const kept = previewsKept.get(s.page);
    if (kept && !$("readerView").hidden) show(kept.meta, kept.html);
    else { history.back(); return; }
  }
  if (view === "reader" && (!state.open || state.open.id !== s.page)) openPage(s.page, true);
  // Back and forward between a Kiwix pack's articles (app-kiwix.js).
  else if (view === "reader" && s.pack && state.open.zim && s.pack !== state.open.zim.at) packGo(state.open, s.pack, "", true);
  if (state.image && !(view === "reader" && s.image)) closeImage();
  if (view === "reader" && s.image && !state.image) history.back();
  if (state.finding && !(view === "reader" && s.find)) closeFind(view !== "reader", true);
  if (view === "reader" && s.find && !state.finding) history.back();
  if (view === "reader" && s.sheet !== state.sheet) closeSheet();
  if (view === "reader" && s.sheet && state.open && state.open.id === s.page) openSheet(s.sheet, true);
  if (inSettings) { openSettings(true); if (s.section) openSection(s.section, true); }
  if (view === "news") openNews(true, s.ahead);
  if (view === "downloads") openDownloads(true);
  if (view === "sync") openSyncPage(true);
}

// Back to the library from whatever screen is up, through history so the
// stack stays honest; resolves once it's there.
function toLibrary() {
  if (!(history.state && history.state.view)) return Promise.resolve();
  return new Promise((resolve) => {
    addEventListener("popstate", () => resolve(), { once: true });
    history.go(-[state.folder, state.open, state.sheet, state.image, state.settings, state.section, state.batch, state.news, state.select, state.feedPick, state.markPick, state.menu, state.downloads, state.syncPage, state.side, state.part, state.finding].filter(Boolean).length || -1);
  });
}

$("settingsBtn").addEventListener("click", () => openSettings());
$("sideBtn").addEventListener("click", openSide);
fitWidth();
wide.addEventListener("change", fitWidth);
pinned.addEventListener("change", fitWidth);
holdFeeds($("feeds"));
holdMarks($("highlights"));
holdFeeds($("newsletters"));
holdFeeds($("sidebar"));
swipeToSide($("libraryView"));
swipeFeeds($("feeds"));
swipeFeeds($("newsletters"));
swipeFeeds($("discover"));
dragSide();
pullToCheck($("libraryView"));
$("sideCatch").addEventListener("click", () => history.back());
$("downloadsBtn").addEventListener("click", () => openDownloads());
$("syncBtn").addEventListener("click", () => openSyncPage());
$("syncBack").addEventListener("click", () => history.back());
$("downloadsBack").addEventListener("click", () => history.back());
$("screenCatch").addEventListener("click", () => history.back());
$("readKeys").addEventListener("click", () => openMenu("keys"));
// The notification's Stop (Android) stops every run.
C.platform.downloads.onStop(() => {
  for (const r of [...runs]) stopRun(r);
  pauseUpdate();
  if (C.sync.on && (C.sync.running || syncQueue.length || fetchingPictures)) pauseSync(true);
});
$("sectionBack").addEventListener("click", () => history.back());
// The bar gets its hairline once the list scrolls under it.
const topBar = $("topBar");
addEventListener("scroll", () => topBar.classList.toggle("scrolled", scrollY > 0), { passive: true });
$("selectCancel").addEventListener("click", () => history.back());
$("selectAll").addEventListener("click", () => (state.feedPick ? pickAllPosts() : state.markPick ? pickAllMarks() : selectAll()));
$("selectMore").addEventListener("click", openSelectMenu);
$("selOpen").addEventListener("click", openPickedPosts);
$("selSave").addEventListener("click", savePickedPosts);
$("selTags").addEventListener("click", () => openMenu(state.markPick ? "markPickTags" : "tags"));
$("selFolder").addEventListener("click", () => openMenu("folder"));
$("selRead").addEventListener("click", readPicked);
$("selDelete").addEventListener("click", () => (state.markPick ? deleteMarkPicked() : deletePicked()));
$("selEdit").addEventListener("click", editPicked);
$("menuCatch").addEventListener("click", () => history.back());
longPress($("library"));
longPress($("folderBody"));
$("settingsBack").addEventListener("click", () => history.go(state.section && wide.matches ? -2 : -1));
$("folderBack").addEventListener("click", () => history.back());
$("folderMore").addEventListener("click", openFolderMenu);
$("folderEdit").addEventListener("click", () => setFolderMode("edit"));
$("folderAdd").addEventListener("click", () => openBatch("", false, state.folder));
$("folderSelect").addEventListener("click", () => startSelect([]));
$("folderFav").addEventListener("click", () => favFolder(state.folder, !folderFav(state.folder)));
$("folderCancel").addEventListener("click", () => setFolderMode(""));
$("folderDone").addEventListener("click", async () => {
  if (editMode() && folderDraft != null && !(await renameFolder(folderDraft))) return;
  setFolderMode("");
});
$("folderBody").addEventListener("scroll", paintFolderTitle, { passive: true });
// Escape steps out of Edit (either tab, dropping a typed name) or Export.
$("folderView").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && folderMode && !state.menu && !state.select) { e.preventDefault(); setFolderMode(""); }
});
$("batchBack").addEventListener("click", () => history.back());
// What's typed in the save field comes along, so one link can be saved
// as a comic or with other images.
$("severalBtn").addEventListener("click", () => { const typed = $("saveUrl").value; $("saveUrl").value = ""; openBatch(typed); });
$("librarySearch").addEventListener("input", onSearch);
$("librarySearch").addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  if (state.query) clearSearch();
  else $("librarySearch").blur();
});
$("searchClear").addEventListener("click", () => { clearSearch(); $("librarySearch").focus(); });
$("newsBack").addEventListener("click", () => history.back());

$("saveForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (state.place === "feeds") {
    const typed = $("saveUrl").value.trim();
    $("saveUrl").value = "";
    $("saveUrl").blur();
    openMenu("addFeed", { url: typed });
    return;
  }
  if (state.place === "newsletters") {
    const name = cleanName($("saveUrl").value);
    $("saveUrl").blur();
    makeMailBox(name).then((made) => { if (made) $("saveUrl").value = ""; });
    return;
  }
  if (linksFrom($("saveUrl").value).length > 1) {
    openBatch($("saveUrl").value);
    $("saveUrl").value = "";
    $("saveUrl").blur();
    return;
  }
  const url = linkFrom($("saveUrl").value);
  if (!url) { toast(t("That doesn't look like a link. Paste the page's address.")); return; }
  $("saveUrl").value = "";
  $("saveUrl").blur();
  savePage(url);
});

$("readerBack").addEventListener("click", () => history.go(state.sheet || state.image ? -2 : -1));
// A button closes its own sheet, and swaps the other one in place (one
// history entry for whichever sheet is up).
function toggleSheet(kind) {
  if (state.sheet === kind) { history.back(); return; }
  if (state.sheet) history.replaceState(readerState(state.open, kind), "");
  openSheet(kind, !!state.sheet);
}
$("readerMore").addEventListener("click", () => toggleSheet("page"));
$("readerAa").addEventListener("click", () => toggleSheet("reading"));
$("readerMarks").addEventListener("click", () => { if (state.sheet !== "marks") markFocus = null; toggleSheet("marks"); });
$("readerTranslate").addEventListener("click", () => toggleSheet("translate"));
$("readerContents").addEventListener("click", () => toggleSheet("contents"));
$("readerFolder").addEventListener("click", () => toggleSheet("folder"));
$("sheetCatch").addEventListener("click", () => history.back());
dragToClose($("readingSheet"), null, () => !!state.sheet && !$("readingSheet").dataset.pop, () => history.back());
dragToClose($("menuSheet"), $("menuCatch"), () => !!state.menu && !wide.matches, () => history.back());
addEventListener("keydown", onKeys);
addEventListener("pointerdown", () => document.body.classList.remove("keys"), true);
addEventListener("popstate", (e) => route(e.state));
addEventListener("online", () => { showOffline(); renderLibrary(); });
addEventListener("offline", () => { showOffline(); renderLibrary(); });

// ---- Shared from another app (Android) ----
// native/share hands over what Chrome's share sheet sent: usually the
// link, sometimes "Title https://…". Saved straight away.
// 0.31.0 kept the file beside the clip it made; 0.32.0 doesn't, so the
// copies it left are given back. Once, quietly.
const TIDIED_KEY = "waypage.tidiedFiles";
async function tidyOldFiles() {
  if (!C.platform.native || load(TIDIED_KEY, false)) return;
  store(TIDIED_KEY, true);
  let freed = 0;
  for (const p of state.pages.filter((x) => x.file && x.file.ext && !x.link)) {
    const went = await C.store.removeFile(p.id, "original." + p.file.ext).catch(() => 0);
    if (went) { freed += went; p.bytes = Math.max(0, (p.bytes || 0) - went); }
  }
  if (freed) await C.store.writeIndex(state.pages);
}

async function saveShared() {
  const share = C.platform.plugin("ShareTarget");
  if (!share) return;
  let got;
  try { got = await share.take(); } catch (e) { return; }
  // A file opened with Waypage, or shared to it (0.31.0): copied into
  // the app's cache by the plugin, read back through the WebView.
  if (got && got.file) {
    await toLibrary();
    try {
      const cap = window.Capacitor;
      const r = await fetch(cap && cap.convertFileSrc ? cap.convertFileSrc(got.file.uri) : got.file.uri);
      if (!r.ok) throw new Error("unreadable");
      const blob = await r.blob();
      await openFile(new File([blob], got.file.name || "file", { type: got.file.mime || blob.type }), null, true, got.file.link || undefined);
    } catch (e) { toast(t("Couldn't read that file. Try opening it again.")); }
    return;
  }
  if (!got || !got.text) return;
  if (sharedWords(got.text)) { await toLibrary(); saveText(got.text, got.subject); return; }
  if (linksFrom(got.text).length > 1) { await toLibrary(); openBatch(got.text); return; }
  const url = linkFrom(got.text);
  if (!url) { toast(t("That share had no link in it.")); return; }
  await toLibrary();
  savePage(url);
}

// Text shared on its own (1.10.0), say an email's words selected in Gmail,
// which has no way to share a whole message: a clip of its own, titled
// by the share's subject or its first line. Text with no link in it, or
// a link with a long passage around it (a link with a line or two about
// it is still the link, saved as before).
function sharedWords(text) {
  const t = String(text).trim();
  const links = linksFrom(t);
  if (!links.length) return !linkFrom(t) && /\S/.test(t);
  let rest = t;
  for (const u of links) rest = rest.split(u).join(" ");
  return (rest.match(/\S+/g) || []).length >= 60;
}
async function saveText(text, subject) {
  const t = String(text).replace(/\r\n?/g, "\n").trim();
  const first = (t.replace(/https?:\/\/\S+/gi, " ").split("\n").find((l) => l.trim()) || "").replace(/\s+/g, " ").trim() || i18n.t("Shared text");
  const title = (subject && subject.trim() !== t ? subject.trim() : "") || (first.length > 80 ? first.slice(0, 80).replace(/\s+\S*$/, "") + "…" : first);
  try {
    const meta = await C.files.bring(new File([t], "Shared text.txt", { type: "text/plain" }), "txt", { title });
    state.pages.unshift(meta);
    await C.store.writeIndex(state.pages);
    await loadThumbs();
    C.store.keepStored();
    renderLibrary();
    toast(i18n.t("Saved “{title}”", { title: meta.title }), i18n.t("Open"), () => openPage(meta.id));
  } catch (e) {
    if (!(e instanceof C.files.FileError)) console.error(e);
    toast(i18n.t("Couldn't keep that text. Free some space and try again."));
  }
}

// How long opening took (1.21.0), kept for the last few starts and shown
// under Report a problem (1.28.3, About until then) and in the report:
// the scripts, the library read from disk, and the first screen drawn. Measured from the page starting to
// load, so not the phone starting the app around it.
const START_KEY = "waypage.startTimes";
const startAt = { scripts: performance.now() };
function noteStart() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const t = { at: Date.now(), clips: state.pages.length, scripts: Math.round(startAt.scripts), library: Math.round(startAt.library - startAt.scripts), shown: Math.round(performance.now()) };
    store(START_KEY, [...load(START_KEY, []), t].slice(-5));
  }));
}
function startLine() {
  const list = load(START_KEY, []);
  const t = list[list.length - 1];
  if (!t) return "";
  const s = (ms) => (ms / 1000).toFixed(1) + " s";
  return i18n.t("Opened in {shown} with {clips}: scripts {scripts}, library {library}, first screen {first}.", { shown: s(t.shown), clips: countLine(t.clips), scripts: s(t.scripts), library: s(t.library), first: s(t.shown - t.scripts - t.library) });
}

paintPlace();
// The sync button is known before the library is read, so it is there
// from the first frame rather than arriving with the clips.
paintSync();
// The library is read as soon as its place is known, beside the build's
// details rather than after them (1.2.0).
// A start that throws or never finishes doesn't leave "Opening your
// library" up for good (2026-12, the library loading forever after an
// update): it says so, keeps why in Report a problem, and offers to try
// again. A library already on screen is left as it is.
function openStuck(e) {
  if (e) console.error("Opening the library failed:", (e && e.stack) || e);
  const lib = $("library");
  let box = lib.querySelector(".lib-loading");
  if (loaded && !box) return;
  if (!box) { box = el("div", { class: "lib-loading wide", "data-key": "loading", role: "status" }); lib.replaceChildren(box); }
  box.classList.add("stuck");
  box.replaceChildren(...[
    el("p", { class: "lib-stuck-text" }, e ? t("Waypage couldn't open your library.") : t("Opening your library is taking longer than it should.")),
    e ? el("p", { class: "lib-stuck-why" }, String((e && e.message) || e).slice(0, 200)) : null,
    el("div", { class: "lib-stuck-acts" },
      el("button", { class: "btn-quiet", type: "button", onclick: () => location.reload() }, t("Try again")),
      el("button", { class: "btn-quiet", type: "button", onclick: () => openSettings(false, "report") }, t("Report a problem")))].filter(Boolean));
}
setTimeout(() => { if (!loaded) openStuck(null); }, 15000);
C.phoneBackup.look();
const firstIndex = C.store.ready.then(() => Promise.all([C.store.readIndex(), loadThumbs()])).then((got) => { startAt.library = performance.now(); return got; });
Promise.all([C.platform.ready, firstIndex]).then(([, [pages]]) => {
  // Google's sign-in window, back at this address only to hand over.
  if (C.drive.closing) {
    document.body.replaceChildren(el("p", { class: "drive-done" }, t("Google Drive is connected. You can close this window.")));
    return;
  }
  state.pages = Array.isArray(pages) ? pages : [];
  loaded = true;
  pruneReadingFor(state.pages);
  setTimeout(() => oneEach().then((n) => { if (n) toast(tn(n, "Removed a clip that was saved twice.", "Removed {n} clips that were saved twice.")); }), 1200);
  if (history.state && history.state.view) history.replaceState(null, "");
  paintPlace();
  noteStart();
  noteVersion();
  if (C.store.problem) setTimeout(() => toast(C.store.problem), 800);
  tidyOldFiles();
  loadUserFonts().catch(() => {});
  const share = C.platform.plugin("ShareTarget");
  if (share && share.addListener) share.addListener("shared", saveShared);
  saveShared();
  showWaiting();
  showFailed();
  setTimeout(saveWaiting, 1000);
  setTimeout(retryFailed, 2500);
  setTimeout(() => dailyCheck(false), 1500);
  setTimeout(() => checkFeeds(false), 3000);
  // Feeds followed before 0.28.4 are handed over once, with the ask.
  if (feeds.length && !load(FEEDS_ASKED_KEY, false)) { store(FEEDS_ASKED_KEY, true); askToNotify = true; }
  if (allFolders().some((n) => folderSource(folderPages(n)))) askChapterAlerts();
  watchFeeds();
  takeFeedNews();
  C.platform.feedChecks.onOpen(takeFeedNews);
  takeWidget();
  C.platform.widgets.onOpen(takeWidget);
  updateWidgets();
  noteCoversSoon();
  C.store.onIndex = () => { unsynced = true; syncSoon(); statsNamesSoon(); };
  setTimeout(statsNames, 2500);
  takeSetupLink();
  takeSend();
  setTimeout(healPictures, 4000);
  addEventListener("hashchange", takeSetupLink);
  setTimeout(() => syncNow(), 2000);
  setTimeout(fetchPictures, 3000);
  if (C.drive.resume === "connect") driveConnect(null);
  else if (C.drive.resume === "backup") driveBackUp(false);
  else setTimeout(driveDue, 8000);
  driveTakeBackground();
  paintSync();
  watchSoon(2500);
  document.addEventListener("visibilitychange", () => {
    // Going to another app (1.21.0): what's written is sent once it's on
    // disk. Before, it went only if a sync was already waiting, and a
    // place read just now usually wasn't one yet.
    if (document.hidden) {
      if (state.open) C.reader.settle();
      const writes = [flushIndex()];
      if (positionTimer) writes.push(savePositions());
      updateWidgets(true);
      Promise.all(writes).then(() => { C.phoneBackup.save(); if (unsynced || syncTimer) syncNow(); driveHandOver(); });
      return;
    }
    driveTakeBackground();
    takeFeedNews();
    takeWidget();
    syncSoon(1000);
    setTimeout(retryFailed, 2500);
    watchSoon(800);
    setTimeout(driveDue, 3000);
  });
}).catch(openStuck);
addEventListener("online", () => { saveWaiting(); retryFailed(); dailyCheck(false); checkFeeds(false); syncSoon(1000); fetchPictures(); });
setInterval(() => { if (!document.hidden) syncNow(); }, 5 * 6e4);
// Between those, a cheap look every minute (1.3.0): an unchanged library
// is a 304 GitHub doesn't count, so a device reading alongside catches
// up within the minute.
setInterval(async () => {
  if (document.hidden || !C.sync.on || C.sync.paused || C.sync.running || !navigator.onLine) return;
  let moved = false;
  try { moved = await C.sync.poll(); } catch (e) { moved = false; }
  if (moved) syncNow();
}, 6e4);
// Feeds are due every few hours; asked about while the app is open.
setInterval(() => checkFeeds(false), 15 * 6e4);

// ---- The app updating itself (from LifeLog's 0.179.0) ----
// A newer build is a newer APK on this repo's Releases, tagged
// app-v<APP_VERSION> by .github/workflows/android.yml, whose notes are
// that version's CHANGELOG.md section. Asked once per launch,
// unauthenticated: the Releases are public. The work lives in Settings'
// Updates section; the library's bar is only the nudge that leads there.
function isNewerVersion(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

// `upd`, the update's state, is in app.js: Downloads shows it (1.23.0).

function setUpd(change) {
  const was = upd.phase + upd.error;
  Object.assign(upd, change);
  paintUpdateBar();
  if (was !== upd.phase + upd.error || !("pct" in change)) {
    if (state.settings) renderSettings();
    if (state.section === "updates" && $("updatesSection")) $("updatesSection").replaceWith(updatesGroup());
    paintPreviews();
    paintNews();
    renderDownloads();
  } else {
    if (state.section === "updates" && $("updatesSection")) $("updatesSection").replaceWith(updatesGroup());
    paintTestProgress();
    paintNews();
    paintUpdateCard();
  }
}

async function checkForNewerApp(byHand) {
  const build = await C.platform.ready;
  if (!C.platform.native || !build || !build.repo) return;
  await restored;
  if (["checking", "downloading", "paused"].includes(upd.phase)) return;
  C.platform.clearOldUpdates(APP_VERSION, isNewerVersion);
  // A test build checks for a release only when its version is tapped
  // (Daniel's ask): on its own it says it's a test build, and Test builds
  // has Back to the release.
  if (C.platform.previewBranch && !byHand) { setUpd({ phase: "preview" }); return; }
  setUpd({ phase: "checking" });
  try {
    // keel's releases.js: a newer release, or with About → Unreleased
    // builds on (2026-11-18, Android only) the newest build of main, from
    // the site's unreleased/, never the Releases page. It's named by its
    // commit, and its tag "unreleased" sends View to About, not What's new.
    const build = C.platform.build || {};
    const got = await appReleases.check({ version: APP_VERSION, sha: build.sha, at: build.builtAt }, C.platform.android ? "android" : null);
    // A download started meanwhile (a test build's Install) keeps the state.
    if (upd.phase !== "checking") return;
    if (got && got.channel === "unreleased") {
      const short = got.sha.slice(0, 7);
      const latest = t("build {sha}", { sha: short });
      setUpd({ phase: upd.latest === latest && upd.apk ? "ready" : "available", latest, notes: "", tag: "unreleased", key: "unreleased-" + short, url: got.url });
    } else if (got) {
      setUpd({ phase: upd.latest === got.version && upd.apk ? "ready" : "available", latest: got.version, notes: got.notes, tag: null, key: null, url: null });
    } else setUpd({ phase: "current" });
  } catch (e) {
    if (upd.phase !== "checking") return;
    setUpd({ phase: "failed", error: t("Couldn't check. Try again when you're online.") });
  }
}

// Android downloads the APK with its progress, then opens the installer;
// if that's dismissed, Install reopens it from the same file. iOS installs
// nothing an app hands it: a sideloaded build is updated from AltStore or
// SideStore, so there it opens the release.
// The download is a card in Downloads (1.23.0), with Pause and Resume,
// and goes on with the app put away; a paused one picks up where it
// stopped, even after the app was closed.
let installWhenBack = false;
// Each download's number: one cancelled still ends later, and by then
// must not touch the next one's state.
let updRun = 0;
// The download last started, on this device: { latest, tag, key, url,
// ready }. So one that finished is still known as ready after Android
// closed the app, and one still going is joined (restoreUpdate).
const UPD_KEY = "waypage.update";
let updKept = load(UPD_KEY, null);
function keepUpd(ready) {
  updKept = ready == null ? null : { latest: upd.latest, tag: upd.tag, key: upd.key, url: upd.url, ready };
  store(UPD_KEY, updKept);
}
async function restoreUpdate() {
  await C.platform.ready;
  if (!C.platform.android || !updKept || typeof updKept.latest !== "string") return;
  await C.platform.clearOldUpdates(APP_VERSION);
  const { latest, tag, key, url } = updKept;
  const got = await C.platform.updateFile(key || latest);
  if (upd.phase !== "idle") return;
  const put = { latest, tag: tag || null, key: key || null, url: url || null };
  if (got && got.state === "running") { setUpd({ ...put, phase: "paused" }); startUpdate(); }
  else if (got && got.state === "ready") {
    setUpd({ ...put, phase: "ready", apk: got.uri, pct: 100 });
    keepUpd(true);
    if (await C.platform.openedToInstall()) install();
  } else if (!got || got.state !== "part") keepUpd(null);
}
const restored = restoreUpdate().catch(() => {});
async function startUpdate() {
  if (C.platform.ios) { C.platform.openOutside(upd.tag ? C.platform.releaseUrl(upd.tag) : C.platform.releasesUrl()); return; }
  if (upd.phase === "ready") return install();
  if (upd.phase === "downloading") { openDownloads(); return; }
  const resuming = upd.phase === "paused";
  const run = ++updRun;
  keepUpd(false);
  setUpd({ phase: "downloading", error: "" });
  if (!resuming && !state.downloads) toast(t("Downloading Waypage {latest}.", { latest: upd.latest }), t("Downloads"), () => openDownloads());
  let apk;
  try {
    apk = await C.platform.downloadUpdate(upd.key || upd.latest, (f, bytes, total) => { if (run === updRun) setUpd({ pct: Math.round(f * 100), bytes: bytes || 0, total: total || 0 }); }, "Waypage.apk", upd.url ? undefined : upd.tag || undefined, upd.url || null,
      { ready: t("Downloaded, tap to install"), failed: t("The download stopped"), text: t("Waypage {latest}", { latest: upd.latest }) });
  } catch (e) {
    if (run !== updRun) return;
    if (e && e.code === "PAUSED") { setUpd({ phase: "paused" }); return; }
    setUpd({ phase: "paused", error: t("The download stopped. Resume picks up where it was.") });
    return;
  }
  if (run !== updRun) return;
  if (!apk) {
    keepUpd(null);
    setUpd({ phase: "available" });
    C.platform.openOutside(upd.url || (upd.tag ? C.platform.releaseUrl(upd.tag) : C.platform.apkUrl()));
    return;
  }
  keepUpd(true);
  setUpd({ phase: "ready", apk, error: "", pct: 100 });
  // Android won't open the installer over another app: it opens when
  // Waypage is back.
  if (document.hidden) installWhenBack = true;
  else install();
}
function pauseUpdate() {
  if (upd.phase === "downloading") C.platform.pauseUpdate();
}
// Stops it at once, even one that is getting nothing, and deletes what
// came. An update is on offer again; after a test build or Back to the
// release, the update check has the state it had before.
function cancelUpdate() {
  if (!["downloading", "paused"].includes(upd.phase)) return;
  updRun++;
  C.platform.cancelUpdate(upd.key || upd.latest);
  keepUpd(null);
  const cleared = { pct: 0, bytes: 0, total: 0, apk: null, error: "" };
  if (!borrowed()) { setUpd({ ...cleared, phase: "available" }); return; }
  setUpd({ ...cleared, ...(updBefore || { phase: "idle", latest: null, notes: "", tag: null, key: null, url: null }) });
  updBefore = null;
  if (upd.phase === "idle") checkForNewerApp();
}
// Whether `upd` is lent to something picked on Test builds: a test build,
// or a release that isn't newer than this (Back to the release).
let updBefore = null;
const borrowed = () => !!upd.latest && upd.tag !== "unreleased" && (!!upd.tag || !isNewerVersion(upd.latest, APP_VERSION));
function borrowUpd(change) {
  if (upd.phase === "downloading") { toast(t("Another build is already downloading."), t("Downloads"), () => openDownloads()); return false; }
  if (!borrowed()) updBefore = { ...upd, phase: upd.phase === "checking" ? "idle" : upd.phase };
  Object.assign(upd, { phase: "available", url: null, notes: "", apk: null, error: "", pct: 0, bytes: 0, total: 0 }, change);
  startUpdate();
  return true;
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !installWhenBack) return;
  installWhenBack = false;
  if (upd.phase === "ready") install();
});

async function install() {
  try {
    await C.platform.openInstaller(upd.apk);
  } catch (e) {
    setUpd({ error: t("Couldn't open the installer. Try again.") });
  }
}

// The library's bar: a newer version is out (View opens What's new for
// it, with its Update), or this one just arrived (What's new). × puts it away.
let barDismissed = null;
function paintUpdateBar() {
  const bar = $("updateBar");
  const out = UPD_OUT.includes(upd.phase) && upd.latest;
  const fresh = !out && justUpdated;
  const key = out ? "out:" + upd.latest : fresh ? "new:" + APP_VERSION : null;
  if (!key || barDismissed === key) {
    bar.hidden = true;
    return;
  }
  $("updateText").textContent = out
    ? (upd.phase === "downloading" ? t("Downloading {latest} · {pct}%", { latest: upd.latest, pct: upd.pct }) : upd.phase === "paused" ? t("Paused: Waypage {latest} · {pct}%", { latest: upd.latest, pct: upd.pct })
      : upd.phase === "ready" ? t("Waypage {latest} is ready to install", { latest: upd.latest }) : t("Waypage {latest} is out", { latest: upd.latest }))
    : t("Updated to {APP_VERSION}", { APP_VERSION: APP_VERSION });
  const btn = $("updateBtn");
  btn.textContent = out ? t("View") : t("What's new");
  btn.onclick = () => (out && !upd.tag ? openNews(false, true) : out ? openSettings(false, "updates") : openNews());
  $("updateClose").onclick = () => {
    barDismissed = key;
    if (fresh) justUpdated = false;
    M.edgeOut(bar).then(() => { if (barDismissed === key) bar.hidden = true; });
  };
  if (bar.hidden) {
    bar.hidden = false;
    M.edgeIn(bar);
  }
}

// Shown once after an update arrives: the version seen last is kept, and
// a library that existed before this was kept counts as an update.
let justUpdated = false;
function noteVersion() {
  const seen = load(SEEN_KEY, null);
  justUpdated = seen ? isNewerVersion(APP_VERSION, seen) : state.pages.length > 0;
  store(SEEN_KEY, APP_VERSION);
  paintUpdateBar();
}

// Updates and About in one (0.30.2): the version is the button that
// checks for a newer one, then What's new.
function updatesGroup() {
  const list = el("div", { class: "group" });
  if (C.platform.native) {
    const out = UPD_OUT.includes(upd.phase);
    const preview = C.platform.previewBranch;
    const status = {
      idle: t("Tap to check for updates"), checking: t("Checking…"), current: preview ? t("No release is newer than this test build") : t("You have the latest version"),
      failed: upd.error, available: t("Waypage {version} is out", { version: upd.latest }),
      downloading: t("Downloading {version} · {pct}%", { version: upd.latest, pct: upd.pct }), paused: t("Paused at {pct}%", { pct: upd.pct }), ready: t("Waypage {version} is ready to install", { version: upd.latest }),
      preview: t("Test build of {branch}", { branch: preview }) + builtLine(C.platform.build),
    }[upd.phase];
    list.append(versionRow(t("Version {version}", { version: APP_VERSION }), status, out && !upd.tag ? () => openNews(false, true) : null));
    if (out && upd.error) list.append(el("div", { class: "row" }, el("span", { class: "row-label warn" }, upd.error)));
    if (C.platform.android && C.platform.build && C.platform.build.repo) {
      list.append(switchRow(t("Unreleased builds"), t("Every change once it's merged, before it's a release. This device only"), appReleases.channel() === "unreleased", (on) => {
        appReleases.setChannel(on ? "unreleased" : "release");
        if (!on && upd.tag === "unreleased" && !["downloading", "paused"].includes(upd.phase)) setUpd({ phase: "idle", latest: null, tag: null, key: null, url: null, apk: null });
        checkForNewerApp(true);
      }));
    }
    if (C.platform.build && C.platform.build.repo) {
      list.append(navRow(t("Test builds"), preview ? t("Back to the release is here") : t("Try a branch before it's released"), openPreviews));
    }
  } else {
    list.append(el("div", { class: "row" }, el("span", { class: "row-label" }, t("Version")), el("span", { class: "row-value" }, APP_VERSION)));
    if (webPreviews()) list.append(navRow(t("Test builds"), pv.web ? t("Test build: {previewName}", { previewName: previewName(pv.web) }) : t("Try a branch before it's released"), openPreviews));
  }
  list.append(navRow(t("Changelog"), null, () => openNews()));
  return el("section", { class: "settings-section", id: "updatesSection" }, list);
}

// The version row: tap to check. With a newer one out it's two buttons
// (Daniel's ask): the version opens What's new for it, Update fetches it.
function versionRow(label, status, open) {
  const out = UPD_OUT.includes(upd.phase);
  const busy = upd.phase === "checking";
  const text = [busy ? el("span", { class: "spinner", "aria-hidden": "true" }) : null,
    el("span", { class: "choice-text" },
      el("span", { class: "row-label" }, label),
      status ? el("span", { class: "choice-note" + (out ? " accent" : upd.phase === "failed" ? " warn" : ""), role: "status" }, status) : null)];
  if (!out) {
    const row = el("button", { class: "row update-row", type: "button", onclick: () => checkForNewerApp(true) }, ...text);
    row.disabled = busy;
    return row;
  }
  return el("div", { class: "row update-row out" },
    open ? el("button", { class: "update-text", type: "button", onclick: open }, ...text) : el("span", { class: "update-text" }, ...text),
    el("button", { class: "btn-small", type: "button", onclick: startUpdate }, upd.phase === "downloading" ? upd.pct + "%" : C.platform.ios ? t("Get it") : upd.phase === "ready" ? t("Install") : upd.phase === "paused" ? t("Resume") : t("Update")));
}

// What a newer release brings (1.50.0): What's new opened from the bar's
// View or About shows every version between this one and it, from that
// release's own CHANGELOG.md, or its release notes when that doesn't load.
const coming = { latest: null, entries: null };
function comingEntries() {
  const latest = upd.latest;
  if (coming.latest === latest) return coming.entries;
  coming.latest = latest;
  coming.entries = null;
  const fromNotes = () => {
    const body = String(upd.notes || "").split(/\n---\s*\n/)[0];
    const e = window.Keel.changelog.parse("## [" + latest + "]\n" + body);
    return e.length && e[0].sections.length ? e : [];
  };
  const repo = C.platform.build && C.platform.build.repo;
  (repo ? C.platform.fetchText("https://raw.githubusercontent.com/" + repo + "/app-v" + latest + "/CHANGELOG.md", { headers: { Accept: "text/plain" } })
    .then((r) => (r.status === 200 ? window.Keel.changelog.between(window.Keel.changelog.parse(r.text), APP_VERSION, latest) : []))
    : Promise.resolve([]))
    .catch(() => [])
    .then((list) => {
      if (coming.latest !== latest) return;
      coming.entries = list.length ? list : fromNotes();
      paintNews();
    });
  return null;
}

// ---- Test builds (1.48.0) ----
// A branch with an open pull request has its APK on the pre-release
// test-<branch> (android.yml and tools/test-build.sh remake it on
// every push; the iOS workflow adds the IPA). A pre-release is never
// GitHub's "latest", so the updater above never offers one; this screen
// lists them from the public releases list, no token, and installs one
// through the same download as an update. The release installs back over
// a preview because Android takes an equal version code, only not a
// lower one: a branch that raised APP_VERSION needs an uninstall first,
// and the row says so.
const pv = { phase: "idle", list: [], stable: null, error: "", web: null };
// In the browser (1.49.0) a preview is opened, not installed: sw.js
// serves the picked commit's files while the cache "waypage-preview"
// holds it. The release lookups are keel's (src/keel/releases.js).
// keel's list leaves the APK's size out, so it's read here as the same
// answer goes by.
const apkSizes = new Map();
async function releasesText(url, opts) {
  const res = await C.platform.fetchText(url, opts);
  if (res.status === 200 && url.includes("/releases?")) {
    try {
      for (const r of JSON.parse(res.text)) for (const a of r.assets || []) if (a.name === "Waypage.apk") apkSizes.set(r.tag_name, a.size);
    } catch (e) { /* the list says so itself */ }
  }
  return res;
}
const appReleases = window.Keel.releases.create({ name: "Waypage", fetchText: releasesText,
  repo: () => (C.platform.native ? (C.platform.build && C.platform.build.repo) || null : null) });
const webPreviews = () => !C.platform.native && appReleases.webReady;
const previewName = (p) => p.title || (p.pr ? "#" + p.pr : p.branch || "preview");
appReleases.running.then((p) => { pv.web = p; });
const builtLine = (b) => (b && b.builtAt ? ", " + t("built {when}", { when: whenText(new Date(b.builtAt).getTime()) }) : "");
function openPreviews() {
  openSection("previews", false, true);
  loadPreviews();
}
async function loadPreviews() {
  await C.platform.ready;
  if (!appReleases.repo() || pv.phase === "loading") return;
  pv.phase = "loading";
  pv.error = "";
  paintPreviews();
  const started = Date.now();
  try {
    Object.assign(pv, await appReleases.list());
    pv.phase = "loaded";
    pv.checkedAt = Date.now();
  } catch (e) {
    pv.phase = pv.checkedAt ? "loaded" : "failed";
    pv.error = t("Couldn't look for builds. Try again when you're online.");
  }
  // A check that answers at once still shows its spinner for a moment.
  await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - started))));
  paintPreviews();
}
function paintPreviews() {
  paintTestFoot();
  if (state.section === "previews" && $("previewsSection")) $("previewsSection").replaceWith(previewsSection());
}
// A preview (or the release, from Back to the release) being downloaded
// shows it on its row as About's version row does (1.50.0, Daniel's ask):
// the percent, Paused, Install, and a tap goes on with it.
const fetching = (tag) => ["downloading", "paused", "ready"].includes(upd.phase) && (upd.tag || null) === tag;
// "21 of 49 MB": the unit once, when both have the same.
function fetchedOf() {
  const done = formatSize(upd.bytes), total = formatSize(upd.total), unit = total.split(" ")[1];
  return t("{done} of {total}", { done: done.split(" ")[1] === unit ? done.split(" ")[0] : done, total });
}
const fetchNote = () => upd.error || { downloading: t("Downloading · {pct}%", { pct: upd.pct }) + (upd.total > 0 ? " · " + fetchedOf() : ""), paused: t("Paused at {pct}%", { pct: upd.pct }), ready: t("Downloaded, ready to install") }[upd.phase];
// The same download and installer as an update, under the preview's own
// name; on iPhone the pre-release's page opens, as the updater's does.
async function openWebPreview(p) {
  if (!(await appReleases.open(p))) toast(t("Couldn't open that build"));
}
function installPreview(p) {
  if (!C.platform.native) { if (p.sha) openWebPreview(p); return; }
  if (!p.apk && !C.platform.ios) { C.platform.openOutside(C.platform.releaseUrl(p.tag)); return; }
  borrowUpd({ latest: t("test build of {branch}", { branch: p.branch }), tag: p.tag, key: testKey(p) });
}
function backToRelease() {
  if (!C.platform.native) { appReleases.back(); return; }
  if (!pv.stable) return;
  borrowUpd({ latest: pv.stable, tag: null, key: null });
}
const testKey = (p) => p.tag + "-" + p.sha.slice(0, 7);
// Where test build `p` is: installed (or open in this browser), being
// fetched, or fetched earlier and ready.
function testState(p) {
  const sha = C.platform.native ? C.platform.build && C.platform.build.sha : pv.web && pv.web.sha;
  if (sha && p.sha.slice(0, 7) === String(sha).slice(0, 7)) return "installed";
  if (C.platform.native && fetching(p.tag) && upd.key === testKey(p)) return upd.phase;
  return updKept && updKept.ready && updKept.key === testKey(p) ? "ready" : "";
}
const testStart = (p) => (fetching(p.tag) && upd.key === testKey(p) ? startUpdate() : installPreview(p));
const testVerb = (st) => (st === "paused" ? t("Resume") : !C.platform.native ? t("Open") : C.platform.ios ? t("Get it") : t("Install"));
// The build's name and the arrow open its sheet; the button installs it.
// While it downloads the button is an X.
function testRow(p) {
  const st = testState(p);
  const higher = C.platform.native && !!pv.stable && !!p.version && isNewerVersion(p.version, pv.stable);
  const size = C.platform.android && apkSizes.get(p.tag);
  const note = st === "installed" ? [C.platform.native ? t("Installed") : t("Open now"), "ok"]
    : st === "ready" ? [t("Downloaded, ready to install"), "ok"]
      : st ? [fetchNote(), upd.error ? "warn" : "accent"]
        : [[p.at ? whenText(p.at) : p.branch, p.pr ? "#" + p.pr : "", size ? formatSize(size) : ""].filter(Boolean).join(" · "), ""];
  const open = () => openMenu("testBuild", p);
  const icon = (label, svg, onclick) => { const b = el("button", { class: "row-x", type: "button", "aria-label": label, onclick }); b.innerHTML = svg; return b; };
  return el("div", { class: "row update-row test-row" },
    el("button", { class: "update-text", type: "button", onclick: open },
      st === "downloading" ? el("span", { class: "spinner", "aria-hidden": "true" }) : null,
      el("span", { class: "choice-text" },
        el("span", { class: "row-label", dir: "auto" }, p.title),
        el("span", { class: "choice-note " + note[1], ...(st === "downloading" ? { "data-test-progress": "" } : {}) }, note[0]),
        higher ? el("span", { class: "choice-note warn" }, t("Needs an uninstall to go back")) : null)),
    st === "installed" ? null
      : st === "downloading" ? icon(t("Cancel the download"), TEST_X, cancelUpdate)
        : el("button", { class: "btn-small", type: "button", onclick: () => testStart(p) }, testVerb(st)),
    icon(t("About {x}", { x: p.title }), TEST_GO, open));
}
const TEST_X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const TEST_GO = '<svg class="test-go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
// The percent alone: the rows aren't drawn again many times a second,
// which would take the X away from under a finger.
function paintTestProgress() {
  for (const n of document.querySelectorAll("[data-test-progress]")) n.textContent = fetchNote();
}

// A test build's sheet: its version, what to test, with a box to tick for
// each expected result, and its download at the bottom. What to test is
// read from the pull request's description when the sheet opens
// (testnotes.js), so editing that is enough, with no new build.
const testBodies = new Map();
async function testNotesFor(p) {
  const had = testBodies.get(p.pr);
  if (had && Date.now() - had.at < 6e4) return had.notes;
  if (!/^\d+$/.test(p.pr)) return C.testNotes.parse("");
  try {
    const res = await C.platform.fetchText("https://api.github.com/repos/" + appReleases.repo() + "/pulls/" + p.pr, { headers: { Accept: "application/vnd.github+json" } });
    if (res.status !== 200) throw new Error("HTTP " + res.status);
    const notes = C.testNotes.parse(JSON.parse(res.text).body);
    testBodies.set(p.pr, { at: Date.now(), notes });
    return notes;
  } catch (e) {
    if (had) return had.notes;
    throw e;
  }
}
// The boxes ticked, on this device only, by build and commit: testing
// leaves the app and installs the build halfway, and a push makes a build
// to check anew. Ticks of builds no longer listed go.
const TICKS_KEY = "waypage.testTicks";
const tickAt = (p) => p.tag + "@" + p.sha;
const testTicks = (p) => { const l = (load(TICKS_KEY, null) || {})[tickAt(p)]; return Array.isArray(l) ? l : []; };
function setTick(p, id, on) {
  const all = load(TICKS_KEY, null) || {}, listed = new Set([p, ...pv.list].map(tickAt));
  const mine = testTicks(p).filter((x) => x !== id);
  if (on) mine.push(id);
  store(TICKS_KEY, { ...Object.fromEntries(Object.entries(all).filter(([k]) => listed.has(k))), [tickAt(p)]: mine });
}
const boldText = (s) => s.split("**").map((x, i, all) => (i % 2 && i + 1 < all.length ? el("strong", null, x) : x)).filter(Boolean);
function testSteps(p, notes) {
  const ticked = testTicks(p);
  return el("ol", { class: "test-steps", dir: "auto" }, ...notes.steps.map((s, i) => el("li", { class: "test-step" },
    el("span", { class: "test-num", "aria-hidden": "true" }, String(i + 1)),
    el("div", null,
      el("h3", null, s.title),
      s.actions.length ? el("ul", { class: "test-do" }, ...s.actions.map((a) => el("li", null, ...boldText(a)))) : null,
      ...s.expected.map((x) => {
        const id = s.title + "\n" + x;
        const input = el("input", { type: "checkbox", onchange: () => setTick(p, id, input.checked) });
        input.checked = ticked.includes(id);
        return el("label", { class: "test-check" }, input, el("span", { class: "test-box", "aria-hidden": "true" }, svgIcon("check", 16)), el("span", null, ...boldText(x)));
      })))));
}
function testSheet(p) {
  const what = el("div", { class: "test-what" });
  const say = (s, ...more) => fill(what, el("p", { class: "footnote", role: "status" }, s), ...more);
  const read = () => {
    say(t("Looking for what to test…"));
    testNotesFor(p).then((n) => {
      if (!n.text) return say(t("The pull request doesn't say what to test."));
      fill(what, el("h3", { class: "overline" }, n.listed ? t("What to test") : t("What it changes")),
        n.listed ? null : el("p", { class: "footnote" }, t("The pull request doesn't say what to test.")),
        n.intro ? el("p", { class: "test-intro", dir: "auto" }, n.intro) : null,
        n.steps.length ? testSteps(p, n) : el("p", { class: "test-text", dir: "auto" }, n.text));
    }, () => say(t("Couldn't load what to test. Try again when you're online."), el("button", { class: "btn-quiet", type: "button", onclick: read }, t("Try again"))));
  };
  read();
  return el("div", { class: "page-controls test-sheet" },
    el("div", { class: "menu-head" }, el("h2", { class: "menu-title", dir: "auto" }, p.title),
      el("p", { class: "meta" }, [p.version ? t("Version {version}", { version: p.version }) : "", p.at ? whenText(p.at) : "", p.pr ? "#" + p.pr : ""].filter(Boolean).join(" · "))),
    what, testFoot(p));
}
function testFoot(p) {
  const st = testState(p);
  const go = (label, act, cls = "btn-quiet") => el("button", { class: cls, type: "button", onclick: act }, label);
  return el("div", { class: "test-foot" }, ...(st === "installed" ? [el("p", { class: "test-here" }, C.platform.native ? t("Installed") : t("Open now"))]
    : st === "downloading" || st === "paused" ? [
      el("p", { class: "choice-note " + (upd.error ? "warn" : "accent"), ...(st === "downloading" ? { "data-test-progress": "" } : {}) }, fetchNote()),
      st === "paused" ? go(testVerb(st), startUpdate, "btn-primary") : go(t("Pause"), pauseUpdate), go(t("Cancel"), cancelUpdate, "btn-quiet danger")]
      : [go(testVerb(st), () => testStart(p), "btn-primary")]));
}
function paintTestFoot() {
  const foot = state.menu && state.menu.kind === "testBuild" && $("menuBody").querySelector(".test-foot");
  if (foot) foot.replaceWith(testFoot(state.menu.page));
}
function previewsSection() {
  const web = !C.platform.native;
  const here = web ? pv.web : C.platform.previewBranch;
  const rows = [];
  if (!pv.checkedAt && (pv.phase === "idle" || pv.phase === "loading")) {
    rows.push(el("div", { class: "row update-row" }, el("span", { class: "spinner", "aria-hidden": "true" }), el("span", { class: "row-label" }, t("Looking for builds…"))));
  } else if (pv.phase === "failed") {
    rows.push(el("button", { class: "row", type: "button", onclick: loadPreviews },
      el("span", { class: "choice-text" }, el("span", { class: "row-label warn" }, pv.error), el("span", { class: "choice-note" }, t("Tap to try again")))));
  } else if (!pv.list.length) {
    rows.push(el("div", { class: "row" }, el("span", { class: "row-label" }, t("No branch has a build right now"))));
  } else {
    for (const p of pv.list) rows.push(testRow(p));
  }
  if (here && web) {
    rows.push(el("button", { class: "row", type: "button", onclick: backToRelease },
      el("span", { class: "choice-text" }, el("span", { class: "row-label accent" }, t("Back to the release")),
        el("span", { class: "choice-note" }, t("The released Waypage opens again")))));
  } else if (here && pv.phase === "loaded") {
    const stuck = !!pv.stable && isNewerVersion(APP_VERSION, pv.stable);
    const going = fetching(null);
    const back = el("button", { class: "row update-row" + (going ? " out" : ""), type: "button", onclick: () => (going ? startUpdate() : backToRelease()) },
      going && upd.phase === "downloading" ? el("span", { class: "spinner", "aria-hidden": "true" }) : null,
      el("span", { class: "choice-text" },
        el("span", { class: "row-label accent" }, t("Back to the release")),
        going ? el("span", { class: "choice-note " + (upd.error ? "warn" : "accent"), ...(upd.phase === "downloading" ? { "data-test-progress": "" } : {}) }, fetchNote())
          : el("span", { class: "choice-note" + (stuck ? " warn" : "") }, stuck ? t("Uninstall Waypage first: this test build's {APP_VERSION} is above {stable}", { APP_VERSION: APP_VERSION, stable: pv.stable })
          : pv.stable ? t("Waypage {stable} installs over this test build", { stable: pv.stable }) : t("No release found"))),
      going && upd.phase !== "downloading" ? el("span", { class: "btn-small", "aria-hidden": "true" }, upd.phase === "ready" ? t("Install") : t("Resume")) : null);
    back.disabled = stuck || !pv.stable;
    rows.push(back);
  }
  const sec = section(t("Branches"), web
    ? t("A test build is a build of a pull request, before it's released. Open one and this browser runs it with the library you have; Back to the release, here or on the bar at the top, puts the released version back.")
    : t("A test build is a build of a pull request, before it's released. It installs over the Waypage you have and keeps your library. Back to the release puts the released version back, as long as the branch didn't raise the version number.{x}", { x: C.platform.ios ? t(" On iPhone, Get it opens the build's page; install it with AltStore or SideStore.") : "" }),
    el("div", { class: "group" }, ...rows),
    el("div", { class: "group" }, el("button", { class: "row update-row", type: "button", onclick: loadPreviews, disabled: pv.phase === "loading" ? "" : null },
      pv.phase === "loading" && pv.checkedAt ? el("span", { class: "spinner", "aria-hidden": "true" }) : null,
      el("span", { class: "choice-text" },
        el("span", { class: "row-label accent" }, pv.phase === "loading" && pv.checkedAt ? t("Checking…") : t("Check again")),
        pv.checkedAt && pv.phase !== "loading" ? el("span", { class: "choice-note" + (pv.error ? " warn" : ""), role: "status" }, pv.error || t("Checked {whenText}", { whenText: whenText(pv.checkedAt) })) : null))));
  sec.id = "previewsSection";
  return sec;
}
function previewsSections() { return [previewsSection()]; }

// ---- What's new ----
// CHANGELOG.md, bundled with the app, read into versions of headed lists.

function notesView(entries) {
  return entries.flatMap((e) => e.sections.map((sec) => el("div", { class: "news-section" },
    sec.title ? el("h4", { class: "news-kind" }, sec.title) : null,
    el("ul", { class: "news-list" }, ...sec.items.map((t) => el("li", null, t))))));
}

let changelog = null, changelogLoad = null;
function readChangelog() {
  if (!changelogLoad || (!changelog && changelogLoad.settled)) {
    const load = window.Keel.changelog.load("CHANGELOG.md?v=" + APP_VERSION)
      .then((entries) => (changelog = entries))
      .finally(() => { load.settled = true; });
    changelogLoad = load;
  }
  return changelogLoad;
}

function changelogView() {
  if (!changelog && !(changelogLoad && changelogLoad.settled)) return [el("p", { class: "meta" }, t("Loading…"))];
  // A build of main ships "## [Unreleased]" on top (keel's withPending):
  // what it has beyond its version, so the badge goes there.
  const have = window.Keel.changelog.mine(changelog, APP_VERSION);
  const mine = (e) => e === have;
  return changelog && changelog.length ? changelog.map((e) => el("section", { class: "news-entry" + (mine(e) ? " now" : "") },
    el("h2", { class: "news-version" }, e.version === "Unreleased" ? t("Not released yet") : e.version, mine(e) ? el("span", { class: "news-you" }, t("You have this")) : null),
    e.date ? el("p", { class: "meta" }, formatDay(e.date)) : null,
    ...notesView([e]))) : [el("p", { class: "empty-text" }, t("The list of changes didn't load."))];
}

// What's new for the version that's out, with its Update on top.
function aheadView() {
  const out = UPD_OUT.includes(upd.phase) && !upd.tag && upd.latest;
  if (!out) return [el("p", { class: "empty-text" }, t("You have the latest version."))];
  const entries = comingEntries();
  const status = { available: t("You have {version}", { version: APP_VERSION }), downloading: t("Downloading · {pct}%", { pct: upd.pct }), paused: t("Paused at {pct}%", { pct: upd.pct }), ready: t("Downloaded, ready to install") }[upd.phase];
  return [
    el("div", { class: "group update-card news-update" }, versionRow(t("Waypage {version}", { version: upd.latest }), upd.error || status)),
    ...(entries === null ? [el("p", { class: "meta" }, t("Loading…"))]
      : entries.length ? entries.map((e) => el("section", { class: "news-entry" },
        el("h2", { class: "news-version" }, e.version),
        e.date ? el("p", { class: "meta" }, formatDay(e.date)) : null,
        ...notesView([e])))
      : [el("p", { class: "empty-text" }, t("The list of changes didn't load. Changelog has it once you've updated."))])];
}

// On a big screen (after 1.51.0, Daniel's ask) the changelog and What's new
// are pages in Settings' window, beside its menu, like Credits; only a
// phone pushes them as a screen of their own.
const repaintChangelog = () => { if (state.section === "news") renderSection(); };
function newsSections() {
  if (!changelogLoad) readChangelog().then(repaintChangelog);
  return [el("section", { class: "settings-section news-page" }, ...changelogView())];
}
const aheadSections = () => [el("section", { class: "settings-section news-page" }, ...aheadView())];

async function openNews(fromHistory, ahead) {
  if (state.news) return;
  justUpdated = false;
  paintUpdateBar();
  if (wide.matches && !fromHistory) {
    const key = ahead ? "ahead" : "news";
    if (!ahead) readChangelog().then(repaintChangelog);
    if (state.section === key) return;
    if (state.settings) openSection(key, false, true);
    else openSettings(false, key);
    return;
  }
  state.news = ahead ? "ahead" : true;
  const over = state.settings ? "settings" : undefined;
  if (!fromHistory) history.pushState({ view: "news", ahead: ahead || undefined, over, section: state.section || undefined, reader: over && state.open ? state.open.id : undefined }, "");
  $("newsBody").replaceChildren(el("p", { class: "meta" }, t("Loading…")));
  $("newsBody").scrollTop = 0;
  pushScreen($("newsView")).then(() => $("newsBack").focus());
  if (ahead) { paintNews(); return; }
  await readChangelog();
  if (state.news !== true) return;
  $("newsBody").replaceChildren(...changelogView());
}

function paintNews() {
  if (state.section === "ahead") renderSection();
  if (state.news === "ahead") $("newsBody").replaceChildren(...aheadView());
}

function closeNews() {
  if (!state.news) return;
  state.news = false;
  popScreen($("newsView"));
}

function formatDay(iso) {
  const d = new Date(iso + "T12:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString(i18n.lang, { day: "numeric", month: "long", year: "numeric" });
}

checkForNewerApp();

if (!C.platform.native && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

C.linkFrom = linkFrom;
C.isNewerVersion = isNewerVersion;