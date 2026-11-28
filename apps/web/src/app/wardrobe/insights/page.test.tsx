// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
import type { ClosetInsightsResponse } from '@couture/api-client/contracts/http'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'
import { getI18n } from '../../../i18n'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../../lib/wardrobe'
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

afterEach(() => window.sessionStorage.removeItem(WEB_ACCESS_TOKEN_STORAGE_KEY))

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
  expect(await screen.findByText('You wore 0% of your closet this month')).toBeVisible()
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

it('[7.32-WEB] shows No garments yet and refreshes the collapsed row on focus', async () => {
  signInFixtureMember()
  let result: ClosetInsightsResponse['data'] = empty
  useMswHandlers(http.get(PATH, () => HttpResponse.json({ data: result })))

  render(
    <I18nextProvider i18n={getI18n()}>
      <ClosetInsightsSummary enabled garments={[]} />
    </I18nextProvider>
  )

  expect(screen.getByRole('link', { name: 'Closet insights' })).toHaveAttribute(
    'href',
    '/wardrobe/insights'
  )
  expect(await screen.findByRole('link', { name: 'No garments yet' })).toBeVisible()
  result = worn
  fireEvent.focus(window)
  expect(
    await screen.findByRole('link', { name: 'You wore 100% of your closet this month' })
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
