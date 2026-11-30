# Signed-in Looks ritual settle witness

Base `0718ff16629386311938b74076bae10fcfec4307` (PR #326).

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
   retains the request, correct request lifecycle bookkeeping. If both complete
   and the production symptom still cannot be reproduced, keep the app and filter
   intact while investigating the build-equivalent production transport through
   already-authorized telemetry.
4. For the proposed weather-only read, prove saved primary location selection and
   the first-saved fallback. Use fresh, cached and stale rainy forecasts to confirm
   the same weather reason and ranking input as Ritual. Verify that unavailable
   weather, an empty location list and a deadline reach mild-and-dry fallback.
   Hold location lookup and weather separately across an account change. Check
   the weather lookup uses the original member's verified location during that
   member's current scope and that a retired scope cannot launch or commit a read.
5. Keep the weather request in the settle filter. Assert that a held weather read
   can still block settling and that a valid forecast reaches visible Ideas and
   settles successfully. Preserve the 25-second settle budget, two-second quiet
   window, 0.1 CLS cap, existing readiness and signed-out flash checks, and the
   synthetic read-only context. Use the normal merge-triggered run for the repair.
   [Repair proposal](../implementation-artifacts/spec-looks-canary-ritual-follow-up.md)

The production timeout remains open. The proposal needs an isolated transport
witness before an implementation change or merge decision.
