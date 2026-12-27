// Story 8.17 owner: account deletion copy for the ten supported locales, shared by web and mobile
// so both clients promise the same thing. `{email}`, `{store}`, `{date}` and `{developer}` are
// filled by `fillAccountDeletionText`.
import {
  resolveFederatedSignInLocale,
  type SupportedSigninLocale,
} from '../federated-signin'

export const ACCOUNT_DELETION_DEVELOPER = 'Murat K Ozcan'
/** The app stores' own subscription pages: only the member can cancel there. */
export const STORE_SUBSCRIPTION_URLS = {
  app_store: 'https://apps.apple.com/account/subscriptions',
  play_store: 'https://play.google.com/store/account/subscriptions',
} as const
export const STORE_NAMES = { app_store: 'App Store', play_store: 'Google Play' } as const

export type AccountDeletionStrings = {
  /** The Account row, and the button on the public page. */
  row: string
  title: string
  timing: string
  /** Beside every promised finish date: a legal hold can keep one item longer. */
  exception: string
  deletedTitle: string
  deleted: readonly [string, string, string, string]
  keptTitle: string
  kept: readonly [string, string, string, string, string]
  storePlan: string
  openStore: string
  understand: string
  webPlan: string
  loadFailed: string
  retry: string
  signInNeeded: string
  signIn: string
  cancel: string
  continue: string
  sendingCode: string
  codeSent: string
  code: string
  sendAnother: string
  confirm: string
  deleting: string
  codeInvalid: string
  codeExpired: string
  sendFailed: string
  deleteFailed: string
  doneTitle: string
  doneBody: string
  statusHint: string
  openStatus: string
  done: string
  statusTitle: string
  stateInProgress: string
  stateHeld: string
  stateComplete: string
  requestedOn: string
  finishBy: string
  /** In place of `finishBy` once the date has passed. */
  overdue: string
  completedOn: string
  statusUnknown: string
  statusFailed: string
  publicTitle: string
  publicIntro: string
  publicHow: string
}

const ENGLISH: AccountDeletionStrings = {
  row: 'Delete account',
  title: 'Delete account',
  timing:
    'Your account and posts are out of view at once. The full deletion finishes within 7 days. You cannot undo it.',
  exception:
    'The law can require us to keep an item for longer. Everything else is still deleted on time.',
  deletedTitle: 'What we delete',
  deleted: [
    'Your sign-in, name, birthdate and settings',
    'Your wardrobe, outfits, trips and saved places',
    'Your garment photos, My Form photo and selfies',
    'Your community posts, comments and reactions',
  ],
  keptTitle: 'What we keep, and why',
  kept: [
    'Security records, to prove past consent and account changes. They hold a random account id, and some hold an IP address.',
    'Moderation decisions and reports, without your name, to keep the community safe.',
    'Payment events, with no link to you, for up to 24 months of bookkeeping.',
    'The date and result of this deletion, so you can check it.',
    'Usage events already sent to our analytics service, under a random account id.',
  ],
  storePlan:
    'Your {store} subscription is active. CoutureCast cannot cancel it. The store keeps charging you until you cancel it there.',
  openStore: 'Open {store} subscriptions',
  understand: 'I understand',
  webPlan:
    'Your Premium plan ends with your account. We do not refund the time you have left.',
  loadFailed: 'We could not load your account. Try again.',
  retry: 'Try again',
  signInNeeded: 'Sign in to delete your account.',
  signIn: 'Sign in',
  cancel: 'Cancel',
  continue: 'Continue',
  sendingCode: 'Sending the code…',
  codeSent: 'We sent a 6-digit code to {email}. Enter it to delete your account.',
  code: '6-digit code',
  sendAnother: 'Send a new code',
  confirm: 'Delete my account',
  deleting: 'Deleting your account…',
  codeInvalid: 'That code is wrong or has expired. Nothing was deleted.',
  codeExpired: 'Your code is more than 10 minutes old. Send a new one.',
  sendFailed: 'We could not send the code. Try again soon.',
  deleteFailed: 'We could not delete your account. Try again soon.',
  doneTitle: 'Your account is being deleted',
  doneBody: 'You are signed out. The full deletion finishes by {date}.',
  statusHint: 'Keep this private link to check the deletion:',
  openStatus: 'Check the deletion',
  done: 'Done',
  statusTitle: 'Account deletion status',
  stateInProgress: 'In progress',
  stateHeld:
    'On hold. The law requires us to keep an item for now. Everything else is deleted.',
  stateComplete: 'Complete',
  requestedOn: 'Requested on {date}',
  finishBy: 'Finishes by {date}',
  overdue: 'Overdue. This was due by {date}. We are still deleting your account.',
  completedOn: 'Completed on {date}',
  statusUnknown: 'This link does not match a deletion. Check that you copied all of it.',
  statusFailed: 'We could not check the deletion. Try again soon.',
  publicTitle: 'Delete your CoutureCast account',
  publicIntro:
    'CoutureCast is made by {developer}. You can delete your account here, without the app.',
  publicHow:
    'Sign in, read what happens, then confirm with a code we send to your email. In the app, go to Profile, Account, Delete account.',
}

