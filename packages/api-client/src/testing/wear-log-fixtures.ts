// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import {
  wearLogSelectionKey,
  type WearLogStatusInput,
  type WearLogInput,
  type WearLogUndoInput,
} from '../contracts/http/wear-log'

export const wearLogFixtureDay = () => new Date().toISOString().slice(0, 10)

export function unloggedWearFixture(
  { selection }: WearLogStatusInput,
  wornOn = wearLogFixtureDay()
) {
  return {
    data: {
      wornOn,
      logged: false,
      savedLookId: selection.kind === 'saved-look' ? selection.savedLookId : null,
      actionId: null,
    },
  }
}

/** In-memory responses for tests that exercise the clients with an intercepted API. */
export function createWearLogFixture(wornOn = wearLogFixtureDay()) {
  const logs: WearLogInput[] = []
  const undos: WearLogUndoInput[] = []
  const actions = new Map<string, { savedLookId: string; actionId: string }>()
  const todaySnapshots = new Map<string, string>()
  let sequence = 0
  const key = ({ selection }: WearLogStatusInput) =>
    selection.kind === 'saved-look'
      ? (todaySnapshots.get(selection.savedLookId) ?? wearLogSelectionKey(selection))
      : wearLogSelectionKey(selection)
  const findAction = (input: WearLogStatusInput) => {
    const action = actions.get(key(input))
    if (
      input.selection.kind === 'saved-look' &&
      action?.savedLookId !== input.selection.savedLookId
    )
      return undefined
    return action
  }
  const status = (input: WearLogStatusInput) => {
    const action = findAction(input)
    const unlogged = unloggedWearFixture(input, wornOn)
    if (
      input.selection.kind === 'saved-look' &&
      todaySnapshots.has(input.selection.savedLookId)
    ) {
      unlogged.data.savedLookId = null
    }
    return action ? { data: { ...action, logged: true, wornOn } } : unlogged
  }
  return {
    logs,
    undos,
    status,
    log(input: WearLogInput) {
      logs.push(input)
      const id = key(input)
      if (!actions.has(id)) {
        sequence += 1
        const savedLookId =
          input.selection.kind === 'saved-look'
            ? input.selection.savedLookId
            : `wear-fixture-look-${sequence}`
        if (input.selection.kind === 'today') todaySnapshots.set(savedLookId, id)
        const actionId = `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`
        actions.set(id, { savedLookId, actionId })
      }
      return status(input)
    },
    undo(input: WearLogUndoInput) {
      undos.push(input)
      if (input.wornOn !== wornOn) {
        return { status: 409, body: { statusCode: 409, message: 'WEAR_LOG_STALE_DAY' } }
      }
      if (findAction(input)?.actionId !== input.actionId) {
        return {
          status: 409,
          body: { statusCode: 409, message: 'WEAR_LOG_STALE_ACTION' },
        }
      }
      actions.delete(key(input))
      return { status: 200, body: status(input) }
    },
  }
}
