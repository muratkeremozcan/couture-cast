// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { fakeBackend } from './fake-backend.mjs'
import { createMember } from './member.mjs'
import { readOwned } from './owned.mjs'

// The seed keeps drawing until the member is on the `auto` arm, which the id decides.
const [ACCEPTED, SECOND, REJECTED] = ['user-1', 'user-2', 'user-3']
const TEST = 'tests/a.spec.ts › a journey (run 1)'
const STRANGER = {
  user: { id: 'stranger', email: 'stranger@synthetic.test' },
  garment: { id: 'their-garment', user_id: 'stranger' },
  capsule: { id: 'their-capsule', user_id: 'stranger' },
}
const noComments = async () => undefined

async function setUp(t, options) {
  const fake = await fakeBackend(t, options)
  fake.auth.set('auth-stranger', STRANGER.user.email)
  fake.files.add('wardrobe/stranger/their-garment.png')
  fake.tables.User.push(STRANGER.user)
  fake.tables.GarmentItem.push(STRANGER.garment)
  fake.tables.OutfitCapsule.push(STRANGER.capsule)
  const create = (name = TEST) => createMember(fake.backend, name, noComments)
  return { ...fake, create }
}

/** Only the other member's things are left, in every place. */
function onlyTheStrangerIsLeft({ auth, files, tables }) {
  assert.deepEqual([...auth.keys()], ['auth-stranger'])
  assert.deepEqual([...files], ['wardrobe/stranger/their-garment.png'])
  const rows = Object.fromEntries(
    Object.entries(tables).filter(([, all]) => all.length > 0)
  )
  assert.deepEqual(rows, {
    User: [STRANGER.user],
    GarmentItem: [STRANGER.garment],
    OutfitCapsule: [STRANGER.capsule],
  })
}

describe('a member of one test', () => {
  test('gets every part of the seed, and two tests on one backend get two members', async (t) => {
    const fake = await setUp(t, { userIds: [ACCEPTED, SECOND] })
    const first = await fake.create('first')
    const second = await fake.create('second')
    assert.notEqual(first.seeded.userId, second.seeded.userId)
    assert.notEqual(first.seeded.authUserId, second.seeded.authUserId)
    for (const { seeded } of [first, second]) {
      const mine = (table) =>
        fake.tables[table].filter((row) => row.user_id === seeded.userId)
      assert.deepEqual(
        mine('GarmentItem').map((row) => [row.category, row.material, row.status]),
        ['top', 'bottom', 'outerwear', 'shoes'].map((name) => [name, 'cotton', 'ready'])
      )
      assert.equal(mine('SavedLocation').length, 1)
      assert.equal(mine('EventEnvelope')[0].channel, 'alert:weather')
      assert.equal(mine('OutfitCapsule').length, 1)
      assert.equal(mine('OutfitCapsuleGarment').length, 2)
    }
    assert.equal(fake.requests.filter((line) => line === 'GET /api/v1/ritual').length, 2)
    await first.remove()
    await second.remove()
    onlyTheStrangerIsLeft(fake)
  })

  test('leaves nothing of a rejected draw behind', async (t) => {
    const fake = await setUp(t, { userIds: [REJECTED, ACCEPTED] })
    const { seeded, remove } = await fake.create()
    assert.equal(seeded.userId, ACCEPTED)
    assert.ok(!fake.tables.User.some((row) => row.id === REJECTED))
    await remove()
    onlyTheStrangerIsLeft(fake)
  })

  test('leaves nothing behind when the seed fails after a rejected draw', async (t) => {
    const fake = await setUp(t, {
      userIds: [REJECTED, ACCEPTED],
      fail: { 'POST /api/v1/locations': true },
    })
    await assert.rejects(fake.create(), /^Error: member_seed_failed: .*\(500 .*planted/)
    onlyTheStrangerIsLeft(fake)
  })

  test('leaves nothing behind when the seed fails after its uploads', async (t) => {
    const fake = await setUp(t, {
      userIds: [ACCEPTED],
      fail: { 'create OutfitCapsule': true },
    })
    await assert.rejects(fake.create(), /member_seed_failed: planted failure/)
    assert.equal(fake.requests.filter((line) => line.startsWith('PUT ')).length, 4)
    onlyTheStrangerIsLeft(fake)
  })

  test('keeps the seed error first when the cleanup fails too', async (t) => {
    const fake = await setUp(t, {
      userIds: [ACCEPTED],
      fail: { 'create OutfitCapsule': true, 'remove file': true },
    })
    await assert.rejects(
      fake.create(),
      /member_seed_failed: planted failure.*member_leak: .*stored file.*file_not_removed/
    )
  })

  test('is still found, and still removed, when the test never got to its cleanup', async (t) => {
    const fake = await setUp(t, { userIds: [REJECTED, ACCEPTED] })
    await fake.create()
    const owned = readOwned(fake.backend.directory)
    const [left, ...others] = await fake.backend.survivors(owned)
    assert.deepEqual(others, [])
    assert.ok(
      left.startsWith(`${TEST} (Auth user, stored file, User, OutfitCapsule`),
      left
    )
    await fake.backend.removeOwned(owned)
    assert.deepEqual([...fake.auth.keys()], ['auth-stranger'])
    assert.deepEqual([...fake.files], ['wardrobe/stranger/their-garment.png'])
  })

  test('tries every part of the cleanup when an earlier one fails', async (t) => {
    const fake = await setUp(t, {
      userIds: [ACCEPTED],
      fail: { 'delete AuditLog': true },
    })
    const { remove } = await fake.create()
    await assert.rejects(remove(), /member_leak: .*User.*planted failure/)
    assert.deepEqual([...fake.auth.keys()], ['auth-stranger'])
    assert.deepEqual([...fake.files], ['wardrobe/stranger/their-garment.png'])
  })

  test('can be removed again after an interruption between two steps', async (t) => {
    const fake = await setUp(t, { userIds: [ACCEPTED] })
    const { seeded, remove } = await fake.create()
    fake.auth.delete(seeded.authUserId)
    await remove()
    onlyTheStrangerIsLeft(fake)
  })

  for (const [kind, table] of [
    ['garment', 'GarmentItem'],
    ['capsule', 'OutfitCapsule'],
  ])
    test(`fails by name when one ${kind} survives, whoever owns it now`, async (t) => {
      const fake = await setUp(t, { userIds: [ACCEPTED] })
      const { remove } = await fake.create()
      const row = fake.tables[table].find((entry) => entry.user_id === ACCEPTED)
      await remove()
      const owned = readOwned(fake.backend.directory)
      assert.deepEqual(await fake.backend.survivors(owned), [])
      fake.tables[table].push({ ...row, user_id: null })
      assert.deepEqual(await fake.backend.survivors(owned), [`${TEST} (${table})`])
    })

  test('takes the photo of an unpublished community draft along', async (t) => {
    const fake = await setUp(t, { userIds: [ACCEPTED] })
    const { remove } = await fake.create()
    // What the API stores when the app asks for an upload. No path names the member.
    const image = 'community/post-1/upload-1.png'
    fake.tables.LookbookPost.push({
      id: 'post-1',
      user_id: ACCEPTED,
      image_object_path: image,
    })
    fake.files.add(image)
    await remove()
    onlyTheStrangerIsLeft(fake)
    // An upload that lands after the cleanup is still found, by its exact path.
    fake.files.add(image)
    assert.deepEqual(await fake.backend.survivors(readOwned(fake.backend.directory)), [
      `${TEST} (stored file)`,
    ])
  })
})
