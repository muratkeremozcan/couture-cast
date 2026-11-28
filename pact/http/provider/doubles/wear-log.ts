import type { WardrobeWearLogService } from '../../../../apps/api/src/modules/wardrobe/wardrobe-wear-log.service.js'

const wornOn = '2026-11-20'
const actionId = '00000000-0000-4000-8000-000000000731'

/** Each Pact interaction starts from its own fixture state, regardless of verifier order. */
export const wearLogDouble = {
  status: (_actor, { selection }) =>
    Promise.resolve({
      data: {
        wornOn,
        logged: true,
        actionId,
        savedLookId:
          selection.kind === 'saved-look' ? selection.savedLookId : 'wear-wardrobe-today',
      },
    }),
  log: (_actor, input) =>
    Promise.resolve({
      data: {
        wornOn: input.wornOn,
        logged: true,
        actionId,
        savedLookId: 'wear-wardrobe-today',
      },
    }),
  undo: (_actor, { selection, wornOn }) =>
    Promise.resolve({
      data: {
        wornOn,
        logged: false,
        actionId: null,
        savedLookId: selection.kind === 'saved-look' ? selection.savedLookId : null,
      },
    }),
} satisfies Pick<WardrobeWearLogService, 'status' | 'log' | 'undo'>
