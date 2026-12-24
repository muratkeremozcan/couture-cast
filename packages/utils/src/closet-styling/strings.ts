// Story CC-9.1: Style my closet copy for every app locale.
import type { GarmentColorFamily } from '../garment-color'
import { formatPreviewString, resolveGuestPreviewLocale } from '../sample-wardrobe/format'
import { garmentSubtypeStrings } from '../sample-wardrobe/garment-subtype-strings'
import type { GuestPreviewLocale } from '../sample-wardrobe/strings'
import type {
  SampleGarmentCategory,
  SampleGarmentMaterial,
} from '../sample-wardrobe/types'
import type { ClosetPeriod, ClosetTerm } from './request'
import type { ClosetLookReason } from './select'
import type { ClosetGarmentWord } from './vocabulary'

/** Garment words that no category or subtype label already names. */
type ExtraWord =
  | 'heels'
  | 'flats'
  | 'sneakers'
  | 'sandals'
  | 'loafers'
  | 'dress-shoes'
  | 'boots'
  | 'shirt'
  | 'tee'
  | 'sweater'
  | 'skirt'
  | 'pants'
  | 'jeans'
  | 'shorts'
  | 'coat'
  | 'scarf'
  | 'hat'
  | 'bag'

export type ClosetStylingStrings = {
  title: string
  requestLabel: string
  requestHint: string
  submit: string
  controls: string
  occasion: string
  anyOccasion: string
  work: string
  day: string
  period: string
  anyTime: string
  weather: string
  weatherForecast: string
  weatherUnchecked: string
  coolDry: string
  include: string
  exclude: string
  prefer: string
  add: string
  remove: string
  allowCatalog: string
  owned: string
  example: string
  look: string
  save: string
  missing: string
  partial: string
  noLook: string
  unused: string
  notUnderstood: string
  emptyCloset: string
  choose: string
  notOwned: string
  contradiction: string
  sameSlot: string
  comfort: string
  protection: string
  forecastUnavailable: string
  forecastDiffers: string
  heldOut: string
  layerUnconfirmed: string
  slotExcluded: string
  found: string
  changed: string
  loading: string
  loadFailed: string
  retry: string
  /** English only: the text box is hidden in other locales. */
  examples: readonly string[]
  periods: Readonly<Record<ClosetPeriod, string>>
  reasons: Readonly<Record<ClosetLookReason, string>>
  words: Readonly<Record<ExtraWord, string>>
  materials: Readonly<Record<SampleGarmentMaterial, string>>
  colors: Readonly<Record<GarmentColorFamily, string>>
}

const en: ClosetStylingStrings = {
  title: 'Style my closet',
  requestLabel: 'What do you want to wear?',
  requestHint: 'Say what to use, what to leave out, and when.',
  examples: [
    'Dinner outside, use my black jacket, no heels',
    'School tomorrow, something blue',
    'Weekend brunch, no skirts',
  ],
  submit: 'Find looks',
  controls: 'Your request',
  occasion: 'Occasion',
  anyOccasion: 'Any',
  work: 'Work',
  day: 'Day',
  period: 'Time',
  anyTime: 'Any time',
  periods: {
    morning: 'Morning',
    midday: 'Midday',
    evening: 'Evening',
  },
  weather: 'Weather',
  weatherForecast: 'Use the forecast',
  weatherUnchecked: 'Do not check weather',
  coolDry: 'Cool and dry',
  include: 'Use',
  exclude: 'Leave out',
  prefer: 'Prefer',
  add: 'Add',
  remove: 'Remove {item}',
  allowCatalog: 'Fill gaps with example pieces',
  owned: 'Yours',
  example: 'Example, not in your closet',
  look: 'Look {number}',
  reasons: {
    requested: 'Uses the piece you asked for.',
    preferred: 'Matches what you prefer.',
    weather: 'Picked for the weather.',
    closet: 'Picked from your closet.',
  },
  save: 'Save look',
  missing: 'Missing: {items}',
  partial: 'This look is not complete, so it cannot be saved yet.',
  noLook: 'No pieces in your closet fit this request. Try changing it.',
  unused: 'Not used: {words}',
  notUnderstood:
    'We could not read that request. Try naming a piece, a color or a day, or use the controls.',
  emptyCloset: 'Your closet has no tagged pieces yet. Add or tag a few first.',
  choose: 'Which one is it: {item}?',
  notOwned: 'We could not find this in your closet: {item}.',
  contradiction: 'You asked to use {item} and to leave out {excluded}. Remove one.',
  sameSlot: 'These cannot go in one look: {items}. Remove one.',
  comfort:
    '{item} may feel uncomfortable in this weather. Remove it or change the weather.',
  protection:
    'We cannot tell if {item} handles wind or rain. Remove it or change the weather.',
  forecastUnavailable:
    'No forecast for this day. Pick the weather, or keep going without it.',
  forecastDiffers:
    'The forecast differs from the weather you described. Looks follow the forecast.',
  heldOut:
    'We cannot tell if these are {item}, so we left them out. Tap one to allow it.',
  layerUnconfirmed: 'Your outer layers may not handle wind or rain, so none was added.',
  slotExcluded:
    'Every piece we could use here is left out: {items}. Allow one to finish the look.',
  found: 'Looks found: {count}',
  changed: 'Your closet changed. Here are fresh looks.',
  loading: 'Checking your closet…',
  loadFailed: 'We could not load your closet.',
  retry: 'Try again',
  words: {
    heels: 'heels',
    flats: 'flats',
    sneakers: 'sneakers',
    sandals: 'sandals',
    loafers: 'loafers',
    'dress-shoes': 'dress shoes',
    boots: 'boots',
    shirt: 'shirt',
    tee: 'T-shirt',
    sweater: 'sweater',
    skirt: 'skirt',
    pants: 'pants',
    jeans: 'jeans',
    shorts: 'shorts',
    coat: 'coat',
    scarf: 'scarf',
    hat: 'hat',
    bag: 'bag',
  },
  materials: {
    cotton: 'cotton',
    wool: 'wool',
    linen: 'linen',
    leather: 'leather',
    denim: 'denim',
    fleece: 'fleece',
    synthetic: 'synthetic',
    down: 'down',
    silk: 'silk',
  },
  colors: {
    black: 'black',
    gray: 'gray',
    white: 'white',
    red: 'red',
    orange: 'orange',
    yellow: 'yellow',
    green: 'green',
    blue: 'blue',
    purple: 'purple',
    pink: 'pink',
    brown: 'brown',
  },
}

