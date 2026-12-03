// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: an HTTP answer is recognised by its members, so SDK 56's expo/fetch
// responses (not instances of the global Response) count, and look-alikes do not.
import { describe, expect, it } from 'vitest'
import { errorResponse, isHttpResponse } from '../src/http-response'
import { expoFetchResponse } from '../src/testing/expo-fetch-response'

describe('isHttpResponse', () => {
  it('accepts a WHATWG response and an expo/fetch response', () => {
    const expo = expoFetchResponse(new Response(null, { status: 401 }))
    expect(expo instanceof Response).toBe(false)
    expect(isHttpResponse(new Response(null, { status: 409 }))).toBe(true)
    expect(isHttpResponse(expo)).toBe(true)
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 409],
    ['an error', new Error('409')],
    ['a status alone', { status: 409 }],
    ['a status and ok without a body reader', { status: 409, ok: false }],
    [
      'a string status',
      { status: '409', ok: false, json: () => null, clone: () => null },
    ],
  ])('refuses %s', (_title, value) => {
    expect(isHttpResponse(value)).toBe(false)
  })
})

describe('errorResponse', () => {
  it('returns the response an error carries, from either fetch', () => {
    const whatwg = new Response(null, { status: 503 })
    const expo = expoFetchResponse(new Response(null, { status: 401 }))
    expect(errorResponse({ response: whatwg })).toBe(whatwg)
    expect(errorResponse({ response: expo })).toBe(expo)
  })

  it('returns nothing for an error without a response', () => {
    expect(errorResponse(new Error('offline'))).toBeUndefined()
    expect(errorResponse({ response: { status: 409 } })).toBeUndefined()
    expect(errorResponse(null)).toBeUndefined()
  })
})
