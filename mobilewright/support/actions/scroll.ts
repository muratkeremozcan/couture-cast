import type { Device, Locator } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import type { Phone } from '../os/phone'
import type { Recurse, ScreenContext } from './text'

/**
 * Scrolls down in short, slow swipes until an element is clear of the bottom edge, where a tap can
 * go to the system. `scrollIntoViewIfNeeded()` throws the list half a screen at a time, and on iOS
 * it can glide past an element in the middle of a long screen on every try.
 *
 * An element that is drawn late can already be above the page. Pass the `holder` it sits at the top
 * of, and the `page`: once the holder has reached the top of the page without it, the page goes back.
 */
export async function scrollDownTo(
  device: Device,
  recurse: Recurse,
  element: Locator,
  { holder, page }: { holder?: Locator; page?: Locator } = {}
) {
  const passed = async () =>
    holder !== undefined &&
    page !== undefined &&
    (await holder.isVisible()) &&
    (await holder.boundingBox()).y <= (await page.boundingBox()).y
  const { height } = await device.screenSize()
  await recurse(
    async () => {
      if (await element.isVisible()) {
        const box = await element.boundingBox()
        if (box.y + box.height <= height * 0.9) return true
      }
      const direction = !(await element.isVisible()) && (await passed()) ? 'down' : 'up'
      await device.screen.swipe(direction, { distance: height * 0.2, duration: 600 })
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

/**
 * Scrolls a page until an element is all there, and looks above first. The tree cuts an element off at
 * the edge of its page, and `scrollIntoViewIfNeeded()` accepts one of which a single line is left. A
 * tap on that line hits nothing.
 */
export async function scrollWhole(
  { screen, recurse }: Pick<ScreenContext, 'screen' | 'recurse'>,
  page: Locator,
  element: Locator
) {
  await recurse(
    async () => {
      const { y, height } = await page.boundingBox()
      const box = (await element.isVisible()) ? await element.boundingBox() : undefined
      const pastEnd = box !== undefined && box.y + box.height >= y + height
      if (box && box.y > y && !pastEnd) return true
      await screen.swipe(pastEnd ? 'up' : 'down', {
        startY: y + height / 2,
        distance: height * 0.3,
        duration: 600,
      })
      return false
    },
    (reached) => reached,
    {
      timeout: 20_000,
      interval: 250,
      log: 'Scrolling the page to the whole element',
      error: 'Scrolling the page did not reach the whole element',
    }
  )
}

/** Taps on a field that open no keyboard before the app is left and opened again. */
const KEYBOARD_TAPS = 5

/**
 * Scrolls a form until an element is clear of its end, with the keyboard still open. The form has to
 * end above the keyboard first: the element tree knows nothing of the keyboard, so a covered element
 * reads as visible. An element past the end of the form is not in the tree at all. Tap it next.
 *
 * React Native sometimes takes a drag for a tap, and a tap on the form closes the keyboard. A phone
 * that has just booted can also leave it closed. Pass the field the member types in as `focused`, and
 * a tap on it opens the keyboard again. The keyboard app can also take the request and draw nothing.
 * Android then drops every further tap, so after a few the app is left and opened again.
 */
export async function scrollAboveKeyboard(
  { screen, recurse, platform, phone }: ScreenContext & { phone: Phone },
  form: Locator,
  element: Locator,
  focused?: Locator
) {
  const endOf = async (locator: Locator) => {
    const { y, height } = await locator.boundingBox()
    return y + height
  }
  const aboveKeyboard = async (locator: Locator) => {
    const top = await phone.keyboardTop()
    return top !== undefined && (await endOf(locator)) <= top
  }
  // The simulator types through a hardware keyboard, so iOS has nothing to clear.
  const keyboard = platform !== 'ios'
  let taps = 0
  /** Opens the keyboard again when it has closed, and says whether it had. */
  const reopened = async () => {
    if (!focused) return false
    if ((await phone.keyboardTop()) !== undefined) {
      taps = 0
      return false
    }
    if (taps < KEYBOARD_TAPS) {
      await focused.tap()
      taps += 1
    } else {
      await phone.returnToApp()
      taps = 0
    }
    return true
  }
  if (keyboard)
    await recurse(
      async () => !(await reopened()) && aboveKeyboard(form),
      (clear) => clear,
      {
        timeout: 15_000,
        interval: 250,
        log: 'Waiting for the form to end above the open keyboard',
        error: 'The form does not end above an open keyboard',
      }
    )
  await recurse(
    async () => {
      if (keyboard && focused && !(await aboveKeyboard(form))) {
        await reopened()
        return false
      }
      const { y, height } = await form.boundingBox()
      // The tree cuts an element off at the end of the form, so one that touches it is not all there.
      if ((await element.isVisible()) && (await endOf(element)) < y + height) return true
      await screen.swipe('up', {
        startY: y + height / 2,
        distance: height * 0.4,
        duration: 600,
      })
      return false
    },
    (reached) => reached,
    {
      timeout: 20_000,
      interval: 250,
      log: 'Scrolling the form to the element',
      error: 'Scrolling the form did not reach the element',
    }
  )
  if (keyboard)
    expect(await aboveKeyboard(element), 'it is above the open keyboard').toBe(true)
}