const strings: Readonly<Record<GuestPreviewLocale, ClosetStylingStrings>> = {
  'en-US': en,
  'en-CA': { ...en, colors: { ...en.colors, gray: 'grey' } },
  'es-419': {
    title: 'Combinar mi clóset',
    requestLabel: '¿Qué quieres usar?',
    requestHint: 'Di qué usar, qué dejar fuera y cuándo.',
    submit: 'Buscar conjuntos',
    controls: 'Tu pedido',
    occasion: 'Ocasión',
    anyOccasion: 'Cualquiera',
    work: 'Trabajo',
    day: 'Día',
    period: 'Hora',
    anyTime: 'Cualquier hora',
    weather: 'Clima',
    weatherForecast: 'Usar el pronóstico',
    weatherUnchecked: 'No revisar el clima',
    coolDry: 'Fresco y seco',
    include: 'Usar',
    exclude: 'Dejar fuera',
    prefer: 'Preferir',
    add: 'Agregar',
    remove: 'Quitar {item}',
    allowCatalog: 'Completar con prendas de ejemplo',
    owned: 'Tuya',
    example: 'Ejemplo, no está en tu clóset',
    look: 'Conjunto {number}',
    save: 'Guardar conjunto',
    missing: 'Falta: {items}',
    partial: 'Este conjunto no está completo, así que aún no se puede guardar.',
    noLook: 'Ninguna prenda de tu clóset cumple con este pedido. Prueba cambiarlo.',
    unused: 'No se usó: {words}',
    notUnderstood:
      'No pudimos leer el pedido. Nombra una prenda, un color o un día, o usa los controles.',
    emptyCloset:
      'Tu clóset aún no tiene prendas etiquetadas. Agrega o etiqueta algunas primero.',
    choose: '¿Cuál es: {item}?',
    notOwned: 'No encontramos esto en tu clóset: {item}.',
    contradiction: 'Pediste usar {item} y dejar fuera {excluded}. Quita una de las dos.',
    sameSlot: 'Esto no puede ir en un mismo conjunto: {items}. Quita algo.',
    comfort:
      'Con este clima, esto puede ser incómodo: {item}. Quítalo o cambia el clima.',
    protection:
      'No sabemos si esto protege del viento o la lluvia: {item}. Quítalo o cambia el clima.',
    forecastUnavailable:
      'No hay pronóstico para este día. Elige el clima o sigue sin él.',
    forecastDiffers:
      'El pronóstico es distinto al clima que describiste. Los conjuntos siguen el pronóstico.',
    heldOut:
      'No sabemos si estas prendas son: {item}. Las dejamos fuera. Toca una para permitirla.',
    layerUnconfirmed:
      'Tus abrigos quizá no protejan del viento o la lluvia, así que no agregamos ninguno.',
    slotExcluded:
      'Dejaste fuera todo lo que podríamos usar aquí: {items}. Permite algo para completar el conjunto.',
    found: 'Conjuntos encontrados: {count}',
    changed: 'Tu clóset cambió. Aquí tienes conjuntos nuevos.',
    loading: 'Revisando tu clóset…',
    loadFailed: 'No pudimos cargar tu clóset.',
    retry: 'Intentar de nuevo',
    periods: {
      morning: 'Mañana',
      midday: 'Mediodía',
      evening: 'Noche',
    },
    reasons: {
      requested: 'Usa la prenda que pediste.',
      preferred: 'Coincide con lo que prefieres.',
      weather: 'Elegido para el clima.',
      closet: 'Elegido de tu clóset.',
    },
    words: {
      heels: 'tacones',
      flats: 'zapatos bajos',
      sneakers: 'tenis',
      sandals: 'sandalias',
      loafers: 'mocasines',
      'dress-shoes': 'zapatos de vestir',
      boots: 'botas',
      shirt: 'camisa',
      tee: 'camiseta',
      sweater: 'suéter',
      skirt: 'falda',
      pants: 'pantalones',
      jeans: 'jeans',
      shorts: 'shorts',
      coat: 'abrigo',
      scarf: 'bufanda',
      hat: 'gorro',
      bag: 'bolso',
    },
    materials: {
      cotton: 'algodón',
      wool: 'lana',
      linen: 'lino',
      leather: 'cuero',
      denim: 'mezclilla',
      fleece: 'polar',
      synthetic: 'sintético',
      down: 'plumón',
      silk: 'seda',
    },
    colors: {
      black: 'negro',
      gray: 'gris',
      white: 'blanco',
      red: 'rojo',
      orange: 'naranja',
      yellow: 'amarillo',
      green: 'verde',
      blue: 'azul',
      purple: 'morado',
      pink: 'rosa',
      brown: 'café',
    },
    examples: [],
  },
  'fr-CA': {
    title: 'Agencer ma garde-robe',
    requestLabel: 'Que voulez-vous porter?',
    requestHint: 'Dites quoi utiliser, quoi éviter et quand.',
    submit: 'Trouver des tenues',
    controls: 'Votre demande',
    occasion: 'Occasion',
    anyOccasion: 'Toutes',
    work: 'Travail',
    day: 'Jour',
    period: 'Moment',
    anyTime: 'N’importe quand',
    weather: 'Météo',
    weatherForecast: 'Utiliser les prévisions',
    weatherUnchecked: 'Ne pas vérifier la météo',
    coolDry: 'Frais et sec',
    include: 'Utiliser',
    exclude: 'Éviter',
    prefer: 'Préférer',
    add: 'Ajouter',
    remove: 'Retirer {item}',
    allowCatalog: 'Compléter avec des vêtements en exemple',
    owned: 'À vous',
    example: 'Exemple, absent de votre garde-robe',
    look: 'Tenue {number}',
    save: 'Enregistrer la tenue',
    missing: 'Il manque : {items}',
    partial: 'Cette tenue est incomplète. Elle ne peut pas encore être enregistrée.',
    noLook:
      'Aucun vêtement de votre garde-robe ne convient à cette demande. Essayez de la modifier.',
    unused: 'Non utilisé : {words}',
    notUnderstood:
      'Nous n’avons pas compris la demande. Nommez un vêtement, une couleur ou un jour, ou utilisez les options.',
    emptyCloset:
      'Votre garde-robe n’a pas encore de vêtement étiqueté. Ajoutez-en ou étiquetez-en d’abord.',
    choose: 'Lequel est-ce : {item}?',
    notOwned: 'Introuvable dans votre garde-robe : {item}.',
    contradiction:
      'Vous demandez à la fois d’utiliser {item} et d’éviter {excluded}. Retirez l’un des deux.',
    sameSlot: 'Ceci ne va pas dans une même tenue : {items}. Retirez un élément.',
    comfort:
      'Peut être inconfortable par ce temps : {item}. Retirez-le ou changez la météo.',
    protection:
      'Protection contre le vent ou la pluie inconnue : {item}. Retirez-le ou changez la météo.',
    forecastUnavailable:
      'Aucune prévision pour ce jour. Choisissez la météo ou continuez sans elle.',
    forecastDiffers:
      'Les prévisions diffèrent de la météo décrite. Les tenues suivent les prévisions.',
    heldOut:
      'Impossible de savoir si ces pièces correspondent à : {item}. Elles sont exclues. Touchez-en une pour l’autoriser.',
    layerUnconfirmed:
      'Vos vêtements d’extérieur ne protègent peut-être pas du vent ou de la pluie. Aucun n’a été ajouté.',
    slotExcluded:
      'Tout ce que nous pourrions utiliser ici est exclu : {items}. Autorisez une pièce pour compléter la tenue.',
    found: 'Tenues trouvées : {count}',
    changed: 'Votre garde-robe a changé. Voici de nouvelles tenues.',
    loading: 'Vérification de votre garde-robe…',
    loadFailed: 'Impossible de charger votre garde-robe.',
    retry: 'Réessayer',
    periods: {
      morning: 'Matin',
      midday: 'Midi',
      evening: 'Soir',
    },
    reasons: {
      requested: 'Utilise le vêtement demandé.',
      preferred: 'Correspond à vos préférences.',
      weather: 'Choisie pour la météo.',
      closet: 'Choisie dans votre garde-robe.',
    },
    words: {
      heels: 'talons',
      flats: 'chaussures plates',
      sneakers: 'espadrilles',
      sandals: 'sandales',
      loafers: 'mocassins',
      'dress-shoes': 'chaussures habillées',
      boots: 'bottes',
      shirt: 'chemise',
      tee: 't-shirt',
      sweater: 'chandail',
      skirt: 'jupe',
      pants: 'pantalon',
      jeans: 'jean',
      shorts: 'short',
      coat: 'manteau',
      scarf: 'foulard',
      hat: 'tuque',
      bag: 'sac',
    },
    materials: {
      cotton: 'coton',
      wool: 'laine',
      linen: 'lin',
      leather: 'cuir',
      denim: 'denim',
      fleece: 'molleton',
      synthetic: 'synthétique',
      down: 'duvet',
      silk: 'soie',
    },
    colors: {
      black: 'noir',
      gray: 'gris',
      white: 'blanc',
      red: 'rouge',
      orange: 'orange',
      yellow: 'jaune',
      green: 'vert',
      blue: 'bleu',
      purple: 'violet',
      pink: 'rose',
      brown: 'marron',
    },
    examples: [],
  },
  'fr-FR': {
    title: 'Agencer ma garde-robe',
    requestLabel: 'Que voulez-vous porter ?',
    requestHint: 'Dites quoi utiliser, quoi éviter et quand.',
    submit: 'Trouver des tenues',
    controls: 'Votre demande',
    occasion: 'Occasion',
    anyOccasion: 'Toutes',
    work: 'Travail',
    day: 'Jour',
    period: 'Moment',
    anyTime: 'N’importe quand',
    weather: 'Météo',
    weatherForecast: 'Utiliser les prévisions',
    weatherUnchecked: 'Ne pas vérifier la météo',
    coolDry: 'Frais et sec',
    include: 'Utiliser',
    exclude: 'Éviter',
    prefer: 'Préférer',
    add: 'Ajouter',
    remove: 'Retirer {item}',
    allowCatalog: 'Compléter avec des vêtements en exemple',
    owned: 'À vous',
    example: 'Exemple, absent de votre garde-robe',
    look: 'Tenue {number}',
    save: 'Enregistrer la tenue',
    missing: 'Il manque : {items}',
    partial: 'Cette tenue est incomplète. Elle ne peut pas encore être enregistrée.',
    noLook:
      'Aucun vêtement de votre garde-robe ne convient à cette demande. Essayez de la modifier.',
    unused: 'Non utilisé : {words}',
    notUnderstood:
      'Nous n’avons pas compris la demande. Nommez un vêtement, une couleur ou un jour, ou utilisez les options.',
    emptyCloset:
      'Votre garde-robe n’a pas encore de vêtement étiqueté. Ajoutez-en ou étiquetez-en d’abord.',
    choose: 'Lequel est-ce : {item} ?',
    notOwned: 'Introuvable dans votre garde-robe : {item}.',
    contradiction:
      'Vous demandez à la fois d’utiliser {item} et d’éviter {excluded}. Retirez l’un des deux.',
    sameSlot: 'Ceci ne va pas dans une même tenue : {items}. Retirez un élément.',
    comfort:
      'Peut être inconfortable par ce temps : {item}. Retirez-le ou changez la météo.',
    protection:
      'Protection contre le vent ou la pluie inconnue : {item}. Retirez-le ou changez la météo.',
    forecastUnavailable:
      'Aucune prévision pour ce jour. Choisissez la météo ou continuez sans elle.',
    forecastDiffers:
      'Les prévisions diffèrent de la météo décrite. Les tenues suivent les prévisions.',
    heldOut:
      'Impossible de savoir si ces pièces correspondent à : {item}. Elles sont exclues. Touchez-en une pour l’autoriser.',
    layerUnconfirmed:
      'Vos vêtements d’extérieur ne protègent peut-être pas du vent ou de la pluie. Aucun n’a été ajouté.',
    slotExcluded:
      'Tout ce que nous pourrions utiliser ici est exclu : {items}. Autorisez une pièce pour compléter la tenue.',
    found: 'Tenues trouvées : {count}',
    changed: 'Votre garde-robe a changé. Voici de nouvelles tenues.',
    loading: 'Vérification de votre garde-robe…',
    loadFailed: 'Impossible de charger votre garde-robe.',
    retry: 'Réessayer',
    periods: {
      morning: 'Matin',
      midday: 'Midi',
      evening: 'Soir',
    },
    reasons: {
      requested: 'Utilise le vêtement demandé.',
      preferred: 'Correspond à vos préférences.',
      weather: 'Choisie pour la météo.',
      closet: 'Choisie dans votre garde-robe.',
    },
    words: {
      heels: 'talons',
      flats: 'chaussures plates',
      sneakers: 'baskets',
      sandals: 'sandales',
      loafers: 'mocassins',
      'dress-shoes': 'chaussures habillées',
      boots: 'bottes',
      shirt: 'chemise',
      tee: 't-shirt',
      sweater: 'pull',
      skirt: 'jupe',
      pants: 'pantalon',
      jeans: 'jean',
      shorts: 'short',
      coat: 'manteau',
      scarf: 'écharpe',
      hat: 'bonnet',
      bag: 'sac',
    },
    materials: {
      cotton: 'coton',
      wool: 'laine',
      linen: 'lin',
      leather: 'cuir',
      denim: 'denim',
      fleece: 'polaire',
      synthetic: 'synthétique',
      down: 'duvet',
      silk: 'soie',
    },
    colors: {
      black: 'noir',
      gray: 'gris',
      white: 'blanc',
      red: 'rouge',
      orange: 'orange',
      yellow: 'jaune',
      green: 'vert',
      blue: 'bleu',
      purple: 'violet',
      pink: 'rose',
      brown: 'marron',
    },
    examples: [],
  },
  'tr-TR': {
    title: 'Dolabımla kombin yap',
    requestLabel: 'Ne giymek istiyorsun?',
    requestHint: 'Neyi kullanacağını, neyi istemediğini ve zamanı söyle.',
    submit: 'Kombin bul',
    controls: 'İsteğin',
    occasion: 'Durum',
    anyOccasion: 'Hepsi',
    work: 'İş',
    day: 'Gün',
    period: 'Zaman',
    anyTime: 'Herhangi bir saat',
    weather: 'Hava',
    weatherForecast: 'Hava tahminini kullan',
    weatherUnchecked: 'Havayı kontrol etme',
    coolDry: 'Serin ve kuru',
    include: 'Kullan',
    exclude: 'Kullanma',
    prefer: 'Tercih et',
    add: 'Ekle',
    remove: 'Kaldır: {item}',
    allowCatalog: 'Boşlukları örnek parçalarla doldur',
    owned: 'Senin',
    example: 'Örnek, dolabında yok',
    look: 'Kombin {number}',
    save: 'Kombini kaydet',
    missing: 'Eksik: {items}',
    partial: 'Bu kombin tamam değil, bu yüzden henüz kaydedilemez.',
    noLook: 'Dolabında bu isteğe uyan parça yok. İsteği değiştirmeyi dene.',
    unused: 'Kullanılmadı: {words}',
    notUnderstood:
      'İsteği anlayamadık. Bir parça, renk veya gün yaz ya da seçenekleri kullan.',
    emptyCloset:
      'Dolabında henüz etiketli parça yok. Önce birkaç parça ekle veya etiketle.',
    choose: 'Hangisi: {item}?',
    notOwned: 'Dolabında bulamadık: {item}.',
    contradiction:
      'Hem {item} kullanmak hem {excluded} kullanmamak istedin. Birini kaldır.',
    sameSlot: 'Bunlar aynı kombinde olmaz: {items}. Birini kaldır.',
    comfort: 'Bu havada rahatsız edebilir: {item}. Kaldır veya havayı değiştir.',
    protection:
      'Rüzgâra veya yağmura dayanır mı bilmiyoruz: {item}. Kaldır veya havayı değiştir.',
    forecastUnavailable: 'Bu gün için tahmin yok. Havayı seç veya onsuz devam et.',
    forecastDiffers: 'Tahmin, anlattığın havadan farklı. Kombinler tahmine göre seçildi.',
    heldOut:
      'Bunların şu olup olmadığını bilmiyoruz: {item}. Dışarıda bıraktık. İzin vermek için birine dokun.',
    layerUnconfirmed:
      'Dış giysilerin rüzgâra veya yağmura dayanmayabilir, bu yüzden eklemedik.',
    slotExcluded:
      'Burada kullanabileceğimiz her parça dışarıda: {items}. Kombini tamamlamak için birine izin ver.',
    found: 'Bulunan kombin: {count}',
    changed: 'Dolabın değişti. İşte yeni kombinler.',
    loading: 'Dolabın kontrol ediliyor…',
    loadFailed: 'Dolabın yüklenemedi.',
    retry: 'Tekrar dene',
    periods: {
      morning: 'Sabah',
      midday: 'Öğle',
      evening: 'Akşam',
    },
    reasons: {
      requested: 'İstediğin parçayı kullanıyor.',
      preferred: 'Tercihine uyuyor.',
      weather: 'Havaya göre seçildi.',
      closet: 'Dolabından seçildi.',
    },
    words: {
      heels: 'topuklu ayakkabı',
      flats: 'düz ayakkabı',
      sneakers: 'spor ayakkabı',
      sandals: 'sandalet',
      loafers: 'loafer',
      'dress-shoes': 'klasik ayakkabı',
      boots: 'bot',
      shirt: 'gömlek',
      tee: 'tişört',
      sweater: 'kazak',
      skirt: 'etek',
      pants: 'pantolon',
      jeans: 'kot pantolon',
      shorts: 'şort',
      coat: 'palto',
      scarf: 'atkı',
      hat: 'şapka',
      bag: 'çanta',
    },
    materials: {
      cotton: 'pamuk',
      wool: 'yün',
      linen: 'keten',
      leather: 'deri',
      denim: 'denim',
      fleece: 'polar',
      synthetic: 'sentetik',
      down: 'kaz tüyü',
      silk: 'ipek',
    },
    colors: {
      black: 'siyah',
      gray: 'gri',
      white: 'beyaz',
      red: 'kırmızı',
      orange: 'turuncu',
      yellow: 'sarı',
      green: 'yeşil',
      blue: 'mavi',
      purple: 'mor',
      pink: 'pembe',
      brown: 'kahverengi',
    },
    examples: [],
  },
  'de-DE': {
    title: 'Meinen Schrank stylen',
    requestLabel: 'Was möchtest du tragen?',
    requestHint: 'Sag, was du nutzen willst, was nicht, und wann.',
    submit: 'Looks finden',
    controls: 'Deine Anfrage',
    occasion: 'Anlass',
    anyOccasion: 'Alle',
    work: 'Arbeit',
    day: 'Tag',
    period: 'Zeit',
    anyTime: 'Jederzeit',
    weather: 'Wetter',
    weatherForecast: 'Vorhersage nutzen',
    weatherUnchecked: 'Wetter nicht prüfen',
    coolDry: 'Kühl und trocken',
    include: 'Verwenden',
    exclude: 'Weglassen',
    prefer: 'Bevorzugen',
    add: 'Hinzufügen',
    remove: '{item} entfernen',
    allowCatalog: 'Lücken mit Beispielteilen füllen',
    owned: 'Gehört dir',
    example: 'Beispiel, nicht in deinem Schrank',
    look: 'Look {number}',
    save: 'Look speichern',
    missing: 'Es fehlt: {items}',
    partial: 'Dieser Look ist nicht vollständig und kann noch nicht gespeichert werden.',
    noLook: 'Kein Teil in deinem Schrank passt zu dieser Anfrage. Ändere sie.',
    unused: 'Nicht verwendet: {words}',
    notUnderstood:
      'Wir konnten die Anfrage nicht lesen. Nenne ein Teil, eine Farbe oder einen Tag, oder nutze die Auswahl.',
    emptyCloset:
      'In deinem Schrank sind noch keine getaggten Teile. Füge zuerst welche hinzu oder tagge sie.',
    choose: 'Welches Teil ist gemeint: {item}?',
    notOwned: 'Nicht in deinem Schrank gefunden: {item}.',
    contradiction:
      'Du möchtest {item} verwenden und {excluded} weglassen. Entferne eins davon.',
    sameSlot: 'Das passt nicht in einen Look: {items}. Entferne etwas.',
    comfort:
      'Bei diesem Wetter vielleicht unangenehm: {item}. Entferne es oder ändere das Wetter.',
    protection:
      'Unklar, ob es Wind oder Regen abhält: {item}. Entferne es oder ändere das Wetter.',
    forecastUnavailable:
      'Keine Vorhersage für diesen Tag. Wähle das Wetter oder mach ohne weiter.',
    forecastDiffers:
      'Die Vorhersage weicht von deinem Wetter ab. Die Looks folgen der Vorhersage.',
    heldOut:
      'Unklar, ob das hier gemeint ist: {item}. Wir haben diese Teile weggelassen. Tippe auf eins, um es zu erlauben.',
    layerUnconfirmed:
      'Deine Jacken halten Wind oder Regen vielleicht nicht ab, deshalb ist keine dabei.',
    slotExcluded:
      'Alles, was hier passen würde, ist weggelassen: {items}. Erlaube etwas, um den Look zu vervollständigen.',
    found: 'Gefundene Looks: {count}',
    changed: 'Dein Schrank hat sich geändert. Hier sind neue Looks.',
    loading: 'Dein Schrank wird geprüft…',
    loadFailed: 'Dein Schrank konnte nicht geladen werden.',
    retry: 'Erneut versuchen',
    periods: {
      morning: 'Morgen',
      midday: 'Mittag',
      evening: 'Abend',
    },
    reasons: {
      requested: 'Nutzt das gewünschte Teil.',
      preferred: 'Passt zu deinen Vorlieben.',
      weather: 'Passend zum Wetter gewählt.',
      closet: 'Aus deinem Schrank gewählt.',
    },
    words: {
      heels: 'High Heels',
      flats: 'flache Schuhe',
      sneakers: 'Sneaker',
      sandals: 'Sandalen',
      loafers: 'Loafer',
      'dress-shoes': 'elegante Schuhe',
      boots: 'Stiefel',
      shirt: 'Hemd',
      tee: 'T-Shirt',
      sweater: 'Pullover',
      skirt: 'Rock',
      pants: 'Hose',
      jeans: 'Jeans',
      shorts: 'Shorts',
      coat: 'Mantel',
      scarf: 'Schal',
      hat: 'Mütze',
      bag: 'Tasche',
    },
    materials: {
      cotton: 'Baumwolle',
      wool: 'Wolle',
      linen: 'Leinen',
      leather: 'Leder',
      denim: 'Denim',
      fleece: 'Fleece',
      synthetic: 'Synthetik',
      down: 'Daunen',
      silk: 'Seide',
    },
    colors: {
      black: 'Schwarz',
      gray: 'Grau',
      white: 'Weiß',
      red: 'Rot',
      orange: 'Orange',
      yellow: 'Gelb',
      green: 'Grün',
      blue: 'Blau',
      purple: 'Lila',
      pink: 'Rosa',
      brown: 'Braun',
    },
    examples: [],
  },
  'it-IT': {
    title: 'Abbina il mio armadio',
    requestLabel: 'Cosa vuoi indossare?',
    requestHint: 'Di’ cosa usare, cosa evitare e quando.',
    submit: 'Trova look',
    controls: 'La tua richiesta',
    occasion: 'Occasione',
    anyOccasion: 'Tutte',
    work: 'Lavoro',
    day: 'Giorno',
    period: 'Orario',
    anyTime: 'Qualsiasi ora',
    weather: 'Meteo',
    weatherForecast: 'Usa le previsioni',
    weatherUnchecked: 'Non controllare il meteo',
    coolDry: 'Fresco e asciutto',
    include: 'Usa',
    exclude: 'Evita',
    prefer: 'Preferisci',
    add: 'Aggiungi',
    remove: 'Rimuovi {item}',
    allowCatalog: 'Completa con capi di esempio',
    owned: 'Tuo',
    example: 'Esempio, non è nel tuo armadio',
    look: 'Look {number}',
    save: 'Salva look',
    missing: 'Manca: {items}',
    partial: 'Questo look non è completo, quindi non si può ancora salvare.',
    noLook: 'Nessun capo del tuo armadio è adatto a questa richiesta. Prova a cambiarla.',
    unused: 'Non usato: {words}',
    notUnderstood:
      'Non abbiamo capito la richiesta. Indica un capo, un colore o un giorno, oppure usa le opzioni.',
    emptyCloset:
      'Il tuo armadio non ha ancora capi con tag. Prima aggiungine o taggane alcuni.',
    choose: 'Qual è: {item}?',
    notOwned: 'Non trovato nel tuo armadio: {item}.',
    contradiction:
      'Hai chiesto di usare {item} e di evitare {excluded}. Rimuovi uno dei due.',
    sameSlot: 'Non possono stare nello stesso look: {items}. Rimuovi qualcosa.',
    comfort: 'Con questo meteo può essere scomodo: {item}. Rimuovilo o cambia il meteo.',
    protection:
      'Non sappiamo se protegge da vento o pioggia: {item}. Rimuovilo o cambia il meteo.',
    forecastUnavailable:
      'Nessuna previsione per questo giorno. Scegli il meteo o continua senza.',
    forecastDiffers:
      'Le previsioni sono diverse dal meteo che hai descritto. I look seguono le previsioni.',
    heldOut:
      'Non sappiamo se questi capi sono: {item}. Li abbiamo esclusi. Tocca un capo per consentirlo.',
    layerUnconfirmed:
      'I tuoi capispalla potrebbero non proteggere da vento o pioggia, quindi non ne abbiamo aggiunti.',
    slotExcluded:
      'Tutto ciò che potremmo usare qui è escluso: {items}. Consenti qualcosa per completare il look.',
    found: 'Look trovati: {count}',
    changed: 'Il tuo armadio è cambiato. Ecco nuovi look.',
    loading: 'Controllo del tuo armadio…',
    loadFailed: 'Impossibile caricare il tuo armadio.',
    retry: 'Riprova',
    periods: {
      morning: 'Mattina',
      midday: 'Mezzogiorno',
      evening: 'Sera',
    },
    reasons: {
      requested: 'Usa il capo che hai chiesto.',
      preferred: 'In linea con le tue preferenze.',
      weather: 'Scelto per il meteo.',
      closet: 'Scelto dal tuo armadio.',
    },
    words: {
      heels: 'tacchi',
      flats: 'scarpe basse',
      sneakers: 'sneakers',
      sandals: 'sandali',
      loafers: 'mocassini',
      'dress-shoes': 'scarpe eleganti',
      boots: 'stivali',
      shirt: 'camicia',
      tee: 'T-shirt',
      sweater: 'maglione',
      skirt: 'gonna',
      pants: 'pantaloni',
      jeans: 'jeans',
      shorts: 'shorts',
      coat: 'cappotto',
      scarf: 'sciarpa',
      hat: 'cappello',
      bag: 'borsa',
    },
    materials: {
      cotton: 'cotone',
      wool: 'lana',
      linen: 'lino',
      leather: 'pelle',
      denim: 'denim',
      fleece: 'pile',
      synthetic: 'sintetico',
      down: 'piumino',
      silk: 'seta',
    },
    colors: {
      black: 'nero',
      gray: 'grigio',
      white: 'bianco',
      red: 'rosso',
      orange: 'arancione',
      yellow: 'giallo',
      green: 'verde',
      blue: 'blu',
      purple: 'viola',
      pink: 'rosa',
      brown: 'marrone',
    },
    examples: [],
  },
  'pt-BR': {
    title: 'Combinar meu closet',
    requestLabel: 'O que você quer vestir?',
    requestHint: 'Diga o que usar, o que deixar de fora e quando.',
    submit: 'Encontrar looks',
    controls: 'Seu pedido',
    occasion: 'Ocasião',
    anyOccasion: 'Todas',
    work: 'Trabalho',
    day: 'Dia',
    period: 'Horário',
    anyTime: 'Qualquer horário',
    weather: 'Clima',
    weatherForecast: 'Usar a previsão',
    weatherUnchecked: 'Não verificar o clima',
    coolDry: 'Fresco e seco',
    include: 'Usar',
    exclude: 'Deixar de fora',
    prefer: 'Preferir',
    add: 'Adicionar',
    remove: 'Remover {item}',
    allowCatalog: 'Completar com peças de exemplo',
    owned: 'Sua',
    example: 'Exemplo, não está no seu closet',
    look: 'Look {number}',
    save: 'Salvar look',
    missing: 'Falta: {items}',
    partial: 'Este look não está completo, por isso ainda não pode ser salvo.',
    noLook: 'Nenhuma peça do seu closet atende a este pedido. Tente mudá-lo.',
    unused: 'Não usado: {words}',
    notUnderstood:
      'Não entendemos o pedido. Cite uma peça, uma cor ou um dia, ou use as opções.',
    emptyCloset:
      'Seu closet ainda não tem peças com tags. Adicione ou marque algumas primeiro.',
    choose: 'Qual delas é: {item}?',
    notOwned: 'Não encontramos no seu closet: {item}.',
    contradiction:
      'Você pediu para usar {item} e deixar de fora {excluded}. Remova um dos dois.',
    sameSlot: 'Isto não combina em um só look: {items}. Remova algo.',
    comfort: 'Pode ser desconfortável neste clima: {item}. Remova ou mude o clima.',
    protection:
      'Não sabemos se protege do vento ou da chuva: {item}. Remova ou mude o clima.',
    forecastUnavailable:
      'Sem previsão para este dia. Escolha o clima ou continue sem ele.',
    forecastDiffers:
      'A previsão é diferente do clima que você descreveu. Os looks seguem a previsão.',
    heldOut:
      'Não sabemos se estas peças são: {item}. Deixamos de fora. Toque em uma para permitir.',
    layerUnconfirmed:
      'Seus casacos talvez não protejam do vento ou da chuva, por isso não incluímos nenhum.',
    slotExcluded:
      'Tudo o que poderíamos usar aqui ficou de fora: {items}. Permita algo para completar o look.',
    found: 'Looks encontrados: {count}',
    changed: 'Seu closet mudou. Aqui estão novos looks.',
    loading: 'Verificando seu closet…',
    loadFailed: 'Não foi possível carregar seu closet.',
    retry: 'Tentar de novo',
    periods: {
      morning: 'Manhã',
      midday: 'Meio-dia',
      evening: 'Noite',
    },
    reasons: {
      requested: 'Usa a peça que você pediu.',
      preferred: 'Combina com o que você prefere.',
      weather: 'Escolhido para o clima.',
      closet: 'Escolhido do seu closet.',
    },
    words: {
      heels: 'salto alto',
      flats: 'sapatos baixos',
      sneakers: 'tênis',
      sandals: 'sandálias',
      loafers: 'mocassins',
      'dress-shoes': 'sapatos sociais',
      boots: 'botas',
      shirt: 'camisa',
      tee: 'camiseta',
      sweater: 'suéter',
      skirt: 'saia',
      pants: 'calça',
      jeans: 'jeans',
      shorts: 'shorts',
      coat: 'casaco longo',
      scarf: 'cachecol',
      hat: 'gorro',
      bag: 'bolsa',
    },
    materials: {
      cotton: 'algodão',
      wool: 'lã',
      linen: 'linho',
      leather: 'couro',
      denim: 'denim',
      fleece: 'fleece',
      synthetic: 'sintético',
      down: 'pluma',
      silk: 'seda',
    },
    colors: {
      black: 'preto',
      gray: 'cinza',
      white: 'branco',
      red: 'vermelho',
      orange: 'laranja',
      yellow: 'amarelo',
      green: 'verde',
      blue: 'azul',
      purple: 'roxo',
      pink: 'rosa',
      brown: 'marrom',
    },
    examples: [],
  },
  'pt-PT': {
    title: 'Combinar o meu roupeiro',
    requestLabel: 'O que quer vestir?',
    requestHint: 'Diga o que usar, o que deixar de fora e quando.',
    submit: 'Encontrar conjuntos',
    controls: 'O seu pedido',
    occasion: 'Ocasião',
    anyOccasion: 'Todas',
    work: 'Trabalho',
    day: 'Dia',
    period: 'Hora',
    anyTime: 'Qualquer hora',
    weather: 'Meteorologia',
    weatherForecast: 'Usar a previsão',
    weatherUnchecked: 'Não verificar a meteorologia',
    coolDry: 'Fresco e seco',
    include: 'Usar',
    exclude: 'Deixar de fora',
    prefer: 'Preferir',
    add: 'Adicionar',
    remove: 'Remover {item}',
    allowCatalog: 'Completar com peças de exemplo',
    owned: 'Sua',
    example: 'Exemplo, não está no seu roupeiro',
    look: 'Conjunto {number}',
    save: 'Guardar conjunto',
    missing: 'Falta: {items}',
    partial: 'Este conjunto não está completo, por isso ainda não pode ser guardado.',
    noLook:
      'Nenhuma peça do seu roupeiro corresponde a este pedido. Experimente alterá-lo.',
    unused: 'Não usado: {words}',
    notUnderstood:
      'Não percebemos o pedido. Indique uma peça, uma cor ou um dia, ou use as opções.',
    emptyCloset:
      'O seu roupeiro ainda não tem peças com etiquetas. Adicione ou etiquete algumas primeiro.',
    choose: 'Qual delas é: {item}?',
    notOwned: 'Não encontrámos no seu roupeiro: {item}.',
    contradiction:
      'Pediu para usar {item} e deixar de fora {excluded}. Remova um dos dois.',
    sameSlot: 'Isto não pode ir no mesmo conjunto: {items}. Remova algo.',
    comfort:
      'Pode ser desconfortável com este tempo: {item}. Remova ou altere a meteorologia.',
    protection:
      'Não sabemos se protege do vento ou da chuva: {item}. Remova ou altere a meteorologia.',
    forecastUnavailable:
      'Sem previsão para este dia. Escolha a meteorologia ou continue sem ela.',
    forecastDiffers:
      'A previsão é diferente do tempo que descreveu. Os conjuntos seguem a previsão.',
    heldOut:
      'Não sabemos se estas peças são: {item}. Ficaram de fora. Toque numa para a permitir.',
    layerUnconfirmed:
      'Os seus casacos podem não proteger do vento ou da chuva, por isso não incluímos nenhum.',
    slotExcluded:
      'Tudo o que poderíamos usar aqui ficou de fora: {items}. Permita algo para completar o conjunto.',
    found: 'Conjuntos encontrados: {count}',
    changed: 'O seu roupeiro mudou. Aqui estão novos conjuntos.',
    loading: 'A verificar o seu roupeiro…',
    loadFailed: 'Não foi possível carregar o seu roupeiro.',
    retry: 'Tentar novamente',
    periods: {
      morning: 'Manhã',
      midday: 'Meio-dia',
      evening: 'Noite',
    },
    reasons: {
      requested: 'Usa a peça que pediu.',
      preferred: 'Corresponde ao que prefere.',
      weather: 'Escolhido para o tempo.',
      closet: 'Escolhido do seu roupeiro.',
    },
    words: {
      heels: 'saltos altos',
      flats: 'sapatos rasos',
      sneakers: 'ténis',
      sandals: 'sandálias',
      loafers: 'mocassins',
      'dress-shoes': 'sapatos formais',
      boots: 'botas',
      shirt: 'camisa',
      tee: 'T-shirt',
      sweater: 'camisola',
      skirt: 'saia',
      pants: 'calças',
      jeans: 'calças de ganga',
      shorts: 'calções',
      coat: 'casaco comprido',
      scarf: 'cachecol',
      hat: 'gorro',
      bag: 'mala',
    },
    materials: {
      cotton: 'algodão',
      wool: 'lã',
      linen: 'linho',
      leather: 'pele',
      denim: 'ganga',
      fleece: 'polar',
      synthetic: 'sintético',
      down: 'penas',
      silk: 'seda',
    },
    colors: {
      black: 'preto',
      gray: 'cinzento',
      white: 'branco',
      red: 'vermelho',
      orange: 'cor de laranja',
      yellow: 'amarelo',
      green: 'verde',
      blue: 'azul',
      purple: 'roxo',
      pink: 'cor-de-rosa',
      brown: 'castanho',
    },
    examples: [],
  },
}

