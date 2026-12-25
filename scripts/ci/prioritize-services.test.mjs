import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseProcesses,
  raisePriority,
  serviceProcesses,
} from './prioritize-services.mjs'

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
  const { roots, children } = serviceProcesses(parseProcesses(TABLE))
  assert.deepEqual(
    roots.sort((a, b) => a - b),
    [300, 310, 401, 410]
  )
  assert.deepEqual(
    children.sort((a, b) => a - b),
    [301, 411, 412]
  )
})

test('a service that is not running stops the job', () => {
  const table = TABLE.replace(/^.*redis-server.*$/m, '')
  assert.throws(
    () => serviceProcesses(parseProcesses(table)),
    /service_not_running: redis/
  )
})

test('a child that ended meanwhile is fine; a service or a refused change is not', () => {
  const gone = { status: 1, stderr: 'renice: 12: getpriority: No such process\n' }
  const refused = {
    status: 1,
    stderr: 'renice: 12: setpriority: Operation not permitted\n',
  }
  const ok = { status: 0, stderr: '' }
  const raise = (forRoots, forChildren) => () =>
    raisePriority({ roots: [10], children: [11, 12] }, (_command, args) =>
      args.includes('10') ? forRoots : forChildren
    )
  assert.doesNotThrow(raise(ok, gone))
  assert.throws(raise(gone, ok), /renice_failed/)
  assert.throws(raise(ok, refused), /not permitted/)
  assert.throws(
    raise(ok, { ...gone, stderr: gone.stderr + refused.stderr }),
    /not permitted/
  )
})
