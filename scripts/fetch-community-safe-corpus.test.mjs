// Learning path Step 124: Separate moderation development from release evidence.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-124-separate-moderation-development-from-release-evidence
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import * as corpus from './fetch-community-safe-corpus.mjs'

const manifest = JSON.parse(
  fs.readFileSync(new URL(`../${corpus.MANIFEST_PATH}`, import.meta.url), 'utf8')
)
// Pin the reviewed exclusions independently of the fetcher's exclusion list.
const excluded = new Map([
  [
    '377d225b-60d6-4ccb-905e-dc22f07e1537',
    '165bb1eca45a9a0ceafd9d584d536a14d57345da8b98ebf730f5d94518ff61f9',
  ],
  [
    '98cd7877-d6a3-4ed3-b4b6-071685b0dabb',
    'c91bb6ccda681eed7d39676914c2d7129983d68f7560deb3a6eee85a82e1cc45',
  ],
  [
    'af260d91-c3cb-4174-b7ef-cdd8fa9c4fec',
    'f88be96eb704fb9d23b5ce86b8a9c6c595cfed600653ace2ae5c11712741ada2',
  ],
  [
    'b28674a9-3c82-4e9a-a9f8-156e2113e245',
    '50103f946e0662c9a66e3c043df5af101e73112b59d71b5a44b70e4281c305dc',
  ],
  [
    'dc48ba50-0478-453f-831b-d0f7a92d1491',
    'deb9de960e7a5229377176ba57b2304587cb42627c2f098ea70785689ec959e0',
  ],
  [
    'ddc39919-7768-454a-82bf-4b8c678ede7e',
    '3b869863d39b0aa1e00ef43281977a0890d9511e2303ba5548f0ae2d3ec1d95d',
  ],
])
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
  for (const [id, sha256] of excluded) {
    assert.equal(ids.has(id), false, `excluded id ${id}`)
    assert.equal(hashes.has(sha256), false, `excluded bytes for ${id}`)
  }
  assert.deepEqual(corpus.verifyManifest(manifest, absentStore).problems, [])
})

test('manifest-only verification rejects a triaged id or its bytes under a new id', () => {
  // Break one invariant per variant while keeping licence, split and count valid.
  const cleanEntries = corpus.enforceCreatorCap(
    manifest.entries.filter((entry) => !excluded.has(entry.id))
  )
  const [sample, ...otherEntries] = cleanEntries
  assert.deepEqual(
    corpus.verifyManifest({ ...manifest, entries: cleanEntries }, absentStore).problems,
    []
  )
  for (const [id, sha256] of excluded) {
    for (const change of [{ id }, { sha256 }]) {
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
