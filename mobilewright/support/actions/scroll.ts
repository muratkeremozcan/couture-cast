import type { Device, Locator } from '@mobilewright/core'
import type { Recurse } from './text'

/**
 * Scrolls down in short, slow swipes until an element is clear of the bottom edge, where a tap can
 * go to the system. `scrollIntoViewIfNeeded()` throws the list half a screen at a time, and on iOS
 * it can glide past an element in the middle of a long screen on every try.
 */
export async function scrollDownTo(device: Device, recurse: Recurse, element: Locator) {
  const { height } = await device.screenSize()
  await recurse(
    async () => {
      if (await element.isVisible()) {
        const box = await element.boundingBox()
        if (box.y + box.height <= height * 0.9) return true
      }
      await device.screen.swipe('up', { distance: height * 0.2, duration: 600 })
      return false
    },
    (reached) => reached,
    {
      timeout: 20_000,
      interval: 250,
      log: 'Scrolling down to the element',
      error: 'Scrolling down did not reach the element',
    }
  )
}
