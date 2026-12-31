// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fakeBackend } from './fake-backend.mjs'
import { createGuest } from './guest.mjs'

const TEST = 'tests/guest.spec.ts › a visitor (run 1)'
const STRANGER = { id: 'stranger', email: 'stranger@synthetic.test' }

async function setUp(t, options) {
  const fake = await fakeBackend(t, options)
  fake.auth.set('auth-stranger', STRANGER.email)
  fake.tables.User.push(STRANGER)
  const guest = createGuest(fake.backend, TEST, async () => undefined)
  /** What a signup in the app leaves in Auth, and in the database after the finish step. */
  const signUp = (email, { finished = true } = {}) => {
    fake.auth.set('auth-guest', email)
    if (!finished) return
    fake.tables.User.push({ id: 'guest', email, auth_user_id: 'auth-guest' })
    fake.tables.SavedLocation.push({ id: 'a-location', user_id: 'guest' })
  }
  const onlyTheStrangerIsLeft = () => {
    assert.deepEqual([...fake.auth.keys()], ['auth-stranger'])
    assert.deepEqual(fake.tables.User, [STRANGER])
    assert.deepEqual(fake.tables.SavedLocation, [])
  }
  return { ...fake, guest, signUp, onlyTheStrangerIsLeft }
}

test('a new address may ask local Auth for a code before its Auth user exists', async (t) => {
  const { backend, guest } = await setUp(t)
  const email = guest.newAddress()
  const accounts = JSON.parse(
    fs.readFileSync(path.join(backend.directory, 'created-identities.json'), 'utf8')
  )
  assert.deepEqual(accounts, [
    { label: TEST, email, issueMode: 'real-email', pending: true },
  ])
})

for (const [title, options] of [
  ['the account and its rows', { finished: true }],
  ['an address that was verified and never finished', { finished: false }],
])
  test(`removes ${title}`, async (t) => {
    const fake = await setUp(t)
    fake.signUp(fake.guest.newAddress(), options)
    await fake.guest.remove()
    fake.onlyTheStrangerIsLeft()
  })

test('removes the photo of a community draft, which only the post links to', async (t) => {
  const fake = await setUp(t)
  fake.signUp(fake.guest.newAddress())
  fake.tables.LookbookPost.push({
    id: 'a-post',
    user_id: 'guest',
    image_object_path: 'community/a-post/upload.png',
  })
  fake.files.add('community/a-post/upload.png')
  await fake.guest.remove()
  assert.deepEqual([...fake.files], [])
  assert.deepEqual(fake.tables.LookbookPost, [])
  fake.onlyTheStrangerIsLeft()
})

test('finds and removes a second account that differs only in case', async (t) => {
  const fake = await setUp(t)
  const email = fake.guest.newAddress()
  fake.signUp(email)
  fake.tables.User.push({ id: 'twin', email: email.toUpperCase() })
  assert.deepEqual(
    (await fake.guest.accounts(email)).map((account) => account.id),
    ['guest', 'twin']
  )
  await fake.guest.remove()
  fake.onlyTheStrangerIsLeft()
})

test('leaves an account alone that belongs to another Auth user, and says so', async (t) => {
  const fake = await setUp(t)
  const email = fake.guest.newAddress()
  fake.signUp(email)
  const other = { id: 'other', email: email.toUpperCase(), auth_user_id: 'auth-stranger' }
  fake.tables.User.push(other)
  await assert.rejects(
    fake.guest.remove(),
    /member_leak: .*User.*guest_account_not_owned/
  )
  assert.deepEqual(fake.tables.User, [STRANGER, other])
})

test('removes the second address while the lookup of the first never answers', async (t) => {
  const { CLEANUP_REQUEST_MS } = await import('../../scripts/lib/cleanup-fetch.mjs')
  const fake = await setUp(t)
  const first = fake.guest.newAddress()
  fake.signUp(fake.guest.newAddress())
  const real = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (!String(url).includes(encodeURIComponent(first))) return real(url, init)
    return new Promise((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new Error('lookup timeout')))
    )
  })
  const started = Date.now()
  await assert.rejects(fake.guest.remove(), /^Error: lookup timeout$/)
  assert.ok(Date.now() - started < 2 * CLEANUP_REQUEST_MS)
  fake.onlyTheStrangerIsLeft()
})

test('has nothing to remove for an address that never signed up', async (t) => {
  const fake = await setUp(t)
  fake.guest.newAddress()
  await fake.guest.remove()
  fake.onlyTheStrangerIsLeft()
})

test('fails with the name of the test when an account is left', async (t) => {
  const fake = await setUp(t)
  const email = fake.guest.newAddress()
  fake.signUp(email)
  fake.auth.set('auth-second', email)
  // Without the last step of the cleanup, only the first Auth user of the address is deleted.
  fake.backend.removeOwned = async () => undefined
  await assert.rejects(fake.guest.remove(), {
    message: `member_leak: ${TEST} (Auth user)`,
  })
})
