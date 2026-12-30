import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { ownedRedisContainer } from './runtime-sources.mjs'
import { localDatabaseUrl } from '../lib/local-supabase-ports.mjs'
import { isRecordedRealSessionEmail } from '../e2e-real-session/real-session-email.mjs'

async function resolveOwnedAuthId(admin, identity) {
  if (identity.authUserId) return identity.authUserId
  for (let page = 1; page <= 100; page++) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 100 })
    if (result.error) throw result.error
    const id = result.data.users.find((user) => user.email === identity.email)?.id
    if (id || result.data.users.length < 100) return id
  }
  throw new Error('owned_identity_lookup_exhausted')
}
async function removeOwnedIdentity(admin, identity) {
  // The legacy `@example.test` shape stays accepted so an interrupted pre-CC-8.6 run cleans up.
  if (!isRecordedRealSessionEmail(identity.email))
    throw new Error('owned_identity_required')
  const id = await resolveOwnedAuthId(admin, identity)
  if (!id) return
  const result = await admin.auth.admin.deleteUser(id)
  // A run interrupted after this step finds the user already gone.
  if (result.error && result.error.status !== 404) throw result.error
}

async function removeOwnedObject(admin, resources, object) {
  const communityImage =
    object.bucket === 'community-images' &&
    /^community\/cc68-native-[a-f0-9-]+\/[a-f0-9-]+\.png$/.test(object.objectPath)
  const wardrobeImage =
    object.bucket === 'wardrobe-images' &&
    /^wardrobe\/cc68-native-[a-f0-9-]+\/[a-f0-9-]+\.png$/.test(object.objectPath) &&
    resources.createdIdentities.some(({ appUserId }) =>
      object.objectPath.startsWith(`wardrobe/${appUserId}/`)
    )
  if (!communityImage && !wardrobeImage) throw new Error('owned_object_required')
  const result = await admin.storage.from(object.bucket).remove([object.objectPath])
  if (result.error) throw result.error
}

function ownedAdmin(directory) {
  const envFile = path.join(directory, 'owned-env.json')
  if (!fs.existsSync(envFile)) return null
  const env = JSON.parse(fs.readFileSync(envFile))
  if (new URL(env.SUPABASE_URL).hostname !== '127.0.0.1')
    throw new Error('loopback_required')
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function dropOwnedDatabase(name) {
  const db = new pg.Client({ connectionString: localDatabaseUrl() })
  await db.connect()
  try {
    await db.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  } finally {
    await db.end()
  }
}

/**
 * Removes everything the run recorded. Each resource is tried on its own, so one that cannot be
 * removed leaves none of the others behind. Any failure is thrown at the end, and the run stays
 * marked as not cleaned.
 */
export async function cleanup(directory) {
  const resourceFile = path.join(directory, 'resources.json')
  if (!fs.existsSync(resourceFile)) return
  const resources = JSON.parse(fs.readFileSync(resourceFile))
  if (
    resources.owner !== 'cc68-impl' ||
    !/^tea_community_[a-f0-9]{32}$/.test(resources.database)
  )
    throw new Error('owned_runtime_required')
  const admin = ownedAdmin(directory)
  const identityFile = path.join(directory, 'created-identities.json')
  const identities = fs.existsSync(identityFile)
    ? JSON.parse(fs.readFileSync(identityFile))
    : []
  const steps = [
    ...(admin
      ? [
          ...resources.storageObjects.map(
            (object) => () => removeOwnedObject(admin, resources, object)
          ),
          ...identities.map((identity) => () => removeOwnedIdentity(admin, identity)),
        ]
      : []),
    () => {
      // A lane that provided REDIS_URL left no container recorded: nothing to remove.
      const redisContainer = ownedRedisContainer(resources)
      if (redisContainer)
        execFileSync('docker', ['rm', '-f', redisContainer], { stdio: 'ignore' })
    },
    () => dropOwnedDatabase(resources.database),
  ]
  const errors = []
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length)
    throw new AggregateError(errors, errors.map((error) => error.message).join('; '))
  resources.cleanedAt = new Date().toISOString()
  fs.writeFileSync(resourceFile, JSON.stringify(resources, null, 2) + '\n', {
    mode: 0o600,
  })
}
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await cleanup(
    path.resolve(
      process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
    )
  )
