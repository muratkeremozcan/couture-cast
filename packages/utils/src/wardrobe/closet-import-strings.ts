import { getClosetStylingStrings } from '../closet-styling/strings'
import type { GarmentColorFamily } from '../garment-color'
import { resolveGuestPreviewLocale } from '../sample-wardrobe/format'
import type { GuestPreviewLocale } from '../sample-wardrobe/strings'
import { flatLayStrings } from './flat-lay-strings'
import { garmentPhotoBatchStrings } from './garment-photo-batch-strings'

type SourceKind = 'outfit_photo' | 'catalog' | 'receipt'

type Copy = {
  entry: string
  review: string
  intro: string
  loading: string
  sources: Record<SourceKind, string>
  keep: string
  noImage: string
  addPhoto: string
  changePhoto: string
  photoInvalid: string
  match: string
  saved: string
  unresolved: string
  failed: string
  finalFailure: string
  unavailable: string
  expired: string
  saveFailed: string
}

const en: Copy = {
  entry: 'Review imported pieces',
  review: 'Review import',
  intro: 'Choose the pieces you own. Only you can see them.',
  loading: 'Getting your pieces…',
  sources: {
    outfit_photo: 'From an outfit photo',
    catalog: 'From a product search',
    receipt: 'From a receipt',
  },
  keep: 'I own this',
  noImage: 'No picture yet',
  addPhoto: 'Add your photo',
  changePhoto: 'Change photo',
  photoInvalid: 'That photo did not work. Choose a clear JPEG, PNG, or WebP.',
  match: 'You may already have this. Select it to add another.',
  saved: 'Added to your closet',
  unresolved: 'Not confirmed yet. Try again in a few minutes.',
  failed: 'Not added',
  finalFailure: 'Not added. Import this piece again later.',
  unavailable: 'Could not get your pieces. Try again.',
  expired: 'This review expired. Pieces you already added are in your closet.',
  saveFailed: 'Some pieces are not confirmed. Pieces marked as added are in your closet.',
}

const es: Copy = {
  entry: 'Revisar prendas importadas',
  review: 'Revisar importación',
  intro: 'Elige las prendas que tienes. Solo tú puedes verlas.',
  loading: 'Buscando tus prendas…',
  sources: {
    outfit_photo: 'De una foto de un atuendo',
    catalog: 'De una búsqueda de productos',
    receipt: 'De un recibo',
  },
  keep: 'Tengo esta prenda',
  noImage: 'Sin foto todavía',
  addPhoto: 'Agregar tu foto',
  changePhoto: 'Cambiar foto',
  photoInvalid: 'Esa foto no funcionó. Elige un JPEG, PNG o WebP nítido.',
  match: 'Quizás ya la tienes. Selecciónala para agregar otra.',
  saved: 'Agregada a tu clóset',
  unresolved: 'Sin confirmar. Inténtalo de nuevo en unos minutos.',
  failed: 'No se agregó',
  finalFailure: 'No se agregó. Vuelve a importar esta prenda más tarde.',
  unavailable: 'No se pudieron obtener tus prendas. Inténtalo de nuevo.',
  expired: 'La revisión caducó. Las prendas que ya agregaste están en tu clóset.',
  saveFailed:
    'Algunas prendas no están confirmadas. Las marcadas como agregadas están en tu clóset.',
}

const fr: Copy = {
  entry: 'Vérifier les pièces importées',
  review: 'Vérifier l’importation',
  intro: 'Choisis les pièces que tu possèdes. Elles ne sont visibles que par toi.',
  loading: 'Récupération de tes pièces…',
  sources: {
    outfit_photo: 'D’une photo de tenue',
    catalog: 'D’une recherche de produits',
    receipt: 'D’un reçu',
  },
  keep: 'Je possède cette pièce',
  noImage: 'Pas encore de photo',
  addPhoto: 'Ajouter ta photo',
  changePhoto: 'Changer la photo',
  photoInvalid: 'Cette photo n’a pas fonctionné. Choisis un JPEG, PNG ou WebP net.',
  match: 'Tu l’as peut-être déjà. Sélectionne-la pour en ajouter une autre.',
  saved: 'Ajoutée à ta garde-robe',
  unresolved: 'Pas encore confirmée. Réessaie dans quelques minutes.',
  failed: 'Non ajoutée',
  finalFailure: 'Non ajoutée. Importe cette pièce à nouveau plus tard.',
  unavailable: 'Impossible de récupérer tes pièces. Réessaie.',
  expired: 'La vérification a expiré. Les pièces déjà ajoutées sont dans ta garde-robe.',
  saveFailed:
    'Certaines pièces ne sont pas confirmées. Celles marquées comme ajoutées sont dans ta garde-robe.',
}