export const ACCOUNT_DELETION_STRINGS: Readonly<
  Record<SupportedSigninLocale, AccountDeletionStrings>
> = {
  'en-US': ENGLISH,
  'en-CA': ENGLISH,
  'es-419': {
    row: 'Eliminar cuenta',
    title: 'Eliminar cuenta',
    timing:
      'Tu cuenta y tus publicaciones dejan de verse de inmediato. La eliminación completa termina en un máximo de 7 días. No puedes deshacerla.',
    exception:
      'La ley puede obligarnos a conservar un artículo por más tiempo. Todo lo demás se elimina a tiempo.',
    deletedTitle: 'Lo que eliminamos',
    deleted: [
      'Tu inicio de sesión, nombre, fecha de nacimiento y ajustes',
      'Tu clóset, atuendos, viajes y lugares guardados',
      'Las fotos de tus prendas, tu foto Mi Forma y tus selfies',
      'Tus publicaciones, comentarios y reacciones en la comunidad',
    ],
    keptTitle: 'Lo que conservamos y por qué',
    kept: [
      'Registros de seguridad, para probar consentimientos y cambios de cuenta. Incluyen un identificador de cuenta aleatorio y algunos, una dirección IP.',
      'Decisiones y reportes de moderación, sin tu nombre, para cuidar a la comunidad.',
      'Eventos de pago, sin relación contigo, hasta 24 meses por contabilidad.',
      'La fecha y el resultado de esta eliminación, para que puedas consultarla.',
      'Eventos de uso ya enviados a nuestro servicio de análisis, con un id de cuenta aleatorio.',
    ],
    storePlan:
      'Tienes una suscripción en {store}. CoutureCast no puede cancelarla. {store} te seguirá cobrando hasta que la canceles ahí.',
    openStore: 'Abrir suscripciones de {store}',
    understand: 'Entiendo',
    webPlan:
      'Tu plan Premium termina junto con tu cuenta. No reembolsamos el tiempo que te queda.',
    loadFailed: 'No pudimos cargar tu cuenta. Intenta de nuevo.',
    retry: 'Intentar de nuevo',
    signInNeeded: 'Inicia sesión para eliminar tu cuenta.',
    signIn: 'Iniciar sesión',
    cancel: 'Cancelar',
    continue: 'Continuar',
    sendingCode: 'Enviando el código…',
    codeSent:
      'Enviamos un código de 6 dígitos a {email}. Escríbelo para eliminar tu cuenta.',
    code: 'Código de 6 dígitos',
    sendAnother: 'Enviar otro código',
    confirm: 'Eliminar mi cuenta',
    deleting: 'Eliminando tu cuenta…',
    codeInvalid: 'El código es incorrecto o ya venció. No se eliminó nada.',
    codeExpired: 'Tu código tiene más de 10 minutos. Envía uno nuevo.',
    sendFailed: 'No pudimos enviar el código. Intenta de nuevo pronto.',
    deleteFailed: 'No pudimos eliminar tu cuenta. Intenta de nuevo pronto.',
    doneTitle: 'Estamos eliminando tu cuenta',
    doneBody:
      'Cerramos tu sesión. La eliminación completa termina a más tardar el {date}.',
    statusHint: 'Guarda este enlace privado para consultar la eliminación:',
    openStatus: 'Consultar la eliminación',
    done: 'Listo',
    statusTitle: 'Estado de la eliminación de la cuenta',
    stateInProgress: 'En curso',
    stateHeld:
      'En pausa. La ley nos obliga a conservar un artículo por ahora. Todo lo demás está eliminado.',
    stateComplete: 'Completa',
    requestedOn: 'Solicitada el {date}',
    finishBy: 'Termina a más tardar el {date}',
    overdue:
      'Con retraso. Debía terminar a más tardar el {date}. Seguimos eliminando tu cuenta.',
    completedOn: 'Completada el {date}',
    statusUnknown:
      'Este enlace no corresponde a ninguna eliminación. Revisa que lo hayas copiado completo.',
    statusFailed: 'No pudimos consultar la eliminación. Intenta de nuevo pronto.',
    publicTitle: 'Elimina tu cuenta de CoutureCast',
    publicIntro:
      'CoutureCast es una app de {developer}. Puedes eliminar tu cuenta aquí, sin la app.',
    publicHow:
      'Inicia sesión, lee lo que pasará y confirma con un código que enviamos a tu correo. En la app, ve a Perfil, Cuenta, Eliminar cuenta.',
  },
  'fr-CA': {
    row: 'Supprimer le compte',
    title: 'Supprimer le compte',
    timing:
      'Ton compte et tes publications disparaissent tout de suite. La suppression complète se termine en 7 jours au plus. Tu ne peux pas l’annuler.',
    exception:
      'La loi peut nous obliger à garder un article plus longtemps. Tout le reste est supprimé à temps.',
    deletedTitle: 'Ce qu’on supprime',
    deleted: [
      'Ta connexion, ton nom, ta date de naissance et tes réglages',
      'Ta garde-robe, tes tenues, tes voyages et tes lieux enregistrés',
      'Les photos de tes vêtements, ta photo Ma silhouette et tes égoportraits',
      'Tes publications, commentaires et réactions dans la communauté',
    ],
    keptTitle: 'Ce qu’on garde, et pourquoi',
    kept: [
      'Des registres de sécurité, pour prouver les consentements et les changements de compte. Ils contiennent un identifiant de compte aléatoire et, pour certains, une adresse IP.',
      'Les décisions et signalements de modération, sans ton nom, pour protéger la communauté.',
      'Les paiements, sans lien avec toi, pendant 24 mois au plus pour la comptabilité.',
      'La date et le résultat de cette suppression, pour que tu puisses la vérifier.',
      'Les données d’utilisation déjà envoyées à notre service d’analyse, sous un identifiant de compte aléatoire.',
    ],
    storePlan:
      'Tu as un abonnement avec {store}. CoutureCast ne peut pas l’annuler. {store} continue de te facturer tant que tu ne l’annules pas là-bas.',
    openStore: 'Ouvrir les abonnements {store}',
    understand: 'Je comprends',
    webPlan:
      'Ton forfait Premium se termine avec ton compte. On ne rembourse pas le temps qu’il te reste.',
    loadFailed: 'On n’a pas pu charger ton compte. Réessaie.',
    retry: 'Réessayer',
    signInNeeded: 'Connecte-toi pour supprimer ton compte.',
    signIn: 'Se connecter',
    cancel: 'Annuler',
    continue: 'Continuer',
    sendingCode: 'Envoi du code…',
    codeSent:
      'On a envoyé un code à 6 chiffres à {email}. Entre-le pour supprimer ton compte.',
    code: 'Code à 6 chiffres',
    sendAnother: 'Envoyer un nouveau code',
    confirm: 'Supprimer mon compte',
    deleting: 'Suppression de ton compte…',
    codeInvalid: 'Ce code est erroné ou expiré. Rien n’a été supprimé.',
    codeExpired: 'Ton code a plus de 10 minutes. Demande un nouveau code.',
    sendFailed: 'On n’a pas pu envoyer le code. Réessaie bientôt.',
    deleteFailed: 'On n’a pas pu supprimer ton compte. Réessaie bientôt.',
    doneTitle: 'Ton compte est en cours de suppression',
    doneBody:
      'Tu es déconnecté. La suppression complète se termine au plus tard le {date}.',
    statusHint: 'Garde ce lien privé pour suivre la suppression :',
    openStatus: 'Suivre la suppression',
    done: 'Terminé',
    statusTitle: 'État de la suppression du compte',
    stateInProgress: 'En cours',
    stateHeld:
      'En attente. La loi nous oblige à garder un article pour l’instant. Tout le reste est supprimé.',
    stateComplete: 'Terminée',
    requestedOn: 'Demandée le {date}',
    finishBy: 'Se termine au plus tard le {date}',
    overdue:
      'En retard. La suppression devait se terminer au plus tard le {date}. Nous supprimons encore ton compte.',
    completedOn: 'Terminée le {date}',
    statusUnknown:
      'Ce lien ne correspond à aucune suppression. Vérifie que tu l’as copié en entier.',
    statusFailed: 'On n’a pas pu vérifier la suppression. Réessaie bientôt.',
    publicTitle: 'Supprimer ton compte CoutureCast',
    publicIntro:
      'CoutureCast est une application de {developer}. Tu peux supprimer ton compte ici, sans l’application.',
    publicHow:
      'Connecte-toi, lis ce qui va se passer, puis confirme avec un code envoyé à ton courriel. Dans l’application, va dans Profil, Compte, Supprimer le compte.',
  },
  'fr-FR': {
    row: 'Supprimer le compte',
    title: 'Supprimer le compte',
    timing:
      'Ton compte et tes publications disparaissent tout de suite. La suppression complète se termine en 7 jours au plus. Tu ne peux pas l’annuler.',
    exception:
      'La loi peut nous obliger à garder un article plus longtemps. Tout le reste est supprimé à temps.',
    deletedTitle: 'Ce qu’on supprime',
    deleted: [
      'Ta connexion, ton nom, ta date de naissance et tes réglages',
      'Ta garde-robe, tes tenues, tes voyages et tes lieux enregistrés',
      'Les photos de tes vêtements, ta photo Ma Silhouette et tes selfies',
      'Tes publications, commentaires et réactions dans la communauté',
    ],
    keptTitle: 'Ce qu’on garde, et pourquoi',
    kept: [
      'Des registres de sécurité, pour prouver les consentements et les changements de compte. Ils contiennent un identifiant de compte aléatoire et, pour certains, une adresse IP.',
      'Les décisions et signalements de modération, sans ton nom, pour protéger la communauté.',
      'Les paiements, sans lien avec toi, pendant 24 mois au plus pour la comptabilité.',
      'La date et le résultat de cette suppression, pour que tu puisses la vérifier.',
      'Les données d’utilisation déjà envoyées à notre service d’analyse, sous un identifiant de compte aléatoire.',
    ],
    storePlan:
      'Tu as un abonnement avec {store}. CoutureCast ne peut pas le résilier. {store} continue de te facturer tant que tu ne le résilies pas là-bas.',
    openStore: 'Ouvrir les abonnements {store}',
    understand: 'Je comprends',
    webPlan:
      'Ton abonnement Premium se termine avec ton compte. On ne rembourse pas le temps qu’il te reste.',
    loadFailed: 'On n’a pas pu charger ton compte. Réessaie.',
    retry: 'Réessayer',
    signInNeeded: 'Connecte-toi pour supprimer ton compte.',
    signIn: 'Se connecter',
    cancel: 'Annuler',
    continue: 'Continuer',
    sendingCode: 'Envoi du code…',
    codeSent:
      'On a envoyé un code à 6 chiffres à {email}. Saisis-le pour supprimer ton compte.',
    code: 'Code à 6 chiffres',
    sendAnother: 'Envoyer un nouveau code',
    confirm: 'Supprimer mon compte',
    deleting: 'Suppression de ton compte…',
    codeInvalid: 'Ce code est faux ou expiré. Rien n’a été supprimé.',
    codeExpired: 'Ton code a plus de 10 minutes. Demande un nouveau code.',
    sendFailed: 'On n’a pas pu envoyer le code. Réessaie bientôt.',
    deleteFailed: 'On n’a pas pu supprimer ton compte. Réessaie bientôt.',
    doneTitle: 'Ton compte est en cours de suppression',
    doneBody:
      'Tu es déconnecté. La suppression complète se termine au plus tard le {date}.',
    statusHint: 'Garde ce lien privé pour suivre la suppression :',
    openStatus: 'Suivre la suppression',
    done: 'Terminé',
    statusTitle: 'État de la suppression du compte',
    stateInProgress: 'En cours',
    stateHeld:
      'En attente. La loi nous oblige à garder un article pour l’instant. Tout le reste est supprimé.',
    stateComplete: 'Terminée',
    requestedOn: 'Demandée le {date}',
    finishBy: 'Se termine au plus tard le {date}',
    overdue:
      'En retard. La suppression devait se terminer au plus tard le {date}. Nous supprimons encore ton compte.',
    completedOn: 'Terminée le {date}',
    statusUnknown:
      'Ce lien ne correspond à aucune suppression. Vérifie que tu l’as copié en entier.',
    statusFailed: 'On n’a pas pu vérifier la suppression. Réessaie bientôt.',
    publicTitle: 'Supprimer ton compte CoutureCast',
    publicIntro:
      'CoutureCast est une application de {developer}. Tu peux supprimer ton compte ici, sans l’application.',
    publicHow:
      'Connecte-toi, lis ce qui va se passer, puis confirme avec un code envoyé à ton adresse e-mail. Dans l’application, va dans Profil, Compte, Supprimer le compte.',
  },
  'tr-TR': {
    row: 'Hesabı sil',
    title: 'Hesabı sil',
    timing:
      'Hesabın ve gönderilerin hemen görünmez olur. Silme işlemi en geç 7 gün içinde tamamlanır. Bunu geri alamazsın.',
    exception:
      'Yasa gereği bir öğeyi daha uzun süre saklamamız gerekebilir. Diğer her şey zamanında silinir.',
    deletedTitle: 'Sildiklerimiz',
    deleted: [
      'Girişin, adın, doğum tarihin ve ayarların',
      'Gardırobun, kombinlerin, seyahatlerin ve kayıtlı yerlerin',
      'Giysi fotoğrafların, Formum fotoğrafın ve selfie’lerin',
      'Topluluktaki gönderilerin, yorumların ve tepkilerin',
    ],
    keptTitle: 'Sakladıklarımız ve nedenleri',
    kept: [
      'Geçmiş onayları ve hesap değişikliklerini kanıtlayan güvenlik kayıtları. Rastgele bir hesap kimliği, bazıları da IP adresi içerir.',
      'Topluluğu korumak için, adın olmadan, denetim kararları ve bildirimler.',
      'Muhasebe için en fazla 24 ay, seninle bağı olmadan, ödeme kayıtları.',
      'Kontrol edebilmen için bu silme işleminin tarihi ve sonucu.',
      'Analiz hizmetimize daha önce, rastgele bir hesap kimliğiyle gönderilen kullanım kayıtları.',
    ],
    storePlan:
      '{store} üzerinden bir aboneliğin var. CoutureCast bunu iptal edemez. Oradan iptal edene kadar {store} ücret almaya devam eder.',
    openStore: '{store} aboneliklerini aç',
    understand: 'Anladım',
    webPlan: 'Premium planın hesabınla birlikte biter. Kalan süre için iade yapmıyoruz.',
    loadFailed: 'Hesabını yükleyemedik. Tekrar dene.',
    retry: 'Tekrar dene',
    signInNeeded: 'Hesabını silmek için giriş yap.',
    signIn: 'Giriş yap',
    cancel: 'Vazgeç',
    continue: 'Devam',
    sendingCode: 'Kod gönderiliyor…',
    codeSent:
      '{email} adresine 6 haneli bir kod gönderdik. Hesabını silmek için kodu gir.',
    code: '6 haneli kod',
    sendAnother: 'Yeni kod gönder',
    confirm: 'Hesabımı sil',
    deleting: 'Hesabın siliniyor…',
    codeInvalid: 'Kod yanlış veya süresi dolmuş. Hiçbir şey silinmedi.',
    codeExpired: 'Kodun 10 dakikadan eski. Yeni bir kod gönder.',
    sendFailed: 'Kodu gönderemedik. Biraz sonra tekrar dene.',
    deleteFailed: 'Hesabını silemedik. Biraz sonra tekrar dene.',
    doneTitle: 'Hesabın siliniyor',
    doneBody: 'Çıkış yaptın. Silme işlemi en geç {date} tarihinde tamamlanır.',
    statusHint: 'Silme işlemini kontrol etmek için bu özel bağlantıyı sakla:',
    openStatus: 'Silme işlemini kontrol et',
    done: 'Bitti',
    statusTitle: 'Hesap silme durumu',
    stateInProgress: 'Devam ediyor',
    stateHeld:
      'Beklemede. Yasa gereği bir öğeyi şimdilik saklamamız gerekiyor. Diğer her şey silindi.',
    stateComplete: 'Tamamlandı',
    requestedOn: 'İstek tarihi: {date}',
    finishBy: 'En geç bitiş: {date}',
    overdue:
      'Gecikti. En geç {date} tarihinde bitmesi gerekiyordu. Hesabını silmeye devam ediyoruz.',
    completedOn: 'Tamamlanma tarihi: {date}',
    statusUnknown:
      'Bu bağlantı bir silme işlemiyle eşleşmiyor. Tamamını kopyaladığından emin ol.',
    statusFailed: 'Silme işlemini kontrol edemedik. Biraz sonra tekrar dene.',
    publicTitle: 'CoutureCast hesabını sil',
    publicIntro:
      'CoutureCast, {developer} tarafından geliştirilir. Hesabını uygulama olmadan buradan silebilirsin.',
    publicHow:
      'Giriş yap, ne olacağını oku, sonra e-postana gönderdiğimiz kodla onayla. Uygulamada Profil, Hesap, Hesabı sil yolunu izle.',
  },
  'de-DE': {
    row: 'Konto löschen',
    title: 'Konto löschen',
    timing:
      'Dein Konto und deine Beiträge sind sofort nicht mehr sichtbar. Die vollständige Löschung ist nach spätestens 7 Tagen fertig. Du kannst sie nicht rückgängig machen.',
    exception:
      'Das Gesetz kann uns verpflichten, einen Gegenstand länger aufzubewahren. Alles andere löschen wir rechtzeitig.',
    deletedTitle: 'Was wir löschen',
    deleted: [
      'Deine Anmeldung, deinen Namen, dein Geburtsdatum und deine Einstellungen',
      'Deinen Kleiderschrank, deine Outfits, Reisen und gespeicherten Orte',
      'Deine Kleidungsfotos, dein Mein-Form-Foto und deine Selfies',
      'Deine Beiträge, Kommentare und Reaktionen in der Community',
    ],
    keptTitle: 'Was wir behalten, und warum',
    kept: [
      'Sicherheitsprotokolle als Nachweis für Einwilligungen und Kontoänderungen. Sie enthalten eine zufällige Konto-ID, einige auch eine IP-Adresse.',
      'Moderationsentscheidungen und Meldungen, ohne deinen Namen, zum Schutz der Community.',
      'Zahlungsvorgänge ohne Bezug zu dir, bis zu 24 Monate für die Buchhaltung.',
      'Datum und Ergebnis dieser Löschung, damit du sie prüfen kannst.',
      'Nutzungsdaten, die schon unter einer zufälligen Konto-ID an unseren Analysedienst gingen.',
    ],
    storePlan:
      'Du hast ein Abo über {store}. CoutureCast kann es nicht kündigen. {store} bucht weiter ab, bis du dort kündigst.',
    openStore: 'Abos bei {store} öffnen',
    understand: 'Verstanden',
    webPlan:
      'Dein Premium-Abo endet mit deinem Konto. Die restliche Zeit erstatten wir nicht.',
    loadFailed: 'Dein Konto konnte nicht geladen werden. Versuch es noch einmal.',
    retry: 'Noch einmal versuchen',
    signInNeeded: 'Melde dich an, um dein Konto zu löschen.',
    signIn: 'Anmelden',
    cancel: 'Abbrechen',
    continue: 'Weiter',
    sendingCode: 'Code wird gesendet …',
    codeSent:
      'Wir haben einen 6-stelligen Code an {email} gesendet. Gib ihn ein, um dein Konto zu löschen.',
    code: '6-stelliger Code',
    sendAnother: 'Neuen Code senden',
    confirm: 'Mein Konto löschen',
    deleting: 'Dein Konto wird gelöscht …',
    codeInvalid: 'Der Code ist falsch oder abgelaufen. Es wurde nichts gelöscht.',
    codeExpired: 'Dein Code ist älter als 10 Minuten. Sende einen neuen.',
    sendFailed: 'Der Code konnte nicht gesendet werden. Versuch es bald noch einmal.',
    deleteFailed: 'Dein Konto konnte nicht gelöscht werden. Versuch es bald noch einmal.',
    doneTitle: 'Dein Konto wird gelöscht',
    doneBody:
      'Du bist abgemeldet. Die vollständige Löschung ist spätestens am {date} fertig.',
    statusHint: 'Bewahre diesen privaten Link auf, um die Löschung zu prüfen:',
    openStatus: 'Löschung prüfen',
    done: 'Fertig',
    statusTitle: 'Stand der Kontolöschung',
    stateInProgress: 'Läuft',
    stateHeld:
      'Angehalten. Wir müssen einen Gegenstand vorerst gesetzlich aufbewahren. Alles andere ist gelöscht.',
    stateComplete: 'Abgeschlossen',
    requestedOn: 'Beantragt am {date}',
    finishBy: 'Fertig bis {date}',
    overdue:
      'Verspätet. Die Löschung sollte bis {date} fertig sein. Wir löschen dein Konto noch.',
    completedOn: 'Abgeschlossen am {date}',
    statusUnknown:
      'Dieser Link passt zu keiner Löschung. Prüf, ob du ihn ganz kopiert hast.',
    statusFailed:
      'Die Löschung konnte nicht geprüft werden. Versuch es bald noch einmal.',
    publicTitle: 'Dein CoutureCast-Konto löschen',
    publicIntro:
      'CoutureCast wird von {developer} entwickelt. Du kannst dein Konto hier löschen, ohne die App.',
    publicHow:
      'Melde dich an, lies, was passiert, und bestätige mit einem Code, den wir dir per E-Mail senden. In der App: Profil, Konto, Konto löschen.',
  },
  'it-IT': {
    row: 'Elimina account',
    title: 'Elimina account',
    timing:
      'Il tuo account e i tuoi post spariscono subito. L’eliminazione completa termina entro 7 giorni. Non puoi annullarla.',
    exception:
      'La legge può obbligarci a conservare un articolo più a lungo. Tutto il resto viene eliminato in tempo.',
    deletedTitle: 'Cosa eliminiamo',
    deleted: [
      'Il tuo accesso, il nome, la data di nascita e le impostazioni',
      'Il tuo guardaroba, gli outfit, i viaggi e i luoghi salvati',
      'Le foto dei tuoi capi, la foto La Mia Forma e i selfie',
      'I tuoi post, commenti e reazioni nella community',
    ],
    keptTitle: 'Cosa conserviamo, e perché',
    kept: [
      'Registri di sicurezza, per provare i consensi e le modifiche all’account. Contengono un ID account casuale e, in alcuni casi, un indirizzo IP.',
      'Decisioni e segnalazioni di moderazione, senza il tuo nome, per proteggere la community.',
      'Dati dei pagamenti, senza legami con te, fino a 24 mesi per la contabilità.',
      'La data e l’esito di questa eliminazione, così puoi controllarla.',
      'Eventi d’uso già inviati al nostro servizio di analisi, con un id account casuale.',
    ],
    storePlan:
      'Hai un abbonamento con {store}. CoutureCast non può disdirlo. {store} continua ad addebitarlo finché non lo disdici lì.',
    openStore: 'Apri gli abbonamenti di {store}',
    understand: 'Ho capito',
    webPlan:
      'Il tuo piano Premium termina con l’account. Non rimborsiamo il tempo che ti resta.',
    loadFailed: 'Non siamo riusciti a caricare il tuo account. Riprova.',
    retry: 'Riprova',
    signInNeeded: 'Accedi per eliminare il tuo account.',
    signIn: 'Accedi',
    cancel: 'Annulla',
    continue: 'Continua',
    sendingCode: 'Invio del codice…',
    codeSent:
      'Abbiamo inviato un codice di 6 cifre a {email}. Inseriscilo per eliminare il tuo account.',
    code: 'Codice di 6 cifre',
    sendAnother: 'Invia un nuovo codice',
    confirm: 'Elimina il mio account',
    deleting: 'Eliminazione del tuo account…',
    codeInvalid: 'Il codice è sbagliato o scaduto. Non è stato eliminato nulla.',
    codeExpired: 'Il tuo codice ha più di 10 minuti. Inviane uno nuovo.',
    sendFailed: 'Non siamo riusciti a inviare il codice. Riprova tra poco.',
    deleteFailed: 'Non siamo riusciti a eliminare il tuo account. Riprova tra poco.',
    doneTitle: 'Stiamo eliminando il tuo account',
    doneBody: 'Sei uscito dall’account. L’eliminazione completa termina entro il {date}.',
    statusHint: 'Conserva questo link privato per controllare l’eliminazione:',
    openStatus: 'Controlla l’eliminazione',
    done: 'Fine',
    statusTitle: 'Stato dell’eliminazione dell’account',
    stateInProgress: 'In corso',
    stateHeld:
      'In sospeso. Per legge dobbiamo conservare un articolo per ora. Tutto il resto è eliminato.',
    stateComplete: 'Completata',
    requestedOn: 'Richiesta il {date}',
    finishBy: 'Termina entro il {date}',
    overdue:
      'In ritardo. Doveva terminare entro il {date}. Stiamo ancora eliminando il tuo account.',
    completedOn: 'Completata il {date}',
    statusUnknown:
      'Questo link non corresponde a nessuna eliminazione. Controlla di averlo copiato tutto.',
    statusFailed: 'Non siamo riusciti a controllare l’eliminazione. Riprova tra poco.',
    publicTitle: 'Elimina il tuo account CoutureCast',
    publicIntro:
      'CoutureCast è un’app di {developer}. Puoi eliminare il tuo account qui, senza l’app.',
    publicHow:
      'Accedi, leggi cosa succede, poi conferma con un codice che inviamo alla tua email. Nell’app vai su Profilo, Account, Elimina account.',
  },
  'pt-BR': {
    row: 'Excluir conta',
    title: 'Excluir conta',
    timing:
      'Sua conta e seus posts somem na hora. A exclusão completa termina em até 7 dias. Não dá para desfazer.',
    exception:
      'A lei pode exigir que a gente guarde um item por mais tempo. Todo o resto é excluído no prazo.',
    deletedTitle: 'O que excluímos',
    deleted: [
      'Seu login, nome, data de nascimento e configurações',
      'Seu guarda-roupa, looks, viagens e lugares salvos',
      'As fotos das suas peças, sua foto Minha Forma e suas selfies',
      'Seus posts, comentários e reações na comunidade',
    ],
    keptTitle: 'O que guardamos, e por quê',
    kept: [
      'Registros de segurança, para comprovar consentimentos e mudanças na conta. Eles têm um ID de conta aleatório, e alguns têm um endereço IP.',
      'Decisões e denúncias de moderação, sem seu nome, para proteger a comunidade.',
      'Eventos de pagamento, sem ligação com você, por até 24 meses para a contabilidade.',
      'A data e o resultado desta exclusão, para você poder conferir.',
      'Eventos de uso já enviados ao nosso serviço de análise, com um id de conta aleatório.',
    ],
    storePlan:
      'Você tem uma assinatura pela {store}. O CoutureCast não pode cancelá-la. A {store} continua cobrando até você cancelar por lá.',
    openStore: 'Abrir assinaturas da {store}',
    understand: 'Entendi',
    webPlan:
      'Seu plano Premium termina com a sua conta. Não reembolsamos o tempo que resta.',
    loadFailed: 'Não foi possível carregar sua conta. Tente de novo.',
    retry: 'Tentar de novo',
    signInNeeded: 'Entre para excluir sua conta.',
    signIn: 'Entrar',
    cancel: 'Cancelar',
    continue: 'Continuar',
    sendingCode: 'Enviando o código…',
    codeSent:
      'Enviamos um código de 6 dígitos para {email}. Digite o código para excluir sua conta.',
    code: 'Código de 6 dígitos',
    sendAnother: 'Enviar outro código',
    confirm: 'Excluir minha conta',
    deleting: 'Excluindo sua conta…',
    codeInvalid: 'O código está errado ou expirou. Nada foi excluído.',
    codeExpired: 'Seu código tem mais de 10 minutos. Envie um novo.',
    sendFailed: 'Não foi possível enviar o código. Tente de novo em breve.',
    deleteFailed: 'Não foi possível excluir sua conta. Tente de novo em breve.',
    doneTitle: 'Sua conta está sendo excluída',
    doneBody: 'Você saiu da conta. A exclusão completa termina até {date}.',
    statusHint: 'Guarde este link privado para acompanhar a exclusão:',
    openStatus: 'Acompanhar a exclusão',
    done: 'Concluir',
    statusTitle: 'Status da exclusão da conta',
    stateInProgress: 'Em andamento',
    stateHeld:
      'Em espera. A lei exige que a gente guarde um item por enquanto. Todo o resto foi excluído.',
    stateComplete: 'Concluída',
    requestedOn: 'Pedida em {date}',
    finishBy: 'Termina até {date}',
    overdue: 'Atrasada. Devia terminar até {date}. Ainda estamos excluindo sua conta.',
    completedOn: 'Concluída em {date}',
    statusUnknown:
      'Este link não corresponde a nenhuma exclusão. Confira se você copiou o link todo.',
    statusFailed: 'Não foi possível conferir a exclusão. Tente de novo em breve.',
    publicTitle: 'Exclua sua conta do CoutureCast',
    publicIntro:
      'O CoutureCast é um app de {developer}. Você pode excluir sua conta aqui, sem o app.',
    publicHow:
      'Entre, leia o que acontece e confirme com um código que enviamos para o seu e-mail. No app, vá em Perfil, Conta, Excluir conta.',
  },
  'pt-PT': {
    row: 'Eliminar conta',
    title: 'Eliminar conta',
    timing:
      'A tua conta e as tuas publicações deixam de se ver de imediato. A eliminação completa termina no prazo de 7 dias. Não a podes anular.',
    exception:
      'A lei pode obrigar-nos a guardar um artigo durante mais tempo. Tudo o resto é eliminado a tempo.',
    deletedTitle: 'O que eliminamos',
    deleted: [
      'O teu início de sessão, nome, data de nascimento e definições',
      'O teu guarda-roupa, conjuntos, viagens e locais guardados',
      'As fotografias das tuas peças, a tua foto A Minha Forma e as tuas selfies',
      'As tuas publicações, comentários e reações na comunidade',
    ],
    keptTitle: 'O que guardamos, e porquê',
    kept: [
      'Registos de segurança, para comprovar consentimentos e alterações à conta. Têm um identificador de conta aleatório e alguns incluem um endereço IP.',
      'Decisões e denúncias de moderação, sem o teu nome, para proteger a comunidade.',
      'Eventos de pagamento, sem ligação a ti, até 24 meses para a contabilidade.',
      'A data e o resultado desta eliminação, para a poderes consultar.',
      'Eventos de utilização já enviados ao nosso serviço de análise, com um id de conta aleatório.',
    ],
    storePlan:
      'Tens uma subscrição através da {store}. O CoutureCast não a pode cancelar. A {store} continua a cobrar até a cancelares lá.',
    openStore: 'Abrir subscrições da {store}',
    understand: 'Compreendo',
    webPlan:
      'O teu plano Premium termina com a tua conta. Não reembolsamos o tempo que resta.',
    loadFailed: 'Não foi possível carregar a tua conta. Tenta de novo.',
    retry: 'Tentar de novo',
    signInNeeded: 'Inicia sessão para eliminar a tua conta.',
    signIn: 'Iniciar sessão',
    cancel: 'Cancelar',
    continue: 'Continuar',
    sendingCode: 'A enviar o código…',
    codeSent:
      'Enviámos um código de 6 dígitos para {email}. Introduz o código para eliminar a tua conta.',
    code: 'Código de 6 dígitos',
    sendAnother: 'Enviar um novo código',
    confirm: 'Eliminar a minha conta',
    deleting: 'A eliminar a tua conta…',
    codeInvalid: 'O código está errado ou expirou. Nada foi eliminado.',
    codeExpired: 'O teu código tem mais de 10 minutos. Envia um novo.',
    sendFailed: 'Não foi possível enviar o código. Tenta de novo em breve.',
    deleteFailed: 'Não foi possível eliminar a tua conta. Tenta de novo em breve.',
    doneTitle: 'A tua conta está a ser eliminada',
    doneBody: 'Terminaste a sessão. A eliminação completa termina até {date}.',
    statusHint: 'Guarda esta ligação privada para acompanhar a eliminação:',
    openStatus: 'Acompanhar a eliminação',
    done: 'Concluir',
    statusTitle: 'Estado da eliminação da conta',
    stateInProgress: 'Em curso',
    stateHeld:
      'Em espera. A lei obriga-nos a guardar um artigo por agora. Tudo o resto foi eliminado.',
    stateComplete: 'Concluída',
    requestedOn: 'Pedida a {date}',
    finishBy: 'Termina até {date}',
    overdue:
      'Em atraso. Devia terminar até {date}. Ainda estamos a eliminar a tua conta.',
    completedOn: 'Concluída a {date}',
    statusUnknown:
      'Esta ligação não corresponde a nenhuma eliminação. Verifica se a copiaste por inteiro.',
    statusFailed: 'Não foi possível consultar a eliminação. Tenta de novo em breve.',
    publicTitle: 'Elimina a tua conta CoutureCast',
    publicIntro:
      'O CoutureCast é uma app de {developer}. Podes eliminar a tua conta aqui, sem a app.',
    publicHow:
      'Inicia sessão, lê o que acontece e confirma com um código que enviamos para o teu email. Na app, vai a Perfil, Conta, Eliminar conta.',
  },
}

export function getAccountDeletionStrings(
  language: string | undefined
): AccountDeletionStrings {
  return ACCOUNT_DELETION_STRINGS[resolveFederatedSignInLocale(language)]
}

/** Fills every `{name}` in the text; a name with no value stays visible, so a test catches it. */
export function fillAccountDeletionText(
  text: string,
  values: Readonly<Record<string, string>>
): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
}

/** A date in the member's language and time zone, the form every deletion screen shows. */
export function formatDeletionDate(iso: string, language: string | undefined): string {
  return new Intl.DateTimeFormat(resolveFederatedSignInLocale(language), {
    dateStyle: 'long',
  }).format(new Date(iso))
}

/** The private status page; the reference stays in the fragment, which no server receives. */
export function accountDeletionStatusUrl(origin: string, reference: string): string {
  return `${origin.replace(/\/+$/, '')}/account-deletion/status#${reference}`
}
