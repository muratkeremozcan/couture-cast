// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
// Story 5.5 Task 8 owner: the mobile 7-day outfit planner screen.
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
// Story CC-7.12 test owner (TEA): 7.12-NAT-030 (D10, P4, P5): the locked and signed-out states
// render the free Plan preview (`plan-free-preview`: the one line, one `plan-upgrade` to
// `/settings`, or sign-in when signed out, and seven `plan-free-day-*` rows) with no lock panel,
// and `PlannerBody` renders the same states without the screen's own scroll view.
// Test design: _bmad-output/test-artifacts/test-design-7-12-looks-tab-saved-looks-ideas-plans.md.
//
// The mobile counterpart of the (forthcoming) `apps/web/src/app/components/planner-rail`
// live-data suite. The network boundary stays REAL and is driven through MSW, following
// `palette-advisor-screen.test.tsx`: the screen's whole job is turning HTTP outcomes into
// rendered states, and several of those states (403 not-entitled, 503 disabled, 409
// conflict) are reached only by a real rejected request, so stubbing `src/lib/planner`
// would leave exactly the interesting half unproven.
/* eslint-disable @typescript-eslint/await-thenable */
import { http, HttpResponse } from 'msw'
import { act, screen, waitFor, within } from '@testing-library/react'
import { render } from 'vitest-browser-react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Platform } from 'react-native'
import type {
  PlannerDayResult,
  PlannerReadyDay,
  PlannerScenarioOutfit,
} from '@couture/api-client/contracts/http'

// `router` from 'expo-router' is used for the free preview's Upgrade. The real module
// transitively pulls in `expo-asset` -> `expo-modules-core`, which cannot be evaluated
// in this browser test bundle; the same hazard `settings-premium-section.test.tsx`
// and `tab-two-screen.test.tsx` mock around for the same reason.
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }))

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en', regionCode: 'US' }],
}))

vi.mock('@/components/save-feedback/save-feedback-context', async (importOriginal) => ({
  ...(await importOriginal<typeof saveFeedbackContext>()),
  dispatchMobileAnnouncement: vi.fn(),
}))

import * as saveFeedbackContext from '@/components/save-feedback/save-feedback-context'
import i18n, { initI18n } from '../lib/i18n'
import { server } from '../test-utils/msw/server'
import { press } from '../test-utils/press'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '../lib/mobile-auth'
import { router } from 'expo-router'
import { PlannerBody, PlannerScreen } from '../features/premium/planner-screen'

const PLANNER_ROUTE = '*/api/v1/commerce/premium/planner'

const DATES = [
  '2026-09-07',
  '2026-09-08',
  '2026-09-09',
  '2026-09-10',
  '2026-09-11',
  '2026-09-12',
  '2026-09-13',
] as const

function outfit(
  scenario: PlannerScenarioOutfit['scenario'],
  overrides: Partial<PlannerScenarioOutfit> = {}
): PlannerScenarioOutfit {
  return {
    id: `outfit-${scenario}`,
    scenario,
    garmentIds: ['garment-1'],
    reasoningBadges: [],
    comfortNotes: `${scenario} comfort notes`,
    capsuleId: null,
    capsuleName: null,
    autoFilledGarmentIds: [],
    displayGarments: [{ id: 'garment-1', category: 'top', imageAccess: null }],
    shopThisLook: null,
    ...overrides,
  }
}

function readyDay(
  planDate: string,
  overrides: Partial<PlannerReadyDay> = {}
): PlannerReadyDay {
  return {
    status: 'ready',
    planDate,
    version: 1,
    weather: {
      confidence: 'hourly',
      freshness: 'fresh',
      condition: 'clear',
      temperatureLow: 12,
      temperatureHigh: 20,
    },
    isStarterWardrobe: false,
    outfits: [outfit('morning'), outfit('midday'), outfit('evening')],
    ...overrides,
  }
}

function errorDay(planDate: string): PlannerDayResult {
  return { status: 'error', planDate, errorCode: 'generation_failed', retryable: true }
}

