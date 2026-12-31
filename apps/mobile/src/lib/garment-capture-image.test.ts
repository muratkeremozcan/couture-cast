// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 83: Clean garment cutouts.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-83-clean-garment-cutouts
// Learning path Step 85: Add several photos at once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-85-add-several-photos-at-once
// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import { Buffer } from 'buffer'
import type { PNG as BrowserPng } from 'pngjs/browser'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => new Map<string, Uint8Array>())
/** The values the code handed to the native `write()`, as they were. */
const written = vi.hoisted(() => [] as Uint8Array[])
const manipulate = vi.hoisted(() => vi.fn())
const deleteFile = vi.hoisted(() => vi.fn((uri: string) => files.delete(uri)))
const paths = vi.hoisted(() => ({
  cache: undefined as string | { uri: string } | undefined,
}))

vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: manipulate,
  SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
}))

vi.mock('expo-file-system', () => ({
  Paths: paths,
  File: class {
    constructor(readonly uri: string) {}

    get exists() {
      return files.has(this.uri)
    }

    bytes() {
      return Promise.resolve(files.get(this.uri)!)
    }

    write(bytes: Uint8Array) {
      written.push(bytes)
      files.set(this.uri, Uint8Array.from(bytes))
      return Promise.resolve()
    }

    delete() {
      deleteFile(this.uri)
    }
  },
}))

const edge = 256
const png = { uri: 'file:///prepared.png', width: edge, height: edge }
const jpeg = { uri: 'file:///prepared.jpeg', width: edge, height: edge }
const source = { uri: 'file:///picked.jpg', width: edge, height: edge }
const uploadLimit = 10 * 1024 * 1024

function colorPhoto(codec: typeof BrowserPng, transparentFormat = false) {
  const channels = transparentFormat ? 4 : 3
  const colorType = transparentFormat ? 6 : 2
  const data = Buffer.alloc(edge * edge * channels, 255)
  for (let y = 64; y < 192; y++) {
    for (let x = 64; x < 192; x++) {
      data.set([36, 92, 161], (y * edge + x) * channels)
    }
  }
  return codec.sync.write(
    { width: edge, height: edge, data },
    {
      colorType,
      inputColorType: colorType,
      inputHasAlpha: transparentFormat,
    }
  )
}

beforeEach(() => {
  files.clear()
  written.length = 0
  paths.cache = undefined
  deleteFile.mockClear()
  manipulate.mockReset().mockResolvedValueOnce(png).mockResolvedValueOnce(jpeg)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([
  { name: 'RGB', hasAlpha: false },
  { name: 'RGBA', hasAlpha: true },
])(
  'imports and prepares a $name PNG with a UTF-8-only TextDecoder',
  async ({ hasAlpha }) => {
    vi.resetModules()
    const BrowserTextDecoder = globalThis.TextDecoder
    vi.stubGlobal(
      'TextDecoder',
      class extends BrowserTextDecoder {
        constructor(label?: string, options?: TextDecoderOptions) {
          super(label, options)
          if (this.encoding !== 'utf-8')
            throw new RangeError(`Unknown encoding: ${label ?? ''}`)
        }
      }
    )
    expect(() => new TextDecoder('latin1')).toThrow(RangeError)

    const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
    const { PNG } = await import('pngjs/browser')
    files.set(png.uri, colorPhoto(PNG, hasAlpha))

    const result = await prepareGarmentCaptureImage(
      source,
      '1:1',
      true,
      new AbortController().signal
    )

    expect(result).toMatchObject({
      file: { uri: png.uri },
      mimeType: 'image/png',
      backgroundRemoved: true,
    })
    const cutout = PNG.sync.read(Buffer.from(files.get(png.uri)!))
    expect(Array.from(cutout.data.subarray(0, 4))).toEqual([0, 0, 0, 0])
    const center = ((edge / 2) * edge + edge / 2) * 4
    expect(Array.from(cutout.data.subarray(center, center + 4))).toEqual([
      36, 92, 161, 255,
    ])
    expect(manipulate).toHaveBeenCalledOnce()
  }
)

// Expo's iOS code finds the kind of an array by the name of its constructor. It does not know
// `Buffer`, the type pngjs returns, and stops the app (CC-10.4, 2026-12-30).
it('hands the native file a plain Uint8Array with exactly the bytes of the cutout', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  const { PNG } = await import('pngjs/browser')
  files.set(png.uri, colorPhoto(PNG))
  const encode = PNG.sync.write.bind(PNG.sync)
  let cutout: number[] = []
  vi.spyOn(PNG.sync, 'write').mockImplementationOnce((...args) => {
    // A Buffer from a pool starts in the middle of a larger block of memory.
    const encoded = encode(...args)
    cutout = [...encoded]
    const pool = new ArrayBuffer(encoded.byteLength + 64)
    const pooled = Buffer.from(pool, 32, encoded.byteLength)
    pooled.set(encoded)
    return pooled
  })

  await prepareGarmentCaptureImage(source, '1:1', true, new AbortController().signal)

  expect(written).toHaveLength(1)
  const [bytes] = written
  expect(bytes?.constructor.name).toBe('Uint8Array')
  expect(bytes?.byteOffset).toBe(0)
  expect(bytes?.buffer.byteLength).toBe(bytes?.byteLength)
  expect([...bytes!]).toEqual(cutout)
})

// These steps run on the thread that answers touches. On a slow phone they took over 12 seconds, and
// comparing all five row filters was a third of that. Paeth alone gives a file of the same size.
it('writes every row of the cutout with one filter', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  const { PNG } = await import('pngjs/browser')
  files.set(png.uri, colorPhoto(PNG))

  await prepareGarmentCaptureImage(source, '1:1', true, new AbortController().signal)

  const encoded = Buffer.from(files.get(png.uri)!)
  const start = encoded.indexOf('IDAT')
  const packed = Uint8Array.from(
    encoded.subarray(start + 4, start + 4 + encoded.readUInt32BE(start - 4))
  )
  const unpacked = new Blob([packed])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
  const rows = new Uint8Array(await new Response(unpacked).arrayBuffer())
  const filters = new Set<number>()
  for (let row = 0; row < edge; row++) filters.add(rows[row * (edge * 4 + 1)]!)
  expect([...filters]).toEqual([4])
})

