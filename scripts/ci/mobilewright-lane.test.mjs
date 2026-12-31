// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
// The rules of the lane without a device or a browser. mobilewright/support/burn-in.test.mjs runs
// real Playwright shards through them.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  SHARE_RECEIVER_GRADLE_TASK,
  SHARE_RECEIVER_PACKAGE,
  SHARE_RECEIVER_PROJECT,
} from '../lib/story69-share-sheet.mjs'
import { GRADLE_WRITERS } from './cache-families.mjs'
import {
  appTiming,
  planProblems,
  postComment,
  readPendingCoverage,
  readResults,
  reportOf,
  shardTiming,
} from './mobilewright-lane.mjs'
import { SUITE_SHARDS, needsSuite, planGroups } from './mobilewright-plan.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const workflow = parse(
  fs.readFileSync(path.join(root, '.github/workflows/mobilewright.yml'), 'utf8')
)

/** Lists this many tests of each project for every selection, repeats included. */
const listing =
  (count, { visual = 0, share = 0 } = {}) =>
  (args) => {
    const repeats = Number(/--repeat-each=(\d+)/.exec(args.join(' '))?.[1] ?? 1)
    const project = args[0].slice('--project='.length)
    const own = { android: count, visual, share }[project]
    return Array.from({ length: own * repeats }, (_, index) => ({
      id: `${project}-${index}`,
      file: `area/${index % own}.spec.ts`,
      title: `test ${index % own}`,
    }))
  }
const shape = (groups) =>
  groups.map(({ label, tests, jobs }) => [label, tests.length, jobs.length])

describe('the plan', () => {
  test('runs the whole suite on six emulators, and no visual job without a visual spec', () => {
    const [suite, ...others] = planGroups({}, listing(13))
    assert.deepEqual(others, [])
    assert.equal(suite.jobs.length, SUITE_SHARDS)
    assert.deepEqual(suite.jobs[1], {
      id: 'android-specs-2',
      name: 'Android specs, shard 2 of 6',
      profile: 'pixel_6',
      api: 36,
      target: 'google_apis_playstore',
      history: 'mobilewright-android',
      args: '--project=android\n--shard=2/6',
    })
  })

  // A port story adds its tests and leaves the lane alone.
  test('takes more emulators when the suite outgrows ten tests on each', () => {
    const shards = (android, visual) =>
      planGroups({}, listing(android, { visual })).map(({ jobs }) => jobs.length)
    assert.deepEqual(shards(60, 10), [6, 1])
    assert.deepEqual(shards(61, 11), [7, 2])
  })

  test('runs visual specs on the API 34 small phone with their own history', () => {
    const [, visual] = planGroups({}, listing(13, { visual: 9 }))
    assert.deepEqual(visual.jobs, [
      {
        id: 'visual-specs-1',
        name: 'Visual specs',
        profile: 'small_phone',
        api: 34,
        target: 'google_apis',
        history: 'mobilewright-visual',
        args: '--project=visual\n--shard=1/1',
      },
    ])
  })

  test('runs share specs on a rooted API 36 Pixel that gets the receiver app', () => {
    const [, share] = planGroups({}, listing(13, { share: 3 }))
    assert.deepEqual(share.jobs, [
      {
        id: 'share-specs-1',
        name: 'Share specs',
        profile: 'pixel_6',
        api: 36,
        // Only root reads the cache of a Release app, and a Play image has none.
        target: 'google_apis',
        history: 'mobilewright-share',
        receiver: true,
        args: '--project=share\n--shard=1/1',
      },
    ])
  })

  const burnIn = ['/tests/area/0\\.spec\\.ts$']
  for (const [title, wanted, list, expected] of [
    [
      'one changed test on five emulators',
      { burnIn, suite: false },
      listing(1),
      [['Android burn-in', 5, 5]],
    ],
    [
      'ten runs on each emulator',
      { burnIn, suite: false },
      listing(16),
      [['Android burn-in', 80, 8]],
    ],
    [
      'a changed spec and a changed fixture',
      { burnIn, suite: true },
      listing(2),
      [
        ['Android burn-in', 10, 5],
        ['Android specs', 2, 2],
      ],
    ],
    [
      'a changed visual spec on its own phones',
      { burnIn, suite: false },
      listing(0, { visual: 1 }),
      [['Visual burn-in', 5, 5]],
    ],
    [
      'a changed share spec on its own phones',
      { burnIn, suite: false },
      listing(0, { share: 3 }),
      [['Share burn-in', 15, 5]],
    ],
    [
      'the whole suite with every project that has a spec',
      {},
      listing(13, { visual: 1, share: 3 }),
      [
        ['Android specs', 13, 6],
        ['Visual specs', 1, 1],
        ['Share specs', 3, 1],
      ],
    ],
    [
      'a chosen spec',
      { specs: 'area', repeat: 20 },
      listing(1),
      [['Android chosen specs', 20, 2]],
    ],
    [
      'a chosen spec on twenty emulators',
      { specs: 'area', repeat: 20, runners: 20 },
      listing(2),
      [['Android chosen specs', 40, 20]],
    ],
    ['300 sign-ins', { signIns: 15 }, listing(1), [['Android sign-ins', 300, 20]]],
    [
      'forty changed tests on the most emulators one run takes',
      { burnIn, suite: false },
      listing(40),
      [['Android burn-in', 200, 20]],
    ],
    [
      'fifty changed tests with the repeats that fit',
      { burnIn, suite: false },
      listing(50),
      [['Android burn-in with 4 of 5 repeats', 200, 20]],
    ],
    [
      'a suite that outgrew six emulators, and the repeats that fit beside it',
      { burnIn, suite: true },
      listing(70),
      [
        ['Android burn-in with 1 of 5 repeats', 70, 7],
        ['Android specs', 70, 7],
      ],
    ],
    [
      'fifty changed tests beside the suite with fewer repeats',
      { burnIn, suite: true },
      listing(50, { visual: 5 }),
      [
        ['Android burn-in with 2 of 5 repeats', 100, 10],
        ['Visual burn-in with 2 of 5 repeats', 10, 2],
        ['Android specs', 50, 6],
        ['Visual specs', 5, 1],
      ],
    ],
  ])
    test(`covers ${title}`, () => {
      assert.deepEqual(shape(planGroups(wanted, list)), expected)
    })

  for (const [title, wanted, list, error] of [
    ['a filter that selects nothing', { specs: 'nothing' }, listing(0), /no test to run/],
    ['an option among the specs', { specs: 'a --retries=2' }, listing(1), /no options/],
    ['a repeat count that is no count', { repeat: Number('five') }, listing(1), /repeat/],
    ['no repeat at all', { repeat: 0 }, listing(1), /repeat/],
    [
      'a change too large for one repeat of each test',
      { burnIn, suite: true },
      listing(400, { visual: 120 }),
      /104 emulators, and one run takes 20/,
    ],
    [
      'more runners by hand than one run takes',
      { specs: 'area', repeat: 30, runners: 21 },
      listing(1),
      /21 emulators, and one run takes 20/,
    ],
  ])
    test(`refuses ${title}`, () => {
      assert.throws(() => planGroups(wanted, list), error)
    })
})

