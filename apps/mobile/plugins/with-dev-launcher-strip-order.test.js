// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
// The prebuild check lives in with-share-card-permissions.test.js; this pins the plugin's edges.
const assert = require('node:assert/strict')
const test = require('node:test')
const {
  orderStripAfterInfoPlist,
  STRIP_PHASE,
  PROCESSED_INFO_PLIST,
} = require('./with-dev-launcher-strip-order')

const project = (phaseNames, inputPaths) => {
  const scripts = {}
  const buildPhases = phaseNames.map((name, index) => {
    scripts[`P${index}`] = { name: `"${name}"`, inputPaths: inputPaths?.slice() }
    return { value: `P${index}`, comment: name }
  })
  const section = { T: { buildPhases } }
  return {
    hash: { project: { objects: { PBXShellScriptBuildPhase: scripts } } },
    findTargetKey: (name) => (name === 'CoutureCast' ? 'T' : null),
    pbxNativeTargetSection: () => section,
  }
}
const stripOf = (result) =>
  Object.values(result.hash.project.objects.PBXShellScriptBuildPhase).find(
    ({ name }) => name === `"${STRIP_PHASE}"`
  )
const phaseOrder = (result) =>
  result.pbxNativeTargetSection().T.buildPhases.map(({ comment }) => comment)

test('the strip phase gets the processed Info.plist as its one added input', () => {
  for (const inputs of [undefined, [], ['"$(SRCROOT)/other"']]) {
    const result = orderStripAfterInfoPlist(
      project(['Bundle React Native code and images', STRIP_PHASE], inputs),
      'CoutureCast'
    )
    assert.deepEqual(stripOf(result).inputPaths, [
      ...(inputs ?? []),
      PROCESSED_INFO_PLIST,
    ])
  }
})

// ios-native run 46845227813: ahead of Embed Watch Content the input made a cycle, because the
// app's Info.plist is processed after the watch app is embedded.
test('the strip phase becomes the target last phase, the others keep their order', () => {
  const result = orderStripAfterInfoPlist(
    project([
      'Resources',
      '[CP] Copy Pods Resources',
      STRIP_PHASE,
      'Embed Watch Content',
      'Copy Files',
    ]),
    'CoutureCast'
  )
  assert.deepEqual(phaseOrder(result), [
    'Resources',
    '[CP] Copy Pods Resources',
    'Embed Watch Content',
    'Copy Files',
    STRIP_PHASE,
  ])
})

test('a second run adds nothing', () => {
  const once = orderStripAfterInfoPlist(project([STRIP_PHASE]), 'CoutureCast')
  const twice = orderStripAfterInfoPlist(once, 'CoutureCast')
  assert.deepEqual(stripOf(twice).inputPaths, [PROCESSED_INFO_PLIST])
  assert.deepEqual(phaseOrder(twice), [STRIP_PHASE])
})

test('a missing target, a missing phase or a duplicated phase stops the prebuild', () => {
  assert.throws(
    () => orderStripAfterInfoPlist(project([STRIP_PHASE]), 'Other'),
    /dev_launcher_strip_target_missing:Other/
  )
  assert.throws(
    () =>
      orderStripAfterInfoPlist(
        project(['Bundle React Native code and images']),
        'CoutureCast'
      ),
    /dev_launcher_strip_phase_count:0/
  )
  assert.throws(
    () => orderStripAfterInfoPlist(project([STRIP_PHASE, STRIP_PHASE]), 'CoutureCast'),
    /dev_launcher_strip_phase_count:2/
  )
})
