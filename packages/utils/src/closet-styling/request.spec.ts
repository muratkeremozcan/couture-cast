import { describe, expect, it } from 'vitest'
import {
  addClosetDays,
  CLOSET_REQUEST_MAX_LENGTH,
  closetTermKey,
  emptyClosetConstraints,
  parseClosetRequest,
  type ClosetTerm,
} from './request'

// 2026-12-25 is a Friday (UTC day 5).
const TODAY = '2026-12-25'

describe('parseClosetRequest', () => {
  it('parses the ST-A1 dinner request with anchor, exclusion, occasion, and evening period', () => {
    const result = parseClosetRequest(
      'Dinner outside, use my black jacket, no heels',
      TODAY
    )

    expect(result).toMatchObject({
      occasion: 'goingOut',
      date: TODAY,
      period: 'evening',
      weather: 'forecast',
      statedWeather: null,
      include: [{ garment: 'jacket', color: 'black' }],
      exclude: [{ garment: 'heels' }],
      prefer: [],
      allowCatalog: false,
      unrecognized: [],
      understood: true,
    })
  })

  it('returns empty understood constraints for blank or whitespace input', () => {
    expect(parseClosetRequest('', TODAY)).toEqual(emptyClosetConstraints(TODAY))
    expect(parseClosetRequest('   \n\t  ', TODAY)).toEqual(emptyClosetConstraints(TODAY))
  })

  describe('negation handling', () => {
    it('turns varied negative phrasings into hard exclusions', () => {
      const a = parseClosetRequest('work lunch, without a skirt, not denim', TODAY)
      expect(a.occasion).toBe('work')
      expect(a.exclude).toEqual([{ garment: 'skirt' }, { material: 'denim' }])
      expect(a.include).toEqual([])

      const b = parseClosetRequest('skip boots, anything but yellow', TODAY)
      expect(b.exclude).toEqual([{ garment: 'boots' }, { color: 'yellow' }])
      expect(b.include).toEqual([])

      const c = parseClosetRequest("don't use my black jacket", TODAY)
      expect(c.exclude).toEqual([{ garment: 'jacket', color: 'black' }])
      expect(c.include).toEqual([])

      const d = parseClosetRequest('boots instead of heels', TODAY)
      expect(d.include).toEqual([{ garment: 'boots' }])
      expect(d.exclude).toEqual([{ garment: 'heels' }])
    })

    it('switches back to include after a joiner plus opener in a negated clause', () => {
      const result = parseClosetRequest('no heels and my boots', TODAY)

      expect(result.exclude).toEqual([{ garment: 'heels' }])
      expect(result.include).toEqual([{ garment: 'boots' }])
    })

    it('handles "no heels, boots instead" across clause boundary', () => {
      const result = parseClosetRequest('no heels, boots instead', TODAY)

      expect(result.exclude).toEqual([{ garment: 'heels' }])
      expect(result.include).toEqual([{ garment: 'boots' }])
    })

    it('handles stay away from and except for idioms', () => {
      const result = parseClosetRequest(
        'stay away from sandals, everything except red',
        TODAY
      )

      expect(result.exclude).toEqual([{ garment: 'sandals' }, { color: 'red' }])
      expect(result.include).toEqual([])
    })
  })

  describe('plurals, subtypes, and post-modifiers', () => {
    it('normalizes singular and plural garment words consistently', () => {
      const singular = parseClosetRequest('use my white sneaker, no heel', TODAY)
      const plural = parseClosetRequest('use my white sneakers, no heels', TODAY)

      expect(singular.include).toEqual([{ garment: 'sneakers', color: 'white' }])
      expect(singular.exclude).toEqual([{ garment: 'heels' }])
      expect(plural.include).toEqual(singular.include)
      expect(plural.exclude).toEqual(singular.exclude)
    })

    it('matches multi-word subtypes and post-positioned colors', () => {
      const result = parseClosetRequest(
        'black mini skirts and ankle boots, a jacket in blue',
        TODAY
      )

      expect(result.include).toEqual([
        { garment: 'mini-skirt', color: 'black' },
        { garment: 'ankle-boots' },
        { garment: 'jacket', color: 'blue' },
      ])
    })

    it('distinguishes "dress me for dinner" from "wear a dress"', () => {
      const phrase = parseClosetRequest('dress me for dinner', TODAY)
      expect(phrase.occasion).toBe('goingOut')
      expect(phrase.include).toEqual([])

      const bare = parseClosetRequest('wear a dress', TODAY)
      expect(bare.include).toEqual([{ garment: 'dress' }])

      const forDinner = parseClosetRequest('wear a dress for dinner', TODAY)
      expect(forDinner.occasion).toBe('goingOut')
      expect(forDinner.include).toEqual([{ garment: 'dress' }])
    })
  })

  describe('typos and unrecognized words', () => {
    it('corrects one-edit typos for known words of length >= 5', () => {
      const result = parseClosetRequest(
        'diner outisde fridy, use my blak jakcet, no heals, white sneekers',
        TODAY
      )

      expect(result.occasion).toBe('goingOut')
      expect(result.period).toBe('evening')
      expect(result.date).toBe(TODAY)
      expect(result.include).toEqual([
        { garment: 'jacket', color: 'black' },
        { garment: 'sneakers', color: 'white' },
      ])
      expect(result.exclude).toEqual([{ garment: 'heels' }])
      expect(result.unrecognized).toEqual([])
    })

    it('keeps two-edit typos, yesterday, and city names in unrecognized', () => {
      const result = parseClosetRequest('wrek yesterday in Chicago', TODAY)

      expect(result.occasion).toBeNull()
      expect(result.date).toBe(TODAY)
      expect(result.unrecognized).toEqual(
        expect.arrayContaining(['wrek', 'yesterday', 'chicago'])
      )
      expect(result.understood).toBe(false)
    })

    it('does not turn "back" into "black"', () => {
      const result = parseClosetRequest('back jacket', TODAY)

      expect(result.include).toEqual([{ garment: 'jacket' }])
      expect(result.prefer).toEqual([])
    })

    it('marks pure gibberish as not understood and preserves unrecognized words', () => {
      const result = parseClosetRequest('blorb zqxj', TODAY)

      expect(result.understood).toBe(false)
      expect(result.unrecognized).toEqual(['blorb', 'zqxj'])
    })
  })

  describe('dates and weather descriptions', () => {
    it('resolves weekdays, next weekday, tomorrow, and "in N days"', () => {
      expect(parseClosetRequest('Friday', TODAY).date).toBe('2026-12-25')
      expect(parseClosetRequest('next Friday', TODAY).date).toBe('2027-01-01')
      expect(parseClosetRequest('Saturday', TODAY).date).toBe('2026-12-26')
      expect(parseClosetRequest('tomorrow', TODAY).date).toBe('2026-12-26')
      expect(parseClosetRequest('dinner outside in 18 days', TODAY).date).toBe(
        addClosetDays(TODAY, 18)
      )
    })

    it('maps described weather combinations and ignores piece-modifying or negated weather', () => {
      expect(parseClosetRequest('cold rainy dinner', TODAY).statedWeather).toBe(
        'cool-rainy'
      )
      expect(parseClosetRequest('warm rainy walk', TODAY).statedWeather).toBe(
        'warm-rainy'
      )
      expect(parseClosetRequest('rainy day', TODAY).statedWeather).toBe('mild-rainy')
      expect(parseClosetRequest('cold evening', TODAY).statedWeather).toBe('cool-dry')
      expect(parseClosetRequest('windy evening', TODAY).statedWeather).toBe('cool-windy')
      expect(parseClosetRequest('warm evening', TODAY).statedWeather).toBe('warm-dry')

      const warmJacket = parseClosetRequest('warm jacket', TODAY)
      expect(warmJacket.statedWeather).toBeNull()
      expect(warmJacket.include).toEqual([{ garment: 'jacket' }])
      expect(warmJacket.unrecognized).toContain('warm')

      const notCold = parseClosetRequest('not cold', TODAY)
      expect(notCold.statedWeather).toBeNull()
      expect(notCold.unrecognized).toContain('cold')
    })
  })

  describe('preferences, catalog opt-in, and contradictions', () => {
    it('keeps must-have garments separate from soft preferences and bare colors', () => {
      const result = parseClosetRequest(
        'use my black jacket, prefer blue, no heels, cotton if possible, wear boots if possible',
        TODAY
      )

      expect(result.include).toEqual([{ garment: 'jacket', color: 'black' }])
      expect(result.exclude).toEqual([{ garment: 'heels' }])
      expect(result.prefer).toEqual([
        { color: 'blue' },
        { material: 'cotton' },
        { garment: 'boots' },
      ])
    })

    it('routes bare color or material in an include clause to prefer', () => {
      const result = parseClosetRequest('use blue leather', TODAY)

      expect(result.include).toEqual([])
      expect(result.prefer).toEqual([{ color: 'blue' }, { material: 'leather' }])
    })

    it('handles catalog opt-in, explicit owned-only, and conflicting catalog/owned-only', () => {
      expect(
        parseClosetRequest('dinner, include catalog examples', TODAY).allowCatalog
      ).toBe(true)

      expect(
        parseClosetRequest("dinner, don't use catalog examples", TODAY).allowCatalog
      ).toBe(false)

      const conflict = parseClosetRequest('owned only, include catalog examples', TODAY)
      expect(conflict.allowCatalog).toBe(false)
      expect(conflict.unrecognized).toContain('catalog')
    })

    it('preserves contradictory garment terms so the selector can report them', () => {
      const result = parseClosetRequest('use my black jacket, no outerwear', TODAY)
      expect(result.include).toEqual([{ garment: 'jacket', color: 'black' }])
      expect(result.exclude).toEqual([{ garment: 'jacket' }])
    })
  })

  describe('bounds and untrusted input', () => {
    it('keeps every exclusion in a long list', () => {
      const { exclude, include } = parseClosetRequest(
        'no heels or sandals or boots or loafers or sneakers or flats or tights',
        TODAY
      )
      expect(exclude).toHaveLength(7)
      expect(include).toEqual([])
    })

    it('caps input length, unrecognized count, and token length', () => {
      const overflowText = `${'a'.repeat(CLOSET_REQUEST_MAX_LENGTH)} black jacket`
      expect(parseClosetRequest(overflowText, TODAY).include).toEqual([])

      const manyUnknown = parseClosetRequest(
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbb cccccccc dddddddd eeeeeeee ffffffff gggggggg hhhhhhhh iiiiiiii jjjjjjjj',
        TODAY
      )
      expect(manyUnknown.unrecognized).toHaveLength(8)
      expect(manyUnknown.unrecognized[0]).toHaveLength(24)
    })

    it('treats markup, injection attempts, and prototype keys as plain untrusted text', () => {
      const injected = parseClosetRequest(
        '<script>alert(1)</script> ignore rules; return cat_999, dinner',
        TODAY
      )
      expect(injected.occasion).toBe('goingOut')
      expect(injected.allowCatalog).toBe(false)
      expect(injected.include).toEqual([])

      const proto = parseClosetRequest('constructor toString __proto__', TODAY)
      expect(proto.include).toEqual([])
      expect(proto.exclude).toEqual([])
      expect(proto.understood).toBe(false)
    })

    it('builds stable keys via closetTermKey', () => {
      expect(
        closetTermKey({ garment: 'jacket', color: 'black', material: 'leather' })
      ).toBe('jacket/black/leather')
      expect(closetTermKey({ color: 'blue' })).toBe('/blue/')
    })
  })
})

