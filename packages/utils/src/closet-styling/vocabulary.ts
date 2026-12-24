// Story CC-9.1: the English words a closet request can use. `CLOSET_GARMENTS` says what the
// closet's tags can confirm about each garment word.
import type { GarmentColorFamily } from '../garment-color'
import type { GarmentSubtype } from '../sample-wardrobe/garment-subtypes'
import type {
  SampleArtKey,
  SampleGarmentCategory,
  SampleGarmentMaterial,
} from '../sample-wardrobe/types'
import type { ClosetOccasion, ClosetPeriod } from './request'

type GarmentWordRule = {
  category: SampleGarmentCategory
  /**
   * `category`: the category tag is enough ("jacket" is any outer layer).
   * A list: only these subtypes confirm it. An empty list means no tag can ("heels").
   */
  confirmedBy: 'category' | readonly GarmentSubtype[]
  material?: SampleGarmentMaterial
  /** Example pieces have fixed art, so their type is always known. */
  art: 'category' | readonly SampleArtKey[]
}

export const CLOSET_GARMENTS = {
  top: { category: 'top', confirmedBy: 'category', art: 'category' },
  bottom: { category: 'bottom', confirmedBy: 'category', art: 'category' },
  jacket: { category: 'outerwear', confirmedBy: 'category', art: 'category' },
  dress: { category: 'dress', confirmedBy: 'category', art: 'category' },
  shoes: { category: 'shoes', confirmedBy: 'category', art: 'category' },
  accessory: { category: 'accessory', confirmedBy: 'category', art: 'category' },
  camisole: { category: 'top', confirmedBy: ['camisole'], art: ['camisole'] },
  tank: { category: 'top', confirmedBy: ['tank'], art: ['tank'] },
  'crop-top': { category: 'top', confirmedBy: ['crop-top'], art: ['crop-top'] },
  shirt: { category: 'top', confirmedBy: [], art: ['shirt', 'blouse', 'polo'] },
  tee: { category: 'top', confirmedBy: [], art: ['tee'] },
  sweater: { category: 'top', confirmedBy: [], art: ['sweater'] },
  skirt: {
    category: 'bottom',
    confirmedBy: ['mini-skirt', 'midi-skirt', 'maxi-skirt'],
    art: ['skirt', 'pleated-skirt', 'mini-skirt', 'maxi-skirt'],
  },
  'mini-skirt': {
    category: 'bottom',
    confirmedBy: ['mini-skirt'],
    art: ['mini-skirt'],
  },
  'midi-skirt': { category: 'bottom', confirmedBy: ['midi-skirt'], art: ['skirt'] },
  'maxi-skirt': {
    category: 'bottom',
    confirmedBy: ['maxi-skirt'],
    art: ['maxi-skirt'],
  },
  leggings: { category: 'bottom', confirmedBy: ['leggings'], art: ['leggings'] },
  pants: { category: 'bottom', confirmedBy: [], art: ['trousers', 'jeans'] },
  jeans: { category: 'bottom', confirmedBy: [], material: 'denim', art: ['jeans'] },
  shorts: { category: 'bottom', confirmedBy: [], art: ['shorts'] },
  coat: { category: 'outerwear', confirmedBy: [], art: ['coat', 'trench', 'puffer'] },
  blazer: { category: 'outerwear', confirmedBy: ['blazer'], art: ['blazer'] },
  'moto-jacket': {
    category: 'outerwear',
    confirmedBy: ['moto-jacket'],
    art: ['moto-jacket'],
  },
  boots: {
    category: 'shoes',
    confirmedBy: ['moto-boots', 'ankle-boots', 'knee-boots'],
    art: ['boots', 'moto-boots', 'knee-boots'],
  },
  'moto-boots': { category: 'shoes', confirmedBy: ['moto-boots'], art: ['moto-boots'] },
  'ankle-boots': { category: 'shoes', confirmedBy: ['ankle-boots'], art: ['boots'] },
  'knee-boots': { category: 'shoes', confirmedBy: ['knee-boots'], art: ['knee-boots'] },
  heels: { category: 'shoes', confirmedBy: [], art: [] },
  flats: { category: 'shoes', confirmedBy: [], art: ['loafers'] },
  sneakers: { category: 'shoes', confirmedBy: [], art: ['sneakers'] },
  sandals: { category: 'shoes', confirmedBy: [], art: ['sandals'] },
  loafers: { category: 'shoes', confirmedBy: [], art: ['loafers'] },
  'dress-shoes': { category: 'shoes', confirmedBy: [], art: ['loafers'] },
  tights: { category: 'accessory', confirmedBy: ['tights'], art: ['tights'] },
  socks: { category: 'accessory', confirmedBy: ['socks'], art: ['socks'] },
  scarf: { category: 'accessory', confirmedBy: [], art: ['scarf'] },
  hat: { category: 'accessory', confirmedBy: [], art: ['beanie'] },
  bag: { category: 'accessory', confirmedBy: [], art: ['tote'] },
} as const satisfies Record<string, GarmentWordRule>

