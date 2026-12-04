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
const MOBILE_PACKAGE = 'apps/mobile/package.json'
// The owner authorized SDK 58 to carry SDK 57's reviewed source while its release is held.
export const SDK_57_CARRY = '0767dadce724efa23104c4fd811fd5d924814131'
export const SDK_54_RELEASE = 'e74ea08b13cf5d7fb00cf0a9b07eceb09ff8ac2b'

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

function expoSdkAt(revision, spawn) {
  const { dependencies } = JSON.parse(
    git(['show', `${revision}:${MOBILE_PACKAGE}`], spawn)
  )
  const match = /^[~^]?(\d+)\./.exec(dependencies?.expo ?? '')
  if (!match) throw new Error(`upgrade_base_expo_sdk_invalid:${revision}`)
  return Number(match[1])
}

/** SDK 58 proves its actual SDK 57 predecessor and an independently pinned direct upgrade. */
export function resolveSdk58UpgradeBase({ head, fromSdk54 = false, spawn = spawnSync }) {
  if (!SHA.test(String(head))) throw new Error(`upgrade_base_head_invalid:${head}`)
  const base = fromSdk54 ? SDK_54_RELEASE : SDK_57_CARRY
  const expected = fromSdk54 ? 54 : 57
  if (expoSdkAt(head, spawn) !== 58 || expoSdkAt(base, spawn) !== expected)
    throw new Error('upgrade_base_sdk_mismatch')
  git(['merge-base', '--is-ancestor', base, head], spawn)
  return { head, base }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    const head = git(['rev-parse', 'HEAD'], spawnSync)
    const requested = process.argv.slice(2)
    if (
      requested.length > 1 ||
      (requested.length === 1 && requested[0] !== '--from-sdk54')
    )
      throw new Error('upgrade_base_unknown_argument')
    const route = process.env.UPGRADE_PREDECESSOR
    if (route !== undefined && route !== 'sdk57' && route !== 'sdk54-direct')
      throw new Error('upgrade_base_unknown_predecessor')
    const fromSdk54 = requested.length === 1 || route === 'sdk54-direct'
    const sdk = expoSdkAt(head, spawnSync)
    if ((fromSdk54 || route !== undefined) && sdk !== 58)
      throw new Error('upgrade_base_sdk_mismatch')
    const { base } =
      sdk === 58 ? resolveSdk58UpgradeBase({ head, fromSdk54 }) : resolveUpgradeBase()
    console.log(`sha=${base}`)
    console.log(`head=${head}`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
