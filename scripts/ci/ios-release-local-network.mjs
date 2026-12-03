// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b decision 6, review finding 3: on SDK 55 expo-dev-launcher writes
// NSLocalNetworkUsageDescription and NSBonjourServices (_expo._tcp) into the generated Info.plist,
// so a Debug build finds Metro, and its "Strip Local Network Keys for Release" build phase deletes
// them from every other configuration. The plugin test (with-share-card-permissions.test.js) sees
// the phase on the app target; only the built product shows it ran after the plist was processed
// and the deletion worked. ios-native-jobs.yml runs this on each Release app it builds:
//
//   node scripts/ci/ios-release-local-network.mjs <path/to/App.app>
//
// It exits nonzero when either key is in the app's Info.plist, or when the plist cannot be read.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const LOCAL_NETWORK_KEYS = Object.freeze([
  'NSLocalNetworkUsageDescription',
  'NSBonjourServices',
])

/** The local network keys `plist` (the Info.plist as JSON) carries. */
export function localNetworkKeys(plist) {
  if (!plist || typeof plist !== 'object' || Array.isArray(plist))
    throw new Error('ios_release_plist_unreadable:not_a_dictionary')
  return LOCAL_NETWORK_KEYS.filter((key) => Object.hasOwn(plist, key))
}

/** The app's Info.plist as JSON, through plutil; any failure throws. */
function readPlist(binary, args) {
  return spawnSync(binary, args, {
    encoding: 'utf8',
    timeout: 60_000,
    killSignal: 'SIGKILL',
  })
}

export function readInfoPlist(app, spawn = readPlist) {
  const file = path.join(app, 'Info.plist')
  const result = spawn('plutil', ['-convert', 'json', '-o', '-', file])
  if (result.error || result.status !== 0)
    throw new Error(
      `ios_release_plist_unreadable:${result.error?.code ?? `exit_${result.status}`}:${file}`
    )
  try {
    return JSON.parse(result.stdout)
  } catch {
    throw new Error(`ios_release_plist_unreadable:no_json:${file}`)
  }
}

/** The CLI body: 0 when the Release app carries neither key, else 1 with each key named. */
export function main(args, { spawn = readPlist, log = console } = {}) {
  const [app] = args
  if (!app || args.length !== 1) {
    log.error('usage: ios-release-local-network.mjs <path/to/App.app>')
    return 2
  }
  const found = localNetworkKeys(readInfoPlist(app, spawn))
  for (const key of found)
    log.error(`::error::the Release app ${app} still carries ${key}`)
  if (found.length) return 1
  log.log(`The Release app ${app} carries no local network keys.`)
  return 0
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