it.each([
  { during: 'the decoding', turns: 1, masked: false },
  { during: 'the masking', turns: 2, masked: true },
])(
  'skips the next step when the photo is no longer wanted during $during',
  async ({ turns, masked }) => {
    const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
    const { PNG } = await import('pngjs/browser')
    files.set(png.uri, colorPhoto(PNG))
    const controller = new AbortController()
    // The member closes the sheet during a step, and the touch waits until the thread is free. Each
    // turn of the thread runs one step.
    const closeAfter = (left: number) =>
      setTimeout(() => (left > 1 ? closeAfter(left - 1) : controller.abort()), 0)
    const decode = PNG.sync.read.bind(PNG.sync)
    let pixels: Buffer | undefined
    vi.spyOn(PNG.sync, 'read').mockImplementationOnce((input) => {
      closeAfter(turns)
      const raster = decode(input)
      pixels = raster.data
      return raster
    })
    const write = vi.spyOn(PNG.sync, 'write')

    await expect(
      prepareGarmentCaptureImage(source, '1:1', true, controller.signal)
    ).resolves.toBeNull()

    expect(pixels?.[3], 'the alpha of the backdrop').toBe(masked ? 0 : 255)
    expect(write).not.toHaveBeenCalled()
    expect(deleteFile).toHaveBeenCalledWith(png.uri)
  }
)

it.each([
  { shape: 'legacy string', cache: 'file:///cache/' },
  { shape: 'Expo Directory', cache: { uri: 'file:///cache' } },
])(
  'retires the picker copy with a $shape cache and preserves the library original',
  async ({ cache }) => {
    const { releaseImagePickerCopy } = await import('./garment-capture-image.js')
    paths.cache = cache
    const pickerCopy = 'file:///cache/ImagePicker/picked.jpg'
    const original = 'file:///library/picked.jpg'
    const nestedCopy = 'file:///cache/ImagePicker/album/picked.jpg'
    for (const uri of [pickerCopy, original, nestedCopy])
      files.set(uri, new Uint8Array(1))

    releaseImagePickerCopy(original)
    releaseImagePickerCopy(nestedCopy)
    releaseImagePickerCopy(pickerCopy)

    expect(deleteFile).toHaveBeenCalledExactlyOnceWith(pickerCopy)
    expect([...files.keys()]).toEqual([original, nestedCopy])
  }
)

it('preserves the source when the platform does not provide a cache URI', async () => {
  const sourceUri = 'file:///cache/ImagePicker/picked.jpg'
  files.set(sourceUri, new Uint8Array(1))
  const { releaseImagePickerCopy } = await import('./garment-capture-image.js')
  releaseImagePickerCopy(sourceUri)
  expect(deleteFile).not.toHaveBeenCalled()
  expect(files.has(sourceUri)).toBe(true)
})

