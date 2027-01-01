import { join } from 'node:path'
import { defineConfig } from 'mobilewright'
import { APP_LAUNCH_TIMEOUT_MS } from '../scripts/ci/native-ios-host-load.mjs'
import { Driver } from './support/os/driver.mjs'
import { hostPorts } from './support/ports.mjs'

const faceCover = 'community/community-share-card-face-cover.spec.ts'
const directory = process.env.CC68_HARNESS_DIR
const deviceId = process.env.MW_DEVICE
const target = process.env.MW_TARGET
if (
  !directory ||
  !/\/mobilewright\/private-[a-zA-Z0-9]+$/.test(directory) ||
  !deviceId ||
  !target
)
  throw new Error('Start the specs with run.mjs')

export default defineConfig({
  testDir: './tests',
  outputDir: join(directory, 'results'),
  driver: new Driver({ port: hostPorts(target).driver, appLabel: 'CoutureCast' }),
  bundleId: 'com.couturecast.story68',
  // fixtures/app.ts clears the app's data and launches it.
  autoAppLaunch: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 210_000,
  // Ends before run.mjs stops the runner, so a run that takes too long still writes its report.
  globalTimeout: Number(process.env.MW_RUN_TIMEOUT_MS) - 30_000,
  // In CI, Playwright adds the last commit with its author's address to every report.
  captureGitInfo: { commit: false, diff: false },
  reporter: [['list'], ['json', { outputFile: join(directory, 'report.json') }]],
  viewTree: 'on-failure',
  use: {
    deviceId,
    screenshot: 'only-on-failure',
    allocationTimeout: 30_000,
    actionTimeout: 15_000,
    // Applied when the driver connects. `openApp` applies it again, because on an iOS simulator it
    // covers only the app in front and ends with it.
    animations: 'off',
  },
  expect: { timeout: 15_000 },
  projects: [
    {
      name: 'android',
      testIgnore: ['visual/**', 'share/**', faceCover, 'ios/**'],
      use: { platform: 'android', deviceType: 'emulator' },
    },
    {
      name: 'visual',
      testMatch: 'visual/**/*.spec.ts',
      use: { platform: 'android', deviceType: 'emulator' },
    },
    {
      name: 'share',
      testMatch: ['share/**/*.spec.ts', faceCover],
      use: { platform: 'android', deviceType: 'emulator' },
    },
    {
      name: 'ios',
      testIgnore: ['visual/**', 'share/**', faceCover],
      use: {
        platform: 'ios',
        deviceType: 'simulator',
        appLaunchTimeout: APP_LAUNCH_TIMEOUT_MS,
      },
    },
  ],
})
