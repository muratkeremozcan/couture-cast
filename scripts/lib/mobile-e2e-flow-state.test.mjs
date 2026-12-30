// Learning path Step 58: Production follow-ups after the project close.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
// Production follow-up (2026-11-19): the runner's verdict on what the weather provider double saw
// while maestro/location-use-my-location.yaml ran, and the saved-location hooks around that flow.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import {
  canonicalFlowPath,
  CLOSET_IMPORT_KEY_PREFIX,
  closetImportSourceCause,
  FLOW_STATE_HOOKED_FLOWS,
  partitionParallelSuiteFlows,
  removeMobileE2EPremiumRows,
  GARMENT_CAPTURE_FLOW,
  GARMENT_DELETE_FLOW,
  garmentDeleteFixtureId,
  LOCATION_CAPTURE_FLOW,
  mobileE2EFlowStateHooks,
  PALETTE_ADVISOR_ENTITLED_FLOW,
  PREMIUM_PLANNER_WEEK_FLOW,
  PREMIUM_THEME_GALLERY_FLOW,
  PREMIUM_THEME_LOCKED_FLOW,
  resetMobileE2EFlowState,
  settleMobileE2EFlowState,
  USE_MY_LOCATION_DEVICE,
  USE_MY_LOCATION_FLOW,
  USE_MY_LOCATION_ROUNDED,
  useMyLocationWeatherDoubleCause,
} from './mobile-e2e-flow-state.mjs'
import { reversePlaces } from './weather-provider-double-data.mjs'

const before = { geocoding: 4 }
const reverse = (seq, latitude, longitude, query = '') => ({
  seq,
  provider: 'openweather',
  query,
  latitude,
  longitude,
})

describe('Use my location weather double verdict', () => {
  test('the rounded device position resolves to the double catalog Chicago', () => {
    assert.equal(
      reversePlaces(
        USE_MY_LOCATION_ROUNDED.latitude,
        USE_MY_LOCATION_ROUNDED.longitude
      )[0]?.name,
      'Chicago'
    )
    assert.equal(Math.round(USE_MY_LOCATION_DEVICE.latitude * 100) / 100, 41.87)
    assert.equal(Math.round(USE_MY_LOCATION_DEVICE.longitude * 100) / 100, -87.64)
  })

  test('passes when a reverse lookup arrived at exactly the rounded position', () => {
    const requests = {
      geocoding: [
        reverse(3, USE_MY_LOCATION_DEVICE.latitude, USE_MY_LOCATION_DEVICE.longitude),
        { seq: 5, provider: 'openweather', query: 'Sentinel probe' },
        reverse(6, 41.87, -87.64),
      ],
    }
    // seq 3 came before the flow, so the precise position in it is not this flow's.
    assert.equal(useMyLocationWeatherDoubleCause({ before, requests }), undefined)
  })

  test('fails when no reverse lookup happened during the flow', () => {
    assert.equal(
      useMyLocationWeatherDoubleCause({
        before,
        requests: { geocoding: [{ seq: 5, provider: 'openweather', query: 'Chicago' }] },
      }),
      'weather provider double saw no reverse lookup during the flow'
    )
  })

  test('fails when the precise device position reached the provider', () => {
    assert.equal(
      useMyLocationWeatherDoubleCause({
        before,
        requests: {
          geocoding: [
            reverse(5, USE_MY_LOCATION_DEVICE.latitude, USE_MY_LOCATION_DEVICE.longitude),
          ],
        },
      }),
      'the precise device position reached the weather provider; the app must round it first'
    )
    // The WeatherAPI form carries the position in its query.
    assert.match(
      useMyLocationWeatherDoubleCause({
        before,
        requests: {
          geocoding: [
            reverse(5, 41.87, -87.64),
            {
              seq: 6,
              provider: 'weatherapi',
              query: `${USE_MY_LOCATION_DEVICE.latitude},${USE_MY_LOCATION_DEVICE.longitude}`,
            },
          ],
        },
      }) ?? '',
      /precise device position/
    )
  })

  test('passes a reduced-accuracy fix the OS moved, rounded to two decimals, near Chicago', () => {
    // Coarse location answered a fix a few hundred metres from the injected position.
    assert.equal(
      useMyLocationWeatherDoubleCause({
        before,
        requests: { geocoding: [reverse(5, 41.9, -87.68)] },
      }),
      undefined
    )
  })

  /** No failure reason may carry a position: the runner logs it in CI. */
  const expectNoPosition = (cause, ...values) => {
    for (const value of values)
      assert.ok(!cause.includes(String(value)), `${cause} names ${value}`)
    assert.doesNotMatch(cause, /\d+\.\d+/)
  }

  test('fails when a lookup carried more than two decimals, without naming it', () => {
    const cause = useMyLocationWeatherDoubleCause({
      before,
      requests: { geocoding: [reverse(5, 41.873, -87.64)] },
    })
    assert.equal(cause, '1 of 1 reverse lookups carried more than two decimals')
    expectNoPosition(cause, 41.873, -87.64)
  })

  test('checks every lookup on both axes: a valid Chicago first does not excuse a later longitude', () => {
    const cause = useMyLocationWeatherDoubleCause({
      before,
      requests: {
        geocoding: [reverse(5, 41.87, -87.64), reverse(6, 41.87, -87.6412)],
      },
    })
    assert.equal(cause, '1 of 2 reverse lookups carried more than two decimals')
    expectNoPosition(cause, 41.87, -87.6412)
  })

  test('fails when no lookup resolved to the city the flow saves, without naming them', () => {
    const cause = useMyLocationWeatherDoubleCause({
      before,
      requests: { geocoding: [reverse(5, 40.71, -74.01)] },
    })
    assert.equal(cause, 'none of 1 reverse lookups resolved to Chicago')
    expectNoPosition(cause, 40.71, -74.01)
  })
})

