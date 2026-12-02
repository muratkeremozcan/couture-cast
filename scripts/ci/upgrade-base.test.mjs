// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveUpgradeBase, upgradeBase } from './upgrade-base.mjs'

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
