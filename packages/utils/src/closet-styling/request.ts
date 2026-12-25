// Story CC-9.1: turns an English request into constraints the member can edit. Runs on the
// device; the text never leaves it and never decides which garment is used.
import type { GarmentColorFamily } from '../garment-color'
import { SAMPLE_WEATHER, type SampleWeather } from '../sample-wardrobe/selector'
import type { SampleGarmentMaterial } from '../sample-wardrobe/types'
import {
  CLOSET_COLOR_WORDS,
  CLOSET_GARMENT_WORDS,
  CLOSET_IGNORED_WORDS,
  CLOSET_KNOWN_WORDS,
  CLOSET_MATERIAL_WORDS,
  CLOSET_MOMENT_WORDS,
  CLOSET_WEATHER_WORDS,
  CLOSET_WEEKDAYS,
  closetGarmentRule,
  type ClosetGarmentWord,
  type ClosetMoment,
  type ClosetWeatherWord,
} from './vocabulary'

export const CLOSET_REQUEST_MAX_LENGTH = 280
export const CLOSET_FORECAST_DAYS = 7
const MAX_UNRECOGNIZED = 8
const MAX_UNRECOGNIZED_LENGTH = 24

export const CLOSET_OCCASIONS = ['school', 'work', 'weekend', 'goingOut'] as const
export type ClosetOccasion = (typeof CLOSET_OCCASIONS)[number]
export const CLOSET_PERIODS = ['morning', 'midday', 'evening'] as const
export type ClosetPeriod = (typeof CLOSET_PERIODS)[number]

/**
 * Conditions a member can pick by hand. The shared examples have no cool, dry and calm day, so
 * a request that only says "cold" would otherwise read as windy.
 */
export const CLOSET_WEATHER = {
  'cool-dry': {
    feelsLike: 9,
    windSpeed: 2,
    precipitationProbability: 0,
    precipitationAmount: 0,
  },
  ...SAMPLE_WEATHER,
} as const satisfies Readonly<Record<string, SampleWeather>>
export type ClosetWeatherKey = keyof typeof CLOSET_WEATHER
export const CLOSET_WEATHER_KEYS = Object.keys(CLOSET_WEATHER) as ClosetWeatherKey[]

/** One thing the member asked for or ruled out. `garment` is a vocabulary key such as `heels`. */
export type ClosetTerm = {
  garment?: ClosetGarmentWord
  color?: GarmentColorFamily
  material?: SampleGarmentMaterial
}

/** `forecast` reads the date's forecast, `unchecked` skips weather, a key is the member's pick. */
export type ClosetWeatherChoice = 'forecast' | 'unchecked' | ClosetWeatherKey

export type ClosetConstraints = {
  occasion: ClosetOccasion | null
  /** Local calendar date, `YYYY-MM-DD`. */
  date: string
  period: ClosetPeriod | null
  weather: ClosetWeatherChoice
  /** Weather the member described. It fills in for a missing forecast and never replaces one. */
  statedWeather: ClosetWeatherKey | null
  include: readonly ClosetTerm[]
  exclude: readonly ClosetTerm[]
  prefer: readonly ClosetTerm[]
  /** The garment the member chose for an `include` term, by `closetTermKey`. */
  picks: Readonly<Record<string, string>>
  /** Pieces the member said one exclusion does not cover, by `closetClearedKey`. */
  cleared: readonly string[]
  allowCatalog: boolean
  /** Words the parser could not use, shown back to the member. */
  unrecognized: readonly string[]
  /** False when the text held words but none of them meant anything here. */
  understood: boolean
}

export function closetTermKey({ garment, color, material }: ClosetTerm): string {
  return [garment ?? '', color ?? '', material ?? ''].join('/')
}

/** Clearing a piece for "no heels" says nothing about "no black", so the term is part of it. */
export function closetClearedKey(term: ClosetTerm, pieceId: string): string {
  return `${closetTermKey(term)}#${pieceId}`
}

export function emptyClosetConstraints(today: string): ClosetConstraints {
  return {
    occasion: null,
    date: today,
    period: null,
    weather: 'forecast',
    statedWeather: null,
    include: [],
    exclude: [],
    prefer: [],
    picks: {},
    cleared: [],
    allowCatalog: false,
    unrecognized: [],
    understood: true,
  }
}

