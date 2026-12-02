// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// TEA ruling on Antigravity r30 item 1: the run ages the harness location's weather snapshot past
// the hour, through the harness's own local database only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import { parseAllDocuments } from 'yaml'

import {
  ageWeatherSnapshot,
  AGED_WEATHER_BANNER,
  harnessDatabaseUrl,
  primeTodayWeather,
  TODAY_WEATHER_FLOW,
  TODAY_WEATHER_SCREENS,
  WEATHER_AGE_MINUTES,
} from './live-font-weather.mjs'

const DATABASE = `tea_community_${'a1'.repeat(16)}`
const owned = (url) => ({ DATABASE_URL: url })
const NOW = Date.parse('2026-11-13T20:00:00.000Z')

/** A database runner that records each statement and answers with `rows` or throws `error`. */
function fakeQuery({ rows = 1, error } = {}) {
  const calls = []
  const query = async (url, sql, params) => {
    calls.push({ url, sql, params })
    if (error) throw error
    return rows
  }
  return { query, calls }
}

describe('harnessDatabaseUrl', () => {
  test("takes the harness's own database on a loopback host", () => {
    for (const host of ['127.0.0.1:54322', 'localhost:5432'])
      for (const scheme of ['postgresql', 'postgres'])
        assert.equal(
          harnessDatabaseUrl(owned(`${scheme}://postgres:pw@${host}/${DATABASE}`)),
          `${scheme}://postgres:pw@${host}/${DATABASE}`
        )
  })

  test('refuses another host, the default database, or no URL, and never echoes the URL', () => {
    const refused = (pattern) => (error) =>
      error.code === 'live_font_harness_database_required' &&
      pattern.test(error.message) &&
      !/pw@/.test(error.message)
    for (const [url, pattern] of [
      [
        `postgresql://postgres:pw@db.example.com:5432/${DATABASE}`,
        /host db\.example\.com is not local/,
      ],
      [
        `postgresql://postgres:pw@10.0.0.5:54322/${DATABASE}`,
        /host 10\.0\.0\.5 is not local/,
      ],
      [
        'postgresql://postgres:pw@127.0.0.1:54322/postgres',
        /database postgres is not a harness/,
      ],
      ['postgresql://postgres:pw@127.0.0.1:54322/', /database missing is not a harness/],
      [
        `postgresql://postgres:pw@127.0.0.1:54322/${DATABASE}x`,
        /is not a harness database/,
      ],
      [
        `postgresql://postgres:pw@127.0.0.1:54322/${DATABASE}?host=db.example.com`,
        /connection options in the URL are not allowed/,
      ],
      [
        `postgresql://postgres:pw@127.0.0.1:54322/${DATABASE}?host=/var/run/postgresql`,
        /connection options in the URL are not allowed/,
      ],
      [`http://postgres:pw@127.0.0.1:54322/${DATABASE}`, /scheme http: is not postgres/],
      ['not a url', /DATABASE_URL unreadable/],
      [undefined, /DATABASE_URL unreadable/],
    ])
      assert.throws(() => harnessDatabaseUrl(owned(url)), refused(pattern), String(url))
    assert.throws(() => harnessDatabaseUrl(undefined), {
      code: 'live_font_harness_database_required',
    })
  })
})

describe('ageWeatherSnapshot', () => {
  const url = `postgresql://postgres:pw@127.0.0.1:54322/${DATABASE}`

  test('sets fetched_at two hours back for the harness location and reports the banner', async () => {
    const { query, calls } = fakeQuery({ rows: 1 })
    const result = await ageWeatherSnapshot({ ownedEnv: owned(url), query, now: NOW })
    assert.equal(WEATHER_AGE_MINUTES, 120)
    assert.deepEqual(calls, [
      {
        url,
        sql: 'UPDATE "WeatherSnapshot" SET "fetched_at" = $1 WHERE "location_key" = $2',
        params: [new Date('2026-11-13T18:00:00.000Z'), 'san-francisco-ca'],
      },
    ])
    assert.deepEqual(result, {
      weatherBanner: AGED_WEATHER_BANNER,
      weatherAging: {
        locationKey: 'san-francisco-ca',
        ageMinutes: 120,
        fetchedAt: '2026-11-13T18:00:00.000Z',
        snapshots: 1,
      },
    })
    assert.equal(AGED_WEATHER_BANNER, 'out-of-date')
  })

  test('a non-local or non-harness URL is refused before any statement runs', async () => {
    for (const bad of [
      `postgresql://postgres:pw@db.example.com/${DATABASE}`,
      'postgresql://postgres:pw@127.0.0.1:54322/postgres',
    ]) {
      const { query, calls } = fakeQuery()
      await assert.rejects(
        ageWeatherSnapshot({ ownedEnv: owned(bad), query, now: NOW }),
        {
          code: 'live_font_harness_database_required',
        }
      )
      assert.deepEqual(calls, [])
    }
  })

  test('a failed statement or no snapshot to age fails coded', async () => {
    const failing = fakeQuery({
      error: new Error('connect ECONNREFUSED 127.0.0.1:54322'),
    })
    await assert.rejects(
      ageWeatherSnapshot({ ownedEnv: owned(url), query: failing.query, now: NOW }),
      (error) =>
        error.code === 'live_font_weather_aging_failed' &&
        /ECONNREFUSED/.test(error.message)
    )
    const empty = fakeQuery({ rows: 0 })
    await assert.rejects(
      ageWeatherSnapshot({ ownedEnv: owned(url), query: empty.query, now: NOW }),
      (error) =>
        error.code === 'live_font_weather_aging_failed' &&
        /no snapshot for san-francisco-ca/.test(error.message)
    )
  })
})