describe('a pull request runs the whole suite', () => {
  for (const [file, expected] of [
    ['mobilewright/tests/guest/guest-preview.spec.ts', false],
    ['mobilewright/coverage/pending/CC-10.9.json', false],
    ['mobilewright/coverage/accepted/CC-10.1.json', false],
    ['mobilewright/support/tests.test.mjs', false],
    ['mobilewright/README.md', false],
    ['apps/web/src/app/page.tsx', false],
    ['maestro/sanity.yaml', true],
    ['apps/mobile/app/index.tsx', true],
    ['apps/api/src/main.ts', true],
    ['packages/db/prisma/schema.prisma', true],
    ['supabase/migrations/20260101000000_x.sql', true],
    ['mobilewright/fixtures/evidence.ts', true],
    ['mobilewright/tests/guest/helper.ts', true],
    ['mobilewright/snapshots/home.png', true],
    ['mobilewright/package-lock.json', true],
    ['.github/workflows/mobilewright.yml', true],
    ['scripts/ci/standalone-app.mjs', true],
  ])
    test(`${expected ? 'for' : 'not for'} ${file}`, () => {
      assert.equal(needsSuite([file]), expected)
      assert.equal(needsSuite(['mobilewright/README.md', file]), expected)
    })
})

const tests = ['a', 'b', 'c'].map((id) => ({ id, file: `${id}.spec.ts`, title: id }))
const groups = () =>
  planGroups({}, (args) => (args[0] === '--project=android' ? tests : []))
const good = {
  appResult: 'success',
  planResult: 'success',
  deviceResult: 'success',
  exactlyOnce: 'ok',
}
const ranOne = (id) => ({
  passed: true,
  cleanup: true,
  ran: [{ id, status: 'expected' }],
})
const results = () =>
  new Map(tests.map(({ id }, at) => [`android-specs-${at + 1}`, ranOne(id)]))

/** The jobs of a run, as GitHub lists them. */
const minutes = (name, count, conclusion = 'success') => ({
  name,
  conclusion,
  started_at: '2026-12-30T10:00:00Z',
  completed_at: new Date(Date.UTC(2026, 11, 30, 10, count)).toISOString(),
})
const ranJobs = [
  { ...minutes('Lanes', 0), completed_at: '2026-12-30T10:00:30Z' },
  minutes('Android specs, shard 1 of 2', 12),
  minutes('Android specs, shard 2 of 2', 4, 'failure'),
  minutes('Changed screen text reaches the reused app', 9, 'skipped'),
  // GitHub gives a job that was cancelled in the queue an end and no start.
  { ...minutes('Android specs', 9, 'cancelled'), started_at: null },
  { ...minutes('Every Mobilewright test ran once', 9), completed_at: null },
]

