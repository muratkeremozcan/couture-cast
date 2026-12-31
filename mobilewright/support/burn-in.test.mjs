// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// The burn-in from the changed files to the verdict, with real Playwright shards and no device: a
// small git repository, the library's own selection, and the lane's plan and finish rules.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { planProblems, reportOf } from '../../scripts/ci/mobilewright-lane.mjs'
import { planChange, planGroups } from '../../scripts/ci/mobilewright-plan.mjs'
import { publicLine } from './public-report.mjs'
import { failuresIn, listTests, selectTests, testsIn, verifyReport } from './tests.mjs'

const framework = path.resolve(import.meta.dirname, '..')

// A git hook that starts this suite names its own repository in these.
for (const name of Object.keys(process.env))
  if (name.startsWith('GIT_')) delete process.env[name]

const spec = (body) =>
  `import { test } from '@playwright/test'
   import '../support/shared'
   ${body}
`
/**
 * Fails one time in three. A real one does so by chance, and five repeats then miss it in 13 of
 * 100 runs. This one counts its repeats, so the third of five always fails.
 */
const FLAKY = spec(`test('flaky', async ({}, { repeatEachIndex }) => {
  await test.step('save the change', () => {
    if (repeatEachIndex % 3 === 2) throw new Error('planted_failure')
  })
})`)

/** A repository whose `main` has two specs that share a file, and a branch that changed `files`. */
function repository(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mw-burn-in-')))
  t.after(() => fs.rmSync(root, { recursive: true }))
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), text)
  }
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-C', root, ...args],
      { encoding: 'utf8' }
    ).trim()
  const commit = () => {
    git('add', '.')
    git('commit', '--quiet', '--no-verify', '-m', 'planted')
  }
  write(
    '.github/workflows/mobilewright.yml',
    fs.readFileSync(path.join(framework, '../.github/workflows/mobilewright.yml'), 'utf8')
  )
  write('.gitignore', 'node_modules\nresults\n')
  write('mobilewright/package.json', '{ "type": "module" }')
  write(
    'mobilewright/mobilewright.config.ts',
    `export default {
       testDir: './tests',
       outputDir: '../results',
       workers: 1,
       projects: [
         { name: 'android', testIgnore: ['visual/**', 'share/**', 'ios/**'] },
         { name: 'visual', testMatch: 'visual/**/*.spec.ts' },
         { name: 'share', testMatch: 'share/**/*.spec.ts' },
         { name: 'ios', testIgnore: ['visual/**', 'share/**'] },
       ],
     }`
  )
  write('mobilewright/support/shared.ts', 'export const shared = 1\n')
  for (const name of ['steady', 'other'])
    write(`mobilewright/tests/${name}.spec.ts`, spec(`test('${name}', () => {})`))
  fs.symlinkSync(
    path.join(framework, 'node_modules'),
    path.join(root, 'mobilewright/node_modules')
  )
  git('init', '--quiet', '--initial-branch=main')
  commit()
  const base = git('rev-parse', 'HEAD')
  for (const [name, text] of Object.entries(files)) write(name, text)
  commit()
  return { root, base, folder: path.join(root, 'mobilewright') }
}

async function planOf({ root, base, folder }) {
  const wanted = await planChange(base, root)
  return { wanted, groups: planGroups(wanted, (args) => listTests(folder, args)) }
}

/** What one emulator job uploads: run.mjs's selection, Playwright's report and the public line. */
function runJob({ root, folder }, job) {
  const args = job.args.split('\n')
  const file = path.join(root, `results-${job.id}.json`)
  const selected = selectTests(folder, args)
  spawnSync(
    path.join(framework, 'node_modules/.bin/playwright'),
    ['test', '--config=mobilewright.config.ts', ...args, '--reporter=json'],
    {
      cwd: folder,
      timeout: 30_000,
      env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: file },
    }
  )
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  let error
  try {
    verifyReport(parsed, selected)
  } catch (failure) {
    error = failure.message
  }
  const { line } = publicLine(
    {
      platform: 'android',
      testArgs: args,
      steps: [],
      signIns: [],
      failures: failuresIn(parsed),
      ran: testsIn(parsed),
      passed: !error,
      error,
      cleanup: true,
    },
    undefined
  )
  return JSON.parse(line)
}

