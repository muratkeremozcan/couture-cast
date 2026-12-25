// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { tapRequestRecord, tapRequestsFile } from './story65-tap-requests.mjs'

const POST = 'cmy2mjbvc004los11069ih7cc'
const line = (message, requestId, extra = {}) =>
  `${JSON.stringify({
    message,
    requestId,
    timestamp: '2026-12-25T07:14:33.969Z',
    method: 'GET',
    path: `/api/v1/community/posts/${POST}/comments?cursor=secret-cursor`,
    userId: 'member-id',
    ...extra,
  })}\n`

test('a tap keeps the route, status and time of its own requests and no value of theirs', (t) => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'story65-tap-requests-'))
  t.after(() => fs.rmSync(area, { recursive: true, force: true }))
  const log = path.join(area, 'api.log')
  assert.deepEqual(tapRequestRecord(log, 0), { apiLog: 'missing' })
  fs.writeFileSync(log, line('request_completed', 'earlier', { statusCode: 200 }))
  const from = fs.statSync(log).size
  fs.appendFileSync(
    log,
    line('request_received', 'r1') +
      line('request_completed', 'r1', {
        statusCode: 503,
        durationMs: 2343.4,
        timestamp: '2026-12-25T07:14:36.321Z',
      })
  )
  const record = tapRequestRecord(log, from)
  const route = 'api/v1/community/posts/{postId}/comments'
  assert.equal(record.apiLog, 'read')
  assert.deepEqual(record.recent, [
    { at: 0, route, method: 'GET', phase: 'received', status: null, ms: null },
    { at: 2.4, route, method: 'GET', phase: 'completed', status: 503, ms: 2343 },
  ])
  assert.deepEqual(record.routes[0].completed, { 503: 1 })
  assert.doesNotMatch(JSON.stringify(record), /cmy2|secret|member|r1/)
  assert.equal(tapRequestRecord(log, from * 100).lines, 3)
  assert.equal(tapRequestsFile('background-en-US'), 'api-requests-background-en-US.json')
})
