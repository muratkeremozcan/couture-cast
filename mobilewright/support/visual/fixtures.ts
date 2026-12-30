// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startTodayVisualFixtures } from '../../../scripts/lib/today-visual-fixtures.mjs'
import { compareAll } from '../../../scripts/visual-baselines/compare-native.mjs'
import { attemptAll } from '../attempts.mjs'
import { expect, test as kit } from '../merged-fixtures'
import { DEVICE_PORTS, hostPorts } from '../ports.mjs'
import { privateFindings } from '../public-text.mjs'
import { holderOf, smallPhone } from './small-phone.mjs'
import { themeOf } from './theme.mjs'

const BASELINES = fileURLToPath(new URL('../../snapshots/shell-visual', import.meta.url))

const adb = (args: string[]) =>
  execFileSync('adb', args, {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

interface Look
  extends Pick<ReturnType<typeof smallPhone>, 'setTheme' | 'setEnlargedText'> {
  /** What Today shows from its next load: the top with its photo, without it, or no garment. */
  setToday: (variant: 'full' | 'missing' | 'empty') => Promise<void>
  /** Waits until the app has asked for the photo that `missing` withholds. */
  photoWasRequested: () => Promise<void>
}

interface Pictures {
  /** Saves the whole screen once two pictures in a row are the same. A name works once. */
  take: (name: string) => Promise<void>
  /** Waits until most of the screen has the brightness of this theme. */
  expectTheme: (scheme: 'light' | 'dark') => Promise<void>
  /** Compares all twelve with their baselines, and names each one that differs. */
  expectBaselines: () => Promise<void>
}

/** The kit's `test`, on the small phone with a fixed status bar and a Today that never changes. */
export const test = kit.extend<{ look: Look; pictures: Pictures }>({
  look: [
    async ({ backend, member, apiRequest, bundleId }, use) => {
      const serial = process.env.MW_TARGET ?? ''
      const undo: (() => unknown)[] = []
      const restore = async () => {
        const errors = await attemptAll(undo.toReversed())
        if (errors.length)
          throw new Error(
            `phone_not_restored: ${errors.map((error) => error.message).join('; ')}`
          )
      }
      try {
        const apiPort = hostPorts(serial).api
        const phone = smallPhone(adb, { serial, bundleId: bundleId!, apiPort, undo })
        const today = await startTodayVisualFixtures({
          apiOrigin: backend.apiBaseUrl,
          mobileOrigin: `http://127.0.0.1:${DEVICE_PORTS.api}`,
          garmentId: member.garments.top,
          isMember: (authorization) => holderOf(authorization) === member.authUserId,
        })
        undo.unshift(() => today.close())
        phone.leadApiTo(today.port)
        const control = async (method: 'GET' | 'POST', path: string) => {
          const { status } = await apiRequest({ method, path, baseUrl: today.controlUrl })
          expect(status, `answer of the Today fixture to ${path}`).toBe(204)
        }
        await use({
          setTheme: phone.setTheme,
          setEnlargedText: phone.setEnlargedText,
          setToday: (variant) => control('POST', variant),
          photoWasRequested: () => control('GET', 'missing-requested'),
        })
      } finally {
        await restore()
      }
    },
    { timeout: 60_000 },
  ],

  // `look` comes first here, so the phone is ready before the app's first launch. It is undone after
  // the device is released, so a failure picture still shows the phone as the test left it.
  device: async ({ look: _look, device }, use) => {
    await use(device)
  },

  pictures: async ({ screen, recurse, backend }, use, testInfo) => {
    const folder = testInfo.outputPath('shell-visual')
    mkdirSync(folder, { recursive: true })
    const taken = new Map<string, { publishable: boolean }>()
    const file = (name: string) => join(folder, `${name}.png`)

    await use({
      async take(name) {
        if (taken.has(name)) throw new Error(`picture_taken_twice: ${name}`)
        const shows = async () => JSON.stringify(await screen.viewTree())
        const before = await shows()
        let last: Buffer | undefined
        await recurse(
          async () => {
            const next = await screen.screenshot({ format: 'png' })
            const still = last?.equals(next) ?? false
            last = next
            return still
          },
          (still) => still,
          {
            timeout: 15_000,
            interval: 250,
            log: `Waiting for ${name} to stand still`,
            error: `${name} does not stand still`,
          }
        )
        writeFileSync(file(name), last!)
        // failure-evidence.mjs has the same rule: a picture is public when the screen was clean
        // just before it and just after it.
        const publishable = [before, await shows()].every(
          (tree) => !privateFindings(tree, backend.directory).length
        )
        taken.set(name, { publishable })
      },
      async expectTheme(scheme) {
        await recurse(
          async () => themeOf(await screen.screenshot({ format: 'png' })),
          (shown) => shown === scheme,
          {
            timeout: 15_000,
            interval: 250,
            log: `Waiting for the ${scheme} theme`,
            error: `The app does not show the ${scheme} theme`,
          }
        )
      },
      async expectBaselines() {
        const different = await compareAll({
          actualDir: folder,
          baselineDir: BASELINES,
        })
        // The names go in the message, because the run report shows only its first line.
        const names = different.map((problem) => String(problem).split(':')[0]).join(', ')
        expect(different, `pictures that differ from their baselines: ${names}`).toEqual(
          []
        )
      },
    })

    if (testInfo.status === testInfo.expectedStatus) return
    const published = process.env.MW_FAILURE_DIR
    if (published) mkdirSync(published, { recursive: true })
    for (const [name, { publishable }] of taken)
      for (const picture of [name, `${name}-diff`]) {
        if (!existsSync(file(picture))) continue
        await testInfo.attach(picture, { path: file(picture), contentType: 'image/png' })
        if (published && publishable)
          copyFileSync(file(picture), join(published, `${picture}.png`))
      }
  },
})

export { expect, log } from '../merged-fixtures'
