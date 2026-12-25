// Waypage's shell (1.14.0): tags, collections, what a clip
// keeps, picking several, the library's sheets, export, import and
// watched folders. See app.js for how the parts share.
// ---- Tags ----
// Any number per page, as typed (trimmed, at most 32 characters), with
// case-insensitive duplicates dropped.

const cleanTag = (t) => String(t).replace(/\s+/g, " ").trim().slice(0, 32);
// A collection's, series' or feed's name: long enough for any real title.
// backup.js caps synced and imported names at the same 200.
const NAME_MAX = 200;
const cleanName = (t) => String(t).replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
const sameTag = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

function allTags() {
  const counts = new Map();
  for (const p of state.pages) for (const t of p.tags || []) {
    const k = [...counts.keys()].find((x) => sameTag(x, t)) || t;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}

// Highlight tags (2026-11) are their own list, never the clips' tags: on a
// highlight's `tags`, most used first.
function allMarkTags() {
  const counts = new Map();
  const count = (t) => { const k = [...counts.keys()].find((x) => sameTag(x, t)) || t; counts.set(k, (counts.get(k) || 0) + 1); };
  for (const p of state.pages) {
    for (const m of p.marks || []) for (const t of m.tags || []) count(t);
    // A comment bubble's tags are a highlight's (2026-11): one list, most used first.
    if (typeof inkNotes === "function") for (const n of inkNotes(p)) for (const t of n.tags) count(t);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}

// `has` plus `more`, without case-insensitive repeats.
function withTags(has, more) {
  const out = [...(has || [])];
  for (const t of more) if (!out.some((x) => sameTag(x, t))) out.push(t);
  return out;
}

// What a tag is on (2026-11): its clips, and a collection counts once,
// so one story's tags don't read as a hundred clips.
function tagUse(tag) {
  let clips = 0;
  const folders = new Set();
  for (const p of state.pages) {
    if (!(p.tags || []).some((x) => sameTag(x, tag))) continue;
    if (p.folder) folders.add(p.folder.toLowerCase()); else clips++;
  }
  return { clips, folders: folders.size };
}
function tagUseLine(tag) {
  const u = tagUse(tag);
  const c = u.clips ? tn(u.clips, "1 clip", "{n} clips") : "";
  const f = u.folders ? tn(u.folders, "1 collection", "{n} collections") : "";
  return c && f ? t("{clips} · {collections}", { clips: c, collections: f }) : c || f;
}

// A tag renamed everywhere; to a name another tag has, the two become one.
async function renameTag(from, to) {
  const name = cleanTag(to);
  if (!name) return;
  const into = allTags().find((x) => sameTag(x, name) && !sameTag(x, from)) || name;
  for (const p of state.pages) {
    if (!(p.tags || []).some((x) => sameTag(x, from))) continue;
    p.tags = withTags(p.tags.map((x) => (sameTag(x, from) ? into : x)), []);
  }
  if (state.filter.startsWith("#") && sameTag(state.filter.slice(1), from)) { state.filter = "#" + into; store(FILTER_KEY, state.filter); }
  await C.store.writeIndex(state.pages);
  syncSoon();
  renderLibrary();
  return into;
}
// Off every clip; the clips stay. Undo puts it back where it was.
async function deleteTag(tag) {
  const had = state.pages.filter((p) => (p.tags || []).some((x) => sameTag(x, tag)));
  const was = new Map(had.map((p) => [p, p.tags.slice()]));
  for (const p of had) p.tags = p.tags.filter((x) => !sameTag(x, tag));
  await C.store.writeIndex(state.pages);
  syncSoon();
  renderLibrary();
  toast(t("Deleted #{tag}", { tag }), t("Undo"), async () => {
    for (const [p, tags] of was) p.tags = tags;
    await C.store.writeIndex(state.pages);
    syncSoon();
    renderLibrary();
    if (state.section) renderSection();
  });
}

// A site's own tags on a new clip (Settings › Library › Tags): offered on
// the clip (the default), added when you already have the tag, all
// added, or not read.
const SITE_TAGS_HOW_KEY = "waypage.siteTagsHow";
const siteTagsHow = () => load(SITE_TAGS_HOW_KEY, "suggest");
function takeSiteTags(meta) {
  const how = siteTagsHow();
  if (how === "off") { delete meta.siteTags; return; }
  const got = meta.siteTags ? meta.siteTags.tags.map(cleanTag).filter(Boolean) : [];
  if (!got.length || how === "suggest") return;
  const known = allTags();
  const take = how === "all" ? got.map((x) => known.find((k) => sameTag(k, x)) || x)
    : got.map((x) => known.find((k) => sameTag(k, x))).filter(Boolean);
  if (take.length) meta.tags = withTags(meta.tags, take);
}
// The site's tags a clip (or a collection's clips) doesn't have yet.
function siteSuggestions(list) {
  const from = list.find((p) => p.siteTags && p.siteTags.tags && p.siteTags.tags.length);
  if (!from) return null;
  const has = (x) => list.every((p) => (p.tags || []).some((y) => sameTag(y, x)));
  const tags = from.siteTags.tags.map(cleanTag).filter((x) => x && !has(x));
  return tags.length ? { site: from.siteTags.site, tags } : null;
}

// Tags as chips (2026-11, was a drop-down): the ones on, with ×, then the
// rest of your tags to add with a tap, New tag, and the site's own tags
// as dashed suggestions. `list` is one clip or a collection's clips: a
// tag on all of them is on, one on some is dashed with how many.
const TAG_CHIPS = 10;
let tagChipsAll = false, tagChipsTyping = false;
function tagChips(list, redraw) {
  const n = list.length;
  const on = (x) => list.filter((p) => (p.tags || []).some((y) => sameTag(y, x))).length;
  const write = async (change) => {
    list.forEach(change);
    await C.store.writeIndex(state.pages);
    syncSoon();
    renderLibrary();
    if (state.folder) renderFolder();
    redraw();
  };
  const add = (raw) => {
    const x = cleanTag(raw);
    if (!x) return Promise.resolve();
    const name = allTags().find((k) => sameTag(k, x)) || x;
    return write((p) => { p.tags = withTags(p.tags, [name]); });
  };
  const drop = (x) => write((p) => { p.tags = (p.tags || []).filter((y) => !sameTag(y, x)); });
  const tags = allTags();
  const all = tags.filter((x) => on(x) === n), some = tags.filter((x) => on(x) && on(x) < n), rest = tags.filter((x) => !on(x));
  const shown = tagChipsAll ? rest : rest.slice(0, TAG_CHIPS);
  const input = el("input", { class: "tag-input new-tag", type: "text", placeholder: t("New tag"), "aria-label": t("Name the new tag"),
    maxlength: "32", enterkeyhint: "done", autocapitalize: "off", hidden: !tagChipsTyping || undefined });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    tagChipsTyping = true;
    add(input.value);
  });
  if (tagChipsTyping) {
    tagChipsTyping = false;
    setTimeout(() => { const i = document.querySelector(".sheet:not([hidden]) .new-tag"); if (i) i.focus({ preventScroll: true }); }, 0);
  }
  const chip = (x) => {
    const k = on(x), full = k === n;
    return el("button", { class: "chip" + (full ? " on" : k ? " some" : ""), type: "button", "aria-pressed": full ? "true" : k ? "mixed" : "false",
      "aria-label": full ? t("Remove tag {t}", { t: x }) : k ? t("{tag}, on {k} of {n}, add to all", { tag: x, k, n }) : t("{tag}, add", { tag: x }),
      onclick: () => (full ? drop(x) : add(x)) },
    x, full ? el("span", { class: "chip-x", "aria-hidden": "true" }, "×") : k ? el("span", { class: "chip-n" }, k + "/" + n) : null);
  };
  const site = siteSuggestions(list);
  return el("div", { class: "tag-chips" },
    el("div", { class: "chips" }, ...all.map(chip), ...some.map(chip), ...shown.map(chip),
      rest.length > shown.length ? el("button", { class: "chip chip-quiet", type: "button", onclick: () => { tagChipsAll = true; redraw(); } },
        t("{n} more", { n: rest.length - shown.length })) : null,
      el("button", { class: "chip chip-quiet", type: "button", onclick: () => { input.hidden = false; input.focus(); } }, t("+ New tag"))),
    input,
    site ? el("p", { class: "meta tag-from" }, t("From {site}", { site: site.site })) : null,
    site ? el("div", { class: "chips" }, ...site.tags.map((x) => el("button", { class: "chip some", type: "button", "aria-label": t("{tag}, add", { tag: x }),
      onclick: () => add(x) }, "+ " + x)),
      site.tags.length > 1 ? el("button", { class: "chip chip-quiet", type: "button", onclick: () => write((p) => {
        const known = allTags();
        p.tags = withTags(p.tags, site.tags.map((x) => known.find((k) => sameTag(k, x)) || x));
      }) }, t("Add all {n}", { n: site.tags.length })) : null) : null);
}

// ---- Folders ----
// An ordered run of pages, like a web novel's chapters. A page is in at
// most one, named by `folder` on its index entry. Names match like tags,
// ignoring case. Each has its own number there (`folderNo`, Daniel
// 2026-11-27), which sorting never changes: the collection's order is its
// numbers, and `folderAt` follows them for apps from before numbers.

// The pages of every folder, grouped once and kept while no page moved,
// came or went (1.2.0). Each redraw of the library asked for every
// collection's pages and scanned every clip each time, which was most
// of the time a page landing cost in a big library. The check is a pass
// over the pages (the same objects, in the same folders, at the same
// places), so a change made anywhere is seen at the next ask.
let folderCache = { list: [], f: [], at: [], no: [], fin: [], by: new Map(), names: [], hostOnly: new Map() };
// That check is itself a pass over every clip, and one draw of the
// library asks hundreds of times (each collection's count, favourite,
// series and picture): with 2,500 clips most of going back to the
// library (2026-12). A draw moves no clip, so it checks once.
let folderHeld = null;
function holdFolders(draw) {
  if (folderHeld) return draw();
  folderHeld = folderIndex();
  try { return draw(); } finally { folderHeld = null; }
}
// The collection a series' clip says it sits in, lower-cased, or "".
const hostMark = (p) => (p.folder && p.folderSeries && p.folderIn ? String(p.folderIn).toLocaleLowerCase() : "");
function folderIndex() {
  if (folderHeld) return folderHeld;
  const pages = state.pages, c = folderCache;
  let same = c.list.length === pages.length;
  for (let i = 0; same && i < pages.length; i++) {
    const p = pages[i];
    same = c.list[i] === p && c.f[i] === p.folder && c.at[i] === (p.folderAt || p.savedAt || 0) && c.no[i] === p.folderNo && c.fin[i] === hostMark(p);
  }
  if (same) return c;
  const by = new Map(), names = [];
  for (const p of pages) {
    if (!p.folder) continue;
    const k = p.folder.toLocaleLowerCase();
    let g = by.get(k);
    if (!g) { g = []; by.set(k, g); names.push(p.folder); }
    g.push(p);
  }
  for (const [k, g] of by) { numberFolder(g, k); g.sort(byNumber); }
  // A collection made from a series' menu holds only series (2026-12): no
  // clip of its own, so it exists through the `folderIn` they carry.
  const hostOnly = new Map();
  for (const p of pages) {
    const h = hostMark(p);
    if (h && !by.has(h) && !hostOnly.has(h) && h !== p.folder.toLocaleLowerCase()) hostOnly.set(h, p.folderIn);
  }
  folderCache = { list: pages.slice(), f: pages.map((p) => p.folder), at: pages.map((p) => p.folderAt || p.savedAt || 0), no: pages.map((p) => p.folderNo), fin: pages.map(hostMark), by, names, hostOnly };
  return folderCache;
}

// A clip's number in its collection, or null.
const noOf = (p) => (typeof p.folderNo === "number" && Number.isFinite(p.folderNo) && p.folderNo >= 0 ? p.folderNo : null);
const folderPlace = (p) => p.folderAt || p.savedAt || 0;
const byNumber = (a, b) => (noOf(a) ?? Infinity) - (noOf(b) ?? Infinity) || folderPlace(a) - folderPlace(b);
const showNo = (n) => String(n);
// Numbers for the clips in a collection without one (Daniel 2026-11-27):
// a collection from before numbers gets 1, 2, 3 in its order (a linked
// one its site's, where this device has read the list). After that a
// clip coming in gets the number it had here before it was deleted, if
// free, else the one after the highest: it never fills a gap. Ones saved
// in front of all the rest (Save earlier) go before 1 and push the rest
// up. Two clips with one number (each added on its own device between
// syncs) keep it for the one there first; the other goes on the end.
function numberFolder(g, key) {
  g.sort((a, b) => folderPlace(a) - folderPlace(b));
  const taken = new Set();
  for (const p of g) {
    const n = noOf(p);
    if (n == null) { delete p.folderNo; continue; }
    if (taken.has(n)) delete p.folderNo; else taken.add(n);
  }
  const fresh = g.filter((p) => p.folderNo === undefined);
  if (!fresh.length) return;
  const was = numbersGone(key);
  if (!taken.size) {
    const site = typeof sourceNo === "function" && g.some((p) => p.source) ? (p) => sourceNo(g[0].folder, p.url) : () => null;
    for (const p of g) { const n = site(p); if (n != null && !taken.has(n)) { p.folderNo = n; taken.add(n); } }
    let top = taken.size ? Math.max(...taken) : 0;
    for (const p of g) if (p.folderNo === undefined) { p.folderNo = ++top; taken.add(top); }
    return;
  }
  const first = Math.min(...g.filter((p) => p.folderNo !== undefined).map(folderPlace));
  const before = fresh.filter((p) => folderPlace(p) < first);
  let top = Math.max(...taken);
  for (const p of fresh) {
    if (before.includes(p)) continue;
    const n = was[numberKey(p)];
    if (typeof n === "number" && !taken.has(n)) p.folderNo = n;
    else p.folderNo = ++top;
    taken.add(p.folderNo);
    top = Math.max(top, p.folderNo);
  }
  if (!before.length) return;
  const low = Math.ceil(Math.min(...taken));
  const up = Math.max(0, before.length + 1 - low);
  if (up) for (const p of g) if (p.folderNo !== undefined) p.folderNo += up;
  before.forEach((p, i) => { p.folderNo = low + up - before.length + i; });
}

// The number a deleted clip had, kept on this device so it gets it back
// when saved again (Daniel 2026-11-27): { [lower-case name]: { key: n } }.
const NUMBERS_KEY = "waypage.collectionNumbers";
const NUMBERS_MAX = 2000;
const numberKey = (p) => p.url || (p.file && p.file.fp) || p.id;
const numbersGone = (key) => (load(NUMBERS_KEY, {}) || {})[key] || {};
function keepNumbers(list) {
  const all = load(NUMBERS_KEY, {}) || {};
  let changed = false;
  for (const p of list) {
    if (!p.folder || noOf(p) == null) continue;
    const key = p.folder.toLocaleLowerCase();
    const had = all[key] || {};
    had[numberKey(p)] = p.folderNo;
    const keys = Object.keys(had);
    if (keys.length > NUMBERS_MAX) for (const k of keys.slice(0, keys.length - NUMBERS_MAX)) delete had[k];
    all[key] = had;
    changed = true;
  }
  if (changed) store(NUMBERS_KEY, all);
}
function folderPages(name) {
  const g = folderIndex().by.get(String(name).toLocaleLowerCase());
  return g ? g.slice() : [];
}

const allFolders = () => folderIndex().names.slice();
// Collections holding only series, with no clip of their own: they are
// not in allFolders (nothing else expects a collection without clips).
const hostOnlyFolders = () => [...folderIndex().hostOnly.values()];
const isHostOnly = (name) => !!name && folderIndex().hostOnly.has(String(name).toLocaleLowerCase());
// The name as it is written, for a collection with clips or without.
const folderCanon = (name) => (folderPages(name)[0] || {}).folder || folderIndex().hostOnly.get(String(name).toLocaleLowerCase()) || "";
// What a tile counts: a collection's own clips, or its series' clips.
const shelfPages = (name) => (isHostOnly(name) ? seriesInside(name).flatMap(folderPages) : folderPages(name));

// A favourite collection (0.30.9): a mark on its clips, so it goes
// wherever they go, through a rename, a backup and sync, like a clip's.
// Any of its clips carrying it makes the collection a favourite.
const folderFav = (name) => folderPages(name).some((p) => p.folderFav);
function setFolderFav(name, on) {
  const now = Date.now();
  for (const p of folderPages(name)) {
    if (on) { p.folderFav = true; p.folderFavAt = p.folderFavAt || now; }
    else { delete p.folderFav; delete p.folderFavAt; }
  }
}
// A clip moving to another collection takes that one's mark and picked
// cover, or none.
function joinFav(p, name) {
  const on = name && folderPages(name).some((x) => x !== p && x.folderFav);
  if (on) { p.folderFav = true; p.folderFavAt = Date.now(); } else { delete p.folderFav; delete p.folderFavAt; }
  // Share reading activity's collection mark goes the same way.
  if (name && folderPages(name).some((x) => x !== p && x.folderNoShare)) p.folderNoShare = true; else delete p.folderNoShare;
  joinTags(p, name);
  // The collection's filter list (2026-12): the newest its clips have.
  const top = name ? newestFolderFilter(folderPages(name).filter((x) => x !== p)) : null;
  if (top && top.folderFilterAt) { if (top.folderFilter) p.folderFilter = JSON.parse(JSON.stringify(top.folderFilter)); else delete p.folderFilter; p.folderFilterAt = top.folderFilterAt; }
  else { delete p.folderFilter; delete p.folderFilterAt; }
  const pick = name ? coverPick(folderPages(name).filter((x) => x !== p)) : "";
  if (pick) p.coverPick = pick; else delete p.coverPick;
  const status = name ? pickedStatus(folderPages(name).filter((x) => x !== p)) : "";
  if (status) p.statusPick = status; else delete p.statusPick;
  if (name && folderPages(name).some((x) => x !== p && x.folderNoStatus)) p.folderNoStatus = true; else delete p.folderNoStatus;
  joinSeries(p, name);
  // Its number comes from the collection it joins (numberFolder).
  delete p.folderNo;
}

// A series (2026-11): a collection marked as one, on its clips like a
// favourite, with `folderIn` naming the collection it sits in. Nothing
// else changes, so an app without series (an older one, or another
// device on one) shows it as a plain collection and no clip moves. One
// clip still carrying the mark is enough: the rest take it back.
let seriesMemo = null;
function seriesInfo() {
  if (seriesMemo) return seriesMemo;
  const idx = folderIndex(), marked = new Set(), into = new Map();
  let heal = false;
  for (const [k, list] of idx.by) {
    // A clip behind on its collection's filter list (2026-12) takes the newest.
    if (list.some((p) => (p.folderFilterAt || 0) !== (list[0].folderFilterAt || 0))) heal = true;
    const m = list.find((p) => p.folderSeries);
    if (!m) continue;
    marked.add(k);
    const host = (list.find((p) => p.folderIn) || {}).folderIn;
    if (host) into.set(k, host.toLocaleLowerCase());
    if (list.some((p) => !p.folderSeries || (p.folderIn || "") !== (host || ""))) heal = true;
  }
  const hostOf = new Map();
  for (const [k, h] of into) if ((idx.by.has(h) || idx.hostOnly.has(h)) && !marked.has(h) && h !== k) hostOf.set(k, idx.by.has(h) ? idx.by.get(h)[0].folder : idx.hostOnly.get(h));
  seriesMemo = { marked, hostOf };
  queueMicrotask(() => { seriesMemo = null; });
  if (heal) setTimeout(healSeries);
  return seriesMemo;
}
const isSeriesFolder = (name) => !!name && seriesInfo().marked.has(String(name).toLocaleLowerCase());
const seriesHost = (name) => (name && seriesInfo().hostOf.get(String(name).toLocaleLowerCase())) || "";
const seriesInside = (name) => allFolders().filter((f) => sameTag(seriesHost(f), name));
const plainFolders = () => allFolders().filter((f) => !isSeriesFolder(f));
function joinSeries(p, name) {
  const mates = name ? folderPages(name).filter((x) => x !== p) : [];
  const host = (mates.find((x) => x.folderIn) || {}).folderIn;
  if (mates.some((x) => x.folderSeries)) p.folderSeries = true; else delete p.folderSeries;
  if (p.folderSeries && host) p.folderIn = host; else delete p.folderIn;
}
const newestFolderFilter = (list) => list.reduce((a, x) => ((x.folderFilterAt || 0) > ((a && a.folderFilterAt) || 0) ? x : a), null);
async function healSeries() {
  let changed = false;
  for (const [, list] of folderIndex().by) {
    // The collection's filter list: every clip takes the newest (a sync
    // may have brought a change to one of them).
    const top = newestFolderFilter(list);
    if (top && top.folderFilterAt) for (const p of list) {
      if ((p.folderFilterAt || 0) >= top.folderFilterAt) continue;
      if (top.folderFilter) p.folderFilter = JSON.parse(JSON.stringify(top.folderFilter)); else delete p.folderFilter;
      p.folderFilterAt = top.folderFilterAt;
      changed = true;
    }
    if (!list.some((p) => p.folderSeries)) continue;
    const host = (list.find((p) => p.folderIn) || {}).folderIn;
    for (const p of list) {
      if (!p.folderSeries) { p.folderSeries = true; changed = true; }
      if (host && p.folderIn !== host) { p.folderIn = host; changed = true; }
    }
  }
  seriesMemo = null;
  if (changed) await C.store.writeIndex(state.pages);
  // The clip open now paints a series list that changed under it.
  if (changed && state.open && inFolder(state.open)) applyFilter();
}
function markSeries(name, on, host) {
  for (const p of folderPages(name)) {
    if (on) p.folderSeries = true; else delete p.folderSeries;
    if (on && host) p.folderIn = host; else delete p.folderIn;
  }
  seriesMemo = null;
}

// "Tag new clips" (folderTagNew, on its clips like folderFav): a clip
// joining the collection takes the tags every clip already in it shares.
function joinTags(p, name, on) {
  const mates = name ? folderPages(name).filter((x) => x !== p) : [];
  if (!on && !mates.some((x) => x.folderTagNew)) { delete p.folderTagNew; return; }
  p.folderTagNew = true;
  const shared = mates.length ? (mates[0].tags || []).filter((t) => mates.every((x) => (x.tags || []).some((y) => sameTag(y, t)))) : [];
  if (shared.length) p.tags = withTags(p.tags, shared);
}
// The story page's tags, kept on each of a collection's clips (like
// folderFav) for its Tags sheet to offer; Website sync refreshes them.
async function keepStoryTags(name, got) {
  if (!got || !got.tags || !got.tags.length) return;
  const was = JSON.stringify(got);
  let changed = false;
  for (const p of folderPages(name)) if (JSON.stringify(p.siteTags || null) !== was) { p.siteTags = got; changed = true; }
  if (changed) await C.store.writeIndex(state.pages);
}
// Where the story stands on its site (2026-11): "completed", "ongoing",
// "hiatus", "stubbed", "dropped" or "inactive", kept on each of a
// collection's clips like its site's tags; Website sync refreshes it. A
// page that no longer says leaves the last word in place.
const STORY_STATUS = { completed: () => t("Completed"), ongoing: () => t("Ongoing"), hiatus: () => t("On hiatus"), stubbed: () => t("Stubbed"), dropped: () => t("Dropped"), inactive: () => t("Inactive") };
// What story pages read lately said, by address, for the chapters a
// save then files under them.
const seenStatus = new Map();
function noteStatus(found) {
  if (found && found.status && STORY_STATUS[found.status] && found.page) seenStatus.set(urlKey(found.page), found.status);
  return found;
}
async function keepStoryStatus(name, got) {
  if (!got || !STORY_STATUS[got]) return;
  let changed = false;
  for (const p of folderPages(name)) if (p.siteStatus !== got) { p.siteStatus = got; changed = true; }
  if (changed) await C.store.writeIndex(state.pages);
}
// The site's word, unless Website sync's "Status from the site" is off
// (`folderNoStatus`); else the one picked in Edit (`statusPick`). Both
// are on every clip, synced like coverPick.
const siteStatusOf = (list) => { const p = list.find((x) => STORY_STATUS[x.siteStatus]); return p ? p.siteStatus : ""; };
const pickedStatus = (list) => { const p = list.find((x) => STORY_STATUS[x.statusPick]); return p ? p.statusPick : ""; };
const siteStatusOn = (list) => !list.some((x) => x.folderNoStatus);
const siteSays = (list) => (siteStatusOn(list) ? siteStatusOf(list) : "");
const folderStatus = (list) => siteSays(list) || pickedStatus(list);
async function setFolderStatus(name, key, value) {
  for (const p of folderPages(name)) { if (value) p[key] = value; else delete p[key]; }
  await C.store.writeIndex(state.pages);
  syncSoon();
  renderLibrary();
  renderFolder();
}
// Edit's Status row (2026-11, Daniel): picked by hand for a story whose
// site doesn't say. While the site's word shows it's hidden; Website
// sync's "Status from the site" turns that off (Daniel 2026-11-23).
function statusRow(list) {
  return pickRow({ label: t("Status"), cls: "status-pick",
    options: [{ value: "", label: t("None") }, ...Object.keys(STORY_STATUS).map((s) => ({ value: s, label: statusName(s) }))],
    get: () => pickedStatus(list), set: (v) => setFolderStatus(state.folder, "statusPick", v) });
}
const statusName = (s) => (STORY_STATUS[s] ? STORY_STATUS[s]() : "");
// Read to the end of a story that isn't finished on its site: caught up,
// not done (Daniel: you can't finish what's still being written).
const caughtUp = (list) => { const s = folderStatus(list); return !!s && s !== "completed"; };
async function setFolderTagNew(name, on) {
  for (const p of folderPages(name)) { if (on) p.folderTagNew = true; else delete p.folderTagNew; }
  await C.store.writeIndex(state.pages);
  syncSoon();
  toast(on ? t("New clips in {name} get its tags", { name: name }) : t("New clips in {name} come untagged", { name: name }));
}

// A folder's name as already spelled, if one by that name exists.
const folderName = (name) => allFolders().find((n) => sameTag(n, cleanName(name))) || cleanName(name);

// The page to carry on with: the first one not finished, else the first.
// The clip to go on with in a collection: the one read last, or the
// first unfinished one after it (1.10.1). The first unfinished one in
// the whole list sent a reader at chapter 144 back to a chapter 59 they
// had skipped. Nothing read yet: the first unfinished one.
function folderNextIndex(list) {
  let last = -1;
  list.forEach((p, i) => { if ((p.finished || (p.at || 0) > 0.02) && (p.readAt || 0) > ((list[last] && list[last].readAt) || 0)) last = i; });
  if (last >= 0) {
    if (!list[last].finished) return last;
    const after = list.findIndex((p, i) => i > last && !p.finished);
    if (after >= 0) return after;
  }
  return list.findIndex((p) => !p.finished);
}
function folderNext(list) {
  const i = folderNextIndex(list);
  return i < 0 ? list[0] : list[i];
}

// A book or comic that names its series (Unreleased, from Kavita: CBZ
// ComicInfo, an EPUB's series) goes into that series' collection, or the
// one it's already going into, before the first volume numbered after it,
// so the collection reads 1, 2, 3 however they were added.
function fileSeries(p) {
  const name = p.folder || (p.series && cleanName(p.series) ? folderName(p.series) : "");
  if (!name) return;
  const list = folderPages(name).filter((q) => q !== p);
  if (!p.folder) { p.folder = name; joinFav(p, name); }
  p.folderAt = Date.now();
  const n = Number(p.volume);
  if (!Number.isFinite(n) || p.volume == null) return;
  // Its volume is its number there, when free (2026-11-27).
  if (n >= 0 && n < 1e7 && !list.some((q) => noOf(q) === n)) p.folderNo = n;
  const i = list.findIndex((q) => q.volume != null && Number.isFinite(Number(q.volume)) && Number(q.volume) > n);
  if (i < 0) return;
  const at = (q) => q.folderAt || q.savedAt || 0;
  p.folderAt = i > 0 ? (at(list[i - 1]) + at(list[i])) / 2 : at(list[i]) - 1000;
}

