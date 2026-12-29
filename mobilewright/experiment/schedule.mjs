#!/usr/bin/env node
// Paired experiment runner and measurement aggregator for the Mobilewright vs Maestro protocol.
// Uses Node built-ins only so report generation works in any job without extra dependencies.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const Z_95 = 1.959963984540054
export const FAILURE_CLASSES = new Set([
  'product_assertion',
  'driver_or_input',
  'infra_or_setup',
  'evidence_missing',
  'cleanup_leak',
  'unknown',
])

/** Wilson 95% confidence interval for a binomial proportion (k / n). */
export function wilsonInterval(successes, total, z = Z_95) {
  if (!Number.isInteger(total) || total <= 0) return { low: 0, high: 0 }
  const p = successes / total
  const z2 = z * z
  const denom = 1 + z2 / total
  const center = (p + z2 / (2 * total)) / denom
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
  }
}

/** Nearest-rank percentile for a non-empty array of finite numbers. */
export function percentile(values, p) {
  const sorted = values
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .sort((a, b) => a - b)
  if (!sorted.length) return null
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))
  return sorted[index]
}

/** Builds a paired, order-alternated execution schedule with batch and cold markers. */
export function planPairs({
  arms = ['B', 'C'],
  batches = 1,
  repeatsPerBatch = 1,
  startBatch = 1,
  platform = 'android',
}) {
  if (!Array.isArray(arms) || !arms.length) throw new Error('empty_arms')
  if (!Number.isInteger(batches) || batches < 1) throw new Error('invalid_batches')
  if (!Number.isInteger(repeatsPerBatch) || repeatsPerBatch < 1)
    throw new Error('invalid_repeats')
  if (!Number.isInteger(startBatch) || startBatch < 1)
    throw new Error('invalid_start_batch')
  const plan = []
  for (let offset = 0; offset < batches; offset++) {
    const batch = startBatch + offset
    for (let attempt = 1; attempt <= repeatsPerBatch; attempt++) {
      // (batch + attempt) alternates the cold-boot first arm across batches even for even repeats.
      const ordered = (batch + attempt) % 2 === 0 ? [...arms] : [...arms].reverse()
      const order = ordered.join('')
      ordered.forEach((arm, armIndex) => {
        plan.push({
          batch,
          attempt,
          arm,
          order,
          // iOS creates a fresh simulator per run; Android shares one freshly booted emulator per batch.
          cold: platform === 'ios' ? true : attempt === 1 && armIndex === 0,
        })
      })
    }
  }
  return plan
}

function assertValidRecord(record) {
  const ok =
    record &&
    typeof record.platform === 'string' &&
    typeof record.arm === 'string' &&
    typeof record.scope === 'string' &&
    typeof record.passed === 'boolean' &&
    typeof record.cleanup === 'boolean'
  if (!ok) throw new Error('invalid_record')
  if (record.passed && !record.cleanup) throw new Error('cleanup_leak_masked')
  if (!record.passed && record.failureClass && !FAILURE_CLASSES.has(record.failureClass))
    throw new Error(`unknown_failure_class:${record.failureClass}`)
}

function assertExpectedSchedule(records, seen, expected) {
  const schedule = planPairs({
    arms: expected.arms,
    batches: expected.batches,
    repeatsPerBatch: expected.repeatsPerBatch,
    startBatch: expected.startBatch ?? 1,
    platform: expected.platform,
  })
  const expectedKeys = new Set(
    schedule.map(
      (item) =>
        `${expected.platform}|${item.arm}|${expected.scope}|${item.batch}|${item.attempt}`
    )
  )
  for (const key of expectedKeys)
    if (!seen.has(key)) throw new Error(`missing_planned_attempt:${key}`)
  if (records.length !== expectedKeys.size || seen.size !== expectedKeys.size)
    throw new Error('unexpected_extra_attempt')
  const hashes = new Set(records.map((r) => r.hash).filter(Boolean))
  const revisions = new Set(records.map((r) => r.revision).filter(Boolean))
  if (hashes.size > 1) throw new Error('artifact_hash_drift')
  if (revisions.size > 1) throw new Error('revision_drift')
}

/** Validates an attempt log against integrity rules and an optional expected schedule. */
export function validateRunSet(records, expected = null) {
  if (!Array.isArray(records) || !records.length) throw new Error('empty_run_set')
  const seen = new Set()
  for (const record of records) {
    assertValidRecord(record)
    if (record.batch != null && record.attempt != null) {
      const key = `${record.platform}|${record.arm}|${record.scope}|${record.batch}|${record.attempt}`
      if (seen.has(key)) throw new Error(`duplicate_attempt:${key}`)
      seen.add(key)
    } else if (expected) {
      throw new Error('missing_batch_or_attempt')
    }
  }
  if (expected) assertExpectedSchedule(records, seen, expected)
}

