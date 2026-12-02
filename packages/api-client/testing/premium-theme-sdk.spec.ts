// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { generateHttpOpenApiDocument } from '../src/contracts/http'
import type {
  PremiumTheme,
  PremiumThemeKey,
  PremiumThemeResponse,
  UpdatePremiumThemeInput,
  UpdatePremiumThemeResponse,
} from '../src/generated'

/**
 * Story CC-8.5 AC2: the premium theme operations consume the registered `PremiumTheme` and
 * `PremiumThemeKey` components instead of inlining copies, so the generated SDK carries one
 * palette enum. Before 8.5 the models held `PremiumThemeThemeEnum`,
 * `PremiumThemeResponseDataThemeEnum`, `UpdatePremiumThemeInputThemeEnum` and a standalone
 * `PremiumThemeKey` for the same three values (deferred-work.md L303-313).
 *
 * The wire shape is unchanged; 5.3-CONTRACT-15 pins the enum on the component these assertions
 * prove the operations use.
 */

const THEME_KEYS = ['jewel_radiance', 'autumn_umber', 'winter_metallic'] as const
const PREMIUM_THEME_REF = '#/components/schemas/PremiumTheme'
const PREMIUM_THEME_KEY_REF = '#/components/schemas/PremiumThemeKey'

type SchemaNode = {
  $ref?: string
  enum?: unknown[]
  type?: unknown
  allOf?: SchemaNode[]
  oneOf?: SchemaNode[]
  anyOf?: SchemaNode[]
  properties?: Record<string, SchemaNode>
}

const document = generateHttpOpenApiDocument()
const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaNode>

/** Every `$ref` a node points at directly or through a nullable/composition wrapper. */
function refsOf(node: SchemaNode | undefined): string[] {
  if (!node) return []
  const own = node.$ref ? [node.$ref] : []
  const nested = [
    ...(node.allOf ?? []),
    ...(node.oneOf ?? []),
    ...(node.anyOf ?? []),
  ].flatMap(refsOf)
  return [...own, ...nested]
}

/** The non-ref branches of a nullable wrapper: only `{ type: 'null' }` is allowed beside the ref. */
function inlineBranches(node: SchemaNode | undefined): SchemaNode[] {
  if (!node) return []
  return [...(node.allOf ?? []), ...(node.oneOf ?? []), ...(node.anyOf ?? [])].filter(
    (branch) => !branch.$ref
  )
}

const GENERATED_MODELS = readFileSync(
  path.resolve(__dirname, '../src/generated/models/index.ts'),
  'utf8'
)

/** Names of every generated `export const X = { ... }` enum whose values are the palette keys. */
function paletteEnumNames(source: string): string[] {
  const names: string[] = []
  const enumBlock = /export const (\w+) = \{([^}]*)\}/g
  for (const [, name = '', body = ''] of source.matchAll(enumBlock)) {
    const values = [...body.matchAll(/:\s*'([^']+)'/g)].map((value) => value[1])
    if (
      values.length === THEME_KEYS.length &&
      THEME_KEYS.every((key) => values.includes(key))
    ) {
      names.push(name)
    }
  }
  return names
}

describe('premium theme components are the ones the operations use (CC-8.5 AC2)', () => {
  it('8.5-CONTRACT-01 the read and write responses reference the registered PremiumTheme component', () => {
    expect(schemas.PremiumThemeResponse?.properties?.data?.$ref).toBe(PREMIUM_THEME_REF)
    expect(schemas.UpdatePremiumThemeResponse?.properties?.data?.$ref).toBe(
      PREMIUM_THEME_REF
    )
  })

  it('8.5-CONTRACT-02 the palette field references PremiumThemeKey, nullable, with no inline enum', () => {
    for (const owner of ['PremiumTheme', 'UpdatePremiumThemeInput'] as const) {
      const theme = schemas[owner]?.properties?.theme
      expect(refsOf(theme), owner).toEqual([PREMIUM_THEME_KEY_REF])
      expect(theme?.enum, owner).toBeUndefined()
      // Null stays representable on the wire: the only inline branch is the null type.
      expect(inlineBranches(theme), owner).toEqual([{ type: 'null' }])
    }
  })

  it('8.5-CONTRACT-03 PremiumThemeKey stays the closed three-value enum', () => {
    expect(schemas.PremiumThemeKey?.enum).toEqual([...THEME_KEYS])
  })

  it('8.5-CONTRACT-04 every operation response under the theme path resolves to PremiumTheme', () => {
    const themePath = document.paths?.['/api/v1/commerce/premium/theme']
    for (const operation of [themePath?.get, themePath?.put]) {
      const body = (
        operation?.responses?.['200'] as
          | { content?: Record<string, { schema?: SchemaNode }> }
          | undefined
      )?.content?.['application/json']?.schema
      const resolved = body?.$ref
        ? schemas[body.$ref.replace('#/components/schemas/', '')]
        : body
      expect(resolved?.properties?.data?.$ref).toBe(PREMIUM_THEME_REF)
    }
  })
})

describe('the generated SDK carries one palette enum (CC-8.5 AC2)', () => {
  it('8.5-SDK-01 the models declare exactly one palette enum, PremiumThemeKey', () => {
    expect(paletteEnumNames(GENERATED_MODELS)).toEqual(['PremiumThemeKey'])
  })

  it('8.5-SDK-02 the three per-operation enum copies are gone', () => {
    for (const stale of [
      'PremiumThemeThemeEnum',
      'PremiumThemeResponseDataThemeEnum',
      'UpdatePremiumThemeInputThemeEnum',
      'PremiumThemeResponseData',
    ]) {
      expect(GENERATED_MODELS, stale).not.toMatch(new RegExp(`\\b${stale}\\b`))
    }
  })

  it('8.5-SDK-03 the generated types share one palette type (compile-time, checked by tsc)', () => {
    expectTypeOf<PremiumThemeResponse['data']>().toEqualTypeOf<PremiumTheme>()
    expectTypeOf<UpdatePremiumThemeResponse['data']>().toEqualTypeOf<PremiumTheme>()
    expectTypeOf<PremiumTheme['theme']>().toEqualTypeOf<PremiumThemeKey | null>()
    expectTypeOf<
      UpdatePremiumThemeInput['theme']
    >().toEqualTypeOf<PremiumThemeKey | null>()
  })
})
