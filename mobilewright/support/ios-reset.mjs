// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import { execFileSync } from 'node:child_process'

/**
 * Empties a simulator's keychain. The app keeps its Supabase session there, outside the data that
 * `clearAppData` removes, so without this the next test starts signed in as the last member.
 * @param {string} udid a booted simulator
 */
export function resetIosKeychain(udid) {
  execFileSync('xcrun', ['simctl', 'keychain', udid, 'reset'], {
    timeout: 30_000,
    stdio: 'pipe',
  })
}
