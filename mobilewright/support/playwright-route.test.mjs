// Learning path Step 138: A sharded Mobilewright lane with burn-in.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-138-a-sharded-mobilewright-lane-with-burn-in
// CI starts the specs with Playwright's command, because Mobilewright's refuses --add-reporter,
// which balances the shards. Both commands run the same specs here against a driver without a
// device. They must take and give back the same devices, hand the tests the same fixtures, write
// the same reports and end with the same exit code.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { failuresIn, testsIn, verifyReport } from './tests.mjs'

const framework = path.resolve(import.meta.dirname, '..')
const ROUTES = {
  mobilewright: ['mobilewright', 'test'],
  playwright: ['playwright', 'test'],
}

const DRIVER = `
import fs from 'node:fs'
const note = (...call) =>
  fs.appendFileSync(process.env.DRIVER_CALLS, JSON.stringify(call) + '\\n')
const button = {
  type: 'Button', identifier: 'save', text: 'Save', isVisible: true, isEnabled: true,
  bounds: { x: 0, y: 0, width: 100, height: 40 }, children: [],
}
export class FakeDriver {
  async prepare() { note('prepare') }
  async allocate(criteria) {
    note('allocate', criteria)
    if (criteria.deviceId === 'missing') throw new Error('no device matches')
    return { deviceId: criteria.deviceId, platform: 'android', type: 'emulator' }
  }
  async release(id) { note('release', id) }
  async dispose() { note('dispose') }
  async connect(config) {
    note('connect', config)
    return { deviceId: config.deviceId, platform: config.platform }
  }
  async disconnect() { note('disconnect') }
  async applyDeviceSettings(settings) { note('settings', settings) }
  async terminateApp(id) { note('terminate', id) }
  async launchApp(id) { note('launch', id) }
  async getForegroundApp() { return { bundleId: 'app.under.test' } }
  async getViewHierarchy() { return [button] }
  async getScreenSize() { return { width: 400, height: 800, scale: 1 } }
  async tap(x, y) { note('tap', x, y) }
  async screenshot() { note('screenshot'); return Buffer.from('picture') }
}`

const CONFIG = `
import { defineConfig } from 'mobilewright'
import { FakeDriver } from './driver.mjs'
export default defineConfig({
  testDir: '.',
  outputDir: process.env.RESULTS,
  driver: new FakeDriver(),
  bundleId: 'app.under.test',
  workers: 1,
  viewTree: 'on-failure',
  captureGitInfo: { commit: false, diff: false },
  reporter: [['list'], ['json', { outputFile: process.env.REPORT }]],
  use: { deviceId: 'phone', actionTimeout: 500, animations: 'off' },
  expect: { timeout: 500 },
  projects: [
    { name: 'android', use: { platform: 'android', deviceType: 'emulator' } },
    { name: 'gone', use: { platform: 'android', deviceId: 'missing' } },
  ],
})`

const specs = (markFailure) => `
import { expect, test } from '@mobilewright/test'
import { captureTestContext, log } from '@seontechnologies/playwright-utils/log'
test('passes', async ({ device, screen, bundleId, platform }) => {
  expect([device.id, bundleId, platform]).toEqual(['phone', 'app.under.test', 'android'])
  await screen.getByTestId('save').tap()
})
test('fails', async ({ screen }) => {
  ${markFailure ? 'test.fail()' : ''}
  captureTestContext(test.info())
  await log.step('Open the form')
  await screen.getByTestId('save').tap()
  await log.step('Save the change')
  await expect(screen.getByTestId('save')).toBeVisible()
  await expect(screen.getByTestId('save')).toHaveText('Saved')
})`

const withoutTiming = (steps = []) =>
  steps.map(({ duration: _duration, steps: nested, ...step }) => ({
    ...step,
    ...(nested ? { steps: withoutTiming(nested) } : {}),
  }))