export function getClosetStylingStrings(locale: string): ClosetStylingStrings {
  return strings[resolveGuestPreviewLocale(locale)]
}

/** The parser reads English, so other locales get the same constraints as controls. */
export function closetRequestTextSupported(locale: string): boolean {
  return resolveGuestPreviewLocale(locale).startsWith('en-')
}

/** Category words the vocabulary shares with the closet's own category labels. */
const CATEGORY_WORDS: Readonly<
  Partial<Record<ClosetGarmentWord, SampleGarmentCategory>>
> = {
  top: 'top',
  bottom: 'bottom',
  jacket: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
}

/** Names a constraint for the member: "jacket (black)" or "black". */
export function closetTermLabel(
  { garment, color, material }: ClosetTerm,
  locale: string,
  categories: Readonly<Record<SampleGarmentCategory, string>>
): string {
  const labels = getClosetStylingStrings(locale)
  const details = [color && labels.colors[color], material && labels.materials[material]]
    .filter(Boolean)
    .join(', ')
  if (!garment) return details
  const category = CATEGORY_WORDS[garment]
  const name = category
    ? categories[category]
    : garment in labels.words
      ? labels.words[garment as ExtraWord]
      : garmentSubtypeStrings(locale).values[
          garment as keyof ReturnType<typeof garmentSubtypeStrings>['values']
        ]
  return details ? `${name} (${details})` : name
}

export const formatClosetString = formatPreviewString
