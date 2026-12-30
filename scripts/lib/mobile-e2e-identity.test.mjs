// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fakeMobileBackend } from './fixtures/fake-mobile-backend.mjs'
import {
  createMobileE2EMember,
  removeMobileE2EMember,
  uploadedFile,
} from './mobile-e2e-identity.mjs'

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
    const fake = await setUp(t)
    const member = await createMobileE2EMember(fake.context)
    const [, capsule] = fake.tables.OutfitCapsule
    // Looks shows this date, so a run-day date would move its pictures every day.
    assert.equal(capsule.created_at.toISOString(), '2026-12-02T12:00:00.000Z')
    fake.tables.AuditLog.push({ user_id: member.userId })
    fake.tables.PremiumEntitlement.push({ user_id: member.userId })
    await removeMobileE2EMember(fake.context, member)
    onlyTheStrangerIsLeft(fake)
  })

  test('is on the auto arm after one signup, whatever id a signup would draw', async (t) => {
    const fake = await setUp(t)
    for (let count = 1; count <= 20; count += 1) {
      const { userId } = await createMobileE2EMember(fake.context)
      const digest = createHash('sha256')
        .update(`community-experiment:${userId}`)
        .digest()
      assert.equal(digest[0] % 2, 0)
      assert.match(userId, /^c[a-z0-9]{24}$/)
      const signups = fake.requests.filter((line) => line.endsWith('/signup/federated'))
      assert.equal(signups.length, count)
    }
  })

  test('uses the arm rule of the product', () => {
    const rule =
      /createHash\('sha256'\)\s*\.update\(`community-experiment:\$\{userId\}`\)\s*\.digest\(\)[\s\S]{0,60}?\.?readUInt8\(0\) %\s+2 ===\s+0\s+\? 'auto'\s+: 'all'/
    for (const file of [
      './mobile-e2e-identity.mjs',
      '../../apps/api/src/modules/community/community-analytics.ts',
    ])
      assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), rule, file)
  })

  test('lists what it creates as soon as the id is known', async (t) => {
    const fake = await setUp(t)
    const { userId } = await createMobileE2EMember(fake.context)
    const kinds = fake.owned.map((resource) => resource.split(' ')[0])
    assert.deepEqual(kinds, [
      ...['user', 'auth'],
      ...['garment', 'file', 'garment', 'file', 'garment', 'file', 'garment', 'file'],
      'capsule',
    ])
    assert.equal(fake.owned[0], `user ${userId}`)
  })

  for (const [name, fail, cause] of [
    [
      'its location',
      { 'POST /api/v1/locations': true },
      /\(500 .*planted failure.*\(at POST \/api\/v1\/locations after \d+ ms, user c\w{24}\)$/,
    ],
    [
      'its capsule',
      { 'create OutfitCapsule': true },
      /^Error: planted failure \(at capsule after \d+ ms, user c\w{24}\)$/,
    ],
    [
      'its signup',
      { 'POST /api/v1/auth/signup/federated': true },
      /^Error: Verified signup finish answered 500 \(at POST \/api\/v1\/auth\/signup\/federated after \d+ ms, user c\w{24}\)$/,
    ],
  ])
    test(`leaves nothing behind when ${name} fails, and says where it stopped`, async (t) => {
      const fake = await setUp(t, { fail })
      await assert.rejects(createMobileE2EMember(fake.context), cause)
      onlyTheStrangerIsLeft(fake)
    })

  test('keeps the stranger whose id a wrong signup answer names', async (t) => {
    const fake = await setUp(t, { signup: 'stranger' })
    await assert.rejects(
      createMobileE2EMember(fake.context),
      /answered user stranger \((?:auto|all) arm\) \(at .* after \d+ ms, user c\w{24}\)$/
    )
    onlyTheStrangerIsLeft(fake)
    assert.ok(!fake.owned.includes('user stranger'))
  })

  test('removes the row a signup made for its address under another id', async (t) => {
    const fake = await setUp(t, { signup: 'replaced' })
    await assert.rejects(
      createMobileE2EMember(fake.context),
      /answered user drawn-\d+ \(all arm\)/
    )
    onlyTheStrangerIsLeft(fake)
  })

  for (const [name, change] of [
    ['address', { email: 'other@synthetic.test' }],
    ['Auth user', { auth_user_id: 'auth-other' }],
  ])
    test(`deletes no row that has the id but another ${name}`, async (t) => {
      const fake = await setUp(t)
      const member = await createMobileE2EMember(fake.context)
      const row = fake.tables.User.find(({ id }) => id === member.userId)
      Object.assign(row, change)
      await assert.rejects(
        removeMobileE2EMember(fake.context, member),
        new RegExp(`user ${member.userId} belongs to someone else`)
      )
      assert.ok(fake.tables.User.includes(row))
      const garments = fake.tables.GarmentItem.map((item) => item.retention_status)
      assert.deepEqual(garments, Array(4).fill('active'))
    })

  test('deletes the Auth user even when the rows cannot be deleted', async (t) => {
    const fake = await setUp(t, {
      fail: { 'delete AuditLog': true },
    })
    const member = await createMobileE2EMember(fake.context)
    await assert.rejects(removeMobileE2EMember(fake.context, member), /planted failure/)
    assert.equal(fake.auth.size, 0)
  })

  test('finds the Auth user by address when the answer that names it never arrives', async (t) => {
    // The Maestro runner has no other cleanup that looks by address.
    const fake = await setUp(t, { lose: { 'POST /auth/v1/admin/users': true } })
    const late = { ...fake.context, deadline: Date.now() + 200 }
    await assert.rejects(
      createMobileE2EMember(late),
      /timeout.* \(at POST \/auth\/v1\/admin\/users after/
    )
    await fake.settled()
    onlyTheStrangerIsLeft(fake)
  })

  test('deletes the rows even when the Auth user cannot be deleted', async (t) => {
    const fake = await setUp(t, { fail: { 'DELETE /auth/v1/admin/users/auth-1': true } })
    const member = await createMobileE2EMember(fake.context)
    await assert.rejects(
      removeMobileE2EMember(fake.context, member),
      /^Error: Verified signup Auth Admin delete answered 500$/
    )
    assert.deepEqual(fake.tables.User, [STRANGER])
    assert.deepEqual(fake.tables.GarmentItem, [])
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
