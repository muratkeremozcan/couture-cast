import { Device } from '@mobilewright/core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import {
  bundle,
  closeButton,
  digest,
  installDriverAgent,
  startDriverAgent,
  iosDevice,
  verifyArtifact,
} from './device.mjs'
import {
  BOOT_TIMEOUT_MS,
  DRIVER_AGENT,
  INSTALL_CLIENT_TIMEOUT_MS,
} from '../../scripts/ci/native-ios-host-load.mjs'
import { hermesBundle } from './hermes-bundle.fixture.mjs'

const validEnv = {
  EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4088',
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:23068',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
}

const validJs = hermesBundle(['first', ...Object.values(validEnv), '0last'])
const validBytes = Buffer.from('standalone-release-binary', 'utf8')
const validHash = digest(validBytes)

describe('verifyArtifact fail-closed negative controls', () => {
  test('accepts a matching non-debuggable local release bundle', () => {
    assert.doesNotThrow(() =>
      verifyArtifact({
        bytes: validBytes,
        hash: validHash,
        appId: bundle,
        debuggable: false,
        js: validJs,
        env: validEnv,
      })
    )
  })

  test('rejects wrong app ID, debuggable build, hash mismatch, and missing local endpoints', () => {
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: 'com.couturecast.wrong',
          debuggable: false,
          js: validJs,
          env: validEnv,
        }),
      /invalid_release/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: true,
          js: validJs,
          env: validEnv,
        }),
      /invalid_release/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: '0'.repeat(64),
          appId: bundle,
          debuggable: false,
          js: validJs,
          env: validEnv,
        }),
      /app_hash_mismatch/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: false,
          js: hermesBundle(['https://prod.example.com']),
          env: validEnv,
        }),
      /local_bundle_required/
    )
  })
})

for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_SUPABASE_URL'])
  test(`rejects a bundle whose ${key} only starts like the local one`, () => {
    // Port 4088 is also the start of 40880.
    const env = { ...validEnv, [key]: `${validEnv[key]}0` }
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: false,
          js: hermesBundle(Object.values(env)),
          env: validEnv,
        }),
      /local_bundle_required/
    )
  })

test('finds Close app on a not-responding dialog and leaves other dialogs alone', () => {
  const button = (id, bounds) =>
    `<node index="1" text="x" resource-id="android:id/${id}" class="android.widget.Button" bounds="${bounds}" />`
  const dialog =
    button('aerr_close', '[90,1200][990,1330]') +
    button('aerr_wait', '[90,1330][990,1460]')
  assert.deepEqual(closeButton(dialog), ['540', '1265'])
  assert.equal(closeButton(button('button1', '[90,1330][990,1460]')), null)
  assert.equal(closeButton(''), null)
})

describe('the driver agent of a new simulator', () => {
  const outage = Object.assign(new Error('Command failed'), {
    stderr: 'failed to download agent: download returned status 503',
  })
  /** Installs with these results in turn, and lists the waits between them. */
  const attempt = async (...results) => {
    const waits = []
    const execute = (_command, args) => {
      assert.deepEqual(args, ['agent', 'install', '--device', 'sim'])
      const result = results.shift()
      if (result) throw result
    }
    const outcome = await installDriverAgent('sim', {
      execute,
      wait: async (ms) => waits.push(ms),
    }).catch((error) => error.message)
    return { outcome, waits, left: results.length }
  }

  test('is asked for again after a failed download', async () => {
    assert.deepEqual(await attempt(outage, outage, null), {
      outcome: 3,
      waits: [10_000, 20_000],
      left: 0,
    })
  })

  test('names an outage that lasts, after three downloads', async () => {
    const { outcome, left } = await attempt(outage, outage, outage, null)
    assert.match(outcome, /^driver_agent_not_installed: .*status 503$/)
    assert.equal(left, 1)
  })

  test('is not tried again after any other error', async () => {
    const { outcome, waits } = await attempt(new Error('no such device'), null)
    assert.equal(outcome, 'driver_agent_not_installed: no such device')
    assert.deepEqual(waits, [])
  })
})

