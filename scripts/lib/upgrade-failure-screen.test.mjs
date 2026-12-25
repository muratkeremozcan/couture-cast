// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { upgradeFailureScreen } from './upgrade-failure-screen.mjs'

test('the newest hierarchy of the observation names its known ids and nothing else', (t) => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-failure-screen-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const save = (flow, savedAt, body) => {
    const directory = path.join(area, flow, '.maestro/tests/run/flow/screen-hierarchy')
    fs.mkdirSync(directory, { recursive: true })
    const file = path.join(directory, 'step-001-assert.json')
    fs.writeFileSync(file, body)
    fs.utimesSync(file, savedAt / 1000, savedAt / 1000)
  }
  const screenOf = (id) =>
    JSON.stringify({
      attributes: { 'resource-id': id, text: 'member@example.test' },
      children: [{ attributes: { 'resource-id': 'account-private-id' } }],
    })
  const read = (since) =>
    upgradeFailureScreen({
      directories: [path.join(area, 'maestro'), path.join(area, 'absent'), area],
      since,
      appRunning: true,
      load1: 12.6,
    })
  save('maestro/1-session', 1_000_000, screenOf('tab-home'))
  assert.equal(read(2_000_000).screen, null, 'an earlier flow is not this failure')
  save('maestro-ios-2', 3_000_000, screenOf('notification-settings-screen'))
  assert.deepEqual(read(2_000_000), {
    screen: { nodeCount: 2, ids: ['notification-settings-screen'], controls: [] },
    appRunning: true,
    hostLoad1: 13,
  })
  save('maestro-ios-3', 4_000_000, 'not json')
  assert.deepEqual(read(2_000_000), { screen: null, appRunning: true, hostLoad1: 13 })
})
