// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13 and D15): the upgrade legs install the previous
// step's build and this head's build over it. The previous step is main as this branch left it,
// `git merge-base HEAD origin/main`, so the legs serve every SDK step (6.15b to 6.15e) without
// naming an SDK. On main itself (the nightly run) the merge base is HEAD, and the previous step is
// main before the last merge: HEAD's first parent.
//
//   node scripts/ci/upgrade-base.mjs >> "$GITHUB_OUTPUT"     sha=<base> and head=<HEAD>
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const SHA = /^[0-9a-f]{40}$/

/** The predecessor of `head`: the merge base, or HEAD's first parent when they are one commit. */
export function upgradeBase({ head, mergeBase, firstParent }) {
  for (const [name, value] of Object.entries({ head, mergeBase }))
    if (!SHA.test(String(value))) throw new Error(`upgrade_base_${name}_invalid:${value}`)
  if (mergeBase !== head) return mergeBase
  if (!SHA.test(String(firstParent)))
    throw new Error(`upgrade_base_first_parent_invalid:${firstParent}`)
  return firstParent
}

/** One git answer, trimmed; any failure throws. */
function git(args, spawn) {
  const result = spawn('git', args, { encoding: 'utf8', timeout: 60_000 })
  if (result.error || result.status !== 0)
    throw new Error(
      `upgrade_base_git_failed:${args[0]}:${result.status ?? result.error?.code}`
    )
  return result.stdout.trim()
}

/** The base and head of this checkout, which must hold origin/main's history. */
export function resolveUpgradeBase({ spawn = spawnSync, main = 'origin/main' } = {}) {
  const head = git(['rev-parse', 'HEAD'], spawn)
  const mergeBase = git(['merge-base', 'HEAD', main], spawn)
  const firstParent = mergeBase === head ? git(['rev-parse', 'HEAD^1'], spawn) : undefined
  return { head, base: upgradeBase({ head, mergeBase, firstParent }) }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    const { head, base } = resolveUpgradeBase()
    console.log(`sha=${base}`)
    console.log(`head=${head}`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
