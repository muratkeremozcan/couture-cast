// Run on the Linux runner beside a dedicated worker proof stack.
const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const { appendFileSync } = require('node:fs')
const { readFile } = require('node:fs/promises')
const { createRequire } = require('node:module')
const path = require('node:path')
const { localSupabasePorts } = require('../lib/local-supabase-ports.cjs')

const root = path.resolve(__dirname, '../..')
const fromApi = createRequire(path.join(root, 'apps/api/package.json'))
const { Queue, QueueEvents } = fromApi('bullmq')
const { Client } = fromApi('pg')
const sharp = fromApi('sharp')
const { createClient } = fromApi('@supabase/supabase-js')
const { buildWardrobeObjectPath } = fromApi('@couture/utils')
const { GARMENT_SUBTYPE_ANALYSIS_VERSION, garmentTagSuggestionSnapshotSchema } = fromApi(
  '@couture/api-client/contracts/http'
)

function isolatedUrl(name, protocol, port, pathname) {
  const url = new URL(process.env[name])
  assert.equal(url.protocol, protocol)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.port, String(port))
  assert.equal(url.pathname, pathname)
  assert.doesNotMatch(url.href, /[?#]/)
  return url
}

function proofConfig() {
  assert.equal(process.env.CC813_DISPOSABLE_PROOF_STACK, 'true')
  const ports = localSupabasePorts()
  const dbUrl = isolatedUrl('DATABASE_URL', 'postgresql:', ports.db, '/postgres')
  const redisUrl = isolatedUrl('REDIS_URL', 'redis:', 26379, '')
  const supabaseUrl = isolatedUrl('SUPABASE_URL', 'http:', ports.api, '/')
  const sgKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  assert.ok(sgKey, 'Set the disposable Supabase stack service role key')
  return { dbUrl, redisUrl, supabaseUrl, sgKey }
}

async function run() {
  const { dbUrl, redisUrl, supabaseUrl, sgKey } = proofConfig()
  if (process.argv[2] === '--check-env') return

  const db = new Client({
    connectionString: dbUrl.href,
    connectionTimeoutMillis: 3000,
  })
  const connection = { host: redisUrl.hostname, port: Number(redisUrl.port) }
  const queue = new Queue('color-extraction', { connection })
  const events = new QueueEvents('color-extraction', { connection })
  const storage = createClient(supabaseUrl.origin, sgKey).storage.from('wardrobe-images')
  const actor = randomUUID()
  try {
    await db.connect()
    await events.waitUntilReady()
    await db.query('INSERT INTO "User" (id, email, updated_at) VALUES ($1, $2, now())', [
      actor,
      `cc813-${actor}@synthetic.test`,
    ])

    const plain = 'packages/utils/test/fixtures/garment-cutouts/plain.jpg'
    const fixtures = [
      ['apps/api/test/fixtures/garment-tagging/neutral-top.png', 'png'],
      [plain, 'jpg'],
      [plain, 'jpg', 4096],
      [plain, 'png', 4096],
    ]
    const garments = []
    for (const [file, extension, size] of fixtures) {
      const id = randomUUID()
      let bytes = await readFile(path.join(root, file))
      if (size) {
        const resized = sharp(bytes).resize(size, size, { fit: 'fill' })
        bytes = await (
          extension === 'png' ? resized.ensureAlpha(0.75).png() : resized.jpeg()
        ).toBuffer()
      }
      const { format, width, height, hasAlpha, pages = 1 } = await sharp(bytes).metadata()
      const mimeType = extension === 'png' ? 'image/png' : 'image/jpeg'
      assert.equal(format, mimeType.slice('image/'.length))
      assert.equal(pages, 1)
      assert.ok(bytes.length > 0 && bytes.length <= 10_485_760)
      if (size) {
        assert.deepEqual([width, height], [size, size])
        assert.equal(hasAlpha, extension === 'png')
      }
      const key = buildWardrobeObjectPath(actor, 'garment', id, extension)
      const uploaded = await storage.upload(key, bytes, { contentType: mimeType })
      if (uploaded.error) throw new Error('Fixture upload failed')
      await db.query(
        `INSERT INTO "GarmentItem"
           (id, user_id, object_path, upload_status, committed_at, processing_job_enqueued_at, updated_at)
         VALUES ($1, $2, $3, 'processing', now(), now(), now())`,
        [id, actor, key]
      )
      garments.push({
        id,
        file,
        mimeType,
        width,
        height,
        hasAlpha,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })
    }

    const phasesFile = process.env.CC813_MEMORY_PHASES
    if (phasesFile) {
      const indexByJob = new Map(garments.map(({ id }, index) => [id, index + 1]))
      for (const phase of ['active', 'completed']) {
        events.on(phase, ({ jobId }, streamId) => {
          const index = indexByJob.get(jobId)
          if (index === undefined) return
          // Redis stream time shares the runner's clock and survives delivery lag.
          const timestamp = /^([0-9]+)-[0-9]+$/.exec(streamId)?.[1]
          assert.ok(timestamp)
          appendFileSync(phasesFile, `${timestamp}\tfixture_${index}_${phase}\n`)
        })
      }
    }

    const jobs = await queue.addBulk(
      garments.map(({ id }) => ({
        name: 'garment-color-processing',
        data: { garmentId: id },
        opts: { jobId: id, attempts: 1 },
      }))
    )
    await Promise.all(jobs.map((job) => job.waitUntilFinished(events, 45_000)))

    const receipts = []
    for (const garment of garments) {
      const { rows } = await db.query(
        `SELECT upload_status, color_palette, tag_suggestions, tagging_model_version,
                tag_suggested_at, tagging_failure_code FROM "GarmentItem" WHERE id = $1`,
        [garment.id]
      )
      assert.equal(rows.length, 1)
      const row = rows[0]
      assert.equal(row.upload_status, 'awaiting_tags')
      assert.equal(row.tagging_failure_code, null)
      assert.equal(row.tagging_model_version, GARMENT_SUBTYPE_ANALYSIS_VERSION)
      assert.ok(row.tag_suggested_at)
      assert.match(row.color_palette.dominant, /^#[0-9a-f]{6}$/i)
      const suggestions = garmentTagSuggestionSnapshotSchema.parse(row.tag_suggestions)
      receipts.push({ ...garment, state: row.upload_status, suggestions })
    }
    process.stdout.write(`${JSON.stringify(receipts, null, 2)}\n`)
  } finally {
    await Promise.all([queue.close(), events.close(), db.end()])
  }
}

run().catch((error) => {
  // Report only failure type here because dependency errors can include connection material.
  process.stderr.write(
    `Garment worker proof failed (${error.name}, ${error.code ?? 'no code'}).\n`
  )
  process.exitCode = 1
})
