# CoutureCast spec: Closet import expansion

Status: proposed for local implementation. Baseline: main at `780832c35` (2026-12-11).
The IDs below are handoff labels, not assigned epic or story numbers.

## Goal

Let a member add clothes they already own without photographing every piece individually.
Support an outfit photo, a product match, and a forwarded order receipt. All three end at
the same review: see the pieces, correct them, choose what to keep, then add them to Closet.
The member decides what counts as owned. An imported item is never public by default.

## What already exists

- [CC-7.28 batch photos](../implementation-artifacts/spec-7-28-add-several-photos-once.md):
  review and save up to five photos, one garment per photo, on web and native.
- [CC-7.29 flat lay](../implementation-artifacts/spec-7-29-several-garments-from-one-flat-lay-photo.md):
  review two to five cutouts from a photo without people; the detector abstains on uncertain inputs.
- [CC-7.26 cutouts](../implementation-artifacts/spec-7-26-clean-garment-cutouts.md) and
  [CC-7.27 tags](../implementation-artifacts/spec-7-27-suggested-tags-that-are-right.md):
  reuse the current image and tagging paths.
- [CC-7.24 photo policy](../implementation-artifacts/spec-7-24-photo-ai-consent-processor-approval.md):
  no external photo processor enabled. Worn-outfit and body/face generation were explicitly
  outside that launch policy. Do not relax the flat-lay rule to implement a new feature.
