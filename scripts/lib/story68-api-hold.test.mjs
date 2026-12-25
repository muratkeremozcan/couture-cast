// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  HOLD_SIGNAL,
  RELEASE_SIGNAL,
  SESSION_CHECK,
  installApiHold,
} from './story68-api-hold.mjs'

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
  return { signals, served, port, read }
}

test('a hold answers the session check alone and leaves every other request hanging', async (t) => {
  const { signals, served, port, read } = await heldServer(t)
  assert.equal(await read('/api/v1/ritual'), 'answered')
  signals.emit(HOLD_SIGNAL)
  served.length = 0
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
  const { signals, served, read } = await heldServer(t)
  signals.emit(HOLD_SIGNAL)
  signals.emit(HOLD_SIGNAL)
  await assert.rejects(read('/api/v1/ritual', { signal: AbortSignal.timeout(100) }))
  await sleep(50)
  signals.emit(RELEASE_SIGNAL)
  signals.emit(RELEASE_SIGNAL)
  assert.deepEqual(served, [])
  assert.equal(await read('/api/v1/ritual'), 'answered')
})
