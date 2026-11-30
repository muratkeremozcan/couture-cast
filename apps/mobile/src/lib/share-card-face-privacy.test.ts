// Step 101 exercises the production renderer with synthetic PNGs and a controlled native bridge.
import { Buffer } from 'buffer'
import { PNG } from 'pngjs/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SHARE_CARD_MAX_BYTES, type PreparedShareCard } from '@couture/api-client'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'
import { type ShareCardFaceRenderer } from '../../modules/share-card-face-renderer'
import { faceCoverBetween, MAX_FACE_COVERS } from './share-card-face-cover'

const bridge = vi.hoisted(() => ({
  native: vi.fn<() => ShareCardFaceRenderer | null>(),
  fixture: vi.fn<() => boolean>(),
  failOnce: vi.fn<() => boolean>(),
}))
vi.mock('../../modules/share-card-face-renderer', () => ({
  shareCardFaceRenderer: bridge.native,
}))
vi.mock('./share-card-native-fixture', () => ({
  shareCardFixtureEvidenceEnabled: bridge.fixture,
  consumeShareCardEncoderFailureFixture: bridge.failOnce,
}))

import { coverShareCardFaces } from './share-card-face-privacy'
import { sha256Hex } from './share-card-digest'

const cover = { x: 72, y: 240, width: 20, height: 30 }
const rgb = 0x382d43
const png = Buffer.from(card.pngBase64, 'base64')
const signal = () => new AbortController().signal
const limit = SHARE_CARD_MAX_BYTES + 16 * 1024

