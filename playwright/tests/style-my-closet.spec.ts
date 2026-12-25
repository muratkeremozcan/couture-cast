// Story CC-9.1 test owner (TEA): Style my closet web E2E (ST-A1, ST-A2, ST-A3, ST-A8, ST-A9).
// Learning path Step 127: Style my closet from a plain request.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-127-style-my-closet-from-a-plain-request
import {
  garmentListClientResponseSchema,
  type GarmentItemContract,
} from '@couture/api-client/contracts/http'
import type { InterceptNetworkCallFn } from '@seontechnologies/playwright-utils/intercept-network-call'
import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { FIXED_NOW, waitForShellSettled } from '../support/helpers/app-shell'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from '../support/helpers/commerce-session'
import { localE2EAccessToken } from '../support/helpers/local-e2e-token'
import { openLooksFixture } from '../support/helpers/looks-fixtures'
import { fixtureOwner } from '../support/helpers/shell-fixtures'

type Tags = Pick<GarmentItemContract, 'category'> & {
  subtype?: string | null
  colorFamily?: string | null
}

const AT = '2026-11-20T12:00:00.000Z'
const MEMBER_A = 'style-closet-member-a'
const MEMBER_B = 'style-closet-member-b'

const garment = (id: string, tags: Tags) => ({
  id,
  status: 'ready',
  retentionStatus: 'active',
  material: null,
  comfortRange: 'mild',
  subtype: null,
  colorFamily: null,
  tagsConfirmedAt: AT,
  fileSizeBytes: 1024,
  mimeType: 'image/png',
  createdAt: AT,
  committedAt: AT,
  imageAccess: null,
  ...tags,
})

const JACKET = garment('jacket', { category: 'outerwear', colorFamily: 'black' })
const JACKET_BLAZER = garment('jacket-blazer', {
  category: 'outerwear',
  colorFamily: 'black',
  subtype: 'blazer',
})
const BOOTS = garment('boots', { category: 'shoes', subtype: 'ankle-boots' })
const HEELS = garment('heels', { category: 'shoes', colorFamily: 'red' })
const CLOSET = [
  JACKET,
  BOOTS,
  HEELS,
  garment('top', { category: 'top', colorFamily: 'white' }),
  garment('blue-top', { category: 'top', colorFamily: 'blue' }),
  garment('pants', { category: 'bottom', colorFamily: 'black' }),
]
const CLOSET_B = [
  garment('b-top', { category: 'top', colorFamily: 'green' }),
  garment('b-pants', { category: 'bottom', colorFamily: 'black' }),
  garment('b-boots', { category: 'shoes', subtype: 'ankle-boots' }),
]

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

async function openPanel(
  page: Page,
  interceptNetworkCall: InterceptNetworkCallFn,
  closet: readonly object[] = CLOSET,
  memberId = MEMBER_A
) {
  const fixture = await openLooksFixture(page, interceptNetworkCall, { memberId })
  void interceptNetworkCall({
    url: '**/api/v1/wardrobe/garments',
    method: 'GET',
    handler: (route) => route.fulfill({ json: { data: closet } }),
  })
  await page.clock.setFixedTime(FIXED_NOW)
  await page.goto('/looks?segment=ideas')
  await waitForShellSettled(page, fixture.router)
  await page.getByTestId('style-closet-open').click()
  await expect(page.getByTestId('style-closet-panel')).toBeVisible()
  return fixture
}

async function ask(page: Page, text: string) {
  await page.getByTestId('style-closet-text').fill(text)
  await page.getByTestId('style-closet-submit').click()
}