describe('the finish job', () => {
  test('passes when every planned test ran once', () => {
    assert.deepEqual(planProblems(groups(), results(), good), [])
  })

  test('passes a shard that had no test when the others ran them all', () => {
    const all = results()
    all.get('android-specs-1').ran.push(...all.get('android-specs-2').ran.splice(0))
    assert.deepEqual(planProblems(groups(), all, good), [])
  })

  for (const [title, plant, problem] of [
    [
      'a shard record that is missing',
      ({ all }) => all.delete('android-specs-2'),
      'Android specs, shard 2 of 3 left no result',
    ],
    [
      'a test that ran in two shards',
      ({ all }) => all.get('android-specs-1').ran.push({ id: 'b', status: 'expected' }),
      '1 test ran more than once: b.spec.ts › b',
    ],
    ['an empty list', ({ plan }) => plan.splice(0), 'the plan holds no test'],
    [
      'an upload that failed after its tests passed',
      ({ all, jobs }) => {
        all.delete('android-specs-3')
        jobs.deviceResult = 'failure'
      },
      '1 test never ran: c.spec.ts › c',
    ],
    [
      'a test that was skipped',
      ({ all }) => (all.get('android-specs-1').ran[0].status = 'skipped'),
      '1 test never ran: a.spec.ts › a',
    ],
    [
      'a test nobody planned',
      ({ all }) => all.get('android-specs-1').ran.push({ id: 'x', status: 'expected' }),
      '1 test ran outside the plan',
    ],
    [
      'a leak after passed tests',
      ({ all }) =>
        Object.assign(all.get('android-specs-1'), {
          cleanup: false,
          error: 'member_leak',
        }),
      'Android specs, shard 1 of 3: member_leak',
    ],
    [
      'a job that was cancelled',
      ({ jobs }) => (jobs.deviceResult = 'cancelled'),
      'the emulator jobs ended with cancelled',
    ],
    [
      'an app job that failed',
      ({ jobs }) => (jobs.appResult = 'failure'),
      'the app job ended with failure',
    ],
    [
      'an empty app job result',
      ({ jobs }) => (jobs.appResult = ''),
      'the app job ended with nothing',
    ],
    [
      'a plan that failed',
      ({ jobs }) => (jobs.planResult = 'failure'),
      'the plan job ended with failure',
    ],
    [
      "a refusal by the balancing Action's own check",
      ({ jobs }) => (jobs.exactlyOnce = 'failed'),
      'playwright-smart-parallelization says "failed" about running each test exactly once',
    ],
    [
      'a balancing check that never ran',
      ({ jobs }) => (jobs.exactlyOnce = ''),
      'playwright-smart-parallelization says "nothing" about running each test exactly once',
    ],
  ])
    test(`refuses ${title}`, () => {
      const run = { plan: groups(), all: results(), jobs: { ...good } }
      plant(run)
      const problems = planProblems(run.plan, run.all, run.jobs)
      assert.ok(problems.includes(problem), problems.join('\n'))
    })

  /** The folder the finish job downloads, one folder for each artifact. */
  function download(t, artifacts) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-lane-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    for (const [name, files] of Object.entries(artifacts)) {
      fs.mkdirSync(path.join(folder, name))
      for (const [file, text] of Object.entries(files))
        fs.writeFileSync(path.join(folder, name, file), text)
    }
    return folder
  }
  const started = { 'started.txt': '' }
  const result = (report, evidence = '') => ({
    'attempts.jsonl': `{"an":"earlier run"}\n${JSON.stringify(report)}\n`,
    'evidence-url.txt': `${evidence}\n`,
  })

  test('reads the last line and the evidence link of every job', (t) => {
    const folder = download(t, {
      'mobilewright-start-android-specs-1-1': started,
      'mobilewright-result-android-specs-1-1': result({ passed: true }, 'https://logs/1'),
      'mobilewright-start-android-specs-2-1': started,
      'mobilewright-result-android-specs-2-1': { 'evidence-url.txt': '\n' },
      'mobilewright-plan-1': { 'plan.json': '[]' },
    })
    assert.deepEqual(
      [...readResults(folder, 1)],
      [['android-specs-1', { passed: true, attempt: 1, evidence: 'https://logs/1' }]]
    )
    assert.deepEqual([...readResults(path.join(folder, 'missing'), 1)], [])
  })

  for (const [title, planAttempt, artifacts, expected] of [
    [
      'keeps the result of a job that a partial rerun left out',
      1,
      { 'mobilewright-start-a-1-1': started, 'mobilewright-result-a-1-1': result({}) },
      [['a-1', 1]],
    ],
    [
      'takes the newest result, also past attempt nine',
      1,
      {
        'mobilewright-start-a-1-9': started,
        'mobilewright-result-a-1-9': result({}),
        'mobilewright-start-a-1-10': started,
        'mobilewright-result-a-1-10': result({}),
      },
      [['a-1', 10]],
    ],
    [
      'has none for a rerun job that started and died',
      1,
      { 'mobilewright-result-a-1-1': result({}), 'mobilewright-start-a-1-2': started },
      [],
    ],
    [
      'has none for a job that never started after a new plan',
      2,
      { 'mobilewright-start-a-1-1': started, 'mobilewright-result-a-1-1': result({}) },
      [],
    ],
  ])
    test(title, (t) => {
      const read = readResults(download(t, artifacts), planAttempt)
      assert.deepEqual(
        [...read].map(([id, { attempt }]) => [id, attempt]),
        expected
      )
    })

  /** Runs the command of the finish job over a download, as the workflow does. */
  function finish(t, artifacts, env = {}, gh = 'exit 1') {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-finish-'))
    t.after(() => fs.rmSync(output, { recursive: true }))
    const bin = path.join(output, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${gh}\n`, { mode: 0o755 })
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['scripts/ci/mobilewright-lane.mjs', 'finish'],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          PATH: bin,
          MW_LANE_OUTPUT: output,
          RESULTS: download(t, artifacts),
          APP_RESULT: 'success',
          PLAN_RESULT: 'success',
          PLAN_ATTEMPT: '1',
          DEVICE_RESULT: 'success',
          EXACTLY_ONCE: 'ok',
          GITHUB_RUN_ID: '77',
          GITHUB_RUN_ATTEMPT: '1',
          RUN_URL: 'https://example.test/run',
          ...env,
        },
      }
    )
    assert.equal(stderr, '')
    const report = fs.readFileSync(path.join(output, 'report.md'), 'utf8')
    assert.equal(stdout.trim(), report.trim())
    return { status, report, current: fs.readdirSync(path.join(output, 'results')) }
  }
  const planned = (attempt) => ({
    [`mobilewright-plan-${attempt}`]: { 'plan.json': JSON.stringify(groups()) },
  })
  const ran = (attempt, all = results()) =>
    Object.fromEntries(
      [...all].flatMap(([id, report]) => [
        [`mobilewright-start-${id}-${attempt}`, started],
        [`mobilewright-result-${id}-${attempt}`, result(report, 'https://logs/1')],
      ])
    )
  const failedOnce = () => {
    const all = results()
    Object.assign(all.get('android-specs-1'), {
      passed: false,
      error: 'tests_failed: no button',
      failures: [{ id: 'a', test: 'a.spec.ts:1 a', step: 'tap', reason: 'no button' }],
    })
    return all
  }

  test('exits green for a proven plan and hands on its results', (t) => {
    const { status, report, current } = finish(t, { ...planned(1), ...ran(1) })
    assert.equal(status, 0, report)
    assert.deepEqual(current, ['android-specs-1', 'android-specs-2', 'android-specs-3'])
  })

  test('exits red when the app job failed, whatever the shards say', (t) => {
    const { status, report } = finish(
      t,
      { ...planned(1), ...ran(1) },
      { APP_RESULT: 'failure' }
    )
    assert.equal(status, 1)
    assert.match(report, /^- the app job ended with failure$/m)
  })

  // The report must hold the minutes, and a GitHub outage must not turn a green run red.
  for (const [title, gh, line] of [
    [
      'the minutes of this run',
      `case "$*" in *"/runs/77/jobs?filter=latest"*) echo '${JSON.stringify([{ jobs: ranJobs }])}' ;; *) exit 1 ;; esac`,
      '- Job minutes: 16.5, slowest job 12.0',
    ],
    ['no answer', 'exit 1', '- Job minutes: GitHub did not give the job times'],
  ])
    test(`exits green when GitHub gives ${title}`, (t) => {
      const { status, report } = finish(t, { ...planned(1), ...ran(1) }, {}, gh)
      assert.equal(status, 0, report)
      assert.ok(report.includes(`\n${line}\n`), report)
      assert.match(report, /^- Pending coverage: \d+ root flows/m)
    })

  test('exits red for a shard without a result', (t) => {
    const artifacts = { ...planned(1), ...ran(1) }
    delete artifacts['mobilewright-result-android-specs-2-1']
    const { status, report } = finish(t, artifacts)
    assert.equal(status, 1)
    assert.match(report, /shard 2 of 3 left no result/)
  })

  test('names a rerun shard that died, and drops the failure of its first attempt', (t) => {
    const { status, report, current } = finish(
      t,
      {
        ...planned(1),
        ...ran(1, failedOnce()),
        'mobilewright-start-android-specs-1-2': started,
      },
      { DEVICE_RESULT: 'failure', GITHUB_RUN_ATTEMPT: '2' }
    )
    assert.equal(status, 1)
    assert.match(report, /^- the emulator jobs ended with failure$/m)
    assert.match(report, /^- Android specs, shard 1 of 3 left no result$/m)
    assert.doesNotMatch(report, /no button/)
    assert.deepEqual(current, ['android-specs-2', 'android-specs-3'])
  })

  test('says that a failure is from an earlier attempt when nothing newer exists', (t) => {
    const { status, report } = finish(
      t,
      { ...planned(1), ...ran(1, failedOnce()) },
      { DEVICE_RESULT: 'failure', GITHUB_RUN_ATTEMPT: '2' }
    )
    assert.equal(status, 1)
    assert.match(report, /^- Android specs, shard 1 of 3 failed in attempt 1 and left/m)
  })

  test('judges a full rerun without the results of the first attempt', (t) => {
    const { status, report, current } = finish(
      t,
      { ...planned(1), ...ran(1), ...planned(2) },
      { PLAN_ATTEMPT: '2', DEVICE_RESULT: 'failure', GITHUB_RUN_ATTEMPT: '2' }
    )
    assert.equal(status, 1)
    for (const shard of [1, 2, 3])
      assert.match(report, new RegExp(`shard ${shard} of 3 left no result`))
    assert.deepEqual(current, [])
  })

  test('does not fall back to the plan of the first attempt', (t) => {
    const { status, report } = finish(
      t,
      { ...planned(1), ...ran(1) },
      { PLAN_RESULT: 'failure', PLAN_ATTEMPT: '2', GITHUB_RUN_ATTEMPT: '2' }
    )
    assert.equal(status, 1)
    assert.match(report, /the plan holds no test/)
    assert.doesNotMatch(report, /Android specs/)
  })
})

describe('the report', () => {
  const RUN = 'https://example.test/run'
  const PROBLEMS = [
    'the emulator jobs ended with failure',
    'Android burn-in, shard 2 of 5: tests_failed: not visible',
    'Android burn-in, shard 4 of 5 left no result',
  ]

  test('names the test, the step, the reason and the evidence once for five repeats', () => {
    const plan = planGroups({ burnIn: ['a.spec.ts'], suite: false }, listing(1))
    const all = new Map(
      plan[0].jobs.map(({ id }, at) => [
        id,
        {
          ...ranOne(plan[0].tests[at].id),
          seconds: 60 * (at + 1),
          evidence: `https://example.test/logs-${at + 1}`,
          failures:
            at === 1 || at === 4
              ? [
                  {
                    id: plan[0].tests[at].id,
                    test: 'area/0.spec.ts:7 saves <b>a</b> | tag',
                    step: 'locator.tap()',
                    reason: 'not visible, @someone',
                  },
                ]
              : [],
        },
      ])
    )
    const report = reportOf(plan, all, PROBLEMS, RUN, {
      jobs: ranJobs,
      pending: {
        total: 8,
        byStory: [
          { story: 'CC-10.6', count: 1 },
          { story: 'CC-10.9', count: 7 },
        ],
      },
    })
    assert.equal(
      report,
      [
        '## 📱 Mobilewright: ❌ failed',
        '',
        '| Test | Step | Reason | Evidence |',
        '| --- | --- | --- | --- |',
        '| area/0.spec.ts:7 saves &lt;b&gt;a&lt;/b&gt; \\| tag (Android burn-in, failed 2 of 5 runs) | locator.tap() | not visible, @\u200bsomeone | [logs](https://example.test/logs-2) [logs](https://example.test/logs-5) |',
        '',
        '- Android burn-in, shard 4 of 5 left no result',
        '',
        '- Android burn-in: 5 test runs on 5 emulators, slowest 5.0 min',
        '- Job minutes: 16.5, slowest job 12.0',
        '- Pending coverage: 8 root flows (CC-10.6: 1, CC-10.9: 7)',
        '',
        `[Workflow run](${RUN})`,
        '',
      ].join('\n')
    )
  })

  test('says so when no root flow is pending', () => {
    const pending = { total: 0, byStory: [] }
    assert.match(
      reportOf(groups(), results(), [], RUN, { pending }),
      /^- Pending coverage: 0 root flows$/m
    )
  })

  test('reads pending coverage files sorted naturally by story number', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-pending-'))
    t.after(() => fs.rmSync(dir, { recursive: true }))
    const pendingDir = path.join(dir, 'mobilewright', 'coverage', 'pending')
    fs.mkdirSync(pendingDir, { recursive: true })
    fs.writeFileSync(
      path.join(pendingDir, 'CC-10.10.json'),
      JSON.stringify({ 'maestro/a.yaml': 'CC-10.10', 'maestro/b.yaml': 'CC-10.10' })
    )
    fs.writeFileSync(
      path.join(pendingDir, 'CC-10.6.json'),
      JSON.stringify({ 'maestro/c.yaml': 'CC-10.6' })
    )
    fs.writeFileSync(path.join(pendingDir, 'CC-10.9.json'), JSON.stringify({}))
    assert.deepEqual(readPendingCoverage(dir), {
      total: 3,
      byStory: [
        { story: 'CC-10.6', count: 1 },
        { story: 'CC-10.10', count: 2 },
      ],
    })
  })

  const own = {
    id: 7,
    user: { login: 'github-actions[bot]' },
    body: '<!-- mobilewright-report -->\nold',
  }
  const quoted = { id: 5, user: { login: 'someone' }, body: own.body }
  // Another workflow's comment that quotes this one.
  const quoting = { ...own, id: 6, body: `Seen:\n${own.body}` }
  const full = Array.from({ length: 100 }, (_, id) => ({ id, body: 'other' }))
  for (const [title, pages, written] of [
    ['a first comment', [[quoted]], ['POST', '12/comments']],
    [
      'its own comment on a later page',
      [full, [quoted, quoting, own]],
      ['PATCH', 'comments/7'],
    ],
  ])
    test(`writes over ${title}`, async () => {
      const calls = []
      const fetch = async (url, { method, body }) => {
        if (method === 'GET')
          return Response.json(pages[Number(new URL(url).searchParams.get('page')) - 1])
        calls.push([method, url.split('/issues/')[1], JSON.parse(body).body])
        return Response.json({})
      }
      await postComment('new', {
        repository: 'o/r',
        pullRequest: '12',
        token: 't',
        api: 'https://api.test',
        fetch,
      })
      assert.deepEqual(calls, [[...written, '<!-- mobilewright-report -->\nnew']])
    })

  test('fails when GitHub refuses the comment', async () => {
    const fetch = async (_, { method }) =>
      method === 'GET' ? Response.json([]) : Response.json({}, { status: 403 })
    await assert.rejects(
      postComment('new', {
        repository: 'o/r',
        pullRequest: '12',
        api: 'https://a',
        fetch,
      }),
      /^Error: mobilewright_comment_failed:403$/
    )
  })
})