- Benchmark: [Alta onboarding](https://www.altadaily.com/guide). The scope here does not
  require Alta's providers, retail coverage, scanner, or concierge.

## CI-0: shared import review and save

When a source returns candidates, show a private review with thumbnail (or placeholder),
piece label, category, available brand/color, source, and ownership selection. The member
can correct or remove each candidate and explicitly confirm the kept pieces. Show a price
only if the source supplies one and only if useful to disambiguate a line; never guess one.
Incomplete category uses the existing manual tag or needs-review path. Require a valid
image for the existing photo path; when a receipt has no authorized usable image, offer
adding the member's own photo instead of fabricating a thumbnail or silently dropping the row.

Use an owner-scoped draft, not a new source of truth for garments. Suggested interface:
`sourceKind: outfit_photo | catalog | receipt`, opaque draft/candidate IDs, bounded
editable fields, draft expiry, source-image reference or authorized asset reference, and
per-row state. Confirm takes the selected candidate IDs, edited fields and stable save keys.
The server revalidates ownership, candidate eligibility and current consent at commit.
The server resolves asset references itself; client-supplied URLs or foreign garment IDs
do not establish authorization.

Reuse the existing Closet upload/commit, validation, stewardship, tagging and deletion
logic. Retry only failed or unresolved rows using the same keys; successful rows remain
saved. A retry after a timeout returns the previous item rather than creating a duplicate.
Show possible matches to previously owned items; allow a deliberate second copy.
Do not silently merge by brand, SKU, name, or color. Cancel, expiry, sign-out and account
switch clear previews; consent withdrawal invalidates affected drafts and prevents
further processing. Return private no-store responses and reuse existing access controls.

Before the first real source opens (security review of PRs #366 to #383, 2026-12-26), its story
adds a per-member limit to review and confirm, and decides whether a member's own photo for a piece
needs the check that refuses a photo of a person, as flat lay does. Only the test fixture source
exists today, and production cannot open it.

## CI-1: import pieces from an outfit photo

**First delivery:** a separate Closet Add entry, “From an outfit photo,” on web and native.
Use one selected photo and accept only supported image types, decoded dimensions and
byte limits. For the pilot support one person and two to five visible pieces. Return
usable garment-only crops or abstain on low confidence, heavy occlusion or ambiguous
layers. A photo with one reliable piece may offer that piece or route to single-photo
capture; it must never invent the rest. Present the results through CI-0. Offer a clear
fallback to the existing single, batch or flat-lay import. Do not infer identity, age,
measurements, size, attractiveness or health. No face recognition, identity matching,
body profile, outfit selfie post, or model training from member images.

**Processing:** build a fixture-backed first-party processor interface first. For real
images prefer on-device or first-party processing. Keep original photos ephemeral; do
not put the original, person crop, face, or raw provider payload into the Closet, logs,
analytics or a durable queue. Strip metadata and reject candidate thumbnails that still
contain identifiable face/body imagery; inability to separate cleanly means manual
fallback. Bind preview/commit to the owner, approved source and candidate, with a
short TTL (reuse the flat-lay 15-minute ceiling unless a separate review sets less).
Re-check authorization before processing, before returning previews, and on save.
Late callbacks must not resurrect cancelled or revoked drafts.

**Release gate:** fixture/local development can proceed. Real-image pilot is off by
default and requires explicit scope approval. Proposed initial live scope is consenting
verified adults only. Do not infer adult status from a photo. Keep minors, unknown age
and guardian-pending accounts on existing paths. Any later teen enablement requires a
separate product/privacy decision, applicable guardian authorization and teen assent;
ordinary account consent is insufficient. External processing requires a named approved
processor, purpose/retention terms and a code-reviewed feature-specific policy. An
existing text AI key or silhouette consent does not authorize image processing.

**Feasibility proof:** before choosing an image pipeline, publish a scorecard using
synthetic/licensed adult fixtures with declared expected pieces, including rejection
fixtures. Count reviewable pieces, spurious pieces, correct abstentions and person
leakage separately. Proposed pilot bars: on at least 30 easy labeled photos, >=85% of
expected visible pieces are reviewable and <=5% of returned pieces are spurious;
report the difficult cohort separately. Zero identifiable person imagery in accepted
assets and zero accepted cross-account operations in the release suite. No threshold
tuning against the held-out cohort. Measure p50/p95 on the supported device/runtime;
set the live latency ceiling before enabling. If privacy checks fail, keep disabled.

## CI-2: add a product already owned

Add “Find a product” in Closet Add. Search a first-party curated or approved licensed
catalog by name, brand, or identifier. Start with deterministic fixtures and one real
approved source, not general web scraping. Show source, image, brand and variant where
available. When color or variant is ambiguous, require an explicit choice or correction
before confirmation. Store a stable source/product/variant reference where known and a
member-owned snapshot; losing catalog availability must not delete an owned garment.
If rights permit, store a normalized cached image through existing storage; otherwise
use a licensed image reference or a user photo. No unauthorized image downloads or
hotlinking assumptions. No affiliate redirect, purchases, wishlist, or price tracking.

A paste-link option belongs to this slice only for adapters that explicitly support it.
Accept documented product identifiers or recognized approved domains; unknown links
fall back to search/manual add. Do not fetch arbitrary URLs from members or receipt
HTML. Disable automatic redirect following unless the adapter validates each destination.

## CI-3: forward a receipt, then confirm pieces

Provide individually scoped, revocable forwarding addresses/sessions through an approved
inbound mail provider. Never request mailbox-wide access. The pilot supports one or two
named retailer templates plus an unsupported state, not arbitrary HTML or attachments.
Receive only through authenticated provider delivery; map a verified forwarding address
or an explicit in-app claim to the correct account. A From address, subject, or order
number alone must not authorize a claim. Rotate or disable forwarding without affecting
existing garments. Use signed provider events, bounded payloads and limits, and
idempotent handling of provider retries. Disable forwarding until an owner has approved
provider, data region if applicable, retention/deletion, and account verification design.

Use text or sanitized structured content; no remote images, link-loading, attachment
extraction, or forwarding receipts to a model. Extract the minimum needed: retailer,
product/variant text or approved identifier, and quantity. Ignore addresses, payment
information, customer names and unrelated line items. Deduplicate deliveries and rows
within a receipt (retries), but allow legitimate repeat orders. Map catalog matches
through CI-2; set an unmatched row to “Add photo/details” instead of guessing. Do not
turn all quantities into multiple garments without confirmation. Returns/cancellations
are skipped or marked for review, never automatically used to remove items. Give the
member “Review import,” then CI-0. Discard message bodies as soon as normalized and
never retain them as Closet objects. Document and test provider-side retention as
well as application purges; delete unclaimed drafts on expiry. Unsupported mail gets
a generic message without returning private content to an unverified sender.

## Acceptance and verification

| ID    | Given / when                                                                      | Observable outcome                                                                        |
| ----- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| CI-A1 | Two tops and a bottom are separated; the member removes one and edits a category. | Only the two chosen items appear in the member's Closet with the final labels.            |
| CI-A2 | Outfit is ambiguous, includes multiple people, or includes no separable piece.    | No save or identifying preview; existing capture fallback remains available.              |
| CI-A3 | Original contains location metadata and the outfit has a recognizable face.       | Accepted assets contain neither; no raw source survives normal completion or expiry.      |
| CI-A4 | Consent is revoked or account switched during review or processing.               | No late content or save; a different account cannot read, confirm or delete the draft.    |
| CI-A5 | Product query returns two colors and source later delists the chosen variant.     | The choice is explicit; the already saved owned record remains.                           |
| CI-A6 | Signed receipt fixture is redelivered, with one matched and one unmatched line.   | One draft; no auto-add; matched line can import; unmatched line requests a photo/details. |
| CI-A7 | Inbound receipt is unsupported, unclaimed, misrouted or oversized.                | No draft in another account; safe failure/expiry; no PII in logs or diagnostic output.    |
| CI-A8 | One row commits and another times out, then the member retries.                   | First row stays saved; second resolves once; no duplicate after relaunch.                 |
| CI-A9 | Feature flags are off or the member is ineligible.                                | No new processing; current single/batch/flat-lay flows still work.                        |

Use fixture-only unit tests for image decisions, receipt normalization and dedupe;
API integration/contract tests for ownership, expiry, provider event rejection and
idempotent saves; web/native component tests for confirm/partial failure; Playwright
and Maestro for one critical import and cancel/retry path per supported platform.
Assert no provider calls in CI. Include spoken labels, focus restore, keyboard path,
accessible errors, and locale strings with parity across surfaces.

## Build order and handoff

1. CI-0 review contract + fixture adapter; prove both clients against the existing save path.
2. CI-1 worn-photo spike and separately gated implementation. Do not modify the existing
   flat-lay person check.
3. CI-2 curated product search and confirm. Begin independently after CI-0 contract freezes.
4. CI-3 receipt fixtures + review; real mail waits for CI-2 matching and provider approval.
   The local parser work can run in parallel once normalized row fields are agreed.

Start from `packages/api-client/src/contracts/http/flat-lay.ts`,
`apps/api/src/modules/wardrobe/flat-lay.service.ts`,
`apps/api/src/modules/photo-ai/`, and the web/native `garment-capture-modal.tsx`
and `garment-photo-batch.tsx`. Verify the named seams on current main. Keep new source
adapters behind separate default-off flags. Report taps and time to first confirmed owned
item, import save outcomes and duplicate rates in non-identifying aggregates only.
No production data, real mail setup, deployment, or public enablement is part of this handoff.
