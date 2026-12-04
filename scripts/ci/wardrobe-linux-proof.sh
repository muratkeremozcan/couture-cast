#!/usr/bin/env bash
set -euo pipefail

[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux ]]
head=$(git rev-parse HEAD)
[[ $head == "$GITHUB_SHA" ]]
evidence="${RUNNER_TEMP:?}/wardrobe-linux-proof"
artifact="$RUNNER_TEMP/wardrobe-int8-artifact"
snapshot="$RUNNER_TEMP/wardrobe-snapshot-context"
fp32_dir="$PWD/apps/api/.cache/garment-tagging-model"
mkdir "$evidence" "$artifact"
printf 'head %s\nplatform %s\n' "$head" "$(uname -sm)" > "$evidence/image.txt"
suffix="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
image="cc813-proof:$suffix"
worker="cc813-proof-$suffix"
redis="cc813-redis-$suffix"
extractor="cc813-artifacts-$suffix"

worker_started=false
observer_pid=
observer_status=1
observer_stop="$RUNNER_TEMP/wardrobe-memory.stop"
phase_markers="$evidence/memory-phases.tsv"

stop_observer() {
  if [[ -n $observer_pid ]]; then
    touch "$observer_stop"
    observer_status=0
    wait "$observer_pid" || observer_status=$?
    printf 'observer_exit=%s\n' "$observer_status" > "$evidence/memory-observer.txt"
    observer_pid=
  fi
}

sanitize_worker_events() {
  node --input-type=module -e '
    import { createInterface } from "node:readline"
    const launcherErrors = new Set([
      "wardrobe_worker_bootstrap_invalid",
      "wardrobe_worker_start_refused",
      "wardrobe_worker_database_tls_refused",
      "wardrobe_worker_launcher_error",
    ])
    for await (const line of createInterface({ input: process.stdin })) {
      let record
      try { record = JSON.parse(line) } catch { continue }
      if (!record || typeof record !== "object") continue
      if (record.feature === "wardrobe-worker-launcher" && record.level === 50 &&
          launcherErrors.has(record.event)) {
        console.log(record.event)
      } else if (record.feature === "fashion-clip-inference-worker" &&
                 record.event === "worker_ready" && record.variant === "int8") {
        console.log("fashion_clip_int8_ready")
      } else if (record.feature === "wardrobe-worker") {
        if (record.message === "wardrobe_worker_ready") console.log("wardrobe_worker_ready")
        if (typeof record.message === "string" &&
            record.message.startsWith("Dedicated wardrobe worker started, consuming ")) {
          console.log("wardrobe_worker_started")
        }
        if (record.message === "Shutting down dedicated wardrobe worker...") {
          console.log("wardrobe_worker_shutdown")
        }
      }
    }
  '
}

cleanup() {
  stop_observer
  local state running exit_code oom_killed extra
  # Take the pre-stop state. A cleanup stop must not masquerade as the startup exit.
  if [[ $worker_started == false ]] &&
    state=$(timeout 5s docker inspect --format '{{.State.Running}} {{.State.ExitCode}} {{.State.OOMKilled}}' "$worker" 2>/dev/null); then
    read -r running exit_code oom_killed extra <<< "$state"
    if [[ $running =~ ^(true|false)$ && $exit_code =~ ^[0-9]+$ &&
          $oom_killed =~ ^(true|false)$ && -z $extra ]]; then
      printf 'running=%s\nexit_code=%s\noom_killed=%s\n' "$running" "$exit_code" "$oom_killed" \
        > "$evidence/worker-startup-state.txt"
    fi
  fi
  # These resources belong to this single job on a fresh, disposable runner.
  timeout 35s docker stop -t 30 "$worker" >/dev/null 2>&1 || true
  timeout 10s docker logs "$worker" 2>&1 | sanitize_worker_events \
    > "$evidence/worker-events.log" || true
  timeout 10s docker stop -t 5 "$redis" >/dev/null 2>&1 || true
  timeout 10s docker rm "$worker" "$extractor" >/dev/null 2>&1 || true
}
trap cleanup EXIT

mkdir -p "$snapshot/snapshot/onnx"
for file in onnx/model.onnx config.json tokenizer.json tokenizer_config.json preprocessor_config.json; do
  ln "$fp32_dir/$file" "$snapshot/snapshot/$file" ||
    cp "$fp32_dir/$file" "$snapshot/snapshot/$file"
