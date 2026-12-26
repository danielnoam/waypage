// Waypage: the settings the phone's Google backup carries to a new phone,
// beside the library (2026-12, Android). Google's backup takes the library's
// own files (phoneBackup in keel.config.json) and one copy written here,
// never localStorage itself, where the sync token is.
//
// Every "waypage." key in localStorage is in one of the two lists below, and
// test/phonebackup.test.js fails for a new one in neither: a key goes to
// Google only because someone decided it should.
//
//   Waypage.phoneBackup.look()    a new install: is there a copy to put back?
//   Waypage.phoneBackup.save()    write the copy if it changed (app hidden)
//   Waypage.phoneBackup.forget()  delete it (App lock's Erase)
//
// On a new phone the copy is found a moment after the first start, handed to
// the next page load and put back before any other script reads a setting.
(function () {
  const C = (window.Waypage = window.Waypage || {});
  // A name ending in * is every key that starts so.
  const GOES = ("theme themeAuto readerTheme images feedImages saveOnData reading show seenVersion sort continue seriesApart tagRow animations layout "
    + "newChapters checkDaily exportKind exportHeads exportEdits aloudRate scrollRate aloudVoice deviceName dimPictures lang "
    + "aloudAll aloudBar aloudEngine aloudFootnotes aloudGoOn aloudKeepGoing aloudMark aloudMix aloudPace aloudPip aloudScreenOn aloudSkipEdges aloudVolume "
    + "anki.device anki.lastDeck anki.lastPack brightSide brightSwipe brightness chaptersGone chaptersKeep chaptersTranslate "
    + "collectionLook collectionNumbers collectionSort comicPullNext compress earlierCopies feeds feedsSeen hideFar holdHint ink inkMini inkOffered "
    + "later leftIn listShare listen markColor markNames marksColorMatch marksMatch noteLook notes pageDim pdfDark pinchText place readingFor readingSpan "
    + "saveSiteTags saveTagNew scrollButton sheetTab sideFolded sideFolds sideTop siteTagsHow spentLine stats statsDevice statsOthers statsSame "
    + "swipeClips tapPictures translateTo userFonts volumePages picturesHealed tidiedFiles "
    + "discover.bookAs discover.lvBook discover.pick.* discover.rrList discover.saveIn discover.showWiki discover.source discover.storyAs "
    + "abs abs.device abs.gone abs.lib abs.pick abs.sort catalogs catalogs.gone catalogs.pick webdav webdav.gone webdav.pick calibre.sort").split(" ");
  // Sync's account, token and what it last saw; the lock; sign-ins; folders
  // this phone was let into; what's downloaded or cached here; this phone's
  // own logs and what it couldn't save. feedsAsked and chaptersAsked stay so a new phone asks to notify.
  const STAYS = ("sync sync.* syncAbs syncActivity syncAnki syncBase syncCatalogs syncCovers syncFiles syncFilesData syncFilesGet syncOnData syncPictures "
    + "syncProgressFiles syncSent syncStats syncTranscripts syncWaiting syncWebdav lock lockTries signedIn drive driveAsk driveHand driveToken "
    + "calibre storagePlace watch watches library renamed phoneBackup bookMaps dicts extensions filter kokoroIn piperIn "
    + "discover.first.* discover.list discover.rr discover.wiki feedsAsked chaptersAsked failedSaves log penLog recordTimings startTimes testTicks update").split(" ");
  // The passwords and tokens inside a server's record.
  const SECRETS = { abs: ["token", "refresh"], catalogs: ["pass"], webdav: ["pass"] };

  const PRE = "waypage.", MARK = PRE + "phoneBackup", HANDED = PRE + "phoneBackupCopy";
  const inList = (list, name) => list.some((n) => (n.endsWith("*") ? name.startsWith(n.slice(0, -1)) : n === name));
  const goes = (key) => key.startsWith(PRE) && inList(GOES, key.slice(PRE.length)) && !inList(STAYS, key.slice(PRE.length));

  // A list of servers without its secrets, or null when it isn't a list.
  function plain(name, text) {
    try {
      const list = JSON.parse(text);
      if (!Array.isArray(list)) return null;
      return JSON.stringify(list.map((s) => { const o = { ...s }; for (const k of SECRETS[name]) if (k in o) o[k] = ""; return o; }));
    } catch (e) { return null; }
  }

  function copy() {
    const keys = {};
    for (const key of Object.keys(localStorage).sort()) {
      if (!goes(key)) continue;
      const name = key.slice(PRE.length), text = localStorage.getItem(key);
      const v = SECRETS[name] ? plain(name, text) : text;
      if (v !== null) keys[key] = v;
    }
    return { v: 1, keys };
  }

  function putBack(doc) {
    for (const [key, v] of Object.entries((doc && doc.keys) || {})) {
      if (!goes(key) || typeof v !== "string") continue;
      try { localStorage.setItem(key, v); } catch (e) { /* storage full: that one keeps its default */ }
    }
  }

  // This runs in <head>, before anything reads a setting (the theme and the
  // language included).
  try {
    const handed = sessionStorage.getItem(HANDED);
    if (handed) {
      sessionStorage.removeItem(HANDED);
      putBack(JSON.parse(handed));
      localStorage.setItem(MARK, "1");
    }
  } catch (e) { /* no storage, or not a copy */ }

  let made = null;
  const B = () => made || (made = window.Keel.phoneBackup.create({ key: MARK, read: copy }));

  // The first page has read its defaults by now and may write them on its
  // way out, so the copy is put back by the page after it.
  async function look() {
    const doc = await B().find();
    if (!doc) return;
    try { sessionStorage.setItem(HANDED, JSON.stringify(doc)); } catch (e) { putBack(doc); B().done(); }
    location.reload();
  }
  C.phoneBackup = { look, save: () => B().save(), forget: () => B().forget(), GOES, STAYS, SECRETS };
})();
