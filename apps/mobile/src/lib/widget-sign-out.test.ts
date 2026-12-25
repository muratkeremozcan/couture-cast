import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockRitualResponse } from '../test-utils/msw/handlers'
import i18n, { initI18n } from './i18n'
import { setMobileAccessTokenResolver, setMobileApplicationUserId } from './mobile-auth'
import { readLatestRitualCache, ritualCacheOwner, saveRitualCache } from './ritual-cache'
import type { WidgetData } from './widget-share'
import { clearWidgetsIfSignedOut, clearWidgetsWhenMemberLeaves } from './widget-sign-out'

const widget = () =>
  JSON.parse(localStorage.getItem('OutfitWidgetData') ?? 'null') as WidgetData | null

const save = (member: string) =>
  saveRitualCache(ritualCacheOwner(member), 'en-US', {
    data: mockRitualResponse,
    timestamp: Date.now(),
  })

describe('widgets when a member leaves the phone', () => {
  let stop: () => void

  beforeEach(async () => {
    await initI18n()
    await i18n.changeLanguage('en-US')
    localStorage.clear()
    setMobileApplicationUserId(null)
    stop = clearWidgetsWhenMemberLeaves()
  })

  afterEach(() => {
    stop()
    setMobileApplicationUserId(null)
    localStorage.clear()
  })

  it('replaces the outfit, weather and alert at sign-out', async () => {
    setMobileApplicationUserId('member-a')
    await save('member-a')
    const shown = widget()!
    expect(shown.currentTemp).not.toBe('--')

    setMobileApplicationUserId(null)

    await vi.waitFor(() => expect(widget()?.currentTemp).toBe('--'))
    const cleared = widget()!
    expect(Object.keys(cleared).sort()).toEqual(Object.keys(shown).sort())
    expect(cleared).toMatchObject({
      nowOutfitSummary: cleared.unavailableLabel,
      nextOutfitSummary: cleared.unavailableLabel,
      nextHourTime: '',
      hasSevereAlert: false,
      severeAlertTitle: '',
      alertsEnabled: false,
    })
    // The watch drops a payload that is not newer than the one it holds.
    expect(Date.parse(cleared.lastUpdated)).toBeGreaterThanOrEqual(
      Date.parse(shown.lastUpdated)
    )
  })

  it('clears them when another member signs in on the same phone', async () => {
    setMobileApplicationUserId('member-a')
    await save('member-a')
    setMobileApplicationUserId('member-b')
    await vi.waitFor(() => expect(widget()?.currentTemp).toBe('--'))
    await save('member-b')
    expect(widget()?.currentTemp).not.toBe('--')
  })

  it('keeps a forecast that lands after the sign-out off the widgets', async () => {
    setMobileApplicationUserId('member-a')
    const late = save('member-a')
    setMobileApplicationUserId(null)
    await late
    await vi.waitFor(() => expect(widget()?.currentTemp).toBe('--'))
  })

  it('forgets the saved forecast, so a quick return loads and publishes a new one', async () => {
    const saved = () => readLatestRitualCache(ritualCacheOwner('member-a'), 'en-US')
    setMobileApplicationUserId('member-a')
    await save('member-a')
    await expect(saved()).resolves.not.toBeNull()
    setMobileApplicationUserId(null)
    await vi.waitFor(async () => expect(await saved()).toBeNull())
  })

  describe('at launch', () => {
    let restore: () => void
    const launch = async (resolver: () => string | undefined) => {
      localStorage.setItem('OutfitWidgetData', JSON.stringify({ currentTemp: '70°F' }))
      restore = setMobileAccessTokenResolver(resolver)
      await clearWidgetsIfSignedOut().catch(() => undefined)
      return widget()?.currentTemp
    }
    afterEach(() => restore())

    it('clears the last member when no session is left', async () => {
      await expect(launch(() => undefined)).resolves.toBe('--')
    })

    it('keeps a signed-in member, and one whose session cannot be checked', async () => {
      await expect(launch(() => 'token')).resolves.toBe('70°F')
      restore()
      await expect(
        launch(() => {
          throw new Error('Session verification is unavailable.')
        })
      ).resolves.toBe('70°F')
    })
  })

  it('leaves the widgets alone when a member signs in or opens the app', () => {
    setMobileApplicationUserId('member-a')
    expect(widget()).toBeNull()
  })
})
