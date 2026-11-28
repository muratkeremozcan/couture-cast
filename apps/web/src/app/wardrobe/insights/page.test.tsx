// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
import type { ClosetInsightsResponse } from '@couture/api-client/contracts/http'
import { createReadyGarmentFixture } from '@couture/api-client/testing/wardrobe-fixtures'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'
import { getI18n } from '../../../i18n'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../../lib/wardrobe'
import * as webSession from '../../../lib/use-web-session'
import {
  FIXTURE_ACCESS_TOKEN,
  signInFixtureMember,
} from '../../../test-utils/member-session'
import { useMswHandlers } from '../../../test-utils/msw/runtime'
import { ClosetInsightsSummary } from '../closet-insights'
import ClosetInsightsPage from './page'

vi.mock('next/navigation', () => ({
  usePathname: () => '/wardrobe/insights',
  useRouter: () => ({ prefetch: vi.fn() }),
}))
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))

const PATH = '*/api/v1/wardrobe/closet-insights'
const empty = {
  activeGarmentCount: 0,
  wornGarmentCount: 0,
  usagePercent: null,
  mostWorn: [],
  notWorn: [],
}
const unworn = {
  ...empty,
  activeGarmentCount: 1,
  usagePercent: 0,
  notWorn: [{ garmentId: 'closet:item/top', label: 'Linen top' }],
}
const worn = {
  ...unworn,
  wornGarmentCount: 1,
  usagePercent: 100,
  notWorn: [],
  mostWorn: [{ garmentId: 'closet:item/top', label: 'Linen top', wearCount: 1 }],
}

afterEach(() => {
  window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY)
  vi.restoreAllMocks()
})

it('[7.32-WEB] shows the ranked garment and links to its Closet detail', async () => {
  signInFixtureMember()
  useMswHandlers(
    http.get(PATH, ({ request }) => {
      if (request.headers.get('Authorization') !== `Bearer ${FIXTURE_ACCESS_TOKEN}`) {
        return new HttpResponse(null, { status: 401 })
      }
      return HttpResponse.json({ data: worn })
    })
  )

  render(<ClosetInsightsPage />)

  const mostWorn = await screen.findByRole('region', { name: 'Most worn' })
  const garment = within(mostWorn).getByRole('link', { name: /linen top/i })
  expect(garment).toHaveTextContent('1 wear')
  expect(garment).toHaveAttribute('href', '/wardrobe?garment=closet%3Aitem%2Ftop')
  expect(
    within(screen.getByRole('region', { name: 'Not worn in 30 days' })).getByText(
      'None yet'
    )
  ).toBeVisible()
  expect(screen.getByTestId('app-top-bar-back')).toHaveAttribute('href', '/wardrobe')
})

