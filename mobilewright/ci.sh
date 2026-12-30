#!/usr/bin/env bash
# android-emulator-runner runs each line of an inline script in its own `sh`, so CI calls this file.
set -euo pipefail
npm run test:mobilewright:unit
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$PATH"
serial="$(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" {print $1; exit}')"
test -n "$serial"
# The sign-in proof repeats one test and leaves the other specs out.
if [ "${MW_SIGN_INS:-0}" -gt 0 ]; then
  set -- auth/signin.spec.ts --grep 'signs in with an emailed code' "--repeat-each=$MW_SIGN_INS"
fi
node mobilewright/run.mjs "$serial" "$MW_ARTIFACT_DIR/story68-android-release.apk" \
  "$(cat "$MW_ARTIFACT_DIR/artifact.sha256")" "$@"
