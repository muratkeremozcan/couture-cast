// Learning path Step 95: See an outfit on a figure.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
// Learning path Step 71: Today's outfit as a picture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-71-todays-outfit-as-a-picture
// Learning path Step 75: Find mini skirts, tights and socks.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-75-find-mini-skirts-tights-and-socks
// Learning path Step 76: Garment subtypes.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-76-garment-subtypes
import {
  getGuestPreviewStrings,
  SAMPLE_CATALOG,
  todayCatalogSlot,
  type TodaySlot,
} from '@couture/utils'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutEffect, type ReactElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'
import { getI18n } from '../../i18n'
import { OutfitPieceArt } from './outfit-figure'
import { TodayOutfitPicture } from './today-outfit-picture'

const top: TodaySlot = {
  itemId: 'member-top',
  category: 'top',
  kind: 'garment',
  art: { key: '', primary: '', secondary: '' },
  imageAccess: {
    url: 'https://storage.example.test/top.png',
    expiresAt: '2026-11-20T15:10:00.000Z',
  },
}
const bottom: TodaySlot = {
  itemId: 'sample:g:chinos',
  category: 'bottom',
  kind: 'catalog',
  art: { key: 'trousers', primary: '#bca481', secondary: '#8f7652' },
}
const alternative: TodaySlot = { ...bottom, itemId: 'sample:g:dark-jeans' }
const strings = getGuestPreviewStrings('en-US')

function renderPicture(picture: ReactElement, locale = 'en-US') {
  const i18n = getI18n(locale)
  return render(picture, {
    wrapper: ({ children }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>,
  })
}

function mount(
  slots: TodaySlot[],
  getOptions = (index: number) => [slots[index]!, alternative]
) {
  const choose = vi.fn()
  const view = renderPicture(
    <TodayOutfitPicture
      figureLabel="Preview outfit"
      slots={slots}
      strings={strings}
      getOptions={getOptions}
      onChoose={choose}
    />
  )
  return { choose, view }
}

afterEach(() => vi.useRealTimers())

it('[7.19-SWAP] names an owned slot and its current option with the localized subtype', async () => {
  const slot: TodaySlot = {
    ...top,
    category: 'shoes',
    subtype: 'ankle-boots',
    imageAccess: undefined,
  }
  renderPicture(
    <TodayOutfitPicture
      figureLabel="Preview outfit"
      slots={[slot]}
      strings={getGuestPreviewStrings('fr-FR')}
      locale="fr-FR"
      getOptions={() => [slot]}
      onChoose={vi.fn()}
    />,
    'fr-FR'
  )
  const opener = screen.getByTestId('today-outfit-slot-0')
  expect(opener).toHaveAccessibleName(/Bottines/)
  await userEvent.setup().click(opener)
  expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName(/Bottines/)
})

it('exchanges only a loaded photo, then restores catalog art when its access expires', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-20T15:09:59.000Z'))
  mount([top, bottom])
  const first = screen.getByTestId('today-outfit-slot-0')
  const figure = screen.getByRole('img', { name: 'Preview outfit' })
  expect(within(figure).getByTestId('outfit-figure-fallback-0')).toBeVisible()
  expect(within(first).getByTestId('today-outfit-catalog-0')).toBeVisible()
  const image = first.querySelector('img')!
  expect(image).toHaveAttribute('referrerpolicy', 'no-referrer')
  fireEvent.load(image)
  expect(within(first).getByTestId('today-outfit-photo-0')).toBeVisible()
  expect(within(figure).getByTestId('outfit-figure-fallback-0')).toBeVisible()
  expect(screen.getByTestId('today-outfit-catalog-1')).toBeVisible()

  act(() => {
    vi.advanceTimersByTime(1_000)
  })
  expect(within(first).getByTestId('today-outfit-catalog-0')).toBeVisible()
  expect(first.querySelector('img')).toBeNull()
})

