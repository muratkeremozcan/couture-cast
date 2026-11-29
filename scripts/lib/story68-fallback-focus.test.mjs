// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test, { describe } from 'node:test'
import { spawn } from 'node:child_process'
import { CC68_SEEDED_POST_ID } from './story68-fallback-post.mjs'
import {
  androidAssertion,
  iosAssertion,
  revalidated,
  runStory68FallbackFocus,
  recordedIosTest,
  withIosFocusObservation,
} from './story68-fallback-focus.mjs'

test('misrouted fallback preflight closes an older passing record before any native action', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-fallback-preflight-'))
  const records = [{ platform: 'ios', passed: true }]
  let nativeCalls = 0
  try {
    fs.writeFileSync(path.join(directory, 'api.log'), '')
    const ctx = {
      directory,
      platform: 'ios',
      read: () => ({}),
      privateJson: (name, record) => {
        assert.equal(name, 'native-fallback-focus-ios.json')
        records.push(record)
      },
      run: () => nativeCalls++,
      maestro: () => nativeCalls++,
      openUrl: () => nativeCalls++,
    }
    await assert.rejects(runStory68FallbackFocus(ctx))
    assert.equal(nativeCalls, 0)
    assert.equal(records.at(-1).passed, false)
    assert.equal(records.at(-1).code, 'fallback_focus_failed')
  } finally {
    fs.rmSync(directory, { recursive: true })
  }
})

for (const [restoreFails, outcome] of [
  [false, 'restores the feed after opener failure'],
  [true, 'preserves the opener failure if feed restoration fails'],
]) {
  test(`iOS bounds the feed before opening and ${outcome}`, async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-fallback-feed-'))
    t.after(() => fs.rmSync(directory, { recursive: true }))
    const database = `tea_community_${'a'.repeat(32)}`
    const url = `postgresql://x@127.0.0.1:54322/${database}`
    const owner = 'cc68-native-11111111-1111-4111-8111-111111111111'
    const api = 'http://127.0.0.1:4088'
    const device = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
    const kept = [CC68_SEEDED_POST_ID, 'lookbook-1']
    const ranked = Array.from({ length: 7 }, (_, index) => `seed-spotlight-${index + 1}`)
    const expected = [...kept, 'lookbook-2', ...ranked]
    fs.writeFileSync(path.join(directory, 'xcodebuild'), '#!/bin/sh\nexit 0\n', {
      mode: 0o700,
    })
    const published = new Set(expected)
    const order = []
    const log = JSON.stringify({ code: 'owned_database_verified', database })
    fs.writeFileSync(path.join(directory, 'api.log'), log)
    const files = {
      'owned-env.json': { DATABASE_URL: url, API_BASE_URL: api },
      'public-build-env.json': {
        EXPO_PUBLIC_API_BASE_URL: api,
        STORY68_NATIVE_TEST_BUILD: '1',
      },
      'resources.json': {
        owner: 'cc68-impl',
        createdDatabase: true,
        database,
        apiPort: 4088,
        createdIdentities: [{ appUserId: owner }],
      },
      'fixtures.json': {
        postId: CC68_SEEDED_POST_ID,
        identities: [{ label: 'cc68-primary', appUserId: owner, pending: false }],
      },
    }
    const rows = (ids) => ids.map((id) => ({ id }))
    const queryFeed = async (connection, sql, [ids]) => {
      assert.equal(connection, url)
      if (sql.includes(`SET "status" = 'withdrawn'`)) {
        order.push('scope')
        assert.deepEqual(ids, kept)
        const removed = [...published].filter((id) => !kept.includes(id))
        for (const id of removed) published.delete(id)
        return { rows: rows(removed) }
      }
      if (sql.includes(`SET "status" = 'published'`)) {
        order.push('restore')
        if (restoreFails) throw new Error('scope_restore_io_failed')
        assert.deepEqual(ids, ['lookbook-2', ...ranked])
        for (const id of ids) published.add(id)
        return { rows: rows(ids) }
      }
      assert.match(sql, /^SELECT "id" FROM "LookbookPost"/)
      order.push('verify')
      return { rows: rows([...published]) }
    }
    const ctx = {
      directory,
      root: fileURLToPath(new URL('../../', import.meta.url)),
      platform: 'ios',
      device,
      appId: 'com.couturecast.story68',
      dataContainer: async () =>
        `/Users/test/Library/Developer/CoreSimulator/Devices/${device}/data/Containers/Data/Application/owned`,
      read: (name) => files[name],
      privateJson: () => undefined,
      run: (binary) => {
        if (binary === 'xcrun') order.push('restart')
      },
      openUrl: () => order.push('launch'),
      maestro: (flow) => {
        order.push(path.basename(flow))
        if (flow.endsWith('/open-post.yaml')) {
          assert.deepEqual([...published], kept)
          throw new Error('opener_failed')
        }
      },
    }
    const previousPath = process.env.PATH
    process.env.PATH = `${directory}:${previousPath}`
    try {
      await assert.rejects(runStory68FallbackFocus(ctx, { queryFeed }), (error) => {
        if (restoreFails) {
          assert.ok(error instanceof AggregateError)
          assert.equal(error.message, 'fallback_feed_restore_failed')
          assert.deepEqual(
            error.errors.map((cause) => cause.message),
            ['opener_failed', 'live_font_community_feed_failed:scope_restore_io_failed']
          )
        } else {
          assert.equal(error.message, 'opener_failed')
        }
        return true
      })
    } finally {
      process.env.PATH = previousPath
    }
    assert.deepEqual(order, [
      'scope',
      'verify',
      'restart',
      'launch',
      'open-app.yaml',
      'set-locale.yaml',
      'open-post.yaml',
      'restore',
    ])
    assert.deepEqual([...published], restoreFails ? kept : expected)
  })
}

