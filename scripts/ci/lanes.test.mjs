// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Change-based lane selection (scripts/ci/lanes.mjs): real merged pull requests replayed against
// the map, the glob matcher held to minimatch, and every repository file a test reads checked
// to wake the lanes that run that test.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { minimatch } from 'minimatch'
import {
  ALL_LANES_LABEL,
  COMPARE_FILES_CAP,
  DOCS,
  DOC_INPUTS,
  LANES,
  OWNED_BY_PATH_FILTERS,
  SHARED,
  WORKSPACES,
  classify,
  globToRegExp,
  laneInputs,
  main,
  matchesAny,
  readWorkspaceDependencies,
  selectLanes,
} from './lanes.mjs'
import { parse } from 'yaml'
import { CENSUS_ROOTS, censusFiles } from './synthetic-account-census.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const dependencies = readWorkspaceDependencies(root)
const inputs = laneInputs(dependencies)
const fixture = JSON.parse(
  readFileSync(
    path.join(root, 'scripts/ci/fixtures/merged-pr-files-2026-11-12.json'),
    'utf8'
  )
)
const pullRequest = (number) => {
  const found = fixture.pullRequests.find((entry) => entry.number === number)
  assert.ok(found, `#${number} is in the fixture`)
  return found.files
}
const running = (files) => {
  const plan = selectLanes({ event: 'pull_request', files, dependencies })
  return Object.keys(plan).filter((id) => plan[id].run)
}
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
const allLanes = Object.keys(LANES)

test('the glob matcher agrees with minimatch on every tracked file and every glob the map uses', () => {
  const globs = [
    ...new Set(
      [...DOCS, ...SHARED, ...OWNED_BY_PATH_FILTERS, ...Object.values(inputs).flat()].map(
        (glob) => glob.replace(/^!/, '')
      )
    ),
  ]
  for (const glob of globs) {
    const regExp = globToRegExp(glob)
    for (const file of tracked)
      assert.equal(
        regExp.test(file),
        minimatch(file, glob, { dot: true }),
        `${glob} against ${file}`
      )
  }
})

test('a later ! glob removes what an earlier glob added, as in a GitHub path filter', () => {
  assert.equal(matchesAny('apps/web/a.ts', ['apps/**', '!apps/web/**']), false)
  assert.equal(
    matchesAny('apps/web/a.ts', ['apps/**', '!apps/web/**', 'apps/web/a.ts']),
    true
  )
})

test('workspace dependencies come from the manifests, plus the inputs no manifest declares', () => {
  assert.ok(dependencies.web.includes('api-client'))
  assert.ok(dependencies['api-client'].includes('utils'))
  assert.ok(
    dependencies.api.includes('db'),
    'the API runs the Prisma client from packages/db'
  )
  assert.ok(!dependencies.mobile.includes('db'))
})

test('a docs-only pull request runs no lane (#199 minus the runbook the API specs read)', () => {
  const docs = [
    'docs/guide.md',
    'apps/web/README.md',
    '_bmad-output/notes/plan.md',
    'LICENSE',
  ]
  assert.deepEqual(running(docs), [])
  const plan = selectLanes({ event: 'pull_request', files: docs, dependencies })
  assert.match(
    plan['share-card'].reason,
    /no file this lane builds, runs or reads changed/
  )
})

test('a doc a test reads wakes the lane that runs the test (#199)', () => {
  const files = pullRequest(199)
  assert.ok(files.includes('_bmad-output/project-knowledge/deployment-guide.md'))
  // Story 6.17: the api unit suite reads the guide too, and year-ahead reruns it.
  assert.deepEqual(running(files), ['coverage-api', 'year-ahead'])
})

test('an API-only pull request runs the lanes that call the API and skips native and web-only lanes (#209, #180)', () => {
  for (const number of [209, 180]) {
    const lanes = running(pullRequest(number))
    for (const id of [
      'typecheck',
      'coverage-api',
      'community',
      'contract',
      'web-e2e',
      'preview',
      'share-card',
      'mobilewright',
    ])
      assert.ok(lanes.includes(id), `#${number} runs ${id}`)
    for (const id of ['coverage-mobile', 'lighthouse'])
      assert.ok(!lanes.includes(id), `#${number} skips ${id}`)
  }
})

