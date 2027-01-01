import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import {
  androidReversePorts,
  restoreAndroidReverse,
} from '../../scripts/lib/story68-native-safety.mjs'
import { stopIosDriver } from '../../scripts/ci/native-ios-maestro-driver.mjs'
import {
  BOOT_TIMEOUT_MS,
  DRIVER_AGENT,
  INSTALL_CLIENT_TIMEOUT_MS,
  settleHostedSimulator,
} from '../../scripts/ci/native-ios-host-load.mjs'
import { hermesStrings } from '../../scripts/ci/standalone-app.mjs'
import { DEVICE_PORTS } from './ports.mjs'

export const bundle = 'com.couturecast.story68'
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const exec = (command, ...args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    timeout: 120_000,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim()

export function verifyArtifact({ bytes, hash, appId, debuggable, js, env }) {
  if (!/^[a-f0-9]{64}$/.test(hash) || digest(bytes) !== hash)
    throw new Error('app_hash_mismatch')
  if (appId !== bundle || debuggable) throw new Error('invalid_release')
  const strings = hermesStrings(js)
  for (const key of [
    'EXPO_PUBLIC_API_BASE_URL',
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  ]) {
    if (!env[key] || !strings.has(env[key])) throw new Error('local_bundle_required')
  }
}

/** The window that has the focus. Android prints `null` there while no window has it. */
const FOCUS = /mCurrentFocus=Window.*/

/** Centre of the Close app button in a uiautomator dump, or null when there is no such dialog. */
export function closeButton(xml) {
  const node = xml.match(/<node [^>]*resource-id="android:id\/aerr_close"[^>]*>/)?.[0]
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!bounds) return null
  const [left, top, right, bottom] = bounds.slice(1).map(Number)
  return [Math.round((left + right) / 2), Math.round((top + bottom) / 2)].map(String)
}

/** Each emulator fits one project. Playwright also accepts a list after --project. */
function androidProject(args) {
  const projects = []
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--project='))
      projects.push(args[i].slice('--project='.length))
    if (args[i] === '--project') {
      projects.push(args[++i])
      while (args[i + 1] && !args[i + 1].startsWith('-')) projects.push(args[++i])
    }
  }
  if (!projects.length) return 'android'
  if (projects.length !== 1 || !['android', 'visual', 'share'].includes(projects[0]))
    throw new Error('one_android_project_required')
  return projects[0]
}

