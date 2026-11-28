// Learning path Step 88: Wear log.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-88-wear-log
import type { PactV4 } from '@pact-foundation/pact'
import { setJsonContent } from '@seontechnologies/pactjs-utils'
import { wearLogResponseSchema } from '@couture/api-client/contracts/http'
import { expect } from 'vitest'
import { pactEventHeaders, type ContractApiClient, type CreateClient } from './shared'

const path = '/api/v1/wardrobe/wear-log'
const wornOn = '2026-11-20'
const actionId = '00000000-0000-4000-8000-000000000731'
const saved = {
  timeZone: 'America/Chicago',
  selection: { kind: 'saved-look', savedLookId: 'wear-wardrobe-saved' } as const,
}
const today = {
  timeZone: 'America/Chicago',
  wornOn,
  selection: {
    kind: 'today' as const,
    outfitId: 'wear-wardrobe-outfit',
    weather: 'clear' as const,
    title: 'Morning outfit',
    composition: [
      {
        slotIndex: 0,
        category: 'top',
        kind: 'garment',
        itemId: 'wear-wardrobe-top',
      } as const,
      {
        slotIndex: 1,
        category: 'shoes',
        kind: 'catalog',
        itemId: 'sample:g:loafers',
      } as const,
    ],
  },
}
const undone = {
  wornOn,
  logged: false,
  savedLookId: saved.selection.savedLookId,
  actionId: null,
}

export const wearLogInteractions = [
  {
    name: 'reads a reopened saved look with a live wear receipt',
    method: 'POST',
    path: `${path}/status`,
    request: saved,
    state: { ...undone, logged: true, actionId },
    call: (client: ContractApiClient) =>
      client.getWearLogStatus({ wearLogStatusInput: saved }),
  },
  {
    name: 'logs a Today selection with an owned piece and a catalog piece',
    method: 'PUT',
    path,
    request: today,
    state: { wornOn, logged: true, savedLookId: 'wear-wardrobe-today', actionId },
    call: (client: ContractApiClient) => client.logWear({ wearLogInput: today }),
  },
  {
    name: 'sends the original receipt to undo a persisted saved-look wear',
    method: 'POST',
    path: `${path}/undo`,
    request: { ...saved, wornOn, actionId },
    state: undone,
    call: (client: ContractApiClient) =>
      client.undoWear({ wearLogUndoInput: { ...saved, wornOn, actionId } }),
  },
] as const

export async function verifyWearLogInteraction(
  pact: PactV4,
  createClient: CreateClient,
  interaction: (typeof wearLogInteractions)[number]
) {
  const expected = { data: interaction.state }
  await pact
    .addInteraction()
    .uponReceiving(interaction.name)
    .withRequest(
      interaction.method,
      interaction.path,
      setJsonContent({
        headers: pactEventHeaders,
        body: interaction.request,
      })
    )
    .willRespondWith(
      200,
      setJsonContent({
        headers: { 'Cache-Control': 'private, no-store' },
        body: expected,
      })
    )
    .executeTest(async (server) => {
      const result = await interaction.call(createClient(server))
      expect(wearLogResponseSchema.parse(result)).toEqual(expected)
    })
}
