// The theme, text size, status bar and API address of the small phone, and the way back to normal.
// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import { appearanceCommands } from '../../../scripts/lib/device-appearance-endpoint.mjs'
import { DEVICE_PORTS } from '../ports.mjs'

/**
 * Puts the phone in the state every picture starts from: light, standard text and a fixed status bar
 * at 12:00. Each way back is added to `undo` before the first change, on its own, so one failed step
 * never holds back another.
 *
 * @param {(args: string[]) => string} adb
 * @param {{ serial: string, bundleId: string, apiPort: number, undo: (() => unknown)[] }} run
 */
export function smallPhone(adb, { serial, bundleId, apiPort, undo }) {
  const shell = (...args) => adb(['-s', serial, 'shell', ...args])
  const change = (route, value) => {
    const plan = appearanceCommands(route, { device: serial, ...value }, [serial])
    if (!('commands' in plan)) throw new Error(plan.message)
    for (const args of plan.commands) {
      const output = adb(args)
      // `am` and `cmd` print some errors and still exit with 0.
      if (/^(Error|Exception)/m.test(output)) throw new Error(output.trim())
    }
  }
  const reverse = (port) =>
    adb(['-s', serial, 'reverse', `tcp:${DEVICE_PORTS.api}`, `tcp:${port}`])
  /** @param {'light' | 'dark'} scheme */
  const setTheme = (scheme) =>
    change('/night', { mode: scheme === 'dark' ? 'yes' : 'no' })
  const setStatusBar = (demo) => change('/status-bar', { demo })
  /** 320 dp wide with text at twice its size, or the standard 360 dp. @param {boolean} enlarged */
  const setEnlargedText = (enlarged) => change('/community-text', { enlarged })

  /** What the phone reports about itself. The status bar has no reading. */
  const read = () => ({
    night: shell('cmd', 'uimode', 'night').trim(),
    size: shell('wm', 'size').trim().split(/\s/).at(-1),
    fontScale: shell('settings', 'get', 'system', 'font_scale').trim(),
    api: adb(['-s', serial, 'reverse', '--list']).match(
      new RegExp(`tcp:${DEVICE_PORTS.api} tcp:(\\d+)`)
    )?.[1],
  })
  const normal = {
    night: 'Night mode: no',
    size: '720x1280',
    fontScale: '1.0',
    api: String(apiPort),
  }
  undo.push(
    () => {
      const found = read()
      const wrong = Object.keys(normal).filter((key) => found[key] !== normal[key])
      if (wrong.length)
        throw new Error(wrong.map((key) => `${key} is ${found[key]}`).join(', '))
    },
    // The app keeps its language in its own data. The member, who has one too, is deleted.
    () => {
      if (shell('pm', 'clear', bundleId).trim() !== 'Success')
        throw new Error('app_data_not_cleared')
    },
    () => reverse(apiPort),
    () => setEnlargedText(false),
    () => setStatusBar(false),
    () => setTheme('light')
  )

  setEnlargedText(false)
  setTheme('light')
  setStatusBar(true)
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