function runAll(repo, groups) {
  const jobs = groups.flatMap((group) => group.jobs)
  const results = new Map(jobs.map((job) => [job.id, runJob(repo, job)]))
  const red = [...results.values()].some(({ passed }) => !passed)
  return {
    results,
    problems: planProblems(groups, results, {
      appResult: 'success',
      planResult: 'success',
      deviceResult: red ? 'failure' : 'success',
      exactlyOnce: 'ok',
    }),
  }
}

test('a changed spec that fails one time in three turns the burn-in red', async (t) => {
  const repo = repository(t, { 'mobilewright/tests/steady.spec.ts': FLAKY })
  const { wanted, groups } = await planOf(repo)
  assert.deepEqual(wanted, {
    suite: false,
    burnIn: ['/tests/steady\\.spec\\.ts$'],
  })
  assert.deepEqual(
    groups.map(({ label, tests, jobs }) => [label, tests.length, jobs.length]),
    [['Android burn-in', 5, 5]]
  )
  assert.equal(
    groups[0].jobs[2].args,
    [
      '--project=android',
      '/tests/steady\\.spec\\.ts$',
      '--repeat-each=5',
      '--retries=0',
      '--shard=3/5',
    ].join('\n')
  )
  const { results, problems } = runAll(repo, groups)
  assert.deepEqual(
    [...results.values()].map(({ passed }) => passed),
    [true, true, false, true, true]
  )
  assert.deepEqual(problems, [
    'the emulator jobs ended with failure',
    'Android burn-in, shard 3 of 5: tests_failed: Error: planted_failure',
  ])
  assert.match(
    reportOf(groups, results, problems, 'https://example.test/run'),
    /^\| steady\.spec\.ts:3 flaky \(Android burn-in, failed 1 of 5 runs\) \| save the change \| Error: planted\\_failure \| \[run\]/m
  )
})

test('a changed spec and a changed shared file run the burn-in and the whole suite', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/steady.spec.ts': spec("test('steady, changed', () => {})"),
    'mobilewright/support/shared.ts': 'export const shared = 2\n',
  })
  const { groups } = await planOf(repo)
  assert.deepEqual(
    groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [
      ['Android burn-in', Array(5).fill('steady, changed')],
      ['Android specs', ['other', 'steady, changed']],
    ]
  )
})

test('changed specs burn in whatever characters their names hold, and no others', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/a+b.spec.ts': spec("test('plus', () => {})"),
    'mobilewright/tests/(tabs) [id].spec.ts': spec("test('brackets', () => {})"),
    'mobilewright/tests/her.spec.ts': spec("test('her', () => {})"),
  })
  const { groups } = await planOf(repo)
  // `her.spec.ts` ends the name of `other.spec.ts`, which did not change.
  assert.deepEqual(
    groups.map(({ label, tests }) => [
      label,
      tests.length,
      [...new Set(tests.map(({ title }) => title))].sort(),
    ]),
    [['Android burn-in', 15, ['brackets', 'her', 'plus']]]
  )
  assert.deepEqual(runAll(repo, groups).problems, [])
})

test('a sound new spec passes five times, and the others stay out', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/new.spec.ts': spec("test('new', () => {})"),
    'mobilewright/README.md': 'New words.\n',
  })
  const { groups } = await planOf(repo)
  assert.deepEqual(
    groups.map(({ label, tests }) => [
      label,
      [...new Set(tests.map(({ title }) => title))],
    ]),
    [['Android burn-in', ['new']]]
  )
  assert.equal(groups[0].tests.length, 5)
  assert.deepEqual(runAll(repo, groups).problems, [])
})

test('a changed shared file runs the whole suite once and burns nothing in', async (t) => {
  const repo = repository(t, {
    'mobilewright/support/shared.ts': 'export const shared = 2\n',
  })
  const { wanted, groups } = await planOf(repo)
  assert.deepEqual(wanted, { suite: true })
  assert.deepEqual(
    groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [['Android specs', ['other', 'steady']]]
  )
  assert.deepEqual(runAll(repo, groups).problems, [])
})

test('a changed visual spec burns in with the visual project', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/visual/home.spec.ts': spec("test('home', () => {})").replace(
      '../support',
      '../../support'
    ),
  })
  const { groups } = await planOf(repo)
  assert.deepEqual(
    groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [['Visual burn-in', Array(5).fill('home')]]
  )
})