// What each lane starts or builds, and so must wake it. Every Playwright entry point runs
// prepare:playwright, which generates the Prisma client and builds config, utils, api-client and
// testing.
const STARTS = {
  typecheck: [
    'apps/web/src/app/page.tsx',
    'packages/k6-utils/src/index.ts',
    'k6/smoke.js',
  ],
  lighthouse: [
    'apps/web/src/app/page.tsx',
    'packages/config/src/flags.ts',
    'packages/testing/src/index.ts',
    'packages/utils/src/index.ts',
    'packages/db/prisma/schema.prisma',
  ],
  'coverage-api': [
    'apps/api/src/main.ts',
    'packages/db/prisma/schema.prisma',
    'packages/config/src/flags.ts',
    'supabase/migrations/20260101000000_x.sql',
  ],
  'coverage-mobile': [
    'apps/mobile/app/index.tsx',
    'packages/api-client/src/index.ts',
    'apps/web/src/i18n/locales/en-US.json',
  ],
  'coverage-other': [
    'apps/web/src/app/page.tsx',
    'packages/db/test/x.spec.ts',
    'apps/api/src/main.ts',
  ],
  'year-ahead': [
    'apps/api/src/main.ts',
    'apps/web/src/app/page.tsx',
    'packages/config/src/flags.ts',
  ],
  community: ['apps/api/src/main.ts', 'supabase/migrations/20260101000000_x.sql'],
  'garment-tagging-model': [
    'apps/api/src/modules/wardrobe/fashion-clip-inference.worker.ts',
    'apps/api/test/fixtures/garment-tagging/holdout-v1/manifest.json',
    'apps/api/model-manifests/fashion-clip-7e3ba62.json',
    'packages/utils/src/sample-wardrobe/garment-subtypes.ts',
    'packages/utils/test/fixtures/garment-cutouts/plain.jpg',
  ],
  'db-drift': [
    'packages/db/prisma/schema.prisma',
    'packages/db/prisma/migrations/20260101000000_x/migration.sql',
    'packages/db/scripts/prepare-shadow-database.mjs',
  ],
  contract: [
    'apps/api/src/main.ts',
    'pact/consumer.pact.spec.ts',
    'packages/api-client/src/index.ts',
  ],
  'web-e2e': [
    'apps/web/src/app/page.tsx',
    'apps/api/src/main.ts',
    'packages/db/prisma/schema.prisma',
    'packages/config/src/flags.ts',
    'supabase/config.toml',
    'supabase/migrations/20260101000000_x.sql',
    'playwright/tests/home.spec.ts',
  ],
  preview: [
    'apps/web/src/app/page.tsx',
    'apps/api/src/main.ts',
    'packages/db/prisma/schema.prisma',
    'packages/config/src/flags.ts',
    'playwright/tests/home.spec.ts',
  ],
  'playwright-unit': [
    'playwright/support/helpers/advisory-lock.ts',
    'maestro/premium-subscription.yaml',
    'apps/mobile/src/lib/premium.ts',
  ],
  'share-card': [
    'apps/mobile/app/index.tsx',
    'apps/web/src/app/page.tsx',
    'apps/api/src/main.ts',
    'supabase/migrations/20260101000000_x.sql',
    'playwright/tests/share-card-export.spec.ts',
  ],
  'revenuecat-bundle': [
    'apps/mobile/src/lib/revenuecat-key.ts',
    'apps/mobile/src/lib/premium.ts',
    'apps/mobile/app.config.ts',
  ],
  'ios-unit': [
    'apps/mobile/native-tests/ShareCardHeaderSemantics.swift',
    'apps/mobile/modules/share-card-native-share/ios/ShareCardShareFile.swift',
    'apps/mobile/modules/share-card-photo-save/ios/Package.swift',
    'apps/mobile/modules/accessibility-focus/ios/AccessibilityFocusTarget.swift',
  ],
  mobilewright: [
    'apps/mobile/app/index.tsx',
    'apps/api/src/main.ts',
    'packages/db/prisma/schema.prisma',
    'packages/utils/src/index.ts',
    'supabase/migrations/20260101000000_x.sql',
    'mobilewright/run.mjs',
    'mobilewright/tests/navigation/sanity.spec.ts',
    'maestro/sanity.yaml',
    'playwright/scripts/burn-in-changed.ts',
  ],
}

// Per lane, the replayed pull requests it skips. The other 51 touched a shared or unclaimed
// path and ran everything. #199 changed docs and one runbook the API specs read; #148 changed
// Playwright specs and helpers; #204 and #192 the mobile app only; #209, #208 and #180 the API
// (#208 with packages/db). A change here is a change in what CI checks: review each entry.
const EXPECTED_SKIPS = {
  typecheck: [199],
  lighthouse: [209, 204, 199, 192, 180, 148],
  'coverage-api': [204, 192],
  'coverage-mobile': [209, 208, 199, 180, 148],
  'coverage-other': [204, 199, 192, 148],
  // #199 changed the deployment guide, which the api unit suite reads since Story 6.17.
  'year-ahead': [204, 192, 148],
  community: [204, 199, 192, 148],
  'garment-tagging-model': [209, 208, 204, 199, 192, 180, 148],
  // Story 8.8: only #208 changed packages/db (a migration).
  'db-drift': [209, 204, 202, 199, 192, 180, 148],
  contract: [204, 199, 192, 148],
  'web-e2e': [204, 199, 192],
  preview: [204, 199, 192],
  'playwright-unit': [209, 199, 180],
  'share-card': [199],
  // Every replayed pull request that changed the mobile workspace or a package it imports.
  'revenuecat-bundle': [209, 208, 199, 180, 148],
  // Only the Swift packages and the header semantics controls wake it; no replayed pull request
  // touched them.
  'ios-unit': [209, 208, 204, 202, 199, 192, 180, 173, 148],
  // Runs on mobile, API, Supabase, mobilewright and shared changes; skips docs-only and
  // web-Playwright-only pull requests.
  mobilewright: [199, 148],
}

test('each lane skips exactly the replayed pull requests reviewed for it', () => {
  const skips = Object.fromEntries(allLanes.map((id) => [id, []]))
  for (const { number, files } of fixture.pullRequests) {
    const plan = selectLanes({ event: 'pull_request', files, dependencies })
    for (const id of allLanes) if (!plan[id].run) skips[id].push(number)
  }
  assert.deepEqual(skips, EXPECTED_SKIPS)
})

