// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  HOLD_SIGNAL,
  RELEASE_SIGNAL,
  SESSION_CHECK,
  holdConfirmed,
  installApiHold,
} from './story68-api-hold.mjs'

/** Waits until `done()` holds, and fails naming `what` when it never does. */
async function until(done, what) {
  const deadline = performance.now() + 5_000
  while (!done()) {
    assert.ok(performance.now() < deadline, `timed out after 5 s waiting for ${what}`)
    await sleep(5)
  }
}

async function heldServer(t) {
  const signals = new EventEmitter()
  t.after(installApiHold({ signals }))
  const served = []
  const server = http.createServer((request, response) => {
    served.push(request.url)
    response.end('answered')
  })
  server.on('upgrade', (request, socket) => {
    served.push(`upgrade ${request.url}`)
    socket.end()
  })
  // Seen ahead of the hold, which keeps a held request from every listener.
  const arrived = []
  const emit = server.emit
  server.emit = function (event, ...args) {
    if (event === 'request' || event === 'upgrade') arrived.push(args[0])
    return emit.call(this, event, ...args)
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address()
  const read = (path, init) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      headers: { connection: 'close' },
    }).then((response) => response.text())
  return { signals, served, arrived, port, read }
}

test('a hold answers the session check alone and leaves every other request hanging', async (t) => {
  const { signals, served, arrived, port, read } = await heldServer(t)
  assert.equal(await read('/api/v1/ritual'), 'answered')
  signals.emit(HOLD_SIGNAL)
  served.length = 0
  arrived.length = 0
  const pending = [
    '/api/v1/ritual',
    '/api/v1/wardrobe/garments',
    `${SESSION_CHECK}/sessions`,
    `/api/v1/ritual?next=${SESSION_CHECK}`,
  ].map((path) => read(path))
  const write = read(SESSION_CHECK, { method: 'POST' })
  const socket = net.connect(port, '127.0.0.1')
  socket.write(
    'GET /api/realtime HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'
  )
  t.after(() => socket.destroy())
  await until(() => arrived.length === 6, 'the six held requests to arrive')
  assert.equal(await read(`${SESSION_CHECK}?fresh=1`), 'answered')
  const first = await Promise.race([...pending, write, sleep(300, 'hanging')])
  assert.equal(first, 'hanging')
  assert.deepEqual(served, [`${SESSION_CHECK}?fresh=1`])
  // The release answers what is still connected.
  signals.emit(RELEASE_SIGNAL)
  assert.deepEqual(
    await Promise.all([...pending, write]),
    Array.from({ length: 5 }, () => 'answered')
  )
  assert.ok(served.includes('upgrade /api/realtime'))
})

test('a request the app gave up on is not served at the release', async (t) => {
  const { signals, served, arrived, read } = await heldServer(t)
  signals.emit(HOLD_SIGNAL)
  signals.emit(HOLD_SIGNAL)
  const app = new AbortController()
  const abandoned = assert.rejects(read('/api/v1/ritual', { signal: app.signal }))
  await until(() => arrived.length === 1, 'the held request to arrive')
  app.abort()
  await abandoned
  await until(() => arrived[0].socket.destroyed, 'the abandoned connection to close')
  signals.emit(RELEASE_SIGNAL)
  signals.emit(RELEASE_SIGNAL)
  assert.deepEqual(served, [])
  assert.equal(await read('/api/v1/ritual'), 'answered')
})

// Review of PR 370: the runner took a delivered signal for a hold in force. A ritual request the
// API was already answering then reached Home live, and passed as an offline read.
test('the hold is confirmed only after every answer already under way has left', async (t) => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'api-hold-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const file = path.join(area, 'hold.json')
  const signals = new EventEmitter()
  t.after(installApiHold({ signals, file }))
  const answers = new Map()
  const server = http.createServer((request, response) =>
    answers.set(request.url, response)
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const read = (route, init) =>
    fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      ...init,
      headers: { connection: 'close' },
    }).then((response) => response.text())
  const reached = (route) => until(() => answers.has(route), `${route} to arrive`)
  const app = new AbortController()
  const ritual = read('/api/v1/ritual')
  const abandoned = assert.rejects(
    read('/api/v1/wardrobe/garments', { signal: app.signal })
  )
  await reached('/api/v1/ritual')
  await reached('/api/v1/wardrobe/garments')
  assert.equal(holdConfirmed(file), false)
  signals.emit(HOLD_SIGNAL)
  // The session check stays live during a hold and never keeps it from being confirmed.
  const session = read(SESSION_CHECK)
  await reached(SESSION_CHECK)
  assert.equal(holdConfirmed(file), false, 'two answers are still under way')
  answers.get('/api/v1/ritual').end('live')
  assert.equal(await ritual, 'live')
  assert.equal(holdConfirmed(file), false, 'one answer is still under way')
  app.abort()
  await abandoned
  await until(() => holdConfirmed(file), 'the hold to be confirmed')
  answers.get(SESSION_CHECK).end('member')
  assert.equal(await session, 'member')
  signals.emit(RELEASE_SIGNAL)
  assert.equal(holdConfirmed(file), false, 'a release withdraws the confirmation')
  signals.emit(HOLD_SIGNAL)
  assert.equal(holdConfirmed(file), true, 'an idle API confirms at once')
})
