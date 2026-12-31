// The theme, text size, status bar and API address of the small phone, and the way back to normal.
// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import { appearanceCommands } from '../../../scripts/lib/device-appearance-endpoint.mjs'
import { DEVICE_PORTS } from '../ports.mjs'

/**
 * Puts the phone in the state every picture starts from: light, standard text and a fixed status bar
 * at 12:00. Each command of the way back is added to `undo` before the first change, on its own, so one
 * failed step never holds back another.
 *
 * @param {(args: string[]) => Promise<string>} adb
 * @param {{ serial: string, bundleId: string, apiPort: number, undo: (() => unknown)[] }} run
 */
export async function smallPhone(adb, { serial, bundleId, apiPort, undo }) {
  const shell = async (...args) => (await adb(['-s', serial, 'shell', ...args])).trim()
  /** One step for each command of a change. */
  const steps = (route, value) => {
    const plan = appearanceCommands(route, { device: serial, ...value }, [serial])
    if (!('commands' in plan)) throw new Error(plan.message)
    return plan.commands.map((args) => async () => {
      const output = await adb(args)
      // `am` and `cmd` print some errors and still exit with 0.
      if (/^(Error|Exception)/m.test(output)) throw new Error(output.trim())
    })
  }
  const change = async (route, value) => {
    for (const step of steps(route, value)) await step()
  }
  const reverse = (port) =>
    adb(['-s', serial, 'reverse', `tcp:${DEVICE_PORTS.api}`, `tcp:${port}`])
  /** @param {'light' | 'dark'} scheme */
  const setTheme = (scheme) =>
    change('/night', { mode: scheme === 'dark' ? 'yes' : 'no' })
  /** 320 dp wide with text at twice its size, or the standard 360 dp. @param {boolean} enlarged */
  const setEnlargedText = (enlarged) => change('/community-text', { enlarged })

  /** What the phone reports about itself. The status bar has no reading. */
  const read = async () => {
    const night = await shell('cmd', 'uimode', 'night')
    const sizes = await shell('wm', 'size')
    const fontScale = await shell('settings', 'get', 'system', 'font_scale')
    const routes = await adb(['-s', serial, 'reverse', '--list'])
    return {
      night,
      size: sizes.split(/\s/).at(-1),
      fontScale,
      api: routes.match(new RegExp(`tcp:${DEVICE_PORTS.api} tcp:(\\d+)`))?.[1],
    }
  }
  const normal = {
    night: 'Night mode: no',
    size: '720x1280',
    fontScale: '1.0',
    api: String(apiPort),
  }
  undo.push(
    async () => {
      const found = await read()
      const wrong = Object.keys(normal).filter((key) => found[key] !== normal[key])
      if (wrong.length)
        throw new Error(wrong.map((key) => `${key} is ${found[key]}`).join(', '))
    },
    // The app keeps its language in its own data. The member, who has one too, is deleted.
    async () => {
      if ((await shell('pm', 'clear', bundleId)) !== 'Success')
        throw new Error('app_data_not_cleared')
    },
    () => reverse(apiPort),
    ...steps('/community-text', { enlarged: false }),
    ...steps('/status-bar', { demo: false }),
    ...steps('/night', { mode: 'no' })
  )

  await setEnlargedText(false)
  await setTheme('light')
  await change('/status-bar', { demo: true })
  return {
    setTheme,
    setEnlargedText,
    /** Leads the app's fixed API address to another port of this computer. */
    leadApiTo: reverse,
  }
}

/** The Auth user an `authorization` header names, or undefined. The API checks the signature. */
export function holderOf(authorization) {
  try {
    const payload = authorization.split('.')[1]
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).sub
  } catch {
    return undefined
  }
}
