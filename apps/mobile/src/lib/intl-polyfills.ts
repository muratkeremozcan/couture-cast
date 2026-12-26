// Story 6.3 Hermes owner: add plural rules before i18next loads in `apps/mobile/src/lib/intl-polyfills.ts`
//
// Hermes has no Intl.PluralRules. The FormatJS polyfill brings Intl.Locale and the whole CLDR
// language table with it, about 1 MB of heap at launch, so only its per-language rules are used here.
// Each data file adds its rules to a global list.
import '@formatjs/intl-pluralrules/locale-data/en.js'
import '@formatjs/intl-pluralrules/locale-data/fr.js'
import '@formatjs/intl-pluralrules/locale-data/es.js'
import '@formatjs/intl-pluralrules/locale-data/tr.js'
import '@formatjs/intl-pluralrules/locale-data/de.js'
import '@formatjs/intl-pluralrules/locale-data/it.js'
import '@formatjs/intl-pluralrules/locale-data/pt.js'
import '@formatjs/intl-pluralrules/locale-data/pt-PT.js'

type PluralData = {
  locale: string
  data: {
    categories: Record<Intl.PluralRuleType, Intl.LDMLPluralRule[]>
    fn: (value: number, ordinal: boolean) => Intl.LDMLPluralRule
  }
}

const rules = new Map(
  (
    globalThis as { __FORMATJS_PLURALRULES_DATA__?: PluralData[] }
  ).__FORMATJS_PLURALRULES_DATA__?.map(({ locale, data }) => [locale, data])
)

/** The closest tag with rules of its own: `pt-PT` has them, `pt-BR` uses `pt`. */
const rulesTag = (tag: string) =>
  [tag, tag.split('-')[0]!].find((candidate) => rules.has(candidate))

const tagsOf = (locales?: string | readonly string[]) =>
  typeof locales === 'string' ? [locales] : [...(locales ?? [])]

/** Plural categories for the shipped languages; an unknown language gets English rules. */
class ShippedPluralRules {
  private readonly locale: string
  private readonly type: Intl.PluralRuleType

  constructor(
    locales?: string | readonly string[],
    options?: { type?: Intl.PluralRuleType }
  ) {
    this.locale = tagsOf(locales).find(rulesTag) ?? 'en'
    this.type = options?.type ?? 'cardinal'
  }

  static supportedLocalesOf(locales: string | readonly string[]) {
    return tagsOf(locales).filter(rulesTag)
  }

  private get data() {
    return rules.get(rulesTag(this.locale)!)!
  }

  select(value: number): Intl.LDMLPluralRule {
    if (!Number.isFinite(value)) return 'other'
    // The platform formats the number first, with at most three decimals: 1.0001 reads as 1.
    const shown = Math.round(Math.abs(value) * 1000) / 1000
    return this.data.fn(shown, this.type === 'ordinal')
  }

  resolvedOptions() {
    return {
      locale: this.locale,
      type: this.type,
      pluralCategories: [...this.data.categories[this.type]],
    }
  }
}

Object.defineProperty(Intl, 'PluralRules', {
  value: ShippedPluralRules,
  configurable: true,
  writable: true,
})
