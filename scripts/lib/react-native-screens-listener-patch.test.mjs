// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b (coordinator decision A): react-native-screens 4.23.0, the version SDK 55 pins,
// creates its RNSScreenRemovalListener lazily without a lock and captures `this` in its callback.
// Two threads enter NativeProxy::nativeAddMutationsListener on a cold launch, the racing
// shared_ptr writes tear, and the next MountingCoordinator::pullTransaction calls through a freed
// delegate: the SIGSEGV that closed the Android Google sign-in app in run 46815846004. Upstream
// fixed it in PR 4413 (first release 4.28.0, which needs React Native 0.84); the v4 backport
// (PR 4637) is applied by patch-package on postinstall. This suite pins that the installed native
// source carries the fix, and tells the next SDK step what to do with the patch.
//
// Story 6.15c (Dev Note, decision 2): SDK 56 pins react-native-screens ~4.26.0, and 4.26.2 still
// creates the listener lazily, so the backport is rebased onto 4.26.2 and the patch renamed.
// 4.28.0 would carry the fix but sits outside the SDK's pin (spec-6-15 D2).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'

const root = new URL('../../', import.meta.url)
const read = (relative) => fs.readFileSync(new URL(relative, root), 'utf8')
const SCREENS = 'node_modules/react-native-screens'
const PATCHED_VERSION = '4.26.2'
const PATCH = `patches/react-native-screens+${PATCHED_VERSION}.patch`
const PATCHED_FILES = [
  'android/src/main/cpp/NativeProxy.cpp',
  'android/src/main/cpp/NativeProxy.h',
  'cpp/RNSScreenRemovalListener.cpp',
  'cpp/RNSScreenRemovalListener.h',
]

/** Why the given react-native-screens native sources still carry the listener race. */
export function listenerRaceProblems({ proxy, proxyHeader, listenerHeader, listener }) {
  const problems = []
  if (/screenRemovalListener_/.test(proxyHeader) || /screenRemovalListener_/.test(proxy))
    problems.push('NativeProxy still owns a lazily created screenRemovalListener_')
  if (!/static const std::shared_ptr<RNSScreenRemovalListener> instance/.test(proxy))
    problems.push('the removal listener is not one process-lifetime static instance')
  if (/RNSScreenRemovalListener>\(\[this\]/.test(proxy))
    problems.push('the removal callback still captures this')
  if (!/setListener\(\[javaPart = javaPart_\]/.test(proxy))
    problems.push('the removal callback does not capture a copy of the global ref')
  if (
    !/std::lock_guard<std::mutex> lock\(installMutex_\);[\s\S]*clearListener/.test(proxy)
  )
    problems.push('invalidateNative does not disarm the listener under installMutex_')
  if (
    !/uint64_t setListener\(/.test(listenerHeader) ||
    !/void clearListener\(/.test(listenerHeader)
  )
    problems.push(
      'RNSScreenRemovalListener has no token-owned setListener and clearListener'
    )
  if (!/mutable std::mutex listenerMutex_;/.test(listenerHeader))
    problems.push('RNSScreenRemovalListener does not guard its callback with a mutex')
  if (!/if \(!listener\) \{[\s\S]*return MountingTransaction\{/.test(listener))
    problems.push('a disarmed listener does not pass the transaction through')
  return problems
}

const installedSources = () => ({
  proxy: read(`${SCREENS}/${PATCHED_FILES[0]}`),
  proxyHeader: read(`${SCREENS}/${PATCHED_FILES[1]}`),
  listener: read(`${SCREENS}/${PATCHED_FILES[2]}`),
  listenerHeader: read(`${SCREENS}/${PATCHED_FILES[3]}`),
})

describe('the react-native-screens removal listener patch', () => {
  test(`the installed react-native-screens is ${PATCHED_VERSION}, the version the patch is for`, () => {
    const { version } = JSON.parse(read(`${SCREENS}/package.json`))
    assert.equal(
      version,
      PATCHED_VERSION,
      `react-native-screens moved to ${version}. At 4.28.0 or later the upstream fix (PR 4413) ` +
        `ships in the package: delete ${PATCH}, this test and the patch-package postinstall ` +
        'together. Below 4.28.0, rebase the v4 backport (PR 4637) onto that version, rename the ' +
        'patch to it, and update this pin.'
    )
  })

  test('the installed native source carries the upstream fix', () => {
    assert.deepEqual(listenerRaceProblems(installedSources()), [])
  })

  test('the patch is named for that exact version and touches only the four listener files', () => {
    const patch = read(PATCH)
    const touched = [...patch.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(
      ([, file]) => file
    )
    assert.deepEqual(
      touched,
      PATCHED_FILES.map((file) => `${SCREENS}/${file}`)
    )
    const screensPatches = fs
      .readdirSync(new URL('patches/', root))
      .filter((name) => name.startsWith('react-native-screens+'))
    assert.deepEqual(screensPatches, [`react-native-screens+${PATCHED_VERSION}.patch`])
  })

  test('every install applies the patch and fails on a version mismatch or a failed apply', () => {
    const manifest = JSON.parse(read('package.json'))
    assert.equal(
      manifest.scripts.postinstall,
      'patch-package --error-on-fail --error-on-warn'
    )
    assert.match(manifest.devDependencies['patch-package'] ?? '', /^\d+\.\d+\.\d+$/)
  })

  test('the restored dependency tree is keyed by the patches too', () => {
    const action = read('.github/actions/node-dependencies/action.yml')
    const keys = action.match(/hashFiles\([^)]*\)/g) ?? []
    assert.ok(keys.length > 0)
    for (const key of keys) assert.match(key, /'patches\/\*\*'/)
  })

  test('the next SDK step is told to revisit the patch', () => {
    const epics = read('_bmad-output/planning-artifacts/epics.md')
    const start = epics.indexOf('**Story CC-6.15d:')
    const end = epics.indexOf('**Story CC-6.15e:')
    assert.ok(start >= 0 && end > start, 'CC-6.15d story not found before CC-6.15e')
    assert.ok(epics.slice(start, end).includes(PATCH), `CC-6.15d must name ${PATCH}`)
  })

  test('the patch was made against the racy source: it removes the lazy member and the this capture', () => {
    const removed = read(PATCH)
      .split('\n')
      .filter((line) => line.startsWith('-') && !line.startsWith('---'))
      .join('\n')
    assert.match(removed, /screenRemovalListener_/)
    assert.match(removed, /RNSScreenRemovalListener>\(\[this\]/)
  })

  // The checker itself: the unpatched 4.23.0 shape (lazy member, `this` capture) is caught.
  test('the unpatched 4.23.0 listener is reported', () => {
    const problems = listenerRaceProblems({
      proxy:
        'if (!screenRemovalListener_) {\n screenRemovalListener_ =\n' +
        ' std::make_shared<RNSScreenRemovalListener>([this](int tag) {',
      proxyHeader: 'std::shared_ptr<RNSScreenRemovalListener> screenRemovalListener_;',
      listener: 'listenerFunction_(mutation.oldChildShadowView.tag);',
      listenerHeader: 'std::function<void(int)> listenerFunction_;',
    })
    assert.equal(problems.length, 8)
  })
})
