import fs from 'node:fs'
import path from 'node:path'

// These flows require rebuilt native modules, genuine Auth, and original OS resource proof.
export const NATIVE_MAESTRO_FLOWS = new Set(['share-card-export.yaml'])

/**
 * Story CC-7.9: pixel snapshot flows. Their baselines are taken on the Android `small_phone`
 * of the visual shard (pr-mobile-e2e.yml), so a suite run on any other device never discovers
 * them; they run when named, or through `resolve-maestro-shard.mjs --lane visual`.
 */
export const VISUAL_MAESTRO_FLOWS = new Set(['shell-visual-snapshots.yaml'])
export const isVisualMaestroFlow = (flow) => VISUAL_MAESTRO_FLOWS.has(path.basename(flow))

/** Per-flow watchdog used by both the serial runner and Android device queues. */
export function maestroFlowTimeoutMs(flow, override) {
  if (override) return Number(override)
  // CC-8.16 PR 352: the final preferences write succeeded at 354 s. The retry
  // took another 62 s after that write to relaunch and verify the CTA.
  return path.basename(flow) === 'commerce-affiliate.yaml' ? 480_000 : 360_000
}

/**
 * Root flows the generic Maestro runner may run, sorted. `subflows/` and the story
 * folders are fragments reached through `runFlow`, and native-only flows belong to
 * their own harness.
 */
export const discoverRunnableMaestroFlows = (projectRoot) =>
  fs
    .readdirSync(path.join(projectRoot, 'maestro'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .filter((entry) => !NATIVE_MAESTRO_FLOWS.has(entry.name))
    .filter((entry) => !VISUAL_MAESTRO_FLOWS.has(entry.name))
    .map((entry) => `maestro/${entry.name}`)
    .sort()

/** An explicit request for a native-only flow is a misroute, never a silent skip. */
export const assertGenericMaestroFlows = (flows) => {
  if (flows.some((flow) => NATIVE_MAESTRO_FLOWS.has(path.basename(flow))))
    throw new Error(
      'Use scripts/run-story68-native.mjs for share-card-export.yaml. It requires a rebuilt client and actual OS resource inspection.'
    )
}