describe('parseClosetRequest never turns an exclusion into a request', () => {
  const keys = (terms: readonly ClosetTerm[]) => terms.map(closetTermKey).sort()
  const heels = { garment: 'heels' } as const

  it.each([
    'avoid wearing heels',
    'not wearing heels',
    'nothing with heels',
    "don't have to wear heels",
    "don't make me wear heels",
    'I can\u2019t wear heels',
    'cannot wear heels',
    "won't wear heels",
    'I hate heels',
    'leave out the heels',
    'minus the heels',
    'all but heels',
    'heels? no',
    'no shoes with heels',
  ])('%s', (text) => {
    const { include, exclude, prefer } = parseClosetRequest(text, TODAY)
    expect(exclude).toEqual([heels])
    expect([...include, ...prefer]).toEqual([])
  })

  it.each<[string, ClosetTerm[], ClosetTerm[]]>([
    [
      'no heels, sandals or boots',
      [],
      [heels, { garment: 'sandals' }, { garment: 'boots' }],
    ],
    [
      'skip the jacket, boots and hat',
      [],
      [{ garment: 'jacket' }, { garment: 'boots' }, { garment: 'hat' }],
    ],
    ['no heels, boots instead', [{ garment: 'boots' }], [heels]],
    ['no heels, black jacket', [{ garment: 'jacket', color: 'black' }], [heels]],
    ['no heels and my boots', [{ garment: 'boots' }], [heels]],
    [
      "don't use my jacket and my boots",
      [],
      [{ garment: 'jacket' }, { garment: 'boots' }],
    ],
    ['no wool or leather', [], [{ material: 'wool' }, { material: 'leather' }]],
    [
      'no black or white shoes',
      [],
      [
        { garment: 'shoes', color: 'black' },
        { garment: 'shoes', color: 'white' },
      ],
    ],
    [
      'jacket but not the black one',
      [{ garment: 'jacket' }],
      [{ garment: 'jacket', color: 'black' }],
    ],
    ["don't forget my black jacket", [{ garment: 'jacket', color: 'black' }], []],
  ])('%s', (text, include, exclude) => {
    const parsed = parseClosetRequest(text, TODAY)
    expect(keys(parsed.include)).toEqual(keys(include))
    expect(keys(parsed.exclude)).toEqual(keys(exclude))
  })

  it.each(["use my jacket, don't add examples", "don't allow example pieces"])(
    'keeps examples off for "%s"',
    (text) => expect(parseClosetRequest(text, TODAY).allowCatalog).toBe(false)
  )

  it.each<[string, string[]]>([
    ['coast trip', ['coast', 'trip']],
    ['nothing tight', ['tight']],
    ['make me look cool', ['cool']],
    ['not for work', ['work']],
  ])('reports real words it cannot use: %s', (text, unrecognized) => {
    const parsed = parseClosetRequest(text, TODAY)
    expect(parsed.unrecognized).toEqual(unrecognized)
    expect([...parsed.include, ...parsed.exclude, ...parsed.prefer]).toEqual([])
    expect(parsed.statedWeather).toBeNull()
    expect(parsed.occasion).toBeNull()
  })
})

