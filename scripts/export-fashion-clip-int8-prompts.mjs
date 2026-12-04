/**
 * Re-evaluate the pinned FP32 text tower against the production prompt order and write the
 * canonical float32 cache. CPU kernels may differ by a few ULPs across architectures.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const api = path.join(root, 'apps/api')
const require = createRequire(path.join(api, 'package.json'))
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const manifests = path.join(api, 'model-manifests')
const manifest = require(path.join(manifests, 'fashion-clip-int8.json'))
const upstream = require(path.join(manifests, 'fashion-clip-7e3ba62.json'))

async function main() {
  const [snapshot, textGraph, out] = process.argv.slice(2)
  if (!snapshot || !textGraph || !out) {
    throw new Error(
      'Usage: node scripts/export-fashion-clip-int8-prompts.mjs SNAPSHOT TEXT_ONNX OUT'
    )
  }
  const { orderedGarmentPrompts } = require(
    path.join(api, 'dist/src/modules/wardrobe/garment-tagging.engine.js')
  )
  const prompts = orderedGarmentPrompts()
  if (digest(JSON.stringify(prompts)) !== manifest.orderedPromptsSha256) {
    throw new Error('Production prompt order differs from the INT8 manifest')
  }
  for (const spec of upstream.files.filter(({ path }) => !path.startsWith('onnx/'))) {
    if (digest(await fs.readFile(path.join(snapshot, spec.path))) !== spec.sha256) {
      throw new Error(`Original snapshot checksum mismatch for ${spec.path}`)
    }
  }

  const { AutoTokenizer } = require('@huggingface/transformers')
  const { InferenceSession } = require('onnxruntime-node')
  const tokenizer = await AutoTokenizer.from_pretrained(path.resolve(snapshot), {
    local_files_only: true,
  })
  const { input_ids, attention_mask } = await tokenizer(prompts, {
    padding: true,
    truncation: true,
  })
  const canonical = await fs.readFile(
    path.join(manifests, 'fashion-clip-int8-prompts.f32')
  )
  if (digest(canonical) !== manifest.files['prompts.f32']) {
    throw new Error('Canonical FP32 prompt cache checksum mismatch')
  }
  const session = await InferenceSession.create(textGraph, {
    graphOptimizationLevel: 'disabled',
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
    enableCpuMemArena: false,
  })
  try {
    const { text_embeds: text } = await session.run({
      input_ids: input_ids.ort_tensor,
      attention_mask: attention_mask.ort_tensor,
    })
    if (
      text.dims[0] !== prompts.length ||
      text.dims[1] !== manifest.embeddingDimension ||
      text.data.length * Float32Array.BYTES_PER_ELEMENT !== canonical.length
    ) {
      throw new Error('FP32 text cache has unexpected dimensions')
    }
    for (const [index, actual] of text.data.entries()) {
      const expected = canonical.readFloatLE(index * Float32Array.BYTES_PER_ELEMENT)
      if (!Number.isFinite(actual) || Math.abs(expected - actual) > 1e-5) {
        throw new Error(`FP32 text cache differs from the pinned cache at index ${index}`)
      }
    }
  } finally {
    await session.release()
  }
  await fs.writeFile(path.join(out, 'prompts.f32'), canonical, { flag: 'wx' })
}

await main()
