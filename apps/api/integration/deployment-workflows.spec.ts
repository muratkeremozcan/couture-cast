// Learning path Step 7: CI and CD automated quality gates.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-7-ci-and-cd-automated-quality-gates
// Learning path Step 58: Production status and nightly health.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-58-production-status-and-nightly-health
// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { parse as parseYaml } from 'yaml'

const repoRoot = path.resolve(__dirname, '../../..')

const vercelPreviewSmokeWorkflow = path.join(
  repoRoot,
  '.github',
  'workflows',
  'pr-pw-e2e-vercel-preview.yml'
)
const previewReadyWorkflow = path.join(
  repoRoot,
  '.github',
  'workflows',
  'rwf-vercel-preview-ready.yml'
)
const vercelWaitWorkflow = path.join(
  repoRoot,
  '.github',
  'workflows',
  'vercel-wait-for-deployment.yml'
)
const previewDeployScript = path.join(repoRoot, 'scripts', 'vercel-preview-deploy.mjs')
const manualE2eWorkflow = path.join(
  repoRoot,
  '.github',
  'workflows',
  'pw-e2e-trigger.yml'
)
const prodE2eWorkflow = path.join(repoRoot, '.github', 'workflows', 'pw-e2e-prod.yml')
const e2eReusableWorkflow = path.join(repoRoot, '.github', 'workflows', 'rwf-e2e.yml')
const previewReadyCall = /uses: \.\/\.github\/workflows\/rwf-vercel-preview-ready\.yml/
const mobileWorkflow = path.join(repoRoot, '.github', 'workflows', 'deploy-mobile.yml')
const vercelConfig = path.join(repoRoot, 'apps', 'api', 'vercel.json')
const apiHandler = path.join(repoRoot, 'apps', 'api', 'api', 'index.ts')
const apiPackageJson = path.join(repoRoot, 'apps', 'api', 'package.json')
const rootPackageJson = path.join(repoRoot, 'package.json')
const startLocalSupabaseAction = path.join(
  repoRoot,
  '.github',
  'actions',
  'start-local-supabase',
  'action.yml'
)
const reserveSupabasePortsAction = path.join(
  repoRoot,
  '.github',
  'actions',
  'configure-ci-supabase-ports',
  'action.yml'
)
const startLocalSupabaseUse = 'uses: ./.github/actions/start-local-supabase'
const reservePortsUse = 'uses: ./.github/actions/configure-ci-supabase-ports'

// A workflow condition is an expression string, or a YAML boolean.
type WorkflowCondition = string | boolean
type WorkflowStep = { name?: string; if?: WorkflowCondition }
type WorkflowJob = { if?: WorkflowCondition; uses?: string; steps?: WorkflowStep[] }
type ProdWorkflow = {
  on: { push: unknown; schedule: unknown; workflow_dispatch: unknown }
  jobs: Record<string, WorkflowJob>
}

/**
 * Every job or step condition in a workflow, and in the local reusable workflows its jobs call,
 * that reads the triggering event, in dot form (`github.event_name`, `github.event.*`) or
 * bracket form (`github['event_name']`, `github["event"]`). A condition like that could let one
 * trigger, the daily schedule for one, run no tests while its run still passes.
 */
