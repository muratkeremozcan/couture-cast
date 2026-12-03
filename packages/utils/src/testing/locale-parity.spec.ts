// Learning path Step 110: contract and integration test reliability (one locale parity harness).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
import { describe, expect, it } from 'vitest'
import {
  countPluralCatalogIssues,
  countPluralKeys,
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  placeholderTokens,
  placeholderTokensInOrder,
  untranslatedKeys,
} from './locale-parity'

/**
 * 8.7-UNIT-012: the harness every web and mobile `*-locales.spec.ts` imports (deferred-work.md
 * L146). Each check is fed a catalog with one seeded fault, so a harness that stopped seeing a
 * fault fails here even while every real catalog happens to be clean. The rules pinned are the
 * ones the per-file copies applied: exact `{{token}}` sets, an untranslated value is one equal to
 * English unless that key and locale are an approved cognate, and an empty or blank value is a
 * defect in any locale.
 */

const english = {
  shop: {
    cta: 'Shop this look',
    greeting: 'Hello {{name}}, you have {{count}} looks',
    brand: 'CoutureCast',
  },
  settings: { saved: 'Saved' },
}

describe('flattenCatalog', () => {
  it('flattens a nested catalog to dotted keys with string values', () => {
    expect(flattenCatalog(english)).toEqual(
      new Map([
        ['shop.cta', 'Shop this look'],
        ['shop.greeting', 'Hello {{name}}, you have {{count}} looks'],
        ['shop.brand', 'CoutureCast'],
        ['settings.saved', 'Saved'],
      ])
    )
  })

  it('returns an empty map for a missing subtree', () => {
    expect(flattenCatalog(undefined).size).toBe(0)
    expect(flattenCatalog(null).size).toBe(0)
  })

  /*
   * Review finding 4: `String(child)` turned a null, numeric or boolean leaf into a nonblank
   * "translation" that passed key, blank, placeholder and untranslated checks. A catalog leaf is
   * a string or it is a defect, and the error names where it is.
   */
  it.each([
    ['null', null],
    ['a number', 42],
    ['a boolean', false],
  ])('refuses %s as a translation, naming its dotted path', (_label, leaf) => {
    const catalog = { shell: { nav: { goHome: leaf, back: 'Back' } } }

    expect(() => flattenCatalog(catalog)).toThrow(/shell\.nav\.goHome/)
  })
})

describe('placeholderTokens', () => {
  it('lists {{token}} names sorted, ignoring surrounding text', () => {
    expect(placeholderTokens('Hi {{name}}, {{count}} new, {{name}} again')).toEqual([
      'count',
      'name',
      'name',
    ])
    expect(placeholderTokens('no tokens')).toEqual([])
  })

  /*
   * Review finding 5: the shell specs matched padded tokens and the share-card privacy spec
   * matched every brace-delimited token. A word-only matcher let `{{ name }}` or
   * `{{face.blur}}` slip through as plain text. Tokens are the raw inner text, untrimmed, so a
   * padded token is a different token from a compact one.
   */
  it('keeps padded and punctuated tokens as raw inner text', () => {
    expect(placeholderTokens('Hi {{ name }}, {{count}}, {{face.blur!}}')).toEqual([
      ' name ',
      'count',
      'face.blur!',
    ])
  })

  it('lists tokens in source order for callers that compare order', () => {
    expect(placeholderTokensInOrder('{{to}} from {{ from }} via {{via.hub}}')).toEqual([
      'to',
      ' from ',
      'via.hub',
    ])
  })
})

describe('keyTreeDiff', () => {
  it('reports nothing for an identical key tree', () => {
    const reference = flattenCatalog(english)
    expect(keyTreeDiff(reference, flattenCatalog(english))).toEqual({
      missing: [],
      extra: [],
    })
  })

  it('reports a missing key and an extra key', () => {
    const reference = flattenCatalog(english)
    const candidate = flattenCatalog({
      shop: {
        cta: 'Ver look',
        greeting: 'Hola {{name}}, {{count}}',
        brand: 'CoutureCast',
      },
      settings: { saved: 'Guardado', stray: 'Sobrante' },
    })
    expect(keyTreeDiff(reference, candidate)).toEqual({
      missing: [],
      extra: ['settings.stray'],
    })

    const short = flattenCatalog({
      shop: { cta: 'Ver look' },
      settings: { saved: 'Guardado' },
    })
    expect(keyTreeDiff(reference, short).missing).toEqual(['shop.brand', 'shop.greeting'])
  })
})