test('every lane wakes on each file of what it starts or builds', () => {
  assert.deepEqual(Object.keys(STARTS).sort(), [...allLanes].sort())
  const misses = []
  for (const [id, files] of Object.entries(STARTS))
    for (const file of files)
      if (!running([file]).includes(id)) misses.push(`${id}: ${file}`)
  assert.deepEqual(misses, [])
})

test('a mobile-only pull request skips the web, API and preview lanes (#204, #192)', () => {
  for (const number of [204, 192]) {
    assert.deepEqual(running(pullRequest(number)), [
      'typecheck',
      'coverage-mobile',
      'playwright-unit',
      'share-card',
      'revenuecat-bundle',
      'mobilewright',
    ])
  }
})

// Story 6.15 D6: the Linux Swift rules wake only for the Swift module sources.
test('a JavaScript-only mobile change or a package change wakes no Swift rules job', () => {
  for (const file of [
    'apps/mobile/src/screens/home.tsx',
    'apps/mobile/app/(tabs)/index.tsx',
    'apps/mobile/components/share-card-composer.tsx',
    'packages/utils/src/index.ts',
    'packages/api-client/src/index.ts',
  ])
    assert.ok(!running([file]).includes('ios-unit'), file)
})

// Story CC-10.15: Mobilewright is a pull request lane. Changes under mobilewright/ wake only
// typecheck and mobilewright, while its README stays text like any other README.
for (const [file, lanes] of [
  ['mobilewright/run.mjs', ['typecheck', 'mobilewright']],
  ['mobilewright/tests/navigation/sanity.spec.ts', ['typecheck', 'mobilewright']],
  ['mobilewright/coverage/pending/CC-10.9.json', ['typecheck', 'mobilewright']],
  ['mobilewright/coverage/accepted/CC-10.1.json', ['typecheck', 'mobilewright']],
  ['mobilewright/package-lock.json', ['typecheck', 'mobilewright']],
  ['mobilewright/README.md', []],
])
  test(`a pull request that changes only ${file} runs ${lanes.join(', ') || 'nothing'} here`, () => {
    assert.deepEqual(running([file]), lanes)
  })

test('mobilewright runs on every mobile, API, Supabase and shared change and skips web-only and text changes', () => {
  assert.ok(!OWNED_BY_PATH_FILTERS.includes('mobilewright/**'))
  for (const file of [
    'apps/mobile/src/screens/home.tsx',
    'apps/api/src/main.ts',
    'supabase/migrations/20260101000000_x.sql',
    'package-lock.json',
    '.github/workflows/mobilewright.yml',
  ]) {
    const plan = selectLanes({ event: 'pull_request', files: [file], dependencies })
    assert.equal(plan.mobilewright.run, true, `${file} must wake mobilewright`)
    assert.ok(plan.mobilewright.reason.includes(file), plan.mobilewright.reason)
  }
  for (const file of [
    'apps/web/src/app/page.tsx',
    'docs/guide.md',
    'mobilewright/README.md',
    '_bmad-output/planning-artifacts/epics.md',
  ]) {
    const plan = selectLanes({ event: 'pull_request', files: [file], dependencies })
    assert.equal(plan.mobilewright.run, false, `${file} skips mobilewright`)
  }
})

// ESLint reads the types of `mobilewright/`, whose packages only its own install brings.
for (const name of ['lint', 'lint:fix'])
  test(`npm run ${name} installs the Mobilewright packages before ESLint reads the folder`, () => {
    const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    const steps = scripts[name].split(' && ')
    const eslint = steps.findIndex((step) => /^eslint .* mobilewright\b/.test(step))
    const prepare = steps.indexOf('npm run prepare:mobilewright')
    assert.ok(eslint > 0 && prepare >= 0 && prepare < eslint, scripts[name])
  })

test('the Mobilewright workflow gates pull requests through lanes and runs specs through ci.sh', () => {
  const { on, jobs } = parse(
    readFileSync(path.join(root, '.github/workflows/mobilewright.yml'), 'utf8')
  )
  assert.ok('pull_request' in on)
  assert.equal(on.pull_request?.paths, undefined)
  assert.ok(jobs.lanes, 'mobilewright.yml defines the lanes job')
  assert.ok(
    running([mobilewrightLaneTest]).includes('mobilewright'),
    `${mobilewrightLaneTest} alone must wake Mobilewright`
  )
  const scripts = Object.values(jobs)
    .flatMap((job) => job.steps)
    .map((step) => step.with?.script)
  assert.ok(scripts.includes('bash mobilewright/ci.sh'))
  const { scripts: npm } = JSON.parse(
    readFileSync(path.join(root, 'package.json'), 'utf8')
  )
  const ci = readFileSync(path.join(root, 'mobilewright/ci.sh'), 'utf8')
  // The plan job checks the kit once, and every emulator job waits for it.
  assert.ok(jobs.plan.steps.some(({ run }) => run === 'npm run test:mobilewright:unit'))
  assert.ok(jobs['run-android'].needs.includes('plan'))
  assert.match(ci, /^node mobilewright\/run\.mjs "\$serial"/m)
  const checks = npm['test:mobilewright:unit'].split(' && ')
  for (const [test, input, command] of READ_IN_ITS_OWN_WORKFLOW) {
    assert.ok(
      running([input]).includes('mobilewright'),
      `${input} must wake Mobilewright`
    )
    assert.ok(
      command
        ? checks.includes(command)
        : checks.some(
            (run) => run.startsWith('node --test ') && run.split(/\s+/).includes(test)
          ),
      test
    )
  }
})