done
docker build -f apps/api/Dockerfile.wardrobe-worker --build-arg "COMMIT_SHA=$head" \
  --build-context "fashionclip-snapshot=$snapshot" -t "$image" .
docker image inspect --format 'image {{.Id}} {{.Os}}/{{.Architecture}}' "$image" >> "$evidence/image.txt"
docker create --name "$extractor" "$image" >/dev/null
docker cp "$extractor:/app/apps/api/models/fashion-clip-int8/." "$artifact/"
docker rm "$extractor" >/dev/null
node -e '
  const { deepStrictEqual } = require("node:assert/strict")
  const { readdirSync } = require("node:fs")
  const { files } = require("./apps/api/model-manifests/fashion-clip-int8.json")
  deepStrictEqual(readdirSync(process.argv[1]).sort(), Object.keys(files).sort())
  for (const [name, sha] of Object.entries(files)) console.log(sha + "  " + name)
' "$artifact" > "$evidence/int8-checksums.txt"
(cd "$artifact" && sha256sum --check "$evidence/int8-checksums.txt")
sha256sum "$fp32_dir/onnx/model.onnx" > "$evidence/fp32-checksum.txt"

run_smoke() {
  local variant=$1 model=$2
  (
    cd apps/api
    RUN_GARMENT_TAGGING_SMOKE=true GARMENT_TAGGING_SMOKE_RECEIPT=true \
      GARMENT_TAGGING_SMOKE_VARIANT="$variant" GARMENT_TAGGING_MODEL_DIR="$model" \
      NODE_OPTIONS=--conditions=development ../../node_modules/.bin/vitest run \
      src/modules/wardrobe/garment-tagging.smoke.spec.ts --maxWorkers=1 \
      --reporter=default --reporter=json --outputFile.json="$evidence/$variant-vitest.json"
  ) > "$evidence/$variant-smoke.log" 2>&1
}
fp32_status=0
int8_status=0
run_smoke fp32 "$fp32_dir" || fp32_status=$?
run_smoke int8 "$artifact" || int8_status=$?
printf 'fp32=%s int8=%s\n' "$fp32_status" "$int8_status" | tee "$evidence/smoke-exits.txt"
[[ $fp32_status == 0 && $int8_status == 0 ]]
python3 scripts/ci/wardrobe-proof-smoke.py \
  "$evidence/fp32-smoke.log" "$evidence/fp32-vitest.json" \
  "$evidence/int8-smoke.log" "$evidence/int8-vitest.json" > "$evidence/model-comparison.json"

export DATABASE_URL="${LOCAL_DATABASE_URL:?missing CI Supabase database}"
export DIRECT_URL="$DATABASE_URL"
export REDIS_URL=redis://127.0.0.1:26379
export SUPABASE_URL="${SUPABASE_LOCAL_API_URL:?missing CI Supabase storage URL}"
export ANALYTICS_ID_SECRET
ANALYTICS_ID_SECRET=$(openssl rand -hex 32)
export CC813_DISPOSABLE_PROOF_STACK=true
node scripts/ci/wardrobe-proof-garments.cjs --check-env
timeout 240s node scripts/prisma-migrate-deploy.mjs
docker run -d --rm --name "$redis" -p 127.0.0.1:26379:6379 redis:7-alpine
printf 'unix_ms\tphase\n%s\tstartup_requested\n' "$(date +%s%3N)" > "$phase_markers"
docker run -d --name "$worker" --network host --memory=512m --memory-swap=512m \
  -e DATABASE_URL -e REDIS_URL -e SUPABASE_URL -e SUPABASE_SERVICE_ROLE_KEY \
  -e ANALYTICS_ID_SECRET -e GARMENT_TAGGING_ENGINE=fashion-clip \
  -e WARDROBE_MAINTENANCE_ENABLED=true "$image"

init_pid=$(timeout 5s docker inspect --format '{{.State.Pid}}' "$worker")
[[ $init_pid =~ ^[1-9][0-9]*$ ]]
printf 'unix_ms\trss_bytes\thwm_bytes\trss_anon_bytes\trss_file_bytes\tcgroup_current_bytes\n' \
  > "$evidence/memory-samples.tsv"
