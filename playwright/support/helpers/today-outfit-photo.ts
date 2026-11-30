// Learning path Step 71: Today's outfit as a picture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-71-todays-outfit-as-a-picture
import path from 'node:path'
import type { Page } from '@playwright/test'

const url = 'https://today-photo.example.test/top.png'
const photo = path.resolve(
  __dirname,
  '../../../apps/api/test/fixtures/garment-tagging/neutral-top.png'
)
const cutoutDress =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 100" width="72" height="100">' +
  '<path fill="#d29c37" d="M20 2 L29 2 Q36 20 43 2 L52 2 L48 30 L69 98 L3 98 L24 30Z"/>' +
  '</svg>'

export async function serveTodayPhoto(
  page: Page,
  { hold, fail, dress }: { hold?: boolean; fail?: boolean; dress?: boolean } = {}
) {
  const imageUrl = dress ? 'https://today-photo.example.test/dress.svg' : url
  let markRequested!: () => void
  const requested = new Promise<void>((resolve) => {
    markRequested = resolve
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  if (!hold) release()
  await page.route(imageUrl, async (route) => {
    markRequested()
    await gate
    if (fail) await route.abort('failed')
    else if (dress)
      await route.fulfill({ body: cutoutDress, contentType: 'image/svg+xml' })
    else await route.fulfill({ path: photo, contentType: 'image/png' })
  })
  return { url: imageUrl, requested, release }
}
