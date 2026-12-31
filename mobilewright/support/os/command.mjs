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
 * @template {'utf8' | 'buffer'} Encoding
 * @param {string} name
 * @param {string[]} args
 * @param {{ encoding: Encoding, timeout: number, maxBuffer?: number }} options
 * @returns {Promise<Encoding extends 'buffer' ? Buffer : string>}
 */
export async function run(name, args, options) {
  const running = promisify(execFile)(name, args, options)
  // A program that reads its input would wait for it until the time is up.
  running.child.stdin?.end()
  return (await running).stdout
}

/**
 * A program with its first arguments. Each call adds the rest and resolves with the trimmed text.
 * @param {string} name
 * @param {...string} first
 * @returns {(...args: string[]) => Promise<string>}
 */
export const command =
  (name, ...first) =>
  async (...args) => {
    const options = { timeout: COMMAND_MS, maxBuffer: 64 * 1024 * 1024 }
    const text = await run(name, [...first, ...args], { encoding: 'utf8', ...options })
    return text.trim()
  }