// Include ancillary chunks with real PNG framing. The renderer discards their metadata bytes.
function chunk(name: string, data = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(12 + data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(name, 4, 'ascii')
  data.copy(bytes, 8)
  return bytes
}

beforeEach(() => {
  bridge.native.mockReset().mockReturnValue(null)
  bridge.fixture.mockReset().mockReturnValue(false)
  bridge.failOnce.mockReset().mockReturnValue(false)
})

describe('Step 101 local face renderer', () => {
  it('rejects a nonzero rectangle that crosses the source photo boundary', () => {
    expect(faceCoverBetween({ x: 71, y: 240 }, { x: 90, y: 270 })).toBeNull()
  })

  it.each([
    [
      'unknown template',
      { ...card, templateVersion: 2 } as unknown as PreparedShareCard,
      [cover],
    ],
    ['wrong width', { ...card, width: 1079 as 1080 }, [cover]],
    ['wrong height', { ...card, height: 1349 as 1350 }, [cover]],
    ['no covers', card, []],
    ['too many covers', card, Array.from({ length: MAX_FACE_COVERS + 1 }, () => cover)],
    ['outside the photo', card, [{ ...cover, x: cover.x - 1 }]],
  ] as const)(
    'rejects %s before opening either encoder',
    async (_case, source, covers) => {
      await expect(coverShareCardFaces(source, covers, signal())).rejects.toThrow(
        'render'
      )
      expect(bridge.native).not.toHaveBeenCalled()
    }
  )

  it('rejects a pre-cancelled request and consumes a one-shot fixture failure before encoding', async () => {
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(
      coverShareCardFaces(card, [cover], cancelled.signal)
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
    bridge.failOnce.mockReturnValueOnce(true)
    await expect(coverShareCardFaces(card, [cover], signal())).rejects.toThrow('render')
    expect(bridge.native).not.toHaveBeenCalled()
  })

  it.each(['ordinary', 'fixture without metrics', 'fixture with metrics'] as const)(
    'validates and freezes the same metadata-free PNG via %s',
    async (mode) => {
      const raster = PNG.sync.read(png)
      const fill = Buffer.from([0x38, 0x2d, 0x43, 255])
      for (let y = cover.y; y < cover.y + cover.height; y++) {
        const start = (y * raster.width + cover.x) * 4
        raster.data.fill(fill, start, start + cover.width * 4)
      }
      const edited = PNG.sync.write(raster, { colorType: 2, deflateLevel: 1 })
      const withMetadata = Buffer.concat([
        edited.subarray(0, 33),
        chunk('tEXt', Buffer.from('Synthetic\0fixture')),
        edited.subarray(33),
      ]).toString('base64')
      const metrics = { elapsedMs: 14, beforeKiB: 200, peakKiB: 280 }
      const render = vi.fn().mockResolvedValue(withMetadata)
      const renderWithMetrics = vi
        .fn()
        .mockResolvedValue({ pngBase64: withMetadata, metrics })
      bridge.fixture.mockReturnValue(mode !== 'ordinary')
      bridge.native.mockReturnValue({
        render,
        ...(mode !== 'fixture without metrics' ? { renderWithMetrics } : {}),
      })
      const result = await coverShareCardFaces(card, [cover], signal())
      const usesMetrics = mode === 'fixture with metrics'
      expect(usesMetrics ? renderWithMetrics : render).toHaveBeenCalledExactlyOnceWith(
        card.pngBase64,
        [72, 240, 20, 30],
        rgb
      )
      expect(usesMetrics ? render : renderWithMetrics).not.toHaveBeenCalled()
      expect(result.originalSha256).toBe(card.sha256)
      expect(result.usedNativeEncoder).toBe(true)
      expect(result.card.pngBase64).toBe(edited.toString('base64'))
      expect(result.card.sha256).toBe(await sha256Hex(Uint8Array.from(edited)))
      expect(result.card.sha256).not.toBe(card.sha256)
      expect(result.encoderMetrics).toEqual(
        usesMetrics ? { ...metrics, pngBytes: edited.length } : undefined
      )
      expect(Object.isFrozen(result)).toBe(true)
      expect(Object.isFrozen(result.card)).toBe(true)
    }
  )

  it.each([
    ['encoded oversized result', () => 'A'.repeat(4 * Math.ceil(limit / 3) + 4)],
    ['decoded oversized result', () => Buffer.alloc(limit + 1).toString('base64')],
    ['truncated header', () => png.subarray(0, 32).toString('base64')],
    [
      'trailing truncated chunk',
      () => Buffer.concat([png, Buffer.alloc(7)]).toString('base64'),
    ],
    [
      'declared chunk beyond EOF',
      () => png.subarray(0, png.length - 1).toString('base64'),
    ],
    [
      'unknown critical chunk',
      () => Buffer.concat([png, chunk('ABCD')]).toString('base64'),
    ],
    [
      'malformed ancillary chunk name',
      () => Buffer.concat([png, chunk('tEX!')]).toString('base64'),
    ],
  ] as const)('rejects native %s without falling back', async (_case, payload) => {
    bridge.native.mockReturnValue({ render: vi.fn().mockResolvedValue(payload()) })
    await expect(coverShareCardFaces(card, [cover], signal())).rejects.toThrow('render')
  })

  it('validates fallback input before approving an edit', async () => {
    const pngBase64 = png.subarray(0, png.length - 1).toString('base64')
    await expect(
      coverShareCardFaces({ ...card, pngBase64 }, [cover], signal())
    ).rejects.toThrow('invalid_png')
  })

  it.each([
    [1, card.height],
    [card.width, 1],
  ])(
    'rejects inconsistent fallback decoder dimensions %i × %i',
    async (width, height) => {
      const decoded = { width, height, data: Buffer.alloc(width * height * 4) }
      const read = vi.spyOn(PNG.sync, 'read').mockReturnValueOnce(decoded)
      try {
        await expect(coverShareCardFaces(card, [cover], signal())).rejects.toThrow(
          'render'
        )
        expect(read).toHaveBeenCalledOnce()
      } finally {
        read.mockRestore()
      }
    }
  )

  it('encodes two opaque covers in the JS fallback and preserves all other pixels', async () => {
    const otherCover = { ...cover, x: 172, y: 280 }
    const result = await coverShareCardFaces(card, [cover, otherCover], signal())
    const edited = Buffer.from(result.card.pngBase64, 'base64')
    const expected = PNG.sync.read(png)
    const fill = Buffer.from([0x38, 0x2d, 0x43, 255])
    for (const { x, y, width, height } of [cover, otherCover]) {
      for (let row = y; row < y + height; row++) {
        const start = (row * expected.width + x) * 4
        expected.data.fill(fill, start, start + width * 4)
      }
    }
    expect(PNG.sync.read(edited).data.equals(expected.data)).toBe(true)
    expect(result.usedNativeEncoder).toBe(false)
    expect(result.originalSha256).toBe(card.sha256)
    expect(result.card.sha256).toBe(await sha256Hex(Uint8Array.from(edited)))
    expect(result.card.sha256).not.toBe(card.sha256)
  })

  it('drops native encoder output if the composer cancels while rendering', async () => {
    const controller = new AbortController()
    bridge.native.mockReturnValue({
      render: () => {
        controller.abort()
        return Promise.resolve(card.pngBase64)
      },
    })
    await expect(
      coverShareCardFaces(card, [cover], controller.signal)
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})
