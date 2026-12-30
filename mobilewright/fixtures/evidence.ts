import { writeFileSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'

const PNG_HEADER = '89504e470d0a1a0a'

/** Saves a screenshot in the run's private directory after checking that it is a real PNG. */
export const test = base.extend<{ saveScreenshot: (name: string, png: Buffer) => void }>({
  saveScreenshot: async ({}, use, testInfo) => {
    await use((name, png) => {
      expect(png.subarray(0, 8).toString('hex'), `${name} is a PNG`).toBe(PNG_HEADER)
      writeFileSync(testInfo.outputPath(`${testInfo.project.name}-${name}.png`), png)
    })
  },
})
