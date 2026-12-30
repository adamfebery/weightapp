#!/usr/bin/env bash
# Commits job output and pushes it, allowing for the phone syncing at the same time.
set -euo pipefail
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
for path in data state; do
  if [ -e "$path" ]; then git add "$path"; fi
done
if git diff --cached --quiet; then echo 'Nothing to save'; exit 0; fi
git commit -qm "$1"
for attempt in 1 2 3; do
  if git pull -q --rebase origin main && git push -q origin HEAD:main; then echo 'Saved'; exit 0; fi
  sleep $((attempt * 3))
done
echo 'Could not push'; exit 1
