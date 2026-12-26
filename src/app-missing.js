// Waypage's shell: chapters that didn't save (2026-12). What failed is
// remembered on this device, tried again by itself, and said where it's
// missing: its collection, Website sync and the end of the page before
// it. See app.js for how the parts share.
//
// waypage.failedSaves: [{ url, folder, folderAt, folderNo, …what the job
// was given, error, passing, slow, gone, at, tries, autos, autoAt }]. This
// device's own, never synced nor in the phone's Google backup. A save that replaces a clip, or one sync is
// bringing in, isn't kept: the clip is still there, and sync asks again.
const FAILED_KEY = "waypage.failedSaves";
const FAILED_MAX = 1000;
const FAILED_GIVEN = ["folder", "folderAt", "folderNo", "source", "kind", "mode", "tags", "siteTags", "series", "host", "tagNew", "finished", "asPage"];
let failedHeld = null;
const failedSaves = () => {
  if (!failedHeld) { const got = load(FAILED_KEY, []); failedHeld = Array.isArray(got) ? got.filter((r) => r && r.url) : []; }
  return failedHeld;
};
function keepFailed(list) { failedHeld = list.slice(-FAILED_MAX); store(FAILED_KEY, failedHeld); }
const failedFor = (url) => failedSaves().find((r) => sameUrl(r.url, url)) || null;

// A failed job is written down, over what was known of it.
function rememberFailed(job) {
  if (job.again || job.synced || job.given || job.contents) return;
  // Its place is among the ones saved before and after it.
  if (job.folder && !job.folderAt) job.folderAt = Date.now();
  const had = failedFor(job.url) || {};
  const rec = { url: job.url, error: job.error, passing: !!job.passing, slow: !!job.slow, gone: !!job.gone, at: Date.now(),
    tries: (had.tries || 0) + (job.triedAgain ? 2 : 1), autos: had.autos || 0, autoAt: had.autoAt || 0 };
  for (const k of FAILED_GIVEN) if (job[k] != null) rec[k] = job[k];
  job.failedAt = rec.at;
  job.triedTimes = rec.tries;
  keepFailed(failedSaves().filter((r) => !sameUrl(r.url, job.url)).concat(rec));
}
function forgetFailed(url) {
  if (failedFor(url)) keepFailed(failedSaves().filter((r) => !sameUrl(r.url, url)));
}
// A renamed collection takes its failed ones along; a removed one's go.
function moveFailed(old, name) {
  const theirs = (x) => x.folder && sameTag(x.folder, old);
  if (failedSaves().some(theirs)) keepFailed(name ? failedSaves().map((r) => (theirs(r) ? { ...r, folder: name } : r)) : failedSaves().filter((r) => !theirs(r)));
  if (name) { for (const s of state.saving) if (s.error && theirs(s)) s.folder = name; }
  else state.saving = state.saving.filter((s) => !(s.error && !s.again && theirs(s)));
}
// Back in Downloads when Waypage opens, as they were left.
function failedJob(r) {
  const had = state.saving.find((s) => !s.again && sameUrl(s.url, r.url));
  if (had) return had;
  const job = { ...newJob(r.url, r.folder), error: r.error, passing: r.passing, slow: r.slow, gone: r.gone, failedAt: r.at, triedTimes: r.tries };
  for (const k of FAILED_GIVEN) if (r[k] != null) job[k] = r[k];
  state.saving.push(job);
  return job;
}
function showFailed() {
  const left = failedSaves().filter((r) => !savedAs(r.url));
  if (left.length !== failedSaves().length) keepFailed(left);
  if (!left.length) return;
  left.forEach(failedJob);
  renderLibraryLater();
}

// What a failed save is called: its chapter when it has a number, else
// its address.
const failedName = (s) => (s.again ? s.again.title : s.folder && s.folderNo != null ? s.folder + " · " + t("Chapter {n}", { n: showNo(s.folderNo) }) : s.url);
const failedWhy = (s) => s.error + (s.failedAt ? " " + tn(s.triedTimes || 1, "Tried once, {when}.", "Tried {n} times, last {when}.", { when: whenText(s.failedAt) }) : "");

