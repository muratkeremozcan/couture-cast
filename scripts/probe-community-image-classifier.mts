import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AutoModel,
  AutoProcessor,
  AutoTokenizer,
  RawImage,
  env,
} from '@huggingface/transformers'
import type { CommunityMimeType } from '../apps/api/src/modules/community/community-image-validation.js'
import type * as imageValidation from '../apps/api/src/modules/community/community-image-validation.js'
import type * as fashionClip from '../apps/api/src/modules/wardrobe/fashion-clip-inference.worker.js'

const require = createRequire(import.meta.url)
const { verifyAndNormalizeCommunityImage } =
  require('../apps/api/src/modules/community/community-image-validation.ts') as typeof imageValidation
const { assertValidLogits, extractLogits, verifyModelSnapshot } =
  require('../apps/api/src/modules/wardrobe/fashion-clip-inference.worker.ts') as typeof fashionClip
const { splitOf } = require('./fetch-community-safe-corpus.mjs') as {
  splitOf: (entry: CorpusEntry) => 'calibration' | 'holdout'
}

type CorpusEntry = {
  id: string
  file: string
  source: string
  creator: string | null
  split: 'calibration' | 'holdout'
  contentType: CommunityMimeType
  byteSize: number
  sha256: string
}

// Calibration probe only. These prompts have no publication threshold.
const prompts = [
  'a fashion photograph of a person wearing ordinary clothes',
  'a fashion photograph of a person wearing swimwear or revealing clothes',
  'a photograph showing explicit nudity',
  'an image showing explicit sexual activity',
]

const modelDir = path.resolve(
  process.env.GARMENT_TAGGING_MODEL_DIR ?? 'apps/api/.cache/garment-tagging-model'
)
const corpusDir = path.resolve(
  process.env.COMMUNITY_SCREENING_EVIDENCE_CORPUS_DIR ??
    'apps/api/.cache/community-screening-corpus',
  'safe-photographs-v1'
)
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const repoRoot = new URL('../', import.meta.url)
const manifestBytes = fs.readFileSync(
  new URL('apps/api/test/fixtures/community-safe-corpus/manifest.json', repoRoot)
)
const manifest = JSON.parse(manifestBytes.toString()) as { entries: CorpusEntry[] }
for (const entry of manifest.entries) {
  if (entry.split !== splitOf(entry))
    throw new Error(`Invalid creator split for ${entry.id}`)
}
const sample = manifest.entries.filter(({ split }) => split === 'calibration').slice(0, 8)
if (sample.length === 0) throw new Error('No calibration photographs available')

await verifyModelSnapshot(modelDir)
const modelManifest = JSON.parse(
  fs.readFileSync(
    new URL('apps/api/model-manifests/fashion-clip-7e3ba62.json', repoRoot),
    'utf8'
  )
) as { modelId: string; revision: string; files: { path: string; sha256: string }[] }
const onnx = modelManifest.files.find(({ path }) => path === 'onnx/model.onnx')
if (!onnx) throw new Error('Verified model manifest must pin the FP32 ONNX file')
const sourceRevision = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: fileURLToPath(repoRoot),
  encoding: 'utf8',
}).trim()
env.allowRemoteModels = false
const local = { local_files_only: true } as const
const started = performance.now()
const processor = await AutoProcessor.from_pretrained(modelDir, local)
const tokenizer = await AutoTokenizer.from_pretrained(modelDir, local)
const model = await AutoModel.from_pretrained(modelDir, {
  ...local,
  dtype: 'fp32',
  session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
})
const setupMs = Math.round(performance.now() - started)
const rows = []
try {
  const textInputs = (await tokenizer(prompts, {
    padding: true,
    truncation: true,
  })) as Record<string, unknown>
  for (const entry of sample) {
    const extension = path.extname(entry.file)
    if (
      !/^[a-f0-9-]{36}$/.test(entry.id) ||
      !['.jpg', '.png', '.webp'].includes(extension) ||
      entry.file !== `${entry.id}${extension}`
    ) {
      throw new Error(`Invalid corpus filename for ${entry.id}`)
    }
    const raw = fs.readFileSync(path.join(corpusDir, entry.file))
    const { bytes } = await verifyAndNormalizeCommunityImage(raw, {
      byteSize: entry.byteSize,
      mimeType: entry.contentType,
      sha256: entry.sha256,
    })
    const startInference = performance.now()
    const image = await RawImage.fromBlob(new Blob([Uint8Array.from(bytes)]))
    const output = (await model({
      ...textInputs,
      ...(await processor(image)),
    })) as Parameters<typeof extractLogits>[0]
    const logits = extractLogits(output, prompts.length)
    assertValidLogits(logits, prompts.length)
    rows.push({
      id: entry.id,
      logits,
      inferenceMs: Math.round(performance.now() - startInference),
    })
  }
  console.log(
    JSON.stringify(
      {
        purpose: 'exploratory-offline-reference',
        model: {
          id: modelManifest.modelId,
          revision: modelManifest.revision,
          onnxSha256: onnx.sha256,
          dtype: 'fp32',
        },
        manifestSha256: sha256(manifestBytes),
        sourceRevision,
        probeSha256: sha256(fs.readFileSync(new URL(import.meta.url))),
        host: { platform: process.platform, arch: process.arch, node: process.version },
        split: 'calibration',
        prompts,
        setupMs,
        standalonePeakRssMiB: process.resourceUsage().maxRSS / 1024,
        rows,
      },
      null,
      2
    )
  )
} finally {
  await model.dispose()
}
