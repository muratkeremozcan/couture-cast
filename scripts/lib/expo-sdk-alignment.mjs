// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC1 and spec-6-15 D2: every module the installed Expo SDK lists in its
// bundledNativeModules.json is declared in apps/mobile with exactly the SDK's specifier (what
// `expo install --fix` writes) and installed at a version inside it. `babel-preset-expo` is not
// in that list, so it is held to the installed `expo` major instead. `expo` and `react-native`
// must be stable releases (F-00q). Every dependency of the installed `expo` must resolve from
// apps/mobile inside its range, so app code, Metro and hoisted Expo modules reach it: one
// lockfile regeneration dropped `expo-modules-core`, another left `expo-asset` only under
// `expo/node_modules`, where the hoisted `expo-font` that imports it cannot see it.
// `expo-doctor` checks the versions too, but it calls the network and runs in no workflow; this
// runs in the node-test gate on every PR. Returns the problems found; empty means aligned.
// CC-6.15d requires the upstream screens listener fix. SDK 57's 4.26 catalog entry has
// one exact override until the catalog advances.
import fs from 'node:fs'
import path from 'node:path'

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/
const SPECIFIER = /^([~^]?)(\d+)\.(\d+)\.(\d+)$/

const parse = (version) =>
  STABLE.exec(version ?? '')
    ?.slice(1)
    .map(Number) ?? null
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/**
 * Whether `version` satisfies `specifier`, for the three forms Expo's list uses (exact, `~`,
 * `^`). A prerelease or any other form never satisfies; `null` means the specifier is unknown.
 */
export function satisfies(version, specifier) {
  const match = SPECIFIER.exec(specifier ?? '')
  if (!match) return null
  const [operator, ...floorParts] = match.slice(1)
  const floor = floorParts.map(Number)
  const actual = parse(version)
  if (!actual || compare(actual, floor) < 0) return false
  if (operator === '') return compare(actual, floor) === 0
  if (operator === '~') return actual[0] === floor[0] && actual[1] === floor[1]
  // caret: the leftmost nonzero part stays fixed
  if (floor[0] > 0) return actual[0] === floor[0]
  if (floor[1] > 0) return actual[0] === 0 && actual[1] === floor[1]
  return compare(actual, floor) === 0
}

const major = (version) => parse(version)?.[0] ?? null

/**
 * @param {{
 *   manifest: { dependencies?: Record<string, string>, devDependencies?: Record<string, string> },
 *   bundled: Record<string, string>,
 *   installed: Record<string, string | undefined>,
 *   expoDependencies?: Record<string, { range: string, installed: string | undefined }>,
 * }} input  `installed` maps a package name to the version resolved from apps/mobile;
 *   `expoDependencies` maps each dependency of the installed expo to its range and the version
 *   resolved from apps/mobile.
 */
export function expoSdkAlignmentProblems({
  manifest,
  bundled,
  installed,
  expoDependencies = {},
}) {
  const declared = { ...manifest.dependencies, ...manifest.devDependencies }
  if (!declared.expo) return ['apps/mobile does not declare expo']
  return [
    ...expoProblems(declared, installed.expo),
    ...sdkModuleProblems(declared, bundled, installed),
    ...stableReactNativeProblems(declared, installed),
    ...babelPresetProblems(declared, installed),
    ...expoDependencyProblems(expoDependencies),
  ]
}

const sdkLabel = (expo) => `SDK ${/^(\d+)\./.exec(expo ?? '')?.[1] ?? '?'}`

function expoProblems(declared, expo) {
  if (!parse(expo)) return [`installed expo ${expo} is not a stable release`]
  if (satisfies(expo, declared.expo) !== true)
    return [`installed expo ${expo} is outside the declared ${declared.expo}`]
  return []
}

function sdkModuleProblems(declared, bundled, installed) {
  const sdk = sdkLabel(installed.expo)
  const problems = []
  for (const name of Object.keys(declared).sort()) {
    const pinned = bundled[name]
    if (pinned === undefined) continue
    const listenerFix =
      name === 'react-native-screens' &&
      major(installed.expo) === 57 &&
      pinned === '~4.26.0'
    const expected = listenerFix ? '4.28.0' : pinned
    const authority = listenerFix ? 'the CC-6.15d listener fix' : sdk
    const policy = listenerFix ? 'requires' : 'names'
    if (declared[name] !== expected)
      problems.push(
        `${name} declares ${declared[name]}; ${authority} ${policy} ${expected}`
      )
    const version = installed[name]
    if (version === undefined) problems.push(`${name} is not installed`)
    else if (satisfies(version, expected) !== true)
      problems.push(`${name} installed ${version} is outside ${authority} ${expected}`)
  }
  return problems
}

function stableReactNativeProblems(declared, installed) {
  if (declared['react-native'] === undefined || parse(installed['react-native']))
    return []
  return [`installed react-native ${installed['react-native']} is not a stable release`]
}

function babelPresetProblems(declared, installed) {
  if (declared['babel-preset-expo'] === undefined) return []
  const expo = installed.expo
  return [
    ['declares', declared['babel-preset-expo'].replace(/^[~^]/, '')],
    ['installed', installed['babel-preset-expo']],
  ]
    .filter(([, version]) => major(version) !== major(expo))
    .map(([where, version]) => `babel-preset-expo ${where} ${version}; expo is ${expo}`)
}

function expoDependencyProblems(expoDependencies) {
  const problems = []
  for (const [name, { range, installed }] of Object.entries(expoDependencies).sort())
    if (installed === undefined)
      problems.push(`${name}, a dependency of expo, does not resolve from apps/mobile`)
    else if (satisfies(installed, range) === false)
      problems.push(`${name} installed ${installed} is outside expo's ${range}`)
  return problems
}

/** The directory Node resolves `name` to from `fromDir`, walking up node_modules. */
function packageDir(name, fromDir) {
  for (let dir = path.resolve(fromDir); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate
    if (path.dirname(dir) === dir) return undefined
  }
}

/** The version of `name` installed for `fromDir`, or undefined when none resolves. */
export function installedVersion(name, fromDir) {
  const dir = packageDir(name, fromDir)
  return (
    dir && JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version
  )
}

/** Reads apps/mobile and its installed Expo SDK from a repository root. */
export function repositoryAlignmentInput(root) {
  const mobile = path.join(root, 'apps/mobile')
  const manifest = JSON.parse(fs.readFileSync(path.join(mobile, 'package.json'), 'utf8'))
  const expoDir = packageDir('expo', mobile)
  if (!expoDir) throw new Error('expo is not installed for apps/mobile')
  const bundled = JSON.parse(
    fs.readFileSync(path.join(expoDir, 'bundledNativeModules.json'), 'utf8')
  )
  const names = new Set([
    'expo',
    'react-native',
    'babel-preset-expo',
    ...Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }),
  ])
  const installed = Object.fromEntries(
    [...names].map((name) => [name, installedVersion(name, mobile)])
  )
  const expoManifest = JSON.parse(
    fs.readFileSync(path.join(expoDir, 'package.json'), 'utf8')
  )
  const expoDependencies = Object.fromEntries(
    Object.entries(expoManifest.dependencies ?? {}).map(([name, range]) => [
      name,
      { range, installed: installedVersion(name, mobile) },
    ])
  )
  return { manifest, bundled, installed, expoDependencies }
}
