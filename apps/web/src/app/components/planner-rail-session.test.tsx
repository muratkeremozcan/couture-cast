// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
// Learning path Step 58: Production follow-ups after the project close.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Production follow-up (2026-11-19), same root cause as the owner's /settings report on
// production 8b0fed06: the Home planner rail asked once, on mount, whether this tab held the
// verified bearer. A new tab or a reload gets it only after the session bridge verifies the stored
// session, so an entitled member saw the locked "Get Premium" panel (since CC-7.12 the free
// preview, `plan-free-preview`) and the rail never looked again. It now follows the session: still checking (no free preview, no read) while verification
// is pending, one read per member with that member's bearer, and nothing of one member kept for
// the next. The /settings browser proof is playwright/tests/settings-sections-real-session.spec.ts.
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../i18n'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../lib/wardrobe'
import { signInFixtureMember } from '../../test-utils/member-session'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import { settle } from '../../test-utils/request-barrier'
import type * as WebSession from '../../lib/web-session'
import { PREMIUM_REQUIRED_MESSAGE } from '@couture/api-client/contracts/http'
import { PlannerRail } from './planner-rail'

/** The session bridge's state, driven by hand: who verification named, and its pending answer. */
const session = vi.hoisted(() => ({
  identity: null as string | null,
  stored: false,
  /** Every verification asked for and not yet answered: a section may join one in flight. */
  verifiers: [] as ((token: string | undefined) => void)[],
}))

vi.mock('../../lib/web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof WebSession>()),
  webSessionIdentity: () => session.identity,
  hasStoredWebSession: () => session.stored,
  resolveWebSessionToken: () =>
    new Promise<string | undefined>((resolve) => {
      session.verifiers.push(resolve)
    }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/settings',
}))

/** What the session bridge does when verification names (or clears) the member. */
function publish(change: { identity: string | null; bearer: string | null }) {
  act(() => {
    session.identity = change.identity
    if (change.bearer === null)
      window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY)
    else window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, change.bearer)
    window.dispatchEvent(new Event('couture:session'))
  })
}

async function finishVerification(token: string | undefined) {
  await act(async () => {
    for (const verify of session.verifiers.splice(0)) verify(token)
    await Promise.resolve()
  })
}

/** Every member-owned read's bearer, in order. */
let bearers: (string | null)[]

function renderSection() {
  return render(
    <I18nextProvider i18n={getI18n()}>
      <main>
        <PlannerRail isOpen onClose={vi.fn()} variant="rail" />
      </main>
    </I18nextProvider>
  )
}

function resetSession() {
  bearers = []
  session.identity = null
  session.stored = false
  session.verifiers = []
}

const PLANNER_PATH = '/api/v1/commerce/premium/planner'
const DATES = [
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
]
/** An entitled member's week, every day still generating: enough to render the rail. */
const WEEK = {
  data: {
    locationId: 'location-1',
    timezone: 'America/Chicago',
    anchorDate: DATES[0],
    daysReady: 0,
    days: DATES.map((planDate) => ({
      status: 'error',
      planDate,
      errorCode: 'generation_failed',
      retryable: true,
    })),
  },
}

const READY_WEEK = {
  data: {
    ...WEEK.data,
    daysReady: 1,
    days: [
      {
        status: 'ready',
        planDate: DATES[0],
        version: 1,
        weather: {
          confidence: 'unavailable',
          freshness: null,
          condition: 'unknown',
          temperatureLow: null,
          temperatureHigh: null,
        },
        isStarterWardrobe: true,
        outfits: ['morning', 'midday', 'evening'].map((scenario) => ({
          id: `starter-${scenario}`,
          scenario,
          garmentIds: ['starter-top'],
          displayGarments: [],
          reasoningBadges: [],
          comfortNotes: 'Layer for the morning.',
          shopThisLook: null,
        })),
      },
      ...WEEK.data.days.slice(1),
    ],
  },
}

const freePreview = () => screen.queryByTestId('plan-free-preview')
const days = () => screen.queryByTestId('planner-days')
const choice = () => screen.getByRole('button', { name: /^Times of day,/ })
const preferenceKey = (member: string) => `couturecast.planner-time-slots.v2.${member}`
const legacyKey = (member: string) => `couturecast.planner-looks-per-day.v1.${member}`

function chooseSlot(name: string) {
  if (choice().getAttribute('aria-expanded') === 'false') fireEvent.click(choice())
  fireEvent.click(screen.getByRole('checkbox', { name }))
}

