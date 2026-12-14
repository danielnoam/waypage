// Waypage: the library kept in step between devices through a private
// GitHub repo (0.30.0), the way LifeLog syncs (its src/storage.js).
//
// The repo holds library.json, every page's index entry with tags,
// collections, favourites and where the reader is, and pages/<id>.html,
// each page's text. Pictures never go: a page's HTML goes up with its
// pictures marked missing, and the other device downloads its own from
// the original links, as Links, Previews or Full images like the page
// was saved (Daniel, 5 Oct 2026).
//
// Two devices changing the library at once are merged against the last
// library both saw (the base), field by field, so neither writes over the
// other; a stale write (409) is merged again and retried, never forced.
(function () {
  const C = window.Waypage;
  const API = "https://api.github.com";
  const CFG_KEY = "waypage.sync";        // { owner, repo, branch, token, sha, at, links, paused }
  const BASE_KEY = "waypage.syncBase";   // the library.json last written or read
  const WAIT_KEY = "waypage.syncWaiting"; // ids whose text hasn't come down yet
  const SENT_KEY = "waypage.syncSent";   // pages sent before library.json was (1.13.0)
  const QUIET_KEY = "waypage.syncQuiet"; // the print of where the last sync that changed nothing started (2026-12)
  const REPO = "waypage-data";
  const OLD_REPO = "carryon-data"; // Carry-on's name for it, before 1.0.0
  const COVERS_KEY = "waypage.syncCovers"; // picked covers this device knows are on GitHub
  const STATS_KEY = "waypage.syncStats"; // { device: sha of its stats file as last read, _sent: what this device last wrote }
  const ANKI_KEY = "waypage.syncAnki"; // { decks, cards: sha as last seen; log: { device: sha }; sent: hash of what GitHub has of decks, cards, log }
  const TR_KEY = "waypage.syncTranscripts"; // { fingerprint: { sha: as last seen, sent: hash of what GitHub has } }
  const ACT_KEY = "waypage.syncActivity"; // { sig } of the reading activity this device last wrote
  const ACT_PATH = "activity/reading.json";
  const DAY = 24 * 3600 * 1000;
  // The files a note keeps on GitHub beside its page: notes/<id>/<name>.
  const NOTE_FILE = /^(note\.json|ink\.json|base\.pdf|img-[a-z0-9]{1,40}\.txt)$/;
  // A note's PDF goes up whole through the Contents API, which takes 100 MB at most.
  const NOTE_BASE_MAX = 50 * 1024 * 1024;
  const LOCAL = /^images\//;
  const KEEP_DELETED = 90 * 24 * 3600 * 1000;
  const BIN_DAYS = 30;

  // Fields that are this device's own: its pictures, their sizes, and a
  // collection's cover (each device finds its own).
  const DEVICE = ["thumb", "thumbAt", "bytes", "imageBytes", "missing", "cover", "coverFrom"];
  // Fields that come with the page's text, so the copy saved last wins
  // them all together.
  const CONTENT = ["url", "title", "site", "byline", "licence", "savedAt", "minutes", "lang", "dir", "mode", "images",
    "comic", "manga", "volume", "next", "prev", "requested", "series", "source", "file", "cut", "archived", "editedAt", "note", "published"];
  // Every field an index entry can carry through a backup or sync
  // (backup.cleanMeta); anything else on a page stays on its device.
  const SYNCED = new Set(["id", "url", "title", "site", "byline", "licence", "savedAt", "minutes", "lang", "dir", "mode", "images",
    "at", "finished", "readAt", "readOn", "placeAt", "spot", "comic", "manga", "volume", "turn", "next", "prev", "requested", "tags", "folder", "folderAt", "folderNo", "source", "series", "fav", "favAt", "folderFav", "folderFavAt", "coverPick", "statusPick", "folderNoStatus", "file", "marks", "ink", "inkAt", "cut", "archived", "editedAt", "note", "published",
    "noShare", "folderNoShare", "folderTagNew", "folderSeries", "folderIn", "movedAt", "live", "filter", "filterAt", "folderFilter", "folderFilterAt"]);
  // Where the reader is, which goes with whichever device moved it last:
  // placeAt (1.30.2), or readAt on entries from before it. Opening a clip
  // stamps readAt alone, so a device that opened one at an older place
  // no longer sends that place everywhere.
  const PLACE = ["at", "finished", "placeAt", "spot"];
  const placeTime = (p) => p.placeAt || p.readAt || 0;
  const FOLDER = ["folder", "folderAt", "folderNo", "folderFav", "folderFavAt", "folderSeries", "folderIn", "folderFilter", "folderFilterAt", "movedAt"];
  // Which copy of a page's text this is: when it was saved, or edited
  // since in Edit clips (1.22.0), so an edit goes up like a save again.
  const ver = (p) => Math.max(p.savedAt || 0, p.editedAt || 0);
  // Where you got to in a clip, from the library entry another device
  // wrote, onto this device's own copy of a different version (1.39.1).
  // The spot names a paragraph of the other version's text, so a place
  // that came over goes by its fraction.
  const READING = ["at", "finished", "readAt", "readOn", "placeAt"];
  function placeOnly(have, m, sameText) {
    const next = { ...have };
    for (const k of READING) { if (m[k] === undefined) delete next[k]; else next[k] = m[k]; }
    if (sameText) { if (m.spot === undefined) delete next.spot; else next.spot = m.spot; }
    else if (placeTime(m) !== placeTime(have)) delete next.spot;
    return READING.some((k) => next[k] !== have[k]) || next.spot !== have.spot ? next : null;
  }

  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* not kept */ } };
  let cfg = load(CFG_KEY, null);

  // ---- Merging (pure, tested in test/sync.test.js) ----

  const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  // Two entries alike whatever order their fields came in. One built from
  // GitHub's copy never stringified like the one here, so every sync took
  // every clip for changed: the whole library written and drawn again
  // twice, 3 to 4 s of a phone's time with 2,500 clips (2026-12).
  const alike = (a, b) => {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]));
  };
  // A sync of a big library is a few long steps (a copy of every page,
  // the merge, the comparison); a tap between them is answered (1.2.0).
  const breathe = () => new Promise((go) => setTimeout(go, 0));
  const share = (p) => { const o = { ...p }; for (const k of DEVICE) delete o[k]; return o; };
  // A clip's address without its fragment or trailing slash: how two
  // copies of a page are told to be the same page.
  const urlKey = (u) => (u ? u.split("#")[0].replace(/\/$/, "") : "");
  const sameUrl = (a, b) => !!(a && b && urlKey(a) === urlKey(b));

  // ---- The merge on a worker (1.2.1) ----
  // A big library's merge (every page cleaned as GitHub holds it, the
  // three-way merge, the comparison) ran on the main thread, between
  // yields. On a worker it never holds a tap; where there is no worker
  // (a test, an old browser) it runs here as before.
  const SELF = typeof document !== "undefined" && document.currentScript ? document.currentScript.src : "";
  let worker = null, seq = 0;
  const jobs = new Map();
  function helper() {
    if (worker || worker === false) return worker;
    try {
      if (typeof Worker === "undefined" || !SELF) { worker = false; return worker; }
      worker = new Worker(SELF.replace(/sync\.js(\?[^#]*)?$/, "sync-worker.js$1"));
      worker.onmessage = (e) => {
        const got = e.data || {};
        const job = jobs.get(got.id);
        if (!job) return;
        jobs.delete(got.id);
        if (got.error) job.reject(new Error(got.error)); else job.resolve(got);
      };
      worker.onerror = () => {
        for (const job of jobs.values()) job.reject(new Error("worker"));
        jobs.clear();
        try { worker.terminate(); } catch (e) { /* gone */ }
        worker = false;
      };
    } catch (e) { worker = false; }
    return worker;
  }
  function ask(msg) {
    const w = helper();
    if (!w) return null;
    return new Promise((resolve, reject) => {
      const id = ++seq;
      jobs.set(id, { resolve, reject });
      try { w.postMessage({ ...msg, id }); } catch (e) { jobs.delete(id); worker.onerror(); reject(e); }
    });
  }
  // The merge, on the worker when there is one.
  async function mergeOff(before, base, remote, waiting, feeds, feedsSeen, now, sameUrlFn, urlKeyFn) {
    const here = () => {
      const view = before.map((p) => share(C.backup.cleanMeta(p, p.id) || p));
      const remoteDoc = remote ? clean(remote) : null;
      return { merged: merge(base, { pages: view, waiting, feeds, feedsSeen }, remoteDoc, now, sameUrlFn, urlKeyFn), remoteDoc };
    };
    // The worker merges with sync's own address rule; any other stays here.
    if (sameUrlFn !== sameUrl || urlKeyFn !== urlKey) return here();
    const off = ask({ op: "merge", before, base, remote, waiting, feeds, feedsSeen, now });
    if (!off) return here();
    try { return await off; } catch (e) { return here(); }
  }
  async function sameOff(a, b) {
    const off = ask({ op: "same", a, b });
    if (!off) return same(a, b);
    try { return (await off).same; } catch (e) { return same(a, b); }
  }

  // Tags: what both have, and what either added; a tag either removed goes.
  function mergeTags(b, l, r) {
    const key = (t) => String(t).toLowerCase();
    const B = new Set((b || []).map(key)), L = new Map((l || []).map((t) => [key(t), t])), R = new Map((r || []).map((t) => [key(t), t]));
    const out = [];
    for (const [k, t] of L) if (R.has(k) || !B.has(k)) out.push(t);
    for (const [k, t] of R) if (!L.has(k) && !B.has(k)) out.push(t);
    return out;
  }

  // Highlights (1.7.0), by id like tags: what either added stays, what
  // either removed goes, and one changed on both keeps the later change.
  function mergeById(b, l, r) {
    const B = new Set((b || []).map((m) => m.id)), L = new Map((l || []).map((m) => [m.id, m])), R = new Map((r || []).map((m) => [m.id, m]));
    const out = [];
    for (const [id, m] of L) {
      if (R.has(id)) out.push((R.get(id).at || 0) > (m.at || 0) ? R.get(id) : m);
      else if (!B.has(id)) out.push(m);
    }
    for (const [id, m] of R) if (!L.has(id) && !B.has(id)) out.push(m);
    return out;
  }
  function mergeMarks(b, l, r) {
    return mergeById(b, l, r).sort((x, y) => (x.page ? 1 : 0) - (y.page ? 1 : 0) || (x.page ? x.page - y.page : x.block - y.block) || x.start - y.start);
  }

  // Drawings (2026-11), stroke by stroke, like highlights: what either
  // drew stays, what either erased goes, and one moved on one side takes
  // that move. A stroke over two blocks has a copy on each (ink.js placeOn),
  // so a stroke is known by its id and its block. { "<block>": [stroke] }.
  function mergeInk(b, l, r) {
    const flat = (o) => {
      const m = new Map();
      for (const [k, list] of Object.entries(o && typeof o === "object" ? o : {})) for (const s of Array.isArray(list) ? list : []) if (s && s.id) m.set(s.id + "@" + k, { k, s });
      return m;
    };
    const B = flat(b), L = flat(l), R = flat(r), out = {};
    const add = (x) => (out[x.k] = out[x.k] || []).push(x.s);
    const eq = (x, y) => JSON.stringify(x.s) === JSON.stringify(y.s);
    for (const [id, x] of L) {
      if (R.has(id)) add(!B.has(id) || !eq(B.get(id), x) || eq(x, R.get(id)) ? x : R.get(id));
      else if (!B.has(id)) add(x);
    }
    for (const [id, x] of R) if (!L.has(id) && !B.has(id)) add(x);
    return Object.keys(out).length ? out : undefined;
  }
  // An audiobook's listening (2026-11).
  const fixKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  // Both sides changed it: the place from the one listened last, fixes
  // from both (the newer of two for the same words), bookmarks from both,
  // the rest from the side that changed last.
  function mergeListen(b, l, r) {
    if (!l || !r) return l || r;
    const newer = (r.tAt || 0) > (l.tAt || 0) ? r : l;
    const out = { ...newer };
    const fixes = new Map();
    for (const f of [...(l.fixes || []), ...(r.fixes || [])]) {
      const k = fixKey(f.from);
      const was = fixes.get(k);
      if (!was || (f.at || 0) > (was.at || 0)) fixes.set(k, f);
    }
    // A fix taken away on one side since the base stays away.
    const base = new Set(((b && b.fixes) || []).map((f) => fixKey(f.from)));
    for (const side of [l, r]) {
      const has = new Set((side.fixes || []).map((f) => fixKey(f.from)));
      for (const k of base) if (!has.has(k)) fixes.delete(k);
    }
    if (fixes.size) out.fixes = [...fixes.values()]; else delete out.fixes;
    // Bookmarks like highlights: what either added stays, what either removed goes.
    const marks = mergeById(b && b.bookmarks, l.bookmarks, r.bookmarks).sort((x, y) => x.t - y.t);
    if (marks.length) out.bookmarks = marks; else delete out.bookmarks;
    return out;
  }

  // One page changed on both sides since the base.
  function mergeEntry(b, l, r) {
    b = b || {};
    const out = {};
    const keys = new Set([...Object.keys(l), ...Object.keys(r)]);
    const pick = (k) => (same(l[k], r[k]) || !same(l[k], b[k]) ? l[k] : r[k]);
    const contentFrom = ver(r) > ver(l) ? r : l;
    const readFrom = (r.readAt || 0) > (l.readAt || 0) ? r : l;
    const placeFrom = placeTime(r) > placeTime(l) ? r : l;
    const filterFrom = (r.filterAt || 0) > (l.filterAt || 0) ? r : l;
    const seriesFilterFrom = (r.folderFilterAt || 0) > (l.folderFilterAt || 0) ? r : l;
    // A side whose text is still the base's changed only what's around it
    // (a rename, Archived): that change stays when the other side's text
    // wins, rather than riding back with the text.
    const contentOther = contentFrom === r ? l : r;
    const untouched = b.id && ver(contentOther) === ver(b);
    // Moved to two different collections: the later move, with what goes
    // with being in it (movedAt, 2026-11; folderAt is its order there).
    const moved = (l.movedAt || r.movedAt) && !same(l.folder, r.folder) && !same(l.folder, b.folder) && !same(r.folder, b.folder);
    const folderFrom = moved ? ((r.movedAt || 0) > (l.movedAt || 0) ? r : l) : null;
    for (const k of keys) {
      if (folderFrom && FOLDER.includes(k)) { out[k] = folderFrom[k]; continue; }
      if (CONTENT.includes(k)) out[k] = ver(l) === ver(r) ? pick(k)
        : untouched && !same(contentOther[k], b[k]) && same(contentFrom[k], b[k]) ? contentOther[k] : contentFrom[k];
      else if (k === "readOn" || k === "readAt") out[k] = readFrom[k];
      // A clip's filter words (2026-12) go with the time they were last changed.
      else if (k === "filter" || k === "filterAt") out[k] = filterFrom[k];
      // A series' filter list (2026-12) the same way, by its own time.
      else if (k === "folderFilter" || k === "folderFilterAt") out[k] = seriesFilterFrom[k];
      // Where you are goes with the side read last (1.21.0). Three ways
      // only when both were read at the same time: a library that went
      // back (an older copy on disk) read as a change made here, and sent
      // the old place everywhere.
      else if (PLACE.includes(k)) out[k] = placeTime(l) !== placeTime(r) ? placeFrom[k]
        : same(l[k], r[k]) ? l[k] : same(l[k], b[k]) ? r[k] : same(r[k], b[k]) ? l[k] : placeFrom[k];
      else if (k === "tags") out[k] = mergeTags(b.tags, l.tags, r.tags);
      else if (k === "marks") out[k] = mergeMarks(b.marks, l.marks, r.marks);
      else if (k === "ink" || k === "pages") out[k] = mergeInk(b[k], l[k], r[k]);
      else if (k === "inkAt") out[k] = Math.max(l.inkAt || 0, r.inkAt || 0) || undefined;
      else if (k === "listen") out[k] = same(l[k], r[k]) ? l[k] : mergeListen(b.listen, l.listen, r.listen);
      else out[k] = pick(k);
    }
    // Neither side has the clip's filter, nor the time it changed, but the
    // base had it: an older release wrote over it and this device lost its
    // copy too. A real change always stamps filterAt, so the base's stays.
    if (!("filterAt" in l) && !("filterAt" in r) && b.filter && b.filterAt) { out.filter = b.filter; out.filterAt = b.filterAt; }
    if (!("folderFilterAt" in l) && !("folderFilterAt" in r) && b.folderFilter && b.folderFilterAt && out.folder === b.folder) { out.folderFilter = b.folderFilter; out.folderFilterAt = b.folderFilterAt; }
    for (const k of Object.keys(out)) if (out[k] === undefined || ((k === "tags" || k === "marks") && !out[k].length)) delete out[k];
    // A favourite's time goes with the mark.
    if (!out.fav) delete out.favAt;
    if (!out.folderFav) delete out.folderFavAt;
    return out;
  }

  // Files read from outside (2026-11) never sync themselves, but what's
  // yours on them does: where you are, highlights, tags, collection and
  // favourite, in library.json's outside map keyed by the file's
  // fingerprint (files.js), so they land only on a device with the same
  // file. `ids` are the file's clip ids on every device, so its reading
  // stats add up as one. Drawings go too: `ink` by block, and `pages`,
  // a printed PDF's drawn pages, which live beside the clip (store.readInk)
  // and so come in on the copies outsidePages makes.
  const OUTSIDE = ["at", "finished", "readAt", "readOn", "placeAt", "spot", "turn", "tags", "folder", "folderAt", "folderNo", "fav", "favAt", "folderFav", "folderFavAt", "marks", "listen", "ink", "inkAt", "noShare", "folderNoShare", "folderTagNew", "folderSeries", "folderIn", "movedAt"];
  const FP = /^[0-9a-f]{32}$/;
  const OUT_MAX = 2000;
  // This device's outside files as entries: one a fingerprint, the copy
  // read last when the same file is here twice.
  function outsideOf(pages) {
    const out = {};
    for (const p of pages || []) {
      const fp = p && p.link && p.file && p.file.fp;
      if (!fp || !FP.test(fp)) continue;
      const o = { name: (p.file.name || "").slice(0, 200), ids: [p.id] };
      for (const k of OUTSIDE) if (p[k] !== undefined && p[k] !== false && !(Array.isArray(p[k]) && !p[k].length)) o[k] = p[k];
      if (p.pages) o.pages = p.pages;
      const was = out[fp];
      if (was) { o.ids = [...new Set(was.ids.concat(p.id))]; if (placeTime(was) > placeTime(o)) { out[fp] = { ...was, ids: o.ids }; continue; } }
      out[fp] = o;
    }
    return out;
  }
  // Three ways, like a clip's entry. A file this device doesn't have
  // stays as GitHub has it: it comes back with the file.
  function mergeOutside(b, l, r) {
    b = b || {}; l = l || {}; r = r || {};
    const out = {};
    for (const fp of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const x = l[fp], y = r[fp];
      if (x && y) {
        const o = same(x, y) ? { ...x } : mergeEntry(b[fp], x, y);
        o.ids = [...new Set((y.ids || []).concat(x.ids || []))].slice(-20);
        o.name = x.name || y.name || "";
        out[fp] = o;
      } else out[fp] = x || y;
    }
    const keys = Object.keys(out);
    if (keys.length > OUT_MAX) keys.sort((a, c) => placeTime(out[c]) - placeTime(out[a])).slice(OUT_MAX).forEach((k) => delete out[k]);
    return out;
  }
  // The outside map as read from a file: anything else is dropped.
  function cleanOutside(o) {
    const out = {};
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    for (const [fp, v] of Object.entries(o).slice(0, OUT_MAX)) {
      if (!FP.test(fp) || !v || typeof v !== "object") continue;
      const m = C.backup.cleanMeta({ ...v, file: { name: "f.txt", kind: "txt", ext: "txt", size: 0 }, url: "" }, "x");
      if (!m) continue;
      const x = { name: typeof v.name === "string" ? v.name.slice(0, 200) : "", ids: (Array.isArray(v.ids) ? v.ids : []).filter((i) => typeof i === "string" && /^[a-z0-9]{4,24}$/.test(i)).slice(-20) };
      for (const k of OUTSIDE) if (v[k] !== undefined && m[k] !== undefined && m[k] !== false && !(Array.isArray(m[k]) && !m[k].length)) x[k] = m[k];
      const pages = C.backup.cleanInk(v.pages);
      if (pages) x.pages = pages;
      out[fp] = x;
    }
    return out;
  }
  // An outside file here with what the entry says, or null when nothing
  // changes.
  function outsideOnto(p, o) {
    const next = { ...p };
    for (const k of OUTSIDE) { if (o[k] === undefined) delete next[k]; else next[k] = o[k]; }
    if (next.finished === undefined && p.finished === false) next.finished = false;
    return OUTSIDE.some((k) => !same(next[k], p[k])) ? next : null;
  }

  // Two copies of one address, saved separately on two devices: the one
  // saved last stays, with the other's tags, favourite and reading.
  // `key(url)` names the address a page is known by, so a library of
  // hundreds is one pass (1.2.0); without one each page is compared with
  // every other through `same`.
  function oneCopyEach(pages, deleted, now, same, key) {
    const kept = [];
    const at = key ? new Map() : null;
    for (const p of pages) {
      let i;
      // A note has no address: two of them are not two copies of one page.
      if (p.note) { kept.push(p); continue; }
      if (at) { const k = key(p.url); i = at.has(k) ? at.get(k) : -1; if (i < 0) at.set(k, kept.length); }
      else i = kept.findIndex((x) => same(x.url, p.url));
      if (i < 0) { kept.push(p); continue; }
      const [win, lose] = ver(p) > ver(kept[i]) ? [{ ...p }, kept[i]] : [{ ...kept[i] }, p];
      const tags = mergeTags([], win.tags, lose.tags);
      if (tags.length) win.tags = tags;
      const marks = mergeMarks([], win.marks, lose.marks);
      if (marks.length) win.marks = marks;
      const ink = mergeInk({}, win.ink, lose.ink);
      if (ink) win.ink = ink;
      if (lose.fav && !win.fav) { win.fav = true; win.favAt = lose.favAt; }
      const moveOver = (ks) => { for (const k of ks) { if (lose[k] === undefined) delete win[k]; else win[k] = lose[k]; } };
      if (placeTime(lose) > placeTime(win)) moveOver(PLACE);
      if ((lose.readAt || 0) > (win.readAt || 0)) moveOver(["readAt", "readOn"]);
      if (!win.folder && lose.folder) {
        win.folder = lose.folder; win.folderAt = lose.folderAt;
        if (lose.folderNo !== undefined) win.folderNo = lose.folderNo;
        if (lose.folderFav) { win.folderFav = true; win.folderFavAt = lose.folderFavAt; }
        if (lose.folderSeries) { win.folderSeries = true; if (lose.folderIn) win.folderIn = lose.folderIn; }
      }
      kept[i] = win;
      deleted[lose.id] = now;
    }
    return kept;
  }

  // Followed feeds (0.30.1): what's followed and how, never the posts,
  // which each device checks for itself. Keyed by the feed's address.
  const FEED = ["url", "title", "link", "icon", "mode", "images", "folder", "days", "addedAt"];
  const feedShare = (f) => { const o = {}; for (const k of FEED) if (f[k] != null && f[k] !== "") o[k] = f[k]; return o; };
  // An unfollow is kept like a deleted page; following the same address
  // again later (a newer addedAt) brings it back.
  function mergeFeeds(base, local, remote, gone, now) {
    const B = new Map((base || []).map((f) => [f.url, f]));
    const L = new Map((local || []).map((f) => [f.url, feedShare(f)]));
    const R = new Map((remote || []).map((f) => [f.url, f]));
    for (const u of B.keys()) if (!L.has(u)) gone[u] = gone[u] || now;
    if (remote) for (const u of B.keys()) if (!R.has(u) && !gone[u]) gone[u] = now;
    const out = [];
    for (const u of new Set([...L.keys(), ...R.keys()])) {
      const l = L.get(u), r = R.get(u);
      const newest = Math.max((l && l.addedAt) || 0, (r && r.addedAt) || 0);
      if (gone[u] && newest > gone[u] && !B.has(u)) delete gone[u];
      if (gone[u]) continue;
      if (l && r) {
        const b = B.get(u) || {}, f = {};
        for (const k of FEED) { const v = same(l[k], r[k]) || !same(l[k], b[k]) ? l[k] : r[k]; if (v !== undefined) f[k] = v; }
        out.push(f);
      } else out.push(l || r);
    }
    for (const [u, at] of Object.entries(gone)) if (now - at > KEEP_DELETED) delete gone[u];
    return out.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0) || (a.url < b.url ? -1 : 1));
  }

  // Work put into a page since the base, which a delete elsewhere mustn't
  // take: its text edited, a highlight or a stroke that's new. Reading on
  // or a tag doesn't count.
  function addedSince(b, p) {
    if (ver(p) > ver(b)) return true;
    const had = new Set((b.marks || []).map((m) => m.id));
    if ((p.marks || []).some((m) => !had.has(m.id))) return true;
    const strokes = (o) => Object.values(o && typeof o === "object" ? o : {}).flatMap((l) => (Array.isArray(l) ? l : []).map((s) => s && s.id));
    const drawn = new Set(strokes(b.ink));
    return strokes(p.ink).some((s) => s && !drawn.has(s));
  }

  // base, local and remote are library files ({ pages, deleted, files });
  // base and remote may be null (never synced, nothing on GitHub yet).
  // Resolves to the merged file. `same(a, b)` says two addresses are one
  // page.
  function merge(base, local, remote, now = Date.now(), sameUrl = (a, b) => a === b, urlKey) {
    const B = new Map(((base && base.pages) || []).map((p) => [p.id, p]));
    const L = new Map(local.pages.map((p) => [p.id, share(p)]));
    const R = new Map(((remote && remote.pages) || []).map((p) => [p.id, p]));
    const deleted = { ...((remote && remote.deleted) || {}) };
    for (const [id, at] of Object.entries((base && base.deleted) || {})) if (!deleted[id]) deleted[id] = at;
    // Gone from here since the base: deleted on this device.
    for (const id of B.keys()) if (!L.has(id) && !(local.waiting || []).includes(id)) deleted[id] = deleted[id] || now;
    // Gone from GitHub since the base, without a tombstone: deleted there.
    if (remote) for (const id of B.keys()) if (!R.has(id) && !deleted[id]) deleted[id] = now;
    // Restored from a backup after it was deleted (1.46.0): the restore
    // is the newer choice, here and on every other device.
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const back = Math.max((L.get(id) || {}).back || 0, (R.get(id) || {}).back || 0);
      if (deleted[id] && back > deleted[id]) delete deleted[id];
    }
    // Highlighted, drawn on or edited on one device while another deleted
    // it (2026-11): the newer work wins over the delete, everywhere.
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      if (deleted[id] && B.has(id) && [L.get(id), R.get(id)].some((p) => p && addedSince(B.get(id), p))) delete deleted[id];
    }
    const pages = [];
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      if (deleted[id]) continue;
      const l = L.get(id), r = R.get(id);
      if (l && r) pages.push(same(l, r) ? l : mergeEntry(B.get(id), l, r));
      else if (l) pages.push(l);
      else pages.push(r);
    }
    for (const [id, at] of Object.entries(deleted)) if (now - at > KEEP_DELETED) delete deleted[id];
    const out = oneCopyEach(pages, deleted, now, sameUrl, urlKey).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0) || (a.id < b.id ? -1 : 1));
    const files = {};
    const fromRemote = (remote && remote.files) || {};
    for (const p of out) if (fromRemote[p.id]) files[p.id] = fromRemote[p.id];
    const doc = { format: 1, pages: out, deleted, files };
    // A device from before 0.30.1 sends no feeds: they stay as they were.
    if (local.feeds) {
      const gone = { ...((remote && remote.feedsGone) || {}) };
      for (const [u, at] of Object.entries((base && base.feedsGone) || {})) if (!gone[u]) gone[u] = at;
      doc.feeds = mergeFeeds(base && base.feeds, local.feeds, remote && remote.feeds, gone, now);
      doc.feedsGone = gone;
    } else if (remote && remote.feeds) { doc.feeds = remote.feeds; doc.feedsGone = remote.feedsGone || {}; }
    // When Feeds was last looked at on any device (0.30.10), so a post seen
    // on one isn't counted new on another. The latest wins.
    const seen = Math.max(local.feedsSeen || 0, (remote && remote.feedsSeen) || 0);
    if (seen) doc.feedsSeen = seen;
    return doc;
  }

  // ---- GitHub ----

  // The requests themselves come from keel (src/keel/github.js), shared
  // with LifeLog; what's in the repo and how it merges stay here.
  // Every call that writes to GitHub is counted, so a sync can tell
  // whether it changed anything there.
  let sends = 0;
  const counted = (url, opts) => { if (opts && opts.method && opts.method !== "GET") sends++; return globalThis.fetch(url, opts); };
  const gh = () => window.Keel.github.client(() => cfg, { fetch: counted });
  const contents = (path) => API + "/repos/" + cfg.owner + "/" + cfg.repo + "/contents/" + path;

  class SyncError extends Error {}
  // Paused part way (0.30.4): what was done so far stays, the rest waits.
  class Paused extends Error {}
  const halt = () => { if (cfg && cfg.paused) throw new Paused(); };
  // Waypage's words for what went wrong; the status stays on the error.
  function word(e) {
    if (!e || !e.kind || e instanceof SyncError) return e;
    const w = new SyncError(e.kind === "offline" ? t("You're offline. Sync tries again when you're back online.")
      : e.status === 401 ? t("GitHub didn't accept the token. Make a new one and connect again.")
      : e.kind === "ratelimit" ? t("GitHub asked Waypage to slow down. Sync tries again in a few minutes.")
      : e.status === 403 || e.status === 404 ? t("The token can't reach the {repo} repo. Give it Contents: Read and write on that repo.", { repo: REPO })
      : e.kind === "server" ? t("GitHub isn't answering right now. Sync tries again later.")
      : t("GitHub said: {what}", { what: e.detail || e.status }));
    w.status = e.status;
    return w;
  }
  const worded = (p) => p.catch((e) => { throw word(e); });
  async function fail(r) {
    let text = "";
    try { text = await r.text(); } catch (e) { /* none */ }
    return word(window.Keel.github.httpError(r.status, text, r));
  }
  // A Response from anywhere in the API (`opts.body` an object).
  const call = (url, opts) => worded(gh().request(url, opts));

  // ---- Sync format (2026-11) ----
  // The format of what's on GitHub, bumped ONLY by a change an older
  // release can't sync with without losing something (library.json
  // stopping a part, a file read another way), never by an ordinary
  // release. library.json says the highest format any device wrote into
  // it (`format`) and the release that wrote it (`app`). A device whose
  // FORMAT is lower stops before sending anything and asks: Update, or
  // Sync anyway (`anyway`, until the app restarts). Its writes never
  // lower the number. A release from before this guard knows none of it.
  // Format 2 (2026-12): word filters. A release from before them drops
  // every filter as it writes, so a library that carries any (the global
  // list or a clip's own) says 2 and stops it; one with none stays 1, so
  // nobody who never filters is asked to update. `needed` is the format a
  // library calls for, never above what this release knows.
  // Format 3 (2026-12, Daniel's word): library.json no longer carries
  // progress (`lean`), which lives only in the progress files. A release
  // from before them stops seeing other devices' places, so every library
  // this release writes without them says 3.
  const FORMAT = 3;
  const hasFilter = (doc) => !!doc && ((doc.filter && ((doc.filter.words || []).length || (doc.filter.cuts || []).length))
    || (doc.pages || []).some((p) => p && (p.filter || p.folderFilter)));
  const needed = (doc, leaned) => Math.min(FORMAT, leaned ? 3 : hasFilter(doc) ? 2 : 1);
  const formatOf = (doc) => (doc && Number.isInteger(doc.format) && doc.format > 0 ? doc.format : 1);
  class TooOld extends SyncError {}
  let anyway = 0;
  function gate(doc) {
    const need = formatOf(doc);
    if (need <= FORMAT || anyway >= need) return;
    const e = new TooOld(t("Your synced library needs a newer Waypage. Update to sync."));
    e.need = need;
    e.app = doc && typeof doc.app === "string" ? doc.app.slice(0, 20) : "";
    throw e;
  }
  // ---- Many clips missing here (2026-12) ----
  // A library read as empty (an unreadable library.json after an update,
  // 1.74.0) looked to the merge like every clip deleted on this device, and
  // the sync began deleting them from GitHub and so from every device. Now
  // a sync where a big share of what this device last synced is missing
  // here, and GitHub still has it, stops before anything goes up and asks:
  // get them back from GitHub (`restore`: they leave the base, so the merge
  // reads them as new there), or delete them everywhere (`dropMissing`,
  // for the next run only).
  class Missing extends SyncError {}
  let dropOk = 0;
  const tooManyMissing = (n, of) => n >= 100 || (n >= 10 && n * 4 >= of);
  function guardMissing(baseDoc, before, waiting, remoteDoc, merged, ours) {
    if (!baseDoc || !remoteDoc) return;
    const base = (baseDoc.pages || []).filter(ours);
    const here = new Set(before.map((p) => p.id)), there = new Set(remoteDoc.pages.map((p) => p.id));
    const ids = base.map((p) => p.id).filter((id) => !here.has(id) && !waiting.includes(id) && there.has(id) && merged.deleted[id]);
    if (!tooManyMissing(ids.length, base.length)) return;
    if (dropOk && dropOk >= ids.length) { dropOk = 0; return; }
    const e = new Missing(t("Sync stopped: {n} clips are missing on this device.", { n: ids.length }));
    e.ids = ids;
    e.here = here.size;
    throw e;
  }
  function restoreMissing(ids) {
    const gone = new Set(ids || []);
    const b = load(BASE_KEY, null);
    if (!b || !gone.size) return;
    b.pages = (b.pages || []).filter((p) => !gone.has(p.id));
    keep(BASE_KEY, b);
    keep(QUIET_KEY, null);
  }

  function stamp(doc, raw, leaned) {
    const had = formatOf(raw);
    const out = { ...doc, format: Math.max(needed(doc, leaned), had) };
    const by = FORMAT >= had ? C.version : raw && raw.app;
    if (typeof by === "string" && by) out.app = by.slice(0, 20); else delete out.app;
    return out;
  }

  // library.json as last read or written here (2026-11), asked for again
  // with its ETag: an unchanged library is a 304 with no body. Before,
  // every sync (at least every 5 minutes while open, and after every
  // pause in reading) downloaded the whole file, a few MB with a big
  // library. One past 1 MB whose sha is the one written here isn't
  // fetched again either.
  let lib = null; // { at: owner/repo, etag, sha, text }
  const libAt = () => cfg.owner + "/" + cfg.repo;
  async function readLibrary() {
    const had = lib && lib.at === libAt() ? lib : null;
    const r = await call(contents("library.json"), { accept: "application/vnd.github.object+json", etag: had && had.etag });
    if (r.status === 304 && had) return had;
    if (r.status === 404) { lib = null; return null; }
    if (!r.ok) throw await fail(r);
    const j = await r.json();
    const b64 = j.content || (had && had.sha === j.sha ? null : j.size ? await worded(gh().blob(j.sha)) : "");
    const text = b64 == null ? had.text : b64 ? window.Keel.github.b64decode(b64) : "";
    lib = { at: libAt(), etag: (r.headers && r.headers.get && r.headers.get("ETag")) || "", sha: j.sha, text };
    return lib;
  }
  async function readLibraryJson() {
    const f = await readLibrary();
    return f && f.text ? { data: JSON.parse(f.text), sha: f.sha } : null;
  }
  async function writeLibrary(text, sha, message) {
    const next = await write("library.json", text, sha, message);
    lib = { at: libAt(), etag: "", sha: next, text };
    return next;
  }

  // ---- Progress in its own files (2026-11, alone since 2026-12) ----
  // The part taken out of library.json (ARCHITECTURE.md, "Sync's files"):
  // where you are in each clip (at, finished, readAt, readOn, placeAt,
  // spot, and v, the text version a spot names), where you are listening
  // (listen: t, tAt, dur), both by clip id or `fp:<fingerprint>` for a
  // file read from outside, and `seen`, when Feeds was last looked at.
  // Two kinds of file in progress/, the same shape:
  // - sharedplaces.json, every place, written by any device when it folds
  //   (`fold`): its own file has grown past FOLD_AT, or library.json still
  //   carries places (one written before format 3, or by an older release
  //   with Sync anyway). Named like a device's file, so a release from
  //   1.72.0 to 1.76.0 reads it as one and keeps every place.
  // - <device>.json, each device writing only its own: the places newer
  //   than sharedplaces.json, so reading on sends a few KB.
  // library.json carries none of it since format 3 (Daniel, 2026-12-12):
  // a device that can't read the files doesn't sync clips (a merge against
  // a library with no places would wipe this device's). Read and written
  // only where the device has an id (stats.js); without one, library.json
  // carries them as before, and the next device that has one folds them.
  const PLACES_KEY = "waypage.syncProgressFiles"; // { etag, list: { device: sha }, got: { device: file }, sent }
  const SHARED = "sharedplaces";
  const FOLD_AT = 40;
  const PLACE_KEYS = READING.concat("spot");
  const LISTEN_KEYS = ["t", "tAt", "dur"];
  const placesDevice = () => (C.stats && /^[a-z0-9]{12}$/.test(C.stats.device || "") && C.stats.device !== SHARED ? C.stats.device : null);
  const listenTime = (p) => (p && p.listen && p.listen.tAt) || 0;
  const hasReading = (p) => PLACE_KEYS.some((k) => p[k] !== undefined);
  const hasListen = (p) => !!p.listen && LISTEN_KEYS.some((k) => p.listen[k] !== undefined);
  const hasPlace = (p) => !!p && (hasReading(p) || hasListen(p));
  const placeEntry = (p) => {
    const o = { v: ver(p) };
    for (const k of PLACE_KEYS) if (p[k] !== undefined) o[k] = p[k];
    if (hasListen(p)) { o.listen = {}; for (const k of LISTEN_KEYS) if (p.listen[k] !== undefined) o.listen[k] = p.listen[k]; }
    return o;
  };
  // An entry or page without its progress.
  const bare = (p) => {
    if (!hasPlace(p)) return p;
    const o = { ...p };
    for (const k of PLACE_KEYS) delete o[k];
    if (o.listen) { o.listen = { ...o.listen }; for (const k of LISTEN_KEYS) delete o.listen[k]; if (!Object.keys(o.listen).length) delete o.listen; }
    return o;
  };
  // A library as library.json holds it from format 3: no progress.
  function lean(doc) {
    if (!doc) return doc;
    const out = { ...doc, pages: doc.pages.map(bare) };
    if (doc.outside) { out.outside = {}; for (const [fp, o] of Object.entries(doc.outside)) out.outside[fp] = bare(o); }
    delete out.feedsSeen;
    return out;
  }
  // Whether a library still carries any progress.
  const carries = (doc) => !!doc && (!!doc.feedsSeen || (doc.pages || []).some(hasPlace) || Object.values(doc.outside || {}).some(hasPlace));
  // Every place a library has, { places, seen }.
  function placesOf(doc) {
    const places = {};
    for (const p of doc.pages) if (hasPlace(p)) places[p.id] = placeEntry(p);
    for (const [fp, o] of Object.entries(doc.outside || {})) if (hasPlace(o)) places["fp:" + fp] = placeEntry(o);
    return { places, seen: doc.feedsSeen || 0 };
  }
  // A file as read: { places, seen }; anything else is dropped.
  const progressFile = (d) => ({ places: (d && d.places && typeof d.places === "object" && !Array.isArray(d.places)) ? d.places : {}, seen: d && typeof d.seen === "number" ? d.seen : 0 });
  // Every progress file, each read again only when its sha moved.
  async function readPlaces() {
    const known = load(PLACES_KEY, {}) || {};
    known.list = known.list || {};
    known.got = known.got || {};
    const r = await call(contents("progress") + "?ref=" + encodeURIComponent(cfg.branch), { etag: known.etag });
    if (r.status !== 304) {
      if (r.status === 404) { known.list = {}; known.got = {}; delete known.etag; }
      else if (!r.ok) throw await fail(r);
      else {
        const list = {};
        const got = await r.json();
        for (const f of Array.isArray(got) ? got : []) {
          const m = /^([a-z0-9]{12})\.json$/.exec((f && f.name) || "");
          if (m) list[m[1]] = f.sha;
        }
        for (const [d, sha] of Object.entries(list)) {
          if (known.list[d] === sha && known.got[d]) continue;
          halt();
          const f = await readJson("progress/" + d + ".json").catch((e) => { if (e instanceof Paused || !(e instanceof SyntaxError)) throw e; return null; });
          known.got[d] = progressFile(f && f.data);
        }
        for (const d of Object.keys(known.got)) if (!list[d]) delete known.got[d];
        known.list = list;
        known.etag = (r.headers && r.headers.get && r.headers.get("ETag")) || "";
      }
    }
    keep(PLACES_KEY, known);
    return known;
  }
  // Whether entry `e` says something newer than `p` (an entry or a page).
  const newer = (e, p) => !p || placeTime(e) > placeTime(p) || (hasReading(e) && !hasReading(p)) || listenTime(e) > listenTime(p) || (hasListen(e) && !hasListen(p));
  // One entry onto a page or an outside entry: the place moved last wins,
  // as in mergeEntry, a spot only onto the same version of the text; the
  // listening place heard last wins, as in mergeListen. A page with no
  // place at all (library.json since format 3) takes any.
  function entryOnto(p, e, outside) {
    let next = p;
    if (placeTime(e) > placeTime(p) || (hasReading(e) && !hasReading(p))) {
      next = { ...p };
      for (const k of READING) { if (e[k] === undefined) delete next[k]; else next[k] = e[k]; }
      if (e.spot !== undefined && (outside || e.v === ver(next))) next.spot = e.spot; else delete next.spot;
    }
    if (e.listen && (listenTime(e) > listenTime(p) || (hasListen(e) && !hasListen(p)))) {
      next = next === p ? { ...p } : next;
      next.listen = { ...(p.listen || {}) };
      for (const k of LISTEN_KEYS) { if (e.listen[k] === undefined) delete next.listen[k]; else next.listen[k] = e.listen[k]; }
    }
    return next;
  }
  // Every progress file onto library.json as GitHub has it, the shared
  // one first.
  function placesOver(data, known) {
    const pages = data.pages.slice();
    const by = new Map(pages.map((p, i) => [p.id, i]));
    const outside = data.outside ? { ...data.outside } : null;
    let seen = data.feedsSeen || 0;
    const got = known.got || {};
    const files = (got[SHARED] ? [got[SHARED]] : []).concat(Object.entries(got).filter(([d]) => d !== SHARED).map(([, f]) => f));
    for (const f of files) {
      const file = progressFile(f);
      seen = Math.max(seen, file.seen);
      for (const [id, e] of Object.entries(file.places)) {
        if (!e || typeof e !== "object") continue;
        if (id.startsWith("fp:")) { const fp = id.slice(3); if (outside && outside[fp]) outside[fp] = entryOnto(outside[fp], e, true); continue; }
        const i = by.get(id);
        if (i != null) pages[i] = entryOnto(pages[i], e, false);
      }
    }
    const out = { ...data, pages };
    if (outside) out.outside = outside;
    if (seen) out.feedsSeen = seen;
    return out;
  }
  // The places `doc` has that GitHub's (`theirs`, files and all) doesn't.
  function placesChanged(doc, theirs) {
    const out = {};
    const by = new Map(((theirs && theirs.pages) || []).map((p) => [p.id, p]));
    for (const p of doc.pages) if (hasPlace(p) && !same(placeEntry(p), by.has(p.id) ? placeEntry(by.get(p.id)) : null)) out[p.id] = placeEntry(p);
    const b = (theirs && theirs.outside) || {};
    for (const [fp, o] of Object.entries(doc.outside || {})) if (hasPlace(o) && !same(placeEntry(o), b[fp] ? placeEntry(b[fp]) : null)) out["fp:" + fp] = placeEntry(o);
    return out;
  }
  // Every place `doc` has into sharedplaces.json; one another device
  // folded meanwhile is taken in, the newer of each.
  async function foldPlaces(doc, known) {
    const all = placesOf(doc);
    let places = all.places, seen = all.seen;
    for (let tries = 0; ; tries++) {
      const file = { v: 1, places };
      if (seen) file.seen = seen;
      const now = progressFile(known.got[SHARED]);
      if (known.list[SHARED] && same(now.places, places) && now.seen === seen) return;
      halt();
      try {
        known.list[SHARED] = await write("progress/" + SHARED + ".json", JSON.stringify(file), known.list[SHARED] || null, "Progress: all " + Object.keys(places).length);
        known.got[SHARED] = file;
        delete known.etag;
        keep(PLACES_KEY, known);
        return;
      } catch (e) {
        if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
        const f = await readJson("progress/" + SHARED + ".json");
        const theirs = progressFile(f && f.data);
        known.list[SHARED] = f && f.sha;
        places = { ...places };
        for (const [id, e2] of Object.entries(theirs.places)) {
          if (doc.deleted && doc.deleted[id]) continue;
          if (!places[id] || newer(e2, places[id])) places[id] = e2;
        }
        seen = Math.max(seen, theirs.seen);
      }
    }
  }
  // This device's file: what it had and what's new here, less what
  // sharedplaces.json says by now; folded into it when there's a lot,
  // or when library.json (`raw`) still carries places.
  async function sendPlaces(doc, theirs, raw, known) {
    const dev = placesDevice();
    const had = progressFile((known.got || {})[dev]);
    const shared = progressFile((known.got || {})[SHARED]);
    const all = placesOf(doc);
    const fresh = placesChanged(doc, theirs);
    let places = {};
    for (const [id, e] of Object.entries({ ...had.places, ...fresh })) if (all.places[id] && newer(e, shared.places[id])) places[id] = all.places[id];
    let seen = Math.max(had.seen, all.seen);
    if (carries(raw) || Object.keys(places).length > FOLD_AT) {
      await foldPlaces(doc, known);
      places = {};
      seen = 0;
    }
    const file = { v: 1, places };
    if (seen > progressFile(known.got[SHARED]).seen) file.seen = seen;
    if (!known.list[dev] && !Object.keys(places).length && !file.seen) return;
    const text = JSON.stringify(file);
    const h = hashOf(text);
    if (known.sent === h && known.list[dev]) return;
    halt();
    known.list[dev] = await put("progress/" + dev + ".json", text, known.list[dev] || null, "Progress: " + Object.keys(places).length);
    known.got[dev] = file;
    known.sent = h;
    // The listing moved with this write; read it again next time.
    delete known.etag;
    keep(PLACES_KEY, known);
  }

  // A look at the library on GitHub without a sync (1.3.0): for the
  // furthest-read check when a clip opens, and for the poll while the app
  // is in front. Shares the copy above, so an unchanged library is a 304
  // that GitHub doesn't count against the rate limit.
  // Resolves to { pages, text, changed } or null when there is none.
  let peeked = null;
  async function peek() {
    if (!cfg || cfg.paused) return null;
    const f = await readLibrary();
    if (!f || !f.text) { peeked = null; return null; }
    let changed = false;
    if (!peeked || peeked.sha !== f.sha) {
      let data;
      try { data = JSON.parse(f.text); } catch (e) { return null; }
      peeked = { sha: f.sha, pages: data && Array.isArray(data.pages) ? data.pages : [], text: f.text };
      changed = true;
    }
    // Where you are is in the progress files (format 3).
    let pages = peeked.pages;
    if (placesDevice()) try { pages = placesOver({ pages }, await readPlaces()).pages; } catch (e) { /* the library alone */ }
    return { ...peeked, pages, changed };
  }
  // Whether the library on GitHub differs from what this device last
  // synced; cheap when nothing moved.
  async function poll() {
    const got = await peek();
    if (!got) return false;
    let baseText = null;
    try { baseText = localStorage.getItem(BASE_KEY); } catch (e) { baseText = null; }
    return got.text !== baseText;
  }

  // { data, sha } or null. Files past 1 MB come as a blob (keel).
  async function readJson(path, ref) {
    const f = await worded(gh().getFile(path, { ref }));
    if (!f || !f.text) return null;
    return { data: JSON.parse(f.text), sha: f.sha };
  }
  async function readBytes(path, ref) {
    const b = await worded(gh().getRaw(path, { ref, as: "bytes" }));
    if (!b) throw word(window.Keel.github.httpError(404, ""));
    return b;
  }
  const readText = (path, ref) => worded(gh().getRaw(path, { ref }));
  const write = (path, text, sha, message, bytes) => worded(gh().putFile(path, { text, bytes, sha, message }));
  // Writes a file whether or not this device knew its sha: one already
  // there under another is written over.
  async function put(path, text, sha, message, bytes) {
    return (await worded(gh().saveFile(path, { text, bytes, sha, message, tries: 1 }))).sha;
  }
  const remove = (path, sha) => worded(gh().removeFile(path, sha));

  // ---- Sending in batches (1.15.0) ----
  // A first sync sent each clip with its own Contents PUT, each its own
  // commit, one after another. Now up to BATCH clips' text goes inline in
  // one tree, then one commit and one move of the branch. A branch that
  // moved meanwhile (another device synced) gets the tree and commit made
  // again on its new head; pictures already sent as blobs stay sent.
  const BATCH = 50;
  const BATCH_BYTES = 8 * 1024 * 1024;
  const utf8 = (t) => new TextEncoder().encode(t);
  const blobSha = (bytes) => window.Keel.github.blobSha(bytes);
  async function git(path, opts) {
    return worded(gh().json((opts && opts.method) || "GET", "git/" + path, opts && opts.body ? JSON.parse(opts.body) : undefined));
  }
  // files: [{ path, text } | { path, sha }], sha null removing it.
  const commitFiles = (files, message) => worded(gh().commitFiles(files, message, { beforeTry: halt }));
  // Sends `list` ([{ p, html, packs, was }]) a batch at a time; `sent(p,
  // file)` is told of each page once its batch is on GitHub.
  async function sendBatches(list, sent, onProgress, total, from) {
    let i = 0;
    while (i < list.length) {
      const batch = [];
      let bytes = 0;
      while (i < list.length && batch.length < BATCH && (!batch.length || bytes + list[i].text.length < BATCH_BYTES)) {
        batch.push(list[i]);
        bytes += list[i].text.length;
        i++;
      }
      const files = [];
      for (const b of batch) {
        b.packShas = [];
        for (const [k, bytes] of b.packs.entries()) {
          halt();
          const blob = await git("blobs", { method: "POST", body: JSON.stringify({ content: C.store.toBase64(bytes), encoding: "base64" }) });
          b.packShas.push(blob.sha);
          files.push({ path: "pages/" + b.p.id + "/pack-" + k, sha: blob.sha });
        }
        for (const [k] of ((b.was && b.was.packs) || []).entries()) if (k >= b.packs.length) files.push({ path: "pages/" + b.p.id + "/pack-" + k, sha: null });
        // Where the WebView has no SHA-1 of its own, the text goes as a blob
        // too, which says its sha.
        if (globalThis.crypto && crypto.subtle) {
          b.sha = await blobSha(utf8(b.text));
          files.push({ path: "pages/" + b.p.id + ".html", text: b.text });
        } else {
          halt();
          b.sha = (await git("blobs", { method: "POST", body: JSON.stringify({ content: b.text, encoding: "utf-8" }) })).sha;
          files.push({ path: "pages/" + b.p.id + ".html", sha: b.sha });
        }
      }
      await commitFiles(files, batch.length === 1 ? "Page: " + batch[0].p.title.slice(0, 60) : "Pages: " + batch.length + " clips");
      for (const b of batch) sent(b);
      if (onProgress) onProgress({ stage: "up", done: from + i, total });
    }
  }

  // Connecting: whose token it is, and the repo, made private if missing.
  // ---- Setting up (0.30.1) ----

  // The repo is made first, private (1.29.1), so the token can be for it
  // alone: a token for All repositories that could also make and rename
  // repos reached everything on the account, this app's own code too.
  // GitHub's page for a new key, filled in: a fine-grained token that never
  // expires (sync shouldn't stop in a month) that writes the repo
  // (Contents). Which repo it reaches can't be filled in, so the steps say
  // to pick it.
  const NEW_REPO_URL = "https://github.com/new?name=" + REPO + "&visibility=private&description=Waypage%27s+library";
  const KEY_URL = "https://github.com/settings/personal-access-tokens/new?name=Waypage+sync" +
    "&description=Keeps+Waypage%27s+library+in+step+through+a+private+repo+called+" + REPO +
    "&expires_in=none&contents=write";
  const PUBLIC_REPO = t("Your {repo} repo is public, so anyone could read your library. Sync is stopped until you make it private on GitHub, in the repo's Settings.", { repo: REPO });
  // Another device joins from a link to the web copy with the token after
  // the # (which a browser never sends to the server), as LifeLog's setup
  // link does; the app takes the same link from a QR code or pasted.
  const tokenIn = (text) => {
    const m = /[#&]t=([^&\s]+)/.exec(String(text || ""));
    try { return m ? decodeURIComponent(m[1]) : null; } catch (e) { return null; }
  };
  const setupLink = (base) => (cfg ? base + "#t=" + encodeURIComponent(cfg.token) : null);

  async function connect(token) {
    const was = cfg;
    cfg = { token: String(tokenIn(token) || token || "").trim(), repo: REPO, branch: "main" };
    try {
      if (!cfg.token) throw new SyncError(t("Paste the token first."));
      cfg.owner = await worded(gh().me());
      let repo = await call(API + "/repos/" + cfg.owner + "/" + REPO);
      if (repo.status === 404) repo = await adoptOld();
      if (repo.ok) {
        const j = await repo.json();
        if (j.private === false) throw new SyncError(PUBLIC_REPO);
        cfg.branch = j.default_branch || "main";
        cfg.repo = j.name || cfg.repo;
      }
      else if (repo.status === 404) {
        let made;
        try { made = await gh().createRepo(REPO, "Waypage's library"); }
        catch (e) { throw new SyncError(t("Waypage can't find your {REPO} repo. Make it in step 2, then make the token with only that repo picked.", { REPO: REPO })); }
        cfg.branch = made.default_branch || "main";
      } else throw await fail(repo);
      if (was && was.links) cfg.links = true;
      cfg.scoped = true;
      keep(CFG_KEY, cfg);
      keep(BASE_KEY, null);
      keep(QUIET_KEY, null);
      keep(WAIT_KEY, null);
      keep(SENT_KEY, null);
      return cfg.owner + "/" + cfg.repo;
    } catch (e) {
      cfg = was;
      throw e;
    }
  }
  function disconnect() {
    cfg = null;
    lib = peeked = null;
    keep(CFG_KEY, null);
    keep(BASE_KEY, null);
    keep(QUIET_KEY, null);
    keep(WAIT_KEY, null);
    keep(SENT_KEY, null);
    keep(STATS_KEY, null);
    keep(ACT_KEY, null);
    for (const x of extLists()) keep(x.sync.key, null);
    keep(TR_KEY, null);
  }

  // ---- A page's text going up and coming down ----

  // A clip made from a file of your own has no links to fetch its
  // pictures from again, so they go up with it, as long as they come to
  // less than this (0.32.0; 20 MB until 1.1.0). Since 1.1.0 they go in
  // packs beside the page (pages/<id>/pack-N), each under PACK, the page
  // naming each picture's pack, place and length: one write per pack, not
  // per picture (GitHub limits how many writes a minute), and nothing near
  // its 100 MB a file. Pages from before carry them inside as data:.
  const FILE_PICTURES = 100 * 1024 * 1024;
  const PACK = 16 * 1024 * 1024;
  const PACKED = /^sync:(\d+):(\d+):(\d+):([a-z]+\/[a-z+.-]+)$/;

  // A note's data files (2.0.0): its sheets, strokes and typed text, the
  // pictures put on it and the PDF it was made from, as notes/<id>/<name>.
  // Resolves to [{ name, bytes }]; null when the note has no sheets here.
  // Two devices sending the same edited page at once (2026-11): a page
  // write never waits for library.json, so the copy that lost the merge
  // can land on GitHub after the one that won. On the merge again after a
  // 409, a page this run sent that someone wrote over since goes again
  // when it won; when it lost, and what GitHub holds isn't the winner's,
  // the library stops naming that text, and the winning device sends it
  // again on its next sync.
  async function raced(merged, remoteDoc, sentNow, uploaded) {
    const byId = new Map(merged.pages.map((p) => [p.id, p]));
    for (const [id, f] of sentNow) {
      const m = byId.get(id);
      if (!m) continue;
      const theirs = remoteDoc && remoteDoc.files && remoteDoc.files[id];
      if (ver(m) === f.at) {
        if (theirs && theirs.sha !== f.sha && theirs.sha !== f.was) { delete uploaded[id]; sentNow.delete(id); }
        continue;
      }
      sentNow.delete(id);
      const named = merged.files[id] && merged.files[id].sha;
      let now = null;
      try { now = await shaOf("pages/" + id + ".html"); } catch (e) { if (e instanceof Paused) throw e; now = f.sha; }
      if (now !== named) delete merged.files[id];
    }
  }
  async function shaOf(path) {
    return worded(gh().shaOf(path));
  }
  async function noteFilesOut(p) {
    const note = await C.store.readNote(p.id);
    if (!note) return null;
    const out = [{ name: "note.json", bytes: utf8(JSON.stringify(note)) }];
    const ink = await C.store.readInk(p.id);
    if (ink) {
      out.push({ name: "ink.json", bytes: utf8(JSON.stringify(ink)) });
      const used = new Set();
      for (const list of Object.values(ink.pages || {})) for (const s of list || []) if (s && s.t === "i" && typeof s.f === "string") used.add(s.f);
      for (const f of used) {
        const name = "img-" + f + ".txt";
        const url = NOTE_FILE.test(name) ? await C.store.readInkImage(p.id, f) : null;
        if (url) out.push({ name, bytes: utf8(url) });
      }
    }
    const base = await C.store.readNoteBase(p.id);
    if (base) {
      const bytes = base instanceof Uint8Array ? base : new Uint8Array(await base.arrayBuffer());
      if (bytes.length <= NOTE_BASE_MAX) out.push({ name: "base.pdf", bytes });
    }
    return out;
  }
  // Two devices writing on one note (2026-11): its strokes merge three ways,
  // against what sync last left on both (store ink base, with GitHub's sha
  // of it), as a clip's drawings do. Resolves to the merged strokes, or
  // null when there is nothing to merge.
  async function noteInkMerged(id, theirs) {
    const mine = await C.store.readInk(id), base = await C.store.readInkBase(id);
    if (!mine || !theirs) return null;
    const pages = mergeInk(base && base.pages, mine.pages, theirs.pages) || {};
    // A sheet the other device added to write on is added here too.
    const last = Math.max(0, ...Object.keys(pages).map(Number));
    const note = await C.store.readNote(id);
    if (note && Array.isArray(note.sheets) && note.sheets.length < last) {
      while (note.sheets.length < last) note.sheets.push({ bg: "paper" });
      await C.store.writeNote(id, note);
    }
    return { ...mine, pages };
  }
  // Sends what changed of a note's files and takes away what it no longer
  // has. `was` is the shas GitHub had; resolves to the shas it has now.
  // Strokes drawn elsewhere since this device last saw them are merged in
  // first, so neither side's are lost.
  async function sendNoteFiles(p, was) {
    const base = await C.store.readInkBase(p.id);
    const theirSha = was && was["ink.json"];
    if (theirSha && (!base || base.sha !== theirSha)) {
      const text = await readText("notes/" + p.id + "/ink.json").catch(() => null);
      let theirs = null;
      try { theirs = text ? JSON.parse(text) : null; } catch (e) { theirs = null; }
      const merged = await noteInkMerged(p.id, theirs);
      if (merged) await C.store.writeInk(p.id, merged);
    }
    const files = await noteFilesOut(p);
    if (!files) return was || {};
    was = was || {};
    const now = {};
    const canSha = !!(globalThis.crypto && crypto.subtle);
    for (const f of files) {
      halt();
      const sha = canSha ? await blobSha(f.bytes) : null;
      if (sha && was[f.name] === sha) { now[f.name] = sha; continue; }
      now[f.name] = await put("notes/" + p.id + "/" + f.name, null, was[f.name], "Note: " + p.title.slice(0, 50), f.bytes);
    }
    for (const [name, sha] of Object.entries(was)) if (!now[name]) await remove("notes/" + p.id + "/" + name, sha).catch(() => {});
    const sent = await C.store.readInk(p.id);
    await C.store.writeInkBase(p.id, sent && now["ink.json"] ? { pages: sent.pages || {}, sha: now["ink.json"] } : null);
    return now;
  }
  // A note's files from GitHub, read before the note's old copy goes.
  // null when its sheets aren't there (yet).
  async function noteFilesIn(id, names, ref) {
    if (!names || !names["note.json"]) return null;
    const got = { imgs: {} };
    for (const name of Object.keys(names)) {
      halt();
      const path = "notes/" + id + "/" + name;
      if (name === "base.pdf") got.base = await readBytes(path, ref);
      else {
        const text = await readText(path, ref);
        if (text == null) { if (name === "note.json") return null; continue; }
        if (name === "note.json") got.note = JSON.parse(text);
        else if (name === "ink.json") got.ink = JSON.parse(text);
        else got.imgs[name.slice(4, -4)] = text;
      }
    }
    return got.note ? got : null;
  }
  async function noteFilesKeep(id, got) {
    await C.store.writeNote(id, got.note);
    if (got.ink) await C.store.writeInk(id, got.ink);
    for (const [f, url] of Object.entries(got.imgs)) await C.store.writeInkImage(id, f, url);
    let size = 0;
    if (got.base) size = await C.store.writeNoteBase(id, new Blob([got.base], { type: "application/pdf" }));
    return size;
  }
  // What GitHub holds of notes (Recover): the ids of notes/'s folders, one
  // folder's files by name, and the title a note's page was saved with.
  // Read only; a note's own folder is never touched.
  async function noteFolders() {
    if (!cfg) return [];
    const r = await call(contents("notes") + "?ref=" + encodeURIComponent(cfg.branch), { headers: headers() });
    if (r.status === 404) return [];
    if (!r.ok) throw await fail(r);
    const list = await r.json();
    return (Array.isArray(list) ? list : []).filter((f) => f && f.type === "dir" && /^[a-z0-9]{6,20}$/.test(f.name)).map((f) => f.name);
  }
  async function noteListing(id) {
    const r = await call(contents("notes/" + id) + "?ref=" + encodeURIComponent(cfg.branch), { headers: headers() });
    if (r.status === 404) return {};
    if (!r.ok) throw await fail(r);
    const out = {};
    for (const f of await r.json()) if (f && f.type === "file" && NOTE_FILE.test(f.name)) out[f.name] = f.sha;
    return out;
  }
  async function noteTitle(id) {
    const html = await readText("pages/" + id + ".html").catch(() => null);
    if (!html) return "";
    const h1 = new DOMParser().parseFromString(html, "text/html").querySelector("h1");
    return h1 ? h1.textContent.trim().slice(0, 300) : "";
  }

  // The page's HTML with its pictures marked missing: the other device
  // gets them from the site itself. A file's clip takes its pictures with
  // it instead, when they're small enough.
  // The page as it goes up, and the packs of a file's clip's pictures:
  // { html, packs: [Uint8Array] }.
  async function outgoing(html, entry) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const carry = !!(entry && entry.file) && (entry.imageBytes || 0) <= FILE_PICTURES;
    const packs = [];
    let pack = [], size = 0;
    const close = () => { if (!pack.length) return; const all = new Uint8Array(size); let at = 0; for (const b of pack) { all.set(b, at); at += b.length; } packs.push(all); pack = []; size = 0; };
    for (const img of doc.querySelectorAll("img[src]")) {
      // A local picture, or one a browser keeps inside the page.
      const src = img.getAttribute("src");
      const inside = /^data:image\//.test(src);
      if (!LOCAL.test(src) && !(inside && (carry || img.hasAttribute("data-full") || img.hasAttribute("data-thumb")))) continue;
      if (carry && (LOCAL.test(src) || inside)) {
        try {
          const bytes = inside ? Uint8Array.from(atob(src.split(",")[1].replace(/\s+/g, "")), (c) => c.charCodeAt(0)) : await C.store.readBytes(entry.id, src);
          if (size && size + bytes.length > PACK) close();
          img.setAttribute("src", "sync:" + packs.length + ":" + size + ":" + bytes.length + ":" + (C.backup.imageType(bytes) || "image/jpeg"));
          pack.push(bytes);
          size += bytes.length;
          continue;
        } catch (e) { /* gone: missing, like any other */ }
      }
      img.removeAttribute("src");
      img.className = "co-missing";
    }
    close();
    for (const v of doc.querySelectorAll("video[poster]")) if (LOCAL.test(v.getAttribute("poster"))) v.removeAttribute("poster");
    return { html: "<!doctype html>\n" + doc.documentElement.outerHTML, packs };
  }

  // A page from GitHub, ready to keep: pictures as links where this device
  // keeps none (a browser, or a page saved as Links), else left missing for
  // the downloads after. Resolves to { html, missing }.
  async function incoming(html, entry, ref) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const asLinks = !C.platform.native || entry.mode === "links";
    let missing = 0;
    // Packed pictures (1.1.0) come down a pack at a time: into files
    // beside the page on a phone, into the page itself in a browser.
    const packed = [...doc.querySelectorAll('img[src^="sync:"]')];
    if (packed.length) {
      const got = new Map();
      let n = 0, bytes = 0;
      for (const img of packed) {
        const m = img.getAttribute("src").match(PACKED);
        let b = null;
        if (m) {
          const k = Number(m[1]);
          if (!got.has(k)) got.set(k, await readBytes("pages/" + entry.id + "/pack-" + k, ref).catch(() => null));
          const all = got.get(k);
          if (all && Number(m[2]) + Number(m[3]) <= all.length) b = all.subarray(Number(m[2]), Number(m[2]) + Number(m[3]));
        }
        if (!b) { img.removeAttribute("src"); img.className = "co-missing"; continue; }
        if (C.platform.native) {
          const rel = "images/" + n++ + "." + (m[4].split("/")[1] || "jpg").replace("jpeg", "jpg").replace(/\+.*/, "");
          await C.store.writeBytes(entry.id, rel, b);
          img.setAttribute("src", rel);
        } else img.setAttribute("src", "data:" + m[4] + ";base64," + C.store.toBase64(b));
        bytes += b.length;
      }
      entry.imageBytes = bytes;
    }
    // A file's clip from before 1.1.0 brought its pictures inside the
    // page; on a phone they go back into files beside it, so the page
    // itself stays small.
    if (entry.file && C.platform.native) {
      let n = 0, bytes = 0;
      for (const img of doc.querySelectorAll('img[src^="data:image/"]')) {
        const src = img.getAttribute("src");
        const [head, b64] = src.split(",");
        const ext = (head.match(/image\/(\w+)/) || [])[1].replace("jpeg", "jpg");
        try {
          const bin = Uint8Array.from(atob(b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
          const rel = "images/" + n++ + "." + ext;
          await C.store.writeBytes(entry.id, rel, bin);
          img.setAttribute("src", rel);
          bytes += bin.length;
        } catch (e) { img.removeAttribute("src"); img.className = "co-missing"; }
      }
      if (n) entry.imageBytes = bytes;
    }
    for (const img of doc.querySelectorAll("img.co-missing")) {
      const url = img.getAttribute("data-preview") || img.getAttribute("data-full") || img.getAttribute("data-thumb") || "";
      if (asLinks && /^https?:/.test(url)) { img.setAttribute("src", url); img.removeAttribute("class"); }
      else missing++;
    }
    return { html: "<!doctype html>\n" + doc.documentElement.outerHTML, missing };
  }

  // ---- Sync history ----
  // Every library write is a commit, so GitHub already holds each earlier
  // version of the library. The commit says what wrote it: "Library: 120
  // pages · Pixel", "Feeds: 4 · Pixel" or "Library: put back to 3 Nov,
  // 14:02 · Pixel". A commit that only moved places or stats isn't a
  // change to the library, so the list leaves it out.
  let who = "", putBack = "";
  // A short fingerprint of what Put back would change, kept in the commit's
  // message (` · #<16 hex>`), so the list can leave out saves that changed
  // nothing. Places, reading times and the bookkeeping times are left out.
  const BOOK = new Set(["favAt", "folderAt", "folderFavAt", "inkAt", "movedAt", "readAt", "readOn"].concat(PLACE));
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  const fnv = (str, seed) => { let h = seed >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
  // Where a sync starts from, in 16 hex: what GitHub has (library.json's
  // sha, the progress files' shas) and everything here the merge reads.
  function quietPrint(parts) {
    let a = 2166136261, b = 40503;
    for (const part of parts) {
      const s = typeof part === "string" ? part : JSON.stringify(part === undefined ? null : part);
      for (let i = 0; i <= s.length; i++) {
        const c = i < s.length ? s.charCodeAt(i) : 31;
        a = Math.imul(a ^ c, 16777619) >>> 0;
        b = Math.imul(b ^ c, 16777619) >>> 0;
      }
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  }
  function libraryPrint(doc) {
    const pages = (doc.pages || []).filter((p) => p && p.id).map((p) => {
      const o = {};
      for (const k of Object.keys(p)) if (SYNCED.has(k) && !BOOK.has(k)) o[k] = p[k];
      return o;
    }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const feeds = (doc.feeds || []).filter((x) => x && x.url).map((x) => {
      const o = {};
      for (const k of FEED) if (k !== "addedAt" && x[k] != null && x[k] !== "") o[k] = x[k];
      return o;
    }).sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
    const text = JSON.stringify(canon({ pages, feeds }));
    const hex = (n) => n.toString(16).padStart(8, "0");
    return hex(fnv(text, 2166136261)) + hex(fnv(text, 40503));
  }
  // The print of a document as it is read back from GitHub (clean), or "".
  const printDoc = (doc) => { try { return libraryPrint(clean(doc)); } catch (e) { return ""; } };
  const withPrint = (print) => (print ? " · #" + print : "");
  const libraryNote = (n, print) => (putBack ? "Library: put back to " + putBack : "Library: " + n + " pages") + (who ? " · " + who : "") + withPrint(print);
  const HISTORY_PAGE = 30;
  // GitHub's commits for library.json -> [{ sha, at, kind, clips, back, device }], newest first.
  function parseHistory(raw) {
    const out = [];
    for (const c of Array.isArray(raw) ? raw : []) {
      let msg = String((c && c.commit && c.commit.message) || "").split("\n")[0];
      const pr = / · #([0-9a-f]{16})$/.exec(msg);
      if (pr) msg = msg.slice(0, pr.index);
      const m = /^(Library|Feeds|Places): (.*?)(?: · (.+))?$/.exec(msg);
      if (!c || typeof c.sha !== "string" || !m || m[1] === "Places") continue;
      const at = Date.parse((c.commit.committer || c.commit.author || {}).date || "") || 0;
      const pages = /^(\d+) pages?$/.exec(m[2]), back = /^put back to (.+)$/.exec(m[2]);
      out.push({ sha: c.sha, at, kind: m[1] === "Feeds" ? "feeds" : back ? "back" : "library",
        clips: pages ? Number(pages[1]) : null, back: back ? back[1] : "", device: m[3] || "", print: pr ? pr[1] : null });
    }
    return out;
  }
  // One page of the list: { list, more }.
  async function history(page = 1) {
    if (!cfg) return { list: [], more: false };
    const r = await call(API + "/repos/" + cfg.owner + "/" + cfg.repo + "/commits?path=library.json&sha=" + encodeURIComponent(cfg.branch)
      + "&per_page=" + HISTORY_PAGE + "&page=" + page);
    if (!r.ok) throw await fail(r);
    const raw = await r.json();
    const list = parseHistory(raw), known = load(PRINTS_KEY, {});
    for (const e of list) if (!e.print && known[e.sha]) e.print = known[e.sha];
    return { list, more: Array.isArray(raw) && raw.length === HISTORY_PAGE };
  }
  const PRINTS_KEY = "waypage.sync.prints";
  // The print of an older commit, which has none in its message: read once and
  // kept on this device (a commit never changes), the last 600.
  async function printOf(sha) {
    const known = load(PRINTS_KEY, {});
    if (known[sha]) return known[sha];
    const print = libraryPrint(await target(sha));
    known[sha] = print;
    const keys = Object.keys(known);
    for (const k of keys.slice(0, Math.max(0, keys.length - 600))) delete known[k];
    keep(PRINTS_KEY, known);
    return print;
  }
  // Only the versions that differ from the one kept before them (newest first);
  // the first always stays, and so does one whose print isn't known.
  function distinct(list) {
    const out = [];
    let last = null;
    for (const [i, e] of list.entries()) {
      if (i === 0 || !e.print || !last || e.print !== last) { out.push(e); last = e.print || null; }
    }
    return out;
  }
  // The library as it was in that commit, down to what Waypage writes.
  async function target(sha) {
    const got = await readJson("library.json", sha);
    if (!got || !got.data || !Array.isArray(got.data.pages)) throw new SyncError(t("That version of the library can't be read."));
    return clean(got.data);
  }
  // What putting the library back as T was takes, done here as if by hand
  // and then synced like any change: `current` is this device's clips
  // (as index entries) and `opts.feeds` its followed feeds.
  //   back   clips in T and not here (a deleted one comes back over its tombstone)
  //   drop   ids here and not in T
  //   change { id, next, text }: in both, differing; `text` when the text
  //          itself was another version, so it is written from T again
  //   feeds  the feeds to follow, or null to leave them as they are
  // Where you are in each clip, when it was read and what only this device
  // has stay as they are here. Notes aren't put back: their files are
  // kept apart (notes/<id>/), so they stay as they are, in both.
  function revertPlan(current, T, opts) {
    const now = (opts && opts.now) || Date.now();
    const mine = (opts && opts.feeds) || [];
    // A device that doesn't sync notes leaves them as they are.
    const keep = (p) => !(opts && opts.skipNote && p.note);
    const here = new Map(current.filter(keep).map((p) => [p.id, p]));
    const there = new Map(T.pages.filter(keep).map((p) => [p.id, p]));
    const back = [], drop = [], change = [];
    for (const [id, t] of there) {
      const h = here.get(id);
      if (!h) { back.push({ ...t, back: now }); continue; }
      const next = { ...t };
      for (const k of PLACE.concat(["readAt", "readOn"])) { if (h[k] === undefined) delete next[k]; else next[k] = h[k]; }
      for (const k of Object.keys(h)) if (!SYNCED.has(k)) next[k] = h[k];
      const text = ver(t) !== ver(h);
      // The other text is the newest choice on every device.
      if (text) next.editedAt = now;
      if (text || !same(next, h)) change.push({ id, next, text, note: !!t.note });
    }
    for (const id of here.keys()) if (!there.has(id)) drop.push(id);
    let feeds = null, followed = 0, unfollowed = 0;
    if (T.feeds) {
      const skip = (opts && opts.skipFeed) || (() => false);
      const had = new Map(mine.map((f) => [f.url, f]));
      // One followed again gets a new addedAt, so it beats its unfollow.
      feeds = T.feeds.filter((f) => !skip(f.url)).map((f) => (had.has(f.url) ? f : { ...f, addedAt: now }));
      for (const f of mine) if (skip(f.url)) feeds.push(f);
      followed = feeds.filter((f) => !had.has(f.url)).length;
      unfollowed = mine.filter((h) => !feeds.some((f) => f.url === h.url)).length;
    }
    return { back, drop, change, feeds, followed, unfollowed };
  }

  // How many strokes differ between two drawings ({ "<block>": [stroke] }):
  // `here` drawn only in the first, `then` only in the second. A stroke is
  // known by its id and its block, as mergeInk knows it.
  function inkDiff(a, b) {
    const ids = (o) => {
      const out = new Set();
      for (const [k, list] of Object.entries(o && typeof o === "object" ? o : {})) for (const s of Array.isArray(list) ? list : []) if (s && s.id) out.add(s.id + "@" + k);
      return out;
    };
    const A = ids(a), B = ids(b);
    let here = 0, then = 0;
    for (const k of A) if (!B.has(k)) here++;
    for (const k of B) if (!A.has(k)) then++;
    return { here, then };
  }
  // What a put-back would change on one clip, for the list that folds out
  // under a version: [{ field, was, now }], field one of text, title, tags,
  // folder, fav, marks, ink, other. `h` is the clip here, `next` what
  // revertPlan sets it to, `text` revertPlan's flag for the other text.
  // Where you are in the clip never shows: revertPlan keeps it.
  function revertChanges(h, next, text) {
    const out = [];
    const seen = new Set(["id", "tags", "folder", "folderAt", "folderFavAt", "fav", "favAt", "marks", "ink", "inkAt", "title", "editedAt", "readAt", "readOn", "movedAt"].concat(PLACE));
    if (text) out.push({ field: "text" });
    if (!same(h.title, next.title)) out.push({ field: "title", was: h.title || "", now: next.title || "" });
    const tags = (p) => (p.tags || []).slice().sort();
    if (!same(tags(h), tags(next))) out.push({ field: "tags", was: h.tags || [], now: next.tags || [] });
    if (!same(h.folder || "", next.folder || "")) out.push({ field: "folder", was: h.folder || "", now: next.folder || "" });
    if (!!h.fav !== !!next.fav) out.push({ field: "fav", was: !!h.fav, now: !!next.fav });
    if (!same(h.marks || [], next.marks || [])) out.push({ field: "marks", was: (h.marks || []).length, now: (next.marks || []).length });
    const strokes = inkDiff(h.ink, next.ink);
    if (strokes.here || strokes.then) out.push({ field: "ink", here: strokes.here, then: strokes.then });
    const keys = new Set(Object.keys(h).concat(Object.keys(next)));
    for (const k of keys) {
      if (seen.has(k) || !SYNCED.has(k) || (text && CONTENT.includes(k))) continue;
      if (!same(h[k], next[k])) { out.push({ field: "other" }); break; }
    }
    return out;
  }

  // ---- A sync ----

  let running = null;
  let last = { at: (cfg && cfg.at) || 0, error: "" };
  // Where a sync is: { stage: "check" | "up" | "down", done, total }.
  let progress = null;

  // Brings this device and GitHub level. `getPages()` is the library now;
  // `setPages(list)` takes the result; `sameUrl(a, b)` says two addresses
  // are one page. onProgress({ stage, done, total }). Resolves to
  // { up, down, removed, downloads, fromLinks } with `downloads` the pages
  // whose pictures this device fetches next and `fromLinks` the pages it
  // saves itself from their links; throws SyncError.
  // Carry-on's carryon-data becomes waypage-data (1.0.0): renamed when the
  // token may (one made before 1.29.1 has Administration: write),
  // used as it is when not. Resolves to the repo's response, or the 404.
  async function adoptOld() {
    const old = await call(API + "/repos/" + cfg.owner + "/" + OLD_REPO);
    if (!old.ok) return old;
    const moved = await call(API + "/repos/" + cfg.owner + "/" + OLD_REPO, { method: "PATCH", body: { name: REPO, description: "Waypage's library" } });
    if (moved.ok) cfg.repo = REPO;
    else cfg.repo = OLD_REPO;
    return moved.ok ? moved : old;
  }
  // A copy set up under Carry-on still names carryon-data: once a phone has
  // renamed it, GitHub answers the old name with the new one. Once a day
  // it also checks the repo is still private (1.29.1): true when it isn't,
  // and nothing goes up.
  async function settle() {
    if (!cfg || (cfg.repo === REPO && cfg.looked > Date.now() - DAY)) return false;
    const r = await call(API + "/repos/" + cfg.owner + "/" + cfg.repo);
    if (!r.ok) return false;
    const j = await r.json();
    if (j.name && j.name !== cfg.repo) cfg.repo = j.name;
    took(j);
    if (j.private === false) return true;
    cfg.looked = Date.now();
    keep(CFG_KEY, cfg);
    return false;
  }

  // How much the repo holds (2026-11), as GitHub counts it: its size in
  // KB, history and all, which GitHub updates a while after a push. It
  // has no hard cap; it asks that a repo stay under 5 GB.
  const SPACE = 5e9;
  const took = (j) => { if (typeof j.size === "number" && j.size >= 0) { cfg.size = j.size; cfg.sizeAt = Date.now(); keep(CFG_KEY, cfg); } };
  let asking = null;
  function space() {
    if (!cfg || asking || (cfg.sizeAt && Date.now() - cfg.sizeAt < 10 * 60 * 1000)) return asking || Promise.resolve(false);
    asking = (async () => {
      const r = await call(API + "/repos/" + cfg.owner + "/" + cfg.repo);
      if (!r.ok) return false;
      const was = cfg.size;
      took(await r.json());
      return cfg.size !== was;
    })().catch(() => false).finally(() => { asking = null; });
    return asking;
  }

  function run({ getPages, setPages, getFeeds, setFeeds, getSeen, setSeen, sameUrl, urlKey, onProgress, light, isMail, getOutside, setOutside }) {
    if (!cfg || cfg.paused) return Promise.resolve(null);
    if (running) return running;
    const told = (p) => { progress = p; if (onProgress) onProgress(p); };
    running = (async () => {
      try {
        if (await settle().catch(() => false)) throw new SyncError(PUBLIC_REPO);
        const res = await once(getPages, setPages, sameUrl || ((a, b) => a === b), told, getFeeds, setFeeds, getSeen, setSeen, urlKey, !!light, isMail || (() => false), getOutside, setOutside);
        last = { at: Date.now(), error: "" };
        if (light) last.light = true;
        cfg.at = last.at;
        keep(CFG_KEY, cfg);
        return res;
      } catch (e) {
        if (e instanceof Paused) return null;
        last = { at: last.at, error: e instanceof SyncError ? e.message : t("Sync stopped: {why}", { why: e && e.message ? e.message : e }) };
        throw e;
      } finally { running = null; progress = null; putBack = ""; }
    })();
    // Told once `running` is set, so what it draws says Syncing.
    if (!progress) told({ stage: "check", done: 0, total: 0 });
    return running;
  }

  async function once(getPages, setPages, sameUrl, onProgress, getFeeds, setFeeds, getSeen, setSeen, urlKey, light, isMail, getOutside, setOutside) {
    // A library Waypage can't reach reads as empty; sent as it is, that
    // would look like every clip deleted (0.33.0).
    if (C.store.problem) throw new Error(C.store.problem);
    // A library a newer format wrote stops it before anything goes up.
    let first = await readLibraryJson();
    if (first && first.data) gate(first.data);
    // What this device syncs (1.47.0). A part turned off is neither sent
    // nor taken: GitHub keeps what it has of it, as another device left it.
    const what = C.sync.what;
    // Notes are their own part (2.0.0): one this device doesn't sync is
    // left out of the merge and put back as GitHub has it, so it reads as
    // neither new, changed nor deleted here. Clips off works the same.
    const ours = (p) => (p && p.note ? what.notes : what.clips);
    const noClips = !what.clips && !what.notes && !light;
    const skip = (u) => (isMail(u) ? !what.newsletters : !what.feeds);
    const before = getPages().map((p) => ({ ...p }));
    const feedsBefore = getFeeds ? getFeeds().map(feedShare).filter((f) => !skip(f.url)) : null;
    const snapshot = new Map(before.map((p) => [p.id, JSON.stringify(p)]));
    // What's yours on files read from outside, with the clips.
    const outsideHere = what.clips && getOutside ? outsideOf(await getOutside()) : null;
    const takeFilter = () => { if (C.filter && merged && merged.filter && merged.filter.at > (C.filter.global().at || 0)) C.filter.setGlobal(merged.filter, true); };
    const takeOutside = async () => { if (outsideHere && setOutside && merged.outside) try { await setOutside(merged.outside, outsideHere); } catch (e) { /* next time */ } };
    await breathe();
    // Pages a run sent before it was cut off (the app closed or updated)
    // count as sent: library.json goes up only once they all have, so
    // without this every one went again from the first (1.13.0).
    const uploaded = load(SENT_KEY, {});
    const waiting = load(WAIT_KEY, []);
    // Links only (0.30.3): this device sends no text and takes none; pages
    // new to it are saved again from their links, here.
    const links = !!cfg.links;
    const byId = new Map(before.map((p) => [p.id, p]));
    // Every clip that has been in the library during this run. One of them
    // missing now was deleted here meanwhile: it stays deleted, and the
    // next sync sends that, rather than this one putting it back.
    const been = new Set(before.map((p) => p.id));
    const goneHere = (id, live) => been.has(id) && !live.some((p) => p.id === id);
    // What came down so far goes into the library every few pages, so a
    // run cut off part way keeps them (1.13.0).
    const settleSome = async (some, final) => {
      const live = getPages();
      for (const p of live) been.add(p.id);
      const out = [], took = new Set();
      let mixed = false;
      for (const p of live) {
        const d = some.get(p.id);
        if (!snapshot.has(p.id) || !some.has(p.id)) out.push(p);
        else if (snapshot.get(p.id) !== JSON.stringify(p)) {
          if (d && ver(d) !== ver(p)) { const both = { ...p }; for (const k of CONTENT.concat(DEVICE)) { if (d[k] === undefined) delete both[k]; else both[k] = d[k]; } out.push(both); mixed = true; }
          else out.push(p);
        } else if (d) { out.push(d); took.add(p.id); }
      }
      for (const [id, d] of some) if (d && !been.has(id)) { out.push(d); took.add(id); been.add(id); }
      out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      if (!final) { settled++; await setPages(out); return took; }
      const kept = new Set(out.map((p) => p.id));
      const gone = [...some].filter(([id, d]) => d === null && !kept.has(id)).map(([id]) => id);
      return { out, gone, changed: mixed || took.size > 0 || gone.length > 0 };
    };
    // Where you got to comes first (1.24.1): the clips this device already
    // has take the other devices' places, Continue reading and the rest
    // as soon as library.json is read, before any text goes up or comes
    // down. Marked as seen, so the settles after don't take them for
    // changes made here meanwhile.
    const placesFirst = async (merged) => {
      const early = new Map();
      for (const m of merged.pages) {
        const have = byId.get(m.id);
        if (!have || !(ver(have) === ver(m) || (links && !m.note))) continue;
        const next = { ...m };
        for (const k of Object.keys(have)) if (DEVICE.includes(k) || !SYNCED.has(k)) next[k] = have[k];
        if (!alike(next, have)) early.set(m.id, next);
      }
      if (!early.size) return;
      // Only the clips that took the early place count as seen: one read
      // on meanwhile keeps its change, which the last settle would
      // otherwise have put back to where this sync started (1.36.1).
      const took = await settleSome(early, false);
      for (const p of getPages()) if (took.has(p.id)) snapshot.set(p.id, JSON.stringify(p));
    };
    // A picked cover goes up before the library that names it.
    if (!light && !noClips) try { await syncCovers(before, true); } catch (e) { if (e instanceof Paused) throw e; }
    let up = 0;
    // Pages sent this run: { at, sha, was } (was: the sha GitHub had before).
    const sentNow = new Map();
    let merged, remote;
    // Other devices' places (and this one's) before the merge, so they
    // read as GitHub's. Since format 3 library.json has none, so a sync
    // that can't read them stops: the merge would take every clip here
    // for one GitHub has as unread.
    const places = placesDevice() ? await readPlaces() : null;
    const stats = async () => {
      if (what.stats) try { await syncStats(); } catch (e) { if (e instanceof Paused) throw e; }
      if (what.anki) try { await syncAnki(); } catch (e) { if (e instanceof Paused) throw e; console.error(e); }
      for (const x of extLists()) try { await syncList(x); } catch (e) { if (e instanceof Paused) throw e; console.error(e); }
      try { await syncActivity(getPages()); } catch (e) { if (e instanceof Paused) throw e; }
      if (what.transcripts) try { await syncTranscripts(getPages()); } catch (e) { if (e instanceof Paused) throw e; console.error(e); }
      if (what.files && fileNative()) try { await syncFiles(); } catch (e) { if (e instanceof Paused) throw e; console.error(e); }
    };
    // A sync that changed nothing, started again from the same place (the
    // same library.json and progress files on GitHub, the same clips,
    // feeds and lists here), would change nothing again. With 2,500 clips
    // it was still over a second of a phone's time, every five minutes
    // (2026-12); now it stops here, before the copies and the merge. Once
    // a day it runs whole anyway. The base isn't in the print: it moves
    // only in a sync that then isn't quiet, or where QUIET_KEY goes too.
    const quiet = !light && !noClips && first && first.sha ? quietPrint([FORMAT, anyway, Math.floor(Date.now() / 864e5), cfg.repo, cfg.branch, links, what, first.sha,
      places && places.list, feedsBefore, getSeen ? getSeen() : 0, C.filter ? C.filter.global() : null, outsideHere, waiting, uploaded, ...snapshot.values()]) : "";
    if (quiet && quiet === load(QUIET_KEY, "")) {
      await stats();
      return { up: 0, down: 0, removed: 0, downloads: [], fromLinks: [] };
    }
    keep(QUIET_KEY, null);
    const sendsFrom = sends;
    let settled = 0;
    for (let tries = 0; ; tries++) {
      remote = first !== undefined ? first : await readLibraryJson();
      first = undefined;
      if (remote && (!remote.data || !Array.isArray(remote.data.pages))) throw new SyncError(t("The library.json on GitHub isn't Waypage's. Move it away and sync again."));
      const raw = remote ? remote.data : null;
      if (raw) gate(raw);
      if (remote && places) remote = { ...remote, data: placesOver(raw, places) };
      // What goes up (format 3): the places into the progress files first,
      // so library.json never drops one that no file has; then library.json
      // without them, when anything else differs, when it doesn't say this
      // format yet, or when it still carries places.
      const sendUp = async (doc, theirs, message) => {
        if (places) {
          await sendPlaces(doc, theirs, raw, places);
          doc = lean(doc);
          theirs = theirs && lean(theirs);
        }
        if (remote && formatOf(raw) >= needed(doc, !!places) && !(places && carries(raw)) && await sameOff(doc, theirs)) return;
        halt();
        await writeLibrary(JSON.stringify(stamp(doc, raw, !!places)), remote && remote.sha, message);
      };
      await breathe();
      // What GitHub would hold of each page, so the two compare like for
      // like; then the merge, off the main thread where it can be.
      // A feed or newsletter this device doesn't sync goes in as GitHub
      // has it, so it reads as neither changed nor unfollowed here.
      const feedsHere = feedsBefore && feedsBefore.concat(((remote && remote.data && remote.data.feeds) || []).filter((f) => f && skip(f.url)));
      const rest = remote ? remote.data.pages.filter((r) => !ours(r)) : [];
      const baseDoc = load(BASE_KEY, null);
      const got = await mergeOff(before, baseDoc && { ...baseDoc, pages: baseDoc.pages.filter(ours) },
        remote ? { ...remote.data, pages: remote.data.pages.filter(ours) } : null, waiting, feedsHere, getSeen ? getSeen() : 0, Date.now(), sameUrl, urlKey);
      merged = got.merged;
      const remoteDoc = got.remoteDoc;
      // The word filter's global list: the copy changed last, here or on GitHub.
      const myFilter = C.filter ? C.filter.global() : null, theirFilter = remoteDoc && remoteDoc.filter;
      const newest = myFilter && (myFilter.at || 0) >= ((theirFilter && theirFilter.at) || 0) ? myFilter : theirFilter;
      if (newest && newest.at) merged.filter = C.backup.filterOf(newest) || undefined;
      // Many clips gone here at once, that GitHub still has, stop it first.
      if (!noClips) guardMissing(baseDoc, before, waiting, remoteDoc, merged, ours);
      const outside = outsideHere ? mergeOutside(baseDoc && baseDoc.outside, outsideHere, remoteDoc && remoteDoc.outside) : remoteDoc && remoteDoc.outside;
      if (outside && Object.keys(outside).length) merged.outside = outside;
      // What isn't synced here goes back in as GitHub has it.
      if (rest.length) {
        const back = clean({ pages: rest, files: remote.data.files });
        for (const doc of [merged, remoteDoc]) {
          if (!doc) continue;
          doc.pages = doc.pages.concat(back.pages).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0) || (a.id < b.id ? -1 : 1));
          for (const [id, f] of Object.entries(back.files)) doc.files[id] = f;
        }
      }
      // Clips not synced here: only the feeds, newsletters and their seen
      // mark go up, onto GitHub's library as it is; base and waiting stay.
      if (noClips) {
        if (!remote) break;
        const doc = { ...remoteDoc, feeds: merged.feeds, feedsGone: merged.feedsGone };
        if (merged.feedsSeen) doc.feedsSeen = merged.feedsSeen;
        try { await sendUp(doc, remoteDoc, "Feeds: " + (merged.feeds || []).length + withPrint(printDoc(doc))); break; } catch (e) {
          if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
        }
        continue;
      }
      if (tries === 0 && remote && !light) await placesFirst(merged);
      // Places and stats only (1.40.0), on mobile data: where you got to
      // comes over onto every clip here and goes up onto every clip GitHub
      // has, and nothing else moves. New clips, their text, deletions,
      // tags and collections wait for the full sync on Wi-Fi, so the base
      // and the waiting lists stay as they were.
      if (light) {
        if (tries === 0) {
          const early = new Map();
          for (const m of merged.pages) {
            const have = byId.get(m.id);
            const next = have && placeOnly(have, m, ver(have) === ver(m));
            if (next) early.set(m.id, next);
          }
          if (early.size) await settleSome(early, false);
        }
        if (!remote) break;
        const doc = placesOnto(remoteDoc, merged);
        if (merged.outside) doc.outside = merged.outside;
        try { await sendUp(doc, remoteDoc, "Places: " + merged.pages.length + " pages"); break; } catch (e) {
          if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
        }
        continue;
      }
      if (sentNow.size) await raced(merged, remoteDoc, sentNow, uploaded);
      for (const [id, f] of Object.entries(uploaded)) if (merged.pages.some((p) => p.id === id && ver(p) === f.at)) merged.files[id] = f;
      // Text this device has and GitHub doesn't: every page saved here, or
      // saved again since.
      const mine = new Map(before.map((p) => [p.id, p]));
      const todoAll = merged.pages.filter((p) => (!links || p.note) && mine.has(p.id) && ver(mine.get(p.id)) === ver(p) && (!merged.files[p.id] || merged.files[p.id].at !== ver(p)));
      // A note goes one by one, its data files first, below.
      const todo = todoAll.filter((p) => !p.note);
      const noteTodo = todoAll.filter((p) => p.note);
      const sentOne = (p, sha, packShas) => {
        const was = merged.files[p.id] || (remoteDoc && remoteDoc.files && remoteDoc.files[p.id]);
        sentNow.set(p.id, { at: ver(p), sha, was: was && was.sha });
        merged.files[p.id] = uploaded[p.id] = { at: ver(p), sha };
        if (packShas.length) merged.files[p.id].packs = packShas;
        keep(SENT_KEY, uploaded);
        up++;
      };
      // A few at a time through the Git Data API (1.15.0) when there are
      // more than a couple; read ahead a batch at a time, so a library of
      // thousands isn't all in memory at once.
      let i = 0;
      if (todo.length > 2) {
        try {
          while (i < todo.length) {
            const ready = [];
            for (let n = 0; i < todo.length && n < BATCH; i++, n++) {
              halt();
              const p = todo[i];
              let html;
              try { html = await C.store.readPage(p.id); } catch (e) { html = null; }
              if (!html) continue;
              const was = merged.files[p.id] || (remoteDoc && remoteDoc.files && remoteDoc.files[p.id]);
              const { html: text, packs } = await outgoing(html, mine.get(p.id));
              ready.push({ p, text, packs, was });
            }
            await sendBatches(ready, (b) => sentOne(b.p, b.sha, b.packShas), onProgress, todo.length, i - ready.length);
          }
        } catch (e) {
          // An empty repo has no branch to commit on: one by one, below.
          if (e.status !== 409) throw e;
          i = todo.findIndex((p) => !uploaded[p.id] || uploaded[p.id].at !== ver(p));
          if (i < 0) i = todo.length;
        }
      }
      for (const [k, p] of todo.slice(i).entries()) {
        halt();
        if (onProgress) onProgress({ stage: "up", done: i + k, total: todo.length });
        let html;
        try { html = await C.store.readPage(p.id); } catch (e) { html = null; }
        if (!html) continue;
        const was = merged.files[p.id] || (remoteDoc && remoteDoc.files && remoteDoc.files[p.id]);
        const { html: body, packs } = await outgoing(html, mine.get(p.id));
        // The packs first, so a page never names one that isn't there.
        const packShas = [];
        for (const [k, b] of packs.entries()) {
          halt();
          packShas.push(await put("pages/" + p.id + "/pack-" + k, null, was && was.packs && was.packs[k], "Pictures: " + p.title.slice(0, 50), b));
        }
        const sha = await put("pages/" + p.id + ".html", body, was && was.sha, "Page: " + p.title.slice(0, 60));
        for (const [k, s] of ((was && was.packs) || []).entries()) if (k >= packs.length) await remove("pages/" + p.id + "/pack-" + k, s).catch(() => {});
        sentOne(p, sha, packShas);
      }
      for (const [k, p] of noteTodo.entries()) {
        halt();
        if (onProgress) onProgress({ stage: "up", done: todo.length + k, total: todoAll.length });
        let html;
        try { html = await C.store.readPage(p.id); } catch (e) { html = null; }
        if (!html) continue;
        const was = merged.files[p.id] || (remoteDoc && remoteDoc.files && remoteDoc.files[p.id]);
        const { html: body } = await outgoing(html, mine.get(p.id));
        // The data first, so a page never names files that aren't there.
        const note = await sendNoteFiles(p, was && was.note);
        const sha = await put("pages/" + p.id + ".html", body, was && was.sha, "Note: " + p.title.slice(0, 60));
        sentNow.set(p.id, { at: ver(p), sha, was: was && was.sha });
        merged.files[p.id] = uploaded[p.id] = { at: ver(p), sha, note };
        keep(SENT_KEY, uploaded);
        up++;
      }
      // Text of deleted pages goes too.
      const gone = Object.entries((remoteDoc && remoteDoc.files) || {}).filter(([id]) => merged.deleted[id]);
      for (const [id, f] of gone) {
        for (const [name, sha] of Object.entries(f.note || {})) await remove("notes/" + id + "/" + name, sha).catch(() => {});
        await remove("pages/" + id + ".html", f.sha).catch(() => {});
        for (const [k, s] of (f.packs || []).entries()) await remove("pages/" + id + "/pack-" + k, s).catch(() => {});
      }
      await breathe();
      try {
        await sendUp(merged, remoteDoc, libraryNote(merged.pages.length, printDoc(merged)));
        keep(SENT_KEY, null);
        break;
      } catch (e) {
        // Another device wrote first: merge with what it wrote, and again.
        if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
      }
    }
    // Feeds the same way as clips: one changed here while this ran keeps
    // this device's version, which goes up next time. Those not synced
    // here stay as they are.
    const takeFeeds = () => {
      if (!setFeeds || !merged.feeds) return;
      const was = new Map(feedsBefore.map((f) => [f.url, JSON.stringify(f)]));
      const live = new Map(getFeeds().map((f) => [f.url, feedShare(f)]));
      const changed = (u) => was.has(u) && live.has(u) && was.get(u) !== JSON.stringify(live.get(u));
      const list = [];
      for (const m of merged.feeds) {
        if (skip(m.url)) continue;
        if (changed(m.url)) list.push(live.get(m.url));
        else if (live.has(m.url) || !was.has(m.url)) list.push(m);
      }
      for (const [u, f] of live) if ((skip(u) || !was.has(u)) && !list.some((m) => m.url === u)) list.push(f);
      setFeeds(list);
    };
    if (light) {
      await takeOutside();
      await stats();
      return { up: 0, down: 0, removed: 0, downloads: [], fromLinks: [], light: true };
    }
    if (noClips) {
      takeFeeds();
      if (setSeen && merged.feedsSeen && merged.feedsSeen > (getSeen() || 0)) setSeen(merged.feedsSeen);
      takeFilter();
      await stats();
      return { up: 0, down: 0, removed: 0, downloads: [], fromLinks: [] };
    }
    // This device catches up: new pages' text comes down; deleted ones go.
    // `decided` is what each page becomes (null: removed).
    const decided = new Map();
    const want = [];
    const stillWaiting = [];
    const fromLinks = [];
    const at = new Map(before.map((p) => [p.id, p]));
    for (const m of merged.pages) {
      if (!ours(m)) continue;
      const have = at.get(m.id);
      // Saved again elsewhere, with links only: the copy here stays.
      if (have && (ver(have) === ver(m) || (links && !m.note))) {
        const next = { ...m };
        for (const k of Object.keys(have)) if (DEVICE.includes(k) || !SYNCED.has(k)) next[k] = have[k];
        if (!alike(next, have)) decided.set(m.id, next);
      } else if ((!links || m.note) && merged.files[m.id] && merged.files[m.id].at === ver(m)) want.push({ m, have });
      else if (have) {
        // Saved again or edited elsewhere, its text not on GitHub (that
        // device syncs links only, or hasn't sent it yet): the copy here
        // stays, but where you got to still comes over (1.39.1). Until
        // then a chapter finished on the phone stayed unread here.
        const next = placeOnly(have, m);
        if (next) decided.set(m.id, next);
      } else {
        stillWaiting.push(m.id);
        // No text on GitHub (its device syncs links only) or not wanted.
        if (!m.note && (links || !merged.files[m.id])) fromLinks.push(m);
      }
    }
    for (const id of Object.keys(merged.deleted)) if (at.has(id)) decided.set(id, null);
    // Every page still to come down is waiting before the base says it is
    // in the library: a run cut off between the two took them for pages
    // deleted here, and the next deleted them everywhere (1.13.0).
    const coming = () => stillWaiting.concat(want.filter((w) => !w.have && !decided.has(w.m.id)).map((w) => w.m.id));
    keep(WAIT_KEY, coming());
    // Written only when it changed (1.2.0): a library of hundreds is a
    // few hundred kilobytes, and localStorage writes on the main thread.
    await breathe();
    // The base is what both sides had of what this device syncs.
    const mergedText = JSON.stringify({ ...merged, pages: merged.pages.filter(ours) });
    let baseText = null;
    try { baseText = localStorage.getItem(BASE_KEY); } catch (e) { baseText = null; }
    const baseMoved = mergedText !== baseText;
    if (baseMoved) { try { localStorage.setItem(BASE_KEY, mergedText); } catch (e) { /* not kept */ } }

    let down = 0;
    const downloads = [];
    // Texts are asked for a few at a time (1.13.0); each one is still
    // written and put in its place one after another.
    const AHEAD = 4;
    const asked = new Map();
    const textOf = (i) => {
      if (i >= want.length) return null;
      if (!asked.has(i)) asked.set(i, readText("pages/" + want[i].m.id + ".html").catch(() => null));
      return asked.get(i);
    };
    let fresh = new Map(), lastSettle = Date.now();
    for (const [i, { m, have }] of want.entries()) {
      // Paused while bringing pages in: the ones in are kept, the rest
      // come next time (they're still new to this device then).
      if (cfg && cfg.paused) { for (const r of want.slice(i)) if (!r.have) stillWaiting.push(r.m.id); break; }
      if (onProgress) onProgress({ stage: "down", done: i, total: want.length });
      for (let k = i; k < i + AHEAD; k++) textOf(k);
      const html = await textOf(i);
      asked.delete(i);
      if (!html) {
        if (!have) stillWaiting.push(m.id);
        else { const next = placeOnly(have, m); if (next) decided.set(m.id, next); }
        continue;
      }
      if (have && goneHere(m.id, getPages())) continue;
      // A note's data is read before its old copy goes; without it the
      // note waits for the next sync.
      let noteData = null;
      if (m.note) {
        try { noteData = await noteFilesIn(m.id, merged.files[m.id].note); } catch (e) { if (e instanceof Paused) throw e; noteData = null; }
        if (!noteData) {
          if (!have) stillWaiting.push(m.id);
          continue;
        }
      }
      // This device's own strokes since sync last saw the note, and the
      // pictures they use, merged into what came down.
      let localImgs = null, mergedHere = false;
      if (noteData && have && noteData.ink) {
        const merged = await noteInkMerged(m.id, noteData.ink).catch(() => null);
        if (merged && JSON.stringify(merged.pages) !== JSON.stringify(noteData.ink.pages || {})) {
          noteData.theirs = noteData.ink.pages || {};
          noteData.ink = merged;
          mergedHere = true;
          const last = Math.max(0, ...Object.keys(merged.pages).map(Number));
          if (noteData.note && Array.isArray(noteData.note.sheets)) while (noteData.note.sheets.length < last) noteData.note.sheets.push({ bg: "paper" });
          localImgs = {};
          for (const list of Object.values(merged.pages)) for (const s of list || []) if (s && s.t === "i" && !noteData.imgs[s.f]) { const u = await C.store.readInkImage(m.id, s.f); if (u) localImgs[s.f] = u; }
        }
      }
      if (localImgs) Object.assign(noteData.imgs, localImgs);
      if (have) await C.store.removePage(m.id);
      const got = await incoming(html, m);
      const meta = { ...m, missing: got.missing };
      if (m.file && m.imageBytes != null) meta.imageBytes = m.imageBytes;
      meta.bytes = await C.store.writePage(m.id, got.html, meta);
      if (noteData) {
        meta.bytes += await noteFilesKeep(m.id, noteData);
        const sha = merged.files[m.id] && merged.files[m.id].note && merged.files[m.id].note["ink.json"];
        await C.store.writeInkBase(m.id, noteData.ink && sha ? { pages: noteData.theirs || noteData.ink.pages || {}, sha } : null);
        // Merged with strokes from here: a new version, sent next time.
        if (mergedHere) meta.editedAt = Date.now();
      }
      decided.set(m.id, meta);
      fresh.set(m.id, meta);
      if (got.missing) downloads.push(meta);
      down++;
      if (fresh.size >= 10 || (fresh.size && Date.now() - lastSettle > 4000)) {
        await settleSome(fresh, false);
        keep(WAIT_KEY, coming());
        fresh = new Map();
        lastSettle = Date.now();
      }
    }
    await breathe();
    // Settled at once, with nothing awaited, so a change made while this
    // sync ran is kept (and sent next time) rather than written over.
    const { out, gone, changed } = await settleSome(decided, true);
    keep(WAIT_KEY, stillWaiting.length ? stillWaiting : null);
    takeFeeds();
    if (setSeen && merged.feedsSeen && merged.feedsSeen > (getSeen() || 0)) setSeen(merged.feedsSeen);
    takeFilter();
    // Before the library is shown, so a cover that came down is in it.
    let covers = 0;
    try { covers = await syncCovers(out); } catch (e) { if (e instanceof Paused) throw e; }
    // Nothing came in: the library here is already what it should be.
    if (changed || covers) await setPages(out);
    await takeOutside();
    for (const id of gone) await C.store.removePage(id);
    // Nothing written anywhere and nothing still to come: the next sync
    // from this same place can stop early.
    const still = changed || covers || baseMoved || settled || up || down || sends !== sendsFrom || downloads.length || fromLinks.length || stillWaiting.length;
    if (quiet && !still) keep(QUIET_KEY, quiet);
    // Reading stats last (1.39.0), and never the reason a sync failed.
    await stats();
    return { up, down, removed: gone.length, downloads, fromLinks };
  }

  // GitHub's library with this sync's places on the clips it has.
  function placesOnto(doc, merged) {
    const by = new Map(merged.pages.map((p) => [p.id, p]));
    return { ...doc, pages: doc.pages.map((r) => { const m = by.get(r.id); return (m && placeOnly(r, m, ver(r) === ver(m))) || r; }) };
  }

  // Reading stats (1.39.0): stats/<device>.json, one file a device, each
  // written only by the device it's named for, so there is nothing to
  // merge; the others' come down when GitHub says they changed.
  const hashOf = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return t.length + ":" + (h >>> 0).toString(36); };
  async function syncStats() {
    if (!C.stats) return;
    const dev = C.stats.device;
    const r = await call(contents("stats") + "?ref=" + encodeURIComponent(cfg.branch));
    if (!r.ok && r.status !== 404) throw await fail(r);
    const list = r.ok ? await r.json() : [];
    const known = load(STATS_KEY, {}) || {};
    let mineSha = null;
    for (const f of Array.isArray(list) ? list : []) {
      const m = /^([a-z0-9]{12})\.json$/.exec(f && f.name || "");
      if (!m) continue;
      if (m[1] === dev) { mineSha = f.sha; continue; }
      if (known[m[1]] === f.sha) continue;
      halt();
      const got = await readJson("stats/" + f.name);
      if (got) { C.stats.take(m[1], got.data); known[m[1]] = f.sha; }
    }
    C.stats.flush();
    const text = JSON.stringify(C.stats.mine());
    const sent = hashOf(text);
    if (!mineSha || known._sent !== sent) {
      halt();
      await put("stats/" + dev + ".json", text, mineSha, "Reading stats");
      known._sent = sent;
    }
    keep(STATS_KEY, known);
  }

  // Anki (2026-11, an extension): anki/decks.json and anki/cards.json are
  // shared and merged here, record by record (src/anki.js mergeIn), and
  // anki/log/<device>.json is each device's own reviews, written only by
  // it, like stats. A write another device beat is read, merged and sent
  // again, never forced. Only while the extension is on, and never the
  // reason a sync failed.
  const EMPTY_LOG = JSON.stringify({ v: 1, log: [] });
  async function syncAnki() {
    if (!C.ext || !C.ext.on("anki")) return;
    await C.ext.load("anki");
    await C.anki.load();
    const A = C.anki, dev = A.device();
    const known = load(ANKI_KEY, {}) || {};
    // A file someone damaged by hand reads as nothing, and is written over.
    const readOk = async (path) => { try { return await readJson(path); } catch (e) { if (e instanceof SyntaxError) return null; throw e; } };
    known.log = known.log || {};
    known.sent = known.sent || {};
    const list = async (path) => {
      const r = await call(contents(path) + "?ref=" + encodeURIComponent(cfg.branch));
      if (r.status === 404) return [];
      if (!r.ok) throw await fail(r);
      const l = await r.json();
      return Array.isArray(l) ? l.filter((f) => f && f.type !== "dir") : [];
    };
    for (let tries = 0; ; tries++) {
      const top = await list("anki");
      const shaOf = (name) => (top.find((f) => f.name === name) || {}).sha || null;
      // What GitHub has of the shared files, if this device hasn't seen it.
      const got = {};
      for (const name of ["decks", "cards"]) {
        const sha = shaOf(name + ".json");
        if (!sha || known[name] === sha) continue;
        halt();
        const r = await readOk("anki/" + name + ".json");
        known[name] = sha;
        if (!r) { delete known.sent[name]; continue; }
        got[name] = r.data;
        known.sent[name] = hashOf(JSON.stringify(r.data));
      }
      if (got.decks || got.cards) A.mergeIn(got);
      // The other devices' logs.
      let mineSha = null;
      for (const f of await list("anki/log")) {
        const m = /^([a-z0-9]{12})[.]json$/.exec(f.name || "");
        if (!m) continue;
        if (m[1] === dev) { mineSha = f.sha; continue; }
        if (known.log[m[1]] === f.sha) continue;
        halt();
        const r = await readOk("anki/log/" + f.name);
        if (r) A.takeLog(m[1], r.data && r.data.log);
        known.log[m[1]] = f.sha;
      }
      // This device's: the shared files only when they differ from GitHub's.
      const out = A.docs();
      let again = false;
      for (const name of ["decks", "cards"]) {
        const sha = shaOf(name + ".json"), h = hashOf(out[name]);
        if (sha && known.sent[name] === h) continue;
        halt();
        try { known[name] = await write("anki/" + name + ".json", out[name], sha, "Anki " + name); known.sent[name] = h; }
        catch (e) {
          if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
          again = true;
          break;
        }
      }
      if (again) continue;
      const lh = hashOf(out.log);
      // A device that has reviewed nothing sends no file.
      if (mineSha ? known.sent.log !== lh : out.log !== EMPTY_LOG) {
        halt();
        await put("anki/log/" + dev + ".json", out.log, mineSha, "Anki reviews");
        known.sent.log = lh;
      }
      keep(ANKI_KEY, known);
      return;
    }
  }

  // An extension's list (2026-11): catalogs.json, webdav.json and
  // audiobookshelf.json, each the list without its passwords or tokens
  // (the module's shared()), merged with what's here (mergeIn) and sent
  // back only when it changed. The catalogue in src/extensions.js says
  // which extensions have one (`sync`); x.sync.key holds { sha: the file as
  // last seen, sent: hash of what GitHub has }. Only while the extension
  // is on, and never the reason a sync failed.
  const extLists = () => (C.ext && C.ext.list ? C.ext.list().filter((x) => x.sync) : []);
  async function syncList(x) {
    if (!C.ext.on(x.id)) return;
    await C.ext.load(x.id);
    const L = C[x.sync.store], path = x.sync.file, key = x.sync.key;
    const known = load(key, {}) || {};
    for (let tries = 0; ; tries++) {
      halt();
      const r = await readJson(path).catch((e) => { if (e instanceof Paused || !(e instanceof SyntaxError)) throw e; return null; });
      if (r && r.sha !== known.sha) { L.mergeIn(r.data); known.sha = r.sha; }
      const out = JSON.stringify(L.shared()), h = hashOf(out);
      // Nothing to say, or GitHub says it already.
      if (r ? hashOf(JSON.stringify(r.data)) === h : !L.list().length) { known.sent = h; keep(key, known); return; }
      halt();
      try { known.sha = await write(path, out, r && r.sha, x.sync.says); known.sent = h; keep(key, known); return; }
      catch (e) { if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e; }
    }
  }

  // Share reading activity (2026-11): activity/reading.json, written
  // only while the switch is on, and only when what it says changed.
  // Turned off, the file is removed once, and nothing else is touched.
  async function syncActivity(pages) {
    if (!C.activity) return;
    if (!C.sync.what.activity) {
      if (!cfg.activityGone) return;
      halt();
      const r = await call(contents(ACT_PATH) + "?ref=" + encodeURIComponent(cfg.branch), { accept: "application/vnd.github.object+json" });
      if (r.ok) await remove(ACT_PATH, (await r.json()).sha);
      else if (r.status !== 404) throw await fail(r);
      delete cfg.activityGone;
      keep(CFG_KEY, cfg);
      keep(ACT_KEY, null);
      return;
    }
    const doc = C.activity.build(pages, C.stats ? C.stats.totals() : null, { kinds: C.sync.shareKinds });
    const sig = C.activity.sig(doc);
    if ((load(ACT_KEY, {}) || {}).sig === sig) return;
    halt();
    const prev = await readJson(ACT_PATH).catch((e) => { if (e instanceof Paused || !(e instanceof SyntaxError)) throw e; return null; });
    const known = new Set(pages.filter((p) => p.link).map(C.activity.idOf));
    const out = C.activity.carry(doc, prev && prev.data, known);
    if (!prev || C.activity.sig(out) !== C.activity.sig({ ...prev.data, updatedAt: out.updatedAt })) {
      halt();
      await put(ACT_PATH, JSON.stringify(out), prev && prev.sha, "Reading activity");
    }
    keep(ACT_KEY, { sig });
  }

  // Audiobooks' transcripts (2026-11): transcripts/<fingerprint>.json, one
  // a book, so another device reads along without writing it again. What
  // GitHub has comes into this device's (listen.js mergeTranscript, through
  // C.listenTake), and goes back up when this one has more. Only books
  // with a fingerprint; never a device's timings for a book.
  const books = (pages) => pages.filter((p) => p.audio && p.audio.parts && !p.audio.overlay && !p.audio.voiced && p.file && /^[0-9a-f]{32}$/.test(p.file.fp || ""));
  async function syncTranscripts(pages) {
    if (!C.listen || !C.listenTake) return;
    const list = books(pages);
    if (!list.length) return;
    halt();
    const r = await call(contents("transcripts") + "?ref=" + encodeURIComponent(cfg.branch));
    if (!r.ok && r.status !== 404) throw await fail(r);
    const files = r.ok ? await r.json() : [];
    const there = new Map((Array.isArray(files) ? files : []).map((f) => [String((f && f.name) || "").replace(/\.json$/, ""), f.sha]));
    const known = load(TR_KEY, {}) || {};
    for (const p of list) {
      const fp = p.file.fp, k = known[fp] || {};
      for (let tries = 0; ; tries++) {
        halt();
        let sha = there.get(fp) || null;
        if (sha && sha !== k.sha) {
          const got = await readJson("transcripts/" + fp + ".json").catch((e) => { if (e instanceof Paused || !(e instanceof SyntaxError)) throw e; return null; });
          if (got) { await C.listenTake(p.id, got.data); sha = got.sha; } else sha = null;
          k.sha = sha;
        }
        const mine = await C.store.readListen(p.id);
        if (!mine || !(mine.pieces || []).length) break;
        const text = JSON.stringify(C.listen.shareTranscript(mine)), h = hashOf(text);
        if (sha && k.sent === h) break;
        halt();
        try { k.sha = await write("transcripts/" + fp + ".json", text, sha, "Transcript of " + String(p.title || "").slice(0, 80)); k.sent = h; there.set(fp, k.sha); break; }
        catch (e) {
          if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e;
          k.sha = null;
          there.set(fp, "stale");
        }
      }
      known[fp] = k;
      keep(TR_KEY, known);
    }
  }

  // Pictures picked as collections' covers: covers/<name>, written once
  // by the device that picked it (a name is never used for another), and
  // brought down by the others. The one picture that syncs: it has no
  // link to download it from.
  async function syncCovers(pages, upOnly) {
    const names = [...new Set(pages.map((p) => p.coverPick).filter((c) => C.backup.COVER_FILE.test(c || "")))];
    if (!names.length) return 0;
    const sent = new Set(load(COVERS_KEY, []));
    let came = 0;
    for (const name of names) {
      halt();
      const bytes = await C.store.readCover(name);
      if (bytes) {
        if (!sent.has(name)) { await put("covers/" + name, null, null, "Cover", bytes); sent.add(name); }
        continue;
      }
      if (upOnly) continue;
      try {
        const got = await readBytes("covers/" + name);
        const type = C.backup.imageType(got);
        if (type === "image/jpeg" || type === "image/png") { await C.store.writeCover(name, got, type); sent.add(name); came++; }
      } catch (e) { if (e instanceof Paused) throw e; /* not sent yet by the device that picked it */ }
    }
    keep(COVERS_KEY, upOnly ? [...sent] : [...sent].filter((n) => names.includes(n)));
    return came;
  }

  // ---- Files themselves (2026-12, off until turned on) ----
  // A file read from outside (a book, a PDF, a comic) can go up whole, so
  // another device can download it. Not into the repo: a committed file
  // over 100 MB is refused and a deleted one stays in its history for
  // ever. Each goes up as an asset of one draft release ("Waypage files",
  // drafts are seen only by whoever can write the repo), named by its
  // fingerprint, and files/index.json lists them: { v, files: { fp: { name,
  // title, kind, ext, size, asset, at } }, gone: { fp: at } }. Nothing in
  // library.json changes, so a release from before this sees nothing.
  // Never audiobooks (Daniel, 2026-12: too big), Kiwix packs, streamed
  // books, notes or watched folders. A file missing on a device never
  // removes it from GitHub: only Delete everywhere does (`gone`).
  // Uploading and downloading are native (FilesSync plugin): GitHub's
  // upload host answers no browser, and an asset's download goes on to a
  // host that doesn't let a page read it.
  const FILES_PATH = "files/index.json";
  const FILES_KEY = "waypage.syncFiles"; // { sha, doc } as last read
  const FILE_MAX = 2 * 1024 * 1024 * 1024 - 1;
  const RELEASE_NAME = "Waypage files";
  const RELEASE_TAG = "waypage-files";
  const NO_FILE_SYNC = new Set(["audio", "zim"]);
  // Whether this entry's file can go up at all.
  const fileSyncable = (p) => !!(p && p.link && p.file && FP.test(p.file.fp || "") && !p.note && !p.remote && !p.audio
    && !NO_FILE_SYNC.has(p.file.kind) && (p.file.size || 0) > 0 && p.file.size <= FILE_MAX);
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const fileEntry = (f) => f && typeof f.at === "number" && typeof f.asset === "number" && typeof f.size === "number"
    ? { name: str(f.name, 200), title: str(f.title, 300), kind: str(f.kind, 12), ext: str(f.ext, 12), size: f.size, asset: f.asset, at: f.at } : null;
  // The bin holds a file deleted everywhere for BIN_DAYS, keyed by its
  // fingerprint like the list, so one file is in it once however often
  // it was added and deleted. Its asset stays until the bin lets it go.
  function cleanFiles(doc) {
    const out = { v: 1, files: {}, gone: {}, bin: {} };
    if (!doc || typeof doc !== "object") return out;
    for (const [fp, at] of Object.entries(doc.gone || {})) if (FP.test(fp) && typeof at === "number") out.gone[fp] = at;
    for (const [fp, f] of Object.entries(doc.files || {})) {
      const e = FP.test(fp) && fileEntry(f);
      if (!e || out.gone[fp] >= e.at) continue;
      out.files[fp] = Object.assign(e, { name: e.name || fp });
    }
    for (const [fp, f] of Object.entries(doc.bin || {})) {
      const e = FP.test(fp) && fileEntry(f);
      if (!e || typeof f.gone !== "number" || (out.files[fp] && out.files[fp].at >= f.gone)) continue;
      out.bin[fp] = Object.assign(e, { name: e.name || fp, gone: f.gone });
    }
    return out;
  }
  // Two lists as one: the newer entry for a file, the later deletion, and
  // a deletion wins over an entry from before it. Deletions are kept 90
  // days, so a device that comes back late doesn't send one up again.
  function mergeFiles(a, b, now = Date.now()) {
    const x = cleanFiles(a), y = cleanFiles(b), out = { v: 1, files: {}, gone: {}, bin: {} };
    for (const g of [x.gone, y.gone]) for (const [fp, at] of Object.entries(g)) if (now - at < KEEP_DELETED && !(out.gone[fp] >= at)) out.gone[fp] = at;
    for (const f of [x.files, y.files]) for (const [fp, e] of Object.entries(f)) {
      if (out.gone[fp] >= e.at) continue;
      if (!out.files[fp] || out.files[fp].at < e.at) out.files[fp] = e;
    }
    for (const b of [x.bin, y.bin]) for (const [fp, e] of Object.entries(b)) {
      if (out.files[fp] && out.files[fp].at >= e.gone) continue;
      if (!out.bin[fp] || out.bin[fp].gone < e.gone) out.bin[fp] = e;
    }
    return out;
  }
  const filesKnown = () => cleanFiles((load(FILES_KEY, {}) || {}).doc);
  async function readFiles() {
    const r = await readJson(FILES_PATH).catch((e) => { if (e instanceof Paused || !(e instanceof SyntaxError)) throw e; return null; });
    return { doc: cleanFiles(r && r.data), sha: r ? r.sha : null };
  }
  // Changes the list on GitHub with `edit(doc)`, read again and retried
  // when another device wrote first. Resolves to the list as written.
  async function editFiles(edit, message) {
    for (let tries = 0; ; tries++) {
      halt();
      const r = await readFiles();
      const doc = mergeFiles(r.doc, {});
      edit(doc);
      const out = cleanFiles(doc);
      try {
        const sha = await write(FILES_PATH, JSON.stringify(out), r.sha, message);
        keep(FILES_KEY, { sha, doc: out });
        return out;
      } catch (e) { if ((e.status !== 409 && e.status !== 422) || tries >= 3) throw e; }
    }
  }
  // The list as GitHub has it now, kept for the Files place; a file in
  // the bin past BIN_DAYS loses its asset and leaves the bin. Part of a sync.
  async function syncFiles(now = Date.now()) {
    halt();
    const r = await readFiles();
    keep(FILES_KEY, { sha: r.sha, doc: r.doc });
    const old = Object.entries(r.doc.bin).filter(([fp, e]) => now - e.gone >= BIN_DAYS * 864e5 && !r.doc.files[fp]);
    const dropped = [];
    for (const [fp, e] of old) {
      try { await dropAsset(e.asset); dropped.push([fp, e.gone]); } catch (err) { if (err instanceof Paused) throw err; }
    }
    if (!dropped.length) return r.doc;
    return editFiles((doc) => { for (const [fp, at] of dropped) if (doc.bin[fp] && doc.bin[fp].gone === at) delete doc.bin[fp]; }, "Files emptied from the bin");
  }
  const releases = () => API + "/repos/" + cfg.owner + "/" + cfg.repo + "/releases";
  // The draft release the files go in, made the first time. A release
  // holds 1000 assets; past that a second is made.
  async function fileRelease() {
    if (cfg.filesRelease) return cfg.filesRelease;
    halt();
    const r = await call(releases() + "?per_page=100");
    if (!r.ok) throw await fail(r);
    const had = (await r.json()).find((x) => x && x.name === RELEASE_NAME && x.draft && (x.assets || []).length < 990);
    let id = had && had.id;
    if (!id) {
      const made = await call(releases(), { method: "POST", body: { tag_name: RELEASE_TAG, name: RELEASE_NAME, draft: true,
        body: "Files Waypage syncs (Settings › GitHub sync › Files). Leave this draft as it is: publishing it would make nothing public in a private repo, but Waypage looks for the draft." } });
      if (!made.ok) throw await fail(made);
      id = (await made.json()).id;
    }
    cfg.filesRelease = id;
    keep(CFG_KEY, cfg);
    return id;
  }
  const fileNative = () => (C.platform && C.platform.plugin ? C.platform.plugin("FilesSync") : null);
  // Sends one file (an entry `p` read from outside) and lists it. Resolves
  // to the list, or null when it's already there or can't go.
  async function sendFile(p, onProgress) {
    const N = fileNative();
    if (!cfg || !N || !fileSyncable(p)) return null;
    const fp = p.file.fp, known = filesKnown();
    // Deleted everywhere before this copy was added: not sent again.
    if (known.files[fp] || known.gone[fp] >= (p.savedAt || 0)) return null;
    const id = await fileRelease();
    const ext = (str(p.file.ext, 12) || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
    const name = fp + "." + ext;
    let asset = null;
    const heard = onProgress && N.addListener ? await N.addListener("progress", (e) => { if (e && e.id === fp) onProgress(e.done, e.total); }) : null;
    try {
      halt();
      asset = await N.upload({ id: fp, uri: p.link, size: p.file.size, token: cfg.token,
        url: "https://uploads.github.com/repos/" + cfg.owner + "/" + cfg.repo + "/releases/" + id + "/assets?name=" + encodeURIComponent(name) });
    } catch (e) {
      // Sent before (the list wasn't written): use that one.
      if (String(e && e.code) === "422") asset = await findAsset(id, name);
      else if (String(e && e.code) === "404") { delete cfg.filesRelease; keep(CFG_KEY, cfg); throw new SyncError(t("Waypage's files release is gone from GitHub. It's made again on the next sync.")); }
      else throw new SyncError(t("Couldn't send {name}: {why}", { name: p.title || p.file.name || name, why: (e && e.message) || e }));
      if (!asset) throw new SyncError(t("Couldn't send {name}.", { name: p.title || name }));
    } finally {
      if (heard && heard.remove) heard.remove();
    }
    const entry = { name: str(p.file.name, 200) || name, title: str(p.title, 300), kind: str(p.file.kind, 12), ext, size: p.file.size, asset: Number(asset.id), at: Date.now() };
    return editFiles((doc) => { if (!(doc.gone[fp] >= (p.savedAt || 0))) { delete doc.gone[fp]; doc.files[fp] = entry; } }, "File: " + (p.title || name).slice(0, 60));
  }
  async function findAsset(id, name) {
    for (let page = 1; page < 12; page++) {
      const r = await call(releases() + "/" + id + "/assets?per_page=100&page=" + page);
      if (!r.ok) throw await fail(r);
      const list = await r.json();
      const hit = list.find((a) => a && a.name === name);
      if (hit || list.length < 100) return hit || null;
    }
    return null;
  }
  async function dropAsset(asset) {
    const r = await call(releases() + "/assets/" + asset, { method: "DELETE" });
    if (!r.ok && r.status !== 404) throw await fail(r);
  }
  // Downloads a listed file into this device's cache; resolves to its uri.
  async function getFile(fp, onProgress) {
    const N = fileNative(), e = filesKnown().files[fp];
    if (!cfg || !N || !e) throw new SyncError(t("That file isn't on GitHub any more."));
    const heard = onProgress && N.addListener ? await N.addListener("progress", (x) => { if (x && x.id === fp) onProgress(x.done, x.total); }) : null;
    try {
      const got = await N.download({ id: fp, token: cfg.token, name: fp + "." + (e.ext || "bin"),
        url: releases() + "/assets/" + e.asset });
      return got.uri;
    } catch (x) {
      if (String(x && x.code) === "cancelled") throw x;
      throw new SyncError(String(x && x.code) === "404" ? t("That file isn't on GitHub any more.") : t("Couldn't download it: {why}", { why: (x && x.message) || x }));
    } finally {
      if (heard && heard.remove) heard.remove();
    }
  }
  // Delete everywhere: off the list for every device, into the bin.
  async function goneFile(fp) {
    if (!cfg || !FP.test(fp)) return;
    await editFiles((doc) => {
      const at = Date.now();
      if (doc.files[fp]) doc.bin[fp] = Object.assign({}, doc.files[fp], { gone: at });
      delete doc.files[fp]; doc.gone[fp] = at;
    }, "File deleted everywhere");
  }
  // Out of the bin and back on every device's list.
  async function restoreFile(fp) {
    if (!cfg || !FP.test(fp)) return;
    await editFiles((doc) => {
      const e = doc.bin[fp];
      if (!e) return;
      delete doc.bin[fp]; delete doc.gone[fp];
      if (!doc.files[fp]) { const f = Object.assign({}, e, { at: Date.now() }); delete f.gone; doc.files[fp] = f; }
    }, "File brought back");
  }

  // A library file from GitHub, down to what Waypage writes.
  function clean(doc) {
    const pages = [];
    for (const raw of doc.pages) {
      const id = raw && typeof raw.id === "string" && /^[a-z0-9]{4,24}$/.test(raw.id) ? raw.id : null;
      const m = id && C.backup.cleanMeta(raw, id);
      if (!m) continue;
      for (const k of DEVICE) delete m[k];
      pages.push(m);
    }
    const deleted = {}, files = {};
    for (const [id, at] of Object.entries(doc.deleted || {})) if (typeof at === "number") deleted[id] = at;
    for (const [id, f] of Object.entries(doc.files || {})) {
      if (!f || typeof f.at !== "number" || typeof f.sha !== "string") continue;
      files[id] = { at: f.at, sha: f.sha };
      if (Array.isArray(f.packs) && f.packs.every((s) => typeof s === "string")) files[id].packs = f.packs.slice(0, 64);
      // A note's data files (notes/<id>/<name>): their shas by name.
      if (f.note && typeof f.note === "object") {
        const n = {};
        for (const [name, sha] of Object.entries(f.note).slice(0, 600)) if (NOTE_FILE.test(name) && typeof sha === "string") n[name] = sha;
        files[id].note = n;
      }
    }
    const out = { format: 1, pages, deleted, files };
    const outside = cleanOutside(doc.outside);
    if (Object.keys(outside).length) out.outside = outside;
    if (Array.isArray(doc.feeds)) {
      out.feeds = doc.feeds.map((f) => C.backup.cleanFeed(f)).filter(Boolean).map(feedShare);
      out.feedsGone = {};
      for (const [u, at] of Object.entries(doc.feedsGone || {})) if (typeof at === "number") out.feedsGone[u] = at;
    }
    if (typeof doc.feedsSeen === "number" && doc.feedsSeen > 0) out.feedsSeen = doc.feedsSeen;
    // The word filter's global list (2026-12), the newer copy winning.
    // Without filter.js (it failed to load) it goes through as it came.
    if (doc.filter && typeof doc.filter === "object") { const f = C.backup.filterOf(doc.filter); if (f) out.filter = f; }
    return out;
  }

  C.sync = {
    NOTE_MAX: NOTE_BASE_MAX,
    // A note whose PDF is over the cap stays on its device (2026-11).
    tooBig: (p) => !!(p && p.note && (p.noteBytes || 0) > NOTE_BASE_MAX),
    FORMAT, needed, TooOld, formatOf, Missing, restoreMissing, set dropMissing(n) { dropOk = n; },
    // Sync anyway (2026-11): this run of the app syncs a library of that format.
    set anyway(need) { anyway = Math.max(anyway, Number(need) || 0); },
    FILE_MAX, fileSyncable, cleanFiles, mergeFiles, sendFile, getFile, goneFile, restoreFile, syncFiles, BIN_DAYS, get files() { return filesKnown(); }, get canSyncFiles() { return !!fileNative(); },
    merge, mergeTags, mergeMarks, mergeInk, mergeListen, mergeOutside, cleanOutside, outsideOf, outsideOnto, mergeFeeds, oneCopyEach, outgoing, incoming, sendBatches, blobSha, progressOver: placesOver, progressChanged: placesChanged, progressOf: placesOf, lean, carries, connect, disconnect, run, SyncError, KEY_URL, NEW_REPO_URL, tokenIn, setupLink,
    share, clean, same, urlKey, sameUrl, peek, poll, parseHistory, history, target, printOf, libraryPrint, distinct, revertPlan, revertChanges, inkDiff, noteFilesIn, noteFilesKeep, noteFolders, noteListing, noteTitle, readText, readBytes,
    // This device's name in the commits it writes, and a one-off line for
    // the sync after a put-back (cleared when that sync ends).
    set device(v) { who = String(v || "").replace(/[\r\n·]/g, " ").trim().slice(0, 40); },
    set note(v) { putBack = String(v || "").replace(/[\r\n·]/g, " ").trim().slice(0, 60); },
    // What this device last saw on GitHub for a file read from outside.
    outsideKnown(fp) { const b = load(BASE_KEY, null); return (b && b.outside && b.outside[fp] && cleanOutside({ [fp]: b.outside[fp] })[fp]) || null; },
    get on() { return !!cfg; },
    space, SPACE,
    get used() { return cfg && typeof cfg.size === "number" ? cfg.size * 1024 : null; },
    // Connected before 1.29.1's steps, so with a token for All
    // repositories (1.30.1). Gone once a new token is connected.
    get oldToken() { return !!cfg && !cfg.scoped; },
    get account() { return cfg ? cfg.owner + "/" + cfg.repo : ""; },
    get running() { return !!running; },
    get last() { return last; },
    get progress() { return progress; },
    get links() { return !!(cfg && cfg.links); },
    // What this device syncs (1.47.0): clips, feeds, newsletters, stats, Anki.
    get what() { return { clips: true, notes: true, feeds: true, newsletters: true, stats: true, anki: true, activity: false, transcripts: true, files: false, ...((cfg && cfg.what) || {}) }; },
    setWhat(k, v) {
      if (!cfg) return;
      cfg.what = { ...this.what, [k]: !!v };
      // Share reading activity turned off takes its file away next sync.
      if (k === "activity") { if (v) delete cfg.activityGone; else cfg.activityGone = true; keep(ACT_KEY, null); }
      keep(CFG_KEY, cfg);
    },
    // Which kinds Share reading activity lists (2026-11).
    get shareKinds() { return { ...(C.activity ? C.activity.DEFAULT_KINDS : {}), ...((cfg && cfg.shareKinds) || {}) }; },
    setShareKind(k, v) { if (!cfg) return; cfg.shareKinds = { ...this.shareKinds, [k]: !!v }; keep(CFG_KEY, cfg); },
    get paused() { return !!(cfg && cfg.paused); },
    set paused(v) { if (!cfg) return; if (v) cfg.paused = true; else delete cfg.paused; keep(CFG_KEY, cfg); },
    set links(v) { if (!cfg) return; if (v) cfg.links = true; else delete cfg.links; keep(CFG_KEY, cfg); },
  };
})();
