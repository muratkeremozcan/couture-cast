// Learning path Step 75: Find mini skirts, tights and socks.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-75-find-mini-skirts-tights-and-socks
// Learning path Step 76: Garment subtypes.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-76-garment-subtypes
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
import {
  getGuestPreviewStrings,
  SAMPLE_CATALOG,
  todayCatalogSlot,
  type TodaySlot,
} from '@couture/utils'
import { screen, waitFor, within } from '@testing-library/react'
import type * as ReactNative from 'react-native'
import { expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import i18n, { initI18n } from '@/src/lib/i18n'
import deDE from '../../assets/locales/de-DE.json'
import { TodayOutfitPicture } from './today-outfit-picture'

const device = vi.hoisted(() => ({ fontScale: 1, width: 390 }))
vi.mock('react-native', async (original) => {
  const native = await original<typeof ReactNative>()
  return {
    ...native,
    useWindowDimensions: () => ({ ...native.useWindowDimensions(), ...device }),
  }
})

const tights = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:opaque-tights')!
const socks = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:ribbed-socks')!
const scarf = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:wool-scarf')!

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

async function expectPaintedPhoto(withinControl: HTMLElement) {
  await waitFor(() => {
    const image = withinControl.querySelector('img')!
    expect(image).not.toBeNull()
    expect(image.naturalWidth).toBeGreaterThan(0)
    expect(getComputedStyle(image).opacity).toBe('1')
    for (const element of [image, image.parentElement!]) {
      const { width, height } = element.getBoundingClientRect()
      expect(width).toBeGreaterThan(0)
      expect(height).toBeGreaterThan(0)
    }
  })
}

it('[7.19-SWAP] names an owned slot and its current option with the localized subtype', async () => {
  const slot: TodaySlot = {
    itemId: 'owned-boots',
    kind: 'garment',
    category: 'shoes',
    subtype: 'ankle-boots',
    art: { key: '', primary: '', secondary: '' },
  }
  const view = await render(
    <TodayOutfitPicture
      figureLabel="Preview outfit"
      slots={[slot]}
      strings={getGuestPreviewStrings('fr-FR')}
      locale="fr-FR"
      getOptions={() => [slot]}
      onChoose={vi.fn()}
    />
  )
  const opener = screen.getByTestId('today-outfit-slot-0')
  expect(opener).toHaveAccessibleName(/Bottines/)
  await userEvent.click(opener)
  const sheet = within(await screen.findByTestId('today-outfit-swap'))
  expect(sheet.getByRole('radio', { checked: true })).toHaveAccessibleName(/Bottines/)
  await view.unmount()
})

it('[7.18-SWAP-002] expands the native sample picture past 12 choices and selects the last piece', async () => {
  const current = todayCatalogSlot(tights)
  const choose = vi.fn()
  const candidates = [
    scarf,
    ...Array.from({ length: 11 }, (_, index) => ({
      ...socks,
      id: `sample:g:socks-fixture-${index + 1}`,
    })),
  ]
  const view = await render(
    <TodayOutfitPicture
      figureLabel="Preview outfit"
      slots={[current]}
      strings={getGuestPreviewStrings('en-US')}
      getSampleOptions={() => ({ current: tights, candidates, range: 'mild' })}
      onChoose={choose}
    />
  )
  const opener = screen.getByTestId('today-outfit-slot-0')
  await userEvent.click(opener)
  const sheet = within(await screen.findByTestId('today-outfit-swap'))
  expect(sheet.getAllByRole('radio')).toHaveLength(12)
  expect(sheet.getByRole('radio', { checked: true })).toHaveAccessibleName(
    /Opaque tights.*current/i
  )
  expect(
    within(sheet.getByRole('group', { name: 'Socks' })).getAllByRole('radio')
  ).toHaveLength(11)
  expect(sheet.queryByRole('group', { name: 'Scarves' })).toBeNull()

  await userEvent.click(screen.getByTestId('today-outfit-swap-show-more'))
  expect(sheet.getAllByRole('radio')).toHaveLength(13)
  const scarfGroup = sheet.getByRole('group', { name: 'Scarves' })
  const revealed = within(scarfGroup).getByTestId('today-outfit-swap-option-12')
  await waitFor(() => expect(revealed).toHaveFocus())
  await userEvent.click(revealed)
  expect(choose).toHaveBeenCalledExactlyOnceWith(0, todayCatalogSlot(scarf))
  await waitFor(() => expect(screen.queryByTestId('today-outfit-swap')).toBeNull())

  await userEvent.click(opener)
  const reopened = within(await screen.findByTestId('today-outfit-swap'))
  expect(reopened.getAllByRole('radio')).toHaveLength(12)
  expect(screen.getByTestId('today-outfit-swap-show-more')).toBeVisible()
  await view.unmount()
})

it.each([
  { composition: 'inline', cutout: false, otherSlots: [] },
  {
    composition: 'compact',
    cutout: true,
    otherSlots: [tights, socks, scarf, SAMPLE_CATALOG.garments[0]!].map(todayCatalogSlot),
  },
])(
  'preserves loaded Today tile and Swap option photos in the $composition layout',
  async ({ cutout, otherSlots }) => {
    const owned: TodaySlot = {
      itemId: 'owned-boots',
      kind: 'garment',
      category: 'shoes',
      subtype: 'ankle-boots',
      art: { key: '', primary: '', secondary: '' },
      imageAccess: {
        url: photo,
        expiresAt: '2099-01-01T00:00:00.000Z',
        ...(cutout && { cutout: true as const }),
      },
    }
    const view = await render(
      <TodayOutfitPicture
        figureLabel="Preview outfit"
        slots={[owned, ...otherSlots]}
        strings={getGuestPreviewStrings('en-US')}
        getOptions={() => [owned]}
        onChoose={vi.fn()}
      />
    )
    try {
      const opener = screen.getByRole('button', { name: /swap.*ankle boots/i })
      await expectPaintedPhoto(opener)
      await userEvent.click(opener)
      const sheet = within(await screen.findByTestId('today-outfit-swap'))
      await expectPaintedPhoto(sheet.getByRole('radio', { checked: true }))
    } finally {
      await view.unmount()
    }
  }
)

it('keeps the German Swap labels within their hit areas at 2x text size', async () => {
  await initI18n()
  await i18n.changeLanguage('de-DE')
  device.width = 320
  device.fontScale = 2
  const strings = getGuestPreviewStrings('de-DE')
  const slots = [
    'knit-dress',
    'wool-overcoat',
    'ankle-boots',
    'wool-scarf',
    'canvas-tote',
    'flannel-shirt',
  ].map((slug) =>
    todayCatalogSlot(SAMPLE_CATALOG.garments.find(({ id }) => id === `sample:g:${slug}`)!)
  )
  const view = await render(
    <div style={{ width: 240 }}>
      <TodayOutfitPicture
        figureLabel="Preview outfit"
        slots={slots}
        strings={strings}
        locale="de-DE"
        getOptions={() => []}
        onChoose={vi.fn()}
      />
    </div>
  )
  try {
    for (const [index, slot] of slots.entries()) {
      const swap = screen.getByTestId(`today-outfit-slot-${index}`)
      const category = deDE.wardrobe.tagging.options.category[slot.category]
      const label = within(swap).getByText(`${category} ↔`)
      // React Native Web has no OS text scale, so enlarge the painted label in its real layout.
      label.style.fontSize = '24px'
      label.style.lineHeight = '32px'
      const target = swap.getBoundingClientRect()
      expect(target.width).toBeGreaterThanOrEqual(44)
      expect(target.height).toBeGreaterThanOrEqual(44)
      const range = document.createRange()
      range.selectNodeContents(label)
      const lines = Array.from(range.getClientRects())
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        expect(line.left).toBeGreaterThanOrEqual(target.left - 1)
        expect(line.right).toBeLessThanOrEqual(target.right + 1)
        expect(line.top).toBeGreaterThanOrEqual(target.top - 1)
        expect(line.bottom).toBeLessThanOrEqual(target.bottom + 1)
      }
    }
  } finally {
    device.width = 390
    device.fontScale = 1
    await view.unmount()
    await i18n.changeLanguage('en-US')
  }
})
