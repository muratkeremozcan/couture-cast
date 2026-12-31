import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { androidDevice, bundle, digest } from './device.mjs'
import { hermesBundle } from './hermes-bundle.fixture.mjs'
import { hostPorts } from './ports.mjs'

// Stands in for adb, aapt and unzip. It keeps each emulator's reverse routes and settings in a file, as
// the real adb server and the phone keep them per device.
const TOOL = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const state = path.join(__dirname, 'routes.json')
const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {})
const routes = read(state)
const settingsFile = path.join(__dirname, 'settings.json')
const settings = read(settingsFile)
const args = process.argv.slice(2)
if (path.basename(__filename) === 'aapt')
  console.log("package: name='${bundle}' versionCode='1'\\nnative-code: 'arm64-v8a'")
else if (path.basename(__filename) === 'unzip') process.stdout.write(fs.readFileSync(path.join(__dirname, 'bundle')))
else {
  const [, serial, command, ...rest] = args
  const line = [command, ...rest].join(' ')
  const own = (routes[serial] ??= {})
  if (command === 'reverse' && rest[0] === '--remove') delete own[rest[1]]
  else if (command === 'reverse') own[rest[0]] = rest[1]
  fs.writeFileSync(state, JSON.stringify(routes))
  const phone = JSON.parse(fs.readFileSync(path.join(__dirname, 'phone.json'), 'utf8'))
  const [, action, scope, key, value] = rest[0] === 'settings' ? rest : []
  const name = [serial, scope, key].join(' ')
  if (action === 'put') settings[name] = value
  if (action === 'delete') delete settings[name]
  const store = serial + ' Play Store'
  if (line === 'shell pm disable-user --user 0 com.android.vending') settings[store] = 'off'
  if (line === 'shell pm enable --user 0 com.android.vending') {
    if (phone.storeStaysOff) throw new Error('play_store_stays_off')
    settings[store] = 'on'
  }
  fs.writeFileSync(settingsFile, JSON.stringify(settings))
  // The dialog of an app that got a key press while no window had the focus: Wait closes it for five
  // seconds, and only Close app ends it.
  const screenFile = path.join(__dirname, 'screen.json')
  const screen = read(screenFile)
  const app = screen.app ?? 'com.google.android.apps.nexuslauncher'
  const noWindow = screen.now < screen.focusAt || (screen.now >= screen.focusLostAt && screen.now < screen.focusBackAt)
  const open = !screen.ended && screen.now >= screen.dialogAt
  const focus = open ? 'Window{1 u0 Application Not Responding: ' + app + '}' : noWindow ? 'null' : 'Window{2 u0 ' + app + '/.Launcher}'
  const button = (id, bounds) => '<node resource-id="android:id/' + id + '" bounds="' + bounds + '" />'
  if (line === 'shell input tap 360 641') screen.ended = true
  if (line === 'shell input tap 360 737') screen.dialogAt = screen.now + 5000
  const dumps = open && screen.now >= screen.readableAt
  if (line.startsWith('shell uiautomator dump') && dumps) screen.saved = button('aerr_close', '[50,593][670,689]') + button('aerr_wait', '[50,689][670,785]')
  fs.writeFileSync(screenFile, JSON.stringify(screen))
  const answers = {
    'shell dumpsys window': 'WINDOW MANAGER LAST ANR\\n  mCurrentFocus=' + screen.lastAnr + '\\nWINDOW MANAGER DISPLAY CONTENTS\\n  mCurrentFocus=' + focus,
    'shell dumpsys window displays': 'WINDOW MANAGER DISPLAY CONTENTS\\n  mCurrentFocus=' + focus,
    'shell uiautomator dump /sdcard/mw-ui.xml': dumps ? 'UI hierchary dumped to: /sdcard/mw-ui.xml' : '',
    'shell cat /sdcard/mw-ui.xml': screen.saved,
    ...(action === 'get' && { [line]: settings[name] ?? 'null' }),
    'emu avd name': 'cc-mw-poc-' + serial,
    'shell getprop sys.boot_completed': '1',
    'shell getprop ro.build.version.sdk': phone.api,
    'shell getprop ro.product.cpu.abi': 'arm64-v8a',
    'shell pm list packages -e com.android.vending': [...(phone.storeOverlay ? ['package:com.android.vending.overlay'] : []), ...(settings[store] === 'on' ? ['package:com.android.vending'] : [])].join('\\n'),
    'shell wm size': 'Physical size: ' + phone.size,
    'shell wm density': 'Physical density: ' + phone.density,
    'shell pm path ${bundle}': fs.existsSync(path.join(__dirname, serial)) ? 'package:/data/app/x/base.apk' : '',
    'shell sha256sum /data/app/x/base.apk': fs.readFileSync(path.join(__dirname, 'hash'), 'utf8'),
    'shell pm clear ${bundle}': 'Success',
    'uninstall ${bundle}': 'Success',
  }
  if (command === 'install') fs.writeFileSync(path.join(__dirname, serial), '')
  if (command === 'uninstall') fs.rmSync(path.join(__dirname, serial))
  console.log(answers[line] ?? '')
}
`

const PIXEL = { api: 36, size: '1080x2400' }

/** The stand-in tools on PATH, the phone they answer for, and what is kept for each serial. */
function setup(t, phone = PIXEL, settings = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-routes-'))
  const searchPath = process.env.PATH
  t.after(() => {
    process.env.PATH = searchPath
    fs.rmSync(directory, { recursive: true })
  })
  const env = {
    EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4088',
    EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:23068',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
  }
  const apk = path.join(directory, 'app.apk')
  fs.writeFileSync(apk, 'app')
  fs.writeFileSync(path.join(directory, 'phone.json'), JSON.stringify(phone))
  const hash = digest(Buffer.from('app'))
  fs.writeFileSync(path.join(directory, 'hash'), `${hash}  base.apk`)
  fs.writeFileSync(path.join(directory, 'bundle'), hermesBundle(Object.values(env)))
  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify(settings))
  for (const name of ['adb', 'aapt', 'unzip'])
    fs.writeFileSync(path.join(directory, name), TOOL, { mode: 0o755 })
  process.env.PATH = `${directory}${path.delimiter}${searchPath}`
  const routes = () => JSON.parse(fs.readFileSync(path.join(directory, 'routes.json')))
  const device = (serial, args) =>
    androidDevice(serial, apk, hash, env, hostPorts(serial), args)
  const kept = () => JSON.parse(fs.readFileSync(path.join(directory, 'settings.json')))
  const screenFile = path.join(directory, 'screen.json')
  const screen = () => JSON.parse(fs.readFileSync(screenFile, 'utf8'))
  /** Settles the phone on a clock that only its waits move, and returns what the phone ended with. */
  const settle = async (start, timeoutMs) => {
    const write = (state) => fs.writeFileSync(screenFile, JSON.stringify(state))
    write({ now: 0, dialogAt: 1e9, focusAt: 0, readableAt: 0, lastAnr: 'null', ...start })
    const answered = await device('emulator-5554').settle({
      timeoutMs,
      now: () => screen().now,
      wait: async (ms) => write({ ...screen(), now: screen().now + ms }),
    })
    return { answered, ...screen() }
  }
  return { device, routes, settings: kept, settle, screen }
}

/** Two emulators behind the stand-in. */
function twoEmulators(t, settings = {}) {
  const { device, ...rest } = setup(t, undefined, settings)
  const devices = ['emulator-5554', 'emulator-5556'].map((serial) => device(serial))
  return { ...rest, devices }
}

describe('the phone for each Android project', () => {
  const small = { api: 34, size: '720x1280', density: 320 }
  const serial = 'emulator-5554'
  test('accepts the API 34 small phone only for visual tests', (t) => {
    const { device } = setup(t, small)
    assert.equal(device(serial, ['--project=visual']).serial, serial)
    assert.throws(
      () => device(serial, ['--project=android']),
      /dedicated_api36_pixel_required/
    )
    assert.throws(
      () => device(serial, ['--project=visual', '--project=android']),
      /one_android_project_required/
    )
    assert.throws(
      () => device(serial, ['--project', 'visual', 'android']),
      /one_android_project_required/
    )
  })

  test('runs the share specs on the standard Pixel', (t) => {
    const args = ['--project=share', '--repeat-each=10']
    assert.equal(setup(t).device(serial, args).serial, serial)
    assert.throws(
      () => setup(t, small).device(serial, args),
      /dedicated_api36_pixel_required/
    )
  })

  for (const [name, changed] of [
    ['a different image', { api: 36 }],
    ['a different resolution', { size: '1080x2400' }],
    ['a different density', { density: 420 }],
  ])
    test(`refuses ${name} for the visual baselines`, (t) => {
      const { device } = setup(t, { ...small, ...changed })
      assert.throws(
        () => device(serial, ['--project', 'visual']),
        /dedicated_api34_small_phone_required/
      )
    })

  test('refuses the standard Pixel for visual tests', (t) => {
    const { device } = setup(t)
    assert.throws(
      () => device(serial, ['--project=visual']),
      /dedicated_api34_small_phone_required/
    )
  })

  test('refuses an API 34 Pixel for the standard Android project', (t) => {
    const { device } = setup(t, { api: 34, size: '1080x2400' })
    assert.throws(
      () => device(serial, ['--project=android']),
      /dedicated_api36_pixel_required/
    )
  })
})

test('the Play Store updates nothing during a run, and is then as it was before', (t) => {
  const [first, second, third] = ['emulator-5554', 'emulator-5556', 'emulator-5558']
  const store = (serial) => `${serial} Play Store`
  const before = { [store(first)]: 'on', [store(second)]: 'off' }
  const { device, settings } = setup(t, undefined, before)
  const devices = [first, second, third].map((serial) => device(serial))
  devices.forEach((phone) => phone.install())
  assert.equal(settings()[store(first)], 'off')
  assert.equal(settings()[store(second)], 'off')
  assert.equal(settings()[store(third)], undefined) // An image without the Play Store.

  devices.forEach((phone) => phone.close())
  assert.deepEqual(settings(), before)
})

test('the Play Store is found next to another package with its name inside', (t) => {
  const store = 'emulator-5554 Play Store'
  const phone = { ...PIXEL, storeOverlay: true }
  const { device, settings } = setup(t, phone, { [store]: 'on' })
  device('emulator-5554').install()
  assert.equal(settings()[store], 'off')
})

test('a Play Store that stays off after the run is reported', (t) => {
  const phone = { ...PIXEL, storeStaysOff: true }
  const { device } = setup(t, phone, { 'emulator-5554 Play Store': 'on' })
  const run = device('emulator-5554')
  run.install()
  assert.throws(() => run.close(), /play_store_stays_off/)
})

describe('a phone that has just started', () => {
  test('closes an app whose dialog comes back after every Wait', async (t) => {
    const { answered, ended } = await setup(t).settle({ dialogAt: 0 })
    assert.deepEqual({ answered, ended }, { answered: 1, ended: true })
  })

  test('taps only what this read of the screen shows', async (t) => {
    const saved = '<node resource-id="android:id/aerr_close" bounds="[0,0][20,20]" />'
    const start = { dialogAt: 0, readableAt: 3000, saved }
    const { answered, ended } = await setup(t).settle(start)
    assert.deepEqual({ answered, ended }, { answered: 1, ended: true })
  })

  test('is ready five seconds after a window has the focus', async (t) => {
    const { now, answered } = await setup(t).settle({ focusAt: 8000 })
    assert.deepEqual({ now, answered }, { now: 13_000, answered: 0 })
  })

  test('starts the five seconds again when the focus is lost', async (t) => {
    const start = { focusLostAt: 3000, focusBackAt: 5000 }
    assert.equal((await setup(t).settle(start)).now, 10_000)
  })

  for (const [name, start] of [
    ['no window ever has the focus', { focusAt: 1e9 }],
    ['a dialog cannot be read', { dialogAt: 0, readableAt: 1e9 }],
  ])
    test(`fails when ${name}`, async (t) => {
      await assert.rejects(setup(t).settle(start, 10_000), /device_not_responding/)
    })

  test('fails at once when our own app stops responding', async (t) => {
    const { settle, screen } = setup(t)
    await assert.rejects(settle({ dialogAt: 0, app: bundle }), /app_not_responding/)
    const { now, ended } = screen()
    assert.deepEqual({ now, ended }, { now: 0, ended: undefined })
  })

  test('is judged by its screen now, and the saved screen of an old dialog is left out', async (t) => {
    const lastAnr = 'Window{1 u0 Application Not Responding: com.android.systemui}'
    assert.equal((await setup(t).settle({ lastAnr })).answered, 0)
  })
})

test('two emulators reach their own backend, and closing one leaves the other connected', (t) => {
  const { routes, devices } = twoEmulators(t)
  const [first, second] = devices
  first.install()
  second.install()
  const { 'emulator-5554': one, 'emulator-5556': two } = routes()
  assert.deepEqual([one['tcp:4088'], one['tcp:23068']], ['tcp:24100', 'tcp:24300'])
  assert.deepEqual([two['tcp:4088'], two['tcp:23068']], ['tcp:24102', 'tcp:24302'])

  first.close()
  assert.deepEqual(routes(), { 'emulator-5554': {}, 'emulator-5556': two })
})

test("the keyboard's spell checker is off during a run, and then as it was before", (t) => {
  const spelling = (serial) => `${serial} secure spell_checker_enabled`
  const before = { [spelling('emulator-5556')]: '1' }
  const { settings, devices } = twoEmulators(t, before)
  devices.forEach((device) => device.install())
  assert.equal(settings()[spelling('emulator-5554')], '0')
  assert.equal(settings()[spelling('emulator-5556')], '0')

  devices.forEach((device) => device.close())
  assert.deepEqual(settings(), before)
})