async function setFolder(p, name) {
  const clean = name && cleanName(name);
  if (clean) {
    if (p.folder && sameTag(p.folder, clean)) return;
    keepNumbers([p]);
    p.folder = folderName(clean);
    p.folderAt = p.movedAt = Date.now();
    joinFav(p, p.folder);
  } else {
    keepNumbers([p]);
    delete p.folder;
    delete p.folderAt;
    p.movedAt = Date.now();
    joinFav(p, null);
  }
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
}

// A folder in the library's Folders row: its first picture, its name and
// how much of it is read.
// What a collection is made of, by the library's own parts: "8 clips,
// 2 files". A copy made from a file is a clip, as in the library.
// A list of only files says Files, and of only audiobooks, heard for read.
const allFiles = (list) => list.length > 0 && list.every((p) => p.file);
const allHeard = (list) => list.length > 0 && list.every(isAudiobook);
const listHead = (list) => (allFiles(list) ? t("Files") : isSeries(list) ? t("Chapters") : t("Clips")) + " · " + list.length;
const HOLDS = [["note", (n) => tn(n, "1 note", "{n} notes")], ["audio", (n) => tn(n, "1 audiobook", "{n} audiobooks")], ["file", (n) => tn(n, "1 file", "{n} files")], ["clip", (n) => tn(n, "1 clip", "{n} clips")]];
const holdKind = (p) => (p.note ? "note" : isAudiobook(p) ? "audio" : p.link ? "file" : "clip");
// ...and as marks along the bottom of its cover, one per kind it holds,
// in the library's order: clips, files, audiobooks, notes.
const HOLD_ICONS = {
  clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  audio: '<path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z"/>',
  note: "<path d=\"M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z\"/><path d=\"M13.5 6.5l4 4\"/>",
};
function holdsMarks(list) {
  const has = new Set(list.map(holdKind));
  const box = el("span", { class: "tile-kinds", "aria-hidden": "true" });
  box.innerHTML = ["clip", "file", "audio", "note"].filter((k) => has.has(k)).map((k) =>
    '<svg data-kind="' + k + '" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + HOLD_ICONS[k] + "</svg>").join("");
  return box;
}

function holdsLine(list) {
  const n = new Map();
  for (const p of list) n.set(holdKind(p), (n.get(holdKind(p)) || 0) + 1);
  return HOLDS.filter(([k]) => n.get(k)).sort((a, b) => n.get(b[0]) - n.get(a[0]))
    .map(([k, words]) => words(n.get(k))).join(", ");
}

function folderTile(name) {
  const list = shelfPages(name);
  const done = list.filter((p) => p.finished).length;
  const withThumb = list.find((p) => thumbUrl(p));
  const cover = coverUrl(list);
  const thumb = cover || (withThumb ? thumbUrl(withThumb) : null);
  const fresh = freshCount(name);
  const fav = list.some((p) => p.folderFav);
  const series = isSeriesFolder(name), inside = series ? 0 : seriesInside(name).length;
  const status = statusName(folderStatus(list));
  const tile = el("div", { class: "tile", role: "listitem", "data-ids": list.map((p) => p.id).join(","), "data-name": name },
    el("button", { class: "card-open", type: "button", "aria-label": [name, fav ? t("favourite") : "", series ? t("series") : t("collection"), status, inside ? tn(inside, "1 series", "{n} series") : "", holdsLine(list), (allHeard(list) ? t("{n} heard", { n: done }) : t("{n} read", { n: done })), fresh ? tn(fresh, "1 new chapter", "{n} new chapters") : ""].filter(Boolean).join(", "),
      onclick: () => tapPages(list.map((p) => p.id), () => openFolder(name)) }),
    pickMark(),
    el("span", { class: "tile-thumb" + (thumb ? "" : " blank") },
      thumb ? el("img", { src: thumb, alt: "", loading: "lazy" }) : null,
      // The badge saves them (1.7.2); while picking, it picks like the tile.
      fresh ? el("button", { class: "tile-new" + (savingInto(name) ? " saving" : ""), type: "button", "aria-label": savingInto(name) ? t("Saving new chapters of {name}", { name }) : isSeries(list) ? tn(fresh, "Save 1 new chapter of {name}", "Save {n} new chapters of {name}", { name }) : tn(fresh, "Save 1 new clip of {name}", "Save {n} new clips of {name}", { name }),
        onclick: (e) => {
          e.stopPropagation();
          if (state.select) { tile.querySelector(".card-open").click(); return; }
          // Saving already: the badge pulses (1.10.1), and a tap shows them.
          if (savingInto(name)) { openDownloads(); return; }
          e.currentTarget.classList.add("saving");
          saveNewChapters(name, e.currentTarget);
        } }, "+" + (fresh >= NEW_MAX ? NEW_MAX : fresh)) : null),
    el("span", { class: "tile-name", dir: "auto" }, name),
    el("span", { class: "tile-meta" }, el("span", { class: "tile-kind" }, series ? t("Series · ") : t("Collection · ")), inside ? tn(inside, "1 series, {clips}", "{n} series, {clips}", { clips: holdsLine(list) }) : (allHeard(list) ? (done === list.length ? t("All heard") : t("{done} of {n} heard", { done: done, n: list.length })) : done === list.length ? (caughtUp(list) ? t("Caught up") : t("All read")) : t("{done} of {n} read", { done: done, n: list.length })), status ? el("span", { class: "tile-status-word" }, " · " + status) : null, el("span", { class: "tile-size" }, " · " + formatSize(sizeOf(list)))),
    el("span", { class: "progress thin", "aria-hidden": "true" },
      el("span", { class: "progress-fill", style: "transform: scaleX(" + done / list.length + ")" })));
  // A cover whose file is gone (a restored backup) is read again.
  if (cover) tile.querySelector(".tile-thumb img").addEventListener("error", (e) => {
    if (pickedCoverUrl(list)) { e.target.replaceWith(collectionIcon(list, 44)); return; }
    for (const p of list) { delete p.cover; delete p.coverFrom; }
    updateCover(name);
  }, { once: true });
  // No picture at all: its icon, big, the name already under it.
  if (!thumb) tile.querySelector(".tile-thumb").prepend(collectionIcon(list, 44));
  // A favourite's star in the picture's corner (1.16.0), where a book's
  // icon used to sit.
  if (fav) tile.querySelector(".tile-thumb").append(favStar());
  tile.querySelector(".tile-thumb").append(holdsMarks(list));
  // Where the story stands on its site, a tag at the cover's top.
  if (status) tile.querySelector(".tile-thumb").append(el("span", { class: "tile-status", "aria-hidden": "true", "data-status": folderStatus(list) }, status));
  return tile;
}

// Scrolls sideways at phone width, wraps on a desktop.
function fillStrip(strip, names, folderSig) {
  const had = new Map([...strip.children].map((t) => [t.dataset.name, t]));
  const want = names.map((name) => {
    const sig = folderSig(name), old = had.get(name);
    if (old && old.dataset.sig === sig) return old;
    const t = folderTile(name);
    t.dataset.name = name;
    t.dataset.sig = sig;
    if (old) old.replaceWith(t);
    return t;
  });
  for (const [name, t] of had) if (!names.includes(name)) t.remove();
  // Moved only when the order changed, which a page landing doesn't do.
  want.forEach((t, i) => { if (strip.children[i] !== t) strip.insertBefore(t, strip.children[i] || null); });
}
const foldersStrip = (names) => el("div", { class: "folder-strip wide", role: "list", "aria-label": t("Collections") }, ...names.map(folderTile));

function openFolder(name, fromHistory) {
  if (state.folder && sameTag(state.folder, name)) return;
  if (!folderPages(name).length && !isHostOnly(name)) return;
  // A series opened from its collection (2026-11) takes the screen in
  // place; Back comes back to the collection.
  const shown = !!state.folder;
  if (shown) closeFolderMenu(true);
  state.folder = folderCanon(name);
  folderMode = "";
  renderFolder();
  if (!fromHistory) history.pushState({ view: "folder", folder: state.folder }, "");
  $("folderBody").scrollTop = 0;
  if (!shown) pushScreen($("folderView")).then(() => $("folderBack").focus());
  updateCover(state.folder);
  if (pinned.matches) renderSide();
}

function closeFolder() {
  if (!state.folder) return;
  closeFolderMenu(true);
  folderMode = "";
  state.folder = null;
  popScreen($("folderView"));
  if (pinned.matches) renderSide();
}

// The collection's screen is a book page (0.27.11): its cover and title,
// how far along, Continue, then its chapters. Favourite and Edit sit in
// the bar, the rest in the ⋯ menu. Edit and Export take the screen over
// in place, with Done in the bar. Edit has two tabs (2026-11, Daniel's
// pick): Collection (name, cover, status, order) and Website sync
// ("chapters"), which was its own screen from the ⋯ menu.
let folderMode = "";
// The name typed in Edit, kept while a cover or move draws the screen again.
let folderDraft = null;
const FOLDER_BARS = {
  edit: { title: t("Edit"), done: t("Done") },
  order: { title: t("Reorder"), done: t("Done") },
  chapters: { title: t("Edit"), done: t("Done") },
  export: { title: t("Export"), done: t("Done") },
};

function setFolderMode(m) {
  closeFolderMenu();
  folderMode = m;
  folderDraft = null;
  renderFolder();
  $("folderBody").scrollTop = 0;
  $(m ? "folderDone" : "folderMore").focus({ preventScroll: true });
}

// Edit's two tabs; the name typed on one is kept on the other.
const editMode = () => folderMode === "edit" || folderMode === "chapters";
function editTabs() {
  const tab = (m, label) => el("button", { class: "rs-tab", type: "button", role: "tab", "aria-selected": String(folderMode === m),
    onclick: () => {
      if (folderMode === m) return;
      folderMode = m;
      renderFolder();
      $("folderBody").scrollTop = 0;
      $("folderBody").querySelector('.edit-tabs [aria-selected="true"]').focus({ preventScroll: true });
    } }, label);
  return el("div", { class: "rs-seg edit-tabs", role: "tablist", "aria-label": t("Edit") }, tab("edit", t("Collection")), tab("chapters", t("Website sync")));
}

function paintFolderBar() {
  const bar = FOLDER_BARS[folderMode];
  $("folderBack").hidden = !!bar;
  $("folderTools").hidden = !!bar;
  const fav = !!state.folder && folderFav(state.folder);
  $("folderFav").setAttribute("aria-pressed", fav ? "true" : "false");
  $("folderFav").hidden = isHostOnly(state.folder);
  $("folderSelect").hidden = !folderPages(state.folder).length;
  $("folderCancel").hidden = !(bar && bar.cancel);
  $("folderDone").hidden = !bar;
  if (bar) $("folderDone").textContent = bar.done;
  if (bar) fill($("folderTitle"), bar.title);
  else fill($("folderTitle"), folderSource(folderPages(state.folder)) ? bookIcon(18) : null, state.folder);
  $("folderView").querySelector(".screen-bar").classList.toggle("editing", !!bar);
  paintFolderTitle();
}

// The bar names the collection once its title has scrolled away.
function paintFolderTitle() {
  const head = $("folderBody").querySelector(".book-title");
  const away = !folderMode && (!head || head.getBoundingClientRect().bottom < $("folderBody").getBoundingClientRect().top);
  $("folderView").querySelector(".screen-bar").classList.toggle("titled", !!folderMode || away);
}

const minutesText = (m) => spanText(m * 60000);
const minutesLeft = (list) => list.filter((p) => !p.finished)
  .reduce((sum, p) => sum + clipLeft(p, p.at > 0.02 ? p.at : 0), 0);

function bookCover(list) {
  const url = shownCover(list);
  if (url) {
    const img = el("img", { class: "book-cover", src: url, alt: "" });
    img.addEventListener("error", () => img.replaceWith(drawnCover(list)), { once: true });
    return img;
  }
  return drawnCover(list);
}
const drawnCover = (list) => el("div", { class: "book-cover drawn", "aria-hidden": "true" }, collectionIcon(list, 44));
// A story's book, or a plain folder (0.30.3: no name drawn on it).
function collectionIcon(list, size) {
  if (list.length && isSeriesFolder(list[0].folder)) return seriesIcon(size);
  if (folderSource(list)) return bookIcon(size);
  const s = el("span", { class: "folder-icon", "aria-hidden": "true" });
  s.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  return s;
}

// A series: a stack of pages.
function seriesIcon(size) {
  const s = el("span", { class: "folder-icon", "aria-hidden": "true" });
  s.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="15" rx="1.5"/><path d="M4 6v13.5A1.5 1.5 0 0 0 5.5 21H16"/><path d="M9.5 8h5M9.5 11h5"/></svg>';
  return s;
}

function bookHead(list, next, done) {
  const n = list.length, name = state.folder;
  const renaming = folderMode === "edit";
  let title;
  if (renaming) {
    title = el("input", { class: "book-title-input", type: "text", value: folderDraft ?? name, "aria-label": t("Collection name"),
      maxlength: String(NAME_MAX), enterkeyhint: "done", autocapitalize: "sentences", spellcheck: "false", dir: "auto" });
    title.addEventListener("input", () => { folderDraft = title.value; });
    title.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); $("folderDone").click(); }
      else if (e.key === "Escape") { e.preventDefault(); setFolderMode(""); }
    });
  } else title = el("h2", { class: "book-title", dir: "auto" }, name);
  const left = minutesLeft(list);
  const heard = allHeard(list);
  const meta = done === n ? (heard ? t("All {n} heard", { n }) : caughtUp(list) ? t("Caught up: all {n} read", { n }) : t("All {n} read", { n })) : heard ? t("{done} of {n} heard · {left} left", { done, n, left: minutesText(left) }) : t("{done} of {n} read · {left} left", { done, n, left: minutesText(left) });
  const bar = el("div", { class: "book-progress", role: "progressbar", "aria-label": t("Read"), "aria-valuemin": "0",
    "aria-valuemax": String(n), "aria-valuenow": String(done), "aria-valuetext": heard ? t("{done} of {n} heard", { done, n }) : t("{done} of {n} read", { done, n }) },
    el("span", { class: "book-progress-fill", style: "width: " + (done / n * 100).toFixed(1) + "%" }));
  // In Edit the cover's choices are below and the name takes the width
  // (Daniel 2026-11): no cover, and no progress under the name.
  const head = el("div", { class: "book-head" },
    renaming ? null : bookCover(list),
    el("div", { class: "book-facts" },
      el("p", { class: "book-site" }, [siteOf(list[0]), isSeriesFolder(name) ? t("Series") : t("Collection"), statusName(folderStatus(list))].filter(Boolean).join(" · ")),
      title,
      !renaming && seriesHost(name) ? el("button", { class: "book-saved series-in", type: "button", onclick: () => openFolder(seriesHost(name)) },
        el("span", { class: "accent", dir: "auto" }, t("In {collection}", { collection: seriesHost(name) }))) : null,
      renaming ? null : el("p", { class: "meta folder-meta" }, meta),
      folderTagLine(list),
      renaming ? null : bar));
  if (renaming) return [head];
  const go = done === n ? t("Read again from the start") : (next.at > 0.02 || done ? t("Continue: {title}", { title: next.title }) : t("Start: {title}", { title: next.title }));
  const first = done === n ? list[0] : next;
  return [head,
    el("div", { class: "folder-go-row" },
      el("button", { class: "btn-primary folder-go", type: "button", dir: "auto", onclick: () => openPage(first.id) }, go),
      narratable(first) ? narrateHalf(first) : null),
    quickStarts(list, done === n ? list[0] : next),
    saveNewButton(list),
    savedLine(list)];
}
// The tags every clip in the collection has, under its name (2026-11);
// a tap opens its Tags sheet.
const sharedTags = (list) => (list[0].tags || []).filter((x) => list.every((p) => (p.tags || []).some((y) => sameTag(y, x))));
function folderTagLine(list) {
  const tags = sharedTags(list);
  if (!tags.length) return null;
  return el("button", { class: "folder-tags", type: "button", "aria-label": t("Tags: {tags}", { tags: tags.join(", ") }), onclick: () => openMenu("folderTags") },
    ...tags.map((x) => el("span", { class: "card-tag", dir: "auto" }, "#" + x)));
}
// A collection's tags (2026-11): on every clip in it, the site's own to
// add, and whether chapters added later take them.
function folderTagsSheet() {
  const box = el("div", { class: "page-controls folder-tags-sheet" });
  const draw = () => {
    const list = folderPages(state.folder);
    if (!list.length) return;
    const tagNew = list.some((p) => p.folderTagNew);
    fill(box,
      el("div", { class: "menu-head" },
        el("p", { class: "menu-title" }, t("Tags")),
        el("p", { class: "meta", dir: "auto" }, state.folder + " · " + countLine(list.length))),
      tagChips(list, draw),
      el("div", { class: "group" }, switchRow(t("Tag new clips too"), t("Chapters added later get these tags"), tagNew, (v) => setFolderTagNew(state.folder, v).then(draw))));
  };
  draw();
  return box;
}
function savedLine(list) {
  const web = webClips(list);
  const what = web.length === list.length ? picturesAs(list) : savedKindsLine(list);
  return el("button", { class: "book-saved", type: "button", onclick: () => openMenu("saved") },
    el("span", null, formatSize(sizeOf(list)) + " · " + what + " · "),
    el("span", { class: "accent" }, t("What's saved")));
}

// New chapters found by the daily check, saved from here: straight from
// the linked page's list when it gave one, else by following the last
// chapter's next link.
// Chapters saving into a collection; while they are, its Save button
// gives way to a line that opens Downloads (0.30.2).
const savingInto = (name) => state.saving.filter((s) => !s.error && s.folder && sameTag(s.folder, name)).length;
// Saves a collection's new chapters, from its page or its badge in the
// library (1.7.2); `b` is the button pressed, held while it starts.
function saveNewChapters(name, b) {
  const list = folderPages(name);
  const fresh = freshCount(name);
  const entry = newFor(name);
  if (!fresh || !list.length) return;
  if (!navigator.onLine) { toast(t("You're offline. Try again when you're back online.")); return; }
  if (runFor(name)) { toast(t("Already saving into {name}. It's in Downloads.", { name: name })); return; }
  if (entry && entry.all) { saveAll(laterChapters(name), name, [], undefined, true, undefined, folderSource(list)); return; }
  const last = list[list.length - 1];
  if (!sizeOk(last, fresh)) return;
  if (b) b.disabled = true;
  follow(last, fresh, false).then(() => { if (b && b.isConnected) b.disabled = false; });
}
function saveNewButton(list) {
  const name = state.folder;
  const saving = savingInto(name);
  if (saving) {
    return el("button", { class: "btn-quiet book-new", type: "button", onclick: () => openDownloads() },
      (isSeries(list) ? tn(saving, "Saving 1 chapter", "Saving {n} chapters") : tn(saving, "Saving 1 clip", "Saving {n} clips")) + " · ", el("span", { class: "accent" }, t("See in Downloads")));
  }
  const fresh = freshCount(name);
  if (!fresh) return null;
  const entry = newFor(name);
  const b = el("button", { class: "btn-quiet book-new", type: "button", onclick: () => saveNewChapters(name, b) }, el("span", { class: "tile-icon", "aria-hidden": "true" }), isSeries(list) ? tn(fresh, "Save 1 new chapter", "Save {n} new chapters", { n: fresh >= NEW_MAX ? NEW_MAX + "+" : fresh }) : tn(fresh, "Save 1 new clip", "Save {n} new clips", { n: fresh >= NEW_MAX ? NEW_MAX + "+" : fresh }));
  b.firstChild.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS.add + "</svg>";
  return b;
}

// What a collection's list showed last, so a draw again of the same list
// slides what moved and grows or shrinks what came or went, as the
// library does (DESIGN.md §4); a new collection, mode or look just draws.
let folderDrawn = "";
function folderSnap() {
  const m = new Map();
  if (M.reduced() || $("folderView").hidden || covered($("folderView"))) return m;
  for (const li of $("folderBody").querySelectorAll(".folder-list > li, .folder-covers > li")) {
    const r = li.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) m.set(li.dataset.id, { n: li, r });
  }
  return m;
}
function folderFlip(before) {
  if (!before.size) return;
  const after = new Map(), moved = new Map();
  for (const li of $("folderBody").querySelectorAll(".folder-list > li, .folder-covers > li")) after.set(li.dataset.id, li);
  let came = 0, went = 0;
  for (const id of after.keys()) if (!before.has(id)) came++;
  for (const id of before.keys()) if (!after.has(id)) went++;
  if (came + went > 6) return;
  for (const [id, li] of after) {
    const b = before.get(id);
    if (b) moved.set(li, b.r);
    else { const r = li.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) M.appear(li); }
  }
  M.flip(moved);
  for (const [id, b] of before) if (!after.has(id)) { const g = ghost(b.n, b.r); M.vanish(g).finally(() => g.remove()); }
}

function renderFolder() { return holdFolders(drawFolder); }
function drawFolder() {
  const key = state.folder + "|" + folderMode + "|" + folderLook(state.folder);
  const before = key === folderDrawn ? folderSnap() : new Map();
  folderDrawn = key;
  // A handle or star with focus keeps it through a draw again (a cover
  // drawn late redraws the list after a move by keys).
  const a = document.activeElement;
  const had = a && a.matches && a.matches("#folderBody .drag-handle, #folderBody .item-fav, #folderBody .chapter-no")
    ? 'li[data-id="' + a.closest("li").dataset.id + '"] .' + a.classList[a.classList.length - 1]
    : a && a.matches && a.matches("#folderBody .sort-pick .dropdown-btn") ? ".sort-pick .dropdown-btn"
    // Edit's name (its text is kept in folderDraft as it is typed): a draw
    // while typing took the focus away, and the keyboard with it.
    : a && a.matches && a.matches("#folderBody .book-title-input") ? ".book-title-input" : null;
  // A text field with focus keeps what was selected in it: the new one put
  // the caret at its start, so "5,5" typed over a selected "2" just as the
  // list was drawn again saved 5.52.
  const sel = had && a.matches(".chapter-no, .book-title-input") ? [a.selectionStart, a.selectionEnd] : null;
  const list = folderPages(state.folder);
  if (!list.length && isHostOnly(state.folder)) {
    folderMode = "";
    paintFolderBar();
    $("folderBody").replaceChildren(el("h1", { class: "book-title", dir: "auto" }, state.folder), ...insideStrip(state.folder));
    return;
  }
  if (!list.length) {
    folderMode = "";
    paintFolderBar();
    $("folderBody").replaceChildren(el("p", { class: "empty-text" }, t("This collection is empty.")));
    return;
  }
  const picking = !!state.select;
  if (picking) folderMode = "";
  if (!picking && !folderMode) lookBack(list[0]);
  const next = folderNext(list);
  const done = list.filter((p) => p.finished).length;
  const editing = folderMode === "edit";
  // Sort's Custom (Daniel 2026-11-27): the list alone, with handles to drag.
  const ordering = folderMode === "order" && list.length > 1;
  let top;
  if (folderMode === "order") top = [];
  else if (folderMode === "chapters") top = [editTabs(), chaptersPanel(list)];
  else if (folderMode === "export") top = [el("div", { class: "folder-actions export-panel" }, exportControls({ pages: list, title: state.folder }, () => setFolderMode("")))];
  // Edit: the name in place of the title, the cover's choices, its status
  // (unless the site sets it, in Website sync), then the chapters with
  // what they keep, Sort by on top, to put in order.
  else if (editing) {
    const status = siteSays(list) ? null : statusRow(list);
    const share = sharing() ? switchRow(t("In other apps"), t("Listed in the reading activity that apps you connect to your sync repo can read"), !list.some((p) => p.folderNoShare), (v) => setFolderShare(state.folder, !v)) : null;
    top = [editTabs(), el("div", { class: "folder-edit" }, ...bookHead(list, next, done),
      sectionHead(t("Cover")), coverPanel(list),
      status || share ? el("div", { class: "group folder-facts" }, status, share) : null,
      sectionHead(listHead(list), list.length > 1 ? el("button", { class: "btn-text renumber", type: "button", onclick: () => renumberFolder(state.folder) }, t("Renumber from 1")) : null),
      savedLine(list))];
  // On a big screen the book's cover and facts stand beside its list.
  } else top = [el("div", { class: "book-side" }, ...bookHead(list, next, done))];
  const showList = folderMode !== "export";
  // The Website sync tab lists its chapters one by one, whatever the look (Daniel 2026-11-25).
  const covers = showList && !folderMode && folderLook(state.folder) === "covers";
  // Sort only changes what's shown (Daniel 2026-11-27): Reorder and Edit
  // show the numbers' own order.
  const shown = folderMode ? list : folderShown(list, state.folder);
  fill($("folderBody"),
    ...top,
    ...(showList && !editing && folderMode !== "order" ? insideStrip(state.folder) : []),
    showList && !editing ? sectionHead(listHead(list), list.length > 1 && (!folderMode || folderMode === "order") ? sortPick(list) : null) : null,
    covers ? el("ol", { class: "folder-covers" }, ...shown.map((p) => coverItem(p, p === next && done < list.length))) : null,
    showList && !covers ? el("ol", { class: "group folder-list" + (ordering ? " ordering" : "") },
      ...shown.map((p, i) => el("li", folderMode ? { "data-id": p.id } : { "data-id": p.id, "data-ids": p.id },
        el(ordering ? "div" : "button", { class: "row chapter" + (p === next && done < list.length ? " now" : ""), ...(ordering ? {} : { type: "button" }),
          onclick: () => (folderMode ? null : tapPages([p.id], () => openPage(p.id))) },
          pickMark(),
          ordering ? numberField(p) : el("span", { class: "chapter-n", "aria-hidden": "true" }, showNo(p.folderNo)),
          // Its line under it sits on its title's side (Hebrew app, English title).
          el("span", { class: "choice-text", dir: "auto" },
            el("span", { class: "row-label", dir: "auto" }, p.title),
            editing ? el("span", { class: "choice-note" }, formatSize(p.bytes || 0))
              : el("span", { class: "choice-note" + (p.finished ? "" : p.at > 0.02 ? " accent" : "") }, ...liveMark(p), readingLine(p))),
          ordering ? null : chapterMark(p)),
        ordering ? dragHandle(p, i, list.length) : editing ? null : itemFav(p)))) : null);
  paintFolderBar();
  paintPicks();
  folderFlip(before);
  const again = had && $("folderBody").querySelector(had);
  if (again) {
    again.focus({ preventScroll: true });
    if (sel && again.matches(".chapter-no, .book-title-input")) again.setSelectionRange(Math.min(sel[0], again.value.length), Math.min(sel[1], again.value.length));
  }
}

// The series a collection holds, above its own clips (2026-11).
function insideStrip(name) {
  const names = seriesInside(name);
  if (!names.length) return [];
  return [sectionHead(t("Series") + " · " + names.length), el("div", { class: "folder-strip", role: "list", "aria-label": t("Series") }, ...names.map(folderTile))];
}

// A star on each clip in a collection (Daniel 2026-11-13), the same as
// Favourite in its sheet.
function itemFav(p) {
  const b = el("button", { class: "icon-btn item-fav", type: "button", "aria-label": t("Favourite {title}", { title: p.title }),
    "aria-pressed": p.fav ? "true" : "false",
    // The star keeps the focus: a draw between press and release takes the
    // pressed star away and the focus with it (the click may land on the
    // new star or on the old one), so with the focus left nowhere, the
    // clip's star as drawn now takes it.
    onclick: async (e) => {
      e.currentTarget.focus({ preventScroll: true });
      await setFavourite([p], !p.fav);
      const a = document.activeElement;
      if (a && a !== document.body) return;
      const now = $("folderBody").querySelector('li[data-id="' + CSS.escape(p.id) + '"] .item-fav');
      if (now) now.focus({ preventScroll: true });
    } });
  b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS.star + "</svg>";
  return b;
}

// How a collection shows what's in it, kept on this device: a list of
// chapters or covers, for a shelf of books. Unpicked, a series is a list
// and a collection covers (Daniel, 2026-11).
const LOOK_KEY = "waypage.collectionLook";
const folderLook = (name) => { const o = load(LOOK_KEY, {})[name]; return o === "covers" || o === "list" ? o : isSeriesFolder(name) ? "list" : "covers"; };
function setFolderLook(name, look) {
  const all = load(LOOK_KEY, {});
  all[name] = look === "covers" ? "covers" : "list";
  store(LOOK_KEY, all);
  renderFolder();
}
function renameFolderLook(old, name) {
  for (const key of [LOOK_KEY, VIEW_KEY]) {
    const all = load(key, {});
    if (!(old in all)) continue;
    all[name] = all[old];
    delete all[old];
    store(key, all);
  }
}

