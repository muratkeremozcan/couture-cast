#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: SDK 56 installs expo/fetch as React Native's global fetch. Its responses
// implement the Response members without being instances of the global Response class, so a class
// check on a fetch object is false on a device and true under every spec that answers with a
// WHATWG Response. A new Google account's 401 read as "unavailable" this way (android-native run
// 46996907526). This guard fails on any such check in code the app ships: apps/mobile and the
// workspace packages it imports, specs excluded. Use isHttpResponse / errorResponse from
// @couture/api-client for a response.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { MOBILE, sourceFiles } from './no-react-navigation.mjs'

export const FETCH_CLASSES = [
  'Response',
  'Request',
  'Headers',
  'Blob',
  'FormData',
  'File',
]
// Workspace packages apps/mobile imports, as shipped source.
export const PACKAGE_SOURCES = ['packages/api-client/src', 'packages/utils/src']
// packages/api-client/src/generated is written by the OpenAPI generator, which owns it. Its
// isBlob/isFormData checks test request bodies the app builds itself with the same globals, never
// a fetch answer, so they stay.
export const GENERATED = 'packages/api-client/src/generated/'
const SPEC = /\.(test|spec)\.[cm]?[jt]sx?$|\/(testing|test-utils|__tests__)\//

const classes = FETCH_CLASSES.join('|')
const CHECK = new RegExp(
  `\\binstanceof\\s+(?:globalThis\\.)?(${classes})\\b|\\bglobalThis\\.(${classes})\\s*\\.\\s*prototype\\.isPrototypeOf\\b`
)

/**
 * Every class check on a fetch object in shipped code.
 *
 * @param {Record<string, string>} files path to text
 */
export function fetchClassCheckProblems(files) {
  const problems = []
  for (const [file, text] of Object.entries(files)) {
    if (SPEC.test(file) || file.includes(GENERATED)) continue
    text.split('\n').forEach((line, index) => {
      if (/^\s*(?:\/\/|\*)/.test(line)) return
      const match = CHECK.exec(line)
      if (match)
        problems.push(
          `${file}:${index + 1}: checks ${match[1] ?? match[2]} by class, which expo/fetch objects fail on SDK 56: ${line.trim()}`
        )
    })
  }
  return problems
}

function walk(dir, found = []) {
  if (!fs.existsSync(dir)) return found
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'build'].includes(entry.name)) walk(full, found)
    } else if (/\.(c|m)?(j|t)sx?$/.test(entry.name)) found.push(full)
  }
  return found
}

export function readShippedSources(root = '.') {
  const files = [
    ...sourceFiles(path.join(root, MOBILE)),
    ...PACKAGE_SOURCES.flatMap((dir) => walk(path.join(root, dir))),
  ].filter((file) => /\.(c|m)?(j|t)sx?$/.test(file))
  return Object.fromEntries(
    files.map((file) => [path.relative(root, file), fs.readFileSync(file, 'utf8')])
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const problems = fetchClassCheckProblems(readShippedSources())
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else console.log('No class check on a fetch object in shipped mobile code.')
}
