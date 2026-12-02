// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC1: `scripts/run-story65-native.mjs` hardcoded one machine's adb and Maestro, so it
// could not run on a hosted runner. It now resolves both here: adb from ANDROID_HOME, then
// ANDROID_SDK_ROOT, then PATH; Maestro from MAESTRO_BIN, then the installer's location, then
// PATH. A missing tool is a named error, never a spawn of a path that is not there.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { MAESTRO_BIN, resolveAdb, resolveMaestroBin } from './maestro-version.mjs'

const present = (...files) => {
  const set = new Set(files.map((file) => path.resolve(file)))
  return (file) => set.has(path.resolve(file))
}
const PATH = ['/usr/local/bin', '/usr/bin'].join(path.delimiter)

describe('adb resolution', () => {
  test('ANDROID_HOME wins', () => {
    const adb = path.join('/sdk/home', 'platform-tools', 'adb')
    const other = path.join('/sdk/root', 'platform-tools', 'adb')
    assert.equal(
      resolveAdb(
        { ANDROID_HOME: '/sdk/home', ANDROID_SDK_ROOT: '/sdk/root', PATH },
        present(adb, other)
      ),
      adb
    )
  })

  test('ANDROID_SDK_ROOT when ANDROID_HOME is unset', () => {
    const adb = path.join('/sdk/root', 'platform-tools', 'adb')
    assert.equal(resolveAdb({ ANDROID_SDK_ROOT: '/sdk/root', PATH }, present(adb)), adb)
  })

  test('ANDROID_SDK_ROOT when ANDROID_HOME has no adb', () => {
    const adb = path.join('/sdk/root', 'platform-tools', 'adb')
    assert.equal(
      resolveAdb(
        { ANDROID_HOME: '/sdk/empty', ANDROID_SDK_ROOT: '/sdk/root', PATH },
        present(adb)
      ),
      adb
    )
  })

  test('PATH when neither SDK variable has adb', () => {
    assert.equal(
      resolveAdb({ PATH }, present('/usr/bin/adb')),
      path.resolve('/usr/bin/adb')
    )
  })

  test('the first PATH entry that has adb', () => {
    assert.equal(
      resolveAdb({ PATH }, present('/usr/local/bin/adb', '/usr/bin/adb')),
      path.resolve('/usr/local/bin/adb')
    )
  })

  test('no adb anywhere is a named error that says where it looked', () => {
    assert.throws(
      () => resolveAdb({ ANDROID_HOME: '/sdk/home', PATH }, present()),
      (error) => /adb/.test(error.message) && /ANDROID_HOME/.test(error.message)
    )
  })

  test('an empty environment is a named error, not a crash', () => {
    assert.throws(() => resolveAdb({}, present()), /adb/)
  })
})

describe('Maestro resolution', () => {
  test('MAESTRO_BIN from the environment wins', () => {
    assert.equal(
      resolveMaestroBin(
        { MAESTRO_BIN: '/ci/maestro/bin/maestro', PATH },
        present('/ci/maestro/bin/maestro', MAESTRO_BIN)
      ),
      path.resolve('/ci/maestro/bin/maestro')
    )
  })

  test('the installer location when MAESTRO_BIN is unset', () => {
    assert.equal(MAESTRO_BIN, path.join(os.homedir(), '.maestro', 'bin', 'maestro'))
    assert.equal(
      resolveMaestroBin({ PATH }, present(MAESTRO_BIN, '/usr/bin/maestro')),
      MAESTRO_BIN
    )
  })

  test('PATH when neither exists', () => {
    assert.equal(
      resolveMaestroBin({ PATH }, present('/usr/bin/maestro')),
      path.resolve('/usr/bin/maestro')
    )
  })

  test('a MAESTRO_BIN that does not exist is an error, not a silent fallback', () => {
    // An explicit override that points nowhere is a broken runner setup; falling back could run
    // a different Maestro than the pinned one the job installed.
    assert.throws(
      () =>
        resolveMaestroBin({ MAESTRO_BIN: '/nope/maestro', PATH }, present(MAESTRO_BIN)),
      /MAESTRO_BIN/
    )
  })

  test('no Maestro anywhere is a named error', () => {
    assert.throws(() => resolveMaestroBin({ PATH }, present()), /maestro/i)
  })
})