describe('Use my location flow state hooks', () => {
  test('clear and restore saved locations like location capture', async () => {
    const hooks = mobileE2EFlowStateHooks({
      locationSentinelKeySuffix: '-sentinel',
      cleanupComments: () => Promise.resolve(),
    })
    assert.ok(hooks[USE_MY_LOCATION_FLOW])
    const calls = []
    const prisma = {
      savedLocation: {
        deleteMany: (args) => (calls.push(['savedLocation.deleteMany', args]), args),
        create: (args) => (calls.push(['savedLocation.create', args.data.label]), args),
      },
      forecastSegment: { deleteMany: (args) => (calls.push(['forecastSegment']), args) },
      weatherSnapshot: { deleteMany: (args) => (calls.push(['weatherSnapshot']), args) },
      $transaction: async (operations) => operations,
    }
    await hooks[USE_MY_LOCATION_FLOW].before(prisma, 'member-1')
    assert.deepEqual(calls[0], [
      'savedLocation.deleteMany',
      { where: { user_id: 'member-1' } },
    ])
    calls.length = 0
    await hooks[USE_MY_LOCATION_FLOW].after(prisma, 'member-1')
    assert.deepEqual(calls, [
      ['savedLocation.deleteMany', { where: { user_id: 'member-1' } }],
      ['savedLocation.create', 'Chicago'],
    ])
    assert.equal(
      hooks[USE_MY_LOCATION_FLOW].after.toString(),
      hooks[LOCATION_CAPTURE_FLOW].after.toString()
    )
  })
})

