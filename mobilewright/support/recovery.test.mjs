// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { beginRun, endRun, recoverRuns } from './recovery.mjs'

const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

function setUp(t) {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-runs-'))
  t.after(() => fs.rmSync(output, { recursive: true }))
  const make = (name) => {
    const directory = path.join(output, `private-${name}`)
    fs.mkdirSync(directory)
    return directory
  }
  const dead = (name) => {
    const directory = make(name)
    fs.writeFileSync(path.join(directory, 'run.json'), JSON.stringify({ pid: deadPid() }))
    return directory
  }
  const removed = []
  const remove = async (directory) => void removed.push(directory)
  return { output, make, dead, removed, remove }
}

test('removes what a killed run left, once', async (t) => {
  const { output, dead, removed, remove } = setUp(t)
  const directory = dead('killed')
  assert.deepEqual(await recoverRuns(output, remove), { removed: 1, left: [] })
  assert.deepEqual(await recoverRuns(output, remove), { removed: 0, left: [] })
  assert.deepEqual(removed, [directory])
})

test('leaves a live run, a finished run and an unknown folder alone', async (t) => {
  const { output, make, removed, remove } = setUp(t)
  beginRun(make('live'))
  endRun(make('finished'))
  make('unknown')
  await recoverRuns(output, remove)
  assert.deepEqual(removed, [])
})

test('keeps a run it could not remove for the next one, and still removes the others', async (t) => {
  const { output, dead, removed } = setUp(t)
  const stuck = dead('a-stuck')
  const other = dead('b-other')
  const remove = async (directory) => {
    if (directory === stuck) throw new Error('not_removed: a test (Auth user)')
    removed.push(directory)
  }
  assert.deepEqual(await recoverRuns(output, remove), {
    removed: 1,
    left: ['not_removed: a test (Auth user)'],
  })
  assert.deepEqual(removed, [other])
  // This process claimed it. Once it has ended, the run counts as dead again.
  fs.writeFileSync(path.join(stuck, 'run.json'), JSON.stringify({ pid: deadPid() }))
  const again = []
  await recoverRuns(output, async (directory) => void again.push(directory))
  assert.deepEqual(again, [stuck])
})
