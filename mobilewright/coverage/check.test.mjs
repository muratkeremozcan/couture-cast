// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { checkCoverage } from './check.mjs'

const FLOW = 'appId: app\n---\n- launchApp\n'
const ACCEPTED = {
  assertions: 'Checked against maestro/sanity.yaml in independent TEA 5.0.0 review',
  negativeControl: 'Planted seed failure and stale session failed at matching assertions',
  burnIn: {
    passed: 10,
    total: 10,
    freshEmulatorsOnly: true,
    evidence: 'GitHub Actions runs 52707205210 to 52707232722 on fresh emulators',
  },
}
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
    'mobilewright/coverage/accepted/CC-10.1.json': JSON.stringify({
      'tests/navigation/sanity.spec.ts': ACCEPTED,
    }),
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
        'tests/navigation/sanity.spec.ts: missing spec, accepted by coverage/accepted/CC-10.1.json',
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
      {
        'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
          'tests/today/again.spec.ts': ACCEPTED,
        }),
      },
      [SANITY, spec('today/again.spec.ts', 'maestro/sanity.yaml')],
      [
        'maestro/sanity.yaml: claimed twice, by tests/navigation/sanity.spec.ts and tests/today/again.spec.ts',
      ],
    ],
    [
      'a duplicate claim under another spelling',
      {
        'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
          'tests/today/again.spec.ts': ACCEPTED,
        }),
      },
      [SANITY, spec('today/again.spec.ts', 'maestro/./sanity.yaml')],
      [
        'maestro/sanity.yaml: claimed twice, by tests/navigation/sanity.spec.ts and tests/today/again.spec.ts',
      ],
    ],
    [
      'a ported flow that is still listed as pending',
      {
        'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
          'tests/navigation/analytics.spec.ts': ACCEPTED,
        }),
      },
      [SANITY, spec('navigation/analytics.spec.ts', 'maestro/analytics.yaml')],
      [
        'maestro/analytics.yaml: claimed twice, by tests/navigation/analytics.spec.ts and coverage/pending/CC-10.9.json',
      ],
    ],
    [
      'a claim on a file that does not exist',
      {
        'mobilewright/coverage/accepted/CC-10.3.json': JSON.stringify({
          'tests/auth/signin.spec.ts': ACCEPTED,
        }),
      },
      [SANITY, spec('auth/signin.spec.ts', 'maestro/story65/gone.yaml')],
      ['maestro/story65/gone.yaml: missing file, named by tests/auth/signin.spec.ts'],
    ],
    [
      'a claim on a file that is no flow',
      {
        'maestro/story65/empty.yaml': '',
        'maestro/story65/broken.yaml': '- "open',
        'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
          'tests/a.spec.ts': ACCEPTED,
          'tests/b.spec.ts': ACCEPTED,
        }),
      },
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

