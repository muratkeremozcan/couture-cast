// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  parseAndroidMediaPaths,
  readAndroidReceiverArtifact,
  readPreviewDigestFromTree,
  sha256,
  verifyAndroidReceivedShareCard,
  verifyReceivedShareCard,
  verifySavedShareCard,
} from './evidence.mjs'

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc
})

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255]
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const name = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0)
  return Buffer.concat([length, name, data, crc])
}

/** Builds a structurally valid 1080x1350 8-bit RGB share-card PNG with a caller-chosen payload. */
function makeValidShareCardPng(payloadByte = 0x42) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(1080, 0)
  ihdr.writeUInt32BE(1350, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', Buffer.from([0x78, 0x9c, payloadByte, 0x00, 0x01])),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

describe('mobilewright/native/evidence', () => {
  test('reads debug digest and release plain preview identifiers from a view tree', () => {
    const digest = 'a'.repeat(64)
    assert.deepEqual(
      readPreviewDigestFromTree([
        {
          identifier: 'root',
          children: [
            {
              identifier: `com.couturecast.story68:id/share-card-preview-loaded-${digest}`,
            },
          ],
        },
      ]),
      { loaded: true, digest }
    )
    assert.deepEqual(
      readPreviewDigestFromTree([
        { identifier: 'share-card-preview-loaded', children: [] },
      ]),
      { loaded: true, digest: null }
    )
    assert.deepEqual(
      readPreviewDigestFromTree([{ identifier: 'share-card-preview', children: [] }]),
      { loaded: false, digest: null }
    )
  })

  test('parses sorted unique cc68 PNG paths from Android MediaStore query output', () => {
    const query = [
      'Row: 0 _id=1, _data=/storage/emulated/0/Pictures/cc68-bbbb.png, _display_name=cc68-bbbb.png',
      'Row: 1 _id=2, _data=/storage/emulated/0/Pictures/other.jpg, _display_name=other.jpg',
      'Row: 2 _id=3, _data=/storage/emulated/0/Pictures/cc68-aaaa.png, _display_name=cc68-aaaa.png',
      'Row: 3 _id=4, _data=/storage/emulated/0/Pictures/cc68-aaaa.png, _display_name=cc68-aaaa.png',
    ].join('\n')
    assert.deepEqual(parseAndroidMediaPaths(query), [
      '/storage/emulated/0/Pictures/cc68-aaaa.png',
      '/storage/emulated/0/Pictures/cc68-bbbb.png',
    ])
  })

  test('passes when exactly one new valid PNG matches the approved digest and cache is empty', async () => {
    const png = makeValidShareCardPng(0x11)
    const digest = sha256(png)
    let cacheChecked = false
    const result = await verifySavedShareCard({
      beforePaths: ['/storage/emulated/0/Pictures/cc68-old.png'],
      afterPaths: [
        '/storage/emulated/0/Pictures/cc68-old.png',
        '/storage/emulated/0/Pictures/cc68-new.png',
      ],
      expectedSha256: digest,
      readFile: async () => png,
      checkCache: () => {
        cacheChecked = true
      },
    })
    assert.equal(cacheChecked, true)
    assert.deepEqual(result, {
      path: '/storage/emulated/0/Pictures/cc68-new.png',
      sha256: digest,
      bytes: png.length,
      exactOneNewAsset: true,
      featureCacheEmpty: true,
    })
  })

  test('AC6 negative control (a): a changed picture byte fails with distinct digest mismatch', async () => {
    const expected = makeValidShareCardPng(0x11)
    const altered = makeValidShareCardPng(0x22)
    await assert.rejects(
      () =>
        verifySavedShareCard({
          beforePaths: [],
          afterPaths: ['/storage/emulated/0/Pictures/cc68-new.png'],
          expectedSha256: sha256(expected),
          readFile: async () => altered,
          checkCache: () => undefined,
        }),
      /^Error: saved_share_card_digest_mismatch$/
    )
  })

  test('AC6 negative control (b): a second new picture fails with distinct multiple-pictures error', async () => {
    const png = makeValidShareCardPng(0x11)
    await assert.rejects(
      () =>
        verifySavedShareCard({
          beforePaths: ['/storage/emulated/0/Pictures/cc68-old.png'],
          afterPaths: [
            '/storage/emulated/0/Pictures/cc68-old.png',
            '/storage/emulated/0/Pictures/cc68-one.png',
            '/storage/emulated/0/Pictures/cc68-two.png',
          ],
          expectedSha256: sha256(png),
          readFile: async () => png,
          checkCache: () => undefined,
        }),
      /^Error: saved_share_card_multiple_new_pictures$/
    )
  })

  test('AC6 negative control (c): a receiver that got nothing fails with distinct error', async () => {
    const png = makeValidShareCardPng(0x11)
    await assert.rejects(
      () =>
        verifyReceivedShareCard({
          readBytes: async () => null,
          expectedSha256: sha256(png),
        }),
      /^Error: share_receiver_received_nothing$/
    )
    await assert.rejects(
      () =>
        verifyReceivedShareCard({
          readBytes: async () => Buffer.alloc(0),
          expectedSha256: sha256(png),
        }),
      /^Error: share_receiver_received_nothing$/
    )
  })

  test('receiver proof passes on exact bytes and fails on altered bytes or invalid PNG', async () => {
    const png = makeValidShareCardPng(0x33)
    const digest = sha256(png)
    const proof = await verifyReceivedShareCard({
      readBytes: async () => png,
      expectedSha256: digest,
    })
    assert.deepEqual(proof, { sha256: digest, bytes: png.length })

    await assert.rejects(
      () =>
        verifyReceivedShareCard({
          readBytes: async () => makeValidShareCardPng(0x44),
          expectedSha256: digest,
        }),
      /^Error: share_receiver_digest_mismatch$/
    )
    await assert.rejects(
      () =>
        verifyReceivedShareCard({
          readBytes: async () => Buffer.from('not-a-png'),
          expectedSha256: digest,
        }),
      /^Error: share_receiver_invalid_png$/
    )
  })

  test('readAndroidReceiverArtifact returns null when adb exec-out emits empty stdout with exit 0', async () => {
    const png = makeValidShareCardPng(0x55)
    const digest = sha256(png)
    const emptySpawn = () => ({ status: 0, stdout: Buffer.alloc(0), error: undefined })
    assert.equal(
      readAndroidReceiverArtifact({ device: 'emulator-5576', spawn: emptySpawn }),
      null
    )
    await assert.rejects(
      () =>
        verifyAndroidReceivedShareCard({
          device: 'emulator-5576',
          expectedSha256: digest,
          spawn: emptySpawn,
        }),
      /^Error: share_receiver_received_nothing$/
    )

    const validSpawn = () => ({ status: 0, stdout: png, error: undefined })
    const proof = await verifyAndroidReceivedShareCard({
      device: 'emulator-5576',
      expectedSha256: digest,
      spawn: validSpawn,
    })
    assert.deepEqual(proof, { sha256: digest, bytes: png.length })
  })
})
