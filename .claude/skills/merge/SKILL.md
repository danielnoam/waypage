---
name: merge
description: Land a finished Waypage change on main without releasing it - branch, change note in changes/<branch>.md, PR with auto-merge, then check it went green with tools/status.js. Use when asked to merge, or when a change is done and isn't a release or a test build.
---

# Merge a change (no release)

A merge lands on `main` and refreshes the web copy; it doesn't bump the
version or publish an APK. The next release takes its note
(CONTRIBUTING.md, "Versions and releases").

1. **Branch** from up-to-date main, named for the change:
   `git fetch origin main && git checkout -b fix/<what> origin/main`
   (`fix/`, `feature/` or `docs/`). A thread with an open PR keeps its branch;
   if main moved, `git merge origin/main` (never rebase or force-push).
2. **Note**, unless nobody using the app would notice the change (tests,
   tools, docs):
   `node tools/note.js fixed "What was wrong, and what happens now."`
   (`added`, `changed`, `fixed`, `removed`; run it again per line). Plain
   user-facing words; a one-platform change says so. Never edit CHANGELOG.md.
3. **Check** before pushing: `node --check` each edited `.js`, the test
   files that cover the change (`node test/<name>.test.js`), and
   `node test/docs.test.js` when a file was added or renamed (ARCHITECTURE.md
   names every file). A UI change follows the `waypage-design` skill.
4. **Push and open the PR**: `git push -u origin <branch>`. Title in plain
   words (what a user gets), body with what and why.
   - With `gh`: `gh pr create --fill` then `gh pr merge <n> --auto --squash`.
   - In a Claude cloud session (no `gh`): the GitHub MCP tools,
     `create_pull_request` then `enable_pr_auto_merge` (squash).
     `auto-merge.yml` also turns it on for Daniel's non-draft PRs.
   Don't wait for the run to finish: auto-merge merges on green Tests.
5. **Check it**: `node tools/status.js` (this branch) shows the PR,
   auto-merge, conflicts and every run. Exit 0 all green, 1 something
   failed (it names the job and links it), 3 still running. A conflict
   means Tests never run and auto-merge waits forever: merge
   `origin/main` in and push. A failed check: fix, push, auto-merge stays on.
