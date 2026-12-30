import fs from 'node:fs'
import { assertStory68DiskSpace } from '../lib/test-disk-space.mjs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { config as loadEnv } from 'dotenv'
import pg from 'pg'
import { PrismaClient } from '@prisma/client'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { planRedis, resolveSupabase } from './runtime-sources.mjs'
import { localDatabaseUrl } from '../lib/local-supabase-ports.mjs'
import { syntheticEmail } from '../lib/synthetic-account.mjs'
import { pinNativeJourneyWeather } from '../lib/native-journey-weather.mjs'
import {
  STORY68_AUTH_PROXY_PORT,
  story68RuntimePublicBuildEnv,
} from '../lib/story68-public-build-env.mjs'
import { CC68_SEEDED_POST_ID } from '../lib/story68-fallback-post.mjs'

const root = process.cwd()
// Host ports. The installed app always calls 4088 and 23068 on the device; an Android run may map
// those to other host ports, so two runs can share one Mac.
const apiPort = Number(process.env.CC68_API_PORT ?? 4088)
const weatherPort = Number(process.env.CC68_WEATHER_PORT ?? 4086)
const authProxyPort = Number(process.env.CC68_AUTH_PROXY_PORT ?? STORY68_AUTH_PROXY_PORT)
// The Mobilewright suite creates one member per test, so it takes the runtime without the two
// Story 6.8 members and their post.
const membersPerTest = process.env.CC68_MEMBERS === 'per-test'
const directory = path.resolve(
  process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
)
fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
const resourcesFile = path.join(directory, 'resources.json')
if (fs.existsSync(resourcesFile))
  throw new Error('Runtime already provisioned; inspect its owned resources.')
assertStory68DiskSpace(root)
const invocationId = randomUUID()
process.once('uncaughtException', async () => {
  try {
    const recorded = fs.existsSync(resourcesFile)
      ? JSON.parse(fs.readFileSync(resourcesFile))
      : null
    if (recorded?.invocationId === invocationId)
      await (await import('./cleanup.mjs')).cleanup(directory)
  } catch {
    console.error('Owned cleanup needs inspection of its resource manifest.')
  }
  console.error(
    'Owned runtime provisioning failed; inspect private logs and ownership manifest.'
  )
  process.exit(1)
})
const privateJson = (name, value) =>
  fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
  })
