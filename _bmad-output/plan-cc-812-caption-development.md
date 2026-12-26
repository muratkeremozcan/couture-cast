---
title: 'CC-8.12 caption development and sealed selector'
type: bugfix
ticket: ''
created: '2026-12-04'
status: done
baseline_revision: '7d44a6d8fe94f4912ca405bd5fca89dd1f60d93f'
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick, codex-security]
review_loop_iteration: 0
context:
  - _bmad-output/planning-artifacts/epics.md
  - apps/api/test/fixtures/community-text-corpus/holdout-gate.md
---

<frozen-after-approval reason="Human-owned intent">

## Intent

Clean wardrobe captions in Spanish, French, Italian and Portuguese can trigger cross-language or
native homograph matches. Reproduce the false holds with independently authored development
captions through the moderation engine, then extend the existing literal contexts to clear the
evidenced uses. Verify that unsafe regression cases remain withheld. Pin the policy and
development inputs before the independent holdout is shared.

The active selector must require the registered seal for each selected locale. The coordinator
releases the new v6-rules cohort after the independent author seals it. Retirements remain binding.
The release run captures each locale's held count, Wilson interval and seal. Readiness uses fresh
measurements for the active input set, including the actual CC-8.11 image gate outcome.

</frozen-after-approval>

## Implementation Notes

The small repair extends existing typed grammar entries and their regenerated pins. Test
captions use the production text policy and moderation engine with a passing image stub. The
independent holdout author works separately and receives no development cases.

### Development freeze, request cc812-development-and-selector generation 1 attempt 1

- Base revision `7d44a6d8fe94f4912ca405bd5fca89dd1f60d93f`.
- Pre-seal input-set SHA-256 `20e7fa8377af931fa512978764c28c5553dbad7649cb38555bf6d3a4003df384`.
- Policy SHA-256 `4db70f80001566a655d4f4ea1feb104b554a97b8dca108327d84f59cbb1800c3`.
- Allow-list SHA-256 `6cde44bd8f14f6d48d2d4753c3c0c39a45c7995f3ea7bd767998e5d934216059`.

Five independently written checks across es, fr, it, pt-BR and pt-PT yielded `review` with
`text_policy_match` on the base development policy and passed on the frozen policy.
All 16 controls withheld.
Across the seven in-sample fixtures, zero of 2,931 gated clean items were held,
zero of 10,640 disallowed items passed, and all nine deliberate-review items withheld.
Both the release evaluator and the readiness generator refused the retired selection.
The ledger has zero eligible versions, and the pre-seal evidence uses only development captions.

The frozen policy changes literal contexts and generated provenance pins.
The 1% text Wilson ceiling, screening severity routing and image thresholds match the base.
CC-8.11's last image result remains 21 of 291 withheld, with a Wilson upper bound of 10.7797%.
CC-8.10 AC4 remains pending a sealed release and fresh measurements.

## Plan Change Log

- 2026-12-26: the owner dropped the independent holdout and the readiness re-run. The development
  slice above is the delivered scope of CC-8.12.

## Review Triage Log

- Patched seal ordering. The selector checks every registration before reading a manifest.
  The evaluator checks canonical paths and bytes for eligible cohort members before screening.
- Patched development isolation. The retired run hashes selected retired files only.
- Patched CI completeness. Each locale retains a seal check that reads back the screened bytes.

## Verification

- Run the development-caption and existing text policy regression suites.
- Run the list pin verifier, the holdout selector tests and the Wilson gate tests.
- Verify that release measurement refuses the retired selection.
- After explicit release, verify the eligible cohort and rerun the caption and readiness
  measurements defined by CC-8.10 AC4.
