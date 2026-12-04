// Learning path Step 116: Community worker image re-baseline.
// Story 8.10 AC1: one parameterized prune library builds both hosted worker images.
// Static checks of `scripts/lib/worker-prune.mjs`, its CLI refusals and the files that name it.
// The configs are pinned to the values of the two scripts it replaced (main at 2fda6ced4), so a
// change to either image's tree is a visible diff here, not a surprise in a hosted worker.
// Nothing here assembles a tree except into a temporary directory outside the checkout.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../..')
const LIBRARY = 'scripts/lib/worker-prune.mjs'
const read = (relative: string) => fs.readFileSync(path.join(repoRoot, relative), 'utf8')

type Image = 'community' | 'wardrobe'
interface ImageConfig {
  entryFiles: readonly string[]
  runtimeFiles: readonly string[]
  runtimeDirectories: readonly string[]
  modelManifest: string | null
  unusedModelFamilies: readonly { packageName: string; directories: readonly string[] }[]
  excludedPeers: ReadonlyMap<string, ReadonlySet<string>>
  forbiddenPackages: readonly string[]
  treeMarker: string
  manifestName: string
}
interface PruneLibrary {
  WORKER_IMAGES: Readonly<Record<Image, ImageConfig>>
  DEFAULT_MAX_NODE_MODULES_MB: number
  forbiddenPackagesIn: (names: string[], image: string) => string[]
  outDirectoryRefusal: (outDir: string, root: string, image: string) => string | null
}

async function library(): Promise<PruneLibrary> {
  return (await import(path.join(repoRoot, LIBRARY))) as PruneLibrary
}

function peers(config: ImageConfig): Record<string, string[]> {
  return Object.fromEntries(
    [...config.excludedPeers].map(([name, set]) => [name, [...set].sort()])
  )
}

const temporary: string[] = []
function scratch(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc810-prune-'))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of temporary.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('worker-prune.mjs configs', () => {
  it('knows exactly the two hosted worker images and freezes their configs', async () => {
    const { WORKER_IMAGES, DEFAULT_MAX_NODE_MODULES_MB } = await library()
    expect(Object.keys(WORKER_IMAGES).sort()).toEqual(['community', 'wardrobe'])
    expect(Object.isFrozen(WORKER_IMAGES)).toBe(true)
    expect(Object.isFrozen(WORKER_IMAGES.community)).toBe(true)
    expect(Object.isFrozen(WORKER_IMAGES.wardrobe)).toBe(true)
    expect(DEFAULT_MAX_NODE_MODULES_MB).toBe(150)
  })

  it('keeps the community trace roots, runtime files and model handling of the script it replaced', async () => {
    const { community } = (await library()).WORKER_IMAGES
    expect(community.entryFiles).toEqual([
      'apps/api/dist/src/workers/community.bootstrap.js',
      'apps/api/dist/src/modules/community/tensorflow-nsfw-image-screener.js',
      'apps/api/dist/src/modules/community/community-nsfw-inference.worker.js',
      'scripts/start-community-worker-production.mjs',
      'scripts/verify-community-screening-model.mjs',
      'scripts/measure-community-worker-runtime.mjs',
    ])
    expect(community.runtimeFiles).toEqual(['apps/api/package.json', 'package-lock.json'])
    expect(community.runtimeDirectories).toEqual([
      'apps/api/policies',
      'apps/api/model-manifests',
    ])
    expect(community.modelManifest).toBe(
      'apps/api/model-manifests/community-nsfw-mobilenet-v2-mid-nsfwjs-4.3.0.json'
    )
    expect(fs.existsSync(path.join(repoRoot, community.modelManifest ?? ''))).toBe(true)
    expect(community.unusedModelFamilies).toEqual([
      {
        packageName: 'nsfwjs',
        directories: ['dist/models/inception_v3', 'dist/models/mobilenet_v2'],
      },
    ])
    expect(peers(community)).toEqual({
      nsfwjs: ['@tensorflow/tfjs'],
      'ts-node': ['@types/node', 'typescript'],
    })
    expect(community.treeMarker).toBe('.community-worker-tree')
  })

  it('traces the wardrobe INT8 runtime and includes its inference thread entrypoint', async () => {
    const { wardrobe } = (await library()).WORKER_IMAGES
    expect(wardrobe.entryFiles).toEqual([
      'apps/api/dist/src/workers/wardrobe.bootstrap.js',
      'apps/api/dist/src/modules/wardrobe/fashion-clip-int8.js',
      'scripts/start-wardrobe-worker-production.mjs',
      'scripts/start-community-worker-production.mjs',
    ])
    expect(wardrobe.entryFiles.join(' ')).not.toMatch(/community\.bootstrap|nsfw|screen/)
    expect(wardrobe.runtimeFiles).toEqual([
      'apps/api/package.json',
      'apps/api/dist/src/modules/wardrobe/fashion-clip-inference.worker.js',
    ])
    expect(wardrobe.runtimeDirectories).toEqual([])
    expect(wardrobe.modelManifest).toBeNull()
    expect(wardrobe.unusedModelFamilies).toEqual([])
    expect(peers(wardrobe)).toEqual({ 'ts-node': ['@types/node', 'typescript'] })
    expect(wardrobe.treeMarker).toBe('.wardrobe-worker-tree')
  })

  it('gives each image its own marker and manifest name, so neither tree passes for the other', async () => {
    const { community, wardrobe } = (await library()).WORKER_IMAGES
    expect(community.treeMarker).not.toBe(wardrobe.treeMarker)
    expect(community.manifestName).not.toBe(wardrobe.manifestName)
  })
})

