import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseProcesses, servicePids } from './prioritize-services.mjs'

const TABLE = `
    1     0 /sbin/launchd
  300     1 /Users/runner/native/postgres/bin/postgres -D /tmp/data -p 54322
  301   300 postgres: checkpointer
  310     1 /Users/runner/native/redis/bin/redis-server 127.0.0.1:6379
  400     1 /bin/bash -e /Users/runner/work/_temp/step.sh
  401   400 node scripts/e2e-share-card/auth.mjs
  410     1 node scripts/run-story68-native.mjs serve
  411   410 /opt/node/bin/node apps/api/dist/src/main.js
  412   411 /opt/node/bin/node worker-thread-helper.js
  500     1 node scripts/run-story68-native.mjs metro --platform ios
  501   500 node metro-worker.js
  600     1 launchd_sim
  601   600 /Library/Developer/CoreSimulator/SpringBoard
`

test('the backend and everything it started go first; Metro and the simulator do not', () => {
  assert.deepEqual(
    servicePids(parseProcesses(TABLE)).sort((a, b) => a - b),
    [300, 301, 310, 401, 410, 411, 412]
  )
})

test('a service that is not running stops the job', () => {
  const table = TABLE.replace(/^.*redis-server.*$/m, '')
  assert.throws(() => servicePids(parseProcesses(table)), /service_not_running: redis/)
})
