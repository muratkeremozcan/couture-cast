// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// D15 uses one owned current-runtime simulator. The upgrade buys on SDK 57 and keeps the paid
// container through the SDK 58 install. Restore starts a separate journey on SDK 58, which mints a
// fresh member and proves lost-mirror restore after reinstalling that same candidate app.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { command, runPlan } from '../lib/ci-command-plan.mjs'
import { OUTPUTS, planInputs } from './upgrade-builds.mjs'
import { requireOwnedStartupDevice } from './native-ios-device-cleanup.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SHA = /^[0-9a-f]{40}$/
const UDID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The journey, with each installed build tied to its own checkout and Metro. */
export function iosTestStoreCommand(
  leg,
  { device, out, secretsEnv, baseDir, upgradeDir, base, head }
) {
  if (leg !== 'upgrade' && leg !== 'restore')
    throw new Error('ios_test_store_leg_required')
  if (!UDID.test(device ?? '')) throw new Error('ios_test_store_device_udid_required')
  if (!SHA.test(head ?? '')) throw new Error('ios_test_store_head_sha_required')
  const upgrade = leg === 'upgrade'
  if (
    upgrade &&
    (!SHA.test(base ?? '') || base === head || !path.isAbsolute(baseDir ?? ''))
  )
    throw new Error('ios_test_store_predecessor_required')
  const candidate = path.join(upgradeDir, OUTPUTS['ios-test-store-candidate'].headDebug)
  const args = [
    'scripts/run-test-store-journey.mjs',
    '--platform',
    'ios',
    '--device',
    device,
    '--app-id',
    'com.couturecast.app',
    '--build',
    'debug',
    '--server',
    'local',
    '--api-url',
    'http://127.0.0.1:4000',
    '--scenario',
    upgrade ? 'purchase' : 'restore',
    '--secrets-env',
    secretsEnv,
    '--out',
    out,
    '--verify-ios-install',
  ]
  return command(process.execPath, [
    ...args,
    ...(upgrade
      ? [
          '--artifact',
          path.join(upgradeDir, OUTPUTS['ios-test-store-base'].baseDebug),
          '--base-metro-root',
          baseDir,
          '--build-sha',
          base,
          '--over-install',
          candidate,
          '--over-install-build',
          'debug',
          '--over-install-sha',
          head,
        ]
      : ['--artifact', candidate, '--build-sha', head]),
  ])
}

function installedExpoVersion(cwd) {
  const localRequire = createRequire(path.join(cwd, 'apps/mobile/package.json'))
  return localRequire('expo/package.json').version
}

export function runIosTestStoreLeg(
  leg,
  device,
  { env = process.env, execute = runPlan, expoVersion = installedExpoVersion } = {}
) {
  const { baseDir, upgradeDir } = planInputs(env)
  const temp = path.dirname(upgradeDir)
  const journey = iosTestStoreCommand(leg, {
    device,
    out: path.join(temp, `ios-test-store-${leg}`, 'evidence'),
    secretsEnv: path.join(temp, 'test-store.env'),
    baseDir,
    upgradeDir,
    base: env.UPGRADE_BASE_SHA,
    head: env.UPGRADE_HEAD_SHA,
  })
  if (!/^58\./.test(expoVersion(root)))
    throw new Error('ios_test_store_candidate_sdk_58_required')
  if (leg === 'upgrade' && !/^57\./.test(expoVersion(baseDir)))
    throw new Error('ios_test_store_predecessor_sdk_57_required')
  requireOwnedStartupDevice(device, path.resolve(env.CC68_HARNESS_DIR ?? ''))
  return execute([journey], {
    cwd: root,
    env: {
      ...env,
      PATH: [path.join(os.homedir(), '.maestro/bin'), env.PATH].join(path.delimiter),
    },
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    process.exitCode = runIosTestStoreLeg(process.argv[2], process.argv[3])
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
