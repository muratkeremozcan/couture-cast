import { test as base } from '@mobilewright/test'

/** Starts every test on a cleared app, so no sign-in or setting carries over from another test. */
export const test = base.extend({
  device: async ({ device, bundleId }, use) => {
    if (!bundleId) throw new Error('bundle_id_missing')
    await device.clearAppData(bundleId)
    await device.launchApp(bundleId)
    await use(device)
  },
})
