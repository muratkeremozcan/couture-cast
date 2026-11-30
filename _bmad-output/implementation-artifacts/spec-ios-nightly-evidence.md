---
title: 'Finish scheduled Share card verification'
type: bugfix
ticket: ''
created: '2026-11-30'
status: built
baseline_revision: '85d2d907ea258ee2b39d3ea1feab175f2a0f5bdb'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval>

## Intent

After Save writes the Community Share card, the native composer returns to the post detail.
The scheduled test needs to use the detail's Back button before it starts the next case.
The iOS accessibility suite also needs the current Today label and a sanitized failure message
when xcresult records an assertion that the console missed.

## Acceptance

- Given a signed-in synthetic member and the owned post, when the real Save completes,
  then the matrix verifies the exact PNG, dismisses the composer, identifies the same detail,
  and uses its Back button before the iOS draft check and the next Today outfit.
- Given an ordinary iOS composer dismissal, when the harness uses generic Cancel,
  then it still requires the returned tab. The Community opener, permission checks,
  immutable export checks, fixture cleanup, and device caps stay in force.
- Given a strict iOS audit assertion failure, when xcresult supplies a known failed test and
  a message, then the job prints at most one sanitized message per failed test and remains red.
- Given an exact published candidate, when its checks finish, then the PR status, isolated
  iOS 18.5 receipt, Android originals device receipt, and scheduled iOS 26.5 status each
  identify the revision and event that produced the evidence.

</frozen-after-approval>

## Implementation notes

Android originals run `46375641230` reached `M-POST M-SAVE` on API32 and API36.
Artifacts `15357312835` and `15357561075` show Back and Make a card for the owned post when
`open-outfit.yaml` failed to tap `tab-home`. On iOS the composer restores the owned detail
after dismissal. The draft journey requires Community's feed controls.

The simulator quiesce change and bounded Latest photo/title opener are already on the base.
The archive comparison identified the Today catalog fix at `7b877df0` and the xcresult
diagnostic at `86260c38`.

The matrix waits for the owned post after dismissing the composer. A single tap on the
shared detail header Back action closes the detail, then the matrix requires the tab bar.
Generic Cancel shares the dismissal and keeps its iOS tab assertion. The scoped exit runs
within the existing flow deadline and uses the existing sharded evidence contract.

## Plan change log

## Review triage log

## Verification

- Use `git diff --check` and targeted syntax and documentation checks locally.
- Use the two red Android device receipts and a synthetic boundary witness for the handoff.
- Use the exact-head PR workflows, one isolated branch iOS 18.5 dispatch and the normal
  Android originals run after merge for device evidence. Keep the scheduled iOS 26.5 receipt
  tied to the revision the cron actually runs.