const pt: Copy = {
  entry: 'Rever peças importadas',
  review: 'Rever importação',
  intro: 'Escolhe as peças que tens. Só tu as podes ver.',
  loading: 'A obter as tuas peças…',
  sources: {
    outfit_photo: 'De uma foto de um look',
    catalog: 'De uma pesquisa de produtos',
    receipt: 'De um recibo',
  },
  keep: 'Tenho esta peça',
  noImage: 'Ainda sem foto',
  addPhoto: 'Adicionar a tua foto',
  changePhoto: 'Mudar foto',
  photoInvalid: 'Essa foto não funcionou. Escolhe um JPEG, PNG ou WebP nítido.',
  match: 'Talvez já a tenhas. Seleciona-a para adicionar outra.',
  saved: 'Adicionada ao teu armário',
  unresolved: 'Ainda não confirmada. Tenta novamente dentro de alguns minutos.',
  failed: 'Não adicionada',
  finalFailure: 'Não adicionada. Importa esta peça de novo mais tarde.',
  unavailable: 'Não foi possível obter as tuas peças. Tenta novamente.',
  expired: 'A revisão expirou. As peças que já adicionaste estão no teu armário.',
  saveFailed:
    'Algumas peças não estão confirmadas. As marcadas como adicionadas estão no teu armário.',
}

