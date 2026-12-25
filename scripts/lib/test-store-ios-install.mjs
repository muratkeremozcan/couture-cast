// D15 uses signed Debug simulator apps and an owned simulator. Record release-neutral install
// receipts without including the runner's container paths in public evidence.
import fs from 'node:fs'
import path from 'node:path'
import { readInfoPlist } from '../ci/ios-release-local-network.mjs'
import { iosContainerFate } from './ios-container-marker.mjs'
import { JourneyError } from './test-store-journey.mjs'
import { artifactSha256 } from './test-store-runner.mjs'

export function iosDebugAppIdentity(app, { appId, run, plist = readInfoPlist }) {
  const info = plist(app)
  const executable = info?.CFBundleExecutable
  const devClientScheme = info?.CFBundleURLTypes?.some((entry) =>
    entry.CFBundleURLSchemes?.includes('mobile')
  )
  if (
    info?.CFBundleIdentifier !== appId ||
    !info.CFBundleSupportedPlatforms?.includes('iPhoneSimulator') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(executable ?? '') ||
    !fs.statSync(path.join(app, executable), { throwIfNoEntry: false })?.isFile() ||
    fs.existsSync(path.join(app, 'main.jsbundle')) ||
    !devClientScheme
  )
    throw new JourneyError('test_store_ios_debug_app_required')
  run('codesign', ['--verify', '--strict', app])
  const signature = run('codesign', ['--display', '--verbose=4', app], {
    includeStderr: true,
  })
  if (
    !/^Signature=adhoc$/m.test(signature) ||
    !/^TeamIdentifier=not set$/m.test(signature)
  )
    throw new JourneyError('test_store_ios_debug_ad_hoc_required')
  return { appId, sha256: artifactSha256(app), signing: 'simulator-ad-hoc' }
}

export function assertIosInstalledApp(expected, installed) {
  if (
    expected.appId !== installed.appId ||
    expected.sha256 !== installed.sha256 ||
    expected.signing !== installed.signing
  )
    throw new JourneyError('test_store_ios_installed_app_mismatch')
  return {
    appId: installed.appId,
    artifactSha256: expected.sha256,
    installedSha256: installed.sha256,
    signedSimulatorApp: true,
    signing: installed.signing,
  }
}

/**
 * The marked data (ios-container-marker.mjs) after an over-install ('retained') or after an
 * uninstall and reinstall ('replaced'); anything else fails the step. Returns no path.
 */
export function assertIosTestStoreContainer(marked, after, expected) {
  const { fate, moved } = iosContainerFate(marked, after)
  if (fate !== expected)
    throw new JourneyError(`test_store_ios_container_not_${expected}`, fate)
  return { dataContainer: fate, dataContainerMoved: moved }
}
