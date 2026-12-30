#!/usr/bin/env bash
# android-emulator-runner runs each line of an inline script in its own `sh`, so CI calls this file.
set -euo pipefail
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$PATH"
serial="$(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" {print $1; exit}')"
test -n "$serial"
# The plan gives this job its tests, one Playwright argument a line.
while IFS= read -r argument; do set -- "$@" "$argument"; done <<< "$MW_TEST_ARGS"
# PSP_ARGS stays unquoted, as its Action requires. It is empty when balancing is off.
# shellcheck disable=SC2086
node mobilewright/run.mjs "$serial" "$MW_ARTIFACT_DIR/story68-android-release.apk" \
  "$(cat "$MW_ARTIFACT_DIR/artifact.sha256")" "$@" ${PSP_ARGS:-}
