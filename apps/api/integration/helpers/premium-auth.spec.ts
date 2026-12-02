// Learning path Step 110: contract and integration test reliability (shared premium auth double).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { UnauthorizedException } from '@nestjs/common'
import { describe, expect, it } from 'vitest'
import type { AuthenticatedRequest } from '../../src/modules/auth/security.types.js'
import { premiumTestGuardOverride, premiumTestToken } from './premium-auth.js'

/**
 * 8.7-UNIT-010 and 8.7-UNIT-011: the `RequestAuthGuard` double the premium integration suites
 * share (deferred-work.md L154). Five suites carried the same `Bearer premium-test:<id>` parser
 * verbatim; this pins the behaviour they relied on, so moving it into one helper cannot widen
 * what it lets through.
 */

function requestWith(authorization?: string): AuthenticatedRequest {
  return {
    headers: authorization === undefined ? {} : { authorization },
  } as AuthenticatedRequest
}

function activate(request: AuthenticatedRequest): boolean {
  const guard = premiumTestGuardOverride()
  return guard.canActivate({
    switchToHttp: () => ({ getRequest: () => request }),
  } as never)
}

describe('premium test auth double (8.7-UNIT-010)', () => {
  it('builds the bearer header the guard double accepts', () => {
    expect(premiumTestToken('user-123')).toBe('Bearer premium-test:user-123')
  })

  it('authenticates a premium-test bearer as a guardian with that user id', () => {
    const request = requestWith(premiumTestToken('user-123'))

    expect(activate(request)).toBe(true)
    expect(request.auth).toEqual({
      token: 'Bearer premium-test:user-123',
      userId: 'user-123',
      role: 'guardian',
    })
  })

  it('keeps everything after the prefix as the user id, as the suites did', () => {
    const request = requestWith('Bearer premium-test:cuid:with:colons')

    expect(activate(request)).toBe(true)
    expect(request.auth?.userId).toBe('cuid:with:colons')
  })

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['an empty id', 'Bearer premium-test:'],
    ['another scheme', 'Basic premium-test:user-123'],
    ['a lowercase scheme', 'bearer premium-test:user-123'],
    ['another token kind', 'Bearer real-jwt-token'],
    ['a leading space', ' Bearer premium-test:user-123'],
  ])('rejects %s with UnauthorizedException', (_label, header) => {
    const request = requestWith(header)

    expect(() => activate(request)).toThrow(UnauthorizedException)
    expect(request.auth).toBeUndefined()
  })
})

describe('premium test auth double has one home (8.7-UNIT-011)', () => {
  const integrationRoot = join(__dirname, '..')
  const suites = readdirSync(integrationRoot)
    .filter((entry) => entry.endsWith('.spec.ts'))
    .map((entry) => ({
      name: entry,
      source: readFileSync(join(integrationRoot, entry), 'utf8'),
    }))

  it('leaves no suite with its own premium-test parser', () => {
    const parsers = suites
      .filter((suite) => /premium-test:\(/.test(suite.source))
      .map((suite) => suite.name)

    expect(
      parsers,
      'import premiumTestGuardOverride from helpers/premium-auth.ts'
    ).toEqual([])
  })

  it('routes every suite that sends a premium-test token through the shared double', () => {
    const callers = suites.filter((suite) => suite.source.includes('premium-test:'))
    const stragglers = callers
      .filter((suite) => !suite.source.includes('premiumTestGuardOverride'))
      .map((suite) => suite.name)

    expect(stragglers).toEqual([])
  })

  it('is imported by every premium suite', () => {
    const importers = suites
      .filter((suite) => /from '\.\/helpers\/premium-auth\.js'/.test(suite.source))
      .map((suite) => suite.name)
      .sort()

    expect(importers).toEqual([
      'complimentary-access-premium.integration.spec.ts',
      'premium-revenuecat-webhook.integration.spec.ts',
      'premium-stripe-cancel-display.integration.spec.ts',
      'premium-stripe-rail.integration.spec.ts',
      'premium-subscription.integration.spec.ts',
      'premium-theme.integration.spec.ts',
    ])
  })
})