// Story 7.6 test plan 7.6-MAE-001: the garment delete flow deletes its own dress, never a shared
// seeded garment or another dress, and leaves nothing behind for the next attempt or the next
// flow. After a passing flow its verify hook proves the DELETE landed.
// Learning path Step 64: Garment delete.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-64-garment-delete
describe('Garment delete flow state hooks', () => {
  const member = 'member-1'
  const fixtureId = garmentDeleteFixtureId(member)
  const fixturePath = `wardrobe/${member}/${fixtureId}.png`
  const fixtureRemoval = [
    ['wardrobeObjectDeletion.deleteMany', { where: { object_path: fixturePath } }],
    ['garmentItem.deleteMany', { where: { id: fixtureId, user_id: member } }],
  ]
  const fixtureRead = [
    'garmentItem.findFirst',
    { where: { id: fixtureId, user_id: member }, select: { retention_status: true } },
  ]

  /**
   * `statuses` answers the after hook's reads of the fixture in order (null: no row);
   * `failCleanup` makes the cleanup transaction reject.
   */
  const recordingPrisma = ({ statuses = [], failCleanup = false } = {}) => {
    const calls = []
    const prisma = {
      garmentItem: {
        findFirst: async (args) => {
          calls.push(['garmentItem.findFirst', args])
          const status = statuses.length > 1 ? statuses.shift() : statuses[0]
          return status === null || status === undefined
            ? null
            : { retention_status: status }
        },
        deleteMany: (args) => (calls.push(['garmentItem.deleteMany', args]), args),
        create: async (args) => (
          calls.push(['garmentItem.create', args.data]),
          args.data
        ),
      },
      wardrobeObjectDeletion: {
        deleteMany: (args) => (
          calls.push(['wardrobeObjectDeletion.deleteMany', args]),
          args
        ),
      },
      $transaction: async (operations) => {
        if (failCleanup) throw new Error('database unavailable')
        return operations
      },
    }
    return { prisma, calls }
  }
  const sleeps = []
  const hooks = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
    garmentDeleteSettle: {
      timeoutMs: 60_000,
      intervalMs: 250,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    },
  })
  const expired = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
    garmentDeleteSettle: { timeoutMs: 0, sleep: () => Promise.resolve() },
  })

  test('the fixture ID is a UUID reserved per member and stable across attempts', () => {
    assert.match(
      fixtureId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    )
    assert.equal(garmentDeleteFixtureId(member), fixtureId)
    assert.notEqual(garmentDeleteFixtureId('member-2'), fixtureId)
  })

  test('before clears a leftover fixture by its exact ID and key, then seeds one ready dress', async () => {
    const { prisma, calls } = recordingPrisma()

    await hooks[GARMENT_DELETE_FLOW].before(prisma, member)

    assert.deepEqual(calls.slice(0, 2), fixtureRemoval)
    const [kind, data] = calls[2]
    assert.equal(kind, 'garmentItem.create')
    assert.equal(data.id, fixtureId)
    assert.equal(data.user_id, member)
    assert.equal(data.category, 'dress')
    assert.equal(data.upload_status, 'ready')
    assert.equal(data.retention_status, 'active')
    assert.equal(data.object_path, fixturePath)
    assert.equal(calls.length, 3)
  })

  const settle = (hookSet, prisma, passed) =>
    settleMobileE2EFlowState(hookSet[GARMENT_DELETE_FLOW], prisma, member, { passed })

  test('a passing flow waits for its in-flight DELETE to land, then removes only the fixture', async () => {
    sleeps.length = 0
    const { prisma, calls } = recordingPrisma({
      statuses: ['active', 'active', 'deletion_pending'],
    })

    await settle(hooks, prisma, true)

    assert.deepEqual(sleeps, [250, 250])
    assert.deepEqual(calls, [fixtureRead, fixtureRead, fixtureRead, ...fixtureRemoval])
  })

  test('a failed flow is only cleaned up: it already has its cause', async () => {
    const { prisma, calls } = recordingPrisma({ statuses: ['active'] })

    await settle(expired, prisma, false)

    assert.deepEqual(calls, fixtureRemoval)
  })

  test('a passing flow fails with the fixture still active at the deadline, and still removes it', async () => {
    const { prisma, calls } = recordingPrisma({ statuses: ['active'] })

    await assert.rejects(settle(expired, prisma, true), (error) => {
      assert.match(error.message, /^garment_delete_not_committed: /)
      assert.match(error.message, /still active at the 0 ms deadline/)
      return true
    })
    assert.deepEqual(calls.slice(-2), fixtureRemoval)
  })

  test('the check names a fixture that something else removed', async () => {
    const { prisma } = recordingPrisma({ statuses: [null] })
    await assert.rejects(
      settle(hooks, prisma, true),
      /^Error: garment_delete_fixture_missing: /
    )
  })

  test('when the check and the cleanup both fail, both causes are reported', async () => {
    const { prisma } = recordingPrisma({ statuses: ['active'], failCleanup: true })

    await assert.rejects(settle(expired, prisma, true), (error) => {
      assert.ok(error instanceof AggregateError)
      assert.equal(error.errors.length, 2)
      assert.match(error.errors[0].message, /^garment_delete_not_committed: /)
      assert.equal(error.errors[1].message, 'database unavailable')
      assert.match(error.message, /cleanup also failed: database unavailable/)
      return true
    })
  })

  test('a cleanup failure alone is reported as itself', async () => {
    const { prisma } = recordingPrisma({
      statuses: ['deletion_pending'],
      failCleanup: true,
    })
    await assert.rejects(settle(hooks, prisma, true), { message: 'database unavailable' })
  })

  test('after alone removes only the fixture, as suites that run every hook expect', async () => {
    const { prisma, calls } = recordingPrisma({ statuses: ['active'] })
    await hooks[GARMENT_DELETE_FLOW].after(prisma, member)
    assert.deepEqual(calls, fixtureRemoval)
  })

  test('refuses to run without a member, so it can never match every member', async () => {
    const { prisma } = recordingPrisma()
    await assert.rejects(
      hooks[GARMENT_DELETE_FLOW].before(prisma, '  '),
      /requires a member ID/
    )
    await assert.rejects(
      hooks[GARMENT_DELETE_FLOW].after(prisma, ''),
      /requires a member ID/
    )
    await assert.rejects(
      hooks[GARMENT_DELETE_FLOW].verify(prisma, ''),
      /requires a member ID/
    )
  })
})