// One clip as a cover in that view: its picture (or its site's mark),
// its title and how far it's read.
// A live clip says so in a collection too, as on its library card.
const liveMark = (p) => (p.live ? [el("span", { class: "card-live" }, t("Live")), " · "] : []);
function coverItem(p, now) {
  const src = thumbUrl(p);
  return el("li", { "data-id": p.id, "data-ids": p.id },
    el("button", { class: "cover-item" + (now ? " now" : ""), type: "button", onclick: () => tapPages([p.id], () => openPage(p.id)) },
      pickMark(),
      el("span", { class: "tile-thumb" + (src ? "" : " blank") }, src ? el("img", { src, alt: "", loading: "lazy" }) : siteMark(p)),
      el("span", { class: "tile-name", dir: "auto" }, p.title),
      el("span", { class: "tile-meta" + (p.finished ? "" : p.at > 0.02 ? " accent" : "") }, el("span", { class: "tile-no" }, showNo(p.folderNo)), " · ", ...liveMark(p), readingLine(p))),
    itemFav(p));
}

// A tick once read, a filling ring part way.
function chapterMark(p) {
  if (p.finished) {
    const s = el("span", { class: "chapter-mark done", "aria-hidden": "true" });
    s.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    return s;
  }
  if (p.at > 0.02) return el("span", { class: "chapter-mark ring", "aria-hidden": "true", style: "--at: " + Math.round(p.at * 360) + "deg" });
  return el("span", { class: "chapter-mark", "aria-hidden": "true" });
}

// The handle is dragged by a finger or a mouse; from a keyboard or a
// screen reader its arrow keys move the chapter (Daniel 2026-11-13: no
// arrow buttons beside it).
function dragHandle(p, i, n) {
  const h = el("button", { class: "drag-handle", type: "button", "aria-keyshortcuts": "ArrowUp ArrowDown",
    "aria-label": t("Move {title}, {i} of {n}. Use the up and down arrow keys.", { title: p.title, i: i + 1, n: n }) });
  h.addEventListener("keydown", (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step) { e.preventDefault(); movePage(p, step); }
  });
  h.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h16M4 12h16M4 16h16"/></svg>';
  h.addEventListener("pointerdown", (e) => dragRow(e, h, p));
  return h;
}

function dragRow(e, handle, p) {
  if (e.button > 0) return;
  e.preventDefault();
  const li = handle.closest("li"), body = $("folderBody");
  const rows = [...li.parentNode.children], from = rows.indexOf(li);
  const step = li.offsetHeight, y0 = e.clientY, s0 = body.scrollTop;
  let to = from, y = y0;
  handle.setPointerCapture(e.pointerId);
  li.classList.add("lifted");
  li.parentNode.classList.add("dragging");
  const place = () => {
    const dy = y - y0 + body.scrollTop - s0;
    to = clamp(from + Math.round(dy / step), 0, rows.length - 1);
    li.style.transform = "translateY(" + dy + "px)";
    rows.forEach((r, i) => {
      if (r === li) return;
      const shift = i > from && i <= to ? -step : i < from && i >= to ? step : 0;
      r.style.transform = shift ? "translateY(" + shift + "px)" : "";
    });
  };
  const move = (ev) => {
    y = ev.clientY;
    const box = body.getBoundingClientRect();
    if (y > box.bottom - 48) body.scrollTop += 12;
    else if (y < box.top + 48) body.scrollTop -= 12;
    place();
  };
  const end = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    li.parentNode.classList.remove("dragging");
    li.classList.remove("lifted");
    rows.forEach((r) => { r.style.transform = ""; });
    if (to !== from) moveInFolder(p, to);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

// Moves a page to `to` in its folder: the folder's numbers are handed
// out again in the new order (Daniel 2026-11-27: dragging renumbers), so
// a gap stays where it was and nothing outside the move changes.
async function moveInFolder(p, to) {
  const list = folderPages(p.folder);
  const i = list.indexOf(p);
  if (i < 0 || to === i || to < 0 || to >= list.length) return false;
  const nos = list.map(noOf);
  list.splice(i, 1);
  list.splice(to, 0, p);
  list.forEach((q, k) => { q.folderNo = nos[k]; });
  await numbersMoved(p.folder);
  return true;
}

// After the numbers changed: `folderAt` follows them, the folder's own
// places handed out again in number order, so an app from before
// numbers shows the same order.
async function numbersMoved(name) {
  // A number typed as the list is drawn again lands in that draw (the
  // focused field is replaced and its change fires), and the draw holds
  // the folders as they were: read them as they are now (2026-12).
  folderHeld = null;
  const list = folderPages(name);
  const places = list.map(folderPlace).sort((a, b) => a - b);
  for (let k = 1; k < places.length; k++) if (places[k] <= places[k - 1]) places[k] = places[k - 1] + 1;
  list.forEach((q, k) => { q.folderAt = places[k]; });
  await C.store.writeIndex(state.pages);
  renderFolder();
  renderLibrary();
}

// A number typed in Reorder: 0 or more, two decimals at most (2.5 sits
// between 2 and 3). One another clip has already is swapped with it.
async function setNumber(p, raw) {
  const text = String(raw).trim().replace(",", ".");
  const n = Math.round(Number(text) * 100) / 100;
  if (!text || !Number.isFinite(n) || n < 0 || n >= 1e7) { toast(t("A number of 0 or more, like 3 or 2.5.")); renderFolder(); return; }
  if (n === p.folderNo) return;
  const other = folderPages(p.folder).find((q) => q !== p && q.folderNo === n);
  if (other) other.folderNo = p.folderNo;
  p.folderNo = n;
  await numbersMoved(p.folder);
  if (other) toast(t("Swapped with “{title}”, now {n}.", { title: other.title, n: showNo(other.folderNo) }));
}
function numberField(p) {
  const f = el("input", { class: "chapter-no", type: "text", inputmode: "decimal", enterkeyhint: "done", autocomplete: "off", dir: "ltr",
    value: showNo(p.folderNo), "aria-label": t("Number of {title}", { title: p.title }) });
  f.addEventListener("change", () => setNumber(p, f.value));
  f.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); f.blur(); } });
  return f;
}

// Edit's Renumber from 1: closes the gaps, in the numbers' order, with Undo.
async function renumberFolder(name) {
  const list = folderPages(name);
  if (list.every((p, i) => p.folderNo === i + 1)) { toast(t("Already numbered from 1, with no gaps.")); return; }
  const was = list.map((p) => p.folderNo);
  list.forEach((p, i) => { p.folderNo = i + 1; });
  await numbersMoved(name);
  toast(t("Numbered 1 to {n}.", { n: list.length }), t("Undo"), async () => {
    list.forEach((p, i) => { if (p.folder && sameTag(p.folder, name) && p.folderNo === i + 1) p.folderNo = was[i]; });
    await numbersMoved(name);
  });
}

async function movePage(p, step) {
  const list = folderPages(p.folder);
  if (!(await moveInFolder(p, list.indexOf(p) + step))) return;
  const handle = $("folderBody").querySelector('li[data-id="' + p.id + '"] .drag-handle');
  if (handle) handle.focus();
}

// Royal Road numbers its chapters as it puts them out, so a chapter's
// id is its release order even on clips saved before release dates were
// kept.
const royalRoadChapter = (url) => {
  const m = /^https?:\/\/(?:www\.)?royalroadl?\.com\/fiction\/\d+\/[^/]+\/chapter\/(\d+)/i.exec(url || "");
  return m ? Number(m[1]) : null;
};

// The ways a collection can be shown, each a key per clip (null when the
// clip has none: those go at the end). Number is its own order.
const FOLDER_SORTS = {
  number: { label: t("Number"), keys: (list) => list.map(noOf) },
  chapter: { label: t("Chapter"), none: t("These clips don't have chapter numbers to sort by."),
    keys: (list) => list.map((p) => C.save.chapterNumber(p.title, p.url)) },
  released: { label: t("Release date"), none: t("These clips don't say when they came out. Saving one again picks up its date where the site gives one."),
    keys: (list) => (list.every((p) => royalRoadChapter(p.url) != null) ? list.map((p) => royalRoadChapter(p.url)) : list.map((p) => p.published || null)) },
  added: { label: t("Date added"), keys: (list) => list.map((p) => p.savedAt || null) },
  title: { label: t("Title"), keys: (list) => list.map((p) => p.title || "") },
};
const sortCmp = (x, y) => (typeof x === "string" ? x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" }) : x - y);

// How a collection is shown, kept on this device like its look: { how,
// back }. Sorting changes only this (Daniel 2026-11-27): the numbers,
// Continue, Newest and the car keep the numbers' order.
const VIEW_KEY = "waypage.collectionSort";
function folderView(name) {
  const v = load(VIEW_KEY, {})[name];
  return v && FOLDER_SORTS[v.how] ? { how: v.how, back: !!v.back } : { how: "number", back: false };
}
function setFolderView(name, v) {
  const all = load(VIEW_KEY, {});
  if (v.how === "number" && !v.back) delete all[name]; else all[name] = v;
  store(VIEW_KEY, all);
}
function folderShown(list, name) {
  const v = folderView(name);
  if (v.how === "number") return v.back ? list.slice().reverse() : list;
  const keys = FOLDER_SORTS[v.how].keys(list), dir = v.back ? -1 : 1;
  return list.map((p, i) => [p, i]).sort((a, b) => {
    const x = keys[a[1]], y = keys[b[1]];
    if (x == null || y == null) return (x == null) - (y == null) || a[1] - b[1];
    return dir * sortCmp(x, y) || a[1] - b[1];
  }).map(([p]) => p);
}

// Sort (2026-11, Daniel's ask): a drop-down beside the list's head. The
// chosen sort carries ↑ or ↓, and picking it again turns it round;
// Custom brings the handles and the numbers to change them.
function sortPick(list) {
  const name = state.folder, now = folderView(name);
  const mark = (back) => {
    const s = el("span", { class: "sort-dir", "aria-hidden": "true" });
    s.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + (back ? '<path d="M12 5v14M6 13l6 6 6-6"/>' : '<path d="M12 19V5M6 11l6-6 6 6"/>') + "</svg>";
    return s;
  };
  return dropdown({ label: t("Sort by"), cls: "sort-pick", value: folderMode === "order" ? "custom" : now.how, again: true,
    options: [...Object.entries(FOLDER_SORTS).map(([key, s]) => ({ value: key, label: s.label,
      mark: folderMode !== "order" && now.how === key ? mark(now.back) : null, markLabel: folderMode !== "order" && now.how === key && now.back ? t("Reversed") : "" })),
    { value: "custom", label: t("Custom") }],
    onpick: (v) => {
      if (v === "custom") { if (folderMode !== "order") setFolderMode("order"); return; }
      const sort = FOLDER_SORTS[v];
      if (sort.none && sort.keys(list).filter((k) => k != null).length < 2) { toast(sort.none); renderFolder(); return; }
      setFolderView(name, { how: v, back: folderMode !== "order" && now.how === v ? !now.back : false });
      if (folderMode === "order") setFolderMode(""); else renderFolder();
    } });
}

// ---- The collection's ⋯ menu ----
// A popover under its button rather than a sheet: short, and every
// entry leads somewhere else.
function openFolderMenu() {
  if ($("folderPop")) { closeFolderMenu(); return; }
  const list = folderPages(state.folder);
  if (!list.length && !isHostOnly(state.folder)) return;
  const item = (icon, label, onclick, opts = {}) => {
    const b = el("button", { class: "pop-item" + (opts.warn ? " warn" : ""), type: "button", role: "menuitem", tabindex: "-1",
      onclick: () => { closeFolderMenu(true); onclick(); } },
      el("span", { class: "pop-icon", "aria-hidden": "true" }), el("span", { class: "pop-label" }, label),
      opts.note ? el("span", { class: "pop-note" + (opts.accent ? " accent" : "") }, opts.note) : null);
    b.firstChild.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[icon] + "</svg>";
    b.disabled = !!opts.disabled;
    return b;
  };
  const sep = () => el("div", { class: "pop-sep", role: "separator" });
  // A collection with only series in it has no clips for the rest: it can
  // be renamed, or removed (its series stay, in your Series).
  const pop = el("div", { class: "pop-menu", id: "folderPop", role: "menu", "aria-label": t("Collection") },
    ...(!list.length ? [
      item("tag", t("Rename"), () => { const typed = prompt(t("Name the collection"), state.folder); if (typed != null) renameFolder(typed); }),
      sep(),
      item("remove", t("Remove"), () => removeFolder(false), { warn: true })] : [
    folderLook(state.folder) === "covers"
      ? item("chapters", t("Show as a list"), () => setFolderLook(state.folder, "list"))
      : item("grid", t("Show as a grid"), () => setFolderLook(state.folder, "covers")),
    // A series or a collection (2026-11), from here only; a collection
    // holding series asks first, since they'd move out.
    ...(isSeriesFolder(state.folder)
      ? [item("folder", t("Make it a collection"), () => setFolderSeries(state.folder, false)),
        item("folder", t("Put in a collection"), () => openMenu("seriesHost"), { note: seriesHost(state.folder) || t("None") })]
      : [item("series", t("Make it a series"), () => (seriesInside(state.folder).length ? openMenu("toSeries") : setFolderSeries(state.folder, true)))]),
    item("tag", t("Tags"), () => openMenu("folderTags"), sharedTags(list).length ? { note: String(sharedTags(list).length) } : {}),
    item("send", t("Export"), () => setFolderMode("export")),
    typeof makeAudiobook === "function" && canVoice() && list.some(voiceable) ? item("listen", t("Save the narration"), () => makeAudiobook({ folder: state.folder })) : null,
    sep(),
    item("remove", t("Remove"), () => openMenu("remove"), { warn: true })]));
  const more = $("folderMore"), at = more.getBoundingClientRect();
  pop.style.top = at.bottom + 4 + "px";
  if (document.dir === "rtl") pop.style.left = Math.max(8, at.left) + "px";
  else pop.style.right = Math.max(8, innerWidth - at.right) + "px";
  // A phone on its side is shorter than the menu: it scrolls.
  pop.style.maxHeight = innerHeight - safeInsets().bottom - at.bottom - 12 + "px";
  pop.style.overflowY = "auto";
  $("folderView").append(pop);
  more.setAttribute("aria-expanded", "true");
  M.dropIn(pop, at);
  const items = () => [...pop.querySelectorAll(".pop-item:not(:disabled)")];
  items()[0].focus();
  pop.addEventListener("keydown", (e) => {
    const all = items(), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); closeFolderMenu(); }
    else if (e.key === "Tab") closeFolderMenu(true);
  });
  setTimeout(() => addEventListener("pointerdown", outsideMenu, true));
}

// Quick starts under Continue (Daniel 2026-11-20): the clip read last
// and the newest, the highest number (2026-11-27), unless Continue opens
// it already.
function quickStarts(list, main) {
  const newest = list[list.length - 1];
  const last = list.reduce((a, p) => ((p.readAt || 0) > ((a && a.readAt) || 0) ? p : a), null);
  const shown = new Set([main]);
  const open = (icon, label, p) => {
    if (!p || shown.has(p)) return null;
    shown.add(p);
    const b = el("button", { class: "chip quick-start", type: "button", "aria-label": label + ": " + p.title, onclick: () => openPage(p.id) },
      el("span", { class: "chip-icon", "aria-hidden": "true" }), el("span", { class: "chip-label" }, label));
    b.firstChild.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[icon] + "</svg>";
    return b;
  };
  const chips = [open("history", t("Last read"), last), open("newest", t("Newest"), newest)].filter(Boolean);
  return chips.length ? el("div", { class: "chips folder-starts", role: "group", "aria-label": t("Quick starts") }, ...chips) : null;
}

function outsideMenu(e) {
  const pop = $("folderPop");
  if (pop && !pop.contains(e.target) && !$("folderMore").contains(e.target)) closeFolderMenu(true);
}

// Focus goes back to ⋯ unless what was picked takes it somewhere.
function closeFolderMenu(away) {
  const pop = $("folderPop");
  removeEventListener("pointerdown", outsideMenu, true);
  if (!pop) return;
  pop.removeAttribute("id");
  pop.style.pointerEvents = "none";
  $("folderMore").setAttribute("aria-expanded", "false");
  M.dropOut(pop, $("folderMore").getBoundingClientRect()).then(() => pop.remove());
  if (!away) $("folderMore").focus();
}

// ---- Cover ----
// Any collection's cover can be picked: a picture of your own, or one of
// its clips'. Automatic is the linked page's picture, else the first
// clip's, else the collection's icon. The pick is a mark on its clips,
// like a favourite, so it syncs and backs up with them; a picture of
// your own goes as its own small file (backup.headFiles, sync.syncCovers).
function coverPanel(list) {
  const pick = coverPick(list);
  const input = el("input", { type: "file", accept: "image/*", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  input.addEventListener("change", () => { const f = input.files[0]; input.value = ""; if (f) coverFromFile(state.folder, f); });
  const choice = (label, on, pic, onclick, named) => el("button", { class: "cover-choice", type: "button", "aria-pressed": on ? "true" : "false", "aria-label": label, onclick },
    el("span", { class: "cover-choice-pic" }, pic),
    named ? el("span", { class: "cover-choice-name", "aria-hidden": "true" }, named) : null);
  const img = (src) => {
    const i = el("img", { src, alt: "", loading: "lazy" });
    i.addEventListener("error", () => i.replaceWith(collectionIcon(list, 28)), { once: true });
    return i;
  };
  const autoUrl = shownCover(list.map((p) => ({ ...p, coverPick: undefined })));
  const kind = mosaicKind(pick);
  const own = C.backup.COVER_FILE.test(pick) && !kind ? C.store.coverUrl(pick) : null;
  const plus = svgIcon("add", 28);
  const clips = list.filter((p) => thumbUrl(p));
  // Mosaic takes three or four pictures (two, if it was picked with two);
  // Stacked and Side by side take two (Daniel 2026-11-23).
  const mosaic = (k, label, cls, named) => {
    const tiles = mosaicSources(list, k);
    if (tiles.length < 2 || (k === "m" && tiles.length < 3 && kind !== "m")) return null;
    return choice(label(tiles.length), kind === k,
      kind === k ? img(C.store.coverUrl(pick)) : el("span", { class: "cover-mosaic " + cls(tiles.length) }, ...tiles.map((p) => img(thumbUrl(p)))),
      () => coverMosaic(state.folder, k), named);
  };
  return el("div", { class: "folder-actions cover-panel" }, input,
    el("div", { class: "cover-grid" },
      choice(t("Automatic"), !pick, autoUrl ? img(autoUrl) : collectionIcon(list, 28), () => setCoverPick(state.folder, ""), t("Automatic")),
      choice(own ? t("Your picture, choose another") : t("Choose a picture of your own"), !!own, own ? img(own) : plus, () => input.click(), t("Your picture")),
      mosaic("m", (n) => t("Mosaic of the first {n} pictures", { n }), (n) => "n" + n, t("Mosaic")),
      mosaic("s", () => t("The first two pictures, one above the other"), () => "n2", t("Stacked")),
      mosaic("v", () => t("The first two pictures, side by side"), () => "side", t("Side by side")),
      ...clips.map((p) => choice(p.title, pick === "clip:" + p.id, img(thumbUrl(p)), () => setCoverPick(state.folder, "clip:" + p.id)))));
}

async function setCoverPick(name, pick) {
  const list = folderPages(name);
  const was = coverPick(list);
  for (const p of list) { if (pick) p.coverPick = pick; else delete p.coverPick; }
  await C.store.writeIndex(state.pages);
  if (was && was !== pick && C.backup.COVER_FILE.test(was) && !state.pages.some((p) => p.coverPick === was)) C.store.removeCover(was).catch(() => {});
  if (state.folder && sameTag(state.folder, name)) renderFolder();
  renderLibrary();
}

// A mosaic: the first two to four pictures in the collection, or two
// stacked or side by side ("m", "s", "v"), drawn into one picture of your
// own, so it syncs and backs up like one. Its name is "uy", its kind and
// a hash of the clips it shows, so it's drawn again when those change (a
// clip deleted, moved out or put in another order: it showed a deleted
// clip until 2026-11-23) and every device names the new one alike.
// "ux" ones are from before and are drawn again once. Own pictures start
// with a time, "um" for decades. Picking it again draws it again.
const MOSAIC_FILE = /^u[xy][a-z0-9]+\.jpg$/;
const mosaicKind = (pick) => (/^uy[msv]/.test(pick) ? pick[2] : MOSAIC_FILE.test(pick) ? "m" : "");
const mosaicSources = (list, kind) => list.filter((p) => thumbUrl(p)).slice(0, kind === "m" ? 4 : 2);
function mosaicName(kind, clips) {
  const text = kind + clips.map((p) => p.id).join(",");
  const hash = (seed) => {
    let x = seed >>> 0;
    for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 16777619) >>> 0;
    return x.toString(36);
  };
  return "uy" + kind + hash(2166136261) + hash(3735928559) + ".jpg";
}
async function coverMosaic(name, kind = "m", quiet = false) {
  const clips = mosaicSources(folderPages(name), kind);
  const pics = (await Promise.all(clips.map(thumbUrl).map(async (url) => {
    try {
      const here = url.startsWith("data:") || new URL(url, location.href).origin === location.origin;
      const blob = here ? await (await fetch(url)).blob() : navigator.onLine ? (await C.platform.fetchBytes(url, "cover")).blob : null;
      return blob ? await createImageBitmap(blob) : null;
    } catch (e) { return null; }
  }))).filter(Boolean);
  // Drawn again on its own, it waits for every picture (offline, say).
  if (pics.length < 2 || (quiet && pics.length < clips.length)) {
    pics.forEach((pic) => pic.close());
    if (!quiet) toast(t("Couldn't read enough of its pictures for a mosaic."));
    return false;
  }
  const W = 480, H = 720;
  // Two stack (or stand side by side); three put one across the top;
  // four make a two-by-two.
  const spots = kind === "v" ? [[0, 0, W / 2, H], [W / 2, 0, W / 2, H]] : { 2: [[0, 0, W, H / 2], [0, H / 2, W, H / 2]],
    3: [[0, 0, W, H / 2], [0, H / 2, W / 2, H / 2], [W / 2, H / 2, W / 2, H / 2]],
    4: [[0, 0, W / 2, H / 2], [W / 2, 0, W / 2, H / 2], [0, H / 2, W / 2, H / 2], [W / 2, H / 2, W / 2, H / 2]] }[pics.length];
  const canvas = el("canvas", { width: String(W), height: String(H) });
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  pics.forEach((pic, i) => {
    const [x, y, w, h] = spots[i];
    const k = Math.max(w / pic.width, h / pic.height);
    const sw = w / k, sh = h / k;
    ctx.drawImage(pic, (pic.width - sw) / 2, (pic.height - sh) / 2, sw, sh, x, y, w, h);
    pic.close();
  });
  const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) { if (!quiet) toast(t("Couldn't make the mosaic. Try again.")); return false; }
  const kept = mosaicName(kind, clips);
  await C.store.writeCover(kept, new Uint8Array(await blob.arrayBuffer()), "image/jpeg");
  await setCoverPick(name, kept);
  return true;
}

// Mosaics follow the clips they show: a while after the library changes,
// one whose clips changed is drawn again, quietly, or goes back to
// Automatic once fewer than two pictures are left. Each new name is
// tried once a session, so a picture that can't be read isn't fetched
// over and over.
let mosaicTimer = 0;
const mosaicTried = new Set();
function watchMosaics() {
  clearTimeout(mosaicTimer);
  mosaicTimer = setTimeout(async () => {
    const names = new Map();
    for (const p of state.pages) if (p.folder && p.coverPick && MOSAIC_FILE.test(p.coverPick)) names.set(String(p.folder).toLowerCase(), p.folder);
    for (const name of names.values()) {
      const list = folderPages(name);
      const pick = coverPick(list);
      const kind = mosaicKind(pick);
      if (!kind) continue;
      const clips = mosaicSources(list, kind);
      if (clips.length < 2) { await setCoverPick(name, ""); continue; }
      const want = mosaicName(kind, clips);
      if (want === pick || mosaicTried.has(want)) continue;
      mosaicTried.add(want);
      await coverMosaic(name, kind, true);
    }
  }, 1500);
}