test('any mobile source wakes the RevenueCat bundle scan', () => {
  for (const file of [
    'apps/mobile/src/lib/new-paywall.ts',
    'apps/mobile/src/lib/revenuecat-key.ts',
    'apps/mobile/app/(tabs)/index.tsx',
    'packages/utils/src/index.ts',
  ])
    assert.ok(running([file]).includes('revenuecat-bundle'), file)
})

test('a shared package wakes every workspace that depends on it (#202: packages/testing)', () => {
  const lanes = running(['packages/testing/src/index.ts'])
  for (const id of [
    'coverage-api',
    'coverage-mobile',
    'coverage-other',
    'year-ahead',
    'web-e2e',
  ])
    assert.ok(lanes.includes(id), id)
  const config = running(['packages/config/src/flags.ts'])
  for (const id of ['coverage-api', 'coverage-other', 'year-ahead', 'community'])
    assert.ok(config.includes(id), id)
  // The browser lane runs on it: the API it starts reads the flag configuration.
  assert.ok(config.includes('share-card'))
  for (const id of ['coverage-mobile'])
    assert.ok(
      !config.includes(id),
      `apps/mobile does not depend on @couture/config: ${id}`
    )
  const utils = running(['packages/utils/src/index.ts'])
  for (const id of [
    'coverage-api',
    'coverage-mobile',
    'share-card',
    'lighthouse',
    'web-e2e',
  ])
    assert.ok(utils.includes(id), id)
})

test('workflows, scripts, root configuration and unclaimed paths run every lane', () => {
  for (const file of [
    '.github/workflows/pr-checks.yml',
    '.github/actions/node-dependencies/action.yml',
    'scripts/ci/lanes.mjs',
    'package-lock.json',
    '.nvmrc',
    'brand-new-top-level/file.ts',
  ])
    assert.deepEqual(running([file]), allLanes, file)
  const plan = selectLanes({
    event: 'pull_request',
    files: ['apps/api/src/main.ts', 'package-lock.json'],
    dependencies,
  })
  assert.match(
    plan['share-card'].reason,
    /package-lock\.json changed, which every lane reads/
  )
})

test('every replayed pull request that touched a shared file runs every lane', () => {
  for (const { number, files } of fixture.pullRequests) {
    const shared = files.some((file) =>
      ['shared', 'unclaimed'].includes(classify(file, inputs).kind)
    )
    if (shared) assert.deepEqual(running(files), allLanes, `#${number}`)
  }
})

test('pushes, schedules, manual runs, the label and an unreadable diff run every lane', () => {
  const docs = ['docs/guide.md']
  for (const event of ['push', 'schedule', 'workflow_dispatch'])
    assert.ok(
      Object.values(selectLanes({ event, files: docs, dependencies })).every(
        (lane) => lane.run
      ),
      event
    )
  const labelled = selectLanes({
    event: 'pull_request',
    files: docs,
    labels: [ALL_LANES_LABEL],
    dependencies,
  })
  assert.ok(Object.values(labelled).every((lane) => lane.run))
  assert.match(labelled['share-card'].reason, /ALL-LANES label/)
  const unread = selectLanes({ event: 'pull_request', files: null, dependencies })
  assert.ok(Object.values(unread).every((lane) => lane.run))
  const capped = selectLanes({
    event: 'pull_request',
    files: Array.from({ length: 300 }, (_, i) => `docs/${i}.md`),
    dependencies,
  })
  assert.ok(Object.values(capped).every((lane) => lane.run))
})

// Which lanes run the tests under each path. A file a test reads must wake every one of them.
const TEST_RUNNERS = [
  ['apps/api/**', ['coverage-api']],
  ['apps/mobile/**', ['coverage-mobile']],
  ['apps/web/**', ['coverage-other']],
  ['packages/**', ['coverage-other']],
  ['playwright/support/helpers/**', ['playwright-unit']],
  ['playwright/**', ['web-e2e']],
  ['scripts/**', ['share-card']],
]
// Lanes that also run a test under a path, beside the first TEST_RUNNERS match: the year-ahead
// job reruns the package vitest configs, apps/api/src and the web app's vitest config.
const ALSO_RUN_BY = [
  ['packages/config/**', ['year-ahead']],
  ['packages/utils/**', ['year-ahead']],
  ['packages/api-client/**', ['year-ahead']],
  ['packages/testing/**', ['year-ahead']],
  ['apps/api/src/**', ['year-ahead']],
  ['apps/web/**', ['year-ahead']],
]
/** Every lane that runs the test file. */
const runnersOf = (file) => [
  ...new Set([
    ...(TEST_RUNNERS.find(([glob]) => minimatch(file, glob, { dot: true }))?.[1] ?? []),
    ...ALSO_RUN_BY.filter(([glob]) => minimatch(file, glob, { dot: true })).flatMap(
      ([, lanes]) => lanes
    ),
  ]),
]
const isTest = (file) => /\.(test|spec)\.(m?[jt]sx?|cjs)$/.test(file)

const trackedSet = new Set(tracked)
const trackedDirs = new Set(
  tracked.flatMap((file) =>
    file
      .split('/')
      .slice(0, -1)
      .map((_, i, parts) => parts.slice(0, i + 1).join('/'))
  )
)

/**
 * How the code just before a path literal uses it: an import loads the module it names, and an
 * import, require.resolve or new URL resolves a directory to its index file.
 */
