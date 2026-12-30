# Epic 10 coordination log

Updated: 2026-12-29: started.

This is the resume point for the Mobilewright migration. Read it after the
[plan](../planning-artifacts/mobilewright-migration-plan.md). The coordinator updates it at each merge.

## State

| Work                        | Branch                             | PR  | State    | Evidence                                               |
| --------------------------- | ---------------------------------- | --- | -------- | ------------------------------------------------------ |
| Pilot                       | `test/mobilewright-android-poc`    | 390 | merged   | [decision](../test-artifacts/mobilewright/decision.md) |
| Maestro out of automatic CI | `docs/mobilewright-migration-plan` |     | building |                                                        |

Next: open that pull request, then start CC-10.1 and CC-10.2, each in its own worktree.

## Standing decisions

- Murat, 2026-12-29: Maestro CI jobs are off during the migration and probably after it. The files stay.
- The three owner decisions in section 12 of the plan use their defaults until Murat says otherwise.
- The coordinator may merge when only the Vercel jobs and the gate they turn red are failing and no
  comment is open. The Vercel account is paused. Any other red check blocks the merge.

## Open questions

None.
