// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c: EXPO_PUBLIC_E2E_LOGBOX=off hides LogBox in a development bundle
// (apps/mobile/src/lib/e2e-logbox.ts). Only the two runners that drive a development bundle with
// Maestro may set it: a dev client or a release build that set it would hide the warnings a
// developer needs. The Test Store journey joined them because its minifiedDebuggable app opens
// with a toast over the tab bar, which took every tap on Profile (android-native 51569332487).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FLAG = 'EXPO_PUBLIC_E2E_LOGBOX'
const SETTER = 'scripts/run-maestro.mjs'
const JOURNEY = 'scripts/run-test-store-journey.mjs'
const READER = 'apps/mobile/src/lib/e2e-logbox.ts'

/** Files that assign the flag: `FLAG=`, `FLAG: ` or `.FLAG = `, outside comments and specs. */
export function flagSetters(files) {
  const assignment = new RegExp(`${FLAG}\\s*(?:=(?!=)|:)`)
  return files
    .filter(({ name }) => !/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(name))
    .filter(({ text }) =>
      text
        .split('\n')
        .some((line) => !/^\s*(?:\/\/|#|\*)/.test(line) && assignment.test(line))
    )
    .map(({ name }) => name)
}

const tracked = () =>
  spawnSync('git', ['grep', '--untracked', '-l', FLAG, '--', '.'], {
    cwd: root,
    encoding: 'utf8',
  })
    .stdout.split('\n')
    .filter(Boolean)
    .map((name) => ({ name, text: fs.readFileSync(path.join(root, name), 'utf8') }))

describe('the e2e LogBox flag', () => {
  test(`only ${SETTER} and ${JOURNEY} set ${FLAG}`, () => {
    assert.deepEqual(flagSetters(tracked()).sort(), [SETTER, JOURNEY].sort())
  })

  test('the Test Store journey sets it to off in the environment its Metro starts with', () => {
    const source = fs.readFileSync(path.join(root, JOURNEY), 'utf8')
    const env = source.slice(source.indexOf('const metroEnv = () =>'))
    assert.ok(
      env.slice(0, env.indexOf('async function startMetro')).includes(`${FLAG}: 'off'`)
    )
  })

  test('run-maestro sets it to off for every run, before Metro starts', () => {
    const source = fs.readFileSync(path.join(root, SETTER), 'utf8')
    const set = source.indexOf(`process.env.${FLAG} = 'off'`)
    assert.ok(set >= 0, `${SETTER} no longer sets ${FLAG}=off`)
    assert.ok(set < source.indexOf('const startExpoDevServer'))
  })

  test('the app reads it only through the development-only module, right after the Expo entry', () => {
    const readers = tracked()
      .filter(({ name }) => name.startsWith('apps/mobile/'))
      .filter(({ name }) => !/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(name))
      .map(({ name }) => name)
    assert.deepEqual(readers, [READER])
    const entry = fs.readFileSync(path.join(root, 'apps/mobile/index.ts'), 'utf8')
    const imports = [...entry.matchAll(/^import\s+'([^']+)'/gm)].map(([, spec]) => spec)
    // The Expo entry loads before React Native; with this module first, Share-card native
    // originals run 46999178069 failed the Release dialog's status bar icon check.
    assert.deepEqual(imports.slice(0, 2), ['expo-router/entry', './src/lib/e2e-logbox'])
  })

  test('a workflow, shell script or env file that sets the flag is caught', () => {
    assert.deepEqual(
      flagSetters([
        { name: '.github/workflows/x.yml', text: `env:\n  ${FLAG}: off` },
        { name: 'scripts/ci/x.sh', text: `${FLAG}=off npx expo start` },
        { name: 'scripts/x.mjs', text: `// ${FLAG}=off is set elsewhere` },
        { name: 'apps/mobile/src/lib/e2e-logbox.ts', text: `if (${FLAG} === 'off')` },
        { name: 'apps/mobile/src/lib/e2e-logbox.spec.ts', text: `${FLAG}=off` },
      ]),
      ['.github/workflows/x.yml', 'scripts/ci/x.sh']
    )
  })
})
