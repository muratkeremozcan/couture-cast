import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, test as base } from '@mobilewright/test'

const PNG_HEADER = '89504e470d0a1a0a'

/**
 * Saves a screenshot in the run's private directory. A test names the screenshots it owes in its
 * `evidence` annotations, and it fails when one is missing or is no PNG.
 */
export const test = base.extend<{
  saveScreenshot: (name: string, png: Buffer) => void
  treeBeforePicture: void
}>({
  // It needs `screen`, so it ends just before Mobilewright takes its failure picture. With the tree
  // Mobilewright reads after the picture, failure-evidence.mjs knows both sides of it.
  treeBeforePicture: [
    async ({ screen }, use, testInfo) => {
      await use()
      if (testInfo.status === testInfo.expectedStatus) return
      const tree = await screen.viewTree().catch(() => undefined)
      if (tree)
        await testInfo.attach('view-tree-before-picture', {
          body: JSON.stringify(tree),
          contentType: 'application/json',
        })
    },
    { auto: true },
  ],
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
