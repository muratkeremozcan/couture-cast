// Learning path Step 135: Mobilewright on a hosted Mac.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-135-mobilewright-on-a-hosted-mac
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  BOOT_TIMEOUT_MS,
  DRIVER_AGENT,
  HOST_LOAD_POLICY,
  QUIET_PASS_MS,
  INSTALL_CLIENT_TIMEOUT_MS,
} from './native-ios-host-load.mjs'
import {
  authAnswered,
  evidenceGaps,
  FAULTS,
  hostPeaks,
  judge,
  lastReport,
  SUITES,
} from './mobilewright-ios.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const workflows = (directory = path.join(root, '.github/workflows')) =>
  Object.fromEntries(
    fs
      .readdirSync(directory)
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => [name, parse(fs.readFileSync(path.join(directory, name), 'utf8'))])
  )
const MANUAL_OR_NIGHTLY = ['workflow_dispatch', 'schedule']
const eventsOf = (on) =>
  typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on ?? {})

/**
 * Jobs that use Mobilewright on a Mac and that another event than a dispatch or a schedule can
 * start, also through a reusable workflow. An `if` does not excuse a job, and a runner chosen by an
 * expression counts as a Mac.
 */
function automaticMacJobs(files) {
  const startedBy = (name, seen = []) => {
    if (seen.includes(name)) return []
    return eventsOf(files[name].on).flatMap((event) =>
      event !== 'workflow_call'
        ? [event]
        : Object.keys(files).flatMap((caller) =>
            Object.values(files[caller].jobs ?? {}).some(
              (job) => job.uses === `./.github/workflows/${name}`
            )
              ? startedBy(caller, [...seen, name])
              : []
          )
    )
  }
  return Object.entries(files).flatMap(([name, workflow]) =>
    Object.entries(workflow.jobs ?? {})
      .filter(([, job]) => {
        const text = JSON.stringify(job)
        return (
          /mobilewright/i.test(`${workflow.name} ${text}`) &&
          /macos|xcode-|\$\{\{/i.test(JSON.stringify(job['runs-on'] ?? ''))
        )
      })
      .flatMap(([id]) => {
        const automatic = startedBy(name).filter((e) => !MANUAL_OR_NIGHTLY.includes(e))
        return automatic.length ? [`${name}:${id} on ${automatic.join(', ')}`] : []
      })
  )
}

describe('which events reach a Mac with Mobilewright', () => {
  test('no pull request, push or merge gate does', () => {
    const files = workflows()
    assert.deepEqual(automaticMacJobs(files), [])
    // The check above sees these jobs, so an empty list means something.
    const jobs = Object.values(files['mobilewright-ios.yml'].jobs)
    assert.deepEqual(
      jobs.map((job) => job['runs-on']),
      ['xcode-27', 'xcode-27', 'xcode-27']
    )
  })

  test('the iOS workflow starts by hand only until five hosted runs have passed', () => {
    assert.deepEqual(eventsOf(workflows()['mobilewright-ios.yml'].on), [
      'workflow_dispatch',
    ])
  })

  for (const event of ['pull_request', 'push', 'merge_group'])
    test(`${event} is caught, directly and through a caller`, () => {
      const jobs = (runner) => ({
        ios: { 'runs-on': runner, steps: [{ run: 'node mobilewright/run.mjs ios' }] },
      })
      const files = {
        'direct.yml': { on: { [event]: null }, jobs: jobs('xcode-27') },
        'chosen.yml': { on: [event], jobs: jobs('${{ inputs.runner }}') },
        'called.yml': { on: { workflow_call: null }, jobs: jobs('macos-26') },
        'middle.yml': {
          on: 'workflow_call',
          jobs: { a: { uses: './.github/workflows/called.yml' } },
        },
        'caller.yml': {
          on: { [event]: null, schedule: [] },
          jobs: { a: { uses: './.github/workflows/middle.yml' } },
        },
        'linux.yml': { on: event, jobs: jobs('ubuntu-latest') },
        'nightly.yml': { on: { schedule: [] }, jobs: jobs('macos-26') },
      }
      assert.deepEqual(automaticMacJobs(files), [
        `direct.yml:ios on ${event}`,
        `chosen.yml:ios on ${event}`,
        `called.yml:ios on ${event}`,
      ])
    })
})

// Story CC-10.5, criteria 1 and 2. Dropping a spec together with its name would satisfy every other
// check here.
test('the suites hold the three specs and the 100 fills the story asks for', () => {
  const { specs, fills, fault } = SUITES
  assert.deepEqual(specs.args, [
    'auth/signin.spec',
    'navigation/sanity.spec',
    'wardrobe/garment-detail-tag-edit-flow.spec',
  ])
  const covered = new Set(specs.tests.map((name) => name.split('.ts › ')[0]))
  assert.deepEqual([...covered], specs.args)
  assert.deepEqual(fault.args, ['wardrobe/garment-detail-tag-edit-flow.spec'])
  assert.deepEqual(fills.args, ['ios/fill.spec', '--repeat-each=10'])
  assert.equal(fills.tests.length, 10)
  const spec = fs.readFileSync(
    path.join(root, 'mobilewright/tests/ios/fill.spec.ts'),
    'utf8'
  )
  assert.match(spec, /^const FILLS = 10$/m)
})

test('the suites name tests that their spec files hold', () => {
  const missing = Object.values(SUITES).flatMap(({ args, tests }) =>
    tests.filter((name) => {
      const [file, title] = name.split(' › ')
      const spec = path.join(root, 'mobilewright/tests', file)
      return (
        !args.includes(file.replace(/\.ts$/, '')) ||
        !fs.readFileSync(spec, 'utf8').includes(`'${title}'`)
      )
    })
  )
  assert.deepEqual(missing, [])
})

test('the step that runs the specs has a cap that holds every limit inside it', () => {
  const job = workflows()['mobilewright-ios.yml'].jobs['run-ios']
  const step = job.steps.find((entry) => entry.run?.includes('mobilewright-ios.mjs run'))
  // run.mjs gives `prepare` and `doctor` 180 seconds each and the services 60 to answer. The
  // commands around them took at most 146 seconds on a hosted Mac (native-ios-startup-probe.test.mjs).
  const launcher = (180 + 180 + 60) * 1000 + 150_000
  const agent =
    DRIVER_AGENT.downloads * DRIVER_AGENT.timeoutMs +
    DRIVER_AGENT.waitsMs.reduce((sum, ms) => sum + ms, 0)
  const budget =
    launcher +
    BOOT_TIMEOUT_MS +
    INSTALL_CLIENT_TIMEOUT_MS +
    2 * (QUIET_PASS_MS + HOST_LOAD_POLICY.maxWaitSeconds * 1000) +
    agent +
    // The first start of the agent, asked for again like its download.
    DRIVER_AGENT.starts * DRIVER_AGENT.timeoutMs +
    DRIVER_AGENT.waitsMs.reduce((sum, ms) => sum + ms, 0) +
    Number(step.env.MW_RUN_TIMEOUT_MS)
  assert.ok(step['timeout-minutes'] * 60_000 > budget, `${budget / 60_000} minutes`)
  assert.ok(job['timeout-minutes'] >= step['timeout-minutes'] + 30)
})

/** A folder that ends with the test. */
function folder(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-ios-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  return directory
}
const write = (directory, name, value) =>
  fs.writeFileSync(
    path.join(directory, name),
    typeof value === 'string' ? value : JSON.stringify(value)
  )

test('reads which requests local Auth has answered', (t) => {
  const directory = folder(t)
  const observe = (value) => write(directory, 'auth-observations.json', value)
  const answered = () => authAnswered(directory, '/auth/v1/otp')
  assert.equal(answered(), false)
  observe([
    { path: '/auth/v1/verify', status: 200 },
    { path: '/auth/v1/otp', status: 500 },
  ])
  assert.equal(answered(), false)
  observe('[{"path":')
  assert.equal(answered(), false)
  observe([{ path: '/auth/v1/otp', status: 200 }])
  assert.equal(answered(), true)
})

describe('planting a fault', () => {
  test('wrong-material changes the one pair of shoes of this member', async (t) => {
    const directory = folder(t)
    write(directory, 'owned-env.json', { DATABASE_URL: 'the-run-database' })
    write(
      directory,
      'owned-resources.jsonl',
      '{"kind":"address","id":"a"}\n{"kind":"user","id":"member-1"}\n'
    )
    const calls = []
    const database = (rowCount) => async (url) => {
      calls.push(url)
      return {
        query: async (sql, values) => (calls.push(sql, values), { rowCount }),
        end: async () => calls.push('closed'),
      }
    }
    await FAULTS['wrong-material'].plant(directory, database(1))
    const [url, sql, values, closed] = calls
    assert.equal(url, 'the-run-database')
    assert.match(sql, /^UPDATE "GarmentItem" SET material = 'wool' WHERE user_id = \$1 /)
    assert.match(sql, /category = 'shoes' AND material = 'cotton'$/)
    assert.deepEqual([values, closed], [['member-1'], 'closed'])
    for (const rows of [0, 2])
      await assert.rejects(
        FAULTS['wrong-material'].plant(directory, database(rows)),
        new Error(`fault_rows:${rows}`)
      )
  })

  test('stopped-api ends the API of this run', { timeout: 20_000 }, async (t) => {
    const directory = folder(t)
    const api = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
    t.after(() => api.kill('SIGKILL'))
    const ended = once(api, 'exit')
    write(directory, 'owned-processes.json', { apiPid: api.pid })
    await FAULTS['stopped-api'].plant(directory)
    assert.deepEqual(await ended, [null, 'SIGKILL'])
  })
})

test('the peaks are the worst readings, and an unread measure stays null', () => {
  assert.deepEqual(
    hostPeaks([
      { load1: 40, swapUsedMB: 900, compressorMB: null, memoryPressureFreePercent: 30 },
      { load1: 120, swapUsedMB: 100, compressorMB: null, memoryPressureFreePercent: 12 },
    ]),
    {
      samples: 2,
      maxLoad1: 120,
      maxSwapUsedMB: 900,
      maxCompressorMB: null,
      minMemoryFreePercent: 12,
    }
  )
})

test('the report is the last line, and a run that died has none', () => {
  assert.deepEqual(lastReport('{"hostLoadGate":{}}\n{"passed":true}\n'), { passed: true })
  assert.equal(lastReport('{"passed":true}\nError: killed\n'), null)
  assert.equal(lastReport('{"hostLoadGate":{}}\n'), null)
  assert.equal(lastReport(''), null)
})

/** What the launcher leaves behind for a failed garment edit. */
const evidenceOf = ({ step, screen, device = 'CoutureCastStory68[81234:a1] started' }) =>
  [
    'stage=tests error=x',
    `===== step at failure =====\na garment tag edit survives a relaunch\n> expect\n> ${step}`,
    '===== screen at failure =====\npicture 1',
    `===== element tree at failure =====\n[\n  {\n    "label": "${screen}"\n  }\n]`,
    `===== device at failure =====\n02:41:07.123 Df ${device}`,
  ].join('\n\n') + '\n'
const RED = {
  'wrong-material': {
    step: "screens/garment-detail.ts:21: await expect(id('garment-detail-material')).toHaveText()",
    screen: 'Wool',
    error: 'tests_failed: Expected element to have text "Cotton", but got "Wool"',
  },
  'stopped-api': {
    step: "support/actions/sign-in.ts:95: await expect(id('notification-settings-screen')).toBeVisible()",
    screen: 'Sign-in is down. Try again soon.',
    error: 'tests_failed: ExpectError: Expected element to be visible, but it was not',
  },
}
const EVIDENCE = evidenceOf(RED['wrong-material'])

describe('evidence', () => {
  test('complete evidence has no gap', () => {
    assert.deepEqual(evidenceGaps(EVIDENCE), [])
  })

  test('a picture that was withheld on purpose is no gap', () => {
    const text = EVIDENCE.replace('picture 1', 'picture withheld: the screen may show')
    assert.deepEqual(evidenceGaps(text), [])
  })

  const log = '02:41:07.123 Df CoutureCastStory68[81234:a1] started'
  for (const [name, from, to, section] of [
    ['no step', /\n> .*/g, '', 'step'],
    ['no picture', 'picture 1', 'no picture', 'screen'],
    ['an empty section', 'picture 1', '', 'screen'],
    ['no tree', /\[\n[^\]]*\]/, 'no element tree', 'element tree'],
    ['no device log', log, 'no device log', 'device'],
    [
      'a device log that failed on two lines',
      log,
      'unavailable: Command failed: xcrun simctl spawn sim log show\nInvalid device: sim',
      'device',
    ],
    [
      'a device log with only its header',
      log,
      'Timestamp  Ty Process[PID:TID]',
      'device',
    ],
    ['a lost section', '===== device at failure =====', '', 'device'],
  ])
    test(`reports ${name}`, () => {
      const text = EVIDENCE.replace(from, to)
      assert.notEqual(text, EVIDENCE)
      assert.deepEqual(evidenceGaps(text), [`missing: ${section} at failure`])
    })
})

describe('the verdict', () => {
  const passed = (suite, tests = SUITES[suite].tests) => ({
    suite,
    fault: 'none',
    exit: 0,
    evidence: '',
    report: { passed: true, cleanup: true, tests: { passed: tests } },
  })
  const faulted = (fault, evidence = {}) => ({
    fault,
    exit: 1,
    planted: true,
    verified: true,
    evidence: evidenceOf({ ...RED[fault], ...evidence }),
    report: { passed: false, cleanup: true, error: RED[fault].error },
  })

  for (const suite of ['specs', 'fills'])
    test(`${suite} is green when each of its tests passed`, () => {
      assert.deepEqual(judge(passed(suite)), [])
      assert.deepEqual(
        judge(passed(suite, [...SUITES[suite].tests, 'new.spec.ts › one more'])),
        []
      )
    })

  for (const [at, name] of SUITES.specs.tests.entries())
    test(`names a missing test: ${name}`, () => {
      // As many tests as before, so a count would not notice.
      const tests = SUITES.specs.tests.with(at, 'other.spec.ts › another test')
      assert.deepEqual(judge(passed('specs', tests)), [`did not pass: ${name}`])
    })

  test('nine of ten fill tests are not enough', () => {
    const problems = judge(passed('fills', SUITES.fills.tests.slice(1)))
    assert.deepEqual(problems, [`did not pass: ${SUITES.fills.tests[0]}`])
  })

  for (const fault of Object.keys(FAULTS))
    test(`${fault} is caught when the garment edit fails for it`, () => {
      assert.deepEqual(judge(faulted(fault)), [])
    })

  const material = faulted('wrong-material')
  const stopped = faulted('stopped-api')
  const green = passed('specs')
  for (const [name, input, problems] of [
    [
      'a run that died',
      { ...green, exit: 'SIGKILL', report: null },
      ['the run ended with SIGKILL and no report'],
    ],
    [
      'a leftover',
      { ...green, report: { ...green.report, cleanup: false } },
      ['the run left something behind'],
    ],
    [
      'a launcher that failed after a green report',
      { ...green, exit: 1 },
      ['the launcher ended with 1'],
    ],
    [
      'a killed launcher',
      { ...green, exit: 'SIGTERM' },
      ['the launcher ended with SIGTERM'],
    ],
    [
      'a fault nobody planted',
      { ...material, planted: false },
      ['the fault was never planted'],
    ],
    [
      'a sign-in that Auth refused',
      { ...stopped, verified: false },
      ['local Auth never accepted the code'],
    ],
    [
      'a sign-in that hung with the API up',
      faulted('stopped-api', { screen: 'Check your email for the sign-in code.' }),
      ['the screen does not show the fault'],
    ],
    [
      'a killed launcher with a fault',
      { ...stopped, exit: 'SIGKILL' },
      ['the launcher ended with SIGKILL'],
    ],
    [
      'another error',
      { ...material, report: { ...material.report, error: 'tests_failed: timeout' } },
      ['failed for another reason: tests_failed: timeout'],
    ],
    [
      'evidence without a device log',
      faulted('wrong-material', { device: 'unavailable: timed out' }),
      ['missing: device at failure'],
    ],
  ])
    test(`names ${name}`, () => {
      assert.deepEqual(judge(input), problems)
    })

  test('names a run that failed without a fault, and one that missed its fault', () => {
    const red = { ...green, exit: 1, report: { ...material.report, tests: {} } }
    assert.ok(judge(red).includes(`the run failed: ${RED['wrong-material'].error}`))
    const missed = { ...material, exit: 0, report: { ...green.report } }
    assert.ok(judge(missed).includes('the spec passed with the fault in place'))
  })

  test('names a fault that failed at the step of another', () => {
    const problems = judge({ ...stopped, evidence: material.evidence })
    assert.match(problems.join('\n'), /^failed at another step: a garment tag edit/)
    const other = stopped.evidence.replace('a garment tag edit survives', 'another test')
    assert.match(judge({ ...stopped, evidence: other }).join(), /failed at another step/)
  })

  test('every suite and fault of the workflow is known here', () => {
    const { inputs } = workflows()['mobilewright-ios.yml'].on.workflow_dispatch
    assert.deepEqual(inputs.fault.options, ['none', ...Object.keys(FAULTS)])
    assert.deepEqual(inputs.suite.options, ['specs', 'fills'])
  })
})

/**
 * Runs the whole command against a launcher that does what `script` says. The script sees `out`, its
 * evidence folder, and `mine`, its private one. Returns the exit code and all that became public.
 */
function command(t, script, options = {}) {
  const directory = folder(t)
  const [app, out, runs] = ['app', 'out', 'runs'].map((name) =>
    path.join(directory, name)
  )
  fs.mkdirSync(app)
  write(app, 'artifact.sha256', 'a'.repeat(64))
  write(
    directory,
    'launcher.mjs',
    `import fs from 'node:fs'
     const out = process.env.MW_FAILURE_DIR
     const mine = ${JSON.stringify(runs)} + '/private-Ab12'
     fs.mkdirSync(mine)
     const save = (name, value) => fs.writeFileSync(mine + '/' + name, JSON.stringify(value))
     const report = (value) => console.log(JSON.stringify({ cleanup: true, ...value }))
     ${script}`
  )
  const summary = path.join(directory, 'job-page.md')
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { run } = await import(${JSON.stringify(path.join(import.meta.dirname, 'mobilewright-ios.mjs'))})
       await run(${JSON.stringify({ app, out, ...options })}, ${JSON.stringify({
         launcher: path.join(directory, 'launcher.mjs'),
         runs,
       })})`,
    ],
    { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary } }
  )
  return {
    status,
    files: fs.readdirSync(out).sort(),
    summary: JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8')),
    everything: [
      stdout,
      stderr,
      fs.readFileSync(summary, 'utf8'),
      ...fs.readdirSync(out).map((name) => fs.readFileSync(path.join(out, name), 'utf8')),
    ].join('\n'),
  }
}
const js = JSON.stringify
const GREEN = `report({ passed: true, setupSeconds: 137605, tests: { passed: ${js(SUITES.specs.tests)} } })`
const failWith = (evidence) => `
  fs.writeFileSync(out + '/ios-1.log', ${js(evidence)})
  fs.writeFileSync(out + '/ios-1-1.png', 'PNG')
  report({ passed: false, error: ${js(RED['wrong-material'].error)} })
  process.exitCode = 1`

describe('the command', () => {
  test('ends with 0 for a green run and keeps its measurements', (t) => {
    const { status, files, summary } = command(t, GREEN)
    assert.deepEqual([status, files], [0, ['summary.json']])
    assert.deepEqual(
      [summary.ok, summary.problems, summary.exit, summary.setupSeconds],
      [true, [], 0, 137605]
    )
  })

  test('ends with 1 when the launcher does, also after a green report', (t) => {
    const { status, summary } = command(t, `${GREEN}; process.exitCode = 1`)
    assert.equal(status, 1)
    assert.deepEqual(summary.problems, ['the launcher ended with 1'])
  })

  test('ends with 1 for a launcher that was killed', (t) => {
    const { status, summary } = command(
      t,
      `${GREEN}; process.kill(process.pid, 'SIGKILL')`
    )
    assert.deepEqual([status, summary.exit], [1, 'SIGKILL'])
  })

  test('publishes the evidence of a failed run', (t) => {
    const { status, files } = command(t, failWith(EVIDENCE))
    assert.deepEqual([status, files], [1, ['ios-1-1.png', 'ios-1.log', 'summary.json']])
  })

  for (const [kind, secret] of [
    ['email', 'someone@example.test'],
    ['code', 'code 123456'],
    ['run value', 'a value of this run'],
  ])
    test(`publishes no file of a run whose evidence holds: ${kind}`, (t) => {
      const { status, files, summary, everything } = command(
        t,
        `save('owned-env.json', { KEY: 'a value of this run' })
         ${failWith(`${EVIDENCE}${secret}\n`)}`
      )
      assert.deepEqual([status, files], [1, ['summary.json']])
      assert.ok(summary.problems.includes(`kept private, it holds: ${kind}`))
      assert.ok(!everything.includes(secret), everything)
    })

  test('plants the fault once the code was sent, and passes when the spec saw it', (t) => {
    const { status, summary } = command(
      t,
      `import('node:child_process').then(({ spawn }) => {
         const api = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
         save('owned-processes.json', { apiPid: api.pid })
         save('auth-observations.json', [
           { path: '/auth/v1/otp', status: 200 },
           { path: '/auth/v1/verify', status: 200 },
         ])
         api.once('exit', () => {
           fs.writeFileSync(out + '/ios-1.log', ${js(evidenceOf(RED['stopped-api']))})
           report({ passed: false, error: ${js(RED['stopped-api'].error)} })
           process.exitCode = 1
         })
         setTimeout(() => { api.kill(); process.exit(1) }, 10_000).unref()
       })`,
      { fault: 'stopped-api' }
    )
    assert.deepEqual([status, summary.problems], [0, []])
  })

  test('hides the private folder when planting fails, in every public place', (t) => {
    const { status, summary, everything } = command(
      t,
      `save('auth-observations.json', [{ path: '/auth/v1/otp', status: 200 }])
       console.error('Private diagnostics:', mine)
       setTimeout(() => { ${GREEN} }, 1500)`,
      { fault: 'stopped-api' }
    )
    assert.equal(status, 1)
    assert.match(summary.problems[0], /^planting failed: ENOENT.*\[redacted-path\]/)
    assert.ok(!everything.includes('private-Ab12'), everything)
  })
})