test('actual asynchronous fallback runner serves UIKit observations while its native child waits', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-fallback-observation-'))
  const device = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
  const container = path.join(
    directory,
    `Devices/${device}/data/Containers/Data/Application/owned`
  )
  fs.mkdirSync(path.join(container, 'Documents'), { recursive: true })
  fs.writeFileSync(
    path.join(container, 'Documents/cc68-focus-observation.json'),
    JSON.stringify({
      session: device,
      sequence: 2,
      identifier: 'heading',
      label: 'Community',
      attached: true,
      posted: true,
      header: true,
      headings: ['Community'],
    })
  )
  try {
    await withIosFocusObservation(
      { device, appId: 'com.couturecast.story68', dataContainer: async () => container },
      async (port) => {
        const log = await recordedIosTest(
          { directory },
          [],
          'child.log',
          (_binary, _args, options) =>
            spawn(
              process.execPath,
              [
                '-e',
                `require('node:http').get('http://127.0.0.1:${port}/focus-observation', response => { let data=''; response.on('data', chunk=>data+=chunk); response.on('end', ()=>{ if(response.statusCode!==200||JSON.parse(data).header!==true)process.exit(2); console.log('actual native child received observed header'); }); }).on('error', ()=>process.exit(3));`,
              ],
              options
            )
        )
        assert.match(log, /actual native child received observed header/)
      },
      0
    )
  } finally {
    fs.rmSync(directory, { recursive: true })
  }
})