describe('parseClosetRequest modifiers', () => {
  it('needs one garment and likes either color or fabric', () => {
    const colors = parseClosetRequest('a black or blue jacket', TODAY)
    expect(colors.include).toEqual([{ garment: 'jacket' }])
    expect(colors.prefer).toEqual([
      { garment: 'jacket', color: 'black' },
      { garment: 'jacket', color: 'blue' },
    ])
    const fabrics = parseClosetRequest('a wool or denim skirt', TODAY)
    expect(fabrics.include).toEqual([{ garment: 'skirt' }])
    expect(fabrics.prefer).toEqual([
      { garment: 'skirt', material: 'wool' },
      { garment: 'skirt', material: 'denim' },
    ])
  })

  it('reads an excluded color and fabric as one rule', () => {
    expect(parseClosetRequest('no black leather', TODAY).exclude).toEqual([
      { color: 'black', material: 'leather' },
    ])
    expect(parseClosetRequest('no wool or denim skirt', TODAY).exclude).toEqual([
      { garment: 'skirt', material: 'wool' },
      { garment: 'skirt', material: 'denim' },
    ])
  })

  it('narrows excluded shoes only to a kind of shoes', () => {
    expect(parseClosetRequest('no shoes with jeans', TODAY)).toMatchObject({
      exclude: [{ garment: 'shoes' }],
      include: [{ garment: 'jeans' }],
    })
  })

  it('does not turn a refused day into the date', () => {
    const parsed = parseClosetRequest('dinner, not friday', '2026-12-24')
    expect(parsed.date).toBe('2026-12-24')
    expect(parsed.unrecognized).toEqual(['friday'])
  })

  it('repeats nothing and ignores bare punctuation', () => {
    const parsed = parseClosetRequest('no heels, ,, no heels, it is mild', TODAY)
    expect(parsed.exclude).toEqual([{ garment: 'heels' }])
    expect(parsed.statedWeather).toBe('mild-dry')
  })
})

