// Story 6.5 owner: Xcode 27 rejects transitive pod deployment targets below supported iOS.
const { withPodfile } = require('expo/config-plugins')
const marker = '# CoutureCast supported iOS pod targets'
// The hook this plugin wrote before, with any floor. A non-clean prebuild over an existing ios/
// folder keeps the old Podfile, so the hook is removed and written again: an earlier floor (15.1
// before SDK 56) never survives, and a second run leaves the Podfile unchanged.
const existingHook = new RegExp(
  `\\n[ \\t]*${marker}\\n[ \\t]*installer\\.pods_project\\.targets\\.each do \\|target\\|\\n[\\s\\S]*?\\n    end(?=\\n)`
)
module.exports = (config) =>
  withPodfile(config, (mod) => {
    mod.modResults.contents = mod.modResults.contents.replace(existingHook, '')
    const anchor = /(:ccache_enabled => ccache_enabled\?\(podfile_properties\),\s*\))/
    if (!anchor.test(mod.modResults.contents))
      throw new Error('React Native Podfile post-install anchor changed')
    mod.modResults.contents = mod.modResults.contents.replace(
      anchor,
      `$1
    ${marker}
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |configuration|
        current = configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current && current.match?(/\\A\\d+(?:\\.\\d+)*\\z/) && Gem::Version.new(current) < Gem::Version.new('16.4')
          configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '16.4'
        end
      end
    end`
    )
    return mod
  })
