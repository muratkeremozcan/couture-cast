#!/usr/bin/env node
// Learning path Step 109: Test data hygiene (concurrent integration runs).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
//
// Runs the commerce affiliate offer, click and webhook integration specs as two (or more) Vitest
// processes at once against ONE database, and fails unless every process passed every test.
// Those specs once asserted on rows other runs could write, so two runs started together went
// red on each other (Story 8.6 AC3); this keeps that from coming back.
//
// A run that skipped is a failure here: the specs skip themselves when the schema is missing, and
// a check that passes on skipped tests proves nothing.
//
//   node scripts/ci/commerce-concurrency-check.mjs [--processes 2] [--rounds 3]
//
// The database is INTEGRATION_TEST_DATABASE_URL or DATABASE_URL, as the specs read it. Never
// point it at a database other people use: the specs create and delete rows.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

export const COMMERCE_CONCURRENCY_SPECS = [
  'integration/commerce-affiliate-offers.integration.spec.ts',
  'integration/commerce-affiliate-clicks.integration.spec.ts',
  'integration/commerce-affiliate-webhook.integration.spec.ts',
]

/** What a report's counters say is wrong: failures, skips, or nothing passed. */
function countProblems(report, label) {
  const problems = []
  if (report.numFailedTests > 0)
    problems.push(`${label} failed ${report.numFailedTests} tests`)
  const notRun = (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0)
  if (notRun > 0) problems.push(`${label} skipped ${notRun} tests`)
  if (!(report.numPassedTests > 0)) problems.push(`${label} passed no tests`)
  return problems
}

/** A spec the run left out, and every failed test by file and name. */
function fileProblems(report, label) {
  const problems = []
  const results = report.testResults ?? []
  const files = new Set(results.map((result) => path.basename(result.name ?? '')))
  for (const spec of COMMERCE_CONCURRENCY_SPECS) {
    if (!files.has(path.basename(spec))) problems.push(`${label} did not run ${spec}`)
  }
  for (const result of results) {
    for (const assertion of result.assertionResults ?? []) {
      if (assertion.status !== 'failed') continue
      const file = path.basename(result.name ?? '')
      problems.push(`${label}: ${file} > ${assertion.fullName ?? assertion.title}`)
    }
  }
  return problems
}

/** Problems with one process's run: `{ exitCode, report }`, report being Vitest's JSON or null. */
function runProblems({ exitCode, report }, label) {
  const problems = exitCode === 0 ? [] : [`${label} exited ${exitCode}`]
  if (!report) return [...problems, `${label} wrote no JSON report`]
  return [...problems, ...countProblems(report, label), ...fileProblems(report, label)]
}

/**
 * Problems with one round: one `{ exitCode, report }` per process. Empty means the round passed.
 */
export function roundProblems(runs) {
  const problems = runs.flatMap((run, index) => runProblems(run, `process ${index + 1}`))
  const passedCounts = new Set(
    runs.filter((run) => run.report).map((run) => run.report.numPassedTests)
  )
  if (passedCounts.size > 1) {
    problems.push(
      `processes passed different test counts: ${[...passedCounts].join(', ')}`
    )
  }
  return problems
}

function option(argv, flag, fallback) {
  const index = argv.indexOf(flag)
  if (index === -1) return fallback
  const value = Number(argv[index + 1])
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${flag} needs a positive integer`)
  }
  return value
}

function runVitest(apiDirectory, outputFile) {
  return new Promise((resolve) => {
    const child = spawn(
      'npx',
      [
        'vitest',
        'run',
        ...COMMERCE_CONCURRENCY_SPECS,
        '--reporter=dot',
        '--reporter=json',
        `--outputFile=${outputFile}`,
      ],
      {
        cwd: apiDirectory,
        env: {
          ...process.env,
          NODE_OPTIONS: [process.env.NODE_OPTIONS, '--conditions=development']
            .filter(Boolean)
            .join(' '),
        },
        stdio: ['ignore', 'inherit', 'inherit'],
      }
    )
    child.on('close', (code) => {
      let report = null
      try {
        report = JSON.parse(fs.readFileSync(outputFile, 'utf8'))
      } catch {
        report = null
      }
      resolve({ exitCode: code ?? 1, report })
    })
  })
}

/** The privacy guard version, or null when the database has no capability row. */
async function privacyVersion(connectionString) {
  const client = new pg.Client({ connectionString })
  await client.connect()
  try {
    const { rows } = await client.query(
      'SELECT privacy_version FROM "CommunityRuntimeCapability" WHERE id = 1'
    )
    return rows[0]?.privacy_version ?? null
  } finally {
    await client.end()
  }
}

async function main(argv) {
  const processes = option(argv, '--processes', 2)
  const rounds = option(argv, '--rounds', 3)
  if (processes < 2) throw new Error('--processes must be at least 2 to test concurrency')
  const databaseUrl =
    process.env.INTEGRATION_TEST_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('Set INTEGRATION_TEST_DATABASE_URL or DATABASE_URL')
  const before = await privacyVersion(databaseUrl)
  const apiDirectory = fileURLToPath(new URL('../../apps/api/', import.meta.url))
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'commerce-concurrency-'))
  let failed = false
  for (let round = 1; round <= rounds; round++) {
    const runs = await Promise.all(
      Array.from({ length: processes }, (_, index) =>
        runVitest(
          apiDirectory,
          path.join(outputDirectory, `round-${round}-${index + 1}.json`)
        )
      )
    )
    const problems = roundProblems(runs)
    if (problems.length === 0) {
      console.log(
        `round ${round}: ${processes} concurrent runs passed ${runs[0].report.numPassedTests} tests each`
      )
      continue
    }
    failed = true
    for (const problem of problems) console.log(`::error::round ${round}: ${problem}`)
  }
  fs.rmSync(outputDirectory, { recursive: true, force: true })
  // Each run leases the privacy guard (apps/api/integration/helpers/privacy-capability.ts);
  // overlapping runs must hand the database back at the version it had before them.
  const after = await privacyVersion(databaseUrl)
  if (after !== before) {
    failed = true
    console.log(
      `::error::privacy_version was ${before} before the runs and ${after} after`
    )
  }
  return failed ? 1 : 0
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    }
  )
}
