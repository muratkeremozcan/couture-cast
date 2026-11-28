// Learning path Step 87: Style this piece with my own garments.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-87-style-this-piece-with-my-own-garments
import type { Locator, Page } from '@playwright/test'
import type {
  GarmentItemContract,
  ParsedCreateSavedLookInput,
} from '@couture/api-client/contracts/http'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { isNonLocalEnvironment } from '../support/helpers/api-test'
import {
  memberA,
  memberB,
  mockStyleWardrobe,
  photographedGarment,
  switchStyleMember,
} from '../support/helpers/style-one-piece-fixtures'

const openerName = 'Style this piece'
const occasions = ['School', 'Weekend', 'Going out'] as const

async function openStyleDetail(page: Page, id: string) {
  if (new URL(page.url()).searchParams.get('garment') !== id) {
    await page.getByTestId(`garment-open-${id}`).click()
  }
  const detail = page.getByTestId('garment-detail')
  await expect(detail).toBeVisible()
  return detail
}

async function openStylePanel(page: Page, id: string) {
  const detail = await openStyleDetail(page, id)
  const opener = detail.getByTestId('style-piece-open')
  await expect(opener).toHaveAccessibleName(openerName)
  await opener.click()
  const panel = page.getByTestId('style-piece-panel')
  await expect(panel).toBeVisible()
  return panel
}

async function expectPinnedPhoto(look: Locator, url: string) {
  const anchor = look.getByTestId('style-piece-anchor')
  await expect(anchor).toHaveAttribute('src', url)
  await expect(anchor).toHaveJSProperty('naturalWidth', 256)
  await expect(anchor).toHaveAccessibleName('Your piece')
  await expect(look.getByTestId('style-piece-swap-top')).toHaveCount(0)
}

