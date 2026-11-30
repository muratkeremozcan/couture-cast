// Learning path Step 71: Today's outfit as a picture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-71-todays-outfit-as-a-picture
// Test design: _bmad-output/test-artifacts/test-design-7-14-todays-outfit-as-picture.md.
// Learning path Step 76: Garment subtypes.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-76-garment-subtypes
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
import {
  ritualResponseSchema,
  type ScenarioOutfit,
  wearLogInputSchema,
  wearLogStatusInputSchema,
} from '@couture/api-client/contracts/http'
import { createReadyGarmentFixture } from '@couture/api-client/testing/wardrobe-fixtures'
import { createWearLogFixture } from '@couture/api-client/testing/wear-log-fixtures'
import {
  formatPreviewString,
  getGuestPreviewStrings,
  SAMPLE_CATALOG,
  sampleGarmentText,
} from '@couture/utils'
import deDE from '../../apps/web/src/i18n/locales/de-DE.json'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  FIXED_NOW,
  openFixtureShell,
  SCHEMES,
  waitForShellSettled,
} from '../support/helpers/app-shell'
import {
  installMeter,
  meterNow,
  settleTransition,
  shiftScore,
} from '../support/helpers/layout-shift-meter'
import { serveTodayPhoto } from '../support/helpers/today-outfit-photo'
import { measureWebScreen } from '../support/helpers/screen-budget'
import { expectInFold, FOLD_VIEWPORT } from '../support/helpers/five-tab'
import { expectFigurePieces } from '../support/helpers/outfit-figure'
import { expectReadable } from '../support/helpers/readable-text'
import { bodies } from '../support/helpers/shell-fixtures'
import type { InterceptNetworkCallFn } from '@seontechnologies/playwright-utils/intercept-network-call'

function serveSelection(
  interceptNetworkCall: InterceptNetworkCallFn,
  garmentIds: readonly string[],
  displayGarments: ScenarioOutfit['displayGarments'] = []
) {
  const { data } = ritualResponseSchema.parse(
    bodies('shell-visual-member', true).json.ritual
  )
  void interceptNetworkCall({
    url: '**/api/v1/ritual*',
    method: 'GET',
    fulfillResponse: {
      body: ritualResponseSchema.parse({
        data: {
          ...data,
          outfits: data.outfits.map((outfit) => ({
            ...outfit,
            garmentIds,
            displayGarments,
          })),
        },
      }),
    },
  })
}

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