it.each([
  { state: 'truncated header', offset: 0, value: 0, truncateAt: 20 },
  { state: 'wrong IHDR chunk', offset: 12, value: 0 },
  { state: 'different width', offset: 19, value: 255 },
  { state: 'different height', offset: 23, value: 255 },
  { state: 'interlaced layout', offset: 28, value: 1 },
])(
  'falls back before decoding a PNG with $state',
  async ({ offset, value, truncateAt }) => {
    const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
    const { PNG } = await import('pngjs/browser')
    const input = colorPhoto(PNG).subarray(0, truncateAt)
    input[offset] = value
    const read = vi.spyOn(PNG.sync, 'read')
    files.set(png.uri, input)

    const result = await prepareGarmentCaptureImage(
      source,
      '1:1',
      true,
      new AbortController().signal
    )

    expect(read).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      file: { uri: jpeg.uri },
      mimeType: 'image/jpeg',
      backgroundRemoved: false,
    })
    expect(deleteFile).toHaveBeenCalledWith(png.uri)
  }
)

it('falls back when the local PNG exceeds the upload size limit', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  const { PNG } = await import('pngjs/browser')
  const read = vi.spyOn(PNG.sync, 'read')
  files.set(png.uri, new Uint8Array(uploadLimit + 1))

  const result = await prepareGarmentCaptureImage(
    source,
    '1:1',
    true,
    new AbortController().signal
  )

  expect(read).not.toHaveBeenCalled()
  expect(result).toMatchObject({ mimeType: 'image/jpeg', backgroundRemoved: false })
  expect(deleteFile).toHaveBeenCalledWith(png.uri)
})

it('falls back when the encoded PNG exceeds the upload size limit', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  const { PNG } = await import('pngjs/browser')
  files.set(png.uri, colorPhoto(PNG))
  const write = vi
    .spyOn(PNG.sync, 'write')
    .mockReturnValueOnce(Buffer.alloc(uploadLimit + 1))

  const result = await prepareGarmentCaptureImage(
    source,
    '1:1',
    true,
    new AbortController().signal
  )

  expect(write).toHaveBeenCalledOnce()
  expect(result).toMatchObject({ mimeType: 'image/jpeg', backgroundRemoved: false })
  expect(deleteFile).toHaveBeenCalledWith(png.uri)
})

it('requires the prepared crop to meet the upload dimension floor', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  await expect(
    prepareGarmentCaptureImage(
      { ...source, width: 1000, height: 300 },
      '4:3',
      true,
      new AbortController().signal
    )
  ).rejects.toThrow('Crop is too small')
  expect(manipulate).not.toHaveBeenCalled()
})

it('still prepares a JPEG when the rejected PNG file cannot be deleted', async () => {
  const { prepareGarmentCaptureImage } = await import('./garment-capture-image.js')
  files.set(png.uri, new Uint8Array([1, 2, 3, 4]))
  deleteFile.mockImplementationOnce(() => {
    throw new Error('Native file already gone')
  })

  const result = await prepareGarmentCaptureImage(
    source,
    '1:1',
    true,
    new AbortController().signal
  )

  expect(deleteFile).toHaveBeenCalledWith(png.uri)
  expect(result).toMatchObject({ mimeType: 'image/jpeg', backgroundRemoved: false })
})

it.each([
  { name: 'uses the first size that fits', sizes: [600 * 1024 + 1, 3], fits: true },
  {
    name: 'refuses a photo no size makes small enough',
    sizes: [600 * 1024 + 1, 600 * 1024 + 1, 600 * 1024 + 1],
    fits: false,
  },
])(
  '[P1] [9.2-NOIMG] an import photo $name and leaves no file',
  async ({ sizes, fits }) => {
    const { prepareImportPhoto } = await import('./garment-capture-image.js')
    const picked = {
      uri: 'file:///cache/ImagePicker/scarf.jpg',
      width: 2000,
      height: 2000,
    }
    paths.cache = 'file:///cache/'
    files.set(picked.uri, new Uint8Array([9]))
    manipulate.mockReset()
    sizes.forEach((size, index) =>
      manipulate.mockImplementationOnce(() => {
        const uri = `file:///cache/import-${index}.jpeg`
        files.set(uri, new Uint8Array(size))
        return Promise.resolve({ uri, width: 512, height: 512 })
      })
    )

    const prepared = prepareImportPhoto(picked)
    if (fits) await expect(prepared).resolves.toBe('AAAA')
    else await expect(prepared).rejects.toThrow('too large')

    const widths = manipulate.mock.calls.map(
      ([, actions]) =>
        (actions as { resize?: { width: number } }[]).find(({ resize }) => resize)?.resize
          ?.width
    )
    expect(widths).toEqual([1024, 768, 512].slice(0, sizes.length))
    expect([...files.keys()]).toEqual([])
  }
)
