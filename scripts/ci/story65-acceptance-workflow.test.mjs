// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC1: the Story 6.5 acceptance suites run in CI on main, nightly and on dispatch, never on
// a pull request. The native notification journeys drive Maestro, so they run on dispatch only
// (owner, 2026-12-29; maestro-dispatch-only.test.mjs). The failure this guards against is a
// hollow green: the env flag set but no file selected, a suite that self-skips, or a native job
// that never reaches a notification journey. Each acceptance job therefore names its one file
// and proves from the JSON report that the file ran with every test passed and none skipped.
//
// The 20-minute PR ceiling and the no-macOS-on-PR rule stay with pr-job-ceilings.test.mjs, and
// the iOS job's place in ios-native-jobs.yml with ios-native-workflow.test.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const WORKFLOW = '.github/workflows/story65-acceptance.yml'
const workflow = parse(read(WORKFLOW))
const jobs = workflow.jobs ?? {}

const ACCEPTANCE_FILES = readdirSync(path.join(root, 'apps/api/integration'))
  .filter((name) => name.endsWith('.acceptance.spec.ts'))
  .sort()

/** Every string a job carries: env values, step names, run scripts, with inputs. */
const jobText = (job) => JSON.stringify(job)
const stepsOf = (job) => job.steps ?? []
const runsOf = (job) =>
  stepsOf(job)
    .map((step) => String(step.run ?? ''))
    .join('\n')
/** Job env merged over workflow env, then each step's env (the step wins). */
const envAt = (job, step = {}) => ({ ...workflow.env, ...job.env, ...step.env })

/**
 * The acceptance legs: one per matrix entry for a matrix job, one per plain job. Each leg's
 * `files` are the acceptance files its own entry (or plain job) names.
 */
function acceptanceLegs() {
  const legs = []
  for (const [id, job] of Object.entries(jobs)) {
    if (!/RUN_STORY65_ACCEPTANCE/.test(jobText(job))) continue
    const matrix = job.strategy?.matrix
    const entries = matrix
      ? (matrix.include ??
        Object.entries(matrix)
          .filter(([, values]) => Array.isArray(values))
          .flatMap(([key, values]) => values.map((value) => ({ [key]: value }))))
      : [undefined]
    for (const entry of entries) {
      const text = entry ? JSON.stringify(entry) : jobText(job)
      const files = ACCEPTANCE_FILES.filter((file) =>
        text.includes(file.replace(/\.acceptance\.spec\.ts$/, ''))
      )
      legs.push({ id, job, entry, files })
    }
  }
  return legs
}