export function androidDevice(serial, apk, hash, env, host, args = []) {
  if (!/^emulator-\d{4}$/.test(serial)) throw new Error('emulator_required')
  const visual = androidProject(args) === 'visual'
  const adb = (...args) => exec('adb', '-s', serial, ...args)
  const shell = (...args) => adb('shell', ...args)
  const id = adb('emu', 'avd', 'name').split(/\r?\n/)[0]
  if (
    !/^cc-mw-poc-[a-zA-Z0-9_-]+$/.test(id) ||
    shell('getprop', 'sys.boot_completed') !== '1' ||
    shell('getprop', 'ro.build.version.sdk') !== (visual ? '34' : '36') ||
    !shell('wm', 'size').endsWith(visual ? ': 720x1280' : ': 1080x2400') ||
    // The visual baselines are 360 x 640 dp at two pixels per dp.
    (visual && !shell('wm', 'density').endsWith(': 320'))
  )
    throw new Error(
      visual ? 'dedicated_api34_small_phone_required' : 'dedicated_api36_pixel_required'
    )
  const abi = shell('getprop', 'ro.product.cpu.abi')
  const badging = exec('aapt', 'dump', 'badging', apk)
  if (!badging.includes("native-code: '" + abi + "'")) throw new Error('abi_mismatch')
  verifyArtifact({
    bytes: fs.readFileSync(apk),
    hash,
    env,
    appId: badging.match(/^package: name='([^']+)'/m)?.[1],
    debuggable: badging.includes('application-debuggable'),
    js: execFileSync('unzip', ['-p', apk, 'assets/index.android.bundle'], {
      maxBuffer: 64 * 1024 * 1024,
    }),
  })
  // mobilecli 1.0.30 keeps an accessibility session alive after its host exits.
  // Only reap a server created on this dedicated emulator during this run.
  const servers = () =>
    [
      ...shell('ps', '-A', '-o', 'PID,ARGS').matchAll(
        /^ *([0-9]+) app_process \/ com\.mobilenext\.mobilecli\.DeviceServer(?: |$)/gm
      ),
    ].map((match) => match[1])
  const forwards = () =>
    adb('forward', '--list')
      .split('\n')
      .map((line) => line.split(' '))
      .filter(
        ([device, port, socket]) =>
          device === serial &&
          /^tcp:\d+$/.test(port) &&
          socket === 'localabstract:mobilecli-server'
      )
  if (servers().length || forwards().length) throw new Error('occupied_device')
  const uiDump = () => {
    try {
      // A failed dump exits with 0 and leaves the file of an earlier one.
      if (!/dumped to/.test(shell('uiautomator', 'dump', '/sdcard/mw-ui.xml'))) return ''
      return shell('cat', '/sdcard/mw-ui.xml')
    } catch {
      return '' // The dialog can close or redraw during the read; the loop reads again.
    }
  }
  // The app calls its built-in ports; each leads to this run's own host port. Supabase serves the
  // signed photo addresses, and every run shares it on one port.
  const ports = androidReversePorts(Object.values(DEVICE_PORTS))
  const hostPort = (port) =>
    ({ [DEVICE_PORTS.api]: host.api, [DEVICE_PORTS.auth]: host.auth })[port] ?? port
  // Google's keyboard on the emulator can crash while it checks the spelling of a field, and then the
  // keyboard closes under the test (SIGILL in its GrammarChecker). No spec needs the check.
  const spellChecker = ['secure', 'spell_checker_enabled']
  // Mobilewright turns the animations off for the run (`animations` in mobilewright.config.ts).
  const settings = [
    ['global', 'window_animation_scale'],
    ['global', 'transition_animation_scale'],
    ['global', 'animator_duration_scale'],
    spellChecker,
  ].map((setting) => ({ setting, value: shell('settings', 'get', ...setting) }))
  // A new phone's Play Store updates Google Play services minutes after the boot. Chrome uses a part of
  // it, so Chrome ends itself then, also in front of a test.
  const playStore = 'com.android.vending'
  // `pm` lists every package that has this name in its own.
  const playStoreOn = shell('pm', 'list', 'packages', '-e', playStore)
    .split(/\r?\n/)
    .includes(`package:${playStore}`)
  return {
    id,
    serial,
    abi,
    install() {
      restoreAndroidReverse({
        adb: 'adb',
        device: serial,
        ports,
        execute: (command, args, options) =>
          spawnSync(
            command,
            args.includes('reverse')
              ? [...args.slice(0, -1), `tcp:${hostPort(Number(args.at(-1).slice(4)))}`]
              : args,
            options
          ),
      })
      shell('settings', 'put', ...spellChecker, '0')
      if (playStoreOn) shell('pm', 'disable-user', '--user', '0', playStore)
      adb('install', '-r', apk)
      const installed = shell('pm', 'path', bundle).replace(/^package:/, '')
      if (
        !/^\/data\/app\/[\w=~./+-]+\/base\.apk$/.test(installed) ||
        shell('sha256sum', installed).split(' ')[0] !== hash ||
        shell('pm', 'clear', bundle) !== 'Success'
      )
        throw new Error('apk_install_failed')
    },
    /**
     * On a slow boot Android can say that an app isn't responding, and that dialog covers every other
     * app. Closes the app it names, until a window has held the focus for five seconds. Wait is no
     * answer here: CI presses a key before the launcher has a window, and for that dialog Android opens
     * it again five seconds after every Wait, even when the launcher works by then. The dialog of our
     * own app stays open and fails the run.
     */
    async settle({ timeoutMs = 120_000, now = Date.now, wait = delay } = {}) {
      const deadline = now() + timeoutMs
      let answered = 0
      let clearSince = null
      while (now() < deadline) {
        // Without `displays`, Android also prints the focus it had at the last such dialog.
        const [focus] = shell('dumpsys', 'window', 'displays').match(FOCUS) ?? []
        if (focus?.includes('Application Not Responding')) {
          if (focus.includes(bundle)) throw new Error('app_not_responding')
          clearSince = null
          const point = closeButton(uiDump())
          if (point) {
            shell('input', 'tap', ...point)
            answered++
          }
        } else if (focus) {
          clearSince ??= now()
          if (now() - clearSince >= 5000) return answered
        } else clearSince = null
        await wait(1000)
      }
      throw new Error('device_not_responding')
    },
    /** Everything in the device log, from every app. */
    log: () => shell('logcat', '-d'),
    /** What the device itself says about the front window and recent crashes. */
    diagnose() {
      const read = (...args) => {
        try {
          return shell(...args)
        } catch (error) {
          return `unavailable: ${error instanceof Error ? error.message : error}`
        }
      }
      return [
        read('dumpsys', 'window')
          .split('\n')
          .filter((line) => /mCurrentFocus|mFocusedApp/.test(line))
          .join('\n'),
        read('logcat', '-d', '-b', 'crash', '-t', '60'),
        read('logcat', '-d', '-b', 'events', '-t', '4000')
          .split('\n')
          .filter((line) => /am_anr|am_crash|am_kill|am_proc_died/.test(line))
          .slice(-30)
          .join('\n'),
      ].join('\n--\n')
    },
    close() {
      const errors = []
      const bestEffort = (fn) => {
        try {
          fn()
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
        }
      }
      for (const pid of servers()) bestEffort(() => shell('kill', pid))
      for (const [, port] of forwards())
        bestEffort(() => adb('forward', '--remove', port))
      const hasPackage = () => {
        try {
          return Boolean(shell('pm', 'path', bundle))
        } catch {
          return false
        }
      }
      if (hasPackage()) {
        bestEffort(() => {
          if (adb('uninstall', bundle) !== 'Success') throw new Error('uninstall_failed')
        })
      }
      for (const port of ports)
        bestEffort(() => adb('reverse', '--remove', 'tcp:' + port))
      for (const { setting, value } of settings)
        bestEffort(() =>
          value === 'null'
            ? shell('settings', 'delete', ...setting)
            : shell('settings', 'put', ...setting, value)
        )
      if (playStoreOn) bestEffort(() => shell('pm', 'enable', '--user', '0', playStore))
      if (hasPackage()) errors.push('uninstall_failed')
      if (servers().length || forwards().length) errors.push('device_server_leak')
      if (errors.length) throw new Error(errors.join('; '))
    },
  }
}

