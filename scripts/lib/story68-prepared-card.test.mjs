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
  recordPreparedCards,
  releaseApprovedDigest,
} from './story68-prepared-card.mjs'

const FIRST = 'a'.repeat(64)
const SECOND = 'b'.repeat(64)

test('the owned API records the last card it prepared, and the reply stays as it was', async (t) => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'prepared-card-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const file = path.join(area, 'card.json')
  t.after(recordPreparedCards({ file }))
  let reply
  const server = http.createServer((_request, response) => {
    response.statusCode = reply.status
    response.end(reply.body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const send = async (status, body, { method = 'POST', route = PREPARE_ROUTE } = {}) => {
    reply = { status, body: JSON.stringify(body) }
    const url = `http://127.0.0.1:${server.address().port}${route}`
    assert.equal(await (await fetch(url, { method })).text(), reply.body)
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).sha256 : null
  }
  const card = (sha256) => ({ data: { sha256 } })
  assert.equal(await send(200, card(FIRST), { route: '/api/v1/other' }), null)
  assert.equal(await send(200, card(FIRST), { method: 'GET' }), null)
  assert.equal(await send(409, card(FIRST)), null)
  assert.equal(await send(200, card('not-a-digest')), null)
  assert.equal(await send(201, card(FIRST)), FIRST)
  assert.equal(await send(200, card(SECOND)), SECOND)
})

test('a Release preview is approved only once it is loaded and its card was recorded', () => {
  const loaded = '{"resource-id":"share-card-preview-loaded"}'
  const record = () => ({ sha256: FIRST })
  assert.equal(releaseApprovedDigest(loaded, record), FIRST)
  assert.equal(releaseApprovedDigest('"share-card-preview"', record), undefined)
  // A fixture build names its own card and never takes the recorded one.
  assert.equal(
    releaseApprovedDigest(`"share-card-preview-loaded-${SECOND}"`, record),
    undefined
  )
  assert.equal(
    releaseApprovedDigest(loaded, () => ({})),
    undefined
  )
})
