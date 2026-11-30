---
title: Diagnose signed-in Looks canary timeouts
type: bugfix
created: '2026-11-29'
status: built
baseline_revision: cccac88a12e45860f9f0b809adff21154d1730a0
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [antigravity, codex-security]
---

<frozen-after-approval reason="Approved scope from the coordinator">

## Intent

The production Looks canary times out with a ready member and one pending API request.
The existing attachment records the request's age, so it cannot identify the route family.
Add a fixed route label for each pending request to the failure attachment.

- Given a ready synthetic member and a held API read, when settling times out,
  then the canary still fails and emits the request count, ages and fixed route labels.
- Given a request with a dynamic path segment or query, when the canary records a failure,
  then the attachment contains only fixed labels and the existing safe timing and readiness fields.
- Given a blocked Looks gate, when the canary waits for readiness, then the failure remains visible.
- Given a successful settle, when the canary completes, then it still checks the member session,
  the absence of signed-out content and the 0.1 layout-shift budget.

The production context keeps the synthetic member, GET policy and existing read-only exception.
The 25-second settle budget and existing quiet window apply to all tracked requests.
The normal merge-triggered production run supplies route evidence.
The underlying timeout stays open until the request is identified and the production check passes.

</frozen-after-approval>

## Implementation notes

The archived diagnostic at `6a1045677733830c6a36ca042ac7cc9f6e189935` already supplies the classifier
and failure-only attachment.
Exact main integration preserves the shell fixture's cutout marker.
The [settle meter](../../playwright/support/helpers/layout-shift-meter.ts) owns the snapshot.
The [classifier](../../playwright/support/helpers/shell-api-routes.ts) supplies the fixed labels.
TEA owns the fixture witnesses and exact CI. The builder owns the Step 96 entry and publication.

## Review triage log

Antigravity and defensive static Codex Security reviewed base
`cccac88a12e45860f9f0b809adff21154d1730a0` through head
`c8cb898a2cc84f40aae3de4e86d352ea7989b985`.
Both reported zero findings. The static review does not establish the production route family.

## Verification

- Run touched-file formatting and lint and check Playwright TypeScript.
- Pin one Antigravity review and the builder's defensive static Codex Security to the same range.
- Check one ready PR at its exact head across all workflows and resolve CodeRabbit findings.
- Read the sanitized attachment from the normal production run after the diagnostics merge.
