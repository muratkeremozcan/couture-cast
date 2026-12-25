import {
  defaultSupportedLocale,
  resolveSupportedLocale,
} from '@couture/api-client/contracts/http'
import i18n from './i18n'
import { mobileApplicationUserId, subscribeMobileApplicationUser } from './mobile-auth'
import { clearWidgetData } from './widget-share'

/**
 * Clears the widgets and the watch when a member leaves this phone, by signing out, losing the
 * session or switching accounts. They kept the last member's outfit and weather until the next
 * member's first forecast.
 */
export function clearWidgetsWhenMemberLeaves(): () => void {
  let member = mobileApplicationUserId()
  return subscribeMobileApplicationUser(() => {
    const previous = member
    member = mobileApplicationUserId()
    if (!previous) return
    const locale = resolveSupportedLocale(i18n.language) ?? defaultSupportedLocale
    clearWidgetData(locale).catch((error: unknown) =>
      console.warn('[Widgets] Could not clear the last member', error)
    )
  })
}