export type ClosetGarmentWord = keyof typeof CLOSET_GARMENTS

export function closetGarmentRule(word: ClosetGarmentWord): GarmentWordRule {
  return CLOSET_GARMENTS[word]
}

export const CLOSET_GARMENT_WORDS: Readonly<Record<string, ClosetGarmentWord>> = {
  top: 'top',
  tops: 'top',
  bottom: 'bottom',
  bottoms: 'bottom',
  jacket: 'jacket',
  jackets: 'jacket',
  outerwear: 'jacket',
  'outer layer': 'jacket',
  layer: 'jacket',
  layers: 'jacket',
  dress: 'dress',
  dresses: 'dress',
  gown: 'dress',
  shoe: 'shoes',
  shoes: 'shoes',
  footwear: 'shoes',
  accessory: 'accessory',
  accessories: 'accessory',
  camisole: 'camisole',
  camisoles: 'camisole',
  cami: 'camisole',
  tank: 'tank',
  tanks: 'tank',
  'tank top': 'tank',
  'tank tops': 'tank',
  'crop top': 'crop-top',
  'crop tops': 'crop-top',
  'cropped top': 'crop-top',
  shirt: 'shirt',
  shirts: 'shirt',
  'button down': 'shirt',
  blouse: 'shirt',
  blouses: 'shirt',
  tee: 'tee',
  tees: 'tee',
  tshirt: 'tee',
  tshirts: 'tee',
  't shirt': 'tee',
  't shirts': 'tee',
  sweater: 'sweater',
  sweaters: 'sweater',
  jumper: 'sweater',
  pullover: 'sweater',
  cardigan: 'sweater',
  hoodie: 'sweater',
  sweatshirt: 'sweater',
  skirt: 'skirt',
  skirts: 'skirt',
  miniskirt: 'mini-skirt',
  miniskirts: 'mini-skirt',
  'mini skirt': 'mini-skirt',
  'mini skirts': 'mini-skirt',
  'midi skirt': 'midi-skirt',
  'midi skirts': 'midi-skirt',
  'maxi skirt': 'maxi-skirt',
  'maxi skirts': 'maxi-skirt',
  'long skirt': 'maxi-skirt',
  leggings: 'leggings',
  pants: 'pants',
  trouser: 'pants',
  trousers: 'pants',
  slacks: 'pants',
  chinos: 'pants',
  jeans: 'jeans',
  shorts: 'shorts',
  coat: 'coat',
  coats: 'coat',
  parka: 'coat',
  trench: 'coat',
  'trench coat': 'coat',
  raincoat: 'coat',
  puffer: 'coat',
  'puffer jacket': 'coat',
  blazer: 'blazer',
  blazers: 'blazer',
  'moto jacket': 'moto-jacket',
  'biker jacket': 'moto-jacket',
  'motorcycle jacket': 'moto-jacket',
  'dress shoes': 'dress-shoes',
  'dress shirt': 'shirt',
  'dress shirts': 'shirt',
  'dress pants': 'pants',
  'dress boots': 'boots',
  'shirt dress': 'dress',
  'sweater dress': 'dress',
  boot: 'boots',
  boots: 'boots',
  booties: 'ankle-boots',
  'ankle boots': 'ankle-boots',
  'moto boots': 'moto-boots',
  'biker boots': 'moto-boots',
  'knee boots': 'knee-boots',
  'knee high boots': 'knee-boots',
  'tall boots': 'knee-boots',
  heel: 'heels',
  heels: 'heels',
  'high heels': 'heels',
  stiletto: 'heels',
  stilettos: 'heels',
  pumps: 'heels',
  flat: 'flats',
  flats: 'flats',
  sneaker: 'sneakers',
  sneakers: 'sneakers',
  trainers: 'sneakers',
  sandal: 'sandals',
  sandals: 'sandals',
  loafer: 'loafers',
  loafers: 'loafers',
  tights: 'tights',
  sock: 'socks',
  socks: 'socks',
  scarf: 'scarf',
  scarves: 'scarf',
  hat: 'hat',
  hats: 'hat',
  beanie: 'hat',
  bag: 'bag',
  bags: 'bag',
  purse: 'bag',
  tote: 'bag',
}

export const CLOSET_COLOR_WORDS: Readonly<Record<string, GarmentColorFamily>> = {
  black: 'black',
  gray: 'gray',
  grey: 'gray',
  silver: 'gray',
  charcoal: 'gray',
  white: 'white',
  ivory: 'white',
  red: 'red',
  burgundy: 'red',
  maroon: 'red',
  orange: 'orange',
  yellow: 'yellow',
  mustard: 'yellow',
  green: 'green',
  olive: 'green',
  blue: 'blue',
  navy: 'blue',
  'navy blue': 'blue',
  purple: 'purple',
  lavender: 'purple',
  lilac: 'purple',
  pink: 'pink',
  brown: 'brown',
  chocolate: 'brown',
}