// A picture of your own, drawn no bigger than a cover is shown (480 by
// 720), as a JPEG, or a PNG when it has see-through parts.
async function coverFromFile(name, file) {
  if (!/^image\//.test(file.type || "image/")) { toast(t("That isn't a picture.")); return; }
  const url = URL.createObjectURL(file);
  try {
    const pic = new Image();
    pic.src = url;
    await pic.decode();
    const k = Math.min(1, 480 / pic.naturalWidth, 720 / pic.naturalHeight);
    const w = Math.max(1, Math.round(pic.naturalWidth * k)), h = Math.max(1, Math.round(pic.naturalHeight * k));
    const canvas = el("canvas", { width: String(w), height: String(h) });
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(pic, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    let clear = false;
    for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 255;
    const type = clear ? "image/png" : "image/jpeg";
    const blob = await new Promise((done) => canvas.toBlob(done, type, 0.85));
    if (!blob) throw new Error("not drawn");
    const kept = "u" + C.save.newId() + (clear ? ".png" : ".jpg");
    await C.store.writeCover(kept, new Uint8Array(await blob.arrayBuffer()), type);
    await setCoverPick(name, kept);
  } catch (e) {
    toast(t("Couldn't read that picture. Try another."));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- What's saved (0.27.11) ----
// A page's size split into its pictures (kept as `imageBytes` since
// 0.27.11, measured from its files for pages saved before) and the rest:
// its text, the page itself and the site's icon.
function savedParts(list) {
  const s = { total: 0, pictures: 0, known: true, previews: 0, full: 0, links: 0, missing: 0 };
  for (const p of list) {
    const imgs = p.images || 0, miss = p.missing || 0;
    s.total += p.bytes || 0;
    if (p.mode === "links") s.links += imgs;
    else {
      s[p.mode === "full" ? "full" : "previews"] += Math.max(0, imgs - miss);
      s.missing += miss;
    }
    if (p.imageBytes != null) s.pictures += p.imageBytes;
    else if (imgs && p.mode !== "links") s.known = false;
  }
  s.pictures = Math.min(s.pictures, s.total);
  s.text = s.total - s.pictures;
  return s;
}

function picturesAs(list) {
  const modes = new Set(list.filter((p) => p.images).map((p) => p.mode || "previews"));
  if (!modes.size) return "no pictures";
  if (modes.size > 1) return "pictures mixed";
  return { previews: t("pictures as previews"), full: t("pictures full size"), links: t("pictures as links") }[[...modes][0]];
}

// What one page keeps, for its row in Storage.
function savedNote(p) {
  const s = savedParts([p]);
  return [s.previews ? tn(s.previews, "1 preview", "{n} previews") : null,
    s.full ? t("{n} full size", { n: s.full }) : null,
    s.links ? tn(s.links, "1 link", "{n} links") : null,
    s.missing ? t("{n} missing", { n: s.missing }) : null].filter(Boolean).join(" · ") || t("Text only");
}

// What else a collection keeps besides clips saved from the web: their
// pictures and text are split out, everything else is counted by kind
// (Daniel 2026-11-13: a book's pictures aren't "pictures as previews").
const SAVED_KINDS = [
  ["copy", t("Copied from files")],
  ["linked", t("Files read from their folder")],
  ["audio", t("Audiobooks")],
  ["note", t("Notes")],
];
const savedKind = (p) => (p.note ? "note" : isAudiobook(p) ? "audio" : p.file ? (p.link ? "linked" : "copy") : "web");
const webClips = (list) => list.filter((p) => savedKind(p) === "web");
// "2 clips, 2 files, 1 audiobook": here a copy made from a file is a file.
function savedKindsLine(list) {
  const n = { web: 0, file: 0, audio: 0, note: 0 };
  for (const p of list) { const k = savedKind(p); n[k === "copy" || k === "linked" ? "file" : k]++; }
  return [["web", "clip", "clips"], ["file", "file", "files"], ["audio", "audiobook", "audiobooks"], ["note", "note", "notes"]]
    .filter(([k]) => n[k]).map(([k, one, many]) => n[k] + " " + (n[k] === 1 ? one : many)).join(", ");
}

function savedView(list) {
  const web = webClips(list);
  const others = SAVED_KINDS.map(([k, label]) => {
    const of = list.filter((p) => savedKind(p) === k);
    return { k, label, n: of.length, bytes: sizeOf(of) };
  }).filter((o) => o.n);
  const s = savedParts(web);
  const otherBytes = others.reduce((sum, o) => sum + o.bytes, 0);
  const total = s.total + otherBytes;
  const mixed = others.length > 0;
  const kept = s.previews + s.full;
  const what = s.previews && s.full ? t("previews and full size") : s.full ? "full size" : "previews";
  const share = (b) => (total ? Math.max(b ? 2 : 0, Math.round(b / total * 100)) : 0);
  const legend = (cls, label, value) => el("div", { class: "saved-row" },
    el("span", { class: "saved-key " + cls, "aria-hidden": "true" }),
    el("span", { class: "saved-label" + (cls === "missing" ? " warn" : "") }, label),
    value ? el("span", { class: "saved-value" }, value) : null);
  const lean = s.known && kept && s.pictures > s.text * 2;
  return el("div", { class: "saved-view" },
    el("div", { class: "saved-head" },
      el("span", { class: "saved-title" }, t("What's saved")),
      el("span", { class: "saved-value" }, formatSize(total))),
    s.known && s.total ? el("div", { class: "saved-bar", "aria-hidden": "true" },
      el("span", { class: "pics", style: "width: " + share(s.pictures) + "%" }),
      el("span", { class: "text", style: "width: " + share(s.text) + "%" }),
      otherBytes ? el("span", { class: "other", style: "width: " + share(otherBytes) + "%" }) : null) : null,
    kept ? legend("pics", (mixed ? t("Clips' pictures, {what}", { what }) : t("Pictures, {what}", { what })) + " · " + kept, s.known ? formatSize(s.pictures) : "") : null,
    web.length ? legend("text", mixed ? t("Clips' text · {n}", { n: web.length }) : t("Text"), s.known ? formatSize(s.text) : "") : null,
    s.links ? legend("links", mixed ? t("Clips' pictures as links · {n}, need a connection", { n: s.links }) : t("Pictures as links · {n}, need a connection", { n: s.links }), "") : null,
    s.missing ? legend("missing", tn(s.missing, "1 preview missing, shown online", "{n} previews missing, shown online"), "") : null,
    ...others.map((o) => legend("other", o.label + " · " + o.n, formatSize(o.bytes))),
    others.some((o) => o.k === "linked" || o.k === "audio")
      ? el("p", { class: "footnote" }, t("Files read from their folder and audiobooks stay in that folder. Only their text, cover and your place are kept here.")) : null,
    !s.known ? el("p", { class: "footnote" }, C.platform.native ? t("Measuring the pictures…") : t("Picture sizes show for clips saved from 0.27.11 on."))
      : lean ? el("p", { class: "footnote" }, t("{x} with Links to keep only the text, about {formatSize}.", { x: mixed ? t("The clips are mostly pictures. Save them again") : t("Most of it is pictures. Save again"), formatSize: formatSize(s.text) })) : null);
}

// Pages saved before 0.27.11 have their pictures measured from their
// files, once, the first time What's saved is shown for them.
const measured = new Set();
async function measureSizes(list, then) {
  if (!C.platform.native) return;
  const todo = list.filter((p) => p.imageBytes == null && p.images && p.mode !== "links" && !measured.has(p.id));
  if (!todo.length) return;
  let changed = false;
  for (const p of todo) {
    measured.add(p.id);
    try {
      const files = await C.store.listSized(p.id);
      if (!files.length || files.some((f) => f.size == null)) continue;
      p.imageBytes = files.filter((f) => f.rel.startsWith("images/")).reduce((sum, f) => sum + f.size, 0);
      changed = true;
    } catch (e) { /* stays unknown */ }
  }
  if (!changed) return;
  await C.store.writeIndex(state.pages);
  then();
}

// The collection's What's saved sheet: the breakdown, and saving it all
// again with pictures another way.
function savedSheet() {
  const name = state.folder;
  const all = folderPages(name);
  const list = webClips(all).filter((p) => /^https?:/.test(p.url || ""));
  const n = list.length;
  let mode = load(IMAGES_KEY, "previews");
  const s = savedParts(list);
  const note = el("p", { class: "footnote" });
  const paintNote = () => {
    note.textContent = (mode === "links" && s.known ? t("Links keeps the text only, about {size}.", { size: formatSize(s.text) }) + " " : "")
      + (isSeries(list) ? t("Your place in each chapter stays.") : t("Your place in each clip stays."));
  };
  paintNote();
  const go = el("button", { class: "btn-primary refresh-go", type: "button", onclick: () => back().then(() => refreshFolder(name, mode, go)) },
    isSeries(list) ? tn(n, "Save 1 chapter again", "Save {n} chapters again") : tn(n, "Save 1 clip again", "Save {n} clips again"));
  go.disabled = !!runFor(name);
  measureSizes(all, () => { if (state.menu && state.menu.kind === "saved") redrawMenu(); if (state.folder) renderFolder(); });
  // Saving again is for clips from the web; a collection of files only
  // shows what it keeps.
  if (!n) return el("div", { class: "page-controls saved-sheet" }, savedView(all));
  return el("div", { class: "page-controls saved-sheet" },
    savedView(all),
    C.platform.native ? el("h2", { class: "overline" }, t("Save again with pictures as")) : el("h2", { class: "overline" }, t("Save again")),
    C.platform.native ? seg("refresh-images", t("Pictures"), [
      { value: "previews", label: t("Previews") }, { value: "full", label: t("Full") }, { value: "links", label: t("Links") },
    ], mode, (v) => { mode = v; paintNote(); }) : null,
    note,
    go);
}

// A collection becomes a series, or back (2026-11). A series holds only
// clips and files, so a collection's own series move out to the
// library's Series first; a collection sits in nothing.
async function setFolderSeries(name, on) {
  if (on) for (const f of seriesInside(name)) for (const p of folderPages(f)) delete p.folderIn;
  markSeries(name, on);
  await C.store.writeIndex(state.pages);
  syncSoon();
  if (state.menu) await back();
  renderLibrary();
  if (state.folder) renderFolder();
  toast(on ? t("{name} is a series now", { name }) : t("{name} is a collection now", { name }));
}

function toSeriesSheet() {
  const name = state.folder, inside = seriesInside(name);
  return el("div", { class: "page-controls remove-sheet" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title", dir: "auto" }, t("Make “{name}” a series?", { name })),
      el("p", { class: "meta" }, inside.length === 1
        ? t("A series holds only clips and files. {series} moves out of {name} and stays in your Series.", { series: inside[0], name })
        : t("A series holds only clips and files. Its {n} series move out of {name} and stay in your Series.", { n: inside.length, name }))),
    el("button", { class: "sheet-row", type: "button", onclick: () => setFolderSeries(name, true) },
      tn(inside.length, "Make it a series, move 1 series out", "Make it a series, move {n} series out")),
    el("button", { class: "btn-text menu-cancel", type: "button", onclick: () => history.back() }, t("Cancel")));
}

function seriesHostSheet() {
  const name = state.folder, now = seriesHost(name);
  const put = async (host) => {
    markSeries(name, true, host);
    await C.store.writeIndex(state.pages);
    syncSoon();
    await back();
    renderLibrary();
    renderFolder();
    toast(host ? t("{name} is in {host} now", { name, host }) : t("{name} is in no collection now", { name }));
  };
  const row = (host, label) => el("button", { class: "sheet-row" + (sameTag(host, now) ? " accent" : ""), type: "button", "aria-pressed": sameTag(host, now) ? "true" : "false",
    dir: "auto", onclick: () => put(host) }, label);
  const hosts = plainFolders().concat(hostOnlyFolders()).sort((a, b) => a.localeCompare(b));
  // "New collection…" (2026-12): a name typed here makes the collection and
  // puts the series in it; a name that is already a collection's takes it
  // there, and a series' name can't hold a series.
  let adding = false;
  const box = el("div", { class: "page-controls" });
  const draw = () => {
    let field = null;
    if (adding) {
      const input = el("input", { class: "tag-input", type: "text", placeholder: t("New collection"), "aria-label": t("New collection"),
        maxlength: String(NAME_MAX), enterkeyhint: "done", autocapitalize: "sentences", dir: "auto" });
      const go = el("button", { class: "btn-primary", type: "button", disabled: true }, t("Add"));
      const note = el("p", { class: "meta", role: "status" });
      const check = () => {
        const v = cleanName(input.value);
        const clash = v && allFolders().concat(hostOnlyFolders()).find((n) => sameTag(n, v));
        const bad = !!clash && isSeriesFolder(clash);
        go.disabled = !v || bad;
        note.textContent = bad ? t("A series can't hold another series.") : "";
      };
      const add = () => {
        check();
        if (go.disabled) return;
        const v = cleanName(input.value);
        put(allFolders().concat(hostOnlyFolders()).find((n) => sameTag(n, v)) || v);
      };
      input.addEventListener("input", check);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
      go.addEventListener("click", add);
      field = el("div", { class: "host-new" }, input, go, note);
      setTimeout(() => input.focus());
    }
    fill(box,
      el("div", { class: "menu-head" },
        el("p", { class: "menu-title", dir: "auto" }, t("Put “{name}” in a collection", { name })),
        el("p", { class: "meta" }, t("It shows there and in your Series."))),
      row("", t("None")),
      ...hosts.map((h) => row(h, h)),
      hosts.length ? null : el("p", { class: "meta" }, t("No collections yet.")),
      field || el("button", { class: "sheet-row", type: "button", onclick: () => { adding = true; draw(); } }, t("New collection…")),
      el("button", { class: "btn-text menu-cancel", type: "button", onclick: () => history.back() }, t("Cancel")));
  };
  draw();
  return box;
}

function removeSheet() {
  const list = folderPages(state.folder);
  const n = list.length;
  return el("div", { class: "page-controls remove-sheet" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title", dir: "auto" }, t("Remove “{folder}”?", { folder: state.folder })),
      el("p", { class: "meta" }, countLine(n) + " · " + formatSize(sizeOf(list)))),
    el("button", { class: "sheet-row", type: "button", onclick: () => removeFolder(false) }, t("Remove the collection, keep its {countLine}", { countLine: countLine(n) })),
    el("button", { class: "sheet-row danger", type: "button", onclick: () => removeFolder(true) }, t("Delete the collection and its {countLine}", { countLine: countLine(n) })),
    el("button", { class: "btn-text menu-cancel", type: "button", onclick: () => history.back() }, t("Cancel")));
}

// Takes the folder off its pages, or deletes them with it (asked once
// more, since that can't be undone), then goes back to the library.
async function removeFolder(withPages) {
  const name = state.folder;
  const list = folderPages(name);
  const inside = seriesInside(name);
  if (withPages && !confirm(t("Delete “{name}” and its {countLine} from {HERE}?{alsoSynced}{filesNote}", { name: name, countLine: countLine(list.length), HERE: HERE, alsoSynced: alsoSynced(), filesNote: filesNote(list) }))) return;
  if (withPages) { forgetWatched(list); releaseLinks(list); }
  for (const p of list) {
    if (withPages) { dropPackFile(p); dropAudioFiles(p); dropFileCopy(p); await C.store.removePage(p.id); }
    else { delete p.folder; delete p.folderAt; delete p.folderNo; delete p.folderFav; delete p.folderFavAt; delete p.coverPick; delete p.statusPick; delete p.folderNoStatus; delete p.folderNoShare; delete p.folderTagNew; delete p.folderSeries; delete p.folderIn; delete p.folderFilter; delete p.folderFilterAt; }
  }
  // Its series stay, in the library's Series.
  for (const f of inside) for (const p of folderPages(f)) delete p.folderIn;
  seriesMemo = null;
  moveChapterNotes(name, null);
  if (withPages) state.pages = state.pages.filter((p) => !list.includes(p));
  await C.store.writeIndex(state.pages);
  folderMode = "";
  await back(state.menu ? 2 : 1);
  renderLibrary();
  toast(withPages ? t("Deleted {name} and its {countLine}", { name: name, countLine: countLine(list.length) }) : t("Removed {name}. Its clips are in the library.", { name: name }));
}

// The page before or after `p` in its folder, if any.
function neighbour(p, step) {
  if (!p || !p.folder) return null;
  const list = folderPages(p.folder);
  return list[list.indexOf(p) + step] || null;
}

const ICONS = {
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  open: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13z"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  send: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  original: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  select: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
  reorder: '<path d="M8 4v16M4.5 7.5L8 4l3.5 3.5M16 20V4M12.5 16.5L16 20l3.5-3.5"/>',
  rename: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  saved: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
  chapters: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 5.5v2M4.5 11.5v1M4 17h1.5l-1.5 2h1.5"/>',
  remove: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  tag: '<path d="M3 12V4h8l9 9-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  series: '<rect x="6" y="3" width="12" height="15" rx="1.5"/><path d="M4 6v13.5A1.5 1.5 0 0 0 5.5 21H16"/><path d="M9.5 8h5M9.5 11h5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z"/>',
  mark: '<path d="M14.5 4.5l5 5L11 18H6v-5z"/><path d="M4 21h16"/>',
  translate: '<path d="M4 5h9M8.5 3v2M11 5c-1 4-3.5 7-7 8.5M6.5 8.5c1.2 2 3 3.5 5 4.5"/><path d="M13 21l4-9 4 9M14.5 18h5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  cover: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.5"/><path d="M20 15l-4.5-4.5L6 20"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  newest: '<path d="M12 4l1.8 4.7L18.5 10.5l-4.7 1.8L12 17l-1.8-4.7L5.5 10.5l4.7-1.8z"/><path d="M19 16v4M17 18h4"/>',
  listen: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z"/>',
  lookup: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/><path d="M9 8h7M9 11.5h5"/>',
  // The Aa sheet's tabs (2026-12): the same drawings as their buttons in the bar.
  layout: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>',
  text: '<path d="M3.5 18L8 6l4.5 12M5.2 14h5.6"/><path d="M14.5 11.5c.6-.9 1.5-1.3 2.6-1.3 1.7 0 2.9 1 2.9 2.8V18M20 14.2h-2.8c-1.6 0-2.7.8-2.7 2 0 1.1.9 1.9 2.2 1.9 1.4 0 2.6-.8 3.3-2"/>',
  narrate: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  scroll: '<circle cx="12" cy="12" r="9"/><path d="M8.5 10h7L12 15z" fill="currentColor"/>',
  draw: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  hide: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  continue: '<path d="M6 4h9a3 3 0 0 1 3 3v13l-3.5-2.5L11 20V7"/><path d="M6 4v14"/>',
  shelves: '<rect x="4" y="4" width="7" height="16" rx="1.5"/><rect x="13" y="4" width="7" height="16" rx="1.5"/>',
};
function svgIcon(name, size) {
  const box = el("span", { class: "svg-icon", "aria-hidden": "true" });
  box.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + "</svg>";
  return box;
}
function tileButton(icon, label, onclick, cls) {
  const b = el("button", { class: "tile-btn" + (cls ? " " + cls : ""), type: "button", onclick }, el("span", { class: "tile-icon", "aria-hidden": "true" }), label);
  b.firstChild.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[icon] + "</svg>";
  return b;
}
// Favourite (0.29.2): a mark on the page, shown in the library's Show
// menu and in the Favourites widget.
function favTile(p, redraw) {
  const b = tileButton("star", t("Favourite"), () => setFavourite([p], !p.fav).then(redraw), p.fav ? "on" : "");
  b.setAttribute("aria-pressed", p.fav ? "true" : "false");
  return b;
}
async function favFolder(name, on) {
  setFolderFav(name, on);
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
  updateWidgets();
  toast(on ? t("{name} is a favourite", { name: name }) : t("{name} is no longer a favourite", { name: name }));
}
async function setFavourite(list, on) {
  for (const p of list) {
    if (on && !p.fav) { p.fav = true; p.favAt = Date.now(); }
    else if (!on) { delete p.fav; delete p.favAt; }
  }
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
  updateWidgets();
  if (typeof carSoon === "function") carSoon();
}
const webCopy = (p) => !p.file && !p.preview && /^https?:/.test(p.url || "");
const menuRow = (label, onclick, cls) => el("button", { class: "row", type: "button", onclick }, el("span", { class: "row-label" + (cls ? " " + cls : "") }, label));

// A page's actions in the order they're used: where it goes (open,
// share, send, the original), what it is (tags, folder), its series in
// the reader, then the rarely used. The reader's ⋯ and the library's
// long press are the same sheet.
function pageSheet(p, where) {
  const box = el("div", { class: "page-controls" });
  const inReader = where === "reader";
  let exporting = false, marking = false, renaming = false;
  const draw = () => {
    if (renaming) {
      fill(box, renameControls(p, (saved) => {
        renaming = false;
        if (saved) { back(); return; }
        draw();
        focusFirst(box);
      }));
      return;
    }
    if (marking) {
      fill(box, marksView(p, (open) => {
        marking = false;
        if (open && !inReader) { back().then(() => openPage(p.id)); return; }
        draw();
        focusFirst(box);
      }));
      focusFirst(box);
      return;
    }
    if (exporting) {
      fill(box, exportControls(p, () => { exporting = false; draw(); focusFirst(box); }));
      focusFirst(box);
      return;
    }
    const series = inReader ? [neighbours(p), neighbour(p, -1) ? null : followControls(p, true), neighbour(p, 1) ? null : followControls(p)].filter(Boolean) : [];
    fill(box,
      inReader ? null : el("div", { class: "menu-head" },
        el("p", { class: "menu-title", dir: "auto" }, p.title),
        el("p", { class: "meta" }, [siteOf(p), p.folder, readingLine(p), formatSize(p.bytes || 0)].filter(Boolean).join(" · "))),
      el("div", { class: "tile-row" },
        inReader ? null : tileButton("open", t("Open"), () => back().then(() => openPage(p.id))),
        // A clip made from a file has no address to share or go back to.
        p.file ? null : tileButton("share", t("Share"), () => shareLink(p)),
        p.link ? null : tileButton("send", t("Export"), () => { exporting = true; draw(); }),
        p.file ? null : tileButton("original", t("Original"), () => C.platform.openOutside(p.url)),
        p.link && !p.remote && !(p.audio && p.audio.from) && C.platform.files.canReveal ? tileButton("folder", t("Folder"), () => showFolder(p)) : null,
        favTile(p, draw)),
      ...(inReader && !p.preview && typeof listenAlongRows === "function" ? listenAlongRows(p) || [] : []),
      ...(inReader && p.zim ? packRows(p) : []),
      el("h3", { class: "overline" }, p.link ? t("This file") : t("This clip")),
      p.preview || inReader || !((p.marks || []).length || hasDrawnMarks(p)) ? null : el("div", { class: "group" },
        el("button", { class: "row", type: "button", onclick: () => { markFocus = null; marking = true; draw(); } },
          el("span", { class: "row-label" }, t("Highlights")),
          el("span", { class: "row-value" }, String((p.marks || []).length + drawnMarkCount(p))))),
      // Only the start of a paywalled article (1.8.0): sign in for the rest.
      p.cut && !p.file && !p.preview && C.platform.signIn.available ? el("div", { class: "group" },
        el("button", { class: "row", type: "button", onclick: () => back().then(() => signInFor(p)) },
          el("span", { class: "row-label accent" }, C.platform.signIn.for(p.url) ? t("Sign in again to {site}", { site: C.platform.signIn.host(p.url) }) : t("Sign in to {site}", { site: C.platform.signIn.host(p.url) })),
          el("span", { class: "row-value" }, t("Only the start")))) : null,
      tooBigLine(p) ? el("p", { class: "meta warn" }, tooBigLine(p)) : null,
      tagsRow(p, draw),
      folderRow(p, draw),
      p.file ? null : picturesRow(p, draw),
      series.length ? el("h3", { class: "overline" }, t("Series")) : null,
      ...series,
      el("h3", { class: "overline" }, t("More")),
      el("div", { class: "group" },
        // Live (2026-11-16): updated from the site as it opens. Above In
        // other apps (Daniel's ask, 2026-11-17).
        webCopy(p) ? switchRow(t("Live"), t("Updates from the site when you open it, at most once an hour, and when you pull down the library"), !!p.live, (v) => setLive(p, v).then(draw)) : null,
        ...shareRows(p, draw),
        inReader ? null : menuRow(t("Rename"), () => { renaming = true; draw(); }),
        p.link && p.file && p.file.kind === "pdf" && !p.comic
          ? menuRow(p.view === "text" ? t("Show as printed pages") : t("Show as text"), () => switchView(p, where)) : null,
        inReader && p.note ? menuRow(t("Page view"), () => back().then(openPageView)) : null,
        inReader && p.note ? menuRow(t("Save as PDF"), () => back().then(() => noteToPdf(p))) : null,
        // A PDF's drawings as ink annotations in a new file (2026-11).
        inReader && !p.note && p.file && (p.drawn || []).length && C.files.heldPdf() && C.files.heldPdf().ink
          ? menuRow(t("Save a copy with drawings"), () => back().then(() => inkCopy(p))) : null,
        // Moved here from Highlights (Daniel's ask, 2026-11-13).
        inReader && inkReady() ? menuRow(t("Try your pen"), () => { history.back(); setTimeout(() => openSheet("ink"), 0); }) : null,
        C.files.convertible(p) ? menuRow(t("Make a note from it"), () => back().then(() => makeNoteFrom(p))) : null,
        // Save the narration: the Narrate voice kept as sound on the clip (Android).
        typeof makeAudiobook === "function" && canVoice() && voiceable(p) ? menuRow(voicedSound(p) ? t("Save the narration again") : t("Save the narration"), () => back().then(() => makeAudiobook({ page: p }))) : null,
        typeof makeAudiobook === "function" && voicedSound(p) ? menuRow(t("Remove the saved narration"), () => back().then(() => dropVoiced(p))) : null,
        inReader && !p.note && !C.files.printed(p) ? menuRow(t("Find in this clip"), () => back().then(openFind)) : null,
        inReader && p.note && notePdfPages() ? menuRow(t("Find in this note"), () => back().then(openFind)) : null,
        inReader && !p.note && !C.files.printed(p) && C.reader.links(p.url).length ? menuRow(t("Save linked pages"), () => back().then(() => openSheet("links"))) : null,
        p.note ? null : menuRow(p.finished ? t("Mark as unread") : t("Mark as read"), () => markRead([p], !p.finished).then(draw)),
        // The page changed since (1.38.0): fetched again in its place.
        webCopy(p) ? el("button", { class: "row", type: "button", onclick: () => back().then(() => updateClip(p)) },
          el("span", { class: "row-label" }, t("Update from the site")),
          p.live ? el("span", { class: "row-value" }, whenText(Math.max(p.savedAt || 0, p.liveAt || 0))) : null) : null,
        // The copy an update replaced, or a newer one that looked broken.
        webCopy(p) && p.earlier ? el("button", { class: "row", type: "button", onclick: () => back().then(() => goBackCopy(p.id)) },
          el("span", { class: "row-label" }, (p.earlier.savedAt || 0) > (p.savedAt || 0) ? t("Use the newer copy") : t("Go back to the earlier copy")),
          el("span", { class: "row-value" }, whenText(p.earlier.savedAt || 0))) : null,
        // Save as comic, and back as an article (Daniel's ask, after
        // 1.50.0's Article / Comic switch): a web clip saves again that way,
        // a file only changes how it's shown.
        kindable(p) ? menuRow(p.comic ? t("Save as article") : t("Save as comic"), () => back().then(() => setClipKind(p, p.comic ? "article" : "comic"))) : null,
        // The original gone or changed (1.15.0): the Wayback Machine's copy.
        p.file || p.preview || p.comic || !/^https?:/.test(p.url || "") ? null
          : menuRow(p.archived ? t("Find a newer archived copy") : t("Use the archived copy"), () => back().then(() => archiveClip(p))),
        inReader ? null : menuRow(t("Select"), () => back().then(() => startSelect([p.id]))),
        menuRow(p.link ? t("Remove from Waypage") : p.note ? t("Delete this note") : t("Delete this clip"), () => deletePage(p, where), "warn"),
        // A file synced to GitHub (2026-12): gone from every device.
        fileOnGitHub(p) ? menuRow(t("Delete everywhere"), () => deleteFileEverywhere(p, where), "warn") : null));
  };
  draw();
  return box;
}

// A clip's or note's name in the library (Daniel's ask, 2026-11-12). Only
// the name changes: the heading in the saved text stays the page's own.
const TITLE_MAX = 300;
function renameControls(p, done) {
  const input = el("input", { class: "tag-input rename-input", type: "text", value: p.title, "aria-label": t("Name"),
    maxlength: String(TITLE_MAX), enterkeyhint: "done", autocapitalize: "sentences", spellcheck: "false", dir: "auto" });
  const save = async () => {
    const t = input.value.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
    if (!t || t === p.title) { done(false); return; }
    const was = p.title;
    await setTitle(p, t);
    done(true);
    toast(i18n.t("Renamed"), i18n.t("Undo"), () => setTitle(p, was));
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
  setTimeout(() => { if (!input.isConnected) return; input.focus({ preventScroll: true }); input.select(); }, 0);
  return el("div", { class: "rename" },
    el("div", { class: "export-top" },
      el("button", { class: "btn-quiet export-back", type: "button", onclick: () => done(false) }, t("Back")),
      el("p", { class: "menu-title" }, t("Rename"))),
    input,
    el("button", { class: "btn-primary menu-done", type: "button", onclick: save }, t("Save")));
}
async function setTitle(p, title) {
  p.title = title;
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
  updateWidgets();
}

// Share reading activity (2026-11): whether a clip is listed for other
// apps. Shown only while the switch is on.
const sharing = () => C.sync.on && C.sync.what.activity;
function shareRows(p, redraw) {
  if (!sharing() || p.note || p.preview) return [];
  const folderOff = p.folder && folderPages(p.folder).some((x) => x.folderNoShare);
  const row = (label, note, on, set, off) => switchRow(label, note, on, (v) => set(v).then(redraw), off ? { disabled: "" } : null);
  return [
    row(t("In other apps"), folderOff ? t("Its collection is kept out") : t("Listed in the reading activity that apps you connect to your sync repo can read"), !p.noShare && !folderOff, (v) => setShareMark(p, "noShare", !v), folderOff),
  ];
}
async function setShareMark(p, key, on) {
  if (on) p[key] = true; else delete p[key];
  await C.store.writeIndex(state.pages);
  syncSoon();
}
// The same for a collection, a switch in its Edit: a mark on its clips,
// like a favourite's.
async function setFolderShare(name, on) {
  for (const p of folderPages(name)) { if (on) p.folderNoShare = true; else delete p.folderNoShare; }
  await C.store.writeIndex(state.pages);
  syncSoon();
}

// A PDF read from outside stays as it is: its printed pages are pictures.
function kindable(p) {
  if (p.preview || p.audio || (p.link && p.file && p.file.kind === "pdf")) return false;
  return !!p.file || /^https?:/.test(p.url || "");
}

function tagsRow(p, redraw) {
  return el("div", { class: "rc-row tall" }, el("span", { class: "rc-label" }, t("Tags")), tagChips([p], redraw));
}

// From the reader, back out of it; from the library's sheet, back to the
// library (or out of a folder this emptied).
// With sync on, a deletion reaches every device.
const alsoSynced = () => (C.sync.on ? t(" With sync on, it goes from your other devices too.") : "");
// A file read from where it is is only taken out of Waypage (1.1.3).
function linkedStays(list) {
  const w = list.map(watchOf).find(Boolean);
  if (w) return tn(list.length, "The file itself stays in {folder}, and Waypage won't add it back.", "The files themselves stay in {folder}, and Waypage won't add them back.", { folder: w.name });
  if (list.every((p) => p.file && p.file.got)) return tn(list.length, "It stays on GitHub, to download again.", "They stay on GitHub, to download again.");
  return tn(list.length, "The file itself stays where it is.", "The files themselves stay where they are.");
}
const filesNote = (list) => (list.some((p) => p.link) ? t(" Files read from where they are stay where they are.") : "");
// A PDF read from where it is: its printed pages, or its words (1.1.3).
async function switchView(p, where) {
  if (p.view === "text") delete p.view; else p.view = "text";
  await C.store.writeIndex(state.pages);
  await back();
  if (where !== "reader" || state.open !== p) return;
  let html = null;
  try { html = await openLinked(p); } catch (e) { html = null; }
  if (!html) { toast(t("Couldn't open this clip's file. Try again.")); return; }
  await show(p, html);
  C.files.drawNear($("readerFrame"));
}

// The outside files and folders these were read from, let go of unless
// another entry still reads from one: the books of an audiobook folder
// added as a series all share its folder.
function releaseLinks(list) {
  const links = new Set(list.filter((p) => p.link && !p.watched).map((p) => p.link));
  for (const x of state.pages) if (!list.includes(x)) links.delete(x.link);
  for (const l of links) C.platform.files.release(l);
}
async function deletePage(p, where) {
  if (!confirm(p.link ? t("Remove “{title}” from Waypage? {linkedStays}", { title: p.title, linkedStays: linkedStays([p]) })
    : t("Delete “{title}” from {HERE}?{alsoSynced}", { title: p.title, HERE: HERE, alsoSynced: alsoSynced() }))) return;
  forgetWatched([p]);
  noteGone([p]);
  releaseLinks([p]); dropPackFile(p); dropAudioFiles(p); dropFileCopy(p);
  await C.store.removePage(p.id);
  state.pages = state.pages.filter((x) => x.id !== p.id);
  await C.store.writeIndex(state.pages);
  if (where === "reader") history.go(state.sheet ? -2 : -1);
  // From a key or the right-click menu (1.5.0) no sheet was opened.
  else if (where !== "keys") await back(andFolder(1));
  renderLibrary();
  if (state.folder) renderFolder();
  toast(p.link ? t("Removed") : t("Deleted"));
}

// ---- Picking several ----
// "Select" (or a long press on a folder) turns taps into picks; the bar
// along the bottom then tags, moves, marks or deletes every picked page
// at once. A history entry, so back leaves it.

const picked = () => state.pages.filter((p) => state.select && state.select.has(p.id));

// A tap on a card or a folder: opens it, or picks it while picking.
// Shift-click (1.5.0) picks every card from the last one tapped to
// this one, and starts picking if it hadn't begun.
let shiftTap = false, lastTap = null;
document.addEventListener("click", (e) => { shiftTap = e.shiftKey; }, true);
function tapPages(ids, open) {
  if (!state.select && shiftTap && open) { lastTap = ids; startSelect(ids); return; }
  if (!state.select) { open(); return; }
  if (shiftTap && lastTap) {
    const nodes = [...listNow().querySelectorAll("[data-ids]")];
    const at = (list) => nodes.findIndex((n) => n.dataset.ids === list.join(","));
    const a = at(lastTap), b = at(ids);
    if (a >= 0 && b >= 0) {
      for (const n of nodes.slice(Math.min(a, b), Math.max(a, b) + 1)) for (const id of n.dataset.ids.split(",")) state.select.add(id);
      lastTap = ids;
      paintPicks();
      return;
    }
  }
  lastTap = ids;
  const all = ids.every((id) => state.select.has(id));
  for (const id of ids) all ? state.select.delete(id) : state.select.add(id);
  paintPicks();
}

function startSelect(ids, fromHistory) {
  if (state.select) return;
  state.select = new Set(ids || []);
  lastTap = ids && ids.length ? ids : null;
  if (!fromHistory) history.pushState({ view: "select", folder: state.folder || undefined }, "");
  $("selectHead").hidden = false;
  $("selectBar").hidden = false;
  M.edgeIn($("selectHead"), "top");
  M.edgeIn($("selectBar"), "bottom");
  if (state.folder) renderFolder(); else renderLibrary();
  paintPicks();
  $("selectCancel").focus({ preventScroll: true });
}

function endSelect() {
  if (!state.select) return;
  state.select = null;
  closeSelectMenu(true);
  for (const [id, edge] of [["selectHead", "top"], ["selectBar", "bottom"]]) M.edgeOut($(id), edge).then(() => { if (!state.select) $(id).hidden = true; });
  renderLibrary();
  if (state.folder) renderFolder();
}

// Picks are painted onto the cards already there, so picking never
// rebuilds the list or moves focus.
let picksPainted = false;
function paintPicks() {
  const on = !!state.select;
  document.body.classList.toggle("selecting", on || !!state.feedPick || !!state.markPick);
  // Nothing to clear when nothing was picked (1.2.0): every card was
  // visited on every redraw.
  if (!on && !picksPainted) return;
  picksPainted = on;
  for (const node of document.querySelectorAll("[data-ids]")) {
    const ids = node.dataset.ids.split(",");
    const isPicked = on && ids.every((id) => state.select.has(id));
    node.classList.toggle("picked", isPicked);
    const open = node.querySelector("button");
    if (on) open.setAttribute("aria-pressed", String(isPicked)); else open.removeAttribute("aria-pressed");
  }
  if (!on) return;
  const list = picked();
  const scope = state.folder ? folderPages(state.folder) : onScreen;
  $("selectCount").textContent = list.length ? t("{countLine} picked", { countLine: countLine(list.length) }) : t("Pick clips");
  $("selectAll").textContent = scope.length && scope.every((p) => state.select.has(p.id)) ? t("Pick none") : t("Select all");
  $("selectMore").hidden = !state.folder;
  $("selReadLabel").textContent = list.length && list.every((p) => p.finished) ? t("Mark unread") : t("Mark read");
  for (const id of ["selTags", "selFolder", "selRead", "selEdit", "selDelete"]) $(id).disabled = !list.length;
}

function selectAll() {
  const scope = state.folder ? folderPages(state.folder) : onScreen;
  const all = scope.every((p) => state.select.has(p.id));
  for (const p of scope) all ? state.select.delete(p.id) : state.select.add(p.id);
  paintPicks();
}

// The ⋯ beside Select all, in a collection: Read and Unread pick exactly
// those clips; Previous adds every clip above the latest one picked.
function pickWhere(test) {
  state.select = new Set(folderPages(state.folder).filter(test).map((p) => p.id));
  lastTap = null;
  paintPicks();
}

function pickAbove() {
  const nodes = [...listNow().querySelectorAll("[data-ids]")];
  const ids = (n) => n.dataset.ids.split(",");
  const isPicked = (n) => ids(n).every((id) => state.select.has(id));
  let at = lastTap ? nodes.findIndex((n) => n.dataset.ids === lastTap.join(",")) : -1;
  if (at < 0 || !isPicked(nodes[at])) at = nodes.findLastIndex(isPicked);
  if (at < 0) return;
  for (const n of nodes.slice(0, at)) for (const id of ids(n)) state.select.add(id);
  paintPicks();
}

function openSelectMenu() {
  if ($("selectPop")) { closeSelectMenu(); return; }
  const scope = folderPages(state.folder);
  const item = (icon, label, onclick, disabled) => {
    const b = el("button", { class: "pop-item", type: "button", role: "menuitem", tabindex: "-1",
      onclick: () => { closeSelectMenu(true); onclick(); } },
      el("span", { class: "pop-icon", "aria-hidden": "true" }), el("span", { class: "pop-label" }, label));
    b.firstChild.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[icon] + "</svg>";
    b.disabled = !!disabled;
    return b;
  };
  const pop = el("div", { class: "pop-menu", id: "selectPop", role: "menu", "aria-label": t("More picks") },
    item("check", t("Read"), () => pickWhere((p) => p.finished), !scope.some((p) => p.finished)),
    item("select", t("Unread"), () => pickWhere((p) => !p.finished), !scope.some((p) => !p.finished)),
    item("up", t("Previous"), pickAbove, !picked().length));
  const more = $("selectMore"), at = more.getBoundingClientRect();
  pop.style.top = at.bottom + 4 + "px";
  if (document.dir === "rtl") pop.style.left = Math.max(8, at.left) + "px";
  else pop.style.right = Math.max(8, innerWidth - at.right) + "px";
  document.body.append(pop);
  more.setAttribute("aria-expanded", "true");
  M.dropIn(pop, at);
  const items = () => [...pop.querySelectorAll(".pop-item:not(:disabled)")];
  if (items()[0]) items()[0].focus();
  pop.addEventListener("keydown", (e) => {
    const all = items(), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined && all.length) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSelectMenu(); }
    else if (e.key === "Tab") closeSelectMenu(true);
  });
  setTimeout(() => addEventListener("pointerdown", outsideSelectMenu, true));
}

function outsideSelectMenu(e) {
  const pop = $("selectPop");
  if (pop && !pop.contains(e.target) && !$("selectMore").contains(e.target)) closeSelectMenu(true);
}

function closeSelectMenu(away) {
  const pop = $("selectPop");
  removeEventListener("pointerdown", outsideSelectMenu, true);
  if (!pop) return;
  pop.removeAttribute("id");
  pop.style.pointerEvents = "none";
  $("selectMore").setAttribute("aria-expanded", "false");
  M.dropOut(pop, $("selectMore").getBoundingClientRect()).then(() => pop.remove());
  if (!away) $("selectMore").focus();
}

async function markRead(list, read) {
  for (const p of list) {
    p.finished = read;
    if (!read) p.at = 0;
  }
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
}

// Back through `n` history entries; resolves once there.
const back = (n = 1) => new Promise((resolve) => {
  addEventListener("popstate", () => resolve(), { once: true });
  history.go(-n);
});

// How far back a change that empties the open folder has to go.
const andFolder = (n) => n + (state.folder && !folderPages(state.folder).length && !isHostOnly(state.folder) ? 1 : 0);

async function readPicked() {
  const list = picked();
  if (!list.length) return;
  const read = !list.every((p) => p.finished);
  await markRead(list, read);
  await back();
  toast(t("Marked {countLine}{x}", { countLine: countLine(list.length), x: read ? t(" as read") : t(" as unread") }));
}

async function deletePicked() {
  const list = picked();
  if (!list.length || !confirm(list.every((p) => p.link)
    ? tn(list.length, "Remove 1 file from Waypage? {stays}", "Remove {n} files from Waypage? {stays}", { stays: linkedStays(list) })
    : t("Delete {countLine} from {HERE}?{alsoSynced}{filesNote}", { countLine: countLine(list.length), HERE: HERE, alsoSynced: alsoSynced(), filesNote: filesNote(list) }))) return;
  forgetWatched(list);
  noteGone(list);
  releaseLinks(list);
  for (const p of list) { dropPackFile(p); dropAudioFiles(p); dropFileCopy(p); await C.store.removePage(p.id); }
  state.pages = state.pages.filter((p) => !list.includes(p));
  await C.store.writeIndex(state.pages);
  await back(andFolder(1));
  renderLibrary();
  toast((list.every((p) => p.link) ? "Removed " : "Deleted ") + countLine(list.length));
}

// ---- The library's sheet ----
// A page's menu (a long press, or right-click), and the tags and folder
// for picked pages. One sheet from the bottom over a dimmed library, in
// its own history entry.

const MENUS = {
  page: { label: t("Clip"), build: () => pageSheet(state.menu.page, "library") },
  tags: { label: t("Tags"), build: tagsSheet },
  folderTags: { label: t("Tags"), build: folderTagsSheet },
  markTag: { label: t("Tag"), build: () => markTagSheet() },
  markColor: { label: t("Colour"), build: () => markColorSheet() },
  markPickTags: { label: t("Tags"), build: () => markPickTagsSheet() },
  folder: { label: t("Collection"), build: folderSheet },
  seriesHost: { label: t("Put in a collection"), build: seriesHostSheet },
  toSeries: { label: t("Make it a series"), build: toSeriesSheet },
  saved: { label: t("What's saved"), build: savedSheet },
  file: { label: t("Opening a file"), build: fileSheet },
  remove: { label: t("Remove collection"), build: removeSheet },
  addFeed: { label: t("Add a feed"), build: () => addFeedSheet() },
  feed: { label: t("Feed"), build: () => feedSheet() },
  newMail: { label: t("New newsletter address"), build: () => newMailSheet() },
  export: { label: t("Export"), build: () => exportControls(state.menu.page, () => history.back()) },
  rename: { label: t("Rename"), build: () => renameControls(state.menu.page, () => history.back()) },
  keys: { label: t("Keyboard shortcuts"), build: () => keysSheet() },
  importList: { label: t("Import"), build: () => importSheet() },
  kindle: { label: t("Import"), build: () => kindleSheet() },
  send: { label: t("Saving a page"), build: () => sendSheet() },
  newNote: { label: t("New note"), build: () => newNoteSheet() },
  noteText: { label: t("Text"), build: () => noteTextSheet() },
  inkNote: { label: t("Note"), build: () => inkNoteSheet() },
  inkMark: { label: t("Highlight"), build: () => inkNoteSheet(true) },
  noteParts: { label: t("Make a note"), build: () => notePartsSheet() },
  testBuild: { label: t("Test build"), build: () => testSheet(state.menu.page) },
  statsGone: { label: t("Deleted"), build: () => statsGoneSheet(state.menu.page) },
};
let menuUnder = [];
let menuFrom = null;

function openMenu(kind, page) {
  if (state.menu || !MENUS[kind]) return;
  state.menu = { kind, page };
  history.pushState({ view: "menu", kind, page: page ? page.id : undefined, folder: state.folder || undefined,
    select: state.select ? true : undefined, markPick: state.markPick ? true : undefined }, "");
  $("menuBody").replaceChildren(MENUS[kind].build());
  $("menuSheet").setAttribute("aria-label", MENUS[kind].label);
  $("menuCatch").hidden = false;
  $("menuSheet").hidden = false;
  M.dim($("menuCatch"), true);
  // From 700 px a sheet is a dialog in the middle (1.5.0), grown out of
  // the button that asked for it (1.11.0).
  $("menuSheet").dataset.kind = kind;
  const asker = document.activeElement && document.activeElement.closest && document.activeElement.closest("button");
  menuFrom = asker && asker.offsetParent && !$("menuSheet").contains(asker) ? asker.getBoundingClientRect() : null;
  if (wide.matches) M.popFrom($("menuSheet"), menuFrom); else M.rise($("menuSheet"));
  const open = state.menu;
  afterSettle(() => {
    if (state.menu !== open) return;
    menuUnder = [state.folder ? $("folderView") : $("libraryView"), $("selectHead"), $("selectBar")].filter((n) => !covered(n));
    menuUnder.forEach((n) => cover(n, true));
    const first = $("menuSheet").querySelector("button:not(:disabled)");
    if (first && !$("menuSheet").contains(document.activeElement)) first.focus({ preventScroll: true });
  });
}

function closeMenu() {
  if (!state.menu) return;
  // The file question put away without an answer: nothing is opened.
  if (state.menu.kind === "file" && askingFile && !askingFile.answered) {
    askingFile.answered = true;
    askingFile.done(null);
  }
  if (state.menu.kind === "noteParts" && askingParts && !askingParts.answered) {
    askingParts.answered = true;
    askingParts.done(null);
  }
  state.menu = null;
  const was = menuUnder;
  menuUnder = [];
  const sheet = $("menuSheet"), catcher = $("menuCatch");
  M.dim(catcher, false).then(() => { if (!state.menu) catcher.hidden = true; });
  (wide.matches ? M.popOut(sheet, menuFrom) : M.sink(sheet, sheetDrop(sheet))).then(() => { if (!state.menu) sheet.hidden = true; delete sheet.dataset.drop; });
  afterSettle(() => was.forEach((n) => cover(n, false)));
}

function redrawMenu() {
  if (state.menu) $("menuBody").replaceChildren(MENUS[state.menu.kind].build());
}

// Tags for every picked page: a tag on all of them is on, one on some
// shows how many; a tap puts it on all of them, or takes it off all.
function tagsSheet() {
  const box = el("div", { class: "page-controls" });
  const draw = () => {
    const list = picked(), n = list.length;
    const on = (t) => list.filter((p) => (p.tags || []).some((x) => sameTag(x, t))).length;
    const write = async (change) => {
      list.forEach(change);
      await C.store.writeIndex(state.pages);
      renderLibrary();
      if (state.folder) renderFolder();
      draw();
    };
    const add = (raw) => {
      const t = cleanTag(raw);
      if (!t) return;
      const name = allTags().find((x) => sameTag(x, t)) || t;
      write((p) => { p.tags = withTags(p.tags, [name]); }).then(() => box.querySelector(".tag-input").focus({ preventScroll: true }));
    };
    const input = el("input", { class: "tag-input", type: "text", placeholder: t("New tag"), "aria-label": t("New tag"),
      maxlength: "32", enterkeyhint: "done", autocapitalize: "off" });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(input.value); } });
    const tags = allTags();
    fill(box,
      el("h2", { class: "menu-title" }, t("Tags for {countLine}", { countLine: countLine(n) })),
      tags.length ? el("div", { class: "chips" }, ...tags.map((t) => {
        const k = on(t), all = k === n;
        return el("button", { class: "chip" + (all ? " on" : k ? " some" : ""), type: "button", "aria-pressed": all ? "true" : k ? "mixed" : "false",
          "aria-label": all ? i18n.t("{tag}, on all, remove", { tag: t }) : k ? i18n.t("{tag}, on {k} of {n}, add to all", { tag: t, k, n }) : i18n.t("{tag}, add", { tag: t }),
          onclick: () => (all ? write((p) => { p.tags = (p.tags || []).filter((x) => !sameTag(x, t)); }) : add(t)) },
        t, k && !all ? el("span", { class: "chip-n" }, k + "/" + n) : null);
      })) : null,
      input,
      el("button", { class: "btn-primary menu-done", type: "button", onclick: () => history.back() }, t("Done")));
  };
  draw();
  return box;
}

