// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  PREPARE_ROUTE,
  readSavedCards,
  recordSavedCards,
  releasePreviewLoaded,
  releaseSavedDigest,
} from './story68-prepared-card.mjs'

const SHOWN = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const outfit = { kind: 'outfit', recommendationId: 'fixture' }
const post = { kind: 'community_post', postId: 'fixture' }

test('the owned API records which card a Save names, and passes request and reply on untouched', async (t) => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-card-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const file = path.join(area, 'cards.json')
  t.after(recordSavedCards({ file }))
  let reply
  let received
  const server = http.createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      received = Buffer.concat(chunks).toString('utf8')
      response.statusCode = reply.status
      response.end(reply.body)
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const send = async (input, sha256, { status = 200, route = PREPARE_ROUTE } = {}) => {
    reply = { status, body: JSON.stringify({ data: { sha256 } }) }
    const body = JSON.stringify(input)
    const url = `http://127.0.0.1:${server.address().port}${route}`
    const response = await fetch(url, { method: 'POST', body })
    assert.equal(await response.text(), reply.body)
    assert.equal(received, body)
    return readSavedCards(file)
  }
  const save = { source: outfit, purpose: 'save', expectedSha256: SHOWN }
  // A preview says what the API made, never what the app went on to show.
  assert.deepEqual(await send({ source: outfit, purpose: 'preview' }, OTHER), [])
  assert.deepEqual(await send({ ...save, purpose: 'share' }, SHOWN), [])
  assert.deepEqual(await send(save, SHOWN, { route: '/api/v1/other' }), [])
  assert.deepEqual(await send(save, SHOWN, { status: 409 }), [])
  // The API would refuse this one itself; a record needs both sides to name one card.
  assert.deepEqual(await send(save, OTHER), [])
  const shown = { kind: 'outfit', sha256: SHOWN }
  assert.deepEqual(await send(save, SHOWN), [shown])
  assert.deepEqual(await send(save, SHOWN), [shown, shown])
})

test('a Release save is proven only against the one card the app said it was showing', () => {
  const card = (sha256, kind = 'outfit') => ({ kind, sha256 })
  assert.equal(releaseSavedDigest([card(SHOWN)]), SHOWN)
  assert.equal(releaseSavedDigest([card(SHOWN), card(SHOWN)]), SHOWN)
  for (const [why, cards] of [
    ['no Save reached the API', []],
    ['two cards were saved', [card(SHOWN), card(OTHER)]],
    // Face covers are drawn on the device: the app shows an edited card and names the original.
    ['a community card can be edited unseen', [card(SHOWN, post.kind)]],
  ])
    assert.throws(
      () => releaseSavedDigest(cards),
      { message: 'release_card_identity_unknown' },
      why
    )
})

test('a Release preview counts as loaded only under its plain id', () => {
  assert.equal(releasePreviewLoaded('{"resource-id":"share-card-preview-loaded"}'), true)
  assert.equal(releasePreviewLoaded('"share-card-preview"'), false)
  assert.equal(releasePreviewLoaded(`"share-card-preview-loaded-${SHOWN}"`), false)
})
