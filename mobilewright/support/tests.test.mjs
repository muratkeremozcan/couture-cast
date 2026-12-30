import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { failuresIn, listTests, selectTests, selection, verifyReport } from './tests.mjs'

const framework = path.resolve(import.meta.dirname, '..')

/** A Playwright report over these tests. */
const report = (...tests) => ({
  suites: [
    {
      suites: [],
      specs: tests.map(({ id, status = 'expected', error }) => ({
        id,
        file: `${id}.spec.ts`,
        title: id,
        tests: [
          {
            status,
            expectedStatus: 'passed',
            annotations: [],
            results: [
              {
                status: status === 'expected' ? 'passed' : 'failed',
                errors: error ? [{ message: error }] : [],
              },
            ],
          },
        ],
      })),
    },
  ],
})
const selected = (...ids) => ids.map((id) => ({ id, file: `${id}.spec.ts`, title: id }))

describe('the result of a run', () => {
  test('passes when every selected test ran and passed', () => {
    verifyReport(report({ id: 'auth' }, { id: 'sanity' }), selected('auth', 'sanity'))
  })

  for (const [name, attempts] of [
    ['no attempt', []],
    ['a failed attempt', ['failed']],
    ['an interrupted attempt', ['interrupted']],
    ['two passes', ['passed', 'passed']],
  ])
    test(`rejects an expected outcome with ${name}`, () => {
      const parsed = report({ id: 'save' })
      parsed.suites[0].specs[0].tests[0].results = attempts.map((status) => ({ status }))
      assert.throws(() => verifyReport(parsed, selected('save')), /tests_failed/)
    })

  for (const [name, actual, wanted, error] of [
    ['a run without tests', report(), selected('auth'), /^Error: no_tests_ran$/],
    [
      'a selected test that never ran',
      report({ id: 'auth' }),
      selected('auth', 'sanity'),
      /^Error: tests_missing: sanity\.spec\.ts › sanity$/,
    ],
    [
      'a skipped test',
      report({ id: 'auth', status: 'skipped' }),
      selected('auth'),
      /^Error: tests_missing: auth/,
    ],
    [
      'a test nobody selected',
      report({ id: 'auth' }, { id: 'other' }),
      selected('auth'),
      /^Error: tests_unselected$/,
    ],
    ...[
      'member_seed_failed: refused',
      'stale_session',
      'member_leak: a.spec.ts › a (capsule)',
    ].map((cause) => [
      `the cause of a failed test, ${cause.split(':')[0]}`,
      report({
        id: 'auth',
        status: 'unexpected',
        error: `\u001b[31mError: ${cause}\u001b[39m`,
      }),
      selected('auth'),
      new RegExp(`^Error: tests_failed: Error: ${cause.replace(/[.()]/g, '\\$&')}$`),
    ]),
  ])
    test(`names ${name}`, () => {
      assert.throws(() => verifyReport(actual, wanted), error)
    })

  test('names an error outside every test, also for a shard without a test', () => {
    const errors = [{ message: 'Timed out waiting 690s for the test suite' }]
    for (const ids of [[], ['auth']])
      assert.throws(
        () =>
          verifyReport(
            { ...report(...ids.map((id) => ({ id }))), errors },
            selected(...ids)
          ),
        /^Error: run_failed: Timed out waiting/
      )
  })

  test('passes for a shard that got no test and ran none', () => {
    verifyReport(report(), selected())
    assert.throws(
      () => verifyReport(report({ id: 'auth' }), selected()),
      /^Error: tests_unselected$/
    )
  })

  test('names the innermost step a test failed at', () => {
    const failed = { message: 'Error: no button\n\n  12 | tap()' }
    const step = (title, error, ...steps) => ({ title, error, steps })
    const parsed = report({ id: 'auth', status: 'unexpected' }, { id: 'sanity' })
    const [spec] = parsed.suites[0].specs
    spec.line = 8
    spec.tests[0].results = [
      {
        errors: [failed],
        steps: [
          step('sign in', undefined, step('open the form', undefined)),
          step('edit', failed, step('open', undefined), step('locator.tap()', failed)),
        ],
      },
    ]
    assert.deepEqual(failuresIn(parsed), [
      {
        id: 'auth',
        test: 'auth.spec.ts:8 auth',
        step: 'locator.tap()',
        reason: 'Error: no button',
      },
    ])
  })
})

