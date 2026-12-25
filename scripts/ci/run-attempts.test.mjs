import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { newestAttempt } from './run-attempts.mjs'

const CLI = 'scripts/ci/run-attempts.mjs'

function downloads(t, names) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-run-attempts-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  for (const name of names) fs.mkdirSync(path.join(directory, name))
  return directory
}

test('the newest attempt counts, and a longer name is another artifact', (t) => {
  const directory = downloads(t, [
    'shard-1-2',
    'shard-1-10',
    'shard-1-extra-11',
    'shard-2-1',
  ])
  assert.equal(newestAttempt(directory, 'shard-1', '10').attempt, '10')
  assert.equal(newestAttempt(directory, 'shard-1', '3').attempt, '2')
  assert.equal(newestAttempt(directory, 'shard-2', '3').attempt, '1')
  assert.equal(newestAttempt(directory, 'shard-3', '3'), null)
  assert.throws(
    () => newestAttempt(directory, 'shard-1', undefined),
    /run_attempt_required/
  )
})

test('the command moves the newest artifact, and fails when there is none', (t) => {
  const directory = downloads(t, ['shard-1-1', 'shard-1-2'])
  fs.writeFileSync(path.join(directory, 'shard-1-2', 'report.json'), '{}')
  const run = (name) =>
    spawnSync(
      process.execPath,
      [CLI, 'newest', directory, name, path.join(directory, 'picked')],
      { encoding: 'utf8', env: { ...process.env, GITHUB_RUN_ATTEMPT: '2' } }
    )
  assert.equal(run('shard-1').status, 0)
  assert.ok(fs.existsSync(path.join(directory, 'picked', 'report.json')))
  const missing = run('shard-9')
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /::error::No attempt of this run uploaded shard-9/)
})
