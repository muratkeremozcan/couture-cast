// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC2 and AC3: the dependency-audit and db-drift jobs in pr-checks.yml. The drift job
// is only a gate if `prisma migrate diff` compares the migrations against the datamodel and
// turns a difference into a non-zero exit; without `--exit-code` it prints the diff and exits 0.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const workflow = parse(read('.github/workflows/pr-checks.yml'))
const jobs = workflow.jobs
const runs = (job) => (job.steps ?? []).map((step) => String(step.run ?? ''))
const indexOf = (job, pattern) => runs(job).findIndex((run) => pattern.test(run))

describe('db-drift job', () => {
  const job = jobs['db-drift']

  test('exists, has a timeout within the PR ceiling, and feeds the tests aggregator', () => {
    assert.ok(job, 'pr-checks.yml has a db-drift job')
    assert.ok(job['timeout-minutes'] > 0 && job['timeout-minutes'] <= 20)
    const needs = [jobs.tests?.needs].flat()
    assert.ok(needs.includes('db-drift'), 'tests aggregator needs db-drift')
  })

  test('runs against a pg17 service, never the local Supabase port', () => {
    const images = Object.values(job.services ?? {}).map((svc) => String(svc.image))
    assert.ok(
      images.some((image) => /^postgres:17/.test(image)),
      String(images)
    )
    assert.doesNotMatch(JSON.stringify(job), /:54322\b/)
  })

  test('prepares the shadow database before the diff, through db:shadow:prepare', () => {
    const prepare = indexOf(job, /db:shadow:prepare/)
    const diff = indexOf(job, /migrate diff/)
    assert.ok(prepare >= 0, 'a step runs db:shadow:prepare')
    assert.ok(diff > prepare, 'the diff runs after the prepare step')
  })

  test('diffs the migrations against the datamodel with --exit-code and a shadow URL', () => {
    const diff = runs(job).find((run) => /migrate diff/.test(run))
    assert.match(
      diff,
      /--from-migrations\s+\S*packages\/db\/prisma\/migrations|--from-migrations\s+prisma\/migrations/
    )
    assert.match(diff, /--to-schema-datamodel\s+\S*schema\.prisma/)
    assert.match(diff, /--exit-code/)
    assert.match(diff, /--shadow-database-url/)
    // Nothing may swallow the exit code: 2 (difference) and 1 (error) both fail the step.
    assert.doesNotMatch(diff, /\|\|\s*true|;\s*true\b|set \+e|continue-on-error/)
    const step = job.steps.find((s) => /migrate diff/.test(String(s.run ?? '')))
    assert.notEqual(step['continue-on-error'], true)
  })

  test('the shadow database is not the database DATABASE_URL names', () => {
    const env = JSON.stringify({ ...workflow.env, ...job.env })
    const shadow = env.match(/"SHADOW_DATABASE_URL":"([^"]+)"/)?.[1]
    const main = env.match(/"DATABASE_URL":"([^"]+)"/)?.[1]
    assert.ok(shadow, 'SHADOW_DATABASE_URL is set on the job')
    assert.match(new URL(shadow).pathname, /shadow/)
    if (main) assert.notEqual(new URL(shadow).pathname, new URL(main).pathname)
  })

  test('runs the prepare script guard and idempotency suite against a disposable database', () => {
    // packages/db/scripts/*.test.mjs sits outside the node-test gate's discovery root (scripts/)
    // and outside packages/db's vitest include, so this job is where it runs.
    const suite = runs(job).find((run) => /prepare-shadow-database\.test\.mjs/.test(run))
    assert.ok(
      suite,
      'db-drift runs node --test packages/db/scripts/prepare-shadow-database.test.mjs'
    )
    const step = job.steps.find((s) =>
      /prepare-shadow-database\.test\.mjs/.test(String(s.run ?? ''))
    )
    const env = { ...workflow.env, ...job.env, ...step.env }
    assert.ok(env.SHADOW_PREPARE_TEST_URL, 'the live half runs, not skips')
    assert.match(new URL(env.SHADOW_PREPARE_TEST_URL).pathname, /shadow/)
  })

  test('the schema reads its shadow URL from SHADOW_DATABASE_URL', () => {
    const schema = read('packages/db/prisma/schema.prisma')
    const datasource = schema.match(/datasource db \{[\s\S]*?\}/)[0]
    assert.match(datasource, /shadowDatabaseUrl\s*=\s*env\("SHADOW_DATABASE_URL"\)/)
  })

  test('db:shadow:prepare is the guarded script', () => {
    const pkg = JSON.parse(read('packages/db/package.json'))
    assert.match(
      pkg.scripts['db:shadow:prepare'] ?? '',
      /scripts\/prepare-shadow-database\.mjs/
    )
  })
})