const copy: Record<GuestPreviewLocale, Copy> = {
  'en-US': en,
  'en-CA': en,
  'es-419': es,
  'fr-FR': fr,
  'fr-CA': fr,
  'pt-PT': pt,
  'pt-BR': {
    ...pt,
    entry: 'Revisar peças importadas',
    review: 'Revisar importação',
    intro: 'Escolha as peças que você tem. Só você pode vê-las.',
    loading: 'Buscando suas peças…',
    addPhoto: 'Adicionar sua foto',
    photoInvalid: 'Essa foto não funcionou. Escolha um JPEG, PNG ou WebP nítido.',
    match: 'Talvez você já tenha esta peça. Selecione para adicionar outra.',
    saved: 'Adicionada ao seu armário',
    unresolved: 'Ainda não confirmada. Tente novamente em alguns minutos.',
    finalFailure: 'Não adicionada. Importe esta peça de novo mais tarde.',
    unavailable: 'Não foi possível buscar suas peças. Tente novamente.',
    expired: 'A revisão expirou. As peças que você já adicionou estão no seu armário.',
    saveFailed:
      'Algumas peças não foram confirmadas. As marcadas como adicionadas estão no seu armário.',
  },
  'de-DE': {
    entry: 'Importierte Teile prüfen',
    review: 'Import prüfen',
    intro: 'Wähle die Teile, die dir gehören. Nur du kannst sie sehen.',
    loading: 'Deine Teile werden geladen…',
    sources: {
      outfit_photo: 'Aus einem Outfit-Foto',
      catalog: 'Aus einer Produktsuche',
      receipt: 'Aus einem Kaufbeleg',
    },
    keep: 'Gehört mir',
    noImage: 'Noch kein Bild',
    addPhoto: 'Eigenes Foto hinzufügen',
    changePhoto: 'Foto ändern',
    photoInvalid:
      'Dieses Foto hat nicht funktioniert. Wähle ein scharfes JPEG, PNG oder WebP.',
    match: 'Vielleicht hast du das schon. Wähle es aus, um noch eins hinzuzufügen.',
    saved: 'Zum Kleiderschrank hinzugefügt',
    unresolved: 'Noch nicht bestätigt. Versuche es in ein paar Minuten erneut.',
    failed: 'Nicht hinzugefügt',
    finalFailure: 'Nicht hinzugefügt. Importiere dieses Teil später erneut.',
    unavailable: 'Deine Teile konnten nicht geladen werden. Versuche es erneut.',
    expired:
      'Die Prüfung ist abgelaufen. Bereits hinzugefügte Teile sind in deinem Kleiderschrank.',
    saveFailed:
      'Einige Teile sind nicht bestätigt. Als hinzugefügt markierte Teile sind in deinem Kleiderschrank.',
  },
  'it-IT': {
    entry: 'Controlla i capi importati',
    review: 'Controlla l’importazione',
    intro: 'Scegli i capi che possiedi. Solo tu puoi vederli.',
    loading: 'Recupero dei tuoi capi…',
    sources: {
      outfit_photo: 'Da una foto di un outfit',
      catalog: 'Da una ricerca di prodotti',
      receipt: 'Da una ricevuta',
    },
    keep: 'Possiedo questo capo',
    noImage: 'Ancora nessuna foto',
    addPhoto: 'Aggiungi la tua foto',
    changePhoto: 'Cambia foto',
    photoInvalid: 'Questa foto non va bene. Scegli un JPEG, PNG o WebP nitido.',
    match: 'Forse lo hai già. Selezionalo per aggiungerne un altro.',
    saved: 'Aggiunto al tuo armadio',
    unresolved: 'Non ancora confermato. Riprova tra qualche minuto.',
    failed: 'Non aggiunto',
    finalFailure: 'Non aggiunto. Importa di nuovo questo capo più tardi.',
    unavailable: 'Impossibile recuperare i tuoi capi. Riprova.',
    expired: 'La verifica è scaduta. I capi già aggiunti sono nel tuo armadio.',
    saveFailed:
      'Alcuni capi non sono confermati. Quelli indicati come aggiunti sono nel tuo armadio.',
  },
  'tr-TR': {
    entry: 'İçe aktarılan parçaları incele',
    review: 'İçe aktarmayı incele',
    intro: 'Sahip olduğun parçaları seç. Bunları yalnızca sen görebilirsin.',
    loading: 'Parçaların getiriliyor…',
    sources: {
      outfit_photo: 'Kombin fotoğrafından',
      catalog: 'Ürün aramasından',
      receipt: 'Alışveriş fişinden',
    },
    keep: 'Bu parça bende var',
    noImage: 'Henüz fotoğraf yok',
    addPhoto: 'Kendi fotoğrafını ekle',
    changePhoto: 'Fotoğrafı değiştir',
    photoInvalid: 'Bu fotoğraf kullanılamadı. Net bir JPEG, PNG veya WebP seç.',
    match: 'Bu parça sende zaten olabilir. Bir tane daha eklemek için seç.',
    saved: 'Dolabına eklendi',
    unresolved: 'Henüz onaylanmadı. Birkaç dakika sonra tekrar dene.',
    failed: 'Eklenmedi',
    finalFailure: 'Eklenmedi. Bu parçayı daha sonra yeniden içe aktar.',
    unavailable: 'Parçaların getirilemedi. Tekrar dene.',
    expired: 'İnceleme süresi doldu. Eklediğin parçalar dolabında.',
    saveFailed: 'Bazı parçalar onaylanmadı. Eklendi olarak işaretlenenler dolabında.',
  },
}

/** Copy for the import review. Shared actions come from the flat-lay review. */
export function closetImportStrings(locale: string | undefined) {
  const { edit, remove, retry, saving, unset, add } = flatLayStrings(locale)
  const supported = resolveGuestPreviewLocale(locale)
  return {
    ...copy[supported],
    /** A color stands on its own in a row, so it starts with a capital like the category. */
    color: (family: GarmentColorFamily) => {
      const name = getClosetStylingStrings(supported).colors[family]
      return name.charAt(0).toLocaleUpperCase(supported) + name.slice(1)
    },
    preparing: garmentPhotoBatchStrings(supported).preparing,
    edit,
    remove,
    retry,
    saving,
    unset,
    add,
  }
}
