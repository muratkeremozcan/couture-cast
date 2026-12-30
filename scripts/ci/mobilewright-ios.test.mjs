// Learning path Step 135: Mobilewright on a hosted Mac.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-135-mobilewright-on-a-hosted-mac
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  codeRequested,
  evidenceProblems,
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

test('the suites name spec files that exist', () => {
  const missing = Object.values(SUITES)
    .flat()
    .filter((argument) => !argument.startsWith('--'))
    .filter((name) => !fs.existsSync(path.join(root, 'mobilewright/tests', `${name}.ts`)))
  assert.deepEqual(missing, [])
})

test('a fault waits until the app was sent a sign-in code', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-fault-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  const file = path.join(directory, 'auth-observations.json')
  const observe = (...rows) => fs.writeFileSync(file, JSON.stringify(rows))
  assert.equal(codeRequested(directory), false)
  observe({ path: '/auth/v1/signup', status: 200 }, { path: '/auth/v1/otp', status: 500 })
  assert.equal(codeRequested(directory), false)
  fs.writeFileSync(file, '[{"path":')
  assert.equal(codeRequested(directory), false)
  observe({ path: '/auth/v1/otp', status: 200 })
  assert.equal(codeRequested(directory), true)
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

const EVIDENCE = `stage=tests error=x

===== step at failure =====
a garment tag edit survives a relaunch
expect(getByTestId('garment-detail-material')).toHaveText

===== screen at failure =====
picture 1

===== element tree at failure =====
[{"type":"Window"}]

===== device at failure =====
02:41:07.123 CoutureCastStory68 started
`

describe('evidence', () => {
  test('complete evidence has no problem', () => {
    assert.deepEqual(evidenceProblems(EVIDENCE), [])
  })

  for (const [name, change, problem] of [
    [
      'no step',
      ["expect(getByTestId('garment-detail-material')).toHaveText", 'no step'],
      'missing: step at failure',
    ],
    ['no picture', ['picture 1', 'no picture'], 'missing: screen at failure'],
    [
      'no tree',
      ['[{"type":"Window"}]', 'no element tree'],
      'missing: element tree at failure',
    ],
    [
      'no device log',
      ['02:41:07.123 CoutureCastStory68 started', 'unavailable: timed out'],
      'missing: device at failure',
    ],
    ['an empty section', ['picture 1', ''], 'missing: screen at failure'],
    [
      'a lost section',
      ['===== device at failure =====', ''],
      'missing: device at failure',
    ],
    ['an address', ['picture 1', 'picture 1 of a@b.test'], 'not public: email'],
    ['a code', ['picture 1', 'picture 1 with 123456'], 'not public: code'],
  ])
    test(`reports ${name}`, () => {
      const text = EVIDENCE.replace(change[0], change[1])
      assert.notEqual(text, EVIDENCE)
      assert.deepEqual(evidenceProblems(text), [problem])
    })

  test('a picture that was withheld on purpose is no gap', () => {
    const text = EVIDENCE.replace('picture 1', 'picture withheld: the screen may show')
    assert.deepEqual(evidenceProblems(text), [])
  })
})

describe('the verdict', () => {
  const passed = { passed: true, cleanup: true, tests: { expected: 3, selected: 3 } }
  const red = {
    passed: false,
    cleanup: true,
    error:
      'tests_failed: ExpectError: Expected element to have text "Cotton", but got "Wool"',
  }
  const run = { suite: 'specs', fault: 'none', planted: false, evidence: '' }
  const faulted = {
    ...run,
    report: red,
    fault: 'wrong-material',
    planted: true,
    evidence: EVIDENCE,
  }

  test('three passing tests with a clean end are green', () => {
    assert.deepEqual(judge({ ...run, report: passed }), [])
  })
  test('a wrong material that fails its own step is what the control wants', () => {
    assert.deepEqual(judge(faulted), [])
  })

  for (const [name, input, problem] of [
    ['a run that died', { ...run, report: null }, /without a report/],
    [
      'a leftover',
      { ...run, report: { ...passed, cleanup: false } },
      /left something behind/,
    ],
    [
      'too few tests',
      { ...run, report: { ...passed, tests: { expected: 2, selected: 2 } } },
      /^2 of 2 tests passed, at least 3 expected$/,
    ],
    [
      'a selected test that did not pass',
      { ...run, report: { ...passed, tests: { expected: 3, selected: 4 } } },
      /^3 of 4 tests passed/,
    ],
    [
      'a red run without a fault',
      { ...run, report: red, evidence: EVIDENCE },
      /^the run failed: tests_failed/,
    ],
    ['a fault nobody planted', { ...faulted, planted: false }, /never planted/],
    [
      'specs that miss the fault',
      { ...faulted, report: passed },
      /passed with the fault/,
    ],
    ['another fault', { ...faulted, fault: 'stopped-api' }, /another step/],
    [
      'another error',
      { ...faulted, report: { ...red, error: 'tests_failed: timeout' } },
      /another reason/,
    ],
    ['a red run without evidence', { ...faulted, evidence: '' }, /missing: screen/],
  ])
    test(`names ${name}`, () => {
      assert.match(judge(input).join('\n'), problem)
    })

  test('every fault of the workflow is known here', () => {
    const { inputs } = workflows()['mobilewright-ios.yml'].on.workflow_dispatch
    assert.deepEqual(inputs.fault.options, ['none', ...Object.keys(FAULTS)])
    assert.deepEqual(inputs.suite.options, Object.keys(SUITES))
  })
})
