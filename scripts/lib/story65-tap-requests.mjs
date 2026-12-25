// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
//
// The API requests of one notification tap, as closed values: method, route template, phase,
// status and duration (scripts/ci/native-api-requests.mjs). No id, query, body or token is copied.
//
// Nightly run 51737975815, iOS `tap --case background`: the opened thread showed "Comments could
// not be updated". Only the simulator's network log said that the API had answered 503, and it
// named no route.
import fs from 'node:fs'
import { apiRequestRecord } from '../ci/native-api-requests.mjs'

/** Enough for a two minute tap: a poll or refresh takes two lines per request. */
export const TAP_REQUEST_ROWS = 200

export const tapRequestsFile = (label) => `api-requests-${label}.json`

/** The record of what `file` gained after byte `from`; a missing log is not an idle API. */
export function tapRequestRecord(file, from) {
  if (!fs.existsSync(file)) return { apiLog: 'missing' }
  const bytes = fs.readFileSync(file)
  // A log shorter than the mark was replaced by a restarted API: all of it is newer.
  const text = bytes.subarray(from <= bytes.length ? from : 0).toString('utf8')
  return { apiLog: 'read', ...apiRequestRecord(text, { limit: TAP_REQUEST_ROWS }) }
}
