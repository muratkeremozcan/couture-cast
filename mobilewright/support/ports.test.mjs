// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEVICE_PORTS, hostPorts } from './ports.mjs'

const EPHEMERAL_FLOOR = 32768

test('every emulator console port gets host ports that no other run uses', () => {
  const targets = ['ios']
  for (let console = 5554; console <= 5682; console += 2)
    targets.push(`emulator-${console}`)
  const ports = targets.flatMap((target) => Object.values(hostPorts(target)))
  assert.equal(new Set(ports).size, targets.length * 4)
  assert.ok(ports.every((port) => port > 1024 && port < EPHEMERAL_FLOOR))
})

test('an iOS simulator shares the Mac network, so its host ports are the ones in the app', () => {
  const { api, auth } = hostPorts('ios')
  assert.deepEqual({ api, auth }, DEVICE_PORTS)
})