describe('PlannerRail follows the web session', () => {
  beforeEach(async () => {
    resetSession()
    useMswHandlers(
      // member-1 is entitled; member-2 is signed in without Premium.
      http.get(PLANNER_PATH, ({ request }) => {
        const bearer = request.headers.get('authorization')
        bearers.push(bearer)
        if (bearer === 'Bearer token-1') return HttpResponse.json(WEEK)
        return HttpResponse.json(
          { statusCode: 403, message: PREMIUM_REQUIRED_MESSAGE, error: 'Forbidden' },
          { status: 403 }
        )
      })
    )
    await getI18n().changeLanguage('en-US')
  })

  afterEach(() => {
    window.sessionStorage.clear()
  })

  it('PLANNER-SESSION-WEB-01 a new tab keeps checking through verification, then reads once with the fresh bearer', async () => {
    session.stored = true
    renderSection()
    await settle()

    expect(freePreview()).toBeNull()
    expect(bearers).toEqual([])

    publish({ identity: 'member-1', bearer: 'token-1' })
    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()
    expect(freePreview()).toBeNull()

    await finishVerification('token-1')
    publish({ identity: 'member-1', bearer: 'token-1' })
    await settle()
    expect(bearers).toEqual(['Bearer token-1'])
  })

  it('PLANNER-SESSION-WEB-02 a reload with a stale bearer reads only with the fresh one', async () => {
    session.stored = true
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'stale-token')
    renderSection()
    await settle()
    expect(freePreview()).toBeNull()
    expect(bearers).toEqual([])

    publish({ identity: null, bearer: null })
    await settle()
    expect(freePreview()).toBeNull()

    publish({ identity: 'member-1', bearer: 'token-1' })
    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()
    await settle()
    expect(bearers).toEqual(['Bearer token-1'])
  })

  it('PLANNER-SESSION-WEB-03 locks only once verification ends without a member', async () => {
    session.stored = true
    renderSection()
    await settle()
    expect(freePreview()).toBeNull()

    session.stored = false
    await finishVerification(undefined)
    publish({ identity: null, bearer: null })

    expect(await screen.findByTestId('plan-free-preview')).toBeInTheDocument()
    expect(bearers).toEqual([])
  })

  it("PLANNER-SESSION-WEB-04 the next member never sees the last member's week, and sign-out keeps none", async () => {
    session.stored = true
    session.identity = 'member-1'
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'token-1')
    renderSection()
    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()

    publish({ identity: null, bearer: null })
    publish({ identity: 'member-2', bearer: 'token-2' })
    expect(await screen.findByTestId('plan-free-preview')).toBeInTheDocument()
    expect(days()).toBeNull()
    await settle()
    expect(bearers).toEqual(['Bearer token-1', 'Bearer token-2'])

    session.stored = false
    publish({ identity: null, bearer: null })
    await settle()
    expect(freePreview()).toBeInTheDocument()
    expect(days()).toBeNull()
    expect(bearers).toHaveLength(2)
  })

  it('loads legacy counts and fences current time slots to each verified member', async () => {
    const memberA = 'planner-slots-member-a'
    const memberB = 'planner-slots-member-b'
    window.localStorage.setItem(legacyKey(memberA), '2')
    useMswHandlers(http.get(PLANNER_PATH, () => HttpResponse.json(READY_WEEK)))
    session.stored = true
    publish({ identity: memberA, bearer: 'token-a' })
    const rail = renderSection()
    const expectSelected = (slots: RegExp) =>
      waitFor(() => expect(choice()).toHaveAccessibleName(slots))

    try {
      await expectSelected(/^Times of day, Morning.*Midday$/)
      chooseSlot('Midday')
      chooseSlot('Evening')
      chooseSlot('Morning')
      await expectSelected(/^Times of day, Evening$/)
      expect(window.localStorage.getItem(preferenceKey(memberA))).toBe('evening')
      expect(window.localStorage.getItem(legacyKey(memberA))).toBe('2')

      publish({ identity: memberB, bearer: 'token-b' })
      await expectSelected(/^Times of day, Morning$/)
      expect(choice()).toHaveAttribute('aria-expanded', 'false')
      chooseSlot('Midday')
      chooseSlot('Morning')
      await expectSelected(/^Times of day, Midday$/)

      session.stored = false
      publish({ identity: null, bearer: null })
      expect(await screen.findByTestId('plan-free-preview')).toBeInTheDocument()
      expect(screen.queryByTestId('planner-time-of-day')).toBeNull()

      session.stored = true
      publish({ identity: memberA, bearer: 'token-a' })
      await expectSelected(/^Times of day, Evening$/)
      publish({ identity: memberB, bearer: 'token-b' })
      await expectSelected(/^Times of day, Midday$/)
    } finally {
      rail.unmount()
      for (const member of [memberA, memberB]) {
        window.localStorage.removeItem(preferenceKey(member))
        window.localStorage.removeItem(legacyKey(member))
      }
    }
  })

  it('defaults malformed current storage and keeps the choice when a write is blocked', async () => {
    const member = 'planner-blocked-storage'
    const key = preferenceKey(member)
    window.localStorage.setItem(key, '4')
    window.localStorage.setItem(legacyKey(member), '3')
    useMswHandlers(http.get(PLANNER_PATH, () => HttpResponse.json(READY_WEEK)))
    session.stored = true
    publish({ identity: member, bearer: 'token-blocked-storage' })
    const rail = renderSection()
    const write = vi.spyOn(Storage.prototype, 'setItem')

    try {
      await waitFor(() => expect(choice()).toHaveAccessibleName('Times of day, Morning'))
      write.mockImplementationOnce(() => {
        throw new Error('storage blocked')
      })
      chooseSlot('Midday')
      expect(choice()).toHaveAccessibleName(/^Times of day, Morning.*Midday$/)
      expect(screen.getAllByTestId(/^planner-outfit-/)).toHaveLength(2)
      expect(write).toHaveBeenCalledWith(key, 'morning,midday')
      expect(window.localStorage.getItem(key)).toBe('4')
    } finally {
      rail.unmount()
      write.mockRestore()
      window.localStorage.removeItem(key)
      window.localStorage.removeItem(legacyKey(member))
    }
  })

  it('keeps bearer-only choices local to the mounted member and performs no preference writes', async () => {
    signInFixtureMember('test-token-planner-a')
    useMswHandlers(http.get(PLANNER_PATH, () => HttpResponse.json(READY_WEEK)))
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const rail = renderSection()
    try {
      await waitFor(() => expect(choice()).toHaveAccessibleName('Times of day, Morning'))
      chooseSlot('Evening')
      expect(choice()).toHaveAccessibleName(/^Times of day, Morning.*Evening$/)
      publish({ identity: null, bearer: 'test-token-planner-b' })
      await waitFor(() => expect(choice()).toHaveAccessibleName('Times of day, Morning'))
      chooseSlot('Midday')
      expect(choice()).toHaveAccessibleName(/^Times of day, Morning.*Midday$/)
      publish({ identity: null, bearer: 'test-token-planner-a' })
      await waitFor(() => expect(choice()).toHaveAccessibleName('Times of day, Morning'))
      expect(write.mock.contexts).not.toContain(window.localStorage)
    } finally {
      rail.unmount()
      write.mockRestore()
    }
  })

  it('defaults an unreadable stored selection and keeps the chooser usable', async () => {
    const member = 'planner-unreadable-storage'
    const key = preferenceKey(member)
    window.localStorage.setItem(key, 'evening')
    useMswHandlers(http.get(PLANNER_PATH, () => HttpResponse.json(READY_WEEK)))
    session.stored = true
    publish({ identity: member, bearer: 'token-unreadable-storage' })
    const storage = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    })
    try {
      renderSection()
      await waitFor(() => expect(choice()).toHaveAccessibleName('Times of day, Morning'))
      chooseSlot('Midday')
      expect(choice()).toHaveAccessibleName(/^Times of day, Morning.*Midday$/)
      expect(screen.getAllByTestId(/^planner-outfit-/)).toHaveLength(2)
      expect(storage).toHaveBeenCalled()
    } finally {
      storage.mockRestore()
      expect(window.localStorage.getItem(key)).toBe('evening')
      window.localStorage.removeItem(key)
    }
  })

  // Settings Codex review 1, finding 4: a denial of member-1's superseded token is not a sign-out.
  it('PLANNER-SESSION-WEB-05 a late 401 for the old token after a same-member rotation reads again with the fresh one', async () => {
    let releaseOld!: () => void
    const old = new Promise<void>((resolve) => {
      releaseOld = resolve
    })
    useMswHandlers(
      http.get(PLANNER_PATH, async ({ request }) => {
        const bearer = request.headers.get('authorization')
        bearers.push(bearer)
        if (bearer === 'Bearer token-1a') {
          await old
          return HttpResponse.json(
            { statusCode: 401, message: 'Unauthorized', error: 'Unauthorized' },
            { status: 401 }
          )
        }
        return HttpResponse.json(WEEK)
      })
    )
    session.stored = true
    session.identity = 'member-1'
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'token-1a')
    renderSection()
    await waitFor(() => expect(bearers).toEqual(['Bearer token-1a']))

    publish({ identity: 'member-1', bearer: 'token-1b' })
    await settle()
    // The rotation alone starts no second read; only the denial of the old token does.
    expect(bearers).toEqual(['Bearer token-1a'])
    await act(async () => {
      releaseOld()
      await Promise.resolve()
    })

    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()
    expect(freePreview()).toBeNull()
    expect(bearers).toEqual(['Bearer token-1a', 'Bearer token-1b'])
  })

  it('PLANNER-SESSION-WEB-05b control: an old read that succeeds after a same-member rotation is kept, with no second read', async () => {
    let releaseOld!: () => void
    const old = new Promise<void>((resolve) => {
      releaseOld = resolve
    })
    useMswHandlers(
      http.get(PLANNER_PATH, async ({ request }) => {
        const bearer = request.headers.get('authorization')
        bearers.push(bearer)
        if (bearer === 'Bearer token-1a') {
          await old
          // Answers as member-1's fresh read would.
        }
        return HttpResponse.json(WEEK)
      })
    )
    session.stored = true
    session.identity = 'member-1'
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'token-1a')
    renderSection()
    await waitFor(() => expect(bearers).toEqual(['Bearer token-1a']))

    publish({ identity: 'member-1', bearer: 'token-1b' })
    await settle()
    // The rotation alone starts no second read; only the denial of the old token does.
    expect(bearers).toEqual(['Bearer token-1a'])
    await act(async () => {
      releaseOld()
      await Promise.resolve()
    })

    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()
    expect(freePreview()).toBeNull()
    await settle()
    expect(bearers).toEqual(['Bearer token-1a'])
  })
})

