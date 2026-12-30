# Mobilewright experiment protocol

Frozen on 2026-12-29 before scoring. Source revision `e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51`.
The [inventory](flow-inventory.md) defines the existing coverage.

## Feasibility comes first

Use the Story 6.8 isolated database, Redis, synthetic identity, local API, owned Auth proxy
and real local Supabase verification. The [nightly failure](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474/job/160804268803)
was in the debug client before the release upgrade. Keep that path distinct from fresh release login.
The proxy generates the code for this case. Mailpit belongs to guest conversion.

B and C must both start signed out on the same dedicated Pixel 6 API 36 emulator, same
non-debuggable APK bytes, cleared storage, en-US, same animations and permissions.
Use the Story 6.8 loopback release profile. Record ABI and SHA-256. No session injection.
Check the address, code-sent message, fresh code in its field, preference controls,
successful verification and a new login for the mapped synthetic account at the backend.
Measure input and note keyboard/focus observations without recording field contents.
Keep raw authentication diagnostics private. Clean up the device, accounts, storage,
database and Redis even after failure. Treat incomplete cleanup as failure.

Run the first working test and protocol through independent review before spending CI minutes.
All local development and diagnostic runs are unscored. Block expansion if parity fails.
Next prove Home to Profile, then 7.5-MAE-001 including the seeded shoes, back, photo,
category, Style this piece, Cotton to Wool, durable Wool after restart, Cotton restoration,
backend reads, return to wardrobe and screenshot evidence. The stock Story 6.8 seed has
three accessories. Prepare the matching shoes fixture before that test.

## Scoring after qualification

- A uses the existing Maestro and Expo Go member workflow. Exclude real sign-in from A where
  there is no equivalent. Report debug-client sign-in separately. Compare A/C operational cost.
- B uses Maestro, C uses Mobilewright. Pair only identical standalone artifact, backend seed,
  clean account state, OS, locale, permission state, screen and time budget. Alternate order
  ABC/CBA by pair. Use one worker and verify exact case lists. Disable whole-test retries,
  including the separate native driver recovery. Track diagnostic repeats separately.
- Run Android first, then iOS simulator B/C. Keep API 34 medium phone for the PR baseline
  and API 36 Pixel 6 for the historical native case. Compare within each profile.
  Run three batches of ten per applicable case and arm across at least two CI allocations,
  one cold boot per batch minimum. Check feasibility after ten. Extend rare sign-in failures
  to 100 attempts per arm if necessary. Preserve all failures and explain exclusions.
- For each unchanged test require both a pass and a deliberately broken product outcome
  failing at the intended assertion. Verify wrong app, empty discovery, duplicate or partial
  report, missing artifact, setup abort, timeout, disabled assertion and cleanup failures.
  A reviewer reruns positive and negative controls. Check isolation before parallelism.
- Record append-only JSONL and derive CSV and Markdown per case/platform/arm. Include
  provenance, device hash, runner, batch, order, worker, shard, cold state, UTC interval,
  build/install/boot/backend/seed/launch/UI/teardown times, assertion IDs, last action,
  failure step/class, cleanup, evidence, queue and job times, and separately linked repeats.
  Report first-attempt completion including setup, conditional UI success, confirmed
  non-product failures, unknowns, cancellations and unstarted cases. Include Wilson 95%
  intervals, paired discordances, cold/warm p50 and p95, aggregate runner minutes including
  builds and recovery, and evidence completeness. Zero failures in 30 leaves an 11.4% upper bound.

## Changes made before scoring, 2026-12-29

The unscored [CI pair](https://github.com/muratkeremozcan/couture-cast/actions/runs/52607774379) passed.
Maestro needed 406 s of its 420 s limit there, and its sign-in took 318 s against a 240 s
sign-in limit. Both tools now get 20 minutes for the member journey and 15 for sign-in.
Mobilewright keeps its tighter 390 s and 210 s test timeouts.
Member runs are 6 batches of 5 pairs, still 30 per tool, for more cold boots.
Sign-in goes straight to 100 per tool, as 10 batches of 10 pairs.

## Decision rules

Require every mapped assertion, identity, cleanup and negative control on both platforms.
C must reach 95% first-attempt completion on each platform, with zero critical flow
regressions, at least 50% fewer confirmed non-product failures relative to B when measurable
and no offsetting increase in unknowns. Require C runner minutes at most 110% of A and
p95 operational wall time at most A. Target 20% improvement in either metric.
Require complete failure evidence for every failure, including reason or unknown, action,
logs, exit and screen/tree or explicit capture failure. Prove local Mac and CI portability,
no driver leak, and less maintenance by measured steps and code. Include a representative
full-suite shard. Sparse failures at 100 require expanded operational evidence and owner review.

Retain Maestro on any unmet gate. After a go decision, migrate in slices with a crosswalk,
keep visual, OS and native-only evidence, verify rollback and complete ten full-equivalent
shadow runs on distinct revisions or allocations before proposing any required gate change.
