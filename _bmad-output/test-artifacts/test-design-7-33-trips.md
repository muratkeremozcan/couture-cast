# CC-7.33 acceptance plan

| ID            | Priority | Acceptance evidence                                                                                                                                                                                            |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.33-DATES    | P0       | Create one-day and 14-day trips through HTTP. Assert the ordered, inclusive destination-local dates across a daylight-saving change. Reject a 15-day span, reversed dates, and impossible calendar dates. AC1. |
| 7.33-WEATHER  | P0       | Supply forecast data for one destination date between two gaps. Assert that only the matching date shows a forecast and that web and native show “Forecast unavailable” for the gaps. AC2.                     |
| 7.33-SAVE     | P0       | Choose a saved look for a day, replace it, then reopen the trip. Verify one current choice on that day and preserve the adjacent day's choice. AC3.                                                            |
| 7.33-PRIVATE  | P0       | Use two entitled members with separate trips and saved looks. Verify list and detail isolation, denied foreign writes, and denial when assigning another member's look to an owned trip. AC3.                  |
| 7.33-GATE     | P0       | Use the existing Planner entitlement for every trip read and write. Verify direct requests from an unentitled account and the signed-out state, and verify the locked Plan UI does not display trip data. AC4. |
| 7.33-WEB      | P0       | Enter Looks > Plan at phone width. Verify Trips follows the week, create or reopen a trip, choose a look for one date, and reload to confirm the day and choice. AC1, AC2, AC3.                                |
| 7.33-NATIVE   | P1       | Exercise the native Looks Plan route and the date-specific choice through the screen harness. Verify a fresh read on reopen and check that prior trip data clears on account change. AC1, AC2, AC3, AC4.       |
| 7.33-CONTRACT | P1       | Exercise the trip payloads through the existing typed client and HTTP provider harness. AC1, AC2, AC3.                                                                                                         |

TEA owns the plan, tests, test review, and CI triage. The builder owns installation, product
code, the story spec, Step 90, and PR publication. Both coordinate access to the shared Git index.

The look assignment sends `{ date, savedLookId }` in the body of
`PUT /api/v1/commerce/premium/trips/:tripId/days`. Verify the date stays out of the URL,
and verify HTTP logs and OpenTelemetry spans redact the trip ID and query values.

Use an isolated migrated database for HTTP coverage, with deterministic forecast records or a
stub at the weather provider boundary. The browser suite uses the merged Playwright Utils
fixtures and registers intercepts before navigation. The native suite uses the existing screen
harness. CI executes the suites and records workflow results and retries on the final PR head.

[Playwright network interception](https://playwright.dev/docs/network) ·
[Playwright retries](https://playwright.dev/docs/test-retries)
