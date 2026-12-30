// Learning path Step 135: Mobilewright on a hosted Mac.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-135-mobilewright-on-a-hosted-mac
import { fillPrivately } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'

const FILLS = 10

test(
  // scripts/ci/mobilewright-ios.mjs asks for this test by its title.
  'the email field takes 10 fills in a row with the keyboard open',
  {
    tag: '@P1',
    annotation: [
      {
        type: 'adds',
        description:
          'The driver could not close the iOS keyboard, so every fill leaves it open',
      },
    ],
  },
  async ({ screen, recurse, platform }) => {
    const id = (name: string) => screen.getByTestId(name)
    await expect(id('home-signed-out-welcome')).toBeVisible()
    await id('home-sign-in').tap()
    await expect(id('signin-screen')).toBeVisible()
    await expect(id('signin-submit')).toBeDisabled()

    // Every value is new, and each is longer or shorter than the last. So a fill that does nothing,
    // adds to the old text or leaves a part of it fails at its own number.
    for (let fill = 1; fill <= FILLS; fill++) {
      await log.step(`Fill ${fill} of ${FILLS}`)
      const name = fill % 2 ? `a-longer-name-for-fill-${fill}` : `fill-${fill}`
      await fillPrivately(
        { screen, recurse, platform: platform ?? 'ios' },
        'signin-email-input',
        `${name}@example.test`
      )
      await expect(id('signin-submit')).toBeEnabled()
    }
  }
)
