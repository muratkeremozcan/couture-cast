// Learning path Step 125: Fit FashionCLIP in the hosted wardrobe worker.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-125-fit-fashionclip-in-the-hosted-wardrobe-worker
// Learning path Step 116: Community worker image re-baseline.
// Learning path Step 58: Hosted wardrobe workers and manual tagging.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#hosted-wardrobe-workers-and-manual-tagging
// Static checks of the hosted wardrobe worker image: its Dockerfile text, the launcher's refusals
// and the prune script's guards. Nothing here builds an image or opens a connection.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import manifest from '../model-manifests/fashion-clip-int8.json'
import * as hostedConfig from '../src/workers/hosted-wardrobe-config'

const repoRoot = path.resolve(__dirname, '../../..')
const read = (relative: string) => fs.readFileSync(path.join(repoRoot, relative), 'utf8')

interface LauncherModule {
  startRefusal: (
    env: Record<string, string | undefined>,
    options?: { drillChild?: boolean; config?: typeof hostedConfig }
  ) => string | null
  loadedModelRuntimes: (paths: string[]) => string[]
  loadedBeforeUse: (paths: string[]) => string[]
  SHUTDOWN_DEADLINE_MS: number
  DRILL_CHILD_ARGUMENT: string
}
async function load<T>(relative: string): Promise<T> {
  return (await import(path.join(repoRoot, relative))) as T
}

describe('Dockerfile.wardrobe-worker', () => {
  const dockerfile = read('apps/api/Dockerfile.wardrobe-worker')
  const community = read('apps/api/Dockerfile.community-worker')
  const instructions = dockerfile
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')

  it('pins the same base image digest as the community worker', () => {
    const pin = (text: string) =>
      /^ARG NODE_IMAGE=(node:[^\s]+@sha256:[0-9a-f]{64})$/m.exec(text)?.[1]
    expect(pin(dockerfile)).toBeDefined()
    expect(pin(dockerfile)).toBe(pin(community))
  })

  it('assembles the production stage from the pruned 150 MB runtime tree', () => {
    expect(instructions).toMatch(/^FROM \$\{NODE_IMAGE\} AS build$/m)
    expect(instructions).toMatch(/^FROM build AS assemble$/m)
    expect(instructions).toMatch(/^FROM \$\{NODE_IMAGE\} AS runtime$/m)
    expect(instructions).toContain(
      'node scripts/lib/worker-prune.mjs --image wardrobe --out /worker --max-node-modules-mb 150'
    )
    expect(instructions).toContain('COPY --from=assemble --chown=root:root /worker/ ./')
  })

  it('runs as the node user under tini as a subreaper, with the launcher as its CMD', () => {
    expect(instructions).toMatch(/^USER node$/m)
    expect(instructions).toContain('ENTRYPOINT ["/usr/bin/tini", "-s", "--"]')
    expect(instructions).toContain(
      'CMD ["node", "scripts/start-wardrobe-worker-production.mjs"]'
    )
    expect(instructions).toContain('tini openssl ca-certificates')
    expect(instructions).toMatch(/NODE_ENV=production/)
  })

  it('carries the database CA the launcher requires', () => {
    expect(instructions).toContain(
      'COPY --chown=root:root apps/api/certs/supabase-root-2021-ca.pem apps/api/certs/'
    )
  })

  it('drills both manual and INT8 startup in the pruned image at build time', () => {
    expect(instructions).toMatch(
      /RUN GARMENT_TAGGING_ENGINE=manual WARDROBE_MAINTENANCE_ENABLED=true \\\n\s+node scripts\/start-wardrobe-worker-production\.mjs --self-test/
    )
    expect(instructions).toContain(
      'RUN node scripts/start-wardrobe-worker-production.mjs --self-test-int8'
    )
  })

  it('bundles root-owned INT8 shards, external weights and the pinned prompt cache', () => {
    const [, runtime] = instructions.split('FROM ${NODE_IMAGE} AS runtime')
    expect(runtime).toContain(
      'COPY --from=fashionclip --chown=root:root /vision-*.onnx /vision-*.data /prompts.f32 apps/api/models/fashion-clip-int8/'
    )
    const bases = Array.from({ length: 7 }, (_, index) => `vision-${index}`)
    expect(manifest.shards.map(({ graph }) => graph)).toEqual(
      bases.map((base) => `${base}.onnx`)
    )
    expect(Object.keys(manifest.files).sort()).toEqual(
      [...bases.flatMap((base) => [`${base}.onnx`, `${base}.data`]), 'prompts.f32'].sort()
    )
    for (const digest of Object.values(manifest.files)) {
      expect(digest).toMatch(/^[a-f0-9]{64}$/)
    }
  })

  it('builds the native palette binding for Sharp’s target architecture and fixed runtime path', () => {
    const [, runtime] = instructions.split('FROM ${NODE_IMAGE} AS runtime')
    expect(instructions).toContain('FROM build AS wardrobe-native')
    expect(instructions).toContain(
      "require.resolve('@img/sharp-libvips-linux-' + process.arch + '/binary')"
    )
    expect(instructions).toContain('-DNAPI_VERSION=8')
    expect(instructions).toContain('$ORIGIN/../../../')
    expect(runtime).toContain(
      'COPY --from=wardrobe-native --chown=root:root /native/wardrobe-channel-means.node apps/api/native/'
    )
    const source = read('apps/api/src/modules/wardrobe/wardrobe-color.processor.ts')
    expect(source).toContain("'/app/apps/api/native/wardrobe-channel-means.node'")
  })

  it('keeps the runtime selectors out of the image environment', () => {
    const [, runtime] = instructions.split('FROM ${NODE_IMAGE} AS runtime')
    assert.ok(runtime, 'Expected the wardrobe worker runtime stage')
    expect(runtime).not.toMatch(/GARMENT_TAGGING_MODEL_DIR/)
    expect(runtime.replace(/\\\n/g, ' ')).not.toMatch(
      /^\s*(?:ENV|ARG)[^\n]*(?:GARMENT_TAGGING_ENGINE|WARDROBE_MAINTENANCE_ENABLED)/m
    )
  })

  it('records the commit it was built from, defaulting to the Northflank injection', () => {
    expect(instructions).toContain('ARG NF_GIT_SHA=unset')
    expect(instructions).toContain('ARG COMMIT_SHA=${NF_GIT_SHA}')
    expect(instructions).toContain('ENV WARDROBE_WORKER_COMMIT_SHA=${COMMIT_SHA}')
  })

  // Story 8.10: the two images now share the prune library on purpose, each through its own
  // config (apps/api/integration/worker-prune.spec.ts). Nothing else crosses over.
  it('shares only the base pin, the CA and the prune library with the community image', () => {
    const withoutPrune = (text: string) =>
      text.replace(/^RUN node scripts\/lib\/worker-prune\.mjs --image [a-z]+ /m, '')
    expect(withoutPrune(instructions)).not.toContain('community')
    const communityInstructions = community
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n')
    expect(withoutPrune(communityInstructions)).not.toContain('wardrobe')
  })
})

