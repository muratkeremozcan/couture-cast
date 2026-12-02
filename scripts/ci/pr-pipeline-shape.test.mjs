// Story 6.14 follow-up: a clean pull request push reaches the gate in about 15 minutes.
// The e2e lanes used to wait for burn-in, which put them 14 to 16 minutes after the push
// and the gate near 30 (last clean pushes of PR 210). Burn-in still runs on every pull
// request and still fails the gate; it no longer delays the lanes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { parse } from 'yaml'

const workflow = (name) =>
  parse(
    readFileSync(
      fileURLToPath(new URL(`../../.github/workflows/${name}`, import.meta.url)),
      'utf8'
    )
  )
const needs = (job) => [job.needs ?? []].flat()

// The lanes wait only for the lane plan (seconds, no install).
test('the e2e lanes start without waiting for burn-in', () => {
  const { jobs } = workflow('pr-pw-e2e-local.yml')
  for (const lane of ['pw-e2e', 'real-session-e2e', 'complimentary-access-e2e']) {
    assert.deepEqual(needs(jobs[lane]), ['lanes'], lane)
    assert.doesNotMatch(String(jobs[lane].if ?? ''), /burn-in/, lane)
  }
})

test('burn-in still runs on pull requests, fails its own job and feeds the report', () => {
  const { jobs } = workflow('pr-pw-e2e-local.yml')
  assert.equal(jobs['burn-in'].uses, './.github/workflows/rwf-burn-in.yml')
  assert.match(jobs['burn-in'].if, /github\.event_name == 'pull_request'/)
  // Burn-in starts first: it waits on no job, reads the skip label from the event and runs on
  // every pull request whatever the lane plan says, since any changed spec needs it.
  assert.deepEqual(needs(jobs['burn-in']), [])
  assert.match(
    jobs['burn-in'].if,
    /!contains\(github\.event\.pull_request\.labels\.\*\.name, 'SKIP_BURN_IN'\)/
  )
  assert.doesNotMatch(jobs['burn-in'].if, /needs\./)
  // No job exists only to hand on a constant: each takes a runner and a queue slot.
  assert.equal(jobs.vars, undefined)
  for (const [id, job] of Object.entries(jobs))
    assert.ok(!needs(job).includes('vars'), `${id} needs no vars job`)
  // Each job writes the install command inline: a clean install of the lockfile.
  const installs = Object.entries(jobs).flatMap(([id, job]) =>
    [job.with, ...(job.steps ?? []).map((candidate) => candidate.with)]
      .filter((inputs) => inputs && 'install-command' in inputs)
      .map((inputs) => [id, inputs['install-command']])
  )
  assert.deepEqual(installs.map(([id]) => id).sort(), [
    'burn-in',
    'complimentary-access-e2e',
    'merge-reports',
    'pw-e2e',
    'real-session-burn-in',
    'real-session-e2e',
  ])
  for (const [id, command] of installs) assert.equal(command, 'npm ci', id)
  assert.ok(needs(jobs['merge-reports']).includes('burn-in'))
  // The gate requires every job; a blocked burn-in exits 1 in its report job.
  const report = workflow('rwf-burn-in.yml').jobs.report.steps.find(
    (step) => step.id === 'set-output'
  )
  assert.match(report.run, /❌ Burn-in gate blocked"\n\s*exit 1/)
})

// CC-7.10 review #13: the merged report said three shards while four ran. The report reads the
// matrix's own shard count (one YAML anchor), so the two cannot drift apart again.
test('the merged Playwright report names the shard count the matrix runs', () => {
  const source = readFileSync(
    fileURLToPath(
      new URL('../../.github/workflows/pr-pw-e2e-local.yml', import.meta.url)
    ),
    'utf8'
  )
  const { jobs } = parse(source)
  const { shardIndex, shardTotal } = jobs['pw-e2e'].strategy.matrix
  assert.equal(shardTotal.length, 1)
  const [total] = shardTotal
  assert.deepEqual(
    shardIndex,
    Array.from({ length: total }, (_, index) => index + 1)
  )
  const report = jobs['merge-reports'].steps.find(
    (step) => step.uses === './.github/actions/playwright-merge-report-comment'
  )
  assert.equal(Number(report.with.shards), total)
  assert.match(source, /shardTotal: \[&pw-shard-total \d+\]/)
  assert.match(source, /shards: \*pw-shard-total\n/)
})

// Each job a pull request push starts takes one of the account's 20 concurrent job slots
// (GitHub Free) and pays its own checkout and install. Checks that ran a minute or less
// now run as named steps of a neighbour, each run whatever the others did, so a failure
// still names its check and the gate, which requires every job, still requires it.
const step = (job, name) => {
  const found = job.steps.find((candidate) => candidate.name === name)
  assert.ok(found, `step ${name}`)
  return found
}
const runsRegardless = (candidate) => {
  assert.equal(candidate['continue-on-error'], undefined, candidate.name)
  assert.match(String(candidate.if ?? ''), /!cancelled\(\)|always\(\)/, candidate.name)
}

test('the folded checks run as named steps of their neighbours', () => {
  const checks = workflow('pr-checks.yml').jobs
  assert.equal(checks['runtime-deps'], undefined)
  assert.equal(checks['quality-gate'], undefined)
  runsRegardless(step(checks.typecheck, 'Verify web aliased runtime dependencies'))
  runsRegardless(step(checks.typecheck, 'Typecheck workspaces'))
  const gate = step(checks.tests, 'Quality gate requires every quality check to pass')
  assert.match(gate.if, /always\(\)/)
  for (const job of [
    'tests-shard',
    'typecheck',
    'lint',
    'lighthouse',
    'garment-tagging-model',
  ]) {
    assert.ok(needs(checks.tests).includes(job), job)
    assert.match(
      gate.env.RESULTS,
      new RegExp(`${job}=\\$\\{\\{ needs\\.${job}\\.result \\}\\}`)
    )
  }

  const contracts = workflow('contract-testing.yml').jobs['local-contracts']
  assert.equal(contracts.steps[0].with['fetch-depth'], 0)
  // The secrets scan is its own job, which no lane plan gates: a secret can land in any file.
  // It runs on every pull request and nowhere else: a push to main starts no runner, and a
  // workflow_dispatch (no pull request, so gitleaks-action would scan the whole history) skips it.
  const secrets = workflow('contract-testing.yml').jobs.secrets
  assert.equal(secrets.if, "${{ github.event_name == 'pull_request' }}")
  assert.equal(secrets.needs, undefined)
  assert.equal(secrets.steps[0].with['fetch-depth'], 0)
  assert.equal(step(secrets, 'Gitleaks secrets scan').uses, 'gitleaks/gitleaks-action@v2')
  assert.equal(
    step(secrets, 'Gitleaks secrets scan').if,
    "${{ github.event_name == 'pull_request' }}"
  )
  assert.equal(
    step(secrets, 'Upload gitleaks report').if,
    "${{ always() && github.event_name == 'pull_request' }}"
  )
  assert.equal(
    contracts.steps.some((candidate) => /gitleaks/i.test(candidate.name ?? '')),
    false
  )
  for (const name of [
    'Schema validation, Optic lint base OpenAPI spec',
    'Schema validation, generate OpenAPI spec from code',
    'Schema validation, Optic diff against main',
    'Schema validation, checked-in socket-event schemas are current',
    'Schema validation, checked-in SDK is current',
    'Run blocking Pact workflow',
  ])
    runsRegardless(
      name === 'Run blocking Pact workflow'
        ? { ...step(contracts, name), 'continue-on-error': undefined }
        : step(contracts, name)
    )
})

test('no workflow of their own remains for the folded checks', () => {
  const dir = fileURLToPath(new URL('../../.github/workflows/', import.meta.url))
  for (const gone of ['gitleaks-check.yml', 'schema-validation.yml'])
    assert.equal(existsSync(`${dir}${gone}`), false, gone)
})

// The burn-in plan lists the changed specs with `playwright test --list`, which loads them and
// what they import, and nothing else: the helper unit tests run in pr-checks.yml.
test('the burn-in plan builds only what listing the specs loads', () => {
  const plan = workflow('rwf-burn-in.yml').jobs.plan.steps.find((s) => s.id === 'plan')
  assert.doesNotMatch(plan.run, /prepare:playwright|test:playwright-unit/)
  assert.match(plan.run, /npm run db:generate\n/)
  for (const workspace of ['@couture/utils', '@couture/api-client', '@couture/testing'])
    assert.match(
      plan.run,
      new RegExp(`npm run build --workspace ${workspace}\\n`),
      workspace
    )
  assert.match(plan.run, /npx tsx playwright\/scripts\/burn-in-changed\.ts/)
})

// prepare:playwright ends with the helper unit tests unless PLAYWRIGHT_UNIT_LANE is set. Every
// workflow that runs Playwright beside pr-checks.yml on pull requests and pushes sets it, so the
// tests run once, in the playwright-unit job; a manual run leaves it empty and runs them.
test('Playwright jobs beside pr-checks leave the helper unit tests to its playwright-unit job', () => {
  const scripts = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')
  ).scripts
  assert.match(
    scripts['prepare:playwright'],
    / && node scripts\/playwright-unit-unless-lane\.mjs$/
  )
  assert.doesNotMatch(scripts['prepare:playwright'], /test:playwright-unit/)
  // pr-checks.yml runs the playwright-unit job on every event it runs, its own Lighthouse
  // gate's included.
  assert.equal(workflow('pr-checks.yml').env.PLAYWRIGHT_UNIT_LANE, '1')
  for (const file of ['pr-pw-e2e-local.yml', 'rwf-burn-in.yml'])
    assert.equal(
      workflow(file).env.PLAYWRIGHT_UNIT_LANE,
      "${{ (github.event_name == 'pull_request' || github.event_name == 'push') && '1' || '' }}",
      file
    )
  // rwf-e2e.yml also serves pw-e2e-prod.yml's daily schedule, the production status check. It
  // tests main, whose push already ran the helper tests, so the schedule takes the push path and
  // a red badge means production failed, not a helper (Codex review 7 of PR 256).
  assert.equal(
    workflow('rwf-e2e.yml').env.PLAYWRIGHT_UNIT_LANE,
    "${{ (github.event_name == 'pull_request' || github.event_name == 'push' || github.event_name == 'schedule') && '1' || '' }}"
  )
  const unit = workflow('pr-checks.yml').jobs['playwright-unit']
  assert.equal(unit.name, 'Playwright helper unit tests')
  assert.equal(unit.steps.at(-1).run, 'npm run test:playwright-unit')
})