it('[7.32-WEB] retries a temporary failure and shows 0% for an unworn closet', async () => {
  signInFixtureMember()
  const user = userEvent.setup()
  let reads = 0
  useMswHandlers(
    http.get(PATH, () => {
      reads += 1
      return reads === 1
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json({ data: unworn })
    })
  )

  render(<ClosetInsightsPage />)

  expect(await screen.findByText('Could not load closet insights.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(
    await screen.findByText('You wore 0% of your closet in the last 30 days')
  ).toBeVisible()
  expect(
    within(screen.getByRole('region', { name: 'Most worn' })).getByText('None yet')
  ).toBeVisible()
  expect(
    within(screen.getByRole('region', { name: 'Not worn in 30 days' })).getByRole(
      'link',
      { name: 'Linen top' }
    )
  ).toBeVisible()
  expect(reads).toBe(2)
})

it('[7.32-WEB] shows No garments yet and refreshes the collapsed row on page restoration', async () => {
  signInFixtureMember()
  let result: ClosetInsightsResponse['data'] = empty
  useMswHandlers(http.get(PATH, () => HttpResponse.json({ data: result })))

  render(
    <I18nextProvider i18n={getI18n()}>
      <ClosetInsightsSummary enabled garments={[]} />
    </I18nextProvider>
  )

  const summary = await screen.findByRole('link', { name: 'No garments yet' })
  expect(summary).toBeVisible()
  expect(summary).toHaveAttribute('href', '/wardrobe/insights')
  result = worn
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
  expect(
    await screen.findByRole('link', {
      name: 'You wore 100% of your closet in the last 30 days',
    })
  ).toBeVisible()
})

it('[7.32-WEB] keeps the slot but clears stale usage until settled inventory has fresh insights', async () => {
  signInFixtureMember()
  const garment = createReadyGarmentFixture({ id: 'closet:item/top' })
  const recheck = vi.fn()
  let changed = false
  let release!: () => void
  const answer = new Promise<void>((resolve) => {
    release = resolve
  })
  useMswHandlers(
    http.get(PATH, async () => {
      if (!changed) return HttpResponse.json({ data: empty })
      recheck()
      await answer
      return HttpResponse.json({ data: worn })
    })
  )

  const view = render(<ClosetInsightsSummary enabled garments={[]} />)
  expect(await screen.findByRole('link', { name: 'No garments yet' })).toBeVisible()
  const slot = screen.getByTestId('closet-insights-slot')

  try {
    changed = true
    view.rerender(<ClosetInsightsSummary enabled garments={[garment]} />)
    await waitFor(() => expect(recheck).toHaveBeenCalledOnce())
    expect(screen.getByTestId('closet-insights-slot')).toBe(slot)
    expect(within(slot).queryByRole('link')).toBeNull()
  } finally {
    release()
  }

  expect(
    await within(slot).findByRole('link', {
      name: 'You wore 100% of your closet in the last 30 days',
    })
  ).toBeVisible()
})

it('[7.32-WEB] clears the summary when private access is denied', async () => {
  signInFixtureMember()
  useMswHandlers(http.get(PATH, () => new HttpResponse(null, { status: 403 })))

  render(
    <I18nextProvider i18n={getI18n()}>
      <ClosetInsightsSummary enabled garments={[]} />
      <ClosetInsightsPage />
    </I18nextProvider>
  )

  expect(await screen.findByText('Closet insights are unavailable.')).toBeVisible()
  await waitFor(() => expect(screen.queryByTestId('closet-insights-link')).toBeNull())
  expect(screen.queryByRole('region', { name: 'Most worn' })).toBeNull()
})

it('[7.32-PRIVATE] keeps insights hidden on a signed-out direct visit', async () => {
  const read = vi.fn()
  useMswHandlers(
    http.get(PATH, () => {
      read()
      return HttpResponse.json({ data: worn })
    })
  )

  render(
    <>
      <ClosetInsightsSummary enabled garments={[]} />
      <ClosetInsightsPage />
    </>
  )

  expect(await screen.findByText('Closet insights are unavailable.')).toBeVisible()
  expect(screen.queryByTestId('closet-insights-link')).toBeNull()
  expect(read).not.toHaveBeenCalled()
})

it('[7.32-WEB] delegates the retry to session recovery if verification is unavailable', async () => {
  const retrySession = vi.fn()
  vi.spyOn(webSession, 'useMemberSession').mockReturnValue({
    status: 'unavailable',
    owner: null,
    retry: retrySession,
  })
  const user = userEvent.setup()
  render(<ClosetInsightsPage />)

  expect(screen.getByText('Could not load closet insights.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retrySession).toHaveBeenCalledOnce()
})

it('[P0] [7.32-PRIVATE] hides prior insights during a same-member focus recheck that denies access', async () => {
  signInFixtureMember()
  const recheck = vi.fn()
  let refreshed = false
  let release!: () => void
  const answer = new Promise<void>((resolve) => {
    release = resolve
  })
  useMswHandlers(
    http.get(PATH, async () => {
      if (!refreshed) return HttpResponse.json({ data: worn })
      recheck()
      await answer
      return new HttpResponse(null, { status: 403 })
    })
  )

  render(<ClosetInsightsPage />)

  expect(await screen.findByRole('link', { name: /linen top/i })).toBeVisible()
  try {
    refreshed = true
    fireEvent.focus(window)
    await waitFor(() => expect(recheck).toHaveBeenCalledOnce())
    expect(screen.queryByRole('link', { name: /linen top/i })).toBeNull()
    const detail = within(screen.getByTestId('closet-insights-screen'))
    expect(detail.getByRole('status')).toHaveTextContent('Loading closet insights')
  } finally {
    release()
  }

  expect(await screen.findByText('Closet insights are unavailable.')).toBeVisible()
  expect(screen.queryByRole('link', { name: /linen top/i })).toBeNull()
})
