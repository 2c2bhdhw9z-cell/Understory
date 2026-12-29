#!/bin/sh
# Commits and pushes only the paths you name, one committer at a time.
#   scripts/commit.sh "notes: add backlinks" public/apps/notes tests/apps/notes.test.mjs features/notes.md
# The whole team shares one working tree, so never use `git add -A` or `git commit -a`.
set -e
cd "$(dirname "$0")/.."
[ $# -ge 2 ] || { echo "usage: scripts/commit.sh \"message\" path..." >&2; exit 2; }
msg="$1"
shift
exec 9>.git/understory.lock
flock 9
git add -A -- "$@"
if git diff --cached --quiet -- "$@"; then
  echo "nothing to commit in: $*"
else
  git commit -q -m "$msg" -- "$@"
  git log --oneline -1
fi
git push -q -u origin "HEAD:$(git branch --show-current)" 2>&1 | grep -v '^remote:' || true