describe('the first start of the driver agent', () => {
  /** A Mac whose first `failures` starts fail, as a loaded hosted Mac does. */
  function mac(failures) {
    const calls = []
    const waits = []
    const execute = (_command, args) => {
      calls.push(args)
      if (calls.length <= failures)
        throw Object.assign(new Error('exit 1'), {
          stderr: 'failed to start agent on device',
        })
    }
    return {
      calls,
      waits,
      start: () =>
        startDriverAgent('sim', { execute, wait: async (ms) => void waits.push(ms) }),
    }
  }

  test('is asked for again while the Mac cannot start it', async () => {
    const { calls, waits, start } = mac(2)
    await start()
    assert.equal(calls.length, 3)
    assert.deepEqual(waits, [...DRIVER_AGENT.waitsMs])
  })

  test('fails by name when it never starts', async () => {
    const { calls, start } = mac(Infinity)
    await assert.rejects(start(), /^Error: driver_agent_not_started: .*on device$/)
    assert.equal(calls.length, DRIVER_AGENT.starts)
  })
})

describe('a simulator of its own', () => {
  const UDID = '00000000-0000-4000-8000-000000000000'
  /** An iOS device whose Mac commands are answered here, with every call it makes in order. */
  function simulator(t, { installedJs = validJs, answers = {}, hash = validHash } = {}) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-ios-'))
    t.after(() => fs.rmSync(directory, { recursive: true }))
    const archive = path.join(directory, 'app.zip')
    fs.writeFileSync(archive, validBytes)
    const installed = path.join(directory, 'installed')
    fs.mkdirSync(installed)
    fs.writeFileSync(path.join(installed, 'main.jsbundle'), installedJs)
    const calls = []
    const plist = {
      'Print :DTPlatformName': 'iphonesimulator',
      'Print :CFBundleIdentifier': bundle,
    }
    const execute = (command, args, { timeout, killSignal }) => {
      // A command that hangs on a busy Mac ignores a polite request to end.
      assert.equal(killSignal, 'SIGKILL', path.basename(command))
      const tool = path.basename(command)
      if (tool === 'ditto') {
        const app = path.join(args.at(-1), 'CoutureCastStory68.app')
        fs.mkdirSync(app)
        fs.writeFileSync(path.join(app, 'main.jsbundle'), validJs)
        return ''
      }
      if (tool === 'PlistBuddy') return plist[args[1]]
      const action = tool === 'xcrun' ? args[1] : tool
      calls.push([action, timeout, args])
      if (answers[action]) return answers[action]()
      return { create: UDID, get_app_container: installed }[action] ?? ''
    }
    const settle = async (id, folder) => {
      assert.deepEqual([id, folder], [UDID, directory])
      calls.push(['settle'])
      return { outcome: 'settled' }
    }
    const open = () => iosDevice(archive, hash, validEnv, directory, { execute, settle })
    return { open, calls, directory }
  }

  test('boots, settles, installs and settles again before any test', async (t) => {
    const { open, calls } = simulator(t)
    const device = open()
    const report = await device.install()
    assert.deepEqual(
      calls.map(([action]) => action),
      [
        'create',
        'boot',
        'bootstatus',
        'settle',
        'install',
        'get_app_container',
        'mobilecli',
        // The agent starts before the app is ever launched: its first start takes the screen.
        'mobilecli',
        'settle',
      ]
    )
    const limit = (action) => calls.find(([name]) => name === action)[1]
    assert.equal(limit('bootstatus'), BOOT_TIMEOUT_MS)
    assert.equal(limit('install'), INSTALL_CLIENT_TIMEOUT_MS)
    const driver = calls.filter(([action]) => action === 'mobilecli')
    assert.deepEqual(
      driver.map(([, timeout, args]) => [timeout, ...args]),
      [
        [DRIVER_AGENT.timeoutMs, 'agent', 'install', '--device', UDID],
        [DRIVER_AGENT.timeoutMs, 'apps', 'foreground', '--device', UDID],
      ]
    )
    assert.deepEqual(report.settled, {
      afterBoot: { outcome: 'settled' },
      afterInstall: { outcome: 'settled' },
    })
    assert.equal(report.agentDownloads, 1)
    assert.ok(report.readyMs >= report.bootMs)
  })

  test('refuses an app file with another hash before it unpacks anything', (t) => {
    const { open, calls, directory } = simulator(t, { hash: '0'.repeat(64) })
    assert.throws(open, new Error('archive_hash_mismatch'))
    assert.deepEqual(calls, [])
    assert.deepEqual(fs.readdirSync(directory).sort(), ['app.zip', 'installed'])
  })

  test('refuses an app whose JavaScript changed on the way', async (t) => {
    const { open } = simulator(t, { installedJs: 'another bundle' })
    await assert.rejects(open().install(), new Error('bundle_mismatch'))
  })

  test("reads the app's own log, and says why it could not", (t) => {
    const lines = Array.from({ length: 500 }, (_, line) => `line ${line}`).join('\n')
    const read = simulator(t, { answers: { spawn: () => lines } })
    const log = read.open().diagnose().split('\n')
    assert.deepEqual([log.length, log.at(-1)], [400, 'line 499'])
    const [, , args] = read.calls.at(-1)
    assert.deepEqual(args.slice(0, 5), ['simctl', 'spawn', UDID, 'log', 'show'])
    assert.match(args.at(-1), /process == "CoutureCastStory68"/)
    const fail = () => {
      throw new Error('Command failed\nInvalid device')
    }
    const broken = simulator(t, { answers: { spawn: fail } })
    assert.match(broken.open().diagnose(), /^unavailable: Command failed/)
  })

  test('is deleted when the run ends', (t) => {
    const { open, calls } = simulator(t)
    const device = open()
    device.close()
    assert.deepEqual(calls.at(-1)[2], ['simctl', 'delete', UDID])
  })
})

