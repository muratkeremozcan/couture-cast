// Learning path Step 56: Guest wardrobe and outfit preview.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-56-guest-wardrobe-and-outfit-preview
// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import {
  ADULT_BIRTHDATE,
  chooseComfort,
  openComfort,
  openPreviewGate,
  openSaveSheet,
  passAgeGate,
} from '../../screens/guest-preview'
import { expectPrivately, fillPrivately } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'

/** The look for cold weather, wind and rain, in the order the preview shows it. */
const PREVIEW_LOOK = [
  ['outerwear', 'fleece-zip'],
  ['dress', 'knit-dress'],
  ['shoes', 'ankle-boots'],
  ['accessory', 'wool-scarf'],
] as const

test(
  'a visitor signs up from the preview and keeps the look and the comfort choices',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/guest-preview-conversion.yaml' },
      {
        type: 'replaces',
        description: 'maestro/guest-preview/guest-preview-conversion-verify.yaml',
      },
    ],
  },
  async ({ screen, platform, recurse, backend, guest }) => {
    const id = (name: string) => screen.getByTestId(name)
    const context = { screen, recurse, platform: platform ?? 'android' }

    await log.step('Choose comfort settings in the preview')
    await openPreviewGate(screen)
    await passAgeGate(screen)
    await openComfort(screen)
    await chooseComfort(context, 'thermal-cold')
    await chooseComfort(context, 'wind-low')
    await chooseComfort(context, 'rain-high')
    for (const [, garment] of PREVIEW_LOOK) {
      const tile = id(`guest-preview-garment-${garment}`)
      await tile.scrollIntoViewIfNeeded({ direction: 'down' })
      await expect(tile, garment).toBeVisible()
    }

    await log.step('Save the look and ask for a signup code')
    await openSaveSheet(screen)
    await id('guest-preview-create-account').tap()
    await expect(id('signup-back-to-preview')).toBeVisible()
    await expect(id('finish-signup-birthdate')).toHaveCount(0)
    const email = guest.newAddress()
    // An empty field reads as its accessible name.
    await expect(id('signup-email-input')).toHaveText('Email')
    await fillPrivately(context, 'signup-email-input', email)
    const requested = Date.now()
    await id('signup-submit').tap()
    await expect(id('signup-code-input')).toBeVisible({ timeout: 20_000 })
    await expect(id('signup-status')).toHaveText('Check your email for the sign-in code.')
    // Local Auth took the request and sent the mail; the proxy made no code of its own.
    expect(backend.authRequests(requested)).toEqual(['/auth/v1/otp real-local-auth'])

    await log.step('Verify the mailed code; no account exists before the finish step')
    await expect(id('signup-code-input')).toHaveText('Email code')
    await fillPrivately(
      context,
      'signup-code-input',
      await backend.mailedCode(email, requested)
    )
    // The keyboard covered this button once. It stays open, and one tap has to work.
    await recurse(
      () => screen.keyboard.isVisible(),
      (open) => open,
      { timeout: 15_000, error: 'The keyboard did not open' }
    )
    await id('signup-submit').scrollIntoViewIfNeeded()
    await id('signup-submit').tap()
    await expect(id('finish-signup-birthdate')).toBeVisible({ timeout: 45_000 })
    await expectPrivately(context, 'finish-signup-email', email)
    await expectPrivately(context, 'finish-signup-birthdate', ADULT_BIRTHDATE)
    expect(await guest.accounts(email)).toEqual([])
    await id('finish-signup-create').scrollIntoViewIfNeeded()
    await id('finish-signup-create').tap()

    await log.step('Review the proposed settings and accept them')
    await expect(id('guest-preview-review-proposed')).toBeVisible({ timeout: 30_000 })
    for (const line of [
      'How warm you feel: I tend to feel cold',
      'How wind feels: Wind bothers me',
      'When you pack for rain: I pack often',
    ])
      await expect(
        id('guest-preview-review-proposed').getByText(line),
        line
      ).toBeVisible()
    const [account, ...others] = await guest.accounts(email)
    if (!account || others.length) throw new Error('one_account_expected')
    const saved = async () => {
      const accounts = await guest.accounts(email)
      expect(accounts, 'the one account of this address').toEqual([account])
      const where = { user_id: account.id }
      return backend.withPrisma(async (prisma) => ({
        comfort: await prisma.comfortPreferences.findUnique({
          where,
          select: {
            runs_cold_warm: true,
            wind_tolerance: true,
            precip_preparedness: true,
          },
        }),
        looks: await prisma.savedLook.findMany({
          where,
          select: { id: true, look_id: true, composition: true },
        }),
      }))
    }
    // The defaults of a new account.
    expect(await saved()).toEqual({
      comfort: {
        runs_cold_warm: 'neutral',
        wind_tolerance: 'medium',
        precip_preparedness: 'medium',
      },
      looks: [],
    })
    await id('guest-preview-review-use').scrollIntoViewIfNeeded()
    await id('guest-preview-review-use').tap()

    await log.step('The look is in Saved and opens')
    await expect(screen.getByText('Saved to your looks.')).toBeVisible({
      timeout: 20_000,
    })
    await expect(id('looks-screen')).toBeVisible()
    const [look] = (await saved()).looks
    const card = id(`saved-look-card-${look?.id}`)
    await expect(card).toBeVisible({ timeout: 25_000 })
    await card.tap()
    await expect(id('saved-look-detail')).toBeVisible({ timeout: 20_000 })
    // Read last, so that nothing the app does on the way can change it unseen.
    const after = await saved()
    expect(after.comfort).toEqual({
      runs_cold_warm: 'cold',
      wind_tolerance: 'low',
      precip_preparedness: 'high',
    })
    expect(after.looks).toHaveLength(1)
    expect(after.looks[0]?.look_id).toBe('sample:l:winter-knit')
    const pieces = after.looks[0]?.composition as { category: string; itemId: string }[]
    expect(pieces.map(({ category, itemId }) => `${category} ${itemId}`)).toEqual(
      PREVIEW_LOOK.map(([category, garment]) => `${category} sample:g:${garment}`)
    )
  }
)
