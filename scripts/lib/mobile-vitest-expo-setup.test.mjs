// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC4 (spec-6-15 AC5 at Step 1): the mobile vitest Expo web setup must keep working
// on each SDK. It leans on two Expo internals that no public API promises: the
// `dangerous-internal` polyfill entry of expo-modules-core and the web constants module inside
// expo-constants' build. If either moves, the setup breaks; if Expo rewords its missing-module
// warning, the console guard stops matching it and every suite stays green with the guard dead.
// This reads the installed packages, so an SDK step that moves any of the three turns it red.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const mobile = fileURLToPath(new URL('../../apps/mobile/', import.meta.url))
const resolveFromMobile = createRequire(path.join(mobile, 'package.json')).resolve
const read = (file) => fs.readFileSync(file, 'utf8')
const packageDir = (name) => path.dirname(resolveFromMobile(`${name}/package.json`))

/** The regular expressions of `unwantedConsolePatterns`, read from the guard's source. */
function unwantedConsolePatterns() {
  const source = read(path.join(mobile, 'src/test-utils/unwanted-console.ts'))
  const list = /export const unwantedConsolePatterns = \[([\s\S]*?)\n\]/.exec(source)?.[1]
  assert.ok(
    list,
    'unwantedConsolePatterns is not an array literal in unwanted-console.ts'
  )
  return [...list.matchAll(/^\s*\/(.+)\/([a-z]*),?\s*$/gm)].map(
    ([, body, flags]) => new RegExp(body, flags)
  )
}

describe('mobile vitest Expo web setup (6.15b AC4)', () => {
  test('the dangerous-internal polyfill entry resolves and exports the installer', () => {
    const file = resolveFromMobile('expo-modules-core/src/polyfill/dangerous-internal')
    assert.ok(fs.existsSync(file), file)
    assert.match(
      read(file),
      /export \{[^}]*\binstallExpoGlobalPolyfill\b[^}]*\}|export function installExpoGlobalPolyfill\b/
    )
    const setup = read(path.join(mobile, 'vitest.expo-env.setup.ts'))
    assert.match(setup, /from 'expo-modules-core\/src\/polyfill\/dangerous-internal'/)
    const config = read(path.join(mobile, 'vitest.config.ts'))
    assert.match(config, /'expo-modules-core\/src\/polyfill\/dangerous-internal'/)
  })

  test('the web constants module the config aliases exists in the installed expo-constants', () => {
    const config = read(path.join(mobile, 'vitest.config.ts'))
    const relative = /packageDirectory\('expo-constants'\),\s*'([^']+)'/.exec(config)?.[1]
    assert.equal(relative, 'build/ExponentConstants.web.js')
    const file = path.join(packageDir('expo-constants'), relative)
    assert.ok(fs.existsSync(file), file)
    assert.match(read(file), /export default\b/)
    // Constants.js reads this module through its own ExponentConstants entry, which the
    // setup's registration under the native name stands in for.
    assert.match(
      read(path.join(packageDir('expo-constants'), 'build/ExponentConstants.js')),
      /requireOptionalNativeModule\('ExponentConstants'\)/
    )
  })

  test('the console guard matches the warning expo-constants logs without its module', () => {
    const constants = read(path.join(packageDir('expo-constants'), 'build/Constants.js'))
    const warnings = [...constants.matchAll(/console\.warn\(\s*(["'`])(.*?)\1/g)].map(
      ([, , text]) => text
    )
    const missing = warnings.filter((text) => /ExponentConstants/.test(text))
    assert.equal(
      missing.length,
      1,
      `expected one missing-module warning, got ${warnings}`
    )
    const patterns = unwantedConsolePatterns()
    assert.ok(patterns.length >= 3, 'unwantedConsolePatterns parsed too few patterns')
    assert.ok(
      patterns.some((pattern) => pattern.test(missing[0])),
      `no unwanted console pattern matches: ${missing[0]}`
    )
    // The browser spec that proves the guard fails a test logs exactly this warning.
    const spec = read(path.join(mobile, 'src/test-utils/expo-env-setup.spec.ts'))
    const logged = /MISSING_CONSTANTS_WARNING =\s*(["'`])(.*?)\1/.exec(spec)?.[2]
    assert.equal(logged, missing[0])
  })
})
