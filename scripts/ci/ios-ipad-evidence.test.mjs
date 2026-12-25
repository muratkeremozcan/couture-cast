// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import {
  closedObservation,
  exportedAttachments,
  makeSceneRoute,
  metroProof,
  screenshotAttachment,
  validateObservation,
  validateSceneAnswer,
  verifyScreenshot,
} from './ios-ipad-evidence.mjs'

const device = '0830479d-095c-4c05-97af-46ebdcf26ef2'
const scene = '57880f40-7841-47b9-a37b-a54de6e1d814'
const window = '54d562e4-11d3-4865-9548-bfe4a0db4bcc'
const testIdentifier =
  'ShareCardShareSheetUITests/testIPadWindowResizeKeepsComposerAndAnchoredShare'

test('the CLI reaches its runner check when invoked through a symlink', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ipad-cli-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const command = path.join(directory, 'proof.mjs')
  fs.symlinkSync(
    fileURLToPath(new URL('./ios-ipad-evidence.mjs', import.meta.url)),
    command
  )
  const result = spawnSync(process.execPath, [command, 'invalid-device', directory], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /::error::ios_ipad_owned_hosted_runner_required/)
})

function validObservation() {
  const witnesses = new Map()
  const step = (token, x, y, width, height) => {
    const witness = { token, scene, window, pid: 10, bounds: [0, 0, width, height] }
    witnesses.set(token, witness)
    const { bounds } = witness
    return {
      scene: { bounds, ...witness },
      screenWindow: { x, y, width, height },
      deviceOrientation: 1,
    }
  }
  const before = step('t1', 20, 45, 780, 900)
  const resized = step('t2', 20, 45, 630, 805)
  const resizedAgain = step('t3', 20, 45, 742, 878)
  const afterClose = step('t4', 20, 45, 742, 878)
  const share = { x: 460, y: 743, width: 160, height: 42 }
  const popup = { x: 318, y: 520, width: 332, height: 198 }
  const nativeAnchor = { x: 440, y: 698, width: 160, height: 42 }
  return {
    value: {
      before,
      resized,
      resizedAgain,
      afterClose,
      initialAnchor: { share, popup, nativeAnchor },
      finalAnchor: {
        share: { ...share },
        popup: { ...popup },
        nativeAnchor: { ...nativeAnchor },
      },
    },
    witnesses,
  }
}

test('accepts two genuine native window changes in the same scene, window, orientation and process', () => {
  const { value, witnesses } = validObservation()
  assert.equal(validateObservation(value, witnesses), value)
  const payload = Buffer.from(JSON.stringify(value)).toString('base64')
  assert.deepEqual(closedObservation(`CC615E_IPAD_OBSERVATION|${payload}\n`), value)
  assert.throws(
    () =>
      closedObservation(
        `CC615E_IPAD_OBSERVATION|${payload}\nCC615E_IPAD_OBSERVATION|${payload}\n`
      ),
    /observation_missing/
  )
})

test('rejects stale or forged probes, rotations, relaunches and UI measurements without a real resize', () => {
  for (const change of [
    (record) => {
      record.resized.scene.token = 'unused'
    },
    (record) => {
      record.resized.scene.pid = 42
    },
    (record) => {
      record.resized.deviceOrientation = 3
    },
    (record) => {
      record.resized.screenWindow.height += 80
    },
    (record) => {
      record.resizedAgain = record.resized
    },
    (record) => {
      record.resizedAgain.screenWindow.width = record.resized.screenWindow.width
      record.resizedAgain.scene.bounds[2] = record.resized.screenWindow.width
    },
  ]) {
    const { value, witnesses } = validObservation()
    change(value)
    assert.throws(() => validateObservation(value, witnesses), /ios_ipad_/)
  }
  const { value, witnesses } = validObservation()
  value.resized.scene.bounds = value.before.scene.bounds
  witnesses.get(value.resized.scene.token).bounds = value.before.scene.bounds
  value.resized.screenWindow = value.before.screenWindow
  assert.throws(
    () => validateObservation(value, witnesses),
    /genuine_window_resize_required/
  )
})

// Run 51772240670: both popovers were right, and the never-rotated simulator reported orientation 0.
test('names an unknown device orientation as its own failure', () => {
  const { value, witnesses } = validObservation()
  for (const step of ['before', 'resized', 'resizedAgain', 'afterClose'])
    value[step].deviceOrientation = 0
  assert.throws(
    () => validateObservation(value, witnesses),
    /ios_ipad_device_orientation_unknown/
  )
})

test('rejects a screen-relative or off-window anchor and a popover detached from Share', () => {
  for (const change of [
    ({ initialAnchor }) => {
      initialAnchor.nativeAnchor = initialAnchor.share
    },
    ({ finalAnchor }) => {
      finalAnchor.popup = { ...finalAnchor.popup, y: 0 }
    },
    (record) => {
      record.finalAnchor.popup.y = 100
    },
  ]) {
    const { value, witnesses } = validObservation()
    change(value)
    assert.throws(
      () => validateObservation(value, witnesses),
      /ios_ipad_(popover_anchor|resized_popover)/
    )
  }
})