/**
 * Mobilewright downloads its simulator agent from the internet when the first test connects. Here the
 * download runs before any test and under its own name. The server has answered 503, so a failed
 * download is asked for again, twice at most. No test runs again for it.
 */
export async function installDriverAgent(
  id,
  { execute = execFileSync, wait = delay } = {}
) {
  const mobilecli = path.join(import.meta.dirname, '../node_modules/.bin/mobilecli')
  for (let attempt = 1; ; attempt++)
    try {
      execute(mobilecli, ['agent', 'install', '--device', id], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: DRIVER_AGENT.timeoutMs,
        killSignal: 'SIGKILL',
      })
      return attempt
    } catch (error) {
      const reason = String(error.stderr || error.stdout || error.message)
      if (attempt === DRIVER_AGENT.downloads || !/download/i.test(reason))
        throw new Error(`driver_agent_not_installed: ${reason.trim().slice(-150)}`, {
          cause: error,
        })
      await wait(DRIVER_AGENT.waitsMs[attempt - 1])
    }
}

/**
 * Starts the agent on the simulator. Its first start opens its own app, which pushes the app in front
 * to the background, and a loaded hosted Mac does not bring it back. So it starts before any launch.
 * A loaded Mac can also fail to start it, so setup asks again. No test runs again for it.
 */
export async function startDriverAgent(
  id,
  { execute = execFileSync, wait = delay } = {}
) {
  const mobilecli = path.join(import.meta.dirname, '../node_modules/.bin/mobilecli')
  for (let attempt = 1; ; attempt++)
    try {
      execute(mobilecli, ['apps', 'foreground', '--device', id], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: DRIVER_AGENT.timeoutMs,
        killSignal: 'SIGKILL',
      })
      return attempt
    } catch (error) {
      const reason = String(error.stderr || error.stdout || error.message)
      if (attempt === DRIVER_AGENT.starts)
        throw new Error(`driver_agent_not_started: ${reason.trim().slice(-150)}`, {
          cause: error,
        })
      await wait(DRIVER_AGENT.waitsMs[attempt - 1])
    }
}