// ---- Trying again ----
// A site that asks to slow down is given longer each time, then the run
// pauses; `pace` is the gap between pages for the rest of that run, and
// `later` how long before one is tried again by itself.
const SLOW = { waits: [30e3, 60e3, 120e3], pace: 2000, later: 10 * 6e4 };
const paceOf = (run) => (run && run.slow ? SLOW.pace : PACE_MS);
// A failed job made ready to run again.
const cleared = (s) => Object.assign(s, { error: null, contents: null, done: 0, total: null, drawing: false, waiting: false, slowUntil: 0 });

// Waits until the site can be asked again. False when stopped meanwhile.
async function slowWait(job, run, ms) {
  const on = () => state.saving.includes(job) && !(run && run.stopped);
  job.slowUntil = Date.now() + ms;
  while (on() && Date.now() < job.slowUntil) await new Promise((go) => setTimeout(go, Math.min(250, ms)));
  job.slowUntil = 0;
  if (!on() || (run && !(await gate(run)))) return false;
  await wifiGate(job);
  job.waiting = false;
  return on();
}
// One page of a run, asked for again when the site says to slow down.
async function runPaced(job, run) {
  let meta = await runJob(job);
  for (const ms of SLOW.waits) {
    if (meta || !job.slow || !state.saving.includes(job)) break;
    if (run) run.slow = true;
    const said = { error: job.error, gone: job.gone };
    cleared(job);
    renderLibraryLater();
    if (!(await slowWait(job, run, ms))) { Object.assign(job, said, { waiting: false }); renderLibraryLater(); return null; }
    meta = await runJob(job);
  }
  if (run) run.stuck = !meta && !!job.slow;
  // Still turned away: the rest would be too, so they wait to be resumed.
  if (run && run.stuck && !run.stopped && state.saving.some((s) => s.run === run && s.waiting && !s.error)) {
    pauseRun(run, true);
    toast(t("{site} keeps asking to slow down, so saving is paused. Resume it in Downloads.", { site: job.site }));
  }
  return meta;
}
// The end of a run: what failed in a way that may have passed goes once
// more. Resolves to how many were saved.
async function secondPass(jobs, run) {
  let saved = 0;
  for (const job of jobs) {
    if (run.stopped || run.stuck || !navigator.onLine) break;
    if (!job.error || !job.passing || !state.saving.includes(job)) continue;
    await new Promise((done) => setTimeout(done, paceOf(run)));
    if (!(await gate(run))) break;
    // Try again was tapped, or it was removed, while this waited.
    if (!job.error || !state.saving.includes(job)) continue;
    cleared(job);
    await wifiGate(job);
    if (!state.saving.includes(job)) continue;
    job.waiting = false;
    run.current = job;
    renderLibraryLater();
    if (await runPaced(job, run)) { saved++; run.saved++; run.failed = Math.max(0, run.failed - 1); }
    run.current = null;
    updateRunCard(run);
  }
  return saved;
}

// By itself, when Waypage opens or comes back online: at most once a day
// and three times in all, and not into a collection deleted since.
const AUTO_MAX = 3;
let autoRetrying = false;
async function retryFailed() {
  if (autoRetrying || !loaded || !navigator.onLine || waitsForWifi(DATA_SAVE_KEY)) return;
  const now = Date.now();
  const due = failedSaves().filter((r) => r.passing && (r.autos || 0) < AUTO_MAX && now - (r.autoAt || 0) > DAY
    && now - r.at > (r.slow ? SLOW.later : 0) && !savedAs(r.url) && !savingAs(r.url)
    && (!r.folder || folderPages(r.folder).length));
  const jobs = due.map(failedJob).filter((s) => s.error && !(s.run && !s.run.done));
  if (!jobs.length) return;
  autoRetrying = true;
  try {
    const n = await retryAll(jobs, true);
    if (n) toast(tn(n, "Saved 1 clip that didn't save before.", "Saved {n} clips that didn't save before."));
  } finally { autoRetrying = false; }
}
// Marks a try made by itself, as it starts.
function noteAuto(url) {
  keepFailed(failedSaves().map((r) => (sameUrl(r.url, url) ? { ...r, autos: (r.autos || 0) + 1, autoAt: Date.now() } : r)));
}