// Moves every picked page into one folder, keeping their order, or out
// of their folders.
function folderSheet() {
  const list = picked(), n = list.length;
  const move = async (name) => {
    const target = name && cleanName(name) ? folderName(name) : null;
    const now = Date.now();
    [...list].sort((a, b) => (a.folderAt || a.savedAt || 0) - (b.folderAt || b.savedAt || 0)).forEach((p, i) => {
      if (!target) { if (p.folder) p.movedAt = now; keepNumbers([p]); delete p.folder; delete p.folderAt; joinFav(p, null); return; }
      if (p.folder && sameTag(p.folder, target)) return;
      keepNumbers([p]);
      joinFav(p, target);
      p.folder = target;
      p.folderAt = now + i;
      p.movedAt = now;
    });
    await C.store.writeIndex(state.pages);
    await back(andFolder(2));
    renderLibrary();
    if (state.folder) renderFolder();
    toast(target ? t("Moved {countLine} to {target}", { countLine: countLine(n), target: target }) : t("Took {countLine} out of their collections", { countLine: countLine(n) }));
  };
  const input = el("input", { class: "tag-input", type: "text", placeholder: t("New collection"), "aria-label": t("New collection"),
    maxlength: String(NAME_MAX), enterkeyhint: "done", autocapitalize: "sentences" });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && cleanName(input.value)) { e.preventDefault(); move(input.value); } });
  const folders = allFolders();
  return el("div", { class: "page-controls" },
    el("h2", { class: "menu-title" }, t("Move {countLine} to", { countLine: countLine(n) })),
    folders.length ? el("div", { class: "chips" }, ...folders.map((f) => el("button", { class: "chip", type: "button", title: f, onclick: () => move(f) }, el("span", { class: "chip-label", dir: "auto" }, f)))) : null,
    input,
    list.some((p) => p.folder) ? el("div", { class: "group" },
      el("button", { class: "row", type: "button", onclick: () => move(null) }, el("span", { class: "row-label" }, t("Take out of their collections")))) : null);
}

// A long press (or right-click) on a page opens its menu; on a folder it
// starts picking with the folder picked; while picking it picks.
function onLongPress(node) {
  const ids = node.dataset.ids.split(",");
  if (state.select) { tapPages(ids); return; }
  if (node.classList.contains("tile")) { startSelect(ids); return; }
  const p = state.pages.find((x) => x.id === ids[0]);
  if (p) openMenu("page", p);
}

function longPress(root) {
  let timer = null, start = null, fired = false, mouse = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  root.addEventListener("pointerdown", (e) => {
    fired = false;
    mouse = e.pointerType === "mouse";
    const node = e.button === 0 && e.target.closest("[data-ids]");
    if (!node || e.target.closest(".card-retry, .drag-handle, .item-fav")) return;
    start = { x: e.clientX, y: e.clientY };
    cancel();
    timer = setTimeout(() => {
      timer = null;
      fired = true;
      if (navigator.vibrate) navigator.vibrate(10);
      onLongPress(node);
    }, 480);
  });
  root.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel(); });
  for (const t of ["pointerup", "pointercancel", "pointerleave"]) root.addEventListener(t, cancel);
  root.addEventListener("click", (e) => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
  root.addEventListener("contextmenu", (e) => {
    const node = e.target.closest("[data-ids]");
    if (!node) return;
    e.preventDefault();
    cancel();
    if (fired) return;
    // A right-click on a big screen opens a menu where it was clicked.
    if (mouse && wide.matches && !state.select && !node.classList.contains("tile")) { clipMenu(node, e.clientX, e.clientY); return; }
    fired = true;
    onLongPress(node);
  });
}

// The right-click menu (1.5.0): what the clip's sheet does, as a list
// by the pointer, with each one's key.
function clipMenu(node, x, y) {
  closeClipMenu(true);
  const p = state.pages.find((q) => q.id === node.dataset.ids.split(",")[0]);
  if (!p) return;
  const item = (icon, label, onclick, opts = {}) => {
    const b = el("button", { class: "pop-item" + (opts.warn ? " warn" : ""), type: "button", role: "menuitem", tabindex: "-1",
      onclick: () => { closeClipMenu(true); onclick(); } },
      el("span", { class: "pop-icon", "aria-hidden": "true" }), el("span", { class: "pop-label" }, label),
      opts.key ? el("kbd", { class: "pop-key" }, opts.key) : null);
    b.firstChild.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[icon] + "</svg>";
    return b;
  };
  const sep = () => el("div", { class: "pop-sep", role: "separator" });
  const pop = el("div", { class: "pop-menu clip-pop", id: "clipPop", role: "menu", "aria-label": p.title },
    item("open", t("Open"), () => openPage(p.id), { key: "Enter" }),
    p.file ? null : item("original", t("Open the original"), () => C.platform.openOutside(p.url)),
    p.link && !p.remote && !(p.audio && p.audio.from) && C.platform.files.canReveal ? item("folder", t("Show in folder"), () => showFolder(p)) : null,
    sep(),
    item("star", p.fav ? t("Unfavourite") : t("Favourite"), () => setFavourite([p], !p.fav), { key: "F" }),
    item("rename", t("Rename…"), () => openMenu("rename", p), { key: "F2" }),
    item("tag", t("Tags and collection…"), () => openMenu("page", p)),
    item("check", p.finished ? t("Mark as unread") : t("Mark as read"), () => markRead([p], !p.finished)),
    sep(),
    p.file ? null : item("share", t("Share…"), () => shareLink(p)),
    p.link ? null : item("send", t("Export…"), () => openMenu("export", p), { key: "E" }),
    item("select", t("Select"), () => startSelect([p.id]), { key: "X" }),
    sep(),
    item("remove", p.link ? t("Remove from Waypage") : t("Delete"), () => deletePage(p, "keys"), { warn: true, key: "Del" }));
  document.body.append(pop);
  // Clear of the phone's own bars; taller than what's left, it scrolls.
  const safe = safeInsets();
  pop.style.maxHeight = innerHeight - safe.top - safe.bottom - 16 + "px";
  pop.style.overflowY = "auto";
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  pop.style.top = Math.max(safe.top + 8, Math.min(y, innerHeight - safe.bottom - h - 8)) + "px";
  node.classList.add("menu-on");
  clipMenuFor = node;
  // It grows from the point it was asked for: the ⋯ button, or where the
  // card was pressed or right-clicked.
  pop.from = { left: x, top: y, right: x + 1, bottom: y + 1, width: 1, height: 1 };
  M.dropIn(pop, pop.from);
  const items = () => [...pop.querySelectorAll(".pop-item:not(:disabled)")];
  items()[0].focus({ preventScroll: true });
  pop.addEventListener("keydown", (e) => {
    const all = items(), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeClipMenu(); }
    else if (e.key === "Tab") closeClipMenu(true);
  });
  setTimeout(() => {
    addEventListener("pointerdown", outsideClipMenu, true);
    addEventListener("scroll", closeOnScroll, { capture: true, once: true });
  });
}
let clipMenuFor = null;
const closeOnScroll = () => closeClipMenu(true);
function outsideClipMenu(e) {
  const pop = $("clipPop");
  if (pop && !pop.contains(e.target)) closeClipMenu(true);
}
function closeClipMenu(away) {
  const pop = $("clipPop");
  removeEventListener("pointerdown", outsideClipMenu, true);
  removeEventListener("scroll", closeOnScroll, true);
  const node = clipMenuFor;
  clipMenuFor = null;
  if (node) node.classList.remove("menu-on");
  if (!pop) return;
  pop.removeAttribute("id");
  pop.style.pointerEvents = "none";
  M.dropOut(pop, pop.from).then(() => pop.remove());
  if (!away && node) { const b = node.querySelector("button"); if (b) b.focus({ preventScroll: true }); }
}

// ---- Pages leaving the app, and coming back (backup.js) ----

async function shareLink(p) {
  try {
    if (await C.platform.shareLink(p.title, p.url)) return;
    await navigator.clipboard.writeText(p.url);
    toast(t("Link copied"));
  } catch (e) { toast(t("Couldn't share the link. Try again.")); }
}

// ---- Export (0.25.2) ----
// A page as a file of the kind picked, saved where the person picks or
// handed to the share sheet. PDF goes through the print screen, where
// Save as PDF is a printer; page source is the site's page fetched again,
// for working out why a site saves badly.
const EXPORTS = [
  { value: "pdf", label: "PDF", note: t("Opens the print screen, where Save as PDF is a printer.") },
  { value: "html", label: "HTML", note: t("One file with its pictures. Opens in any browser, and back in Waypage."), mime: "text/html" },
  { value: "epub", label: "EPUB", note: t("For an e-reader, Apple Books or Send to Kindle."), mime: "application/epub+zip" },
  { value: "md", label: t("Markdown"), note: t("The text for a notes app. Pictures link to the site."), mime: "text/markdown" },
  { value: "cbz", label: "CBZ", note: t("The pictures in order, for any comic reader."), mime: "application/vnd.comicbook+zip" },
  { value: "source", label: t("Page source"), note: t("The site's own page, fetched again. Send it when a site saves badly."), mime: "text/html" },
];

function focusFirst(box) {
  requestAnimationFrame(() => { const f = box.querySelector("input:checked, button"); if (f) f.focus({ preventScroll: true }); });
}

