// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// Story 6.15c review H1: the runtime and device choices of the iOS 16.4 launch and the paired
// watch sync, on the shape `xcrun simctl list runtimes --json` prints.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, test } from 'node:test'
import {
  deviceTypeFor,
  exportedRuntime,
  installMinRuntime,
  minRuntimeDownloadArgs,
  newestWatchRuntime,
  pairAlreadyActive,
  runtimeFor,
  sceneDelegateOf,
  syncedPayload,
} from './ios-compat.mjs'

const iphone = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-14',
  name: 'iPhone 14',
  productFamily: 'iPhone',
}
const ipad = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.iPad-Air',
  name: 'iPad Air',
  productFamily: 'iPad',
}
const watch = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.Apple-Watch-Series-10-46mm',
  name: 'Apple Watch Series 10 (46mm)',
  productFamily: 'Apple Watch',
}
const runtime = (platform, version, available = true, types = []) => ({
  identifier: `com.apple.CoreSimulator.SimRuntime.${platform}-${version.replace(/\./g, '-')}`,
  platform,
  version,
  isAvailable: available,
  supportedDeviceTypes: types,
})
const list = {
  runtimes: [
    runtime('iOS', '26.1', true, [ipad, iphone]),
    runtime('iOS', '16.4', false, [iphone]),
    runtime('watchOS', '11.5', true, [watch]),
    runtime('watchOS', '26.1', true, [watch]),
  ],
}

describe('runtime choice', () => {
  test('an unavailable 16.4 runtime is no runtime, and 26.x never stands in for it', () => {
    assert.equal(runtimeFor(list, '16.4'), null)
  })
  test('an available 16.4 or 16.4.x runtime is chosen', () => {
    const ready = { runtimes: [runtime('iOS', '16.4.1', true, [iphone])] }
    assert.equal(runtimeFor(ready, '16.4')?.version, '16.4.1')
    assert.equal(runtimeFor({ runtimes: [runtime('iOS', '16.40', true)] }, '16.4'), null)
  })
  test('the newest available watchOS runtime pairs', () => {
    assert.equal(newestWatchRuntime(list)?.version, '26.1')
    assert.equal(newestWatchRuntime({ runtimes: [] }), null)
  })
  test('the device type comes from the runtime, by product family', () => {
    assert.equal(deviceTypeFor(list.runtimes[0], 'iPhone')?.name, 'iPhone 14')
    assert.equal(deviceTypeFor(list.runtimes[3], 'Apple Watch')?.name, watch.name)
    assert.equal(deviceTypeFor(list.runtimes[3], 'iPhone'), null)
  })
})

describe('synced payload', () => {
  test('a non-empty JSON object is a sync', () => {
    assert.equal(syncedPayload('{"outfit":"Light jacket","temperature":61}\n'), true)
  })
  test('nothing, an empty object or broken JSON is no sync', () => {
    for (const text of ['', '{}', 'null', '[]', '{"outfit"'])
      assert.equal(syncedPayload(text), false, text)
  })
})

// Canary 51602910185: the SDK 58 template names the app's own SceneDelegate, so the check for the
// SDK 57 class refused a good build before it ever booted iOS 16.4.
test('the scene delegate is the app module class the SDK 58 template declares', () => {
  const plist = (name, executable = 'CoutureCast') => ({
    CFBundleExecutable: executable,
    UIApplicationSceneManifest: {
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [{ UISceneDelegateClassName: name }],
      },
    },
  })
  assert.equal(
    sceneDelegateOf(plist('CoutureCast.SceneDelegate')),
    'CoutureCast.SceneDelegate'
  )
  for (const refused of [
    plist('EXExpoAppSceneDelegate'),
    plist('Other.SceneDelegate'),
    plist('$(PRODUCT_MODULE_NAME).SceneDelegate'),
    plist(''),
    plist('undefined.SceneDelegate', undefined),
    {},
  ])
    assert.throws(() => sceneDelegateOf(refused), /ios_compat_scene_support_required/)
})