/** Runs both commands with the same arguments and returns what each one left behind. */
function runBoth(t, args, { markFailure = false } = {}) {
  const folder = fs.mkdtempSync(path.join(framework, 'test-route-'))
  t.after(() => fs.rmSync(folder, { recursive: true }))
  fs.writeFileSync(path.join(folder, 'driver.mjs'), DRIVER)
  fs.writeFileSync(path.join(folder, 'mobilewright.config.ts'), CONFIG)
  fs.writeFileSync(path.join(folder, 'app.spec.ts'), specs(markFailure))
  return Object.entries(ROUTES).map(([name, [bin, ...command]]) => {
    const report = path.join(folder, `${name}.json`)
    const calls = path.join(folder, `${name}.jsonl`)
    const { status, stdout, stderr } = spawnSync(
      path.join(framework, 'node_modules/.bin', bin),
      [...command, '--config=mobilewright.config.ts', ...args],
      {
        cwd: folder,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          DO_NOT_TRACK: '1',
          REPORT: report,
          DRIVER_CALLS: calls,
          RESULTS: path.join(folder, 'results'),
        },
      }
    )
    const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
    const parsed = JSON.parse(read(report) || '{}')
    return {
      name,
      parsed,
      status,
      output: stdout + stderr,
      calls: read(calls)
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      report: {
        tests: testsIn(parsed).map((entry) => ({
          ...entry,
          steps: withoutTiming(entry.steps),
        })),
        attachments: testAttachments(parsed),
        stats: { ...parsed.stats, startTime: undefined, duration: undefined },
        // Mobilewright's own frame ends the stack of an error outside a test.
        errors: parsed.errors?.map(({ message }) => message.split('\n    at ')[0]),
      },
    }
  })
}

function testAttachments(report) {
  const names = []
  JSON.stringify(report, (key, value) => {
    if (key === 'attachments') names.push(value.map(({ name }) => name))
    return value
  })
  return names
}

describe("Playwright's command does what Mobilewright's does", () => {
  for (const [title, args, expected] of [
    [
      'for a run with a failed test',
      ['--project=android'],
      { status: 1, statuses: ['expected', 'unexpected'], connections: 2 },
    ],
    [
      'for a run that passes',
      ['--project=android', '--grep=passes', '--repeat-each=2'],
      { status: 0, statuses: ['expected', 'expected'], connections: 2 },
    ],
    [
      'for one shard',
      ['--project=android', '--grep=passes', '--repeat-each=2', '--shard=1/2'],
      { status: 0, statuses: ['expected'], connections: 1 },
    ],
    [
      'for a device that is not there',
      ['--project=gone', '--grep=passes'],
      { status: 1, statuses: ['unexpected'], connections: 0 },
    ],
    [
      'for a filter that selects nothing',
      ['--project=android', 'nothing'],
      { status: 1, statuses: [], connections: 0 },
    ],
  ])
    test(title, (t) => {
      const [mobilewright, playwright] = runBoth(t, args)
      const connections = mobilewright.calls.filter(([call]) => call === 'connect')
      assert.deepEqual(
        {
          status: mobilewright.status,
          statuses: mobilewright.report.tests.map(({ status }) => status),
          connections: connections.length,
        },
        expected,
        mobilewright.output
      )
      assert.equal(playwright.status, mobilewright.status, playwright.output)
      assert.deepEqual(playwright.calls, mobilewright.calls)
      assert.deepEqual(playwright.report, mobilewright.report)
    })

  test('and the runs use the device, the screen and the failure evidence', (t) => {
    const [, { calls, report, parsed }] = runBoth(t, ['--project=android'])
    const names = calls.map(([call]) => call)
    for (const call of ['allocate', 'connect', 'settings', 'launch', 'tap', 'release'])
      assert.ok(names.includes(call), call)
    assert.deepEqual(report.attachments, [
      [],
      ['error-context', 'screenshot-on-failure', 'view-tree-on-failure'],
    ])
    assert.equal(failuresIn(parsed)[0].step, 'Save the change')
  })

  test('a failing assertion marked test.fail() still fails the lane', (t) => {
    const [, { status, parsed, report, output }] = runBoth(
      t,
      ['--project=android', '--grep=fails'],
      { markFailure: true }
    )
    assert.equal(status, 0, output)
    assert.equal(report.stats.expected, 1)
    const [{ id, status: outcome }] = report.tests
    assert.throws(() => verifyReport(parsed, [{ id }]), /tests_failed: .*Saved/)
    assert.equal(outcome, 'unexpected')
    assert.equal(failuresIn(parsed)[0].step, 'Save the change')
  })

  test('and adds the reporter that only Playwright takes', (t) => {
    const [mobilewright, playwright] = runBoth(t, [
      '--project=android',
      '--grep=passes',
      '--add-reporter=dot',
    ])
    assert.equal(mobilewright.status, 1)
    assert.match(mobilewright.output, /unknown option '--add-reporter/)
    assert.equal(playwright.status, 0, playwright.output)
    assert.equal(playwright.report.tests.length, 1)
  })
})