describe('fallback-focus fail-closed guards', () => {
  const owner = 'cc68-native-00000000-0000-4000-8000-000000000001'
  const resolved = (overrides = {}) =>
    JSON.stringify({
      path: '/api/v1/community/targets/resolve',
      method: 'POST',
      statusCode: 200,
      userId: owner,
      ...overrides,
    })
  const withDirectory = async (work) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-fallback-guard-'))
    try {
      return await work(directory)
    } finally {
      fs.rmSync(directory, { recursive: true })
    }
  }
  // An executable stand-in for adb/xcodebuild that prints a fixed log and exits.
  const fakeBinary = (directory, name, log, status = 0) => {
    const file = path.join(directory, name)
    fs.writeFileSync(path.join(directory, `${name}.out`), log)
    fs.writeFileSync(file, `#!/bin/sh\ncat '${file}.out'\nexit ${status}\n`, {
      mode: 0o700,
    })
    return file
  }
  const runRevalidation = async (t, file, offset) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
    const outcome = revalidated(file, offset, owner).then(
      () => 'revalidated',
      (error) => error.message
    )
    for (let step = 0; step < 90; step++) {
      await new Promise((resolve) => setImmediate(resolve))
      t.mock.timers.tick(100)
    }
    return outcome
  }

  test('foreground revalidation accepts only the owner resolve after the offset', async (t) => {
    await withDirectory(async (directory) => {
      const file = path.join(directory, 'api.log')
      const before = `${resolved()}\n`
      fs.writeFileSync(file, before + `${resolved()}\n`)
      assert.equal(await runRevalidation(t, file, before.length), 'revalidated')
    })
  })

  for (const [name, row] of [
    ['an earlier resolve before the offset', null],
    ['a failed resolve', resolved({ statusCode: 503 })],
    ['another member', resolved({ userId: 'cc68-native-other' })],
    ['a GET request', resolved({ method: 'GET' })],
    ['another path', resolved({ path: '/api/v1/community/feed' })],
    ['an unparsable line', '{"path":'],
  ])
    test(`foreground revalidation fails closed on ${name}`, async (t) => {
      await withDirectory(async (directory) => {
        const file = path.join(directory, 'api.log')
        const before = `${resolved()}\n`
        fs.writeFileSync(file, before + (row ? `${row}\n` : ''))
        assert.equal(
          await runRevalidation(t, file, before.length),
          'actual_owned_foreground_revalidation_required'
        )
      })
    })

  const androidCtx = (directory, log, status) => ({
    directory,
    root: directory,
    device: 'emulator-5584',
    adb: fakeBinary(directory, 'adb', log, status),
  })
  const passing =
    'CC68_FALLBACK_PASS android actual-talkback-community-header\nOK (1 test)\n'

  test('Android fallback accepts only one passing TalkBack test with its marker', async () => {
    await withDirectory(async (directory) => {
      const result = androidAssertion(androidCtx(directory, passing), { postId: 'p' })()
      assert.equal(result.actualCursor, true)
    })
  })

  for (const [name, log, status, code] of [
    ['a non-zero instrumentation exit', passing, 1, 'fallback_native_assertion_failed'],
    [
      'a missing pass marker',
      'OK (1 test)\n',
      0,
      'fallback_actual_talkback_cursor_required',
    ],
    [
      'a reported failure',
      `${passing}FAILURES!!!\n`,
      0,
      'fallback_actual_talkback_cursor_required',
    ],
    [
      'an instrumentation crash',
      `${passing}INSTRUMENTATION_FAILED\n`,
      0,
      'fallback_actual_talkback_cursor_required',
    ],
    [
      'a different test count',
      'CC68_FALLBACK_PASS android actual-talkback-community-header\nOK (2 tests)\n',
      0,
      'fallback_actual_talkback_cursor_required',
    ],
  ])
    test(`Android fallback fails closed on ${name}`, async () => {
      await withDirectory(async (directory) => {
        assert.throws(
          () => androidAssertion(androidCtx(directory, log, status), { postId: 'p' })(),
          { message: code }
        )
      })
    })

  const identifier =
    'ShareCardFallbackUITests/testRemovedCommunityOpenerLeavesExistingHeaderAndPassesAllAudit()'
  const summary = { result: 'Passed', totalTestCount: 1, passedTests: 1 }
  const tree = (nodes) => ({
    testNodes: [{ nodeType: 'Unit test bundle', children: nodes }],
  })
  const passedCase = {
    nodeType: 'Test Case',
    nodeIdentifier: identifier,
    result: 'Passed',
  }
  const iosMarker = 'CC68_FALLBACK_PASS ios existing-header-target-and-all-audit\n'
  const runIos = async (t, { log = iosMarker, status = 0, report = summary, nodes }) =>
    withDirectory(async (directory) => {
      const root = path.join(directory, 'root')
      fs.mkdirSync(path.join(root, 'apps/mobile/native-tests'), { recursive: true })
      fs.mkdirSync(path.join(root, 'apps/mobile/assets/locales'), { recursive: true })
      for (const name of [
        'fallback-project.yml',
        'ShareCardFallbackUITests.swift',
        'ShareCardHeaderSemantics.swift',
        'ShareCardHeaderQuery.swift',
      ])
        fs.writeFileSync(path.join(root, 'apps/mobile/native-tests', name), '')
      fs.writeFileSync(
        path.join(root, 'apps/mobile/assets/locales/en-US.json'),
        JSON.stringify({
          tabs: { community: 'Community' },
          shareCard: { title: 'Share card', cancel: 'Cancel' },
          community: { heading: 'Lookbook' },
        })
      )
      const bin = path.join(directory, 'bin')
      fs.mkdirSync(bin)
      // build-for-testing always succeeds; the guarded test run gets the case's log and status.
      fs.writeFileSync(path.join(bin, 'xcodebuild.out'), log)
      fs.writeFileSync(
        path.join(bin, 'xcodebuild'),
        `#!/bin/sh\n[ "$1" = test-without-building ] || exit 0\ncat '${bin}/xcodebuild.out'\nexit ${status}\n`,
        { mode: 0o700 }
      )
      const previousPath = process.env.PATH
      process.env.PATH = `${bin}:${previousPath}`
      try {
        const ctx = {
          directory,
          root,
          device: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
          run: (_binary, args) =>
            args.includes('summary')
              ? JSON.stringify(report)
              : args.includes('tests')
                ? JSON.stringify(tree(nodes ?? [passedCase]))
                : '',
        }
        return await Promise.resolve()
          .then(() => iosAssertion(ctx, { postId: 'p' })())
          .then(
            (value) => value,
            (error) => error.message
          )
      } finally {
        process.env.PATH = previousPath
      }
    })

  test('iOS fallback accepts only the one exact passing audit test with its marker', async (t) => {
    const result = await runIos(t, {})
    assert.equal(result.strictAuditAll, true)
  })

  for (const [name, input, code] of [
    ['a non-zero xcodebuild exit', { status: 65 }, 'fallback_native_assertion_failed'],
    [
      'a missing pass marker',
      { log: 'Test Suite passed\n' },
      'fallback_ios_all_audit_required',
    ],
    [
      'a failed summary',
      { report: { ...summary, result: 'Failed' } },
      'fallback_ios_all_audit_required',
    ],
    [
      'an extra test',
      { report: { ...summary, totalTestCount: 2 } },
      'fallback_ios_all_audit_required',
    ],
    [
      'zero passed tests',
      { report: { ...summary, passedTests: 0 } },
      'fallback_ios_all_audit_required',
    ],
    ['no test nodes', { nodes: [] }, 'fallback_ios_all_audit_required'],
    [
      'another test identifier',
      {
        nodes: [
          { ...passedCase, nodeIdentifier: 'ShareCardFallbackUITests/testOther()' },
        ],
      },
      'fallback_ios_all_audit_required',
    ],
    [
      'a skipped test node',
      { nodes: [{ ...passedCase, result: 'Skipped' }] },
      'fallback_ios_all_audit_required',
    ],
  ])
    test(`iOS fallback fails closed on ${name}`, async (t) => {
      assert.equal(await runIos(t, input), code)
    })
})

