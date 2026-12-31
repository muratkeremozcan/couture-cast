// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
// Learning path Step 145: Mobilewright as the pull request gate.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-145-mobilewright-as-the-pull-request-gate
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { parseAllDocuments } from 'yaml'
import { checkCoverage } from './check.mjs'

const FLOW = 'appId: app\n---\n- launchApp\n'
const ACCEPTED = {
  assertions: ['Profile opens after a relaunch'],
  negativeControls: [{ fault: 'Profile never opens', fails: 'The title is missing' }],
  burnIn: { passed: 10, total: 10, emulators: 2, runs: [101, 102] },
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
    assert.deepEqual(
      checkCoverage(root, [SANITY, fill({ ...reason, description: ' ' })]),
      [problem]
    )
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

// CI runs the command, so its exit code is the gate. The command finds its repository from its own
// place, so a copy of it checks the small one, with a list of tests in place of Playwright's.
describe('the command that CI runs', () => {
  /** `env` is what GitHub Actions sets, and `SPECS` what the plan job passes on. */
  const run = (t, changes, env = {}) => {
    const here = import.meta.dirname
    const root = repository(t, {
      'mobilewright/coverage/check.mjs': fs.readFileSync(
        path.join(here, 'check.mjs'),
        'utf8'
      ),
      'mobilewright/support/tests.mjs': `export const listTests = () => ${JSON.stringify([SANITY])}\n`,
      ...changes,
    })
    fs.symlinkSync(
      path.resolve(here, '../../node_modules'),
      path.join(root, 'node_modules')
    )
    return spawnSync(process.execPath, ['mobilewright/coverage/check.mjs'], {
      cwd: root,
      encoding: 'utf8',
      // The event of the run these tests are part of must not leak into the command.
      env: { ...process.env, GITHUB_EVENT_NAME: '', SPECS: '', ...env },
    })
  }

  test('passes a repository without a gap', (t) => {
    const { status, stdout, stderr } = run(t)
    assert.equal(status, 0, stderr)
    assert.match(stdout, /every gated spec is accepted/)
  })

  for (const [name, changes, problem] of [
    [
      'a spec without a record',
      { 'mobilewright/coverage/accepted/CC-10.1.json': null },
      'tests/navigation/sanity.spec.ts: missing acceptance record in coverage/accepted/',
    ],
    [
      'an unmapped root flow',
      { 'maestro/new.yaml': FLOW },
      'maestro/new.yaml: not mapped to a spec, pending or retained',
    ],
  ])
    test(`fails on ${name}`, (t) => {
      const { status, stdout, stderr } = run(t, changes)
      assert.equal(status, 1)
      assert.equal(stderr, `${problem}\n`)
      assert.equal(stdout, '')
    })

  const record = (change) => ({
    'mobilewright/coverage/accepted/CC-10.1.json': JSON.stringify({
      'tests/navigation/sanity.spec.ts': { ...ACCEPTED, ...change },
    }),
  })
  const UNCOUNTED = record({ burnIn: undefined })
  const BY_HAND = { GITHUB_EVENT_NAME: 'workflow_dispatch', SPECS: 'navigation' }
  const inRecord = (problem) =>
    `tests/navigation/sanity.spec.ts: ${problem} in coverage/accepted/CC-10.1.json\n`

  for (const [name, env] of [
    ['a pull request', { GITHUB_EVENT_NAME: 'pull_request' }],
    ['a pull request with `SPECS` set', { ...BY_HAND, GITHUB_EVENT_NAME: 'pull_request' }],
    ['a nightly run', { GITHUB_EVENT_NAME: 'schedule' }],
    ['a nightly run with `SPECS` set', { ...BY_HAND, GITHUB_EVENT_NAME: 'schedule' }],
    ['a run by hand without specs', { ...BY_HAND, SPECS: '' }],
    ['a run by hand with blank specs', { ...BY_HAND, SPECS: ' \n ' }],
    ['a run on a laptop', {}],
  ])
    test(`${name} asks for the burn-in of each record`, (t) => {
      const { status, stderr } = run(t, UNCOUNTED, env)
      assert.equal(status, 1)
      assert.equal(
        stderr,
        inRecord('no 10 of 10 on two or more fresh emulators') +
          inRecord('no list of the CI runs behind its burn-in')
      )
    })

  test('a run by hand on chosen specs does not ask for the burn-in it produces', (t) => {
    const { status, stderr } = run(t, UNCOUNTED, BY_HAND)
    assert.equal(status, 0, stderr)
  })

  for (const [name, changes, problem] of [
    [
      'a spec without a record',
      { 'mobilewright/coverage/accepted/CC-10.1.json': null },
      'tests/navigation/sanity.spec.ts: missing acceptance record in coverage/accepted/\n',
    ],
    [
      'a record without assertions',
      record({ burnIn: undefined, assertions: [] }),
      inRecord('no list of checked assertions'),
    ],
    [
      'a record without a negative control',
      record({ burnIn: undefined, negativeControls: [] }),
      inRecord('no negative control with its fault and the check that fails'),
    ],
    [
      'a burn-in with a failure in it',
      record({ burnIn: { ...ACCEPTED.burnIn, passed: 9 } }),
      inRecord('no 10 of 10 on two or more fresh emulators'),
    ],
    [
      'an unmapped root flow',
      { ...UNCOUNTED, 'maestro/new.yaml': FLOW },
      'maestro/new.yaml: not mapped to a spec, pending or retained\n',
    ],
  ])
    test(`a run by hand on chosen specs still fails on ${name}`, (t) => {
      const { status, stderr } = run(t, changes, BY_HAND)
      assert.equal(status, 1)
      assert.equal(stderr, problem)
    })

  const workflow = (name) =>
    fs.readFileSync(
      path.resolve(import.meta.dirname, '../../.github/workflows', name),
      'utf8'
    )

  test('the plan job runs the check on every event and passes the chosen specs', () => {
    const steps = parseAllDocuments(workflow('mobilewright.yml'))[0].toJS().jobs.plan.steps
    const step = steps.find(({ run }) => run === 'npm run test:mobilewright:unit')
    assert.deepEqual(step, {
      name: 'Check the kit and the lane without a device',
      run: 'npm run test:mobilewright:unit',
      // A rehearsed pull request is planned without the specs, so it asks for the burn-in too.
      env: { SPECS: "${{ !inputs.as-pull-request && inputs.specs || '' }}" },
    })
  })

  // Only the required `gate` status lets a pull request merge, and it leaves runs by hand out
  // unless a workflow asks for them.
  test('the PR gate does not ask to count runs by hand, or to pass over this workflow', () => {
    const steps = parseAllDocuments(workflow('pr-gate.yml'))[0].toJS().jobs.watch.steps
    const gate = steps.find(({ uses }) => uses?.startsWith('muratkeremozcan/pr-gate@'))
    assert.deepEqual(gate.with, { mode: 'watch', publish: 'status' })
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

  const withBurnIn = (change) => ({
    ...ACCEPTED,
    burnIn: { ...ACCEPTED.burnIn, ...change },
  })
  const NO_ASSERTIONS = 'no list of checked assertions'
  const NO_CONTROL = 'no negative control with its fault and the check that fails'
  const NO_BURN_IN = 'no 10 of 10 on two or more fresh emulators'
  const NO_RUNS = 'no list of the CI runs behind its burn-in'
  for (const [name, record, ...problems] of [
    ['a record that is no object', null, 'invalid acceptance record'],
    ['an empty record', {}, NO_ASSERTIONS, NO_CONTROL, NO_BURN_IN, NO_RUNS],
    ['no assertion', { ...ACCEPTED, assertions: [] }, NO_ASSERTIONS],
    ['a blank assertion', { ...ACCEPTED, assertions: ['x', ' '] }, NO_ASSERTIONS],
    ['a sentence for the list', { ...ACCEPTED, assertions: 'reviewed' }, NO_ASSERTIONS],
    ['no negative control', { ...ACCEPTED, negativeControls: [] }, NO_CONTROL],
    [
      'a fault without the check that fails',
      { ...ACCEPTED, negativeControls: [{ fault: 'x' }] },
      NO_CONTROL,
    ],
    [
      'a failed check without its fault',
      { ...ACCEPTED, negativeControls: [{ fails: 'x' }] },
      NO_CONTROL,
    ],
    ['nine of nine', withBurnIn({ passed: 9, total: 9 }), NO_BURN_IN],
    ['nine of ten', withBurnIn({ passed: 9 }), NO_BURN_IN],
    ['ten of eleven', withBurnIn({ total: 11 }), NO_BURN_IN],
    ['eleven of ten', withBurnIn({ passed: 11 }), NO_BURN_IN],
    ['part of a run', withBurnIn({ passed: 10.5, total: 10.5 }), NO_BURN_IN],
    ['one emulator', withBurnIn({ emulators: 1 }), NO_BURN_IN],
    ['no run', withBurnIn({ runs: [] }), NO_RUNS],
    ['a run in words', withBurnIn({ runs: ['on my laptop'] }), NO_RUNS],
    ['run zero', withBurnIn({ runs: [0] }), NO_RUNS],
    ['a negative run', withBurnIn({ runs: [-101] }), NO_RUNS],
    ['part of a run id', withBurnIn({ runs: [101.5] }), NO_RUNS],
    ['a run counted twice', withBurnIn({ runs: [101, 101] }), NO_RUNS],
  ])
    test(`rejects ${name}`, (t) => {
      const root = repository(t, {
        'mobilewright/coverage/accepted/CC-10.1.json': JSON.stringify({
          'tests/navigation/sanity.spec.ts': record,
        }),
      })
      assert.deepEqual(
        checkCoverage(root, [SANITY]),
        problems.map(
          (problem) =>
            `tests/navigation/sanity.spec.ts: ${problem} in coverage/accepted/CC-10.1.json`
        )
      )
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