describe('worker-prune.mjs forbidden packages', () => {
  it('allows CPU ONNX Runtime in the wardrobe image and refuses other model runtimes and the OpenTelemetry SDK', async () => {
    const { WORKER_IMAGES, forbiddenPackagesIn } = await library()
    expect(WORKER_IMAGES.wardrobe.forbiddenPackages).toEqual([
      '@huggingface/transformers',
      'onnxruntime-web',
      '@tensorflow/tfjs-core',
      '@tensorflow/tfjs-converter',
      'nsfwjs',
      '@opentelemetry/sdk-node',
      '@opentelemetry/auto-instrumentations-node',
    ])
    expect(
      forbiddenPackagesIn(
        ['sharp', 'bullmq', 'onnxruntime-node', 'onnxruntime-common'],
        'wardrobe'
      )
    ).toEqual([])
    expect(forbiddenPackagesIn(['nsfwjs', '@tensorflow/tfjs-core'], 'wardrobe')).toEqual([
      '@tensorflow/tfjs-core',
      'nsfwjs',
    ])
  })

  it('fails the community build on the full SDK, auto-instrumentation, metric exporter and wardrobe tagger', async () => {
    // Story 6.2b review BH18: the full SDK did not fit the 150 MB budget. The trace-only
    // provider and its OTLP trace exporter are allowed; these are not.
    const { WORKER_IMAGES, forbiddenPackagesIn } = await library()
    expect([...WORKER_IMAGES.community.forbiddenPackages].sort()).toEqual(
      [
        '@huggingface/transformers',
        'onnxruntime-node',
        'onnxruntime-web',
        'onnxruntime-common',
        '@opentelemetry/sdk-node',
        '@opentelemetry/auto-instrumentations-node',
        '@opentelemetry/exporter-metrics-otlp-http',
      ].sort()
    )
    // The screener's own runtime stays allowed in the community image.
    expect(
      forbiddenPackagesIn(
        [
          'nsfwjs',
          '@tensorflow/tfjs-core',
          '@opentelemetry/sdk-trace-node',
          '@opentelemetry/exporter-trace-otlp-http',
        ],
        'community'
      )
    ).toEqual([])
    expect(
      forbiddenPackagesIn(
        ['@opentelemetry/sdk-trace-node', '@opentelemetry/auto-instrumentations-node'],
        'community'
      )
    ).toEqual(['@opentelemetry/auto-instrumentations-node'])
  })

  it('refuses an unknown image instead of applying no guard', async () => {
    const { forbiddenPackagesIn } = await library()
    expect(() => forbiddenPackagesIn(['onnxruntime-node'], 'communty')).toThrow(
      /--image must be one of community, wardrobe/
    )
  })
})

