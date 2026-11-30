// Step 101: exercise the OS-local detector on owned, synthetic device-only inputs.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'

const cases = ['regular', 'small', 'blank']
const imageName = (kind) => `story101-detect-${kind}.png`
const reportName = 'story101-detector-probe.json'
const photo = { x: 72, y: 240, width: 936, height: 900 }
const portraits = [
  {
    left: 130,
    top: 330,
    landmarks: [
      [138, 177],
      [235, 177],
      [184, 273],
    ],
  },
  {
    left: 573,
    top: 330,
    landmarks: [
      [127, 177],
      [228, 177],
      [182, 269],
    ],
  },
]

async function detectorInputs(root) {
  const { default: sharp } = await import('sharp')
  const source = path.join(
    root,
    'playwright/support/fixtures/share-card-worker-portraits.png'
  )
  const photoLayer = await sharp({
    create: {
      width: photo.width,
      height: photo.height,
      channels: 3,
      background: '#95aeaa',
    },
  })
    .png()
    .toBuffer()
  const canvas = () =>
    sharp({
      create: { width: 1080, height: 1350, channels: 3, background: '#f5f0e4' },
    })
  const smallSize = 96
  const small = await Promise.all(
    portraits.map(async ({ left, top }) => ({
      input: await sharp(source)
        .extract({ left, top, width: 375, height: 375 })
        .resize(smallSize, smallSize)
        .png()
        .toBuffer(),
      left: left + 140,
      top: top + 140,
    }))
  )
  const layer = { input: photoLayer, left: photo.x, top: photo.y }
  return {
    regular: fs.readFileSync(source),
    small: await canvas()
      .composite([layer, ...small])
      .removeAlpha()
      .png()
      .toBuffer(),
    blank: await canvas().composite([layer]).removeAlpha().png().toBuffer(),
  }
}

function validBox(box) {
  return (
    box &&
    Object.keys(box).length === 4 &&
    [box.x, box.y, box.width, box.height].every(Number.isFinite) &&
    box.width > 0 &&
    box.height > 0
  )
}

function inPhoto(box) {
  return (
    box.x >= photo.x &&
    box.y >= photo.y &&
    box.x + box.width <= photo.x + photo.width &&
    box.y + box.height <= photo.y + photo.height
  )
}

function coversLandmarks(box, points) {
  return points.every(
    ([x, y]) =>
      x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  )
}

function summarizeProbe(result) {
  if (!result || Object.keys(result).sort().join(',') !== 'blank,regular,small')
    throw new Error('invalid_native_detector_probe')
  return Object.fromEntries(
    cases.map((kind) => {
      const value = result[kind]
      if (value === null) return [kind, { available: false }]
      if (
        !value ||
        Object.keys(value).sort().join(',') !== 'boxes,elapsedMs' ||
        !Number.isFinite(value.elapsedMs) ||
        value.elapsedMs < 0 ||
        value.elapsedMs > 60_000 ||
        !Array.isArray(value.boxes) ||
        value.boxes.length > 32 ||
        !value.boxes.every(validBox)
      )
        throw new Error('invalid_native_detector_probe')
      const scale = kind === 'small' ? 96 / 375 : 1
      const offset = kind === 'small' ? 140 : 0
      const covered =
        kind === 'blank'
          ? 0
          : portraits.filter(({ left, top, landmarks }) =>
              value.boxes.some(
                (box) =>
                  inPhoto(box) &&
                  box.width <= 375 * scale &&
                  box.height <= 375 * scale &&
                  coversLandmarks(
                    box,
                    landmarks.map(([x, y]) => [
                      left + offset + x * scale,
                      top + offset + y * scale,
                    ])
                  )
              )
            ).length
      return [
        kind,
        {
          available: true,
          elapsedMs: value.elapsedMs,
          boxes: value.boxes.length,
          covered,
        },
      ]
    })
  )
}

function iosDocuments({ run, device, appId }) {
  const container = run('xcrun', [
    'simctl',
    'get_app_container',
    device,
    appId,
    'data',
  ]).trim()
  if (
    !path.isAbsolute(container) ||
    !container.includes(`/Devices/${device}/data/Containers/Data/Application/`)
  )
    throw new Error('owned_ios_detector_container_required')
  const documents = path.join(container, 'Documents')
  return {
    write: (name, bytes) =>
      fs.writeFileSync(path.join(documents, name), bytes, { mode: 0o600 }),
    read: (name) =>
      fs.existsSync(path.join(documents, name))
        ? fs.readFileSync(path.join(documents, name), 'utf8')
        : null,
    remove: (names) => {
      for (const name of names) fs.rmSync(path.join(documents, name), { force: true })
    },
  }
}

function androidDocuments({ run, adb, device, appId }) {
  const privateFile = (name) => `files/${name}`
  const runAs = (action, ...args) =>
    run(adb, ['-s', device, 'shell', 'run-as', appId, action, ...args])
  return {
    write: (name, bytes) => {
      const result = spawnSync(
        adb,
        [
          '-s',
          device,
          'exec-in',
          'run-as',
          appId,
          'sh',
          '-c',
          `'cat > ${privateFile(name)}'`,
        ],
        { input: bytes, timeout: 10_000 }
      )
      if (
        result.status !== 0 ||
        Number(runAs('stat', '-c', '%s', privateFile(name))) !== bytes.length
      )
        throw new Error('native_detector_fixture_write_failed')
    },
    read: (name) => {
      const result = spawnSync(
        adb,
        ['-s', device, 'exec-out', 'run-as', appId, 'cat', privateFile(name)],
        { encoding: 'utf8', timeout: 5_000, maxBuffer: 32 * 1024 }
      )
      if (result.error) throw new Error('native_detector_probe_read_failed')
      return result.status === 0 ? result.stdout : null
    },
    remove: (names) => runAs('rm', '-f', ...names.map(privateFile)),
  }
}

/** Returns closed device evidence. Detector misses leave the manual release path available. */
export async function runNativeFaceDetectorProbe(ctx) {
  const documents = ctx.platform === 'ios' ? iosDocuments(ctx) : androidDocuments(ctx)
  const ownFiles = [reportName, ...cases.map(imageName)]
  documents.remove(ownFiles)
  try {
    const inputs = await detectorInputs(ctx.root)
    for (const kind of cases) documents.write(imageName(kind), inputs[kind])
    ctx.openUrl('couturecast-story68://__story68__/share-card?mode=face_detector_probe')
    const deadline = Date.now() + 20_000
    do {
      const raw = documents.read(reportName)
      if (raw) {
        let result
        try {
          result = JSON.parse(raw)
        } catch {
          await setTimeout(200)
          continue
        }
        const probe = summarizeProbe(result)
        return {
          platform: ctx.platform,
          status: 'measured',
          ...probe,
          actionable:
            probe.regular.boxes === 2 &&
            probe.regular.covered === 2 &&
            probe.small.boxes === 2 &&
            probe.small.covered === 2 &&
            probe.blank.boxes === 0,
        }
      }
      await setTimeout(200)
    } while (Date.now() < deadline)
    return {
      platform: ctx.platform,
      status: 'unverified',
      reason: 'missing_result',
      actionable: false,
    }
  } catch {
    return {
      platform: ctx.platform,
      status: 'unverified',
      reason: 'probe_failed',
      actionable: false,
    }
  } finally {
    documents.remove(ownFiles)
  }
}
