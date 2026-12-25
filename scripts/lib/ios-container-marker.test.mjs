import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { iosContainerFate, markIosContainer } from './ios-container-marker.mjs'

function containers(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-container-marker-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const create = (name) => {
    const directory = path.join(root, name)
    fs.mkdirSync(path.join(directory, 'Documents'), { recursive: true })
    return directory
  }
  return { root, create }
}
const markerOf = (directory) =>
  path.join(directory, 'Documents', fs.readdirSync(path.join(directory, 'Documents'))[0])

test('data that stays is retained, under the same path or a new one', (t) => {
  const { root, create } = containers(t)
  const before = create('one')
  const marked = markIosContainer(`${before}\n`)
  assert.deepEqual(iosContainerFate(marked, `${before}\n`), {
    fate: 'retained',
    moved: false,
  })
  const after = path.join(root, 'two')
  fs.renameSync(before, after)
  assert.deepEqual(iosContainerFate(marked, after), { fate: 'retained', moved: true })
})

test('lost data is never retained, whatever the path says', (t) => {
  const { create } = containers(t)
  const before = create('one')
  const marked = markIosContainer(before)
  assert.equal(iosContainerFate(marked, create('two')).fate, 'replaced')
  // The path alone would have called this retained.
  fs.rmSync(markerOf(before))
  assert.deepEqual(iosContainerFate(marked, before), { fate: 'cleared', moved: false })
  assert.equal(iosContainerFate(marked, '').fate, 'missing')
  assert.equal(iosContainerFate(marked, `${before}-gone`).fate, 'missing')
  assert.equal(iosContainerFate(undefined, before).fate, 'missing')
})

test('another marker, such as one from an earlier install, is not this one', (t) => {
  const { create } = containers(t)
  const before = create('one')
  const first = markIosContainer(before)
  const second = markIosContainer(before)
  assert.notEqual(first.token, second.token)
  assert.equal(iosContainerFate(first, before).fate, 'changed')
  fs.writeFileSync(markerOf(before), second.token.slice(1))
  assert.equal(iosContainerFate(second, before).fate, 'changed')
})

test('an app with no data container cannot be marked', () => {
  for (const missing of ['', undefined, 'relative/path', '/no/such/container'])
    assert.throws(() => markIosContainer(missing), /ios_data_container_missing/)
})
