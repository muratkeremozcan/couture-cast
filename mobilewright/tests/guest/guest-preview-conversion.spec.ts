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
import {
  closeAndroidKeyboard,
  expectPrivately,
  fillPrivately,
} from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'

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
    await passAgeGate(context)
    await openComfort(screen)
    await chooseComfort(context, 'thermal-cold')
    await chooseComfort(context, 'wind-low')
    await chooseComfort(context, 'rain-high')

    await log.step('Save the look and ask for a signup code')
    await openSaveSheet(screen)
    await id('guest-preview-create-account').tap()
    await expect(id('signup-back-to-preview')).toBeVisible()
    await expect(id('finish-signup-birthdate')).toHaveCount(0)
    const email = guest.newAddress()
    await fillPrivately(context, 'signup-email-input', email)
    const requested = Date.now()
    await id('signup-submit').tap()
    await expect(id('signup-code-input')).toBeVisible({ timeout: 20_000 })
    await expect(id('signup-status')).toHaveText('Check your email for the sign-in code.')
    // Local Auth took the request and sent the mail; the proxy made no code of its own.
    expect(backend.authRequests(requested)).toEqual(['/auth/v1/otp real-local-auth'])

    await log.step('Verify the mailed code; no account exists before the finish step')
    await fillPrivately(
      context,
      'signup-code-input',
      await backend.mailedCode(email, requested)
    )
    await closeAndroidKeyboard(context)
    await id('signup-submit').tap()
    await expect(id('finish-signup-birthdate')).toBeVisible({ timeout: 45_000 })
    await expectPrivately(context, 'finish-signup-email', email)
    await expectPrivately(context, 'finish-signup-birthdate', ADULT_BIRTHDATE)
    expect(await guest.appUserIds(email)).toEqual([])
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
    const [userId, ...others] = await guest.appUserIds(email)
    expect(userId, 'the account the finish step made').toBeDefined()
    expect(others).toHaveLength(0)
    const saved = () =>
      backend.withPrisma(async (prisma) => ({
        comfort: await prisma.comfortPreferences.findUnique({
          where: { user_id: userId },
          select: {
            runs_cold_warm: true,
            wind_tolerance: true,
            precip_preparedness: true,
          },
        }),
        looks: await prisma.savedLook.findMany({
          where: { user_id: userId },
          select: { id: true },
        }),
      }))
    const proposal = {
      runs_cold_warm: 'cold',
      wind_tolerance: 'low',
      precip_preparedness: 'high',
    } as const
    const before = await saved()
    expect(before.comfort).not.toEqual(proposal)
    expect(before.looks).toHaveLength(0)
    await id('guest-preview-review-use').scrollIntoViewIfNeeded()
    await id('guest-preview-review-use').tap()

    await log.step('The look is in Saved and opens')
    await expect(screen.getByText('Saved to your looks.')).toBeVisible({
      timeout: 20_000,
    })
    await expect(id('looks-screen')).toBeVisible()
    const after = await saved()
    expect(after.comfort).toEqual(proposal)
    expect(after.looks).toHaveLength(1)
    const card = id(`saved-look-card-${after.looks[0]?.id}`)
    await expect(card).toBeVisible({ timeout: 25_000 })
    await card.tap()
    await expect(id('saved-look-detail')).toBeVisible({ timeout: 20_000 })
  }
)