// `what` is a page, or { pages, title } for a folder.
function exportControls(what, done) {
  const folder = !!what.pages;
  // CBZ only for comics; they remember their own pick, CBZ at first.
  const comic = folder ? what.pages.length > 0 && what.pages.every(C.files.comicExportable) : C.files.comicExportable(what);
  const kinds = EXPORTS.filter((e) => (e.value !== "source" || (!folder && /^https?:/.test(what.url || ""))) && (comic || e.value !== "cbz"));
  const key = EXPORT_KEY + (folder ? ".folder" : "") + (comic ? ".comic" : "");
  const first = comic ? "cbz" : folder ? "epub" : "html";
  let kind = load(key, first);
  if (!kinds.some((e) => e.value === kind)) kind = first;
  const p = what;
  // A collection's chapters open with their clip's header (its name, site
  // and author) unless turned off, for a story whose chapters already
  // start with their own titles.
  let heads = load(EXPORT_HEADS_KEY, true);
  const x = folder ? exportEdits(what) : null;
  const opts = () => (folder ? { heads, ...x.opts() } : { heads: true });
  const save = el("button", { class: "btn-primary export-save", type: "button", onclick: () => exportAs(p, kind, "save", save, opts()) });
  const send = el("button", { class: "btn-quiet export-send", type: "button", onclick: () => exportAs(p, kind, "send", send, opts()) }, t("Send"));
  const headsRow = folder ? switchRow(t("Chapter headers"), t("Each chapter opens with its clip's name"), heads, (on) => { heads = on; store(EXPORT_HEADS_KEY, on); }, { "data-pref": "exportHeads" }) : null;
  const sync = () => {
    save.textContent = kind === "pdf" ? t("Print or save as PDF") : C.platform.native ? t("Save to device") : t("Download");
    send.hidden = kind === "pdf" || !C.platform.native;
    if (headsRow) headsRow.hidden = kind === "cbz";
    if (x) x.kind(kind);
  };
  const group = section("", null, el("div", { class: "group" }, pickRow({ key: "export-kind", label: t("Export as"), options: kinds, get: () => kind,
    set: (v) => { kind = v; store(key, v); sync(); } }), headsRow, ...(x ? x.rangeRows : [])));
  const box = el("div", { class: "export" });
  const top = (title, back) => el("div", { class: "export-top" },
    el("button", { class: "btn-quiet export-back", type: "button", onclick: back }, t("Back")),
    el("p", { class: "menu-title", dir: "auto" }, title));
  const main = [top(folder ? what.title : p.title, done), group, x ? x.mainRows : null, el("div", { class: "export-actions" }, save, send)].filter(Boolean);
  const show = (screen) => {
    if (!screen) { box.replaceChildren(...main); x && x.refresh(); }
    else box.replaceChildren(top(screen.title, () => { show(null); focusFirst(box); }), ...screen.nodes);
  };
  if (x) x.open = (screen) => { show(screen); focusFirst(box); };
  sync();
  show(null);
  return box;
}

// ---- A collection's export edits (2026-11, Daniel's ask) ----
// Changes made only to the exported copy, never the clips: which
// chapters, the book's title and author, paragraphs that repeat in many
// chapters (a site's Next chapter links, a Patreon plea), and find and
// replace with Edit clips' rules. Kept per collection, so the next export
// of a growing story starts from them; the range isn't kept.
const EXPORT_EDITS_KEY = "waypage.exportEdits";
const EXPORT_LEAVES = "p, li, h1, h2, h3, h4, h5, h6, figcaption, blockquote, pre, td, th, dt, dd, caption, summary";
const EXPORT_OURS = ".co-head, .co-licence, .co-next, .co-credit";
const lineText = (n) => n.textContent.replace(/\s+/g, " ").trim();
// The paragraphs that are no more than text: none inside another one.
const exportLines = (doc) => [...doc.body.querySelectorAll(EXPORT_LEAVES)].filter((n) => !n.closest(EXPORT_OURS) && !n.querySelector(EXPORT_LEAVES) && !n.querySelector("img"));
function exportPattern(find) {
  if (!find) return null;
  // A * at the end runs to the end of the paragraph.
  const src = find.split("*").map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")).join("[\\s\\S]*?").replace(/\[\\s\\S\]\*\?$/, "[\\s\\S]*");
  try { return new RegExp(src, "gi"); } catch (e) { return null; }
}

function exportEdits(what) {
  const pages = what.pages;
  const all = load(EXPORT_EDITS_KEY, {}) || {};
  const kept = all[what.title] || {};
  const ed = { title: kept.title || "", author: kept.author || "", lines: Array.isArray(kept.lines) ? kept.lines.filter((l) => typeof l === "string") : [],
    rules: Array.isArray(kept.rules) ? kept.rules.filter((r) => r && typeof r.find === "string").map((r) => ({ find: r.find, put: String(r.put || "") })) : [] };
  const keep = () => {
    const now = load(EXPORT_EDITS_KEY, {}) || {};
    const rules = ed.rules.filter((r) => r.find);
    if (ed.title || ed.author || ed.lines.length || rules.length) now[what.title] = { title: ed.title, author: ed.author, lines: ed.lines, rules };
    else delete now[what.title];
    store(EXPORT_EDITS_KEY, now);
  };
  let from = 0, to = pages.length - 1, kind = "", found = null, looking = null;
  const api = { open: () => {} };

  const names = pages.map((q, i) => ({ value: String(i), label: (i + 1) + ". " + q.title }));
  const rangeRows = pages.length > 1 ? [
    pickRow({ key: "export-from", label: t("First chapter"), options: names, get: () => String(from), set: (v) => { from = +v; if (to < from) { to = from; toRow.set(String(to)); } } }),
  ] : [];
  const toRow = pages.length > 1 ? pickRow({ key: "export-to", label: t("Last chapter"), options: names, get: () => String(to), set: (v) => { to = +v; if (from > to) { from = to; rangeRows[0].set(String(from)); } } }) : null;
  if (toRow) rangeRows.push(toRow);

  const detailsNote = el("span", { class: "choice-note", dir: "auto" });
  const cleanNote = el("span", { class: "choice-note" });
  const nav = (label, note, onclick) => el("button", { class: "row nav-row", type: "button", onclick },
    el("span", { class: "choice-text" }, el("span", { class: "choice-label" }, label), note),
    el("span", { class: "row-chev", "aria-hidden": "true" }, "›"));
  const cleanRow = nav(t("Clean up the text"), cleanNote, () => api.open(cleanScreen()));
  const mainRows = section(t("Only in this export"), null, el("div", { class: "group" },
    nav(t("Book details"), detailsNote, () => api.open(detailsScreen())), cleanRow),
    el("p", { class: "footnote" }, t("Your clips stay as they are.")));
  const author0 = () => pages[0] ? pages[0].byline || pages[0].site || "" : "";
  const rules = () => ed.rules.filter((r) => exportPattern(r.find));
  api.refresh = () => {
    detailsNote.textContent = [ed.title || what.title, ed.author || author0()].filter(Boolean).join(" · ");
    const n = ed.lines.length, r = rules().length;
    cleanNote.textContent = !n && !r ? t("Nothing changed") : [n ? tn(n, "1 repeated line left out", "{n} repeated lines left out") : "", r ? tn(r, "1 find and replace", "{n} finds and replaces") : ""].filter(Boolean).join(", ");
  };
  api.kind = (k) => { kind = k; cleanRow.hidden = k === "cbz"; };

  // What exportAs needs: the chapters picked and a fix for each copy.
  api.opts = () => {
    const out = { from, to, title: ed.title.trim(), author: ed.author.trim() || author0() };
    if (kind === "cbz") return out;
    const gone = new Set(ed.lines);
    const res = rules().map((r) => ({ re: exportPattern(r.find), put: r.put }));
    if (gone.size || res.length) out.fix = (doc) => {
      if (gone.size) for (const n of exportLines(doc)) if (gone.has(lineText(n))) n.remove();
      for (const r of res) C.save.replaceText(doc.body, r.re, () => r.put);
    };
    return out;
  };

  function field(label, value, placeholder, set) {
    const id = "exp" + Math.random().toString(36).slice(2, 8);
    return el("div", { class: "rc-row stack" },
      el("label", { class: "rc-label", for: id }, label),
      el("input", { class: "feed-input", id, type: "text", autocomplete: "off", spellcheck: "false", dir: "auto", value, placeholder, oninput: (e) => { set(e.target.value); keep(); } }));
  }
  function detailsScreen() {
    return { title: t("Book details"), nodes: [
      section("", null, el("div", { class: "group" }, el("div", { class: "rc-list" },
        field(t("Title"), ed.title, what.title, (v) => { ed.title = v; }),
        field(t("Author"), ed.author, author0() || t("Nobody named"), (v) => { ed.author = v; }))),
      el("p", { class: "footnote" }, t("Empty takes what's shown in grey. The cover is the collection's own: pick one in the collection's Edit."))),
    ] };
  }

  // Paragraphs found word for word in at least a fifth of the chapters
  // (and in two or more), most common first.
  async function look(redraw) {
    if (found || looking) return looking;
    looking = (async () => {
      const seen = new Map();
      for (const [i, q] of pages.entries()) {
        const html = await C.store.readPage(q.id).catch(() => null);
        if (html) {
          const doc = new DOMParser().parseFromString(html, "text/html");
          for (const t of new Set(exportLines(doc).map(lineText))) if (t && t.length <= 300) seen.set(t, (seen.get(t) || 0) + 1);
        }
        if (i % 10 === 9) { redraw(t("Looking… {done} of {total}", { done: i + 1, total: pages.length })); await new Promise((go) => setTimeout(go, 0)); }
      }
      const least = Math.max(2, Math.ceil(pages.length / 5));
      found = [...seen].filter(([, n]) => n >= least).sort((a, b) => b[1] - a[1]).slice(0, 12);
      for (const l of ed.lines) if (!found.some(([t]) => t === l)) found.push([l, seen.get(l) || 0]);
      looking = null;
      redraw();
    })();
    return looking;
  }

  function cleanScreen() {
    const lines = el("div", { class: "group export-lines" });
    const drawLines = (busy) => {
      if (!found) { lines.replaceChildren(el("div", { class: "row" }, el("span", { class: "choice-note", role: "status" }, busy || t("Looking…")))); return; }
      if (!found.length) { lines.replaceChildren(el("div", { class: "row" }, el("span", { class: "choice-note" }, pages.length < 2 ? t("There's only one chapter.") : t("No paragraph repeats in many chapters.")))); return; }
      lines.replaceChildren(...found.map(([line, n]) => switchRow("“" + (line.length > 90 ? line.slice(0, 88) + "…" : line) + "”", n ? t("In {n} of {n2} chapters", { n: n, n2: pages.length }) : t("Not in these chapters now"), ed.lines.includes(line),
        (on) => { ed.lines = ed.lines.filter((l) => l !== line); if (on) ed.lines.push(line); keep(); }, { "aria-label": t("Leave out {slice}", { slice: line.slice(0, 60) }) })));
    };
    drawLines();
    look(drawLines);
    if (!ed.rules.length) ed.rules.push({ find: "", put: "" });
    const list = el("div", {});
    const drawRules = () => list.replaceChildren(...ed.rules.map((r, i) => el("div", { class: "group" }, el("div", { class: "rc-list" },
      field(t("Find"), r.find, t("Words, or A/N: *"), (v) => { r.find = v; }),
      field(t("Replace with"), r.put, t("Nothing: it's removed"), (v) => { r.put = v; }),
      ed.rules.length > 1 ? el("button", { class: "btn-quiet export-rule-del", type: "button", onclick: () => { ed.rules.splice(i, 1); keep(); drawRules(); } }, t("Remove")) : null))));
    drawRules();
    return { title: t("Clean up the text"), nodes: [
      section(t("Lines in many chapters"), null, lines, el("p", { class: "footnote" }, t("Turn one on to leave it out of every chapter."))),
      section(t("Find and replace"), null, list,
        el("div", { class: "group" }, el("button", { class: "row", type: "button", onclick: () => { ed.rules.push({ find: "", put: "" }); drawRules(); const f = list.querySelectorAll("input"); f[f.length - 2].focus(); } }, el("span", { class: "row-label accent" }, t("Add another")))),
        el("p", { class: "footnote" }, t("* stands for any words in the same paragraph: A/N: * removes an author's note that starts with A/N:. Kept for the next export of this collection."))),
    ] };
  }
  return Object.assign(api, { rangeRows, mainRows });
}

async function exportAs(p, kind, how, btn, opts = { heads: true }) {
  if (p.pages && (opts.from != null || opts.title)) p = { pages: p.pages.slice(opts.from || 0, opts.to == null ? undefined : opts.to + 1), title: opts.title || p.title };
  const pages = p.pages || null;
  if (kind === "pdf") { await (pages ? printPages(pages, p.title, btn, opts) : printPage(p, btn)); return; }
  if (kind === "source" && !navigator.onLine) { toast(t("You're offline. Try again when you're back online.")); return; }
  const mime = EXPORTS.find((e) => e.value === kind).mime;
  const book = kind === "epub";
  const busy = exportBusy(btn, book ? t("Making the book…") : kind === "cbz" ? t("Making the comic…") : kind === "source" ? t("Getting the page…") : t("Making the file…"), book);
  try {
    let name, text = null, uri = null, blob = null;
    if (kind === "cbz") ({ name, uri = null, blob = null } = await C.files.exportComic(pages || [p], pages ? p.title : undefined, busy.count));
    else if (kind === "epub") ({ name, uri = null, blob = null } = await C.epub.exportBook(pages || [p], pages ? p.title : undefined, pages ? await coverBytes(pages) : null, busy.count, opts));
    else if (kind === "md") ({ name, text } = await (pages ? C.backup.exportMarkdownAll(pages, p.title, busy.count, opts) : C.backup.exportMarkdown(p)));
    else if (kind === "html") ({ name, html: text } = await (pages ? C.backup.exportPages(pages, p.title, busy.count, opts) : C.backup.exportPage(p)));
    else ({ name, html: text } = await C.save.pageSource(p.url));
    if (!uri && text != null) uri = await C.platform.writeCache(name, text);
    busy.made();
    if (!uri) C.platform.download(name, blob || new Blob([text], { type: mime }));
    else if (how === "save") {
      const saved = await C.platform.saveFile(uri, name, mime);
      if (saved === null) await C.platform.shareFile(uri, name);
      else if (saved) toast(t("Saved {name}", { name: name }));
    } else await C.platform.shareFile(uri, name);
  } catch (e) {
    const told = e instanceof C.save.SaveError || e instanceof C.files.FileError;
    if (!told) console.error(e);
    toast(told ? e.message : t("Couldn't make the file. Try again."));
  }
  busy.end();
}

// While an export is made: the pressed button turns a spinner and says
// what it's on, with a bar along its foot that sweeps until it can count
// the chapters, then fills. The other controls wait; Back doesn't.
function exportBusy(btn, first, book) {
  const box = btn.closest(".export");
  const held = box ? [...box.querySelectorAll("button, input")].filter((b) => b !== btn && !b.disabled && !b.classList.contains("export-back")) : [];
  const face = [...btn.childNodes];
  const label = el("span", { class: "export-label", "aria-live": "polite" }, first);
  const fill = el("span", { class: "progress-fill" });
  const bar = el("span", { class: "progress busy export-bar", "aria-hidden": "true" }, fill);
  held.forEach((b) => { b.disabled = true; });
  btn.disabled = true;
  btn.classList.add("busy");
  btn.replaceChildren(el("span", { class: "spinner", "aria-hidden": "true" }), label, bar);
  const show = (share, text) => {
    bar.classList.remove("busy");
    fill.style.transform = "scaleX(" + share + ")";
    if (text && label.textContent !== text) label.textContent = text;
  };
  return {
    // Chapters take most of a book's time; packing it takes the rest.
    count(done, total, packing) {
      if (packing) show(0.8 + 0.2 * done / total, t("Packing the book…"));
      else if (total > 1) show((book ? 0.8 : 1) * done / total, (book ? t("Chapter {done} of {total}", { done: Math.min(done + 1, total), total }) : t("Adding {done} of {total}", { done: Math.min(done + 1, total), total })));
    },
    made() { btn.classList.remove("busy"); btn.replaceChildren(...face); },
    end() {
      if (btn.classList.contains("busy")) this.made();
      btn.disabled = false;
      held.forEach((b) => { b.disabled = false; });
    },
  };
}

// The page file with a plain print style, on the phone's print screen;
// it runs no scripts and loads nothing, its pictures are inside it.
const printPage = (p, btn) => printFile(() => C.backup.exportPage(p), btn);
const printPages = (pages, title, btn, opts) => printFile((count) => C.backup.exportPages(pages, title, count, opts), btn);
async function printFile(make, btn) {
  const busy = exportBusy(btn, t("Getting it ready…"));
  try {
    const { name, html } = await make(busy.count);
    busy.made();
    const head = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
      "<style>" + C.epub.STYLE + "</style>";
    await C.platform.printHtml(name.replace(/\.html$/, ""), html.replace(/<head>/i, "<head>" + head));
  } catch (e) {
    console.error(e);
    toast(t("Couldn't open printing. Try again."));
  }
  busy.end();
}

// Back up the library (1.47.0): Pause and Stop while it runs, like
// Google Drive's. In a browser `gate` holds it between clips; the app's
// native packing listens to holdPack and stopPack instead.
let backupRun = null;
async function backUp() {
  if (backupRun) return;
  if (!state.pages.length && !feeds.length) { toast(t("There's nothing to back up yet.")); return; }
  if (driveRun) { toast(t("Wait for the Google Drive backup to finish.")); return; }
  const r = backupRun = { text: t("Getting ready…"), paused: false, stopped: false, wake: null };
  backupPaint(true);
  const gate = async () => {
    while (r.paused && !r.stopped) await new Promise((go) => { r.wake = go; });
    return !r.stopped;
  };
  try {
    const out = await C.backup.exportLibrary(state.pages, (done, total) => { r.text = t("{done} of {total}", { done, total }); backupPaint(); }, feeds, gate);
    backupRun = null;
    backupPaint(true);
    if (out.uri) await C.platform.shareFile(out.uri, out.name);
    else C.platform.download(out.name, out.blob);
  } catch (e) {
    if (e && e.code === "cancelled") toast(t("Backup stopped."));
    else { console.error(e); toast(t("Couldn't write the backup. Free some space and try again.")); }
  }
  backupRun = null;
  backupPaint(true);
}
function backupPause(on) {
  const r = backupRun;
  if (!r || r.stopped) return;
  r.paused = on;
  C.backup.holdPack(on);
  if (!on && r.wake) { r.wake(); r.wake = null; }
  backupPaint(true);
}
function backupStop() {
  const r = backupRun;
  if (!r) return;
  r.stopped = true;
  C.backup.stopPack();
  if (r.wake) { r.wake(); r.wake = null; }
  backupPaint(true);
}
// Progress changes only the line; Pause, Stop and the end redraw the row.
function backupPaint(whole) {
  const row = $("backupRow");
  if (!row) return;
  if (whole) { row.replaceWith(backupRow()); return; }
  const line = $("backupStatus");
  if (line && backupRun) line.textContent = backupLine();
}
const backupLine = () => { const r = backupRun; return r.stopped ? t("Stopping…") : r.paused ? t("Paused") + " · " + r.text : r.text; };
function backupRow() {
  const r = backupRun;
  if (!r) return el("button", { class: "row", id: "backupRow", type: "button", onclick: backUp },
    el("span", { class: "row-label accent" }, t("Back up the library")));
  return el("div", { class: "row", id: "backupRow" },
    el("span", { class: "choice-text" },
      el("span", { class: "choice-label" }, t("Backing up")),
      el("span", { class: "choice-note", id: "backupStatus", "aria-live": "polite" }, backupLine())),
    el("span", { class: "backup-actions" },
      el("button", { class: "btn-small", type: "button", ...(r.stopped ? { disabled: "" } : {}), onclick: () => backupPause(!r.paused) }, r.paused ? t("Resume") : t("Pause")),
      el("button", { class: "btn-quiet danger", type: "button", ...(r.stopped ? { disabled: "" } : {}), onclick: backupStop }, t("Stop"))));
}

// Every highlight as one Markdown file (1.14.0), clip by clip, the clip
// highlighted last first, as the Highlights place's Copy all writes them.
// The feeds you follow as OPML (1.32.0), for another RSS reader.
async function saveOpml(btn) {
  if (!feeds.length) return;
  const name = "Waypage feeds " + new Date().toISOString().slice(0, 10) + ".opml";
  // Not the newsletter addresses (1.43.0): their links are their keys.
  const text = C.imports.writeOpml(siteFeeds());
  btn.disabled = true;
  try {
    const uri = await C.platform.writeCache(name, text);
    if (!uri) C.platform.download(name, new Blob([text], { type: "text/x-opml" }));
    else {
      const saved = await C.platform.saveFile(uri, name, "text/x-opml");
      if (saved === null) await C.platform.shareFile(uri, name);
      else if (saved) toast(t("Saved {name}", { name: name }));
    }
  } catch (e) {
    console.error(e);
    toast(t("Couldn't make the file. Try again."));
  }
  btn.disabled = false;
}

async function saveHighlights(btn) {
  const clips = state.pages.filter((p) => (p.marks || []).length || hasDrawnMarks(p))
    .map((p) => ({ p, last: Math.max(p.inkAt || 0, ...(p.marks || []).map((m) => m.at || 0)) })).sort((a, b) => b.last - a.last);
  if (!clips.length) { toast(t("No highlights yet.")); return; }
  const name = "Waypage " + t("highlights") + " " + new Date().toISOString().slice(0, 10) + ".md";
  const text = clips.map((c) => C.backup.marksMarkdown(c.p)).join("\n");
  btn.disabled = true;
  try {
    const uri = await C.platform.writeCache(name, text);
    if (!uri) C.platform.download(name, new Blob([text], { type: "text/markdown" }));
    else {
      const saved = await C.platform.saveFile(uri, name, "text/markdown");
      if (saved === null) await C.platform.shareFile(uri, name);
      else if (saved) toast(t("Saved {name}", { name: name }));
    }
  } catch (e) {
    console.error(e);
    toast(t("Couldn't make the file. Try again."));
  }
  btn.disabled = false;
}

