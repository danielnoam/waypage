---
name: release
description: Cut a new Waypage version from main with everything merged since the last release - tools/cut-release.js picks the next free number and folds the changes/ notes, then a release PR with auto-merge and a check that the APK and IPA published. Use when asked to Release, Small release, or ship a version.
---

# Release

A release is a PR that bumps `APP_VERSION`; merging it publishes
`app-v<version>` with the APK and IPA. Only one thread cuts a release
at a time.

1. **Start from up-to-date main**:
   `git fetch origin main && git checkout --detach origin/main`.
   No branch yet: step 2 makes `release/<version>` once it knows the
   number.
2. **Bump**: `node tools/cut-release.js minor` for a Release with new
   features, `node tools/cut-release.js patch` for a Small release or
   fixes only. It picks the number above `APP_VERSION`, the newest
   `app-v` release and any open "Release x.y.z" PR, stops if the branch
   is behind main, bumps the three version places, folds every
   `changes/*.md` into CHANGELOG.md and moves onto `release/<version>`.
   `--dry` only prints the pick.
3. **Look at the CHANGELOG.md entry**: it's the release notes on GitHub
   and in the app. Merge near-duplicate lines from different notes,
   then run `node test/build.test.js`.
4. **Commit and PR**: commit as `Release x.y.z`, push, open a PR titled
   `Release x.y.z: <the two to four headline changes>` (the title must
   start `Release x.y.z` so the next pick and `status.js` find it),
   auto-merge on (as in the `merge` skill).
5. **Check it shipped**: `node tools/status.js release/x.y.z` shows the
   PR, then after the merge the runs on main and the `app-vx.y.z`
   release with `Waypage.apk` and `Waypage.ipa` and their sizes (the IPA
   lands a few minutes after the APK). Exit 3 means still running.
6. **Report** the release link and, in a line or two, what to try on the
   phone, above all anything native the browser couldn't check.

**Someone released while this PR was open** (`cut-release.js` refuses,
or `status.js` shows a conflict): `git merge origin/main`, then
`git checkout origin/main -- src/app.js index.html sw.js CHANGELOG.md changes`,
and run the step 2 command again.
