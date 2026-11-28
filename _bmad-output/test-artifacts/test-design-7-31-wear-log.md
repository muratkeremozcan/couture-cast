# CC-7.31 acceptance plan

| ID           | Priority | Acceptance evidence                                                                                                                                                                                                                                              |
| ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.31-DAY     | P0       | Log a mixed look with two owned garments and a catalog piece. Request the same wear twice, including an overlapping saved look. Assert one row per owned garment, then cross midnight in the member's time zone and assert a separate set for the next day. AC1. |
| 7.31-PRIVATE | P0       | Exercise the authenticated API against a migrated database. Verify real inserts and member-scoped reads and undo. A second member's garment stays out of the log, and catalog-only input creates zero rows. AC1, AC2.                                            |
| 7.31-REOPEN  | P0       | Log an owned garment from Today and open a saved look containing it. Reload, check the logged state, undo, and reload again to verify the action is available. A saved look with a different owned garment can be logged from its detail screen. AC1, AC2.       |
| 7.31-NATIVE  | P1       | Exercise the native wear control with a mixed look and persisted state. Check the visible action, confirmed state, and undo through the native test harness. AC1, AC2.                                                                                           |
| 7.31-PURGE   | P0       | Delete a garment that contributed to a logged saved look. The purge clears its daily wear and source rows. The saved look and the other garment's wear remain.                                                                                                   |

TEA owns this plan, the acceptance tests, test review, and CI triage. The builder owns
dependency installation, production code, the story spec, Step 88, the combined diff review
with Codex Security, and publication. Both coordinate access to the shared Git index.

The browser cases use the merged Playwright Utils fixtures and control the browser date and time
zone. GitHub Actions runs the test suites. The completion gate covers every workflow on the
published PR head and includes a retry audit for the test lanes.

[Playwright clock](https://playwright.dev/docs/clock) ·
[Playwright retries](https://playwright.dev/docs/test-retries)
