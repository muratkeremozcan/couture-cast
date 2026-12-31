// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { afterEach, describe, test } from 'node:test'
import { SHARE_RECEIVER_APK } from '../../scripts/lib/story69-share-sheet.mjs'
import {
  approvedCard,
  libraryPictures,
  receiverApk,
  removeAddedPictures,
  removePicture,
  verifyReceivedCard,
  verifySavedCard,
} from './evidence.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, sum])
}

/** A share card as the API sends it, with one byte of its picture chosen. */
function card(byte = 1) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1080, 0)
  header.writeUInt32BE(1350, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', Buffer.from([0x78, 0x9c, byte, 0, 1])),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const appId = 'com.couturecast.story68'
const CACHE = `/data/user/0/${appId}/cache/share-cards`
const OLD = '/storage/emulated/0/Pictures/cc68-0000.png'
const NEW = '/storage/emulated/0/Pictures/cc68-1111.png'

/** adb on a phone with these pictures, cached files and received file. */
function phone({ pictures = {}, cached = [], received = Buffer.alloc(0) } = {}) {
  const run = (...args) => {
    const command = args.join(' ')
    if (command.includes('content query')) {
      const rows = Object.keys(pictures).map((file, at) => `Row: ${at} _data=${file}`)
      return Buffer.from(rows.join('\n') || 'No result found.')
    }
    if (command.includes('content delete')) {
      delete pictures[/_data='(.+)'/.exec(command)[1]]
      return Buffer.alloc(0)
    }
    if (command.startsWith('exec-out cat ')) return pictures[args.at(-1)]
    if (command === `shell su 0 find ${CACHE}`)
      return Buffer.from([CACHE, ...cached].join('\n'))
    if (command.includes('cat cache/received.png')) return received
    throw new Error(`unexpected adb command: ${command}`)
  }
  return Object.assign(async (...args) => run(...args), { sync: run })
}

const saved = (state, expected = {}) =>
  verifySavedCard(phone(state), {
    before: [OLD],
    digest: sha256(card()),
    appId,
    release: true,
    ...expected,
  })

describe('a saved share card', () => {
  test('is the one new picture, has the approved bytes, and leaves the cache empty', async () => {
    assert.equal(await saved({ pictures: { [OLD]: card(9), [NEW]: card() } }), NEW)
  })

  for (const [name, state, error] of [
    ['no new picture', { pictures: { [OLD]: card() } }, /^Error: saved_card_missing$/],
    [
      'a changed picture byte',
      { pictures: { [NEW]: card(2) } },
      /^Error: saved_card_digest_mismatch$/,
    ],
    [
      'a second new picture',
      {
        pictures: { [NEW]: card(), '/storage/emulated/0/Pictures/cc68-2222.png': card() },
      },
      /^Error: saved_card_not_alone: 2 pictures$/,
    ],
    [
      'a second new picture under any other name',
      { pictures: { [NEW]: card(), '/storage/emulated/0/DCIM/copy.jpg': card() } },
      /^Error: saved_card_not_alone: 2 pictures$/,
    ],
    [
      'a new picture that is not a card of the app',
      { pictures: { '/storage/emulated/0/DCIM/other.png': card() } },
      /^Error: saved_card_unknown_name$/,
    ],
    [
      'a picture that was cut off',
      { pictures: { [NEW]: card().subarray(0, -4) } },
      /^Error: saved_card_invalid_png$/,
    ],
    [
      'a card left in the cache of the app',
      { pictures: { [NEW]: card() }, cached: [`${CACHE}/cc68-1111.png`] },
      /^Error: settled_feature_cache_not_cleaned$/,
    ],
  ])
    test(`fails on ${name}`, async () => {
      await assert.rejects(saved(state), error)
    })
})

describe('the picture library', () => {
  test('reads an empty library, and refuses an answer it does not know', async () => {
    assert.deepEqual(await libraryPictures(phone()), [])
    await assert.rejects(
      libraryPictures(async () => Buffer.from('Error while accessing provider:media')),
      /library_unreadable/
    )
  })

  test('deletes one picture, and fails when it stays', async () => {
    const pictures = { [OLD]: card(), [NEW]: card() }
    await removePicture(phone({ pictures }), NEW)
    assert.deepEqual(Object.keys(pictures), [OLD])
    const readOnly = phone({ pictures })
    await assert.rejects(
      removePicture(
        async (...args) =>
          args.join(' ').includes('delete') ? Buffer.alloc(0) : readOnly(...args),
        OLD
      ),
      /picture_not_removed/
    )
  })

  test('deletes every added picture, also after one that stays', async () => {
    const stuck = '/storage/emulated/0/Pictures/cc68-2222.png'
    const pictures = { [OLD]: card(), [stuck]: card(), [NEW]: card() }
    const { sync } = phone({ pictures })
    const adb = async (...args) => {
      const command = args.join(' ')
      return command.includes('delete') && command.includes(stuck)
        ? Buffer.alloc(0)
        : sync(...args)
    }
    await assert.rejects(removeAddedPictures(adb, [OLD]), /picture_not_removed/)
    assert.deepEqual(Object.keys(pictures), [OLD, stuck])
  })
})

describe('the test receiver app', () => {
  const given = process.env.MW_SHARE_RECEIVER_APK
  const from = process.cwd()
  afterEach(() => {
    process.chdir(from)
    if (given === undefined) delete process.env.MW_SHARE_RECEIVER_APK
    else process.env.MW_SHARE_RECEIVER_APK = given
  })

  test('is the built file of this checkout, from any folder', () => {
    delete process.env.MW_SHARE_RECEIVER_APK
    process.chdir(os.tmpdir())
    const root = path.resolve(import.meta.dirname, '../..')
    assert.equal(receiverApk(), path.join(root, SHARE_RECEIVER_APK))
  })

  test('is the file the environment names', () => {
    process.env.MW_SHARE_RECEIVER_APK = '/apps/receiver.apk'
    assert.equal(receiverApk(), '/apps/receiver.apk')
  })
})

describe('a card another app received', () => {
  const received = (bytes) =>
    verifyReceivedCard(phone({ received: bytes }), sha256(card()), { timeout: 300 })

  test('has the approved bytes', async () => {
    await received(card())
  })

  test('is waited for', async () => {
    let reads = 0
    await verifyReceivedCard(
      () => (++reads < 3 ? Buffer.alloc(0) : card()),
      sha256(card())
    )
    assert.equal(reads, 3)
  })

  for (const [name, bytes, error] of [
    ['a receiver that got nothing', Buffer.alloc(0), /receiver_got_nothing/],
    ['a changed byte', card(2), /^Error: receiver_digest_mismatch$/],
    ['another file', Buffer.from('text'), /^Error: receiver_invalid_png$/],
  ])
    test(`fails on ${name}`, async () => {
      await assert.rejects(received(bytes), error)
    })

  test('fails on a phone that does not answer, under its own error', async () => {
    const adb = () => {
      throw new Error('device offline')
    }
    await assert.rejects(
      verifyReceivedCard(adb, sha256(card()), { timeout: 300 }),
      /device offline/
    )
  })
})

test('the approved card is the one of the newest save', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-saves-'))
  t.after(() => fs.rmSync(directory, { recursive: true }))
  assert.throws(() => approvedCard(directory), /release_card_identity_unknown/)
  const saves = ['a', 'b'].map((digit) => ({ kind: 'outfit', sha256: digit.repeat(64) }))
  fs.writeFileSync(path.join(directory, 'saved-share-cards.json'), JSON.stringify(saves))
  assert.equal(approvedCard(directory), 'b'.repeat(64))
})