test.describe('CC-7.14 Today outfit picture @local-lane', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW)
  })

  test('[P0] [FIGURE-WEB-TODAY] composes the exact selected outfit and keeps Swap and Wear this reachable', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    await page.setViewportSize(FOLD_VIEWPORT)
    const photo = await serveTodayPhoto(page, { hold: true, dress: true })
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
    })
    const store = createWearLogFixture('2026-11-20')
    void interceptNetworkCall({
      url: '**/api/v1/wardrobe/wear-log/status',
      method: 'POST',
      handler: (route, request) =>
        route.fulfill({
          json: store.status(wearLogStatusInputSchema.parse(request.postDataJSON())),
        }),
    })
    void interceptNetworkCall({
      url: '**/api/v1/wardrobe/wear-log',
      method: 'PUT',
      handler: (route, request) =>
        route.fulfill({
          json: store.log(wearLogInputSchema.parse(request.postDataJSON())),
        }),
    })
    const opaqueUrl = 'https://today-photo.example.test/opaque-coat.jpg'
    const invalidUrl = 'https://today-photo.example.test/invalid-shoes.png'
    const expiredUrl = 'https://today-photo.example.test/expired-accessory.png'
    const requested: string[] = []
    page.on('request', (request) => {
      if ([invalidUrl, expiredUrl].includes(request.url())) requested.push(request.url())
    })
    const invalidImage = interceptNetworkCall({
      url: invalidUrl,
      method: 'GET',
      handler: (route) =>
        route.fulfill({ body: 'invalid PNG', contentType: 'image/png' }),
    })
    void interceptNetworkCall({
      url: opaqueUrl,
      method: 'GET',
      handler: (route) =>
        route.fulfill({
          path: 'apps/api/test/fixtures/garment-tagging/holdout-v1/black-moto-jacket.jpg',
          contentType: 'image/jpeg',
        }),
    })
    const selected = [
      {
        id: 'figure-dress',
        category: 'dress',
        imageAccess: {
          url: photo.url,
          expiresAt: '2026-11-20T15:15:00.000Z',
          cutout: true,
        },
      },
      {
        id: 'figure-coat',
        category: 'outerwear',
        imageAccess: { url: opaqueUrl, expiresAt: '2026-11-20T15:15:00.000Z' },
      },
      {
        id: 'figure-shoes',
        category: 'shoes',
        imageAccess: {
          url: invalidUrl,
          expiresAt: '2026-11-20T15:15:00.000Z',
          cutout: true,
        },
      },
      {
        id: 'figure-accessory-one',
        category: 'accessory',
        imageAccess: {
          url: expiredUrl,
          expiresAt: '2026-11-20T14:59:00.000Z',
          cutout: true,
        },
      },
      { id: 'figure-accessory-two', category: 'accessory' },
      { id: 'figure-untagged', category: null },
    ] as const
    const ids = selected.map(({ id }) => id)
    serveSelection(interceptNetworkCall, ids, [...selected].reverse())

    const figure = page.getByTestId('outfit-figure')
    const wear = page.getByTestId('today-primary-action')
    const swapControls = page.getByTestId('today-outfit-picture').getByRole('button', {
      name: /swap/i,
    })
    let before
    let wearBefore
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      await waitForShellSettled(page, router)
      await expectInFold(page, wear, 'Wear this')
      wearBefore = await wear.boundingBox()
      await page.getByTestId('today-outfit-details').click()
      await expect(page.getByTestId('outfit-figure-unplaced-5')).toHaveText('Garment')
      await expect(page.getByTestId('outfit-figure-unplaced-5')).toHaveAttribute(
        'data-garment-id',
        'figure-untagged'
      )
      await expect(figure.getByTestId(/^outfit-figure-piece-/)).toHaveCount(6)
      for (const [index, id] of ids.slice(0, 5).entries()) {
        await expect(figure.getByTestId(`outfit-figure-piece-${index}`)).toHaveAttribute(
          'data-garment-id',
          id
        )
      }
      await expect(figure).toHaveRole('img')
      await expect(figure).toHaveAccessibleName(/\S/)
      await expect(figure.getByTestId('outfit-figure-piece-0')).toHaveCSS('z-index', '3')
      await expect(figure.getByTestId('outfit-figure-piece-1')).toHaveCSS('z-index', '4')
      await expect(swapControls).toHaveCount(selected.length)
      for (const [index] of selected.entries()) {
        await expect(figure.getByTestId(`outfit-figure-fallback-${index}`)).toBeVisible()
      }
      before = await figure.boundingBox()
    } finally {
      photo.release()
    }
    await invalidImage
    await expect(figure.getByTestId('outfit-figure-photo-0')).toBeVisible()
    for (const index of [1, 2, 3, 4, 5]) {
      await expect(figure.getByTestId(`outfit-figure-fallback-${index}`)).toBeVisible()
    }
    await expect(figure.locator(`img[src="${opaqueUrl}"]`)).toHaveCount(0)
    const dress = figure.getByTestId('outfit-figure-piece-0')
    await expect(dress.locator('img')).toHaveJSProperty('naturalWidth', 72)
    await expect(dress.locator('img')).toHaveAttribute('referrerpolicy', 'no-referrer')
    const compactTilePhoto = page
      .getByTestId('today-outfit-slot-0')
      .locator(`img[src="${photo.url}"]`)
    await expect(compactTilePhoto).toHaveJSProperty('naturalWidth', 72)
    await expect(compactTilePhoto).toBeVisible()
    expect(requested).toContain(invalidUrl)
    expect(requested).not.toContain(expiredUrl)
    expect(await figure.boundingBox()).toEqual(before)
    expect(await wear.boundingBox()).toEqual(wearBefore)
    const untagged = page.getByTestId('today-outfit-slot-5')
    await untagged.click()
    const currentUntagged = page.getByRole('radio', { checked: true })
    const legacyReplacementId = (await currentUntagged.getAttribute('data-garment-id'))!
    expect(
      SAMPLE_CATALOG.garments.find(({ id }) => id === legacyReplacementId)?.category
    ).toBe('top')
    await page.keyboard.press('Escape')
    await expect(untagged).toBeFocused()
    const coat = page.getByTestId('today-outfit-slot-1')
    await coat.click()
    const currentCoat = page.getByRole('radio', { checked: true })
    await expect(currentCoat.locator(`img[src="${opaqueUrl}"]`)).toHaveJSProperty(
      'naturalWidth',
      384
    )
    await page.keyboard.press('Escape')
    await expect(coat).toBeFocused()
    await testInfo.attach('today-synthetic-outfit-figure-390x664', {
      body: await figure.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })

    const shoes = page.getByTestId('today-outfit-slot-2')
    await shoes.focus()
    await page.keyboard.press('Enter')
    const replacement = page.getByTestId('today-outfit-swap-option-1')
    await expect(replacement).toHaveAttribute('data-garment-id', /\S/)
    const replacementId = (await replacement.getAttribute('data-garment-id'))!
    await replacement.click()
    await expect(shoes).toBeFocused()
    const afterSwap = [
      ...ids.slice(0, 2),
      replacementId,
      ...ids.slice(3, 5),
      legacyReplacementId,
    ]
    await expectFigurePieces(figure, afterSwap)
    await wear.click()
    await expect(wear).toHaveAccessibleName('Worn today')
    expect(store.logs).toHaveLength(1)
    const selection = store.logs[0]!.selection
    expect(selection.kind).toBe('today')
    if (selection.kind !== 'today') throw new Error('Expected a Today wear log')
    expect(selection.composition.map(({ itemId }) => itemId)).toEqual(afterSwap)
  })

  test('[P0] [7.14-PIC-003] the card shows one weather reason and details disclose the eligible offer', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      todayOffer: {
        partnerId: 'fixture-partner',
        partnerDisplayName: 'Fixture partner',
        offerId: 'fixture-offer',
        offerTitle: 'Warm layer',
        garmentCategory: 'top',
      },
    })
    await page.goto('/')
    await waitForShellSettled(page, router)

    const card = page.getByTestId('today-first-content')
    await expect(card.getByRole('heading', { level: 2 })).toHaveText('Warm-weather look')
    const reason = card.getByTestId('today-outfit-weather-reason')
    await expect(reason).toHaveCount(1)
    await expect(reason).toHaveText(/70\s*°F/)
    const comfort = card.getByText(/comfort note for shell-visual-member/)
    const badge = card.getByTestId('reasoning-badge-warm-layer')
    const offer = card.getByTestId('shop-this-look-block')
    await expect(comfort).toBeHidden()
    await expect(badge).toBeHidden()
    await expect(offer).toHaveCount(0)

    await card.getByTestId('today-outfit-details').click()
    await expect(comfort).toBeVisible()
    await badge.getByText('Warm layer', { exact: true }).click()
    await expect(badge.getByText('A layer helps when it cools down.')).toBeVisible()
    await expect(offer.getByTestId('shop-this-look-disclosure')).toHaveText(
      /paid partnership.*commission/i
    )
    await expect(offer.getByTestId('shop-this-look-cta')).toBeVisible()

    await card.getByTestId('today-outfit-slot-1').click()
    await page.getByTestId('today-outfit-swap-option-1').click()
    await expect(offer).toHaveCount(0)
    await expect(card.getByTestId('share-card-open')).toHaveCount(0)
    await expect(comfort).toBeVisible()
  })

  test('[P0] [7.14-PIC-001/004] a late member photo keeps the picture and control bounds', async ({
    page,
    interceptNetworkCall,
  }) => {
    await installMeter(page)
    const photo = await serveTodayPhoto(page, { hold: true })
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      todayPhotoUrl: photo.url,
    })
    const picture = page.getByTestId('today-outfit-picture')
    const firstSlot = picture.getByTestId('today-outfit-slot-0')
    const primary = page.getByTestId('today-primary-action')
    const targets = [picture, firstSlot, primary]
    let before
    let fromMs
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      await waitForShellSettled(page, router)
      await photo.requested
      await expect(picture.getByTestId('today-outfit-catalog-0')).toBeVisible()
      await expect(primary).toBeVisible()
      before = await Promise.all(targets.map((target) => target.boundingBox()))
      expect(before.every((box) => box && box.width > 0 && box.height > 0)).toBe(true)
      fromMs = await meterNow(page)
    } finally {
      photo.release()
    }
    await expect(picture.getByTestId('today-outfit-photo-0')).toBeVisible()
    await expect(picture.getByTestId('today-outfit-catalog-0')).toBeHidden()
    await expect(picture.getByTestId('today-outfit-catalog-1')).toBeVisible()
    await expect(picture.getByTestId('today-outfit-catalog-2')).toBeVisible()
    const settled = await settleTransition(page, {
      screen: 'home',
      fromMs,
      inflight: router.inflight,
    })
    expect(await Promise.all(targets.map((target) => target.boundingBox()))).toEqual(
      before
    )
    expect(shiftScore(settled.shifts, fromMs)).toBeLessThanOrEqual(0.1)
  })

  test('[P0] [7.14-PIC-002] a failed photo keeps the fallback and each neighboring piece usable', async ({
    page,
    interceptNetworkCall,
  }) => {
    const photo = await serveTodayPhoto(page, { fail: true })
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      todayPhotoUrl: photo.url,
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    await photo.requested
    const picture = page.getByTestId('today-outfit-picture')
    await expect(picture.getByTestId('today-outfit-photo-0')).toHaveCount(0)
    await expect(picture.getByTestId('today-outfit-catalog-0')).toBeVisible()
    const next = page.getByTestId('today-outfit-slot-1')
    await next.click()
    await expect(page.getByTestId('today-outfit-swap')).toBeVisible()
    await page.getByTestId('today-outfit-swap-option-0').click()
    await expect(next).toBeFocused()
    await expect(picture.getByTestId('today-outfit-catalog-0')).toBeVisible()
  })

  test('[P0] [7.14-PIC-002] [FIGURE-WEB-CONSENT] the guardian-pending member can open a sample slot with catalog art', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'guardian-pending',
      screen: 'home',
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    const picture = page.getByTestId('today-outfit-picture')
    await expect(picture.getByTestId('today-outfit-catalog-0')).toBeVisible()
    await expect(picture.locator('img')).toHaveCount(0)
    const figure = picture.getByTestId('outfit-figure')
    await expect(figure).toBeVisible()
    await expect(figure.getByTestId(/^outfit-figure-photo-/)).toHaveCount(0)
    await picture.getByTestId('today-outfit-slot-0').click()
    await expect(page.getByTestId('today-outfit-swap-option-0')).toHaveAttribute(
      'aria-checked',
      'true'
    )
    await expect(page.getByTestId('shop-this-look-block')).toHaveCount(0)
  })

  test('[P0] [7.14-PIC-005] each piece is a 44 px target and opens a focused same-slot Swap', async ({
    page,
    interceptNetworkCall,
  }) => {
    const photo = await serveTodayPhoto(page)
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      todayPhotoUrl: photo.url,
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    const picture = page.getByTestId('today-outfit-picture')
    const slots = picture.getByRole('button', { name: /swap/i })
    await expect(slots).toHaveCount(3)
    const bounds = await Promise.all(
      (await slots.all()).map((slot) => slot.boundingBox())
    )
    for (const box of bounds) {
      expect(box).not.toBeNull()
      if (!box) continue
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    const [top, bottomBounds, shoes] = bounds
    expect(bottomBounds!.x - (top!.x + top!.width)).toBeGreaterThanOrEqual(8)
    expect(bottomBounds!.y).toBe(top!.y)
    expect(shoes!.y - (top!.y + top!.height)).toBeGreaterThanOrEqual(8)
    expect((await measureWebScreen(page, 'today')).stats.tileTargets).toBe(3)

    const bottom = picture.getByTestId('today-outfit-slot-1')
    const originalName = await bottom.getAttribute('aria-label')
    const swap = page.getByTestId('today-outfit-swap')
    await expect(picture.getByTestId('today-outfit-catalog-1')).toBeVisible()
    await bottom.click()
    await expect(swap).toBeVisible()
    await swap.getByTestId('today-outfit-swap-option-1').click()
    await expect(swap).toBeHidden()
    await expect(bottom).toBeFocused()
    await expect(bottom).not.toHaveAttribute('aria-label', originalName ?? '')
    await expect(picture.getByTestId('today-outfit-photo-0')).toBeVisible()
    await expect(picture.getByTestId('today-outfit-catalog-2')).toBeVisible()
  })

  test('[P0] [7.19-SWAP] offers matching owned pieces before catalog examples and keeps category fallback', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
    })
    const ownedTops = [
      {
        ...createReadyGarmentFixture({
          id: 'shell-garment-1',
          category: 'top',
          comfortRange: 'warm',
        }),
        subtype: 'tank',
      },
      {
        ...createReadyGarmentFixture({
          id: 'legacy-top',
          category: 'top',
          comfortRange: 'warm',
        }),
        subtype: null,
      },
      {
        ...createReadyGarmentFixture({
          id: 'other-tank',
          category: 'top',
          comfortRange: 'warm',
        }),
        subtype: 'tank',
      },
      {
        ...createReadyGarmentFixture({
          id: 'cold-tank',
          category: 'top',
          comfortRange: 'cold',
        }),
        subtype: 'tank',
      },
    ]
    const closetRead = interceptNetworkCall({
      method: 'GET',
      url: '**/api/v1/wardrobe/garments*',
      fulfillResponse: { body: { data: ownedTops } },
    })
    await page.goto('/')
    expect((await closetRead).request?.headers()['x-couture-garment-subtype']).toBe('1')
    await waitForShellSettled(page, router)

    const top = page.getByTestId('today-outfit-slot-0')
    const swap = page.getByTestId('today-outfit-swap')
    await top.click()
    const options = swap.getByRole('radio')
    await expect(swap.getByRole('radio', { checked: true })).toHaveAttribute(
      'data-garment-id',
      'shell-garment-1'
    )
    await expect(options.nth(1)).toHaveAttribute('data-garment-id', 'other-tank')
    await expect(options.nth(2)).toHaveAttribute('data-garment-id', 'legacy-top')
    await expect(swap.locator('[data-garment-id="cold-tank"]')).toHaveCount(0)
    await expect(options.nth(3)).toHaveAttribute('data-garment-id', /^sample:g:/)
    const firstSampleId = await options.nth(3).getAttribute('data-garment-id')
    expect(SAMPLE_CATALOG.garments.find(({ id }) => id === firstSampleId)?.subtype).toBe(
      'tank'
    )
    await testInfo.attach('today-subtype-swap-390x844', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    await swap.locator('[data-garment-id="legacy-top"]').click()
    await expect(swap).toBeHidden()
    await expect(top).toBeFocused()
    await top.click()
    await expect(swap.getByRole('radio', { checked: true })).toHaveAttribute(
      'data-garment-id',
      'legacy-top'
    )
  })
})