describe('the shard count', () => {
  const jobs = (...minutes) => [
    {
      name: 'Prepare the standalone Android app',
      started_at: 0,
      completed_at: 6 * 60_000,
    },
    ...minutes.map((value, at) => ({
      name: `Android specs, shard ${at + 1} of 2`,
      started_at: 0,
      completed_at: value * 60_000,
    })),
  ]
  const nights = (slowest) =>
    Array.from({ length: 10 }, (_, at) => jobs(8, at ? 9 : slowest))

  test('stays while the slowest shard of ten nights is within 17 minutes', () => {
    assert.deepEqual(shardTiming(nights(17)), { runs: 10, p95: 17, ok: true })
    assert.deepEqual(shardTiming(nights(17.1)), { runs: 10, p95: 17.1, ok: false })
  })

  test('counts the visual phone even when its job has no shard number', () => {
    const runs = nights(10)
    runs[0].push({ name: 'Visual specs', started_at: 0, completed_at: 19 * 60_000 })
    assert.deepEqual(shardTiming(runs), { runs: 10, p95: 19, ok: false })
  })

  test('counts the share phone too', () => {
    const runs = nights(10)
    runs[0].push({ name: 'Share specs', started_at: 0, completed_at: 19 * 60_000 })
    assert.deepEqual(shardTiming(runs), { runs: 10, p95: 19, ok: false })
  })

  test('a partial matrix cannot prove the slowest time, even after a rerun', () => {
    const partial = nights(9)
    const first = { ...partial[0][1], name: 'Android specs, shard 1 of 6' }
    partial[0] = Array(6).fill(first)
    assert.throws(() => shardTiming(partial), /incomplete.*Android specs.*1 of 6/)
  })

  test('requires Android and all the numbered visual shards when present', () => {
    const visual = {
      name: 'Visual specs, shard 2 of 2',
      started_at: 0,
      completed_at: 5000,
    }
    const partial = nights(9)
    partial[0].push(visual)
    assert.throws(() => shardTiming(partial), /incomplete.*Visual specs.*1 of 2/)
    partial[0] = [{ ...visual, name: 'Visual specs' }]
    assert.throws(() => shardTiming(partial), /runs_required:10/)
  })

  test('takes the slowest attempt and counts each shard once', () => {
    const runs = nights(9)
    runs[0].push(jobs(20)[1])
    assert.deepEqual(shardTiming(runs), { runs: 10, p95: 20, ok: false })
  })

  for (const [change, problem] of [
    [{ name: 'Android specs, shard 3 of 2' }, /invalid_shard/],
    [{ name: 'Android specs, shard 2 of 3' }, /invalid_shard/],
    [{ conclusion: 'skipped' }, /incomplete.*1 of 2/],
    [{ started_at: null }, /invalid_time/],
    [{ completed_at: null }, /invalid_time/],
  ])
    test(`refuses a shard with ${JSON.stringify(change)}`, () => {
      const runs = nights(9)
      Object.assign(runs[0][2], change)
      assert.throws(() => shardTiming(runs), problem)
    })

  test('timing includes a failed night and the first attempt of a rerun', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-timing-'))
    t.after(() => fs.rmSync(directory, { recursive: true }))
    const runs = Array.from({ length: 11 }, (_, databaseId) => ({ databaseId }))
    // Night 0 can time out. Night 1 passed on its second attempt after a 19 minute failure.
    fs.writeFileSync(
      path.join(directory, 'gh'),
      `#!/bin/sh
case "$*" in
  "run list "*"--event schedule"*"--status completed"*"--limit 10"*) echo '${JSON.stringify(runs.slice(0, 10))}' ;;
  "run list "*) echo '${JSON.stringify(runs.slice(1))}' ;;
  *"/runs/0/jobs?"*) echo "$NIGHT_ZERO" ;;
  *"--paginate"*"/runs/1/jobs?"*"filter=all"*) echo '${JSON.stringify([{ jobs: jobs(9, 10) }, { jobs: jobs(19, 9) }])}' ;;
  *"--slurp"*) echo '${JSON.stringify([{ jobs: jobs(9, 10) }])}' ;;
  *) echo '${JSON.stringify({ jobs: jobs(9, 10) })}' ;;
esac
`,
      { mode: 0o755 }
    )
    const timing = (first) => {
      const result = spawnSync(
        process.execPath,
        [path.join(root, 'scripts/ci/mobilewright-lane.mjs'), 'timing'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: directory,
            NIGHT_ZERO: JSON.stringify([{ jobs: first }]),
          },
        }
      )
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.stderr, '')
      return JSON.parse(result.stdout)
    }
    const failed = jobs(20, 10)
    failed[1].conclusion = 'timed_out'
    const firstRun = timing(failed)
    assert.deepEqual(firstRun.shards, { runs: 10, p95: 20, ok: false })
    assert.deepEqual(firstRun.app, { p95: 6, ok: true })
    // App 6 and shards 20 and 10. The second night ran its shards twice, and lists its app twice.
    assert.deepEqual(firstRun.jobMinutes, [36, 53, ...Array(8).fill(25)])
    assert.deepEqual(timing(jobs(9, 10)).shards, { runs: 10, p95: 19, ok: false })
  })

  test('holds the app job to the same limit', () => {
    const runs = nights(9)
    assert.deepEqual(appTiming(runs), { p95: 6, ok: true })
    runs[0][0] = { ...runs[0][0], completed_at: 18 * 60_000 }
    assert.deepEqual(appTiming(runs), { p95: 18, ok: false })
    runs[0][0] = { ...runs[0][0], conclusion: 'skipped' }
    assert.throws(() => appTiming(runs), /app_runs_required/)
    assert.throws(() => appTiming(nights(9).slice(1)), /app_runs_required:9/)
  })

  for (const [name, app, status] of [
    ['passes ten nights within the limit', 17, 0],
    ['fails on a slow app job alone', 18, 1],
  ])
    test(`the timing command ${name}`, (t) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-timing-'))
      t.after(() => fs.rmSync(directory, { recursive: true }))
      const [prepare, ...shards] = jobs(9, 10)
      const night = [{ ...prepare, completed_at: app * 60_000 }, ...shards]
      const ids = nights(9).map((_, databaseId) => ({ databaseId }))
      fs.writeFileSync(
        path.join(directory, 'gh'),
        `#!/bin/sh
case "$*" in
  "run list "*) echo '${JSON.stringify(ids)}' ;;
  *) echo '${JSON.stringify([{ jobs: night }])}' ;;
esac
`,
        { mode: 0o755 }
      )
      const result = spawnSync(
        process.execPath,
        [path.join(root, 'scripts/ci/mobilewright-lane.mjs'), 'timing'],
        { encoding: 'utf8', env: { ...process.env, PATH: directory } }
      )
      assert.equal(result.stderr, '')
      const { shards: shard, app: measured } = JSON.parse(result.stdout)
      assert.deepEqual(shard, { runs: 10, p95: 10, ok: true })
      assert.deepEqual(measured, { p95: app, ok: status === 0 })
      assert.equal(result.status, status)
    })

  test('is not judged from nine nights or from a night without shards', () => {
    assert.throws(() => shardTiming(nights(9).slice(1)), /runs_required:9/)
    assert.throws(() => shardTiming([...nights(9).slice(1), jobs()]), /runs_required:10/)
  })
})

