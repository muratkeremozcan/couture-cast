import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./cleanup.mjs', import.meta.url))
const email = (digit) =>
  `story65-real-${digit.repeat(8)}-0000-0000-0000-000000000000@synthetic.test`
const uuid = (digit) => `${digit.repeat(8)}-0000-4000-8000-000000000000`

/** Runs the cleanup of one run against a fake Supabase and Docker. No database listens. */
async function cleanUp(t, answer) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-cleanup-'))
  const requests = []
  const server = createServer((req, res) => {
    const line = `${req.method} ${req.url}`
    requests.push(line)
    const status = answer(line)
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(status < 400 ? {} : { message: `refused ${status}` }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    fs.rmSync(directory, { recursive: true })
  })
  const write = (name, value) =>
    fs.writeFileSync(path.join(directory, name), JSON.stringify(value))
  write('resources.json', {
    owner: 'cc68-impl',
    database: `tea_community_${'a'.repeat(32)}`,
    redisContainer: 'cc68-runtime-redis-0123abcd',
    createdIdentities: [{ appUserId: 'cc68-native-1' }],
    storageObjects: [
      { bucket: 'wardrobe-images', objectPath: 'wardrobe/cc68-native-1/a1.png' },
    ],
  })
  write('owned-env.json', {
    SUPABASE_URL: `http://127.0.0.1:${server.address().port}`,
    SUPABASE_SERVICE_ROLE_KEY: 'service',
  })
  write('created-identities.json', [
    { email: email('1'), authUserId: uuid('1') },
    { email: email('2'), authUserId: uuid('2') },
  ])
  fs.writeFileSync(
    path.join(directory, 'docker'),
    `#!/bin/sh\necho "$@" > "${directory}/docker.log"\n`,
    { mode: 0o755 }
  )
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env,
      PATH: `${directory}${path.delimiter}${process.env.PATH}`,
      CC68_HARNESS_DIR: directory,
      // Port 1 refuses, so the drop of the database is the last step and fails.
      SUPABASE_DB_PORT: '1',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let output = ''
  child.stderr.on('data', (data) => (output += data))
  await once(child, 'close')
  return {
    requests,
    output,
    docker: fs.readFileSync(path.join(directory, 'docker.log'), 'utf8').trim(),
    resources: JSON.parse(fs.readFileSync(path.join(directory, 'resources.json'))),
  }
}

const deleted = (requests) =>
  requests.filter((line) => line.startsWith('DELETE /auth/v1/admin/users/'))

test('a storage error stops none of the other steps, and the run stays not cleaned', async (t) => {
  const { requests, output, docker, resources } = await cleanUp(t, (line) =>
    line.includes('/storage/') ? 500 : 200
  )
  assert.equal(deleted(requests).length, 2)
  assert.equal(docker, 'rm -f cc68-runtime-redis-0123abcd')
  assert.match(output, /refused 500/)
  assert.match(output, /ECONNREFUSED/, 'the database was tried as well')
  assert.equal(resources.cleanedAt, undefined)
})

test('an Auth user that is already gone counts as removed', async (t) => {
  const { requests, output } = await cleanUp(t, (line) =>
    line.includes(uuid('1')) ? 404 : 200
  )
  assert.equal(deleted(requests).length, 2)
  assert.doesNotMatch(output, /refused/)
})
