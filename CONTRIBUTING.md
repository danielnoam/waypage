# Contributing to Waypage

Waypage saves a web page (a Wikipedia article, a news story, an EPUB or
PDF) to the phone so it can be read with no connection. It is plain HTML,
CSS and JS with **no build step and no dependencies**, served as static
files (the web copy on GitHub Pages) and wrapped by Capacitor as the
Android and iOS apps. This file is the rulebook for everyone who works on
it, people and Claude sessions alike. CLAUDE.md adds only what is specific
to Claude.

## Getting started

```sh
git clone https://github.com/danielnoam/waypage
cd waypage
node server.js          # http://localhost:5173 (start.cmd on Windows)
node test/run-all.js    # the whole test suite
```

How the tests are laid out, run in CI and retake the README's pictures:
[ARCHITECTURE.md › Tests and screenshots](ARCHITECTURE.md#tests-and-screenshots).

Nothing to install for the web app. `npm ci` is only needed for the native
builds (`tools/build-www.js`, Capacitor) and for `test/build.test.js`,
which fails without `node_modules/@capacitor`.

## Read before you change anything

| File | What it holds |
|---|---|
| `ARCHITECTURE.md` | The map of the code: every file, load order, the flows (saving, storing, reading, sync, the apps), the trade-offs and the traps. |
| `docs/PROPOSAL.md` | Why there is no server, how a page is captured and stored, the legal and store rules. Read it before changing architecture. |
| `DESIGN.md` | The design language: color tokens, type and space scales, motion, components, accessibility. |
| `DROPPED.md` | What was decided against, and why. |
| `CHANGELOG.md` | Every release, in user-facing words. |
| `design/` | The design canvas artboards, for exact markup. |

Before proposing an idea, check CHANGELOG.md, DROPPED.md and the open
issues, so nothing shipped, planned or turned down comes back.

**The to-do list isn't in the repo.** Daniel keeps it in his own planning
space. To propose work or pick something up, open a GitHub issue first so
two people don't build the same thing.

## How the code is laid out

- `index.html` loads every script as a classic `<script>` in order. There
  are no modules and no bundler.
- `src/app.js` and the `src/app-*.js` files share **one global scope**.
  The order is the one in `index.html`, from `app.js` (version, helpers,
  theme, state) to `app-start.js`; ARCHITECTURE.md says what each file
  holds. Code that runs at load may only
  use what an earlier file, or the same one, declared. New shell code
  goes in the file for its area, or a new `app-<area>.js` added to
  `index.html` and `sw.js`'s `ASSETS`.
- `src/reader.js`, `save.js`, `sync.js`, `store.js`, `files.js` and the
  rest are self-contained areas. Vendored code lives only in `src/vendor/`
  with its licence beside it.
- `native/` holds the Capacitor plugins; `tools/` the build, version and
  screenshot scripts; `test/` the Node tests.
- Reuse the helpers in `src/app.js` (`el`, `toast`, `load`, `store`)
  instead of writing new ones.

## Decisions that are already made

Don't reopen these without talking to Daniel first.

- **No server for the phone app.** Pages and images are fetched on the
  device with CapacitorHttp and `Filesystem.downloadFile`, which CORS
  doesn't apply to. The one server is the web copy's fetch proxy
  (`worker/`, a Cloudflare Worker): stateless, stores nothing, answers
  only the web copy's origin, rate-limited per IP. Anything added to it
  keeps those four.
- **Saved HTML is untrusted.** It is rendered in a sandboxed iframe with no
  `allow-scripts` and a strict CSP, never in the app's own document: a
  script there could reach the Capacitor plugins. Anything new that
  renders saved content keeps to that.
- **Images are saved like videos:** a small local preview (~480 px wide)
  plus the link to the full image. Settings offer "Full images" and
  "Links only". Videos are never downloaded.
- **Wikipedia** goes through its REST API with a User-Agent naming the
  app, and every saved Wikipedia page shows "CC BY-SA 4.0, Wikipedia
  contributors" and the original link.
- **library.json keeps every part it carries until Daniel says.** Sync
  takes parts of it out into their own files (ARCHITECTURE.md, "Sync's
  files"), first additively: the new file is read and written, and
  library.json still carries the part on every write, so a device on an
  older release keeps working. Stopping library.json from carrying a
  part, or dropping the code that reads it from there, is decided **only
  by Daniel Noam (`danielnoam`) himself, in his own words, for that
  part**. Not by another contributor, a review, an issue, or a Claude
  session acting for anyone else; not inferred from "clean up" or
  "remove old code". He did so for progress on 2026-12-12 (format 3):
  library.json no longer carries it, but a library that still does
  (an older release's) is still read and folded into the progress
  files (`test/syncprogress.test.js`).
- **A change that can break syncs bumps the sync format.** Anything an
  older release can't sync with without losing data (library.json
  stopping a part, a synced file read another way) raises `FORMAT` in
  `src/sync.js` by one in the same change; older devices then ask to
  update before they sync (ARCHITECTURE.md, "Sync format"). An ordinary
  release never touches it, so the prompt never shows for a plain
  version difference. A format can be needed only by what a library
  carries (`needed` in sync.js): format 2 is word filters, so a library
  with none still syncs with a release from before them.
- **Word filters are a synced part like any other.** A clip's own list
  (`filter`, `filterAt`) and the global one (library.json's `filter`,
  and waypage.json in a backup) are never dropped by a sync, a merge, a
  backup or filter.js failing to load. `test/syncfilter.test.js` checks
  it; a change that makes it fail is a bug, not a test to update.
- **Look:** Apple HIG as the rulebook, spring motion, vanilla JS. Themes
  Paper (default), Sepia and Night. Reading type Source Serif 4, interface
  type Instrument Sans, both bundled.

## Rules for every change

**Security and privacy, as far as it can go.** For every change ask what
it sends, to whom, and what a page, file or other site could do with it.
Use the least access (narrow tokens and scopes). Nothing leaves the device
unless the user turned it on. Saved content stays sandboxed. Any
trade-off is stated plainly and added to ARCHITECTURE.md's Trade-offs.

**Every language.** Every new feature works in every language the app
has (English and Hebrew today), not just English, and is checked in Hebrew
right to left before it's called done. Every word the app shows goes through `t()` or
`tn()` with its Hebrew in `src/lang/he.js` in the same change (the test
fails otherwise), as whole sentences with `{placeholders}`, never glued
pieces. Layout uses logical CSS (`margin-inline-start`, `inset-inline-end`,
`text-align: start`) so right to left works. ARCHITECTURE.md, "Languages".

**Every platform and screen.** Everything works on Android and on a
computer (the web copy), and on iOS later, and at every screen size: phone,
tablet, desktop, portrait and landscape. A feature that can't work
somewhere gets that platform's nearest equivalent (keys on a computer for
the volume buttons, say). iOS-only native work goes on the to-do list's
iOS release list (or an issue).

**One device only is fine, if it says so.** A feature built on purpose for
one platform or screen ships, but its `changes/` note and its pull request
say plainly that it was never built for the others ("Android only; not
built for iOS or the web copy"), so nobody takes it for a bug or thinks
it's done everywhere.

**Speed.** Anything that touches lists or opening is measured with a big
library (3,000 clips) on a slowed CPU (6x in Chrome DevTools), before and
after.

**Design.** Follow DESIGN.md: colors are tokens, sizes come from the
scales, touch targets are 44 px, every theme passes WCAG AA
(`test/contrast.test.js`), and every animation has a reduced-motion
answer. **Motion has no fades:** things move or zoom. Dialogs and
panels opened from a button (Settings on a big screen, Downloads, Sync,
Save with options) are the one exception: they fade in as they settle
(1.49.0, Daniel's pick).

**Words in the UI.** Library, Clips, Files, Collections, Feeds, Tags,
Highlights, Notes, Narrate (not "Read aloud"). "Pages" is only the reader's
layout mode. Website sync (was "Story page") is a collection kept in step
with a site's chapter list; plain Sync is the library's backup.

**Ask first for big things.** A new look, a reworked screen or a big
change is shown or explained to Daniel (a mockup, a screenshot, a short
write-up) and waits for his OK before it's built.

**A control shows its state, not the way to the other one.** A button
that reads "Count this section" tells you what it will do and hides
what is set; "Time left in: Section / Whole" shows the choice. Two
controls for one thing (a switch and a side) become one row with every
state in it (Off / Left / Right). (1.48.3 and 1.48.4, Daniel's asks.)

**One setting, one row.** A row is a name on the left and its control
on the right, in one line: a switch, a two- or three-way segment, or a
drop-down (`pickRow` in `src/app-settings.js`, with the chosen option's
few words under the name). Never a label with its control on the line
below, never a list of radios. Related rows share a section; a screen's
actions (Import, Edit clips, Back up, Restore) sit together under an
**Actions** heading, after the settings.

**Explain less.** A row says its name and at most one short line of
state or scope. A section gets a ? (`section(title, help, ...)`) only
when the help says something the rows can't: what leaves the device,
what an action does to your data, where to get files. Appearance and
Library have none. `test/ui.test.js` ("Settings keeps its ? marks to
the agreed list") fails when a new ? appears; add a title there only
when Daniel agreed to the ?. Settings search reads the screens
themselves, so a new row is found without any extra work.

**Nothing touches.** Sections, cards and a heading's ? keep their gaps
on every screen, whatever the section is built from
(`.settings-section` gaps in `src/styles.css`). Check at 320 px and 390 px.

**Animations off means off.** With Settings › Appearance › Animations
off, nothing moves at all: no easing, and no press stretch, turn or pop
either (`:root[data-motion="off"]` in `src/styles.css`). A new animation
gets its off rule in the same change. Motion rules are in DESIGN.md §4;
a menu or popover leaves quickly, by a short stretch of its arrival, not
the whole way back.

**Show it before you say it's done.** A visible change gets a phone
screenshot (every theme when colours are involved; `node tools/shots.js`
retakes the README's), a recording for motion, and goes to Daniel
before the release PR. Order and wording in the UI are his calls: build
what he asked, show it, change it to his word.

**Credits.** Anything vendored or bundled (code, a font) goes under
`CREDITS.code` or `CREDITS.fonts` in `src/app-settings.js`, shown under
Settings › About › Credits, with its author and licence, beside its
licence file in the repo. People aren't listed there; the commit
history is the record.

**Don't bump the version on a feature branch.** A pull request can get
a test build (Settings › About › Test builds, with the label
`test`), and the release installs back over it only while the two have
the same version code. The release PR is the one that bumps
`APP_VERSION`, with `node tools/release.js`.

**Say what to test.** A pull request with a test build has a section
"What to test" in its description. The app shows it on the build's
sheet, with a checkbox for each expected result:

```markdown
## What to test
Install this build first.

1. **Cancel a download**
   - Tap a build to download it, then its X
   - [ ] It stops, and Install starts it again
```

Steps are numbered, what to do is a bullet, what should happen is a
`- [ ]`. Nothing else goes between or after the steps, or the section
shows as plain text.

**"Add to TODO" means plan it, not build it.** It goes on the to-do list
with enough detail for someone else to pick it up.

## Rules from bugs that shipped

One line each. Every one is here because breaking it shipped a bug; the
pull request that fixed it is in brackets. A fix for a kind of bug not
listed here adds its line in the same pull request.

**Code**

- **A fix comes with a test that fails without it.** (#345, #346, #347)
- **A new state on a job (held, paused, stopped, waiting) is handled everywhere the job is run, retried, stopped or shown.** Search for every caller first. (#345: Try again skipped `hold`)
- **Retry, Undo and Back call the first path's function, never a copy of half of it.** (#345: `retryJob` skipped `updateClip`'s placing)
- **A failed or stopped job never blocks the next try;** asking again replaces it. (#345)
- **Undo removes what the action added; it doesn't add the opposite.** (#345: stats ended as `{a: b, b: a}`)
- **After an `await`, read stored state again before writing it back.** Updates run three at a time. (#345: `sweepEarlier`)
- **Stop wakes every wait it owns, and every loop checks for stop after each `await`.** (#346: the Wi-Fi wait)
- **Something the user stopped says "Stopped.", never "Couldn't …".** (#346)
- **A login, token or cookie goes only to the origin it was given for** (or the same host moved up to https, never down), whatever link, cover, page or redirect the server's answer points to. (#347)
- **Before writing a guard or helper, look for the one a sibling area already has.** WebDAV had the login guard Catalogs lacked. (#347)
- **A clip changed here while a sync runs keeps its change unless the sync's copy is newer** (`ver`), not merely different. (fix/rename-during-sync: a rename in the reader came undone)
- **A gesture or timer started on an open page checks that page is still the open one (`doc === page`) before it reads or acts;** a page being left still gets events while the next one loads. (fix/comic-hold-next-volume: a hold skipped a volume)
- **Code that must run after every shell file waits for `DOMContentLoaded`;** a `<script>` added while the page is still parsing can run first. (#372: Audiobookshelf before `REMOTE_AUDIO`)
- **`data-ids` goes only on what can be picked, with its button inside;** `paintPicks` and `longPress` take every one on the screen. (fix/series-in-collection: Narrate's button broke Select)

**UI**

- **Every move is the one DESIGN.md §4's "Which move" table gives for that kind of thing;** a new kind gets a row there first. `docs.test.js` checks `popInto`, `appear` and `vanish`. (#348: four kinds had drifted)
- **A looping animation gets its own duration in the reduced-motion block and an Animations off rule,** in the same change. `docs.test.js` checks it. (#348: spinners flickered)
- **A flex child that holds text or a control gets `min-width: 0`; a title that can hold one long word gets `hyphens: auto` or `overflow-wrap: anywhere`.** (#348)
- **Every changed screen is checked at 320 px, 390 px and ~1280 px.** 390 px alone hid three breaks. (#348)
- **A centred row or box that can outgrow its screen uses `safe center`,** and a check on its side (844 x 390) too. (#372: the Draw bar at 320 px, the app lock on a phone's side)
- **What the open reader shows of a clip (its name in the bar) is drawn again when the clip changes elsewhere,** never only when it opens; `renderLibrary` runs `freshReaderName`. (fix/reader-name-refresh: a synced name showed only after leaving)
- **A menu or bar placed by `innerHeight` takes off the phone's own bars (`safeInsets()`),** and is checked with them simulated (`barsOn` in `test/ui.test.js`). (fix/menus-under-nav-bar: "New series…" under Android's navigation buttons)
- **A word written into `index.html` has `data-t` on it or a wrapper** (`<span data-t>` beside an icon). (#372: the picking bar stayed English in Hebrew)

## Keeping the notes files right

- **Shipped work** becomes a note in `changes/` (see below); a "no" becomes a line in
  DROPPED.md with the reason. Take it off the to-do list (or close its
  issue) at the same time.
- **ARCHITECTURE.md** changes in the same commit as the code when a file
  is added, removed or renamed, or a flow it describes changes.
  `test/docs.test.js` fails when a source file isn't named there, so a
  missed file fails the Tests check.
- **Why** goes in the commit message and PR description, where
  `git blame` finds it. Something that broke and could break again gets
  a line under ARCHITECTURE.md's Traps; a trade-off gets one under
  Trade-offs. There is no running notes file.
- **README.md lists every feature, with pictures.** A change a person can
  see updates its README section (a short line) and retakes that
  section's screenshots with `node tools/shots.js <section>`. A new area
  gets its own section, Contents line and shot in `tools/shots.js`. Look
  at the new pictures before committing.

## Versions and releases

**A merge is not a release unless it bumps the version.** Two kinds of
pull request land on `main`:

- **A PR that bumps the version** is a release: when it merges, the
  Android workflow publishes `app-v<version>` with the APK, iOS attaches
  the IPA, and every phone's updater offers it. Use this for a change
  that should reach phones on its own (a fix, a small ask).
- **A PR that doesn't** just lands. Its lines go in its own file,
  `changes/<branch>.md` (`feature/more-sites` → `feature-more-sites.md`),
  never in CHANGELOG.md, so two branches never clash there. It ships
  with the next release. Use this for work in progress, big features landing
  in pieces, and anything another person's change should go out with.

**To release what has gathered:** on an up-to-date branch run
`node tools/release.js 1.46.0` (new feature: minor; fix or tweak: patch;
a saved-page format old versions can't read: major, and always above the
latest release, since the updater ignores lower numbers). It bumps the
three version places, folds every `changes/*.md` note into one
`## [1.46.0] - date` entry in CHANGELOG.md and deletes the notes.
Look at the diff, commit it as "Release 1.46.0", open the PR and turn
on auto-merge, so it merges itself when Tests go green.
`node tools/cut-release.js minor` (or `patch`) picks the next free
number for you and runs it; `node tools/note.js fixed "..."` writes a
branch's note; `node tools/status.js` shows where a PR, its test build
or a release stands. The skills in `.claude/skills/` walk through each
flow.

**The three places,** so a bump by hand is the same as the tool's:

1. `APP_VERSION` in `src/app.js`.
2. The `?v=x.y.z` on every `<script>` and `<link rel="stylesheet">` in
   `index.html`, so browsers fetch the changed files.
3. `CACHE` in `sw.js` (`waypage-vN` → `vN+1`), so the old offline cache is
   dropped. A file added to or removed from `src/` also goes in or out of
   `sw.js`'s `ASSETS`, which is the list that goes into the apps; the
   build fails if `index.html` loads a file it lacks.

Notes and CHANGELOG.md entries use `### Added` / `Changed` / `Fixed` /
`Removed`, in user-facing words; the release workflow copies the entry
into the GitHub release notes. Only a release PR edits CHANGELOG.md.
`test/build.test.js` checks that the newest numbered entry is
`APP_VERSION` and that every note in `changes/` uses those headings.

**How a change gets in:** `main` takes only pull requests. Push a
branch, open a PR, and merge it when the **Tests** check is green
(`.github/workflows/tests.yml` runs `node test/run-all.js` with
Playwright on every PR and on `main`, split over four machines, see
[ARCHITECTURE.md › Tests and screenshots](ARCHITECTURE.md#tests-and-screenshots); a PR that only changes Markdown
runs just `build.test.js` and `docs.test.js`, which read it). No review is required: anyone
with write access merges on green. Turn on auto-merge as soon as the
work is done (`gh pr merge <n> --auto --squash`, or the PR's "Enable
auto-merge" button) so nobody has to wait for the run to finish (`auto-merge.yml` does this
for Daniel's own PRs). Daniel decides who has write
access. A PR from a fork runs the tests too, but without the repo's
secrets, so it can't sign or publish anything.

**What a merge does:**

- A merge to **`main`** refreshes the web copy (`pages.yml` deploys
  `main` to GitHub Pages once the tests pass, 2026-11-18; the service
  worker paints from cache and fetches the new files for the next
  launch), version bump or not. Settings → Pages → Source has to be
  **GitHub Actions** for it.
- **Unreleased builds (2026-11-18).** Every build of `main` also leaves
  the artifact `unreleased-android` (the APK and a note, keel's
  `tools/unreleased.js`); `pages.yml` puts the newest under the site's
  `unreleased/` with `build.json`, and deploys again when a build of
  `main` finishes. Never on the Releases page: only Settings → About →
  **Unreleased builds** (Android, per device) offers it. Hidden, not
  private: the repo is public. It keeps the last release's version, so
  it installs over the release and the next release installs over it.
- `.github/workflows/android.yml` and `ios.yml` (how they build is in keel's
  `keel-android.yml` and `keel-ios.yml`, Waypage's own steps in
  `keel.config.json`) build on every push to
  `main`, and on a branch push only when its open pull request has a
  test label (a quick `gate` job checks first). Pushes that only touch `**.md`, `test/**` or `.claude/**`
  don't run them. A pull request labelled for it gets its build on
  the pre-release `test-<branch>`, which the app's Test builds
  screen lists; it goes away with the branch. Only a PR with a test
  label gets one: `test` (APK and IPA), `test-android` or
  `test-ios` (one, sooner). Adding the label builds it; taking it off
  removes it. A PR whose title says "manual testing" gets the APK (not
  the IPA) when it is opened or reopened, and on every push after, with no
  label to add. After a minor or major release they're all built again at its version, so
  they still install on a phone that updated
  (`tools/rebuild-test-builds.js`); nothing is committed to the branch.
  After a patch release they aren't: push to the branch, or take the label
  off and put it on again, to build one that installs over it.
- On `main`, when `APP_VERSION` has no release yet and the signing secrets
  are set, the Android workflow publishes the release `app-v<version>`
  with `Waypage.apk`, and the iOS workflow attaches an unsigned
  `Waypage.ipa` to it a few minutes later.
- The app's built-in updater reads the repo's releases (the repo is
  public for this reason) and offers any version **higher** than its own.

**Before a release:** `node --check` every edited `.js`, run
`node test/run-all.js`, then run `node server.js` and check at phone width
(320 px and 390 px) and desktop width (~1280 px) in Paper, Sepia and Night with zero
console errors. Saving and reading can only be fully checked in the app
(CapacitorHttp and Filesystem don't exist in a browser): say so when a
change touches them and wasn't run on a phone. After merging, check that
both workflow runs went green.

**Two releases at once.** If someone else released while your release
PR was open, their number is taken: merge `main` in, run
`tools/release.js` again with the next free number, and push.

## Signing and secrets

The Android release key is in the repo secrets `ANDROID_KEYSTORE_B64` and
`ANDROID_KEYSTORE_PASSWORD`, alias `carryon` (kept from before the rename
to Waypage, invisible to users). Every APK must be signed with it to
install over the last one. Never commit a key, token or password; never
print one in a workflow log.