function readyWeek(days: PlannerDayResult[] = DATES.map((d) => readyDay(d))) {
  return {
    locationId: 'location-1',
    timezone: 'America/New_York',
    anchorDate: DATES[0],
    daysReady: days.filter((d) => d.status === 'ready').length,
    days,
  }
}

function servePlanner(data: ReturnType<typeof readyWeek>) {
  server.use(http.get(PLANNER_ROUTE, () => HttpResponse.json({ data })))
}

const errorEnvelope = (statusCode: number, message: string) =>
  HttpResponse.json({ statusCode, message, error: 'Error' }, { status: statusCode })

/** Every API path the screen requests from now on; the recorder answers none of them. */
function recordApiRequests() {
  const requests: string[] = []
  server.use(
    http.all('*/api/*', ({ request }) => {
      requests.push(new URL(request.url).pathname)
    })
  )
  return requests
}

/**
 * 7.12-NAT-030: the free Plan preview, the one line and one Upgrade above a seven day sample week,
 * with no lock panel, lock string or planner intro anywhere on the screen.
 */
async function expectFreePlanPreview() {
  const preview = await screen.findByTestId('plan-free-preview')
  expect(preview).toHaveTextContent(i18n.t('looks.freePlan.line'))
  expect(i18n.t('looks.freePlan.line')).toBe(
    'With Premium, you can plan what to wear all week.'
  )
  const upgrades = screen.getAllByTestId('plan-upgrade')
  expect(upgrades).toHaveLength(1)
  expect(upgrades[0]).toHaveTextContent(i18n.t('looks.freePlan.upgrade'))
  expect(preview.contains(upgrades[0]!)).toBe(true)
  const days = Array.from({ length: 7 }, (_, offset) =>
    within(preview).getByTestId(`plan-free-day-${offset}`)
  )
  expect(within(preview).queryByTestId('plan-free-day-7')).toBeNull()
  for (const day of days) expect(day.textContent?.trim().length).toBeGreaterThan(0)
  // P4: the line and Upgrade sit above the sample week.
  expect(upgrades[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    days[0]!.getBoundingClientRect().top + 0.5
  )
  // D10: the lock panel and its strings are gone, and the free line replaces the intro.
  expect(screen.queryByTestId('planner-locked')).toBeNull()
  expect(screen.queryByTestId('planner-locked-cta')).toBeNull()
  expect(document.body.textContent).not.toContain('Premium feature')
  expect(document.body.textContent).not.toContain('Get Premium')
  expect(document.body.textContent).not.toContain(
    i18n.t('commerce.premium.planner.intro')
  )
  return upgrades[0]!
}

describe('PlannerScreen (Story 5.5)', () => {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
    await initI18n()
    await i18n.changeLanguage('en-US')
  })

  beforeEach(() => {
    vi.mocked(router.push).mockClear()
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
  })

  afterEach(() => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
  })

  it('5.5-MOB-01 shows a loading indicator while the request is in flight', async () => {
    server.use(
      http.get(PLANNER_ROUTE, async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
        return HttpResponse.json({ data: readyWeek() })
      })
    )
    await render(<PlannerScreen />)

    expect(screen.getByTestId('planner-loading')).toBeTruthy()
    await waitFor(() => expect(screen.queryByTestId('planner-loading')).toBeNull())
  })

  it('[7.9 D6] leaves the title to the top bar and keeps the section name', async () => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => undefined)
    await render(<PlannerScreen />)
    await screen.findByTestId('plan-free-preview')

    const section = screen.getByTestId('planner-screen')
    expect(section).toHaveAttribute('aria-label', '7-Day Planner')
    // The stack's AppTopBar shows the route title (Plan since CC-7.11 D9, app/planner.tsx); the
    // body keeps no copy of the section name as a title.
    expect(within(section).queryByText('7-Day Planner')).toBeNull()
    expect(within(section).queryByRole('heading', { name: '7-Day Planner' })).toBeNull()
  })

  it('[P0] [7.12-NAT-030] 5.5-MOB-02 renders the free preview with no session; Upgrade opens sign-in', async () => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => undefined)
    const requests = recordApiRequests()
    await render(<PlannerScreen />)

    const upgrade = await expectFreePlanPreview()
    await press(upgrade)
    // P5: signed out, Upgrade opens sign-in and calls no purchase or entitlement endpoint.
    expect(vi.mocked(router.push).mock.calls).toEqual([['/signin']])
    expect(
      requests.filter((path) => !path.endsWith('/commerce/premium/planner'))
    ).toEqual([])
  })

  it('[P0] [7.12-NAT-030] 5.5-MOB-03 renders the free preview for a signed-in, non-entitled reader (403); Upgrade opens Profile', async () => {
    server.use(
      http.get(PLANNER_ROUTE, () => errorEnvelope(403, 'Premium subscription required.'))
    )
    const requests = recordApiRequests()
    await render(<PlannerScreen />)

    const upgrade = await expectFreePlanPreview()
    await press(upgrade)
    // D10: Upgrade opens Profile's Premium section; it buys nothing itself. The recorder saw
    // the planner read, so an empty remainder is a real observation.
    expect(vi.mocked(router.push).mock.calls).toEqual([['/settings']])
    expect(requests).toContain('/api/v1/commerce/premium/planner')
    expect(
      requests.filter((path) => !path.endsWith('/commerce/premium/planner'))
    ).toEqual([])
  })

  it('[P1] [7.12-NAT-030] PlannerBody renders the free preview without the screen scroll view (Looks Plan)', async () => {
    server.use(
      http.get(PLANNER_ROUTE, () => errorEnvelope(403, 'Premium subscription required.'))
    )
    await render(<PlannerBody />)

    await expectFreePlanPreview()
    expect(screen.queryByTestId('planner-screen')).toBeNull()
  })

  it('[P1] [7.12-NAT-030] PlannerBody renders the entitled week with no free preview', async () => {
    servePlanner(readyWeek())
    await render(<PlannerBody />)

    for (const date of DATES) await screen.findByTestId(`planner-day-${date}`)
    expect(screen.queryByTestId('plan-free-preview')).toBeNull()
    expect(screen.queryByTestId('plan-upgrade')).toBeNull()
    expect(screen.queryByTestId('planner-screen')).toBeNull()
    expect(document.body.textContent).toContain(i18n.t('commerce.premium.planner.intro'))
  })

  it('5.5-MOB-04 renders the disabled notice when the kill switch is off (503)', async () => {
    server.use(
      http.get(PLANNER_ROUTE, () =>
        errorEnvelope(503, 'The premium planner is temporarily unavailable.')
      )
    )
    await render(<PlannerScreen />)

    await screen.findByTestId('planner-disabled')
  })

  it('5.5-MOB-05 renders a retry on an unclassified load failure', async () => {
    server.use(http.get(PLANNER_ROUTE, () => errorEnvelope(500, 'boom')))
    await render(<PlannerScreen />)

    await screen.findByTestId('planner-load-error')
    expect(screen.getByTestId('planner-retry')).toBeTruthy()
  })

  it('5.5-MOB-06 renders all seven ready dates with weather and one look per day by default', async () => {
    servePlanner(readyWeek())
    await render(<PlannerScreen />)

    for (const date of DATES) {
      await screen.findByTestId(`planner-day-${date}`)
    }
    const first = screen.getByTestId(`planner-day-${DATES[0]}`)
    expect(within(first).getAllByTestId(/^planner-outfit-/)).toHaveLength(1)
    expect(within(first).getByTestId('planner-outfit-morning')).toHaveTextContent(
      'Morning'
    )
    expect(first.textContent).toContain('Clear sky')
  })

  it('renders the selected scenarios and restores the count for each member after a return', async () => {
    const memberA = 'native-planner-count-a'
    const memberB = 'native-planner-count-b'
    const date = DATES[0]
    servePlanner(
      readyWeek(
        DATES.map((day) =>
          readyDay(day, {
            outfits: [outfit('evening'), outfit('midday'), outfit('morning')],
          })
        )
      )
    )
    const requests = recordApiRequests()
    setMobileApplicationUserId(memberA)
    const choice = () => screen.getByRole('button', { name: /^Looks per day, [123]$/ })
    const setCount = async (count: number) => {
      if (choice().getAttribute('aria-expanded') === 'false') press(choice())
      const group = await screen.findByRole('radiogroup', { name: 'Looks per day' })
      const option = within(group).getByRole('radio', { name: String(count) })
      option.focus()
      press(option)
      await waitFor(() => expect(option).toBeChecked())
      expect(option).toHaveFocus()
      expect(choice()).toHaveAttribute('aria-expanded', 'true')
    }
    const expectScenarios = async (labels: string[]) => {
      await waitFor(() => {
        expect(choice()).toHaveAccessibleName(`Looks per day, ${labels.length}`)
        const day = within(screen.getByTestId(`planner-day-${date}`))
        const outfits = day.getAllByTestId(/^planner-outfit-/)
        expect(outfits).toHaveLength(labels.length)
        for (const [index, label] of labels.entries()) {
          expect(within(outfits[index]!).getByText(label, { exact: true })).toBeVisible()
          expect(outfits[index]).toHaveTextContent(`${label.toLowerCase()} comfort notes`)
        }
      })
    }

    const morning = ['Morning']
    const throughMidday = [...morning, 'Midday']
    const allScenarios = [...throughMidday, 'Evening']

    try {
      const plan = await render(<PlannerBody />)
      await expectScenarios(morning)
      expect(choice()).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('radiogroup', { name: 'Looks per day' })).toBeNull()
      const initialRequests = [...requests]
      expect(initialRequests).toContain('/api/v1/commerce/premium/planner')
      const blockedWrite = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementationOnce(() => {
          throw new Error('storage blocked')
        })
      try {
        await setCount(2)
        await expectScenarios(throughMidday)
        expect(blockedWrite).toHaveBeenCalledWith(
          `couturecast.planner-looks-per-day.v1.${memberA}`,
          '2'
        )
      } finally {
        blockedWrite.mockRestore()
      }
      for (const labels of [allScenarios, morning, allScenarios]) {
        await setCount(labels.length)
        await expectScenarios(labels)
      }
      const trigger = choice()
      trigger.focus()
      press(trigger)
      await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
      expect(trigger).toHaveFocus()
      expect(screen.queryByRole('radiogroup', { name: 'Looks per day' })).toBeNull()
      expect(requests).toEqual(initialRequests)
      await plan.unmount()

      const reopened = await render(<PlannerBody />)
      await expectScenarios(allScenarios)
      act(() => setMobileApplicationUserId(memberB))
      await expectScenarios(morning)
      await setCount(2)
      await expectScenarios(throughMidday)
      act(() => setMobileApplicationUserId(memberA))
      await expectScenarios(allScenarios)
      act(() => setMobileApplicationUserId(memberB))
      await expectScenarios(throughMidday)
      await reopened.unmount()
    } finally {
      setMobileApplicationUserId(null)
      for (const member of [memberA, memberB]) {
        window.localStorage.removeItem(`couturecast.planner-looks-per-day.v1.${member}`)
      }
    }
  })

  it('uses a single RN Web radio tab stop and restores disclosure focus on Escape', async () => {
    servePlanner(readyWeek())
    await render(<PlannerBody />)
    const trigger = await screen.findByRole('button', { name: 'Looks per day, 1' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const group = await screen.findByRole('radiogroup', { name: 'Looks per day' })
    const radios = within(group).getAllByRole('radio')
    expect(radios).toHaveLength(3)
    const [one, two] = radios
    const day = within(screen.getByTestId(`planner-day-${DATES[0]}`))
    const expectSelected = (count: number) => {
      const selected = radios[count - 1]!
      expect(selected).toHaveFocus()
      expect(selected).toBeChecked()
      expect(radios.filter((radio) => radio.tabIndex === 0)).toEqual([selected])
      expect(
        radios.filter((radio) => radio.getAttribute('aria-checked') === 'true')
      ).toEqual([selected])
      expect(day.getAllByTestId(/^planner-outfit-/)).toHaveLength(count)
    }

    await userEvent.keyboard('{Tab}')
    expect(one).toHaveFocus()
    expectSelected(1)
    for (const [key, count] of [
      ['ArrowLeft', 3],
      ['ArrowRight', 1],
      ['ArrowDown', 2],
      ['ArrowUp', 1],
    ] as const) {
      await userEvent.keyboard(`{${key}}`)
      await waitFor(() => expectSelected(count))
    }
    two!.focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expectSelected(2))
    await userEvent.keyboard('{Tab}')
    expect(day.getByTestId(`planner-reshuffle-${DATES[0]}`)).toHaveFocus()
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expectSelected(2)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    expect(trigger).toHaveAccessibleName('Looks per day, 2')
    expect(trigger).toHaveFocus()
    expect(screen.queryByRole('radiogroup', { name: 'Looks per day' })).toBeNull()
  })

  it('5.5-MOB-07 surfaces degraded weather confidence without a temperature claim', async () => {
    servePlanner(
      readyWeek([
        readyDay(DATES[0], {
          weather: {
            confidence: 'unavailable',
            freshness: null,
            condition: null,
            temperatureLow: null,
            temperatureHigh: null,
          },
        }),
        ...DATES.slice(1).map((d) => readyDay(d)),
      ])
    )
    await render(<PlannerScreen />)

    const unavailable = await screen.findByTestId('planner-weather-unavailable')
    expect(unavailable.textContent).toContain('unavailable')
  })

  it('5.5-MOB-08 renders an isolated error card for a failed date, leaving the rest visible', async () => {
    servePlanner(
      readyWeek([errorDay(DATES[0]), ...DATES.slice(1).map((d) => readyDay(d))])
    )
    await render(<PlannerScreen />)

    await screen.findByTestId('planner-day-error')
    for (const date of DATES.slice(1)) {
      await screen.findByTestId(`planner-day-${date}`)
    }
  })

  it('5.5-MOB-09 retries the whole week from a failed date', async () => {
    let calls = 0
    server.use(
      http.get(PLANNER_ROUTE, () => {
        calls += 1
        return HttpResponse.json({
          data: readyWeek(
            calls === 1
              ? DATES.map((day) => errorDay(day))
              : DATES.map((d) => readyDay(d))
          ),
        })
      })
    )
    await render(<PlannerScreen />)

    const retries = await screen.findAllByTestId('planner-day-error-retry')
    expect(retries).toHaveLength(7)
    expect(screen.queryByTestId('planner-looks-per-day')).toBeNull()
    press(retries[0]!)

    await screen.findByTestId(`planner-day-${DATES[0]}`)
    expect(screen.queryByTestId('planner-day-error')).toBeNull()
    expect(screen.getByRole('button', { name: 'Looks per day, 1' })).toBeVisible()
  })

  it('5.5-MOB-10 reshuffles a day and shows the success notice', async () => {
    servePlanner(readyWeek())
    let sentBody: unknown = null
    server.use(
      http.post(`${PLANNER_ROUTE}/${DATES[0]}/reshuffle`, async ({ request }) => {
        sentBody = await request.json()
        return HttpResponse.json({
          data: {
            day: readyDay(DATES[0], {
              version: 2,
              outfits: [
                outfit('morning', {
                  garmentIds: ['morning-replacement'],
                  comfortNotes: 'reshuffled morning',
                }),
                outfit('midday'),
                outfit('evening'),
              ],
            }),
            unchanged: false,
          },
        })
      })
    )
    await render(<PlannerScreen />)

    await press(await screen.findByTestId(`planner-reshuffle-${DATES[0]}`))

    await waitFor(() =>
      expect(screen.getByTestId(`planner-day-notice-${DATES[0]}`).textContent).toContain(
        'reshuffled'
      )
    )
    expect(sentBody).toEqual({ expectedVersion: 1 })
    expect(screen.getByTestId(`planner-day-${DATES[0]}`).textContent).toContain(
      'reshuffled morning'
    )
  })

  it.each(['ios', 'android'] as const)(
    'presents a hidden-only reshuffle on %s and reveals the changed look when expanded',
    async (os) => {
      const date = DATES[0]
      const message = 'The looks shown stayed the same. Other looks changed.'
      const announce = vi.mocked(saveFeedbackContext.dispatchMobileAnnouncement)
      announce.mockClear()
      servePlanner(readyWeek())
      server.use(
        http.post(`${PLANNER_ROUTE}/${date}/reshuffle`, () =>
          HttpResponse.json({
            data: {
              day: readyDay(date, {
                version: 2,
                outfits: [
                  outfit('morning'),
                  outfit('midday'),
                  outfit('evening', {
                    garmentIds: ['evening-replacement'],
                    displayGarments: [
                      { id: 'evening-replacement', category: 'top', imageAccess: null },
                    ],
                    comfortNotes: 'New evening layers.',
                  }),
                ],
              }),
              unchanged: false,
            },
          })
        )
      )
      const requests = recordApiRequests()
      await render(<PlannerScreen />)
      const reshuffle = await screen.findByTestId(`planner-reshuffle-${date}`)
      const originalPlatform = Object.getOwnPropertyDescriptor(Platform, 'OS')!
      Object.defineProperty(Platform, 'OS', { configurable: true, value: os })
      try {
        expect(screen.queryByTestId(`planner-day-notice-${date}`)).toBeNull()
        expect(announce).not.toHaveBeenCalled()
        press(reshuffle)
        expect(announce).not.toHaveBeenCalled()
        expect(await screen.findByTestId(`planner-day-notice-${date}`)).toHaveTextContent(
          message
        )
        if (os === 'ios') expect(announce).toHaveBeenCalledWith(message, 'polite')
        const day = within(screen.getByTestId(`planner-day-${date}`))
        expect(day.getAllByTestId(/^planner-outfit-/)).toHaveLength(1)
        expect(day.getByTestId('planner-outfit-morning')).toHaveTextContent(
          'morning comfort notes'
        )
        press(screen.getByRole('button', { name: 'Looks per day, 1' }))
        const group = await screen.findByRole('radiogroup', { name: 'Looks per day' })
        press(within(group).getByRole('radio', { name: '3' }))
        await waitFor(() =>
          expect(day.getAllByTestId(/^planner-outfit-/)).toHaveLength(3)
        )
        expect(day.getByTestId('planner-outfit-evening')).toHaveTextContent(
          'New evening layers.'
        )
        expect(requests).toEqual([
          '/api/v1/commerce/premium/planner',
          `/api/v1/commerce/premium/planner/${date}/reshuffle`,
        ])
        expect(announce).toHaveBeenCalledTimes(os === 'ios' ? 1 : 0)
      } finally {
        Object.defineProperty(Platform, 'OS', originalPlatform)
      }
    }
  )

  it('5.5-MOB-11 reports no alternative when the reshuffle leaves the day unchanged', async () => {
    servePlanner(readyWeek())
    server.use(
      http.post(`${PLANNER_ROUTE}/${DATES[0]}/reshuffle`, () =>
        HttpResponse.json({ data: { day: readyDay(DATES[0]), unchanged: true } })
      )
    )
    await render(<PlannerScreen />)

    await press(await screen.findByTestId(`planner-reshuffle-${DATES[0]}`))

    await waitFor(() =>
      expect(screen.getByTestId(`planner-day-notice-${DATES[0]}`).textContent).toContain(
        'No different outfits'
      )
    )
  })

  it('5.5-MOB-12 refreshes the day on a version conflict', async () => {
    servePlanner(readyWeek())
    let getCalls = 0
    server.use(
      http.get(PLANNER_ROUTE, () => {
        getCalls += 1
        return HttpResponse.json({ data: readyWeek() })
      }),
      http.post(`${PLANNER_ROUTE}/${DATES[0]}/reshuffle`, () =>
        errorEnvelope(409, 'This day changed since you last viewed it.')
      )
    )
    await render(<PlannerScreen />)
    await screen.findByTestId(`planner-day-${DATES[0]}`)

    await press(screen.getByTestId(`planner-reshuffle-${DATES[0]}`))

    await waitFor(() =>
      expect(screen.getByTestId(`planner-day-notice-${DATES[0]}`).textContent).toContain(
        'changed since you last viewed it'
      )
    )
    await waitFor(() => expect(getCalls).toBeGreaterThan(1))
  })

  it('5.5-MOB-13 locks all reshuffles and shows busy on only the active date', async () => {
    const [target, other, failed] = DATES
    servePlanner(
      readyWeek(DATES.map((date) => (date === failed ? errorDay(date) : readyDay(date))))
    )
    const requestedDates: string[] = []
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.post(`${PLANNER_ROUTE}/:planDate/reshuffle`, async ({ params }) => {
        const date = String(params['planDate'])
        requestedDates.push(date)
        await pending
        return HttpResponse.json({ data: { day: readyDay(date), unchanged: true } })
      })
    )
    await render(<PlannerScreen />)

    const button = await screen.findByTestId(`planner-reshuffle-${target}`)
    const preview = screen.getByTestId(`planner-preview-outfit-${target}`)
    const next = screen.getByTestId(`planner-reshuffle-${other}`)
    const nextPreview = screen.getByTestId(`planner-preview-outfit-${other}`)
    const retry = screen.getByTestId('planner-day-error-retry')
    const reshuffles = screen.getAllByTestId(/^planner-reshuffle-\d/)
    expect(reshuffles).toHaveLength(6)
    for (const action of reshuffles)
      expect(action).not.toHaveAttribute('aria-disabled', 'true')
    button.focus()
    expect(button).toHaveFocus()

    try {
      await userEvent.keyboard('{Enter}')
      await waitFor(() => expect(requestedDates).toEqual([target]))
      for (const action of reshuffles)
        expect(action).toHaveAttribute('aria-disabled', 'true')
      expect(button).toHaveFocus()
      expect(button.tabIndex).toBe(0)
      expect(
        reshuffles.filter((action) => action.getAttribute('aria-busy') === 'true')
      ).toEqual([button])
      expect(screen.getAllByTestId(/^planner-reshuffle-loading-/)).toEqual([
        within(button).getByTestId(`planner-reshuffle-loading-${target}`),
      ])
      expect(retry).not.toHaveAttribute('aria-disabled', 'true')
      await userEvent.keyboard(' ')
      await userEvent.keyboard('{Enter}')
      press(next)
      expect(button).toHaveFocus()
      for (const stop of [preview, nextPreview, retry]) {
        await userEvent.keyboard('{Tab}')
        expect(stop).toHaveFocus()
      }
      for (const stop of [nextPreview, preview, button]) {
        await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
        expect(stop).toHaveFocus()
      }
      expect(requestedDates).toEqual([target])
    } finally {
      release()
    }

    await waitFor(() => {
      for (const action of reshuffles)
        expect(action).not.toHaveAttribute('aria-disabled', 'true')
      expect(button).not.toHaveAttribute('aria-busy', 'true')
      expect(screen.queryByTestId(`planner-reshuffle-loading-${target}`)).toBeNull()
    })
    expect(button).toHaveFocus()
    expect(requestedDates).toEqual([target])
    await userEvent.keyboard('{Tab}')
    expect(preview).toHaveFocus()
    await userEvent.keyboard('{Tab}')
    expect(next).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(requestedDates).toEqual([target, other]))

    await waitFor(() =>
      expect(screen.getByTestId(`planner-day-notice-${other}`).textContent).toContain(
        'No different outfits'
      )
    )
  })
})
