import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'

const PNG_HEADER = '89504e470d0a1a0a'

/**
 * Saves a screenshot in the run's private directory. A test names the screenshots it owes in its
 * `evidence` annotations, and it fails when one is missing or is no PNG.
 */
export const test = base.extend<{ saveScreenshot: (name: string, png: Buffer) => void }>({
  saveScreenshot: [
    async ({}, use, testInfo) => {
      const file = (name: string) =>
        testInfo.outputPath(`${testInfo.project.name}-${name}.png`)
      await use((name, png) => writeFileSync(file(name), png))
      if (testInfo.errors.length) return
      for (const { type, description = '' } of testInfo.annotations) {
        if (type !== 'evidence') continue
        const path = file(description)
        expect(existsSync(path), `screenshot ${description} was saved`).toBe(true)
        expect(
          readFileSync(path).subarray(0, 8).toString('hex'),
          `screenshot ${description} is a PNG`
        ).toBe(PNG_HEADER)
      }
    },
    { auto: true },
  ],
})