describe('dependency-audit job', () => {
  const job = jobs['dependency-audit']

  test('exists on every PR (no lane gate), within the ceiling, in the tests aggregator', () => {
    assert.ok(job, 'pr-checks.yml has a dependency-audit job')
    assert.ok(job['timeout-minutes'] > 0 && job['timeout-minutes'] <= 20)
    assert.doesNotMatch(
      String(job.if ?? ''),
      /lanes/,
      'not lane-gated: an advisory can land any day'
    )
    const needs = [jobs.tests?.needs].flat()
    assert.ok(
      needs.includes('dependency-audit'),
      'tests aggregator needs dependency-audit'
    )
  })

  test('runs the gate script and lets its exit code fail the job', () => {
    const run = runs(job).find((r) => /scripts\/ci\/dependency-audit\.mjs/.test(r))
    assert.ok(run, 'a step runs node scripts/ci/dependency-audit.mjs')
    assert.doesNotMatch(run, /\|\|\s*true|set \+e/)
    const step = job.steps.find((s) => /dependency-audit\.mjs/.test(String(s.run ?? '')))
    assert.notEqual(step['continue-on-error'], true)
  })

  test('builds the worker tree through the prune script before the gate reads it', () => {
    const prune = indexOf(job, /prune-community-worker-deps\.mjs|dependency-audit\.mjs/)
    assert.ok(prune >= 0)
    const text = runs(job).join('\n') + read('scripts/ci/dependency-audit.mjs')
    assert.match(
      text,
      /prune-community-worker-deps/,
      'the worker scan input comes from the prune step'
    )
  })
})

// Review L3: the two new jobs feed the `tests` quality gate. Either failing must fail the gate,
// dependency-audit has no lane so any skip fails, and db-drift passes skipped only when the lane
// plan skipped it. Runs the gate step's own script, as lanes-wiring.test.mjs does.
describe('quality gate with dependency-audit and db-drift', () => {
  const step = jobs.tests.steps.find(
    (candidate) => candidate.name === 'Quality gate requires every quality check to pass'
  )

  test('the gate reads both new results', () => {
    assert.match(
      step.env.RESULTS,
      /dependency-audit=\$\{\{ needs\.dependency-audit\.result \}\}/
    )
    assert.match(step.env.RESULTS, /db-drift=\$\{\{ needs\.db-drift\.result \}\}/)
  })

  const gate = (results, plan) =>
    spawnSync('bash', ['-e', '-c', step.run], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        RESULTS: results,
        PLAN: plan,
        COVERAGE_SHARDS: '["api"]',
      },
    }).status
  const all = (overrides) =>
    Object.entries({
      'tests-shard': 'success',
      lighthouse: 'success',
      lint: 'success',
      typecheck: 'success',
      'garment-tagging-model': 'success',
      'dependency-audit': 'success',
      'db-drift': 'success',
      ...overrides,
    })
      .map(([job, result]) => `${job}=${result}`)
      .join(' ')
  const plan = (drift) =>
    JSON.stringify({
      typecheck: true,
      lighthouse: true,
      'garment-tagging-model': true,
      'db-drift': drift,
    })

  test('jq is available to run the gate', () => {
    assert.equal(spawnSync('jq', ['--version']).status, 0, 'jq is required')
  })

  test('all green passes; a planned db-drift skip passes', () => {
    assert.equal(gate(all(), plan(true)), 0)
    assert.equal(gate(all({ 'db-drift': 'skipped' }), plan(false)), 0)
  })

  for (const [name, overrides, drift] of [
    ['dependency-audit failed', { 'dependency-audit': 'failure' }, true],
    ['dependency-audit cancelled', { 'dependency-audit': 'cancelled' }, true],
    [
      'dependency-audit skipped (it has no lane)',
      { 'dependency-audit': 'skipped' },
      false,
    ],
    ['db-drift failed', { 'db-drift': 'failure' }, true],
    ['db-drift failed while unplanned', { 'db-drift': 'failure' }, false],
    ['db-drift skipped although planned', { 'db-drift': 'skipped' }, true],
  ]) {
    test(`fails when ${name}`, () => {
      assert.equal(gate(all(overrides), plan(drift)), 1)
    })
  }
})
