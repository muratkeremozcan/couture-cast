import type { Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { scrollWhole } from '../support/actions/scroll'
import { fillFocused, type ScreenContext } from '../support/actions/text'

export const ADULT_BIRTHDATE = '1990-05-05'

/** From the signed-out Home: opens the preview at its age gate. */
export async function openPreviewGate(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await expect(id('home-try-sample')).toHaveText('Show me looks')
  await id('home-try-sample').tap()
  await expect(id('guest-preview-gate')).toBeVisible({ timeout: 20_000 })
}

/** On the age gate: enters a birthdate and continues. */
export async function submitBirthdate(screen: Screen, birthdate: string) {
  const id = (name: string) => screen.getByTestId(name)
  await fillFocused(id('guest-preview-birthdate'), birthdate)
  await id('guest-preview-gate-submit').tap()
}

/** On the age gate: enters a birthdate old enough and waits for the sample outfit. */
export async function passAgeGate(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await submitBirthdate(screen, ADULT_BIRTHDATE)
  await expect(id('guest-preview-outfit')).toBeVisible()
  await expect(id('guest-preview-gate')).toHaveCount(0)
}

/** On the sample outfit: opens the comfort choices. */
export async function openComfort(screen: Screen) {
  const toggle = screen.getByTestId('guest-preview-comfort-toggle')
  await toggle.scrollIntoViewIfNeeded()
  await toggle.tap()
  await screen.getByTestId('guest-preview-thermal-cold').scrollIntoViewIfNeeded()
}

/** Whether a radio button is the chosen one. The iOS driver reports it in the value only. */
const isChosen = async (radio: Locator, platform: string) =>
  platform === 'ios'
    ? (await radio.getValue()) === 'radio button, checked'
    : radio.isChecked()

/** Chooses one comfort option and waits until it is the checked one of its group. */
export async function chooseComfort(
  { screen, recurse, platform }: ScreenContext,
  option: 'thermal-cold' | 'wind-low' | 'rain-high'
) {
  const choice = screen.getByTestId(`guest-preview-${option}`)
  await choice.scrollIntoViewIfNeeded()
  expect(await isChosen(choice, platform), `${option} before the tap`).toBe(false)
  await choice.tap()
  // The new outfit above can be taller and push the choice off the screen.
  await recurse(
    async () => {
      await choice.scrollIntoViewIfNeeded()
      return isChosen(choice, platform)
    },
    (chosen) => chosen,
    {
      timeout: 15_000,
      interval: 250,
      log: `Waiting for ${option} to be chosen`,
      error: `${option} was not chosen`,
    }
  )
}

/** Opens the sheet that asks a guest for an account before a look is saved. */
export async function openSaveSheet(context: Pick<ScreenContext, 'screen' | 'recurse'>) {
  const { screen } = context
  const save = screen.getByTestId('sample-save-look')
  await scrollWhole(context, screen.getByTestId('guest-preview-screen'), save)
  await expect(screen.getByTestId('guest-preview-save-sheet')).toHaveCount(0)
  await save.tap()
  await expect(screen.getByTestId('guest-preview-save-sheet')).toBeVisible()
}
