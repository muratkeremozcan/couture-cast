// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Learning path Step 132: Build the standalone app once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-132-build-the-standalone-app-once
//
// Story CC-8.15: the one list of every Actions cache key family and of the Gradle cache writers.
// No dependency, so scripts/ci/prune-actions-cache.mjs reads it in the prune workflow, which
// installs nothing. scripts/ci/cache-policy.mjs re-exports it and holds every cache step to it.

export const MAIN_REF = 'refs/heads/main'

/**
 * @typedef {{ script: string, args?: string }} Producer a script whose `run:` output is the key
 * @typedef {{ prefix: string, reason: string, producers: (Producer | string)[] }} Family
 *   producers: a script (dynamic keys), `literal` (the key is written in the step), or the action
 *   that builds the key itself (`gradle/actions/setup-gradle`, `actions/setup-node`, ...).
 */

/** @type {Family[]} */
export const MAIN_ONLY = [
  {
    prefix: 'playwright-',
    reason:
      'Playwright browser builds, a function of the lockfile Playwright version only',
    producers: ['literal'],
  },
  {
    prefix: 'ubuntu-packages-v1-',
    reason:
      "WebKit and browser-acceptance Ubuntu package files, keyed by Playwright's package list and the ISO week",
    producers: [{ script: 'scripts/ci/ubuntu-package-cache.mjs' }],
  },
  {
    prefix: 'supabase-images-v2-',
    reason:
      'the local Supabase Docker images, keyed by CLI version, config.toml and the canonical exclude set',
    producers: [{ script: 'scripts/ci/supabase-image-cache.mjs' }],
  },
  {
    prefix: 'gradle-',
    reason:
      "Gradle's dependency, transform and wrapper caches; branch content changes few of them, and a miss downloads through the mirror retry",
    producers: ['gradle/actions/setup-gradle'],
  },
  {
    prefix: 'robolectric-',
    reason: 'Robolectric Android runtime jars, keyed by the unit-test build files',
    producers: ['literal'],
  },
  {
    prefix: 'fashion-clip-',
    reason: 'the pinned FashionCLIP model snapshot, keyed by its manifest',
    producers: ['literal'],
  },
  {
    prefix: 'swift-linux-',
    reason:
      'Swift build directories of the Linux Swift job, keyed by the Package.swift files',
    producers: ['literal'],
  },
  {
    prefix: 'openapi-generator-jar-',
    reason: 'the OpenAPI generator jar, keyed by openapitools.json',
    producers: ['literal'],
  },
  {
    prefix: 'cc68-native-ios-',
    reason:
      'the scanned iOS development client; ios-build saves it off a dispatch only, and it runs by dispatch only (owner, 2026-12-29), so no run writes this key today',
    producers: [{ script: 'scripts/ci/native-build-cache.mjs', args: '--platform ios' }],
  },
  {
    prefix: 'native-supabase-',
    reason:
      'PostgreSQL, Redis, GoTrue and storage-api built from pinned sources for the macOS lanes; those lanes run by dispatch only, which saves no cache, so no run writes this key today',
    producers: [{ script: 'scripts/ci/native-supabase.mjs', args: 'cache-keys' }],
  },
  {
    prefix: 'cc68-native-android-',
    reason:
      "the scanned Android development client and share-receive APKs, keyed by the native fingerprint; only pr-share-card-native's device lanes save it, and they run by manual dispatch only, so a dispatch on main is its saver",
    producers: [
      { script: 'scripts/ci/native-build-cache.mjs', args: '--platform android' },
    ],
  },
]

/** @type {Family[]} */
export const PR_SAVED = [
  {
    prefix: 'node-modules-v1-',
    reason:
      'the installed dependency tree, keyed by the lockfile and manifests; a pull request that changes them needs its own tree',
    producers: ['literal'],
  },
  {
    prefix: 'cc68-release-shell-android-',
    reason:
      "the scanned native shell of the standalone Mobilewright app, keyed by the native fingerprint; a pull request that changes native inputs needs its own, and the nightly on main saves main's",
    producers: [{ script: 'scripts/ci/standalone-app.mjs', args: '--platform android' }],
  },
]

/** @type {Family[]} */
export const ACTION_SAVED = [
  {
    prefix: 'psp-',
    reason:
      'playwright-smart-parallelization timing history and pins, saved inside that action, under 50 KB each',
    producers: ['muratkeremozcan/playwright-smart-parallelization'],
  },
]

/**
 * The setup-gradle steps that write Gradle's cache, on main only. Every other setup-gradle step
 * sets `cache-read-only: true`.
 *
 * - android-native's release build: the app's Android project on its Gradle 9.0.0 wrapper.
 * - the Monday refresh's `robolectric-gradle` job: the standalone Robolectric unit-test projects
 *   on Gradle 8.14.3 (pr-share-native-unit, pr-task-manager-migration, pr-text-layout-probe).
 *   Those jobs and the writer share the key job `cacheKeyJob` through setup-gradle v4's
 *   GRADLE_BUILD_ACTION_CACHE_KEY_JOB and _JOB_INSTANCE overrides (sources/src/caching/
 *   cache-key.ts), so each restores the writer's entry first.
 */
export const GRADLE_WRITERS = Object.freeze([
  Object.freeze({
    file: '.github/workflows/android-native.yml',
    job: 'android-release-builds',
    cacheKeyJob: 'android-release-builds',
  }),
  Object.freeze({
    file: '.github/workflows/actions-cache-refresh.yml',
    job: 'robolectric-gradle',
    cacheKeyJob: 'robolectric-unit-tests',
  }),
])
/** The release build writer, kept for callers that name one writer. */
export const GRADLE_WRITER = GRADLE_WRITERS[0]
export const GRADLE_WRITER_READ_ONLY = "${{ github.ref != 'refs/heads/main' }}"
