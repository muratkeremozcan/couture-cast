// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// What the Android build links, read the way it reads it. From SDK 55 the Expo Gradle settings
// plugin runs `expo-modules-autolinking resolve --platform android --json`, with every name in
// `expoAutolinking.exclude` passed as `--exclude`, and GeneratePackagesListTask writes
// ExpoModulesPackageList from that JSON: each project's `packages` (except the `expo` package's
// own) become the package list and each project's `modules` the module map. SDK 54's
// `generate-package-list` command is gone, so specs that ask what Android links use this.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

/** The package list and module map entries from a `resolve --json` result, as Gradle builds them. */
export function androidLinkedClasses(resolved) {
  const packages = []
  const modules = []
  for (const module of resolved.modules ?? []) {
    for (const project of module.projects ?? []) {
      if (module.packageName !== 'expo') packages.push(...(project.packages ?? []))
      modules.push(...(project.modules ?? []).map(({ classifier }) => classifier))
    }
  }
  return { packages, modules }
}

/**
 * Runs autolinking `resolve` for Android in `root` (an Expo app directory) with the excludes the
 * generated settings.gradle sets, and returns what the build links.
 */
export function resolveAndroidLinkedClasses(root, { exclude = [] } = {}) {
  const cli = createRequire(path.join(root, 'package.json')).resolve(
    'expo-modules-autolinking/bin/expo-modules-autolinking.js'
  )
  const result = spawnSync(
    process.execPath,
    [
      cli,
      'resolve',
      '--platform',
      'android',
      '--json',
      ...exclude.flatMap((name) => ['--exclude', name]),
    ],
    { cwd: root, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' }
  )
  if (result.status !== 0)
    throw new Error(`autolinking resolve exited ${result.status}: ${result.stderr}`)
  return androidLinkedClasses(JSON.parse(result.stdout))
}
