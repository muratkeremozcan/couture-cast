// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Story 6.15 (Antigravity r6 P3, TEA ruling): android-native.yml runs the release AAB ABI check,
// the minifiedDebuggable evidence and the network-timeout flow nightly and on a manual dispatch,
// never on a pull request or a merge. Each control below breaks one rule and must be rejected;
// the committed workflow and script must pass all of them.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { killOwned } from '../lib/owned-process.mjs'
import {
  CLIENT_BUILD,
  GOOGLE_CLIENT_BUILD,
  GOOGLE_JOB,
  GOOGLE_PREBUILD_ENV,
  GOOGLE_SCRIPT,
  JOBS,
  LIMITS,
  LIVE_FONT_ARTIFACTS,
  LIVE_FONT_EMULATOR,
  LIVE_FONT_ENV,
  LIVE_FONT_JOB,
  LIVE_FONT_RUN,
  MINIFIED_EVIDENCE,
  NETWORK_JOB,
  NETWORK_SCRIPT,
  RELEASE_ABIS,
  RELEASE_ABI_LIST,
  RELEASE_BUILD,
  RELEASE_JOB,
  R8_REFLECTION_EVIDENCE,
  TEST_STORE_JOB,
  UPGRADE_JOB,
  androidNativeProblems,
  readAndroidNative,
} from './android-native-workflow.mjs'
import { SHIPPED_ABIS } from './android-release-abis.mjs'
import { STAGED_ABIS } from '../lib/story68-worklets-staging.mjs'

const source = readAndroidNative()
const fresh = () => JSON.parse(JSON.stringify(source.workflow))
const onOf = (workflow) => workflow.on ?? workflow[true]
const step = (job, predicate) => job.steps.find(predicate)
const rejected = (title, expected, change) =>
  test(`${title} is rejected`, () => {
    const workflow = fresh()
    const script = change(workflow, source.script) ?? source.script
    const problems = androidNativeProblems(workflow, script, source.googleScript)
    assert.ok(
      problems.some((problem) => expected.test(problem)),
      problems.join('\n') || 'no problem raised'
    )
  })
const release = (workflow) => workflow.jobs[RELEASE_JOB]
const network = (workflow) => workflow.jobs[NETWORK_JOB]