describe('placeholderMismatches', () => {
  it('flags a renamed token and an added token', () => {
    const reference = flattenCatalog(english)
    const candidate = new Map(reference)
    candidate.set('shop.greeting', 'Hola {{nombre}}, tienes {{count}} looks')
    candidate.set('shop.cta', 'Ver {{name}}')

    expect(placeholderMismatches(reference, candidate).sort()).toEqual([
      'shop.cta',
      'shop.greeting',
    ])
  })

  it('flags a padded token added to a token-free label', () => {
    const reference = new Map([['shell.goHome', 'Go home']])
    const candidate = new Map([['shell.goHome', 'Zur Startseite {{ name }}']])

    expect(placeholderMismatches(reference, candidate)).toEqual(['shell.goHome'])
  })

  it('flags a punctuated token beside the expected privacy placeholder', () => {
    const reference = new Map([['privacy.markerInstructions', 'Tap {{markCorner}}']])
    const candidate = new Map([
      ['privacy.markerInstructions', 'Tippe {{markCorner}} {{face.blur}}'],
    ])

    expect(placeholderMismatches(reference, candidate)).toEqual([
      'privacy.markerInstructions',
    ])
  })

  it('flags reordered tokens only when the caller asks for order', () => {
    const reference = new Map([['route', 'From {{from}} to {{to}}']])
    const candidate = new Map([['route', 'Nach {{to}} von {{from}}']])

    expect(placeholderMismatches(reference, candidate)).toEqual([])
    expect(placeholderMismatches(reference, candidate, { ordered: true })).toEqual([
      'route',
    ])
  })

  it('accepts tokens in a different order', () => {
    const reference = flattenCatalog(english)
    const candidate = new Map(reference)
    candidate.set('shop.greeting', '{{count}} looks para {{name}}')

    expect(placeholderMismatches(reference, candidate)).toEqual([])
  })
})

describe('untranslatedKeys', () => {
  it('flags a value left in English', () => {
    const reference = flattenCatalog(english)
    const candidate = new Map(reference)
    candidate.set('shop.cta', 'Ver este look')
    candidate.set('shop.greeting', 'Hola {{name}}, tienes {{count}} looks')
    candidate.set('shop.brand', 'CoutureCast')

    expect(untranslatedKeys(reference, candidate, 'es-419', {}).sort()).toEqual([
      'settings.saved',
      'shop.brand',
    ])
  })

  it('lets an approved cognate through only for the locales it names', () => {
    const reference = flattenCatalog(english)
    const candidate = new Map(reference)
    candidate.set('shop.cta', 'Ver este look')
    candidate.set('shop.greeting', 'Hola {{name}}')
    candidate.set('settings.saved', 'Guardado')
    const cognates = { 'shop.brand': ['es-419'] as const }

    expect(untranslatedKeys(reference, candidate, 'es-419', cognates)).toEqual([])
    expect(untranslatedKeys(reference, candidate, 'fr-FR', cognates)).toEqual([
      'shop.brand',
    ])
  })
})

describe('emptyKeys', () => {
  it('flags empty and whitespace-only values', () => {
    const candidate = new Map([
      ['a', 'fine'],
      ['b', ''],
      ['c', '   '],
      ['d', '\n'],
    ])
    expect(emptyKeys(candidate).sort()).toEqual(['b', 'c', 'd'])
  })
})

describe('count plural catalog checks', () => {
  it('discovers count families from the reference other form', () => {
    const reference = flattenCatalog({
      cart: { items_one: '{{count}} item', items_other: '{{count}} items' },
      tabs: { tab_one: 'First tab' },
      stories: { label_other: '{{name}} has stories' },
    })

    expect(countPluralKeys(reference)).toEqual(['cart.items'])
  })

  it('names the locale, key and category for each catalog defect', () => {
    const catalog = flattenCatalog({
      cart: { items_one: '{{count}} article', items_other: 'Articles' },
      community: { realtime: { showNewLooks: 'Afficher {{count}} looks' } },
    })

    expect(countPluralCatalogIssues(catalog, 'fr-FR', ['cart.items']).sort()).toEqual([
      'fr-FR cart.items [many]: missing form',
      'fr-FR cart.items [other]: missing {{count}} placeholder',
      'fr-FR community.realtime.showNewLooks [bare]: obsolete unsuffixed string',
    ])
  })
})
