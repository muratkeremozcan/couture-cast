// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (spec-6-15 D4 "Minimum iOS 16.4", CX-08, T2 in backlog-coord/6.15c-test-plan.md):
// SDK 56 raises the iOS minimum to 16.4. Every iOS floor we own moves with it: each local module's
// podspec (all of them, found by glob, so a new module cannot keep 15.1), the Swift package each
// module tests its source with, and the floor the Podfile post-install hook gives transitive pods.
// The watch app and watch widget keep their own watchOS 9.0 floor (`plugins/with-watchos.js`);
// the iOS floor never raises it. The generated app, widget and watch targets are checked on a
// real prebuild in plugins/with-widgets.test.js and plugins/with-watchos.test.js.
import fs from 'node:fs'
import path from 'node:path'

export const IOS_FLOOR = '16.4'
export const WATCHOS_FLOOR = '9.0'
export const MOBILE = 'apps/mobile'
export const POD_FLOOR_PLUGIN = `${MOBILE}/plugins/with-supported-ios-target.js`
export const WATCH_PLUGIN = `${MOBILE}/plugins/with-watchos.js`

/** Every local module's podspec and Swift package, by glob. */
export function moduleManifests(base = MOBILE) {
  const modules = path.join(base, 'modules')
  const found = { podspecs: [], packages: [] }
  for (const name of fs.readdirSync(modules).sort()) {
    const ios = path.join(modules, name, 'ios')
    if (!fs.existsSync(ios)) continue
    for (const file of fs.readdirSync(ios).sort()) {
      if (file.endsWith('.podspec')) found.podspecs.push(path.join(ios, file))
      if (file === 'Package.swift') found.packages.push(path.join(ios, file))
    }
  }
  return found
}

/** The iOS versions a podspec's `s.platforms` names. */
export function podspecIos(text) {
  const platforms = /\bs\.platforms\s*=\s*\{([^}]*)\}/.exec(text)
  if (!platforms) return []
  return [...platforms[1].matchAll(/:ios\s*=>\s*['"]([^'"]+)['"]/g)].map(
    (match) => match[1]
  )
}

/** The iOS versions a Swift package's `platforms:` names: `.iOS(.v16)` or `.iOS("16.4")`. */
export function packageIos(text) {
  return [...text.matchAll(/\.iOS\(\s*(?:\.v(\d+)(?:_(\d+))?|"([^"]+)")\s*\)/g)].map(
    ([, major, minor, quoted]) => quoted ?? (minor ? `${major}.${minor}` : major)
  )
}

/** The floor the Podfile hook lifts pods to: the comparison and the value it writes. */
export function podFloor(text) {
  const compared = [...text.matchAll(/Gem::Version\.new\('([^']+)'\)/g)].map((m) => m[1])
  const written = [
    ...text.matchAll(/\['IPHONEOS_DEPLOYMENT_TARGET'\]\s*=\s*'([^']+)'/g),
  ].map((m) => m[1])
  return { compared, written }
}

/**
 * Why an iOS or watchOS floor we own is wrong.
 *
 * @param {{ podspecs: Record<string,string>, packages: Record<string,string>, podPlugin: string,
 *   watchPlugin: string }} sources file path to text
 */
export function floorProblems({ podspecs, packages, podPlugin, watchPlugin }) {
  const problems = []
  if (Object.keys(podspecs).length === 0) problems.push('no local module podspec found')
  for (const [file, text] of Object.entries(podspecs)) {
    const ios = podspecIos(text)
    if (ios.length !== 1 || ios[0] !== IOS_FLOOR)
      problems.push(
        `${file}: s.platforms iOS ${JSON.stringify(ios)}, expected ${IOS_FLOOR}`
      )
  }
  for (const [file, text] of Object.entries(packages)) {
    const ios = packageIos(text)
    // `.v16` is 16.0, below the floor; the package must name 16.4 itself.
    if (ios.length !== 1 || ios[0] !== IOS_FLOOR)
      problems.push(
        `${file}: platforms .iOS ${JSON.stringify(ios)}, expected .iOS("${IOS_FLOOR}")`
      )
  }
  const { compared, written } = podFloor(podPlugin)
  if (
    compared.length !== 1 ||
    compared[0] !== IOS_FLOOR ||
    written.length !== 1 ||
    written[0] !== IOS_FLOOR
  )
    problems.push(
      `${POD_FLOOR_PLUGIN}: pods are lifted below ${JSON.stringify(compared)} to ${JSON.stringify(written)}, expected ${IOS_FLOOR}`
    )
  const watch = [
    ...watchPlugin.matchAll(
      /`\$\{watch(?:App|Widget)Name\}\/\$\{watch(?:App|Widget)Name\}\.entitlements`,\s*'([^']+)',\s*'watchos'/g
    ),
  ].map((m) => m[1])
  if (watch.length !== 2 || watch.some((version) => version !== WATCHOS_FLOOR))
    problems.push(
      `${WATCH_PLUGIN}: watch app and watch widget floors ${JSON.stringify(watch)}, expected ${WATCHOS_FLOOR} for both`
    )
  return problems
}

export function readFloors(base = MOBILE) {
  const read = (file) => fs.readFileSync(file, 'utf8')
  const { podspecs, packages } = moduleManifests(base)
  return {
    podspecs: Object.fromEntries(podspecs.map((file) => [file, read(file)])),
    packages: Object.fromEntries(packages.map((file) => [file, read(file)])),
    podPlugin: read(POD_FLOOR_PLUGIN),
    watchPlugin: read(WATCH_PLUGIN),
  }
}
