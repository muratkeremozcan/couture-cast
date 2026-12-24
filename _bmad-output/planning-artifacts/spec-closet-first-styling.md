# CoutureCast spec: Closet-first styling

Status: proposed for local implementation. Baseline: main at `780832c35` (2026-12-11).
The IDs below are handoff labels, not assigned epic or story numbers.

## Goal

A member can say “Dinner outside Friday, use my black jacket, no heels” or share an
outfit reference and get a wearable look from their closet. They can swap a piece and
save the result as an ordinary CoutureCast look. Explain a shortfall rather than silently
filling it with a product they do not own.

## What already exists

- [CC-7.30 Style this piece](../implementation-artifacts/spec-7-30-style-this-piece-my-own-garments.md):
  pinned owned anchor, closet-first companions, weather policy, and saved-look integration.
  The selector can use catalog pieces when the closet is sparse. Preserve this behavior
  for users of the existing feature.
- [CC-7.23 Look Ideas](../implementation-artifacts/spec-7-23-ai-written-look-ideas.md):
  rules select catalog candidates; the text model ranks and describes them within a bounded
  response. [CC-8.2](../implementation-artifacts/spec-8-2-ai-look-ideas-direct-openai-provider.md)
  changes the text provider, not the feature's closet or photo contract.
- [Epic 7](epics.md#epic-7-product-decisions) deferred virtual try-on. Existing My Form
  and silhouettes are not generated images of the member in an outfit.
- Benchmark: [Alta features](https://www.altadaily.com/blog/alta-main-features)
  (text requests and outfit references), [Alta onboarding](https://www.altadaily.com/guide)
  (separate avatar setup).

## ST-1: ask for a look in plain English

Add one entry under Looks > Ideas, “Style my closet.” Keep the current Ideas, Today,
planner and Style this piece behaviors. Reuse the existing look presentation, swap and
save controls. Show short examples. Allow editing the interpreted constraints and
trying again without re-entering the original request. Use the existing private location,
date and weather data when available; identify unknown forecasts and never fabricate them.
No new location sharing or calendar permission.

**Intent:** parse a bounded request into a validated structure such as occasion, date,
weather preference, style/color, included categories, excluded categories, owned anchors,
and whether to allow examples from the catalog. Distinguish must-have constraints (“use
my black jacket,” “no heels”) from preferences (“prefer blue”). Resolve references
against the member's active, ready Closet inside the existing owner boundary. If two
black jackets match, offer a concrete selector. If no eligible jacket matches, say so
and let the member change the request. Unknown or contradictory instructions surface a
clarification, not a silent guess. Treat any model or image-derived text as untrusted input.

**Selection:** use the shared rule-based wardrobe/weather helpers where they fit.
Return up to three distinct options if available; one complete useful look is a valid
success. Prefer owned items for every slot. Default to owned-only in the new flow;
catalog examples are explicit opt-in per request and labeled on every affected card.
If no complete eligible look is possible, show the best partial with the missing slot
or ask which constraint to relax. Stop rather than substitute a prohibited piece.
Weather safety outranks soft style preferences; if a required item conflicts with a
hard weather constraint, show the conflict and ask. Revalidate every suggested ID and
every swapped/saved item for owner, eligibility and constraints. Never trust a model to
supply a canonical garment ID, weather fact, or ownership label.

**Runtime:** implement structured controls and deterministic fixtures first. If adding a
text interpreter, keep it optional, rate-limited, bounded and feature-flagged; reuse
existing provider conventions for deadlines, quotas, server secrets and policy, without
silently widening the old Look Ideas contract. A parser can propose intent; the
application validates and selects the pieces. Prefer local parsing and closely bounded
server processing. No closet photos, purchase history, account identifiers, exact
location, or raw member inventory to an external provider. Sending free text externally
is a distinct data-use decision; before it is approved, use local parsing/structured
inputs, do not rely on automated redaction to grant permission. On timeout, malformed
result, quota or disablement, keep the member's inputs and offer editable controls.
Replies must not invent product claims or make comments about the member's body.

## ST-2: recreate the vibe of a reference photo

Allow one user-selected image in the same “Style my closet” flow. The requested output
is a look made from their wardrobe, not an image of them, not exact visual identity
matching, and not a shopping list. Accept upload/camera roll only; no scraping a
social post or fetching a link. Use clothing signals only: visible slots, colors,
patterns, layering and formality. Show editable chips before generation. No obligation
to match an exact logo, brand, fabric, pose or silhouette. No inference about the
person, face, size, age, gender, health, skin tone or identity. If image quality or
occlusion prevents a useful interpretation, keep the text/structured route available
without guessing.

**Execution:** use a first-party or on-device reference-to-intent adapter with a fixture
implementation first; do not pass image bytes to the existing text Look Ideas provider.
Process a short-lived, metadata-stripped copy. Clear on cancel, expiry, account change
and revocation; do not retain the input, a face or body crop, or inferred descriptors
for reuse, model training or telemetry. ST-2 does not require CI-1 to ship; share only
validated apparel signals and explicitly approved transient media plumbing. The CI-1
decision to save isolated garments does not authorize a reference photo to become a
Closet item. Never auto-add imported items from this flow.

**Release gate:** off by default; fixture-only until approval of source categories,
processor, data and purge policy, and explicit feature consent. Proposed initial live
scope: imagery with no identifiable person, verified consenting adults only. Keep
person-containing input and minors unavailable unless a separate review approves a
specific scope and gates it. If consent or the processor is unavailable, use text
without sending an image anywhere. A signed-in session, adult account, or My Form
photo does not confer ST-2 consent.

## ST-3: virtual try-on is a separate decision

Do not bundle try-on with ST-1/ST-2. If the owner later requests an adult-only prototype,
write a separate go/no-go design: explicit source-photo and processing consent; first-party
versus named approved processor; clear deletion controls; private ephemeral outputs;
single outfit at a time; no use of teen accounts, other people's photos, or legacy My
Form photos by default; review of unsafe or misleading outputs; and honest language
that visualization cannot predict fit. Evaluate garment/color fidelity, cost and
latency with synthetic adults before considering member photos. No avatar, external
photo dispatch, upload prompt or preview production feature in this implementation.
A garment collage using existing cutouts can serve the styling task without body images.

## Logical contract and state

Keep control IDs and types stable across web/native; reuse the saved-look schema and
generated API client workflow if a new server endpoint is needed. An internal shape
can be `StyleRequest{intent, ownedAnchorIds, allowCatalogExamples}` and
`StyleResult{state, interpretedConstraints, options, missingSlots, clarification}`.
Options contain typed owned/catalog references, a short rule-derived reason and a
stable composition key; do not persist prompt or source image with the saved look.
Only the existing save action writes a look. Hide pending, removed, inactive, foreign
or no-longer-permitted inventory. Cancel and discard stale responses on account
change, newer request or entitlement/consent loss. No PII, raw prompts, image bytes,
signed URLs, actual wardrobe item titles or provider payloads in logs or analytics.

Optional small follow-up after ST-1: once an eligible newly uploaded garment is ready,
offer “Style one of these” and open the existing local styling panel on that item.
Do not gate on a fixed count of five photos; compatibility determines whether one
complete owned look is possible. This does not require a new model call or CI-1/2/3.

## Acceptance and verification

| ID    | Given / when                                                                                                   | Observable outcome                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ST-A1 | Closet has a unique black jacket, boots and heels; request is “dinner outside, use my black jacket, no heels.” | Every complete look retains the jacket and excludes heels; labels make ownership clear.                          |
| ST-A2 | Two black jackets or no eligible jacket match.                                                                 | Show selection or a clear missing-item message; never silently switch to a catalog jacket.                       |
| ST-A3 | Closet lacks shoes and catalog examples are off.                                                               | No fake owned shoes; show the missing slot. Opt-in shows labeled examples only.                                  |
| ST-A4 | Constraints conflict with known weather or no forecast exists.                                                 | Show the conflict or unavailable forecast; no invented forecast or silent override.                              |
| ST-A5 | Model times out, exceeds quota, or returns unknown fields/IDs.                                                 | Editable inputs and structured fallback remain; no invalid piece is offered or saved.                            |
| ST-A6 | Supported reference shows navy outerwear and cream trousers, with no person.                                   | Editable reference traits; look uses eligible inventory; neither the image nor an invented item saves to Closet. |
| ST-A7 | Image is ambiguous, contains identifiable imagery, or consent is withdrawn mid-run.                            | Reference fails closed; no late assets or results; text route still works.                                       |
| ST-A8 | Member swaps a permitted garment and saves, then reopens on the other device.                                  | Exact composition and owned/catalog roles survive; a later deleted item uses existing missing-piece handling.    |
| ST-A9 | Two requests overlap or the account changes.                                                                   | Only the current authorized result appears; old output cannot be saved.                                          |

Test deterministic selection and typo/ambiguity handling with representative fixtures;
cross-check hard exclusions, slot completeness, weather, catalog opt-in and ID
validation through unit and contract tests. Cover UX, request races and fallback on
both clients. Use Playwright and Maestro for text to saved look and the image fixture
route; check keyboard/focus, labels and reduced-motion/loading/error states. No live
provider in CI. If introducing a model, maintain a versioned behavior evaluation with
clean and targeted planted failures (drop the exclusion, substitute a catalog anchor,
invent forecast, or mislabel ownership). Passing clean cases must fail only the
intended check on each planted defect. Separately measure actual usability with
synthetic closets: time to a saved look, complete owned result rate for feasible
requests, fallback rates and hard constraint violations. Proposed live gate: zero hard
constraint violations in the release suite; record the fixture set and observable
latency, not just a pass percentage.

## Build order and handoff

1. ST-1 deterministic intent and closet selection, web/native UX, existing Save; no model required.
2. Optional provider-backed text interpretation after its own data/cost review, without blocking ST-1.
3. ST-2 fixture adapter and reusable clarification UI can proceed in parallel after the
   intent contract freezes; real photo processing remains gated.
4. ST-3 stays deferred. Do not start a vendor or body-photo integration from this spec.

Start from `packages/utils/src/sample-wardrobe/style-one-piece.ts`,
`apps/web/src/app/looks/page.tsx`,
`apps/api/src/modules/personalization/look-ideas.service.ts`,
`packages/api-client/src/contracts/http/look-ideas.ts` and the native Looks and
Closet screens. Verify seams on current main; do not duplicate the picker, saved-look
store, packing engine or provider. Coordinate with the [Closet import spec](spec-closet-import-expansion.md)
only on the ready-garment contract and optional entry from upload.
No production enablement, provider activation or deployment authorized here.
