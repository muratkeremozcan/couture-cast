# Couture Cast Monorepo

![statements](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/muratkeremozcan/64348ebdc6e662b93ade9f40bdc03442/raw/couture-cast-statements.json)
![branches](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/muratkeremozcan/64348ebdc6e662b93ade9f40bdc03442/raw/couture-cast-branches.json)
![functions](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/muratkeremozcan/64348ebdc6e662b93ade9f40bdc03442/raw/couture-cast-functions.json)
![lines](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/muratkeremozcan/64348ebdc6e662b93ade9f40bdc03442/raw/couture-cast-lines.json)
[![production status](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pw-e2e-prod.yml/badge.svg?branch=main)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pw-e2e-prod.yml?query=branch%3Amain)
[![nightly Android release builds](https://github.com/muratkeremozcan/couture-cast/actions/workflows/android-native.yml/badge.svg?event=schedule)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/android-native.yml?query=event%3Aschedule)
[![nightly watchOS native](https://github.com/muratkeremozcan/couture-cast/actions/workflows/watchos-native.yml/badge.svg?event=schedule)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/watchos-native.yml?query=event%3Aschedule)
[![nightly share-card browser lane](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pr-share-card-native.yml/badge.svg?event=schedule)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pr-share-card-native.yml?query=event%3Aschedule)
[![nightly accessibility focus Android lanes](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pr-accessibility-focus.yml/badge.svg?event=schedule)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pr-accessibility-focus.yml?query=event%3Aschedule)
[![nightly iOS Release app build](https://github.com/muratkeremozcan/couture-cast/actions/workflows/ios-native.yml/badge.svg?event=schedule)](https://github.com/muratkeremozcan/couture-cast/actions/workflows/ios-native.yml?query=event%3Aschedule)

Thin Turborepo for Couture Cast apps and smoke tests. Keep it lean: shared lint config, root Playwright, and native tests in `mobilewright/`.

> **Usage notice:** Copyright (c) 2024-2026 Murat K Ozcan. All rights reserved.
> This is publicly visible proprietary source. See [LICENSE](LICENSE). No permission
> is granted to use, copy, modify, distribute, host, or deploy it.

## Prerequisites

| Tool               | Required version    | Notes                                                                                               |
| ------------------ | ------------------- | --------------------------------------------------------------------------------------------------- |
| Node.js            | 24.x (per `.nvmrc`) | `nvm install 24 && nvm use 24` keeps local dev aligned with the repo’s engines field and CI images. |
| npm                | 10.5.3+             | Bundled with Node 24; verify via `npm --version`.                                                   |
| Expo Go (optional) | Latest store build  | Handy for validating `apps/mobile` during `npm run dev`.                                            |

> CI runs on Node 24 to match `.nvmrc`. Use that baseline unless an architecture decision explicitly requests a lower version.
> `npm install` now fails fast if your active Node major version does not match `.nvmrc`,
> so setup errors surface before workspace scripts drift.

## Repository layout

| Path                     | Purpose                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `apps/web`               | Next.js 15.5.6 App Router surface (React 19.1).                                                            |
| `apps/mobile`            | Expo Router SDK 54 project (tabs template, React Native 0.81).                                             |
| `apps/api`               | NestJS 11 monolith wired to Vitest 4.                                                                      |
| `maestro/`               | Maestro mobile E2E flows, run locally or by manual dispatch while they move to `mobilewright/`.            |
| `k6/`                    | Performance baseline scenarios and load profiles (driven by `@couture/k6-utils`).                          |
| `playwright/`            | Root-level Playwright smoke suite (fixtures + README) shared by web + API teams.                           |
| `playwright/scripts`     | Utility scripts for Playwright (burn-in variants).                                                         |
| `packages/eslint-config` | Shared ESLint config consumed across workspaces.                                                           |
| `.github/workflows`      | GitHub Actions quality gates (PR checks, Playwright E2E with burn-in, Vercel Preview smoke).               |
| `_bmad-output/`          | Product knowledge plus planning, implementation, and test artifacts—**source of truth** for what we build. |
| `docs/`                  | Lightweight compatibility pointer to `_bmad-output/`.                                                      |

## Getting started

```bash
nvm use 24        # installs via `nvm install 24` the first time
npm install
npm run dev       # turbo spins up mobile, web, and api concurrently
```

### Mobile Testing

**CI**: Mobilewright runs the accepted Android and visual specs on pull requests that change `apps/mobile`, `apps/api`, `supabase/`, `mobilewright/`, `maestro/` or shared files (`.github/workflows/mobilewright.yml`). The lane prepares one standalone APK, shards the accepted suite across GitHub-hosted Android emulators, burns in changed specs five times on fresh emulators, and turns the required `gate` check red on any failure. Each report lists measured job minutes and the Maestro flows still pending migration. iOS runs by manual dispatch or locally.

**Local**: Android and iOS testing supported (see [mobilewright/README.md](mobilewright/README.md) for Mobilewright commands, and `_bmad-output/implementation-artifacts/0-13-scaffold-cross-surface-e2e-automation.md` for legacy Maestro setup).

```bash
npm run dev        # Turborepo parallel dev servers (Expo / Next / Nest)
npm run build      # Build graph-respecting artifacts (.next, dist, etc.)
npm run typecheck  # TypeScript project references across every workspace

# optional: clear ts build caches when switching branches
npm run typecheck:clear-cache
```

| Command                                   | What it does                                                                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                             | Runs all workspace `dev` scripts via Turborepo (parallel).                                                                                      |
| `npm run build`                           | Builds all workspaces respecting dependency graph.                                                                                              |
| `npm run verify:api`                      | Runs API lint, typecheck, tests, and build in sequence without the API lint step auto-fixing files.                                             |
| `npm run verify:web`                      | Runs web lint, typecheck, tests, and build in sequence.                                                                                         |
| `npm run verify:mobile`                   | Runs mobile lint, typecheck, and tests in sequence; mobile has no workspace build script.                                                       |
| `npm run verify:changed`                  | Detects changed workspaces from the working tree via `git status` and runs each workspace’s local non-E2E gate, including build when available. |
| `npm run verify:changed:list`             | Prints which workspaces `verify:changed` would verify, without running the checks.                                                              |
| `npm run typecheck`                       | Composite TypeScript check (per package via Turborepo).                                                                                         |
| `npm run typecheck:clear-cache`           | Deletes `*.tsbuildinfo` + TS cache folders.                                                                                                     |
| `npm run lint`                            | Runs all workspace lint targets, shared root config, and a Prettier check for `_bmad-output`/config.                                            |
| `npm run lint:fix`                        | Runs lint across workspaces + root with `--fix`, then formats via Prettier.                                                                     |
| `npm run lint:staged`                     | Lints + formats staged files via `lint-staged`. Wire into your git hooks if desired.                                                            |
| `npm run generate:http-openapi`           | Regenerates the canonical HTTP OpenAPI spec at `packages/api-client/docs/http.openapi.json` from shared Zod contracts.                          |
| `npm run generate:api-client`             | Regenerates the canonical HTTP OpenAPI spec, then rebuilds the generated TypeScript SDK surface.                                                |
| `npm run optic:lint`                      | Validates the checked-in canonical HTTP OpenAPI spec with Optic.                                                                                |
| `npm run optic:diff`                      | Compares the canonical HTTP OpenAPI spec against `main` and fails on breaking changes unless versioning is explicit.                            |
| `npm run start:web`                       | Starts the built Next.js app on port 3005 (used by Playwright’s webServer hook).                                                                |
| `npm run start:api`                       | Runs `db:generate` + Prisma migrate deploy, then starts Nest API in watch mode on port 4000.                                                    |
| `npm run start:mobile:server`             | Starts Expo dev server on 19000/19001 for Maestro smoke runs.                                                                                   |
| `npm run mobile:expo-go`                  | Installs Expo Go APK onto the connected emulator/device.                                                                                        |
| `npm run start:all`                       | Starts both API + web servers concurrently (mirrors Playwright’s `webServer` config).                                                           |
| `npm run test:scripts`                    | Runs every `scripts/` test suite a checkout can after `npm ci`, and names each suite it skips with the setup it needs.                          |
| `npm run test:pw-local`                   | Convenience wrapper that sets `TEST_ENV=local` and runs the smoke suite.                                                                        |
| `npm run test:pw-preview`                 | Targets the current Vercel Preview deployment (`TEST_ENV=preview`).                                                                             |
| `npm run test:pw-prod`                    | Targets the prod deployment (`TEST_ENV=prod`).                                                                                                  |
| `npm run test:pw:burn-in`                 | Burn-in all specs locally (`PW_BURN_IN=true`, repeat-each=3, retries=0).                                                                        |
| `npm run test:pw:burn-in-changed-classic` | Playwright built-in `--only-changed` burn-in vs main (3x, retries=0) — can overrun.                                                             |
| `npm run test:pw:burn-in-changed`         | Smart burn-in via `@seontechnologies/playwright-utils` (config-driven, respects skip/percentage).                                               |
| `npm run test:k6`                         | Alias for `npm run test:k6:local`.                                                                                                              |
| `npm run test:k6:local`                   | Runs k6 smoke tests against local API (using `start-server-and-test`).                                                                          |
| `npm run test:k6:preview`                 | Runs k6 smoke tests against Vercel Preview URL.                                                                                                 |
| `npm run test:k6:prod`                    | Runs k6 smoke tests against Production URL.                                                                                                     |
| `npm run maestro:install`                 | Installs the Maestro CLI (brew/curl on macOS; npx fallback on CI).                                                                              |
| `npm run test:mobile:e2e:android`         | Shards the full Maestro suite across 4 Android emulators at once (`MOBILE_E2E_SHARDS` to change the count).                                     |
| `npm run test:mobile:e2e:ios`             | Shards the full Maestro suite across 4 iOS simulators at once (`MOBILE_E2E_SHARDS` to change the count).                                        |
| `npm run test:mobile:e2e:android:serial`  | Runs the full Maestro suite on one Android emulator, one flow at a time. For debugging a single device.                                         |
| `npm run test:mobile:e2e:ios:serial`      | Runs the full Maestro suite on one iOS simulator, one flow at a time. For debugging a single device.                                            |
| `npm run test:mobile:e2e:summary`         | Prints pass/fail/skipped per flow from the JUnit reports in `maestro/artifacts/`; the same data CI turns into the mobile PR comment.            |
| `npm run validate`                        | Runs `typecheck`, then `lint`, then `test`, then `build` sequentially. This is the full local non-E2E gate.                                     |
| `npm run clean`                           | Cleans each workspace’s build outputs.                                                                                                          |
| `npm run clean:install`                   | Nukes every `node_modules` (root/apps/packages) and performs a fresh `npm install`.                                                             |
| `npm run db:migrate`                      | Runs Prisma migrate in `packages/db` (requires `DATABASE_URL`).                                                                                 |
| `npm run db:seed`                         | Runs Prisma seed in `packages/db` (requires `DATABASE_URL`).                                                                                    |
| `npm run db:reset`                        | Resets DB (migrate reset + seed) in `packages/db` (requires `DATABASE_URL`).                                                                    |
| `npm run supabase:start`                  | Starts local Supabase stack (Postgres/auth/storage/Studio) via Docker.                                                                          |
| `npm run supabase:stop`                   | Stops the local Supabase stack.                                                                                                                 |

> `npm run verify:changed` is implemented in [scripts/verify-changed.mjs](scripts/verify-changed.mjs) and
> uses `git status` on the working tree. It does not compare your current branch against `main`
> or another base branch, so committed-only branch diffs are intentionally out of scope.
> It also maps only `apps/*` and `packages/*`, so changes under `playwright/`, `pact/`, `k6/`,
> `maestro/`, and `scripts/` need their own explicit run. `apps/api` and `packages/db` additionally
> need a running, migrated database: without one, `apps/api`'s integration suites skip themselves
> and the failure reads as a coverage-ratchet miss rather than a missing database. Run one
> database-backed suite at a time; two at once cross-talk on shared rows. The full list, with the
> command for each, is in
> [development-guide.md](_bmad-output/project-knowledge/development-guide.md#what-verifychanged-never-covers).

> Pre-commit guardrails: `.husky/pre-commit` already runs `npm run lint` and `npm run lint:staged`. Extend that file if you need extra checks.

### Database (Prisma)

Environment for DB scripts:

- set `DATABASE_URL` (e.g., `postgresql://murat@localhost:5432/couture_cast?schema=public`)
- ensure Postgres is running (macOS: `brew services start postgresql@15`)
- if needed locally, add `PATH="/opt/homebrew/opt/postgresql@15/bin:$PATH"` when running scripts

Local E2E with clean DB:

1. `PATH="/opt/homebrew/opt/postgresql@15/bin:$PATH" DATABASE_URL=... npm run db:reset`
2. `npm run test:pw-local`
3. optional cleanup after tests: `npm run db:reset`

### Supabase vs Prisma/db scripts (short version)

- Supabase CLI (`npm run supabase:start/stop`) brings up the local stack (Postgres + auth + storage + Studio) via Docker.
- Prisma and the `db:*` scripts still own schema/migrations/seeds; Supabase is just the Postgres host (local via CLI, cloud via project refs).
- Env files: `.env.local` for local Supabase, `.env.preview`/`.env.prod` for cloud. Playwright auto-loads `.env.<TEST_ENV>` if present.

### Queues & cache (BullMQ/Redis)

- Upstash: managed Redis for Preview/Production; we use it to back BullMQ queues and the cache without running our own Redis in cloud environments.
- Why: Offload slow/CPU-bound or rate-limited work (weather ingest, alert fan-out, color extraction, moderation) from HTTP requests; retry with backoff; keep a dead-letter trail.
- Components: BullMQ queues/workers using Redis; DLQ persisted to Postgres (`job_failures`); Redis cache for short-lived personalization payloads.
- Local: `docker-compose up redis` then `npm run start:workers` (apps/api) to run workers. Redis defaults to `redis://localhost:6379` (see `.env.example`).
- Cloud: Upstash Redis for Preview/Production (`REDIS_URL`, `REDIS_TLS=true`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`); store real tokens in gitignored env files and CI/deployment secret stores.

### Common local flow (DX)

1. Start app services: `npm run start:all` (API + web).
2. Start local Supabase: `npm run supabase:start` (Docker; first run pulls images).
3. Env: set `TEST_ENV=local` (Playwright uses `.env.local`) or copy `.env.local` → `.env`.
4. Run tests: `npm run test:pw-local`.
5. Schema changes: use Prisma (`db:migrate`/`db:seed`), then `supabase db push --local` to sync into the local Supabase DB. Push to the Preview cloud project later via `supabase db push`.

### Community sponsorships (operator command)

Story 6.7b links a community post to a garment affiliate offer so the post shows a disclosed
"Partnered" CTA. Only the owner creates or ends a link, through an audited command with no HTTP
route. Each run writes the link change and one `AuditLog` row in a single transaction.

```bash
# Link (add --dry-run first to print the plan and write nothing)
npm run community:sponsorship -- link --env-file .env.local \
  --actor-email owner@example.com --post <postId> --offer <offerId> \
  --reason owner_pick --author-agreement agr_01JB8Z2Q4M5N6P7R8S9T0V1W2X \
  [--starts-at 2026-11-01T09:00:00Z] [--ends-at 2026-12-01T00:00:00Z]

# End the post's open link
npm run community:sponsorship -- end --env-file .env.local \
  --actor-email owner@example.com --post <postId> --reason campaign_ended
```

- `--env-file` is required and is the only source of `DATABASE_URL`. A loopback host
  (`localhost`, `127.0.0.1`, `::1`) runs as is. Any other host also needs
  `--confirm-target <project ref>` matching the ref in the URL (`postgres.<ref>` pooler user or
  `db.<ref>.supabase.co` host); a remote URL without a parseable ref is refused. Develop and test
  against a local database only.
- `--actor-email` must be a Supabase auth user whose `app_metadata.app_role` is `admin` and whose
  app `User` (via `app_metadata.app_user_id`, else the email) has the same email.
- Reasons are closed codes. Link: `partner_campaign`, `owner_pick`. End: `campaign_ended`,
  `author_withdrew`, `partner_inactive`, `correction`.
- `--author-agreement` is the id of the owner's off-system author agreement record: `agr_` plus a
  ULID. A lowercase ULID is uppercased before the check. Mint a new id with:
  `node -e "const a='0123456789ABCDEFGHJKMNPQRSTVWXYZ';let t=Date.now(),s='';for(let i=0;i<10;i++){s=a[t%32]+s;t=Math.floor(t/32)}const r=require('crypto').randomBytes(16);for(let i=0;i<16;i++)s+=a[r[i]%32];console.log('agr_'+s)"`
- Times are ISO 8601 with `Z` or an offset. `--starts-at` defaults to the database clock and
  `--ends-at` to open-ended; an end at or before the start, or already in the past, is refused.
- The command also refuses a post that is not publicly visible, a post whose author has not reached
  the age of majority, an advisor offer, and a second link while one is open on the post.

## E2E smoke (Playwright + Maestro)

**One-time setup:** https://github.com/murat/opensource/couture-cast/blob/main/_bmad-output/implementation-artifacts/0-13-scaffold-cross-surface-e2e-automation.md#maestro-setup--operational-notes

- Xcode + CLI tools on macOS (`sudo xcode-select --switch /Applications/Xcode.app`).
- Android Studio SDK + AVD (e.g., Pixel 8 API 34) booted once. Give the AVD 4 cores to
  match CI's emulator: with the emulator stopped, set `hw.cpu.ncore=4` in
  `~/.android/avd/<name>.avd/config.ini`. An AVD left at `hw.cpu.ncore=1` slows long
  text input and scrolling well past CI's timings.
- `scripts/run-maestro.mjs` prepares every attached Android device before the flows run:
  it sets `hide_error_dialogs=1`, turns Gboard's stylus handwriting and spell checking
  off, and sets `window_animation_scale`, `transition_animation_scale` and
  `animator_duration_scale` to 0, as CI's emulator runs. Each setting is read back
  and logged.
- Install Maestro CLI: `npm run maestro:install --silent`.
- Android runs install Expo Go automatically after the emulator is attached. Manual helper:
  `npm run mobile:expo-go`.
- Local iOS simulators run headless (Xcode 27.1 ships no Simulator.app) with a hardware
  keyboard attached, so focusing a text field raises no software keyboard until Maestro
  types into it (XCTest's typing switches the simulator to the software keyboard). Flows
  that check a keyboard-up layout assert it after the first typed text; a tap that only
  focuses a field leaves iOS without a keyboard and with the system AutoFill pill shown.

**Per-run defaults:** web `http://localhost:3005`, API `http://localhost:4000`,
Expo `exp://10.0.2.2:8081/--/` on Android emulator and `exp://127.0.0.1:8081/--/`
on iOS simulator.

- Web smoke: `npm run test:pw-local` (overrides: `WEB_E2E_BASE_URL`, `API_BASE_URL`, `TEST_ENV`).
- Mobile Android: `npm run test:mobile:e2e:android` (boots/uses 4 Android emulators,
  starts Expo, shards the full `maestro/` suite across them). One device, one flow
  at a time: `npm run test:mobile:e2e:android:serial`.
- Mobile iOS: `npm run test:mobile:e2e:ios` (boots/uses 4 iOS simulators, starts
  Expo, shards the full `maestro/` suite across them). One device, one flow at a
  time: `npm run test:mobile:e2e:ios:serial`.
  Overrides: `MOBILE_E2E_SHARDS`, `AVD_NAME`, `IOS_SIM_DEVICE`, `MOBILE_E2E_APP_URL`,
  `MOBILE_E2E_HEALTH_URL`, `MAESTRO_CLOUD_*`.

### Mobile build/deploy (Expo EAS)

- Scripts (Android-only):
  - `npm run mobile:build` → EAS build `--profile production --platform android`
  - `npm run mobile:submit` → EAS submit `--platform android` (non-interactive; requires Play Console creds configured)
- CI workflow: `.github/workflows/deploy-mobile.yml` is manual (`workflow_dispatch` only), Android-only. Requires `EXPO_TOKEN` secret.
- Credentials:
  - Expo access token: create in Expo UI (Account → Access Tokens) → set `EXPO_TOKEN` locally/CI.
  - Android keystore already generated via `eas credentials:configure-build --platform android --profile production`.
  - iOS disabled until Apple Developer enrollment and Apple credentials are set up. When ready for iOS: enroll in Apple Developer Program, run one interactive `eas build --profile production --platform ios` to create certs/profiles, then you can flip scripts/workflow back to `--platform all` for dual-platform builds.
- After a build: download from the EAS dashboard or run `npm run mobile:submit` if Play Store creds are in place; otherwise upload manually to Play Console.

## Quality & CI alignment

- `.nvmrc` pins Node 24, matching `actions/setup-node` in `.github/workflows/pr-checks.yml`.
- ESLint, Prettier, and `lint-staged` configs match the reference repo’s rules (no-only-tests, consistent type imports, formatting).
- `_bmad-output/planning-artifacts/epics.md` Epic 0 stories describe these guardrails explicitly so all Sprint 0 tasks stay tied to product strategy.
- CI currently executes: install → schema validation for the canonical HTTP OpenAPI spec → typecheck → lint (workspace + root) → build → tests. Burn-in/Selective runners plug into the same workflow after CC-0.6.

### Production status

The `production status` badge above shows the latest run of
[Production E2E](.github/workflows/pw-e2e-prod.yml) on `main`. That workflow runs the production
Playwright suite after every push to `main` and once a day at 11:41 UTC. The badge carries no age:
open its run list to see when the latest run finished. GitHub can delay or drop a scheduled run,
and it disables the schedules of a public repository after 60 days with no repository activity, so
a green badge with no run in the last day is stale.
The other badges show the scheduled (nightly) runs of the native workflows: iOS, Android and
watchOS run on a schedule or by dispatch only; the share-card and accessibility-focus workflows
also run on pull requests and pushes to `main`. No scheduled run includes a Maestro journey
(owner decision, 2026-12-29); those start by manual dispatch only. See
[the deployment guide](_bmad-output/project-knowledge/deployment-guide.md#production-deployment-verification).

### API contract tooling

- Public HTTP contracts are generated from shared Zod schemas under `packages/api-client/src/contracts/http/`.
- `npm run generate:http-openapi` rewrites the canonical checked-in contract file at `packages/api-client/docs/http.openapi.json`.
- `npm run optic:lint` and `npm run optic:diff` operate on that same canonical file; they do not require a manually running API server.
- A breaking contract change is expected to be paired with an explicit versioning decision before merge.

### CI at a glance

| Workflow                                         | What it runs                                                   | Notes                                                                                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/contract-testing.yml`         | Gitleaks, OpenAPI generation + Optic lint/diff, Pact contracts | One job, one named step per check. Generates `packages/api-client/docs/http.openapi.json`, fetches `main`, runs Optic, then the Pact consumer and provider.             |
| `.github/workflows/pr-checks.yml`                | Typecheck → Lint → Build → Tests (workspace graph)             | Required on PRs; matches Node 24 baseline.                                                                                                                              |
| `.github/workflows/pr-pw-e2e-local.yml`          | Playwright smoke (Chromium) with HTML/trace artifacts          | Web-only e2e gate; uses webServer hook on port 3005.                                                                                                                    |
| `.github/workflows/pr-pw-e2e-vercel-preview.yml` | Playwright smoke against Vercel Preview                        | Runs on the pull request: CI creates or reuses the web and API previews the change needs (`rwf-vercel-preview-ready.yml`) and tests their exact URLs.                   |
| `.github/workflows/mobilewright.yml`             | Standalone Android Mobilewright suite (sharded + burn-in)      | Pull request gate via `scripts/ci/lanes.mjs` for `apps/mobile`, `apps/api`, `supabase/`, `mobilewright/`, and shared changes. Reports job minutes and pending coverage. |
| `.github/workflows/pr-mobile-e2e.yml`            | Full Maestro Android suite on Expo Go, 15 shards               | Manual dispatch only, gates nothing. A `report` job summarizes the result of each flow in the run.                                                                      |

**Playwright coverage:** web landing smoke with API health ping, hero/nav assertions, axe-core check, traces/artifacts uploaded in CI.  
**Mobile e2e:** Mobilewright gates pull requests through the `mobilewright` lane in `scripts/ci/lanes.mjs` (`.github/workflows/mobilewright.yml`). Pull requests that change `apps/mobile`, `apps/api`, `supabase/`, shared files, or shared `mobilewright/` helpers run every accepted spec under `mobilewright/tests/`; pull requests that change only spec files burn in those specs five times on fresh emulators. Every gated Android and visual spec requires an acceptance record in `mobilewright/coverage/accepted/<story>.json` verified by `node mobilewright/coverage/check.mjs`, and pending root flows stay tracked in `mobilewright/coverage/pending/` and in the lane report; see [its README](mobilewright/README.md). The Maestro suite gates nothing: a manual dispatch of `pr-mobile-e2e.yml` runs every top-level flow in `maestro/`, balanced over its shards by recorded flow duration (`scripts/resolve-maestro-shard.mjs`), and each shard uploads its screenshots, logs and JUnit reports. Locally, run `npm run test:mobile:e2e:android` or `npm run test:mobile:e2e:ios`. `scripts/ci/maestro-dispatch-only.test.mjs` fails if a pull request, push or schedule can start a Maestro job.

### Vercel Preview testing

On our current Vercel setup (Hobby plan), `main` is the Production branch and deploys on every push; branch pushes create no deployment. In CI, `pr-pw-e2e-vercel-preview.yml` creates or reuses the previews a pull request needs through the Vercel API (`scripts/vercel-preview-deploy.mjs`) and passes their exact URLs to `npm run test:pw-preview`. See `_bmad-output/project-knowledge/deployment-guide.md`.

If your Preview deployments are protected (health check returns 401), set `VERCEL_AUTOMATION_BYPASS_SECRET` locally (in `.env.preview`) and
in CI (GitHub repo secret). See `_bmad-output/test-artifacts/ci-cd-pipeline.md`.

#### Local Preview testing

`npm run test:pw-preview` automatically resolves Preview URLs and runs Playwright against them. The resolution chain:

1. **Manual override** (highest priority): Set `PREVIEW_WEB_E2E_BASE_URL` and/or `PREVIEW_API_BASE_URL` in `.env.preview`
2. **Vercel REST API**: Queries Vercel deployments API for your branch's latest READY deployment
3. **GitHub Deployments API**: Queries GitHub for deployment URLs (fallback if Vercel API fails)
4. **Deterministic URL**: Constructs `https://{project}-git-{branch-slug}-{team}.vercel.app` as last resort

**Prerequisites for automatic resolution:**

- Branch is pushed to GitHub (Vercel needs to create deployments)
- `gh` CLI installed and authenticated (`gh auth status`)
- `.env.preview` with Vercel access:
  ```bash
  VERCEL_TOKEN=your_token_here                          # Team token from Vercel dashboard
  VERCEL_WEB_PROJECT_SLUG=couture-cast-web              # Web app project
  VERCEL_API_PROJECT_SLUG=couture-cast-api              # API project (separate deployment)
  VERCEL_TEAM_SLUG=muratkeremozcans-projects            # Team slug
  VERCEL_AUTOMATION_BYPASS_SECRET=your_bypass_secret    # For protected previews
  ```

**Note:** Web and API have separate Vercel projects with different deployment URLs (different hashes). The scripts query both projects independently via REST API.

**Manual override (when auto-resolution fails):**

```bash
# Find your Preview URLs in Vercel dashboard → Deployments, then:
echo 'PREVIEW_WEB_E2E_BASE_URL=https://couture-cast-web-git-...' >> .env.preview
echo 'PREVIEW_API_BASE_URL=https://couture-cast-api-git-...' >> .env.preview
npm run test:pw-preview
```

**Troubleshooting preview URL resolution:**

| Problem                                  | Solution                                                                                                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **"No deployment found"**                | Push your branch first! Vercel only creates deployments for pushed branches. `git push` then wait ~30s for Vercel to build.                                                       |
| **404 / DEPLOYMENT_NOT_FOUND**           | The resolved URL points to an old/deleted deployment. Check Vercel dashboard → find your branch → copy the actual Preview URL → set `PREVIEW_WEB_E2E_BASE_URL` manually.          |
| **403 Forbidden from Vercel API**        | `VERCEL_TOKEN` doesn't have team access. Create a new token in Vercel dashboard → Team Settings → Tokens (not personal tokens).                                                   |
| **ENOTFOUND / DNS errors**               | URL is wrong or deployment doesn't exist. Verify the URL in your browser first. Check branch name matches (slugified: `test/foo` → `test-foo`).                                   |
| **"Could not resolve team ID"**          | `VERCEL_TEAM_SLUG` is wrong or token lacks access. Verify slug matches your Vercel team URL: `vercel.com/teams/<this-slug>`.                                                      |
| **Tests run but hit wrong deployment**   | Scripts might be using cached/fallback URLs. Run with `DEBUG=true node scripts/resolve-vercel-preview-url.mjs` to see what's happening. If it returns garbage, set URLs manually. |
| **"Unknown option: --json" (old error)** | You're running old script version. Pull latest changes: `git pull origin main`.                                                                                                   |

**Quick bypass (when you just want to run tests):**

```bash
# Open Vercel dashboard, find your Preview URLs, then:
PREVIEW_WEB_E2E_BASE_URL=https://your-web-url.vercel.app \
PREVIEW_API_BASE_URL=https://your-api-url.vercel.app \
npm run test:pw-preview
```

## Helpful references

- [\_bmad-output/project-knowledge/couturecast_brief.md](_bmad-output/project-knowledge/couturecast_brief.md) for positioning & personas.
- [\_bmad-output/planning-artifacts/epics.md](_bmad-output/planning-artifacts/epics.md) for Epic 0 (platform enablement) + feature backlogs.
- [`playwright-utils` repo](../playwright-utils) if you need deeper examples of test tooling wiring.

Questions? Tag Murat (TEA) for quality gates or Amelia (dev agent) for implementation details.
