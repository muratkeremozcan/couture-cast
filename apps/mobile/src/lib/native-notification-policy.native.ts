// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import Constants, { AppOwnership } from 'expo-constants'
import type * as ExpoNotifications from 'expo-notifications'
import { Platform } from 'react-native'
import { communityNotificationDataSchema } from '@couture/api-client/contracts/http'

/** The data block `apps/api/src/modules/moderation/moderation-sla.channel.ts` sends. */
export function isModerationSlaPush(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { source?: unknown }).source === 'moderation_sla'
  )
}

// The root imports this module before its first render. The foreground policy belongs to the
// app process, independent of which member is signed in or which response listeners are mounted.
if (!(Platform.OS === 'android' && Constants.appOwnership === AppOwnership.Expo)) {
  // Expo evaluates its default handler and push registration at module load. Keep that
  // load inside the Expo Go guard while installing our app's policy synchronously.
  const { setNotificationHandler } =
    require('expo-notifications') as typeof ExpoNotifications
  setNotificationHandler({
    handleNotification: (notification) => {
      const data = notification.request.content.data
      // A moderation SLA alert (the API's push channel) shows like a community one, so a
      // moderator with the app open still sees it. Tapping it opens nothing in the app.
      const moderation = isModerationSlaPush(data)
      const shown = communityNotificationDataSchema.safeParse(data).success || moderation
      return Promise.resolve({
        shouldShowBanner: shown,
        shouldShowList: shown,
        // A moderation alert sounds, so a moderator with the app open notices it.
        shouldPlaySound: moderation,
        shouldSetBadge: false,
      })
    },
  })
}
