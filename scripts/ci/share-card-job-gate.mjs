import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export const requiredShareCardJobs = Object.freeze([
  // The API32 journey runs as two shards; its evidence job proves both reported their cases.
  'original-resource',
  'original-resource-evidence',
  'browser-acceptance',
  'android36-native-matrix',
  // Both API36 matrix shards reported exactly their cases (a matrix job succeeds only when both
  // legs do, so this job also catches a leg that passed without its full report).
  'android36-matrix-evidence',
  'android36-original',
  'android36-controls',
  'android36-interaction',
  'android36-release-font',
  // The iOS journey, its evidence and the Expo Go proof run in ios-native-jobs.yml (story 6.15 D6).
])

// The lane every event runs. Every other required job drives Maestro on an emulator, so the workflow
// skips it on the automatic events and runs it by manual dispatch only (owner, 2026-12-29).
export const automaticShareCardJobs = Object.freeze(['browser-acceptance'])
export const pullRequestEvent = 'pull_request'
export const dispatchEvent = 'workflow_dispatch'
/** The events that start the workflow by themselves: they run the browser lane only. */
export const automaticEvents = Object.freeze([pullRequestEvent, 'push', 'schedule'])

// The job that plans the lanes (scripts/ci/lanes.mjs), and the lane that gates the browser job.
// On a pull request that changes nothing the browser lane builds, runs or reads, the plan skips
// browser-acceptance; every other event runs every lane.
export const laneJobName = 'lanes'
export const shareCardLane = 'share-card'
export const shareCardLaneCondition = `fromJSON(needs.${laneJobName}.outputs.plan)['${shareCardLane}']`

/** Whether a pull request's lane plan runs the browser lane; refuses an unreadable plan. */
function browserLaneRuns(plan) {
  if (
    !plan ||
    typeof plan !== 'object' ||
    Array.isArray(plan) ||
    typeof plan[shareCardLane] !== 'boolean'
  )
    throw new Error('share_card_lane_plan_invalid')
  return plan[shareCardLane]
}

/**
 * Missing, skipped, cancelled and failed jobs all prevent aggregate success, so a skipped shard
 * never counts. The automatic events expect the device lanes to be skipped (and require it) and
 * the browser lane to succeed; only on a pull request may the lane plan skip the browser lane,
 * which then must be skipped. A manual dispatch, and any event not named here, needs every job to
 * succeed whatever the plan says.
 */
export function assertShareCardJobs(results, eventName, plan) {
  if (
    !results ||
    typeof results !== 'object' ||
    Array.isArray(results) ||
    Object.keys(results).length !== requiredShareCardJobs.length ||
    Object.keys(results).some((name) => !requiredShareCardJobs.includes(name))
  )
    throw new Error('share_card_job_results_invalid')
  const deviceLanesSkipped = automaticEvents.includes(eventName)
  const browserRuns = eventName === pullRequestEvent ? browserLaneRuns(plan) : true
  const expected = (name) => {
    if (!deviceLanesSkipped) return 'success'
    if (!automaticShareCardJobs.includes(name)) return 'skipped'
    return browserRuns ? 'success' : 'skipped'
  }
  const failed = requiredShareCardJobs.filter(
    (name) => results[name]?.result !== expected(name)
  )
  if (failed.length)
    throw new Error(`share_card_required_jobs_failed: ${failed.join(', ')}`)
  return [...requiredShareCardJobs]
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    let results
    try {
      results = JSON.parse(process.env.CC68_JOB_RESULTS ?? '')
    } catch {
      throw new Error('share_card_job_results_invalid')
    }
    // The gate needs the lanes job for its plan (CC68_LANE_PLAN). A lanes job can fail after
    // writing that output, so a plan counts only when the job itself succeeded.
    if (results && typeof results === 'object' && !Array.isArray(results)) {
      if (results[laneJobName]?.result !== 'success')
        throw new Error('share_card_lanes_job_failed')
      delete results[laneJobName]
    }
    let plan
    try {
      plan = JSON.parse(process.env.CC68_LANE_PLAN ?? '')
    } catch {
      plan = undefined
    }
    console.log(
      `Required share-card jobs passed: ${assertShareCardJobs(
        results,
        process.env.CC68_EVENT_NAME,
        plan
      ).join(', ')}`
    )
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
