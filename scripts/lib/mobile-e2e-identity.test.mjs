// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fakeMobileBackend } from './fixtures/fake-mobile-backend.mjs'
import {
  createMobileE2EMember,
  removeMobileE2EMember,
  uploadedFile,
} from './mobile-e2e-identity.mjs'

// The seed keeps drawing until the member is on the `auto` arm, which the id decides.
const [ACCEPTED, REJECTED] = ['user-1', 'user-3']
const STRANGER = { id: 'stranger' }
const THEIR_CAPSULE = { id: 'their-capsule', user_id: 'stranger' }

async function setUp(t, options) {
  const fake = await fakeMobileBackend(t, options)
  fake.tables.User.push(STRANGER)
  fake.tables.OutfitCapsule.push(THEIR_CAPSULE)
  const owned = []
  const context = {
    apiBaseUrl: fake.url,
    auth: () => ({ url: fake.url, anonKey: 'anon', serviceRoleKey: 'service' }),
    withPrisma: fake.withPrisma,
    cleanupComments: async () => undefined,
    onOwned: ({ kind, id }) => owned.push(`${kind} ${id}`),
  }
  return { ...fake, context, owned }
}

function onlyTheStrangerIsLeft({ auth, tables }) {
  assert.equal(auth.size, 0)
  assert.deepEqual(
    Object.fromEntries(Object.entries(tables).filter(([, rows]) => rows.length > 0)),
    { User: [STRANGER], OutfitCapsule: [THEIR_CAPSULE] }
  )
}

describe('the shared mobile end-to-end member', () => {
  test('removes every row it owns and no other', async (t) => {
    const fake = await setUp(t, { userIds: [ACCEPTED] })
    const member = await createMobileE2EMember(fake.context)
    const [, capsule] = fake.tables.OutfitCapsule
    // Looks shows this date, so a run-day date would move its pictures every day.
    assert.equal(capsule.created_at.toISOString(), '2026-12-02T12:00:00.000Z')
    fake.tables.AuditLog.push({ user_id: member.userId })
    fake.tables.PremiumEntitlement.push({ user_id: member.userId })
    await removeMobileE2EMember(fake.context, member)
    onlyTheStrangerIsLeft(fake)
  })

  test('lists what it creates as soon as the id is known', async (t) => {
    const fake = await setUp(t, { userIds: [REJECTED, ACCEPTED] })
    await createMobileE2EMember(fake.context)
    const kinds = fake.owned.map((resource) => resource.split(' ')[0])
    assert.deepEqual(kinds, [
      ...['auth', 'user', 'auth', 'user'],
      ...['garment', 'file', 'garment', 'file', 'garment', 'file', 'garment', 'file'],
      'capsule',
    ])
    assert.equal(fake.owned[1], `user ${REJECTED}`)
  })

  for (const [name, fail, cause] of [
    ['its location', { 'POST /api/v1/locations': true }, /\(500 .*planted failure/],
    ['its capsule', { 'create OutfitCapsule': true }, /^Error: planted failure$/],
  ])
    test(`removes both draws when ${name} fails, and keeps the cause`, async (t) => {
      const fake = await setUp(t, { userIds: [REJECTED, ACCEPTED], fail })
      await assert.rejects(createMobileE2EMember(fake.context), cause)
      onlyTheStrangerIsLeft(fake)
    })

  test('deletes the Auth user even when the rows cannot be deleted', async (t) => {
    const fake = await setUp(t, {
      userIds: [ACCEPTED],
      fail: { 'delete AuditLog': true },
    })
    const member = await createMobileE2EMember(fake.context)
    await assert.rejects(removeMobileE2EMember(fake.context, member), /planted failure/)
    assert.equal(fake.auth.size, 0)
  })

  test('stops the whole seed at the deadline of its caller', async (t) => {
    const fake = await setUp(t, { userIds: [ACCEPTED] })
    const late = { ...fake.context, deadline: Date.now() - 1 }
    await assert.rejects(createMobileE2EMember(late), /never left analysis/)
    onlyTheStrangerIsLeft(fake)
  })

  test('reads the bucket and path of a wardrobe and a community upload', () => {
    const address = 'http://127.0.0.1:54321/storage/v1/object/upload/sign'
    assert.deepEqual(
      uploadedFile(`${address}/wardrobe-images/wardrobe/u/g.png?token=x`),
      {
        kind: 'file',
        bucket: 'wardrobe-images',
        id: 'wardrobe/u/g.png',
      }
    )
    assert.deepEqual(
      uploadedFile(`${address}/community-images/community/p/s.png?token=x`),
      {
        kind: 'file',
        bucket: 'community-images',
        id: 'community/p/s.png',
      }
    )
    assert.throws(() => uploadedFile('https://example.com/put'), /could not be read/)
  })

  // Running the Maestro runner needs a device, so its two calls are read from the source.
  test('is what the Maestro runner sets up and cleans up', () => {
    const runner = readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
    const calls = {
      setUp:
        /const setupMobileE2EIdentity = \(apiBaseUrl\) =>\s+createMobileE2EMember\(mobileE2EIdentityContext\(apiBaseUrl\)\)/,
      cleanUp:
        /const cleanupMobileE2EIdentity = async \(apiBaseUrl, identity\) => \{\s+if \(identity\)\s+await removeMobileE2EMember\(mobileE2EIdentityContext\(apiBaseUrl\), identity\)/,
    }
    assert.match(runner, calls.setUp)
    assert.match(runner, calls.cleanUp)
    assert.equal(runner.match(/await setupMobileE2EIdentity\(/g)?.length, 2)
    assert.match(runner, /await cleanupMobileE2EIdentity\(apiSetupBaseUrl, identity\)/)
  })
})
