import { join } from 'node:path'
import { defineConfig } from 'mobilewright'

const platform = process.env.MW_PLATFORM
const deviceId = process.env.MW_DEVICE
const directory = process.env.CC68_HARNESS_DIR
if (
  !directory ||
  !/\/mobilewright\/private-[a-zA-Z0-9]+$/.test(directory) ||
  !deviceId ||
  (platform !== 'android' && platform !== 'ios') ||
  !(platform === 'android' ? /^cc-mw-poc-[a-zA-Z0-9_-]+$/ : /^[A-Fa-f0-9-]{36}$/).test(
    deviceId
  )
) {
  throw new Error('Use the local experiment runner with a dedicated device')
}
// Leave 30s inside run.mjs's outer deadline so Playwright flushes failure artifacts on timeout.
const timeout = process.env.MW_CASE === 'member' ? 390_000 : 210_000

export default defineConfig({
  testDir: './tests',
  testMatch: 'signin.spec.ts',
  outputDir: join(directory, 'results'),
  platform,
  deviceType: platform === 'android' ? 'emulator' : 'simulator',
  deviceId,
  bundleId: 'com.couturecast.story68',
  workers: 1,
  retries: 0,
  timeout,
  globalTimeout: timeout,
  forbidOnly: true,
  reporter: [
    ['list'],
    ['json', { outputFile: join(directory, 'results', 'report.json') }],
  ],
  viewTree: 'on-failure',
  use: {
    screenshot: 'only-on-failure',
    allocationTimeout: 30_000,
    actionTimeout: 15_000,
  },
  expect: { timeout: 15_000 },
})
