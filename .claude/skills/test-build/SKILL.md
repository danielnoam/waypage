---
name: test-build
description: Make a Waypage test build of a branch (APK by default, IPA on request) for phone testing - draft PR plus a test label, then read its pre-release and APK size with tools/status.js. Use when asked to Test, or for a test build, test APK or test IPA. Not for Preview (pictures).
---

# Test build

A test build puts the branch's APK (and/or IPA) on the pre-release
`test-<branch>`, which Settings › About › Test builds installs. It is
not a release and the updater never offers it.

1. **Label** picks what's built (`.github/workflows/test-builds.yml`):
   - `test-android`: the APK only. The default when nobody says otherwise.
   - `test`: APK and IPA. `test-ios`: the IPA only.
   Add a label only when asked for a test build.
2. **The PR stays open until it's tested.** Open it as a **draft**, so
   `auto-merge.yml` skips it, with the note in `changes/<branch>.md`
   (`node tools/note.js ...`, as in the `merge` skill).
   - With `gh`: `gh pr create --draft --fill --label test-android`.
   - In a Claude cloud session: `create_pull_request` with `draft: true`,
     then `issue_write` to add the label (a PR is an issue for labels).
   The description has a "## What to test" section in CONTRIBUTING.md's
   format ("Say what to test"): the build's sheet in the app shows it
   with checkboxes. Editing it later needs no new build.
   Already open and not a draft: make it a draft first, or it may merge
   before anyone tries it.
3. **Wait for it** (about 10 to 15 minutes for the APK): `node tools/status.js`
   prints the Android/iOS runs and, once published, the pre-release's
   files with sizes and whether they're at the PR's head commit. Each push
   to the branch rebuilds it.
4. **Report** the link, the APK size and what to try on the phone, above all
   anything native the browser couldn't check. A test APK takes the
   latest release's version, and is built again after each minor or major
   release, so it installs over an updated app. After a patch release, push
   or put the label on again. A branch from before December 2026 needs
   `main` merged once for that.
5. **When told to merge**: mark it ready for review (`gh pr ready <n>`, or
   `update_pull_request` with `draft: false`), turn on auto-merge, and
   check with `node tools/status.js`. Closing or merging removes the
   pre-release.
