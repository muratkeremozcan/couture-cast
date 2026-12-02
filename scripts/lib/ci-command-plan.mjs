// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7: the upgrade and Test Store legs plan their commands as data
// ({ binary, args, cwd, env }), which their node tests read, and run them here in order. The first
// failing command ends the plan with its status; output is inherited so the job log shows it.
import path from 'node:path'
import { spawnSync } from 'node:child_process'

/** One command of a plan; `cwd` defaults to the repository the caller runs in. */
export const command = (binary, args, { cwd, env } = {}) => ({ binary, args, cwd, env })

/**
 * Runs each command under `env` and the command's own env, in its own cwd (else `cwd`), and
 * returns the first failing status, or 0.
 */
export function runPlan(commands, { cwd, env = process.env, spawn = spawnSync } = {}) {
  for (const { binary, args, cwd: own, env: extra } of commands) {
    const label = `${path.basename(binary)} ${args.slice(0, 2).join(' ')}`
    console.log(`::group::${label}`)
    const result = spawn(binary, args, {
      cwd: own ?? cwd,
      env: { ...env, ...extra },
      stdio: 'inherit',
    })
    console.log('::endgroup::')
    if (result.error) throw result.error
    if (result.status !== 0) {
      console.error(`::error::${label} exited ${result.status ?? result.signal}`)
      return result.status || 1
    }
  }
  return 0
}
