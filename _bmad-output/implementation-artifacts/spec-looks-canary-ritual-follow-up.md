---
title: Keep current weather in Looks Ideas
type: bugfix
created: '2026-11-29'
status: built
baseline_revision: 0718ff16629386311938b74076bae10fcfec4307
integrated_main: 98b77775e49fe83005340875c137d3b91b00959d
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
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

The Chromium probe opened default Ideas on the production-mode web build from
`deb8b7c2dcba18c9724af975960460945ffaff3f`.
The browser sent the actual SDK request to a separate loopback origin with the synthetic member and GET policy.

| Hold    |  Ready | SDK abort | Upstream close | Browser `requestfailed` |    Settle | CLS |
| ------- | -----: | --------: | -------------: | ----------------------: | --------: | --: |
| Headers | 120 ms | 16,001 ms |      16,023 ms |               16,026 ms | 16,276 ms |   0 |
| Body    | 112 ms | 16,002 ms |      16,014 ms |               16,015 ms | 16,254 ms |   0 |

In both cases the terminal event cleared the tracker and Ideas rendered its mild-and-dry fallback.
The approximately 24-second production lifetime remains unexplained.
[Hosted baseline](https://github.com/muratkeremozcan/couture-cast/actions/runs/46369065099)

## Repair decision

[Ideas](../../apps/web/src/app/components/looks/member-lookbook.tsx) only reads
`ritual.weather.current`. The [Ritual endpoint](../../apps/api/src/modules/personalization/ritual.controller.ts)
also waits for recommendations, commerce and garment presentation before replying.

The witness shows the application deadline, browser transport and tracker working together.
Scope Ideas to the current weather it uses for ranking and visible outfit advice.

The [locations read](../../apps/api/src/modules/location-preferences/location-preferences.controller.ts)
and [keyed weather read](../../apps/api/src/modules/weather/weather.controller.ts) use the default
guardian lock. The full Ritual allows the non-upload dashboard for guardian-pending members.
`GET /api/v1/ritual/weather` uses that same policy and resolves the authenticated member's saved primary location,
with the first saved location as fallback.
The response contains the current temperature and condition from the existing weather query.
Today continues to use the full Ritual contract.

Keep the 16-second deadline across the same-member retry and cancel on unmount or account switch.
Use mild and dry when there is no saved place or forecast. Use the current reading from stale and cached
snapshots. Keep the weather request in the settle count because it can change rendered Ideas.

Given a cold signed-in Looks visit with empty Saved, Ideas renders while its weather read is pending.
Releasing a rainy forecast updates the visible reason and ranking input and lets the canary settle.
Given no saved location or usable forecast, Ideas uses its mild-and-dry fallback.
Given a member switch with a weather read in flight, the retired result cannot change the next member's Ideas.
Given a guardian-pending member, the forecast read follows the same dashboard access policy as Today.

Keep the production synthetic session, GET policy, 25-second canary budget,
2-second quiet window, 0.1 layout limit, and the session and flash checks.
The timeout stays open through the normal production check at the repair revision.

## Review notes

- Ideas starts fallback ranking at its deadline even if the shared session recheck is waiting.
  The expired signal prevents a late forecast retry.
- The weather response rejects extra fields, keeps the null forecast, and documents the 503 from private account verification.
- The witness checks the SDK's full deadline on the browser clock.
  It checks receipt and closure at the upstream server, where the recorded lifetime starts after dispatch.