describe('worker-prune.mjs output directory refusals', () => {
  for (const image of ['community', 'wardrobe'] as const) {
    it(`refuses to delete the checkout, a source directory or a foreign tree (${image})`, async () => {
      const { outDirectoryRefusal, WORKER_IMAGES } = await library()
      expect(outDirectoryRefusal(repoRoot, repoRoot, image)).toMatch(
        /checkout or a directory above/
      )
      expect(outDirectoryRefusal(path.dirname(repoRoot), repoRoot, image)).toMatch(
        /checkout or a directory above/
      )
      expect(outDirectoryRefusal(path.join(repoRoot, 'apps'), repoRoot, image)).toMatch(
        /inside the checkout/
      )
      expect(
        outDirectoryRefusal(path.join(repoRoot, '.cache', 'worker'), repoRoot, image)
      ).toBeNull()

      const unrelated = scratch()
      fs.writeFileSync(path.join(unrelated, 'notes.txt'), 'keep me')
      expect(outDirectoryRefusal(unrelated, repoRoot, image)).toMatch(/did not assemble/)

      const other = image === 'community' ? 'wardrobe' : 'community'
      const foreign = scratch()
      fs.writeFileSync(path.join(foreign, WORKER_IMAGES[other].treeMarker), 'x')
      expect(outDirectoryRefusal(foreign, repoRoot, image)).toMatch(/did not assemble/)

      const own = scratch()
      fs.writeFileSync(path.join(own, WORKER_IMAGES[image].treeMarker), 'x')
      expect(outDirectoryRefusal(own, repoRoot, image)).toBeNull()
      expect(outDirectoryRefusal(scratch(), repoRoot, image)).toBeNull()
    })
  }
})

describe('worker-prune.mjs CLI', () => {
  function cli(args: string[]) {
    return spawnSync(process.execPath, [path.join(repoRoot, LIBRARY), ...args], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
    })
  }

  it('exits 1 on a missing or unknown image and leaves the out directory untouched', () => {
    for (const args of [[], ['--image', 'communty']]) {
      const out = scratch()
      fs.writeFileSync(path.join(out, 'sentinel.txt'), 'untouched')
      const result = cli([...args, '--out', out])
      expect(result.status, args.join(' ')).toBe(1)
      expect(result.stderr).toMatch(/--image must be one of community, wardrobe/)
      expect(fs.readdirSync(out)).toEqual(['sentinel.txt'])
    }
  })

  it('exits 1 on an argument it does not know', () => {
    const result = cli(['--image', 'community', '--out', scratch(), '--budget', '10'])
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/Unknown argument: --budget/)
  })
})

describe('one prune library for both images', () => {
  it('is what both Dockerfiles run, each with its image and the 150 MB budget', () => {
    const instructions = (file: string) =>
      read(file)
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n')
    expect(instructions('apps/api/Dockerfile.community-worker')).toContain(
      'RUN node scripts/lib/worker-prune.mjs --image community --out /worker --max-node-modules-mb 150'
    )
    expect(instructions('apps/api/Dockerfile.wardrobe-worker')).toContain(
      'RUN node scripts/lib/worker-prune.mjs --image wardrobe --out /worker --max-node-modules-mb 150'
    )
  })

  it('replaced both per-image scripts, and nothing that runs still names them', () => {
    expect(
      fs.existsSync(path.join(repoRoot, 'scripts/prune-community-worker-deps.mjs'))
    ).toBe(false)
    expect(
      fs.existsSync(path.join(repoRoot, 'scripts/prune-wardrobe-worker-deps.mjs'))
    ).toBe(false)
    // Ledgers, specs and the learning path keep the history; code, CI and package scripts may not.
    const grep = spawnSync(
      'git',
      [
        'grep',
        '-l',
        '-E',
        'prune-(community|wardrobe)-worker-deps',
        '--',
        'apps',
        'packages',
        'scripts',
        '.github',
        'package.json',
        ':!scripts/ci/fixtures',
        ':!apps/api/test/fixtures',
        ':!apps/api/integration/worker-prune.spec.ts',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    )
    // git grep exits 1 when nothing matches, 0 on a match and 2 or more on an error.
    expect(grep.status, grep.stdout).toBe(1)
    expect(grep.stdout.trim()).toBe('')
  })

  it('is part of the community screening input set in place of the old script', async () => {
    const { INPUT_FILES } = (await import(
      path.join(repoRoot, 'scripts/lib/community-screening-input-set.mjs')
    )) as { INPUT_FILES: string[] }
    expect(INPUT_FILES).toContain(LIBRARY)
    expect(INPUT_FILES).not.toContain('scripts/prune-community-worker-deps.mjs')
    for (const file of INPUT_FILES) {
      expect(fs.existsSync(path.join(repoRoot, file)), file).toBe(true)
    }
  })
})