describe('start-wardrobe-worker-production.mjs', () => {
  /**
   * The launcher imports the compiled `workers/hosted-wardrobe-config.js` at start; here the same
   * module's source is handed in, so the glue and the real rules run without a build.
   */
  const launcher = () =>
    load<LauncherModule>('scripts/start-wardrobe-worker-production.mjs')
  const ok: Record<string, string | undefined> = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pw@db.example.com:5432/postgres',
    REDIS_URL: 'rediss://default:pw@redis.example.com:6379',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    GARMENT_TAGGING_ENGINE: 'manual',
    WARDROBE_MAINTENANCE_ENABLED: 'true',
  }

  it('accepts manual or fashion-clip with maintenance on', async () => {
    const { startRefusal } = await launcher()
    const config = hostedConfig
    expect(startRefusal(ok, { config })).toBeNull()
    expect(
      startRefusal({ ...ok, GARMENT_TAGGING_ENGINE: 'fashion-clip' }, { config })
    ).toBeNull()
    for (const engine of ['fixture', 'gpt-vision']) {
      expect(startRefusal({ ...ok, GARMENT_TAGGING_ENGINE: engine }, { config })).toMatch(
        /GARMENT_TAGGING_ENGINE=.* is refused/
      )
    }
    for (const engine of [undefined, '']) {
      expect(startRefusal({ ...ok, GARMENT_TAGGING_ENGINE: engine }, { config })).toMatch(
        /GARMENT_TAGGING_ENGINE is required/
      )
    }
    for (const maintenance of [undefined, '', 'false', '1']) {
      expect(
        startRefusal({ ...ok, WARDROBE_MAINTENANCE_ENABLED: maintenance }, { config })
      ).toMatch(/WARDROBE_MAINTENANCE_ENABLED is not true/)
    }
  })

  it('TEA: refuses production with TEST_ENV=local and a fixture selector before any queue starts', async () => {
    const { startRefusal } = await launcher()
    const refusal = startRefusal(
      {
        ...ok,
        TEST_ENV: 'local',
        SILHOUETTE_MODERATION_ENGINE: 'fixture',
        PALETTE_ANALYSIS_ENGINE: 'fixture',
      },
      { config: hostedConfig }
    )
    expect(refusal).toMatch(/^TEST_ENV=local is refused/)
    expect(refusal).toMatch(/SILHOUETTE_MODERATION_ENGINE=fixture is refused/)
    expect(refusal).toMatch(/PALETTE_ANALYSIS_ENGINE=fixture is refused/)
    expect(() => startRefusal(ok)).toThrow(/configuration is not loaded/)
  })

  it('lets only the drill child, in the isolated drill configuration, run with maintenance off', async () => {
    const { startRefusal, DRILL_CHILD_ARGUMENT } = await launcher()
    const config = hostedConfig
    const drill = { ...hostedConfig.ISOLATED_DRILL_ENV, GARMENT_TAGGING_ENGINE: 'manual' }
    expect(DRILL_CHILD_ARGUMENT).toBe('--drill-child')
    expect(hostedConfig.ISOLATED_DRILL_ENV.WARDROBE_MAINTENANCE_ENABLED).toBe('false')
    expect(startRefusal(drill, { drillChild: true, config })).toBeNull()
    // The flag still enforces maintenance for a real configuration and rejects fixtures.
    expect(
      startRefusal(
        { ...ok, WARDROBE_MAINTENANCE_ENABLED: 'false' },
        { drillChild: true, config }
      )
    ).toMatch(/WARDROBE_MAINTENANCE_ENABLED is not true/)
    expect(
      startRefusal(
        { ...drill, GARMENT_TAGGING_ENGINE: 'fixture' },
        { drillChild: true, config }
      )
    ).toMatch(/GARMENT_TAGGING_ENGINE=fixture is refused/)
  })

  it('recognises a model runtime among loaded modules', async () => {
    const { loadedModelRuntimes } = await load<LauncherModule>(
      'scripts/start-wardrobe-worker-production.mjs'
    )
    expect(
      loadedModelRuntimes([
        '/app/node_modules/sharp/lib/index.js',
        '/app/node_modules/onnxruntime-node/dist/index.js',
        '/app/node_modules/@huggingface/transformers/src/transformers.js',
        '/app/apps/api/dist/src/modules/wardrobe/fashion-clip-tagging.engine.js',
      ])
    ).toEqual([
      '/app/node_modules/onnxruntime-node/dist/index.js',
      '/app/node_modules/@huggingface/transformers/src/transformers.js',
      '/app/apps/api/dist/src/modules/wardrobe/fashion-clip-tagging.engine.js',
    ])
    expect(loadedModelRuntimes(['/app/node_modules/bullmq/dist/index.js'])).toEqual([])
  })

  it('names the packages a started worker must not have loaded', async () => {
    const { loadedBeforeUse } = await load<LauncherModule>(
      'scripts/start-wardrobe-worker-production.mjs'
    )
    expect(
      loadedBeforeUse([
        '/app/node_modules/stripe/cjs/stripe.cjs.node.js',
        '/app/node_modules/stripe/cjs/Error.js',
        '/app/node_modules/engine.io-client/build/cjs/index.js',
        '/app/node_modules/bullmq/dist/index.js',
        '/app/apps/api/dist/src/modules/commerce/stripe-client.js',
      ])
    ).toEqual(['stripe', 'engine.io-client'])
  })

  it('starts the bootstrap in hosted mode with the compiled configuration check', () => {
    const launcher = read('scripts/start-wardrobe-worker-production.mjs')
    expect(launcher).toContain("importCompiled('workers/hosted-wardrobe-config.js')")
    expect(launcher).toContain('startWardrobeWorker({ hosted: true, drillChild })')
    expect(launcher).toContain('config.ISOLATED_DRILL_ENV')
  })

  it('shuts down before the host grace period and reuses the community TLS refusal', () => {
    const launcher = read('scripts/start-wardrobe-worker-production.mjs')
    expect(launcher).toContain(
      "import { databaseTlsRefusal } from './start-community-worker-production.mjs'"
    )
    expect(launcher).toContain('export const SHUTDOWN_DEADLINE_MS = 25_000')
    expect(launcher).toContain("process.on('SIGTERM'")
    expect(launcher).toContain("process.on('SIGINT'")
  })
})

describe('community launcher isolation', () => {
  it('leaves the community launcher unaware of the wardrobe worker', () => {
    expect(read('scripts/start-community-worker-production.mjs')).not.toMatch(
      /wardrobe-worker/
    )
  })
})
