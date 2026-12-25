// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertShareCardCacheEmpty } from './share-card-cache.mjs'

const APP = 'com.couturecast.story68'
const RELEASE = `/data/user/0/${APP}/cache/share-cards`
const check = (listing, release = true) => {
  const asked = []
  const shell = (...args) => {
    asked.push(args.join(' '))
    if (listing instanceof Error) throw listing
    return listing
  }
  assertShareCardCacheEmpty({ shell, appId: APP, release })
  return asked
}

test('a Release cache is read as root and a debuggable one as the app', () => {
  assert.deepEqual(check(`${RELEASE}\n`), [`su 0 find ${RELEASE}`])
  assert.deepEqual(check('cache/share-cards\r\n', false), [
    `run-as ${APP} find cache/share-cards`,
  ])
  // Another file is not a card: the check has only ever been about cc68-*.png.
  assert.doesNotThrow(() => check(`${RELEASE}\n${RELEASE}/notes.txt\n`))
})

test('a card left in the cache fails, wherever it lies below the directory', () => {
  for (const left of ['cc68-abc.png', 'share-1/cc68-abc.png'])
    for (const release of [true, false]) {
      const root = release ? RELEASE : 'cache/share-cards'
      assert.throws(() => check(`${root}\n${root}/${left}\n`, release), {
        message: 'settled_feature_cache_not_cleaned',
      })
    }
})

test('a cache that could not be read never counts as empty', () => {
  // The read failed: adb gave the shell's own status (no su on a Play image, no directory).
  for (const message of ['su: inaccessible or not found', 'No such file or directory'])
    assert.throws(() => check(new Error(message)), { message })
  // The read "passed" without showing the directory it was asked to list.
  for (const listing of [
    '',
    '\n',
    'su: not allowed\n',
    `find: ${RELEASE}: Permission denied\n`,
  ])
    assert.throws(() => check(listing), { message: 'share_card_cache_unreadable' })
  // Part of it could not be read.
  assert.throws(
    () => check(`${RELEASE}\nfind: ${RELEASE}/share-1: Permission denied\n`),
    { message: 'share_card_cache_unreadable' }
  )
})
