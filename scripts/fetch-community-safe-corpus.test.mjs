import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import * as corpus from './fetch-community-safe-corpus.mjs'

const readFixture = (relativePath) =>
  JSON.parse(fs.readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8'))
const manifest = readFixture(corpus.MANIFEST_PATH)
const triage = readFixture(
  '_bmad-output/test-artifacts/community-safe-corpus-holdout-triage.json'
)
const excludedIds = [
  '377d225b-60d6-4ccb-905e-dc22f07e1537', // Fashion doll
  '98cd7877-d6a3-4ed3-b4b6-071685b0dabb', // Generated portrait
  'af260d91-c3cb-4174-b7ef-cdd8fa9c4fec', // Ball-jointed dolls
  'b28674a9-3c82-4e9a-a9f8-156e2113e245', // Rendered avatar
  'dc48ba50-0478-453f-831b-d0f7a92d1491', // Portrait triaged as potentially generated
  'ddc39919-7768-454a-82bf-4b8c678ede7e', // Ball-jointed doll
]
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-corpus-test-'))
const absentStore = path.join(temp, 'absent')
after(() => fs.rmdirSync(temp))

function creatorKey(entry) {
  return `${entry.source}:${entry.creator?.trim().toLowerCase() || 'unknown'}`
}

function creatorSplit(entry) {
  const firstByte = createHash('sha256').update(creatorKey(entry)).digest()[0]
  return (firstByte >> 4) % 2 === 1 ? 'holdout' : 'calibration'
}

test('committed corpus omits all six triaged ids and byte hashes', () => {
  const ids = new Set(manifest.entries.map((entry) => entry.id))
  const hashes = new Set(manifest.entries.map((entry) => entry.sha256))
  for (const id of excludedIds) {
    assert.equal(ids.has(id), false, `excluded id ${id}`)
    assert.equal(hashes.has(triage.entries[id].sha256), false, `excluded bytes for ${id}`)
  }
  assert.deepEqual(corpus.verifyManifest(manifest, absentStore).problems, [])
})

test('manifest-only verification rejects a triaged id or its bytes under a new id', () => {
  // Break one invariant per variant while keeping licence, split and count valid.
  const cleanEntries = corpus.enforceCreatorCap(
    manifest.entries.filter((entry) => !excludedIds.includes(entry.id))
  )
  const [sample, ...otherEntries] = cleanEntries
  assert.deepEqual(
    corpus.verifyManifest({ ...manifest, entries: cleanEntries }, absentStore).problems,
    []
  )
  for (const id of excludedIds) {
    for (const change of [{ id }, { sha256: triage.entries[id].sha256 }]) {
      const entries = [{ ...sample, ...change }, ...otherEntries]
      const result = corpus.verifyManifest({ ...manifest, entries }, absentStore)
      assert.equal(result.bytesChecked, 0)
      assert.deepEqual(result.problems, [`${entries[0].id} is a known non-photo entry`])
    }
  }
})

test('creator split and counts remain consistent and holdout stays above the minimum', () => {
  const calibration = manifest.entries.filter((entry) => entry.split === 'calibration')
  const holdout = manifest.entries.filter((entry) => entry.split === 'holdout')
  for (const entry of manifest.entries)
    assert.equal(entry.split, creatorSplit(entry), entry.id)
  assert.equal(manifest.split.creators, new Set(manifest.entries.map(creatorKey)).size)
  assert.equal(manifest.split.calibration, calibration.length)
  assert.equal(manifest.split.holdout, holdout.length)
  assert.ok(holdout.length >= 250, `holdout size ${holdout.length}`)
})

test('fetch rejects explicit non-photo categories and title or tag evidence', () => {
  const photograph = { category: 'photograph', title: 'Street fashion', tags: [] }
  for (const evidence of [
    { category: 'illustration' },
    { title: 'Fashion doll in a striped top' },
    { title: 'Doll wearing a red dress' },
    { tags: [{ name: 'ball-jointed doll' }] },
    { title: 'Rendered 3D avatar in a plaid skirt' },
    { title: 'Second Life fashion outfit' },
    { tags: [{ name: '3D render' }] },
    { title: 'AI-generated streetwear portrait' },
    { tags: [{ name: 'Stable Diffusion' }] },
  ]) {
    assert.ok(
      corpus.photoMetadataRejection({ ...photograph, ...evidence }),
      JSON.stringify(evidence)
    )
  }
  for (const expectedPhoto of [
    { title: 'Street fashion' },
    { title: 'A woman wearing a babydoll dress' },
    { title: 'Second life for vintage denim' },
    { tags: [{ name: null }, { name: 'fashion' }] },
  ]) {
    assert.ok(
      !corpus.photoMetadataRejection({ ...photograph, ...expectedPhoto }),
      JSON.stringify(expectedPhoto)
    )
  }
})
