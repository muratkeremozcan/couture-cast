import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const checker = fileURLToPath(
  new URL('./check-accessibility-focus-builds.sh', import.meta.url)
)
const moduleClass = 'expo.modules.accessibilityfocus.AccessibilityFocusModule'
const registryClass = 'expo.modules.ExpoModulesPackageList'
const descriptor = (className) => `L${className.replaceAll('.', '/')};`

test('the APK checker verifies original and mapped classes and rejects unusable mappings', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'accessibility-focus-apk-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  fs.mkdirSync(path.join(directory, 'lib/x86_64'), { recursive: true })
  fs.writeFileSync(path.join(directory, 'lib/x86_64/libreactnative.so'), 'native library')

  // Feed the checker real ZIP entries and use the synthetic descriptors as dexdump input.
  const apk = (name, ...classes) => {
    fs.writeFileSync(
      path.join(directory, 'classes.dex'),
      classes.map(descriptor).join('\0')
    )
    execFileSync('zip', ['-q', name, 'classes.dex', 'lib/x86_64/libreactnative.so'], {
      cwd: directory,
    })
    return path.join(directory, name)
  }
  const original = apk('original.apk', moduleClass, registryClass)
  const minified = apk('minified.apk', 'a', 'c.d')
  const suffixOnly = apk('suffix-only.apk', 'other.La', 'c.d')
  const dexdump = path.join(directory, 'dexdump')
  fs.writeFileSync(
    dexdump,
    String.raw`#!/usr/bin/env node
const fs = require('node:fs')
const descriptors = fs.readFileSync(process.argv.at(-1), 'utf8').split('\0')
for (const [index, descriptor] of descriptors.entries()) {
  console.log('Class #' + index + '            -')
  console.log("  Class descriptor  : '" + descriptor + "'")
}
`,
    { mode: 0o700 }
  )
  const mapping = path.join(directory, 'mapping.txt')
  fs.writeFileSync(
    mapping,
    `# compiler: R8\n${moduleClass} -> a:\n${registryClass} -> c.d:\n`
  )
  const invalid = path.join(directory, 'invalid.txt')
  fs.writeFileSync(invalid, '# compiler: R8\n')
  const mismatched = path.join(directory, 'mismatched.txt')
  fs.writeFileSync(
    mismatched,
    `# compiler: R8\n${moduleClass} -> a:\n${registryClass} -> missing:\n`
  )

  const check = (...args) =>
    spawnSync('bash', [checker, 'android-app', ...args], {
      encoding: 'utf8',
      env: { ...process.env, DEXDUMP: dexdump },
    })
  const assertStatus = (expected, ...args) => {
    const result = check(...args)
    assert.equal(result.status, expected, `${result.stdout}\n${result.stderr}`)
  }
  assertStatus(0, original)
  assertStatus(0, minified, mapping)
  assertStatus(1, minified)
  assertStatus(1, suffixOnly, mapping)
  assertStatus(1, minified, mismatched)
  assertStatus(1, original, invalid)
  assertStatus(1, original, path.join(directory, 'missing.txt'))
})
