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
const { withXcodeProject } = require('expo/config-plugins')

const STRIP_PHASE = '[Expo Dev Launcher] Strip Local Network Keys for Release'
const PROCESSED_INFO_PLIST = '"$(TARGET_BUILD_DIR)/$(INFOPLIST_PATH)"'

/** Orders the app target's strip phase after its processed Info.plist; throws without one. */
function orderStripAfterInfoPlist(project, targetName) {
  const targetKey = project.findTargetKey(targetName ?? '')
  if (!targetKey) throw new Error(`dev_launcher_strip_target_missing:${targetName}`)
  const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {}
  const strips = (project.pbxNativeTargetSection()[targetKey].buildPhases ?? [])
    .filter((phase) => phase.comment === STRIP_PHASE)
    .map((phase) => phases[phase.value])
  if (strips.length !== 1 || !strips[0])
    throw new Error(`dev_launcher_strip_phase_count:${strips.length}`)
  const [strip] = strips
  const inputs = strip.inputPaths ?? []
  if (!inputs.includes(PROCESSED_INFO_PLIST))
    strip.inputPaths = [...inputs, PROCESSED_INFO_PLIST]
  return project
}

module.exports = (config) =>
  withXcodeProject(config, (mod) => {
    orderStripAfterInfoPlist(mod.modResults, mod.modRequest.projectName)
    return mod
  })
module.exports.orderStripAfterInfoPlist = orderStripAfterInfoPlist
module.exports.STRIP_PHASE = STRIP_PHASE
module.exports.PROCESSED_INFO_PLIST = PROCESSED_INFO_PLIST