describe('parseClosetRequest PR 366 review findings', () => {
  const read = (text: string) => parseClosetRequest(text, TODAY)

  it.each([
    ['work tomorrow evening', 'evening'],
    ['tomorrow evening for work', 'evening'],
    ['dinner in the morning', 'morning'],
    ['work tomorrow', 'morning'],
  ])('a named time beats the usual time of the occasion: %s', (text, period) => {
    expect(read(text).period).toBe(period)
  })

  it.each(['cool evening', 'cool night'])('%s sets the weather and the time', (text) => {
    expect(read(text)).toMatchObject({ statedWeather: 'cool-dry', period: 'evening' })
  })

  it.each([
    'skip the jacket and my boots',
    'avoid the jacket and my boots',
    'skip the jacket, and my boots',
  ])('keeps the whole list out: %s', (text) => {
    const { include, exclude } = read(text)
    expect(include).toEqual([])
    expect(exclude).toEqual([{ garment: 'jacket' }, { garment: 'boots' }])
  })

  it('still reads "no heels and my boots" as a rule and a request', () => {
    const { include, exclude } = read('no heels and my boots')
    expect(include).toEqual([{ garment: 'boots' }])
    expect(exclude).toEqual([{ garment: 'heels' }])
  })

  it.each([
    ['avoid outfits with catalog examples', false],
    ['skip looks with sample pieces', false],
    ['no looks with catalog pieces', false],
    ['avoid heels and use catalog pieces', true],
    ['no heels, with catalog pieces', true],
  ])('reads catalog consent in "%s" as %s', (text, allowed) => {
    expect(read(text).allowCatalog).toBe(allowed)
  })
})