test('acquires the exact oldest runtime as an exportable Apple disk image', () => {
  assert.deepEqual(minRuntimeDownloadArgs('/tmp/owned-compat'), [
    '-downloadPlatform',
    'iOS',
    '-buildVersion',
    '16.4',
    '-architectureVariant',
    'universal',
    '-exportPath',
    '/tmp/owned-compat',
  ])
})

test('only the already-active watch pair response permits continuing after activation fails', () => {
  assert.equal(
    pairAlreadyActive({
      status: 37,
      stderr:
        'An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=37):\nThis pair is already active.\nOperation already in progress\n',
    }),
    true
  )
  assert.equal(
    pairAlreadyActive({ status: 37, stderr: 'Operation already in progress' }),
    false
  )
  assert.equal(
    pairAlreadyActive({ status: 1, stderr: 'This pair is already active.' }),
    false
  )
})

test('imports either export format and refuses multiple candidates or symlinks', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-runtime-export-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const dmg = path.join(directory, 'iOS 16.4.dmg')
  const bundle = path.join(directory, 'iOS 16.4-20E247.exportedBundle')
  fs.symlinkSync(dmg, path.join(directory, 'redirect.dmg'))
  assert.throws(() => exportedRuntime(directory), /ios_min_runtime_image_count:0/)
  fs.writeFileSync(dmg, '')
  assert.equal(exportedRuntime(directory), dmg)
  fs.mkdirSync(bundle)
  assert.throws(() => exportedRuntime(directory), /ios_min_runtime_image_count:2/)
  fs.unlinkSync(dmg)
  assert.equal(exportedRuntime(directory), bundle)
})

test('repeated historical 22.4% progress stalls, retries, and imports the successful export', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] })
  const report = {}
  const downloads = []
  const stalledChild = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: t.mock.fn(() => stalledChild.emit('close', null)),
  })
  let imported
  const setupDeadline = Date.now() + 5_000
  const install = installMinRuntime(report, setupDeadline, {
    stallMs: 200,
    pollMs: 10,
    spawnDownload(binary, args, options) {
      assert.equal(binary, 'xcodebuild')
      assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe'])
      assert.deepEqual(args.slice(0, 6), [
        '-downloadPlatform',
        'iOS',
        '-buildVersion',
        '16.4',
        '-architectureVariant',
        'universal',
      ])
      const directory = args.at(-1)
      downloads.push(directory)
      if (downloads.length === 1) return stalledChild

      const successfulChild = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      })
      fs.mkdirSync(path.join(directory, '16.4.exportedBundle'))
      queueMicrotask(() => successfulChild.emit('close', 0))
      return successfulChild
    },
    runImport(binary, args, { timeout }) {
      assert.equal(binary, 'xcodebuild')
      assert.deepEqual(args, [
        '-importPlatform',
        path.join(downloads[1], '16.4.exportedBundle'),
      ])
      assert.ok(fs.statSync(args[1]).isDirectory())
      assert.equal(timeout, setupDeadline - Date.now())
      imported = true
      return { status: 0, stdout: '', stderr: '' }
    },
  })
  t.mock.timers.tick(100)
  const progress = 'Downloading iOS 16.4: 22.4%\r'
  stalledChild.stderr.write(progress)
  t.mock.timers.tick(100)
  stalledChild.stderr.write(progress)
  t.mock.timers.tick(90)
  stalledChild.stderr.write(progress)
  assert.equal(stalledChild.kill.mock.callCount(), 0)
  t.mock.timers.tick(10)
  assert.deepEqual(
    stalledChild.kill.mock.calls.map((call) => call.arguments),
    [['SIGKILL']]
  )
  await install
  assert.equal(report.download[0].error, 'download_stalled')
  assert.match(report.download[0].tail, /22\.4%\rDownloading.*22\.4%/)
  assert.equal(report.download[1].status, 0)
  assert.equal(report.import.status, 0)
  assert.equal(imported, true)
  assert.ok(downloads.every((directory) => !fs.existsSync(directory)))
})