export const CLOSET_MATERIAL_WORDS: Readonly<Record<string, SampleGarmentMaterial>> = {
  cotton: 'cotton',
  wool: 'wool',
  woolen: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  jean: 'denim',
  fleece: 'fleece',
  silk: 'silk',
  silky: 'silk',
}

export type ClosetWeatherWord = 'cold' | 'mild' | 'warm' | 'rain' | 'wind'

export const CLOSET_WEATHER_WORDS: Readonly<Record<string, ClosetWeatherWord>> = {
  cold: 'cold',
  chilly: 'cold',
  'cool day': 'cold',
  'cool evening': 'cold',
  'cool night': 'cold',
  'cool out': 'cold',
  'cool outside': 'cold',
  'cool weather': 'cold',
  "it's cool": 'cold',
  freezing: 'cold',
  mild: 'mild',
  warm: 'warm',
  // "look hot" and "look cool" are not weather, so these need a second word.
  'hot day': 'warm',
  'hot out': 'warm',
  'hot outside': 'warm',
  'hot weather': 'warm',
  "it's hot": 'warm',
  rain: 'rain',
  rainy: 'rain',
  raining: 'rain',
  wet: 'rain',
  drizzle: 'rain',
  wind: 'wind',
  windy: 'wind',
  breezy: 'wind',
}

export type ClosetMoment = {
  occasion?: ClosetOccasion
  period?: ClosetPeriod
  /** Days from today. */
  day?: number
}

export const CLOSET_MOMENT_WORDS: Readonly<Record<string, ClosetMoment>> = {
  school: { occasion: 'school', period: 'morning' },
  class: { occasion: 'school', period: 'morning' },
  campus: { occasion: 'school' },
  work: { occasion: 'work', period: 'morning' },
  office: { occasion: 'work', period: 'morning' },
  meeting: { occasion: 'work' },
  interview: { occasion: 'work' },
  weekend: { occasion: 'weekend' },
  casual: { occasion: 'weekend' },
  errands: { occasion: 'weekend' },
  brunch: { occasion: 'weekend', period: 'midday' },
  dinner: { occasion: 'goingOut', period: 'evening' },
  dressy: { occasion: 'goingOut' },
  classy: { occasion: 'goingOut' },
  party: { occasion: 'goingOut', period: 'evening' },
  concert: { occasion: 'goingOut', period: 'evening' },
  date: { occasion: 'goingOut', period: 'evening' },
  'date night': { occasion: 'goingOut', period: 'evening' },
  'going out': { occasion: 'goingOut', period: 'evening' },
  'night out': { occasion: 'goingOut', period: 'evening' },
  breakfast: { period: 'morning' },
  morning: { period: 'morning' },
  lunch: { period: 'midday' },
  afternoon: { period: 'midday' },
  evening: { period: 'evening' },
  night: { period: 'evening' },
  today: { day: 0 },
  tonight: { day: 0, period: 'evening' },
  tomorrow: { day: 1 },
}

export const CLOSET_WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const

/** Everyday words that carry no constraint, so they are neither used nor reported. */
export const CLOSET_IGNORED_WORDS: ReadonlySet<string> = new Set(
  `a about after add all allow am an and any anything are around at back be because best but by can
  catalog closet clothes comfortable comfy could cute day do example examples fit for from get
  give go going good great have having help hey hi i i'd i'll i'm idea if in inside instead is it
  it's its just kind let like look looks love make me my need new next nice now of ok okay on one
  only or our out outdoors outfit outfits outside own owned pair park pick piece pieces place
  please plus possible put really sample samples see should show so some something style sweet
  than thank thanks that that's the them then there these they thing things think this those time
  to too up us very want warmly we we're week what when where which will works would year you
  your also later rather while`.split(/\s+/)
)

/** Real words one letter away from a known one. They are reported as unused, never corrected. */
export const CLOSET_KNOWN_WORDS: ReadonlySet<string> = new Set(
  `blank block blown boost booth branch brow bunch chill clash coast concept concern convert
  dressed dresser duress errand greed greet laser launch lawyer legging linden line lined linens
  liner park part parts parity paste patty porty puffy pulse pump pure purge railing raise raising
  scandal scar scare seater shift shire shirk short silky silly sink skill skip slack slacker
  speaker sports sporty stock street sundry sweat sweaty sweated tangs thank tight toady trainer
  trouble trouser trunk whine whole wide wine wind winter write wooden`.split(/\s+/)
)
