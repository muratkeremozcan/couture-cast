#!/usr/bin/env bash
# Learning path Step 121: Expo SDK 57 upgrade.
# Keep each debug APK paired with Metro from its own source revision.
set -euo pipefail

metro_tree=$1
log=$2
shift 2
metro_origin=http://127.0.0.1:8089
workspace=$PWD
harness="$workspace/$CC68_HARNESS_DIR"
if curl --noproxy '*' --silent --max-time 1 --output /dev/null "$metro_origin/status"; then
  echo "::error::Port 8089 already has a Metro server before the owned start." >&2
  exit 1
fi
(
  cd "$metro_tree"
  exec node scripts/run-story68-native.mjs metro --platform android --harness "$harness"
) > "$log" 2>&1 &
metro_pid=$!

trap 'kill "$metro_pid" 2>/dev/null || true; wait "$metro_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

metro_alive() {
  if ! kill -0 "$metro_pid" 2>/dev/null; then
    echo "::error::Owned Metro exited before its Android manifest was ready. See the private log." >&2
    exit 1
  fi
}

# Match the manifest the native journey uses and require a bundle on the same loopback origin.
deadline=$((SECONDS + 120))
while (( SECONDS < deadline )); do
  metro_alive
  if curl --silent --fail --noproxy '*' --connect-timeout 1 --max-time 2 \
    -H 'expo-platform: android' -H 'Accept: application/expo+json,application/json' "$metro_origin" |
    node -e '
      try {
        const { launchAsset } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
        const url = new URL(launchAsset.url)
        if (url.origin === process.argv[1] && url.pathname.endsWith(".bundle")) process.exit(0)
      } catch {}
      process.exit(1)
    ' "$metro_origin"; then
    metro_alive
    "$@"
    exit
  fi
  sleep 1
done
echo "::error::Owned Metro did not serve its Android manifest on port 8089 within 120 seconds." >&2
exit 1
