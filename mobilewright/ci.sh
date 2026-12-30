#!/usr/bin/env bash
# android-emulator-runner runs each line of an inline script in its own `sh`, so CI calls this file.
set -euo pipefail
node --test mobilewright/support/device.test.mjs
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$PATH"
serial="$(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" {print $1; exit}')"
test -n "$serial"
hash="$(cat "$MW_ARTIFACT_DIR/artifact.sha256")"
status=0
for scope in signin member; do
  node mobilewright/run.mjs "$serial" "$scope" \
    "$MW_ARTIFACT_DIR/story68-android-release.apk" "$hash" || status=1
done
exit "$status"
