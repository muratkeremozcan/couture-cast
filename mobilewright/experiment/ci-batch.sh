#!/usr/bin/env bash
# Runs one paired batch inside android-emulator-runner, which executes each line of an inline
# `script` in its own `sh`. One script file keeps variables and `set -e` working.
set -euo pipefail
: "${MW_ARTIFACT_DIR:?}" "${MW_OUT_DIR:?}" "${MW_INPUT_SCOPE:?}" "${MW_INPUT_ARMS:?}"
: "${MW_INPUT_REPEATS:?}" "${MW_BATCH_NUM:?}"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$HOME/.maestro/bin:$PATH"
serial="$(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" {print $1; exit}')"
test -n "$serial"
scored=()
if [ "${MW_INPUT_SCORED:-false}" = "true" ]; then scored=(--scored); fi
mkdir -p "$MW_OUT_DIR/failures"
export MW_FAILURE_DIR="$MW_OUT_DIR/failures"
node mobilewright/experiment/schedule.mjs run \
  --target "$serial" \
  --scope "$MW_INPUT_SCOPE" \
  --artifact "$MW_ARTIFACT_DIR/story68-android-release.apk" \
  --hash "$(cat "$MW_ARTIFACT_DIR/artifact.sha256")" \
  --arms "$MW_INPUT_ARMS" \
  --batches 1 \
  --start-batch "$MW_BATCH_NUM" \
  --repeats "$MW_INPUT_REPEATS" \
  ${scored[@]+"${scored[@]}"} \
  --out-dir "$MW_OUT_DIR"