# Host root reads the container UID's procfs without adding a process to its cgroup.
timeout 140s sudo -n python3 scripts/ci/wardrobe-proof-memory.py "$init_pid" "$observer_stop" \
  >> "$evidence/memory-samples.tsv" &
observer_pid=$!

deadline=$((SECONDS + 60))
while :; do
  events=$(timeout 5s docker logs "$worker" 2>&1 | sanitize_worker_events)
  if grep -qxF 'wardrobe_worker_started' <<< "$events"; then break; fi
  [[ $SECONDS -lt $deadline ]]
  [[ $(timeout 5s docker inspect --format '{{.State.Running}}' "$worker") == true ]]
  sleep 1
done
grep -xF 'fashion_clip_int8_ready' <<< "$events"
grep -xF 'wardrobe_worker_ready' <<< "$events"
worker_started=true
printf '%s\tready_observed\n' "$(date +%s%3N)" >> "$phase_markers"
CC813_MEMORY_PHASES="$phase_markers" \
  timeout --kill-after=5s 60s node scripts/ci/wardrobe-proof-garments.cjs > "$evidence/garments.json"
stop_observer

inspect=$(timeout 5s docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}} {{.State.OOMKilled}} {{.RestartCount}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidMode}}' "$worker")
printf 'Container/image/running/oom/restarts/limit/swap/pid-mode %s\n' "$inspect" | tee "$evidence/memory.txt"
read -r _ _ running oom restarts limit swap pid_mode <<< "$inspect"
[[ $running == true && $oom == false && $restarts == 0 && $limit == 536870912 && $swap == 536870912 ]]
[[ -z $pid_mode || $pid_mode == private ]]

timeout 5s docker exec -i "$worker" sh -eu -s -- /sys/fs/cgroup /proc <<'LINUX' | tee -a "$evidence/memory.txt"
cd "$1"
proc_dir=$2
test "$(cat memory.max)" = 536870912
test "$(cat memory.swap.max)" = 0
printf 'cgroup_current_bytes %s\n' "$(cat memory.current)"
printf 'cgroup_peak_bytes %s\n' "$(cat memory.peak)"
cat memory.events
test "$(awk '$1 == "oom" {print $2}' memory.events)" = 0
test "$(awk '$1 == "oom_kill" {print $2}' memory.events)" = 0

capture_members() {
  members=
  while IFS= read -r pid; do
    if [ "$pid" != "$$" ]; then members="$members $pid"; fi
  done < cgroup.procs
}
process_start() {
  # Strip the PID and parenthesized comm field. starttime is field 22 in procfs.
  awk '{ sub(/^.*\) /, ""); if (NF >= 20) print $20 }' "$proc_dir/$1/stat"
}

capture_members
total_bytes=0
worker_pid=
init_pid=
for pid in $members; do
  start=$(process_start "$pid")
  test -n "$start"
  executable=$(readlink "$proc_dir/$pid/exe")
  case "$executable" in
    /usr/local/bin/node) test -z "$worker_pid"; worker_pid=$pid; name=node;;
    /usr/bin/tini) test -z "$init_pid"; init_pid=$pid; name=tini;;
    *) echo "Unexpected proof executable for PID $pid: $executable" >&2; exit 1;;
  esac
  hwm_kib=$(awk '$1 == "VmHWM:" {print $2}' "$proc_dir/$pid/status")
  test "$hwm_kib" -gt 0
  test "$(process_start "$pid")" = "$start"
  test "$(readlink "$proc_dir/$pid/exe")" = "$executable"
  hwm_bytes=$((hwm_kib * 1024))
  printf 'pid %s %s peak_rss_bytes %s\n' "$pid" "$name" "$hwm_bytes"
  total_bytes=$((total_bytes + hwm_bytes))
done
test -n "$worker_pid"
test "$init_pid" = 1
capture_members
case "$members" in
  " $init_pid $worker_pid"|" $worker_pid $init_pid") ;;
  *) echo "Proof process membership changed during sampling" >&2; exit 1;;
esac
printf 'lifetime_peak_rss_upper_bound_bytes %s\n' "$total_bytes"
test "$total_bytes" -lt 300000000
LINUX

timeout 35s docker stop -t 30 "$worker"
[[ $(docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}}' "$worker") == '0 false 0' ]]
