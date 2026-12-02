// Learning path Step 109: Test data hygiene (one namespace for throwaway accounts).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
import { describe, expect, it } from 'vitest'
import {
  SYNTHETIC_EMAIL_DOMAIN,
  isSyntheticEmail,
  syntheticEmail,
} from '../src/synthetic-account'
import { createTeenUser, createUser } from '../src/factories/user.factory'
import { syntheticEmail as nodeSyntheticEmail } from '../../../scripts/lib/synthetic-account.mjs'

describe('syntheticEmail', () => {
  it('builds <label><unique>@synthetic.test', () => {
    expect(SYNTHETIC_EMAIL_DOMAIN).toBe('synthetic.test')
    expect(syntheticEmail('community-e2e-', 'abc123')).toBe(
      'community-e2e-abc123@synthetic.test'
    )
  })

  it('makes a fresh address on every call by default', () => {
    const first = syntheticEmail('fx-')
    const second = syntheticEmail('fx-')
    expect(first).not.toBe(second)
    expect(first).toMatch(
      /^fx-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@synthetic\.test$/
    )
  })

  it.each([
    ['an empty label', '', 'x'],
    ['an @ in the label', 'a@b-', 'x'],
    ['whitespace', 'fx ', 'x'],
    ['a second domain smuggled into the unique part', 'fx-', 'x@example.com'],
    ['a leading dot', '.fx-', 'x'],
    ['an empty unique part that leaves a bad local part', '-', ''],
  ])('refuses %s', (_label, label, unique) => {
    expect(() => syntheticEmail(label, unique)).toThrow(/syntheticEmail/)
  })

  it('builds the same address as the Node twin the runner scripts use', () => {
    expect(nodeSyntheticEmail('mobile-e2e-', 'u1')).toBe(
      syntheticEmail('mobile-e2e-', 'u1')
    )
    expect(() => nodeSyntheticEmail('', 'x')).toThrow(/syntheticEmail/)
    expect(() => nodeSyntheticEmail('a@b-', 'x')).toThrow(/syntheticEmail/)
  })
})

describe('isSyntheticEmail', () => {
  it.each(['a@synthetic.test', 'A@Synthetic.Test', 'fx-1@SYNTHETIC.TEST'])(
    'accepts %s',
    (email) => {
      expect(isSyntheticEmail(email)).toBe(true)
    }
  )

  it.each([
    'a@synthetic.test.example.com',
    'a@notsynthetic.test',
    'a@sub.synthetic.test',
    'synthetic.test',
    '@synthetic.test',
    'a@example.com',
    'a@example.test',
    'a@k6.couturecast.test',
    'a@synthetic_test',
    'a@synthetic.test@example.com',
    'a@b@synthetic.test',
    'a@synthetic.test ',
    '',
  ])('refuses %j', (email) => {
    expect(isSyntheticEmail(email)).toBe(false)
  })

  it('refuses a missing value', () => {
    expect(isSyntheticEmail(null)).toBe(false)
    expect(isSyntheticEmail(undefined)).toBe(false)
  })
})

describe('the @couture/testing user factory', () => {
  it('mints namespace accounts labelled fx-', () => {
    for (const user of [createUser(), createTeenUser(), createUser(), createUser()]) {
      expect(isSyntheticEmail(user.email)).toBe(true)
      expect(user.email.startsWith('fx-')).toBe(true)
    }
  })

  it('keeps an email a caller passes, so a spec can name a seed account', () => {
    expect(createUser({ email: 'premium-active@example.com' }).email).toBe(
      'premium-active@example.com'
    )
  })
})