// ---- In the collection ----
const failedIn = (name) => failedSaves().filter((r) => r.folder && sameTag(r.folder, name) && !savedAs(r.url) && !savingAs(r.url))
  .sort((a, b) => (a.folderNo ?? Infinity) - (b.folderNo ?? Infinity) || (a.folderAt || 0) - (b.folderAt || 0));
const NUMBERS_SHOWN = 6;
function chaptersLine(nums) {
  if (!nums.length) return "";
  if (nums.length === 1) return t("Chapter {n}", { n: showNo(nums[0]) });
  const some = nums.slice(0, NUMBERS_SHOWN).map(showNo).join(", ");
  return nums.length > NUMBERS_SHOWN ? t("Chapters {list} and {n} more", { list: some, n: nums.length - NUMBERS_SHOWN }) : t("Chapters {list}", { list: some });
}
// "1 chapter didn't save", which and why (the reason alone: what to do
// is the button), with Try again.
function failedRow(list) {
  const name = state.folder, failed = failedIn(name), n = failed.length;
  if (!n) return null;
  const nums = failed.map((r) => r.folderNo).filter((x) => x != null);
  const note = [chaptersLine(nums), n === 1 ? failed[0].error.split(/\.\s/)[0] : ""].filter(Boolean).join(" · ");
  const b = el("button", { class: "btn-small", type: "button", onclick: () => {
    if (!navigator.onLine) { toast(t("You're offline. Try again when you're back online.")); return; }
    b.disabled = true;
    retryAll(failed.map(failedJob));
  } }, t("Try again"));
  b.disabled = !!savingInto(name);
  return el("div", { class: "group book-failed" }, el("div", { class: "row" },
    el("span", { class: "choice-text" },
      el("span", { class: "choice-label warn" }, isSeries(list) ? tn(n, "1 chapter didn't save", "{n} chapters didn't save") : tn(n, "1 clip didn't save", "{n} clips didn't save")),
      note ? el("span", { class: "choice-note", dir: "auto" }, note) : null),
    b));
}

// ---- Gaps ----
// A linked collection's chapters that aren't here, between the first and
// the last that are: never deleted ones, nor ones above that failed.
// Only ever saved on a tap, as someone may have started part way in.
function gapChapters(name) {
  const entry = newFor(name);
  if (!entry || !entry.all) return [];
  const all = entry.all;
  let from = all.findIndex((u) => savedAs(u)), to = all.length - 1;
  if (from < 0) return [];
  while (!savedAs(all[to])) to--;
  const gone = goneFor(name);
  return all.slice(from, to).filter((u) => !savedAs(u) && !gone.has(urlKey(u)) && !savingAs(u) && !failedFor(u));
}
function gapRow(list) {
  const name = state.folder;
  if (!folderSource(list) || savingInto(name)) return null;
  const gaps = gapChapters(name), n = gaps.length;
  if (!n) return null;
  return el("div", { class: "row check-new gap-row" },
    el("span", { class: "choice-text" },
      el("span", { class: "choice-label" }, tn(n, "1 missing in between", "{n} missing in between")),
      el("span", { class: "choice-note" }, chaptersLine(gaps.map((u) => sourceNo(name, u))))),
    el("button", { class: "chip on", type: "button", "aria-label": tn(n, "Save 1 missing chapter", "Save {n} missing chapters"), onclick: () => {
      if (!navigator.onLine) { toast(t("You're offline. Try again when you're back online.")); return; }
      if (n > LONG_LIST && !confirm(t("Save {n} clips? They save one at a time, so a list this long takes a while. Pause and Stop are on its card.", { n }))) return;
      const want = new Set(gaps);
      // With the ones around them, so each lands between its neighbours.
      saveAll(newFor(name).all.filter((u) => want.has(u) || savedAs(u)), name, [], undefined, true, list.some((p) => p.comic) ? "comic" : undefined, folderSource(list));
    } }, t("Save")));
}