test('a failed native test prints what names the failed step before it rejects', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc68-fallback-failure-'))
  const printed = []
  const log = console.log
  console.log = (line) => printed.push(line)
  try {
    await assert.rejects(
      recordedIosTest({ directory }, [], 'child.log', (_binary, _args, options) =>
        spawn(
          process.execPath,
          [
            '-e',
            "console.log(\"Test Case '-[A.B testX]' started.\");console.log('CC68_AUDIT_ISSUE fallback|3|none|none|Contrast failed');console.log('/r/w/B.swift:9: error: boom');console.log(\"Test Case '-[A.B testX]' failed (1.0 seconds).\");process.exit(65)",
          ],
          options
        )
      ),
      /fallback_native_assertion_failed/
    )
  } finally {
    console.log = log
    fs.rmSync(directory, { recursive: true })
  }
  const [{ iosFallbackFailure }] = printed.map((line) => JSON.parse(line))
  assert.deepEqual(iosFallbackFailure.issues, ['fallback|3|none|none|Contrast failed'])
  assert.equal(iosFallbackFailure.tests[0].test, 'testX')
  assert.ok(iosFallbackFailure.tests[0].lines.includes('B.swift:9: error: boom'))
})

test('the observation server names the container once and answers while the lookup is pending', async () => {
  const device = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
  const container = `/Users/test/Library/Developer/CoreSimulator/Devices/${device}/data/Containers/Data/Application/owned`
  let lookups = 0
  await withIosFocusObservation(
    {
      device,
      appId: 'com.couturecast.story68',
      dataContainer: async () => {
        lookups++
        return container
      },
    },
    async (port) => {
      for (let i = 0; i < 3; i++) {
        const response = await fetch(`http://127.0.0.1:${port}/focus-observation`)
        // The record file is absent here: the route answers 503, never a hang.
        assert.equal(response.status, 503)
      }
    },
    0
  )
  assert.equal(lookups, 1)
})

test('concurrent first requests share one container lookup and a failed lookup is asked again', async () => {
  const device = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
  const container = `/Users/test/Library/Developer/CoreSimulator/Devices/${device}/data/Containers/Data/Application/owned`
  let lookups = 0
  let release
  const gate = new Promise((resolve) => (release = resolve))
  await withIosFocusObservation(
    {
      device,
      appId: 'com.couturecast.story68',
      dataContainer: async () => {
        lookups++
        // The prefetch before the journey fails; every later call waits for the gate.
        if (lookups === 1) throw new Error('simctl_not_ready')
        await gate
        return container
      },
    },
    async (port) => {
      assert.equal(lookups, 1)
      const url = `http://127.0.0.1:${port}/focus-observation`
      const requests = Promise.all([fetch(url), fetch(url), fetch(url)])
      try {
        // Let all three requests reach the handler while the second lookup is pending.
        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.equal(lookups, 2)
      } finally {
        release()
      }
      for (const response of await requests) assert.equal(response.status, 503)
      await fetch(url)
      assert.equal(lookups, 2)
    },
    0
  )
})
