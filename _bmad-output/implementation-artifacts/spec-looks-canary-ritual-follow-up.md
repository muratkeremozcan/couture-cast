---
title: Diagnose the pending Ritual read in Looks Ideas
type: bugfix
created: '2026-11-29'
status: draft
baseline_revision: 0718ff16629386311938b74076bae10fcfec4307
risk: medium
---

## Production evidence

The normal synthetic Prod E2E run at `0718ff16629386311938b74076bae10fcfec4307` failed
member Looks on all three attempts. The workflow accepted `cccac88a` as the deployed web
and API revision because their build inputs matched the diagnostics merge.

| Attempt | Member ready | Last settle sample | Pending Ritual age |
| ------- | -----------: | -----------------: | -----------------: |
| 1       |     461.2 ms |        25,281.7 ms |          24,269 ms |
| 2       |     495.8 ms |        25,315.5 ms |          24,381 ms |
| 3       |     451.0 ms |        25,377.6 ms |          24,440 ms |

Each failure recorded one pending request labeled `ritual` and zero layout shifts.
Comparing the request age with the browser sample and capture times puts request onset
roughly 0.9 to 1.2 seconds after navigation, after the Looks gate became ready.
The browser and test worker sampled separate clocks, so the onset is an estimate.
[Prod E2E](https://github.com/muratkeremozcan/couture-cast/actions/runs/46355396313) ·
[Sanitized artifact](https://github.com/muratkeremozcan/couture-cast/actions/runs/46355396313/artifacts/15348768812)

## Local witness

The [signed-in shell spec](../../playwright/tests/signed-in-shell-layout-shift.spec.ts)
starts with a stored synthetic session and empty Saved lists. The default Ideas segment
mounts and its real Ritual GET is held by the fixture.

- The member and Ideas render while that read is pending.
- With just the held read in flight, settling times out and emits the fixed `ritual` label.
- Releasing the read lets Looks settle and preserves the 0.1 shift budget and flash checks.

The witness isolates the observed dependency. The fixture holds the read for a controlled
interval, so the witness does not explain why the production request remained pending past
the client's 16-second deadline. Execute it in hosted Chromium when the follow-up has a CI slot.

## Proposed repair

[Ideas](../../apps/web/src/app/components/looks/member-lookbook.tsx) only reads
`ritual.weather.current`. The [Ritual endpoint](../../apps/api/src/modules/personalization/ritual.controller.ts)
also waits for recommendations, commerce and garment presentation before replying.

Resolve the member's saved primary location, falling back to the first saved location as Ritual
does. Use the [existing authenticated weather read](../../apps/api/src/modules/weather/weather.controller.ts)
for that location. Pass the captured bearer and one deadline signal to both calls.
Keep the existing 16-second client deadline, same-member retry, and unmount and account-switch rules.
Preserve the unavailable-location or forecast fallback and the use of stale forecasts.
Keep the weather request in the settle count because its result can change the rendered Ideas.

Prove that the narrowed read produces the same Ideas weather category and ranking input.
Hold the full Ritual endpoint in a cold-load Ideas fixture and confirm Ideas never starts it.
Cover weather success, unavailable weather, and account changes while a read is pending.
Keep a separate check that a dependency affecting rendered Looks content still blocks settling.
Observe transport completion at the existing client deadline in a separate synthetic fixture
to distinguish application cancellation from Playwright request bookkeeping.

Keep the production synthetic session, GET policy, 25-second canary budget,
2-second quiet window, 0.1 layout limit, and the session and flash checks.
The root fix stays open until the cause of the pending request is established and the normal
production check passes at the repair revision.