describe('the workflow', () => {
  const { jobs } = workflow
  const device = jobs['run-android']
  const uses = (job, name) => job.steps.filter((step) => step.uses?.startsWith(name))

  test('lets no job run longer than 20 minutes', () => {
    for (const [id, job] of Object.entries(jobs))
      assert.ok(job['timeout-minutes'] <= 20, id)
  })

  test('installs and boots the same system image for each planned phone', () => {
    const install = device.steps.find(
      (step) => step.run === 'bash scripts/ci/android-sdk-install.sh'
    )
    const [boot] = uses(device, 'reactivecircus/android-emulator-runner')
    assert.equal(boot.with['api-level'], '${{ matrix.job.api }}')
    assert.equal(boot.with.target, '${{ matrix.job.target }}')
    assert.equal(boot.with.profile, '${{ matrix.job.profile }}')
    assert.equal(boot.with.arch, 'x86_64')
    assert.equal(
      install.env.SDK_PACKAGES,
      `system-images;android-${boot.with['api-level']};${boot.with.target};${boot.with.arch} build-tools;36.0.0`
    )
  })

  const SHARE_ONLY = '${{ matrix.job.receiver }}'
  const at = (wanted) => device.steps.findIndex(wanted)
  const specsStep = () => at((step) => step.with?.script === 'bash mobilewright/ci.sh')

  test('builds the receiver app, through the retry, before the share specs', () => {
    const build = at((step) => step.run?.includes(SHARE_RECEIVER_GRADLE_TASK))
    assert.ok(build >= 0 && build < specsStep(), 'a receiver build before the specs')
    const step = device.steps[build]
    assert.equal(step.if, SHARE_ONLY)
    // The spec installs the file Gradle leaves there, so a failed build has to stop the job.
    assert.equal(step['continue-on-error'], undefined)
    assert.equal(
      step.run.replace(/\\\n\s*/g, '').trim(),
      'node scripts/ci/gradle-resolution-retry.mjs -- ' +
        `gradle -p ${SHARE_RECEIVER_PROJECT} ${SHARE_RECEIVER_GRADLE_TASK} ` +
        '--no-daemon --console=plain'
    )
    const sdk = at(
      ({ run }) =>
        run ===
        "bash scripts/ci/android-sdk-install.sh 'platforms;android-36' 'build-tools;35.0.0'"
    )
    assert.ok(sdk >= 0 && sdk < build, 'the SDK packages before the build')
    assert.equal(device.steps[sdk].if, SHARE_ONLY)
  })

  test("reads the Gradle cache that the unit-test projects' writer saves", () => {
    const writer = GRADLE_WRITERS.find(({ job }) => job === 'robolectric-gradle')
    const writerJob = parse(fs.readFileSync(path.join(root, writer.file), 'utf8')).jobs[
      writer.job
    ]
    const [theirs] = uses(writerJob, 'gradle/actions/setup-gradle')
    const [gradle, ...others] = uses(device, 'gradle/actions/setup-gradle')
    assert.deepEqual(others, [])
    assert.equal(gradle.if, SHARE_ONLY)
    assert.deepEqual(gradle.with, {
      'gradle-version': theirs.with['gradle-version'],
      'cache-read-only': true,
    })
    assert.deepEqual(gradle.env, writerJob.env)
    const build = at((step) => step.run?.includes(SHARE_RECEIVER_GRADLE_TASK))
    assert.ok(
      device.steps.indexOf(gradle) < build,
      'Gradle and its cache before the build'
    )
  })

  test('bounds the receiver steps, and the SDK install ends inside its step', () => {
    const receiver = device.steps.filter(
      (step) => step.if === SHARE_ONLY && step.run !== undefined
    )
    assert.equal(receiver.length, 2)
    for (const step of receiver) {
      const limit = step['timeout-minutes']
      assert.ok(limit > 0 && limit <= 8, `${step.name}: ${limit}`)
    }
    const [sdk] = receiver
    // The script gives up and names the package before GitHub kills the step.
    const budget = Number(sdk.env?.SDK_INSTALL_BUDGET_SECONDS)
    assert.ok(budget > 0 && budget + 10 < sdk['timeout-minutes'] * 60, `${budget} s`)
  })

  /** The files a file imports by a relative path. */
  const importsOf = (file) =>
    [
      ...fs
        .readFileSync(path.join(root, file), 'utf8')
        .matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+\.[cm]?js)['"]/g),
    ].map(([, target]) => path.posix.join(path.posix.dirname(file), target))

  test('wakes for every script the share specs reach through their imports', () => {
    const reached = new Set(
      [
        'mobilewright/tests/share/share-card-export.spec.ts',
        'mobilewright/native/evidence.mjs',
      ]
        .flatMap(importsOf)
        .filter((file) => file.startsWith('scripts/'))
    )
    // A set also visits what is added to it while it is walked.
    for (const file of reached) for (const next of importsOf(file)) reached.add(next)
    assert.ok(reached.has('scripts/lib/story69-share-sheet.mjs'))
    assert.ok(reached.has('scripts/lib/story68-ios-focus-observation.mjs'))
    assert.deepEqual(
      [...reached].filter((file) => !needsSuite([file])),
      []
    )
  })

  test('wakes for a change to what only the share specs read', () => {
    const receiver = 'apps/mobile/modules/share-card-native-share/android'
    for (const file of [
      `${SHARE_RECEIVER_PROJECT}/settings.gradle`,
      `${SHARE_RECEIVER_PROJECT}/build.gradle`,
      `${receiver}/test-receiver/build.gradle`,
      `${receiver}/test-receiver/src/main/java/${SHARE_RECEIVER_PACKAGE.replaceAll('.', '/')}/ShareCardTestReceiverActivity.kt`,
      'scripts/lib/story69-share-sheet.mjs',
      'scripts/lib/share-card-cache.mjs',
      'scripts/lib/story68-prepared-card.mjs',
    ]) {
      assert.ok(fs.existsSync(path.join(root, file)), file)
      assert.ok(needsSuite([file]), `${file} must run the suite`)
    }
  })

  test('balances every emulator job by duration, right before its tests', () => {
    const at = device.steps.findIndex((step) =>
      step.uses?.startsWith('muratkeremozcan/playwright-smart-parallelization@')
    )
    assert.deepEqual(device.steps[at].with, {
      'working-directory': 'mobilewright',
      'history-key': '${{ matrix.job.history }}',
    })
    assert.equal(device.steps[at + 1].with.script, 'bash mobilewright/ci.sh')
    assert.equal(device.steps[at + 1].env.MW_TEST_ARGS, '${{ matrix.job.args }}')
    assert.equal(device.permissions.actions, 'read')
    assert.equal(device.strategy['fail-fast'], false)
  })

  test('gates pull requests on the lanes job with no pull_request path filter', () => {
    assert.ok('pull_request' in workflow.on)
    assert.equal(workflow.on.pull_request?.paths, undefined)
    assert.ok(jobs.lanes, 'lanes job exists')
    const gate = "fromJSON(needs.lanes.outputs.plan)['mobilewright']"
    for (const id of ['app', 'plan', 'run-android', 'finish']) {
      assert.ok([jobs[id].needs].flat().includes('lanes'), `${id} needs lanes`)
      assert.ok(String(jobs[id].if ?? '').includes(gate), `${id} checks ${gate}`)
    }
  })

  test('decides in a job that runs after failed shards, on evidence it cannot skip', () => {
    const { finish } = jobs
    assert.deepEqual(finish.needs, ['lanes', 'app', 'plan', 'run-android'])
    assert.equal(
      finish.if,
      "${{ !cancelled() && needs.lanes.result == 'success' && fromJSON(needs.lanes.outputs.plan)['mobilewright'] && !inputs.app-only }}"
    )
    const check = finish.steps.find((step) =>
      step.run?.endsWith('mobilewright-lane.mjs finish')
    )
    assert.equal(check.if, undefined)
    assert.equal(check['continue-on-error'], undefined)
    assert.equal(check.env.APP_RESULT, '${{ needs.app.result }}')
    assert.equal(check.env.PLAN_RESULT, '${{ needs.plan.result }}')
    assert.equal(check.env.PLAN_ATTEMPT, '${{ needs.plan.outputs.attempt }}')
    assert.equal(jobs.plan.outputs.attempt, '${{ github.run_attempt }}')
    assert.equal(check.env.DEVICE_RESULT, '${{ needs.run-android.result }}')
    assert.equal(check.env.EXACTLY_ONCE, '${{ steps.balance.outputs.exactly-once }}')
    assert.equal(check.env.GH_TOKEN, '${{ github.token }}')
    assert.equal(finish.permissions.actions, 'read')
  })

  test('uploads each attempt under the names the finish job reads', () => {
    const attempt = '${{ github.run_attempt }}'
    const upload = (name) =>
      uses(device, 'actions/upload-artifact').find((step) => step.with.name === name)
    const result = upload(`mobilewright-result-\${{ matrix.job.id }}-${attempt}`)
    assert.equal(result.if, '${{ !cancelled() }}')
    assert.equal(result.with['if-no-files-found'], 'error')
    // A marker that is not there would let the result of an earlier attempt stand.
    const start = upload(`mobilewright-start-\${{ matrix.job.id }}-${attempt}`)
    assert.equal(start.if, undefined)
    assert.equal(start['continue-on-error'], undefined)
    assert.equal(start.with['if-no-files-found'], 'error')
    const slow = device.steps.findIndex(
      (step) => step.uses === './.github/actions/install'
    )
    assert.ok(device.steps.indexOf(start) < slow)
    const [plan] = uses(jobs.plan, 'actions/upload-artifact')
    assert.equal(plan.with.name, `mobilewright-plan-${attempt}`)
    const [download] = uses(jobs.finish, 'actions/download-artifact')
    assert.equal(download.with.pattern, 'mobilewright-{plan,start,result}-*')
  })
})
