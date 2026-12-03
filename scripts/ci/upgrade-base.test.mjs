// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  resolveSdk58UpgradeBase,
  resolveUpgradeBase,
  SDK_54_RELEASE,
  SDK_57_CARRY,
  upgradeBase,
} from './upgrade-base.mjs'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)

test('a branch upgrades from the main it left', () => {
  assert.equal(upgradeBase({ head: A, mergeBase: B }), B)
})

test('main itself upgrades from the main before its last merge', () => {
  assert.equal(upgradeBase({ head: A, mergeBase: A, firstParent: C }), C)
})

for (const [what, input, code] of [
  ['an unreadable head', { head: 'HEAD', mergeBase: B }, /upgrade_base_head_invalid/],
  ['no merge base', { head: A, mergeBase: '' }, /upgrade_base_mergeBase_invalid/],
  [
    'main without a parent',
    { head: A, mergeBase: A, firstParent: undefined },
    /upgrade_base_first_parent_invalid/,
  ],
])
  test(`${what} is refused`, () => {
    assert.throws(() => upgradeBase(input), code)
  })

/** A git stub answering rev-parse HEAD, merge-base and HEAD^1. */
const gitStub =
  (answers, calls = []) =>
  (binary, args) => {
    assert.equal(binary, 'git')
    calls.push(args.join(' '))
    const key = args.join(' ')
    return key in answers ? { status: 0, stdout: `${answers[key]}\n` } : { status: 128 }
  }

test('the checkout is read through git', () => {
  const calls = []
  const spawn = gitStub({ 'rev-parse HEAD': A, 'merge-base HEAD origin/main': B }, calls)
  assert.deepEqual(resolveUpgradeBase({ spawn }), { head: A, base: B })
  assert.deepEqual(calls, ['rev-parse HEAD', 'merge-base HEAD origin/main'])
  const onMain = gitStub({
    'rev-parse HEAD': A,
    'merge-base HEAD origin/main': A,
    'rev-parse HEAD^1': C,
  })
  assert.deepEqual(resolveUpgradeBase({ spawn: onMain }), { head: A, base: C })
})

test('a shallow checkout without origin/main fails instead of guessing', () => {
  const spawn = gitStub({ 'rev-parse HEAD': A })
  assert.throws(
    () => resolveUpgradeBase({ spawn }),
    /upgrade_base_git_failed:merge-base:128/
  )
})

test('SDK 58 selects the pinned SDK 57 carry or the distinct SDK 54 direct-upgrade base', () => {
  const manifest = (expo) => JSON.stringify({ dependencies: { expo } })
  const answers = {
    [`show ${A}:apps/mobile/package.json`]: manifest('58.0.25'),
    [`show ${SDK_57_CARRY}:apps/mobile/package.json`]: manifest('57.0.34'),
    [`show ${SDK_54_RELEASE}:apps/mobile/package.json`]: manifest('~54.0.36'),
    [`merge-base --is-ancestor ${SDK_57_CARRY} ${A}`]: '',
    [`merge-base --is-ancestor ${SDK_54_RELEASE} ${A}`]: '',
  }
  assert.deepEqual(resolveSdk58UpgradeBase({ head: A, spawn: gitStub(answers) }), {
    head: A,
    base: SDK_57_CARRY,
  })
  assert.deepEqual(
    resolveSdk58UpgradeBase({ head: A, fromSdk54: true, spawn: gitStub(answers) }),
    { head: A, base: SDK_54_RELEASE }
  )
  delete answers[`merge-base --is-ancestor ${SDK_57_CARRY} ${A}`]
  assert.throws(
    () => resolveSdk58UpgradeBase({ head: A, spawn: gitStub(answers) }),
    /upgrade_base_git_failed:merge-base/
  )
  answers[`show ${SDK_57_CARRY}:apps/mobile/package.json`] = manifest('56.0.24')
  assert.throws(
    () => resolveSdk58UpgradeBase({ head: A, spawn: gitStub(answers) }),
    /upgrade_base_sdk_mismatch/
  )
})