describe('how long a launched app may take to reach the front', () => {
  /** What the iOS project of the config passes to Mobilewright's device. */
  async function iosUse() {
    // The config refuses to load without a run.
    const run = {
      CC68_HARNESS_DIR: '/run/mobilewright/private-limits',
      MW_DEVICE: 'limits',
      MW_TARGET: 'ios',
    }
    const before = { ...process.env }
    Object.assign(process.env, run)
    const { default: config } = await import('../mobilewright.config.ts')
    for (const name of Object.keys(run))
      if (name in before) process.env[name] = before[name]
      else delete process.env[name]
    const ios = config.projects.find(({ name }) => name === 'ios')
    return { ...config.use, ...ios.use, testTimeout: config.timeout }
  }

  /** Mobilewright's own launch, on a Mac so busy that each look at the screen takes 15 seconds. */
  async function launch(t, frontAfterMs) {
    const { appLaunchTimeout } = await iosUse()
    t.mock.timers.enable({ apis: ['Date'] })
    const launched = Date.now()
    const device = new Device(
      {
        launchApp: () => Promise.resolve(),
        getForegroundApp: async () => {
          t.mock.timers.tick(15_000)
          const front = Date.now() - launched >= frontAfterMs
          return { bundleId: front ? bundle : 'com.apple.springboard' }
        },
      },
      { appLaunchTimeout }
    )
    return device.launchApp(bundle)
  }

  test('is long enough for a first launch on a hosted Mac', async (t) => {
    await launch(t, 90_000)
  })

  test('still ends, and leaves the test time to report it', async (t) => {
    await assert.rejects(
      launch(t, Infinity),
      /timed out waiting for .* to be in foreground/
    )
    const { appLaunchTimeout, testTimeout } = await iosUse()
    assert.ok(appLaunchTimeout < testTimeout)
  })
})
