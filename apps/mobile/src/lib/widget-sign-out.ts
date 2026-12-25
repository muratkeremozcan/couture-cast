import {
  defaultSupportedLocale,
  resolveSupportedLocale,
} from '@couture/api-client/contracts/http'
import i18n from './i18n'
import {
  mobileApplicationUserId,
  resolveMobileAccessToken,
  subscribeMobileApplicationUser,
} from './mobile-auth'
import { forgetLatestRitual, ritualCacheOwner } from './ritual-cache'
import { clearWidgetData } from './widget-share'

const appLocale = () => resolveSupportedLocale(i18n.language) ?? defaultSupportedLocale

/**
 * Clears the widgets and the watch when a member leaves this phone, by signing out, losing the
 * session or switching accounts. They kept the last member's outfit and weather until the next
 * member's first forecast.
 *
 * The member's saved forecast is forgotten too. A return within 15 minutes would otherwise show it
 * on Home without a new load, and only a new load fills the widgets again.
 */
export function clearWidgetsWhenMemberLeaves(): () => void {
  let member = mobileApplicationUserId()
  return subscribeMobileApplicationUser(() => {
    const previous = member
    member = mobileApplicationUserId()
    if (!previous) return
    void forgetLatestRitual(ritualCacheOwner(previous))
    clearWidgetData(appLocale()).catch((error: unknown) =>
      console.warn('[Widgets] Could not clear the last member', error)
    )
  })
}

/**
 * The same for a session that ended while the app was closed: no member leaves then, because none
 * was restored. A session that cannot be checked, as when offline, throws and changes nothing.
 */
export async function clearWidgetsIfSignedOut(): Promise<void> {
  if (!(await resolveMobileAccessToken()) && !mobileApplicationUserId())
    await clearWidgetData(appLocale())
}
