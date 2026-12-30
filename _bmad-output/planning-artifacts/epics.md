<!-- Step 1 step 5 owner: searchable owner anchor -->

# CoutureCast - Epic Breakdown

**Author:** John – Product Manager (BMAD Method v6)  
**Date:** November 2025  
**Project Level:** Level 3  
**Target Scale:** 2–3 cross-functional squads with shared moderation support

_Updated: 2026-12-29: added Epic 10, native UI tests on Mobilewright; the owner approved the
migration after the pilot._

_Updated: 2026-12-26: closed CC-8.11 at a 7.2% held rate for ordinary photos, closed CC-8.12 without a
new caption holdout, and closed CC-8.10 without its readiness re-run, all by owner decision._

_Updated: 2026-12-26: added CC-8.17 member account deletion; both app stores require it, and the
owner approved it the same day._

_Updated: 2026-12-01: CC-6.15b to CC-6.15e rule 2 takes native evidence from dispatched CI
runs on the head SHA (coordinator ruling after local builds filled the shared disk)._

_Updated: 2026-12-01: added Epic 8 (deferred backlog burn-down) and split CC-6.15b into one
story per Expo SDK step (CC-6.15b to CC-6.15e)._

_Updated: 2026-11-26: CC-7.8 formal usability studies dropped by owner decision; the owner
reviews Epic 7 with her own account after it ships._

_Updated: 2026-11-21: added Epic 7 from tester and owner feedback._

_Updated: 2026-10-23: moved CC-6.7's sponsored CTA to new CC-6.7b; no post sponsorship model existed._

_Updated: 2026-10-22: added CC-1.2b client location capture, found during CC-6.6 review._

_Updated: 2026-10-22: added CC-6.14 complimentary full access for owner-selected testers._

_Updated: 2026-09-06: re-sliced the remaining Epic 6 work from the shipped Story 6.1 baseline._

---

## Overview

This document expands the CoutureCast PRD into epics and stories sized for 200k-context development agents. Each epic captures a coherent slice of value, and every story is vertically sliced with clear acceptance criteria, sequencing, and prerequisites.

**Epic sequencing anchors**

- **Epic 0** provisions infrastructure, test environments, and foundational services required for all feature development (Sprint 0).
- **Epic 1** establishes the weather backbone, telemetry, and service guardrails that all other experiences depend on.
- **Epic 2** layers in the personalization engine that delivers daily outfit value.
- **Epic 3** surfaces that value across devices and locales to satisfy the MVP promise.
- **Epic 4** deepens wardrobe data once the core loop is stable.
- **Epic 5** unlocks commerce and premium monetization pathways.
- **Epic 6** builds the community flywheel and moderation controls.
- **Epic 7** makes the app calm, reliable and useful before the first upload.
- **Epic 10** moves the native UI tests from Maestro to Mobilewright.

---

## Epic 0 — Platform Foundation & Infrastructure (Sprint 0)

Establish the technical foundation, test environments, and development infrastructure required before feature development can begin. All Epic 0 stories must complete before Epic 1 starts.

**Stories**

**Story CC-0.1: Initialize Turborepo monorepo**
As a platform team, we need a monorepo structure with shared packages so that all teams can develop features in parallel.
**Acceptance Criteria**

1. **FIRST:** Refresh version verification log from architecture document (re-run all `npm info` and version commands); update architecture doc if any versions have changed since 2025-11-11.
2. Execute starter template commands per architecture using verified versions (create-expo-app@3.10.1, create-next-app@15.0.3, @nestjs/cli@11.1.2).
3. Configure Turborepo workspace with apps (mobile, web, api) and packages (db, tokens, ui-web, api-client, testing).
4. Set up npm workspaces, shared ESLint config, TypeScript configs, and turbo.json task graph (lint → test → build).
5. Verify `npm run dev` starts all apps; `npm test` runs all test suites; `npm run build` produces deployable artifacts.
6. Lock all dependency versions in package.json files to match verified versions; commit package-lock.json.
   **Prerequisites:** None (foundational story).

**Story CC-0.2: Configure Prisma schema, migrations, and seed data**
As a developer, I need a shared database schema and migration tooling so that all apps use consistent data models.
**Acceptance Criteria**

