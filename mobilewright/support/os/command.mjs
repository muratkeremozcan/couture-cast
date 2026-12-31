// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

/** The limit `support/device.mjs` gives its own device commands. */
const COMMAND_MS = 120_000

/**
 * Runs a program, such as adb, and resolves with what it printed. mobilecli asks every 54 seconds
 * whether the test is still there and hangs up 6 seconds later, so a test that has a phone connected
 * must stay free to answer. A synchronous call here would block it.
 * @param {string} name
 * @param {...string} first the arguments of every call
 * @returns {(...args: string[]) => Promise<string>}
 */
export const command =
  (name, ...first) =>
  async (...args) => {
    const limits = { encoding: 'utf8', timeout: COMMAND_MS, maxBuffer: 64 * 1024 * 1024 }
    return (await promisify(execFile)(name, [...first, ...args], limits)).stdout.trim()
  }
