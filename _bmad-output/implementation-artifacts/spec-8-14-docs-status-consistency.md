---
title: 'Story CC-8.14 docs and status consistency'
type: bugfix
ticket: '8-14-docs-status-consistency'
created: '2026-12-04'
status: in-review
baseline_revision: '70b4da26a2afc36f77c7836fd8c8d4dde35152a5'
---

## Status decision

Keep numbered story and spec status fields and enforce agreement with
[sprint-status.yaml](sprint-status.yaml). BMAD uses frontmatter status to resume work.
The Node test checks every status in numbered implementation artifacts, including legacy
header lines. It matches the stable story number, which supports spec and tracker slugs that
differ. BMAD frontmatter `in-review` matches the tracker's `review` stage.
The lint job runs it on documentation-only changes and reports failure to the PR
quality gate. Top-level `plan-*.md` files track individual build slices and can close while
parent story acceptance remains open.

## Baseline and repair

- Running the new gate on the baseline reported 26 mismatches.
- The two Step 37 sections were byte-identical. The first retains the full content and
  canonical anchor. The 18 test files in the deferred-work inventory now link to it.
- Worker startup and environment precedence are documented in the
  [development guide](../project-knowledge/development-guide.md).
- CC-8.13 is complete. PR #361 merged the head proven in
  [Linux run 47421141965](https://github.com/muratkeremozcan/couture-cast/actions/runs/47421141965/job/145349748696)
  at `9de61a47610289e4e7f380ea2354869afbc21274`, with a 299,446,272-byte
  lifetime peak RSS upper bound.
- PRs #359 and #360 merged partial work. CC-8.11 still needs classifier acceptance,
  CC-8.12 needs a fresh private holdout, and CC-8.10 AC4 needs fresh release evidence.
  CC-8.9 native nightly acceptance and the existing SDK release proof remain open.
- CC-0.12 remains in progress. Its runbook still marks the Preview secret-boundary
  checks as pending.

## Verification

- All 25 status, workflow condition, and coverage shard checks passed locally. Disposable
  frontmatter and legacy header mismatches each failed the status check as expected.
- All 77 existing API environment loader, weather configuration, and telemetry unit tests passed.
- The 18 changed files match the deferred-work inventory. The canonical Step 37 is
  byte-identical to both baseline copies.
- Independent verification ran `TEST_ENV=local npm run start:workers --workspace api`
  with root `.env.local`, disposable Redis 7, a dummy loopback database URL, and
  `COMMUNITY_NSFW_SCREENER=unavailable`. The worker registered its schedulers, logged
  `Workers started for queues`, and exited cleanly on SIGTERM. Removing the selector
  reproduced a startup failure. This smoke check covers process startup and shutdown.