test('exposes only the current token-validated focused scene and window during UIKit presentation', () => {
  const answer = {
    version: 1,
    token: 't24',
    platform: 'ios',
    foreground: { scene, window, windowId: 0 },
    windows: [{ id: 0, rect: [0, 0, 700, 800], z: 0, focused: true }],
    records: [{ kind: 'unknown:UILabel', text: 'private fixture copy' }],
    elements: [{ label: 'private fixture copy' }],
  }
  const projected = validateSceneAnswer(answer, { platform: 'ios', token: answer.token })
  assert.deepEqual(projected.records, [])
  assert.deepEqual(projected.elements, [])
  assert.throws(() => validateSceneAnswer(answer, { platform: 'ios', token: 'wrong' }))
  const witnesses = new Map()
  const handle = makeSceneRoute({ read: () => projected }, () => 1234, witnesses)
  let status
  let body
  const response = {
    writeHead(value) {
      status = value
      return this
    },
    end(value) {
      body = value
    },
  }
  assert.equal(handle({ method: 'GET', url: '/ipad-scene' }, response), true)
  assert.equal(status, 200)
  assert.deepEqual(JSON.parse(body), {
    token: 't24',
    scene,
    window,
    pid: 1234,
    bounds: [0, 0, 700, 800],
  })
  assert.deepEqual(JSON.parse(body), witnesses.get('t24'))
  assert.equal(handle({ method: 'GET', url: '/share-anchor' }, response), false)
  const missing = makeSceneRoute(
    { read: () => ({ ...projected, foreground: null }) },
    () => 1234,
    witnesses
  )
  assert.equal(missing({ method: 'GET', url: '/ipad-scene' }, response), true)
  assert.equal(status, 503)
})

test('requires a single successful attachment from the exact iPad and exact test', () => {
  const name = 'cc615e-ipad-anchor'
  const shot = {
    deviceId: device.toUpperCase(),
    isAssociatedWithFailure: false,
    exportedFileName: 'actual.png',
    suggestedHumanReadableName: name + '_1.png',
  }
  assert.equal(
    screenshotAttachment([{ testIdentifier, attachments: [shot] }], device, name),
    'actual.png'
  )
  assert.throws(
    () =>
      screenshotAttachment([{ testIdentifier, attachments: [shot, shot] }], device, name),
    /screenshot_missing/
  )
  for (const overrides of [
    { isAssociatedWithFailure: true },
    { isAssociatedWithFailure: undefined },
    { deviceId: window },
    { exportedFileName: '../actual.png' },
    { suggestedHumanReadableName: 'Failure Screenshot.png' },
  ])
    assert.throws(
      () =>
        screenshotAttachment(
          [{ testIdentifier, attachments: [{ ...shot, ...overrides }] }],
          device,
          name
        ),
      /screenshot_missing/
    )
  assert.throws(
    () =>
      screenshotAttachment(
        [{ testIdentifier: 'OtherTests/testScreenshot', attachments: [shot] }],
        device,
        name
      ),
    /screenshot_missing/
  )
})

test('exports the screenshots the way xcresulttool names the test', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'ipad-attachments-test-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  const recorded = [{ testIdentifier: `${testIdentifier}()`, attachments: [] }]
  // Xcode 27.2 and 27.3: a test is `Class/method()`, and any other --test-id is an error.
  const xcresulttool = (binary, args) => {
    assert.equal(binary, 'xcrun')
    const wanted = args.includes('--test-id') ? args[args.indexOf('--test-id') + 1] : null
    if (wanted !== null && wanted !== recorded[0].testIdentifier)
      throw new Error(`Failed to find test with the provided identifier: ${wanted}`)
    assert.equal(args[args.indexOf('--path') + 1], 'proof.xcresult')
    fs.writeFileSync(
      path.join(args[args.indexOf('--output-path') + 1], 'manifest.json'),
      JSON.stringify(recorded)
    )
  }
  assert.deepEqual(exportedAttachments(xcresulttool, 'proof.xcresult', output), recorded)
})

