# Signed-in Looks ritual settle witness

Base `0718ff16629386311938b74076bae10fcfec4307` (PR #326).

Step 98 starts from pinned main `98b77775e49fe83005340875c137d3b91b00959d`
(PR #327). [Learning path Step 98](../project-knowledge/learning-path-step-by-step.md#step-98-keep-weather-in-looks-ideas-without-the-full-ritual)

## Production witness

The normal synthetic run tested the merge SHA after both deployment health checks accepted
the build-equivalent Outfit deployment. Signed-out Looks passed at CLS 0. Member Looks
reached readiness in under 500 ms on all three attempts, recorded zero layout shifts and
timed out with one pending request. All three failure attachments used the five allowed
fields. The shard passed its artifact secret scan and retained no raw captures.
[Normal Prod E2E](https://github.com/muratkeremozcan/couture-cast/actions/runs/46355396313)
[Synthetic shard report](https://github.com/muratkeremozcan/couture-cast/actions/runs/46355396313/artifacts/15348768812)

| Attempt | Member ready | Estimated request onset | Pending age | Final settle sample | Fixed family |
| ------- | -----------: | ----------------------: | ----------: | ------------------: | ------------ |
| 0       |       461 ms |                1,167 ms |   24,269 ms |           25,282 ms | `ritual`     |
| 1       |       496 ms |                1,084 ms |   24,381 ms |           25,316 ms | `ritual`     |
| 2       |       451 ms |                1,086 ms |   24,440 ms |           25,378 ms | `ritual`     |

Onset is the failure meter's page time minus the request age sampled just before the
failure read. Member Home passed on attempt 0 in 3,340 ms, providing a same-run
comparison for a different consumer of the ritual family.

## Transport and weather witnesses

Keep the ritual family in the settle filter. On a cold empty member Looks visit,
Ideas can be ready before its weather read completes. The member lookbook uses
the ritual forecast to choose weather-sensitive recommendations. Its web client
already passes a 16-second deadline signal into the generated request. The
production data identifies the blocking family. The browser witness below
distinguishes a live request from a tracker entry left after browser cancellation.
[Member lookbook](../../apps/web/src/app/components/looks/member-lookbook.tsx)
[Web ritual client](../../apps/web/src/lib/ritual.ts)
[Request deadline](../../packages/api-client/src/request-deadline.ts)

1. In the existing isolated shell browser lane, enter `/looks` as a synthetic
   stored-session member with empty Saved lists. Take the default Ideas path.
   Hold the real request's upstream response through the read-only context until
   the browser cancels or the existing 25-second settle budget expires. Use a
   loopback response or an approved preview fixture where the browser request
   has actually been sent. A handler that merely pauses the intercepted route
   cannot establish an upstream cancellation.
2. Record only the elapsed times for readiness, the deadline signal, the browser's
   terminal request event, and the tracker reaching zero, with the fixed family.
   Check the mild-and-dry fallback and retained member UI. The browser should
   finish or fail the tracked request before settle expires.
   [Playwright request lifecycle](https://playwright.dev/docs/api/class-request)
3. Use the first missing event to scope the repair. If the deadline signal reaches
   the browser but transport stays alive, repair signal or cancellation propagation
   on the Looks ritual path. If the browser emits a terminal event and the tracker
   retains the request, correct request lifecycle bookkeeping. The isolated baseline cleared
   both holds at the deadline. Keep the settle filter and use the current-weather read to
   remove Ideas' coupling to full Ritual generation and enrichment. The production operation
   responsible for the past delay remains unknown.
4. For the proposed weather-only read, prove saved primary location selection and
   the first-saved fallback. Use fresh, cached and stale rainy forecasts to confirm
   the same weather reason and ranking input as Ritual. Verify that unavailable
   weather, an empty location list and a deadline reach mild-and-dry fallback.
   The current-weather GET selects the place and reads its forecast inside the authenticated
   server scope. Check that a retired client scope cannot publish a result. A same-member
   credential retry shares the original deadline. [Session retry tests](../../apps/web/src/lib/use-web-session.test.tsx)
5. Keep the weather request in the settle filter. Assert that a held weather read
   can still block settling and that a valid forecast reaches visible Ideas and
   settles successfully. Preserve the 25-second settle budget, two-second quiet
   window, 0.1 CLS cap, existing readiness and signed-out flash checks, and the
   synthetic read-only context. Use the normal merge-triggered run for the repair.
   [Repair proposal](../implementation-artifacts/spec-looks-canary-ritual-follow-up.md)

The production timeout remains open until the normal merge-triggered production check passes.

## Step 98 acceptance

- [98-E2E-001](../../playwright/tests/looks-transport-deadline.spec.ts) enters default Ideas
  with a stored synthetic session and empty Saved lists. The SDK GET reaches a loopback socket and
  holds before headers or during a partial JSON body. The test requires the SDK signal around 16
  seconds, upstream close, browser `requestfailed`, and the original tracker at zero. It checks the
  member view, mild-and-dry fallback, 25-second limit, two-second quiet window, 0.1 CLS cap, and
  signed-out flash guard.
- [98-E2E-002](../../playwright/tests/signed-in-shell-layout-shift.spec.ts) holds a rainy forecast
  for a member and a teen with pending guardian consent. After the quiet window, the fixed
  `weather` family still blocks settling. Release changes the visible weather reason and ranked
  look. The full Ritual GET stays absent and the same settlement, session, and CLS checks pass.
- [98-API-001](../../apps/api/src/modules/personalization/ritual.controller.spec.ts) compares
  current weather with Ritual for fresh, cached, and stale observations. It checks primary and
  first-saved selection, pending guardian access, no forecast without saved places or weather,
  and authenticated ownership when query parameters name a foreign member or place.
- [98-WEB-001](../../apps/web/src/app/components/looks/member-lookbook.test.tsx) switches
  synthetic accounts during the forecast. The retired request is cancelled and its eventual
  result cannot replace the next member's visible reason or ranking.
- [98-WEB-002](../../apps/web/src/app/components/looks/member-lookbook.test.tsx) parks a
  same-member credential recheck after a denied forecast read. Ideas ranks the mild-and-dry
  fallback at the original 16-second deadline. A late recheck cannot restart the read.

Hosted baseline `bb7bfcb77e38e95a02908f46ea103f8f729e3c6e` runs the actual Ideas Ritual GET
in both hold phases. It moves capture settings to file scope after Playwright discovery rejected
the first baseline. The repair reuses the witness on the weather GET. The browser authenticates
with the synthetic bearer and uses GET for the loopback request. The fixture disables trace,
screenshot, and video capture. The attachment contains only fixed classes, lifecycle states,
counts, and timings. [Exact hosted baseline](https://github.com/muratkeremozcan/couture-cast/actions/runs/46369065099)

The builder's isolated Chromium probe used the `deb8b7c2` Next build and both holds.
Both attempts recorded `requestfailed`, tracker count zero, CLS 0, mild fallback, and no
signed-out content. Times below are in milliseconds. The hosted run verifies the checked-in test.

| Hold    | Ideas ready | SDK abort | Upstream close | Browser failure | Settle |
| ------- | ----------: | --------: | -------------: | --------------: | -----: |
| Headers |         120 |    16,001 |         16,023 |          16,026 | 16,276 |
| Body    |         112 |    16,002 |         16,014 |          16,015 | 16,254 |

The normal production canary continues to use the existing synthetic context with its GET
policy and original settle filter. [Production shell spec](../../playwright/tests/signed-in-shell-layout-shift.prod.spec.ts)