describe('Closet import flow state', () => {
  const hook = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
  })[GARMENT_CAPTURE_FLOW]

  test('each attempt first removes only the garments this member imported', async () => {
    const calls = []
    const prisma = { garmentItem: { deleteMany: async (args) => calls.push(args) } }
    await hook.before(prisma, 'member-1')
    assert.deepEqual(calls, [
      {
        where: {
          user_id: 'member-1',
          upload_idempotency_key: { startsWith: 'closet-import:' },
        },
      },
    ])
    await assert.rejects(hook.before(prisma, ' '), /requires a member ID/)
    assert.equal(calls.length, 1)
  })

  test('the prefix is the one the API reserves imports under', () => {
    const source = readFileSync(
      new URL(
        '../../apps/api/src/modules/wardrobe/wardrobe-publication.ts',
        import.meta.url
      ),
      'utf8'
    )
    assert.equal(
      source.match(/CLOSET_IMPORT_RESERVATION_PREFIX = '([^']+)'/)?.[1],
      CLOSET_IMPORT_KEY_PREFIX
    )
  })

  const answering = (status, body) => async () => Response.json(body, { status })
  const cause = (request, token = 'synthetic-token') =>
    closetImportSourceCause('http://api.test', token, request)

  test('an API with the fixture source is accepted, asked as the member', async () => {
    const asked = []
    const request = async (url, init) => {
      asked.push([url, init.headers.authorization])
      return Response.json({ sources: [{ id: 'fixture', kind: 'receipt' }] })
    }
    assert.equal(await cause(request), undefined)
    assert.deepEqual(asked, [
      ['http://api.test/api/v1/wardrobe/imports/sources', 'Bearer synthetic-token'],
    ])
  })

  test('an API without the source, or older than the route, is refused by name', async () => {
    assert.match(await cause(answering(200, { sources: [] })), /no fixture import source/)
    assert.match(await cause(answering(404, { message: 'Not Found' })), /answered 404/)
    assert.match(
      await cause(async () => {
        throw new Error('connect ECONNREFUSED')
      }),
      /could not be read \(connect ECONNREFUSED\)/
    )
    assert.match(await cause(answering(200, {}), ''), /no member access token/)
  })

  test('the runner checks both a local and an external API before the flow', () => {
    const runner = readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
    assert.equal(runner.match(/await guardClosetImportFlow\(/g)?.length, 2)
  })
})

