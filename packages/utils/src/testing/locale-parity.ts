/**
 * Story CC-8.7 AC4 (deferred-work.md L146): the one locale parity harness every web and mobile
 * `*-locales.spec.ts` imports.
 *
 * Before this, each locale spec carried its own catalog flattener, `{{token}}` extractor and
 * untranslated-value filter, about 30 near-identical copies. The rules stay what those copies
 * applied:
 *
 * - a catalog subtree is compared as a flat map of dotted keys to string values;
 * - every locale carries exactly the reference key tree;
 * - `{{token}}` placeholders match as a multiset (order free, duplicates counted);
 * - a non-English value equal to English is untranslated unless that key is an approved cognate
 *   for that locale;
 * - an empty or whitespace-only value is a defect in any locale.
 *
 * Imported as `@couture/utils/testing/locale-parity`, never from the package index, so it cannot
 * reach an app bundle. `locale-parity.spec.ts` seeds one fault per check.
 */

export type FlatCatalog = ReadonlyMap<string, string>

/** Approved cognates: dotted key to the locales where the English value is correct as is. */
export type ApprovedCognates = Readonly<Record<string, readonly string[]>>

/**
 * Any `{{...}}` token, spaces and punctuation included. The inner text is kept raw, so
 * `{{ name }}` and `{{name}}` differ on purpose: a translation keeps the English spelling.
 */
const PLACEHOLDER = /\{\{([^}]+)\}\}/g

/**
 * Flattens a nested catalog (or subtree) to dotted keys with string values. A missing subtree
 * (`undefined`, `null`, a scalar) flattens to an empty map, so a locale that lacks the subtree
 * fails the key-tree check. Inside the tree every leaf must be a string: a `null`, number or
 * boolean leaf throws with its dotted path, since coercing it would pass every later check.
 */
export function flattenCatalog(value: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof value !== 'object' || value === null) {
    return out
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof child === 'object' && child !== null) {
      for (const [nested, nestedValue] of flattenCatalog(child, path)) {
        out.set(nested, nestedValue)
      }
    } else if (typeof child === 'string') {
      out.set(path, child)
    } else {
      throw new Error(
        `Locale catalog leaf "${path}" is ${child === null ? 'null' : typeof child}, not a string`
      )
    }
  }
  return out
}

/** Raw inner text of every `{{...}}` token in `value`, in the order they appear. */
export function placeholderTokensInOrder(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '')
}

/** Raw inner text of every `{{...}}` token in `value`, sorted, duplicates kept. */
export function placeholderTokens(value: string): string[] {
  return placeholderTokensInOrder(value).sort()
}

export interface PlaceholderOptions {
  /** Compare tokens in order of appearance; by default they compare as a multiset. */
  ordered?: boolean
}

/** Keys the candidate lacks and keys it has beyond the reference, each sorted. */
export function keyTreeDiff(
  reference: FlatCatalog,
  candidate: FlatCatalog
): { missing: string[]; extra: string[] } {
  return {
    missing: [...reference.keys()].filter((key) => !candidate.has(key)).sort(),
    extra: [...candidate.keys()].filter((key) => !reference.has(key)).sort(),
  }
}

function sameTokens(left: string[], right: string[]): boolean {
  return (
    left.length === right.length && left.every((token, index) => token === right[index])
  )
}

/**
 * Reference keys whose candidate value carries different `{{...}}` tokens: a different
 * multiset by default, or a different sequence with `{ ordered: true }`.
 */
export function placeholderMismatches(
  reference: FlatCatalog,
  candidate: FlatCatalog,
  options: PlaceholderOptions = {}
): string[] {
  const tokens = options.ordered ? placeholderTokensInOrder : placeholderTokens
  return [...reference.entries()]
    .filter(
      ([key, englishValue]) =>
        !sameTokens(tokens(candidate.get(key) ?? ''), tokens(englishValue))
    )
    .map(([key]) => key)
}

/**
 * Reference keys whose `locale` value is identical to the reference (English) value, except keys
 * `cognates` approves for that locale.
 */
export function untranslatedKeys(
  reference: FlatCatalog,
  candidate: FlatCatalog,
  locale: string,
  cognates: ApprovedCognates = {}
): string[] {
  return [...reference.entries()]
    .filter(([key, englishValue]) => {
      if (cognates[key]?.includes(locale)) return false
      return candidate.get(key) === englishValue
    })
    .map(([key]) => key)
}

/** Keys whose value is empty or whitespace only. */
export function emptyKeys(candidate: FlatCatalog): string[] {
  return [...candidate.entries()]
    .filter(([, value]) => value.trim().length === 0)
    .map(([key]) => key)
}

/** Count keys use i18next v4 suffixes. A lone `_one` key is not a count family. */
export function countPluralKeys(reference: FlatCatalog): string[] {
  const suffix = '_other'
  return [...reference.entries()]
    .filter(
      ([key, value]) => key.endsWith(suffix) && placeholderTokens(value).includes('count')
    )
    .map(([key]) => key.slice(0, -suffix.length))
}

/** Representative counts cover the shipped categories, including zero where it selects `one`. */
export const COUNT_PLURAL_SAMPLES = [1, 2, 1_000_000, 0] as const

export const COMMUNITY_COUNT_PLURAL_KEYS = [
  'community.realtime.newLooks',
  'community.realtime.showNewLooks',
  'community.feed.announceLoadedMore',
] as const

/** The `_many` form also ships in locales that never select it, for key-tree parity. */
export function countPluralCatalogIssues(
  catalog: FlatCatalog,
  locale: string,
  keys: readonly string[]
): string[] {
  const categories = new Set([
    ...new Intl.PluralRules(locale).resolvedOptions().pluralCategories,
    'many',
  ])
  const issues: string[] = []
  for (const key of COMMUNITY_COUNT_PLURAL_KEYS) {
    if (catalog.has(key))
      issues.push(`${locale} ${key} [bare]: obsolete unsuffixed string`)
  }
  for (const key of keys) {
    for (const category of categories) {
      const value = catalog.get(`${key}_${category}`)
      if (!value?.trim()) {
        issues.push(`${locale} ${key} [${category}]: missing form`)
      } else if (!placeholderTokens(value).includes('count')) {
        issues.push(`${locale} ${key} [${category}]: missing {{count}} placeholder`)
      }
    }
  }
  return issues
}
