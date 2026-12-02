// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
//
// A Maestro flow that receives a secret (the Story 6.5 sign-in code, an email address) keeps its
// debug output private and deletes it, so a failure publishes nothing that says which step
// failed. ios-native run 46848384939 (ios-story65): the second sign-in failed in
// signin-verify.yaml with no public cause. This record is read from that private output in
// memory and holds only closed values: each command's type, status, depth and duration, and the
// testID it targeted when it targeted one. No text selector, input, variable or label is copied,
// so no value a flow received can reach it.
//
// Learning path Step 118: GitHub Actions cache budget (CodeRabbit r4769483540 on PR 347).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// runPrivateFlow deletes the private output on every exit path: a trace write that throws (a full
// disk, a read-only evidence directory) once left the secret-bearing output on the runner.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_COMMANDS = 40
const COMMAND = /^[A-Za-z]{1,60}$/
const STATUS = new Set(['COMPLETED', 'FAILED', 'SKIPPED', 'WARNED', 'PENDING', 'RUNNING'])
// testIDs are kebab-case product identifiers; platform ids such as android:id/aerr_wait pass too.
const ID = /^[A-Za-z][A-Za-z0-9:_/.-]{0,79}$/

/** The testID a command targets directly: a tap's selector, or an assertion's condition. */
function targetId(body) {
  const selector =
    body?.selector ?? body?.condition?.visible ?? body?.condition?.notVisible ?? undefined
  const id = selector?.idRegex
  return typeof id === 'string' && ID.test(id) ? id : null
}

/** Closed rows from Maestro's commands JSON (an array of `{ command, metadata }`). */
export function closedMaestroTrace(rows) {
  if (!Array.isArray(rows)) return []
  return rows
    .map((row) => {
      const [command] = Object.keys(row?.command ?? {})
      const metadata = row?.metadata ?? {}
      if (!COMMAND.test(command ?? '')) return null
      return {
        command,
        status: STATUS.has(metadata.status) ? metadata.status : 'UNKNOWN',
        depth: Number.isSafeInteger(metadata.depth) ? metadata.depth : null,
        durationMs: Number.isSafeInteger(metadata.duration) ? metadata.duration : null,
        id: targetId(row.command[command]),
      }
    })
    .filter(Boolean)
}

/**
 * The closed failure record of one private flow: its flow file, label, exit status and the last
 * commands, the failed one included. Reads every commands JSON under `output`.
 */
export function privateFlowFailure({ flow, label, status, output }) {
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (/^commands.*\.json$/.test(entry.name)) files.push(file)
    }
  }
  if (fs.existsSync(output)) walk(output)
  const commands = files.sort().flatMap((file) => {
    try {
      return closedMaestroTrace(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch {
      return []
    }
  })
  return {
    flow: path.basename(flow),
    label: label.replace(/[^A-Za-z0-9-]/g, '').slice(0, 80),
    exitStatus: Number.isSafeInteger(status) ? status : null,
    failed: commands.filter((row) => row.status === 'FAILED'),
    recent: commands.slice(-MAX_COMMANDS),
  }
}

/** The evidence file a failed private flow's closed record goes to. */
export const PRIVATE_FLOW_FAILURE_FILE = 'failed-private-flow.json'

/**
 * Runs one private Maestro flow with its debug output in a fresh owner-only temporary directory.
 * When the run fails, the closed failure record goes to `evidence`; a write that throws is
 * reported through `onTraceError` and never replaces the flow's own result. The private output is
 * deleted in `finally`, so it is gone whether the run, the record or the write throws.
 *
 * @template {{ status: number | null }} T
 * @param {{
 *   flow: string,
 *   label: string,
 *   evidence: string,
 *   run: (output: string) => T,
 *   tmpRoot?: string,
 *   writeTrace?: (file: string, text: string) => void,
 *   onTraceError?: (error: unknown) => void,
 * }} options
 * @returns {T}
 */
export function runPrivateFlow({
  flow,
  label,
  evidence,
  run,
  tmpRoot = os.tmpdir(),
  writeTrace = (file, text) => fs.writeFileSync(file, text),
  onTraceError = (error) =>
    console.error(
      `Could not write the closed trace of private flow ${path.basename(flow)}: ${
        error instanceof Error ? error.message : String(error)
      }`
    ),
}) {
  const output = fs.mkdtempSync(path.join(tmpRoot, 'story65-maestro-'))
  try {
    fs.chmodSync(output, 0o700)
    const result = run(output)
    if (result?.status !== 0) {
      try {
        const record = privateFlowFailure({ flow, label, status: result?.status, output })
        writeTrace(
          path.join(evidence, PRIVATE_FLOW_FAILURE_FILE),
          `${JSON.stringify(record, null, 2)}\n`
        )
      } catch (error) {
        onTraceError(error)
      }
    }
    return result
  } finally {
    fs.rmSync(output, { recursive: true, force: true })
  }
}