// Story 8.8 AC4: the premium theme flows. The gallery flow runs as the run's own member with a
// premium entitlement seeded for that flow only; the locked flow runs as the same member with
// none. The global `premium-active-user` is never touched: shards and parallel runs would share
// and mutate it. The shared per-flow reset also removes the entitlement and any theme the
// gallery flow chose, so a gallery flow that crashed before its after hook cannot make the next
// flow (the locked one, or a visual snapshot) run entitled or themed.
// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
describe('Premium theme flow state hooks', () => {
  const member = 'member-1'
  const hooks = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
  })

  const recordingPrisma = () => {
    const calls = []
    const model = (name) =>
      new Proxy(
        {},
        {
          get: (_, method) => (args) => {
            calls.push([`${name}.${String(method)}`, args])
            return Promise.resolve(
              method === 'deleteMany' ? { count: 0 } : (args?.data ?? {})
            )
          },
        }
      )
    const prisma = new Proxy(
      { $transaction: async (operations) => Promise.all(operations) },
      { get: (target, key) => (key in target ? target[key] : model(String(key))) }
    )
    return { prisma, calls }
  }
  const seeded = (calls) =>
    calls.filter(([name]) =>
      /^premiumEntitlement\.(create|upsert|createMany)$/.test(name)
    )

  test('the flows are the two premium theme files and both exist', () => {
    assert.equal(PREMIUM_THEME_GALLERY_FLOW, 'maestro/premium-theme-gallery.yaml')
    assert.equal(PREMIUM_THEME_LOCKED_FLOW, 'maestro/premium-theme-locked.yaml')
  })

  test('the gallery before hook seeds one active, unexpired entitlement for the member only', async () => {
    const { prisma, calls } = recordingPrisma()
    const started = Date.now()
    await hooks[PREMIUM_THEME_GALLERY_FLOW].before(prisma, member)
    const writes = seeded(calls)
    assert.equal(writes.length, 1, 'one entitlement write')
    const [name, args] = writes[0]
    const data = name.endsWith('upsert') ? args.create : args.data
    assert.equal(data.user_id, member)
    assert.equal(data.status, 'active')
    assert.ok(
      new Date(data.current_period_end).getTime() > started + 60 * 60 * 1000,
      'ends after the run'
    )
    if (name.endsWith('upsert')) assert.deepEqual(args.where, { user_id: member })
    assert.doesNotMatch(
      JSON.stringify(calls),
      /premium-active-user|premium-active@example\.com/
    )
  })

  test('the gallery before hook is safe on a retry: a second attempt does not hit the unique user_id', async () => {
    // `before` runs ahead of every attempt. Either the hook upserts, or it clears first.
    const { prisma, calls } = recordingPrisma()
    await hooks[PREMIUM_THEME_GALLERY_FLOW].before(prisma, member)
    const [name] = seeded(calls)[0]
    if (name.endsWith('upsert')) return
    const clearAt = calls.findIndex(
      ([call, args]) =>
        call === 'premiumEntitlement.deleteMany' && args?.where?.user_id === member
    )
    const createAt = calls.findIndex(([call]) => call === 'premiumEntitlement.create')
    assert.ok(
      clearAt >= 0 && clearAt < createAt,
      'clears the member entitlement before creating'
    )
  })

  test('the gallery after hook removes the entitlement and the chosen theme, for the member only', async () => {
    const { prisma, calls } = recordingPrisma()
    await hooks[PREMIUM_THEME_GALLERY_FLOW].after(prisma, member)
    const wheres = Object.fromEntries(
      calls
        .filter(([name]) => name.endsWith('deleteMany'))
        .map(([name, args]) => [name, args.where])
    )
    assert.deepEqual(wheres['premiumEntitlement.deleteMany'], { user_id: member })
    assert.deepEqual(wheres['premiumThemePreference.deleteMany'], { user_id: member })
    assert.deepEqual(seeded(calls), [])
  })

  for (const flow of [PREMIUM_PLANNER_WEEK_FLOW, PALETTE_ADVISOR_ENTITLED_FLOW]) {
    test(`${flow} exists, starts clean and entitled, and leaves nothing behind`, async () => {
      assert.ok(existsSync(new URL(`../../${flow}`, import.meta.url)))
      const saved = ['plannerDayPlan.deleteMany', 'paletteProfile.deleteMany']
      const before = recordingPrisma()
      await hooks[flow].before(before.prisma, member)
      assert.equal(seeded(before.calls).length, 1, 'one entitlement write')
      assert.equal(before.calls.at(-1)[0], 'premiumEntitlement.upsert', 'cleared first')
      const after = recordingPrisma()
      await hooks[flow].after(after.prisma, member)
      assert.deepEqual(seeded(after.calls), [])
      for (const { calls } of [before, after])
        for (const name of [...saved, 'premiumEntitlement.deleteMany'])
          assert.deepEqual(calls.find(([call]) => call === name)?.[1].where, {
            user_id: member,
          })
    })
  }

  const week = (counts, skip = -1) =>
    counts.map((reshuffle_count, index) => ({
      plan_date: new Date(Date.UTC(2026, 11, 28 + index + (index === skip ? 1 : 0))),
      reshuffle_count,
    }))
  const verifyWeek = (rows) =>
    hooks[PREMIUM_PLANNER_WEEK_FLOW].verify(
      { plannerDayPlan: { findMany: async () => rows } },
      member
    )

  test('the planner flow passes on seven stored days with the first reshuffled once', async () => {
    await verifyWeek(week([1, 0, 0, 0, 0, 0, 0]))
  })

  for (const [name, rows] of [
    ['no day stored', []],
    ['a missing day', week([1, 0, 0, 0, 0, 0])],
    ['a gap in the week', week([1, 0, 0, 0, 0, 0, 0], 6)],
    ['no reshuffle', week([0, 0, 0, 0, 0, 0, 0])],
    ['the wrong day reshuffled', week([0, 1, 0, 0, 0, 0, 0])],
    ['a second reshuffle', week([2, 0, 0, 0, 0, 0, 0])],
  ])
    test(`the planner flow fails on ${name}`, async () => {
      await assert.rejects(() => verifyWeek(rows), /planner_week_not_reshuffled/)
    })

  test('the advisor flow passes only on a stored, unrevoked consent', async () => {
    const verify = (profile) =>
      hooks[PALETTE_ADVISOR_ENTITLED_FLOW].verify(
        { paletteProfile: { findUnique: async () => profile } },
        member
      )
    const at = new Date()
    await verify({ consent_granted_at: at, consent_revoked_at: null })
    for (const profile of [
      null,
      { consent_granted_at: null, consent_revoked_at: null },
      { consent_granted_at: at, consent_revoked_at: at },
    ])
      await assert.rejects(() => verify(profile), /palette_consent_not_stored/)
  })

  test('the locked flow seeds nothing', async () => {
    const { prisma, calls } = recordingPrisma()
    await hooks[PREMIUM_THEME_LOCKED_FLOW]?.before?.(prisma, member)
    assert.deepEqual(seeded(calls), [])
  })

  test('the shared per-flow reset removes the member entitlement and theme before any flow', async () => {
    const { prisma, calls } = recordingPrisma()
    await resetMobileE2EFlowState(prisma, member)
    const wheres = Object.fromEntries(
      calls
        .filter(([name]) => name.endsWith('deleteMany'))
        .map(([name, args]) => [name, args.where])
    )
    assert.deepEqual(wheres['premiumEntitlement.deleteMany'], { user_id: member })
    assert.deepEqual(wheres['premiumThemePreference.deleteMany'], { user_id: member })
  })

  test('the shared per-flow reset clears the member wear log, so a retry starts unworn', async () => {
    // PR 347 shard 11: a watchdog retry of the shell snapshots opened on "Worn today".
    const { prisma, calls } = recordingPrisma()
    await resetMobileE2EFlowState(prisma, member)
    const wheres = Object.fromEntries(
      calls
        .filter(([name]) => name.endsWith('deleteMany'))
        .map(([name, args]) => [name, args.where])
    )
    assert.deepEqual(wheres['wearLogAction.deleteMany'], { user_id: member })
    assert.deepEqual(wheres['wearLog.deleteMany'], { user_id: member })
  })

  test('hooks and reset refuse a missing member instead of deleting every row', async () => {
    const { prisma } = recordingPrisma()
    await assert.rejects(() => resetMobileE2EFlowState(prisma, ''), /member ID/)
    for (const hook of ['before', 'after']) {
      await assert.rejects(
        async () => hooks[PREMIUM_THEME_GALLERY_FLOW][hook](prisma, ''),
        /member/i,
        hook
      )
    }
  })
})