// Settings Codex review 2, finding 2: the bridge keeps member-1's old bearer installed until the
// replacement verifies, so the old read's 401 can arrive first. It is not a sign-out: the
// section waits for that verification and reads once with the fresh token. (The 401 arriving
// after the fresh token was published is the rotation case above.)
describe('a 401 while the bridge still verifies a replacement token', () => {
  beforeEach(async () => {
    resetSession()
    await getI18n().changeLanguage('en-US')
  })

  afterEach(() => {
    window.sessionStorage.clear()
  })

  it('PLANNER-SESSION-WEB-06 waits for the verification, then reads once with the fresh token', async () => {
    let releaseOld!: () => void
    const old = new Promise<void>((resolve) => {
      releaseOld = resolve
    })
    useMswHandlers(
      http.get(PLANNER_PATH, async ({ request }) => {
        const bearer = request.headers.get('authorization')
        bearers.push(bearer)
        if (bearer === 'Bearer token-1a') {
          await old
          return HttpResponse.json(
            { statusCode: 401, message: 'Unauthorized', error: 'Unauthorized' },
            { status: 401 }
          )
        }
        return HttpResponse.json(WEEK)
      })
    )
    session.stored = true
    session.identity = 'member-1'
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'token-1a')
    renderSection()
    await waitFor(() => expect(bearers).toEqual(['Bearer token-1a']))

    // The old token is denied while it is still the installed one.
    expect(session.verifiers).toHaveLength(0)
    await act(async () => {
      releaseOld()
      await Promise.resolve()
    })
    await settle()
    expect(freePreview()).toBeNull()
    expect(bearers).toEqual(['Bearer token-1a'])

    // The denial joined the bridge's verification while the old token is still installed.
    await waitFor(() => expect(session.verifiers.length).toBeGreaterThan(0))
    expect(window.sessionStorage.getItem(WEB_ACCESS_TOKEN_STORAGE_KEY)).toBe('token-1a')
    expect(freePreview()).toBeNull()
    expect(bearers).toEqual(['Bearer token-1a'])

    // As the bridge does: install and publish member-1's fresh token, then answer the
    // verification. Publication alone starts no read; the retry waits for the verification.
    publish({ identity: 'member-1', bearer: 'token-1b' })
    await settle()
    expect(bearers).toEqual(['Bearer token-1a'])
    expect(freePreview()).toBeNull()
    await finishVerification('token-1b')

    expect(await screen.findByTestId('planner-days')).toBeInTheDocument()
    expect(freePreview()).toBeNull()
    await settle()
    expect(bearers).toEqual(['Bearer token-1a', 'Bearer token-1b'])
  })
})
