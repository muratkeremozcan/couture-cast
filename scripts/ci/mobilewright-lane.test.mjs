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

/** Lists `count` Android and `visual` visual tests for every selection, repeats included. */
const listing =
  (count, { visual = 0 } = {}) =>
  (args) => {
    const repeats = Number(/--repeat-each=(\d+)/.exec(args.join(' '))?.[1] ?? 1)
    const project = args[0].slice('--project='.length)
    const own = { android: count, visual }[project]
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

  const burnIn = ['tests/area/0.spec.ts', '--repeat-each=5', '--retries=0']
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
  ])
    test(`covers ${title}`, () => {
      assert.deepEqual(shape(planGroups(wanted, list)), expected)
    })

  for (const [title, wanted, list, error] of [
    ['a filter that selects nothing', { specs: 'nothing' }, listing(0), /no test to run/],
    ['an option among the specs', { specs: 'a --retries=2' }, listing(1), /no options/],
    ['a repeat count that is no count', { repeat: Number('five') }, listing(1), /repeat/],
    ['no repeat at all', { repeat: 0 }, listing(1), /repeat/],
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

  test('reads the last line and the evidence link of every job', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-lane-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    const write = (name, files) => {
      fs.mkdirSync(path.join(folder, name))
      for (const [file, text] of Object.entries(files))
        fs.writeFileSync(path.join(folder, name, file), text)
    }
    write('mobilewright-result-android-specs-1', {
      'attempts.jsonl': '{"passed":false}\n{"passed":true}\n',
      'evidence-url.txt': 'https://example.test/1\n',
    })
    write('mobilewright-result-android-specs-2', { 'evidence-url.txt': '\n' })
    write('mobilewright-plan', { 'plan.json': '[]' })
    assert.deepEqual(
      [...readResults(folder)],
      [['android-specs-1', { passed: true, evidence: 'https://example.test/1' }]]
    )
    assert.deepEqual([...readResults(path.join(folder, 'missing'))], [])
  })
})

describe('the report', () => {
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
  const RUN = 'https://example.test/run'
  const PROBLEMS = [
    'the emulator jobs ended with failure',
    'Android burn-in, shard 2 of 5: tests_failed: not visible',
    'Android burn-in, shard 4 of 5 left no result',
  ]

  test('names the test, the step, the reason and the evidence once for five repeats', () => {
    const burnIn = ['a.spec.ts', '--repeat-each=5', '--retries=0']
    const plan = planGroups({ burnIn, suite: false }, listing(1))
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

  // The report must hold the minutes, and a GitHub outage must not turn a green run red.
  for (const [title, gh, line] of [
    [
      'with the job minutes of this run',
      `case "$*" in *"/runs/77/jobs?filter=latest"*) echo '${JSON.stringify([{ jobs: ranJobs }])}' ;; *) exit 1 ;; esac`,
      '- Job minutes: 16.5, slowest job 12.0',
    ],
    [
      'when GitHub gives no job times',
      'exit 1',
      '- Job minutes: GitHub did not give the job times',
    ],
  ])
    test(`the finish command passes a complete run ${title}`, (t) => {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-finish-'))
      t.after(() => fs.rmSync(folder, { recursive: true }))
      const write = (file, text, mode) => {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
        fs.writeFileSync(path.join(folder, file), text, { mode })
      }
      write('bin/gh', `#!/bin/sh\n${gh}\n`, 0o755)
      write('results/mobilewright-plan/plan.json', JSON.stringify(groups()))
      for (const [id, result] of results())
        write(`results/mobilewright-result-${id}/attempts.jsonl`, JSON.stringify(result))
      const finish = (env) =>
        spawnSync(
          process.execPath,
          [path.join(root, 'scripts/ci/mobilewright-lane.mjs'), 'finish'],
          {
            encoding: 'utf8',
            env: {
              PATH: path.join(folder, 'bin'),
              RESULTS: path.join(folder, 'results'),
              GITHUB_RUN_ID: '77',
              RUN_URL: RUN,
              APP_RESULT: 'success',
              PLAN_RESULT: 'success',
              DEVICE_RESULT: 'success',
              EXACTLY_ONCE: 'ok',
              ...env,
            },
          }
        )
      const green = finish({})
      assert.equal(green.status, 0, green.stdout + green.stderr)
      assert.ok(green.stdout.includes(`\n${line}\n`), green.stdout)
      assert.match(green.stdout, /^- Pending coverage: \d+ root flows/m)
      assert.equal(finish({ APP_RESULT: 'failure' }).status, 1)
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
  const full = Array.from({ length: 100 }, (_, id) => ({ id, body: 'other' }))
  for (const [title, pages, written] of [
    ['a first comment', [[quoted]], ['POST', '12/comments']],
    ['its own comment on a later page', [full, [quoted, own]], ['PATCH', 'comments/7']],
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
    // App 6 and shards 20 and 10; the second night holds both attempts of each job.
    assert.deepEqual(firstRun.jobMinutes, [36, 59, ...Array(8).fill(25)])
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
    assert.equal(check.env.DEVICE_RESULT, '${{ needs.run-android.result }}')
    assert.equal(check.env.EXACTLY_ONCE, '${{ steps.balance.outputs.exactly-once }}')
    assert.equal(check.env.GH_TOKEN, '${{ github.token }}')
    assert.equal(finish.permissions.actions, 'read')
  })

  test('uploads each result under the name the finish job downloads', () => {
    const result = uses(device, 'actions/upload-artifact').find(
      (step) => step.with.name === 'mobilewright-result-${{ matrix.job.id }}'
    )
    assert.equal(result.if, '${{ !cancelled() }}')
    assert.equal(result.with['if-no-files-found'], 'error')
    assert.equal(result.with.overwrite, true)
    const [download] = uses(jobs.finish, 'actions/download-artifact')
    assert.equal(download.with.pattern, 'mobilewright-{plan,result-*}')
    const [plan] = uses(jobs.plan, 'actions/upload-artifact')
    assert.equal(plan.with.name, 'mobilewright-plan')
  })
})
