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
  fs.writeFileSync(settingsFile, JSON.stringify(settings))
  const answers = {
    ...(action === 'get' && { [line]: settings[name] ?? 'null' }),
    'emu avd name': 'cc-mw-poc-' + serial,
    'shell getprop sys.boot_completed': '1',
    'shell getprop ro.build.version.sdk': phone.api,
    'shell getprop ro.product.cpu.abi': 'arm64-v8a',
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

/** The stand-in tools on PATH, the phone they answer for, and what is kept for each serial. */
function setup(t, phone = { api: 36, size: '1080x2400' }, settings = {}) {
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
  return { device, routes, settings: kept }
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
