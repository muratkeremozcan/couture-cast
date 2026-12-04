import { createHash } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import path from 'node:path'
import { InferenceSession, Tensor } from 'onnxruntime-node'
import sharp from 'sharp'
import manifest from '../../../model-manifests/fashion-clip-int8.json'
import { MAX_GARMENT_IMAGE_DIMENSION } from './wardrobe-image-validation'

const SIZE = 224
const PIXELS = SIZE * SIZE
const CHANNELS = 3
const MAX_AFFINE_EDGE = 1024
const LARGE_IMAGE_EDGE = 448
const MEAN = [0.48145466, 0.4578275, 0.40821073]
const STD = [0.26862954, 0.26130258, 0.27577711]

async function digestFile(file: string, buffer: Buffer) {
  const hash = createHash('sha256')
  const handle = await open(file)
  try {
    let chunk = await handle.read(buffer)
    while (chunk.bytesRead > 0) {
      hash.update(buffer.subarray(0, chunk.bytesRead))
      chunk = await handle.read(buffer)
    }
  } finally {
    await handle.close()
  }
  return hash.digest('hex')
}

// Match the pinned CLIPFeatureExtractor's bicubic fit, center padding and CHW normalization.
export async function fashionClipPixels(buffer: Buffer): Promise<Float32Array> {
  const source = sharp(Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength), {
    limitInputPixels: MAX_GARMENT_IMAGE_DIMENSION ** 2,
    sequentialRead: true,
  })
  const metadata = await source.metadata()
  const original = metadata.autoOrient
  const rgb = source.rotate().toColourspace('srgb').removeAlpha()
  // Bound libvips' random-access affine input for large uploads. The streaming resize
  // keeps the full decoded image out of JavaScript and enables JPEG shrink-on-load.
  const reduced =
    Math.max(original.width, original.height) > MAX_AFFINE_EDGE
      ? await rgb
          .resize({ width: LARGE_IMAGE_EDGE, height: LARGE_IMAGE_EDGE, fit: 'inside' })
          .raw()
          .toBuffer({ resolveWithObject: true })
      : undefined
  const { width, height } = reduced?.info ?? original
  const scale = SIZE / Math.max(width, height)
  const resizedWidth = Math.max(1, Math.floor(Number((width * scale).toFixed(2))))
  const resizedHeight = Math.max(1, Math.floor(Number((height * scale).toFixed(2))))
  const raw = { width, height, channels: CHANNELS } as const
  let input = rgb
  if (reduced) {
    input = sharp(reduced.data, { raw })
  } else if (metadata.hasAlpha || metadata.space !== 'srgb') {
    // CLIP removes alpha and converts the color space before bicubic interpolation.
    input = sharp(await rgb.raw().toBuffer(), { raw })
  }
  const resized = await input
    .affine([resizedWidth / width, 0, 0, resizedHeight / height], {
      interpolator: 'bicubic',
    })
    .raw()
    .toBuffer()
  const left = Math.floor((SIZE - resizedWidth) / 2)
  const top = Math.floor((SIZE - resizedHeight) / 2)
  const pixels = new Float32Array(CHANNELS * PIXELS)
  for (let channel = 0; channel < CHANNELS; channel++) {
    const mean = MEAN[channel]!
    const std = STD[channel]!
    const channelOffset = channel * PIXELS
    pixels.fill(-mean / std, channelOffset, channelOffset + PIXELS)
    for (let y = 0; y < resizedHeight; y++) {
      for (let x = 0; x < resizedWidth; x++) {
        const byte = resized[(y * resizedWidth + x) * CHANNELS + channel]!
        pixels[channelOffset + (y + top) * SIZE + x + left] =
          (Math.fround(byte / 255) - mean) / std
      }
    }
  }
  return pixels
}

export async function createInt8Inference(modelDir: string, prompts: readonly string[]) {
  // The hosted worker processes one job per consumer on a fractional CPU.
  // Sharp exposes these methods on the CommonJS default under Vitest.
  // eslint-disable-next-line import/no-named-as-default-member
  const { cache: configureImageCache, concurrency } = sharp
  configureImageCache(false)
  concurrency(1)
  const promptDigest = createHash('sha256').update(JSON.stringify(prompts)).digest('hex')
  if (promptDigest !== manifest.orderedPromptsSha256) {
    throw new Error(
      'FashionCLIP INT8 prompt cache does not match the production prompt order'
    )
  }

  const checksumBuffer = Buffer.allocUnsafe(1024 * 1024)
  for (const [name, expected] of Object.entries(manifest.files)) {
    const actual = await digestFile(path.join(modelDir, name), checksumBuffer)
    if (actual !== expected) {
      throw new Error(`FashionCLIP INT8 checksum mismatch for ${name}: ${actual}`)
    }
  }
  const cache = await readFile(path.join(modelDir, 'prompts.f32'))
  const dimension = manifest.embeddingDimension
  if (cache.length !== prompts.length * dimension * Float32Array.BYTES_PER_ELEMENT) {
    throw new Error('FashionCLIP INT8 prompt cache has invalid dimensions')
  }
  const text = Float32Array.from({ length: prompts.length * dimension }, (_, index) =>
    cache.readFloatLE(index * Float32Array.BYTES_PER_ELEMENT)
  )

  const openSession = (graph: string) =>
    InferenceSession.create(path.join(modelDir, graph), {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'disabled',
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      enableCpuMemArena: false,
      enableMemPattern: false,
      extra: { session: { disable_prepacking: '1' } },
    })
  async function embed(pixels: Float32Array) {
    let data = pixels
    let shape = [1, CHANNELS, SIZE, SIZE]
    // Only one shard's external weights can be mapped at a time.
    for (const { graph, input, output, outputShape } of manifest.shards) {
      const session = await openSession(graph)
      try {
        const { [output]: tensor } = await session.run({
          [input]: new Tensor('float32', data, shape),
        })
        try {
          if (
            tensor?.type !== 'float32' ||
            !(tensor.data instanceof Float32Array) ||
            tensor.data.length !== outputShape.reduce((total, size) => total * size, 1) ||
            tensor.dims.length !== outputShape.length ||
            tensor.dims.some((size, axis) => size !== outputShape[axis])
          ) {
            throw new Error(
              `FashionCLIP INT8 shard ${graph} returned an invalid output tensor`
            )
          }
          // The next session receives only a JS-owned copy of the boundary tensor.
          data = new Float32Array(tensor.data)
          shape = outputShape
        } finally {
          tensor?.dispose()
        }
      } finally {
        await session.release()
      }
    }
    return data
  }
  // Verify that ORT can load every pinned shard before reporting ready.
  for (const { graph } of manifest.shards) {
    const startupSession = await openSession(graph)
    await startupSession.release()
  }
  return {
    async infer(imageBuffer: Buffer) {
      const image = await embed(await fashionClipPixels(imageBuffer))
      return prompts.map((_, index) => {
        let dotProduct = 0
        for (let column = 0; column < dimension; column++) {
          dotProduct += image[column]! * text[index * dimension + column]!
        }
        return dotProduct * manifest.logitScale
      })
    },
  }
}