function referenceBefore(code, at) {
  const before = code.slice(Math.max(0, at - 20), at)
  const imported = /\b(?:from|import|require)\s*\(?\s*$/.test(before)
  const resolved = /\b(?:require\.resolve|new\s+URL)\s*\(\s*$/.test(before)
  return { imported, indexable: imported || resolved }
}

/**
 * Repository files a source names in a string literal, root-relative or relative to it, comments
 * left out. A literal naming a directory three or more levels deep stands for every file under
 * it, which catches paths a test builds from a directory and a file name; shallower ones
 * (`apps/api`) are working directories and labels far more often than reads.
 */
function filesNamed(source, file, modules = new Set()) {
  const named = new Set()
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n')
  for (const match of code.matchAll(
    /(['"`])((?:\.{1,2}\/)*[\w@.-]+(?:\/[\w@.-]+)+)\/?\1/g
  )) {
    const literal = match[2]
    const { imported, indexable } = referenceBefore(code, match.index)
    for (const candidate of [
      path.posix.normalize(literal),
      path.posix.join(path.posix.dirname(file), literal),
    ]) {
      // A directory resolves to its index only through an import, require.resolve or new URL;
      // a directory literal elsewhere is a path spec ('apps/mobile' in vercel-preview-inputs.mjs),
      // never a read of its index. Known gaps, where an index of a two-segment directory counts
      // as no read (a directory of three or more segments still names every file inside it):
      // a variable import; import.meta.resolve; createRequire(...)(dir); path.join or
      // path.resolve onto the directory; more than 20 characters, or an inline comment, between
      // the call and the literal; an index.tsx, index.mjs or index.cjs. No spec does any of
      // these today. An over-match only wakes an extra lane, the safe direction.
      const suffixes = ['', '.ts', '.tsx', '.js', '.mjs']
      if (indexable || !trackedDirs.has(candidate))
        suffixes.push('/index.ts', '/index.js')
      const withExtension = suffixes
        .map((suffix) => `${candidate}${suffix}`)
        .find((name) => trackedSet.has(name))
      if (withExtension) {
        named.add(withExtension)
        if (imported && CODE.test(withExtension) && !isTest(withExtension))
          modules.add(withExtension)
      } else if (trackedDirs.has(candidate) && candidate.split('/').length >= 3)
        for (const inside of tracked)
          if (inside.startsWith(`${candidate}/`)) named.add(inside)
    }
  }
  // A workspace package import reads that workspace; any path inside it stands for it.
  for (const [, name] of code.matchAll(/['"]@couture\/([\w-]+)/g))
    if (WORKSPACES[name]) named.add(`${WORKSPACES[name]}/package.json`)
  return [...named]
}

const CODE = /\.(m?[jt]sx?|cjs)$/
// Modules whose path literals are data they hand to other code: the lane map names every
// lane's inputs, and the flow-state helper passes Maestro flow paths to the CLI.
const NAMES_WITHOUT_READING = new Set([
  'scripts/ci/lanes.mjs',
  'scripts/lib/mobile-e2e-flow-state.mjs',
  // Its node:test suite runs it on a throwaway repository; the repository scan itself runs in
  // the typecheck job, which the census-wakes-typecheck test below holds to every tree it reads.
  'scripts/ci/synthetic-account-census.mjs',
])

/**
 * Files a test reads: what it names, then what each source module it names goes on to name, so
 * a path read through a helper the test imports counts as read by the test.
 */
function filesRead(file) {
  const read = new Set()
  const seen = new Set([file])
  const queue = [file]
  while (queue.length > 0) {
    const current = queue.shift()
    const modules = new Set()
    const source = readFileSync(path.join(root, current), 'utf8')
    for (const named of filesNamed(source, current, modules)) read.add(named)
    for (const module of modules)
      if (!seen.has(module) && !NAMES_WITHOUT_READING.has(module)) {
        seen.add(module)
        queue.push(module)
      }
  }
  return [...read]
}

test('a directory literal reads its index only when imported or resolved', () => {
  // vercel-preview-inputs.mjs lists 'apps/mobile' as a path spec; apps/mobile/index.ts exists.
  assert.ok(
    !filesNamed("const outside = ['apps/mobile']", 'scripts/x.mjs').includes(
      'apps/mobile/index.ts'
    )
  )
  // A two-segment directory names no file inside it, so only the index rule can find these.
  for (const reference of [
    "import mobile from '../../apps/mobile'",
    "require.resolve('../../apps/mobile')",
    "new URL('../../apps/mobile', import.meta.url)",
  ])
    assert.ok(
      filesNamed(reference, 'scripts/ci/x.mjs').includes('apps/mobile/index.ts'),
      reference
    )
  assert.ok(
    filesNamed(
      "import { withHeadlessJsTimers } from '../../modules/headless-js-timers'",
      'apps/mobile/src/lib/background-task.ts'
    ).includes('apps/mobile/modules/headless-js-timers/index.ts')
  )
})

test('the read guard follows imports to the files an imported module reads', () => {
  // db-reset-policy.spec.ts names no web file; it imports playwright/config/environments.ts,
  // which imports apps/web/git-metadata.ts.
  const spec = 'playwright/support/helpers/db-reset-policy.spec.ts'
  const direct = filesNamed(readFileSync(path.join(root, spec), 'utf8'), spec)
  assert.ok(!direct.includes('apps/web/git-metadata.ts'))
  assert.ok(filesRead(spec).includes('apps/web/git-metadata.ts'))
  // probe-community-preview.mjs names the corpus directory the spec reads through it.
  assert.ok(
    filesRead('playwright/support/helpers/probe-community-preview.spec.ts').includes(
      'apps/api/test/fixtures/community-moderation/v1/manifest.json'
    )
  )
})

const mobilewrightLaneTest = 'scripts/ci/mobilewright-lane.test.mjs'

// Paths a test names only as sample input to the code it tests.
const NOT_READ = [
  ['apps/api/integration/vercel-storage.spec.ts', 'apps/web/src/app/page.tsx'],
  ['apps/api/integration/vercel-storage.spec.ts', 'packages/k6-utils/src/index.ts'],
  ['scripts/ci/share-card-paths.test.mjs', 'playwright/tests/moderation-history.spec.ts'],
  [
    'scripts/ci/share-card-paths.test.mjs',
    '_bmad-output/test-artifacts/ci-cd-pipeline.md',
  ],
  // needsSuite matches these example changes against the lane inputs.
  [mobilewrightLaneTest, 'mobilewright/tests/guest/guest-preview.spec.ts'],
  [mobilewrightLaneTest, 'mobilewright/coverage/pending/CC-10.9.json'],
  [mobilewrightLaneTest, 'mobilewright/coverage/accepted/CC-10.1.json'],
  [mobilewrightLaneTest, 'mobilewright/support/tests.test.mjs'],
  [mobilewrightLaneTest, 'mobilewright/README.md'],
  [mobilewrightLaneTest, 'mobilewright/fixtures/evidence.ts'],
  [mobilewrightLaneTest, 'mobilewright/package-lock.json'],
  [mobilewrightLaneTest, 'apps/mobile/app/index.tsx'],
  [mobilewrightLaneTest, 'apps/api/src/main.ts'],
  [mobilewrightLaneTest, 'packages/db/prisma/schema.prisma'],
  [mobilewrightLaneTest, 'supabase/migrations/20260101000000_x.sql'],
  [mobilewrightLaneTest, 'apps/web/src/app/page.tsx'],
]

// The Mobilewright workflow test above checks that each input triggers the plan job
// and that test:mobilewright:unit runs the corresponding check.
const READ_IN_ITS_OWN_WORKFLOW = [
  [
    'scripts/ci/maestro-dispatch-only.test.mjs',
    'mobilewright/package.json',
    'node scripts/ci/maestro-dispatch-only.mjs',
  ],
  ['scripts/ci/standalone-app.test.mjs', 'mobilewright/ci.sh'],
  [mobilewrightLaneTest, 'mobilewright/support/sign-in-result.mjs'],
  [mobilewrightLaneTest, 'mobilewright/support/tests.mjs'],
  [mobilewrightLaneTest, 'playwright/scripts/burn-in-changed.ts'],
  // It starts from these two to find every script the share specs import.
  [mobilewrightLaneTest, 'mobilewright/native/evidence.mjs'],
  [mobilewrightLaneTest, 'mobilewright/tests/share/share-card-export.spec.ts'],
  ['scripts/ci/mobilewright-ios.test.mjs', 'mobilewright/run.mjs'],
  ['scripts/ci/mobilewright-ios.test.mjs', 'mobilewright/support/owned.mjs'],
  ['scripts/ci/mobilewright-ios.test.mjs', 'mobilewright/support/public-text.mjs'],
  ['scripts/ci/mobilewright-ios.test.mjs', 'mobilewright/tests/ios/fill.spec.ts'],
]

test('every repository file a test or a module it imports names wakes the lanes that run that test', () => {
  const misses = []
  // This file names repository paths only as sample input to the lane map.
  for (const file of tracked
    .filter(isTest)
    .filter((name) => name !== 'scripts/ci/lanes.test.mjs')) {
    const runners = runnersOf(file)
    if (runners.length === 0) continue
    for (const read of filesRead(file)) {
      if (
        [...NOT_READ, ...READ_IN_ITS_OWN_WORKFLOW].some(
          ([test, sample]) => test === file && sample === read
        )
      )
        continue
      const woken = classify(read, inputs).lanes
      const missing = runners.filter((id) => !woken.includes(id))
      if (missing.length > 0)
        misses.push(`${file} reads ${read}; ${missing.join(', ')} must wake`)
    }
  }
  assert.deepEqual(misses, [])
})

test('DOC_INPUTS names only files that exist and lanes that exist', () => {
  for (const [file, lanes] of Object.entries(DOC_INPUTS)) {
    assert.ok(tracked.includes(file), file)
    for (const id of lanes) assert.ok(id in LANES, `${file}: ${id}`)
  }
})

const BASE = 'b'.repeat(40)
const HEAD = 'a'.repeat(40)
const OTHER = 'c'.repeat(40)
const EVENT = { pull_request: { number: 7, base: { sha: BASE }, head: { sha: HEAD } } }
const COMPARE = `/repos/owner/repo/compare/${BASE}...${HEAD}`

/** Runs the plan job for EVENT against a mocked API; returns the plan, outputs and requests. */
async function planJob(
  respond,
  { event = EVENT, eventName = 'pull_request', root: planRoot = root, workflow } = {}
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lanes-'))
  const eventPath = path.join(dir, 'event.json')
  writeFileSync(eventPath, JSON.stringify(event))
  const env = {
    GITHUB_EVENT_NAME: eventName,
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_TOKEN: 'token',
    GITHUB_OUTPUT: path.join(dir, 'output'),
    GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
    ...(workflow ? { LANES_WORKFLOW: workflow } : {}),
  }
  const requested = []
  const fetchImpl = async (url) => {
    requested.push(url)
    return (await respond(url)) ?? Response.json([])
  }
  const plan = await main({ env, root: planRoot, fetchImpl })
  const output = readFileSync(env.GITHUB_OUTPUT, 'utf8')
  return {
    plan,
    output,
    written: JSON.parse(output.match(/^plan=(.*)$/m)[1]),
    summaryText: readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'),
    requested,
  }
}
const compared = (files) => Response.json({ files })
const everyLaneRuns = (plan) => Object.values(plan).every((lane) => lane.run)

test('only an explicit wardrobe proof dispatch narrows the standard PR checks workflow', async () => {
  const respond = () => assert.fail('Manual dispatch does not fetch PR files')
  const options = {
    eventName: 'workflow_dispatch',
    workflow: 'pr-checks.yml',
    event: { inputs: { wardrobe_linux_proof: 'true' } },
  }
  const focused = await planJob(respond, options)
  assert.deepEqual(
    Object.keys(focused.written).filter((lane) => focused.written[lane]),
    ['garment-tagging-model']
  )
  assert.match(focused.output, /^coverage_shards=\[\]$/m)

  const standard = await planJob(respond, { ...options, event: { inputs: {} } })
  assert.ok(everyLaneRuns(standard.plan))
  const other = await planJob(respond, { ...options, workflow: 'contract-testing.yml' })
  assert.ok(everyLaneRuns(other.plan))
})

test('the plan job writes one output per lane and a summary from the event commits', async () => {
  const { plan, output, written, summaryText, requested } = await planJob(
    (url) => {
      if (url.includes('/labels')) return Response.json([{ name: 'documentation' }])
      if (url.includes(COMPARE))
        return compared([
          { filename: 'apps/mobile/app/index.tsx' },
          { filename: 'docs/new.md', previous_filename: 'docs/old.md' },
        ])
    },
    { workflow: 'pr-share-card-native.yml' }
  )
  assert.equal(plan['share-card'].run, true)
  assert.equal(plan['web-e2e'].run, false)
  assert.deepEqual(Object.keys(written), allLanes)
  assert.equal(written['share-card'], true)
  assert.equal(written['web-e2e'], false)
  // The year-ahead job reruns analytics-routes.spec.ts, which reads mobile sources.
  assert.equal(written['year-ahead'], true)
  // packages/api-client's analytics-routes.spec.ts reads mobile sources, so the other shard runs.
  assert.deepEqual(JSON.parse(output.match(/^coverage_shards=(.*)$/m)[1]), [
    'mobile',
    'other',
  ])
  assert.match(
    summaryText,
    /Share-card browser acceptance \| pr-share-card-native\.yml \| runs/
  )
  assert.doesNotMatch(
    summaryText,
    /pr-checks\.yml/,
    'the summary keeps to the workflow named'
  )
  assert.ok(requested.some((url) => url.includes(COMPARE)))
})

// The event's base and head commits are fixed; the pull request's files and head move with each
// push. A rerun of commit A after a push of B, or a force-push from B back to A while the
// plan reads, must still plan A from A's own diff.
test('the plan reads the diff between the event base and head commits', async () => {
  for (const head of [HEAD, OTHER, null]) {
    const { plan, requested } = await planJob((url) => {
      if (url.includes('/labels')) return Response.json([])
      if (url.includes(COMPARE))
        return compared([{ filename: 'apps/web/src/app/page.tsx' }])
      if (url.includes('/pulls/7/files'))
        return Response.json([{ filename: 'docs/guide.md' }])
      if (url.endsWith('/pulls/7'))
        return head
          ? Response.json({ head: { sha: head } })
          : new Response('', { status: 503 })
    })
    assert.equal(plan['web-e2e'].run, true, `PR head now ${head}`)
    assert.equal(plan['coverage-mobile'].run, false, `PR head now ${head}`)
    assert.ok(!requested.some((url) => /\/pulls\/7(\/files)?(\?|$)/.test(url)))
  }
})

test('any failed, partial or unbound read runs every lane', async () => {
  const cases = {
    'the comparison fails': (url) =>
      url.includes(COMPARE) ? new Response('', { status: 503 }) : Response.json([]),
    'the comparison is not JSON': (url) =>
      url.includes(COMPARE) ? new Response('<html>') : Response.json([]),
    'the comparison lists no files': (url) =>
      url.includes(COMPARE) ? Response.json({ status: 'identical' }) : Response.json([]),
  }
  for (const [name, respond] of Object.entries(cases)) {
    const { plan, written } = await planJob(respond)
    assert.ok(everyLaneRuns(plan), name)
    assert.ok(Object.values(written).every(Boolean), name)
  }
  const unbound = await planJob(() => compared([{ filename: 'docs/guide.md' }]), {
    event: { pull_request: { number: 7 } },
  })
  assert.ok(everyLaneRuns(unbound.plan), 'an event without its commits')
})

test('labels that fail on a later page, after the comparison resolved, run every lane', async () => {
  // The comparison answers first; only then does the second labels page fail, so the file list
  // was already in hand when the read failed.
  let comparisonResolved
  const resolved = new Promise((resolve) => (comparisonResolved = resolve))
  const order = []
  const { plan, written } = await planJob(async (url) => {
    if (url.includes(COMPARE)) {
      setTimeout(comparisonResolved, 0)
      order.push('comparison')
      return compared([{ filename: 'apps/mobile/app/index.tsx' }])
    }
    if (url.includes('/labels')) {
      await resolved
      const page = Number(new URL(url).searchParams.get('page') ?? '1')
      order.push(`labels ${page}`)
      if (page === 1)
        return Response.json(
          Array.from({ length: 100 }, (_, i) => ({ name: `label-${i}` }))
        )
      return new Response('', { status: 502 })
    }
  })
  assert.deepEqual(order, ['comparison', 'labels 1', 'labels 2'])
  assert.ok(everyLaneRuns(plan))
  assert.ok(allLanes.every((id) => written[id] === true))
})

test("the comparison's 300-file limit runs every lane and 299 files still plan", async () => {
  assert.equal(COMPARE_FILES_CAP, 300)
  const entries = (count) => [
    { filename: 'apps/mobile/app/index.tsx' },
    ...Array.from({ length: count - 1 }, (_, i) => ({ filename: `docs/${i}.md` })),
  ]
  const respond = (count) => (url) =>
    url.includes(COMPARE) ? compared(entries(count)) : undefined
  const below = await planJob(respond(299))
  assert.equal(below.written['share-card'], true)
  assert.equal(below.written['web-e2e'], false)
  const at = await planJob(respond(300))
  assert.ok(allLanes.every((id) => at.written[id] === true))
  assert.match(at.plan['web-e2e'].reason, /300-file limit/)
})

test('a rename wakes the lanes of both paths and a removed file wakes its own', async () => {
  const running = async (entry) => {
    const { written } = await planJob((url) =>
      url.includes(COMPARE) ? compared([entry]) : undefined
    )
    return allLanes.filter((id) => written[id])
  }
  const web = [
    'typecheck',
    'lighthouse',
    'coverage-other',
    'year-ahead',
    'web-e2e',
    'preview',
    'share-card',
  ]
  const mobile = [
    'typecheck',
    'coverage-mobile',
    'playwright-unit',
    'share-card',
    'revenuecat-bundle',
    'mobilewright',
  ]
  const lanes = (...sets) => allLanes.filter((id) => sets.some((set) => set.includes(id)))
  // Web source moved under docs: the destination wakes nothing, the source wakes web.
  assert.deepEqual(
    await running({
      status: 'renamed',
      filename: 'docs/page.tsx',
      previous_filename: 'apps/web/src/app/page.tsx',
    }),
    lanes(web)
  )
  // Mobile source moved into web: both apps' lanes run, and the API's do not.
  assert.deepEqual(
    await running({
      status: 'renamed',
      filename: 'apps/web/src/app/moved.tsx',
      previous_filename: 'apps/mobile/app/moved.tsx',
    }),
    lanes(web, mobile)
  )
  assert.deepEqual(
    await running({ status: 'removed', filename: 'apps/web/src/app/page.tsx' }),
    lanes(web)
  )
  assert.deepEqual(
    await running({
      status: 'renamed',
      filename: 'docs/new.md',
      previous_filename: 'docs/old.md',
    }),
    []
  )
})

test('the label is read from every page, so ALL-LANES past the first hundred still counts', async () => {
  const { plan } = await planJob((url) => {
    if (url.includes('/labels')) {
      const page = Number(new URL(url).searchParams.get('page') ?? '1')
      if (page === 1)
        return Response.json(
          Array.from({ length: 100 }, (_, i) => ({ name: `label-${i}` }))
        )
      if (page === 2) return Response.json([{ name: ALL_LANES_LABEL }])
      return Response.json([])
    }
    if (url.includes(COMPARE)) return compared([{ filename: 'docs/guide.md' }])
  })
  assert.ok(everyLaneRuns(plan))
})

test('a plan that fails to compute runs every lane and still writes its outputs', async () => {
  // A broken workspace manifest must not fail the lanes job, which would skip every gated job.
  const broken = mkdtempSync(path.join(os.tmpdir(), 'lanes-broken-'))
  const { plan, written } = await planJob(
    (url) =>
      url.includes(COMPARE) ? compared([{ filename: 'docs/guide.md' }]) : undefined,
    { root: broken }
  )
  assert.ok(everyLaneRuns(plan))
  assert.match(plan['share-card'].reason, /could not be computed/)
  assert.ok(Object.values(written).every(Boolean))
})

test('every tree the synthetic account census reads wakes the typecheck job that runs it', () => {
  const workflow = readFileSync(
    path.join(root, '.github/workflows/pr-checks.yml'),
    'utf8'
  )
  const typecheckJob = workflow.slice(
    workflow.indexOf('\n  typecheck:\n'),
    workflow.indexOf('\n  lint:\n')
  )
  assert.match(typecheckJob, /run: node scripts\/ci\/synthetic-account-census\.mjs/)
  const scanned = [
    ...censusFiles(root),
    ...tracked.filter((file) => file.startsWith('packages/db/prisma/seeds/')),
  ]
  for (const prefix of CENSUS_ROOTS)
    assert.ok(
      scanned.some((file) => file.startsWith(prefix)),
      `nothing scanned under ${prefix}`
    )
  const asleep = scanned.filter(
    (file) => !classify(file, inputs).lanes.includes('typecheck')
  )
  assert.deepEqual(asleep, [], 'these census inputs do not wake the typecheck job')
})
