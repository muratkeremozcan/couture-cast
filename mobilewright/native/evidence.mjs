// What a share card left on the phone: the saved picture, the app's cache, and what another app got.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { validateShareCardPng } from '@couture/api-client'
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import { assertShareCardCacheEmpty } from '../../scripts/lib/share-card-cache.mjs'
import {
  readSavedCards,
  releaseSavedDigest,
  SAVED_CARDS_FILE,
} from '../../scripts/lib/story68-prepared-card.mjs'
import { SHARE_RECEIVER_PACKAGE } from '../../scripts/lib/story69-share-sheet.mjs'

const LIBRARY = 'content://media/external/images/media'
const SAVED_CARD = /\/cc68-[a-f0-9-]+\.png$/
const RECEIVED = 'cache/received.png'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Throws unless the bytes are a share card with this hash. The error starts with `subject`. */
function expectCard(subject, bytes, digest) {
  try {
    validateShareCardPng(bytes)
  } catch (cause) {
    throw new Error(`${subject}_invalid_png`, { cause })
  }
  if (sha256(bytes) !== digest) throw new Error(`${subject}_digest_mismatch`)
}

/**
 * The hash of the card the app named in its newest Save, as the run's API wrote it down.
 * @param {string} directory the run's private directory
 * @returns {string}
 */
export const approvedCard = (directory) =>
  releaseSavedDigest(readSavedCards(path.join(directory, SAVED_CARDS_FILE)).slice(-1))

/** @typedef {(...args: string[]) => Buffer} Adb runs one adb command and throws when it fails */

/** @param {string} serial @returns {Adb} */
export const adbFor =
  (serial) =>
  (...args) =>
    execFileSync('adb', ['-s', serial, ...args], {
      timeout: 60_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 30 * 1024 * 1024,
    })

/** Every picture in the phone's library, by path. @param {Adb} adb @returns {string[]} */
export function libraryPictures(adb) {
  const rows = adb('shell', 'content', 'query', '--uri', LIBRARY, '--projection', '_data')
    .toString()
    .trim()
  if (rows === 'No result found.') return []
  const paths = [...rows.matchAll(/^Row: \d+ _data=(.+?)\r?$/gm)].map(([, file]) => file)
  if (paths.length !== rows.split('\n').length) throw new Error('library_unreadable')
  return paths
}

/**
 * Checks what one Save left: one new picture in the library, which is the card with this hash, and
 * no card in the app's cache.
 * @param {Adb} adb
 * @param {{ before: string[], digest: string, appId: string, release: boolean }} expected `before`
 *   is the library before the Save, and `release` says how the cache can be read.
 * @returns {string} the path of the saved picture
 */
export function verifySavedCard(adb, { before, digest, appId, release }) {
  const added = libraryPictures(adb).filter((file) => !before.includes(file))
  if (!added.length) throw new Error('saved_card_missing')
  if (added.length > 1) throw new Error(`saved_card_not_alone: ${added.length} pictures`)
  const [file] = added
  if (!SAVED_CARD.test(file)) throw new Error('saved_card_unknown_name')
  expectCard('saved_card', adb('exec-out', 'cat', file), digest)
  assertShareCardCacheEmpty({
    shell: (...args) => adb('shell', ...args).toString(),
    appId,
    release,
  })
  return file
}

/** Deletes a picture from the library and from the disk. @param {Adb} adb @param {string} file */
export function removePicture(adb, file) {
  adb('shell', `content delete --uri ${LIBRARY} --where "_data='${file}'"`)
  if (libraryPictures(adb).includes(file)) throw new Error('picture_not_removed')
}

const inReceiver = (adb, command) =>
  adb('shell', '-T', `run-as ${SHARE_RECEIVER_PACKAGE} sh -c '${command}'`)

/** Removes what the test receiver app got before. @param {Adb} adb */
export function emptyReceiver(adb) {
  inReceiver(adb, `rm -f ${RECEIVED}`)
}

/**
 * Waits for the test receiver app to get a file, and checks that it is the card with this hash.
 * @param {Adb} adb
 * @param {string} digest
 * @param {{ timeout?: number }} [options]
 */
export async function verifyReceivedCard(adb, digest, { timeout = 10_000 } = {}) {
  const bytes = await recurse(
    async () => inReceiver(adb, `if [ -s ${RECEIVED} ]; then cat ${RECEIVED}; fi`),
    (received) => received.length > 0,
    { timeout, interval: 250, log: false, error: 'receiver_got_nothing' }
  ).catch((error) => {
    // A failed read keeps its own error, which `recurse` wraps.
    throw error.originalError ?? error
  })
  expectCard('receiver', bytes, digest)
}
