// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
import { SIGNED_IN_HOME_MS } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'a signed-out member signs in with an emailed code',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/story65/signin-request.yaml' },
      { type: 'replaces', description: 'maestro/story65/signin-verify.yaml' },
    ],
  },
  async ({ screen, signIn }) => {
    // `signIn` starts by checking that Home shows the signed-out welcome.
    await signIn()

    await log.step('Home belongs to the member now')
    await screen.getByTestId('tab-home').tap()
    await expect(screen.getByTestId('outfit-recommendation-card')).toBeVisible({
      timeout: SIGNED_IN_HOME_MS,
    })
    await expect(screen.getByTestId('home-signed-out-welcome')).not.toBeVisible()
  }
)
