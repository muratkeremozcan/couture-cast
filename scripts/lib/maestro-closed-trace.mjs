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
import fs from 'node:fs'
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
