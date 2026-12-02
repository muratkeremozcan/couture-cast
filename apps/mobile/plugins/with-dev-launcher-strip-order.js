// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b: expo-dev-launcher 55 adds NSLocalNetworkUsageDescription and the _expo._tcp
// Bonjour service so a Debug build finds Metro, and a "Strip Local Network Keys for Release"
// script phase that deletes them from non-Debug builds. That phase declares no input, so Xcode
// does not order it after ProcessInfoPlistFile: in ios-native run 46815842473 it ran 0.1 s
// before the Release Info.plist was written, stripped nothing, and both Release apps shipped
// the local network prompt. Declaring the processed Info.plist as its input makes Xcode run it
// after that file is produced and before code signing.
//
// The phase must also be the target's last one. Prebuild leaves it ahead of "Embed Watch
// Content" and "Copy Files", and the app's Info.plist is processed only after the watch app is
// embedded: with the input in place, ios-native run 46845227813 failed both iOS builds (Debug
// and Release, xcodebuild exit 65 with no failed command) on that cycle. The watch plugin adds
// its phases in its own Xcode project mod, so this runs as a finalized mod on the written
// project, after every other plugin.
const fs = require('node:fs')
const { IOSConfig, withFinalizedMod } = require('expo/config-plugins')
const xcode = require('xcode')

const STRIP_PHASE = '[Expo Dev Launcher] Strip Local Network Keys for Release'
const PROCESSED_INFO_PLIST = '"$(TARGET_BUILD_DIR)/$(INFOPLIST_PATH)"'

/**
 * Makes the app target's strip phase its last phase and orders it after the processed
 * Info.plist; throws without exactly one such phase.
 */
function orderStripAfterInfoPlist(project, targetName) {
  const targetKey = project.findTargetKey(targetName ?? '')
  if (!targetKey) throw new Error(`dev_launcher_strip_target_missing:${targetName}`)
  const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {}
  const target = project.pbxNativeTargetSection()[targetKey]
  const buildPhases = target.buildPhases ?? []
  const entries = buildPhases.filter((phase) => phase.comment === STRIP_PHASE)
  const strip = entries.length === 1 ? phases[entries[0].value] : undefined
  if (!strip) throw new Error(`dev_launcher_strip_phase_count:${entries.length}`)
  target.buildPhases = [
    ...buildPhases.filter((phase) => phase !== entries[0]),
    entries[0],
  ]
  const inputs = strip.inputPaths ?? []
  if (!inputs.includes(PROCESSED_INFO_PLIST))
    strip.inputPaths = [...inputs, PROCESSED_INFO_PLIST]
  return project
}

module.exports = (config) =>
  withFinalizedMod(config, [
    'ios',
    (mod) => {
      const file = IOSConfig.Paths.getPBXProjectPath(mod.modRequest.projectRoot)
      const project = xcode.project(file)
      project.parseSync()
      orderStripAfterInfoPlist(project, mod.modRequest.projectName)
      fs.writeFileSync(file, project.writeSync())
      return mod
    },
  ])
module.exports.orderStripAfterInfoPlist = orderStripAfterInfoPlist
module.exports.STRIP_PHASE = STRIP_PHASE
module.exports.PROCESSED_INFO_PLIST = PROCESSED_INFO_PLIST
