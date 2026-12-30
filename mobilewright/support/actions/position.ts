import type { Locator } from '@mobilewright/core'

/** Whether one element ends above the start of another. Mobilewright has no relative locators. */
export async function isAbove(upper: Locator, lower: Locator) {
  const [first, second] = [await upper.boundingBox(), await lower.boundingBox()]
  return first.y + first.height <= second.y
}

/** Whether one element ends to the left of the start of another. */
export async function isLeftOf(left: Locator, right: Locator) {
  const [first, second] = [await left.boundingBox(), await right.boundingBox()]
  return first.x + first.width <= second.x
}