// A backup (a zip) or one page's file, picked from the phone.
// A file opened from Settings, the save screen, a drop or another app
// (0.31.0): a backup is restored, a clip sent as a file comes back, and
// a book, a note, a page or a comic becomes a clip of its own. `open`
// opens it once it's in.
const FILE_ACCEPT = ".m4b,.m4a,.mp3,.aa,.aax,.aaxc,.m4p,.aac,.ogg,.opus,.flac,.wav,audio/*,.epub,.mobi,.azw,.azw3,.prc,.fb2,.md,.markdown,.txt,.html,.htm,.eml,.cbz,.zim,.pdf,.pptx,.csv,.json,.zip,.opml,.xml,application/epub+zip,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/markdown,text/plain,text/html,message/rfc822,text/csv,application/json,application/zip,application/x-zim";
// The system's picker where there is one (it also grants a lasting
// permission, for a clip that reads from the file); the browser's own
// otherwise.
async function pickFile(first) {
  if (C.platform.files.canLink) {
    let got = null;
    try { got = await C.platform.files.pick(); } catch (e) { got = null; }
    if (!got) return;
    if (first) await first();
    let file;
    try { file = await C.platform.files.blob(got.ref, got.size); } catch (e) {
      toast(t("Couldn't read that file. Try opening it again."));
      return;
    }
    await openFile(file, null, true, got.ref);
    return;
  }
  const f = (await browserPick({ accept: FILE_ACCEPT }))[0];
  if (!f) return;
  if (first) await first();
  await openFile(f, null, true);
}
// The browser's own picker: the files picked, none when it's closed.
// Kept in the page while it's up, so it isn't collected.
function browserPick(attrs) {
  document.querySelectorAll(".file-pick").forEach((n) => n.remove());
  const input = el("input", { type: "file", ...attrs, class: "file-pick visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  document.body.append(input);
  return new Promise((done) => {
    const end = () => { const got = [...(input.files || [])]; input.remove(); done(got); };
    input.addEventListener("change", end);
    input.addEventListener("cancel", end);
    input.click();
  });
}

// ---- Adding from inside a collection (2026-11) ----
// The collection's Add offers what the library's does: a file, a
// folder, an audiobook folder. Whatever that brings in joins it. A
// series made of an audiobook folder goes in whole when this is a
// collection; collections hold no collections, so anything else filed
// on its way in comes here instead.
async function addInto(name, adding) {
  const start = Date.now(), had = new Set(state.pages.map((p) => p.id));
  await adding();
  const at = (p) => p.folderAt || p.savedAt || 0;
  const fresh = state.pages.filter((p) => !had.has(p.id) && (p.savedAt || 0) >= start && (p.file || p.audio || !p.url))
    .sort((a, b) => at(a) - at(b));
  if (!fresh.length) return;
  const home = folderName(name), series = isSeriesFolder(home), now = Date.now();
  const hosts = new Set();
  fresh.forEach((p, i) => {
    if (p.folder && sameTag(p.folder, home)) return;
    if (!series && p.folder && isSeriesFolder(p.folder) && folderPages(p.folder).every((q) => fresh.includes(q))) { hosts.add(p.folder); return; }
    p.folder = home;
    p.folderAt = now + i;
    joinFav(p, home);
  });
  for (const f of hosts) markSeries(f, true, home);
  await C.store.writeIndex(state.pages);
  renderLibrary();
  if (state.folder) renderFolder();
  if (fresh.length === 1) toast(t("Added “{title}” to {folder}", { title: fresh[0].title, folder: home }));
}

// ---- Add a folder (2026-11) ----
// Every book, note and comic in a picked folder and its folders, each a
// clip of its own in a collection named after its folder. Sound files
// are left to Add an audiobook folder. In the app each is read from
// where it is, like a watched folder's. A browser has no lasting folder
// permission, so it copies the files.
const canAddFolder = () => C.platform.files.canPickFolder || "webkitdirectory" in HTMLInputElement.prototype;
async function addFolder() {
  if (!C.platform.files.canPickFolder) { await addFolderInBrowser(); return; }
  let got = null;
  try { got = await C.platform.files.pickFolder(); } catch (e) { got = null; }
  if (!got) return;
  const scan = await C.platform.files.scan(got.ref);
  const name = scan.name || got.name;
  const books = (scan.files || []).filter((f) => WATCH_EXTS.test(f.name));
  if (!scan.ok || !books.length) {
    toast(!scan.ok ? t("Couldn't read {name}.", { name: name }) : (scan.files || []).some((f) => C.listen.isAudioName(f.name))
      ? t("There are only sound files in {name}. Add it with Add an audiobook folder.", { name: name }) : t("There's nothing in {name} that Waypage opens.", { name: name }));
    C.platform.files.release(got.ref);
    return;
  }
  const added = await addFolderFiles(name, books.map((f) => ({ ...f, read: () => C.platform.files.blob(f.ref, f.size) })));
  if (!added) C.platform.files.release(got.ref);
}
async function addFolderInBrowser() {
  const picked = await browserPick({ multiple: "", webkitdirectory: "" });
  if (!picked.length) return;
  // "Books/Sci-fi/dune.epub": the folder picked, then the path in it.
  const root = (picked[0].webkitRelativePath || "").split("/")[0] || t("Folder");
  const books = picked.filter((f) => WATCH_EXTS.test(f.name));
  if (!books.length) { toast(t("There's nothing in {root} that Waypage opens.", { root: root })); return; }
  await addFolderFiles(root, books.map((f) => ({ name: f.name, size: f.size, ref: null,
    path: (f.webkitRelativePath || f.name).split("/").slice(1).join("/") || f.name, read: async () => f })));
}
// One card in the library and Downloads, with Pause and Stop, as a
// watched folder's. Resolves to how many were added.
async function addFolderFiles(name, list) {
  const known = new Set(state.pages.filter((p) => p.link).map((p) => p.link));
  const fresh = list.filter((f) => !f.ref || !known.has(f.ref))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" }));
  if (!fresh.length) { toast(t("Everything in {name} is already in your library.", { name: name })); return 0; }
  const run = Object.assign(startRun(null, t("Adding a folder"), fresh.length), { label: name, files: true });
  runChanged();
  let added = 0, had = 0;
  const failed = [];
  for (const f of fresh) {
    if (!(await gate(run))) break;
    Object.assign(run, { now: t("Opening {name}", { name: f.name }), part: null });
    updateRunCard(run);
    try {
      const file = await f.read();
      const kind = await C.files.kindOf(file);
      if (!C.files.KINDS[kind]) { run.total--; continue; }
      const link = f.ref || null;
      const meta = await C.files.bring(file, kind, { link, has: (n, size) => hasFile(n, size, link), onProgress: fileProgress(run, f.name) });
      if (meta.already) { run.total--; had++; continue; }
      if (link) meta.file.path = f.path.slice(0, 500);
      const dir = f.path.split("/").slice(-2, -1)[0] || name;
      meta.folder = folderName(dir);
      meta.folderAt = Date.now();
      fileSeries(meta);
      outsideKnown(meta);
      state.pages.unshift(meta);
      await C.store.writeIndex(state.pages);
      added++;
      run.saved++;
    } catch (e) {
      if (!(e instanceof C.files.FileError)) console.error(e);
      failed.push(f.name + ": " + (e && e.message ? e.message : t("couldn't read it")));
      run.failed++;
    }
  }
  run.now = null; run.part = null;
  endRun(run);
  if (added) { await loadThumbs(); C.store.keepStored(); }
  renderLibrary();
  updateWidgets();
  if (state.folder) renderFolder();
  if (state.section) renderSection();
  const files = (n) => tn(n, "1 file", "{n} files");
  toast(failed.length ? t("Added {files} from {name}. Couldn't read {files2}: {x}", { files: files(added), name: name, files2: files(failed.length), x: failed[0] })
    : added ? (had ? t("Added {files} from {name}. {had}", { files: files(added), name, had: tn(had, "1 file was already here.", "{n} files were already here.") }) : t("Added {files} from {name}", { files: files(added), name }))
    : t("Everything in {name} is already in your library.", { name: name }));
  return added;
}

// ---- Import (1.9.0) ----
// Pocket's, Instapaper's or Omnivore's export (src/imports.js), saved as
// one run like a list of links: their tags kept, the ones read there
// marked read here, oldest first so the newest ends up on top. Links
// already saved only get the tags.
let importing = null;
function importSheet() {
  const x = importing;
  if (!x) return el("div");
  const fresh = x.items.filter((it) => !savedAs(it.url));
  const unread = fresh.filter((it) => !it.read);
  let which = unread.length ? "unread" : "all";
  const n = () => (which === "unread" ? unread : fresh).length;
  const go = el("button", { class: "btn-primary import-go", type: "button" });
  const note = el("p", { class: "footnote" });
  const paint = () => {
    go.textContent = n() ? t("Save {countLine}", { countLine: countLine(n()) }) : t("Nothing new to save");
    go.disabled = !n();
    note.textContent = n() ? t("They save one after another, in Downloads, about {x} min{x2}. Their tags come along{x3}.", { x: Math.max(1, Math.round(n() * 3 / 60)), x2: n() > 40 ? t("; Waypage needs to stay open") : "", x3: which === "all" && fresh.length > unread.length ? t(", and the ones you read there are marked read") : "" }) : t("Everything in it is already in your library.");
  };
  go.addEventListener("click", () => {
    const list = which === "unread" ? unread : fresh;
    const by = new Map(list.map((it) => [it.url, it]));
    importing = null;
    back().then(() => saveAll(list.map((it) => it.url), null, (u) => ({ tags: (by.get(u) || {}).tags || [], finished: !!(by.get(u) || {}).read }), undefined, true));
  });
  paint();
  const from = x.source === "a list" ? t("a list of links") : x.source === "bookmarks" ? t("your bookmarks") : x.source;
  return el("div", { class: "page-controls import-sheet" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title" }, t("Import from {from}", { from: from })),
      el("p", { class: "meta" }, [tn(x.items.length, "1 link", "{n} links"), x.items.length - fresh.length ? t("{n} already here", { n: x.items.length - fresh.length }) : ""].filter(Boolean).join(" · "))),
    fresh.length > unread.length && unread.length ? seg("import-which", t("Which"), [
      { value: "unread", label: t("To read · {n}", { n: unread.length }) },
      { value: "all", label: t("All · {n}", { n: fresh.length }) },
    ], which, (v) => { which = v; paint(); }) : null,
    note,
    go);
}

// Kindle highlights (2026-11): each book in My Clippings.txt is matched to
// one in the library by title, and its highlights join that book's. The
// Kindle gives only the words, so they're kept with no place (block 0,
// start and end 0); the reader finds them by their words when the book
// opens and keeps where (paintMarks in app-reader.js). One whose words
// run over two paragraphs isn't found, and stays under Highlights.
let kindling = null;
function kindleSheet() {
  const books = kindling;
  if (!books) return el("div");
  const pages = state.pages.filter((p) => !p.note && !isAudiobook(p) && !p.preview);
  const ids = C.imports.kindleMatch(books, pages.map((p) => ({ id: p.id, title: p.title, name: p.file && p.file.name, file: p.file })));
  const found = [], missing = [];
  books.forEach((b, i) => {
    const p = ids[i] && pages.find((x) => x.id === ids[i]);
    if (!p) { missing.push(b); return; }
    const had = new Set((p.marks || []).map((m) => m.text));
    found.push({ b, p, fresh: b.marks.filter((m) => !had.has(m.text.slice(0, 4000))) });
  });
  const n = found.reduce((a, f) => a + f.fresh.length, 0);
  const all = books.reduce((a, b) => a + b.marks.length, 0);
  const hl = (k) => tn(k, "1 highlight", "{n} highlights");
  const go = el("button", { class: "btn-primary import-go", type: "button", ...(n ? {} : { disabled: "" }), onclick: async () => {
    kindling = null;
    const into = found.filter((f) => f.fresh.length);
    for (const { p, fresh } of into) {
      const add = fresh.map((m) => {
        const o = { id: C.save.newId(), block: 0, start: 0, endBlock: 0, end: 0, text: m.text.slice(0, 4000), at: m.at || Date.now() };
        if (m.note) o.note = m.note.slice(0, 4000);
        return o;
      });
      p.marks = [...(p.marks || []), ...add];
    }
    await C.store.writeIndex(state.pages);
    await back();
    renderLibrary();
    updateWidgets();
    toast(t("Added {highlights} to {books}", { highlights: hl(n), books: tn(into.length, "1 book", "{n} books") }));
  } }, n ? t("Add {highlights}", { highlights: hl(n) }) : t("Nothing new to add"));
  const line = (title, note) => el("div", { class: "row" },
    el("span", { class: "choice-text" }, el("span", { class: "choice-label", dir: "auto" }, title), el("span", { class: "choice-note" }, note)));
  const loose = books.reduce((a, b) => a + b.loose, 0);
  return el("div", { class: "page-controls import-sheet" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title" }, t("Highlights from Kindle")),
      el("p", { class: "meta" }, [hl(all), tn(books.length, "1 book", "{n} books")].join(" · "))),
    found.length ? el("div", { class: "group" }, ...found.map((f) => line(f.p.title,
      f.fresh.length ? hl(f.fresh.length) : t("Already here")))) : null,
    missing.length ? el("div", { class: "kindle-missing" },
      el("h2", { class: "overline" }, t("Not in your library")),
      el("p", { class: "footnote" }, t("Add these books to your library as files, then import My Clippings.txt again. Highlights already added aren't added twice.")),
      el("div", { class: "group" }, ...missing.slice(0, 12).map((b) => line(b.title, [b.author, hl(b.marks.length)].filter(Boolean).join(" · "))),
        missing.length > 12 ? line(t("{n} more", { n: missing.length - 12 }), "") : null)) : null,
    n ? el("p", { class: "footnote" }, t("Each is found by its words when you open the book. One that runs over two paragraphs may not be found, and stays under Highlights.")
      + (loose ? " " + tn(loose, "1 note had no highlight to go with and is left out.", "{n} notes had no highlight to go with and are left out.") : "")) : null,
    go);
}

// Keep a copy, or read from the file where it is? Asked for every file
// of your own (0.32.2). `can` is false when the file came without a
// lasting permission (shared from another app that doesn't give one):
// the second way is shown, with what to do instead. Resolves to true to
// link, false to copy, null to stop.
let askingFile = null;
function askKeep(file, kind, can) {
  return new Promise((done) => {
    askingFile = { file, kind, done, can, answered: false };
    openMenu("file");
  });
}
// A PowerPoint deck can't be read as it is, so it's offered as a PDF made
// from it (1.49.0). Resolves to true to convert, null to stop.
function askConvert(file) {
  return new Promise((done) => {
    askingFile = { file, kind: "pptx", done, convert: true, answered: false };
    openMenu("file");
  });
}
function fileSheet() {
  const a = askingFile;
  if (!a) return el("div");
  const answer = (v) => { if (a.answered) return; a.answered = true; a.done(v); back(); };
  const big = formatSize(a.file.size || 0);
  if (a.convert) {
    return el("div", { class: "page-controls" },
      el("div", { class: "menu-head" },
        el("p", { class: "menu-title", dir: "auto" }, a.file.name),
        el("p", { class: "meta" }, ["PowerPoint", big].filter(Boolean).join(" · "))),
      el("div", { class: "group" },
        el("button", { class: "row", type: "button", onclick: () => answer(true) },
          el("span", { class: "choice-text" }, el("span", { class: "choice-label accent" }, t("Convert to PDF")),
            el("span", { class: "choice-note" }, t("Makes a PDF of the slides, which you save where you like, and opens it. The slides are redrawn, so some effects, charts and fonts may look different.")))),
        el("button", { class: "row", type: "button", onclick: () => answer(null) },
          el("span", { class: "choice-text" }, el("span", { class: "choice-label" }, t("Cancel")),
            el("span", { class: "choice-note" }, t("Nothing is opened or saved."))))));
  }
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title", dir: "auto" }, a.file.name),
      el("p", { class: "meta" }, [C.files.KINDS[a.kind], big].filter(Boolean).join(" · "))),
    el("div", { class: "group" },
      el("button", { class: "row", type: "button", onclick: () => answer(false) },
        el("span", { class: "choice-text" }, el("span", { class: "choice-label accent" }, t("Keep a copy")),
          el("span", { class: "choice-note" }, t("A clip like any other: it syncs, and it stays when the file goes. About {big} {ON_HERE}.", { big: big, ON_HERE: ON_HERE })))),
      el("button", { class: "row", type: "button", ...(a.can ? {} : { disabled: "" }), onclick: () => answer(true) },
        el("span", { class: "choice-text" }, el("span", { class: "choice-label" + (a.can ? " accent" : "") }, t("Read from where it is")),
          el("span", { class: "choice-note" }, a.can
            ? t("Lives in Files and costs almost nothing here. It needs the file to stay where it is, and doesn't sync.")
            : t("Waypage wasn't given lasting access to this file. Add it with Add a file to read it from where it is.")))),
      // A PDF can also be made into a note to draw on (2.0.0).
      a.kind === "pdf" ? el("button", { class: "row", type: "button", onclick: () => answer("note") },
        el("span", { class: "choice-text" }, el("span", { class: "choice-label accent" }, t("Make a note")),
          el("span", { class: "choice-note" }, t("A copy of its pages you can draw on, in Notes. The PDF itself isn't changed.")))) : null));
}
// A file dropped on the window, on a computer.
addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
// Chrome and Edge hand over a lasting handle too, so a dropped file can
// be read from where it is; it has to be asked for before the event ends.
addEventListener("drop", async (e) => {
  const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
  if (!files.length) return;
  e.preventDefault();
  const items = [...(e.dataTransfer.items || [])].filter((i) => i.kind === "file");
  const handles = items.length === files.length && items.every((i) => i.getAsFileSystemHandle)
    ? items.map((i) => i.getAsFileSystemHandle().catch(() => null)) : [];
  for (const [i, f] of files.entries()) {
    let got = null;
    if (handles[i]) { try { got = await C.platform.files.adopt(await handles[i]); } catch (err) { got = null; } }
    await openFile(f, null, files.length === 1, got && got.ref);
  }
});
// The same file again is already here, unless it's being brought in the
// other way this time (a copy of one read from where it is, or back).
const hasFile = (name, size, link) => state.pages.some((p) => p.file && p.file.name === name && p.file.size === size && !p.link === !link);
const fileLike = (name, size, link) => state.pages.find((p) => p.file && p.file.name === name && p.file.size === size && !p.link === !link);
const FILE_KINDS_LINE = t("EPUB, PDF, PowerPoint, Markdown, text, HTML, email (.eml) and CBZ comic files, Kiwix packs (.zim), and audiobooks (M4B, MP3)");
async function openFile(file, btn, open, ref, forced) {
  if (!file) return;
  const label = btn ? btn.querySelector(".row-label") : null;
  const say = (t) => { if (label) label.textContent = t; };
  if (btn) btn.disabled = true;
  say(t("Opening…"));
  try {
    // Feeds from another RSS reader, as OPML (1.32.0): followed here.
    const feedList = await C.imports.readOpml(file).catch(() => null);
    if (feedList) {
      if (ref) C.platform.files.release(ref);
      if (btn) { btn.disabled = false; say(t("Restore")); }
      followFeeds(feedList);
      return;
    }
    // A Kindle's My Clippings.txt (2026-11): its highlights, onto books here.
    const clippings = await C.imports.readKindle(file).catch(() => null);
    if (clippings) {
      if (ref) C.platform.files.release(ref);
      if (btn) { btn.disabled = false; say(t("Restore")); }
      kindling = clippings;
      openMenu("kindle");
      return;
    }
    // Another read-later app's export (1.9.0): its links, to save.
    const exported = await C.imports.read(file).catch(() => null);
    if (exported) {
      if (ref) C.platform.files.release(ref);
      if (btn) { btn.disabled = false; say(t("Restore")); }
      importing = exported;
      openMenu("importList");
      return;
    }
    const kind = await C.files.kindOf(file);
    if (kind === "pptx") {
      if (btn) { btn.disabled = false; say(t("Restore or open a file")); }
      await convertDeck(file, ref, open);
      return;
    }
    // An audiobook (2026-11) is played from where it is (app-listen.js).
    if (kind === "audio") {
      if (btn) { btn.disabled = false; say(t("Restore")); }
      await addAudiobook(file, ref);
      return;
    }
    // A zip of sound files is one audiobook (2026-11).
    if (kind === "zip" && await addAudiobookZip(file, ref)) {
      if (btn) { btn.disabled = false; say(t("Restore")); }
      return;
    }
    // Already here from the watched folder (1.1.3), copy or not.
    const inFolder = C.files.KINDS[kind] && state.pages.find((p) => p.watched && p.file && p.file.name === file.name && p.file.size === file.size);
    if (inFolder) {
      if (ref) C.platform.files.release(ref);
      toast(t("Already in your library, from {x}", { x: (watchOf(inFolder) || {}).name || t("your watched folder") }));
      if (open) openPage(inFolder.id);
      if (btn) { btn.disabled = false; say(t("Restore")); }
      return;
    }
    // A Kiwix pack (2026-11) is only ever read from where it is.
    if (kind === "zim" && !forced) {
      if (!ref) { if (btn) { btn.disabled = false; say(t("Restore")); } toast(t("Waypage reads a Kiwix pack from where it is, so it needs lasting access. Add it with Add a file.")); return; }
      forced = { ref };
    }
    let link = null;
    // A PDF made from a deck was saved just now, so it isn't asked about.
    if (forced) link = forced.ref || null;
    else if ((C.files.canLink(kind) && (ref || C.platform.files.canLink)) || kind === "pdf") {
      const asked = await askKeep(file, kind, !!ref);
      if (asked == null) { if (btn) { btn.disabled = false; say(t("Restore")); } return; }
      // A PDF made into a note (2.0.0): the file is read once and let go.
      if (asked === "note") {
        if (ref) C.platform.files.release(ref);
        await noteFromFile(file, open);
        if (btn) { btn.disabled = false; say(t("Restore")); }
        return;
      }
      link = asked ? ref : null;
    }
    if (ref && !link) C.platform.files.release(ref);
    if (kind === "backup") {
      await restoreBackup(file, say);
    } else if (kind === "zip") {
      toast(t("This zip isn't a Waypage backup, an EPUB or a comic, so it can't be opened here."));
    } else if (!kind) {
      toast(t("Waypage opens {FILE_KINDS_LINE}, and its own backups.", { FILE_KINDS_LINE: FILE_KINDS_LINE }));
    } else {
      // A file being read is a card in the library and Downloads (1.1.3).
      const run = kind === "clip" ? null : Object.assign(startRun(null, t("Adding a file"), 1), { label: file.name, files: true, now: t("Opening") });
      if (run) runChanged();
      const shown = run && fileProgress(run, t("Reading"));
      let meta;
      try {
        meta = kind === "clip" ? await C.backup.importPage(await file.text(), (url) => !!savedAs(url))
          : await C.files.bring(file, kind, { has: (name, size) => hasFile(name, size, link), link,
            onProgress: (done, total, what) => {
              shown(done, total, what);
              say(what === "words" ? t("Reading, page {done} of {total}", { done: done, total: total }) : t("Pictures, {done} of {total}", { done: done, total: total }));
            } });
      } finally {
        if (run) { run.now = null; runs.delete(run); runChanged(); }
      }
      if (meta.already) {
        toast(t("Already in your library"));
        const had = open && kind !== "clip" && fileLike(file.name, file.size, link);
        if (had) openPage(had.id);
      } else {
        fileSeries(meta);
        outsideKnown(meta);
        // A Discover book's tags from its site (2026-11).
        if (forced && forced.siteTags) meta.siteTags = forced.siteTags;
        if (forced && forced.tags && forced.tags.length) meta.tags = withTags(meta.tags, forced.tags.map(cleanTag).filter(Boolean));
        state.pages.unshift(meta);
        pairArrived(meta);
        await C.store.writeIndex(state.pages);
        await loadThumbs();
        C.store.keepStored();
        toast(meta.folder ? t("Added “{title}” to {folder}", { title: meta.title, folder: meta.folder }) : t("Added “{title}”", { title: meta.title }));
        if (open) openPage(meta.id);
      }
    }
    renderLibrary();
  } catch (e) {
    const told = e instanceof C.files.FileError || /Waypage|empty|[\u0590-\u05FF]/.test(e.message);
    if (!told) console.error(e);
    toast(told ? e.message : t("Couldn't open that file. Try again."));
  }
  if (btn) btn.disabled = false;
  if (state.settings) renderSettings();
  if (state.section) renderSection();
}

// A deck asked about, turned into a PDF, saved where the person picks and
// opened from there, as a PDF picked from that place would be (1.49.0).
async function convertDeck(file, ref, open) {
  if (!(await askConvert(file))) { if (ref) C.platform.files.release(ref); return; }
  const run = Object.assign(startRun(null, t("Converting a deck"), 1), { label: file.name, files: true, now: t("Converting") });
  runChanged();
  let made, saved;
  try {
    made = await C.pptx.toPdf(file, (done, total) => {
      run.now = t("Slide {done} of {total}", { done: Math.min(done + 1, total), total });
      run.part = total ? done / total : null;
      updateRunCard(run);
    });
    run.now = t("Saving");
    updateRunCard(run);
    saved = await C.platform.saveLinked(made.blob, made.name, "application/pdf", ref);
  } catch (e) {
    const told = e instanceof C.files.FileError;
    if (!told) console.error(e);
    toast(told ? e.message : t("Couldn't turn that into a PDF. Try again."));
    return;
  } finally {
    run.now = null; runs.delete(run); runChanged();
    if (ref) C.platform.files.release(ref);
  }
  if (saved.saved === false) { toast(t("Not converted: the PDF wasn't saved.")); return; }
  // No place to keep it (a browser without the save picker): it downloads,
  // and a copy is what opens.
  if (saved.saved === null) C.platform.download(made.name, made.blob);
  await openFile(new File([made.blob], made.name, { type: "application/pdf" }), null, open, saved.ref, { ref: saved.ref });
  if (made.skipped) toast(made.skipped === 1 ? t("One chart or picture couldn't be drawn.") : t("{skipped} charts or pictures couldn't be drawn.", { skipped: made.skipped }));
}

// A backup merged in: a file opened here, or one from Google Drive.
async function restoreBackup(file, say) {
  const res = await C.backup.restoreLibrary(file, state.pages, sameUrl, (done, total) => say(t("Restoring, {done} of {total}", { done: done, total: total })));
  state.pages = res.pages;
  await C.store.writeIndex(state.pages);
  texts.clear();
  await loadThumbs();
  if (res.added + res.replaced) C.store.keepStored();
  const followed = restoreFeeds(res.feeds);
  // A Links only backup's clips (1.47.0), saved again as sync's are.
  if (res.links.length) saveFromLinks(res.links, t("From the backup"));
  const n = res.added + res.replaced;
  const what = i18n.join([n ? countLine(n) : "", followed ? tn(followed, "1 feed", "{n} feeds") : "",
    res.links.length ? t("{n} to save again from their links", { n: res.links.length }) : ""].filter(Boolean));
  toast((what ? t("Restored {what}", { what }) : t("Nothing new to restore")) + (res.kept ? ". " + tn(res.kept, "1 already here was kept.", "{n} already here were kept.") : "."));
}

// ---- A watched folder (1.1.0) ----
// A folder picked once (say Books) that Waypage looks in each time it
// opens, comes back, or is pulled down: a file it hasn't seen becomes a
// clip reading from where it is, with no question, in a collection named
// after its own folder when it's in one; a clip whose file left the
// folder leaves the library. Clips from it carry `watched` (the folder).
// This device's own, like any clip that reads from a file: never synced.
// In the app on Android, and on iOS since 1.6.0 (a bookmark of the folder).
// Since 1.4.0 any number of folders, a list under WATCHES_KEY; the one
// folder from before moves into it.
const WATCH_KEY = "waypage.watch";
const WATCHES_KEY = "waypage.watches";
const WATCH_EXTS = /\.(epub|mobi|azw3?|prc|fb2|pdf|cbz|md|markdown|txt|html?|xhtml|eml)$/i;
let watching = null;
function watches() {
  let list = load(WATCHES_KEY, null);
  if (!Array.isArray(list)) {
    const w = load(WATCH_KEY, null);
    list = w && w.tree ? [w] : [];
    store(WATCHES_KEY, list);
    localStorage.removeItem(WATCH_KEY);
  }
  return list.filter((w) => w && w.tree);
}
const saveWatch = (w) => store(WATCHES_KEY, watches().map((x) => (x.tree === w.tree ? w : x)));
// Where a file read from outside sits, in the phone's Files app (1.27.2).
async function showFolder(p) {
  const w = watchOf(p);
  const got = await C.platform.files.reveal(p.link, w ? w.tree : null);
  if (!got.opened) toast(got.where ? t("It's in {where}", { where: got.where }) : t("Couldn't open its folder"));
}
const watchOf = (p) => (p && p.watched ? watches().find((w) => w.tree === p.watched) || null : null);
function watchSoon(ms = 1500) {
  if (!C.platform.files.canWatch || !watches().length || watchStopped) return;
  clearTimeout(watchSoon.t);
  watchSoon.t = setTimeout(() => lookInFolder(), ms);
}
// Looks in every watched folder; one toast for all of them when asked to.
async function lookInFolder(said, only) {
  const list = only ? watches().filter((w) => w.tree === only.tree) : watches();
  if (!list.length || !C.platform.files.canWatch) return null;
  if (said !== undefined) watchStopped = false;
  if (watching) return watching;
  watching = (async () => {
    // Every folder is listed at once (1.6.0), so a slow memory card holds
    // up only its own files; what's found is then added one folder at a
    // time, since adding writes the library's index.
    const scans = list.map((w) => C.platform.files.scan(w.tree));
    const got = [];
    for (let i = 0; i < list.length; i++) got.push(await lookInOne(list[i], said, scans[i]));
    const added = got.reduce((n, g) => n + g.added, 0), gone = got.reduce((n, g) => n + g.gone, 0);
    const failed = got.flatMap((g) => g.failed);
    const lost = got.filter((g) => g.lost).map((g) => g.name);
    const names = list.length === 1 ? list[0].name : t("your watched folders");
    // Said each time it looks, since they're tried again each time.
    if (said && lost.length) toast(t("Waypage can't open {join} any more. Pick it again in Settings, Content.", { join: i18n.join(lost, { type: "disjunction" }) }));
    else if (failed.length && said !== false) toast(failed.length === 1 ? failed[0] : t("Couldn't read {n} files from {names}. {x}", { n: failed.length, names: names, x: failed[0] }));
    else if (added && said !== false) toast(tn(added, "Added 1 file from {from}", "Added {n} files from {from}", { from: list.length === 1 ? names : got.filter((g) => g.added).map((g) => g.name).join(", ") }));
    else if (said && !gone) toast(t("Nothing new in {names}.", { names: names }));
    if (added || gone || got.some((g) => g.joined)) { renderLibrary(); updateWidgets(); }
    const held = got.find((g) => g.held);
    if (held && !state.menu) { watchHeld = held.held; openMenu("watchGone"); }
    return { added, gone };
  })();
  try { return await watching; } finally { watching = null; if (watchShown()) renderSection(); }
}
async function lookInOne(w, said, scan) {
  const out = { name: w.name, added: 0, gone: 0, joined: 0, failed: [], lost: false };
  const cloud = inCloud(w);
  {
    const got = await scan;
    // A folder that can't be read (a memory card out, the permission
    // taken back) takes nothing away: its clips wait for it.
    if (!got.ok) {
      w.lost = true; saveWatch(w);
      out.lost = true;
      return out;
    }
    if (w.lost) { delete w.lost; saveWatch(w); }
    // A Drive folder picked before 1.27.1 was named by its id.
    if (got.name && got.name !== w.name) { w.name = out.name = got.name; saveWatch(w); }
    const there = got.files.filter((f) => WATCH_EXTS.test(f.name));
    const refs = new Set(there.map((f) => f.ref));
    // Files removed from Waypage stay out while they're in the folder.
    if (w.skip && w.skip.some((ref) => !refs.has(ref))) { w.skip = w.skip.filter((ref) => refs.has(ref)); saveWatch(w); }
    const gone = state.pages.filter((p) => p.watched === w.tree && !refs.has(srcOf(p)));
    // A sudden big drop (2026-12): a cloud folder can answer offline with
    // part of its list, and with copies kept those would be the only ones.
    // Nothing goes until asked; "Remove them" looks again with `force`.
    const mine = state.pages.filter((p) => p.watched === w.tree).length;
    if (gone.length >= 5 && gone.length * 4 >= mine && !watchForce.delete(w.tree)) {
      out.held = { tree: w.tree, name: w.name, gone: gone.length, there: there.length };
      gone.length = 0;
    }
    if (gone.length) {
      for (const p of gone) { if (p.src) C.platform.dropKept(p.link); await C.store.removePage(p.id); }
      state.pages = state.pages.filter((p) => !gone.includes(p));
      await C.store.writeIndex(state.pages);
      if (state.folder) renderFolder();
    }
    const known = new Set(state.pages.map(srcOf).filter(Boolean));
    // A file already brought in by hand (1.1.3) isn't brought in again:
    // one read from where it is joins the folder, a copy stays a copy.
    let joined = 0;
    for (const f of cloud ? [] : there) {
      if (known.has(f.ref)) continue;
      const had = state.pages.find((p) => p.file && !p.watched && p.file.name === f.name && p.file.size === f.size);
      if (!had) continue;
      known.add(f.ref);
      if (!had.link) continue;
      if (had.link !== f.ref) C.platform.files.release(had.link);
      Object.assign(had, { link: f.ref, watched: w.tree });
      had.file.path = f.path.slice(0, 500);
      joined++;
    }
    // Files here before a collection was picked for the folder follow it
    // (1.28.2), once: one moved by hand since then stays.
    if (w.into && !w.intoAt) { w.intoAt = Date.now(); saveWatch(w); }
    if (w.into) {
      const to = folderName(w.into);
      for (const p of state.pages) {
        if (p.watched !== w.tree || p.folder === to || (p.folderAt || 0) >= w.intoAt) continue;
        delete p.folderNo;
        Object.assign(p, { folder: to, folderAt: w.intoAt });
        joined++;
      }
    }
    if (joined) await C.store.writeIndex(state.pages);
    out.joined = joined;
    const fresh = there.filter((f) => !known.has(f.ref) && !(w.skip || []).includes(f.ref))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" }));
    // A cloud folder's files from before copies were kept get one now.
    const byRef = new Map(there.map((f) => [f.ref, f]));
    const uncopied = cloud ? state.pages.filter((p) => p.watched === w.tree && !p.src && byRef.has(p.link)) : [];
    let added = 0;
    const failed = [];
    // Each file is a step on one card in the library and Downloads,
    // with Pause and Stop, like a run of saves (1.1.3).
    const run = fresh.length + uncopied.length ? Object.assign(startRun(null, t("Watched folder"), fresh.length + uncopied.length), { label: w.name, files: true }) : null;
    if (run) runChanged();
    for (const p of uncopied) {
      if (!(await gate(run))) break;
      const f = byRef.get(p.link);
      Object.assign(run, { now: t("Keeping a copy of {name}", { name: f.name }), part: null });
      updateRunCard(run);
      try {
        const local = await cloudCopy(w, f.path);
        Object.assign(p, { src: p.link, link: local });
        await C.store.writeIndex(state.pages);
        run.saved++;
      } catch (e) {
        failed.push(f.name + ": " + (e && e.message ? e.message : t("couldn't read it")));
        run.failed++;
      }
    }
    for (const f of fresh) {
      if (!(await gate(run))) break;
      Object.assign(run, { now: t("Opening {name}", { name: f.name }), part: null });
      updateRunCard(run);
      let local = null;
      try {
        // A cloud folder's file is copied here first and read from the copy.
        if (cloud) local = await cloudCopy(w, f.path);
        const file = await C.platform.files.blob(local || f.ref, f.size);
        const kind = await C.files.kindOf(file);
        if (!C.files.KINDS[kind]) { if (local) C.platform.dropKept(local); run.total--; continue; }
        const meta = await C.files.bring(file, kind, { link: local || f.ref, has: (name, size) => hasFile(name, size, f.ref), onProgress: fileProgress(run, f.name) });
        if (meta.already) { if (local) C.platform.dropKept(local); run.total--; continue; }
        if (local) meta.src = f.ref;
        meta.watched = w.tree;
        meta.file.path = f.path.slice(0, 500);
        // The collection picked for the folder (1.28.0), else its subfolder's name.
        const dir = w.into || f.path.split("/").slice(-2, -1)[0];
        if (dir) { meta.folder = folderName(dir); meta.folderAt = Date.now(); }
        fileSeries(meta);
        outsideKnown(meta);
        state.pages.unshift(meta);
        await C.store.writeIndex(state.pages);
        added++;
        run.saved++;
      } catch (e) {
        if (local) C.platform.dropKept(local);
        if (!(e instanceof C.files.FileError)) console.error(e);
        failed.push(f.name + ": " + (e && e.message ? e.message : t("couldn't read it")));
        run.failed++;
      }
    }
    if (run) { run.now = null; run.part = null; endRun(run); }
    if (added) { await loadThumbs(); C.store.keepStored(); }
    Object.assign(out, { added, gone: gone.length, failed });
    return out;
  }
}
// "Page 3 of 40" on a file's card as it's read.
const fileProgress = (run, name) => (done, total, what) => {
  run.now = name + " · " + (what === "words" ? t("page {done} of {total}", { done, total }) : t("picture {done} of {total}", { done, total }));
  run.part = total ? done / total : null;
  updateRunCard(run);
};
// Watched folders in Settings, Content (1.4.1; a list since 1.4.0): a row per
// folder with how many files came from it and Stop watching at its end,
// then Look now and Watch a folder.
// Sites signed in to (1.8.0), on this device only: each can be signed
// out of, and another signed in to by its address.
function signedGroup() {
  if (!C.platform.signIn.available) return null;
  const list = C.platform.signIn.sites();
  const rows = list.map((s) => el("div", { class: "row watch-row" },
    el("span", { class: "row-label", dir: "auto" }, s.host),
    el("span", { class: "row-value" }, t("Signed in {whenText}", { whenText: whenText(s.at) })),
    el("button", { class: "row-x", type: "button", "aria-label": t("Sign out of {host}", { host: s.host }), title: t("Sign out"), onclick: async () => {
      if (!confirm(t("Sign out of {host}? Waypage forgets its cookies on {HERE}.", { host: s.host, HERE: HERE }))) return;
      await C.platform.signIn.signOut(s.host);
      toast(t("Signed out of {host}", { host: s.host }));
      renderSection();
    } }, el("span", { class: "visually-hidden" }, t("Sign out")), svgX())));
  const field = el("input", { class: "tag-input sign-in-field", type: "url", placeholder: "nytimes.com", "aria-label": t("Site to sign in to"),
    inputmode: "url", enterkeyhint: "go", autocapitalize: "off", autocomplete: "off", spellcheck: "false", hidden: "" });
  field.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const typed = field.value.trim();
    const url = /^https?:\/\//i.test(typed) ? typed : "https://" + typed;
    if (!C.platform.signIn.host(url) || !C.platform.signIn.host(url).includes(".")) { toast(t("That doesn't look like a site's address.")); return; }
    if (!navigator.onLine) { toast(t("You're offline. Sign in when you're back online.")); return; }
    field.value = "";
    await C.platform.signIn.open(url).catch(() => {});
    renderSection();
  });
  rows.push(el("button", { class: "row", type: "button", onclick: () => { field.hidden = false; field.focus(); } },
    el("span", { class: "row-label accent" }, list.length ? t("Sign in to another site") : t("Sign in to a site"))));
  const sec = section(t("Signed in"), t("Subscribe to a site? Sign in to it here, and Waypage saves its articles as you, whole instead of only their start. Sign-ins stay on {HERE} and don't sync.", { HERE: HERE }),
    el("div", { class: "group" }, ...rows),
    field);
  sec.id = "signedSection";
  return sec;
}

