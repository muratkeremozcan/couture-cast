// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { weatherDouble } from './weather-double.ts'

test('a weather double that is down fails the read, so no count is compared', async (t) => {
  const target = process.env.MW_TARGET
  process.env.MW_TARGET = 'emulator-5554'
  t.after(() => {
    if (target === undefined) delete process.env.MW_TARGET
    else process.env.MW_TARGET = target
  })
  const answer = (status, body) => weatherDouble(() => Promise.resolve({ status, body }))
  await assert.rejects(answer(500, { message: 'down' }).counts(), /weather double/)
  await assert.rejects(answer(404, {}).requests(), /weather double/)
  const counts = { geocoding: 1, forecast: 2 }
  assert.deepEqual(await answer(200, counts).counts(), counts)
})
