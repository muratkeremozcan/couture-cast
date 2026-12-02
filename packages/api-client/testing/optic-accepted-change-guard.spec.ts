// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { generateHttpOpenApiDocument } from '../src/contracts/http'
import {
  acceptedChangeOperations,
  OPTIC_ACCEPTED_CHANGE,
  resolveOperation,
  type OpenApiLike,
} from './optic-accepted-change-resolve'

/**
 * Story CC-8.5: Optic skips an operation whose `x-optic-accepted-change` value `optic.dev.yml`
 * lists, on this PR and on every PR after it, because the marker stays on main. This guard takes
 * the place of that skipped check: each accepted operation is pinned by its fully resolved shape
 * (request body, parameters, every response status and body, security and its schemes), checked
 * in by hand in `testing/pins/`. Any change to what the operation accepts or answers fails here
 * and needs a reviewed pin change. A new marker or a new listed value cannot appear without its
 * own pin.
 *
 * The pin is a literal JSON file, never an auto-updating snapshot: regenerate it only as part of
 * a reviewed contract change.
 */

const repoRoot = path.resolve(__dirname, '../../..')
const pinPath = (file: string) => path.join(__dirname, 'pins', file)

/** Every accepted operation, its marker value, and the pin that stands in for Optic. */
const PINNED = {
  'PUT /api/v1/commerce/premium/theme': {
    value: 'cc-8-5-premium-theme-components',
    pin: 'optic-accepted-put-premium-theme.json',
  },
} as const

const generated = generateHttpOpenApiDocument() as unknown as OpenApiLike
/** What Optic actually diffs on a PR: the checked-in document. */
const published = JSON.parse(
  readFileSync(path.join(__dirname, '../docs/http.openapi.json'), 'utf8')
) as OpenApiLike

function operationOf(key: string): { path: string; method: string } {
  const [method, ...rest] = key.split(' ')
  return { method: method!.toLowerCase(), path: rest.join(' ') }
}

/** The values `optic.dev.yml` lists under any `exclude_operations_with_extension` entry. */
function opticExclusions(): unknown[] {
  const config = parseYaml(
    readFileSync(path.join(repoRoot, 'optic.dev.yml'), 'utf8')
  ) as {
    ruleset?: Record<string, { exclude_operations_with_extension?: unknown }>[]
  }
  return (config.ruleset ?? []).flatMap((rule) =>
    Object.values(rule).flatMap((settings) =>
      settings &&
      typeof settings === 'object' &&
      'exclude_operations_with_extension' in settings
        ? [settings.exclude_operations_with_extension]
        : []
    )
  )
}

describe('Optic accepted-change guard (CC-8.5)', () => {
  it.each(Object.entries(PINNED))(
    '8.5-OPTIC-01 %s matches its reviewed pin in the generated contract',
    (key, { pin }) => {
      const { path: route, method } = operationOf(key)
      const expected = JSON.parse(readFileSync(pinPath(pin), 'utf8')) as unknown
      expect(resolveOperation(generated, route, method)).toEqual(expected)
    }
  )

  it.each(Object.entries(PINNED))(
    '8.5-OPTIC-02 %s matches its reviewed pin in the checked-in document Optic diffs',
    (key, { pin }) => {
      const { path: route, method } = operationOf(key)
      const expected = JSON.parse(readFileSync(pinPath(pin), 'utf8')) as unknown
      expect(resolveOperation(published, route, method)).toEqual(expected)
    }
  )

  it('8.5-OPTIC-03 exactly the pinned operations carry the marker, each with its pinned value', () => {
    const expected = Object.fromEntries(
      Object.entries(PINNED).map(([key, { value }]) => [key, value])
    )
    expect(acceptedChangeOperations(generated)).toEqual(expected)
    expect(acceptedChangeOperations(published)).toEqual(expected)
  })

  it('8.5-OPTIC-04 optic.dev.yml lists only object-form exclusions for the marker, and every value has a pinned operation', () => {
    const exclusions = opticExclusions()
    // No blanket form (`exclude_operations_with_extension: x-draft`): only the object form keyed
    // by the accepted-change marker, whose listed values each need an operation pinned above.
    expect(exclusions).toEqual([
      [{ [OPTIC_ACCEPTED_CHANGE]: Object.values(PINNED).map(({ value }) => value) }],
    ])
  })
})
