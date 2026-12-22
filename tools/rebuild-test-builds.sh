#!/usr/bin/env bash
# Builds every open pull request's test build again. android.yml runs it
# after it publishes a minor or major release (x.y.0): the release's version is higher than theirs,
# so Android would refuse them on a phone that updated.
#
#   bash tools/rebuild-test-builds.sh            # start the builds
#   bash tools/rebuild-test-builds.sh --dry-run  # only list them
#
# The labels are test-build.sh's: `test` or `test-android` (or "manual
# testing" in the title) for the APK, and the IPA with it when the pull
# request has that too, since remaking the pre-release drops both files. An
# IPA alone (test-ios) is left as it is: iPhones have no such rule. A fork's
# pull request never has a test build. Each build runs its branch's own
# workflow files. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail
REPO="${GITHUB_REPOSITORY:?}"
# Titles are only matched, never printed or run.
LIST="$(gh api --paginate "repos/$REPO/pulls?state=open&per_page=100" --jq '.[]
  | select((.head.repo.full_name // "") == .base.repo.full_name)
  | [.labels[].name] as $l
  | select(any($l[]; . == "test" or . == "test-android") or (.title | ascii_downcase | contains("manual testing")))
  | "\(.number)\t\(if any($l[]; . == "test" or . == "test-ios") then "android.yml ios.yml" else "android.yml" end)\t\(.head.ref)"')"
if [ -z "$LIST" ]; then echo "No open pull request has a test build"; exit 0; fi

FAILED=0
while IFS=$'\t' read -r NUMBER FLOWS BRANCH; do
  for FLOW in $FLOWS; do
    if [ "${1:-}" = --dry-run ]; then echo "would run $FLOW for #$NUMBER ($BRANCH)"
    elif gh workflow run "$FLOW" --ref "$BRANCH" -R "$REPO" < /dev/null; then echo "running $FLOW for #$NUMBER ($BRANCH)"
    else echo "::warning::Couldn't start $FLOW for #$NUMBER ($BRANCH): run it on the branch by hand"; FAILED=1
    fi
  done
done <<< "$LIST"
exit $FAILED
