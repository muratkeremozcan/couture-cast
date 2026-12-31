import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { openApp } from './actions/navigation.ts'
import { launchApp } from './launch.mjs'

const BUNDLE = 'com.couturecast.story68'
const refusal = () => new Error('launchApp: timed out waiting for the app')

/** A device whose launch asks which app is in front and hears these answers, then gives up. */
function device({
  answers = [],
  error = refusal(),
  tree,
  during = () => undefined,
} = {}) {
  let asked = 0
  return {
    id: 'SIM',
    async getForegroundApp() {
      return { bundleId: answers[asked++] }
    },
    async launchApp() {
      await Promise.all(answers.map(() => this.getForegroundApp()))
      during()
      if (error) throw error
    },
    screen: {
      viewTree: async () => tree ?? [{ type: 'Icon', label: 'Calendar', children: [] }],
    },
  }
}

/** A test as Playwright hands it over, on a Mac that answers these commands. */
function run(t, { commands = {}, platform = 'ios' } = {}) {
  const reports = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-crashes-'))
  t.after(() => fs.rmSync(reports, { recursive: true }))
  const report = (name, ageMs = 0) => {
    const file = path.join(reports, name)
    fs.writeFileSync(file, '{}')
    const written = new Date(Date.now() - ageMs)
    fs.utimesSync(file, written, written)
  }
  const attached = []
  const calls = []
  return {
    attached,
    calls,
    report,
    options: {
      platform,
      crashFolder: reports,
      testInfo: {
        repeatEachIndex: 3,
        workerIndex: 4,
        timeout: 210_000,
        setTimeout(limit) {
          this.timeout = limit
        },
        attach: async (name, { body }) => attached.push({ name, body }),
      },
      execute: async (command, args) => {
        const action = args.includes('launchctl') ? 'processes' : 'log'
        calls.push(action)
        const answer = commands[action] ?? ''
        if (answer instanceof Error) throw answer
        return answer
      },
    },
  }
}

describe('a launch that does not reach the front', () => {
  test('says which repeat it was, what was in front and what the simulator did', async (t) => {
    const { attached, options, report } = run(t, {
      commands: {
        processes: `12\t0\tcom.apple.Spring\n4242\t0\tUIKitApplication:${BUNDLE}[9][rb]\n`,
        log: [
          'Timestamp               Ty Process[PID:TID]',
          `2026-12-31 09:00:00.100 Df SpringBoard[1:2] [com.apple.SpringBoard:KeyboardFocus] adding rule for ${BUNDLE}`,
          `2026-12-31 09:00:00.200 Df runningboardd[1:2] [com.apple.runningboard:process] ${BUNDLE} termination reported by launchd ${'x'.repeat(300)}`,
          `2026-12-31 09:00:00.300 Df runningboardd[1:2] Assertion for ${BUNDLE} will be created as inactive as originator process has not exited`,
          '    <RBSDomainAttribute| the rest of a long message>',
        ].join('\n'),
      },
    })
    const answers = ['com.apple.springboard', 'com.apple.springboard', 'com.apple.Maps']
    const failed = refusal()
    report('CoutureCastStory68-earlier.ips', 3_600_000)
    const during = () => {
      report('CoutureCastStory68-2026-12-31.ips')
      report('Other-1.ips')
    }
    await assert.rejects(
      launchApp(device({ answers, error: failed, during }), BUNDLE, options),
      failed
    )

    const [{ name, body }, ...others] = attached
    assert.deepEqual([name, others], ['launch-at-failure', []])
    for (const line of [
      /^repeat 4, worker 4$/m,
      /^asked at \d{4}-\d\d-\d\dT[\d:.]+Z, gave up after \d+ s$/m,
      /^foreground answered 3 times, slowest \d+ ms: 2 × com\.apple\.springboard, 1 × com\.apple\.Maps$/m,
      /^app process: running, pid 4242$/m,
      /^crash reports since the launch: CoutureCastStory68-2026-12-31\.ips$/m,
      /^what the system logged:\n2026-12-31 09:00:00\.200 .{260,300}\ncrash reports/m,
      /Icon Calendar/,
    ])
      assert.match(body, line)
    // The probes need time that the launch has used up.
    assert.ok(options.testInfo.timeout > 210_000)
  })

  test('says that the app has no process', async (t) => {
    const { attached, options } = run(t, { commands: { processes: '12\t0\tx\n' } })
    await assert.rejects(launchApp(device(), BUNDLE, options))
    assert.match(attached[0].body, /^app process: not running$/m)
    assert.match(attached[0].body, /^foreground answered 0 times$/m)
  })

  test('keeps the launch error when a probe fails, and says so', async (t) => {
    const { attached, options } = run(t, {
      commands: { processes: new Error('spawn timed out'), log: new Error('no log') },
    })
    await assert.rejects(launchApp(device(), BUNDLE, options), refusal())
    assert.match(attached[0].body, /^app process: unknown: spawn timed out$/m)
    assert.match(attached[0].body, /unknown: no log/)
  })

  test('asks no simulator on Android', async (t) => {
    const { calls, options } = run(t, { platform: 'android' })
    await assert.rejects(launchApp(device(), BUNDLE, options))
    assert.deepEqual(calls, [])
  })
})

test('a launch that works leaves no evidence and the device as it was', async (t) => {
  const { attached, calls, options } = run(t)
  const phone = device({ answers: [BUNDLE], error: null })
  const before = phone.getForegroundApp
  await launchApp(phone, BUNDLE, options)
  assert.deepEqual([attached, calls, phone.getForegroundApp], [[], [], before])
})

test('the specs open the app through it', async () => {
  const phone = device({ error: null })
  const own = phone.getForegroundApp
  let watched
  phone.launchApp = async () => {
    watched = phone.getForegroundApp !== own
  }
  phone.applyDeviceSettings = () => Promise.reject(new Error('stop after the launch'))
  await assert.rejects(openApp(phone.screen, phone, BUNDLE), /stop after the launch/)
  assert.equal(watched, true)
})