// Review M4: hooks are keyed by the repository-relative flow path. A run that names the flow as
// `./maestro/...` or by its absolute path must still find the gallery's entitlement hook, or the
// gallery runs as an unentitled member.
describe('canonical flow paths for hook lookup', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const hooks = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
  })

  for (const spelling of [
    'maestro/premium-theme-gallery.yaml',
    './maestro/premium-theme-gallery.yaml',
    'maestro//premium-theme-gallery.yaml',
    'maestro/subflows/../premium-theme-gallery.yaml',
    path.join(root, 'maestro/premium-theme-gallery.yaml'),
  ]) {
    test(`${spelling} resolves to the gallery hook`, () => {
      assert.equal(canonicalFlowPath(spelling), PREMIUM_THEME_GALLERY_FLOW)
      assert.ok(hooks[canonicalFlowPath(spelling)]?.before, 'the before hook is found')
    })
  }

  test('a flow outside the repository is never mapped onto a repository hook', () => {
    const outside = path.join(os.tmpdir(), 'maestro/premium-theme-gallery.yaml')
    assert.notEqual(canonicalFlowPath(outside), PREMIUM_THEME_GALLERY_FLOW)
  })
})

// Review M4: a multi-device run used to shard the gallery flow into a batch that runs no hooks,
// so it reached the screen unentitled. Every hooked flow runs serially, with its hooks.
describe('multi-device routing of hooked flows', () => {
  const hooks = mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: '-sentinel',
    cleanupComments: () => Promise.resolve(),
  })

  test('every flow with a hook is in the hooked list the runner serializes', () => {
    for (const flow of Object.keys(hooks)) {
      assert.ok(FLOW_STATE_HOOKED_FLOWS.includes(flow), `${flow} is serialized`)
    }
    assert.ok(
      FLOW_STATE_HOOKED_FLOWS.includes(PREMIUM_THEME_LOCKED_FLOW),
      'locked runs after'
    )
  })

  test('the runner serializes the whole hooked list and looks hooks up by canonical path', () => {
    const runner = readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
    const scoped = runner.match(/const USER_SCOPED_FLOWS = \[([\s\S]*?)\n\]/)
    assert.ok(scoped, 'USER_SCOPED_FLOWS is declared')
    assert.match(scoped[1], /\.\.\.FLOW_STATE_HOOKED_FLOWS/)
    assert.match(runner, /partitionParallelSuiteFlows\(\s*[\w.]+,\s*USER_SCOPED_FLOWS/)
    assert.match(runner, /FLOW_STATE_HOOKS\[canonicalFlowPath\(flowPath\)\]/)
    assert.doesNotMatch(runner, /FLOW_STATE_HOOKS\[flowPath\]/, 'no raw-path hook lookup')
  })

  test('the partition keeps order and catches every spelling of a hooked flow', () => {
    const flows = [
      'maestro/sanity.yaml',
      './maestro/premium-theme-gallery.yaml',
      'maestro/hero-experience.yaml',
      'maestro//premium-theme-locked.yaml',
      'maestro/analytics.yaml',
    ]
    const { sharded, serial } = partitionParallelSuiteFlows(
      flows,
      FLOW_STATE_HOOKED_FLOWS
    )
    assert.deepEqual(sharded, [
      'maestro/sanity.yaml',
      'maestro/hero-experience.yaml',
      'maestro/analytics.yaml',
    ])
    assert.deepEqual(serial, [
      './maestro/premium-theme-gallery.yaml',
      'maestro//premium-theme-locked.yaml',
    ])
  })

  test('nothing is lost or duplicated', () => {
    const flows = [...FLOW_STATE_HOOKED_FLOWS, 'maestro/sanity.yaml']
    const { sharded, serial } = partitionParallelSuiteFlows(
      flows,
      FLOW_STATE_HOOKED_FLOWS
    )
    assert.equal(sharded.length + serial.length, flows.length)
  })
})

