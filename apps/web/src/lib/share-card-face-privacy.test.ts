// Learning path Step 93: Face privacy for shared photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-93-face-privacy-for-shared-photos
import { Blob as NodeBlob } from 'node:buffer'
import { createHash, webcrypto } from 'node:crypto'
import { validateShareCardPng } from '@couture/api-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as faceDetector from './share-card-face-detector'
import type { FaceDetectionResult, FaceDetectionTile } from './share-card-face-detector'
import {
  browserShareCardFaceDetector,
  coverShareCardFaces,
  faceCoverBetween,
  FACE_COVER_COLOR,
  SHARE_CARD_PHOTO,
  suggestedFaceCovers,
} from './share-card-face-privacy'

const model = vi.hoisted(() => ({ estimate: vi.fn(), dispose: vi.fn() }))
vi.mock('./share-card-blazeface.mjs', () => ({
  loadBlazeFace: vi.fn().mockResolvedValue(model),
}))

afterEach(() => vi.unstubAllGlobals())

describe('Community share card face covers', () => {
  it('clips reversed corners and drops invalid or out-of-photo detections', () => {
    expect(faceCoverBetween({ x: 1100, y: 1400 }, { x: 1, y: 2 })).toEqual(
      SHARE_CARD_PHOTO
    )
    expect(
      suggestedFaceCovers([
        { x: Number.NaN, y: 240, width: 60, height: 60 },
        { x: 85, y: 250, width: -1, height: 90 },
        { x: 0, y: 0, width: 15, height: 15 },
        { x: 55.1, y: 211.7, width: 33.2, height: 65.1 },
      ])
    ).toEqual([{ x: 72, y: 240, width: 17, height: 37 }])
  })

  it('flattens the bounded regions before encoding a validated PNG with its own digest', async () => {
    vi.stubGlobal('Blob', NodeBlob)
    vi.stubGlobal('crypto', webcrypto)
    const context = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '',
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(1080 * 1350 * 4) })),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D
    )
    const image = new Image()
    Object.defineProperties(image, {
      naturalWidth: { value: 1080 },
      naturalHeight: { value: 1350 },
    })
    const signal = new AbortController().signal
    await expect(coverShareCardFaces(image, [], signal)).rejects.toThrow(
      'invalid_face_cover'
    )
    const { blob, sha256 } = await coverShareCardFaces(
      image,
      [{ x: 64, y: 220, width: 32, height: 60 }],
      signal
    )
    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0)
    expect(context.fillStyle).toBe(FACE_COVER_COLOR)
    expect(context.fillRect).toHaveBeenCalledWith(72, 240, 24, 40)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    validateShareCardPng(bytes)
    expect(blob.type).toBe('image/png')
    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
  })

  it('uses the packaged worker when platform face detection fails', async () => {
    vi.stubGlobal(
      'FaceDetector',
      class {
        detect() {
          return Promise.reject(new DOMException('Unsupported', 'NotSupportedError'))
        }
      }
    )
    const expected = [{ x: 90, y: 255, width: 45, height: 60 }]
    const fallback = vi
      .spyOn(faceDetector, 'detectShareCardFacesInWorker')
      .mockResolvedValue(expected)
    const image = new Image()
    const signal = new AbortController().signal
    await expect(browserShareCardFaceDetector.detect(image, signal)).resolves.toEqual(
      expected
    )
    expect(fallback).toHaveBeenCalledExactlyOnceWith(image, SHARE_CARD_PHOTO, signal)
  })

  it('keeps separate faces and deduplicates repeated estimates across worker tiles', async () => {
    const reply = vi.fn<(result: FaceDetectionResult) => void>()
    vi.stubGlobal('postMessage', reply)
    vi.stubGlobal('onmessage', null)
    model.estimate
      .mockResolvedValueOnce([
        { topLeft: [20, 20], bottomRight: [60, 60] },
        { topLeft: [88, 88], bottomRight: [112, 112] },
      ])
      .mockResolvedValueOnce([{ topLeft: [20, 20], bottomRight: [100, 100] }])
    await import('./share-card-face-detector.worker')
    const workerMessage = globalThis.onmessage as unknown as (
      event: MessageEvent<FaceDetectionTile[]>
    ) => Promise<void>
    const tiles: FaceDetectionTile[] = [
      {
        bounds: { x: 72, y: 240, width: 128, height: 128 },
        rgba: new Uint8ClampedArray(128 * 128 * 4),
      },
      {
        bounds: { x: 82, y: 250, width: 64, height: 64 },
        rgba: new Uint8ClampedArray(128 * 128 * 4),
      },
    ]
    await workerMessage(new MessageEvent('message', { data: tiles }))
    const result = reply.mock.calls[0]?.[0]
    if (!result || !('faces' in result)) throw new Error('Expected face detections')
    expect(result.faces).toHaveLength(2)
    expect(result.faces[0]).toEqual({ x: 86, y: 252, width: 52, height: 56 })
    expect(result.faces[1]?.x).toBeCloseTo(156.4)
    expect(result.faces[1]?.y).toBeCloseTo(323.2)
    expect(result.faces[1]?.width).toBeCloseTo(31.2)
    expect(result.faces[1]?.height).toBeCloseTo(33.6)
    expect(model.dispose).toHaveBeenCalledOnce()
  })

  it('terminates a cancelled worker and transfers only the five bounded samples', async () => {
    const worker = {
      postMessage: vi.fn<(tiles: FaceDetectionTile[], transfer: ArrayBuffer[]) => void>(),
      terminate: vi.fn(),
    }
    vi.stubGlobal(
      'Worker',
      vi.fn(function () {
        return worker
      })
    )
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(128 * 128 * 4) })),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D
    )
    const controller = new AbortController()
    const pending = faceDetector.detectShareCardFacesInWorker(
      new Image(),
      SHARE_CARD_PHOTO,
      controller.signal
    )
    const [tiles, transfer] = worker.postMessage.mock.calls[0]!
    expect(tiles).toHaveLength(5)
    expect(transfer).toEqual(tiles.map(({ rgba }) => rgba.buffer))
    expect(tiles.every(({ rgba }) => rgba.byteLength === 128 * 128 * 4)).toBe(true)
    controller.abort()
    await expect(pending).rejects.toThrow('face_detection_unavailable')
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})
