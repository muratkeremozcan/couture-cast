// Learning path Step 125: Fit FashionCLIP in the hosted wardrobe worker.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-125-fit-fashionclip-in-the-hosted-wardrobe-worker
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from '../../../model-manifests/fashion-clip-int8.json'
import { createInt8Inference } from './fashion-clip-int8'
import { orderedGarmentPrompts } from './garment-tagging.engine'

type TestTensor = {
  type: string
  data: Float32Array | Int32Array
  dims: readonly number[]
}

const control = vi.hoisted(() => ({
  assets: new Map<string, Buffer>(),
  create: vi.fn(),
}))

vi.mock('onnxruntime-node', () => ({
  InferenceSession: { create: control.create },
  Tensor: class {
    constructor(
      readonly type: string,
      readonly data: Float32Array,
      readonly dims: readonly number[]
    ) {}
  },
}))

vi.mock('../../../model-manifests/fashion-clip-int8.json', async (importOriginal) => {
  const { createHash } = await import('node:crypto')
  const original = await importOriginal<{ default: typeof manifest }>()
  const files = Object.fromEntries(
    Object.keys(original.default.files).map((name) => {
      const bytes =
        name === 'prompts.f32' ? Buffer.alloc(48 * 512 * 4) : Buffer.from(name)
      if (name === 'prompts.f32') {
        for (let row = 0; row < 48; row++) bytes.writeFloatLE(1, row * 512 * 4)
      }
      control.assets.set(name, bytes)
      return [name, createHash('sha256').update(bytes).digest('hex')]
    })
  )
  return { default: { ...original.default, files } }
})

describe('partitioned FashionCLIP INT8', () => {
  const prompts = orderedGarmentPrompts()
  const stages = manifest.shards
  let directory: string
  let events: string[]
  let live: number | null
  let fault: 'shape' | 'type' | 'run' | undefined

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'fashion-clip-shards-'))
    await Promise.all(
      [...control.assets].map(([name, bytes]) =>
        writeFile(path.join(directory, name), bytes)
      )
    )
    expect(stages).toHaveLength(7)
    events = []
    live = null
    fault = undefined
    control.create.mockReset().mockImplementation((file: string) => {
      const stageNumber = stages.findIndex(({ graph }) => path.basename(file) === graph)
      const stage = stages[stageNumber]
      if (!stage) throw new Error('Unknown test shard')
      expect(live).toBeNull()
      live = stageNumber
      events.push(`create:${stageNumber}`)
      return {
        inputNames: [stage.input],
        outputNames: [stage.output],
        run(inputs: Record<string, TestTensor>) {
          events.push(`run:${stageNumber}`)
          expect(live).toBe(stageNumber)
          expect(Object.keys(inputs)).toEqual([stage.input])
          const tensor = inputs[stage.input]!
          expect(tensor.type).toBe('float32')
          expect(tensor.dims).toEqual(stageNumber ? [1, 50, 768] : [1, 3, 224, 224])
          if (stageNumber > 0) expect(tensor.data[0]).toBe(stageNumber)
          if (stageNumber === 3 && fault === 'run')
            throw new Error('Controlled shard failure')
          const length = stage.outputShape.reduce((a, b) => a * b, 1)
          const data = new Float32Array(length).fill(stageNumber + 1)
          return {
            [stage.output]: {
              type: stageNumber === 3 && fault === 'type' ? 'int32' : 'float32',
              data,
              dims:
                stageNumber === 3 && fault === 'shape' ? [1, length] : stage.outputShape,
              dispose() {
                // A later stage must see its own copy after the native output is disposed.
                data.fill(Number.NaN)
                events.push(`dispose:${stageNumber}`)
              },
            },
          }
        },
        async release() {
          expect(live).toBe(stageNumber)
          await Promise.resolve()
          live = null
          events.push(`release:${stageNumber}`)
        },
      }
    })
  })

  afterEach(async () => {
    await rm(directory, { force: true, recursive: true })
  })

  async function image() {
    return sharp({
      create: { width: 2, height: 2, channels: 3, background: '#345678' },
    })
      .png()
      .toBuffer()
  }

  it.each(['vision-3.onnx', 'vision-6.data', 'prompts.f32'])(
    'refuses a corrupted %s before opening a session',
    async (name) => {
      const original = control.assets.get(name)
      if (!original?.length) throw new Error('Missing test asset')
      const changed = Buffer.from(original)
      changed[0] = (changed[0] ?? 0) ^ 1
      await writeFile(path.join(directory, name), changed)

      await expect(createInt8Inference(directory, prompts)).rejects.toThrow(name)
      expect(control.create).not.toHaveBeenCalled()
    }
  )

  it('rejects reordered prompts before opening any session', async () => {
    await expect(createInt8Inference(directory, [...prompts].reverse())).rejects.toThrow(
      /prompt order/
    )
    expect(control.create).not.toHaveBeenCalled()
  })

  it('checks every shard at startup and scores from a JS-owned embedding after release', async () => {
    const inference = await createInt8Inference(directory, prompts)
    expect(events).toEqual(stages.flatMap((_, i) => [`create:${i}`, `release:${i}`]))
    events.length = 0

    const fixture = await image()
    const scores = await inference.infer(fixture)
    expect(scores).toEqual(prompts.map(() => 7 * manifest.logitScale))
    expect(events).toEqual(
      stages.flatMap((_, i) => [
        `create:${i}`,
        `run:${i}`,
        `dispose:${i}`,
        `release:${i}`,
      ])
    )
    expect(live).toBeNull()
    expect(await inference.infer(fixture)).toEqual(scores)
    expect(live).toBeNull()
  })

  it.each(['shape', 'type', 'run'] as const)(
    'releases the middle session and skips later shards after an invalid %s',
    async (failure) => {
      const inference = await createInt8Inference(directory, prompts)
      const fixture = await image()
      events.length = 0
      fault = failure

      await expect(inference.infer(fixture)).rejects.toThrow(
        failure === 'run' ? /Controlled shard failure/ : /vision-3\.onnx/
      )
      expect(events).toContain('release:3')
      expect(events).not.toContain('create:4')
      expect(live).toBeNull()

      fault = undefined
      expect(await inference.infer(fixture)).toEqual(
        prompts.map(() => 7 * manifest.logitScale)
      )
      expect(live).toBeNull()
    }
  )
})
