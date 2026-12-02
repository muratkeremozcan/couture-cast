// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c: expo-dev-launcher 56.0.29, the newest release on the sdk-56 tag, answers an Android
// icon launch (ACTION_MAIN) that has a recently opened app by loading DEV_CLIENT_DEFAULT_LAUNCHER_URL
// in place of that app's URL. The app sets no default URL, so loadApp("") throws and the dev client
// shows its launcher home: Story 6.5 run 46964193971 failed in open-app.yaml after a force-stop and
// an icon launch. 55.0.42 loaded lastOpenedApp.url, and so do 57.0.23 and 58.1.0; the patch
// (patches/expo-dev-launcher+56.0.29.patch, applied by patch-package on postinstall) backports
// their branch. iOS (EXDevLauncherController.m) still loads _lastOpenedAppUrl and needs no patch.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'

const root = new URL('../../', import.meta.url)
const read = (relative) => fs.readFileSync(new URL(relative, root), 'utf8')
const LAUNCHER = 'node_modules/expo-dev-launcher'
const PATCHED_VERSION = '56.0.29'
const PATCH = `patches/expo-dev-launcher+${PATCHED_VERSION}.patch`
const CONTROLLER =
  'android/src/debug/java/expo/modules/devlauncher/DevLauncherController.kt'

/** The ACTION_MAIN branch taken when a recently opened app exists, up to its `return true`. */
function lastBundleBranch(controller) {
  const start = controller.indexOf(
    'if (shouldTryToLaunchLastOpenedBundle && lastOpenedApp != null) {'
  )
  if (start < 0) return null
  const end = controller.indexOf('return true', start)
  return end < 0 ? null : controller.slice(start, end)
}

/** Why an icon launch with a recently opened app does not load that app's bundle. */
export function lastBundleProblems(controller) {
  const branch = lastBundleBranch(controller)
  if (branch === null) return ['the last-opened-bundle branch of handleIntent is missing']
  const problems = []
  if (!/loadApp\(lastOpenedApp\.url\.toUri\(\), activityToBeInvalidated\)/.test(branch))
    problems.push('the branch does not load lastOpenedApp.url')
  const beforeLoad = branch.slice(0, branch.indexOf('loadApp(lastOpenedApp'))
  if (/launchDefaultUrlOrNavigateToLauncher\(/.test(beforeLoad))
    problems.push('the branch opens the default launcher URL before the last opened app')
  if (!/catch \(\w+: Throwable\) \{[\s\S]*navigateToLauncher\(\)/.test(branch))
    problems.push('a failed load does not fall back to the launcher')
  if (
    !/catch \((\w+): Throwable\) \{[\s\S]*Log\.w\("DevLauncher", [^\n]*, \1\)/.test(
      branch
    )
  )
    problems.push('a failed load is not logged under the DevLauncher tag')
  return problems
}

describe('the expo-dev-launcher last opened bundle patch', () => {
  test(`the installed expo-dev-launcher is ${PATCHED_VERSION}, the version the patch is for`, () => {
    const { version } = JSON.parse(read(`${LAUNCHER}/package.json`))
    assert.equal(
      version,
      PATCHED_VERSION,
      `expo-dev-launcher moved to ${version}. If its handleIntent loads lastOpenedApp.url on an ` +
        `ACTION_MAIN launch (57.0.23 and 58.1.0 do), delete ${PATCH} and this test together. ` +
        'Otherwise rebase the patch onto that version, rename it, and update this pin.'
    )
  })

  test('the installed Android controller loads the last opened bundle on an icon launch', () => {
    assert.deepEqual(lastBundleProblems(read(`${LAUNCHER}/${CONTROLLER}`)), [])
  })

  test('the patch is named for that exact version and touches only the controller', () => {
    const touched = [...read(PATCH).matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(
      ([, file]) => file
    )
    assert.deepEqual(touched, [`${LAUNCHER}/${CONTROLLER}`])
    const launcherPatches = fs
      .readdirSync(new URL('patches/', root))
      .filter((name) => name.startsWith('expo-dev-launcher+'))
    assert.deepEqual(launcherPatches, [`expo-dev-launcher+${PATCHED_VERSION}.patch`])
  })

  test('the patch was made against the broken source: it removes the default URL launch', () => {
    const removed = read(PATCH)
      .split('\n')
      .filter((line) => line.startsWith('-') && !line.startsWith('---'))
      .join('\n')
    assert.match(
      removed,
      /launchDefaultUrlOrNavigateToLauncher\(coroutineScope, defaultLaunchUrl/
    )
  })

  // The checker itself: the unpatched 56.0.29 branch and a branch with no fallback are caught.
  test('the unpatched 56.0.29 branch is reported', () => {
    const unpatched = [
      'if (shouldTryToLaunchLastOpenedBundle && lastOpenedApp != null) {',
      '  pendingIntentExtras = intent.extras',
      '  launchDefaultUrlOrNavigateToLauncher(coroutineScope, defaultLaunchUrl, activityToBeInvalidated)',
      '  return true',
      '}',
    ].join('\n')
    assert.deepEqual(lastBundleProblems(unpatched), [
      'the branch does not load lastOpenedApp.url',
      'the branch opens the default launcher URL before the last opened app',
      'a failed load does not fall back to the launcher',
      'a failed load is not logged under the DevLauncher tag',
    ])
    assert.deepEqual(lastBundleProblems('class DevLauncherController {}'), [
      'the last-opened-bundle branch of handleIntent is missing',
    ])
  })

  test('a load with no launcher fallback is reported', () => {
    const noFallback = [
      'if (shouldTryToLaunchLastOpenedBundle && lastOpenedApp != null) {',
      '  coroutineScope.launch {',
      '    loadApp(lastOpenedApp.url.toUri(), activityToBeInvalidated)',
      '  }',
      '  return true',
      '}',
    ].join('\n')
    assert.deepEqual(lastBundleProblems(noFallback), [
      'a failed load does not fall back to the launcher',
      'a failed load is not logged under the DevLauncher tag',
    ])
  })

  // Story 6.15c: the swallowed failure is what a cold notification tap needs to explain itself.
  test('a fallback that swallows the failure without logging it is reported', () => {
    const silent = [
      'if (shouldTryToLaunchLastOpenedBundle && lastOpenedApp != null) {',
      '  coroutineScope.launch {',
      '    try {',
      '      loadApp(lastOpenedApp.url.toUri(), activityToBeInvalidated)',
      '    } catch (_: Throwable) {',
      '      navigateToLauncher()',
      '    }',
      '  }',
      '  return true',
      '}',
    ].join('\n')
    assert.deepEqual(lastBundleProblems(silent), [
      'a failed load is not logged under the DevLauncher tag',
    ])
  })
})
