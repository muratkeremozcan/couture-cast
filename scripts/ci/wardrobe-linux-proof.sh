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

cleanup() {
  # These resources belong to this single job on a fresh, disposable runner.
  timeout 35s docker stop -t 30 "$worker" >/dev/null 2>&1 || true
  timeout 10s docker logs "$worker" 2>&1 |
    grep -E 'wardrobe_worker_ready|worker_ready|Dedicated wardrobe worker started|Shutting down dedicated wardrobe worker|stop signal' \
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
for file in vision.onnx vision.data prompts.f32; do
  docker cp "$extractor:/app/apps/api/models/fashion-clip-int8/$file" "$artifact/$file"
done
docker rm "$extractor" >/dev/null
sha256sum "$artifact"/* > "$evidence/int8-checksums.txt"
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
docker run -d --name "$worker" --network host --memory=512m --memory-swap=512m \
  -e DATABASE_URL -e REDIS_URL -e SUPABASE_URL -e SUPABASE_SERVICE_ROLE_KEY \
  -e ANALYTICS_ID_SECRET -e GARMENT_TAGGING_ENGINE=fashion-clip \
  -e WARDROBE_MAINTENANCE_ENABLED=true "$image"

deadline=$((SECONDS + 60))
while :; do
  events=$(timeout 5s docker logs "$worker" 2>&1)
  if [[ $events == *'Dedicated wardrobe worker started'* ]]; then break; fi
  [[ $SECONDS -lt $deadline ]]
  [[ $(timeout 5s docker inspect --format '{{.State.Running}}' "$worker") == true ]]
  sleep 1
done
grep -E '"event":"worker_ready".*"variant":"int8"' <<< "$events"
grep -F 'wardrobe_worker_ready' <<< "$events"
timeout --kill-after=5s 60s node scripts/ci/wardrobe-proof-garments.cjs > "$evidence/garments.json"

inspect=$(timeout 5s docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}} {{.State.OOMKilled}} {{.RestartCount}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidMode}}' "$worker")
printf 'Container/image/running/oom/restarts/limit/swap/pid-mode %s\n' "$inspect" | tee "$evidence/memory.txt"
read -r _ _ running oom restarts limit swap pid_mode <<< "$inspect"
[[ $running == true && $oom == false && $restarts == 0 && $limit == 536870912 && $swap == 536870912 ]]
[[ -z $pid_mode || $pid_mode == private ]]

timeout 5s docker exec -i "$worker" sh -eu -s <<'LINUX' | tee -a "$evidence/memory.txt"
cd /sys/fs/cgroup
test "$(cat memory.max)" = 536870912
test "$(cat memory.swap.max)" = 0
printf 'cgroup_current_bytes %s\n' "$(cat memory.current)"
printf 'cgroup_peak_bytes %s\n' "$(cat memory.peak)"
cat memory.events
test "$(awk '$1 == "oom" {print $2}' memory.events)" = 0
test "$(awk '$1 == "oom_kill" {print $2}' memory.events)" = 0

total_bytes=0
worker=0
init=0
while IFS= read -r pid; do
  if [ "$pid" = "$$" ]; then continue; fi
  read -r name < "/proc/$pid/comm"
  case "$name" in
    node) worker=$((worker + 1));;
    tini) init=$((init + 1));;
    *) echo "Unexpected proof process $pid ($name)" >&2; exit 1;;
  esac
  hwm_kib=$(awk '$1 == "VmHWM:" {print $2}' "/proc/$pid/status")
  test -n "$hwm_kib"
  hwm_bytes=$((hwm_kib * 1024))
  printf 'pid %s %s peak_rss_bytes %s\n' "$pid" "$name" "$hwm_bytes"
  total_bytes=$((total_bytes + hwm_bytes))
done < cgroup.procs
test "$worker" -eq 1
test "$init" -eq 1
printf 'lifetime_peak_rss_upper_bound_bytes %s\n' "$total_bytes"
test "$total_bytes" -lt 300000000
LINUX

timeout 35s docker stop -t 30 "$worker"
[[ $(docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}}' "$worker") == '0 false 0' ]]
