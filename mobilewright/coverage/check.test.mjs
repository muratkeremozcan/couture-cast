// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { checkCoverage } from './check.mjs'

const FLOW = 'appId: app\n---\n- launchApp\n'
/** A test Playwright selected, as `listTests` returns it. */
const spec = (file, ...flows) => ({
  file,
  annotations: flows.map((description) => ({ type: 'replaces', description })),
})
const SANITY = spec('navigation/sanity.spec.ts', 'maestro/sanity.yaml')

/** A repository with two root flows; `sanity` has a spec and `analytics` is pending. */
function repository(t, changes = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-coverage-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  const files = {
    'maestro/sanity.yaml': FLOW,
    'maestro/analytics.yaml': FLOW,
    'maestro/story65/signin.yaml': FLOW,
    'mobilewright/tests/navigation/sanity.spec.ts': '',
    'mobilewright/coverage/pending/CC-10.9.json':
      '{ "maestro/analytics.yaml": "Moves in CC-10.9" }',
    ...changes,
  }
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), content)
  }
  return root
}

describe('Maestro coverage check', () => {
  test('passes when every root flow has a test, is pending or is retained', (t) => {
    const root = repository(t, {
      'maestro/kept.yaml': FLOW,
      'mobilewright/coverage/retained/kept.json':
        '{ "maestro/kept.yaml": "Needs a real watch" }',
    })
    assert.deepEqual(checkCoverage(root, [SANITY]), [])
  })

  test('counts one claim for a test that runs on two platforms', (t) => {
    assert.deepEqual(checkCoverage(repository(t), [SANITY, SANITY]), [])
  })

  test('takes a test with no Maestro flow only with a reason', (t) => {
    const root = repository(t, { 'mobilewright/tests/ios/fill.spec.ts': '' })
    const fill = (...annotations) => ({ file: 'ios/fill.spec.ts', annotations })
    const problem =
      "tests/ios/fill.spec.ts: no 'replaces' annotation, and no 'adds' with a reason"
    const reason = { type: 'adds', description: 'New on iOS' }
    assert.deepEqual(checkCoverage(root, [SANITY, fill(reason)]), [])
    assert.deepEqual(checkCoverage(root, [SANITY, fill()]), [problem])
    assert.deepEqual(checkCoverage(root, [SANITY, fill({ ...reason, description: ' ' })]), [
      problem,
    ])
  })

  for (const [name, changes, tests, problems] of [
    [
      'an unmapped root flow',
      { 'maestro/new-flow.yaml': FLOW },
      [SANITY],
      ['maestro/new-flow.yaml: not mapped to a spec, pending or retained'],
    ],
    [
      'a spec Playwright does not select, and the flow it leaves uncovered',
      {},
      [],
      [
        'tests/navigation/sanity.spec.ts: Playwright does not select it',
        'maestro/sanity.yaml: not mapped to a spec, pending or retained',
      ],
    ],
    [
      'a test without an annotation, such as one that is commented out',
      {},
      [spec('navigation/sanity.spec.ts')],
      [
        "tests/navigation/sanity.spec.ts: no 'replaces' annotation, and no 'adds' with a reason",
        'maestro/sanity.yaml: not mapped to a spec, pending or retained',
      ],
    ],
    [
      'both files of a duplicate claim',
      {},
      [SANITY, spec('today/again.spec.ts', 'maestro/sanity.yaml')],
      [
        'maestro/sanity.yaml: claimed twice, by tests/navigation/sanity.spec.ts and tests/today/again.spec.ts',
      ],
    ],
    [
      'a duplicate claim under another spelling',
      {},
      [SANITY, spec('today/again.spec.ts', 'maestro/./sanity.yaml')],
      [
        'maestro/sanity.yaml: claimed twice, by tests/navigation/sanity.spec.ts and tests/today/again.spec.ts',
      ],
    ],
    [
      'a ported flow that is still listed as pending',
      {},
      [SANITY, spec('navigation/analytics.spec.ts', 'maestro/analytics.yaml')],
      [
        'maestro/analytics.yaml: claimed twice, by tests/navigation/analytics.spec.ts and coverage/pending/CC-10.9.json',
      ],
    ],
    [
      'a claim on a file that does not exist',
      {},
      [SANITY, spec('auth/signin.spec.ts', 'maestro/story65/gone.yaml')],
      ['maestro/story65/gone.yaml: missing file, named by tests/auth/signin.spec.ts'],
    ],
    [
      'a claim on a file that is no flow',
      { 'maestro/story65/empty.yaml': '', 'maestro/story65/broken.yaml': '- "open' },
      [
        SANITY,
        spec('a.spec.ts', 'maestro/story65/empty.yaml'),
        spec('b.spec.ts', 'maestro/story65/broken.yaml'),
      ],
      [
        'maestro/story65/empty.yaml: not a readable Maestro flow, named by tests/a.spec.ts',
        'maestro/story65/broken.yaml: not a readable Maestro flow, named by tests/b.spec.ts',
      ],
    ],
    [
      'a pending flow without a reason',
      {
        'mobilewright/coverage/pending/CC-10.9.json': '{ "maestro/analytics.yaml": " " }',
      },
      [SANITY],
      ['maestro/analytics.yaml: no reason in coverage/pending/CC-10.9.json'],
    ],
  ])
    test(`names ${name}`, (t) => {
      assert.deepEqual(checkCoverage(repository(t, changes), tests), problems)
    })
})
