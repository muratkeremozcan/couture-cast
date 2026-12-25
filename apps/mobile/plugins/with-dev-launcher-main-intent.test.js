// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// The Story 6.5 Android lane proves the behaviour: its cold case taps a notification after the
// process died. This suite proves the other half, that a Release build cannot change: with the
// plugin, the generated Android project differs only inside development source sets.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const {
  assertCommand,
  createExpoPrebuildFixture,
  runExpoPrebuild,
} = require('./prebuild-test-helpers')
const { addProvider } = require('./with-dev-launcher-main-intent')

const PLUGIN = './plugins/with-dev-launcher-main-intent'
const DEBUG_MANIFEST = 'app/src/debug/AndroidManifest.xml'
const providerIn = (sourceSet) =>
  `app/src/${sourceSet}/java/com/couturecast/app/DevLauncherMainIntentProvider.java`

/** The android directory a prebuild generates, and each of its files with its SHA-256. */
function prebuild(t, { withPlugin }) {
  const root = createExpoPrebuildFixture(t, {
    prefix: `couture-dev-launcher-intent-${withPlugin ? 'on' : 'off'}-`,
  })
  const appJson = path.join(root, 'app.json')
  const app = JSON.parse(fs.readFileSync(appJson, 'utf8'))
  assert.ok(app.expo.plugins.includes(PLUGIN), 'app.json registers the plugin')
  if (!withPlugin) {
    app.expo.plugins = app.expo.plugins.filter((plugin) => plugin !== PLUGIN)
    fs.writeFileSync(appJson, JSON.stringify(app, null, 2))
  }
  assertCommand(runExpoPrebuild(root, { platform: 'android' }), 'Android prebuild failed')
  const android = path.join(root, 'android')
  const files = new Map(
    fs
      .readdirSync(android, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name)
        const digest = crypto
          .createHash('sha256')
          .update(fs.readFileSync(file))
          .digest('hex')
        return [path.relative(android, file), digest]
      })
  )
  return { android, files }
}

test(
  'the plugin changes development source sets and no input of a Release build',
  { timeout: 180_000 },
  (t) => {
    const control = prebuild(t, { withPlugin: false })
    const candidate = prebuild(t, { withPlugin: true })
    assert.ok(control.files.has('app/src/main/AndroidManifest.xml'))
    assert.ok(control.files.has('app/build.gradle'))
    const changed = [...new Set([...control.files.keys(), ...candidate.files.keys()])]
      .filter((file) => control.files.get(file) !== candidate.files.get(file))
      .sort()
    assert.deepEqual(changed, [
      DEBUG_MANIFEST,
      providerIn('debug'),
      providerIn('minifiedDebuggable'),
    ])

    const read = (file) => fs.readFileSync(path.join(candidate.android, file), 'utf8')
    assert.match(
      read(DEBUG_MANIFEST),
      /<application android:usesCleartextTraffic="true"[^>]*[^/]>\s*<provider\s+android:name="\.DevLauncherMainIntentProvider"\s+android:authorities="\$\{applicationId\}\.dev-launcher-main-intent"\s+android:exported="false" \/>\s*<\/application>/
    )
    for (const sourceSet of ['debug', 'minifiedDebuggable'])
      assert.match(
        read(providerIn(sourceSet)),
        /^package com\.couturecast\.app;[\s\S]*activity instanceof MainActivity && intent != null && intent\.getAction\(\) == null[\s\S]*setAction\(Intent\.ACTION_MAIN\)/
      )
  }
)

test('the manifest edit is idempotent and refuses a manifest without an application', () => {
  const once = addProvider('<manifest>\n    <application android:x="1" />\n</manifest>')
  assert.equal(once.match(/<provider/g).length, 1)
  assert.equal(addProvider(once), once)
  assert.throws(
    () => addProvider('<manifest />'),
    /dev_launcher_main_intent_debug_application_missing/
  )
})