test.describe('Today sample figure at 320 px @local-lane', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('[FIGURE-WEB-NARROW-SAMPLE] Edit sample reveals the catalog figure', async ({
    page,
    interceptNetworkCall,
  }) => {
    await page.clock.setFixedTime(FIXED_NOW)
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'empty',
      screen: 'home',
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    const sample = page.getByTestId('member-sample-outfit')
    const edit = sample.getByTestId('home-edit-sample')
    const figure = sample.getByTestId('outfit-figure')
    const swaps = sample.getByTestId('today-outfit-picture').getByRole('button', {
      name: /swap/i,
    })
    await expect(edit).toHaveText('Edit sample')
    await expect(figure).toBeHidden()

    await edit.press('Enter')
    await expect(edit).toBeFocused()
    await expect(figure).toBeVisible()
    await expect(figure).toHaveRole('img')
    await expect(figure).toHaveAccessibleName('Preview outfit')
    const count = await swaps.count()
    expect(count).toBeGreaterThan(0)
    await expect(figure.getByTestId(/^outfit-figure-piece-/)).toHaveCount(count)
    await expect(figure.getByTestId(/^outfit-figure-piece-/).first()).toHaveAttribute(
      'data-garment-id',
      /^sample:g:/
    )
    await expect(sample.getByTestId('sample-save-look')).toBeVisible()

    await edit.press('Enter')
    await expect(figure).toBeHidden()
    await expect(edit).toBeFocused()
  })
})

