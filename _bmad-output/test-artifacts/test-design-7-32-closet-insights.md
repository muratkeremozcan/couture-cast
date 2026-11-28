# CC-7.32 acceptance plan

| ID            | Priority | Acceptance evidence                                                                                                                                                                                                                                                                                                                                 |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.32-WINDOW   | P0       | Read the HTTP endpoint against migrated PostgreSQL with a fixed clock and a conflicting device time zone. Verify the earliest included local date, the adjacent excluded date, today, and a future date across the autumn daylight-saving transition. Count two daily wears of one garment once for closet use and twice for the ranking. AC1, AC2. |
| 7.32-PRIVATE  | P0       | Give two members distinct inventories and history. Check the owner-only lists, exclusion of inactive garments, an empty member's null percentage, and denied reads without an eligible session. AC1, AC2.                                                                                                                                           |
| 7.32-UNDO     | P0       | Log a wear through the real write endpoint. Read 100% usage, undo the wear with its receipt, then read 0% with the garment back in Not worn. AC2.                                                                                                                                                                                                   |
| 7.32-WEB      | P0       | Open Today, verify it has no closet statistics, then navigate to Closet. Check the single summary above the grid, open both named sections, and return to Closet. Check “No garments yet” for a zero denominator. AC1, AC2.                                                                                                                         |
| 7.32-NATIVE   | P1       | Use the native screen harness to verify the summary, its route, and the detail lists. Check the empty summary, existing Closet screen budget, and clearing private details on account change. AC1, AC2.                                                                                                                                             |
| 7.32-CONTRACT | P1       | Exercise the real generated web and native clients through the existing Pact consumer/provider harness with a nonempty response. AC1, AC2.                                                                                                                                                                                                          |

TEA owns this plan, the acceptance tests, test review, and CI triage. The builder owns dependency
installation, product code, the story spec, Step 89, and PR publication. Both coordinate access
to the shared Git index.

Client tests cover time-zone and locale forwarding, validation and access errors. The web component
tests cover garment links, retry, focus refresh, and consent denial through the SDK.

Browser cases use the merged Playwright Utils fixtures and register intercepts before navigation.
Native cases use the existing screen fixtures. GitHub Actions provides suite execution evidence.
The final gate covers every applicable workflow on the PR head, including a test retry audit.
The web and Android Closet snapshots remain enabled. Inspect CI screenshots before refreshing
their baselines for the new summary row.

[Playwright network interception](https://playwright.dev/docs/network) ·
[Playwright retries](https://playwright.dev/docs/test-retries)
