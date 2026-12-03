// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC1 (T3 in backlog-coord/6.15c-test-plan.md): every macOS job outside
// ios-native-jobs.yml runs on macos-26 and selects Xcode 26.4 or later first. Each control breaks
// one rule and must be rejected by its own message; the committed workflows must pass.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  JOBS_WORKFLOW,
  RUNNER,
  XCODE,
  canonicalSelector,
  isMacos,
  macosXcodeProblems,
  runnerValues,
  readWorkflows,
} from './macos-xcode-floor.mjs'

const committed = readWorkflows()
const selector = canonicalSelector(committed)
const fresh = () => JSON.parse(JSON.stringify(committed))

/** A minimal pair: the jobs workflow that holds the selector and one other macOS job. */
function fixture(job) {
  return {
    [JOBS_WORKFLOW]: committed[JOBS_WORKFLOW],
    'fixture.yml': { on: { schedule: [{ cron: '0 5 * * *' }] }, jobs: { mac: job } },
  }
}
const good = () => ({
  'runs-on': RUNNER,
  steps: [
    { uses: 'actions/checkout@v4' },
    { name: 'Select Xcode 26.4 or later', id: 'xcode', env: { XCODE }, run: selector },
    { run: 'swift test' },
  ],
})

describe('macOS jobs build with Xcode 26.4 or later', () => {
  test('the committed workflows pass', () => {
    assert.deepEqual(macosXcodeProblems(committed), [])
  })

  test('the committed workflows still have macOS jobs outside the jobs workflow to guard', () => {
    const guarded = Object.entries(committed)
      .filter(([file]) => file !== JOBS_WORKFLOW)
      .flatMap(([file, workflow]) =>
        Object.entries(workflow?.jobs ?? {})
          .filter(([, job]) => isMacos(job))
          .map(([name]) => `${file} ${name}`)
      )
      .sort()
    assert.deepEqual(guarded, [
      'pr-accessibility-focus.yml ios',
      'pr-share-native-unit.yml swift',
      'watchos-native.yml watchos-native',
    ])
  })

  test('a well-formed job passes', () => {
    assert.deepEqual(macosXcodeProblems(fixture(good())), [])
  })

  const rejected = (title, expected, change) =>
    test(`${title} is rejected`, () => {
      const job = good()
      change(job)
      const problems = macosXcodeProblems(fixture(job))
      assert.ok(
        problems.some((problem) => expected.test(problem)),
        problems.join('\n') || 'no problem raised'
      )
    })

  rejected('a job on macos-15', /runs on "macos-15", not macos-26/, (job) => {
    job['runs-on'] = 'macos-15'
  })
  rejected('a job on macos-latest', /runs on "macos-latest"/, (job) => {
    job['runs-on'] = 'macos-latest'
  })
  rejected('a runner chosen by expression', /runs on "\$\{\{/, (job) => {
    job['runs-on'] = "${{ inputs.canary && 'macos-26' || 'macos-15' }}"
  })
  // CodeRabbit (PR 350): a matrix runner resolves through the matrix before the job is classified.
  rejected('a matrix entry on macos-15', /runs on "macos-15", not macos-26/, (job) => {
    job['runs-on'] = '${{ matrix.os }}'
    job.strategy = { matrix: { os: ['macos-15'] } }
  })
  rejected(
    'a matrix include row on macos-15',
    /runs on "macos-15", not macos-26/,
    (job) => {
      job['runs-on'] = '${{ matrix.runner }}'
      job.strategy = {
        matrix: { include: [{ runner: 'macos-26' }, { runner: 'macos-15' }] },
      }
    }
  )
  test('a matrix job on macos-26 with the selector passes; a Linux matrix job is not a macOS job', () => {
    const job = good()
    job['runs-on'] = '${{ matrix.os }}'
    job.strategy = { matrix: { os: ['macos-26'] } }
    assert.deepEqual(macosXcodeProblems(fixture(job)), [])
    const linux = {
      'runs-on': '${{ matrix.os }}',
      strategy: { matrix: { os: ['ubuntu-24.04'] } },
    }
    assert.equal(isMacos(linux), false)
    assert.deepEqual(runnerValues(linux), ['ubuntu-24.04'])
  })
  test('a mixed runner matrix receives a single actionable diagnostic', () => {
    const job = good()
    job['runs-on'] = '${{ matrix.os }}'
    job.strategy = { matrix: { os: ['macos-26', 'ubuntu-24.04', 'windows-latest'] } }
    assert.deepEqual(macosXcodeProblems(fixture(job)), [
      'fixture.yml mac: split mixed macOS and non-macOS runners into separate jobs',
    ])
  })
  rejected(
    'a job with no selector',
    /first step after checkout must be the Xcode selector/,
    (job) => {
      job.steps.splice(1, 1)
    }
  )
  rejected(
    'a selector after the build',
    /first step after checkout must be the Xcode selector/,
    (job) => {
      job.steps.reverse()
    }
  )
  rejected('a conditional selector', /must not be conditional/, (job) => {
    job.steps[1].if = "github.event_name == 'schedule'"
  })
  rejected("a selector taking Xcode '16.4'", /must take XCODE '26\.4\+'/, (job) => {
    job.steps[1].env = { XCODE: '16.4' }
  })
  rejected('an edited selector', /ios-build's step, unchanged/, (job) => {
    job.steps[1].run = selector.replace('-ge 4', '-ge 3')
  })

  test('a committed macOS job moved back to macos-15 is rejected', () => {
    const files = fresh()
    files['watchos-native.yml'].jobs['watchos-native']['runs-on'] = 'macos-15'
    assert.match(
      macosXcodeProblems(files).join('\n'),
      /watchos-native\.yml watchos-native: runs on "macos-15"/
    )
  })

  test('the selector source is ios-build in the jobs workflow, taking 26.4 or later', () => {
    const files = fresh()
    files[JOBS_WORKFLOW].jobs['ios-build'].steps.find(
      (step) => step.id === 'xcode'
    ).env.XCODE = '16.4'
    assert.throws(() => canonicalSelector(files), /no Xcode 26\.4\+ selector step/)
  })
})