test.describe('Style this piece on a phone', () => {
  test.use({
    authSessionEnabled: false,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  })

  test.beforeEach(({ baseURL }, testInfo) => {
    test.skip(isNonLocalEnvironment(testInfo), 'Uses synthetic loopback-only fixtures.')
    expect(new URL(baseURL!).hostname).toMatch(/^(?:127\.0\.0\.1|localhost|\[::1\])$/)
  })

  test('[7.30-CLOSET] fills a sparse closet with rain-ready catalog looks and reopens a saved swap', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    // Put another equally eligible top first so a default-first photo fails the test.
    const other = photographedGarment(baseURL!, 'style-piece-other-top')
    const garment = photographedGarment(baseURL!, 'style-piece-top')
    const photo = garment.imageAccess!.url
    const writes = await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
      [memberA]: [other, garment],
    })

    await page.goto('/wardrobe')
    await expect(
      // Story CC-7.5 D6: the mocked garment has no color, so its category names the photo.
      page.getByTestId(`garment-card-${garment.id}`).getByRole('img', {
        name: 'Top',
        exact: true,
      })
    ).toHaveAttribute('src', photo)
    const panel = await openStylePanel(page, garment.id)
    await expect(
      panel.getByRole('group', { name: 'Example weather', exact: true })
    ).toBeVisible()
    await expect(panel.getByTestId('style-piece-look')).toHaveCount(3)
    await expect(panel.getByText('Rain shell', { exact: true })).toHaveCount(0)

    const rain = panel.getByTestId('style-piece-weather-warm-rainy')
    await expect(rain).toHaveAccessibleName('Warm and rainy')
    await rain.click()

    const looks = panel.getByTestId('style-piece-look')
    await expect(looks).toHaveCount(3)
    // These bottoms distinguish the three complete rainy recipes for a mild top.
    for (const label of ['Midi skirt', 'Chinos', 'Linen trousers']) {
      const look = looks.filter({ has: page.getByText(label, { exact: true }) })
      await expect(look).toHaveCount(1)
      await expect(look.getByText('Rain shell', { exact: true })).toBeVisible()
      await expect(look.getByTestId('style-piece-swap-bottom')).toBeVisible()
      await expect(look.getByTestId('style-piece-swap-shoes')).toBeVisible()
      await expectPinnedPhoto(look, photo)
    }
    for (const occasion of occasions) {
      await expect(
        panel.getByRole('heading', { name: occasion, exact: true })
      ).toBeVisible()
    }
    await expect(panel.getByText('Your piece', { exact: true }).first()).toBeVisible()
    await expect(
      panel.getByRole('heading', { name: 'Companion pieces', exact: true }).first()
    ).toBeVisible()

    const edited = looks.filter({ has: page.getByText('Midi skirt', { exact: true }) })
    await expect(edited.getByText('White sneakers', { exact: true })).toBeVisible()
    await edited.getByTestId('style-piece-swap-shoes').click()
    const loafers = edited.getByTestId('style-piece-option-sample:g:loafers')
    await expect(loafers).toHaveAccessibleName(/Loafers/)
    await loafers.click()
    await expect(edited.getByText('Loafers', { exact: true })).toBeVisible()
    await expect(edited.getByText('White sneakers', { exact: true })).toHaveCount(0)
    await expectPinnedPhoto(edited, photo)

    await edited.getByRole('button', { name: 'Save look', exact: true }).click()
    const savedLooks = panel.getByRole('region', {
      name: 'Saved looks',
      exact: true,
    })
    const reopen = savedLooks.getByTestId('style-piece-reopen')
    await expect(reopen).toHaveAccessibleName(/^Open saved look\b.*Warm and rainy/)
    const localStyleKeys = await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith('couturecast.style-piece.')
      )
    )
    expect(localStyleKeys).toEqual([])

    await page.reload()
    await openStylePanel(page, garment.id)
    await expect(rain).toHaveAttribute('aria-pressed', 'false')
    await reopen.click()
    await expect(rain).toHaveAttribute('aria-pressed', 'true')
    await expect(edited.getByText('Loafers', { exact: true })).toBeVisible()
    await expect(edited.getByText('Rain shell', { exact: true })).toBeVisible()
    await expectPinnedPhoto(edited, photo)

    const remove = savedLooks.getByTestId('style-piece-remove')
    await expect(remove).toHaveAccessibleName(/^Remove saved look\b/)
    await remove.click()
    await expect(reopen).toHaveCount(0)
    await page.reload()
    await openStylePanel(page, garment.id)
    await expect(panel.getByTestId('style-piece-save').first()).toBeEnabled()
    await expect(reopen).toHaveCount(0)
    expect(
      writes.filter((entry) => !entry.includes('/api/v1/wardrobe/saved-looks')),
      'Wardrobe styling only writes to account saved looks'
    ).toEqual([])
    expect(writes.some((entry) => entry === 'POST /api/v1/wardrobe/saved-looks')).toBe(
      true
    )
    expect(
      writes.some((entry) => entry.startsWith('DELETE /api/v1/wardrobe/saved-looks/'))
    ).toBe(true)
  })

  test('[7.30-WEATHER] [7.30-PHOTO] [7.30-ACCOUNT] saves and reopens a mixed rain-ready look from a populated closet', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const anchor = photographedGarment(baseURL!, 'style-piece-owned-anchor')
    const trousers = photographedGarment(baseURL!, 'style-piece-owned-trousers', {
      category: 'bottom',
      comfortRange: 'warm',
      imageAccess: null,
    })
    const shoes = photographedGarment(baseURL!, 'style-piece-owned-shoes', {
      category: 'shoes',
      comfortRange: 'warm',
    })
    const coldBottom = photographedGarment(baseURL!, 'style-piece-cold-trousers', {
      category: 'bottom',
      comfortRange: 'cold',
    })
    const spareShoes = photographedGarment(baseURL!, 'style-piece-added-shoes', {
      category: 'shoes',
      comfortRange: 'warm',
    })
    const inventory = { [memberA]: [coldBottom, shoes, anchor, trousers] }
    const inputs: ParsedCreateSavedLookInput[] = []
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, inventory, (input) =>
      inputs.push(input)
    )

    await page.goto('/wardrobe')
    const panel = await openStylePanel(page, anchor.id)
    const rain = panel.getByRole('button', { name: 'Warm and rainy', exact: true })
    await rain.click()
    await expect(rain).toHaveAttribute('aria-pressed', 'true')
    const looks = panel.getByTestId('style-piece-look')
    await expect(looks).toHaveCount(occasions.length)
    for (const occasion of occasions) {
      await expect(
        panel.getByRole('heading', { name: occasion, exact: true })
      ).toBeVisible()
    }

    const school = looks.filter({
      has: page.getByRole('heading', { name: 'School', exact: true }),
    })
    await expectPinnedPhoto(school, anchor.imageAccess!.url)
    const owned = school.getByTestId('style-piece-owned-companion')
    await expect(owned).toHaveCount(2)
    const shoePhoto = school.locator(`img[src="${shoes.imageAccess!.url}"]`)
    await expect(shoePhoto).toHaveJSProperty('naturalWidth', 256)
    await expect(shoePhoto).toHaveAttribute('referrerpolicy', 'no-referrer')
    await expect(school.getByTestId('style-piece-companion-placeholder')).toHaveText(
      'Photo unavailable'
    )
    await expect(school.getByText('Rain shell', { exact: true })).toBeVisible()
    await expect(looks.locator(`img[src="${coldBottom.imageAccess!.url}"]`)).toHaveCount(
      0
    )

    await school.getByRole('button', { name: 'Save look', exact: true }).click()
    const reopen = panel.getByTestId('style-piece-reopen')
    await expect(reopen).toHaveCount(1)
    expect(inputs).toHaveLength(1)
    const [saved] = inputs
    expect(saved).toMatchObject({
      source: 'style_piece',
      weather: 'warm-rainy',
      anchorGarmentId: anchor.id,
    })
    expect(saved?.composition[0]).toMatchObject({
      slotIndex: 0,
      category: 'top',
      kind: 'garment',
      itemId: anchor.id,
    })
    expect(saved?.composition).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: 'bottom',
          kind: 'garment',
          itemId: trousers.id,
        }),
        expect.objectContaining({ category: 'shoes', kind: 'garment', itemId: shoes.id }),
        expect.objectContaining({
          category: 'outerwear',
          kind: 'catalog',
          itemId: 'sample:g:rain-shell',
        }),
      ])
    )

    inventory[memberA] = [spareShoes, anchor, coldBottom, trousers, shoes]
    await page.reload()
    await openStylePanel(page, anchor.id)
    await rain.click()
    const sparePhoto = school.locator(`img[src="${spareShoes.imageAccess!.url}"]`)
    await expect(sparePhoto).toHaveJSProperty('naturalWidth', 256)
    await panel.getByTestId('style-piece-weather-mild-dry').click()
    await expect(rain).toHaveAttribute('aria-pressed', 'false')
    await reopen.click()
    await expect(rain).toHaveAttribute('aria-pressed', 'true')
    await expect(school.getByTestId('style-piece-look-title')).toBeFocused()
    await expect(owned).toHaveCount(2)
    await expect(shoePhoto).toHaveJSProperty('naturalWidth', 256)
    await expect(sparePhoto).toHaveCount(0)
    await expect(school.getByTestId('style-piece-companion-placeholder')).toBeVisible()
    await expect(school.getByText('Rain shell', { exact: true })).toBeVisible()

    await school.getByTestId('style-piece-swap-shoes').click()
    const options = school.getByTestId(/^style-piece-option-/)
    await expect(options.first()).toHaveAttribute(
      'data-testid',
      `style-piece-option-${spareShoes.id}`
    )
    await expect(school.getByTestId('style-piece-option-sample:g:loafers')).toBeVisible()
  })

  test('keeps the edited card and keyboard focus when two swaps duplicate another look', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const garment = photographedGarment(baseURL!, 'style-piece-duplicate')
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
      [memberA]: [garment],
    })
    await page.goto('/wardrobe')
    const panel = await openStylePanel(page, garment.id)
    const looks = panel.getByTestId('style-piece-look')
    const first = looks.filter({
      has: page.getByRole('heading', { name: 'School', exact: true }),
    })
    const second = looks.filter({
      has: page.getByRole('heading', { name: 'Weekend', exact: true }),
    })
    await expect(first.getByText('Dark jeans', { exact: true })).toBeVisible()
    await expect(first.getByText('Loafers', { exact: true })).toBeVisible()
    await expect(second.getByText('Chinos', { exact: true })).toBeVisible()
    await expect(second.getByText('White sneakers', { exact: true })).toBeVisible()

    // The ranked ideas can change after deduplication. Keep the actual card nodes.
    const originalFirst = await first.elementHandle()
    const originalSecond = await second.elementHandle()
    await second.getByTestId('style-piece-swap-bottom').press('Enter')
    await second.getByTestId('style-piece-option-sample:g:dark-jeans').press('Enter')
    await expect(second.getByText('Dark jeans', { exact: true })).toBeVisible()
    await expect(second.getByTestId('style-piece-swap-bottom')).toBeFocused()
    await second.getByTestId('style-piece-swap-shoes').press('Enter')
    const duplicate = second.getByTestId('style-piece-option-sample:g:loafers')
    await expect(duplicate).toBeVisible()
    await duplicate.press('Enter')

    const matching = looks
      .filter({ has: page.getByText('Dark jeans', { exact: true }) })
      .filter({ has: page.getByText('Loafers', { exact: true }) })
    await expect(matching).toHaveCount(1)
    await expect(matching.getByTestId('style-piece-swap-shoes')).toBeFocused()
    expect(
      await page.evaluate(
        ([oldFirst, oldSecond]) => ({
          firstConnected: oldFirst?.isConnected,
          secondConnected: oldSecond?.isConnected,
          secondOwnsFocus: oldSecond?.contains(document.activeElement),
        }),
        [originalFirst, originalSecond]
      )
    ).toEqual({ firstConnected: false, secondConnected: true, secondOwnsFocus: true })
    await expectPinnedPhoto(matching, garment.imageAccess!.url)

    const goingOut = looks.filter({
      has: page.getByRole('heading', { name: 'Going out', exact: true }),
    })
    await goingOut.getByTestId('style-piece-swap-bottom').click()
    await goingOut.getByTestId('style-piece-option-sample:g:chinos').click()
    await expect(matching).toHaveAttribute(
      'data-style-look',
      'mild-dry:sample:l:office-oxford'
    )
    await panel.getByTestId('status-bar-action-undo').click()
    await expect(matching).toHaveAttribute(
      'data-style-look',
      'mild-dry:sample:l:easy-chinos'
    )
  })

  for (const failure of ['expiry', 'image decode failure'] as const) {
    test(`keeps keyboard focus in the dialog after photo ${failure}`, async ({
      baseURL,
      page,
      interceptNetworkCall,
    }) => {
      const expiryMs = 120_000
      const now = Date.now()
      const garment = photographedGarment(baseURL!, 'style-piece-loses-photo')
      if (failure === 'expiry') {
        await page.clock.install({ time: now })
        garment.imageAccess!.expiresAt = new Date(now + expiryMs).toISOString()
      }
      await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
        [memberA]: [garment],
      })
      await page.goto('/wardrobe')
      const panel = await openStylePanel(page, garment.id)
      const firstLook = panel.getByTestId('style-piece-look').first()
      await expectPinnedPhoto(firstLook, garment.imageAccess!.url)
      const control = firstLook.getByTestId('style-piece-swap-shoes')
      await control.focus()
      await expect(control).toBeFocused()

      if (failure === 'expiry') {
        await page.clock.fastForward(expiryMs + 1)
      } else {
        // Invalid PNG bytes trigger the browser's image decode error.
        await firstLook
          .getByTestId('style-piece-anchor')
          .evaluate((image: HTMLImageElement) => {
            image.src = 'data:image/png;base64,AA=='
          })
      }

      const dialog = page.getByRole('dialog', { name: openerName, exact: true })
      const unavailable = dialog.getByTestId('style-piece-unavailable')
      await expect(unavailable).toHaveText(/your photo is unavailable/i)
      await expect(unavailable).toHaveAttribute('tabindex', '-1')
      await expect(unavailable).toBeFocused()
      await expect(dialog.getByTestId('style-piece-anchor')).toHaveCount(0)
      for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab']) {
        await page.keyboard.press(key)
        await expect(dialog.and(page.locator(':focus-within'))).toBeVisible()
      }
    })
  }

  test('[7.30-CLOSET] shows the empty closet without a styling entry point', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, { [memberA]: [] })
    await page.goto('/wardrobe')
    await expect(page.getByRole('heading', { name: 'No pieces yet' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: '+ Add Garment', exact: true })
    ).toBeVisible()
    await expect(page.getByTestId('style-piece-open')).toHaveCount(0)
    await expect(page.getByTestId('style-piece-panel')).toHaveCount(0)
  })

  test('explains unknown rain protection and lets the owner change the weather', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const garment = photographedGarment(baseURL!, 'style-piece-jacket', {
      category: 'outerwear',
      material: 'wool',
    })
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
      [memberA]: [garment],
    })
    await page.goto('/wardrobe')
    const panel = await openStylePanel(page, garment.id)
    const looks = panel.getByTestId('style-piece-look')
    await expect(looks.first()).toBeVisible()

    await panel.getByTestId('style-piece-weather-warm-rainy').click()
    await expect(panel.getByText(/can handle wind or rain/i)).toBeVisible()
    await expect(looks).toHaveCount(0)
    await expect(panel.getByTestId('style-piece-save')).toHaveCount(0)

    await panel.getByTestId('style-piece-weather-mild-dry').click()
    await expect(looks.first().getByTestId('style-piece-anchor')).toHaveAttribute(
      'src',
      garment.imageAccess!.url
    )
    await expect(panel.getByText(/can handle wind or rain/i)).toHaveCount(0)
    await page
      .getByRole('dialog', { name: openerName, exact: true })
      .getByRole('button', { name: 'Close', exact: true })
      .click()
    await expect(panel).toHaveCount(0)
    await expect(page.getByTestId('style-piece-open')).toBeFocused()
  })

  test('refreshes an expired photo and drops styling after the garment leaves inventory', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const processing = photographedGarment(baseURL!, 'style-piece-processing', {
      status: 'processing',
      tagsConfirmedAt: null,
      imageAccess: null,
    })
    const unknown = photographedGarment(baseURL!, 'style-piece-no-photo', {
      imageAccess: null,
    })
    const ready = photographedGarment(baseURL!, 'style-piece-expired')
    const expired = {
      ...ready,
      imageAccess: {
        url: `${ready.imageAccess!.url}?version=expired`,
        expiresAt: '2000-01-01T00:00:00.000Z',
      },
    }
    const garments = [processing, unknown, expired]
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, { [memberA]: garments })

    await page.goto('/wardrobe')
    for (const garment of garments) {
      await expect(page.getByTestId(`garment-card-${garment.id}`)).toBeVisible()
    }
    await expect(page.getByTestId('style-piece-open')).toHaveCount(0)

    const expiredCard = page.getByTestId(`garment-card-${expired.id}`)
    const detail = await openStyleDetail(page, expired.id)
    const refresh = detail.getByTestId('style-piece-refresh')
    await expect(refresh).toHaveAccessibleName('Refresh photo')
    // Keep background inventory reads on the expired photo until the button receives a click.
    await refresh.evaluate((button) => {
      button.addEventListener(
        'click',
        () => {
          document.documentElement.dataset.stylePhotoRefreshClicked = 'true'
        },
        { capture: true, once: true }
      )
    })
    void interceptNetworkCall({
      method: 'GET',
      url: '**/api/v1/wardrobe/garments',
      handler: async (route) => {
        const clicked = await page.evaluate(
          () => document.documentElement.dataset.stylePhotoRefreshClicked === 'true'
        )
        const expiredIndex = garments.indexOf(expired)
        if (clicked && expiredIndex !== -1) garments.splice(expiredIndex, 1, ready)
        await route.fallback()
      },
    })
    await refresh.click()
    await expect(refresh).toHaveCount(0)
    await expect(detail.getByTestId('style-piece-open')).toBeFocused()
    const panel = await openStylePanel(page, ready.id)
    await expectPinnedPhoto(
      panel.getByTestId('style-piece-look').first(),
      ready.imageAccess!.url
    )
    await panel
      .getByTestId('style-piece-look')
      .first()
      .getByTestId('style-piece-save')
      .click()
    await expect(panel.getByTestId('style-piece-reopen')).toHaveCount(1)

    garments.splice(garments.indexOf(ready), 1)
    await page.reload()
    await expect(page.getByTestId('garment-detail-missing')).toBeVisible()
    await expect(page.getByTestId('style-piece-open')).toHaveCount(0)
    await expect(page.getByTestId('style-piece-reopen')).toHaveCount(0)
    await page.getByTestId('app-top-bar-back').click()
    await expect(page).toHaveURL('/wardrobe')
    await expect(page.getByTestId(`garment-card-${processing.id}`)).toBeVisible()
    await expect(expiredCard).toHaveCount(0)
  })

  test('drops the prior photo and saved looks after a verified account switch', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const prior = photographedGarment(baseURL!, 'style-piece-shared-id')
    const current = {
      ...prior,
      imageAccess: { ...prior.imageAccess!, url: `${prior.imageAccess!.url}?owner=b` },
    }
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
      [memberA]: [prior],
      [memberB]: [current],
    })
    await page.goto('/wardrobe')

    const panel = await openStylePanel(page, prior.id)
    await panel
      .getByTestId('style-piece-look')
      .first()
      .getByTestId('style-piece-save')
      .click()
    const saved = panel.getByTestId('style-piece-reopen')
    await expect(saved).toHaveCount(1)

    await switchStyleMember(page, memberB)
    const inventoryPhoto = page.getByTestId(`garment-card-${current.id}`).locator('img')
    await expect(inventoryPhoto).toHaveAttribute('src', current.imageAccess.url)
    await expect(panel).toHaveCount(0)
    await openStylePanel(page, current.id)
    await expect(panel.getByTestId('style-piece-anchor')).toHaveCount(3)
    for (const look of await panel.getByTestId('style-piece-look').all()) {
      await expectPinnedPhoto(look, current.imageAccess.url)
    }
    await expect(panel.getByTestId('style-piece-save').first()).toBeEnabled()
    await expect(saved).toHaveCount(0)

    await switchStyleMember(page, memberA)
    await expect(inventoryPhoto).toHaveAttribute('src', prior.imageAccess!.url)
    await expect(panel).toHaveCount(0)
    await openStylePanel(page, prior.id)
    await expect(saved).toHaveCount(1)
  })

  for (const trigger of ['open', 'resume', 'periodic', 'save', 'reopen'] as const) {
    test(`revalidates deleted inventory on ${trigger} while the signed URL is still valid`, async ({
      baseURL,
      page,
      interceptNetworkCall,
    }) => {
      const garment = photographedGarment(baseURL!, 'style-piece-deleted')
      const inventory = { [memberA]: [garment] }
      if (trigger === 'periodic') await page.clock.install()
      await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, inventory)
      await page.goto('/wardrobe')
      const detail = await openStyleDetail(page, garment.id)
      const opener = detail.getByTestId('style-piece-open')
      await expect(opener).toBeEnabled()

      // Hold the server's empty reply to inspect the UI while the inventory check is in flight.
      const whileCheckingInventory = async (
        act: () => Promise<void>,
        check: () => Promise<void>
      ) => {
        let release!: () => void
        const reply = new Promise<void>((resolve) => {
          release = resolve
        })
        const read = interceptNetworkCall({
          method: 'GET',
          url: '**/api/v1/wardrobe/garments',
          timeout: 5_000,
          handler: async (route) => {
            await reply
            await route.fulfill({ json: { data: [] } })
          },
        })
        try {
          await act()
          await read
          await check()
        } finally {
          release()
        }
      }

      if (trigger === 'open') {
        inventory[memberA] = []
        await whileCheckingInventory(
          () => opener.click(),
          async () => {
            await page.evaluate(
              () =>
                new Promise<void>((resolve) => {
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
                })
            )
            await expect(page.getByTestId('style-piece-anchor')).toHaveCount(0)
          }
        )
        await expect(page.getByTestId(`garment-card-${garment.id}`)).toHaveCount(0)
        await expect(page.getByTestId('style-piece-anchor')).toHaveCount(0)
        return
      }

      const panel = await openStylePanel(page, garment.id)
      const first = panel.getByTestId('style-piece-look').first()
      await expectPinnedPhoto(first, garment.imageAccess!.url)
      const save = first.getByTestId('style-piece-save')
      const reopen = panel.getByTestId('style-piece-reopen')
      if (trigger === 'reopen') {
        await save.click()
        await expect(reopen).toBeVisible()
      }
      const deviceRecipes = () =>
        page.evaluate(() =>
          Object.keys(localStorage)
            .filter((key) => key.startsWith('couturecast.style-piece.'))
            .map((key) => localStorage.getItem(key))
        )
      const prior = await deviceRecipes()

      if (trigger === 'resume') {
        await page.evaluate(() =>
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
        )
        await expect(panel.getByRole('status')).toHaveText('Checking your photo…')
        await expect(panel.getByTestId('style-piece-anchor')).toHaveCount(0)
      }
      inventory[memberA] = []

      if (trigger === 'resume') {
        await page.evaluate(() =>
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        )
      } else if (trigger === 'periodic') {
        await page.clock.fastForward(5 * 60_000)
      } else {
        await whileCheckingInventory(
          () => (trigger === 'save' ? save : reopen).click(),
          async () => expect(await deviceRecipes()).toEqual(prior)
        )
      }

      await expect(panel.getByTestId('style-piece-unavailable')).toBeVisible()
      await expect(panel.getByTestId('style-piece-anchor')).toHaveCount(0)
      await expect(panel.getByTestId('style-piece-save')).toHaveCount(0)
      await expect(reopen).toHaveCount(0)
      expect(await deviceRecipes()).toEqual(prior)
    })
  }

  test('refreshes a ready garment whose signing response is empty', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const garment = photographedGarment(baseURL!, 'style-piece-no-signature')
    const inventory: Record<string, GarmentItemContract[]> = {
      [memberA]: [{ ...garment, imageAccess: null }],
    }
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, inventory)
    await page.goto('/wardrobe')
    const detail = await openStyleDetail(page, garment.id)
    const refresh = detail.getByTestId('style-piece-refresh')
    await expect(refresh).toHaveAccessibleName(/Refresh/)
    inventory[memberA] = [garment]
    await refresh.click()
    const panel = await openStylePanel(page, garment.id)
    await expectPinnedPhoto(
      panel.getByTestId('style-piece-look').first(),
      garment.imageAccess!.url
    )
  })

  test('recovers an edited draft after a decoded photo fails and the signed URL is renewed', async ({
    baseURL,
    page,
    interceptNetworkCall,
  }) => {
    const garment = photographedGarment(baseURL!, 'style-piece-photo-renewal')
    const photo = garment.imageAccess!.url
    const replacement = {
      ...garment,
      imageAccess: { ...garment.imageAccess!, url: `${photo}?signed=renewed` },
    }
    const inventory = { [memberA]: [garment] }
    await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, inventory)
    await page.goto('/wardrobe')
    const panel = await openStylePanel(page, garment.id)
    const rain = panel.getByTestId('style-piece-weather-warm-rainy')
    await rain.click()
    const edited = panel
      .getByTestId('style-piece-look')
      .filter({ has: page.getByText('Midi skirt', { exact: true }) })
    await edited.getByTestId('style-piece-swap-shoes').click()
    await edited.getByTestId('style-piece-option-sample:g:loafers').click()
    await expect(edited.getByText('Loafers', { exact: true })).toBeVisible()
    await expectPinnedPhoto(edited, photo)

    await edited.getByTestId('style-piece-anchor').evaluate((image: HTMLImageElement) => {
      image.src = 'data:image/png;base64,AA=='
    })
    await expect(panel.getByTestId('style-piece-unavailable')).toBeFocused()
    const refresh = panel.getByTestId('style-piece-refresh')
    await expect(refresh).toHaveAccessibleName(/Refresh/)
    inventory[memberA] = [{ ...garment, imageAccess: null }]
    const nullSignature = interceptNetworkCall({
      method: 'GET',
      url: '**/api/v1/wardrobe/garments',
    })
    await refresh.click()
    expect((await nullSignature).responseJson).toMatchObject({
      data: [{ id: garment.id, imageAccess: null }],
    })
    await expect(edited.getByTestId('style-piece-anchor')).toHaveCount(0)
    await expect(refresh).toBeEnabled()

    inventory[memberA] = [replacement]
    await refresh.click()
    await expect(rain).toHaveAttribute('aria-pressed', 'true')
    await expect(edited.getByText('Loafers', { exact: true })).toBeVisible()
    await expectPinnedPhoto(edited, replacement.imageAccess.url)
  })

  for (const mode of ['available', 'missing', 'rejected'] as const) {
    test(`preserves account-backed saved looks when Web Locks is ${mode}`, async ({
      baseURL,
      page,
      interceptNetworkCall,
    }) => {
      if (mode !== 'available') {
        await page.addInitScript((lockMode) => {
          if (lockMode === 'missing') {
            Object.defineProperty(navigator, 'locks', { value: undefined })
            return
          }
          const manager = navigator.locks
          const request = manager.request.bind(manager)
          Object.defineProperty(manager, 'request', {
            value: new Proxy(request, {
              apply(target, thisArg: unknown, args: unknown[]) {
                const [name] = args
                if (
                  typeof name === 'string' &&
                  name.startsWith('couturecast.style-piece.')
                ) {
                  return Promise.reject(new Error('Synthetic lock denial'))
                }
                return Reflect.apply(target, thisArg, args) as unknown
              },
            }),
          })
        }, mode)
      }

      const garment = photographedGarment(baseURL!, 'style-piece-lock-test')
      await mockStyleWardrobe(page, baseURL!, interceptNetworkCall, {
        [memberA]: [garment],
      })
      await page.goto('/wardrobe')
      const panel = await openStylePanel(page, garment.id)
      const looks = panel.getByTestId('style-piece-look')
      const saved = panel.getByTestId('style-piece-reopen')
      await looks.nth(0).getByTestId('style-piece-save').click()
      await expect(saved).toHaveCount(1)
      await looks.nth(1).getByTestId('style-piece-save').click()
      await expect(saved).toHaveCount(2)
      const localStyleKeys = await page.evaluate(() =>
        Object.keys(localStorage).filter((name) =>
          name.startsWith('couturecast.style-piece.')
        )
      )
      expect(localStyleKeys).toEqual([])
      await page.reload()
      await openStylePanel(page, garment.id)
      await expect(saved).toHaveCount(2)
    })
  }
})