describe('Story 6.5 acceptance workflow triggers', () => {
  test('the four acceptance suites the ledger names still exist', () => {
    assert.deepEqual(ACCEPTANCE_FILES, [
      'community-flag-cache-timeline.acceptance.spec.ts',
      'community-push-herd.acceptance.spec.ts',
      'community-realtime-load.acceptance.spec.ts',
      'community-retention-cutoffs.acceptance.spec.ts',
    ])
  })

  test('runs on a push to main, on a schedule and on dispatch', () => {
    const on = workflow.on
    assert.ok(on && typeof on === 'object', 'on is a map')
    assert.deepEqual(on.push?.branches, ['main'])
    assert.ok(Array.isArray(on.schedule) && on.schedule.length > 0, 'nightly cron')
    assert.ok('workflow_dispatch' in on, 'manual dispatch')
  })

  test('never runs on a pull request (minutes-long lanes; PR budget is 20 minutes)', () => {
    assert.equal('pull_request' in workflow.on, false)
    assert.equal('pull_request_target' in workflow.on, false)
  })

  /** Whether a push changing `file` matches the workflow's push path filter. */
  const wakes = (file) => {
    const paths = workflow.on.push.paths
    if (!paths) return true // no filter: every push to main runs it
    let hit = false
    for (const pattern of paths) {
      const negated = pattern.startsWith('!')
      const glob = negated ? pattern.slice(1) : pattern
      const re = new RegExp(
        '^' +
          glob
            .replace(/[.+^${}()|[\]\\]/g, '\\$&')
            .replace(/\*\*\/?/g, '§DS§')
            .replace(/\*/g, '[^/]*')
            .replace(/§DS§/g, '.*') +
          '$'
      )
      if (re.test(file)) hit = !negated
    }
    return hit
  }

  test('the push path filter wakes on the suites, their harness, the runner and the workflow', () => {
    for (const file of [
      ...ACCEPTANCE_FILES.map((name) => `apps/api/integration/${name}`),
      'apps/api/integration/helpers/community-engagement-harness.ts',
      'apps/api/integration/helpers/community-acceptance.ts',
      'apps/api/src/modules/community/community-engagement.service.ts',
      'apps/api/vitest.config.ts',
      'scripts/run-story65-native.mjs',
      'maestro/story65/community-notification-tap.yaml',
      WORKFLOW,
    ]) {
      assert.ok(wakes(file), `a change to ${file} must wake the workflow on main`)
    }
  })

  // Review L2: every file the jobs run or read, directly or through a local composite action, and
  // every repository module those scripts import, must wake the workflow on main. Otherwise a
  // main push that breaks the lane waits for the nightly run to say so.
  test('the push path filter covers every direct input and the local modules they import', () => {
    const inputs = new Set()
    const queue = []
    const add = (file) => {
      const clean = path.normalize(file)
      if (!/^(scripts|\.github|apps|packages|maestro|supabase)\//.test(clean)) return
      if (inputs.has(clean) || !existsSync(path.join(root, clean))) return
      if (!statSync(path.join(root, clean)).isFile()) return
      inputs.add(clean)
      queue.push(clean)
    }
    const PATH_REF =
      /(?:^|[\s"'=(])((?:scripts|\.github)\/[\w./-]+\.(?:mjs|cjs|js|sh|json|env|ya?ml))/g
    const pathsIn = (text) => [...String(text ?? '').matchAll(PATH_REF)].map((m) => m[1])
    const withoutComments = (text) =>
      String(text ?? '')
        .split('\n')
        .filter((line) => !/^\s*(#|\/\/)/.test(line))
        .join('\n')
    /** What steps run: run bodies, with.script, env values, local composite actions. */
    const stepInputs = (steps) =>
      (steps ?? []).flatMap((step) => [
        ...pathsIn(withoutComments(step.run)),
        ...pathsIn(step.with?.script),
        ...Object.values(step.env ?? {}).flatMap(pathsIn),
        ...(String(step.uses ?? '').startsWith('./.github/actions/')
          ? [`${step.uses.slice(2)}/action.yml`]
          : []),
      ])
    for (const job of Object.values(jobs))
      for (const file of stepInputs(job.steps)) add(file)
    while (queue.length) {
      const file = queue.shift()
      const text = read(file)
      if (file.endsWith('action.yml')) {
        for (const ref of stepInputs(parse(text).runs?.steps)) add(ref)
      } else if (file.endsWith('.sh')) {
        for (const ref of pathsIn(withoutComments(text))) add(ref)
      } else if (/\.(mjs|cjs|js)$/.test(file)) {
        for (const m of text.matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
          add(path.join(path.dirname(file), m[1]))
        }
      }
    }
    assert.ok(
      inputs.has('scripts/ci/story65-native-journeys.mjs'),
      'the walk found the driver'
    )
    assert.ok(
      inputs.has('.github/actions/configure-ci-supabase-ports/action.yml'),
      'the walk followed a composite action'
    )
    const missed = [...inputs].filter((file) => !wakes(file)).sort()
    assert.deepEqual(
      missed,
      [],
      `inputs a main push would not wake on:\n${missed.join('\n')}`
    )
  })

  test('every job has a timeout', () => {
    for (const [id, job] of Object.entries(jobs)) {
      if (job.uses) continue
      assert.ok(Number(job['timeout-minutes']) > 0, `${id} has timeout-minutes`)
    }
  })

  test('no macOS job here: the iOS journeys run in ios-native.yml, on dispatch only', () => {
    for (const [id, job] of Object.entries(jobs)) {
      assert.doesNotMatch(String(job['runs-on'] ?? ''), /macos/i, id)
    }
  })
})

describe('Story 6.5 acceptance jobs', () => {
  const legs = acceptanceLegs()

  test('one leg per suite, each naming exactly its own file', () => {
    assert.equal(legs.length, ACCEPTANCE_FILES.length, 'one leg per acceptance file')
    for (const leg of legs) {
      assert.equal(
        leg.files.length,
        1,
        `${leg.id} ${JSON.stringify(leg.entry)} names one file`
      )
    }
    assert.deepEqual(legs.map((leg) => leg.files[0]).sort(), ACCEPTANCE_FILES)
  })

  for (const leg of acceptanceLegs()) {
    const name = `${leg.id}${leg.entry ? ` ${JSON.stringify(leg.entry)}` : ''}`

    test(`${name}: sets RUN_STORY65_ACCEPTANCE=true where vitest runs`, () => {
      const vitestSteps = stepsOf(leg.job).filter((step) =>
        /vitest/.test(String(step.run ?? ''))
      )
      assert.ok(vitestSteps.length > 0, 'a step runs vitest')
      for (const step of vitestSteps) {
        assert.equal(String(envAt(leg.job, step).RUN_STORY65_ACCEPTANCE), 'true')
      }
    })

    test(`${name}: runs vitest on one named file with a JSON report, never a bare directory`, () => {
      const runs = runsOf(leg.job)
      assert.match(runs, /--reporter[= ]json/, 'JSON reporter')
      assert.match(runs, /--outputFile/, 'report written to a file')
      assert.match(runs, /acceptance\.spec\.ts|\$\{\{\s*matrix\./, 'the file is named')
      assert.doesNotMatch(runs, /passWithNoTests/, 'zero files must fail')
    })

    test(`${name}: a later step fails unless the report shows the file ran, all passed, none skipped`, () => {
      const steps = stepsOf(leg.job)
      const runIndex = steps.findIndex((step) => /vitest/.test(String(step.run ?? '')))
      const check = steps
        .slice(runIndex + 1)
        .find((step) =>
          /numPassedTests|numTotalTests|testResults/.test(String(step.run ?? ''))
        )
      assert.ok(check, 'a report check step follows the vitest step')
      const body = String(check.run)
      assert.match(body, /numPendingTests|pending|skipped/, 'checks skipped tests')
      assert.match(body, /numFailedTests|failed/, 'checks failed tests')
      assert.match(body, /numTotalTests|testResults/, 'checks that tests ran at all')
      // The check must run when vitest failed too, or a crash before the report is invisible.
      assert.match(
        String(check.if ?? ''),
        /always\(\)|!cancelled\(\)|failure/,
        'runs after a failure'
      )
    })

    test(`${name}: pg17 and Redis services, owned Redis URL and isolated database`, () => {
      const services = leg.job.services ?? {}
      const images = Object.values(services).map((svc) => String(svc.image ?? ''))
      assert.ok(
        images.some((image) => /^postgres:17/.test(image)),
        `pg17 service (${images})`
      )
      assert.ok(
        images.some((image) => /^redis:/.test(image)),
        `Redis service (${images})`
      )
      const vitestStep = stepsOf(leg.job).find((step) =>
        /vitest/.test(String(step.run ?? ''))
      )
      const env = envAt(leg.job, vitestStep)
      assert.match(
        String(env.STORY65_OWNED_REDIS_URL ?? ''),
        /^redis:\/\/(127\.0\.0\.1|localhost):\d+/
      )
      for (const key of ['DATABASE_URL', 'INTEGRATION_TEST_DATABASE_URL']) {
        if (env[key] === undefined) continue
        assert.doesNotMatch(
          String(env[key]),
          /:54322\b/,
          `${key} never the default local Supabase`
        )
      }
    })

    test(`${name}: uploads its report and evidence even on failure`, () => {
      const upload = stepsOf(leg.job).find((step) =>
        /upload-artifact/.test(String(step.uses ?? ''))
      )
      assert.ok(upload, 'an upload step')
      assert.match(String(upload.if ?? ''), /always\(\)|!cancelled\(\)/)
    })
  }
})

describe('the acceptance report check, executed', () => {
  const suite = 'community-push-herd'
  /** The check step's script from the workflow, run against `report` (null: no report file). */
  function check(report) {
    const [, job] = Object.entries(jobs).find(([, j]) =>
      /RUN_STORY65_ACCEPTANCE/.test(jobText(j))
    )
    const step = stepsOf(job).find((s) => /numPendingTests/.test(String(s.run ?? '')))
    const body = String(step.run).match(/<<'JS'\n([\s\S]*?)\nJS\s*$/)
    assert.ok(body, 'the check is a node heredoc')
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-report-'))
    try {
      mkdirSync(path.join(dir, '.cache/story65'), { recursive: true })
      if (report)
        writeFileSync(
          path.join(dir, `.cache/story65/${suite}.json`),
          JSON.stringify(report)
        )
      return spawnSync(process.execPath, ['--input-type=module', '-e', body[1]], {
        cwd: dir,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, SUITE: suite },
      }).status
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const file = `/home/runner/work/couture-cast/apps/api/integration/${suite}.acceptance.spec.ts`
  const report = (overrides = {}) => ({
    testResults: [{ name: file }],
    numTotalTests: 3,
    numPassedTests: 3,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    ...overrides,
  })

  test('passes the one named file with every test passed', () => {
    assert.equal(check(report()), 0)
  })

  for (const [name, bad] of [
    ['no report file', null],
    [
      'no file ran (the env flag missing)',
      report({ testResults: [], numTotalTests: 0, numPassedTests: 0 }),
    ],
    [
      'another file ran',
      report({ testResults: [{ name: file.replace(suite, 'community-realtime-load') }] }),
    ],
    ['two files ran', report({ testResults: [{ name: file }, { name: file }] })],
    ['a test skipped', report({ numPassedTests: 2, numPendingTests: 1 })],
    ['a test failed', report({ numPassedTests: 2, numFailedTests: 1 })],
    ['a todo test', report({ numPassedTests: 2, numTodoTests: 1 })],
    ['zero tests in the file', report({ numTotalTests: 0, numPassedTests: 0 })],
  ]) {
    test(`fails when ${name}`, () => {
      assert.notEqual(check(bad), 0)
    })
  }
})

describe('Story 6.5 native notification journeys', () => {
  const NATIVE_RUNNER = 'scripts/run-story65-native.mjs'
  const JOURNEYS = [
    'notification-permission.yaml',
    'android-tap-shade-notification.yaml',
    'ios-tap-notification.yaml',
    'community-notification-tap.yaml',
  ]

  /** maestro/story65 files the runner calls, plus everything they reach through runFlow. */
  function reachableFlows() {
    const runner = read(NATIVE_RUNNER)
    const direct = [...runner.matchAll(/maestro\(\s*'([^']+\.yaml)'/g)].map((m) => m[1])
    const seen = new Set()
    const queue = [...direct]
    while (queue.length) {
      const file = queue.pop()
      if (seen.has(file)) continue
      seen.add(file)
      const full = path.join(root, 'maestro/story65', file)
      if (!existsSync(full)) continue
      const text = readFileSync(full, 'utf8')
      for (const m of text.matchAll(/(?:runFlow:\s*|file:\s*)([\w./-]+\.yaml)/g)) {
        queue.push(path.normalize(m[1]))
      }
    }
    return seen
  }

  test('the runner reaches all four journeys the ledger names', () => {
    const reachable = reachableFlows()
    for (const journey of JOURNEYS) {
      assert.ok(reachable.has(journey), `${journey} reachable from ${NATIVE_RUNNER}`)
    }
  })

  // Story 8.8 CI run 46832064922: the fallback notice follows the first feed card (CC-7.11 D4),
  // below the fold under a tall card, so the tap flow must scroll to it, never wait for it.
  test('the fallback destination scrolls to the notice the first card can push off screen', () => {
    const flow = parse(
      read('maestro/story65/community-notification-tap.yaml').split('\n---\n')[1]
    )
    const fallback = flow.find(
      (step) => step.runFlow?.when?.true === "${MAESTRO_EXPECT == 'fallback'}"
    )
    assert.ok(fallback, 'a fallback branch')
    const commands = fallback.runFlow.commands
    const scroll = commands.findIndex(
      (command) => command.scrollUntilVisible?.element?.id === 'deep-link-info-banner'
    )
    const invalid = commands.findIndex(
      (command) => command.assertVisible === '${MAESTRO_INVALID}'
    )
    assert.ok(scroll >= 0, 'scrollUntilVisible the deep-link-info-banner')
    assert.ok(invalid > scroll, 'the invalid-link copy is asserted after the scroll')
    assert.ok(
      !commands.some(
        (command) => command.extendedWaitUntil?.visible?.id === 'deep-link-info-banner'
      ),
      'no on-screen wait for a notice that can sit below the fold'
    )
  })

  test('the runner holds no machine-local tool path', () => {
    const runner = read(NATIVE_RUNNER)
    assert.doesNotMatch(runner, /['"`]\/Users\//, 'no /Users/ literal')
    assert.doesNotMatch(runner, /\/opt\/homebrew/, 'no /opt/homebrew literal')
  })

  const androidJob = ['android-notifications', jobs['android-notifications']]

  test('the Android job runs the journeys on Linux', () => {
    const [id, job] = androidJob
    assert.ok(job, 'story65-acceptance.yml has an android-notifications job')
    assert.match(String(job['runs-on']), /ubuntu/, `${id} runs on ubuntu`)
  })

  /** The emulator step and the wrapper its `with.script` runs, read from disk. */
  function emulatorWrapper() {
    const [, job] = androidJob
    const step = stepsOf(job).find((s) =>
      /reactivecircus\/android-emulator-runner/.test(String(s.uses ?? ''))
    )
    assert.ok(step, 'the journeys run inside the emulator action')
    const script = String(step.with?.script ?? '').trim()
    const ref = script.match(/^bash (scripts\/ci\/[\w-]+\.sh)$/)
    assert.ok(
      ref,
      `with.script runs one wrapper with bash, got ${JSON.stringify(script)}`
    )
    return { step, file: ref[1], text: read(ref[1]) }
  }

  test('the emulator wrapper stops at the first failure and hands off to the journeys driver', () => {
    const { file, text } = emulatorWrapper()
    assert.match(text, /^set -euo pipefail$/m, `${file} uses set -euo pipefail`)
    assert.match(
      text,
      /^node scripts\/ci\/story65-native-journeys\.mjs journeys --platform android --device "\$ANDROID_SERIAL"$/m,
      `${file} runs the driver's journeys command for Android`
    )
  })

  test('the journeys driver drives every command and case through the runner', () => {
    // The plan itself is exercised in story65-native-journeys.test.mjs; this pins that the
    // driver the wrapper calls is the one whose plan names every case.
    const file = 'scripts/ci/story65-native-journeys.mjs'
    const text = read(file)
    assert.match(text, /run-story65-native\.mjs/, `${file} calls the runner`)
    for (const word of [
      'prepare',
      'signin',
      'permission',
      'tap',
      'denied',
      'granted',
      'revoked',
      'warm',
      'background',
      'cold',
      'expired',
      'unavailable',
    ]) {
      assert.match(text, new RegExp(`'${word}'`), `${file}: ${word}`)
    }
  })

  describe('the emulator wrapper, run against stub tools', () => {
    /**
     * Runs the wrapper with adb, the emulator binary and node replaced by stubs that log their
     * arguments. `kvm` is what `emulator -accel-check` prints, `pmPath` what
     * `adb shell pm path` prints, `nodeExit` the journeys driver's exit status.
     */
    function runWrapper({ kvm = true, pmPath = true, nodeExit = 0 } = {}) {
      const { file } = emulatorWrapper()
      const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-wrapper-'))
      try {
        const bin = path.join(dir, 'bin')
        const sdk = path.join(dir, 'sdk')
        mkdirSync(bin)
        mkdirSync(path.join(sdk, 'emulator'), { recursive: true })
        const log = path.join(dir, 'calls.log')
        const stub = (target, body) => {
          writeFileSync(target, `#!/usr/bin/env bash\n${body}\n`)
          chmodSync(target, 0o755)
        }
        stub(
          path.join(sdk, 'emulator', 'emulator'),
          kvm
            ? 'echo "accel:"; echo "0"; echo "KVM (version 12) is installed and usable."'
            : 'echo "accel:"; echo "KVM is not installed on this machine"'
        )
        stub(
          path.join(bin, 'adb'),
          `echo "adb $*" >> "${log}"\n` +
            (pmPath
              ? 'if [ "$3 $4 $5" = "shell pm path" ]; then echo "package:/data/app/base.apk"; fi'
              : '')
        )
        stub(path.join(bin, 'node'), `echo "node $*" >> "${log}"\nexit ${nodeExit}`)
        const result = spawnSync('bash', [file], {
          cwd: root,
          encoding: 'utf8',
          env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, ANDROID_HOME: sdk },
        })
        const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
        return { status: result.status, calls }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    test('a usable emulator installs the client, checks its id, then runs the journeys', () => {
      const { status, calls } = runWrapper()
      assert.equal(status, 0)
      const install = calls.findIndex((c) => /^adb -s emulator-5554 install -r /.test(c))
      const check = calls.findIndex((c) =>
        c.startsWith('adb -s emulator-5554 shell pm path com.couturecast.story65')
      )
      const journeys = calls.indexOf(
        'node scripts/ci/story65-native-journeys.mjs journeys --platform android --device emulator-5554'
      )
      assert.ok(install >= 0 && check > install && journeys > check, calls.join('\n'))
    })

    test('an emulator without usable KVM stops before installing anything', () => {
      const { status, calls } = runWrapper({ kvm: false })
      assert.notEqual(status, 0)
      assert.deepEqual(calls, [])
    })

    test('a client that is not com.couturecast.story65 stops before the journeys', () => {
      const { status, calls } = runWrapper({ pmPath: false })
      assert.notEqual(status, 0)
      assert.ok(!calls.some((c) => c.startsWith('node ')), calls.join('\n'))
    })

    test('a failed journey fails the wrapper with its status', () => {
      assert.equal(runWrapper({ nodeExit: 3 }).status, 3)
    })
  })

  test('the Android job keeps OTPs and the Auth Admin key out of artifacts', () => {
    const [, job] = androidJob
    for (const step of stepsOf(job).filter((s) =>
      /upload-artifact/.test(String(s.uses ?? ''))
    )) {
      const uploaded = String(step.with?.path ?? '')
      assert.doesNotMatch(uploaded, /\.env|auth|secret|otp/i, `upload path ${uploaded}`)
    }
  })
})
