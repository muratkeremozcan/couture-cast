#!/usr/bin/env bash
# Learning path Step 115: CI coverage gaps.
# See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
# Story 8.8 AC1: the Story 6.5 Android notification journeys in one strict shell, which the
# emulator action starts (story65-acceptance.yml `android-notifications`). The owned API, Auth
# proxy, community worker and Metro already run; this installs the Story 6.5 client and runs every
# journey through scripts/ci/story65-native-journeys.mjs.
set -euo pipefail
export ANDROID_SERIAL="${ANDROID_SERIAL:-emulator-5554}"
# Device permissions alone do not prove the emulator can use KVM; the report prints first.
accel_status=0
accel_check="$("$ANDROID_HOME/emulator/emulator" -accel-check 2>&1)" || accel_status=$?
printf '%s\n' "$accel_check"
if [ "$accel_status" -ne 0 ]; then
  echo "emulator -accel-check exited $accel_status" >&2
  exit "$accel_status"
fi
grep -q 'KVM .* is installed and usable' <<<"$accel_check"
apk=apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb -s "$ANDROID_SERIAL" install -r "$apk"
# The client must be the Story 6.5 build: its notification fixture answers only this id.
adb -s "$ANDROID_SERIAL" shell pm path com.couturecast.story65 | grep -q '^package:' || {
  echo 'The installed client is not com.couturecast.story65' >&2
  exit 2
}
node scripts/ci/story65-native-journeys.mjs journeys --platform android --device "$ANDROID_SERIAL"