const local = {}
loadEnv({ path: '.env.local', processEnv: local, quiet: true })
const { credentials: supabase } = resolveSupabase(process.env, () =>
  JSON.parse(
    execFileSync(
      path.join(root, 'node_modules/.bin/supabase'),
      ['status', '-o', 'json'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    )
  )
)
const supabaseUrl = supabase.SUPABASE_URL
const publicBuildEnv = story68RuntimePublicBuildEnv(
  process.env,
  supabase.SUPABASE_ANON_KEY
)
const redis = planRedis(process.env)
const name = `tea_community_${randomUUID().replaceAll('-', '')}`
const adminUrl = localDatabaseUrl()
const databaseUrl = new URL(adminUrl)
databaseUrl.pathname = `/${name}`
const resources = {
  invocationId,
  owner: 'cc68-impl',
  database: name,
  createdDatabase: false,
  redisContainer: null,
  createdIdentities: [],
  storageObjects: [],
  apiPort,
  metroPort: 8089,
  authProxyPort,
}
fs.writeFileSync(resourcesFile, JSON.stringify(resources, null, 2) + '\n', {
  mode: 0o600,
  flag: 'wx',
})
const admin = new pg.Client({ connectionString: adminUrl })
await admin.connect()
await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`)
await admin.end()
resources.createdDatabase = true
privateJson('resources.json', resources)
const db = new pg.Client({ connectionString: databaseUrl.toString() })
await db.connect()
await db.query(`CREATE SCHEMA auth;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
    SELECT coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb
  $fn$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;`)
await db.end()
let redisUrl
if (redis.owned) {
  // Recorded before the start, so cleanup removes a half-started container too.
  resources.redisContainer = redis.container
  privateJson('resources.json', resources)
  execFileSync(
    'docker',
    ['run', '-d', '--name', redis.container, '-p', '127.0.0.1::6379', 'redis:7-alpine'],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  )
  const redisPort = execFileSync('docker', ['port', redis.container, '6379/tcp'], {
    encoding: 'utf8',
  })
    .trim()
    .split(':')
    .at(-1)
  redisUrl = `redis://127.0.0.1:${redisPort}`
} else redisUrl = redis.url
const owned = {
  ...local,
  ...supabase,
  NODE_ENV: 'test',
  TEST_ENV: 'local',
  DATABASE_URL: databaseUrl.toString(),
  LOCAL_DATABASE_URL: databaseUrl.toString(),
  REDIS_URL: redisUrl,
  PORT: String(apiPort),
  API_BASE_URL: 'http://127.0.0.1:4088',
  API_LISTEN_HOST: '127.0.0.1',
  WEB_E2E_BASE_URL: 'http://127.0.0.1:3088',
  HTTP_CORS_ORIGIN: 'http://127.0.0.1:3088',
  E2E_WEATHER_DOUBLE_PORT: String(weatherPort),
  WEATHER_PROVIDER_TEST_DOUBLE_PORT: String(weatherPort),
  COMMUNITY_FLAG_FIXTURE_MODE: 'true',
  COMMUNITY_SCREENING_EVIDENCE_MODE: 'fixture',
  COMMUNITY_NSFW_SCREENER: 'fixture',
  GARMENT_TAGGING_ENGINE: 'fixture',
  PLAYWRIGHT_SKIP_DB_RESET: 'true',
  POSTHOG_API_KEY: '',
  OPENWEATHER_API_ORIGIN: `http://127.0.0.1:${weatherPort}`,
  WEATHERAPI_API_ORIGIN: `http://127.0.0.1:${weatherPort}`,
  OPENWEATHER_API_KEY: 'cc68-weather-double-key',
  WEATHERAPI_API_KEY: 'cc68-weather-double-key',
  ...(membersPerTest && {
    // What scripts/run-maestro.mjs gives its API: the closet import source and guardian invites.
    CLOSET_IMPORT_FIXTURE: 'true',
    ALLOW_DEV_GUARDIAN_SECRET: 'true',
    GUARDIAN_INVITE_WEB_BASE_URL: 'http://127.0.0.1:3005',
    // Nothing listens on port 9, so the workers cannot reach a webhook named in .env.local.
    MODERATION_OPS_WEBHOOK_URL: 'http://127.0.0.1:9/webhook',
  }),
}
owned.E2E_CALLER_OWNED_ENV_KEYS = Object.keys(owned).sort().join(',')
privateJson('owned-env.json', owned)
privateJson('public-build-env.json', publicBuildEnv)
function run(label, cmd, args) {
  const output = fs.openSync(path.join(directory, `${label}.log`), 'w', 0o600)
  const child = spawnSync(cmd, args, {
    cwd: root,
    env: { ...process.env, ...owned },
    stdio: ['ignore', output, output],
  })
  fs.closeSync(output)
  if (child.status !== 0)
    throw new Error(`${label} failed; inspect its private runtime log.`)
}
run('migrate', path.join(root, 'node_modules/.bin/prisma'), [
  'migrate',
  'deploy',
  '--schema',
  'packages/db/prisma/schema.prisma',
])
run('seed', path.join(root, 'node_modules/.bin/tsx'), [
  'packages/db/prisma/seeds/index.ts',
])
if (membersPerTest) {
  privateJson('created-identities.json', [])
  console.log(JSON.stringify({ runtime: directory, database: name, status: 'ready' }))
  process.exit(0)
}
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl.toString() } } })
// The seeded forecast ramps with the start time and decides the Home outfit; see the module.
await pinNativeJourneyWeather(prisma)
const authAdmin = createClient(supabaseUrl, supabase.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const identities = []
for (const label of ['primary', 'secondary']) {
  const email = syntheticEmail('story65-real-')
  const appUserId = `cc68-native-${randomUUID()}`
  await prisma.user.create({
    data: {
      id: appUserId,
      email,
      profile: {
        create: {
          birthdate: new Date('1990-06-15'),
          preferences: {
            locale: 'en-US',
            role: 'guardian',
            compliance: { accountStatus: 'active' },
          },
        },
      },
    },
  })
  const pending = {
    email,
    appUserId,
    label: `cc68-${label}`,
    issueMode: 'generated',
    pending: true,
  }
  identities.push(pending)
  privateJson('created-identities.json', identities)
  const created = await authAdmin.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { app_user_id: appUserId, app_role: 'guardian' },
  })
  if (created.error || !created.data.user)
    throw new Error('Owned synthetic Auth account creation failed.')
  Object.assign(pending, { authUserId: created.data.user.id, pending: false })
  resources.createdIdentities.push({ authUserId: created.data.user.id, email, appUserId })
  privateJson('created-identities.json', identities)
  privateJson('resources.json', resources)
  await prisma.savedLocation.create({
    data: {
      user_id: appUserId,
      label: 'San Francisco',
      location_key: 'san-francisco-ca',
      latitude: 37.7749,
      longitude: -122.4194,
      timezone: 'America/Los_Angeles',
      city: 'San Francisco',
      region: 'CA',
      country: 'US',
      is_primary: true,
    },
  })
  await prisma.comfortPreferences.create({ data: { user_id: appUserId } })
}
const primary = identities[0]
const postId = CC68_SEEDED_POST_ID
const objectPath = `community/${postId}/${randomUUID()}.png`
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#E9E2D0"/><rect x="80" y="60" width="640" height="880" rx="40" fill="#F8F5EE"/><path d="M280 160 L340 120 L460 120 L520 160 L590 310 L520 350 L485 280 L485 470 L315 470 L315 280 L280 350 L210 310 Z" fill="#7A1F2D"/><path d="M320 485 H480 L520 810 H440 L400 610 L360 810 H280 Z" fill="#292724"/><path d="M280 830 H360 V875 H250 Q230 860 250 845 Z M440 830 H520 L550 845 Q570 860 550 875 H440 Z" fill="#B28D46"/></svg>'
const photo = await sharp(Buffer.from(svg)).png().toBuffer()
// Match the card's photo slot so the two faces reach the export at known coordinates.
// Wardrobe uses the original garment illustration below.
const faces =
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="936" height="900">
  <g transform="translate(228 184)">
    <ellipse rx="74" ry="79" fill="#c77456"/>
    <rect x="-40" y="-24" width="29" height="20" fill="#283d5a"/>
    <rect x="11" y="-24" width="29" height="20" fill="#283d5a"/>
    <rect x="-30" y="15" width="60" height="21" fill="#8b2550"/>
  </g>
  <g transform="translate(708 184)">
    <ellipse rx="74" ry="79" fill="#e4aa6f"/>
    <rect x="-40" y="-24" width="29" height="20" fill="#38216e"/>
    <rect x="11" y="-24" width="29" height="20" fill="#38216e"/>
    <rect x="-30" y="15" width="60" height="21" fill="#ab3c27"/>
  </g>