describe('android-native.yml', () => {
  test('the committed workflow and script pass', () => {
    assert.deepEqual(
      androidNativeProblems(source.workflow, source.script, source.googleScript),
      []
    )
  })

  test('defaults to every nightly job and isolates an explicit startup-only dispatch', () => {
    const { workflow } = source
    const lane = 'minified-test-store-startup'
    const { inputs } = onOf(workflow).workflow_dispatch
    assert.equal(inputs.lane.type, 'choice')
    assert.equal(inputs.lane.default, 'all')
    assert.deepEqual(inputs.lane.options, ['all', lane])
    for (const [name, job] of Object.entries(workflow.jobs)) {
      assert.equal(
        job.if,
        name === TEST_STORE_JOB ? undefined : `\${{ inputs.lane != '${lane}' }}`,
        name
      )
    }
    assert.match(workflow.concurrency.group, /inputs\.lane \|\| 'all'/)
  })

  test('runs nightly and on a manual dispatch only, on Linux, with fixed limits', () => {
    const { workflow } = source
    assert.deepEqual(Object.keys(onOf(workflow)).sort(), [
      'schedule',
      'workflow_dispatch',
    ])
    assert.deepEqual(Object.keys(workflow.jobs).sort(), [
      GOOGLE_JOB,
      LIVE_FONT_JOB,
      NETWORK_JOB,
      RELEASE_JOB,
      TEST_STORE_JOB,
      UPGRADE_JOB,
    ])
    assert.deepEqual(LIMITS, {
      [RELEASE_JOB]: 120,
      [NETWORK_JOB]: 60,
      [GOOGLE_JOB]: 75,
      [LIVE_FONT_JOB]: 150,
      [TEST_STORE_JOB]: 120,
      [UPGRADE_JOB]: 360,
    })
    for (const [name, limit] of Object.entries(LIMITS)) {
      assert.equal(workflow.jobs[name]['runs-on'], 'ubuntu-latest')
      assert.equal(workflow.jobs[name]['timeout-minutes'], limit)
    }
    assert.equal(
      step(release(workflow), (row) => row.id === 'android_build')['timeout-minutes'],
      100
    )
    assert.equal(
      step(network(workflow), (row) => row.id === 'client_build')['timeout-minutes'],
      35
    )
    assert.equal(
      step(network(workflow), (row) => row.id === 'network_timeout')['timeout-minutes'],
      25
    )
  })

  test('builds the AAB of every ABI and the minifiedDebuggable APK, then checks both', () => {
    const job = release(source.workflow)
    assert.equal(step(job, (row) => row.id === 'android_build').run, RELEASE_BUILD)
    assert.ok(
      step(job, (row) => row.id === 'minified_debuggable').run.includes(MINIFIED_EVIDENCE)
    )
    assert.ok(step(job, (row) => row.id === 'release_abis').run.includes(RELEASE_ABIS))
  })

  // TEA, 2026-11-13: the release run goes through the Worklets staging for the four ABIs the AAB
  // ships, the ABI check expects and the Release staging accepts.
  test('stages and builds exactly the shipped ABIs through the Worklets staging', () => {
    const abis = RELEASE_ABI_LIST.split(',')
    assert.deepEqual([...abis].sort(), [...SHIPPED_ABIS].sort())
    assert.deepEqual(abis, STAGED_ABIS.Release)
    assert.ok(RELEASE_BUILD.startsWith('node scripts/ci/worklets-staged-gradle.mjs '))
    assert.ok(
      RELEASE_BUILD.includes(`--configuration Release --abis ${RELEASE_ABI_LIST} `)
    )
    assert.ok(RELEASE_BUILD.includes(` -PreactNativeArchitectures=${RELEASE_ABI_LIST} `))
    assert.ok(
      RELEASE_BUILD.includes('--evidence "$RUNNER_TEMP/android-release-builds/worklets"')
    )
    const build = step(release(source.workflow), (row) => row.id === 'android_build')
    assert.equal(build['working-directory'], undefined)
    assert.deepEqual(build.env, { NODE_ENV: 'production' })
  })

  test('runs the network-timeout flow from the debug client on an emulator', () => {
    const job = network(source.workflow)
    assert.equal(step(job, (row) => row.id === 'client_build').run, CLIENT_BUILD)
    const flow = step(job, (row) => row.id === 'network_timeout')
    assert.equal(flow.uses, 'reactivecircus/android-emulator-runner@v2')
    assert.equal(flow.with.script, `bash ${NETWORK_SCRIPT}`)
    assert.equal(flow.if, undefined)
  })

  // Triggers.
  for (const [title, change] of [
    ['a pull_request trigger', (on) => (on.pull_request = {})],
    ['a pull_request_target trigger', (on) => (on.pull_request_target = {})],
    ['a merge trigger', (on) => (on.push = { branches: ['main'] })],
    [
      'a dispatch input',
      (on) => (on.workflow_dispatch = { inputs: { ref: { type: 'string' } } }),
    ],
    ['no dispatch', (on) => delete on.workflow_dispatch],
  ])
    rejected(
      title,
      /runs nightly and on manual dispatch with the bounded lane selector/,
      (workflow) => change(onOf(workflow))
    )
  rejected(
    'startup-only is the default dispatch',
    /bounded lane selector/,
    (workflow) => {
      onOf(workflow).workflow_dispatch.inputs.lane.default = 'minified-test-store-startup'
    }
  )
  rejected(
    'a dispatch can cancel the other scope',
    /separate concurrency groups/,
    (workflow) => {
      workflow.concurrency.group =
        'android-native-${{ github.event_name }}-${{ github.sha }}'
    }
  )
  rejected(
    'a release build is eligible for startup-only dispatch',
    /isolated startup dispatch selection/,
    (workflow) => {
      delete release(workflow).if
    }
  )
  for (const cron of ['37 3 * * 1', '*/5 * * * *', '37 3 1 1 *'])
    rejected(`a schedule of ${cron}`, /one nightly schedule/, (workflow) => {
      onOf(workflow).schedule = [{ cron }]
    })
  rejected('write access', /contents: read only/, (workflow) => {
    workflow.permissions = { contents: 'write' }
  })
  rejected('a third job', /holds exactly/, (workflow) => {
    workflow.jobs.extra = { 'runs-on': 'ubuntu-latest', steps: [{ run: 'echo' }] }
  })
  rejected('a secret in reach', /may not read a secret/, (workflow) => {
    step(release(workflow), (row) => row.id === 'android_build').env.TOKEN =
      '${{ secrets.EXPO_TOKEN }}'
  })

  // Each job.
  for (const name of JOBS) {
    const job = (workflow) => workflow.jobs[name]
    rejected(
      `${name} on macOS`,
      new RegExp(`${name}: ubuntu-latest runner required`),
      (w) => {
        job(w)['runs-on'] = 'macos-15'
      }
    )
    rejected(`${name} without a limit`, new RegExp(`${name}: limit must be`), (w) => {
      delete job(w)['timeout-minutes']
    })
    rejected(
      `${name} only on a dispatch`,
      new RegExp(
        `${name}: preserves the full run and the isolated startup dispatch selection`
      ),
      (w) => {
        job(w).if = "github.event_name == 'workflow_dispatch'"
      }
    )
    rejected(
      `${name} that may fail`,
      new RegExp(`${name}: failures must remain visible`),
      (w) => {
        job(w)['continue-on-error'] = true
      }
    )
    rejected(`${name} with a disabled step`, /has a condition that disables it/, (w) => {
      job(w).steps[3].if = 'false'
    })
    rejected(
      `${name} with a step longer than the job`,
      /every step limit stays inside/,
      (w) => {
        job(w).steps.find((row) => row['timeout-minutes'])['timeout-minutes'] = 600
      }
    )
  }
  // The live font legs upload two artifacts (android-native.yml android-live-font below).
  for (const name of [RELEASE_JOB, NETWORK_JOB, GOOGLE_JOB]) {
    const job = (workflow) => workflow.jobs[name]
    // The evidence upload is the job's last upload; a Supabase start-log upload may precede it.
    const upload = (w) =>
      job(w)
        .steps.filter((row) => String(row.uses).startsWith('actions/upload-artifact'))
        .at(-1)
    for (const [what, change] of [
      ['kept for 90 days', (row) => (row.with['retention-days'] = 90)],
      ['kept for the default', (row) => delete row.with['retention-days']],
      ['that may be missing', (row) => (row.with['if-no-files-found'] = 'warn')],
      ['only on success', (row) => (row.if = 'success()')],
    ])
      rejected(
        `${name} evidence ${what}`,
        new RegExp(`${name}: upload its evidence once`),
        (w) => change(upload(w))
      )
    rejected(
      `${name} without evidence`,
      new RegExp(`${name}: upload its evidence once`),
      (w) => {
        job(w).steps = job(w).steps.filter((row) => row !== upload(w))
      }
    )
    rejected(
      `${name} without the prebuild`,
      new RegExp(`${name}: generate the Android project`),
      (w) => {
        job(w).steps = job(w).steps.filter(
          (row) => !String(row.run).includes('expo prebuild')
        )
      }
    )
  }

  // The release builds.
  const build = (w) => step(release(w), (row) => row.id === 'android_build')
  rejected(
    'a release build without the minifiedDebuggable APK',
    /the build .*does not execute/,
    (w) => {
      build(w).run = './gradlew :app:bundleRelease --console=plain\n'
    }
  )
  rejected('a release build without the AAB', /the build .*does not execute/, (w) => {
    build(w).run = './gradlew :app:assembleMinifiedDebuggable --console=plain\n'
  })
  rejected('a release build of one ABI', /every shipped ABI/, (w) => {
    build(w).run = `${RELEASE_BUILD} -PreactNativeArchitectures=x86_64\n`
  })
  rejected(
    'a plain release build without the Worklets staging',
    /the build .*does not execute/,
    (w) => {
      build(w).run =
        './gradlew :app:bundleRelease :app:assembleMinifiedDebuggable --console=plain\n'
      build(w)['working-directory'] = 'apps/mobile/android'
    }
  )
  rejected(
    'a staged release of three ABIs',
    /staging and building every shipped ABI/,
    (w) => {
      build(w).run = RELEASE_BUILD.replaceAll(
        RELEASE_ABI_LIST,
        'armeabi-v7a,arm64-v8a,x86_64'
      )
    }
  )
  rejected(
    'a release build inside apps/mobile/android',
    /from the repository root/,
    (w) => {
      build(w)['working-directory'] = 'apps/mobile/android'
    }
  )
  rejected('a release build whose failure is ignored', /the build must exist/, (w) => {
    build(w).run = `${RELEASE_BUILD} || true\n`
  })
  rejected(
    'a release build without the WorkDatabase reflection check',
    /does not execute.*sdk58-r8-reflection/,
    (w) => {
      const check = step(release(w), (row) => row.id === 'minified_debuggable')
      check.run = check.run.replace(R8_REFLECTION_EVIDENCE + '\n', '')
    }
  )
  for (const id of ['minified_debuggable', 'release_abis']) {
    const check = (w) => step(release(w), (row) => row.id === id)
    rejected(`the ${id} check removed`, /must exist/, (w) => {
      release(w).steps = release(w).steps.filter((row) => row.id !== id)
    })
    rejected(`the ${id} check after a failed build`, /must exist, run on/, (w) => {
      check(w).if = 'always()'
    })
    rejected(
      `the ${id} check without pipefail`,
      /hides a failure in its pipeline/,
      (w) => {
        check(w).run = check(w).run.replace('set -euo pipefail\n', '')
      }
    )
    rejected(`the ${id} check commented out`, /does not execute/, (w) => {
      check(w).run = check(w)
        .run.split('\n')
        .map((line) => (line.startsWith('node ') ? `# ${line}` : line))
        .join('\n')
    })
  }
  rejected('the ABI check on the APK', /the ABI check does not execute/, (w) => {
    const row = step(release(w), (item) => item.id === 'release_abis')
    row.run = row.run.replace(
      'bundle/release/app-release.aab',
      'apk/release/app-release.apk'
    )
  })

  // The network-timeout flow.
  const flow = (w) => step(network(w), (row) => row.id === 'network_timeout')
  rejected(
    'the flow skipped after a failed build',
    /run bash scripts\/ci\/android-network-timeout.sh/,
    (w) => {
      flow(w).if = 'always()'
    }
  )
  rejected(
    'another emulator script',
    /run bash scripts\/ci\/android-network-timeout.sh/,
    (w) => {
      flow(w).with.script = 'bash scripts/ci/share-card-android.sh'
    }
  )
  // Diag run 44008046979: the build's daemons held about 5.5 GB through the emulator step.
  rejected('the emulator beside the build daemons', /stop its daemons/, (w) => {
    network(w).steps = network(w).steps.filter(
      (row) => !String(row.run).includes('stop-gradle-daemons.sh')
    )
  })
  rejected('the flow without Maestro', /install Maestro/, (w) => {
    network(w).steps = network(w).steps.filter(
      (row) => !String(row.run).includes('maestro-install.mjs')
    )
  })
  rejected('a Release client for the flow', /the client build does not execute/, (w) => {
    step(network(w), (row) => row.id === 'client_build').run =
      './gradlew :app:assembleRelease -PreactNativeArchitectures=x86_64 --console=plain\n'
  })
  for (const [title, from, to, expected] of [
    [
      'a tarpit on another port',
      '--port 4010',
      '--port 4011',
      /does not start: node scripts\/lib\/network-tarpit/,
    ],
    [
      'Metro pointed at a live API',
      'http://10.0.2.2:4010',
      'http://10.0.2.2:4000',
      /does not start: \(cd apps\/mobile/,
    ],
    [
      'Metro with no member token',
      'EXPO_PUBLIC_E2E_ACCESS_TOKEN=network-timeout-member-placeholder ',
      '',
      /does not start: \(cd apps\/mobile/,
    ],
    [
      'a signed-out Metro',
      'EXPO_PUBLIC_E2E_AUTH_MODE=member',
      'EXPO_PUBLIC_E2E_AUTH_MODE=real',
      /does not start: \(cd apps\/mobile/,
    ],
    [
      'the flow on another app',
      'MAESTRO_APP_ID=com.couturecast.app',
      'MAESTRO_APP_ID=com.couturecast.story68',
      /does not execute: "\$HOME\/.maestro/,
    ],
    [
      'the flow on another Metro',
      '10.0.2.2%3A8081',
      '10.0.2.2%3A8089',
      /does not execute: "\$HOME\/.maestro/,
    ],
    [
      'another flow',
      'maestro/network-timeout/dev-client-timeout.yaml',
      'maestro/home.yaml',
      /does not execute: "\$HOME\/.maestro/,
    ],
    ['a lax shell', 'set -euo pipefail', 'set -u', /one strict shell/],
    [
      'a flow whose failure is ignored',
      'maestro/network-timeout/dev-client-timeout.yaml\n',
      'maestro/network-timeout/dev-client-timeout.yaml || true\n',
      /ignore no other status|does not execute/,
    ],
    [
      'no check that the tarpit lives',
      'kill -0 "$tarpit"\n',
      '',
      /does not execute: kill -0/,
    ],
  ])
    rejected(title, expected, (_, script) => {
      assert.ok(script.includes(from), from)
      return script.replace(from, to)
    })
})

// The emulator script as bash runs it, with every command it calls stubbed: it passes when the
// tarpit, Metro and the flow pass, and fails when any one of them does not.
describe('android-network-timeout.sh', () => {
  const script = path.resolve(NETWORK_SCRIPT)
  const MANIFEST = JSON.stringify({
    launchAsset: {
      url: 'http://10.0.2.2:8081/apps/mobile/index.ts.bundle?platform=android&dev=true&transform.engine=hermes',
    },
  })
  // `expectLeak`: the caller expects Metro's grandchild to survive, so it is read at once rather
  // than given time to exit. Every stub process left behind is killed before the run returns.
  const run = (env = {}, { scriptText, expectLeak = false } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'android-network-timeout-'))
    const leftovers = []
    try {
      const target = scriptText ? path.join(dir, 'variant.sh') : script
      if (scriptText) fs.writeFileSync(target, scriptText)
      const bin = path.join(dir, 'bin')
      const maestroBin = path.join(dir, 'home/.maestro/bin')
      fs.mkdirSync(bin)
      fs.mkdirSync(maestroBin, { recursive: true })
      fs.mkdirSync(path.join(dir, 'work/apps/mobile'), { recursive: true })
      const stub = (file, body) =>
        fs.writeFileSync(
          file,
          `#!/bin/sh\necho "$(basename "$0") $*" >> "${dir}/calls"\n${body}\n`,
          {
            mode: 0o755,
          }
        )
      // The tarpit stub lives as long as Metro's, so a slow Metro start cannot outlast it. The
      // manifest reader is the real one.
      stub(
        path.join(bin, 'node'),
        `if [ "$1" = scripts/lib/expo-manifest-bundle-url.mjs ]; then shift; exec "${process.execPath}" "${path.resolve('scripts/lib/expo-manifest-bundle-url.mjs')}" "$@"; fi\n[ -n "$TARPIT_DIES" ] && exit 1\necho $$ >> "${dir}/stub-pids"\nexec /bin/sleep 30`
      )
      // Metro's stub records the env it got and leaves a grandchild, as npx and expo start do. It
      // publishes the grandchild's pid in one rename, so a reader never sees half a pid.
      stub(
        path.join(bin, 'npx'),
        `echo "metro-env $EXPO_PUBLIC_API_BASE_URL $EXPO_PUBLIC_SUPABASE_URL $EXPO_PUBLIC_SUPABASE_ANON_KEY" >> "${dir}/calls"\necho "metro-auth mode=\${EXPO_PUBLIC_E2E_AUTH_MODE-} token=\${EXPO_PUBLIC_E2E_ACCESS_TOKEN-} by-device=\${EXPO_PUBLIC_E2E_ACCESS_TOKEN_BY_DEVICE-}" >> "${dir}/calls"\necho $$ >> "${dir}/stub-pids"\n/bin/sleep 30 &\necho $! > "${dir}/metro-child.tmp"\n/bin/mv "${dir}/metro-child.tmp" "${dir}/metro-child"\nexec /bin/sleep 30`
      )
      // Real Metro answers its status route only once it runs, so the stub does too: it answers
      // after Metro's grandchild exists. Without this the script could finish, and stop Metro,
      // before the grandchild was forked, and the leak check below would pass with no cleanup.
      // Asked for the Android manifest, it answers with one whose launch asset names the bundle on
      // the emulator's host alias, as Metro does for the device (MANIFEST overrides it).
      stub(
        path.join(bin, 'curl'),
        `[ -n "$METRO_DOWN" ] && exit 7\ni=0\nwhile [ ! -f "${dir}/metro-child" ] && [ $i -lt 100 ]; do /bin/sleep 0.1; i=$((i + 1)); done\n[ -f "${dir}/metro-child" ] || exit 7\ncase "$*" in *expo-platform*) printf '%s' "\${MANIFEST:-${MANIFEST.replace(/"/g, '\\"')}}"; exit 0;; esac\necho packager-status:running`
      )
      stub(path.join(bin, 'adb'), 'exit 0')
      stub(path.join(bin, 'sleep'), 'exit 0')
      stub(path.join(maestroBin, 'maestro'), 'exit "${MAESTRO_EXIT:-0}"')
      for (const tool of ['grep', 'mkdir', 'seq', 'cp', 'basename', 'cat', 'pgrep'])
        fs.symlinkSync(
          spawnSync('/usr/bin/which', [tool], { encoding: 'utf8' }).stdout.trim(),
          path.join(bin, tool)
        )
      // Output to a file, not a pipe: spawnSync waits for every holder of a pipe to close it, so a
      // service the script failed to stop would hold the run open until it ended by itself, and the
      // leak check would always find it gone.
      const output = fs.openSync(path.join(dir, 'script.log'), 'w')
      const result = spawnSync('/bin/bash', ['--noprofile', '--norc', target], {
        cwd: path.join(dir, 'work'),
        stdio: ['ignore', output, output],
        env: {
          PATH: bin,
          HOME: path.join(dir, 'home'),
          NETWORK_TIMEOUT_EVIDENCE: path.join(dir, 'evidence'),
          ...env,
        },
      })
      fs.closeSync(output)
      const calls = fs.existsSync(path.join(dir, 'calls'))
        ? fs.readFileSync(path.join(dir, 'calls'), 'utf8')
        : ''
      const childFile = path.join(dir, 'metro-child')
      const child = fs.existsSync(childFile)
        ? Number(fs.readFileSync(childFile, 'utf8').trim())
        : undefined
      // The group kill is delivered asynchronously and a killed orphan stays visible until init
      // reaps it, so the child gets up to 5 s to disappear (Linux CI saw it still listed at once).
      const alive = (pid) => {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      }
      let childAlive = false
      if (child) {
        leftovers.push(child)
        const deadline = expectLeak ? 0 : Date.now() + 5000
        while (alive(child) && Date.now() < deadline)
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
        childAlive = alive(child)
      }
      return { status: result.status, calls, child, childAlive }
    } finally {
      const stubs = path.join(dir, 'stub-pids')
      if (fs.existsSync(stubs))
        leftovers.push(
          ...fs.readFileSync(stubs, 'utf8').split(/\s+/).filter(Boolean).map(Number)
        )
      // Every stub left behind runs /bin/sleep 30; a pid that exited and was reused runs
      // something else and is left alone.
      for (const pid of leftovers) killOwned(pid, '/bin/sleep 30')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  // The leak check above can only pass for the right reason if it fails without the cleanup.
  test("Metro's grandchild outlives the script when the cleanup is removed", () => {
    const text = fs.readFileSync(script, 'utf8')
    assert.ok(text.includes('trap stop_services EXIT\n'))
    const { status, child, childAlive } = run(
      {},
      { scriptText: text.replace('trap stop_services EXIT\n', ''), expectLeak: true }
    )
    assert.equal(status, 0)
    assert.ok(child > 0, 'the Metro stub forked its grandchild')
    assert.equal(childAlive, true)
  })

  test('passes when the tarpit, Metro and the flow pass, with the documented arguments', () => {
    const { status, calls, child, childAlive } = run()
    assert.equal(status, 0)
    // Metro's grandchild existed before the script stopped Metro, so the leak check means something.
    assert.ok(child > 0, 'the Metro stub forked its grandchild')
    // Device runner, leg 3: without a Supabase URL and key the app never sends Home's request.
    assert.match(
      calls,
      /^metro-env http:\/\/10\.0\.2\.2:4010 http:\/\/10\.0\.2\.2:4011 network-timeout-placeholder$/m
    )
    // Stopping Metro stops what it spawned; the local run left expo start holding 8081.
    assert.equal(childAlive, false)
    assert.match(calls, /^node scripts\/lib\/network-tarpit\.mjs --port 4010$/m)
    assert.match(calls, /^npx expo start --dev-client --port 8081$/m)
    assert.match(
      calls,
      /^adb -s emulator-5554 install -r apps\/mobile\/android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk$/m
    )
    // Android native run 43653227338: the warm-up builds the bundle the manifest names, on the
    // host Metro listens on, so the app's first load is not a cold build of a different entry.
    assert.match(
      calls,
      /^curl -fsS -g --max-time 600 -o \/dev\/null http:\/\/127\.0\.0\.1:8081\/apps\/mobile\/index\.ts\.bundle\?platform=android&dev=true&transform\.engine=hermes$/m
    )
    // The same run: without disableOnboarding=1 the dev menu onboarding covered the mounted app.
    assert.match(
      calls,
      /^maestro --device emulator-5554 test -e MAESTRO_APP_ID=com\.couturecast\.app -e APP_URL=mobile:\/\/expo-development-client\/\?url=http%3A%2F%2F10\.0\.2\.2%3A8081&disableOnboarding=1 --test-output-dir .*\/evidence\/maestro maestro\/network-timeout\/dev-client-timeout\.yaml$/m
    )
  })

  // Android native runs 43862298410 and 43964196075: Story 6.16 sends Home's ritual request only
  // for a member, and the bundle signed nobody in, so Home showed the signed-out welcome card and
  // the tarpit never saw a request. In __DEV__, apps/mobile/src/lib/mobile-auth.ts returns a baked
  // token unless the auth mode is 'real', and Home's session state is then 'member'.
  test('Metro serves a member bundle, so Home sends the ritual request the tarpit holds', () => {
    const { status, calls } = run()
    assert.equal(status, 0)
    const auth = calls.match(/^metro-auth mode=(\S*) token=(\S*) by-device=(\S*)$/m)
    assert.ok(auth, 'Metro started with its auth env recorded')
    const [, mode, token, byDevice] = auth
    assert.notEqual(mode, 'real', 'a real-auth bundle resolves only a native session')
    assert.ok(token.length > 0, 'the bundle carries a member token')
    assert.equal(byDevice, '', 'one device, one token')
  })

  test('fails before the flow when the manifest names no bundle', () => {
    const { status, calls } = run({ MANIFEST: '{}' })
    assert.notEqual(status, 0)
    assert.doesNotMatch(calls, /^maestro /m)
  })

  test('fails when the flow fails', () => {
    assert.notEqual(run({ MAESTRO_EXIT: '1' }).status, 0)
  })

  test('fails before the flow when Metro never comes up', () => {
    const { status, calls } = run({ METRO_DOWN: '1' })
    assert.notEqual(status, 0)
    assert.doesNotMatch(calls, /^maestro /m)
  })

  test('fails before the flow when the tarpit is gone', () => {
    const { status, calls } = run({ TARPIT_DIES: '1' })
    assert.notEqual(status, 0)
    assert.doesNotMatch(calls, /^maestro /m)
  })

  test('requires an evidence directory', () => {
    assert.notEqual(run({ NETWORK_TIMEOUT_EVIDENCE: '' }).status, 0)
  })
})

// Story 6.17 M lane: the Google sign-in flows on the isolated client, nightly and on dispatch.
// Learning path Step 57: Google sign-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-57-google-sign-in
describe('android-native.yml android-google-sign-in', () => {
  const google = (workflow) => workflow.jobs[GOOGLE_JOB]
  const rejectedGoogle = (title, expected, change) =>
    test(`${title} is rejected`, () => {
      const workflow = fresh()
      const googleScript = change(workflow, source.googleScript) ?? source.googleScript
      const problems = androidNativeProblems(workflow, source.script, googleScript)
      assert.ok(
        problems.some((problem) => expected.test(problem)),
        problems.join('\n') || 'no problem raised'
      )
    })

  test('builds the isolated client and runs the flows on the emulator', () => {
    const job = google(source.workflow)
    assert.equal(job['timeout-minutes'], LIMITS[GOOGLE_JOB])
    assert.deepEqual(
      step(job, (row) => row.run === 'npx expo prebuild --platform android --no-install')
        .env,
      GOOGLE_PREBUILD_ENV
    )
    assert.equal(
      step(job, (row) => row.id === 'google_client_build').run,
      GOOGLE_CLIENT_BUILD
    )
    assert.equal(
      step(job, (row) => row.id === 'google_sign_in').with.script,
      `bash ${GOOGLE_SCRIPT}`
    )
  })

  rejectedGoogle(
    'the start-log upload widened to every outcome',
    /upload its evidence once/,
    (w) => {
      step(google(w), (row) => row.name === 'Upload the Supabase start log').if =
        'always()'
    }
  )
  rejectedGoogle('a second evidence upload', /upload its evidence once/, (w) => {
    const rows = google(w).steps
    rows.splice(rows.length - 1, 0, { ...rows.at(-1), with: { ...rows.at(-1).with } })
  })
  rejectedGoogle(
    'a client without the isolated build',
    /isolated Story 6\.5 client/,
    (w) => {
      delete step(
        google(w),
        (row) => row.run === 'npx expo prebuild --platform android --no-install'
      ).env.STORY65_NATIVE_TEST_BUILD
    }
  )
  rejectedGoogle('Supabase without Mailpit', /with Mailpit/, (w) => {
    step(google(w), (row) => row.uses === './.github/actions/start-local-supabase').with =
      {
        exclude: 'realtime,mailpit',
      }
  })
  rejectedGoogle('a shared Redis', /job's own service/, (w) => {
    google(w).env.REDIS_URL = 'redis://127.0.0.1:6380'
  })
  rejectedGoogle('the flows before the client build', /then run the flows/, (w) => {
    const rows = google(w).steps
    const at = rows.findIndex((row) => row.id === 'google_client_build')
    const [build] = rows.splice(at, 1)
    rows.splice(
      rows.findIndex((row) => row.id === 'google_sign_in'),
      0,
      build
    )
  })
  rejectedGoogle('the emulator beside the build daemons', /stop its daemons/, (w) => {
    google(w).steps = google(w).steps.filter(
      (row) => !String(row.run).includes('stop-gradle-daemons.sh')
    )
  })
  rejectedGoogle('the daemons stopped before the build', /stop its daemons/, (w) => {
    const rows = google(w).steps
    const [stop] = rows.splice(
      rows.findIndex((row) => String(row.run).includes('stop-gradle-daemons.sh')),
      1
    )
    rows.splice(
      rows.findIndex((row) => row.id === 'google_client_build'),
      0,
      stop
    )
  })
  rejectedGoogle('the daemon stop skipped after a failure', /stop its daemons/, (w) => {
    step(google(w), (row) => String(row.run).includes('stop-gradle-daemons.sh')).if =
      'always()'
  })
  rejectedGoogle('flows after a skipped step', /after every earlier success/, (w) => {
    step(google(w), (row) => row.id === 'google_sign_in').if = 'always()'
  })
  rejectedGoogle('a lax shell', /one strict shell/, (_, script) =>
    script.replace('set -euo pipefail', 'set -u')
  )
  rejectedGoogle(
    'a runner failure ignored',
    /strict shell|does not execute/,
    (_, script) =>
      script.replace('--evidence "$evidence"', '--evidence "$evidence" || true')
  )
  rejectedGoogle(
    'no runner at all',
    /does not execute: node scripts\/run-google-native/,
    (_, script) => script.replace(/^node scripts\/run-google-native.*$/m, '')
  )
})

// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Story 6.15b AC3: the live font-scale proof legs, nightly and on dispatch, one per build and
// screen, each uploading its proof only after the secret scan cleared it.
describe('android-native.yml android-live-font', () => {
  const live = (workflow) => workflow.jobs[LIVE_FONT_JOB]
  const row = (workflow, predicate) => step(live(workflow), predicate)
  const upload = (workflow, which) =>
    row(workflow, (item) => item.with?.name === LIVE_FONT_ARTIFACTS[which].name)
  const move = (workflow, id, beforeId) => {
    const rows = live(workflow).steps
    const [moved] = rows.splice(
      rows.findIndex((item) => item.id === id),
      1
    )
    rows.splice(
      rows.findIndex((item) => item.id === beforeId),
      0,
      moved
    )
  }

  test('eight legs prove their screen on the emulator and upload the scanned proof', () => {
    const job = live(source.workflow)
    assert.deepEqual(job.strategy.matrix, {
      build: ['release', 'debug'],
      screen: ['home', 'community', 'settings', 'composer'],
    })
    assert.deepEqual(job.env, LIVE_FONT_ENV)
    assert.deepEqual(
      step(job, (item) => item.id === 'live_font').with,
      LIVE_FONT_EMULATOR
    )
    assert.equal(step(job, (item) => item.id === 'live_font').with.script, LIVE_FONT_RUN)
    assert.deepEqual(upload(source.workflow, 'proof').with, LIVE_FONT_ARTIFACTS.proof)
    assert.deepEqual(upload(source.workflow, 'host').with, LIVE_FONT_ARTIFACTS.host)
  })

  for (const [title, change] of [
    [
      'a leg matrix without the debug client',
      (w) => (live(w).strategy.matrix.build = ['release']),
    ],
    [
      'a leg matrix without the composer',
      (w) => (live(w).strategy.matrix.screen = ['home', 'community', 'settings']),
    ],
    ['one leg cancelling the others', (w) => (live(w).strategy['fail-fast'] = true)],
  ])
    rejected(title, /one leg per build/, change)
  // Review finding 5: approved evidence paths never collide across runs or attempts.
  for (const [what, from] of [
    [
      'a proof directory shared by every run',
      '-${{ github.run_id }}-${{ github.run_attempt }}',
    ],
    ['a proof directory shared by every attempt', '-${{ github.run_attempt }}'],
  ])
    rejected(what, /proof directory/, (w) => {
      assert.ok(live(w).env.LIVE_FONT_PROOF.includes(from), from)
      live(w).env.LIVE_FONT_PROOF = live(w).env.LIVE_FONT_PROOF.replace(from, '')
    })
  const manifest = (w) => row(w, (item) => item.id === 'input_manifest')
  rejected('a proof without its input manifest', /the input manifest must exist/, (w) => {
    live(w).steps = live(w).steps.filter((item) => item.id !== 'input_manifest')
  })
  rejected(
    'a manifest written outside the proof',
    /the input manifest does not execute/,
    (w) => {
      manifest(w).run = manifest(w).run.replace(
        '"$LIVE_FONT_PROOF/manifest.json"',
        '"$RUNNER_TEMP/manifest.json"'
      )
    }
  )
  rejected('a manifest of another leg', /the input manifest does not execute/, (w) => {
    manifest(w).run = manifest(w).run.replace('--leg live-font', '--leg ios-build')
  })
  rejected(
    'a manifest whose failure is ignored',
    /the input manifest must exist/,
    (w) => {
      manifest(w).run = manifest(w).run.replace(
        'manifest.json"',
        'manifest.json" || true'
      )
    }
  )
  rejected(
    'a manifest recorded after the install',
    /before the install and the proof/,
    (w) => {
      const rows = live(w).steps
      const [moved] = rows.splice(rows.indexOf(manifest(w)), 1)
      rows.splice(
        rows.findIndex((item) => item.uses === './.github/actions/install') + 1,
        0,
        moved
      )
    }
  )
  rejected('a proof directory shared by every leg', /proof directory/, (w) => {
    live(w).env.LIVE_FONT_PROOF =
      '_bmad-output/test-artifacts/story-6-15/runs/live-font-ci/proof'
  })
  rejected('a leg without its screen', /proof directory/, (w) => {
    delete live(w).env.LIVE_FONT_SCREEN
  })
  rejected('the proof uploaded unscanned', /only once the scan cleared it/, (w) => {
    upload(w, 'proof').if = 'always()'
  })
  rejected('the proof uploaded before the scan', /only once the scan cleared it/, (w) => {
    const rows = live(w).steps
    const [proof] = rows.splice(rows.indexOf(upload(w, 'proof')), 1)
    rows.splice(
      rows.findIndex((item) => item.id === 'live_font_scan'),
      0,
      proof
    )
  })
  rejected('a second proof upload', /only once the scan cleared it/, (w) => {
    const rows = live(w).steps
    rows.push({
      ...upload(w, 'proof'),
      if: 'always()',
      with: { ...upload(w, 'proof').with },
    })
  })
  rejected('the proof kept for 90 days', /only once the scan cleared it/, (w) => {
    upload(w, 'proof').with['retention-days'] = 90
  })
  rejected('the scan removed', /the secret scan must exist/, (w) => {
    live(w).steps = live(w).steps.filter((item) => item.id !== 'live_font_scan')
  })
  rejected('a scan whose failure is ignored', /the secret scan must exist/, (w) => {
    const scan = row(w, (item) => item.id === 'live_font_scan')
    scan.run = `${scan.run} || true`
  })
  rejected('a scan of another directory', /the secret scan does not execute/, (w) => {
    row(w, (item) => item.id === 'live_font_scan').run =
      'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP" "$CC68_HARNESS_DIR"'
  })
  rejected(
    'a build that skips the leg script and its probe environment',
    /the build does not execute/,
    (w) => {
      row(w, (item) => item.id === 'live_font_build').run =
        'node scripts/run-story68-native.mjs build --platform android'
    }
  )
  rejected('the build after the emulator', /enable KVM, run the proof/, (w) =>
    move(w, 'live_font_build', 'live_font_scan')
  )
  // CodeRabbit on PR 343.
  rejected('a shallow live font checkout', /check out the whole history/, (w) => {
    delete live(w).steps[0].with
  })
  rejected('the secret scan before the proof', /run the proof, then scan it/, (w) =>
    move(w, 'live_font_scan', 'live_font')
  )
  for (const which of ['proof', 'host'])
    rejected(
      `a ${which} upload named without its run attempt`,
      /must name its run attempt/,
      (w) => {
        const row = upload(w, which)
        row.with.name = row.with.name.replace('-${{ github.run_attempt }}', '')
      }
    )
  rejected(
    'a proof upload that overwrites the first attempt',
    /must name its run attempt/,
    (w) => {
      upload(w, 'proof').with.overwrite = true
    }
  )
  rejected(
    'host evidence uploaded before it is selected',
    /select and scan the host evidence/,
    (w) => {
      const rows = live(w).steps
      const at = rows.findIndex(
        (item) => item.run === 'node scripts/e2e-share-card/public-evidence.mjs'
      )
      const [select] = rows.splice(at, 1)
      rows.splice(rows.indexOf(upload(w, 'host')) + 1, 0, select)
    }
  )
  rejected('host evidence never selected', /select and scan the host evidence/, (w) => {
    live(w).steps = live(w).steps.filter(
      (item) => item.run !== 'node scripts/e2e-share-card/public-evidence.mjs'
    )
  })
  rejected('the emulator beside the build daemons', /stop its daemons/, (w) => {
    live(w).steps = live(w).steps.filter(
      (item) => !String(item.run).includes('stop-gradle-daemons.sh')
    )
  })
  rejected('the proof without the owned services', /owned auth, API and Metro/, (w) => {
    live(w).steps = live(w).steps.filter(
      (item) => !String(item.run).includes('run-story68-native.mjs metro')
    )
  })
  rejected('the proof on an API 35 emulator', /on an API 36 emulator/, (w) => {
    row(w, (item) => item.id === 'live_font').with['api-level'] = 35
  })
  rejected('the proof after a failed build', /after every earlier success/, (w) => {
    row(w, (item) => item.id === 'live_font').if = 'always()'
  })
})