const isSetupFailure = (record) =>
  !record.passed &&
  (record.failureClass === 'infra_or_setup' ||
    ['prepare', 'fixture', 'artifact-device', 'doctor', 'health'].includes(record.stage))

const isEvidenceComplete = (record) => {
  if (record.passed) return true
  return Boolean(
    record.stage &&
      record.error &&
      record.failureClass &&
      record.capture &&
      typeof record.capture.status === 'string'
  )
}

function summarizeTimings(items) {
  const ui = items.map((item) => item.uiMs).filter((value) => typeof value === 'number')
  const total = items
    .map((item) => item.durationMs)
    .filter((value) => typeof value === 'number')
  const setup = items
    .map((item) => item.setupMs)
    .filter((value) => typeof value === 'number')
  return {
    count: items.length,
    p50SetupMs: percentile(setup, 0.5),
    p50UiMs: percentile(ui, 0.5),
    p95UiMs: percentile(ui, 0.95),
    p50TotalMs: percentile(total, 0.5),
    p95TotalMs: percentile(total, 0.95),
  }
}

function tallyPair(stats, bPassed, cPassed) {
  stats.paired++
  if (bPassed && cPassed) stats.bothPass++
  else if (!bPassed && !cPassed) stats.bothFail++
  else if (bPassed) stats.bPassCFail++
  else stats.cPassBFail++
}

function computeDiscordances(records) {
  const pairs = new Map()
  for (const record of records) {
    if (record.batch == null || record.attempt == null) continue
    const key = `${record.platform}|${record.scope}|${record.batch}|${record.attempt}`
    const entry = pairs.get(key) ?? {}
    entry[record.arm] = record.passed && record.cleanup
    pairs.set(key, entry)
  }
  const byGroup = new Map()
  for (const [key, entry] of pairs) {
    if (typeof entry.B !== 'boolean' || typeof entry.C !== 'boolean') continue
    const [platform, scope] = key.split('|')
    const groupKey = `${platform}|${scope}`
    const stats = byGroup.get(groupKey) ?? {
      platform,
      scope,
      paired: 0,
      bothPass: 0,
      bothFail: 0,
      bPassCFail: 0,
      cPassBFail: 0,
    }
    tallyPair(stats, entry.B, entry.C)
    byGroup.set(groupKey, stats)
  }
  return [...byGroup.values()]
}

/** Computes protocol metrics per (platform, arm, scope) cell plus paired discordances. */
export function summarizeAttempts(records) {
  const groups = new Map()
  for (const record of records) {
    const key = `${record.platform}|${record.arm}|${record.scope}`
    const list = groups.get(key) ?? []
    list.push(record)
    groups.set(key, list)
  }
  const cells = []
  for (const [key, list] of [...groups.entries()].sort()) {
    const [platform, arm, scope] = key.split('|')
    const total = list.length
    const unconditionalPass = list.filter((item) => item.passed && item.cleanup).length
    const failures = total - unconditionalPass
    const setupFailures = list.filter(isSetupFailure).length
    const conditionalDenom = total - setupFailures
    const conditionalPass = list.filter(
      (item) => !isSetupFailure(item) && item.passed && item.cleanup
    ).length
    const productAssertionFailures = list.filter(
      (item) => !item.passed && item.failureClass === 'product_assertion'
    ).length
    const confirmedNonProductFailures = list.filter(
      (item) =>
        !item.passed &&
        ['driver_or_input', 'infra_or_setup', 'evidence_missing'].includes(
          item.failureClass
        )
    ).length
    const unknownFailures = list.filter(
      (item) => !item.passed && (!item.failureClass || item.failureClass === 'unknown')
    ).length
    const cleanupLeaks = list.filter((item) => !item.cleanup).length
    const failedItems = list.filter((item) => !item.passed)
    const evidenceComplete = failedItems.filter(isEvidenceComplete).length
    const runnerMinutes =
      list.reduce((sum, item) => sum + (item.durationMs ?? 0), 0) / 60_000
    cells.push({
      platform,
      arm,
      scope,
      total,
      unconditionalPass,
      unconditionalRate: total ? unconditionalPass / total : 0,
      failureCi95: wilsonInterval(failures, total),
      setupFailures,
      conditionalDenom,
      conditionalPass,
      conditionalRate: conditionalDenom ? conditionalPass / conditionalDenom : 0,
      productAssertionFailures,
      confirmedNonProductFailures,
      unknownFailures,
      cleanupLeaks,
      evidenceComplete,
      evidenceTotal: failedItems.length,
      runnerMinutes,
      cold: summarizeTimings(list.filter((item) => item.cold)),
      warm: summarizeTimings(list.filter((item) => !item.cold)),
      all: summarizeTimings(list),
    })
  }
  return { cells, discordances: computeDiscordances(records) }
}

