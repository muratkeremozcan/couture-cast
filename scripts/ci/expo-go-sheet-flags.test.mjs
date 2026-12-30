// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// Story CC-8.15 (CodeRabbit on PR 347, r4769483529 and r4771618803): `output.expoGoSheetClosed`
// tells open-app.yaml that a developer sheet was already closed, so its Android guard skips the
// 15 s wait for one.
//
// - r4769483529: it was reset once, before the retry. An attempt that closed a sheet and then
//   failed left it true, so the next attempt skipped the wait and a sheet rising after the tab bar
//   painted took the next tap. Fixed: the reset is the first command of every attempt.
// - r4771618803 asked the Tools branch of close-expo-go-sheet.yaml to set it too. Declined in the
//   story spec (spec-8-15-actions-cache-budget.md, Design Notes): the Android wait guards the
//   onboarding sheet Expo Go 55 shows after a clearState launch, and nothing proves that opening
//   the menu with the menu key consumes it, so a late onboarding sheet could take the next tap.
//   The wait costs seconds; the Tools branch leaves the flag alone.
//
// The flows run only on devices (locally and by dispatch), so their wiring is read from the YAML.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseAllDocuments } from 'yaml'

const root = fileURLToPath(new URL('../../', import.meta.url))
const SHEET_CLOSED = '${output.expoGoSheetClosed = true}'
const SHEET_RESET = '${output.expoGoSheetClosed = false}'

/** A Maestro flow's commands: the document after its `appId` header. */
function commands(file) {
  const documents = parseAllDocuments(fs.readFileSync(path.join(root, file), 'utf8'))
  const flow = documents.at(-1).toJS()
  assert.ok(Array.isArray(flow), `${file} has a command list`)
  return flow
}

/** An evalScript's text, in its string form or its `{ script: ... }` form. */
const scriptOf = (command) =>
  typeof command?.evalScript === 'object' && command.evalScript !== null
    ? command.evalScript.script
    : command?.evalScript

/** The commands nested in one command: runFlow, retry and repeat bodies. */
const nestedOf = (command) => [
  ...(command?.runFlow?.commands ?? []),
  ...(command?.retry?.commands ?? []),
  ...(command?.repeat?.commands ?? []),
]

/** Every evalScript in `list`, every nested body included, in order (8.15-review.md H4.5). */
function evalScripts(list) {
  return list.flatMap((command) =>
    scriptOf(command) ? [scriptOf(command)] : evalScripts(nestedOf(command))
  )
}

describe('open-app.yaml resets the sheet flag on every attempt', () => {
  const flow = commands('maestro/subflows/open-app.yaml')
  const retry = flow.find((command) => command?.retry)?.retry

  test('the first command of each retry attempt resets expoGoSheetClosed', () => {
    assert.ok(retry, 'open-app.yaml opens the app inside a retry')
    assert.equal(scriptOf(retry.commands[0]), SHEET_RESET)
  })

  test('no reset sits outside the retry, where a failed attempt would leave the flag set', () => {
    const outside = flow.filter((command) => !command?.retry)
    assert.ok(!evalScripts(outside).includes(SHEET_RESET), 'reset only inside the retry')
  })
})

test('the walker sees an evalScript inside repeat bodies and in its object form', () => {
  const hidden = [
    { repeat: { times: 2, commands: [{ evalScript: { script: SHEET_RESET } }] } },
    { runFlow: { commands: [{ retry: { commands: [{ evalScript: SHEET_CLOSED }] } }] } },
  ]
  assert.deepEqual(evalScripts(hidden), [SHEET_RESET, SHEET_CLOSED])
})

describe('close-expo-go-sheet.yaml records each close it makes', () => {
  const flow = commands('maestro/subflows/close-expo-go-sheet.yaml')
  // The Tools branch: guarded on the Tools button being visible with the menu closed.
  const toolsBranch = (list) => {
    for (const command of list) {
      const run = command?.runFlow
      if (!run) continue
      if (run.when?.visible?.text === 'Tools') return run.commands
      const inner = toolsBranch(nestedOf(command))
      if (inner) return inner
    }
    return undefined
  }

  test('the Tools branch leaves expoGoSheetClosed alone (spec decision on r4771618803)', () => {
    const branch = toolsBranch(flow)
    assert.ok(
      branch,
      'close-expo-go-sheet.yaml has a branch for the floating Tools button'
    )
    assert.ok(
      !evalScripts(branch).some((script) => script.includes('expoGoSheetClosed')),
      'hiding the Tools button does not prove the onboarding sheet is gone, so the open wait stays'
    )
  })

  test('the full menu close branch still sets it after its own wait', () => {
    const onboarding = flow.find((command) =>
      evalScripts(command?.runFlow?.commands ?? []).includes(SHEET_CLOSED)
    )?.runFlow?.commands
    assert.ok(
      onboarding,
      'a top-level branch that closes the full developer menu sets the flag'
    )
    const closed = onboarding.findIndex((command) => scriptOf(command) === SHEET_CLOSED)
    assert.ok(
      onboarding
        .slice(0, closed)
        .some((command) => command?.extendedWaitUntil?.notVisible),
      'the flag follows a wait for the sheet to be gone'
    )
  })
})