it('removes a signed source that expires before its passive effect is scheduled', () => {
  vi.useFakeTimers()
  const expiresAt = Date.parse(top.imageAccess!.expiresAt)
  vi.setSystemTime(expiresAt - 1)

  function Photo() {
    useLayoutEffect(() => {
      expect(screen.getByTestId('expiry-photo').querySelector('img')).not.toBeNull()
      vi.setSystemTime(expiresAt)
    }, [])
    return (
      <div data-testid="expiry-photo">
        <OutfitPieceArt piece={top} index={0} figure />
      </div>
    )
  }

  render(<Photo />)
  expect(screen.getByTestId('expiry-photo').querySelector('img')).toBeNull()
  expect(screen.getByTestId('outfit-figure-fallback-0')).toBeVisible()
})

it('keeps failed photo art and lets a neighboring slot open, select and return focus', async () => {
  vi.setSystemTime(new Date('2026-11-20T15:00:00.000Z'))
  const { choose } = mount([top, bottom])
  const user = userEvent.setup()
  const first = screen.getByTestId('today-outfit-slot-0')
  fireEvent.error(first.querySelector('img')!)
  expect(within(first).getByTestId('today-outfit-catalog-0')).toBeVisible()
  expect(first.querySelector('img')).toBeNull()

  const sibling = screen.getByTestId('today-outfit-slot-1')
  await user.click(sibling)
  const swap = screen.getByTestId('today-outfit-swap')
  expect(within(swap).getByRole('radio', { checked: true })).toHaveFocus()
  await user.click(within(swap).getByRole('radio', { checked: false }))
  expect(choose).toHaveBeenCalledExactlyOnceWith(1, alternative)
  expect(sibling).toHaveFocus()
})

it('shows an expired slot as catalog art and closes Swap without a change', async () => {
  const expired = {
    ...top,
    imageAccess: { ...top.imageAccess!, expiresAt: '2000-01-01T00:00:00.000Z' },
  }
  const { choose } = mount([expired], () => [expired])
  const user = userEvent.setup()
  const slot = screen.getByTestId('today-outfit-slot-0')
  expect(slot.querySelector('img')).toBeNull()
  await user.click(slot)
  expect(screen.getByTestId('today-outfit-swap-option-0')).toBeVisible()
  await user.click(screen.getByTestId('today-outfit-swap-option-0'))
  expect(choose).not.toHaveBeenCalled()
  expect(slot).toHaveFocus()
})

it('[7.18-SWAP-002] expands the sample picture sheet and focuses the first revealed choice', async () => {
  const current = SAMPLE_CATALOG.garments.find(
    ({ id }) => id === 'sample:g:opaque-tights'
  )!
  const socks = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:ribbed-socks')!
  const scarf = SAMPLE_CATALOG.garments.find(({ id }) => id === 'sample:g:wool-scarf')!
  const candidates = [
    scarf,
    ...Array.from({ length: 11 }, (_, index) => ({
      ...socks,
      id: `sample:g:socks-fixture-${index + 1}`,
    })),
  ]
  const user = userEvent.setup()
  const choose = vi.fn()
  renderPicture(
    <TodayOutfitPicture
      figureLabel="Preview outfit"
      slots={[todayCatalogSlot(current)]}
      strings={strings}
      getSampleOptions={() => ({ current, candidates, range: 'mild' })}
      onChoose={choose}
    />
  )
  const opener = screen.getByTestId('today-outfit-slot-0')
  await user.click(opener)
  const sheet = within(screen.getByRole('dialog'))
  expect(sheet.getAllByRole('radio')).toHaveLength(12)
  expect(sheet.getByRole('radio', { checked: true })).toHaveFocus()
  expect(sheet.queryByRole('group', { name: 'Scarves' })).toBeNull()

  await user.click(sheet.getByRole('button', { name: 'Show more' }))
  expect(sheet.getAllByRole('radio')).toHaveLength(13)
  const revealed = within(sheet.getByRole('group', { name: 'Also works' })).getByRole(
    'radio',
    { name: 'Wool scarf' }
  )
  await waitFor(() => expect(revealed).toHaveFocus())
  await user.keyboard('{Enter}')
  expect(choose).toHaveBeenCalledExactlyOnceWith(0, todayCatalogSlot(scarf))
  expect(opener).toHaveFocus()

  await user.click(opener)
  const reopened = within(screen.getByRole('dialog'))
  expect(reopened.getAllByRole('radio')).toHaveLength(12)
  await user.keyboard(' ')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(choose).toHaveBeenCalledTimes(1)
})