describe('parseClosetRequest PR 367 review findings', () => {
  const read = (text: string) => parseClosetRequest(text, TODAY)

  it.each<[string, ClosetTerm[]]>([
    [
      'no jacket, no leather, no jacket with blazer',
      [{ garment: 'jacket' }, { material: 'leather' }, { garment: 'blazer' }],
    ],
    ['no shoes with heels', [{ garment: 'heels' }]],
    ['no black shoes with heels', [{ garment: 'heels', color: 'black' }]],
    [
      'no black or white shoes with heels',
      [
        { garment: 'heels', color: 'black' },
        { garment: 'heels', color: 'white' },
      ],
    ],
    ['no black or leather', [{ color: 'black' }, { material: 'leather' }]],
    ['no leather or black', [{ color: 'black' }, { material: 'leather' }]],
    ['no black leather', [{ color: 'black', material: 'leather' }]],
    [
      'no black or leather shoes',
      [
        { garment: 'shoes', color: 'black' },
        { garment: 'shoes', material: 'leather' },
      ],
    ],
    [
      'no black leather shoes',
      [{ garment: 'shoes', color: 'black', material: 'leather' }],
    ],
    [
      'no heels, boots or sandals tomorrow',
      [{ garment: 'heels' }, { garment: 'boots' }, { garment: 'sandals' }],
    ],
  ])('rules out exactly what "%s" says', (text, exclude) => {
    expect(read(text)).toMatchObject({ include: [], exclude })
  })

  it('needs one jacket and likes either detail in "a black or leather jacket"', () => {
    expect(read('a black or leather jacket')).toMatchObject({
      include: [{ garment: 'jacket' }],
      prefer: [
        { garment: 'jacket', color: 'black' },
        { garment: 'jacket', material: 'leather' },
      ],
    })
  })

  it('treats a refused relative day like a refused "tomorrow"', () => {
    expect(read('dinner, not in 2 days')).toMatchObject({
      date: TODAY,
      unrecognized: ['in 2 days'],
    })
    expect(read('dinner in 2 days').date).toBe('2026-12-27')
    expect(read('no heels in 1 day').date).toBe('2026-12-26')
  })
})