// Review L5: final teardown deletes the member with referential triggers off; premium rows a
// crashed run left must go first or they outlive the user in a persistent local database.
describe('final identity cleanup of premium rows', () => {
  test('removes the member week, palette, entitlement and theme only', async () => {
    const calls = []
    const tx = {
      plannerDayPlan: { deleteMany: async (args) => calls.push(['week', args]) },
      paletteProfile: { deleteMany: async (args) => calls.push(['palette', args]) },
      premiumEntitlement: {
        deleteMany: async (args) => calls.push(['entitlement', args]),
      },
      premiumThemePreference: { deleteMany: async (args) => calls.push(['theme', args]) },
    }
    await removeMobileE2EPremiumRows(tx, 'member-1')
    assert.deepEqual(calls, [
      ['week', { where: { user_id: 'member-1' } }],
      ['palette', { where: { user_id: 'member-1' } }],
      ['entitlement', { where: { user_id: 'member-1' } }],
      ['theme', { where: { user_id: 'member-1' } }],
    ])
    await assert.rejects(() => removeMobileE2EPremiumRows(tx, ''), /member/i)
  })

  test('the shared cleanup calls it before it turns referential triggers off', () => {
    const shared = readFileSync(
      new URL('./mobile-e2e-identity.mjs', import.meta.url),
      'utf8'
    )
    const remove = shared.indexOf('await removeMobileE2EPremiumRows(tx, identity.userId)')
    const replica = shared.indexOf(
      "SET LOCAL session_replication_role = 'replica'",
      remove
    )
    assert.ok(remove > 0, 'final cleanup removes the premium rows')
    assert.ok(replica > remove, 'and does so before the replication role change')
    assert.ok(replica - remove < 600, 'in the same cleanup transaction')
  })
})

