// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
/**
 * Story 8.8 (review M6): the Android app state a Story 6.5 tap case needs just before the OS
 * tap. Presenting a notification starts the app's own VIEW intent, which brings it to the
 * front, so a background case must be checked after it is sent back, not assumed.
 */

/**
 * The package of the resumed activity in `adb shell dumpsys activity activities` output
 * (`topResumedActivity=ActivityRecord{... u0 <package>/<activity> t12}` on current releases,
 * `mResumedActivity:` on older ones), or null when no activity is resumed.
 */
export function resumedActivityPackage(dumpsysText) {
  const line = String(dumpsysText ?? '')
    .split('\n')
    .find((row) => /\b(topResumedActivity|mResumedActivity|ResumedActivity)\b/.test(row))
  return /\su\d+\s+([^\s/]+)\//.exec(line ?? '')?.[1] ?? null
}

/**
 * Whether the app is in the state a case's lifecycle names: `warm` running in the foreground,
 * `background` running behind another app's resumed activity (an unreadable dumpsys, which
 * leaves `foreground` null, never counts as background), `cold` not running.
 *
 * @param {{ lifecycle: 'warm' | 'background' | 'cold', running: boolean, foreground: string | null, appId: string }} state
 */
export function androidLifecycleHolds({ lifecycle, running, foreground, appId }) {
  if (lifecycle === 'warm') return running && foreground === appId
  if (lifecycle === 'background')
    return running && typeof foreground === 'string' && foreground !== appId
  if (lifecycle === 'cold') return !running
  throw new Error(`Unknown lifecycle ${lifecycle}`)
}