test('correlates the decoded PNG metadata and full bytes with the original XCTest capture', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ipad-observation-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'actual.png')
  const bytes = Buffer.alloc(2048)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(bytes)
  fs.writeFileSync(file, bytes)
  const observation = {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    pixelWidth: 1668,
    pixelHeight: 2420,
  }
  const metadata = '\n  format: tiff\n  pixelWidth: 1668\n  pixelHeight: 2420\n'
  const inspect = (binary, args) => {
    assert.equal(binary, '/usr/bin/sips')
    const output = args.at(-1)
    if (args[0] === '-s') {
      assert.deepEqual(args.slice(0, -1), ['-s', 'format', 'tiff', file, '--out'])
      assert.equal(path.dirname(path.dirname(output)), directory)
      assert.match(path.basename(path.dirname(output)), /^\.ipad-raster-/)
      fs.writeFileSync(output, 'decoded TIFF fixture')
      return ''
    }
    assert.deepEqual(args.slice(0, -1), [
      '-g',
      'format',
      '-g',
      'pixelWidth',
      '-g',
      'pixelHeight',
    ])
    assert.equal(fs.readFileSync(output, 'utf8'), 'decoded TIFF fixture')
    return metadata
  }
  assert.deepEqual(verifyScreenshot(file, observation, inspect), {
    ...observation,
    bytes,
  })
  assert.throws(
    () => verifyScreenshot(file, { ...observation, pixelHeight: 1000 }, inspect),
    /screenshot_provenance_mismatch/
  )
  assert.throws(() => {
    verifyScreenshot(file, observation, (binary, args) =>
      inspect(binary, args).replace('format: tiff', 'format: jpeg')
    )
  }, /screenshot_provenance_mismatch/)
  assert.throws(
    () => verifyScreenshot(file, observation, () => metadata),
    /popover_screenshot_decode_failed/
  )
  assert.deepEqual(fs.readdirSync(directory), ['actual.png'])
  fs.appendFileSync(file, 'different bytes')
  assert.throws(
    () => verifyScreenshot(file, observation, inspect),
    /screenshot_provenance_mismatch/
  )
})

function pngChunk(type, data) {
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length)
  chunk.write(type, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, data.length + 8)), data.length + 8)
  return chunk
}

// The strict shared gate rejects skipped tests, and real sips is macOS-only.
if (process.platform === 'darwin') {
  test('real sips rejects a CRC-correct corrupt PNG whose metadata still reads', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ipad-raster-test-'))
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const pixelWidth = 832
    const pixelHeight = 1024
    const header = Buffer.alloc(13)
    header.writeUInt32BE(pixelWidth, 0)
    header.writeUInt32BE(pixelHeight, 4)
    header[8] = 8
    header[9] = 2
    const deflated = deflateSync(Buffer.alloc(pixelHeight * (1 + pixelWidth * 3)))
    const png = (raster) =>
      Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        pngChunk('IHDR', header),
        pngChunk('IDAT', raster),
        pngChunk('IEND', Buffer.alloc(0)),
      ])
    const record = (name, raster) => {
      const file = path.join(directory, name)
      const bytes = png(raster)
      fs.writeFileSync(file, bytes)
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      return { file, bytes, observation: { sha256, pixelWidth, pixelHeight } }
    }
    const good = record('valid.png', deflated)
    const corrupt = record('corrupt.png', Buffer.alloc(deflated.length))
    const metadata = execFileSync(
      '/usr/bin/sips',
      ['-g', 'format', '-g', 'pixelWidth', '-g', 'pixelHeight', corrupt.file],
      { encoding: 'utf8' }
    )
    assert.match(metadata, /format: png/)
    assert.match(metadata, /pixelWidth: 832/)
    assert.match(metadata, /pixelHeight: 1024/)
    assert.deepEqual(verifyScreenshot(good.file, good.observation), {
      ...good.observation,
      bytes: good.bytes,
    })
    assert.throws(
      () => verifyScreenshot(corrupt.file, corrupt.observation),
      /popover_screenshot_decode_failed/
    )
    assert.deepEqual(fs.readdirSync(directory).sort(), ['corrupt.png', 'valid.png'])
  })
}

test('records only a nonlazy iOS Debug bundle from the same live owned Metro', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ipad-metro-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  fs.writeFileSync(path.join(directory, 'public-build-env.json'), '{}')
  const url = 'http://127.0.0.1:8089/entry.bundle?platform=ios&dev=true'
  const bytes = Buffer.from('debug fixture')
  const get = (request) =>
    Promise.resolve({
      ok: true,
      body:
        request === url ? bytes : Buffer.from(JSON.stringify({ launchAsset: { url } })),
    })
  const report = await metroProof(directory, { get, ownedPid: () => 12 })
  assert.equal(report.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(report.bytes, bytes.length)
  let pid = 12
  await assert.rejects(
    () => metroProof(directory, { get, ownedPid: () => pid++ }),
    /metro_bundle_unavailable/
  )
  for (const invalid of [
    url.replace('8089', '8081'),
    url.replace('true', 'false'),
    url + '&lazy=true',
  ]) {
    await assert.rejects(
      () =>
        metroProof(directory, {
          ownedPid: () => 12,
          get: () =>
            Promise.resolve({
              ok: true,
              body: Buffer.from(JSON.stringify({ launchAsset: { url: invalid } })),
            }),
        }),
      /metro_debug_manifest_required/
    )
  }
})