// ---- In the reader ----
// The chapter missing between a clip and the next in its collection:
// { url, no }, or null. From the site's list when there is one, else
// where both clips link to the same page between them, or from what
// failed. One deleted on purpose isn't missing.
function missingAfter(p) {
  const next = p && !p.preview && !p.note ? neighbour(p, 1) : null;
  if (!next) return null;
  const name = p.folder, gone = goneFor(name);
  const lost = (u) => !!u && !savedAs(u) && !gone.has(urlKey(u));
  const spot = (x) => sourceNo(name, x.url) ?? sourceNo(name, x.requested);
  const a = spot(p), b = spot(next);
  if (a != null && b != null) {
    const url = newFor(name).all.slice(a, Math.max(a, b - 1)).find(lost);
    return url ? { url, no: sourceNo(name, url) } : null;
  }
  const lo = noOf(p), hi = noOf(next);
  if (p.next && next.prev && sameUrl(p.next, next.prev) && lost(p.next)) return { url: p.next, no: hi - lo === 2 ? lo + 1 : null };
  const r = failedIn(name).find((x) => (x.folderNo != null ? x.folderNo > lo && x.folderNo < hi : x.folderAt > folderPlace(p) && x.folderAt < folderPlace(next)));
  return r ? { url: r.url, no: r.folderNo ?? null } : null;
}
const missingLine = (m) => (m.no != null ? t("Chapter {n} is missing", { n: showNo(m.no) }) : t("A chapter is missing here"));

// A number between the clips around a place, for one saved after them.
function numberAt(name, at) {
  let lo = null, hi = null;
  for (const x of folderPages(name)) {
    const n = noOf(x);
    if (n == null) continue;
    if (folderPlace(x) < at) lo = lo == null ? n : Math.max(lo, n);
    else hi = hi == null ? n : Math.min(hi, n);
  }
  if (lo == null || hi == null || hi <= lo) return undefined;
  return lo + 1 < hi ? lo + 1 : (lo + hi) / 2;
}

// Saves the chapter missing after `p`, between it and the next. Resolves
// to what to read next, or null when it didn't save.
async function saveMissing(p) {
  const miss = missingAfter(p), next = neighbour(p, 1);
  if (!miss) return next;
  if (!navigator.onLine) { toast(t("You're offline. The next page saves when you're back online.")); return null; }
  if (savingAs(miss.url)) { toast(t("Already saving into {name}. It's in Downloads.", { name: p.folder })); return null; }
  toast(t("Saving the next page…"));
  const known = (x) => x.requested || x.url;
  await saveAll([known(p), miss.url, known(next)], p.folder, [], undefined, true, p.comic ? "comic" : undefined, folderSource(folderPages(p.folder)) || undefined);
  const got = savedAs(miss.url);
  // With no list from the site to number it, it takes the number between.
  if (got && !got.source && got.folder) {
    const no = miss.no ?? numberAt(got.folder, folderPlace(got));
    if (no != null) { got.folderNo = no; await C.store.writeIndex(state.pages); renderLibrary(); if (state.folder) renderFolder(); }
  }
  return got;
}
// What the end of a page offers when the next chapter isn't here.
function missingLink(p, miss, next) {
  return { over: missingLine(miss), title: navigator.onLine ? t("Save it and read on") : t("Save it when you're back online"), missing: miss,
    go: async () => { const got = await saveMissing(p); if (got && state.open === p) goTo(got, true); },
    skip: { title: noOf(next) != null ? t("Skip to chapter {n}", { n: showNo(noOf(next)) }) : t("Skip to the next one"), go: () => goTo(next, true) } };
}