const csvCell = (value) => {
  const text = value == null ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Renders per-attempt CSV from JSONL records. */
export function renderCsv(records) {
  const headers = [
    'start',
    'end',
    'platform',
    'arm',
    'scope',
    'scored',
    'cold',
    'batch',
    'attempt',
    'order',
    'passed',
    'cleanup',
    'stage',
    'failureClass',
    'error',
    'setupMs',
    'uiMs',
    'teardownMs',
    'durationMs',
    'abi',
    'hash',
    'revision',
  ]
  const lines = [headers.join(',')]
  for (const record of records) {
    lines.push(headers.map((key) => csvCell(record[key])).join(','))
  }
  return lines.join('\n') + '\n'
}

const pct = (value) => `${(value * 100).toFixed(1)}%`
const sec = (ms) => (ms == null ? '-' : `${(ms / 1000).toFixed(1)}s`)

/** Renders a human-readable Markdown summary matching the frozen protocol. */
export function renderMarkdown(summary, records) {
  const scoredCount = records.filter((item) => item.scored).length
  const lines = [
    '# Mobilewright experiment report',
    '',
    `Attempts: ${records.length} (${scoredCount} scored, ${records.length - scoredCount} unscored).`,
    '',
    '## Cell summary',
    '',
    '| Platform | Arm | Scope | Pass / N | Cond. pass | Fail Wilson 95% | Setup | Product | Non-product | Unknown | Leaks | Evidence | p50 UI | p95 UI | p50 total | p95 total | Runner min |',
    '| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const cell of summary.cells) {
    const evidence =
      cell.evidenceTotal === 0 ? 'n/a' : `${cell.evidenceComplete}/${cell.evidenceTotal}`
    lines.push(
      `| ${cell.platform} | ${cell.arm} | ${cell.scope} | ${cell.unconditionalPass}/${cell.total} (${pct(cell.unconditionalRate)}) | ${cell.conditionalPass}/${cell.conditionalDenom} (${pct(cell.conditionalRate)}) | ${pct(cell.failureCi95.low)}-${pct(cell.failureCi95.high)} | ${cell.setupFailures} | ${cell.productAssertionFailures} | ${cell.confirmedNonProductFailures} | ${cell.unknownFailures} | ${cell.cleanupLeaks} | ${evidence} | ${sec(cell.all.p50UiMs)} | ${sec(cell.all.p95UiMs)} | ${sec(cell.all.p50TotalMs)} | ${sec(cell.all.p95TotalMs)} | ${cell.runnerMinutes.toFixed(2)} |`
    )
  }
  lines.push(
    '',
    '## Cold vs warm timings',
    '',
    '| Platform | Arm | Scope | Cold N | Cold p50/p95 total | Warm N | Warm p50/p95 total |',
    '| --- | --- | --- | ---: | --- | ---: | --- |'
  )
  for (const cell of summary.cells) {
    lines.push(
      `| ${cell.platform} | ${cell.arm} | ${cell.scope} | ${cell.cold.count} | ${sec(cell.cold.p50TotalMs)} / ${sec(cell.cold.p95TotalMs)} | ${cell.warm.count} | ${sec(cell.warm.p50TotalMs)} / ${sec(cell.warm.p95TotalMs)} |`
    )
  }
  if (summary.discordances.length) {
    lines.push(
      '',
      '## Paired discordances (B vs C)',
      '',
      '| Platform | Scope | Paired | Both pass | Both fail | B pass / C fail | C pass / B fail |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: |'
    )
    for (const row of summary.discordances) {
      lines.push(
        `| ${row.platform} | ${row.scope} | ${row.paired} | ${row.bothPass} | ${row.bothFail} | ${row.bPassCFail} | ${row.cPassBFail} |`
      )
    }
  }
  return lines.join('\n') + '\n'
}

export function readJsonl(file) {
  if (!fs.existsSync(file)) throw new Error(`missing_jsonl:${file}`)
  const text = fs.readFileSync(file, 'utf8').trim()
  if (!text) return []
  return text.split('\n').map((line) => JSON.parse(line))
}

/** Validates one trial definition and renders it as GitHub Actions step outputs. */
export function planTrial({ scope, arms, batches, repeats, scored }) {
  const count = Number(batches)
  const perBatch = Number(repeats)
  if (!['member', 'signin'].includes(scope)) throw new Error('invalid_scope')
  if (!['B,C', 'B', 'C'].includes(arms)) throw new Error('invalid_arms')
  if (!Number.isInteger(count) || count < 1 || count > 10)
    throw new Error('invalid_batches')
  if (!Number.isInteger(perBatch) || perBatch < 1 || perBatch > 20)
    throw new Error('invalid_repeats')
  const list = Array.from({ length: count }, (_, index) => index + 1)
  return [
    `batches=${JSON.stringify(list)}`,
    `batch_count=${count}`,
    `scope=${scope}`,
    `arms=${arms}`,
    `repeats=${perBatch}`,
    `scored=${String(scored) === 'true'}`,
  ].join('\n')
}

function parseArgs(argv) {
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) {
      flags[key] = true
    } else {
      flags[key] = next
      i++
    }
  }
  return flags
}