test('a changed app file runs the whole suite once, and with a changed spec runs both', async (t) => {
  const appOnly = repository(t, {
    'apps/mobile/src/screens/home.tsx': 'export const home = true\n',
  })
  const first = await planOf(appOnly)
  assert.deepEqual(first.wanted, { suite: true })
  assert.deepEqual(
    first.groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [['Android specs', ['other', 'steady']]]
  )

  const both = repository(t, {
    'apps/mobile/src/screens/home.tsx': 'export const home = true\n',
    'mobilewright/tests/steady.spec.ts': spec("test('steady', () => { /* changed */ })"),
  })
  const second = await planOf(both)
  assert.deepEqual(second.wanted, {
    suite: true,
    burnIn: ['/tests/steady\\.spec\\.ts$'],
  })
  assert.deepEqual(
    second.groups.map(({ label, tests }) => [label, tests.length]),
    [
      ['Android burn-in', 5],
      ['Android specs', 2],
    ]
  )
})

test('a changed share spec burns in with the share project', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/share/card.spec.ts': spec("test('card', () => {})").replace(
      '../support',
      '../../support'
    ),
  })
  const { wanted, groups } = await planOf(repo)
  assert.equal(wanted.suite, false)
  assert.deepEqual(
    groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [['Share burn-in', Array(5).fill('card')]]
  )
  assert.deepEqual(runAll(repo, groups).problems, [])
})

test('the whole suite of this repository plans every Android spec in one project', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-suite-'))
  t.after(() => fs.rmSync(folder, { recursive: true }))
  const { status, stderr } = spawnSync(
    process.execPath,
    ['scripts/ci/mobilewright-plan.mjs'],
    {
      cwd: path.join(framework, '..'),
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        MW_LANE_OUTPUT: folder,
        GITHUB_OUTPUT: '',
        BASE: '',
        SPECS: '',
        REPEAT: '',
        RUNNERS: '',
        SIGN_INS: '',
      },
    }
  )
  assert.equal(status, 0, stderr)
  const groups = JSON.parse(fs.readFileSync(path.join(folder, 'plan.json'), 'utf8'))
  // Once for each group, so a spec that two projects take shows up twice.
  const planned = groups.flatMap(({ tests }) => [
    ...new Set(tests.map(({ file }) => file)),
  ])
  // ios/ belongs to the iOS workflow.
  const specs = fs
    .readdirSync(path.join(framework, 'tests'), { recursive: true })
    .filter((file) => file.endsWith('.spec.ts') && !file.startsWith(`ios${path.sep}`))
  assert.deepEqual(planned.sort(), specs.sort())
})

test('a changed iOS-only spec falls back to the Android suite', async (t) => {
  const repo = repository(t, {
    'mobilewright/tests/ios/fill.spec.ts': spec("test('fill', () => {})").replace(
      '../support',
      '../../support'
    ),
  })
  const { wanted, groups } = await planOf(repo)
  assert.deepEqual(wanted, { suite: true })
  assert.deepEqual(
    groups.map(({ label, tests }) => [label, tests.map(({ title }) => title)]),
    [['Android specs', ['other', 'steady']]]
  )
  assert.deepEqual(runAll(repo, groups).problems, [])
})

test('the plan command writes the plan and hands its jobs to the matrix', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-plan-'))
  t.after(() => fs.rmSync(folder, { recursive: true }))
  const output = path.join(folder, 'github-output.txt')
  const { status, stderr } = spawnSync(
    process.execPath,
    ['scripts/ci/mobilewright-plan.mjs'],
    {
      cwd: path.join(framework, '..'),
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        MW_LANE_OUTPUT: folder,
        GITHUB_OUTPUT: output,
        BASE: '',
        SPECS: 'navigation/sanity.spec.ts',
        REPEAT: '2',
        RUNNERS: '2',
      },
    }
  )
  assert.equal(status, 0, stderr)
  const [group] = JSON.parse(fs.readFileSync(path.join(folder, 'plan.json'), 'utf8'))
  assert.equal(group.tests.length, 2)
  assert.equal(group.jobs.length, 2)
  assert.equal(fs.readFileSync(output, 'utf8'), `jobs=${JSON.stringify(group.jobs)}\n`)
})