// Library's watched folders, or with `drive` the Google Drive section's
// Folders in Drive (2026-12): the same folders, split by where they are.
function watchGroup(drive) {
  if (!C.platform.files.canWatch) return null;
  const list = watches().filter((w) => !!inDrive(w) === !!drive);
  const count = (w) => state.pages.filter((p) => p.watched === w.tree).length;
  const kept = (w) => state.pages.filter((p) => p.watched === w.tree && p.src).reduce((n, p) => n + ((p.file && p.file.size) || 0), 0);
  const value = (w) => {
    if (w.lost) return t("Can't open it");
    const files = count(w) === 1 ? t("1 file") : t("{w} files", { w: count(w) });
    return !inCloud(w) ? files : inDrive(w) ? files + " · " + formatSize(kept(w)) : t("In the cloud") + " · " + files;
  };
  if (drive && !list.length) return section(t("Folders in Drive"), t("Pick a folder in your Google Drive and Waypage keeps a copy of every book in it on this phone, to read with no connection. A book added in Drive comes in when Waypage looks; one removed there leaves. Removing a book here never touches Drive."),
    el("div", { class: "group" }, el("button", { class: "row", type: "button", onclick: pickWatched }, el("span", { class: "row-label accent" }, t("Add a Drive folder")))));
  const rows = list.map((w) => el("div", { class: "row watch-row" },
    el("span", { class: "row-label" }, inDrive(w) ? svgDrive() : null, w.name),
    el("span", { class: "row-value" }, value(w)),
    el("button", { class: "row-x row-refresh" + (watching ? " looking" : ""), type: "button", ...(watching ? { disabled: "" } : {}), "aria-label": t("Look in {name} now", { name: w.name }), title: t("Look now"), onclick: () => lookInFolder(true, w) },
      el("span", { class: "visually-hidden" }, t("Look now")),
      svgRefresh()),
    el("button", { class: "row-x", type: "button", "aria-label": t("Stop watching {name}", { name: w.name }), title: t("Stop watching"), onclick: () => stopWatching(w) },
      el("span", { class: "visually-hidden" }, t("Stop watching")),
      svgX())));
  // Under each folder, the collection its new files go into (1.28.0).
  // And whether its files go up with Sync files (2026-12, Daniel's ask):
  // on unless turned off, for a folder something else already syncs.
  const syncs = filesOn();
  for (const [i, w] of [...list.entries()].reverse()) rows.splice(i + 1, 0, el("div", { class: "row watch-into" },
    el("span", { class: "row-label" }, t("New files go into")), watchIntoPick(w)),
    ...(syncs ? [switchRow(t("Sync its files"), t("Up to GitHub with Sync files, for your other devices"), !w.noSync, (v) => {
      const now = watches().find((x) => x.tree === w.tree);
      if (!now) return;
      if (v) delete now.noSync; else now.noSync = true;
      saveWatch(now);
      if (v) syncSoon();
    })] : []));
  rows.push(el("button", { class: "row", type: "button", onclick: pickWatched }, el("span", { class: "row-label accent" }, drive ? t("Add a Drive folder") : list.length ? t("Watch another folder") : t("Watch a folder"))));
  const lost = list.filter((w) => w.lost).map((w) => w.name);
  const sec = section(drive ? t("Folders in Drive") : list.length === 1 ? t("Watched folder") : t("Watched folders"),
    drive ? t("Pick a folder in your Google Drive and Waypage keeps a copy of every book in it on this phone, to read with no connection. A book added in Drive comes in when Waypage looks; one removed there leaves. Removing a book here never touches Drive.")
      : t("Pick a folder, like Books, and Waypage adds what's in it each time it opens, or when you tap the arrow. New files go into the collection picked under each folder, or one named after their folder, and a file you delete there leaves Waypage too. A file on the phone is read from where it is; one in a cloud folder, like OneDrive, is copied here to read offline. With Sync files on it also goes up to GitHub, and stays there until you delete it everywhere."),
    el("div", { class: "group" }, ...rows),
    lost.length ? el("p", { class: "footnote warn" }, t("Waypage can't open {join} any more. Pick it again to carry on.", { join: i18n.join(lost, { type: "disjunction" }) })) : null);
  sec.id = drive ? "driveWatchSection" : "watchSection";
  return sec;
}
// Folders not on the phone itself (Drive, OneDrive, Dropbox, Nextcloud):
// their files are copied into Waypage's own storage, under Files/cloud,
// and `src` keeps the file's address in the folder (2026-12, Daniel's
// ask), so they open with no connection and there's one copy here.
const LOCAL_TREES = /^content:\/\/(com\.android\.externalstorage\.documents|com\.android\.providers\.(downloads|media)\.documents)\//;
const inCloud = (w) => !!(w && /^content:\/\/[^/]+\/tree\//.test(w.tree || "") && !LOCAL_TREES.test(w.tree));
const srcOf = (p) => p.src || p.link;
const treeId = (tree) => { let h = 5381; for (const c of tree) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
async function cloudCopy(w, path) {
  const F = C.platform.plugin("Files"), FS = C.platform.plugin("Filesystem");
  const rel = "Files/cloud/" + treeId(w.tree);
  const dir = decodeURIComponent((await FS.getUri({ path: rel, directory: "DATA" })).uri.replace(/^file:\/\//, ""));
  await F.copyFiles({ from: { tree: w.tree }, to: { dir }, paths: [path] });
  return (await FS.getUri({ path: rel + "/" + path, directory: "DATA" })).uri;
}
// A look that would take away a big part of a folder at once asks first.
const watchForce = new Set();
let watchHeld = null;
MENUS.watchGone = { label: t("Watched folder"), build: () => {
  const h = watchHeld || { name: "", gone: 0, there: 0 };
  const go = (yes) => async () => {
    await back();
    if (!yes) return;
    watchForce.add(h.tree);
    lookInFolder(true, { tree: h.tree });
  };
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title" }, tn(h.gone, "1 file is gone from {name}?", "{n} files are gone from {name}?", { name: h.name })),
      el("p", { class: "meta" }, tn(h.there, "{name} listed only 1 file. If you're offline or it's still loading, they may just be missing for now. Waypage hasn't removed anything.", "{name} listed only {n} files. If you're offline or it's still loading, they may just be missing for now. Waypage hasn't removed anything.", { name: h.name }))),
    el("div", { class: "group" },
      menuChoice(t("Keep them"), t("Nothing is removed. Waypage looks again next time."), "accent", go(false)),
      menuChoice(t("Remove them"), t("They leave Waypage, with any copies on this phone."), "warn", go(true))));
} };
const menuChoice = (label, note, cls, onclick) => el("button", { class: "row", type: "button", onclick },
  el("span", { class: "choice-text" }, el("span", { class: "choice-label" + (cls ? " " + cls : "") }, label), el("span", { class: "choice-note" }, note)));
const WATCH_NEW = "\u0000new";
function watchIntoPick(w) {
  const names = allFolders();
  const options = [{ value: "", label: t("Its subfolders") }, ...[...new Set([...(w.into ? [w.into] : []), ...names])].map((f) => ({ value: f, label: f })),
    { value: WATCH_NEW, label: t("New collection…") }];
  // The folder's files already here move too (1.28.1): a picked
  // collection is made by the files in it, so with none moved it didn't
  // show at all.
  const set = async (into) => {
    const now = watches().find((x) => x.tree === w.tree);
    if (!now) return;
    const at = Date.now();
    if (into) { now.into = into; now.intoAt = at; } else { delete now.into; delete now.intoAt; }
    saveWatch(now);
    let moved = 0;
    for (const p of state.pages) {
      if (p.watched !== w.tree) continue;
      const dir = into || ((p.file && p.file.path) || "").split("/").slice(-2, -1)[0];
      const to = dir ? folderName(dir) : null;
      if ((p.folder || null) === to) continue;
      if (to) { joinFav(p, to); Object.assign(p, { folder: to, folderAt: at, movedAt: at }); } else { delete p.folder; delete p.folderAt; p.movedAt = at; joinFav(p, null); }
      moved++;
    }
    if (moved) { await C.store.writeIndex(state.pages); renderLibrary(); updateWidgets(); }
    renderSection();
    const files = tn(moved, "1 file", "{n} files");
    toast(into ? (moved ? t("Moved {files} into {into}. New ones go there too.", { files: files, into: into }) : t("New files from {name} go into {into}", { name: w.name, into: into }))
      : (moved ? t("Moved {files} back into collections named after their folders", { files: files }) : t("New files from {name} go into collections named after their folders", { name: w.name })));
  };
  return dropdown({ label: t("New files from {name} go into", { name: w.name }), cls: "field-pick watch-pick", value: w.into || "", options,
    onpick: (v) => {
      if (v !== WATCH_NEW) { set(v); return; }
      const typed = prompt(t("Name the new collection"));
      if (typed && cleanName(typed)) set(folderName(typed));
      else renderSection();
    } });
}
// A folder picked through the Google Drive app (2026-12, Daniel's ask).
const inDrive = (w) => /^content:\/\/com\.google\.android\.apps\.docs\./.test(w.tree || "");
const svgDrive = () => { const s = el("span", { class: "watch-drive", role: "img", "aria-label": t("In Google Drive"), title: t("In Google Drive") }); s.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 3h7.6l6.2 11-3.8 6.5H5.8L2 14z"></path><path d="M8.2 3l6.3 11H22M2 14h12.5M5.8 20.5 12 9.5"></path></svg>'; return s; };
const svgRefresh = () => { const s = el("span", { class: "row-x-icon", "aria-hidden": "true" }); s.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"></path><path d="M20 4v5h-5"></path></svg>'; return s; };
const svgBin = () => { const s = el("span", { class: "row-x-icon", "aria-hidden": "true" }); s.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS.remove + "</svg>"; return s; };
const svgX = () => { const s = el("span", { class: "row-x-icon", "aria-hidden": "true" }); s.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg>'; return s; };
async function pickWatched() {
  let got = null;
  try { got = await C.platform.files.pickFolder(); } catch (e) { got = null; }
  if (!got) return;
  const list = watches();
  const had = list.find((w) => w.tree === got.ref);
  if (had) {
    if (had.lost) { delete had.lost; saveWatch(had); }
    else toast(t("Already watching {name}.", { name: got.name }));
  } else store(WATCHES_KEY, [...list, { tree: got.ref, name: got.name }]);
  if (watchShown()) renderSection();
  if (inDrive({ tree: got.ref }) && state.section === "library") toast(t("{name} is in Google Drive, so it's under Settings › Google Drive.", { name: got.name }));
  await lookInFolder(true, { tree: got.ref });
}
// A file removed from Waypage that's still in its watched folder isn't
// added back the next time Waypage looks.
function forgetWatched(list) {
  for (const w of watches()) {
    const refs = list.filter((p) => p.watched === w.tree && p.link).map(srcOf);
    if (!refs.length) continue;
    w.skip = [...new Set([...(w.skip || []), ...refs])];
    saveWatch(w);
  }
}
const watchShown = () => state.section === "library" || state.section === "drive";
// A cloud folder's copies are kept or removed, as asked; nothing changes
// in the folder itself.
let watchStopping = null;
async function stopWatching(w, drop) {
  const mine = state.pages.filter((p) => p.watched === w.tree);
  if (drop === undefined && mine.some((p) => p.src)) { watchStopping = w; openMenu("watchStop"); return; }
  if (drop) {
    for (const p of mine) { if (p.src) C.platform.dropKept(p.link); await C.store.removePage(p.id); }
    state.pages = state.pages.filter((p) => !mine.includes(p));
  } else for (const p of mine) { delete p.watched; delete p.src; }
  await C.store.writeIndex(state.pages);
  store(WATCHES_KEY, watches().filter((x) => x.tree !== w.tree));
  if (watchShown()) renderSection();
  if (drop) { renderLibrary(); updateWidgets(); }
  toast(drop ? t("Stopped watching {name}. Its files left Waypage.", { name: w.name }) : t("Stopped watching {name}. Its files stay in your library.", { name: w.name }));
}
MENUS.watchStop = { label: t("Stop watching"), build: () => {
  const w = watchStopping || { name: "", tree: "" };
  const mine = state.pages.filter((p) => p.watched === w.tree);
  const size = mine.reduce((n, p) => n + (p.src && p.file ? p.file.size || 0 : 0), 0);
  const go = (drop) => async () => { await back(); if (drop !== null) stopWatching(w, drop); };
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title" }, t("Stop watching {name}?", { name: w.name })),
      el("p", { class: "meta" }, tn(mine.length, "1 file, {size} on this phone. Nothing changes in the folder itself.", "{n} files, {size} on this phone. Nothing changes in the folder itself.", { size: formatSize(size) }))),
    el("div", { class: "group" },
      menuChoice(t("Keep the files"), t("They stay in your library as files on this phone."), "accent", go(false)),
      menuChoice(t("Remove them"), t("They leave Waypage, with their copies on this phone. They stay in the folder."), "warn", go(true)),
      menuChoice(t("Cancel"), t("Keep watching it."), "", go(null))));
} };

// Storage's Actions (1.47.0, was Backup): backing up, then making room.
function backupGroup(more = []) {
  const input = el("input", { type: "file", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  const open = el("button", { class: "row", type: "button", onclick: () => (C.platform.files.canLink ? pickFile() : input.click()) },
    el("span", { class: "row-label accent" }, t("Restore")));
  input.addEventListener("change", () => { const f = input.files[0]; input.value = ""; openFile(f, open); });
  const sec = section(t("Actions"), t("Back up the library makes one file with every clip, its pictures, tags, collections and where you were, and the feeds and newsletters you follow; files read from outside stay out. {x}Restore brings a backup back, keeping whichever copy of a clip was saved last. Highlights save as one Markdown file with their notes and links. Keep only the text drops the saved pictures of clips you've finished; they show again when you're online. Make pictures smaller rewrites full pictures to a quarter of the size, still sharp on a phone.", { x: C.platform.native ? t("Keep it off the phone. ") : t("Keep it somewhere other than this browser. ") }),
    el("div", { class: "group" },
      backupRow(),
      state.pages.some((p) => (p.marks || []).length) ? el("button", { class: "row", type: "button", onclick: (e) => saveHighlights(e.currentTarget) },
        el("span", { class: "row-label accent" }, t("Save all highlights"))) : null,
      siteFeeds().length ? el("button", { class: "row", type: "button", onclick: (e) => saveOpml(e.currentTarget) },
        el("span", { class: "row-label accent" }, t("Save the feeds you follow (OPML)"))) : null,
      open, ...more, input));
  sec.id = "backupSection";
  return sec;
}
// Import, in Library since 1.47.0 (Saving from 1.12.0, Backup before): the
// same picker. The row sits under Library's Actions with Edit clips.
function importRow() {
  const input = el("input", { type: "file", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  const open = el("button", { class: "row", type: "button", onclick: () => (C.platform.files.canLink ? pickFile() : input.click()) },
        el("span", { class: "choice-text" },
          el("span", { class: "choice-label accent" }, t("Import from another app")),
          el("span", { class: "choice-note" }, t("Pocket, Instapaper, Omnivore, Wallabag, Raindrop, OPML, and Kindle highlights (My Clippings.txt)"))));
  input.addEventListener("change", () => { const f = input.files[0]; input.value = ""; openFile(f, open); });
  return [open, input];
}

// ---- Notes (2.0.0) ----

// Paper as a small picture, for the choice of what a new note is on.
const PAPER_PICS = {
  blank: "",
  lines: [10, 18, 26, 34, 42, 50].map((y) => '<path d="M0 ' + y + 'H40"/>').join(""),
  squares: [8, 16, 24, 32].map((x) => '<path d="M' + x + ' 0V56"/>').join("") + [8, 16, 24, 32, 40, 48].map((y) => '<path d="M0 ' + y + 'H40"/>').join(""),
};
function paperPic(kind) {
  const pic = el("span", { class: "paper-pic", "aria-hidden": "true" });
  pic.innerHTML = '<svg viewBox="0 0 40 56" width="40" height="56" fill="none" stroke="currentColor" stroke-width="0.8">' + PAPER_PICS[kind] + "</svg>";
  return pic;
}
// The choice of paper for a new note: a picture beside each.
function newNoteSheet() {
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" }, el("p", { class: "menu-title" }, t("New note"))),
    el("div", { class: "group" }, ...C.notes.PAPERS.map((kind) =>
      el("button", { class: "row paper-row", type: "button", onclick: () => makeNote(kind) },
        paperPic(kind),
        el("span", { class: "choice-text" }, el("span", { class: "choice-label accent" }, C.notes.LABELS[kind]))))));
}
// Makes the note, puts it first in the library and opens it to write on.
async function makeNote(kind) {
  let meta;
  try { meta = await C.notes.create(kind); } catch (e) { console.error(e); toast(t("Couldn't make the note. Free some space and try again.")); return; }
  // Made inside a collection, it belongs to it; under a tag filter, it has the tag.
  if (state.folder) { meta.folder = folderName(state.folder); meta.folderAt = Date.now(); joinFav(meta, meta.folder); }
  if (state.filter.startsWith("#")) meta.tags = withTags([], [state.filter.slice(1)]);
  state.pages.unshift(meta);
  await C.store.writeIndex(state.pages);
  await back(state.batch ? 2 : 1);
  renderLibrary();
  noteCoversSoon();
  openPage(meta.id);
}

// A PDF picked to open can be made into a note straight away: a copy of its
// pages, the file itself let go. `open` says to show it once it's made.
async function noteFromFile(file, open) {
  toast(t("Making the note…"));
  let meta;
  try {
    const title = file.name.replace(/\.pdf$/i, "");
    const part = await pdfPart({ title }, file);
    if (!part) return;
    meta = await C.notes.fromPdf({ title: part.name || title }, file, part.range);
  } catch (e) {
    console.error(e);
    toast(e instanceof C.files.FileError ? e.message : t("Couldn't make the note. Try again."));
    return;
  }
  state.pages.unshift(meta);
  await C.store.writeIndex(state.pages);
  renderLibrary();
  noteCoversSoon();
  if (open) openPage(meta.id);
}
// A note made from any file (2026-11): a PDF's own pages, a comic's
// pictures one to a page, anything else set as pages. It is a copy to
// write on: the file and anything drawn on it stay as they are. A note
// holds 500 pages, so for a longer book or PDF you pick the chapters (or
// runs of pages) first; the book is measured before anything is drawn.
async function makeNoteFrom(p) {
  if (!C.files.convertible(p)) return;
  const say = (n) => toast(n ? t("Making the note… {n} pages", { n: n }) : t("Making the note…"));
  say(0);
  let meta;
  try {
    let blob, range = null, name = p.title;
    if (p.link && p.file.kind === "pdf") {
      blob = await C.platform.files.blob(p.link, p.file.size);
      const part = await pdfPart(p, blob);
      if (!part) return;
      meta = await C.notes.fromPdf({ ...p, title: part.name || name }, blob, part.range);
    } else {
      const html = p.link ? await C.files.openLinked(p) : await C.store.readPage(p.id);
      const root = new DOMParser().parseFromString(html, "text/html").querySelector(".co-body");
      if (!root) throw new C.files.FileError(t("Waypage can't read this one to make a note of it."));
      const title = p.comic ? "" : p.title;
      const plan = await C.notes.plan(root, !!p.comic, title);
      if (!plan.fits) {
        const pick = await askParts(p, plan);
        if (!pick) return;
        range = { from: pick.from, to: pick.to };
        name = p.title + ", " + pick.name;
        say(0);
      }
      let last = 0;
      blob = await C.notes.layout(root, !!p.comic, await C.files.pictureSource(p), (n) => { if (n - last >= 10) { last = n; say(n); } }, title, range);
      meta = await C.notes.fromPdf({ ...p, title: name }, blob);
    }
  } catch (e) {
    console.error(e);
    toast(e instanceof C.files.FileError ? e.message : p.link ? t("Couldn't make the note. Is the file still where it was?") : t("Couldn't make the note. Try again."));
    return;
  }
  state.pages.unshift(meta);
  await C.store.writeIndex(state.pages);
  renderLibrary();
  noteCoversSoon();
  if (state.open) await goTo(meta, true);
  else openPage(meta.id);
}
// A PDF longer than a note: which run of its pages. { range, name } (both
// null when it fits), or null when put away.
async function pdfPart(p, blob) {
  const pages = await C.notes.pdfPages(blob), max = C.notes.MAX_SHEETS;
  if (pages <= max) return { range: null, name: null };
  const parts = [];
  for (let a = 1; a <= pages; a += 50) {
    const z = Math.min(pages, a + 49);
    parts.push({ title: t("Pages {a}–{z}", { a: a, z: z }), run: true, from: a, to: z + 1, first: a, pages: z - a + 1 });
  }
  const pick = await askParts(p, { pages, parts, max });
  return pick && { range: { from: pick.from, to: pick.to - 1 }, name: p.title + ", " + pick.name };
}
// Which part of a long book goes into the note: From and To over its
// chapters, the pages it comes to, and Make the note while it fits.
// Resolves to { from, to, name } (to is the end, not taken), or null.
let askingParts = null;
function askParts(p, plan) {
  if (state.menu) history.back();
  return new Promise((done) => {
    const parts = plan.parts;
    let to = 0, sum = 0;
    while (to < parts.length && sum + parts[to].pages <= plan.max) sum += parts[to++].pages;
    askingParts = { p, plan, done, answered: false, from: 0, to: Math.max(0, to - 1) };
    setTimeout(() => openMenu("noteParts"), 0);
  });
}
function notePartsSheet() {
  const a = askingParts;
  if (!a) return el("div");
  const parts = a.plan.parts;
  const pagesOf = () => parts.slice(a.from, a.to + 1).reduce((n, x) => n + x.pages, 0);
  const total = el("p", { class: "meta" });
  const make = el("button", { class: "row", type: "button", onclick: () => {
    if (a.answered || pagesOf() > a.plan.max) return;
    a.answered = true;
    const f = parts[a.from], t = parts[a.to];
    a.done({ from: f.from, to: t.to, name: f.run ? i18n.t("pages {from}–{to}", { from: f.first, to: t.first + t.pages - 1 }) : a.from === a.to ? f.title : i18n.t("{from} to {to}", { from: f.title, to: t.title }) });
    history.back();
  } }, el("span", { class: "row-label accent" }, t("Make the note")));
  const update = () => {
    const n = pagesOf(), over = n > a.plan.max;
    total.textContent = over ? t("About {n} pages, over the {max} a note holds", { n, max: a.plan.max }) : t("About {n} pages", { n });
    total.classList.toggle("warn", over);
    make.disabled = over;
  };
  const options = parts.map((x, i) => ({ value: String(i), label: x.title }));
  let toRow;
  const fromRow = pickRow({ label: t("From"), options, get: () => String(a.from), set: (v) => { a.from = Number(v); if (a.to < a.from) { a.to = a.from; toRow.set(String(a.to)); } update(); } });
  toRow = pickRow({ label: t("To"), options, get: () => String(a.to), set: (v) => { a.to = Number(v); if (a.from > a.to) { a.from = a.to; fromRow.set(String(a.from)); } update(); } });
  update();
  return el("div", { class: "page-controls" },
    el("div", { class: "menu-head" },
      el("p", { class: "menu-title", dir: "auto" }, a.p.title),
      el("p", { class: "meta" }, t("About {pages} pages. A note holds {n}, so pick the part to make it from.", { pages: a.plan.pages, n: a.plan.max }))),
    el("div", { class: "group" }, fromRow, toRow),
    total,
    el("div", { class: "group" }, make));
}