describe('the tests a run selects', () => {
  test('follow filters, shards and repeats', () => {
    const all = listTests(framework, ['--project=android'])
    assert.equal(new Set(all.map((entry) => entry.id)).size, all.length)
    assert.ok(all.some((entry) => entry.file === 'navigation/sanity.spec.ts'))
    const only = listTests(framework, ['--project=android', 'sanity', '--repeat-each=2'])
    assert.deepEqual(
      only.map((entry) => entry.file),
      ['navigation/sanity.spec.ts', 'navigation/sanity.spec.ts']
    )
    const shards = [1, 2].flatMap((shard) =>
      listTests(framework, ['--project=android', `--shard=${shard}/2`])
    )
    assert.deepEqual(
      shards.map((entry) => entry.id).sort(),
      all.map((entry) => entry.id).sort()
    )
    assert.deepEqual(listTests(framework, ['--project=android', 'no-such-spec']), [])
  })

  test('carry no commit author, whom Playwright adds to the report in CI', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-ci-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    const output = path.join(folder, 'report.json')
    const { status, stdout, stderr } = spawnSync(
      path.join(framework, 'node_modules/.bin/playwright'),
      // `--list` skips the step that reads the commit. A run without tests has it, and needs no
      // device.
      [
        'test',
        '--config=mobilewright.config.ts',
        '--reporter=json',
        '--pass-with-no-tests',
        '--grep=no-such-test',
      ],
      {
        cwd: framework,
        encoding: 'utf8',
        env: {
          ...process.env,
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          PLAYWRIGHT_JSON_OUTPUT_FILE: output,
          CC68_HARNESS_DIR: path.join(folder, 'mobilewright/private-ci'),
          MW_DEVICE: 'list',
          MW_TARGET: 'emulator-5554',
          MW_RUN_TIMEOUT_MS: '60000',
        },
      }
    )
    assert.equal(status, 0, stderr || stdout)
    const { metadata } = JSON.parse(fs.readFileSync(output, 'utf8')).config
    // `ci` shows that Playwright saw the CI. Only names here: a failure of this test is public too.
    const names = Object.keys(metadata).filter((name) => /^(?:ci|git)/.test(name))
    assert.deepEqual(names, ['ci'])
  })

  test('do not depend on the reporters that only write', () => {
    assert.deepEqual(
      selection(['--reporter', 'blob', '--reporter=dot', 'auth', '--shard=1/2']),
      ['auth', '--shard=1/2']
    )
  })

  test('are the ones the balancing reporter leaves to this shard', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-balance-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    const reporter = path.join(folder, 'reporter.cjs')
    // What playwright-smart-parallelization does: it takes the split out of Playwright's hands.
    fs.writeFileSync(
      reporter,
      `module.exports = class {
         preprocess({ suite, testRun }) {
           for (const test of suite.allTests())
             if (!/sanity/.test(test.location.file)) testRun.exclude(test)
           testRun.skipSharding()
         }
       }`
    )
    const args = ['--project=android', '--shard=1/6']
    assert.deepEqual(
      listTests(framework, [...args, `--add-reporter=${reporter}`]).map(
        ({ file }) => file
      ),
      ['navigation/sanity.spec.ts']
    )
    assert.ok(!listTests(framework, args).some(({ file }) => /sanity/.test(file)))
  })

  test('leave the record of the run alone and may be none after balancing', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-record-'))
    const { PSP_RECORD } = process.env
    t.after(() => {
      fs.rmSync(folder, { recursive: true })
      if (PSP_RECORD === undefined) delete process.env.PSP_RECORD
      else process.env.PSP_RECORD = PSP_RECORD
    })
    const reporter = path.join(folder, 'reporter.cjs')
    // Like the balancing reporter, it writes its record whenever it has a place for one.
    fs.writeFileSync(
      reporter,
      `module.exports = class {
         preprocess({ suite, testRun }) {
           for (const test of suite.allTests()) testRun.exclude(test)
           testRun.skipSharding()
         }
         onEnd() {
           if (process.env.PSP_RECORD)
             require('node:fs').writeFileSync(process.env.PSP_RECORD, 'listed')
         }
       }`
    )
    process.env.PSP_RECORD = path.join(folder, 'record.json')
    const args = ['--project=android', 'sanity', '--shard=1/2']
    assert.deepEqual(selectTests(framework, [...args, `--add-reporter=${reporter}`]), [])
    assert.equal(fs.existsSync(process.env.PSP_RECORD), false)
  })

  test('may be none for one shard, and never for the whole run', () => {
    const args = ['--project=android', 'sanity']
    assert.deepEqual(selectTests(framework, [...args, '--shard=2/2']), [])
    assert.equal(selectTests(framework, [...args, '--shard=1/2']).length, 1)
    for (const nothing of [
      ['--project=android', 'no-such-spec'],
      ['--project=android', 'no-such-spec', '--shard=1/2'],
    ])
      assert.throws(() => selectTests(framework, nothing), /^Error: no_tests_ran$/)
  })

  test('include no test that is commented out, and carry real annotations only', (t) => {
    const folder = fs.mkdtempSync(path.join(framework, 'test-list-'))
    t.after(() => fs.rmSync(folder, { recursive: true }))
    fs.writeFileSync(
      path.join(folder, 'mobilewright.config.ts'),
      "export default { testDir: '.' }"
    )
    fs.writeFileSync(
      path.join(folder, 'a.spec.ts'),
      `import { test } from '@playwright/test'
       // test('gone', () => {})
       test('kept', {
         // annotation: { type: 'replaces', description: 'maestro/sanity.yaml' },
       }, () => {})`
    )
    assert.deepEqual(
      listTests(folder).map(({ title, annotations }) => ({ title, annotations })),
      [{ title: 'kept', annotations: [] }]
    )
  })
})
