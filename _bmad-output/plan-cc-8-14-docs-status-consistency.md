---
title: 'CC-8.14 docs and status consistency'
type: bugfix
ticket: ''
created: '2026-12-04'
status: built
baseline_revision: '70b4da26a2afc36f77c7836fd8c8d4dde35152a5'
route: oneshot
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
---

<frozen-after-approval>

## Intent

Make numbered story and spec statuses agree with the sprint tracker. Restore all 18 Step 37
test cross-links and retain a single complete Step 37. Document the worker startup command,
required settings and environment file precedence, then exercise the documented path.

</frozen-after-approval>

## Implementation Notes

The one-shot route fits the small CI check and mechanical documentation edits.
Use the always-run lint job so documentation-only changes exercise the status gate.
The story spec records the baseline mismatches, the 18 restored links, and independent worker
startup evidence.

## Plan Change Log

## Review Triage Log

- Patched the review status spelling. Build resumes frontmatter `in-review` and the
  status gate compares it to tracker `review`.
- Kept CC-0.12 in progress. Its story and runbook both record the pending Preview
  secret-boundary checks.

## Verification

- Run the status gate against the baseline artifacts, then the corrected artifacts.
- Inject frontmatter and legacy header drift into disposable fixtures and verify both fail.
- Check the workflow condition and all 18 anchors against the deferred-work inventory.
- Run the documented worker command with disposable local environment files.
