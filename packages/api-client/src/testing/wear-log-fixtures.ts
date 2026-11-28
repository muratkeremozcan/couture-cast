// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import {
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
      ? (todaySnapshots.get(selection.savedLookId) ?? selection.savedLookId)
      : JSON.stringify(
          selection.composition.map(({ slotIndex, category, kind, itemId }) => [
            slotIndex,
            category,
            kind,
            itemId,
          ])
        )
  const status = (input: WearLogStatusInput) => {
    const action = actions.get(key(input))
    return action
      ? { data: { ...action, logged: true, wornOn } }
      : unloggedWearFixture(input, wornOn)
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
      actions.delete(key(input))
      return status(input)
    },
  }
}