/** `execute` and `settle` are the steps that need a Mac. The tests replace them. */
export function iosDevice(
  archive,
  hash,
  env,
  directory,
  { execute = execFileSync, settle = settleHostedSimulator } = {}
) {
  const exec = (command, args, timeout = 120_000) =>
    String(
      execute(command, args, {
        encoding: 'utf8',
        timeout,
        killSignal: 'SIGKILL',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 8 * 1024 * 1024,
      })
    ).trim()
  const sim = (...args) => exec('xcrun', ['simctl', ...args])
  if (digest(fs.readFileSync(archive)) !== hash) throw new Error('archive_hash_mismatch')
  const unpacked = fs.mkdtempSync(path.join(directory, 'app-'))
  const app = path.join(unpacked, 'CoutureCastStory68.app')
  exec('ditto', ['-x', '-k', archive, unpacked])
  const plist = (key) =>
    exec('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, path.join(app, 'Info.plist')])
  if (plist('DTPlatformName') !== 'iphonesimulator') throw new Error('simulator_required')
  verifyArtifact({
    bytes: fs.readFileSync(archive),
    hash,
    env,
    appId: plist('CFBundleIdentifier'),
    debuggable: !fs.existsSync(path.join(app, 'main.jsbundle')),
    js: fs.readFileSync(path.join(app, 'main.jsbundle')),
  })
  const runtime =
    process.env.MW_IOS_RUNTIME ||
    process.env.CC68_IOS_RUNTIME ||
    'com.apple.CoreSimulator.SimRuntime.iOS-27-3'
  if (!/^com\.apple\.CoreSimulator\.SimRuntime\.iOS-\d+(?:-\d+)+$/.test(runtime))
    throw new Error('invalid_ios_runtime')
  const id = sim(
    'create',
    'cc-mw-poc-' + randomUUID(),
    'com.apple.CoreSimulator.SimDeviceType.iPhone-16',
    runtime
  )
  return {
    id,
    serial: id,
    abi: process.arch,
    async install() {
      const started = Date.now()
      sim('boot', id)
      // The limits the other iOS jobs measured on a hosted Mac.
      exec('xcrun', ['simctl', 'bootstatus', id, '-b'], BOOT_TIMEOUT_MS)
      const bootMs = Date.now() - started
      const afterBoot = await settle(id, directory)
      exec('xcrun', ['simctl', 'install', id, app], INSTALL_CLIENT_TIMEOUT_MS)
      const installed = sim('get_app_container', id, bundle, 'app')
      if (
        digest(fs.readFileSync(path.join(installed, 'main.jsbundle'))) !==
        digest(fs.readFileSync(path.join(app, 'main.jsbundle')))
      )
        throw new Error('bundle_mismatch')
      const agentDownloads = await installDriverAgent(id, { execute })
      await startDriverAgent(id, { execute })
      const settled = { afterBoot, afterInstall: await settle(id, directory) }
      return { runtime, bootMs, settled, agentDownloads, readyMs: Date.now() - started }
    },
    /** What the simulator logged about our app and its crashes in the last five minutes. */
    diagnose() {
      try {
        return sim(
          'spawn',
          id,
          'log',
          'show',
          '--last',
          '5m',
          '--style',
          'compact',
          '--predicate',
          // The driver's own XCTest lines would push everything else out.
          `(process == "${path.basename(app, '.app')}" AND NOT subsystem BEGINSWITH "com.apple.dt.xctest") OR process == "ReportCrash" OR (process == "SpringBoard" AND eventMessage CONTAINS "${bundle}")`
        )
          .split('\n')
          .slice(-400)
          .join('\n')
      } catch (error) {
        return `unavailable: ${error instanceof Error ? error.message : error}`
      }
    },
    close() {
      try {
        stopIosDriver(id)
      } finally {
        sim('delete', id)
      }
    },
  }
}
