// Learning path Step 142: Community post specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-142-community-post-specs
import type { Device, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { openTab } from '../support/actions/navigation'
import { appendText, fillFocused, type Recurse } from '../support/actions/text'
import type { Phone } from '../support/os/phone'
import { openLink } from '../support/os/system-screens'

export async function openHighlightedPost(screen: Screen, phone: Phone, device: Device) {
  await openLink(
    { screen, phone },
    device,
    'couturecast-story68:///?source=notification&type=community&cardId=lookbook-5',
    screen.getByTestId('highlighted-community-card-lookbook-5')
  )
  await expect(screen.getByTestId('community-post-card-lookbook-5')).toBeVisible()
}

export async function allClimates(screen: Screen) {
  const id = (name: string) => screen.getByTestId('community-' + name)
  await openTab(screen, 'community')
  await expect(id('new-post-button')).toBeVisible()
  await expect(screen.getByText('Post', { exact: true })).toBeVisible()
  await id('climate-filter').tap()
  await expect(id('climate-sheet')).toBeVisible()
  await expect(id('filter-chip-auto')).toBeVisible()
  await expect(id('band-unresolved')).not.toBeVisible()
  await id('filter-chip-all').tap()
  await expect(id('climate-sheet')).not.toBeVisible()
  await expect(screen.getByText('All climates')).toBeVisible()
}

export async function enterParts(
  {
    screen,
    phone,
    platform,
    recurse,
  }: { screen: Screen; phone: Phone; platform: string | undefined; recurse: Recurse },
  fieldId: string,
  parts: string[],
  counter?: string
) {
  const field = screen.getByTestId(fieldId)
  let value = ''
  for (const part of parts) {
    if (value) await appendText(field, platform ?? 'android', value, part)
    else await fillFocused(field, part)
    value += part
    await expect(field).toBeFocused()
    if (platform !== 'ios')
      await recurse(
        async () => (await phone.keyboardTop()) !== undefined,
        (open) => open,
        { error: 'Software keyboard closed during text entry' }
      )
    if (counter)
      await expect(screen.getByTestId(counter)).toHaveText(
        value.length +
          ' of ' +
          (counter === 'report-details-count' ? 500 : 280) +
          ' characters'
      )
    else
      await expect(
        screen.getByText(value.length + ' / 280 characters', { exact: true })
      ).toBeVisible()
  }
}
