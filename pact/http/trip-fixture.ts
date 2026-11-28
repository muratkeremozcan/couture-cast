// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import type {
  TripDetail,
  TripPackingItem,
  TripSummary,
} from '@couture/api-client/contracts/http'

export const tripSummary = {
  id: 'pact-trip',
  destination: { label: 'Seattle', timeZone: 'America/Los_Angeles' },
  startDate: '2027-03-13',
  endDate: '2027-03-14',
} satisfies TripSummary

export const tripLocationId = 'pact-seattle'
export const tripSavedLookId = 'pact-saved-look'

export const tripPackingItem = {
  kind: 'catalog',
  itemId: 'sample:g:loafers',
  category: 'shoes',
  label: 'Loafers',
  checked: false,
  revision: 0,
} satisfies TripPackingItem

export function tripDetail(selection?: { date: string; lookId: string }): TripDetail {
  return {
    ...tripSummary,
    days: [tripSummary.startDate, tripSummary.endDate].map((date, index) => ({
      date,
      forecast: index === 0 ? null : { condition: 'rain', highC: 14, lowC: 7 },
      savedLookId: selection?.date === date ? selection.lookId : null,
      ...(selection?.date === date && {
        savedLook: { title: 'Rain layers', lookId: 'office-oxford' },
      }),
    })),
  }
}
