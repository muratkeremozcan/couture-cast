// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
import { startGuest } from '../../fixtures/guest'
import { firstLaunch } from '../../support/actions/first-launch'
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

test(
  'a cleared app starts signed out while its last member still has a session',
  { tag: '@P0' },
  async ({ screen, device, bundleId, platform, signIn, backend, owner }) => {
    const id = (name: string) => screen.getByTestId(name)
    await signIn()
    await id('tab-home').tap()
    await expect(id('outfit-recommendation-card')).toBeVisible({
      timeout: SIGNED_IN_HOME_MS,
    })
    await expect(id('home-signed-out-welcome')).not.toBeVisible()

    await log.step('A guest cannot start while the app holds a session')
    await expect(startGuest(screen, backend, owner)).rejects.toThrow('stale_session')

    await log.step('Clear the app and open it for the first time again')
    await firstLaunch(device, bundleId!, platform)
    await expect(id('home-signed-out-welcome')).toBeVisible()
    await expect(id('outfit-recommendation-card')).not.toBeVisible()
    // `signIn` checks after the test that the backend still holds the session.
  }
)
