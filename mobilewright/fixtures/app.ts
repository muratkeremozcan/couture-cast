import { expect, test as base } from '@mobilewright/test'
import { firstLaunch } from '../support/actions/first-launch'

/** Starts every test on a cleared app, so no sign-in or setting carries over from another test. */
export const test = base.extend({
  device: async ({ device, bundleId, platform }, use) => {
    if (!bundleId) throw new Error('bundle_id_missing')
    // run.mjs read this name from the emulator it prepared.
    expect(device.id, 'the device run.mjs prepared').toBe(process.env.MW_DEVICE ?? '')
    await firstLaunch(device, bundleId, platform)
    await use(device)
  },
})