test('burn-in reads the SKIP_BURN_IN label as it is now, so a rerun after adding it skips', () => {
  // A rerun keeps the original event's labels (PR 212 review), so the payload check in the
  // caller only covers labels present at push time.
  const plan = workflow('rwf-burn-in.yml').jobs.plan
  assert.equal(plan.permissions['pull-requests'], 'read')
  const current = plan.steps.find((s) => s.id === 'current_label')
  assert.ok(current, 'the plan reads the current labels')
  assert.match(current.run, /gh api --paginate "repos\/\$REPO\/issues\/\$PR\/labels"/)
  assert.match(current.run, /SKIP_BURN_IN/)
  const detect = plan.steps.find((s) => s.id === 'detect-changed')
  assert.match(String(detect.if), /steps\.current_label\.outputs\.skip != 'true'/)
  // success() keeps the implicit guard: a failed checkout or base ref must not feed the diff.
  assert.match(String(detect.if), /^\$\{\{ success\(\) && /)
  assert.ok(
    plan.steps.indexOf(current) < plan.steps.indexOf(detect),
    'the label is read before the changed specs'
  )
})

// PR 250: burn-in reran a changed real-session spec under the local config, where every case
// skips without the real-session stack, and the shard guard failed the run as proving nothing.
// The real-session lane runs those specs on every web pull request, so burn-in leaves them out.
// The environment for git in a scratch repository: no GIT_* variable from the caller (GIT_DIR,
// GIT_INDEX_FILE and the like would aim git at the caller's repository) and no user or system
// config (hooks, signing, templates).
const scratchGitEnv = (base) => ({
  ...Object.fromEntries(Object.entries(base).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
})
const SCRATCH_GIT_CONFIG = [
  '-c',
  'user.name=t',
  '-c',
  'user.email=t@t',
  '-c',
  'commit.gpgsign=false',
]

// Runs the burn-in detect step's own script in a fresh repository: one base commit, then the
// files. The child processes get the environment `env` returns, scrubbed by scratchGitEnv.
const detectChangedAfter = (files, env = () => process.env) => {
  const detect = workflow('rwf-burn-in.yml').jobs.plan.steps.find(
    (s) => s.id === 'detect-changed'
  )
  const repo = mkdtempSync(path.join(tmpdir(), 'burn-in-detect-'))
  const git = (...args) =>
    execFileSync('git', [...SCRATCH_GIT_CONFIG, ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: scratchGitEnv(env()),
    })
  try {
    git('init', '-q', '-b', 'main')
    writeFileSync(path.join(repo, 'README'), 'base\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    const base = git('rev-parse', 'HEAD').trim()
    for (const file of files) {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
      writeFileSync(path.join(repo, file), 'test\n')
    }
    git('add', '.')
    git('commit', '-q', '-m', 'change')
    const output = path.join(repo, '.github-output')
    writeFileSync(output, '')
    const script = detect.run
      .replaceAll('${{ steps.base-ref.outputs.value }}', base)
      .replaceAll('${{ inputs.test-directory }}', 'playwright/')
    execFileSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
      cwd: repo,
      env: { ...scratchGitEnv(env()), GITHUB_OUTPUT: output },
      stdio: 'ignore',
    })
    return readFileSync(output, 'utf8').trim()
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

test('burn-in leaves out real-session specs, which only their own lane can run', () => {
  assert.equal(
    detectChangedAfter(['playwright/tests/example-real-session.spec.ts']),
    'changed=false'
  )
  assert.equal(
    detectChangedAfter([
      'playwright/tests/example-real-session.spec.ts',
      'playwright/tests/example.spec.ts',
    ]),
    'changed=true'
  )
  assert.equal(detectChangedAfter(['apps/web/src/example.ts']), 'changed=false')
})

// PR 250 review L1: a git hook or a caller that exports GIT_DIR (or GIT_INDEX_FILE) points every
// git in the scratch repository at the caller's own repository, and its git add rewrote that
// index. The scratch run must leave any repository the environment names untouched.
test('the burn-in detect case writes only to its own scratch repository', () => {
  const sentinel = mkdtempSync(path.join(tmpdir(), 'burn-in-sentinel-'))
  try {
    const run = (...args) =>
      execFileSync('git', [...SCRATCH_GIT_CONFIG, ...args], {
        cwd: sentinel,
        encoding: 'utf8',
        env: scratchGitEnv(process.env),
      })
    run('init', '-q', '-b', 'main')
    writeFileSync(path.join(sentinel, 'kept'), 'kept\n')
    run('add', '.')
    run('commit', '-q', '-m', 'sentinel')
    const before = run('ls-files', '--stage') + run('rev-parse', 'HEAD')
    const leaking = () => ({
      ...process.env,
      GIT_DIR: path.join(sentinel, '.git'),
      GIT_WORK_TREE: sentinel,
      GIT_INDEX_FILE: path.join(sentinel, '.git', 'index'),
    })
    assert.equal(
      detectChangedAfter(['playwright/tests/example.spec.ts'], leaking),
      'changed=true'
    )
    assert.equal(run('ls-files', '--stage') + run('rev-parse', 'HEAD'), before)
  } finally {
    rmSync(sentinel, { recursive: true, force: true })
  }
})