describe('PR gate acceptance records', () => {
  test('fails when a gated Android or visual spec has no acceptance record', (t) => {
    const root = repository(t, {
      'mobilewright/coverage/accepted/CC-10.1.json': null,
      'mobilewright/tests/visual/shell.spec.ts': '',
    })
    const visual = {
      file: 'visual/shell.spec.ts',
      annotations: [{ type: 'adds', description: 'Small-phone visual check' }],
    }
    assert.deepEqual(checkCoverage(root, [SANITY, visual]), [
      'tests/navigation/sanity.spec.ts: missing acceptance record in coverage/accepted/',
      'tests/visual/shell.spec.ts: missing acceptance record in coverage/accepted/',
    ])
  })

  test('fails when an accepted entry points to a missing spec or an iOS spec', (t) => {
    const root = repository(t, {
      'mobilewright/tests/ios/fill.spec.ts': '',
      'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
        'tests/navigation/missing.spec.ts': ACCEPTED,
        'tests/ios/fill.spec.ts': ACCEPTED,
      }),
    })
    const fill = {
      file: 'ios/fill.spec.ts',
      annotations: [{ type: 'adds', description: 'iOS fill proof' }],
    }
    assert.deepEqual(checkCoverage(root, [SANITY, fill]), [
      'tests/navigation/missing.spec.ts: missing spec, accepted by coverage/accepted/CC-10.9.json',
      'tests/ios/fill.spec.ts: iOS spec cannot be in coverage/accepted/CC-10.9.json',
    ])
  })

  test('fails when the same spec is accepted twice across files or spellings', (t) => {
    const root = repository(t, {
      'mobilewright/coverage/accepted/CC-10.9.json': JSON.stringify({
        'tests/./navigation/sanity.spec.ts': ACCEPTED,
      }),
    })
    assert.deepEqual(checkCoverage(root, [SANITY]), [
      'tests/navigation/sanity.spec.ts: accepted twice, by coverage/accepted/CC-10.1.json and coverage/accepted/CC-10.9.json',
    ])
  })

  for (const [name, record, problem] of [
    [
      'a non-object acceptance record',
      null,
      'tests/navigation/sanity.spec.ts: invalid acceptance record in coverage/accepted/CC-10.1.json',
    ],
    [
      'missing burnIn object',
      { assertions: ACCEPTED.assertions, negativeControl: ACCEPTED.negativeControl },
      'tests/navigation/sanity.spec.ts: missing burnIn in coverage/accepted/CC-10.1.json',
    ],
    [
      'blank assertions',
      { ...ACCEPTED, assertions: ' ' },
      'tests/navigation/sanity.spec.ts: missing assertions in coverage/accepted/CC-10.1.json',
    ],
    [
      'blank negativeControl',
      { ...ACCEPTED, negativeControl: '' },
      'tests/navigation/sanity.spec.ts: missing negativeControl in coverage/accepted/CC-10.1.json',
    ],
    [
      'fewer than 10 burn-in runs',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, passed: 9, total: 9 } },
      'tests/navigation/sanity.spec.ts: burnIn requires at least 10 of 10 passing runs in coverage/accepted/CC-10.1.json',
    ],
    [
      'a burn-in with a failure (9 of 10)',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, passed: 9, total: 10 } },
      'tests/navigation/sanity.spec.ts: burnIn requires at least 10 of 10 passing runs in coverage/accepted/CC-10.1.json',
    ],
    [
      'a non-integer burn-in count',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, passed: 10.5, total: 10.5 } },
      'tests/navigation/sanity.spec.ts: burnIn requires at least 10 of 10 passing runs in coverage/accepted/CC-10.1.json',
    ],
    [
      'a burn-in without fresh emulators only',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, freshEmulatorsOnly: false } },
      'tests/navigation/sanity.spec.ts: burnIn must require freshEmulatorsOnly in coverage/accepted/CC-10.1.json',
    ],
    [
      'a burn-in with string freshEmulatorsOnly',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, freshEmulatorsOnly: 'true' } },
      'tests/navigation/sanity.spec.ts: burnIn must require freshEmulatorsOnly in coverage/accepted/CC-10.1.json',
    ],
    [
      'a burn-in without evidence',
      { ...ACCEPTED, burnIn: { ...ACCEPTED.burnIn, evidence: ' ' } },
      'tests/navigation/sanity.spec.ts: missing burnIn evidence in coverage/accepted/CC-10.1.json',
    ],
  ])
    test(`rejects ${name}`, (t) => {
      const root = repository(t, {
        'mobilewright/coverage/accepted/CC-10.1.json': JSON.stringify({
          'tests/navigation/sanity.spec.ts': record,
        }),
      })
      assert.deepEqual(checkCoverage(root, [SANITY]), [problem])
    })

  test('rejects an acceptance file whose JSON root is not an object', (t) => {
    const root = repository(t, {
      'mobilewright/coverage/accepted/CC-10.1.json': '[]',
    })
    assert.deepEqual(checkCoverage(root, [SANITY]), [
      'coverage/accepted/CC-10.1.json: acceptance file must be a JSON object',
      'tests/navigation/sanity.spec.ts: missing acceptance record in coverage/accepted/',
    ])
  })

  test('rejects a spec outside both the Maestro coverage map and acceptance list', (t) => {
    const root = repository(t, {
      'mobilewright/tests/navigation/unlisted.spec.ts': '',
    })
    const unlisted = { file: 'navigation/unlisted.spec.ts', annotations: [] }
    assert.deepEqual(checkCoverage(root, [SANITY, unlisted]), [
      "tests/navigation/unlisted.spec.ts: no 'replaces' annotation, and no 'adds' with a reason",
      'tests/navigation/unlisted.spec.ts: missing acceptance record in coverage/accepted/',
    ])
  })
})