// CC-6.15b (iOS run 46815842473, home): the ritual the device kept from sign-in crossed the hour
// mid-run, so the weather header's label changed during a Home scroll-through.
describe('primeTodayWeather', () => {
  const device = () => {
    const calls = []
    return {
      calls,
      launch: async () => calls.push('launch'),
      runFlow: async (flow) => calls.push(`flow:${flow}`),
    }
  }

  test('opens Today and runs the aging flow before a run that shows Today', async () => {
    for (const screens of [['home'], ['community', 'home', 'settings']]) {
      const fake = device()
      assert.equal(await primeTodayWeather({ screens, ...fake }), true)
      assert.deepEqual(fake.calls, ['launch', `flow:${TODAY_WEATHER_FLOW}`])
    }
    assert.deepEqual(TODAY_WEATHER_SCREENS, ['home'])
  })

  test('leaves a run that never shows Today alone', async () => {
    for (const screens of [['community'], ['settings', 'composer'], []]) {
      const fake = device()
      assert.equal(await primeTodayWeather({ screens, ...fake }), false)
      assert.deepEqual(fake.calls, [])
    }
  })

  test('a failed flow fails the priming', async () => {
    const failing = {
      launch: async () => undefined,
      runFlow: async () => {
        throw new Error('live_font_command_failed:maestro age-today-weather.yaml')
      },
    }
    await assert.rejects(primeTodayWeather({ screens: ['home'], ...failing }), {
      message: /live_font_command_failed/,
    })
  })

  const flowFile = new URL(
    `../../maestro/live-font/${TODAY_WEATHER_FLOW}.yaml`,
    import.meta.url
  )
  const steps = () => {
    const documents = parseAllDocuments(fs.readFileSync(flowFile, 'utf8'))
    assert.equal(documents.length, 2, 'a config document and a command list')
    return documents[1].toJS()
  }

  test('the flow returns to Today from another tab and waits for the aged label', () => {
    const [away, back, wait] = steps()
    assert.ok(away.tapOn.id.startsWith('tab-') && away.tapOn.id !== 'tab-home')
    assert.deepEqual(back, { tapOn: { id: 'tab-home' } })
    assert.equal(wait.extendedWaitUntil.visible.id, 'weather-header')
    assert.equal(wait.extendedWaitUntil.timeout, 30000)
  })

  test('the aged label the flow waits for is the en-US descriptor Today appends', () => {
    const [, , wait] = steps()
    const locale = JSON.parse(
      fs.readFileSync(
        new URL('../../apps/mobile/assets/locales/en-US.json', import.meta.url),
        'utf8'
      )
    )
    const descriptor = locale.display.weatherStale
    // Maestro matches the whole label against the pattern.
    const label = new RegExp(`^(?:${wait.extendedWaitUntil.visible.text})$`)
    assert.ok(wait.extendedWaitUntil.visible.text.endsWith(descriptor))
    // The two labels of the weather header in that run: before and after the hour.
    assert.match('Cloudy, 57.2 degrees Fahrenheit, and Last known weather', label)
    assert.doesNotMatch('Cloudy and 57.2 degrees Fahrenheit', label)
  })

  test('the driver primes Today after aging the snapshot and before any screen', () => {
    const driver = fs.readFileSync(
      new URL('../run-live-font-proof.mjs', import.meta.url),
      'utf8'
    )
    assert.equal(driver.split('primeTodayWeather({').length, 2, 'one call')
    const aging = driver.indexOf('weather = await ageWeatherSnapshot(')
    const priming = driver.indexOf('await primeTodayWeather({')
    const probeCheck = driver.indexOf('assertTextProbeLinked({ platform')
    const loop = driver.indexOf('for (const name of screens) {')
    assert.ok(aging > 0 && aging < priming, 'after the aging')
    assert.ok(priming < probeCheck && probeCheck < loop, 'before the first screen')
    // Inside the run's own try, whose catch still writes the report.
    assert.ok(
      driver.lastIndexOf('\ntry {\n', priming) > driver.lastIndexOf('\n} catch', priming)
    )
  })
})
