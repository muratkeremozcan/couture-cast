// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (spec-6-15 D4 "expo-router navigation import", T1 in
// backlog-coord/6.15c-test-plan.md): SDK 56 moves navigation to `expo-router/react-navigation`
// and the app drops `@react-navigation/native`; expo-router 56 builds on `standard-navigation`, so
// no `@react-navigation/*` package is installed at all. A leftover import then fails at build
// time, but a `vi.mock('@react-navigation/native', factory)` passes silently and a comment keeps
// pointing readers at a package that is gone. This source scan catches all three: no mobile
// source, test, mock, comment or config names `@react-navigation/`, and the mobile manifest
// declares no `@react-navigation/*` package.
import fs from 'node:fs'
import path from 'node:path'

export const MOBILE = 'apps/mobile'
// Every directory of ours that holds code or test code, and the root config files.
export const SOURCE_DIRS = [
  'app',
  'components',
  'src',
  'plugins',
  'modules',
  'targets',
  'maestro',
]
const SOURCE = /\.(c|m)?(j|t)sx?$|\.ya?ml$/
// Installed and generated output, never our source.
const SKIP = new Set(['node_modules', 'build', 'dist', '.expo'])
const NAME = '@react-navigation/'

/** The mobile files this scan reads: our source directories and the root config files. */
export function sourceFiles(base = MOBILE) {
  const found = []
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) walk(full)
      } else if (SOURCE.test(entry.name)) found.push(full)
    }
  }
  for (const dir of SOURCE_DIRS) walk(path.join(base, dir))
  for (const entry of fs.readdirSync(base, { withFileTypes: true }))
    if (entry.isFile() && SOURCE.test(entry.name)) found.push(path.join(base, entry.name))
  return found.sort()
}

/**
 * Every place that still names `@react-navigation/`.
 *
 * @param {Record<string, string>} files file path to text
 * @param {Record<string, any>} manifest the mobile package.json
 */
export function reactNavigationProblems(files, manifest) {
  const problems = []
  for (const [file, text] of Object.entries(files))
    text.split('\n').forEach((line, index) => {
      if (line.includes(NAME)) problems.push(`${file}:${index + 1}: ${line.trim()}`)
    })
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ])
    for (const name of Object.keys(manifest?.[field] ?? {}))
      if (name.startsWith(NAME)) problems.push(`${MOBILE}/package.json ${field}: ${name}`)
  return problems
}

export function readMobile(base = MOBILE) {
  const files = Object.fromEntries(
    sourceFiles(base).map((file) => [file, fs.readFileSync(file, 'utf8')])
  )
  const manifest = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'))
  return { files, manifest }
}