// CodeRabbit PR 344: the serial (user-scoped) path judged a flow by Maestro's exit alone. An
// exit 0 with a skipped or missing JUnit entry passed there while the other paths failed it.
describe('user-scoped flows are judged by their own JUnit report', () => {
  const runner = readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
  const start = runner.indexOf('const runUserScopedFlows = async (')
  const body = runner.slice(start, runner.indexOf('\n}\n', start))

  test('each serial flow goes through recordSingleFlowOutcome on the first device', () => {
    assert.ok(start > 0, 'runUserScopedFlows exists')
    assert.match(
      body,
      /recordSingleFlowOutcome\(\s*flowPath,\s*maestroExitError,\s*flowFailures,\s*flowStartedAt,\s*target\.platform,\s*SHARD_DEVICE_IDS\[0\]\s*\)/
    )
  })

  test('its state hooks are told the Maestro outcome, and no exit-only verdict remains', () => {
    assert.match(
      body,
      /restoreMobileE2EStateOrCause\(identity, flowPath, \{\s*passed: !maestroExitError,/
    )
    assert.doesNotMatch(body, /if \(maestroExitError\)[^\n]*flowFailures\.push/)
  })

  test('the JUnit report is written for every serial flow that writes artifacts', () => {
    assert.match(
      body,
      /'--format',\s*'junit',\s*'--output',\s*getFlowReportPath\(flowPath\)/
    )
  })
})

// PR 347 (Epic 8 closeout): Looks shows the seeded capsule as "Saved <month> <day>", so a
// run-day date moved the CC-7.9 Looks baselines every day.
describe('seeded capsule date', () => {
  const shared = readFileSync(
    new URL('./mobile-e2e-identity.mjs', import.meta.url),
    'utf8'
  )
  const seed = shared.slice(
    shared.indexOf('const seedMobileE2ECapsule = '),
    shared.indexOf(
      'const ownedGarments = ',
      shared.indexOf('const seedMobileE2ECapsule = ')
    )
  )

  test('the capsule is saved on one fixed day, at noon UTC', () => {
    assert.match(
      shared,
      /const MOBILE_E2E_CAPSULE_CREATED_AT = new Date\('2026-12-02T12:00:00\.000Z'\)/
    )
  })

  test('both the create and the update of the seeded capsule set that date', () => {
    assert.ok(seed.length > 0, 'seed found')
    const update = seed.slice(seed.indexOf('update: {'), seed.indexOf('create: {'))
    const create = seed.slice(seed.indexOf('create: {'))
    assert.match(update, /created_at: MOBILE_E2E_CAPSULE_CREATED_AT/)
    assert.match(create, /created_at: MOBILE_E2E_CAPSULE_CREATED_AT/)
  })
})
