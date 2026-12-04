#!/bin/sh
# Writes src/Version.gs (git-ignored) just before a clasp push, so the web app knows which code it runs.
# rev = git commit of the code; "+" means src/ had changes not yet committed.
cd "$(dirname "$0")/.." || exit 1
REV=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
git diff --quiet HEAD -- src 2>/dev/null || REV="$REV+"
AT=$(date '+%Y-%m-%d %H:%M')
printf "// Written by tools/stamp-version.sh on each push. Do not edit; not in git.\nconst BUILD_INFO = { rev: '%s', at: '%s' };\n" "$REV" "$AT" > src/Version.gs
echo "Version: $REV ($AT)"
