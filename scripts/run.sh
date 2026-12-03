#!/bin/bash
# Builds and (re)launches only this checkout's Snapshot dev app.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/worktree.sh com.hugocxl.snapshot Snapshot
scripts/build.sh
APP="$WT_DERIVED_DATA/Build/Products/Debug/Snapshot.app"
osascript -e "quit app id \"$WT_BUNDLE_ID\"" 2>/dev/null || true
sleep 0.3
open "$APP"
echo "Launched $WT_APP_NAME ($WT_BUNDLE_ID): $APP"