1. Create ` with core tables: users, user_profiles, guardian_consent, weather_snapshots, forecast_segments, comfort_preferences, garment_items, palette_insights, outfit_recommendations, lookbook_posts, engagement_events, moderation_events, audit_log.
2. Define relationships per architecture Data Architecture section; enforce `user_id` column on all user-scoped tables.
3. Create initial migration (`prisma migrate dev --name init`); verify migration applies cleanly to local Postgres.
4. Implement seed scripts (`prisma/seeds/`) with coverage per test-design-system.md: 5 teens, 3 guardians, 50 wardrobe items, 20 rituals, 10 weather snapshots, 8 feature flags.
5. Provide `npm run db:migrate`, `npm run db:seed`, `npm run db:reset` scripts.
   **Prerequisites:** CC-0.1 (monorepo structure), CC-0.3 (Supabase projects created).

**Story CC-0.3: Set up Supabase projects (dev/staging/prod)**
As a platform team, we need Supabase infrastructure across environments so that developers can test locally and deploy to production.
**Acceptance Criteria**

1. Create three Supabase projects: dev (wiped weekly), staging (anonymized snapshots), prod (live user data).
2. Configure Storage buckets: `wardrobe-images`, `derived-assets`, `community-uploads` with RLS policies per ADR-004.
3. Set up Supabase local development via Supabase CLI (`npx supabase start`); document access in README.
4. Configure database connection pooling (max 100 connections per environment) and backups (PITR enabled for prod).
5. Document environment URLs, service keys, and access credentials in gitignored `.env` files for local development and GitHub/provider-native secret stores for CI/deployments.
   **Prerequisites:** CC-0.1 (monorepo for config files).

**Story CC-0.4: Configure Redis (Upstash) and BullMQ queues**
As a backend developer, I need Redis caching and job queues so that personalization and alerts scale efficiently.
**Acceptance Criteria**

1. Provision Upstash Redis instances: local (Docker Compose), CI (Testcontainers), dev/staging/prod (Upstash cloud).
2. Configure BullMQ queues: `weather-ingestion`, `alert-fanout`, `color-extraction`, `moderation-review` with 3x retry policy (1s, 5s, 25s exponential backoff).
3. Set concurrency limits per ADR-003: max 5 workers per queue; dead-letter queue for failed jobs stored in Postgres.
4. Implement worker process group in NestJS with graceful shutdown handling.
5. Document queue monitoring strategy (Grafana dashboards for queue depth, job latency).
   **Prerequisites:** CC-0.2 (Postgres for DLQ storage), CC-0.3 (Supabase connection).

**Story CC-0.5: Initialize Socket.io gateway and Expo Push API**
As a developer, I need real-time communication infrastructure so that users receive weather alerts and community updates instantly.
**Acceptance Criteria**

1. Configure Socket.io server in NestJS with namespace strategy per ADR-007 (`lookbook:new`, `ritual:update`, `alert:weather`).
2. Implement connection lifecycle (connect, disconnect, reconnect with exponential backoff 1s, 3s, 9s; max 5 retries).
3. Set up Expo Push API credentials and notification sending service (push token registration, batch notification dispatch).
4. Create shared payload schema for events (version, timestamp, userId, data) and enforce in TypeScript types.
5. Test connection fallback: Socket.io disconnect → polling mode activated; reconnect → resume Socket.io stream.
   **Prerequisites:** CC-0.1 (NestJS API scaffold).

**Story CC-0.6: Scaffold CI/CD pipelines (GitHub Actions)**
As a platform team, we need automated testing and deployment pipelines so that code quality is enforced and deploys are reliable.
**Acceptance Criteria**

1. Create `.github/workflows/test.yml` with multi-stage pipeline per test-design-system.md CI/CD Pipeline Architecture: Smoke (@p0) → Unit+Integration → E2E (@p1) → Burn-In (@p0 3x) → Load (k6).
2. Configure parallelization (4 shards for unit tests, 2 shards for E2E) and timeout limits per stage.
3. Set up deployment workflows: `deploy-web.yml` (Vercel web+API serverless), `deploy-mobile.yml` (Expo EAS) triggered on main branch merges.
4. Configure artifact retention per test-design-system.md: traces (7d/30d), videos (14d), reports (90d), JUnit XML (365d) with S3 lifecycle policies.
5. Implement failure triage: Slack alerts (#test-failures, #flaky-tests) and PagerDuty for smoke test failures.
   **Prerequisites:** CC-0.1 (monorepo), CC-0.2 (Prisma), CC-0.10 (test fixtures for CI).

**Story CC-0.7: Configure PostHog, OpenTelemetry, and Grafana Cloud**
As a product team, we need analytics and observability infrastructure so that we can track success metrics and monitor system health.
**Acceptance Criteria**

1. Create PostHog projects: test (CI/dev/staging), production; configure SDK integration in Expo and Next.js apps.
2. Implement event schema per test-design-system.md Analytics Validation Strategy: `ritual_created`, `wardrobe_upload_started`, `alert_received`, `moderation_action`, `guardian_consent_granted`.
3. Set up OpenTelemetry exporters in NestJS (Pino logs → OTLP → Grafana Cloud) with structured logging (timestamp, requestId, userId, feature).
4. Create Grafana dashboards for: queue depth, cache hit rate, Socket.io disconnects, API latency, database query time with alert thresholds per test-design-system.md Performance Baselines.
5. Configure PostHog feature flags with offline mode fallback for tests per ADR-011.
   **Prerequisites:** CC-0.1 (apps scaffold), CC-0.4 (BullMQ for queue metrics).

**Story CC-0.8: Document env and secret management workflow**
As a security-conscious team, we need a simple documented secret-management workflow so that credentials stay secure across environments without adding extra paid tooling.
**Acceptance Criteria**

1. Standardize gitignored `.env` files for local development and keep `.env.example` as the canonical list of required variables.
2. Use GitHub Actions secrets for CI and provider-native secret stores for hosted environments; no standalone secret manager is required.
3. Keep `gitleaks`-based secret scanning in local workflows and CI.
4. Document quarterly secret rotation and incident-response procedures for leaked or revoked credentials.
5. Enforce least-privilege service keys for Supabase Storage and other hosted services.
   **Prerequisites:** CC-0.3 (Supabase projects), CC-0.4 (Redis credentials).

**Story CC-0.9: Initialize OpenAPI spec generation and API client SDK**
As a frontend developer, I need type-safe API clients so that I can call backend endpoints without manual typing errors.
**Acceptance Criteria**

1. Expose `/api/v1/openapi.json` during Story 0 while transitioning toward canonical shared Zod contracts as the permanent source of truth.
2. Define canonical request/response contracts as shared Zod schemas and derive the OpenAPI spec at `/api/v1/openapi.json` from those contracts rather than controller decorators.
3. Generate a TypeScript SDK from the canonical contract-derived spec and publish it to the npm workspace for web/mobile use.
4. Implement automated OpenAPI diff checks in CI (fail PR if breaking changes are introduced without a versioning decision).
5. Document API versioning strategy: `/api/v1` stable; `/api/v2` for breaking changes; 90-day deprecation notice; shared Zod contracts are the source of truth.
   **Prerequisites:** CC-0.1 (NestJS API scaffold).

**Story CC-0.10: Implement test fixture factories and seed data**
As a test engineer, I need composable fixture factories so that tests don't hardcode data and become brittle.
**Acceptance Criteria**

1. Create factory pattern in ` for core entities: User (teen/guardian variants), WardrobeItem, Ritual, Weather using pure function → fixture → merge composition per test-design-system.md fixture-architecture guidance.
2. Implement cleanup discipline pattern: `afterEach` cleanup template with reverse-order deletion (items → users).
3. Create Prisma seed scripts using factories in ` with coverage: 5 teens, 3 guardians, 50 wardrobe items, 20 rituals, 10 weather snapshots, 8 feature flags.
4. Document factory usage in test templates with examples (e.g., `createUser({ role: 'teen', age: 15 })`).
5. Enforce factory usage in test code review checklist (no hardcoded test data allowed).
   **Prerequisites:** CC-0.2 (Prisma schema), CC-0.3 (Supabase test project).

**Story CC-0.11: Implement guardian consent flow and RLS policies**
As Compliance, we need guardian consent enforcement for under-16 users so that CoutureCast satisfies COPPA requirements and age-gating obligations.
**Acceptance Criteria**

1. Implement age verification on signup: users enter birthdate → calculate age → block if <13, flag if 13-15 (requires guardian), allow if 16+.
2. Create guardian invitation flow: teen account created in "pending consent" state → guardian receives email invite → guardian accepts → consent timestamp recorded in `guardian_consent` table with `guardian_id`, `teen_id`, `timestamp`, `ip_address`.
3. Implement RLS policies per ADR-004 and test-design-system.md Guardian Consent Flow Edge Cases:
   - Teen can only access own wardrobe unless guardian linked
   - Guardian can access linked teen's wardrobe (read-only or full access based on consent level)
   - Cross-account access denial enforced
4. Create immutable audit log entries for all consent events (grant, revoke, guardian deleted) per test-design-system.md Audit Log Verification.
5. Implement consent revocation: guardian revokes → teen session invalidated → wardrobe inaccessible → audit log records revocation.
6. Add test coverage per test-design-system.md: single guardian happy path, revocation mid-session, multiple guardians, teen turns 18, consent audit trail, age verification failure (7 test cases).
   **Prerequisites:** CC-0.2 (Prisma schema with guardian_consent table), CC-0.3 (Supabase Auth + RLS), CC-0.7 (PostHog for `guardian_consent_granted` event).

**Story CC-0.12: Provision test environments and harness services**
As a test engineer, I need isolated test environments so that tests run deterministically without affecting production.
**Acceptance Criteria**

1. Provision 6 test environments per test-design-system.md Test Environment Requirements:
   - Supabase test project with anonymized fixtures and RLS parity
   - Weather provider harness (stub service replaying OpenWeather payloads, emitting 429/500 on demand)
   - BullMQ/Redis sandbox (synthetic jobs, no prod queue access)
   - Media pipeline lab (Sharp/ONNX with GPU fallback for CI)
   - Cross-surface device matrix (Playwright browsers, Expo simulators, watch emulator)
   - Localization snapshot suite (locale bundles, disclosure templates)
2. Document access/runbooks for each environment in `_bmad-output/test-artifacts/test-environments.md`.
3. Implement weather harness as `with fixture loading from`4. Configure CI to use stub provider (no real API calls); dev/staging use real OpenWeather test API key.
4. Validate environment readiness: run smoke tests in each environment and confirm pass.
   **Prerequisites:** CC-0.3 (Supabase), CC-0.4 (Redis), CC-0.7 (PostHog test project), CC-0.10 (fixture factories).

**Story CC-0.13: Scaffold cross-surface E2E automation**
As the master test architect, I need baseline Playwright (web) and Maestro (mobile) harnesses so that we can validate apps end-to-end before Epic 1 work begins.
**Acceptance Criteria**

1. Add Playwright (Chromium-only for now) at the repo root with a shared `playwright/config` directory, smoke spec hitting the Next.js landing route, and scripts `npm run test:pw-local` / `TEST_ENV=<env> npm run test:pw` that build, serve, and execute the tests headlessly per \_bmad-output/test-artifacts/test-design-system.md Test Framework guidance.
2. Add Maestro scaffolding under `maestro/` with a `sanity.yaml` flow launching the Expo app via Expo Router dev server URL injected through env vars, plus scripts `npm run test:e2e:mobile` / `npm run test:e2e:mobile:ci` that install the Maestro CLI and run the smoke flow locally and in CI.
3. Update root documentation (README + `_bmad-output/test-artifacts/test-design-system.md`) with prerequisites for local emulators/Maestro Cloud, describe how developers run both smoke suites concurrently with `npm run dev`, and add new commands to the scripts table.
4. Extend `.github/workflows/pr-checks.yml` with an `e2e` job that reuses the install cache, builds once, runs Playwright + Maestro smoke commands, captures HTML/log artifacts, and is marked optional until suites stabilize.
   **Prerequisites:** CC-0.1 (monorepo scaffold), CC-0.5 (Turborepo/task graph), CC-0.6 (CI skeleton), CC-0.10 (fixture factories once data seeds land).

**Story CC-0.14: Expand test infrastructure for auth-session, burn-in, contract, performance, and PR review automation**
As the master test architect, I need to mature the post-scaffold testing stack so that
auth-backed E2E, CI burn-in reliability, contract checks, and performance baselines are
production-ready.
**Acceptance Criteria**

1. Harden `.github/workflows/rwf-burn-in.yml` (SHA ordering, stable changed-spec handling, deterministic reporting) while preserving existing PR gating behavior.
2. Roll out `auth-session` for login-backed Playwright journeys while keeping explicit unauthenticated/security-negative tests out of auth-session.
3. Add API contract-testing baseline (OpenAPI schema + Pact consumer/provider verification) in CI as non-blocking first, with promotion criteria to required gates.
4. Add performance-testing baseline (k6 scenarios, thresholds, artifacts) in a non-blocking workflow mode (nightly/manual) with promotion criteria.
5. Add Maestro analytics journey coverage and define objective reliability criteria for promotion from manual/local-only to PR optional gating.
6. Add CodeRabbit PR-review automation with repository config and path-scoped instructions focused on test/CI-risk changes, starting advisory before any merge-blocking policy.
   **Prerequisites:** CC-0.6 (CI workflows), CC-0.7 (analytics events), CC-0.11 (auth-backed user journeys), CC-0.12 (test environment readiness), CC-0.13 (baseline E2E scaffolding).

---

## Epic 1 — Weather Intelligence & Platform Foundation (Phase 1)

Deliver resilient weather data ingestion, location preferences, alerting, and the analytics backbone required for downstream features.

**Stories**

**Story CC-1.1: Weather API ingestion service**  
As a daily planner, I want CoutureCast to pull accurate current/hourly forecasts for my location so that outfit guidance reflects real conditions.  
**Acceptance Criteria**

1. Ingest OpenWeather (or configured provider) current + 48-hour hourly data via scheduled job every ≤30 minutes.
2. Persist latest payload with timestamp; expose fallback message when data older than 60 minutes.
3. Log API latency, error rate, and rate-limit responses to telemetry store.  
   **Prerequisites:** None.

**Story CC-1.2: Multi-location preferences**  
As a commuter, I want to save and switch between several cities so that I can plan home and office outfits easily.  
**Acceptance Criteria**

1. Location store supports at least three saved places with friendly labels.
2. Switching updates primary forecast context within two taps and persists preference.
3. Widgets/watch refresh to reflect selected location within 5 minutes.  
   **Prerequisites:** CC-1.1.

**Story CC-1.2b: Client location capture**
As a member, I want to add and choose my city on web and mobile so that my daily ritual, climate band
and City Spotlight use where I actually am.
**Acceptance Criteria**

1. Web and mobile let a member search for and save a location through the existing locations API,
   storing provider-resolved coordinates, timezone, and canonical city, region, and country; a member
   with no saved location is guided to add one instead of seeing a ritual error.
2. The member can mark one saved location primary and switch between saved locations within two
   taps on both platforms, with localized, accessible controls in every supported locale.
3. Prove with Pact, API, Playwright, and Maestro tests that a location saved through the product UI
   drives the ritual, the community climate band, and City Spotlight area stamping.
   **Prerequisites:** CC-1.2, CC-6.6.

**Story CC-1.3: Alert rules & notification pipeline**  
As a user, I want timely alerts for major weather shifts so that I can adjust my wardrobe plan quickly.  
**Acceptance Criteria**

1. Support alert rules for temperature delta, precipitation start, and severe conditions with configurable thresholds.
2. Generate push notification payloads and in-app alert cards within 60 seconds of rule trigger.
3. Respect quiet hours/opt-out preferences and log send outcomes to analytics.  
   **Prerequisites:** CC-1.1 (data freshness), CC-1.2 (active location context).

**Story CC-1.4: Telemetry & audit baseline**  
As the product team, we need activation, forecast view, and alert delivery metrics so that we can track success criteria.  
**Acceptance Criteria**

1. Instrument activation funnel (profile complete + first outfit) and forecast view counts.
2. Capture alert sends/deliveries, location switches, and API error counts in analytics store with 24-hour retention minimum.
3. Provide dashboard-friendly schema and retention policy aligned with FR7.  
   **Prerequisites:** CC-1.1–CC-1.3 for event sources.

---

## Epic 2 — Outfit Personalization Core (Phase 1)

Transform weather and wardrobe inputs into actionable scenario-based outfit recommendations.

**Stories**

**Story CC-2.1: Scenario outfit generator**  
As a style-seeker, I want distinct outfit cards for morning, midday, and evening so that each part of my day is covered.  
**Acceptance Criteria**

1. Generate three scenario cards per day using weather data, wardrobe tags, and activity defaults.
2. Display garment categories, comfort notes, and reason badges for each card.
3. Regenerate recommendations when forecast update timestamp changes.  
   **Prerequisites:** CC-1.1.

**Story CC-2.2: Comfort calibration settings**
As a user who "runs cold or warm," I want to tweak comfort preferences so that outfits feel accurate.
**Acceptance Criteria**

1. Provide slider/toggle preferences for temperature sensitivity, wind tolerance, and precipitation preparedness.
2. Reflect preference changes in cards within 30 seconds, with badge explaining adjustment.
3. Persist preferences per user and feed values into generator service.
   **Prerequisites:** CC-2.1.

**Story CC-2.3: Reasoning badges & explanations**
As a user, I want to understand why an outfit is suggested so that I trust the recommendation.
**Acceptance Criteria**

1. Display badges such as "Wind layer," "Evening chill," "Rain-ready," mapped to weather triggers.
2. Provide quick explanation tooltip/modal with bullet rationale per badge.
3. Internationalize badge text through localization system.
   **Prerequisites:** CC-2.1, CC-3.2 (localization scaffolding).

---

## Epic 3 — Cross-Surface Experience & Localization (Phase 1)

_Updated: 2026-07-09 — added contract testing requirements for locations and_
_weather APIs_

Present CoutureCast recommendations consistently across mobile, web widget, watch, and supported languages.

> [!NOTE]
> **Testing Gate**: Once the consumer UI surfaces (mobile hero, web widgets,
> watch glance) start consuming the location preferences and weather APIs,
> consumer-driven contract tests (Pact) must be implemented to establish API
> contracts and prevent client-server drift.

**Stories**

**Story CC-3.1: Mobile hero experience**  
As a mobile user, I want a polished landing screen pairing weather and outfit guidance so that I can plan in seconds.  
**Acceptance Criteria**

1. Layout includes current condition, hourly ribbon, primary outfit card, and quick toggles.
2. Implements luxury visual system (typography/spacing) with responsive breakpoints.
3. Integrates analytics events for hero interactions.  
   **Prerequisites:** CC-2.1.

**Story CC-3.2: Localization infrastructure**  
As a bilingual user, I want to switch between English, Spanish, and French so that the app matches my locale.  
**Acceptance Criteria**

1. Implement i18n framework with translation bundles for EN (US/CA), ES (LatAm), FR (CA/EU).
2. Format units (°F/°C, currency) automatically per locale.
3. Provide QA checklist and fallback-to-English behavior for missing strings.  
   **Prerequisites:** CC-1.4 for telemetry of locale usage.

**Story CC-3.3: Home/lock-screen widgets**  
As a phone user, I want glanceable widgets showing the “Now” outfit and next-hour preview so that I don’t need to open the app.  
**Acceptance Criteria**

1. Deliver small/medium widget layouts with weather glyph, outfit summary, and CTA tap-through.
2. Refresh cadence matches weather service updates, with background fetch handling failures gracefully.
3. Support locale text/units and analytics tracking for taps.  
   **Prerequisites:** CC-3.2, CC-1.1, CC-2.1.

**Story CC-3.4: watchOS glance**  
As a smartwatch wearer, I want a quick outfit cue on my wrist so that I can act without pulling out my phone.  
**Acceptance Criteria**

1. Present current outfit iconography plus next-hour capsule with swipe interaction.
2. Sync with mobile app refresh and tap-through to open detailed view.
3. Support haptics for severe weather alerts and follow quiet-hour rules.  
   **Prerequisites:** CC-3.2, CC-1.3.

**Story CC-3.5: Lookbook Prism responsive layout**  
As a multi-device user, I want the hero ritual and community grid to adapt cleanly across desktop/tablet/mobile so that I never lose context.  
**Acceptance Criteria**

1. Implement split hero + community layout on ≥1280px, stacked layout on tablet/mobile, matching UX spec tokens (spacing, typography, cards).
2. Include comparison mode + mobile preview toggle exactly as documented, with animation/performance budgets.
3. Support planner rail slide-in on ultrawide screens with graceful fallback on smaller displays.  
   **Prerequisites:** CC-3.1, CC-3.3.

**Story CC-3.6: Chip navigation & sticky bottom nav**  
As a user, I want chip filters and bottom navigation to stay accessible (touch + keyboard) so that I can pivot views quickly.  
**Acceptance Criteria**

1. Build Personal/Community/Sponsored chips with scroll + snap, sticky positioning, and keyboard arrow navigation (aria-pressed semantics).
2. Implement gold-underlined bottom nav on mobile with accessibility focus ring + safe-area handling.
3. Provide state sync between chips, filters, and feed modules; analytics events fire for chip changes.  
   **Prerequisites:** CC-3.1, CC-3.2.

**Story CC-3.7: Widget / notification deep-link handling**  
As a user launching from widgets or alerts, I want to land on the relevant state so that context is preserved.  
**Acceptance Criteria**

1. Encode widget tap source + slot (e.g., `source=widget&slot=am`) and hydrate hero canvas accordingly, including offline fallback.
2. Severe-weather push deep-links open hero canvas with alert state in focus; community pings open Lookbook Prism with highlighted card.
3. Invalid/expired deep-links fail gracefully with info banner and telemetry event.  
   **Prerequisites:** CC-3.3, CC-1.3, CC-6.1.

**Story CC-3.8: Accessibility hardening**  
As Compliance, I need CoutureCast to meet WCAG 2.1 AA so that launch satisfies legal obligations.  
**Acceptance Criteria**

1. Document and implement keyboard navigation order, skip links, and focus traps for hero, chips, modals, and lookbook cards.
2. Provide alt-text pipeline for garment/hero imagery plus aria-live announcements for data refresh and feedback banners.
3. Run automated audits (axe, Lighthouse) and manual VoiceOver/TalkBack sweeps per release; log issues in QA tracker.  
   **Prerequisites:** CC-3.1–CC-3.7.

---

## Epic 4 — Wardrobe Capture & Closet Tools (Phase 3)

Enable users to build their digital closet, powering richer personalization once the MVP loop is live.

**Stories**

**Story CC-4.1: Garment capture flow**  
As a user, I want to photograph or upload clothing pieces so that CoutureCast can personalize recommendations.  
**Acceptance Criteria**

1. Camera/import workflow with cropping and auto background clean-up.
2. Store garment images securely with user ownership metadata and retention policy.
3. Surface upload completion status and integrate telemetry event.  
   **Prerequisites:** CC-3.1.

**Story CC-4.2: Smart tagging & comfort metadata**  
As a user, I want CoutureCast to suggest garment categories and comfort ranges so that setup is fast.  
**Acceptance Criteria**

1. Auto-suggest garment type, material, and temperature range with manual override.
2. Require user confirmation before saving; enforce category + comfort rating fields.
3. Feed saved metadata into outfit generator service.  
   **Prerequisites:** CC-4.1, CC-2.1.

**Story CC-4.3: Outfit capsule builder**  
As a stylist planner, I want to assemble and save favorite outfits so that I can reuse them.  
**Acceptance Criteria**

1. Allow selecting multiple garments, naming the capsule, and tagging occasions.
2. Provide search/filter to retrieve capsules; mark favorites.
3. Make capsules eligible for recommendations and analytics tracking.  
   **Prerequisites:** CC-4.2.

**Story CC-4.4: Wardrobe onboarding & silhouette setup**  
As a new user, I want a guided wardrobe import and silhouette builder so that CoutureCast reflects my body type and closet.  
**Acceptance Criteria**

1. Camera/library permission screen, background removal with manual adjust fallback, and tagging checklist as shown in UX flow.
2. Offer adjustable black silhouette plus “My Form” photo upload with privacy checks, moderation, and storage guardrails.
3. Provide retry path + inline errors for upload failures, and log onboarding completion telemetry feeding activation KPIs.  
   **Prerequisites:** CC-4.1, CC-4.2, CC-3.8 (accessibility requirements).

---

## Epic 5 — Commerce & Premium Enhancements (Phase 3)

Monetize CoutureCast through premium features, affiliate integrations, and beauty/accessory upsell moments.

**Stories**

**Story CC-5.1: Affiliate “Shop this look” CTA**  
As a brand partner, I want qualified traffic from outfit cards so that sponsored products convert.  
**Acceptance Criteria**

1. Embed disclosed “Shop this look” button on eligible cards with partner ID.
2. Track clicks and conversions via analytics + affiliate webhook.
3. Provide opt-out toggle in settings that hides CTAs.  
   **Prerequisites:** CC-2.1, CC-1.4.

**Story CC-5.2: Premium subscription lifecycle**  
As a user, I want to subscribe on mobile/web so that I can unlock advanced styling.  
**Acceptance Criteria**

1. Integrate App Store / Play billing + web Stripe checkout with entitlement sync ≤2 minutes.
2. Support upgrade, downgrade, and cancellation flows with receipts stored securely.
3. Gate Premium-only surfaces (7-day planner, themes, palette analysis) with entitlement check.  
   **Prerequisites:** CC-5.1, CC-1.4.

**Story CC-5.3: Premium theme switcher**  
As a Premium subscriber, I want optional interface palettes (e.g., Midnight Noir) so that the app matches my aesthetic.  
**Acceptance Criteria**

1. Provide theme gallery respecting brand guidelines and WCAG AA contrast.
2. Apply chosen palette across mobile/web/watch instantly with persistence.
3. Fall back gracefully to default theme if asset missing.  
   **Prerequisites:** CC-5.2, CC-3.1 for styling tokens.

**Story CC-5.4: Color palette & beauty/accessory advisor**
As a Premium user, I want makeup and accessory suggestions tailored to my tones so that I complete the look.
**Acceptance Criteria**

1. Accept selfie or wardrobe feed to derive undertone palette with explicit consent flow.
2. Recommend foundation/blush shades and accessory pairings with optional sponsored links.
3. Provide clear disclosure for sponsored suggestions and allow user to dismiss/save.
   **Prerequisites:** CC-4.1 (wardrobe data), CC-5.2.

**Story CC-5.5: Premium 7-day outfit planner**
As a Premium subscriber, I want to preview outfits for the week so that I can plan ahead.
**Acceptance Criteria**

1. Generate seven daily cards with scrollable layout and scenario summary per day.
2. Include "reshuffle" action that re-runs recommendations while respecting wardrobe availability.
3. Gate access behind Premium entitlement check and audit usage for analytics.
   **Prerequisites:** CC-2.1, CC-2.2, CC-5.2.

---

## Epic 6 — Community & Moderation Loop (Phase 2)

Launch the community feed, engagement mechanics, and moderation controls supporting social growth.

**Stories**

**Story CC-6.1: Community feed by climate band**  
As a style explorer, I want a feed of looks from similar weather regions so that inspiration stays relevant.  
**Acceptance Criteria**

1. Group content by climate band (e.g., cold/wet, temperate) using current location.
2. Support photo post creation with caption and locale metadata.
3. Surface weekly challenge banner curated by editorial team.  
   **Prerequisites:** CC-3.1, CC-4.1.

**Story CC-6.2: Production content-screening readiness**
As a trust and safety operator, I want production-grade image and text screening so that Community
Beta can publish safe content without routing every submission to manual review.
**Acceptance Criteria**

1. Integrate the ADR-013 image screener into the standalone moderation worker with a pinned model
   identity, bounded execution time, and fail-closed unavailable behavior.
2. Screen caption and alt text for every enabled Community Beta locale, including documented
   obfuscation cases and escalation for languages or confidence levels requiring human review.
3. Prove model startup, retry, latency, false-positive, false-negative, and degraded-mode behavior
   with versioned fixtures and produce the signed model-readiness evidence for the beta gate.
   **Prerequisites:** CC-6.1, CC-0.4, CC-1.4.

**Story CC-6.2b: Community screening release gate and worker deployment**
As the operator, I want the screening pipeline deployed and gated by evidence I can actually produce,
so that Community Beta can open without waiting on assets and approvals this project cannot obtain.
**Acceptance Criteria**

1. Deploy the community moderation worker as a container on a long-running host, prove it with a
   canary job, and document its readiness, rollback, and incident procedure.
2. Replace the unobtainable release evidence with achievable equivalents: an exhaustive policy-surface
   sweep in place of an unsafe-image corpus, a 250-image openly licensed safe corpus for the
   false-positive gate, and text lists with pinned public provenance.
3. Generate one immutable evidence payload with named limitations and record a single owner signature
   bound to its hash, keeping both production rollout flags disabled.
   **Prerequisites:** CC-6.2.

**Story CC-6.3: Curated reactions**
As a community member, I want to applaud a look with a curated reaction so that I can engage quickly
and contribute a trustworthy ranking signal.
**Acceptance Criteria**

1. Provide a closed emoji palette with one current reaction per member and post; replacement,
   removal, and retried requests are idempotent.
2. Return exact per-emoji and total aggregates on feed items, and invalidate affected feed and
   highlight caches when a post leaves public visibility.
3. Enforce the 13+ participation gate, emit privacy-safe deduplicated analytics, and deliver
   accessible reaction controls on web and mobile.
   **Prerequisites:** CC-6.1.

**Story CC-6.4: Threaded comments**
As a community member, I want to discuss a look in a readable thread so that I can exchange useful
style feedback safely.
**Acceptance Criteria**

1. Create and keyset-page top-level comments with one reply level; stable ordering prevents gaps or
   duplicates during concurrent writes.
2. Screen text before publication, preserve thread shape with author-deletion tombstones, and expose
   a report action on every visible comment.
3. Route accepted reports to moderation within five minutes, enforce age and consent rules, emit
   privacy-safe analytics, and deliver accessible web and mobile states.
   **Prerequisites:** CC-6.1, CC-6.2.

**Story CC-6.5: Realtime engagement and notifications**
As a community member, I want new posts and engagement updates to arrive promptly so that the feed
feels current and relevant.
**Acceptance Criteria**

1. Publish versioned new-post, reaction, and comment events after durable commits; reconnect and
   polling fallback preserve order and suppress duplicates.
2. Send opt-in engagement notifications within 60 seconds while honoring quiet hours and invalid
   token cleanup.
3. Deep-link to the visible target with keyboard and screen-reader focus, and record delivery,
   fallback, and failure telemetry without sensitive content.
   **Prerequisites:** CC-6.3, CC-6.4, CC-3.7.

**Story CC-6.6: Community City Spotlight**
As a community member, I want a ranked City Spotlight in the Community tab so that standout local
looks surface quickly.
**Acceptance Criteria**

1. Rank eligible published posts through deterministic reaction and recency scoring with a pinned
   time window, tie breaker, coarse location source, and documented minimum privacy cohort.
2. Cache the ranked read model in Redis and invalidate it when engagement changes or moderation
   removes a post.
3. Deliver a localized, paginated Community tab module with an accessible View more path and
   privacy-safe impression and open analytics.
   **Prerequisites:** CC-6.3, CC-3.2.

**Story CC-6.7: Home spotlight teaser**
As a user, I want a compact spotlight on Home so that I can discover community inspiration without
interrupting my daily ritual.
**Acceptance Criteria**

1. Render the spotlight independently of hero loading and preserve the existing Home experience
   when highlight data is empty, stale, disabled, or unavailable.
2. Link the teaser to the corresponding Community result and maintain focus and screen-reader
   context across navigation.
3. Localize every state on web and mobile. The sponsored affiliate CTA moved to CC-6.7b.
   **Prerequisites:** CC-6.6, CC-3.2.

**Story CC-6.7b: Sponsored community highlights**
As a member, I want sponsored community highlights to be clearly disclosed so that I can trust what
I see and shop a look only when I choose to.
**Acceptance Criteria**

1. Link a community post to an eligible affiliate offer with an effective window, partner status
   checks, and an owner-only audited way to create and end the link.
2. Show a disclosed affiliate CTA on community cards, the City Spotlight, and the Home teaser only
   when the post's sponsorship is eligible for the viewer, honoring the commerce flag and opt-out.
3. Record privacy-safe click analytics through the existing affiliate click flow with a community
   surface, and localize and announce every state on web and mobile.
   **Prerequisites:** CC-6.7, CC-5.1.

**Story CC-6.8: Safe branded share-card export**
As a trendsetter, I want to create and save a privacy-safe CoutureCast card so that I control the
asset before sharing it.
**Acceptance Criteria**

1. Render a deterministic branded card from an eligible outfit or community post with an optional
   watermark and a localized preview.
2. Strip source metadata, exact location, user identifiers, signed media URLs, and other personal
   fields from both pixels and exported metadata.
3. Save to the camera roll on iOS and Android or download on web with explicit permission,
   cancellation, storage-failure, and accessibility states.
   **Prerequisites:** CC-6.1, CC-2.1, CC-3.2.

**Story CC-6.9: Native platform sharing**
As a trendsetter, I want to send my prepared card through an available social app so that friends
can see the look.
**Acceptance Criteria**

1. Invoke the native share sheet for Pinterest, Instagram, Facebook, and TikTok targets when the
   operating system exposes them, with a generic system-share path for other compatible apps.
2. Preserve the prepared card and composition state when a member cancels, the target is absent, or
   the handoff fails.
3. Offer the Story 6.8 save path after failure and record platform, outcome, and duration analytics
   without exported content or personal data.
   **Prerequisites:** CC-6.8.

**Story CC-6.10: Moderator queue and case detail**
As a community moderator, I want an ordered queue with complete case context so that I can review
the highest-risk and oldest content first.
**Acceptance Criteria**

1. Expose moderator-only, keyset-paginated queue and case-detail contracts over the existing post
   and comment report snapshots, with filters for source, locale, risk, status, and SLA state.
2. Render an accessible Next.js admin queue and case view with safe media access, machine findings,
   reporter context, prior actions, and time remaining.
3. Keep unauthorized roles and direct database clients outside every moderation read path, and
   prove queue intake remains visible within five minutes of an accepted report.
   **Prerequisites:** CC-6.1, CC-6.4, CC-1.4.

**Story CC-6.11: Moderation decisions and account sanctions**
As a community moderator, I want controlled decision actions so that harmful content and repeat
abuse receive consistent treatment.
**Acceptance Criteria**

1. Route resolve, release, takedown, escalate, and ban actions through canonical contracts and the
   existing operator service, with a required reason and authenticated moderator identity.
2. Serialize conflicting reviews, make retries idempotent, invalidate public caches immediately,
   and preserve the first effective decision timestamp.
3. Define temporary and permanent ban effects on sessions, new engagement, existing content, and
   appeal status; show localized operator outcomes and append attributed audit events.
   **Prerequisites:** CC-6.10, CC-0.11.

**Story CC-6.12: SLA monitoring and escalation**
As a community manager, I want at-risk and breached cases escalated automatically so that every
report receives review within 24 hours.
**Acceptance Criteria**

1. Calculate at-risk and breached states from persisted intake and resolution timestamps using a
   scheduled, retry-safe worker.
2. Alert the configured operations channel before breach and at breach, deduplicate retries, and
   escalate delivery failures through the established observability path.
3. Provide queue and SLA dashboards, alert tests, and an operating runbook that proves ownership,
   staffing coverage, and response steps for the beta gate.
   **Prerequisites:** CC-6.10, CC-1.4, CC-0.7.

**Story CC-6.13: Immutable moderation history**
As a compliance reviewer, I want moderation history protected and retained so that CoutureCast can
demonstrate trustworthy safety operations.
**Acceptance Criteria**

1. Enforce append-only moderation decision records at the database boundary and reject updates or
   deletions from application and authenticated database roles.
2. Retain audit metadata for at least 12 months while account erasure removes personal content and
   anonymizes subject and reporter identity within the established 72-hour deadline.
3. Provide a moderator-authorized evidence export plus database, API, and end-to-end proof for the
   audit, privacy, and deletion signatures on the Community Beta gate.
   **Prerequisites:** CC-6.11, CC-1.4.

**Story CC-6.14: Complimentary full access**
As the product owner, I want to give chosen members the full feature set without payment so that
family testers can use premium and community features in production.
**Acceptance Criteria**

1. Add a complimentary entitlement source that grants every premium capability without a billing
   provider, customer record, or charge, and that payment webhooks, renewals, and expiry jobs never
   downgrade, overwrite, or bill.
2. Enable the community rollout flags and push dispatch for complimentary members only, leaving
   every other member, cohort, and production default unchanged.
3. Provide an owner-only, audited grant and revoke path that records actor, member, reason, and
   time; revoking restores the member's prior paid or free state on the next request.
4. Prove with tests that complimentary members reach premium and community features, that paid and
   free members are unaffected, and that account erasure removes the grant and its audit subject
   identity on the established schedule.
   **Prerequisites:** CC-5.2, CC-6.5, CC-1.2b.

**Story CC-6.15: Expo SDK 58 upgrade for live font-scale layout**
As a member who changes the system text size while the app is open, I want every screen to relayout
at the new size so that enlarged text is never clipped or blanked until the next cold launch.
**Acceptance Criteria**

1. Upgrade the mobile app from Expo SDK 54 and React Native 0.81.5 to Expo SDK 58 with the React
   Native version that SDK pins (0.88.x), including every Expo module, config plugin, Worklets and
   Reanimated build, dev client and Release build, with native artifacts rebuilt for every shipped
   ABI. React Native 0.87.0 is the first stable release containing the upstream font-scale layout
   fix (commit 45904c8), and stable 0.87 and 0.88 enable `enableFontScaleChangesUpdatingLayout` by
   default; SDK 57 pins 0.86.3 without it.
2. Remove the Story 6.8 font workarounds that the upgrade makes unnecessary and keep any that
   remain required, recording the reason for each.
3. Prove on Android and iOS, Debug and non-debuggable Release, that changing the system font scale
   from 1.0 to 1.5 while the app runs relayouts Home, Community, Settings and the share-card
   composer without clipped or missing text: the same visible text nodes before, immediately after
   and after settling, heights that grow with the scale, and no process restart. Main at
   1d7b9848 is the failing baseline (43 nodes kept, temperature height fixed at 169 px, clipped
   screenshots).
4. Keep every existing unit, integration, Playwright and Maestro suite green, with the native
   share-card journeys, accessibility focus bridge and large-text matrix rerun on the upgraded
   build.
5. Re-point the mobile vitest Expo web setup, which imports two Expo package internals by path
   (the expo-modules-core `polyfill/dangerous-internal` entry and the expo-constants built web
   module); an upgrade that moves them fails the suite through the missing-`globalThis.expo` guard.
   Prove both imports resolve under SDK 58 and the console guard still rejects the
   missing-`ExponentConstants` warning.
   **Prerequisites:** CC-6.8.
   **Facts:** `_bmad-output/test-artifacts/story-6-8/review-font-three-facts.md`.

_CC-6.15 closed after Step 0 (PR #226, owner ruling 2026-11-14). Its Steps 1 to 4 are the four
stories below, one SDK per pull request, in order. Each cites its step in
`_bmad-output/implementation-artifacts/spec-6-15-expo-sdk58-live-font-scale-layout.md`, which stays
their plan. The D7 production-shaped run and the D11 store gates are outside all four stories
until deploys resume and store accounts exist._

**Rules for CC-6.15b to CC-6.15e**

1. Given a step's pull request, when it merges, then the D1 exit gate holds: `npx expo-doctor`
   reports nothing, a fresh `expo prebuild --clean` succeeds on both platforms, Debug and Release
   build on Android and iOS, every D9 suite is green with no skipped, quarantined or
   expected-failure test, native evidence passes on the exact head SHA (CX-10), and the step's
   row in the D1 table is ticked with its PR number.
2. No macOS runner job runs on the pull request. Native evidence for the head SHA comes from
   `ios-native.yml` and `android-native.yml` dispatched on that SHA (coordinator, 2026-12-01:
   native builds run in CI only after local builds filled the shared disk), and the next step
   opens only after a green nightly on main.

**Story CC-6.15b: Expo SDK 55 upgrade**
As a member, I want the app on Expo SDK 55, so that the path to the live font-scale fix in SDK 58
moves forward on a green app.
**Acceptance Criteria**

1. Given `apps/mobile` on SDK 54, when `npx expo install expo@^55 --fix` and one root lockfile
   regeneration run, then the app is on SDK 55 with React Native 0.83.x and every module at the
   version the SDK's `bundledNativeModules.json` names (D2).
2. Given the monorepo, when the upgrade lands, then React 19.2.0 and its types match across every
   workspace and the lockfile, checked by the node test from Step 0 (D3).
3. Given the live font proof, when it runs on SDK 55, then it records the first observed baseline
   above the React Native 0.82 flag change and classifies the result for that version (D5).
4. Given the CC-6.15 AC5 vitest setup, when the mobile suite starts on SDK 55, then both Expo
   internal imports resolve and the console guard still rejects the missing-`ExponentConstants`
   warning.
   **Prerequisites:** CC-6.15.
   **Sources:** spec-6-15 D1 table row 1 (line 61), task line 273, D2 and D3.

**Story CC-6.15c: Expo SDK 56 upgrade**
As a member, I want the app on Expo SDK 56, so that the upgrade path continues with the router and
media changes that SDK requires.
**Acceptance Criteria**

1. Given the Step 2 entry criterion, when the story opens, then iOS builds use Xcode 26.4 or later
   (the D6 `macos-26` runner move for nightly and dispatch jobs, or D6's fallback), with the
   build identity recorded (D14).
2. Given SDK 56 with React Native 0.85.x and React 19.2.3, when the app runs, then navigation uses
   `expo-router/react-navigation` after the codemod with `@react-navigation/native` removed,
   media library saves use the new API on Android with the iOS adapter kept, every iOS target sets
   minimum 16.4 with the podspecs and watchOS left at 9.0, the app launches on iOS 16.4, and the
   `expo/fetch` global and async file-system calls are in place.
3. Given the TypeScript decision in D3, when the step closes, then it is recorded in the spec.
4. Given Release builds on Step 1 and Step 2, when Hermes memory is measured, then the result is
   recorded and `deploy-mobile` refuses a production build unless Step 2 memory stayed within 10%
   of Step 1 (D12).
   **Prerequisites:** CC-6.15b.
   **Sources:** spec-6-15 D1 table row 2 (line 62), Step 2 entry criterion (line 66), task line
   274, D12, D14.
   **Dev Notes:** CC-6.15b applies `patches/react-native-screens+4.23.0.patch` (the upstream
   removal listener fix, react-native-screens PR 4413, v4 backport PR 4637) on postinstall, since
   4.23.0 crashed Android in `MountingCoordinator::pullTransaction`. When this step moves
   react-native-screens to 4.28.0 or later, delete the patch, its guard test
   (`scripts/lib/react-native-screens-listener-patch.test.mjs`) and the `patch-package` postinstall
   together. Below 4.28.0, rebase the backport onto the new version and rename the patch; the
   guard test fails until one of the two is done.

**Story CC-6.15d: Expo SDK 57 upgrade**
As a member, I want the app on Expo SDK 57, so that the memory regression is fixed and the release
hold is lifted before the final step.
**Acceptance Criteria**

1. Given SDK 57 with React Native 0.86.3, when prebuild runs, then it cleans native folders by
   default and every config plugin is re-proved against a clean tree (D4).
2. Given `expo` 57.0.17 or later, when Release memory is measured against the Step 1 control,
   then it is within 10% on Android and 20% on iOS (10% until 2026-12-27) and the release hold lift
   is recorded (D12).
3. Given iOS on Xcode 26.x, when the app builds, then the iOS scene lifecycle is opted in (D14).
   **Prerequisites:** CC-6.15c.
   **Sources:** spec-6-15 D1 table row 3 (line 63), task line 275, D4, D12, D14.
   **Dev Notes:** CC-6.15c rebased the react-native-screens removal listener backport (upstream PR
   4413, v4 backport PR 4637) onto the SDK 56 pin and renamed it
   `patches/react-native-screens+4.26.2.patch`, applied by the `patch-package` postinstall. When
   this step moves react-native-screens to 4.28.0 or later, delete the patch, its guard test
   (`scripts/lib/react-native-screens-listener-patch.test.mjs`) and the postinstall together.
   Below 4.28.0, rebase the backport onto the new version and rename the patch; the guard test
   fails until one of the two is done. CC-6.15c also added
   `patches/expo-dev-launcher+56.0.29.patch` (Android debug only: an icon or notification launch
   loads the last opened bundle, as 55.x and 57.x do). SDK 57's expo-dev-launcher has that branch,
   so delete the patch and `scripts/lib/expo-dev-launcher-last-bundle-patch.test.mjs` together.

**Story CC-6.15e: Expo SDK 58 upgrade and live font-scale fix**
As a member who changes the system text size while the app is open, I want every screen to
relayout at the new size, so that enlarged text is never clipped.
**Acceptance Criteria**

1. Given SDK 58 with React Native 0.88.x, when `npx expo-doctor` runs and Debug and Release builds
   are made for Android (every shipped ABI) and iOS from a clean prebuild, then doctor reports
   nothing and every build succeeds (CC-6.15 AC1).
2. Given each Story 6.8 font workaround, when the step closes, then each is deleted with its
   tests or kept with its recorded reason, and the D5 verdicts are recorded with their
   measurements (AC2).
3. Given Android and iOS, Debug and non-debuggable Release, when the system font scale changes
   live with Home, Community, Settings or the composer open, then the live font proof asserts the
   complete fix with its below-0.87 branch deleted (AC3).
4. Given every Step 4 row of D4, when the step closes, then the strict TypeScript API,
   expo-router 58, `SceneDelegate.swift`, R8 keep rules with Release minify on, the `NODE_ENV`
   env-file selection and the foreground notification default are in place, and the targeted R8
   reflection mutant turns the check red.
5. Given a member who bought through the RevenueCat Test Store on the previous build, when the
   SDK 58 debuggable build installs over it on the Android emulator and the iOS simulator, then
   the entitlement survives and a restore succeeds (D15).
6. Given an SDK 54 install, when the SDK 58 build installs directly over it, then the upgrade
   succeeds (D13), and iOS 27 simulator and resizable iPad checks pass for the Xcode 27 artifact
   (D14).
7. Given SDK 58 packages, when the mobile vitest suite starts, then both Expo internal imports
   resolve and the console guard still rejects the missing-`ExponentConstants` warning (AC5).
   **Prerequisites:** CC-6.15d.
   **Sources:** spec-6-15 D1 table row 4 (line 64), task line 276, acceptance criteria lines
   284-292 (line 290, D7, excluded), D4, D5, D13, D14, D15.

### Epic 6 refinement decision

The product brief requires follow and unfollow behavior from feed and profile views. FR4 and the
original Epic 6 story set require reactions and comments without defining a follow graph or public
community profile. Keep the Following filter disabled until product chooses one of these changes:

1. Add separately sized follow-graph, community-profile, privacy, and feed stories.
2. Amend the brief and UX specification to remove Following from the Community Beta promise.

This decision does not block drafting Story 6.2. It must close before Community Beta sign-off.

---

## Epic 7: First-use clarity and member reliability

Make CoutureCast simple enough for a teen to use without help, make every save stick, and fill an
empty account with useful outfits before the member uploads anything. Evidence, target layout,
sequencing and guardrails: `_bmad-output/implementation-artifacts/epic-7-context.md`. Reviews:
`_bmad-output/implementation-artifacts/reviews/epic-7-codex-review.md` and
`_bmad-output/implementation-artifacts/reviews/epic-7-ux-review.md`.

_Numbering: this planning Epic 7 is unrelated to brief Epic 7 (Cross-Platform Delivery), which
maps to planning Epic 3. CC-6.16 and CC-6.17 live in `sprint-status.yaml` and their spec files
under `_bmad-output/implementation-artifacts/`; CC-6.15b to CC-6.15e are listed under Epic 6._

**Rules for every story in this epic**

1. Web and native ship together unless the story says otherwise.
2. Phone-width checks use 390 x 844 CSS px on web, with the fold at 390 x 664, and the smallest
   supported phone on native.
3. Every member-facing story names the tab and screen it changes and passes the screen budget
   guard (CC-7.10) and the UX bars below.
4. A guardian-pending teen can use Today, Looks, Shuffle, Swap and Save with the same tap counts
   as an approved member. Capture and posting show their pending state only when tapped.
5. Testers are named by role only. Production evidence is redacted.

**UX bars**

| Bar                                | Threshold                                                                                                                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time to first outfit, guest        | Median 30 s or less from opening the app, age check included (study)                                                                                     |
| Time to Today's outfit, member     | Outfit picture visible within 2 s of a cold load at p75 on throttled 4G                                                                                  |
| Taps to save a look                | 1 from any look surface                                                                                                                                  |
| Taps to any saved look             | 2 or fewer from any tab                                                                                                                                  |
| Taps to the camera or file chooser | 1 from Closet, 2 from Today                                                                                                                              |
| Taps to Plan                       | 1 from Today                                                                                                                                             |
| Above the fold                     | Today: weather line, outfit picture, primary action. Closet: four tiles or Add. Looks: two saved looks or one idea. Community: first photo within 300 px |
| Primary actions                    | Exactly one per screen                                                                                                                                   |
| Interactive targets above the fold | 7 or fewer, excluding the tab bar, garment tiles and look tiles                                                                                          |
| Chip rows                          | At most one per screen                                                                                                                                   |
| Container levels                   | Page and card only; no card inside a card                                                                                                                |
| Paragraphs and labels              | No paragraph over two lines at 390 px; button labels of 3 words or fewer                                                                                 |
| Screen height                      | Today 1,688 px or less; chrome above the Closet grid 160 px or less                                                                                      |
| Layout stability                   | Shift score 0.1 or less per tab load and switch; zero shift after a tap                                                                                  |
| Contrast                           | Text 4.5:1; large text and icons 3:1; light and dark                                                                                                     |
| Touch targets                      | 44 x 44 CSS px or pt with 8 px spacing                                                                                                                   |
| Text size                          | Body 16 px; labels 12 px minimum; 200% text at 320 px without clipping                                                                                   |
| Save feedback                      | State change within 100 ms; Saved within 1 s at p95 or "Still saving"                                                                                    |
| Reading level                      | US grade 6 or below for English member-facing strings                                                                                                    |
| Motion                             | 200 ms or less; instant under reduced motion; no autoplay                                                                                                |

**Target layout**

Five tabs in this order on web and native: Today, Closet, Looks, Community, Profile. Today decides
what to wear. Closet holds the member's pieces. Looks holds saved looks, capsules, ideas and the
plan. Community holds the feed. Profile holds account, places, style, Premium and sign out. The
Closet label ships with CC-7.11 (CC-7.8 dropped, see its note); routes and test ids keep `wardrobe`.
Wireframes: the UX review.

**Stories**

### Lane A: reliability

**Story CC-7.1: Shared save, undo and status feedback**
As a member, I want every save, delete and change to tell me clearly what happened, so that I
trust the app.
**Acceptance Criteria**

1. One shared component on web and native provides Save, Saving, Saved and Failed states and a
   bottom status bar with up to two actions (View, Undo, Retry) shown for 5 seconds.
2. Saving shows within 100 ms. Saved shows only after the server commits; a slower commit shows
   "Still saving". Failed keeps the content on screen with "Could not save. Try again." and Retry.
3. Offline, network actions show "You are offline" and keep the content on screen; one offline
   line sits under the top bar until the connection returns.
4. Undo is available for save, unsave and swap or shuffle on an unsaved look.
5. Each state is announced once to screen readers. The bar never covers the primary button or the
   tab bar.
   **Prerequisites:** none.

**Story CC-7.2: Saved looks follow the account**
As a member, I want a look I save to be there on any device after reload, so that saving means
something.
**Acceptance Criteria**

1. Style this piece saves, reopens and removes looks through the API with ownership and revision
   checks. A saved look stores stable slot and item ids, the weather preset and an ordered
   composition snapshot, so reopening reproduces the saved slot order and swaps on web and native.
2. Save uses CC-7.1. A retry after a lost response creates one record.
3. An authenticated member can save and reopen with browser storage unavailable (strict cookie
   settings, in-app browsers, full storage).
4. A saved look whose garment is missing shows an explicit placeholder; a look whose garment tags
   changed shows "Needs review". Neither is dropped silently, and saved looks render when the
   garment photo is unavailable.
5. The Home sample "Save" uses the same account list. Until CC-7.12 ships, saved looks open from a
   "Saved looks" row at the top of the Closet screen.
6. Playwright proves save, reload, reopen and remove in a second browser context for the same
   member, including a context with storage blocked. Native tests prove the same against the API
   contract.
   **Prerequisites:** CC-7.1, CC-4.3.
   **Facts:** today the look is written only to `localStorage` by `updateSaved` in the web
   `style-piece-panel.tsx`, by design in `_bmad-output/plan-style-one-piece.md`. When the app
   shell's storage probe fails, `layout.tsx` installs an in-memory store, so a save appears to work
   and is gone on reload. `parseStylePieceRecipes` drops looks whose garment tags changed. Web
   announces the saved notice to screen readers only. Home sample bookmarks use a second list,
   `couturecast.member-sample-bookmarks`.

**Story CC-7.3: Import device-saved looks for the same member**
As a member who saved looks before CC-7.2, I want them in my account, so that I lose nothing.
**Acceptance Criteria**

1. On signed-in load, looks saved on the device under the same authenticated member import once
   per stable source id, after server validation of garment ownership. Imports stay retryable until
   acknowledged and produce no duplicates on concurrent retries.
2. Valid imported looks that no longer resolve enter the "Needs review" state.
3. Guest data keeps the reviewed CC-6.16 comfort-only carryover. No guest look or device data from
   another account imports into the signed-in account.
4. After a successful import the device lists are removed and saved looks appear only in the
   account list.
5. Tests cover tampered references, two accounts on one device, an account switch during import
   and concurrent retries.
   **Prerequisites:** CC-7.2.

**Story CC-7.4: Community post edits persist**
As a member, I want my title and description edits to stay after refresh, so that I can fix my
posts.
**Acceptance Criteria**

1. Reproduce first with a controlled account at phone width: title-only, caption-only and combined
   edits through the editor. Record the PATCH status, the committed revision, and the feed and
   detail readback after reload. Record the root cause in the story file and scope the fix to the
   reproduced path.
2. Title and caption edits persist through the API. Refresh, another browser and native show the
   edited text, and an already-open second client updates without overwriting a newer revision.
3. Each outcome has its own message: saved, rejected by screening, screening unavailable, stale
   revision, and "No changes" for an unchanged payload (which keeps its revision). Rejected or
   unavailable screening leaves the approved text visible and keeps the attempted text in the
   editor.
4. If screening moves before the transaction, the decision binds to the normalized text and policy
   version, and the existing locks recheck eligibility, sanctions, ownership, visibility, revision
   and quota before committing. Tests cover revocation and a competing edit during screening.
5. After a successful edit the card and detail show the new text at once with an "Edited" label.
6. The end-to-end test edits both fields, reloads and reads them back from the feed and the post
   detail; an API integration test covers the reproduced failure.
   **Prerequisites:** CC-6.1, CC-6.2b, CC-7.1.
   **Facts:** the edit writes through `PATCH /api/v1/community/posts/:postId/text` and updates the
   screen only on success. Text screening runs inside the 7-second privacy transaction
   (`community-privacy.ts`). Web and native already apply `post.text_changed` through the shared
   reconciliation in `packages/api-client/src/community-sync-state.ts`. Playwright already covers
   editing both fields with reload readback (`playwright/tests/community-post-text.spec.ts`), so the
   reported failure may come from a stale read, a failed write or failed client reconciliation.

**Story CC-7.5: Garment detail and tag edit**
As a member, I want to open a garment and fix its tags, so that my closet stays accurate.
**Acceptance Criteria**

1. Tapping a ready garment opens its detail with a back control, the photo, category, material and
   comfort range.
2. The member edits tags; Done saves with CC-7.1 states, and the change shows after reload on web
   and native.
3. Garment images use color plus category as alt text ("Blue top").
4. Style this piece opens from the garment detail.
   **Prerequisites:** CC-4.2, CC-7.1.
   **Facts:** the API already exposes tag update and delete routes (`wardrobe.controller.ts`); the
   gap is web and native management of ready garments.

**Story CC-7.6: Garment delete**
As a member, I want to remove a garment, so that my closet shows only what I own.
**Acceptance Criteria**

1. Deleting a piece used by no saved look shows "Deleted" with Undo for 5 seconds. Deleting a
   piece used by saved looks or capsules asks once and names how many looks it affects.
2. On success the piece leaves active closet results, capsules keep their current behavior and
   saved looks show the missing-piece state from CC-7.2.
3. The member returns to the grid at the same scroll position.
4. Tests cover retry, legal hold and the asynchronous retention purge.
   **Prerequisites:** CC-7.2, CC-7.5.

**Story CC-7.7: Signed-in shell without flashes**
As a member on a phone, I want screens to stay still while they load, so that I do not tap the
wrong thing.
**Acceptance Criteria**

1. Signed-in members never see signed-out or sample content before their own. Session resolution
   shows the fixed app shell with a neutral placeholder.
2. The tab bar, header and visible controls keep their position until loading completes, on web
   and native.
3. A section whose emptiness is unknown at first paint renders nothing until its data arrives,
   then appears only below the fold or at the end of the screen. No content is inserted above the
   viewport after the first tap on a screen.
4. Returning to a tab within the session shows its last content and scroll position at once and
   refreshes in place.
5. Rebaseline at 390 x 844 on production. A Chromium check runs cold navigation and scripted tab
   switches against fixed empty, populated and delayed responses, measures the full transition
   including shifts after input, and fails above 0.1 in the PR gate. Later stories enforce the
   budget for each surface in the PR that defines its final layout.
6. Transitions last 200 ms or less and become instant under reduced motion.
   **Prerequisites:** CC-3.6.
   **Facts:** the 2026-11-21 walk at 500 CSS px measured a Home cold-load shift score of 0.574,
   with the signed-out sample outfit replaced by the member's outfit.

### Lane B: clarity

**Story CC-7.8: Teen and adult usability studies**

_Status: dropped (owner decision 2026-11-26, recorded in CC-7.10 D8). No formal study rounds
run. The product owner uses her own account and comments after Epic 7 ships, and those comments
become stories. The baseline, midpoint and exit gates below no longer block any story; the
criteria stay for reference._

As the product owner, I want proof that teens can use the app unaided, so that Epic 7 ends on
evidence.
**Acceptance Criteria**

1. Use the protocol in `_bmad-output/test-artifacts/first-use-phone-study.md` on isolated phone
   builds with guest, empty-member, populated-member and guardian-pending accounts and pre-approved
   test posts. Recruit at least three teens aged 13 to 17 (guardian permission and teen assent) and
   three adults per round. Use a fresh cohort or counterbalance build order.
2. Keep the existing task cards and add: find a saved look after reopening the app, edit a post's
   title and caption, and check the Closet tab label.
3. Run three rounds: baseline on the current build before Lane B changes the tested tasks,
   midpoint after CC-7.17, and exit after the last member-facing story in the epic.
4. Midpoint and exit bar: 100% unprompted completion; median time to first outfit under 30 seconds
   in each cohort; at least five of six participants state the job of Today, Closet, Looks and
   Community after five seconds; correct first tap on at least 80% of attempts; median ease of 6
   or higher on a 7-point scale for every task; zero reports of clutter or confusion, each remark
   recorded with its screen.
5. Record anonymous results only. Findings that miss the bar become stories before the epic
   closes.
   **Prerequisites:** none for the baseline.

**Story CC-7.9: One app shell and visual system**
As a member, I want every tab to look like the same app, so that I always know where I am.
**Acceptance Criteria**

1. Every tab and sub-screen uses one page surface, a 56 px top bar with title and optional back,
   one card level and the shared spacing and type scale, on web and native.
2. Light and dark follow the system setting on every screen. The dark page framing an inset light
   card on Home and Community is removed.
3. Color, type, spacing, radius and elevation tokens are published once and consumed by web and
   native. Gold appears only on the primary action, focus ring, active tab and Premium marks.
4. The CC-7.7 session placeholder renders this shell.
5. Every member-facing string on changed screens comes from the locale catalogs (Wardrobe strings
   are hard-coded English today).
6. Visual snapshots of each tab in light and dark at 390 x 844 and the smallest native phone.
   **Prerequisites:** CC-7.7.

**Story CC-7.10: Screen budget guard**
As the product owner, I want every screen checked against a clutter budget, so that later stories
cannot make the app busy again.
**Acceptance Criteria**

1. An automated check loads each tab at 390 x 844 with empty, populated and guardian-pending
   fixtures on web, and the matching native screens.
2. It fails on more than one primary button, more than seven interactive targets above the fold
   (excluding the tab bar and garment or look tiles), more than one chip row, a card inside a card,
   a paragraph over two lines, Today over 1,688 px, or chrome above the Closet grid over 160 px.
3. It fails on any Home or Today control whose only effect is an analytics event.
4. It runs in the PR gate within the CI time budget. Raising a limit needs a recorded owner
   decision in the story file.
   **Prerequisites:** CC-7.9.

**Story CC-7.11: Five-tab navigation and back pattern**
As a member, I want to reach my clothes and looks immediately, so that I never scroll to find them.
**Acceptance Criteria**

1. The tab bar shows Today, Closet, Looks, Community and Profile in that order on web and native,
   with one shared icon set, labels of 12 px or larger in sentence case and an active state that
   does not rely on color alone.
2. Each tab opens on its own content within the fold, with no banner, explanation or setup
   progress first. The Closet tab opens on the garment grid with Add as the one primary button; a
   populated account shows four tiles at 390 x 664 and an empty account shows Add.
3. Capsules move to Looks. Silhouette and closet setup move to a More menu and Profile > Style.
4. Every screen below a tab (garment detail, saved look, post detail, Plan, capsules, setup, each
   Profile row) shows a top bar with a back arrow and a title. Overlays close with X, Escape,
   swipe down and system back, and return focus to their opener. Browser back and the native back
   gesture restore the parent's scroll position; a direct entry without history goes back to the
   parent tab.
5. Tests prove each tab's first content above the fold and a working back control on every named
   sub-screen.
   **Prerequisites:** CC-7.9, CC-7.10.

**Story CC-7.12: Looks tab for saved looks, ideas and plans**
As a member, I want one place for every outfit I saved, new ideas and my week, so that I always
know where a look is.
**Acceptance Criteria**

1. Looks has Saved, Ideas and Plan segments. It opens on Saved when the member has a saved look
   and on Ideas otherwise.
2. Saved lists saved looks and capsules newest first as picture tiles with a name and one state
   line (saved date, "1 piece missing", "Needs review"). Filters: All, Today, Capsules.
3. Ideas shows sample looks until CC-7.22 ships the lookbook.
4. Plan shows the Premium week. Free members see a sample week, one line on what Premium adds and
   one Upgrade button; no other screen shows a Planner lock. Today's "Plan your week" row opens
   Plan in one tap for every member.
5. `/wardrobe/capsules` redirects to Looks with the Capsules filter. Every save confirmation's View
   opens the saved look in Looks, and the Closet "Saved looks" row from CC-7.2 is removed.
6. Tests prove each segment's first content above the fold at 390 x 664, deep links to a saved look
   with back to Saved, and no lock outside Plan for a free account.
   **Prerequisites:** CC-7.2, CC-7.11, CC-5.5.

**Story CC-7.13: Calm Today with one primary job**
As a teen member, I want Today to show me what to wear without noise, so that I can decide in
seconds.
**Acceptance Criteria**

1. At 390 x 844 Today opens on one weather line, one outfit card and one primary action. Below it
   show at most a closet strip (recent pieces, or one "Add your first piece" row when empty), a
   "Plan your week" row and one Community row that hides when no eligible post exists. Any
   sponsored teaser counts as that Community row and keeps its CC-6.7b disclosure and opt-out.
2. Remove from Home on web and native: the analytics-only actions ("Preview outfits", "See the
   planner", "Start wardrobe upload"), the Daily ritual marketing hero and header tagline, the
   Personal, Community and Sponsored chip row, the embedded Community feed with its climate chips,
   reactions and Report controls, and the Lookbook Prism heading. Sign out moves to Profile.
   Native keeps one morning, midday and evening control, shown only when the forecast differs.
3. If the forecast is unavailable, show a labeled sample look with a weather-setting action.
4. Today is 1,688 px or less in empty, populated and forecast-unavailable fixtures at default text
   size. At 320 px and 200% text, scrolling is allowed and every control stays reachable.
5. Native Today matches the web layout; the hourly ribbon opens from the weather line. A native
   screenshot at the smallest supported phone is attached to the PR.
   **Prerequisites:** CC-7.11, CC-7.12.

**Story CC-7.14: Today's outfit as a picture**
As a teen member, I want to see today's outfit as clothes, so that I can decide at a glance.
**Acceptance Criteria**

1. Today's outfit renders as a composed picture of its pieces on web and native: the member's
   garment photos where used and catalog illustrations for the other slots.
2. The card shows a short look name and one weather reason ("Warm enough for 9 to 14 C"). Comfort
   notes, badge details and Shop this look move to the look's detail, which keeps the CC-5.1
   disclosure.
3. A missing or failed photo shows the catalog illustration for its slot.
4. The picture reserves its size before images load and passes the CC-7.7 budget.
5. Each piece is a 44 px target that opens Swap. "Wear this" saves the look for today through
   CC-7.2.
6. Visual snapshots cover a full closet, an empty closet, a missing photo and dark mode at
   390 x 844 and the smallest native phone.
   **Prerequisites:** CC-7.2, CC-7.13.

**Story CC-7.15: Calm Community with an empty state**
As a member, I want Community to show looks quickly and tell me when there are none, so that it
never feels broken.
**Acceptance Criteria**

1. Community opens on a title row with Post, one "Your climate" filter that opens a sheet with All
   climates and the six bands (the explainer paragraph moves into the sheet), the weekly challenge
   as one dismissible row, then the feed. City Spotlight posts join the feed labeled "Near you".
2. Cards show the photo, title, author and one reaction row; a card opens its detail in one tap.
   A "..." button on each card offers Report or Withdraw in one tap, preserving the current
   reporting flow.
3. With no eligible posts in the member's climate, show "No looks in your climate yet" and one "See
   all climates" button. Restricted and unavailable feeds keep their own states. Moderation, blocks,
   age eligibility and rollout gates are unchanged.
4. Verify zero eligible posts and two approved posts from other synthetic members on isolated
   builds, with long localized labels and enlarged text.
   **Prerequisites:** CC-7.11.

**Story CC-7.16: Calm Closet and Profile**
As a member, I want Closet and Profile to show only what I need, so that the app does not feel
busy.
**Acceptance Criteria**

1. Closet shows the title row with Add and More, one category chip row, then the grid. Cards show
   the photo and short name; a badge appears only when the member must act (Needs tags, Failed,
   Processing), with text and an icon colored by meaning. Setup progress is one row after the grid
   until setup completes.
2. Profile lists Account, Places, Style, Premium, Notifications, Language and About and privacy as
   one-line rows with their current value, each opening a sub-screen with back, then Sign out.
   Planner leaves Profile for Looks > Plan; the About button leaves Home's header.
3. Help text is one line with "Learn more".
4. Verify 200% text at 320 px with no clipped labels, light and dark, and long localized labels.
   **Prerequisites:** CC-7.11.

**Story CC-7.17: Teen voice and copy**
As a teen member, I want the app to talk like me, so that it feels made for me.
**Acceptance Criteria**

1. A short voice guide in the design system: second person, short sentences, school, weekend and
   going-out situations, no fashion jargon without a picture, no percentages or match scores.
2. Every member-facing English string on the five tabs and first run reads at US grade 6 or below,
   with button labels of three words or fewer.
3. Commute, office and meeting language leaves Home, the sample catalog descriptions and the share
   card.
4. All supported locales receive the new strings; long translations wrap without clipping at
   320 px.
   **Prerequisites:** CC-7.9.

### Lane C: fill the empty app

**Story CC-7.18: Find mini skirts, tights and socks**
As a member, I want to find the pieces I wear in sample looks, so that looks match my style.
**Acceptance Criteria**

1. In the sample picker with All and Cool or Mild weather, a member can find, preview and swap a
   mini skirt, tights or socks, then save and reopen the look.
2. The swap sheet groups options by type, lists weather-appropriate options first and shows at
   most 12 before "Show more". The current piece is marked; choosing it again closes the sheet.
   **Prerequisites:** CC-6.16, CC-7.2.
   **Facts:** the catalog already has `mini-skirt`, `opaque-tights`, `ribbed-socks` and
   `mini-and-tights` (`packages/utils/src/sample-wardrobe/catalog.ts`); the tester could not find
   them in the tested build.

**Story CC-7.19: Garment subtypes**
As a member, I want my pieces tagged by type, so that looks use the right skirt, boots or layer.
**Acceptance Criteria**

1. Define a short list of subtype ids with sample coverage per look, including mini, midi and maxi
   skirts; tights, socks and leggings; camisoles, tanks and crop tops; moto, ankle and knee boots;
   blazers and moto jackets.
2. Tagging, Closet filters, the swap sheet and the generator use subtypes. Existing garments read
   with their category and an unset subtype.
3. The swap sheet lists the member's own pieces first.
4. Shared utilities tests cover the subtype list, coverage per weather preset and locale strings.
   **Prerequisites:** CC-7.18, CC-7.5.

**Story CC-7.20: Account style profile**
As a new member, I want to tell CoutureCast my style quickly, so that suggestions fit me before I
upload anything.
**Acceptance Criteria**

1. Style mood is asked inline on the first look as one row of four picture choices. The other
   questions (colors, textures, fit, pieces to avoid) form an optional "Tune my style" flow of at
   most three screens, each with Skip, reachable from Today and Profile > Style. No question blocks
   the first look or sign-up.
2. Every choice is a picture with a short label; colors are swatches; pieces to avoid are toggles
   on illustrations. No free text and no body measurements or photos.
3. Answers save to the account as each screen completes, show after reopening Profile > Style, can
   be cleared to restore default ranking, and replace the device-only sample preferences.
4. Today and Looks offer a temporary temperature and mood override for the day.
5. At least five of six pilot participants who start "Tune my style" finish it within 60 seconds.
   **Prerequisites:** CC-2.1, CC-6.16.

**Story CC-7.21: First run with the look first and the account on save**
As a new visitor, I want to see a look I like before I answer questions or sign up, so that I know
the app is worth it.
**Acceptance Criteria**

1. Guest Today shows one sample look teaser and "Show me looks" as the only primary action; Sign in
   and Create account are text links.
2. After the existing 13+ age check, the visitor sees a complete look with the mood row, Shuffle,
   Swap and Save, within 30 seconds median of opening the app.
3. Save opens a sheet asking for a free account. Sign-up reuses the age check's birthdate; cancel
   returns to the same look.
4. After sign-up, the CC-6.16 review screen shows the mood and colors chosen as a guest next to the
   comfort settings, and only confirmed answers carry over. The saved look then appears in Looks >
   Saved with the CC-7.1 confirmation.
5. A guardian-pending teen lands in the same place with the same tools.
6. End-to-end tests cover adult, approved teen and guardian-pending teen paths, cancel at each
   step and the under-13 block.
   **Prerequisites:** CC-6.16, CC-7.2, CC-7.12, CC-7.20.

**Story CC-7.22: Lookbook with shuffle and pinned pieces**
As a member with an empty or small closet, I want complete looks for today's weather in my style,
so that the app is useful on day one.
**Acceptance Criteria**

1. Looks > Ideas shows one look at a time for the selected mood, with the member's moods as one
   chip row. Today shows only the top look as its outfit for an empty or small closet. No other
   screen embeds lookbook cards.
2. For an empty account, three complete catalog looks are available, one per mood, built by the
   rule-based selector from the style profile and weather, each with one weather reason.
3. Each piece has a pin. Shuffle replaces every unpinned piece and keeps the look weather
   appropriate. Pinned state survives reload until the look is saved or reset.
4. Looks save through CC-7.2 in one tap.
   **Prerequisites:** CC-7.2, CC-7.12, CC-7.18, CC-7.20.

**Story CC-7.23: AI-written look ideas (text only)**
As a member, I want looks described and ranked by an AI stylist, so that ideas feel personal.
**Acceptance Criteria**

1. Record the provider decision with a pinned provider, model and version (default: Vercel AI
   Gateway with a current Claude model), its retention and no-training terms, cost per call, the
   timeout, per-account quota and total spend cap.
2. One server module owns model calls: prompts in source control, structured output validation,
   rate limits, spend caps, timeouts and telemetry. Inputs are enumerated style preferences, coarse
   weather and catalog ids only; prompts, outputs, account ids and location never enter telemetry
   or fixtures.
3. Model output is untrusted: only known slot and item ids and bounded plain text pass; results for
   an older request, session or account are dropped; body, age, identity and attractiveness
   inferences are excluded; unsafe suggestions are filtered before display.
4. The lookbook shows the rule-based look within 1 second. A generated look replaces it only if
   the member has not touched the look; otherwise "New ideas ready" appears and nothing moves.
   Timeout or provider failure keeps the rule-based look.
5. CI covers valid output, invalid output, timeout, unsafe output and cap exhaustion with zero live
   model calls. p95 generation is 5 seconds or less on the agreed fixture workload.
   **Prerequisites:** CC-7.22, CC-0.11, CC-1.4.

**Story CC-7.24: Photo AI consent and processor approval**
As a parent and as a member, I want photos sent to an AI model only with clear permission, so that
teen data stays safe.
**Acceptance Criteria**

1. An approved age-by-feature consent matrix covers every photo AI feature before any image call
   is enabled. External image processing starts off.
2. Consent is versioned and scoped to feature, input class and provider, with guardian approval
   where the matrix requires it and teen assent. It is revocable from Profile.
3. The server checks active consent before dispatch and before saving or returning a result. On
   revocation, pending dispatch stops, late results are discarded and the documented deletion path
   runs.
4. A processor list names every party that receives member data (gateway, model provider, queues,
   observability) and the permitted fields per feature. Photos are stripped of metadata and read
   through fresh authorized reads; signed URLs never leave the server.
5. Every photo feature offers the manual flow with consent off.
6. Tests cover missing, expired and revoked consent and account switching.
   **Prerequisites:** CC-7.23, CC-0.11.

**Story CC-7.25: Suggested Community descriptions**
As a member posting a look, I want a short description suggested for me, so that posting is quick.
**Acceptance Criteria**

1. After photo selection the composer offers one "Suggest a description" button. For an eligible,
   consenting member it returns an editable one or two sentence draft within 5 seconds, marked
   "Suggested" until the member edits or accepts it.
2. The color-cue or manual path stays available on decline, timeout or invalid output.
3. A response for an older photo, session or composer revision leaves the current text unchanged.
4. Publishing applies the existing text and image screening.
   **Prerequisites:** CC-7.24.

**Story CC-7.26: Clean garment cutouts**
As a member adding a garment, I want a clean cutout, so that my closet looks good.
**Acceptance Criteria**

1. On fixed labeled photos of plain, cluttered, pale-on-pale and patterned scenes, accepted masks
   keep at least 95% of labeled garment pixels and remove at least 90% of labeled background
   pixels. Otherwise the original photo is kept.
2. Saved and previewed assets have identical decoded pixels.
3. An on-device or server model needs no external processor; an external one requires CC-7.24.
   **Prerequisites:** CC-4.1.

**Story CC-7.27: Suggested tags that are right**
As a member adding a garment, I want tags filled in correctly, so that capture takes seconds.
**Acceptance Criteria**

1. On a named held-out set, top-1 accuracy is at least 90% for category and 80% for subtype,
   counting abstentions as misses.
2. Only confident, untouched fields are prefilled. One screen shows the cutout and each suggested
   tag as a selected chip; "Looks right" is the primary button; a low-confidence field shows "Pick
   one" and blocks "Looks right" until chosen.
   **Prerequisites:** CC-7.19.
   **Facts:** web already preselects confident category, material and comfort suggestions when
   inference returns them (`garment-tagging-modal.tsx`); the tested garment opened with manual
   selections.

**Story CC-7.28: Add several photos at once**
As a member, I want to add several garment photos in one go, so that building my closet is not
tedious.
**Acceptance Criteria**

1. Select up to five existing garment photos, review each and save the confirmed entries in one
   action ("Add 4 pieces").
2. Each item keeps its own status; failed items retry without duplicates.
3. Cancel or failure clears transient images.
   **Prerequisites:** CC-7.27.

**Story CC-7.29: Several garments from one flat-lay photo**
As a member, I want to add a whole outfit laid out on a bed from one photo, so that I add pieces
faster.
**Acceptance Criteria**

1. The member picks one flat-lay photo; the app detects each garment and shows the cutouts in a
   grid, each kept by default with Remove and Edit tags.
2. Photos with a detected person and uncertain crops are rejected before any external send or
   durable save.
3. Staging is private and scoped, purged within 15 minutes on cancel, failure or completion. Only
   confirmed masks are saved; metadata is stripped; staging never appears in logs.
4. One successful confirmation creates one garment per kept item; a retry after timeout returns
   existing successes.
5. Worn-outfit photos need a separately approved design and stay out of this story.
   **Prerequisites:** CC-7.24, CC-7.28.

### Lane D: keep members coming back

**Story CC-7.30: Style this piece with my own garments**
As a member, I want Style this piece to pair my garment with my other clothes, so that the looks
are ones I can wear today.
**Acceptance Criteria**

1. Given an eligible anchor and a weather-compatible owned companion, the owned item shows before
   comparable catalog items. Missing slots fill with catalog pieces; an unavailable photo shows a
   placeholder.
2. Looks cover school, weekend and going out for the selected weather.
3. Verify empty, sparse and populated closets. Save and reopen use CC-7.2.
   **Prerequisites:** CC-7.2, CC-7.5.

**Story CC-7.31: Wear log**
As a member, I want to log what I wore, so that the app learns what I use.
**Acceptance Criteria**

1. "Wear this" on Today and on any saved look logs at most one wear per owned garment per
   member-local day. Catalog pieces create no wear rows.
2. The day's logged state shows after reopen, with undo.
   **Prerequisites:** CC-7.2, CC-7.14.

**Story CC-7.32: Closet insights**
As a member, I want to see what I wear most and least, so that I use more of what I own.
**Acceptance Criteria**

1. One collapsed row at the top of Closet ("You wore 40% of your closet this month") opens a
   sub-screen with most worn and not worn in 30 days. Today shows no statistics.
2. Closet use = active garments worn at least once in the last 30 local days divided by active
   garments. A zero denominator shows "No garments yet".
   **Prerequisites:** CC-7.31.

**Story CC-7.33: Trips**
As a member traveling, I want a look for each day of a trip, so that I plan the trip in one place.
**Acceptance Criteria**

1. Trips live in Looks > Plan below the week. A trip covers 1 to 14 destination-local dates.
2. Forecast shows only for dates with data; others read "Forecast unavailable".
3. The member saves one chosen look per date. Trip dates and destinations stay private.
4. The Planner entitlement for trips is decided before drafting.
   **Prerequisites:** CC-1.1, CC-1.2, CC-7.12, CC-7.22.

**Story CC-7.34: Packing list**
As a member traveling, I want a packing list from my trip looks, so that I pack only what I need.
**Acceptance Criteria**

1. The list combines repeated items by stable item id and marks owned items apart from catalog
   suggestions.
2. Checklist state persists across reopen and devices.
   **Prerequisites:** CC-7.33.

### Epic 7 product decisions

1. **Virtual try-on.** It needs body images and teens are the main audience, so it stays outside
   Epic 7 until the owner decides on a separately gated story.
2. **Social follow graph.** The Epic 6 refinement decision still applies; Epic 7 adds no following.
3. **Competitor features.** Adopted: pinned shuffle (CC-7.22), week calendar (Looks > Plan), one
   piece styled several ways (CC-7.30), chosen palettes (CC-7.20), garments from a flat lay
   (CC-7.29), trips (CC-7.33). Covered by existing work: Community feed, the Premium week planner
   and the palette advisor under Profile > Style. Deferred, because each adds a surface Epic 7
   removes: collage canvas, moodboards, outfit-selfie posts, inferred color season with closet
   compatibility, and shopping match scores.
4. **Closet label.** Superseded 2026-11-26: with CC-7.8 dropped, CC-7.11 ships the Closet label
   and the owner's post-epic review confirms it. Original decision: the tab label changes from
   Wardrobe to Closet only if the CC-7.8 baseline
   confirms it with teens.

---

## Epic 8: Deferred backlog burn-down

Close the open items in the deferred-work ledger and the story specs that can be built and proven
on a laptop and in GitHub Actions jobs that run against localhost, while preview and production
deploys are paused (Vercel Hobby, until 2026-12-30). Each story is one pull request. Context,
sequencing and the source sweep: `_bmad-output/implementation-artifacts/epic-8-context.md`.

_Ledger citations: `L<n>` is a line in `_bmad-output/implementation-artifacts/deferred-work.md` at
main `053f7d479`. Every item below was re-verified as open against main on 2026-12-01._

**Rules for every story in this epic**

1. Every acceptance criterion is proven locally or in a localhost CI job. Nothing in this epic
   waits on a live deploy, an app store, a vendor, legal review or an owner call.
2. The acceptance criteria and the ledger or spec lines they cite are the whole scope. A gap found
   while building goes to the coordinator; the story does not widen on its own.
3. When a story merges, every ledger or spec item it closes is marked closed at its source with
   the PR number, and `sprint-status.yaml` moves the story to done.
4. Database, API integration and Playwright runs use an isolated `DATABASE_URL` and
   `INTEGRATION_TEST_DATABASE_URL`; none of them touch the local Supabase on port 54322.

**Out of scope for Epic 8**

Blocked on deploys, stores, vendors, legal or owner decisions, and listed here so nobody re-adds
them: production E2E and live checks; production enablement of CC-8.2; the external SLA alert
(L1402-1405); the CC-6.15 D7 production-shaped run and D11 store gates; store purchase E2E (L111);
hosted worker operations, including the worker pooler move (L1421-1423), the hosted memory
measurement (L1500-1502) and the Northflank image deploys for CC-8.11 and CC-8.13; the
staged-upload legal hold residual (L1491-1493); WeatherAPI depth on a paid plan (L722); a
silhouette vendor; CC-7.24 photo AI, which stays off; human review of nine community locales and
disclosure copy; appeals, a following graph, the teen
selfie notice, a guardian palette view, commerce jurisdiction, opt-in and console work, watch
tint, closet multi-recipe and challenge counts; the `feature_flags.updated_at` type; physical
device rows; the screening `canary-hosted` gate. The UX specification refresh for the five-tab
shell (UX-07 in the 2026-11-30 web UX audit) needs the UX designer in a separate session and stays
out of this epic. Member self-service account deletion left this list on 2026-12-26, when the owner
approved it as CC-8.17.

**Stories**

**Story CC-8.1: Email signup and database identity safety**
As a person signing up with my email, I want an account and birthdate tied to my address only
after I prove I own it, so that nobody can claim my email first.
**Acceptance Criteria**

1. Given an unauthenticated `POST /api/v1/auth/signup` with an email and a birthdate, when it
   completes, then no `User`, profile or comfort profile row exists for that address.
2. Given a person who verified the email code on web or native, when the client sends the
   birthdate with the bearer token of that verified identity, then the account is created with
   the age gate outcomes the current flow produces: adult, teen pending guardian consent, and
   refusal under the minimum age.
3. Given an account row that already exists for an address, when a request without that
   address's verified identity sends a birthdate for it, then the row and its birthdate are
   unchanged.
4. Given the web or native email signup screen, when a person signs up, then the email code is
   verified before the account and birthdate are stored, in the verified-identity-then-birthdate
   order the federated signup already uses (`needs_birthdate`, then attach profile).
5. Given a JWT whose verified email matches a `User` row linked to a different auth identity,
   when an RLS policy calls `private.current_app_user_id()`, then it does not return that row's
   id. A new migration removes the verified-email lookup per its `TODO(CC-0.11)`, binding the app
   user id to the auth identity with an auth hook or an ownership invariant.
6. Given the RLS actor matrix, the guardian consent paths and the Google sign-in suites, when the
   change is in place, then they pass unchanged, API integration tests on the pg17 harness cover
   the pre-registration attempt, and Playwright and Maestro cover the reordered email signup.
7. Given a guardian invitation, when it is created, then the accept token goes back only to the
   authenticated teen it belongs to, never to an unauthenticated caller; and when it is
   accepted, then no `User` row is created or bound for the guardian address and no consent is
   granted unless the caller proves they own that exact address (a verified email code or a
   verified session for it). API integration tests cover it with the guardian consent policy
   on, although it is off in production. (Added 2026-12-01 by the coordinator from the CC-8.1
   review, `backlog-coord/8.1-review.md`.)
8. Given an Auth user someone created with a password for an address before its owner
   confirmed it, when the owner's first verified email code binds that identity to an account,
   then the pre-registered password is replaced with a random value through the service role
   and the identity's other sessions are revoked, so the password never opens the account. The
   attack is reproduced locally with email confirmations on, as on hosted Supabase. (Added
   2026-12-01 by the coordinator from the CC-8.1 review, `backlog-coord/8.1-review.md`.)
   **Prerequisites:** CC-0.11, CC-6.17.
   **Sources:** `spec-6-17-google-sign-in.md:153-156` and `:603-604` (recorded as out of scope,
   existing behavior);
   `packages/db/prisma/migrations/20260420113000_add_guardian_shared_rls_policies/migration.sql:16-38`.
   **Facts:** `apps/api/src/modules/auth/auth.controller.ts:40-48` accepts `{email, birthdate}`
   with no guard; `auth.service.ts:139-160` creates the user, profile and comfort profile in one
   transaction before any email proof. The email code steps run client-side through Supabase
   (`apps/web/src/lib/web-session.ts:385-393`, `apps/mobile/src/lib/native-session.ts:333-344`)
   and never touch the birthdate. The federated routes (`auth.controller.ts:50-73`,
   `auth.service.ts:253-395`) already require a verified bearer before attaching a birthdate.
   Only the cited migration defines the identity function; the Supabase custom access token hook
   is commented out in `supabase/config.toml:248`.

**Story CC-8.2: AI look ideas on a direct OpenAI provider**
As a member, I want the AI-written look ideas from CC-7.23 to run on the provider the owner
approved, so that the feature can be switched on once deploys resume.
**Acceptance Criteria**

1. Given the story spec, when it is reviewed, then it records the provider decision: the OpenAI
   API called directly, a pinned model snapshot, cost per call, timeout, per-account quota and
   total spend cap, with links to the pricing and data-control pages used. It records the
   retention change against CC-7.23's request-level zero data retention requirement, the owner
   approval dated 2026-12-01, and that every request sets `store: false`.
2. Given a look ideas request, when the provider dispatches, then one provider module calls
   OpenAI in place of the Vercel AI Gateway route and keeps the CC-7.23 contract: text input of
   enumerated style choices, coarse weather and catalog ids only; JSON schema output; the 32 KiB
   response cap; one five-second deadline shared with budget accounting; the budget reservation
   before dispatch; and output validation that drops unknown ids and stale responses.
3. Given the server-only `OPENAI_API_KEY`, when the provider runs, then it reads the key at use
   time and the key never appears in logs, telemetry, fixtures, client bundles, test output or
   committed files. Live dispatch still requires `LOOK_IDEAS_ENABLED=true` and stays off in CI,
   test, the local test environment and Vercel preview.
4. Given `CI=true` and a key present, when the provider tests run, then they use a local stub and
   a test proves no request leaves the process. No CI job or test calls the real API.
5. Given the key in the root `.env.local`, when the builder runs one local synthetic smoke call,
   then the spec records only its outcome, latency and token counts.
6. Given a guardian-pending teen, when they open look ideas, then they keep the rule-based
   editor, and every CC-7.23 acceptance test passes.
   **Prerequisites:** CC-7.23.
   **Sources:** owner approval 2026-12-01 (backlog triage, AI addition);
   `spec-7-23-ai-written-look-ideas.md:82-103` (Gateway, zero retention and rollout notes) and
   `:128-137` (live dispatch switch); CC-7.23 AC1 in this file.
   **Facts:** `apps/api/src/modules/personalization/look-ideas.provider.ts` already sends a
   chat-completions request with a strict JSON schema to the Gateway URL, pinned to
   `anthropic/claude-haiku-5.5` with `zeroDataRetention: true`. Production enablement (Vercel
   env and the server switch) waits for deploys after 2026-12-30 and is outside this story.

**Story CC-8.3: Community backend correctness**
As a member and a moderator, I want the community backend to recover failed posts, page the feed
efficiently, clean up stray photos and report its queues, so that the feed stays correct as it
grows.
**Acceptance Criteria**

1. Given a post in `review_failed`, when an admin retries it, then one transaction moves the post
   back to `pending_review`, re-arms its outbox row and queues the job under
   `buildCommunityModerationJobId` after removing any retained job; an integration test against
   real Redis and PostgreSQL proves the post is screened again end to end, and the known-limit
   docblock in `admin.service.ts` is removed.
2. Given the seeded feed plan fixture, when `EXPLAIN ANALYZE` runs the feed page, then the keyset
   uses the row comparison `(published_at, id) < ($n, $m)`, the plan is an Index Scan on
   `LookbookPost_climate_band_status_published_at_id_idx` with the row condition in the index
   condition and no Sort node, 6.1-PLAN-04 pins the row form, and the feed paging specs return
   the same pages as before.
3. Given a storage object that no post, draft, moderation event or report references, when the
   new maintenance sweep runs after a grace window at least as long as the draft upload expiry,
   then the object is deleted and every referenced object survives; the sweep runs from the
   worker scheduler with its own log event and an integration test proves both paths.
4. Given reachable or unreachable Redis, when `GET /health` runs, then it reports per-queue BullMQ
   job counts from `Queue.getJobCounts()` within the existing health contract, or a stated
   unavailable result, and a test covers both.
   **Prerequisites:** CC-6.1, CC-6.2b.
   **Sources:** L1424-1426 (admin retry, review RF14); L1045-1086 (feed keyset); L1088-1106
   (orphaned storage objects); `apps/api/src/controllers/health.controller.ts:6-20`, with CC-0.4
   AC5 in this file and the CC-0.7 and CC-0.9 specs (queue depth metrics).
   **Facts:** `apps/api/src/admin/admin.service.ts:62-80` re-adds the job with no job id and no
   post update, and the processor skips posts outside `pending_review`.
   `community.repository.ts:467-474` builds the Prisma OR form, and
   `community-feed-query-plan.integration.spec.ts:320-322` asserts it. The maintenance service
   has no bucket listing. The health contract's count fields are optional, so `{}` passes today.
   Re-running the plan at production row counts waits for deploys.

**Story CC-8.4: Affiliate catalog validation and neutral fallback**
As a member, I want outfit cards to stay clean when a partner link breaks, so that I never hit a
dead shop link or an error.
**Acceptance Criteria**

1. Given the affiliate catalog, when the weekly scheduled job runs, then it validates every entry
   with the per-request rules (https, no userinfo, host equal to or a dot-suffix of the
   partner's `allowed_host`, `{clickToken}` present) and records a health result per entry and
   partner.
2. Given an entry or partner marked unavailable, when an outfit card renders on web or native,
   then the card shows without the shop action and no request returns
   `COMMERCE_OFFER_INVALID_MESSAGE` with a 500.
3. Given the next validation passes, when the card renders, then the shop action returns.
4. Given the job and the card, when tests run, then integration tests cover the pass and fail
   paths and Playwright and a native test cover the neutral card.
   **Prerequisites:** CC-5.1.
   **Sources:** L30-35 and L37-42; `prd.md:280` (NFR Integration 2: weekly link validation and a
   neutral outfit card when the partner feed is unavailable).

**Story CC-8.5: Premium state resilience**
As a premium member, I want my plan and palettes to recover from a failed load and to update
promptly, so that I always see what I paid for.
**Acceptance Criteria**

1. Given the premium theme or subscription GET fails on web, when the section shows its failed
   state, then a retry control using the existing `session.retry` copy re-issues the GET and
   reaches the ready state, on both sections.
2. Given the premium theme contract, when the SDK is regenerated, then the responses reference
   the registered `PremiumThemeKey` and `PremiumTheme` components, the SDK carries one palette
   enum, the `optic diff` review is recorded, and 5.3-CONTRACT-15 guards the component the
   operations use.
3. Given a recorded Stripe `customer.subscription.updated` event that cancels renewal, when the
   member's plan renders, then it shows `willRenew: false` before RevenueCat syncs and no
   entitlement state is written (one-writer rule).
4. Given an entitlement change, when the server records it, then a `premium:update` socket event
   reaches the member's sessions and web and native refresh premium state on it; the bounded
   poll stays as the fallback.
5. Given the Winter Metallic theme, when a card renders on web or native, then it shows the
   two-stop gradient `linear-gradient(135deg,#F7FBFF,#E9EDF6)`, `cardBg` is a stop list on both
   surfaces, and text contrast is audited at both stops.
   **Prerequisites:** CC-5.2, CC-5.3.
   **Sources:** L295-301 (retry); L303-313 (palette enum); L124-129 (`willRenew`); L118-122
   (socket push); L224-236 (gradient).
   **Facts:** `apps/web/src/app/components/premium-theme-section.tsx:482-488` sets
   `load_failed` and nothing re-runs the read. `expo-linear-gradient` is not a mobile dependency
   yet. `premium-entitlement.service.ts:214` reads `willRenew` only from the entitlement row.

**Story CC-8.6: Test data hygiene**
As a developer, I want every throwaway test account in one sweepable namespace and integration
runs that do not collide, so that local and CI databases stay clean and failures are real.
**Acceptance Criteria**

1. Given API integration, Playwright, Maestro and k6 runs, when they create accounts, then every
   ephemeral account uses the reserved `@synthetic.test` namespace with the existing prefixes as
   sub-tier labels, the seed keeps `@example.com`, and no test uses a random email domain.
2. Given a database with seed and ephemeral accounts, when the repository-level sweep runs, then
   it deletes every account in the namespace with the rows and storage objects it owns, leaves
   seed accounts and their posts untouched, and refuses a non-local database.
3. Given two concurrent local runs of the commerce affiliate offer, click and webhook integration
   specs against one database, when both finish, then both pass because their assertions are
   scoped to a per-run prefix or schema, and the "run one at a time" note leaves the development
   guide.
   **Prerequisites:** CC-0.10.
   **Sources:** L931-1044 (fixture identification and its 2026-09-05 amendments); L1108-1125
   (unbounded accounts); L315-322 (concurrent runs).
   **Facts:** four domains are in use today: `@example.com` (seed and Playwright helpers),
   `@synthetic.test` (API integration), `@k6.couturecast.test` (`k6/helpers/config.ts:194`) and
   `@example.test` (`packages/testing/src/factories/user.factory.ts:102`);
   `playwright/support/helpers/factories/user.ts:29` uses a faker email. `cleanup()` in
   `packages/testing/src/cleanup.ts:704` deletes only registered ids.

**Story CC-8.7: Contract and integration test reliability**
As a developer, I want contract tests without flakes and integration suites that cannot pass
empty, so that a green check means the code works.
**Acceptance Criteria**

1. Given `@pact-foundation/pact` on the 17.x release the ledger names (17.1.2 or a later 17.x),
   when provider verification runs 42 consecutive times on Linux (the ledger's sample), then no
   run fails with "request was expected but not received".
2. Given the Pact consumer suites, when they run, then each interaction binds a distinct explicit
   port or an equivalent upstream fix, the consumer `retry: 1` is gone, and the determinism check
   passes.
3. Given a missing or unmigrated schema, when an integration suite runs in CI or locally, then it
   fails unless one documented opt-out is set, and one shared schema helper replaces the per-file
   `requireSchema`, `probeSchema` and `context.skip()` copies.
4. Given the premium integration bootstrap and `RequestAuthGuard` override, the duplicated
   locale-parity scaffolding and the last inline `contrastRatio`, when the story merges, then
   each lives in one shared helper that its callers import.
5. Given a spec lane gated on an opt-in env flag, when CI runs, then some workflow sets the flag
   or the lane is a documented release-only command. Added 2026-12-01 (coordinator): no
   workflow sets `WEATHER_REAL_DB_INTEGRATION`, so the real-database tests in
   `apps/api/integration/weather.integration.spec.ts:34` never run; the flag is set beside
   `LOCATION_PREFERENCES_REAL_DB_INTEGRATION` in `pr-checks.yml` and what it surfaces is fixed.
   The flag audit found no other unset CI lane: `RUN_STORY65_ACCEPTANCE` is CC-8.8's, and the
   screening smoke, readiness and safe-corpus evaluation flags gate release-only commands that
   load the real model or licensed photographs outside Git (Story 6.2 Decision 6, 6.2b AC 4).
   **Prerequisites:** CC-0.14.
   **Sources:** L95 (provider flake); L584-680 (consumer port race); L400 (skip pattern); L154
   (premium bootstrap); L146 (locale parity); L238 (`contrastRatio`).
   **Facts:** 23 files define their own `requireSchema` with 285 calls, and 31 `context.skip()`
   sites exist. `integration-schema-required.spec.ts` fails a missing table only under `CI=true`.
   `new PactV4({` sets no port in `web-api-client.pacttest.ts:244` or
   `mobile-api-client.pacttest.ts:220`.

**Story CC-8.8: CI coverage gaps**
As the owner, I want CI to run the checks the ledger says are missing, so that regressions in
those areas are caught before merge.
**Acceptance Criteria**

1. Given the four Story 6.5 acceptance suites and the `maestro/story65/` notification journeys,
   when CI runs, then the suites run with `RUN_STORY65_ACCEPTANCE=true` and
   `scripts/run-story65-native.mjs` runs on main, nightly and manual dispatch, with no PR job
   over 20 minutes.
2. Given the pruned production tree of the API and the community worker image, when the
   dependency scan runs, then it blocks merge on a high or critical advisory, and any advisory it
   cannot clear is recorded with its upstream fix.
3. Given `shadowDatabaseUrl` in `schema.prisma` and a `db:shadow:prepare` script that creates the
   `auth` schema and `auth.jwt()` stub, when the drift job runs `prisma migrate diff` from the
   migrations to the schema, then it reports no difference and fails CI on any difference.
4. Given a seeded user with a seeded premium entitlement, when the Maestro harness runs a flow as
   that user, then flows cover the premium theme section and its locked state.
   **Prerequisites:** CC-6.15e (the scan needs the Expo majors moved).
   **Sources:** L1482-1484 (Story 6.5 lanes); L1399-1401 (vulnerability scan, review BH22); L1184
   onward (shadow database recipe, P3006 entry at L1190); L160 and L249 (Maestro premium reach).
   **Facts:** no workflow sets `RUN_STORY65_ACCEPTANCE` (`apps/api/vitest.config.ts:158`). The
   ledger baseline for `npm audit --omit=dev --audit-level=high` was 54 high and 4 critical
   advisories. `migrate diff` fails today with P3006 at
   `20260420113000_add_guardian_shared_rls_policies`. `scripts/run-maestro.mjs` bakes a fresh
   signup's token into the bundle with no override.

**Story CC-8.9: Native nightly reds**
As the owner, I want every nightly native lane green, so that a red nightly means a new problem.
**Acceptance Criteria**

1. Given SDK 58, when the iOS live-font legs and `ios-live-font-evidence` run, then they pass, and
   any remaining iOS residual baseline entry is approved by TEA against the six handoff rules as
   a reviewed diff of `scripts/lib/fixtures/live-font-residual-baselines.json`.
2. Given the Android API 36 lanes, when the Google sign-in and network-timeout lanes and the
   `:app:packageDebug` build run, then they pass and the story spec records each root cause.
3. Given the Share follow-ups, when the device lanes run, then the presentation trace keeps the
   cursor needed to see `retire:detail`, Android and iOS compact Details reach parity, and the
   pt-PT Share opener positions within its budget.
4. Given OS dark mode on Android, when the share-card composer opens, then the watermark switch
   track and thumb stay visible on the cream sheet, and the X-IPAD-ANCHOR proof is re-recorded in
   the same change.
5. Given the story's head SHA, when `android-native.yml` and `ios-native.yml` run by manual
   dispatch, then every lane passes.
   **Prerequisites:** CC-6.15e.
   **Sources:** `spec-6-15-expo-sdk58-live-font-scale-layout.md:432`; L1480-1481 (watermark
   switch); `/Users/murat/opensource/cc/epic7-coord/HANDOFF-CODEX-COORDINATOR.md:48-50` and
   `MOBILE-NIGHTLY-FOLLOWUP-TEA.md` in the same folder (Share follow-ups, packaging failure).
   **Facts:** the residual baselines file holds ten Android entries and no iOS entry. The latest
   nightly runs failed the iOS community live-font leg and the Android Google sign-in and
   network-timeout lanes. `share-card-composer.tsx:1293` renders the switch with no color props
   and is an iPad anchor source (`scripts/lib/story69-ipad-evidence.mjs:19-22`).
   **Dev Notes:** from CC-6.15c (PR 350): the Story 6.5 Android cold notification tap has failed on
   every push to `main` since the SDK 55 merge. The expo-notifications forwarder relaunches
   `MainActivity` with `ACTION_MAIN` plus the response extras, and the SDK 56 development client
   opens its launcher home instead of the app; warm and background taps pass. CC-6.15c ships
   debug-only `DevLauncher` log lines in `patches/expo-dev-launcher+56.0.29.patch` (intent mode,
   last-bundle attempt, recent-app presence, redirect decline), so the next nightly
   `story65-acceptance` launch log names the declining branch. Re-check on SDK 57 or 58 before
   patching, since 6.15d deletes that patch.

**Story CC-8.10: Community worker image re-baseline**
As the owner, I want the community worker image cleaned up in one deliberate re-baseline, so that
its build scripts, telemetry and documented limits are right.
**Acceptance Criteria**

1. Given the community and wardrobe worker images, when they build, then both Dockerfiles, the
   screening input-set hash and the worker image specs use one parameterized prune library that
   replaces `scripts/prune-community-worker-deps.mjs` and `scripts/prune-wardrobe-worker-deps.mjs`.
2. Given the community worker, when it starts, then it exports traces through OTLP with its
   pruned `node_modules` at or under the 150 MB budget the Dockerfile enforces, and U-W-OTEL
   asserts the export.
3. Given `community-moderation.worker.ts`, when the crash-recovery ceiling comment is read, then
   it counts every bounded stage (download 20 s, normalization and upload 30 s, screening 30 s)
   plus the database and queue assumptions.
4. Given those changes, when the screening input set is re-baselined once, then its evidence is
   re-measured and the release gate specs pass.
   **Prerequisites:** CC-6.2b.
   **Sources:** L1497-1499 (prune merge); L1415-1417 (OTLP, review BH18); L1427-1429
   (crash-recovery ceiling).
   **Closed 2026-12-26 by owner decision.** Criteria 1 to 3 shipped in PR #346. The readiness re-run
   in criterion 4 is dropped: it needs the caption holdout CC-8.12 no longer writes, and the report
   would read failed on the photo rate accepted in CC-8.11 either way. The last generated report is
   from 2026-10-17 and describes the worker as it was that day.

**Story CC-8.11: Image screening classifier and safe corpus**
As a member, I want ordinary outfit photos to pass screening, so that posting works for real
photos.
**Acceptance Criteria**

1. Given the safe corpus fetch, when it runs, then dolls, rendered avatars and AI-generated
   portraits are filtered out and a manifest check proves the six triaged entries are gone.
2. Given the refetched corpus, when the local container scripts measure the creator-split
   holdout, then a stronger SFW classifier (for example CLIP zero-shot through the existing
   FashionCLIP stack) withholds 5% or less with a Wilson upper bound at or under 0.05.
3. Given the new classifier, when the readiness payload is regenerated, then every gate that runs
   locally passes and the `canary-hosted` gate is reported as pending deploy.
   **Prerequisites:** CC-8.10.
   **Sources:** L1407-1408 (classifier); L1412-1414 (dolls and AI portraits);
   `_bmad-output/test-artifacts/community-content-screening-model-readiness.json` (verdict fail,
   safe-corpus withheld rate 0.0906).
   **Closed 2026-12-26 by owner decision.** Criterion 1 shipped in PR #359. The shipped classifier
   holds 21 of 291 ordinary outfit photos (7.2%, Wilson upper bound 10.8%), above the 5% in
   criterion 2. The owner accepted that rate: each held photo waits for a moderator, due within 30
   minutes. No stronger classifier is planned, because proving that one still catches unsafe photos
   needs an age-verified reference set the project does not have. Policy and thresholds stay as they
   are, so the `safe-corpus` gate in the readiness report keeps reading failed.

**Story CC-8.12: Fresh sealed caption holdout**
As the owner, I want a fresh caption holdout, so that release-evidence runs can measure caption
screening again.
**Acceptance Criteria**

1. Given the clean captions the retired holdouts withheld in es, fr, it and pt, when the fix is
   tuned, then it is tuned against development data only.
2. Given a new author and the v6 rules, when the holdout is written for de, en, es, fr, it, pt and
   tr, then each locale has 2000 single-scenario items disjoint from holdout-v1 to holdout-v8,
   sealed and hashed before any evaluation.
3. Given the new holdout released as eligible, when a release-evidence run starts, then the
   selector picks it, the run completes, and the caption gate results are recorded.
4. Given the new holdout active, when the CC-8.10 AC4 readiness measurement is re-run (every
   measuring command, then `scripts/generate-community-screening-readiness.mjs`), then the
   regenerated `community-content-screening-model-readiness.{json,md}` are committed and
   `8-10-community-worker-image-rebaseline` moves to done in sprint-status.
   **Prerequisites:** CC-8.11.
   **Sources:** L1410-1411 (clean captions, review BH10); L1489-1490 (fresh holdout);
   `apps/api/test/fixtures/community-text-corpus/holdout-retirements.json` (no eligible holdout).
   **Closed 2026-12-26 by owner decision.** Criterion 1 shipped in PR #360. Criteria 2 to 4 are
   dropped. The last measurement on captions the filter had not been tuned on held 2 to 7 of 2000
   per language (0.35% at most, highest Wilson upper bound 0.72%, limit 1%), and the caption rules
   added since then only clear words. A new set of innocent captions cannot show whether a looser
   rule lets an unsafe caption through; the disallowed and disguised fixtures check that on every
   pull request. No holdout is eligible, so release-evidence runs keep refusing. A change that makes
   the caption filter stricter needs a fresh holdout first.

**Story CC-8.13: Quantized FashionCLIP for the hosted wardrobe worker**
As a member, I want tag suggestions back on the hosted worker, so that I do not have to choose
every tag by hand.
**Acceptance Criteria**

1. Given a committed export script, when it runs, then it reproducibly builds an int8 ONNX export
   of the FashionCLIP snapshot.
2. Given a `docker run` capped at 512 MB, when the wardrobe worker tags garments with the int8
   model, then it stays under 350 MB resident (300 MB until 2026-12-27; runs of the same code read
   292.6 to 304.6 MB).
3. Given the existing garment tagging evaluation (`garment-tagging.smoke.spec.ts` and the pinned
   prompts), when the int8 model runs it, then it passes, with fp32 and int8 results recorded
   side by side.
4. Given the hosted wardrobe image, when it starts with `GARMENT_TAGGING_ENGINE=fashion-clip`,
   then it loads the int8 model; switching the Northflank service is outside this story.
   **Prerequisites:** CC-4.2.
   **Sources:** L1494-1495; `apps/api/src/workers/hosted-wardrobe-config.ts:66-75` (manual
   engine forced on the hosted worker).

**Story CC-8.14: Docs and status consistency**
As a developer, I want the tracker, story files and guides to agree with the code, so that
nobody acts on a stale status or a missing setting.
**Acceptance Criteria**

1. Given a story or spec file whose status disagrees with `sprint-status.yaml`, when the quality
   gate runs, then a `node --test` check fails; or story files stop carrying a status and the
   BMAD template override points at `sprint-status.yaml`. The story spec records which.
2. Given the 18 test files listed in L763, when they are read, then each carries the Learning
   path Step 37 cross-link comment, and the learning path has one Step 37 heading.
3. Given the development guide, when a developer follows it, then it lists `ANALYTICS_ID_SECRET`
   (32 characters or more), `WEATHER_REFRESH_MINUTES` (1 to 5) and
   `WEATHER_INGESTION_TARGETS_JSON` (each target needs a `locationName`), and
   `npm run start:workers` starts from the documented env files.
   **Prerequisites:** none.
   **Sources:** L794 (status drift); L763 (Step 37 cross-links); L453 (worker env vars).

**Story CC-8.15: GitHub Actions cache budget**
As the owner, I want main's Actions caches to survive while several pull requests are open, so
that every new pull request restores its browser packages and dependencies and its tests run.
**Acceptance Criteria**

1. Given every `actions/cache`, `actions/cache/restore`, `actions/cache/save`, `setup-node`,
   `setup-java` and `setup-gradle` step in `.github/workflows` and `.github/actions`, when the
   inventory is written, then the story spec lists each cache key with its measured size, the
   refs that save it and the jobs that restore it.
2. Given a cache whose content does not depend on the branch (Ubuntu browser packages, Playwright
   browsers, Gradle, Expo and Metro, Supabase images), when a pull request run uses it, then the
   run restores the main-scoped entry and saves nothing. Main pushes and a scheduled refresh on
   main save these entries, and the refresh runs early in each ISO week so the weekly Ubuntu
   package key exists on main before pull requests ask for it.
3. Given a cache whose key follows branch content (for example `node-modules-v1` for a changed
   lockfile), when a pull request saves it, then the inventory names it as PR-saved with its
   size, and it counts toward the budget in criterion 5.
4. Given a pull request that closes or merges, when the cleanup workflow runs, then it deletes
   every cache entry scoped to `refs/pull/<n>/merge`, logs the count and bytes freed, and leaves
   `refs/heads/main` entries in place.
5. Given main's entries and the largest per-PR total measured on this story's own pull request,
   when usage is computed as main's total plus seven times that per-PR total, then it stays at or
   under 7 GB, and the repository cache listing shows no `refs/heads/main` entry evicted during
   the story. The story spec records each measurement per ref with its date and command.
6. Given a cache miss on the Ubuntu WebKit packages and a slow apt mirror, when the browser setup
   step runs, then it either retries against a fallback mirror or stops inside a bound the story
   spec states, shorter than today's 600 s. On failure it prints an `::error::` naming the mirror,
   the bytes fetched and the missed cache key. `apt-install.test.mjs` covers both paths.
7. Given one file that lists the main-only cache keys, when a workflow or composite action adds a
   pull-request save of one of them (`actions/cache` or `actions/cache/save` with no main guard,
   or `setup-gradle` without `cache-read-only` off main), then a `node --test` policy spec in PR
   checks fails and names the workflow, job and step.
8. Given the story's pull request, when it merges, then `learning-path-step-by-step.md` carries
   this story's step (Step TBD by builder), the prior step moves to merged, and the new policy
   spec and changed workflows carry the learning-path cross-link comment.
   **Boundaries:** no Vercel, preview or production change; no macOS job runs on pull requests.
   **Prerequisites:** none.
   **Sources:** owner measurement 2026-12-02 from the repository cache listing; PR checks on
   commit `9a12fced8` (Real-session community E2E browser-cache step hit its 600 s bound and no
   test ran).
   **Facts:** on 2026-12-02 the cache held 25 entries and 10.45 GB against the 10 GB cap:
   `refs/heads/main` 3.41 GB, and per open pull request 0.7 to 1.85 GB (`refs/pull/343/merge`
   1.85, 339 1.42, 338 1.29, 342 1.08, 341 0.7, 344 0.7). LRU eviction then removed main's
   entries, so new pull requests missed the weekly Ubuntu package cache. In
   `.github/actions/setup-playwright-browsers` the Playwright browser `actions/cache` step and
   the Ubuntu package save run on every ref, and `scripts/ci/apt-install.sh` retries inside one
   `timeout 600` bound. `node-dependencies` saves `node-modules-v1` (about 1 GB compressed) on
   any Linux ref. `android-native.yml` and `pr-share-card-native.yml` set `cache-read-only` off
   main; `pr-share-native-unit.yml` sets no `cache-read-only`. No workflow deletes a pull
   request's caches when it closes.

**Story CC-8.16: Count plural forms in every locale**
As a member, I want every count the app shows or announces to use my language's singular and
plural forms, so that "1 new look" reads correctly and no count falls back to English.
**Acceptance Criteria**

1. Given `community.realtime.newLooks`, `community.realtime.showNewLooks` and
   `community.feed.announceLoadedMore` in the ten shipped locale catalogs on web and the ten on
   mobile, when the catalogs are read, then each key carries a form for every CLDR cardinal
   plural category of that locale (one and other for en, de and tr; one, many and other for es,
   fr, it and pt), using the plural convention the builder records (Dev Notes), and no locale
   keeps any of the three as one bare string.
2. Given the web community feed with live updates on, when exactly one new post is buffered,
   then the live-region announcement and the button read the singular forms (en-US: "1 new look
   is ready." and "Show 1 new look"); when two or more are buffered, both read the plural forms.
   A component test proves both counts through the rendered live region and the button's
   accessible name.
3. Given the mobile community screen with live updates on, when exactly one new post is
   buffered, then `AccessibilityInfo.announceForAccessibility` receives the singular sentence and
   the new-looks button's accessible name is the singular label; with two or more, both are
   plural. A component test proves both counts.
4. Given every count plural key on web and mobile (the three keys in criterion 1 and every
   existing key whose en-US `_other` text interpolates `{{count}}`, listed in Dev Notes) and
   every shipped locale, when i18next resolves the key at a count from each of that locale's
   CLDR categories (`Intl.PluralRules(locale)`; for example 1, 2 and 1000000), then each result
   is text in that locale with the count interpolated: never the raw key and never the en-US
   text in a non-English locale. For the three keys in criterion 1, the singular differs from
   the plural in every locale whose language inflects the phrase; tr-TR may use one text for
   both, since Turkish keeps the noun singular after a number.
5. Given a locale guard spec on each surface, when any shipped locale lacks a form needed by its
   CLDR categories for any count plural key (one whose en-US `_other` text interpolates
   `{{count}}`), or any of the three keys in criterion 1 reverts to a bare string, then the spec
   fails and names the locale, the key and the category. The guard derives its key list from
   the en-US catalog, so a new count key is checked without editing the spec; mobile
   `tabs.tab_one` is skipped because it has no `_other` form. The story spec records a mutation
   proof for each failure mode.
6. Given every locale spec in `apps/web/src/i18n` and `apps/mobile/src/i18n` (including the
   community parity specs `6.1-I18N-WEB-01` to `-09` and `6.1-I18N-MOB-01` to `-09`: identical
   key tree, identical placeholders, no English left in non-English catalogs, web and mobile
   value-identical), when they run, then they pass with no assertion removed or loosened. Every
   new non-English value follows the repository's existing translation process: a
   machine-translation draft, listed as one in the story spec. The community values fall under
   the "pending human review" header in both community parity specs and ledger item L850, which
   stays open.
7. Given the tests that pin "Show 1 new looks" today and the Playwright specs that match
   `/Show \d+ new look/` (E2E-001 in `community-engagement.spec.ts` and 6.7b-E2E-07 in
   `community-sponsored-highlights.spec.ts`), when the change lands, then the pinned tests
   assert the singular text and both Playwright specs pass in their localhost CI lanes.
8. Given the story's pull request, when it merges, then `learning-path-step-by-step.md` carries
   this story's Step 120, the prior step moves to merged, and the new and changed specs carry
   the learning-path cross-link comment.
   **Boundaries:** the catalog changes cover the count plural keys named in this story and the
   bases or forms they need; no other copy changes. Native-speaker review of the catalogs (L850)
   stays out of Epic 8, as the epic's out-of-scope list says. No Vercel, preview or production
   change.
   **Prerequisites:** none.
   **Sources:** CC-8.15 TEA review, 2026-12-02 (`backlog-coord/815-carry.md` does not record
   it); product owner audit, 2026-12-02, widened by coordinator decision the same day (owner
   rule: defer nothing). Code:
   `apps/web/src/app/components/community-lookbook-grid.tsx:4102-4105` (announcement) and
   `:5666` (button); `apps/mobile/src/features/community/community-screen.tsx:1814-1818`
   (announcement) and `:3579` (button). Catalogs at main `6c19b0f1c`:
   `apps/web/src/i18n/locales/*.json:973-974` and `apps/mobile/assets/locales/*.json:1081-1082`
   (realtime keys), `community.feed.announceLoadedMore` (web en-US line 731, mobile line 866),
   and the existing count plural keys listed in Dev Notes. L850 (community catalogs are
   machine-translation drafts).
   **Dev Notes:**
   - Plural convention: i18next 23.11 suffixes `_one` and `_other`; no catalog has `_many`. Four
     keys also keep a base key equal to `_other` (`community.reactions.total`,
     `community.spotlight.announceLoadedMore`, `home.spotlightTeaser.reactions` and `linkLabel`,
     pinned by `6.7-I18N-MOB-003`). i18next resolves a missing `_many` to the base key, and with
     no base key it falls back to the en-US `_other` text. `_many` keys in four locales alone
     would break the identical key trees the parity specs check, so the builder picks the
     base-key fallback or `_many` in all ten catalogs and records the choice in the story spec.
   - Existing count plural keys at main `6c19b0f1c` (en-US `_other` interpolates `{{count}}`):
     web 13, mobile 11. Nine on web and seven on mobile have no base key and render the en-US
     text in es-419, fr-CA, fr-FR, it-IT, pt-BR and pt-PT at many-category counts (audited
     2026-12-02 with i18next over every catalog; fr-FR at 1000000 returned English):
     `wardrobe.insights.wears`, `wardrobe.capsules.unavailableCount`,
     `wardrobe.capsules.garmentCount`, `wardrobe.capsules.repairRemoved`,
     `wardrobe.detail.deleteConfirmTitle`, `shareCardPrivacy.coverCount` and
     `looks.state.missing` on both surfaces, plus `moderation.sla.attempts` and
     `moderation.decision.days` on web. The four keys with a base key resolve correctly today.
   - `community.feed.announceLoadedMore` ("Loaded {{count}} more looks.") is a bare string in
     every catalog, and no web or mobile source file reads it at `6c19b0f1c`; the builder
     confirms and records that in the story spec. `community.spotlight.announceLoadedMore` is a
     separate key that already has its forms.
   - Tests that pin "Show 1 new looks" today:
     `community-lookbook-grid.new-looks-scope.test.tsx`,
     `community-lookbook-grid.request-ownership.test.tsx` and `community-sponsored-cta.test.tsx`
     on web; `realtime.cases.tsx` (one builds the name from the bare en-US string),
     `notification-recovery.cases.tsx` and `sponsored.cases.tsx` on mobile. No test asserts the
     `newLooks` announcement text today, and no Maestro flow covers it.

**Story CC-8.17: Delete my account**
As a member, I want to delete my account and my data from inside the app, so that I can leave
whenever I choose without writing to support.
**Acceptance Criteria**

1. Given a signed-in member on web or mobile, when they open Settings, Account, then "Delete
   account" is the last member-facing row and opens the deletion screen. Every account gets the
   row, teens and moderators included, and no feature flag hides it.
2. Given the deletion screen, when it opens, then it lists what is deleted, what is kept and why
   (criterion 8), says that deletion finishes within 7 days and cannot be undone, and offers
   Cancel and Continue. Nothing has changed until the member confirms in criterion 3.
3. Given a member who continues, when they enter the six-digit code sent to the account's own
   address, then one "Delete my account" button sends the request. The API accepts it only from a
   session whose `amr` claim shows a code entered in the last 10 minutes; an older session gets a
   distinct refusal and nothing changes. Email and Google accounts use the same step. A wrong or
   expired code, or Cancel, leaves the member signed in and the account as it was.
4. Given a live App Store or Google Play subscription that will renew, when the deletion screen
   opens, then it says that CoutureCast cannot cancel it and that the store keeps charging until
   the member does. It opens the store's subscription page and asks for a tick on "I understand"
   before Continue works. The member can delete at once without cancelling first.
5. Given a live subscription bought on the website, when the deletion screen opens, then it says
   the plan ends with the account and the unused time is not refunded; when the worker deletes the
   Stripe customer, Stripe cancels the subscription. The worker calls `eraseProcessorData` for
   every deleted account, and a repeat call after a partial failure succeeds, including when the
   Stripe customer is already gone.
6. Given an accepted request, when the API answers, then one deletion request row exists, the
   `User` row holds an unusable placeholder address and no `auth_user_id`, the name and birthdate
   are deleted, community content is hidden through `requestAccountContentErasure`, and push
   tokens are gone. A repeated request returns the first one with the same dates.
7. Given that request, when the Supabase Auth identity is deleted, then every other device gets a
   401 on its next API call and shows the signed-out app, open realtime connections close within
   the existing 295-second cap, and no push reaches the member. If Supabase is unavailable, the
   API refuses that identity with a 401 and the worker retries its deletion.
8. Given a completed deletion, when a scan reads every text and JSON column in `public` for the
   member's id, address, name, alias and planted text, then only these places match, and the
   `User` row is gone:
   - `AuditLog` rows, kept unchanged as the security record. Their id points to no account.
     Guardian consent and shopping opt-out rows also keep the IP address they recorded.
   - Moderation decisions, reports and events, kept without identity as Story 6.13 leaves them,
     plus report details that another person wrote.
   - `BillingEvent` rows, kept as financial facts with no member link until the 24-month prune.
   - The deletion request, kept with its reference, dates and state, and no member id.
9. Given `AuditLog.user_id` has a RESTRICT foreign key and its rows are immutable, when the
   migration runs, then it drops that foreign key, keeps the column and every row, and the
   update, delete and truncate triggers still refuse. The two staff foreign keys on
   `CommunityPostSponsorship` become SET NULL, so a staff account can be deleted too.
10. Given garment photos, My Form photos, selfies, held copies, unfinished uploads and community
    photos, when the worker deletes them, then every key is recorded in the wardrobe deletion
    outbox, or handled by the community sweep, before its row goes. The `User` row goes only after
    both have finished, and no object with the member's id or post ids is left in either bucket.
11. Given a garment under legal hold, when its owner deletes their account, then only that
    garment, its photo and the bare `User` row stay, everything else is deleted, and the request
    shows `held`. When the hold is released, the existing purge runs and the worker finishes.
12. Given a teen account, when the teen deletes it, then no guardian step is added and the
    guardian links and invitations are deleted. Given a guardian account, when it is deleted, then
    the same links go, invitations to that address go, and the teen's own account stays.
13. Given open requests, when the 15-minute worker task runs, then each unfinished step is retried
    with backoff until it succeeds. The request row shows its step, attempts and last error class.
    The fifth failure logs `account_deletion_stuck`, and an unheld request older than 7 days logs
    `account_deletion_overdue` with a count. One stuck request never blocks another.
14. Given an accepted request, when the app answers, then the member is signed out, local account
    data is cleared, and a final screen shows the finish date and a private status link. The
    status page shows `in progress`, `held` or `complete` and dates, with no personal data. The
    same address can sign up again at once and gets a new, empty account.
15. Given a signed-out person on the website, when they open `/account-deletion`, then the page
    names CoutureCast and its developer, puts "Delete account" first, takes them through sign-in
    to the deletion screen in the browser, and lists what is deleted and kept. It needs no app
    install. The privacy page links to it, and its deletion section matches criteria 5 to 8.
16. Given every new string on web, mobile and `/account-deletion`, when the ten shipped locales
    are read, then each has it under the existing parity specs. The screens pass the existing
    accessibility checks in light and dark: 44-pixel targets, focus order and announced errors.
17. Given the change, when CI runs, then unit tests cover the step order, backoff and `amr` check;
    pg17 integration tests cover criteria 5 to 13, a crash after each step, and the scan in
    criterion 8 with a member seeded in every table; component tests cover both screens; the
    real-session Playwright lane deletes an email account with a second device signed in, then
    signs up again; and an Android Maestro flow does the same journey on one device. The iOS flow
    joins the nightly run.
18. Given the story's pull request, when it merges, then the ledger entry is marked closed, the
    Community Beta deletion signature, `deployment-guide.md` and the notes in
    `community.service.ts` and `premium-entitlement.service.ts` describe the new state, the
    runbook covers a stuck, overdue or held request, and `learning-path-step-by-step.md` carries
    this story's step (Step TBD by builder) with its cross-link comments.
    **Store rules met:** Apple 5.1.1(v): deletion starts in the app, covers the whole account,
    states its timing, explains billing and confirms completion. Google Play: a path in the app, a
    web link that works without the app, deletion of the associated data, and disclosure of what
    is kept. Neither store accepts deactivation in place of deletion.
    **Decisions** (the simplest option that meets the store rules): (a) One story, because both
    clients share one endpoint and one worker task, and one pull request can hold it. (b) Deletion
    starts at once, with no grace period or undo. (c) The emailed code is the only confirmation
    method, for email and Google accounts. (d) The limit is 7 days: community erasure already
    takes up to 72 hours, and the rest is retry time. (e) The status page is the completion
    notice, because the address is erased at the start and the app has no email sender. (f) The
    `User` row is deleted, so cascades do most of the work; keeping an emptied row for good was
    turned down, because every new table would then need its own delete code. (g) Analytics events
    already sent to PostHog under the account id or its hash stay there, and the privacy page says
    so. (h) A community ban ends with the account, as Story 6.13 already decided for erasure.
    **Boundaries:** no data export, no deletion of single data types, no change to guardian
    consent, and no Sign in with Apple work, because the app does not offer it. After the merge
    the operator adds the web link and the deletion answers to the Play Console Data safety form,
    and gives the hosted wardrobe worker the Stripe and RevenueCat secrets.
    **Prerequisites:** CC-5.2, CC-6.13, CC-6.17, CC-8.1.
    **Sources:** owner approval, 2026-12-26; `deferred-work.md` ("No story owns member
    self-service account deletion"); `5-2-premium-subscription-lifecycle.md` (Open question 5: this
    story may not ship without `eraseProcessorData`);
    `spec-6-13-immutable-moderation-history.md` (D4 and D6); `community-beta-gate-signatures.md`
    (Deletion row). Store and vendor pages, read 2026-12-26:
    <https://developer.apple.com/app-store/review/guidelines/> (5.1.1(v)),
    <https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion>,
    <https://support.google.com/googleplay/android-developer/answer/13327111>,
    <https://support.google.com/googleplay/android-developer/answer/10144311> and
    <https://docs.stripe.com/api/customers/delete> (deleting a customer cancels its
    subscriptions).
    **Dev Notes** (code read at main `5196f0bd8`):
    - A new verified identity claims an unbound `User` row by address
      (`apps/api/src/modules/auth/access-token-identity.service.ts:338-372`). Clearing
      `auth_user_id` alone would hand the old account to the next signup, so the address goes in
      the same transaction.
    - These foreign keys to `User` are RESTRICT, so their rows go before the `User` row:
      `UserProfile`, `ComfortPreferences`, `GarmentItem`, `PaletteInsights`,
      `OutfitRecommendation`, `PushToken`, `GuardianConsent` (both sides) and `GuardianInvitation`
      (teen side). `AuditLog` and `CommunityPostSponsorship` are handled in criterion 9.
    - Deleting a `User`, a post, a consent or a push token needs the community privacy guards.
      `apps/api/integration/helpers/privacy-guards.ts` shows the order.
    - `requestAccountContentErasure` runs first, and the `User` row waits for that request's
      `completed_at` (`apps/api/src/modules/community/community.service.ts:1706-1725`). The hosted
      community worker completes it.
    - `lockOwnerProfile` upserts `UserProfile`, so a late garment purge can recreate an empty one.
      The last transaction deletes it again.
    - `RealStripeBillingClient.deleteCustomer` passes on Stripe's error for a missing customer; the
      RevenueCat client already treats a 404 as done. `eraseProcessorData` reads `BillingCustomer`,
      so it runs before that row goes. Close any unforwarded Stripe receipt first, or the billing
      sweep can recreate the RevenueCat customer.
    - Without its secret, each billing client throws in production, so a worker that lacks them
      leaves every deletion stuck at the billing step.
    - Later store webhooks for the deleted id already answer 200 and record an unlinked event.
    - `verifyNativeOtp` signs the current member out before it checks the code, and both OTP
      requests allow new users. The confirmation step needs its own call that does neither.
    - The hosted wardrobe worker's maintenance loop owns scheduled jobs in production
      (`apps/api/src/workers/wardrobe-maintenance.ts`), so the new task runs there. The general
      worker has no hosted target.
    - `scanForIdentity` and its allow-list in
      `apps/api/integration/helpers/moderation-history-seed.ts` are the base for criterion 8.

**Delivery order**

CC-8.1, CC-8.2, CC-8.3, CC-8.4, CC-8.5, CC-8.6, CC-8.7, then CC-6.15b to CC-6.15e, then CC-8.8,
CC-8.9, CC-8.10, CC-8.11, CC-8.12, CC-8.13, CC-8.14 and CC-8.15. One pull request is open at a
time. Added 2026-12-02: CC-8.16 runs after CC-6.15c, row 3 of
`backlog-coord/SERIAL-QUEUE.md`. Added 2026-12-26: CC-8.17 can start at once; no open story blocks
it.

---

## Epic 9: Closet-first styling and import

Members ask for a look in their own words and get it from their own closet, then add clothes they
already own with less work. Source specs:
[closet-first styling](spec-closet-first-styling.md) and
[closet import expansion](spec-closet-import-expansion.md).

**Rules for every story in this epic**

1. No provider activation, production enablement or real-image processing without an owner decision.
2. Work is proven locally while Vercel deploys are paused (until 2026-12-30).

**Out of scope until separately approved**

Provider-backed text interpretation (ST-1 step 2), reference photos (ST-2), virtual try-on (ST-3),
outfit-photo import (CI-1), product search (CI-2) and receipt forwarding (CI-3).

**Stories**

**Story CC-9.1: Style my closet from a plain request**
As a member, I want to say what I want to wear and get a look from my own closet, so that I can use
what I own without building the outfit piece by piece.
**Acceptance Criteria**

1. ST-A1 to ST-A5, ST-A8 and ST-A9 in the closet-first styling spec hold on web and native.
2. Requests are parsed on the device. No request text is saved, logged or sent to a provider.
3. Ideas, Today, the planner and Style this piece keep their current behavior.

**Story CC-9.2: Review and save imported pieces**
As a member, I want one review screen for imported pieces, so that I choose what enters my closet.
**Acceptance Criteria**

1. The CI-0 contract holds with a fixture source on web and native.
2. CI-A4, CI-A8 and CI-A9 in the closet import spec hold for the fixture source.
3. The entry stays off by default until a real source ships.

---

## Epic 10: Native UI tests on Mobilewright

Move the native UI tests from Maestro to Mobilewright, one proven group at a time. The owner chose
this on 2026-12-29 after the pilot; the numbers and the open questions are in
[the decision](../test-artifacts/mobilewright/decision.md). The flow map, waves, file ownership,
stage rules and cost estimate are in [the migration plan](mobilewright-migration-plan.md).

**Rules for every story in this epic**

1. No Maestro job runs automatically (owner decision, 2026-12-29). The flows and runners stay in the
   repository as a case study. A Mobilewright spec gates pull requests once it has the same
   assertions, its negative control and 10 of 10 on fresh emulators.
2. No macOS job runs on a pull request or a merge gate. No pull request job runs over 20 minutes.
   No scheduled job stays in CI if it cannot pass on GitHub runners.
3. One pull request and one review round per story. Every new or changed test
   file is written with `bmad-tea-automate` and passes `bmad-tea-test-review` before it is committed.
   A replaced or loosened assertion also gets an independent review.
4. Tests run with retries off. A failure gets a cause before the story merges.
5. No token, key or sign-in code goes into an app, a launch argument, a log or an artifact.
6. Each story adds its own learning-path step, using the number reserved for it in the plan.

**Out of scope**

Real devices and device clouds, watchOS and widget unit tests, Swift and Robolectric tests, web
Playwright tests, and product changes beyond what a story names.

**Stories**

**Story CC-10.1: Shared Mobilewright test kit**
As a developer adding a native test, I want one shared kit for the backend, the member and the
device, so that several stories can add specs at once without editing the same files.
**Acceptance Criteria**

1. Given the merged pilot, when this story lands, then the folders in section 6 of the migration
   plan exist, `signin.spec.ts` is split into `tests/auth/signin.spec.ts`,
   `tests/navigation/sanity.spec.ts` and `tests/wardrobe/garment-detail-tag-edit-flow.spec.ts`,
   and every assertion of the pilot is still present.
2. Given one job, when it runs several specs, then the database, API, workers, weather double and
   auth proxy start once, and each test gets its own new member through the `member` fixture. The
   fixture seeds the same location, ritual, alert, four garments and capsule as
   `scripts/run-maestro.mjs`, from one extracted module that both runners import.
3. Given a passing, failing or interrupted test, when it ends, then its member, Auth user,
   garments and storage objects are gone. A leak fails the run by name.
4. Given two Android emulators on one Mac, when two runs start together, then each has its own
   host ports through `adb reverse` and both pass.
5. Given a spec, when the coverage check runs, then it reads the Maestro file named in the spec's
   `replaces` annotation and fails on an unmapped root flow, a duplicate claim or a missing file.
   It passes for a flow listed as pending or retained with a reason.
6. Given a pull request that changes only `mobilewright/**`, when lanes are planned, then only the
   Mobilewright, typecheck and lint work runs.
7. Negative control: a seed that throws, a wrong APK hash, a stale session, an empty test list and
   a test that leaves a member behind each turn the run red with a distinct error.
   **Prerequisites:** The pilot pull request (branch `test/mobilewright-android-poc`) merged.

**Story CC-10.2: Build the standalone app once and reuse it**
As a developer waiting for native tests, I want the app built once and shared by every shard, so
that a JavaScript change does not wait for a 13 to 17 minute native build.
**Acceptance Criteria**

1. Given unchanged native inputs, when a job needs the app, then it restores the cached native
   shell, exports this commit's JavaScript, puts it in the app, signs it and finishes in at most 6
   minutes at p95 over ten runs.
2. Given a changed native fingerprint, generator version, harness build file or toolchain, when
   the key is computed, then it differs from the cached one and a full build runs. The key reuses
   `scripts/ci/native-build-cache.mjs`, with a new family for the Release shell.
3. Given a prepared app, when shards download it, then all of them verify one SHA-256, the commit
   it was built from, the package id, the non-debuggable flag and the local URLs.
4. Given the prepared app, when the secret scan reads it, then no token, service key or Test Store
   key is present. The scan reads the final signed file.
5. Given the cache policy, when its tests run, then the new family is listed, main plus seven pull
   requests stays within 7 GB, and the measured listing is in the spec. Main measured 8.09 GB on
   2026-12-29, so superseded Gradle entries are removed first.
6. Negative control: a text change in one screen appears in the reused app, and a shell whose
   JavaScript was not replaced fails the commit check.
   **Prerequisites:** The pilot pull request merged.

**Story CC-10.3: Real sign-in and first launch in every test**
As a test author, I want each test to start signed out or signed in through the real email code,
so that no token is built into the app.
**Acceptance Criteria**

1. Given a member test, when it starts on cleared app data, then the fixture signs in through the
   email and code fields and the backend confirms a new session for that exact member. No token is
   in the app, launch arguments or logs.
2. Given 300 sign-ins across at least three GitHub runners with retries off, when they finish,
   then at most one fails, p95 is at most 25 s, and every failure has a cause. If two or more
   fail, one session per shard becomes the default and tests that need cleared data sign in again.
3. Given a guest test on Android, when it starts, then app data is clear and Home shows the
   signed-out welcome. `guest-preview` and `guest-preview-conversion` are ported with every
   assertion, including the database proof and account cleanup.
4. Given an iOS simulator that held a session, when it is reset with `simctl keychain reset` and
   cleared app data, then the first launch is signed out, 20 times in a row. If that fails, a new
   simulator per guest test is the rule.
5. Given a finished run, when the artifact scan reads the reports, then no issued code or email
   address is present.
6. Negative control: a member session left in the keychain or in app data fails the guest test at
   the signed-out welcome.
   **Prerequisites:** CC-10.1 and CC-10.2.

**Story CC-10.4: Permissions, location, photos and links**
As a test author, I want proven helpers for the phone's own dialogs and services, so that flows
that need them can move without weaker checks.
**Acceptance Criteria**

1. Given location access denied and then granted, when `location-use-my-location` runs, then the
   denial message, the kept search field, the Chicago result, the saved place and the rounded
   reverse lookup are all checked.
2. Given `location-capture`, when it runs, then the sentinel temperature, climate band, primary
   place and the weather double's search and forecast calls are all checked.
3. Given a known picture placed in the device library, when `garment-capture-flow` runs, then the
   test picks it through the real system picker and checks crop, cleanup, commit and the import
   review of three pieces. The committed image matches the known picture.
4. Given `deep-link-handling`, when the app's own URL scheme opens an owned alert and then an
   invalid link, then the focused alert and the fallback banner appear. One case starts with the
   app closed.
5. Given the in-app browser, when a partner link opens, then the helper reads the partner host
   from the address bar and closes the browser.
6. Negative control: a denied permission where the test expects a grant, a coordinate outside
   Chicago and a different picture each fail at the matching assertion.
   **Prerequisites:** CC-10.1 and CC-10.2.

**Story CC-10.5: Mobilewright on iOS in GitHub Actions**
As the owner, I want proof that iOS tests can pass on a hosted Mac, so that we schedule only jobs
that can work.
**Acceptance Criteria**

1. Given a manual run on a hosted Mac, when it uses the standalone app with no Metro server, then
   sign-in, sanity and the garment edit pass in five separate runs in a row, retries off.
2. Given the shared fill action, which never calls `keyboard.hide()` because it timed out in the
   driver, when 100 fills run on iOS, then all pass. A flow that needs the keyboard closed closes it
   through the app.
3. Given criterion 1 passes, when the workflow merges, then a nightly job runs the iOS specs.
   Given it fails, then the workflow stays manual only, the plan's iOS rule applies, and the
   reason is recorded.
4. Given any trigger, when workflows are checked, then no Mobilewright macOS job runs on a pull
   request, a push or a merge gate.
5. Given a failed run, when its evidence is read, then the step, screen, element tree and
   simulator log are there and contain no code or address.
6. Negative control: a wrong material in the database and a stopped API each turn the iOS run red
   at the matching step.
   **Prerequisites:** CC-10.1 and CC-10.2.

**Story CC-10.6: Debug client, share sheet and image export**
As the maintainer of the nightly lanes, I want proof that Mobilewright can drive the debug app and
the system share sheet, so that native journeys can move too.
**Acceptance Criteria**

1. Given the debug development client and Metro, when Mobilewright opens the app by its
   development link, signs in and opens the tabs, then it passes 20 of 20 on API 36.
2. Given the standalone app, when `share-card-export` runs, then the saved picture in the device
   library matches the approved preview by hash, is one new valid PNG, and the feature cache is
   empty.
3. Given the share sheet, when it opens and is cancelled, then the app shows the cancelled state.
   When a receiver app is chosen, then the bytes it received match the preview.
4. Given a Node script, when it uses Mobilewright as a library, then one device connection serves
   several steps with `adb` work between them. The step API in `mobilewright/native/` replaces
   `maestro(flow)` calls one for one.
5. Given TalkBack is on, when a step reads the screen, then TalkBack keeps focus. If it does not,
   the plan keeps TalkBack journeys free of a live driver session, as today.
6. Negative control: a changed picture byte, a second new picture and a receiver that got nothing
   each fail.
   **Prerequisites:** CC-10.1 and CC-10.2.

**Story CC-10.7: Small-phone visual snapshots**
As a designer, I want the shell pictures checked on the smallest phone as they are today, so that
layout changes stay visible.
**Acceptance Criteria**

1. Given `small_phone` at 360 x 640 dp on API 34, when the visual spec runs, then it takes the
   same twelve pictures and compares them with `scripts/visual-baselines/compare-native.mjs` at
   channel tolerance 16 and at most 1% changed pixels, with the same masks.
2. Given the flow's other checks, when the spec runs, then the hourly ribbon, wear log, saved
   look, both outfit figures, enlarged German text and live theme change are all checked.
3. Given new baselines from the standalone app, when they replace the Expo Go ones, then a
   reviewer who did not make them opens all twelve and lists each difference from the old picture.
4. Given a passing or failing run, when it ends, then theme, text size, status bar and locale are
   back to normal.
5. Negative control: a 24 px shift of one element and a wrong theme each fail the comparison.
   **Prerequisites:** CC-10.1, CC-10.2 and CC-10.3.

**Story CC-10.8: Sharded Mobilewright lane**
As a developer, I want the Mobilewright suite split by measured time with one clear report, so
that it can become the pull request gate within the time limit.
**Acceptance Criteria**

1. Given the runner, when shards start, then they use `playwright-smart-parallelization` with
   unquoted `$PSP_ARGS`, `history-key: mobilewright-android` and `working-directory:
mobilewright`, and the finish job reports that every test ran exactly once.
2. Given Mobilewright's own command rejects `--add-reporter`, when CI runs, then it calls
   `playwright test -c mobilewright.config.ts` from the pinned package, and a test proves that
   device allocation, fixtures, reports and exit codes match the Mobilewright command.
3. Given a pull request that adds or changes specs, when CI runs, then a burn-in job picks them with
   `runBurnIn` from `@seontechnologies/playwright-utils`, as the web suite does, and runs each five
   times on fresh emulators with retries off. A change to shared Mobilewright files runs the whole
   suite once. A planted spec that fails one time in three turns the burn-in red.
4. Given main, when the nightly runs, then the whole suite runs once, plus one build from scratch.
   A manual run accepts a spec filter and a repeat count.
5. Given a finished run, when the report is posted, then it names each failing test, step and
   reason. The visual project runs as its own shard. No job may run longer than 20 minutes.
6. Given the shard count, when ten nightly runs exist, then p95 of the slowest shard is at most 17
   minutes, or the count changes.
7. Negative control: a missing shard record, a duplicated test, an empty list and a failed upload
   each turn the finish job red.
   **Prerequisites:** CC-10.1 and CC-10.2.

**Story CC-10.9: Navigation, Today and localization specs**
As a member, I want the tabs, Today and my language checked on the standalone app, so that the
first screens keep working.
**Acceptance Criteria**

1. Given the eight flows, when they are ported, then `sanity`, `hero-experience`,
   `chip-navigation-bottom-nav`, `five-tab-navigation`, `accessibility-hardening`, `analytics`,
   `localization` and `widget-deep-link` each have one spec and a checked list of old and new
   assertions.
2. Given tab order, when `five-tab-navigation` runs, then it compares measured positions, and
   selected states match the old flow.
3. Given Turkish, when `localization` runs, then the same Turkish labels are checked and the
   member's language is English again afterwards.
4. Given widget links, when they open through the app's own scheme, then morning and evening are
   selected in turn, including one start from a closed app.
5. Negative control: a swapped tab order and a missing Turkish label each fail at the matching
   assertion.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.10: Closet and onboarding specs**
As a member, I want adding, editing and deleting clothes checked on the standalone app, so that my
closet stays correct.
**Acceptance Criteria**

1. Given the six flows, when they are ported, then `garment-detail-tag-edit-flow`,
   `garment-delete-flow`, `garment-smart-tagging-flow`, `wardrobe-onboarding-flow`,
   `wardrobe-onboarding-localization-flow` and `wardrobe-onboarding-my-form-flow` each have one
   spec and a checked assertion list.
2. Given a deleted garment, when Undo and then a second delete run, then the server state is
   polled until the garment is gone.
3. Given smart tagging, when the app restarts, then the exact garment the test created is found by
   its id. The old flow accepted any garment.
4. Given My Form, when the picture is chosen through the system picker, then the ready state,
   removal and sliders are checked.
5. Given onboarding, when camera and photo access are granted, then the whole setup finishes and
   the menu says it is done.
6. Negative control: a tag edit that is not saved and a delete the server ignores each fail at the
   matching assertion.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.11: Capsules and Style my closet specs**
As a member, I want capsules and styled looks checked on the standalone app, so that the looks I
save are the looks I made.
**Acceptance Criteria**

1. Given the four flows, when they are ported, then `garment-capsule-create-flow`,
   `garment-capsule-repair-flow`, `garment-capsule-localization-flow` and `style-my-closet` each
   have one spec and a checked assertion list.
2. Given two chosen garments, when they are reordered and saved, then the exact name, count and
   order are checked in the app and in the database.
3. Given the seeded broken capsule, when it is repaired, then the repair message is required. The
   old flow treated it as optional.
4. Given a plain request in Style my closet, when the look is saved and opened, then it contains
   the garment the test created and names its source.
5. Negative control: a saved capsule in the wrong order and a look without the new garment each
   fail.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.12: Community post specs**
As a member, I want posts, comments and reactions checked on the standalone app, so that Community
works with the keyboard open.
**Acceptance Criteria**

1. Given the four flows, when they are ported, then `community-feed`, `community-comments`,
   `community-reactions` and `community-share-card-face-cover` each have one spec and a checked
   assertion list.
2. Given text fields, when text is added in parts, then the counters are checked after each part,
   with the keyboard proven open.
3. Given a reaction, when it is added, changed, reloaded and removed, then all four counts are
   checked each time and end where they started.
4. Given the face-cover flow, when it runs on the standalone Android app, then both faces are
   covered and the edited native image can be shared. The old check that sharing is unavailable in
   Expo Go is retired under owner decision 2.
5. Given shared community rows, when the test fails halfway, then the seeded post, comments and
   counts are restored.
6. Negative control: a wrong count after reload and an uncovered face each fail.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.13: Spotlight, sponsor and shopping specs**
As a member, I want partner links and disclosures checked on the standalone app, so that I always
see who pays for a link.
**Acceptance Criteria**

1. Given the four flows, when they are ported, then `community-spotlight`,
   `community-sponsored-highlights`, `home-spotlight-teaser` and `commerce-affiliate` each have
   one spec and a checked assertion list.
2. Given a disclosure and its button, when both show, then measured positions prove the disclosure
   comes first.
3. Given a partner link, when it opens, then the browser shows the partner host and the app
   returns with no error.
4. Given the shopping opt-out, when the app restarts with its cache and again with cleared data,
   then the offer is hidden both times, and it returns after opting in.
5. Given the teaser, when the member returns by tab and by Android back, then one focus request is
   recorded each time.
6. Negative control: a missing disclosure and an offer shown after opt-out each fail.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.14: Premium specs**
As a paying member, I want Premium screens checked on the standalone app, so that I get what I
paid for and free members see honest limits.
**Acceptance Criteria**

1. Given the seven flows, when they are ported, then `premium-planner`, `premium-planner-week`,
   `premium-subscription`, `premium-theme-gallery`, `premium-theme-locked`, `palette-advisor` and
   `palette-advisor-entitled` each have one spec and a checked assertion list.
2. Given an entitled member, when the first day is reshuffled, then the database holds seven days
   in a row and only day one changed, once.
3. Given consent for color advice, when it is granted, then the active consent row exists.
4. Given no store key in the test build, when the Premium section opens, then the unavailable
   message shows and no buy or restore button exists. The purchases module loads in a standalone
   app, so the test proves the missing key is the reason.
5. Negative control: an entitlement removed before the test and a missing consent row each fail.
   **Prerequisites:** CC-10.3, CC-10.4 and CC-10.8.

**Story CC-10.15: Make Mobilewright the pull request gate**
As a developer, I want Mobilewright to decide my pull request once it has earned that, so that
native checks finish sooner and stay as strict.
**Acceptance Criteria**

1. Given the lane from CC-10.8, when a pull request changes `apps/mobile`, `apps/api`, Supabase or
   shared files, then every accepted spec runs and a failure turns the required `gate` check red.
2. Given a spec, when it joins the gate, then it has its checked assertion list, its negative
   control and 10 of 10 on fresh emulators with no other test tool beside it. A spec without that
   record fails the coverage check.
3. Given a root flow that is not ported, when the coverage check runs, then the flow is listed as
   pending with the story that brings it. Later port stories add their specs without editing the
   lane.
4. Given gated runs, when time is measured, then each job ends within 20 minutes, p95 of each job
   is at most 17 minutes and the job minutes of a full run are recorded.
5. Given two planted product bugs, one in sign-in and one in saving, when the gate runs, then it
   turns red at the matching assertion. The port stories do the same for navigation (CC-10.9) and
   entitlement (CC-10.14).
6. Negative control: a skipped lane on an app change, a missing shard and a spec outside the
   coverage list each turn the gate red.
   **Prerequisites:** CC-10.3 and CC-10.8.

**Story CC-10.16: Shared native sign-in**
As the maintainer of the nightly lanes, I want one sign-in and app-opening step used by every
native journey, so that the step that breaks the nightly today is fixed in one place.
**Acceptance Criteria**

1. Given a native journey, when it opens the app, sets the language or signs in, then it calls the
   shared Mobilewright steps, on the debug client and on the Release build.
2. Given a native job that was made manual when Maestro left automatic CI, when its journey runs on
   Mobilewright, then the job installs only Mobilewright. The story that moves the journey turns the
   nightly schedule of that job back on after three green manual runs in a row.
3. Given account deletion, when it runs on Android and iOS, then request, code, confirm, receipt
   and signed-out Home are checked, and the database shows the deletion request.
4. Given `signin-request` lost its driver in three recorded nightlies, when the new sign-in runs
   100 times on the API 36 debug client, then at most one fails and each failure has a cause.
5. Given the account deletion journey, when three manual runs in a row pass, then it has a nightly
   job of its own that does not wait for the live font job.
6. Negative control: a wrong code and a stopped auth proxy each fail at the code step.
   **Prerequisites:** CC-10.3, CC-10.5 and CC-10.6.

**Story CC-10.17: Share card native journeys**
As a member, I want saving and sharing a look checked on real system screens, so that the picture
I send is the picture I approved.
**Acceptance Criteria**

1. Given the `maestro/story68` cases, when they move, then a table lists every suite, API level
   and case with its new step, including permission, cancel, failure, retry, watermark, face
   cover, large text and background cases.
2. Given Android API 32 and 36, when the lanes run, then every original picture, hash, cache and
   receiver check still runs on the same evidence.
3. Given the iOS suites, when they are ported, then they pass on a local simulator, and in CI only
   as the CC-10.5 rule allows.
4. Given the Expo Go journey, when owner decision 2 stands, then its two flows are retired with
   their job.
5. Given three manual runs in a row pass, when the story merges, then the Android lanes run nightly
   again on Mobilewright.
6. Negative control: a changed picture, a lost permission message and a late success message each
   fail.
   **Prerequisites:** CC-10.16.

**Story CC-10.18: Notification and TalkBack journeys**
As a member, I want notification taps and spoken focus checked, so that alerts open the right
place for everyone.
**Acceptance Criteria**

1. Given the `maestro/story65` journeys, when they move, then permission, warm, background and
   closed-app taps, session restore, sign-out and account switch are each checked on Android.
2. Given iOS notification taps, when they are ported, then they pass on a local simulator, and in
   CI only as the CC-10.5 rule allows.
3. Given the `maestro/story67` TalkBack journey, when TalkBack is on, then focus lands on the
   teaser and the recorded accessibility events match the old evidence.
4. Given three manual runs in a row pass, when the story merges, then the Android notification job
   runs nightly again on Mobilewright.
5. Negative control: a notification for another member and a lost focus request each fail.
   **Prerequisites:** CC-10.16.

**Story CC-10.19: Google sign-in, timeout and compatibility journeys**
As a member, I want Google sign-in and slow networks checked, so that I can get in and understand
what went wrong.
**Acceptance Criteria**

1. Given the eleven Google journeys, when they move, then new, existing, teen, under-13, cancel,
   relaunch, Android back, off-switch and preview conversion cases each keep their database
   checks.
2. Given an API that never answers, when Home loads, then the 15 s limit ends the request and
   Retry waits again. Timing is measured by the test clock.
3. Given iOS compatibility, when the first screen check runs, then it accepts only the screens
   listed today.
4. Given these lanes used a development token, when they move, then the timeout lane signs in for
   real before the network is held.
5. Given three manual runs in a row pass, when the story merges, then the two Android jobs run
   nightly again on Mobilewright.
6. Negative control: an answered request, a wrong age result and a cancelled chooser that signs in
   each fail.
   **Prerequisites:** CC-10.16.

**Story CC-10.20: Live font and memory journeys**
As a member who changes text size, I want the open screen to follow without clipping or growing
memory, so that the app stays readable.
**Acceptance Criteria**

1. Given the live font proof, when it moves, then all eight Android legs and the iOS legs keep
   their screens, mount markers, text clip check and evidence manifest.
2. Given the text clip fixture, when it opens, then the healthy sample passes and the broken
   sample fails, as today.
3. Given the memory journey, when it repeats for 30 minutes, then the samples and limits are the
   same, and driver memory is excluded from the app's numbers.
4. Given the control and candidate builds, when memory is measured, then both use Mobilewright in
   the same run, two paired runs agree within 5%, and the new baseline is recorded with the reason.
5. Given three manual runs in a row pass, when the story merges, then both journeys run nightly
   again. The memory job uploads `android-memory-<attempt>` from `android-native.yml` on main, and
   `scripts/ci/nightly-memory.mjs` reads it and refuses a release over the limit.
6. Negative control: the clipped sample and an app that remounts on a text size change each fail.
   **Prerequisites:** CC-10.16.

**Story CC-10.21: Test Store and upgrade journeys**
As a member who pays or updates the app, I want purchases and upgrades checked, so that I keep my
plan and my data.
**Acceptance Criteria**

1. Given the Test Store legs, when they move, then success, webhook, cancel, failure, unsynced,
   restore and rejected restore keep their server checks.
2. Given the upgrade legs, when they move, then session, language, theme, cached outfit and links
   survive the install over the older app.
3. Given an older app version, when the driver opens it, then every step the old app needs still
   works on that version.
4. Given the store keys, when evidence is uploaded, then the scan proves no key is present.
5. Given three manual runs in a row pass, when the story merges, then the Android jobs run nightly
   again on Mobilewright.
6. Negative control: a purchase without a webhook and an upgrade that loses the session each fail.
   **Prerequisites:** CC-10.16.

**Story CC-10.22: Close the Maestro case study**
As a maintainer, I want the old flows kept as a labelled case study that costs no CI time, so that
we run one native test system and can still compare the two.
**Acceptance Criteria**

1. Given all 41 root flows and every native journey, when the coverage check runs, then each is
   replaced or retained with a reason, and none is pending.
2. Given a search of the workflows, when this story lands, then no job that starts by itself
   installs or runs Maestro, and no cache or scheduled download serves it.
3. Given `maestro/` and its runners, when a reader opens them, then a short note says they are kept
   as a case study, that nothing runs them, which spec replaced each flow and which commit last ran
   them in CI.
4. Given unit tests that cover only Maestro runners, when CI runs, then they no longer cost time
   there. Modules that Mobilewright uses keep their tests under a neutral name.
5. Given the development token, when no live test needs it, then `EXPO_PUBLIC_E2E_ACCESS_TOKEN*`
   and the two fixture photo buttons leave the app, unless CC-10.4 kept a button for isolated
   builds. The case study note says the old flows need that commit's app.
6. Negative control: the coverage check fails when one replaced spec is deleted, and the workflow
   check fails when an automatic job calls a Maestro runner.
   **Prerequisites:** CC-10.7 and CC-10.9 to CC-10.21.

**Delivery order**

Wave 0: CC-10.1 and CC-10.2. Wave 1: CC-10.3, CC-10.4 and CC-10.5, then CC-10.8, CC-10.6 and
CC-10.7. CC-10.15 follows CC-10.8 and CC-10.3 at once. Checkpoint. Wave 2: CC-10.16, CC-10.9 and
CC-10.10, then CC-10.20 as soon as CC-10.16 merges, because it brings back the memory check before
mobile releases, then CC-10.14, CC-10.11, CC-10.12 and CC-10.13. Wave 3: CC-10.17, CC-10.18, CC-10.19
and CC-10.21. Wave 4: CC-10.22 alone. At most three stories are open at once.

---

## UX Design alignment updates (2025-11-10)

**New stories added**

- CC-3.5 Lookbook Prism responsive layout (hero + community split)
- CC-3.6 Chip navigation & sticky bottom nav (keyboard + analytics)
- CC-3.7 Widget / notification deep-link handling (contextual entry)
- CC-3.8 Accessibility hardening (WCAG 2.1 AA delivery + testing)
- CC-4.4 Wardrobe onboarding & silhouette setup (guided flow)

**Complexity adjustments**

- CC-3.1 Mobile hero experience — increase estimate by +2 points to cover premium silhouette/overlay states defined in UX spec.
- CC-3.3 Home/lock-screen widgets — add responsive preview/compare controls; mark +1 point and dependency on CC-3.5.
- CC-5.3 Premium theme switcher — align palette tokens with new component demos; add dependency on CC-3.5 + CC-3.6.
- Stories now simpler: none identified after UX pass (scope unchanged).
- Stories to split: none yet; monitor during architecture grooming.
- Stories to combine: none recommended—the flows remain discrete.

**Action items**

- Track component implementation tickets (Hero Ritual Canvas, Modular Outfit Tile, Chip System, Lookbook Card, Planner Day Card, Feedback Suite, Widget Modules) under Epics 3–4.
- Add accessibility QA tasks (axe/Lighthouse automation, VoiceOver/TalkBack manual runs) under CC-3.8 each release.
- Wire onboarding telemetry from CC-4.4 into activation dashboards (CC-1.4) and update analytics schema accordingly.

---

## Implementation Guidance

### Phase roadmap

- **Sprint 0 (Epic 0)**: Provision infrastructure, test environments, and development tooling.
  Complete all 14 foundation stories (CC-0.1 through CC-0.14) before Epic 1 begins. Critical path:
  CC-0.1 → CC-0.2 → CC-0.3 → CC-0.11 establishes the guardian-consent baseline; CC-0.4
  through CC-0.14 can partially overlap where their recorded prerequisites allow it.
- **Phase 1 (Epics 1–3)**: Build the weather backbone, personalization engine, and cross-surface experiences with localization. Stories CC-1.1, CC-2.1, CC-3.1 can kick off in parallel once Epic 0 is complete.
- **Phase 2 (Epic 6)**: Build the remaining safety, engagement, highlight, export, and moderation
  lanes behind disabled production controls. Open Community Beta only after CC-6.2 through CC-6.13
  and every signed release-gate item are complete.
- **Phase 3 (Epics 4–5)**: Layer wardrobe capture and monetization. Ensure CC-4.1 (garment capture) lands before CC-5.4 (palette advisor) so the advisor has wardrobe context.
- **Delivery note (2026-09-05):** Epics 4 and 5 were built ahead of their Phase 3 label; CC-4.1 through CC-5.5 are already `done`. Cross-phase prerequisites recorded on CC-3.7 and CC-6.1 are satisfied by that early delivery and do not gate the Phase 2 Community Beta.

### Parallelization hints

**Epic 0 (Sprint 0) Parallel Opportunities:**

- After CC-0.1 completes: CC-0.2, CC-0.3, CC-0.4, CC-0.5, CC-0.7, CC-0.8, CC-0.9 can run in parallel (different service domains)
- Sequential required: CC-0.1 → {CC-0.2, CC-0.3} → CC-0.11 (guardian consent needs Prisma + Supabase); CC-0.10 → CC-0.12 (test fixtures needed for environment validation); CC-0.6 (CI/CD needs CC-0.10 fixtures for testing)

**Feature Epics (Phase 1-3) Parallel Opportunities:**

- Parallel-ready stories: CC-1.1 & CC-1.4 (telemetry) can run concurrently once API schema agreed. CC-3.2 (localization) and CC-3.3 (widgets) can overlap after CC-3.1 design tokens settle. In Epic 6, the content-screening, reactions, export, and moderator-queue lanes can begin after CC-6.1 while production controls remain disabled.
- Sequential chains: CC-2.1 → CC-2.2 → CC-2.3; CC-6.3 → CC-6.6 → CC-6.7 → CC-6.7b; CC-6.2 + CC-6.4 → CC-6.5; CC-6.8 → CC-6.9; CC-6.10 → CC-6.11 → CC-6.13; CC-6.10 → CC-6.12; CC-4.1 → CC-4.2 → CC-4.3; CC-5.2 gates CC-5.3, CC-5.4 & CC-5.5.

### Key files / components

- `services/weather`, `services/outfit-engine`, `services/localization`, `services/commerce`, `services/community`, `services/moderation`
- Shared design tokens + localization bundles for mobile/web/watch surfaces.
- Analytics pipeline (`analytics/events`, `analytics/dashboards`) configured during Epic 1.

### Compliance & guardrails

- Respect consent flows around images (CC-4.1) and color analysis (CC-5.4); log opt-ins.
- Maintain alert quiet hours and COPPA-safe gating for community (CC-6.2).
- Ensure affiliate disclosures and premium entitlements align with legal guidelines per success criteria.

### Success checkpoints

- **Phase 1 complete:** Users can open the app (any language), see accurate weather + outfit cards, and use widgets/watch; telemetry reports activation and forecast metrics.
- **Phase 2 complete:** Community feed live with moderated engagement, highlight modules, and social sharing.
- **Phase 3 complete:** Users can build wardrobes, subscribe, and engage with premium commerce experiences.
- **Checkpoint status (2026-09-05):** the Phase 3 checkpoint is met while the Phase 2 checkpoint is open, because Epics 4 and 5 shipped ahead of their label (see the delivery note under Phase roadmap). Epic 6 is in progress, and Community Beta opens only on the signed safety gate recorded in `_bmad-output/project-knowledge/couturecast_roadmap.md`.

---

## Summary

- **Epics:** 11 (Epic 0 to Epic 10)
- **Stories:** 135 in this document (14 in Epic 0, 34 in Epic 7, 17 in Epic 8, 2 in Epic 9, 22 in
  Epic 10 and the rest in Epics 1 to 6)
- **Epic 6 tracker:** four ready stories, CC-6.15b to CC-6.15e, one per Expo SDK step.
- **Sequential dependency chains:** Epic 0 → all other epics (critical path); Epic 6 chains are listed under Parallelization hints
- **Estimated cadence:** Sprint 0 and Phases 1 to 3 are complete. Size Epic 7 lane by lane as each lane starts.
- **Total duration:** The original 7-8 sprint estimate is retired because it treated the four former Epic 6 feature packages as single-session stories.

**Epic 0 (Sprint 0) Completion Criteria:**
All 14 infrastructure stories (CC-0.1 through CC-0.14) must complete before Epic 1 feature work begins. This includes: monorepo initialization, Prisma schema, Supabase setup, Redis/BullMQ config, Socket.io gateway, CI/CD pipelines, observability stack, secret management, OpenAPI tooling, test fixtures, guardian consent implementation, test environment provisioning, cross-surface E2E scaffolding, and expanded test infrastructure.

Every remaining story is planned for one focused delivery context and tagged with prerequisites. Validate that review envelope while drafting each implementation story. Vision requirement FR8 (CoutureCast Jr.) remains intentionally unassigned pending dedicated discovery.