for (const { width, colorScheme } of [
  ...SCHEMES.map((colorScheme) => ({ width: 320, colorScheme })),
  { width: 390, colorScheme: 'light' as const },
]) {
  test.describe(`Today figure at ${width} px in ${colorScheme} @local-lane`, () => {
    test.use({ colorScheme, locale: 'de-DE', viewport: { width, height: 640 } })

    test('[FIGURE-WEB-NARROW] details keep the figure and controls readable at 200% text', async ({
      page,
      interceptNetworkCall,
    }, testInfo) => {
      await page.clock.setFixedTime(FIXED_NOW)
      const { router } = await openFixtureShell(page, interceptNetworkCall, {
        mode: 'populated',
        screen: 'home',
      })
      const ids = [
        'knit-dress',
        'wool-overcoat',
        'ankle-boots',
        'wool-scarf',
        'canvas-tote',
        'flannel-shirt',
      ].map((slug) => `sample:g:${slug}`)
      const strings = getGuestPreviewStrings('de-DE')
      const swapNames = ids.map((id) => {
        const garment = SAMPLE_CATALOG.garments.find((garment) => garment.id === id)!
        const category = strings.values.category[garment.category]
        const action = formatPreviewString(strings.outfit.swap, { category })
        return {
          category: deDE.wardrobe.tagEditor.category[garment.category],
          accessibleName: `${action}: ${sampleGarmentText(garment, strings).name}`,
        }
      })
      serveSelection(interceptNetworkCall, ids)
      await page.goto('/')
      await waitForShellSettled(page, router)
      const wear = page.getByTestId('today-primary-action')
      const details = page.getByTestId('today-outfit-details')
      const figure = page.getByTestId('outfit-figure')
      await expectInFold(page, wear, 'Wear action at normal text size')

      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
      await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
      await expectReadable(wear)
      await expectReadable(details)
      const picture = page.getByTestId('today-outfit-picture')
      for (const [index, { accessibleName, category }] of swapNames.entries()) {
        const swap = picture.getByTestId(`today-outfit-slot-${index}`)
        await expect(swap).toHaveAccessibleName(accessibleName)
        await expect(swap.getByText(`${category} ↔`, { exact: true })).toBeVisible()
        await expectReadable(swap)
      }
      await details.focus()
      await page.keyboard.press('Enter')
      await expectFigurePieces(figure, ids)
      await expect(figure).toHaveAccessibleName(/\S/)
      await expect(figure.getByTestId('outfit-figure-fallback-0')).toBeVisible()
      await figure.scrollIntoViewIfNeeded()
      const box = await figure.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      await testInfo.attach(`today-figure-${width}x640-200-percent-${colorScheme}`, {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      })
    })
  })
}