</svg>`)
const communityPhoto = await sharp(photo)
  .resize(936, 900, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
  .composite([{ input: faces }])
  .png()
  .toBuffer()
resources.storageObjects.push({ bucket: 'community-images', objectPath })
privateJson('resources.json', resources)
const uploaded = await authAdmin.storage
  .from('community-images')
  .upload(objectPath, communityPhoto, { contentType: 'image/png', upsert: false })
if (uploaded.error) throw new Error('Owned synthetic card-photo upload failed.')
// CC-7.22 selects the member lookbook for closets of up to two pieces. Give the
// primary fixture three accessories so the real Today export still opens its catalog outfit.
for (let index = 0; index < 3; index += 1) {
  const id = randomUUID()
  const garmentPath = `wardrobe/${primary.appUserId}/${id}.png`
  resources.storageObjects.push({ bucket: 'wardrobe-images', objectPath: garmentPath })
  privateJson('resources.json', resources)
  const garmentUpload = await authAdmin.storage
    .from('wardrobe-images')
    .upload(garmentPath, photo, { contentType: 'image/png', upsert: false })
  if (garmentUpload.error) throw new Error('Owned synthetic garment upload failed.')
  await prisma.garmentItem.create({
    data: {
      id,
      user_id: primary.appUserId,
      object_path: garmentPath,
      category: 'accessory',
      material: 'cotton',
      comfort_range: 'mild',
      upload_status: 'ready',
      retention_status: 'active',
      mime_type: 'image/png',
      file_size_bytes: photo.length,
      tags_confirmed_at: new Date(),
      committed_at: new Date(),
    },
  })
}
await prisma.lookbookPost.create({
  data: {
    id: postId,
    user_id: primary.appUserId,
    status: 'published',
    caption: 'A synthetic CC68 outfit for native export proof.',
    alt_text:
      'Two illustrated faces above a burgundy top, charcoal trousers and gold shoes.',
    alt_text_confirmed_at: new Date(),
    submitted_at: new Date(),
    published_at: new Date(),
    image_object_path: objectPath,
    image_content_type: 'image/png',
    image_checksum: createHash('sha256').update(communityPhoto).digest('hex'),
    image_byte_size: communityPhoto.length,
    climate_band: 'temperate_dry',
    locale: 'en-US',
  },
})
const outfits = []
for (const scenario of ['morning', 'midday', 'evening']) {
  const row = await prisma.outfitRecommendation.create({
    data: {
      user_id: primary.appUserId,
      scenario,
      garment_ids: ['default-top', 'default-bottom', 'default-shoes'],
      reasoning_badges: [],
    },
  })
  outfits.push({ id: row.id, scenario })
}
privateJson('fixtures.json', {
  identities,
  postId,
  objectPath,
  photoSha256: createHash('sha256').update(photo).digest('hex'),
  outfits,
})
await prisma.$disconnect()
console.log(
  JSON.stringify({
    runtime: directory,
    database: name,
    redisContainer: resources.redisContainer,
    authAccounts: identities.length,
    ownedPost: postId,
    status: 'ready',
    apiPort: 4088,
    metroPort: 8089,
    authProxyPort: STORY68_AUTH_PROXY_PORT,
  })
)
