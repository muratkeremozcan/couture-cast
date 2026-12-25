import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { closedOpenScreen, openFailure } from './story65-open-failure.mjs'

const node = (attributes, children = []) => ({ attributes, children })

test('a screen is reduced to the known ids and controls', () => {
  const screen = closedOpenScreen(
    node({}, [
      node({ 'resource-id': 'app-root-mounted' }),
      node({ 'resource-id': 'account-private-id', text: 'member@example.test' }),
      node({ accessibilityText: 'Open in “CoutureCast Story65”?' }, [
        node({ text: 'Cancel' }),
        node({ text: 'Open' }),
      ]),
    ])
  )
  assert.deepEqual(screen, {
    nodeCount: 6,
    ids: ['app-root-mounted'],
    controls: ['cancel', 'open', 'open-in-alert'],
  })
  assert.doesNotMatch(JSON.stringify(screen), /private|member|Story65/)
  assert.deepEqual(closedOpenScreen(null), { nodeCount: 0, ids: [], controls: [] })
})

test('a failed open names its failed command, screen, process and host load', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'story65-open-failure-'))
  t.after(() => fs.rmSync(output, { recursive: true, force: true }))
  const record = () =>
    openFailure({
      flow: 'maestro/story65/open-app.yaml',
      label: 'open-dev-client-1',
      status: 1,
      output,
      appRunning: true,
      load1: 573.35,
    })
  assert.equal(record().screen, null)
  const screens = path.join(output, 'open-app', 'screen-hierarchy')
  fs.mkdirSync(screens, { recursive: true })
  fs.writeFileSync(path.join(screens, 'step-001-a.json'), 'not json')
  assert.equal(record().screen, null)
  fs.writeFileSync(
    path.join(screens, 'step-002-b.json'),
    JSON.stringify(node({}, [node({ text: 'Bundling 40%' })]))
  )
  fs.writeFileSync(
    path.join(output, 'open-app', 'commands.json'),
    JSON.stringify([
      {
        command: {
          assertConditionCommand: { condition: { visible: { idRegex: 'tab-home' } } },
        },
        metadata: { status: 'FAILED', duration: 30000, depth: 1 },
      },
    ])
  )
  const failure = record()
  assert.deepEqual(failure.screen, { nodeCount: 2, ids: [], controls: ['bundling'] })
  assert.equal(failure.failed[0].id, 'tab-home')
  assert.equal(failure.appRunning, true)
  assert.equal(failure.hostLoad1, 573)
  assert.doesNotMatch(JSON.stringify(failure), /40%/)
})
