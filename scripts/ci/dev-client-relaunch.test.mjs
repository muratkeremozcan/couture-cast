// Learning path Step 118: GitHub Actions cache budget (carry items 3 and 6).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// Story CC-8.15. android-native run 46929123829 lost Test Store, network timeout and live font
// settings to two things:
//
// - The SDK 55 development client draws a floating "Tools" button. close-expo-go-sheet.yaml's
//   Tools branch matched it, tapped it and waited for Expo Go's "Toggle performance monitor",
//   which the development client menu does not have. The app now ships with the button off
//   (expo-dev-client `toolsButton: false`, read by expo-dev-launcher for both platforms).
// - A retry relaunches through relaunch-app.yaml and open-app.yaml, which open `${APP_URL}`. A
//   runner that passed no APP_URL opened an empty VIEW intent and the retry failed.
//
// This spec holds both: the plugin option and its wiring in the installed plugin, and that every
// runner of a flow that can reach maestro/subflows/open-app.yaml (relaunch-app.yaml included)
// hands Maestro a non-empty APP_URL.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

describe('the development client ships without its floating Tools button', () => {
  test('app.json configures expo-dev-client with toolsButton false', () => {
    const plugins = JSON.parse(read('apps/mobile/app.json')).expo.plugins
    const devClient = plugins.filter(
      (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === 'expo-dev-client'
    )
    assert.deepEqual(devClient, [['expo-dev-client', { toolsButton: false }]])
  })

  test('the installed plugin turns that option into the native setting on both platforms', () => {
    // expo-dev-client hands its props to expo-dev-launcher's plugin. A plugin upgrade that renames
    // the option would otherwise drop it without an error, and the button would come back.
    const passThrough = read('node_modules/expo-dev-client/plugin/build/withDevClient.js')
    assert.match(passThrough, /\(0, app_plugin_1\.default\)\(config, props\)/)
    const launcher = read(
      'node_modules/expo-dev-launcher/plugin/build/withDevLauncher.js'
    )
    assert.match(launcher, /props\.ios\?\.toolsButton \?\? props\.toolsButton/)
    assert.match(launcher, /props\.android\?\.toolsButton \?\? props\.toolsButton/)
    assert.equal(launcher.split("'EXDevMenuShowFloatingActionButton'").length - 1, 2)
  })
})

/** Source text with comment lines and trailing comments removed: `#` for shell, `//` and block comments for Node. */
function withoutComments(file, text) {
  if (file.endsWith('.sh'))
    return text
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n')
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n')
}

test('a comment that names APP_URL= is not a passed value', () => {
  const node =
    "// passes -e APP_URL=x\nconst args = ['-e', 'MAESTRO_APP_ID=x']\n/* APP_URL=y */"
  assert.doesNotMatch(withoutComments('runner.mjs', node), /APP_URL=/)
  assert.doesNotMatch(
    withoutComments('runner.sh', '  # -e APP_URL=x\nmaestro test'),
    /APP_URL=/
  )
  assert.match(
    withoutComments('runner.mjs', 'args.push(`APP_URL=${url}`) // x'),
    /APP_URL=\$\{url\}/
  )
})

describe('every runner of a flow that can reopen the app passes a non-empty APP_URL', () => {
  const SHARED_OPEN = 'maestro/subflows/open-app.yaml'
  /** The runner of each flow directory whose flows can reach the shared open-app subflow. */
  const RUNNERS = {
    maestro: 'scripts/run-maestro.mjs',
    'maestro/live-font': 'scripts/run-live-font-proof.mjs',
    'maestro/network-timeout': 'scripts/ci/android-network-timeout.sh',
    'maestro/story68': 'scripts/run-story68-native.mjs',
    'maestro/test-store': 'scripts/run-test-store-journey.mjs',
  }

  const flows = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const child = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(child)
      else if (entry.name.endsWith('.yaml')) flows.push(child)
    }
  }
  walk('maestro')
  const includes = new Map(
    flows.map((flow) => [
      flow,
      [...read(flow).matchAll(/(?:file:\s*|runFlow:\s*)([\w./-]+\.yaml)/g)].map((match) =>
        path.posix.normalize(path.posix.join(path.posix.dirname(flow), match[1]))
      ),
    ])
  )
  const reaches = (flow, seen = new Set()) => {
    if (flow === SHARED_OPEN) return true
    if (seen.has(flow)) return false
    seen.add(flow)
    return (includes.get(flow) ?? []).some((child) => reaches(child, seen))
  }
  const reaching = flows.filter(
    (flow) =>
      flow !== SHARED_OPEN && !flow.startsWith('maestro/subflows/') && reaches(flow)
  )

  test('the relaunch path still goes through the shared open-app subflow and APP_URL', () => {
    assert.ok(reaches('maestro/subflows/relaunch-app.yaml'))
    assert.match(read(SHARED_OPEN), /LINK: \$\{APP_URL\}/)
  })

  test('every flow directory that can reach it has a known runner', () => {
    const directories = [
      ...new Set(reaching.map((flow) => path.posix.dirname(flow))),
    ].sort()
    assert.deepEqual(directories, Object.keys(RUNNERS).sort())
  })

  for (const [directory, runner] of Object.entries(RUNNERS))
    test(`${runner} passes Maestro a non-empty APP_URL (${directory})`, () => {
      // Comments are dropped first, so a comment that mentions APP_URL= passes nothing
      // (8.15-review.md L3).
      const text = withoutComments(runner, read(runner))
      // `-e APP_URL=<value>` on the Maestro command line, in a shell script or a Node argument
      // list; the value may be an expression, never empty.
      const passed = [...text.matchAll(/APP_URL=([^\s'"`]?)/g)].filter(
        ([, first]) => first
      )
      assert.ok(passed.length > 0, `${runner} hands Maestro no APP_URL`)
      assert.doesNotMatch(
        text,
        /APP_URL=(?:''|""|``|\s)/,
        `${runner} passes an empty APP_URL`
      )
    })
})
