// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { checkCoverage } from './check.mjs'

const spec = (...flows) =>
  `test('x', { annotation: [${flows.map((flow) => `{ type: 'replaces', description: '${flow}' }`)}] }, () => {})`

/** A repository with two root flows; `sanity` has a spec and `analytics` is pending. */
function repository(t, changes = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-coverage-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  const files = {
    'maestro/sanity.yaml': '',
    'maestro/analytics.yaml': '',
    'maestro/story65/signin.yaml': '',
    'mobilewright/tests/navigation/sanity.spec.ts': spec('maestro/sanity.yaml'),
    'mobilewright/coverage/pending/CC-10.9.json':
      '{ "maestro/analytics.yaml": "Moves in CC-10.9" }',
    ...changes,
  }
  for (const [name, content] of Object.entries(files)) {
    if (content === null) continue
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), content)
  }
  return root
}

describe('Maestro coverage check', () => {
  test('passes when every root flow has a spec, is pending or is retained', (t) => {
    const root = repository(t, {
      'maestro/kept.yaml': '',
      'mobilewright/coverage/retained/kept.json':
        '{ "maestro/kept.yaml": "Needs a real watch" }',
    })
    assert.deepEqual(checkCoverage(root), [])
  })

  test('names an unmapped root flow', (t) => {
    const root = repository(t, { 'maestro/new-flow.yaml': '' })
    assert.deepEqual(checkCoverage(root), [
      'maestro/new-flow.yaml: not mapped to a spec, pending or retained',
    ])
  })

  test('names both files of a duplicate claim', (t) => {
    const root = repository(t, {
      'mobilewright/tests/today/again.spec.ts': spec('maestro/sanity.yaml'),
    })
    assert.deepEqual(checkCoverage(root), [
      'maestro/sanity.yaml: claimed twice, by tests/navigation/sanity.spec.ts and tests/today/again.spec.ts',
    ])
  })

  test('names a ported flow that is still listed as pending', (t) => {
    const root = repository(t, {
      'mobilewright/tests/navigation/analytics.spec.ts': spec('maestro/analytics.yaml'),
    })
    assert.deepEqual(checkCoverage(root), [
      'maestro/analytics.yaml: claimed twice, by tests/navigation/analytics.spec.ts and coverage/pending/CC-10.9.json',
    ])
  })

  test('names a claim on a file that does not exist', (t) => {
    const root = repository(t, {
      'mobilewright/tests/auth/signin.spec.ts': spec('maestro/story65/gone.yaml'),
    })
    assert.deepEqual(checkCoverage(root), [
      'maestro/story65/gone.yaml: missing file, named by tests/auth/signin.spec.ts',
    ])
  })

  test('names a spec whose annotation is absent or cannot be read', (t) => {
    const root = repository(t, {
      'mobilewright/tests/a/absent.spec.ts': "test('x', () => {})",
      'mobilewright/tests/a/computed.spec.ts':
        "test('x', { annotation: { type: 'replaces', description: flow } }, () => {})",
    })
    assert.deepEqual(checkCoverage(root), [
      "tests/a/absent.spec.ts: no readable 'replaces' annotation",
      "tests/a/computed.spec.ts: no readable 'replaces' annotation",
    ])
  })

  test('names a pending flow without a reason', (t) => {
    const root = repository(t, {
      'mobilewright/coverage/pending/CC-10.9.json': '{ "maestro/analytics.yaml": " " }',
    })
    assert.deepEqual(checkCoverage(root), [
      'maestro/analytics.yaml: no reason in coverage/pending/CC-10.9.json',
    ])
  })
})