const READS_EVENT =
  /github\s*(?:\.\s*event(?:_name\b|\s*[.[])|\[\s*['"]event(?:_name)?['"]\s*\])/
function eventConditions(workflowPath: string, seen = new Set<string>()): string[] {
  if (seen.has(workflowPath)) return []
  seen.add(workflowPath)
  const { jobs } = parseYaml(fs.readFileSync(workflowPath, 'utf8')) as {
    jobs: Record<string, WorkflowJob>
  }
  const found: string[] = []
  const readsEvent = (condition: WorkflowCondition) => READS_EVENT.test(String(condition))
  for (const [id, job] of Object.entries(jobs)) {
    if (job.if !== undefined && readsEvent(job.if))
      found.push(`${path.basename(workflowPath)} ${id}: ${String(job.if)}`)
    for (const step of job.steps ?? [])
      if (step.if !== undefined && readsEvent(step.if))
        found.push(
          `${path.basename(workflowPath)} ${id} / ${step.name ?? '?'}: ${String(step.if)}`
        )
    if (job.uses?.startsWith('./.github/workflows/'))
      found.push(...eventConditions(path.join(repoRoot, job.uses), seen))
  }
  return found
}

/**
 * Each job's steps in order, as the raw text of each `- ` step entry. A job whose
 * `steps:` key is a YAML anchor (`&name`) or alias (`*name`) gets the anchored list, so
 * jobs that reuse one step list are checked like any other.
 */
function jobSteps(workflow: string): Map<string, string[]> {
  const jobs = new Map<string, string[]>()
  const anchored = new Map<string, string[]>()
  const aliases: [string, string][] = []
  const body = workflow.slice(workflow.search(/^jobs:\s*$/m))
  for (const block of body.split(/^(?= {2}[A-Za-z0-9_-]+:\s*$)/m).slice(1)) {
    const name = block.slice(2, block.indexOf(':'))
    const header = /^ {4}steps:(?: ([&*])([A-Za-z0-9_-]+))?\s*$/m.exec(block)
    if (!header) continue
    if (header[1] === '*') {
      aliases.push([name, header[2] as string])
      continue
    }
    const steps = block
      .slice(header.index)
      .split(/^ {6}- /m)
      .slice(1)
    jobs.set(name, steps)
    if (header[1] === '&') anchored.set(header[2] as string, steps)
  }
  for (const [name, anchor] of aliases) {
    const steps = anchored.get(anchor)
    expect(steps, `${name} aliases an unknown steps anchor ${anchor}`).toBeDefined()
    jobs.set(name, steps as string[])
  }
  return jobs
}

describe('deployment workflows', () => {
  it('vercel preview smoke workflow exists and resolves preview URLs', () => {
    expect(fs.existsSync(vercelPreviewSmokeWorkflow)).toBe(true)
    const content = fs.readFileSync(vercelPreviewSmokeWorkflow, 'utf8')
    expect(content).toMatch(/on:\s*\n\s*pull_request:/)
    expect(content).toMatch(previewReadyCall)

    const ready = fs.readFileSync(previewReadyWorkflow, 'utf8')
    // Each wait checks the deployment its deploy job resolved, at the commit that job built.
    for (const project of ['web', 'api']) {
      expect(ready).toContain(
        `health_url: \${{ needs.deploy-${project}.outputs.url }}/api/health`
      )
      expect(ready).toContain(`expected_sha: \${{ needs.deploy-${project}.outputs.sha }}`)
    }
    // Web and API are each waited on before any caller tests them.
    expect(
      ready.match(/uses: \.\/\.github\/workflows\/vercel-wait-for-deployment\.yml/g)
    ).toHaveLength(2)
  })

  it('the web preview deploy outlasts the slowest observed web build', () => {
    const ready = fs.readFileSync(previewReadyWorkflow, 'utf8')
    const deploy = fs.readFileSync(previewDeployScript, 'utf8')
    const wait = fs.readFileSync(vercelWaitWorkflow, 'utf8')
    // The deploy job polls the build to READY, so its deadline carries the build time.
    const jobMinutes = Number(
      /deploy-web:[\s\S]*?timeout-minutes: (\d+)/.exec(ready)?.[1]
    )
    const deadline = /started \+ (\d+) \* 60_000 - (\d+)_000/.exec(deploy)
    expect(deadline).not.toBeNull()
    const deadlineSeconds = Number(deadline?.[1]) * 60 - Number(deadline?.[2])
    // Run 40728198560: the web build outlived 10 minutes by seconds.
    expect(deadlineSeconds).toBeGreaterThanOrEqual(18 * 60)
    // The script reports a still-building deployment before the runner kills the job.
    expect(deadlineSeconds).toBeLessThan(jobMinutes * 60)
    expect(jobMinutes).toBeLessThanOrEqual(20)
    // The health wait starts after READY. Its worst case, every attempt hanging to the
    // fetch limit plus the final verification fetch, fits the wait workflow's limit.
    const webCall = /wait-web:[\s\S]*?retries: (\d+)\s+sleep_seconds: (\d+)/.exec(ready)
    expect(webCall).not.toBeNull()
    const fetchLimit = Number(/curl -sS -L --max-time (\d+) /.exec(wait)?.[1])
    expect(fetchLimit).toBeGreaterThan(0)
    expect(fetchLimit).toBeLessThanOrEqual(30)
    const worstCaseSeconds =
      Number(webCall?.[1]) * (Number(webCall?.[2]) + fetchLimit) + fetchLimit
    const limitMinutes = Number(/timeout-minutes: (\d+)/.exec(wait)?.[1])
    expect(limitMinutes * 60).toBeGreaterThanOrEqual(worstCaseSeconds)
  })

  it('the wait fetch uses a hard time limit so a hung connection cannot stall polling', () => {
    const wait = fs.readFileSync(vercelWaitWorkflow, 'utf8')
    const fetches = wait.match(/^\s*curl .*$/gm) ?? []
    expect(fetches).toHaveLength(1)
    expect(fetches[0]).toMatch(/--max-time \d+/)
  })

  it('the wait step names the HTML page it received and the elapsed time per attempt', () => {
    const wait = fs.readFileSync(vercelWaitWorkflow, 'utf8')
    const script = /run: \|\n((?: {10}.*\n|\n)+)/.exec(wait)?.[1]?.replace(/^ {10}/gm, '')
    expect(script).toBeDefined()
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-wait-'))
    try {
      fs.writeFileSync(
        path.join(directory, 'curl'),
        "#!/bin/bash\nprintf '<!DOCTYPE html><html><head><title>Login - Vercel</title></head></html>\\n__STATUS__:200'\n",
        { mode: 0o700 }
      )
      const run = spawnSync('/bin/bash', ['-e', '-c', script as string], {
        encoding: 'utf8',
        env: {
          PATH: `${directory}:${process.env.PATH ?? ''}`,
          GITHUB_OUTPUT: path.join(directory, 'out'),
          HEALTH_URL: 'https://preview.invalid/api/health',
          EXPECTED_SHA: 'a'.repeat(40),
          RETRIES: '2',
          SLEEP_SECONDS: '0',
          VERCEL_BYPASS_SECRET: 'unit-test-value',
        },
      })
      expect(run.status).toBe(1)
      expect(run.stdout).toMatch(
        /Response is not valid JSON \(attempt 1\/2, http=200, elapsed=\d+s\)/
      )
      expect(run.stdout).toMatch(
        /Response is not valid JSON \(attempt 2\/2, http=200, elapsed=\d+s\)/
      )
      expect(run.stdout).toContain("HTML page title: 'Login - Vercel'")
      expect(run.stdout).toMatch(
        /failed to become healthy after waiting \(elapsed=\d+s, last page title: 'Login/
      )
      expect(run.stdout).not.toContain('unit-test-value')
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it('manual preview e2e runs only after both previews serve the dispatched commit', () => {
    const content = fs.readFileSync(manualE2eWorkflow, 'utf8')
    expect(content).toMatch(previewReadyCall)
    // The ordering is the fix: tests used to start against still-building deployments.
    expect(content).toMatch(/run-preview-tests:\s*\n\s*needs: preview-ready/)
    expect(content).toMatch(/needs\.preview-ready\.outputs\.api_url/)
  })

  it('e2e workflows request no OIDC token', () => {
    // Nothing consumes one, and a reusable job that requests it fails at
    // startup under any caller that does not grant it.
    for (const workflow of [
      e2eReusableWorkflow,
      vercelPreviewSmokeWorkflow,
      manualE2eWorkflow,
      prodE2eWorkflow,
    ]) {
      expect(fs.readFileSync(workflow, 'utf8')).not.toMatch(/id-token:/)
    }
  })

  it('prod e2e waits for web and API to serve the pushed commit', () => {
    const content = fs.readFileSync(prodE2eWorkflow, 'utf8')
    expect(content).toMatch(
      /health_url: https:\/\/couture-cast-web\.vercel\.app\/api\/health/
    )
    expect(content).toMatch(
      /health_url: https:\/\/couture-cast-api\.vercel\.app\/api\/health/
    )
    expect(content).toMatch(/needs: \[wait-web, wait-api\]/)
    // /api/v1/events/poll needs a bearer token, so waiting for 200 on it never ends.
    expect(content).not.toMatch(/_url: \S*events\/poll/)
  })

  it('prod e2e lets the newer main push supersede a run still testing the older one', () => {
    // A group keyed by run_id never matches another run, so two pushes minutes
    // apart overlapped and the older run's web-health-sha read the newer SHA.
    // The daily scheduled run takes its own group, so it can neither cancel a running
    // push verification nor replace a pending one; push and dispatch keep the shared group.
    const content = fs.readFileSync(prodE2eWorkflow, 'utf8')
    expect((parseYaml(content) as { concurrency: unknown }).concurrency).toEqual({
      group:
        "${{ github.workflow }}-${{ github.ref }}${{ github.event_name == 'schedule' && '-status' || '' }}",
      'cancel-in-progress': true,
    })
    expect(content).not.toMatch(/github\.run_id/)
  })

  it('prod e2e runs on a schedule as the production status check', () => {
    // Step 58: production can break with no merge (an expired secret, a provider
    // outage, a quota), so the prod suite also runs once a day on main.
    const workflow = parseYaml(fs.readFileSync(prodE2eWorkflow, 'utf8')) as ProdWorkflow
    expect(Object.keys(workflow.on)).toEqual(['push', 'schedule', 'workflow_dispatch'])
    expect(workflow.on.push).toEqual({ branches: ['main'] })
    expect(workflow.on.schedule).toEqual([{ cron: '41 11 * * *' }])
    expect(Object.keys(workflow.jobs)).toEqual([
      'served-commits',
      'wait-web',
      'wait-api',
      'run-prod-tests',
    ])
    // Every trigger waits for the commits production serves and runs the suite. The four
    // required jobs carry no condition at all (an `if: false` would skip the suite while the
    // run passes), and no job or step condition, here or in the reusable workflows these jobs
    // call, reads the event in either syntax.
    expect(
      Object.entries(workflow.jobs).map(([id, job]) => ({ id, if: job.if }))
    ).toEqual([
      { id: 'served-commits', if: undefined },
      { id: 'wait-web', if: undefined },
      { id: 'wait-api', if: undefined },
      { id: 'run-prod-tests', if: undefined },
    ])
    expect(eventConditions(prodE2eWorkflow)).toEqual([])
    // The schedule takes the push path through the reusable suite: the Playwright helper unit
    // tests a push leaves to pr-checks.yml stay out of the daily run, so its badge measures
    // production (Codex review 7 of PR 256).
    const reusable = parseYaml(fs.readFileSync(e2eReusableWorkflow, 'utf8')) as {
      env: Record<string, string>
    }
    expect(reusable.env.PLAYWRIGHT_UNIT_LANE).toBe(
      "${{ (github.event_name == 'pull_request' || github.event_name == 'push' || github.event_name == 'schedule') && '1' || '' }}"
    )
    // The README status badge reads this workflow on main.
    const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8')
    expect(readme).toContain(
      'https://github.com/muratkeremozcan/couture-cast/actions/workflows/pw-e2e-prod.yml/badge.svg?branch=main'
    )
  })

  it('the event-condition scan reads dot and bracket forms, through reusable workflows', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'event-conditions-'))
    try {
      fs.writeFileSync(
        path.join(dir, 'caller.yml'),
        [
          'jobs:',
          '  dot:',
          "    if: github.event_name != 'schedule'",
          '    runs-on: ubuntu-latest',
          '  bracket:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - name: bracket step',
          "        if: github['event_name'] == 'push'",
          '  quoted:',
          '    if: github["event"].schedule == null',
          '    runs-on: ubuntu-latest',
          '  payload:',
          "    if: github.event.inputs.scope == 'full'",
          '    runs-on: ubuntu-latest',
          '  plain:',
          "    if: github.ref == 'refs/heads/main'",
          '    runs-on: ubuntu-latest',
          '',
        ].join('\n')
      )
      expect(eventConditions(path.join(dir, 'caller.yml'))).toEqual([
        "caller.yml dot: github.event_name != 'schedule'",
        "caller.yml bracket / bracket step: github['event_name'] == 'push'",
        'caller.yml quoted: github["event"].schedule == null',
        "caller.yml payload: github.event.inputs.scope == 'full'",
      ])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('mobile workflow exists and deploys manually with Expo token (Android-only)', () => {
    expect(fs.existsSync(mobileWorkflow)).toBe(true)
    const content = fs.readFileSync(mobileWorkflow, 'utf8')
    // Manual trigger only (workflow_dispatch); no push trigger.
    expect(content).toMatch(/workflow_dispatch/)
    expect(content).toMatch(/EXPO_TOKEN/)
    expect(content).toMatch(/platform android/)
    expect(content).toMatch(/eas build/)
  })

  it('vercel config exists for unified web/api deploy', () => {
    expect(fs.existsSync(vercelConfig)).toBe(true)
    const content = fs.readFileSync(vercelConfig, 'utf8')
    const json = JSON.parse(content) as {
      version?: number
      functions?: Record<string, { runtime?: string }>
    }

    expect(json.version).toBe(2)
    expect(json.functions).toBeDefined()
    expect(json.functions?.['api/index.ts']?.runtime).toBeUndefined()
  })

  it('api handler exists and prepare is CI-safe', () => {
    expect(fs.existsSync(apiHandler)).toBe(true)
    const pkg = JSON.parse(fs.readFileSync(rootPackageJson, 'utf8')) as {
      scripts?: { prepare?: string }
    }
    expect(pkg.scripts?.prepare).toBe('node .husky/install.mjs')
  })

  it('every job that starts local Supabase uses the shared action', () => {
    const workflowsDir = path.join(repoRoot, '.github', 'workflows')
    const callers: string[] = []
    for (const file of fs.readdirSync(workflowsDir).filter((f) => f.endsWith('.yml'))) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8')
      // A direct start would skip the image cache, the port guard and the retries.
      expect(content, file).not.toMatch(/^\s*(run:\s*)?npx supabase start/m)
      if (content.includes(startLocalSupabaseUse)) {
        callers.push(file)
      }
    }
    expect(callers.sort()).toEqual([
      // Story CC-8.15: the Monday refresh starts it once to save main's Supabase image cache.
      'actions-cache-refresh.yml',
      'android-native.yml',
      'k6-smoke-prs.yml',
      'mobilewright.yml',
      'pr-checks.yml',
      'pr-mobile-e2e.yml',
      'pr-pw-e2e-local.yml',
      'pr-share-card-native.yml',
      'rwf-burn-in.yml',
      'rwf-e2e.yml',
      'story65-acceptance.yml',
    ])
  })

  it('every job that starts local Supabase configures its CI ports right after checkout', () => {
    const workflowsDir = path.join(repoRoot, '.github', 'workflows')
    let startingJobs = 0
    for (const file of fs.readdirSync(workflowsDir).filter((f) => f.endsWith('.yml'))) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8')
      for (const [job, steps] of jobSteps(content)) {
        const start = steps.findIndex((step) => step.includes(startLocalSupabaseUse))
        if (start === -1) continue
        startingJobs += 1
        const checkout = steps.findIndex((step) =>
          step.includes('uses: actions/checkout@')
        )
        const reserve = steps.findIndex((step) => step.includes(reservePortsUse))
        // A local action needs the checkout; every later step adds network
        // traffic that could take a Supabase port as its local port.
        expect(checkout, `${file} ${job}`).toBe(0)
        expect(reserve, `${file} ${job}`).toBe(checkout + 1)
        expect(reserve, `${file} ${job}`).toBeLessThan(start)
      }
    }
    // pr-share-card-native.yml starts it in seven jobs: the API32 original-resource job, the
    // browser lane and the five Android 36 partitions (four of them reuse the first one's
    // anchored steps). The iOS shards start Supabase from scripts/ci/native-supabase.mjs.
    // pr-pw-e2e-local.yml adds Story 6.14's complimentary access lane and CC-7.9's real-session
    // burn-in job, and android-native.yml Story 6.17's Google sign-in lane (learning path Step 57)
    // and Story 6.15b's live font legs, Test Store legs and upgrade job (learning path Step 111).
    // story65-acceptance.yml adds Story 8.8's Android notification journeys (learning path
    // Step 115). actions-cache-refresh.yml adds Story CC-8.15's Monday refresh of main's Supabase
    // image cache (learning path Step 118).
    // The garment tagging model job starts it for the constrained Linux worker proof.
    // mobilewright.yml starts it in its app build and its Android specs (learning path Step 130).
    expect(startingJobs).toBe(24)
  })

  it('the burn-in fans out across planned shards that each fit the 20-minute PR job limit', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'rwf-burn-in.yml'),
      'utf8'
    )
    const jobs = new Map(
      workflow
        .slice(workflow.search(/^jobs:\s*$/m))
        .split(/^(?= {2}[A-Za-z0-9_-]+:\s*$)/m)
        .slice(1)
        .map((block) => [block.slice(2, block.indexOf(':')), block] as const)
    )
    expect([...jobs.keys()]).toEqual(['plan', 'burn-in', 'report'])
    const plan = jobs.get('plan')!
    const burnIn = jobs.get('burn-in')!
    const report = jobs.get('report')!
    // The plan sizes the matrix from `playwright test --list`, so a wide PR adds shards.
    expect(plan).toContain('--plan-out="$GITHUB_OUTPUT"')
    expect(burnIn).toContain('shard: ${{ fromJSON(needs.plan.outputs.shards) }}')
    expect(burnIn).toContain('fail-fast: false')
    expect(burnIn).toContain(
      'SHARD_FLAG=(--shard="${{ matrix.shard }}/${{ needs.plan.outputs.total }}")'
    )
    // The shards split by recorded duration: the Action runs before the burn-in command,
    // which appends its PSP_ARGS, and stays off for fallback, which samples on its own.
    const balance = burnIn.indexOf(
      'uses: muratkeremozcan/playwright-smart-parallelization@v1'
    )
    expect(balance).toBeGreaterThan(-1)
    expect(balance).toBeLessThan(burnIn.indexOf('npm run test:pw:burn-in-changed'))
    expect(burnIn).toContain("if: needs.plan.outputs.mode == 'targeted'")
    for (const [name, block] of jobs) {
      const minutes = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(block)?.[1])
      expect({ name, fits: minutes > 0 && minutes <= 20 }).toEqual({ name, fits: true })
    }
    // Each shard scans and uploads its own failure report under a distinct name.
    expect(burnIn).toContain('node scripts/check-artifact-secrets.mjs')
    expect(burnIn).toContain("steps.secret-scan.outcome == 'success'")
    expect(burnIn).toContain('name: playwright-report-shard-${{ matrix.shard }}')
    // One verdict, one PR comment and the gate output, whatever the shards did.
    expect(report).toContain('needs: [plan, burn-in]')
    expect(report).toContain('if: always()')
    expect(report.match(/<!-- playwright-burn-in-report -->/g)).toHaveLength(1)
    expect(burnIn).not.toContain('playwright-burn-in-report')
    // With several red shards the comment links the run, which lists every report.
    expect(report).toContain('if (reports.length === 1 && reports[0].id)')
    expect(workflow).toContain('value: ${{ jobs.report.outputs.runE2E }}')
  })

  it('the deployed E2E suites split by recorded duration, one history per environment', () => {
    const workflow = fs.readFileSync(e2eReusableWorkflow, 'utf8')
    expect(workflow).toContain(
      "shard: ${{ fromJSON(inputs.realtime_probe && '[1]' || '[1, 2]') }}"
    )
    expect(workflow).toContain(
      'uses: muratkeremozcan/playwright-smart-parallelization@v1'
    )
    expect(workflow.match(/history-key: e2e-\$\{\{ inputs\.test_env \}\}/g)).toHaveLength(
      2
    )
    expect(workflow).toContain(
      'uses: muratkeremozcan/playwright-smart-parallelization/finish@v1'
    )
    expect(workflow).toContain(
      '$TEST_COMMAND "${SEPARATOR[@]}" --shard="$SHARD" $PSP_ARGS'
    )
    expect(workflow).toContain(
      'name: pw-artifacts-${{ inputs.test_env }}-shard-${{ matrix.shard }}'
    )
    // A reusable job gets no permission its caller withholds.
    for (const caller of [
      'pr-pw-e2e-vercel-preview.yml',
      'pw-e2e-trigger.yml',
      'pw-e2e-prod.yml',
    ])
      expect({
        caller,
        actionsRead: /^permissions:\n(?: {2}#.*\n)* {2}actions: read$/m.test(
          fs.readFileSync(path.join(repoRoot, '.github', 'workflows', caller), 'utf8')
        ),
      }).toEqual({ caller, actionsRead: true })
  })

  it('the share-card native workflow runs only the browser lane on pull requests', () => {
    const content = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'pr-share-card-native.yml'),
      'utf8'
    )
    expect(content).toMatch(/on:\s*\n\s*pull_request:/)
    expect(content).toMatch(/schedule:\s*\n\s*- cron: '[^']+'/)
    const body = content.slice(content.search(/^jobs:\s*$/m))
    const jobs = body.split(/^(?= {2}[A-Za-z0-9_-]+:\s*$)/m).slice(1)
    const ifOf = (block: string) => /^ {4}if: (.+)$/m.exec(block)?.[1]
    const skipped = new Set<string>()
    for (const block of jobs) {
      const name = block.slice(2, block.indexOf(':'))
      const condition = ifOf(block)
      if (condition?.includes("github.event_name != 'pull_request'")) skipped.add(name)
      else
        expect(['lanes', 'browser-acceptance', 'share-card-lanes-gate'], name).toContain(
          name
        )
    }
    // A pull request runs the browser lane when its lane plan does, and always the plan
    // job and the gate.
    const conditionOf = (name: string) =>
      ifOf(jobs.find((block) => block.startsWith(`  ${name}:`)) ?? '')
    expect(conditionOf('browser-acceptance')).toBe(
      "fromJSON(needs.lanes.outputs.plan)['share-card']"
    )
    expect(conditionOf('lanes')).toBeUndefined()
    expect(conditionOf('share-card-lanes-gate')).toBe('always()')
    // The device lanes take over an hour each, and the evidence jobs only read their artifacts;
    // a pull request would wait on all of them. The iOS lanes run in ios-native-jobs.yml, nightly
    // and on demand only (story 6.15 D6), so none is left here.
    expect([...skipped].sort()).toEqual([
      'android36-controls',
      'android36-interaction',
      'android36-matrix-evidence',
      'android36-native-matrix',
      'android36-original',
      'android36-release-font',
      'original-resource',
      'original-resource-evidence',
    ])
  })

  it('local Supabase starts from the image cache with its host ports guarded', () => {
    const content = fs.readFileSync(startLocalSupabaseAction, 'utf8')
    const reserve = fs.readFileSync(reserveSupabasePortsAction, 'utf8')
    const at = (needle: string) => {
      const index = content.indexOf(needle)
      expect(index, needle).toBeGreaterThan(-1)
      return index
    }

    // Images restore and load before the start; the registry pull is the fallback.
    expect(at('uses: actions/cache/restore@v4')).toBeLessThan(
      at('name: Load the cached Supabase images')
    )
    expect(at('name: Load the cached Supabase images')).toBeLessThan(
      at('name: Start local Supabase with retry')
    )
    expect(content).toMatch(/registries\+=\("\$CACHED_REGISTRY"\)/)

    // CI's ports come from .github/supabase-ci-ports.env, below every ephemeral
    // range (scripts/ci/ci-supabase-ports.test.mjs); the action's own first step
    // exports them again for any caller.
    expect(reserve).toMatch(/run: node scripts\/ci\/ci-supabase-ports\.mjs/)
    expect(content).toMatch(
      /port="\$\{!override:-\$\(section_value "\$section" port\)\}"/
    )
    expect(at(reservePortsUse)).toBeLessThan(
      at('name: Compute the Supabase image cache key')
    )

    // A socket already on a port is never closed by this action: each attempt
    // waits for it to go and, when it stays, fails that attempt naming it.
    expect(at('wait_for_free_ports || wait_status=$?')).toBeLessThan(
      at('run_start "$attempt_seconds" 2>&1 | tee "$attempt_log"')
    )
    expect(content).toMatch(/::error::Supabase host ports are still in use after/)
    expect(content).toMatch(/held by \$\{owners/)
    // A port held by the runner's own connection never frees, so it fails at once.
    expect(content).toMatch(
      /held by the runner's own connection, which lasts the whole job/
    )
    // Listeners and live or closing connections always block. TIME_WAIT blocks
    // only while Docker's bind (SO_REUSEADDR on 0.0.0.0) would fail on it: one
    // left by a listener that is gone does not, so the start must not wait on it.
    expect(content).toMatch(/while held="\$\(blocking_sockets\)"/)
    expect(content).toMatch(
      /ss_sockets -Htanp state all exclude time-wait "\$port_filter"/
    )
    expect(content).toMatch(/awk '\$1 == "TIME-WAIT"'/)
    expect(content).toMatch(/if \[ -n "\$on_port" \] && bind_blocked "\$port"; then/)
    expect(content).toMatch(/host: "0\.0\.0\.0"/)
    expect(content).toMatch(/ss_sockets -tanp state all "\$port_filter"/)
    expect(content).not.toMatch(/ss -ltnp/)

    // Only a failed or cut-off pull moves to another registry.
    expect(content).toMatch(/elif pull_failed "\$exit_code"; then\s+registry_index=/)
  })

  it('no workflow or action closes sockets it does not own', () => {
    const files = [
      ...fs
        .readdirSync(path.join(repoRoot, '.github', 'workflows'))
        .map((f) => path.join(repoRoot, '.github', 'workflows', f)),
      ...fs
        .readdirSync(path.join(repoRoot, '.github', 'actions'))
        .map((d) => path.join(repoRoot, '.github', 'actions', d, 'action.yml'))
        .filter((f) => fs.existsSync(f)),
    ]
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8')
      // `ss -K` (or --kill) destroys every socket its filter matches,
      // whoever owns it.
      expect(content, file).not.toMatch(/\bss\b[^\n]*\s(-[a-zA-Z]*K|--kill)\b/)
    }
  })

  it('api vercel build applies committed Prisma migrations before building', () => {
    expect(fs.existsSync(apiPackageJson)).toBe(true)
    const pkg = JSON.parse(fs.readFileSync(apiPackageJson, 'utf8')) as {
      scripts?: { 'vercel:build'?: string }
    }

    expect(pkg.scripts?.['vercel:build']).toContain(
      'node scripts/prisma-migrate-deploy.mjs'
    )
  })
})
