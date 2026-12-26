// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// PR 377 review: a verify hook can refuse a flow Maestro passed. The pull request comment reads the
// flow's JUnit report, so the runner writes its own verdict there. This suite puts a passing report
// through that step and reads it back with the script the comment uses.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { reportWithFailure } from './maestro-flow-outcome.mjs'

const SUMMARIZE = fileURLToPath(
  new URL('../summarize-maestro-junit.mjs', import.meta.url)
)
const flowCase = (name, tail) =>
  `<testcase id="${name}" name="${name}" classname="${name}" time="9.5" status="SUCCESS"${tail}`
const withTags = `>
      <properties><property name="tags" value="e2e"/></properties>
    </testcase>`
const report = (...cases) => `<?xml version='1.0' encoding='UTF-8'?>
<testsuites>
  <testsuite name="Test Suite" device="test" tests="${cases.length}" failures="0" time="9.5">
    ${cases.join('\n    ')}
  </testsuite>
</testsuites>
`

function summarize(xml) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maestro-flow-report-'))
  try {
    fs.writeFileSync(path.join(dir, 'flow-report.xml'), xml)
    const run = spawnSync(process.execPath, [SUMMARIZE, dir], { encoding: 'utf8' })
    return JSON.parse(run.stdout).flows
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

describe('a flow the runner refuses after Maestro passed it', () => {
  const cause =
    'state restore failed: planner_week_not_reshuffled: stored days [], reshuffles [<none> & "0"]'

  for (const [shape, tail] of [
    ['with properties', withTags],
    ['self-closing', '/>'],
  ])
    test(`is reported failed with its cause (${shape} testcase)`, () => {
      const xml = report(flowCase('7-day planner', tail))
      assert.equal(summarize(xml)[0].status, 'passed')
      const refused = reportWithFailure(xml, cause)
      assert.match(refused, /<testsuite [^>]*failures="1"/)
      const flows = summarize(refused)
      assert.equal(flows.length, 1)
      assert.equal(flows[0].name, '7-day planner')
      assert.equal(flows[0].status, 'failed')
      assert.equal(flows[0].failure, cause)
    })

  for (const [reported, expected] of [
    [
      '<failure>Element not found: &quot;Save&quot;</failure>',
      `Element not found: "Save"; ${cause}`,
    ],
    ['<error message="x">Device gone</error>', `Device gone; ${cause}`],
    ['<failure/>', cause],
  ])
    test(`keeps what Maestro reported first: ${reported}`, () => {
      const xml = report(flowCase('7-day planner', `>${reported}</testcase>`)).replace(
        'failures="0"',
        'failures="1"'
      )
      const [flow] = summarize(reportWithFailure(xml, cause))
      assert.equal(flow.status, 'failed')
      assert.equal(flow.failure, expected)
      const twice = reportWithFailure(reportWithFailure(xml, cause), 'second')
      assert.equal(summarize(twice)[0].failure, `${expected}; second`)
    })

  test('a report of several flows is left alone, because it does not say which one failed', () => {
    const xml = report(flowCase('one', '/>'), flowCase('two', withTags))
    assert.equal(reportWithFailure(xml, cause), xml)
  })

  test('the runner adds the cause to this run of the flow only, and survives a broken report', () => {
    const runner = fs.readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
    const start = runner.indexOf('const failFlowWithCause = ')
    const body = runner.slice(start, runner.indexOf('\n}\n', start))
    assert.match(body, /mtimeMs < options\.startedAtMs\) return\s+fs\.writeFileSync/)
    const recorded = body.indexOf('addFlowFailureCause(')
    assert.ok(recorded >= 0, 'the failure is recorded')
    assert.ok(recorded < body.indexOf('try {'), 'before the report is touched')
    assert.match(body, /catch \(error\) \{\s+log\(/)
    assert.equal(
      runner.match(
        /failFlowWithCause\(flowPath, cause, flowFailures, \{ startedAtMs: flowStartedAt \}\)/g
      )?.length,
      2,
      'both serial paths'
    )
  })
})