export function addClosetDays(date: string, days: number): string {
  const next = new Date(`${date}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + days)
  return next.toISOString().slice(0, 10)
}

type Polarity = 'include' | 'exclude' | 'prefer'
type Lexeme =
  | { kind: 'garment'; value: ClosetGarmentWord }
  | { kind: 'color'; value: GarmentColorFamily }
  | { kind: 'material'; value: SampleGarmentMaterial }
  | { kind: 'weather'; value: ClosetWeatherWord; word: string }
  | ({ kind: 'moment'; word: string } & ClosetMoment)
  | { kind: 'weekday'; value: number }
  | { kind: 'polarity'; value: Polarity; word: string }
  | { kind: 'word'; value: string }

const POLARITY_WORDS: Readonly<Record<string, Polarity>> = {
  no: 'exclude',
  without: 'exclude',
  avoid: 'exclude',
  skip: 'exclude',
  exclude: 'exclude',
  excluding: 'exclude',
  nothing: 'exclude',
  hate: 'exclude',
  dislike: 'exclude',
  minus: 'exclude',
  sans: 'exclude',
  use: 'include',
  using: 'include',
  wear: 'include',
  wearing: 'include',
  include: 'include',
  including: 'include',
  with: 'include',
  prefer: 'prefer',
  preferably: 'prefer',
  ideally: 'prefer',
  maybe: 'prefer',
}

const JOINERS = new Set(['and', 'plus', 'or', 'nor'])
/**
 * After "and" these can open a new request: "no heels and my boots" asks for the boots. The same
 * word before both items keeps one list: "without my jacket and my boots" rules out both.
 */
const DETERMINERS = new Set(['a', 'an', 'my', 'the', 'some'])

/** Verbs that rule out a whole list, even one joined with "and": "skip the jacket, boots and hat". */
const LIST_VERBS = new Set(['skip', 'avoid', 'exclude', 'excluding', 'hate', 'dislike'])

const singleWords = (words: Readonly<Record<string, unknown>>) =>
  Object.keys(words).filter((word) => !word.includes(' '))

/** Words a typo may be corrected to. Short words are left out: "back" must not become "black". */
const CORRECTIONS = [
  ...singleWords(CLOSET_GARMENT_WORDS),
  ...singleWords(CLOSET_COLOR_WORDS),
  ...singleWords(CLOSET_MATERIAL_WORDS),
  ...singleWords(CLOSET_WEATHER_WORDS),
  ...singleWords(CLOSET_MOMENT_WORDS),
  ...CLOSET_WEEKDAYS,
  'outside',
  'outdoors',
].filter((word) => word.length >= 5)

/** True when one insertion, deletion, substitution or neighbour swap turns `a` into `b`. */
function isOneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const restA = a.slice(start, endA)
  const restB = b.slice(start, endB)
  if (restA.length <= 1 && restB.length <= 1) return true
  return (
    restA.length === 2 &&
    restB.length === 2 &&
    restA[0] === restB[1] &&
    restA[1] === restB[0]
  )
}

function correctTypo(word: string): string {
  if (word.length < 4 || CLOSET_IGNORED_WORDS.has(word) || CLOSET_KNOWN_WORDS.has(word))
    return word
  const matches = CORRECTIONS.filter(
    (known) => known[0] === word[0] && isOneEditApart(word, known)
  )
  return matches.length === 1 ? matches[0]! : word
}

function own<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

function lookup(phrase: string): Lexeme | null {
  const days = /^in (\d{1,3}) days?$/.exec(phrase)?.[1]
  if (days) return { kind: 'moment', word: phrase, day: Number(days) }
  const garment = own(CLOSET_GARMENT_WORDS, phrase)
  if (garment) return { kind: 'garment', value: garment }
  const color = own(CLOSET_COLOR_WORDS, phrase)
  if (color) return { kind: 'color', value: color }
  const material = own(CLOSET_MATERIAL_WORDS, phrase)
  if (material) return { kind: 'material', value: material }
  const weather = own(CLOSET_WEATHER_WORDS, phrase)
  if (weather) return { kind: 'weather', value: weather, word: phrase }
  const moment = own(CLOSET_MOMENT_WORDS, phrase)
  if (moment) return { kind: 'moment', word: phrase, ...moment }
  const weekday = CLOSET_WEEKDAYS.findIndex((day) => day === phrase)
  if (weekday !== -1) return { kind: 'weekday', value: weekday }
  const polarity = own(POLARITY_WORDS, phrase)
  return polarity ? { kind: 'polarity', value: polarity, word: phrase } : null
}

const NEGATION =
  "do not|does not|did not|not|never|none of|cannot|cant|dont|wont|[a-z]+n't|leave out|leaving out|keep out|stay away from|instead of|rather than|(?:any|every)thing (?:but|except)|all but|except(?: for)?"

/** Rewrites idioms so that every way of ruling something out reads as "without". */
function normalize(text: string): string {
  return (
    text
      .normalize('NFKC')
      .slice(0, CLOSET_REQUEST_MAX_LENGTH)
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u2013\u2014]/g, ';')
      .replace(/[-/]/g, ' ')
      .replace(/\b(?:do not|don't|dont|never) forget(?: to)?\b/g, ' use ')
      .replace(/\bwhy not\b/g, ' ')
      // "heels? no" and "heel free"
      .replace(/([^,.;!?\n]+)\?\s*no(?=\s*(?:[,.;!?\n]|$|thanks|thank))/g, ' without $1 ')
      .replace(/\b([a-z]+) free\b/g, ' without $1 ;')
      .replace(new RegExp(`\\b(?:${NEGATION})(?![a-z'])`, 'g'), ' without ')
      .replace(/\bbut\b/g, ';')
      .replace(/\bdress code\b/g, ' ')
      // "dress me for dinner" asks for an outfit, "wear a dress for dinner" for a garment.
      .replace(/\bdress (me|us|up|warm|warmly)\b/g, ' $1 ')
      .replace(/(^|[,.;:!?\n]\s*|\b(?:i|to|we) )dress for\b/g, '$1for')
  )
}

function lexClause(clause: string): Lexeme[] {
  const words = clause.match(/[\p{L}\p{N}']+/gu) ?? []
  const lexemes: Lexeme[] = []
  let index = 0
  while (index < words.length) {
    let size = Math.min(3, words.length - index)
    let found: Lexeme | null = null
    while (size > 0 && !found) {
      found = lookup(words.slice(index, index + size).join(' '))
      if (!found) size -= 1
    }
    if (!found) {
      const word = correctTypo(words[index]!)
      found = lookup(word) ?? { kind: 'word', value: word }
      size = 1
    }
    lexemes.push(found)
    index += size
  }
  return lexemes
}

type Draft = {
  occasion: ClosetOccasion | null
  period: ClosetPeriod | null
  /** The usual time for an occasion. A time the member named wins, whatever the word order. */
  usualPeriod: ClosetPeriod | null
  date: string | null
  weather: Set<ClosetWeatherWord>
  terms: Record<Polarity, ClosetTerm[]>
  /** What "one" stands for in "a jacket but not the black one". */
  lastGarment: ClosetGarmentWord | null
  unrecognized: string[]
  understood: boolean
}

function addTerm(draft: Draft, polarity: Polarity, term: ClosetTerm) {
  // A bare color or fabric is a wish. Only a garment can be a requirement.
  const terms = draft.terms[polarity === 'include' && !term.garment ? 'prefer' : polarity]
  const key = closetTermKey(term)
  if (!terms.some((item) => closetTermKey(item) === key)) terms.push(term)
  draft.understood = true
}

const isItem = ({ kind }: Lexeme) =>
  kind === 'garment' || kind === 'color' || kind === 'material'

class ClauseReader {
  private polarity: Polarity
  private colors: GarmentColorFamily[] = []
  private materials: SampleGarmentMaterial[] = []
  private last: ClosetTerm | null = null
  /** Every term the last garment gave: "black or white shoes" gives two. */
  private lastTerms: ClosetTerm[] = []
  /** True for "black or leather", where either one counts, unlike "black leather". */
  private eitherDetail = false
  /** The determiner before the item being read, and the one before the previous item. */
  private determiner: string | null = null
  private lastDeterminer: string | null = null
  private afterJoiner = false
  /** False from a "without" until the first thing it rules out. */
  private hasItem = false
  /** True inside "skip ...", where a later "my" still belongs to the list. */
  private wholeList = false

  constructor(
    private readonly draft: Draft,
    private readonly today: string,
    private readonly soft: boolean,
    continuesExclusion: boolean,
    continuesWholeList: boolean
  ) {
    this.polarity = continuesExclusion ? 'exclude' : soft ? 'prefer' : 'include'
    this.hasItem = continuesExclusion
    this.wholeList = continuesExclusion && continuesWholeList
  }

  /** Reads one clause and answers whether it ended inside an exclusion. */
  read(lexemes: readonly Lexeme[]): boolean {
    lexemes.forEach((lexeme, index) => {
      this.accept(lexeme, lexemes[index - 1], lexemes[index + 1])
      this.afterJoiner = lexeme.kind === 'word' && JOINERS.has(lexeme.value)
    })
    this.flush()
    return this.polarity === 'exclude'
  }

  private accept(lexeme: Lexeme, previous?: Lexeme, next?: Lexeme) {
    switch (lexeme.kind) {
      case 'polarity':
        return this.open(lexeme.value, previous, LIST_VERBS.has(lexeme.word))
      case 'color':
        return this.addColor(lexeme.value, previous)
      case 'material':
        this.startItem()
        if (this.afterJoiner && this.colors.length && !this.materials.length)
          this.eitherDetail = true
        this.materials.push(lexeme.value)
        return
      case 'garment':
        return this.addGarment(lexeme.value)
      case 'weather':
        return this.addWeather(lexeme, next)
      case 'moment':
        return this.addMoment(lexeme)
      case 'weekday':
        return this.addWeekday(
          lexeme.value,
          previous?.kind === 'word' && previous.value === 'next'
        )
      case 'word':
        return this.addWord(lexeme.value)
    }
  }

  private get isBareExclusion() {
    return this.polarity === 'exclude' && !this.hasItem
  }

  private open(polarity: Polarity, previous?: Lexeme, wholeList = false) {
    // "don't want to wear heels", "avoid wearing heels": the verb belongs to the "without".
    if (polarity !== 'exclude' && this.isBareExclusion && !this.afterJoiner) return
    // "no shoes with heels" narrows the shoes that are ruled out.
    if (
      polarity === 'include' &&
      this.polarity === 'exclude' &&
      this.last &&
      previous?.kind === 'garment' &&
      !this.afterJoiner
    ) {
      this.narrowing = this.lastTerms
    } else {
      this.narrowing = []
    }
    this.flush()
    this.last = null
    this.hasItem = false
    this.lastDeterminer = null
    this.determiner = null
    this.polarity = this.soft && polarity === 'include' ? 'prefer' : polarity
    this.wholeList = wholeList
  }
  private narrowing: readonly ClosetTerm[] = []

  private startItem() {
    this.hasItem = true
    if (this.determiner) {
      this.lastDeterminer = this.determiner
      this.determiner = null
    }
  }

  /** "a jacket in black" colors the garment before it; any other color waits for its garment. */
  private addColor(color: GarmentColorFamily, previous?: Lexeme) {
    this.startItem()
    const { last } = this
    if (last && !last.color && previous?.kind === 'word' && previous.value === 'in') {
      last.color = color
      return
    }
    if (this.afterJoiner && this.materials.length && !this.colors.length)
      this.eitherDetail = true
    this.colors.push(color)
  }

  private addGarment(garment: ClosetGarmentWord) {
    this.startItem()
    const widerDetails = this.narrow(garment)
    const { colors, materials, eitherDetail, draft, polarity } = this
    this.clearDetails()
    this.lastTerms = []
    draft.lastGarment = garment
    const isChoice = colors.length > 1 || materials.length > 1 || eitherDetail
    if (isChoice && polarity !== 'exclude') {
      // "a black or blue jacket" needs one jacket and likes either color.
      for (const color of colors) addTerm(draft, 'prefer', { garment, color })
      for (const material of materials) addTerm(draft, 'prefer', { garment, material })
      this.addLast({ garment })
      return
    }
    // "no black or white shoes" rules out both kinds of shoes and nothing else.
    const details: ClosetTerm[] = eitherDetail
      ? [
          ...colors.map((color) => ({ color })),
          ...materials.map((material) => ({ material })),
        ]
      : (colors.length ? colors : [undefined]).flatMap((color) =>
          (materials.length ? materials : [undefined]).map((material) => ({
            ...(color && { color }),
            ...(material && { material }),
          }))
        )
    for (const wider of widerDetails)
      for (const detail of details) this.addLast({ ...wider, ...detail, garment })
  }

  private addLast(term: ClosetTerm) {
    addTerm(this.draft, this.polarity, term)
    this.last = term
    this.lastTerms.push(term)
  }

  /**
   * Turns an excluded "black shoes" followed by "with heels" into "black heels". Answers the
   * color and fabric of each term it replaced, or one empty detail when it replaced none.
   */
  private narrow(garment: ClosetGarmentWord): readonly ClosetTerm[] {
    const widerTerms = this.narrowing
    this.narrowing = []
    const [wider] = widerTerms
    if (!wider?.garment || garment === wider.garment) return [{}]
    const rule = closetGarmentRule(wider.garment)
    if (
      rule.confirmedBy !== 'category' ||
      rule.category !== closetGarmentRule(garment).category
    )
      return [{}]
    // The same rule stated on its own earlier is another object, and it stays.
    const { terms } = this.draft
    terms.exclude = terms.exclude.filter((term) => !widerTerms.includes(term))
    this.polarity = 'exclude'
    return widerTerms.map(({ color, material }) => ({
      ...(color && { color }),
      ...(material && { material }),
    }))
  }

  /** "warm jacket" describes the piece and "not cold" sets no weather. Neither is usable. */
  private addWeather(
    { value, word }: Extract<Lexeme, { kind: 'weather' }>,
    next?: Lexeme
  ) {
    if ((next && isItem(next)) || this.isBareExclusion) {
      this.draft.unrecognized.push(word)
      return
    }
    this.draft.weather.add(value)
    this.draft.understood = true
    // "cool evening" is one weather phrase that also names a time.
    const moment = own(CLOSET_MOMENT_WORDS, word.split(' ').at(-1)!)
    if (moment) this.addMoment({ kind: 'moment', word, ...moment })
  }

  private addMoment({
    occasion,
    period,
    day,
    word,
  }: Extract<Lexeme, { kind: 'moment' }>) {
    const { draft } = this
    if (this.isBareExclusion) {
      draft.unrecognized.push(word)
      return
    }
    draft.occasion ??= occasion ?? null
    if (occasion) draft.usualPeriod ??= period ?? null
    else draft.period ??= period ?? null
    if (day !== undefined) draft.date ??= addClosetDays(this.today, day)
    draft.understood = true
  }

  private addWeekday(weekday: number, isNextWeek: boolean) {
    const { draft } = this
    if (this.isBareExclusion) {
      draft.unrecognized.push(CLOSET_WEEKDAYS[weekday]!)
      return
    }
    const current = new Date(`${this.today}T00:00:00Z`).getUTCDay()
    const days = ((weekday - current + 7) % 7) + (isNextWeek ? 7 : 0)
    draft.date ??= addClosetDays(this.today, days)
    draft.understood = true
  }

  private addWord(word: string) {
    const { draft } = this
    if ((word === 'one' || word === 'ones') && draft.lastGarment && this.hasPending) {
      this.addGarment(draft.lastGarment)
      return
    }
    if (DETERMINERS.has(word)) {
      if (
        this.afterJoiner &&
        this.polarity === 'exclude' &&
        !this.wholeList &&
        word !== this.lastDeterminer
      )
        this.open('include')
      this.determiner = word
    }
    if (!CLOSET_IGNORED_WORDS.has(word)) draft.unrecognized.push(word)
  }

  private get hasPending() {
    return this.colors.length > 0 || this.materials.length > 0
  }

  private clearDetails() {
    this.colors = []
    this.materials = []
    this.eitherDetail = false
  }

  private flush() {
    const { colors, materials, eitherDetail } = this
    this.clearDetails()
    // "no black leather" is one rule; "blue linen" is two wishes.
    if (
      this.polarity === 'exclude' &&
      !eitherDetail &&
      colors.length === 1 &&
      materials.length === 1
    ) {
      addTerm(this.draft, this.polarity, { color: colors[0], material: materials[0] })
      return
    }
    for (const color of colors) addTerm(this.draft, this.polarity, { color })
    for (const material of materials) addTerm(this.draft, this.polarity, { material })
  }
}

const hasListVerb = (lexemes: readonly Lexeme[]) =>
  lexemes.some((lexeme) => lexeme.kind === 'polarity' && LIST_VERBS.has(lexeme.word))

/** Names items, and maybe a day or time, and nothing that starts a new request. */
const isBareList = (lexemes: readonly Lexeme[], wholeList: boolean) =>
  lexemes.some(isItem) &&
  lexemes.every(
    (lexeme) =>
      isItem(lexeme) ||
      lexeme.kind === 'moment' ||
      lexeme.kind === 'weekday' ||
      (lexeme.kind === 'word' &&
        (JOINERS.has(lexeme.value) ||
          lexeme.value === 'the' ||
          (wholeList && DETERMINERS.has(lexeme.value))))
  )

/**
 * How many clauses after `from` finish its exclusion: "no heels, sandals or boots" is one list,
 * while "no heels, boots instead" and "no heels, black jacket" are a rule and a request.
 */
function exclusionReach(lexed: readonly (readonly Lexeme[])[], from: number): number {
  const joinsAll = hasListVerb(lexed[from]!)
  for (
    let index = from + 1;
    index < lexed.length && isBareList(lexed[index]!, joinsAll);
    index += 1
  ) {
    const closes = lexed[index]!.some(
      (lexeme) =>
        lexeme.kind === 'word' &&
        (['or', 'nor'].includes(lexeme.value) || (joinsAll && lexeme.value === 'and'))
    )
    if (closes) return index
  }
  return from
}

function readSentence(sentence: string, draft: Draft, today: string) {
  const clauses = sentence.split(',')
  const lexed = clauses.map(lexClause)
  let excludedUntil = -1
  let wholeList = false
  lexed.forEach((lexemes, index) => {
    const soft = /\bif (possible|you can|it works)\b/.test(clauses[index]!)
    const continues = index <= excludedUntil
    const reader = new ClauseReader(draft, today, soft, continues, wholeList)
    if (reader.read(lexemes) && !continues) {
      excludedUntil = exclusionReach(lexed, index)
      wholeList = hasListVerb(lexemes)
    }
  })
}

function describedWeather(
  words: ReadonlySet<ClosetWeatherWord>
): ClosetWeatherKey | null {
  if (words.has('rain')) {
    if (words.has('cold')) return 'cool-rainy'
    return words.has('warm') ? 'warm-rainy' : 'mild-rainy'
  }
  if (words.has('wind')) return 'cool-windy'
  if (words.has('cold')) return 'cool-dry'
  if (words.has('warm')) return 'warm-dry'
  return words.has('mild') ? 'mild-dry' : null
}

const CATALOG_REQUEST =
  /\b(with|include|including|use|add|allow) (some |the )?(catalog|example|sample)s?\b/
const EXCLUSION_WORDS = Object.keys(POLARITY_WORDS).filter(
  (word) => POLARITY_WORDS[word] === 'exclude'
)
/** A refusal reaches the catalog unless "and use ..." starts a new request in between. */
const CATALOG_REFUSED = new RegExp(
  `\\b(?:${EXCLUSION_WORDS.join('|')})\\b(?:(?!\\band (?:use|add|include|allow)\\b)[^,.;!?])*\\b(?:catalog|example|sample)s?\\b`
)
const OWNED_ONLY = /\b(only|just) (my|own|owned)\b|\b(owned|own clothes|my closet) only\b/

/** Reads one request. `today` is the member's local date, `YYYY-MM-DD`. */
export function parseClosetRequest(text: string, today: string): ClosetConstraints {
  const base = emptyClosetConstraints(today)
  const source = normalize(text)
  if (!source.trim()) return base
  const draft: Draft = {
    occasion: null,
    period: null,
    usualPeriod: null,
    date: null,
    weather: new Set(),
    terms: { include: [], exclude: [], prefer: [] },
    lastGarment: null,
    unrecognized: [],
    understood: false,
  }
  const wantsCatalog = CATALOG_REQUEST.test(source) && !CATALOG_REFUSED.test(source)
  const ownedOnly = OWNED_ONLY.test(source)
  if (wantsCatalog || ownedOnly) draft.understood = true
  if (wantsCatalog && ownedOnly) draft.unrecognized.push('catalog')
  for (const sentence of source.split(/[.;:!?\n]+/)) readSentence(sentence, draft, today)
  return {
    ...base,
    occasion: draft.occasion,
    period: draft.period ?? draft.usualPeriod,
    date: draft.date ?? today,
    statedWeather: describedWeather(draft.weather),
    include: draft.terms.include,
    exclude: draft.terms.exclude,
    prefer: draft.terms.prefer,
    allowCatalog: wantsCatalog && !ownedOnly,
    unrecognized: [...new Set(draft.unrecognized)]
      .map((word) => word.slice(0, MAX_UNRECOGNIZED_LENGTH))
      .slice(0, MAX_UNRECOGNIZED),
    understood: draft.understood || draft.unrecognized.length === 0,
  }
}
