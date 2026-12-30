// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
import { expect, log, test } from '../../support/merged-fixtures'

test(
  '[P0] a signed-out member signs in with an emailed code',
  {
    annotation: [
      { type: 'replaces', description: 'maestro/story65/signin-request.yaml' },
      { type: 'replaces', description: 'maestro/story65/signin-verify.yaml' },
    ],
  },
  async ({ device, deviceId, apiRequest, signIn }) => {
    expect(device.id).toBe(deviceId!)

    await log.step('Confirm the local API is healthy')
    const { status } = await apiRequest({ method: 'GET', path: '/api/health' })
    expect(status).toBe(200)

    await signIn()
  }
)