test.describe('CC-9.1 Style my closet @local-lane', () => {
  test('[P0] ST-A1/ST-A8: keeps the requested jacket, leaves heels out, swaps, saves and reopens', async ({
    page,
    interceptNetworkCall,
  }) => {
    garmentListClientResponseSchema.parse({ data: CLOSET })
    const { creates } = await openPanel(page, interceptNetworkCall)
    await ask(page, 'dinner outside, use my black jacket, no heels')

    const looks = page.getByTestId('style-closet-look')
    await expect(looks.first()).toBeVisible()
    await expect(page.getByTestId('style-closet-notice-held-out')).toBeVisible()
    for (const look of await looks.all()) {
      await expect(look.getByTestId('style-closet-piece-outerwear')).toHaveAttribute(
        'data-item-id',
        JACKET.id
      )
      await expect(look.getByTestId('style-closet-piece-shoes')).toHaveAttribute(
        'data-item-id',
        BOOTS.id
      )
    }

    await looks.first().getByTestId('style-closet-swap-top').click()
    await looks
      .first()
      .getByTestId(/^style-closet-option-/)
      .first()
      .click()
    const pieces = await looks
      .first()
      .getByTestId(/^style-closet-piece-/)
      .evaluateAll((items) => items.map((item) => item.getAttribute('data-item-id')))

    await looks.first().getByTestId('style-closet-save').click()
    await expect.poll(() => creates().length).toBe(1)
    expect(JSON.stringify(creates()[0])).not.toMatch(/dinner|heels|outside/)
    expect(
      creates()[0]!
        .composition.map(({ itemId }) => itemId)
        .sort()
    ).toEqual([...pieces].sort())

    await page.goto('/looks/saved/looks-fixture-created-1')
    await expect(page.getByTestId('saved-look-detail')).toBeVisible()
    await expect(page.getByTestId('saved-look-detail')).toContainText('Style my closet')
    for (const { itemId } of creates()[0]!.composition)
      await expect(page.locator(`[data-slot-item-id="${itemId}"]`)).toBeVisible()
  })

  test('[P0] ST-A2: asks to choose when two black jackets match and pins the chosen jacket', async ({
    page,
    interceptNetworkCall,
  }) => {
    await openPanel(page, interceptNetworkCall, [...CLOSET, JACKET_BLAZER])
    await ask(page, 'use my black jacket')

    await expect(page.getByTestId('style-closet-issue-choose')).toBeVisible()
    await expect(page.getByTestId('style-closet-look')).toHaveCount(0)

    await page.getByTestId(`style-closet-choose-${JACKET_BLAZER.id}`).click()
    const looks = page.getByTestId('style-closet-look')
    await expect(looks.first()).toBeVisible()
    for (const look of await looks.all()) {
      await expect(look.getByTestId('style-closet-piece-outerwear')).toHaveAttribute(
        'data-item-id',
        JACKET_BLAZER.id
      )
    }
  })

  test('[P0] ST-A3: names a missing slot and fills it only after opt-in', async ({
    page,
    interceptNetworkCall,
  }) => {
    await openPanel(
      page,
      interceptNetworkCall,
      CLOSET.filter(({ category }) => category !== 'shoes')
    )
    await ask(page, 'something for school')
    await expect(page.getByTestId('style-closet-missing')).toContainText('Missing: shoes')
    await expect(page.getByTestId('style-closet-save')).toHaveCount(0)
    await page.getByTestId('style-closet-catalog').check()
    await expect(page.getByTestId('style-closet-piece-shoes').first()).toHaveAttribute(
      'data-kind',
      'catalog'
    )
    await expect(page.getByTestId('style-closet-piece-shoes').first()).toContainText(
      'Example, not in your closet'
    )
  })

  test('[P0] ST-A9: drops a held closet read after an account switch', async ({
    page,
    interceptNetworkCall,
  }) => {
    let releaseMemberA!: () => void
    const memberAHeld = new Promise<void>((resolve) => {
      releaseMemberA = resolve
    })
    let markMemberARead!: () => void
    const memberAReadStarted = new Promise<void>((resolve) => {
      markMemberARead = resolve
    })

    const fixture = await openLooksFixture(page, interceptNetworkCall, {
      memberId: MEMBER_A,
    })
    void interceptNetworkCall({
      url: '**/api/v1/wardrobe/garments',
      method: 'GET',
      handler: async (route) => {
        const owner = fixtureOwner(route.request().headers().authorization)
        if (owner === MEMBER_A) {
          markMemberARead()
          await memberAHeld
          await route.fulfill({ json: { data: CLOSET } }).catch(() => undefined)
          return
        }
        await route.fulfill({ json: { data: CLOSET_B } })
      },
    })

    await page.clock.setFixedTime(FIXED_NOW)
    await page.goto('/looks?segment=ideas')
    await waitForShellSettled(page, fixture.router)

    await page.getByTestId('style-closet-open').click()
    await expect(page.getByTestId('style-closet-panel')).toBeVisible()
    await memberAReadStarted
    await ask(page, 'use my black jacket')
    await expect(page.getByTestId('style-closet-loading')).toBeVisible()

    // Switch to Member B while Member A's closet read is still held in flight.
    await page.evaluate(
      ([key, token]) => {
        window.sessionStorage.setItem(key!, token!)
        window.dispatchEvent(new Event('couture:session'))
      },
      [WEB_ACCESS_TOKEN_STORAGE_KEY, localE2EAccessToken(MEMBER_B)]
    )
    await expect(page.getByTestId('style-closet-panel')).toHaveCount(0)

    await page.getByTestId('style-closet-open').click()
    await expect(page.getByTestId('style-closet-panel')).toBeVisible()

    // Release Member A's stale read; it must never leak Member A's jacket into Member B.
    releaseMemberA()
    await ask(page, 'use my black jacket')
    await expect(page.getByTestId('style-closet-issue-not-owned')).toBeVisible()
    await expect(page.getByTestId('style-closet-look')).toHaveCount(0)

    await ask(page, 'dinner')
    const lookB = page.getByTestId('style-closet-look').first()
    await expect(lookB).toBeVisible()
    await expect(lookB.getByTestId('style-closet-piece-top')).toHaveAttribute(
      'data-item-id',
      'b-top'
    )
  })
})
