// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { fakeBackend } from './fake-backend.mjs'
import { createMember } from './member.mjs'
import { readOwned } from './owned.mjs'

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
    const fake = await setUp(t)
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

  test('leaves nothing behind when the seed fails right after the signup', async (t) => {
    const fake = await setUp(t, {
      fail: { 'POST /api/v1/locations': true },
    })
    await assert.rejects(fake.create(), /^Error: member_seed_failed: .*\(500 .*planted/)
    onlyTheStrangerIsLeft(fake)
  })

  test('leaves nothing behind when the seed fails after its uploads', async (t) => {
    const fake = await setUp(t, {
      fail: { 'create OutfitCapsule': true },
    })
    await assert.rejects(fake.create(), /member_seed_failed: planted failure/)
    assert.equal(fake.requests.filter((line) => line.startsWith('PUT ')).length, 4)
    onlyTheStrangerIsLeft(fake)
  })

  test('keeps the seed error first when the cleanup fails too', async (t) => {
    const fake = await setUp(t, {
      fail: { 'create OutfitCapsule': true, 'remove file': true },
    })
    await assert.rejects(
      fake.create(),
      /member_seed_failed: planted failure.*member_leak: .*stored file.*file_not_removed/
    )
  })

  test('is still found, and still removed, when the test never got to its cleanup', async (t) => {
    const fake = await setUp(t)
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
      fail: { 'delete AuditLog': true },
    })
    const { remove } = await fake.create()
    await assert.rejects(remove(), /member_leak: .*User.*planted failure/)
    assert.deepEqual([...fake.auth.keys()], ['auth-stranger'])
    assert.deepEqual([...fake.files], ['wardrobe/stranger/their-garment.png'])
  })

  test('can be removed again after an interruption between two steps', async (t) => {
    const fake = await setUp(t)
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
      const fake = await setUp(t)
      const { seeded, remove } = await fake.create()
      const row = fake.tables[table].find((entry) => entry.user_id === seeded.userId)
      await remove()
      const owned = readOwned(fake.backend.directory)
      assert.deepEqual(await fake.backend.survivors(owned), [])
      fake.tables[table].push({ ...row, user_id: null })
      assert.deepEqual(await fake.backend.survivors(owned), [`${TEST} (${table})`])
    })

  test('takes the photo of an unpublished community draft along', async (t) => {
    const fake = await setUp(t)
    const { seeded, remove } = await fake.create()
    // What the API stores when the app asks for an upload. No path names the member.
    const image = 'community/post-1/upload-1.png'
    fake.tables.LookbookPost.push({
      id: 'post-1',
      user_id: seeded.userId,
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

const SIGNUP = 'POST /api/v1/auth/signup/federated'
const LOCATIONS = 'POST /api/v1/locations'
const GARMENTS = 'GET /api/v1/wardrobe/garments'

/** Only `Date` is mocked, so the clock moves when a step says so, and timers stay real. */
function clockAt(t, ...moves) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T12:00:00Z') })
  return (name, count) => {
    for (const [step, at, ms] of moves)
      if (step === name && at === count) t.mock.timers.tick(ms)
  }
}

describe('the 40 seconds of a seed', () => {
  // Another step uses up all but 150 ms, so only the named step can meet the deadline.
  for (const [step, before, count, stopped = step] of [
    ['POST /auth/v1/admin/users', 'create User', 1],
    ['POST /auth/v1/admin/generate_link', 'POST /auth/v1/admin/users', 1],
    ['POST /auth/v1/verify', 'POST /auth/v1/admin/generate_link', 1],
    [SIGNUP, 'POST /auth/v1/verify', 1],
    [LOCATIONS, SIGNUP, 1],
    ['GET /api/v1/ritual', LOCATIONS, 1],
    ['POST /api/v1/wardrobe/upload-url', 'create EventEnvelope', 1],
    ['PUT upload', 'POST /api/v1/wardrobe/upload-url', 1, 'PUT /storage/v1/object/\\S+'],
    [GARMENTS, 'POST /api/v1/wardrobe/garments', 1],
    ['PATCH tags', GARMENTS, 1, 'PATCH /api/v1/wardrobe/garments/\\S+/tags'],
    ['create OutfitCapsule', 'PATCH tags', 4, 'capsule'],
    ['create OutfitCapsule', 'BEGIN', 3, 'capsule'],
  ])
    test(
      `end ${step} after a slow ${before}, and the cleanup still gets its turn`,
      { timeout: 20_000 },
      async (t) => {
        const seen = []
        const move = clockAt(t, [before, count, 39_850])
        const onStep = (...args) => {
          seen.push(args[0])
          move(...args)
        }
        const fake = await setUp(t, { hang: { [step]: true }, onStep })
        await assert.rejects(
          fake.create(),
          new RegExp(`timeout.* \\(at ${stopped} after 39850 ms, user c\\w{24}\\)`)
        )
        assert.ok(seen.includes(step), 'the step was entered')
        onlyTheStrangerIsLeft(fake)
      }
    )

  for (const [name, moves, step] of [
    ['a transaction that starts too late', [['BEGIN', 3, 40_250]], 'capsule'],
    [
      'a write that ends too late',
      [['create OutfitCapsuleGarment', 2, 40_250]],
      'capsule',
    ],
    ['a member that is ready too late', [['COMMIT', 3, 40_250]], 'return'],
  ])
    test(`refuse ${name}`, async (t) => {
      const fake = await setUp(t, { onStep: clockAt(t, ...moves) })
      await assert.rejects(
        fake.create(),
        new RegExp(`seed deadline passed \\(at ${step} after 40250 ms, user c\\w{24}\\)`)
      )
      onlyTheStrangerIsLeft(fake)
    })
})

describe('a request the API still works on when the seed gives up', () => {
  // The request goes on at the worst moment: while the cleanup's transaction deletes rows, or when
  // that transaction asks for the lock the request holds.
  for (const [name, step, pausedAt, before, resumeAt] of [
    [
      'a signup that has not started',
      SIGNUP,
      SIGNUP,
      'POST /auth/v1/verify',
      ['delete User 1'],
    ],
    [
      'a signup inside its transaction',
      SIGNUP,
      'signup in its transaction',
      'POST /auth/v1/verify',
      // Without the lock it would go on after the third transaction, the one that deletes.
      ['lock address 1', 'COMMIT 3'],
    ],
    ['a new row of the member', LOCATIONS, LOCATIONS, SIGNUP, ['delete AuditLog 1']],
  ])
    test(`leaves nothing of ${name}`, { timeout: 20_000 }, async (t) => {
      let resume
      const paused = new Promise((resolve) => (resume = resolve))
      const move = clockAt(t, [before, 1, 39_850])
      const onStep = (at, count) => {
        if (resumeAt.includes(`${at} ${count}`)) resume()
        move(at, count)
      }
      const fake = await setUp(t, { pause: { [pausedAt]: paused }, onStep })
      await assert.rejects(fake.create(), new RegExp(`timeout.* \\(at ${step} after`))
      await fake.settled()
      onlyTheStrangerIsLeft(fake)
      assert.deepEqual(
        await fake.backend.survivors(readOwned(fake.backend.directory)),
        []
      )
    })
})

test('the leak check finds a member by its address under an unknown id', async (t) => {
  const fake = await setUp(t)
  const { seeded, remove } = await fake.create()
  await remove()
  fake.tables.User.push({ id: 'unknown', email: seeded.email })
  assert.deepEqual(await fake.backend.survivors(readOwned(fake.backend.directory)), [
    `${TEST} (User)`,
  ])
})
