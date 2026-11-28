# CC-7.34 acceptance plan

The highest risks are losing checked items between devices and exposing private trip or
wardrobe data. The HTTP suite uses the real Nest routes and an isolated migrated database to
exercise both. Web and native tests verify the checklist users see and the writes they make.

| ID            | Priority | Acceptance evidence                                                                                                                                                                                                                                                                                               |
| ------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.34-ITEMS    | P0       | Assign two saved looks with a repeated item and distinct items. Assert that each stable ID appears once per source. Include matching titles or overlapping IDs across sources to prove that labels and positions do not determine identity. Verify owned items and catalog suggestions have distinct labels. AC1. |
| 7.34-SAVE     | P0       | Check two items concurrently from separate HTTP clients. Verify both checks and their revisions from a fresh client. Issue two writes from the same revision and verify that one gets 409 and the accepted change persists. AC2.                                                                                  |
| 7.34-CHANGE   | P0       | Replace a day's look. Verify that shared item state survives, removed items disappear, and new items start unchecked. Reject writes to removed items. Restore the original look and verify that the same trip restores its earlier checks. AC1, AC2.                                                              |
| 7.34-PRIVATE  | P0       | Verify the trip owner, Planner entitlement and current guardian consent on reads and writes. Exercise isolation between two trips and two members. Assert private, no-store responses and verify that request telemetry excludes identifiers and checklist values. AC2.                                           |
| 7.34-WEB      | P0       | Open a trip through Looks > Plan at phone width. Verify visible source labels and checkbox state. Check an item, confirm the write, reload, reopen and verify the state returned by a fresh request. AC1, AC2.                                                                                                    |
| 7.34-NATIVE   | P1       | Use the existing Trips screen harness to pack and reopen a trip. Check accessible checkbox state and verify a failed write preserves the last confirmed state. AC1, AC2.                                                                                                                                          |
| 7.34-CONTRACT | P1       | Exercise request and response shapes through the existing typed client and Pact consumer/provider harness. AC1, AC2.                                                                                                                                                                                              |

TEA owns this plan, the acceptance tests, test review and CI repair. The builder owns dependency
installation, product code, the story spec, Step 91 and PR publication. Both coordinate access
to the shared Git index.

Register browser intercepts before navigation and wait for observable UI state or a specific
response. Use the existing Playwright Utils and Pact.js Utils harnesses. GitHub Actions runs
the suites. Verify every workflow on the PR head and inspect retry evidence before handoff.

`GET` and `PUT /api/v1/commerce/premium/trips/:tripId/packing` return the current checklist.
The write body carries `kind`, `itemId`, `checked` and `revision`. The packing table and both
HTTP operations share the itinerary's owner and access rules.

[Playwright network interception](https://playwright.dev/docs/network) ·
[Playwright retries](https://playwright.dev/docs/test-retries) ·
[GitHub Actions workflow history](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-workflow-run-history)
