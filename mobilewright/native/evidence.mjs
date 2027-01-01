// What a share card left on the phone: the saved picture, the app's cache, and what another app got.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { createHash } from 'node:crypto'
import path from 'node:path'
import { validateShareCardPng } from '@couture/api-client'
import {
  assertCacheListingEmpty,
  cacheListingCommand,
} from '../../scripts/lib/share-card-cache.mjs'
import {
  readSavedCards,
  releaseSavedDigest,
  SAVED_CARDS_FILE,
} from '../../scripts/lib/story68-prepared-card.mjs'
import {
  SHARE_RECEIVER_APK,
  SHARE_RECEIVER_PACKAGE,
} from '../../scripts/lib/story69-share-sheet.mjs'
import { attemptAll } from '../support/attempts.mjs'
import { run } from '../support/os/command.mjs'
import { poll } from '../support/poll.mjs'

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

/**
 * Runs one adb command, resolves with what it printed and throws when it fails. The script stays free
 * to answer the driver, which hangs up on one that is blocked.
 * @typedef {(...args: string[]) => Promise<Buffer>} Adb
 */

/** @param {string} serial @returns {Adb} */
export const adbFor =
  (serial) =>
  (...args) =>
    run('adb', ['-s', serial, ...args], {
      encoding: 'buffer',
      timeout: 60_000,
      maxBuffer: 30 * 1024 * 1024,
    })

/** Every picture in the phone's library, by path. @param {Adb} adb @returns {Promise<string[]>} */
export async function libraryPictures(adb) {
  const query = ['content', 'query', '--uri', LIBRARY, '--projection', '_data']
  const rows = (await adb('shell', ...query)).toString().trim()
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
 * @returns {Promise<string>} the path of the saved picture
 */
export async function verifySavedCard(adb, { before, digest, appId, release }) {
  const added = (await libraryPictures(adb)).filter((file) => !before.includes(file))
  if (!added.length) throw new Error('saved_card_missing')
  if (added.length > 1) throw new Error(`saved_card_not_alone: ${added.length} pictures`)
  const [file] = added
  if (!SAVED_CARD.test(file)) throw new Error('saved_card_unknown_name')
  expectCard('saved_card', await adb('exec-out', 'cat', file), digest)
  const cache = { appId, release }
  const listing = await adb('shell', ...cacheListingCommand(cache))
  assertCacheListingEmpty(listing.toString(), cache)
  return file
}

/** Deletes a picture from the library and from the disk. @param {Adb} adb @param {string} file */
export async function removePicture(adb, file) {
  await adb('shell', `content delete --uri ${LIBRARY} --where "_data='${file}'"`)
  if ((await libraryPictures(adb)).includes(file))
    throw new Error(`picture_not_removed: ${path.basename(file)}`)
}

/**
 * Deletes every picture that was not in the library before. One that stays does not hold back the rest.
 * @param {Adb} adb
 * @param {string[]} before
 */
export async function removeAddedPictures(adb, before) {
  const added = (await libraryPictures(adb)).filter((file) => !before.includes(file))
  const errors = await attemptAll(added.map((file) => () => removePicture(adb, file)))
  if (errors.length) throw new Error(errors.map((error) => error.message).join('; '))
}

/** The test receiver app: the file the environment names, or the one Gradle built here. */
export const receiverApk = () =>
  process.env.MW_SHARE_RECEIVER_APK ??
  path.resolve(import.meta.dirname, '../..', SHARE_RECEIVER_APK)

const inReceiver = (adb, command) =>
  adb('shell', '-T', `run-as ${SHARE_RECEIVER_PACKAGE} sh -c '${command}'`)

/** Removes what the test receiver app got before. @param {Adb} adb */
export async function emptyReceiver(adb) {
  await inReceiver(adb, `rm -f ${RECEIVED}`)
}

/**
 * Waits for the test receiver app to get a file, and checks that it is the card with this hash.
 * @param {Adb} adb
 * @param {string} digest
 * @param {{ timeout?: number }} [options]
 */
export async function verifyReceivedCard(adb, digest, { timeout = 10_000 } = {}) {
  expectCard('receiver', await receivedCard(adb, { timeout }), digest)
}

/** Read the actual PNG for pixel checks on edits made by the native encoder.
 * @param {Adb} adb
 * @returns {Promise<Buffer>}
 */
export async function receivedCard(adb, { timeout = 10_000 } = {}) {
  return poll(
    () => inReceiver(adb, `if [ -s ${RECEIVED} ]; then cat ${RECEIVED}; fi`),
    (received) => received.length > 0,
    { timeout, interval: 250, error: 'receiver_got_nothing' }
  )
}