function executeAttempt({ target, scope, artifact, hash, scored, item }) {
  const result = spawnSync(
    process.execPath,
    ['mobilewright/experiment/run.mjs', target, item.arm, scope, artifact, hash],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        MW_SCORED: scored ? '1' : '0',
        MW_COLD: item.cold ? '1' : '0',
        MW_BATCH: String(item.batch),
        MW_ORDER: item.order,
        MW_ATTEMPT: String(item.attempt),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  )
  const lastLine = (result.stdout ?? '').trim().split('\n').filter(Boolean).at(-1)
  if (!lastLine)
    throw new Error(`missing_run_output:${item.arm}:${item.batch}:${item.attempt}`)
  return JSON.parse(lastLine)
}

function runSchedule(flags) {
  const { target, artifact, hash } = flags
  const scope = flags.scope ?? 'member'
  const arms = String(flags.arms ?? 'B,C')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  const batches = Number(flags.batches ?? 1)
  const startBatch = Number(flags['start-batch'] ?? 1)
  const repeatsPerBatch = Number(flags.repeats ?? 1)
  const outDir = flags['out-dir'] ?? path.join('test-results', 'mobilewright')
  if (!target || !artifact || !hash) {
    throw new Error(
      'Usage: node mobilewright/experiment/schedule.mjs run --target <emulator-NNNN|ios> --scope <signin|member> --artifact <path> --hash <sha256> [--arms B,C] [--batches 1] [--start-batch 1] [--repeats 1] [--scored] [--out-dir dir]'
    )
  }
  fs.mkdirSync(outDir, { recursive: true })
  const jsonlPath = path.join(outDir, 'experiment-attempts.jsonl')
  if (fs.existsSync(jsonlPath) && fs.statSync(jsonlPath).size > 0)
    throw new Error(`existing_jsonl:${jsonlPath}`)
  const platform = target === 'ios' ? 'ios' : 'android'
  const schedule = planPairs({ arms, batches, repeatsPerBatch, startBatch, platform })
  const records = schedule.map((item) => {
    const record = executeAttempt({
      target,
      scope,
      artifact,
      hash,
      scored: Boolean(flags.scored),
      item,
    })
    fs.appendFileSync(jsonlPath, JSON.stringify(record) + '\n')
    return record
  })
  validateRunSet(records, {
    platform,
    scope,
    arms,
    batches,
    repeatsPerBatch,
    startBatch,
  })
  const summary = summarizeAttempts(records)
  fs.writeFileSync(path.join(outDir, 'attempts.csv'), renderCsv(records))
  fs.writeFileSync(path.join(outDir, 'report.md'), renderMarkdown(summary, records))
  console.log(JSON.stringify({ outDir, attempts: records.length, summary }, null, 2))
  if (records.some((record) => !record.passed || !record.cleanup)) process.exitCode = 1
}

function reportFromJsonl(flags) {
  const input = flags.input
  const outDir = flags['out-dir'] ?? path.dirname(input ?? '.')
  if (!input) {
    throw new Error(
      'Usage: node mobilewright/experiment/schedule.mjs report --input <attempts.jsonl> --out-dir <dir>'
    )
  }
  const records = readJsonl(input)
  const expected =
    flags['expect-batches'] && flags['expect-repeats'] && flags['expect-platform']
      ? {
          platform: flags['expect-platform'],
          scope: flags['expect-scope'] ?? 'member',
          arms: String(flags['expect-arms'] ?? 'B,C')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          batches: Number(flags['expect-batches']),
          repeatsPerBatch: Number(flags['expect-repeats']),
        }
      : null
  validateRunSet(records, expected)
  const summary = summarizeAttempts(records)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'attempts.csv'), renderCsv(records))
  fs.writeFileSync(path.join(outDir, 'report.md'), renderMarkdown(summary, records))
  console.log(renderMarkdown(summary, records))
  if (records.some((record) => !record.passed || !record.cleanup)) process.exitCode = 1
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [command, ...rest] = process.argv.slice(2)
  const flags = parseArgs(rest)
  if (command === 'run') runSchedule(flags)
  else if (command === 'plan')
    console.log(
      planTrial(
        JSON.parse(process.env.DISPATCH_INPUTS || fs.readFileSync(flags.trial, 'utf8'))
      )
    )
  else if (command === 'report') reportFromJsonl(flags)
  else {
    console.error(
      'Usage: node mobilewright/experiment/schedule.mjs <plan|run|report> [options]'
    )
    process.exit(2)
  }
}
