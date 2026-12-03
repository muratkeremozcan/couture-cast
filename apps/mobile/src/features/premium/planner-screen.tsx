// Story 5.5 Task 8 owner: the mobile 7-day outfit planner screen.
// Story 5.5 Task 8 step 2 owner: own the screen states, the themed day cards and the per-date reshuffle in `apps/mobile/src/features/premium/planner-screen.tsx`, reached from the thin route `apps/mobile/app/planner.tsx` and the `PlannerLinkRow` in `apps/mobile/app/(tabs)/settings.tsx`
//
// The mobile counterpart of `apps/web/src/app/components/planner-rail.tsx` (Decision 7),
// built on the same state-machine shape `palette-advisor-screen.tsx` and
// `settings.tsx`'s `PremiumThemeSection` already established for a premium surface:
//
// - No English ever reaches the screen from a thrown message. `src/lib/planner`
//   classifies every failure into a `PlannerFailureReason`, and this file maps each
//   member onto a `commerce.premium.planner.*` key or onto a state change.
// - A degraded weather confidence renders its own label rather than borrowing the
//   `hourly` card's shape -- an `unavailable` day never implies a precision it does not
//   have (AC 2/7).
// - A failed date is its own `error` card; it never blanks the six ready dates around it
//   (AC 3).
// - Reshuffle loading, success, "no alternative", and conflict state all belong to the
//   one date they describe, and a busy card refuses a second tap (AC 4/7).
//
// It lives under `src/features` rather than `app/` for the same reason
// `palette-advisor-screen.tsx` does: it stays covered by the component test runner, and
// it deliberately does not render `<Stack.Screen>` itself, since that import chain pulls
// in native-only modules the browser-based runner cannot polyfill.
// Story CC-7.12 D10, D11: Looks' Plan segment renders `PlannerBody`, and `app/planner.tsx` is a
// redirect to it. The locked and signed-out states render the free preview (a sample week and
// one Upgrade) in place of the old lock panel.
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
import { useNativeDisplayPreferences } from '@/src/lib/display-preferences'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  type HostInstance,
  type KeyDownEvent,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import { router } from 'expo-router'
import {
  DEFAULT_PLANNER_TIME_SLOTS,
  formatLocalizedList,
  formatWeatherTemperatureText,
  getGuestPreviewStrings,
  PLANNER_TIME_SLOTS,
  plannerTimesUnavailableAnnouncement,
  reshuffleChangedOnlyHiddenLooks,
  sampleLookText,
  sampleWeek,
  togglePlannerTimeSlot,
  visiblePlannerOutfits,
  type PlannerTimeSlot,
  type PlannerTimeSlots,
} from '@couture/utils'
import { onLocationsChanged } from '@/src/lib/locations'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import {
  defaultSupportedLocale,
  resolveSupportedLocale,
  type PlannerDayResult,
  type PlannerReadyDay,
  type PlannerReshuffleResponse,
  type PlannerResponse,
  type PlannerScenarioOutfit,
} from '@couture/api-client/contracts/http'

import { createSchemeStyles, Text, View } from '@/components/themed'
import { dispatchMobileAnnouncement } from '@/components/save-feedback/save-feedback-context'
import { useAppTheme } from '@/src/theme/theme-context'
import { ThemeCardSurface } from '@/src/theme/theme-card-surface'
import { useTokens } from '@/src/theme/tokens'
import { SampleGarmentArt } from '@/src/features/preview/guest-preview-parts'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { formatTemperature } from '@/src/lib/formatters'
import { PlannerOutfitPreview } from '@/src/features/looks/planner-outfit-preview'
import { TripsSection } from '@/src/features/looks/trips-section'
import {
  formatPlannerDayLabel,
  getPlannerFromMobile,
  plannerFailureReason,
  reshufflePlannerDayFromMobile,
} from '@/src/lib/planner'
import {
  loadPlannerTimeSlotsPreference,
  type PlannerTimeSlotsPreference,
} from '@/src/lib/planner-looks-preference'

type ScreenState =
  | 'loading'
  | 'signed_out'
  | 'locked'
  | 'disabled'
  | 'ready'
  | 'load_failed'
  | 'missing_city'

interface DayNotice {
  text: string
  isError: boolean
}

function TimesOfDayControl({
  slots,
  hasReadyDays,
  onToggle,
}: {
  slots: PlannerTimeSlots
  hasReadyDays: boolean
  onToggle: (slot: PlannerTimeSlot) => boolean
}) {
  const { t, i18n } = useTranslation()
  const tone = useTone()
  const [expanded, setExpanded] = useState(false)
  const [rejectedChanges, setRejectedChanges] = useState(0)
  const triggerRef = useRef<ComponentRef<typeof Pressable>>(null)
  const optionsId = useId()
  const instructionId = useId()
  const selectedNamesId = useId()
  if (!hasReadyDays) return null
  const label = t('commerce.premium.planner.timesOfDay')
  const slotLabel = (slot: PlannerTimeSlot) =>
    t(`commerce.premium.planner.scenario.${slot}`)
  const selectedNames = formatLocalizedList(slots.map(slotLabel), i18n.language)
  const instruction = t('commerce.premium.planner.chooseAtLeastOneTimeOfDay')
  const allSelected = slots.length === PLANNER_TIME_SLOTS.length
  const summary = allSelected ? t('commerce.premium.planner.allThree') : selectedNames
  const accessibleLabel =
    allSelected && Platform.OS !== 'web'
      ? `${label}, ${summary}. ${selectedNames}`
      : `${label}, ${summary}`

  function close() {
    setExpanded(false)
    setRejectedChanges(0)
    const trigger = triggerRef.current
    if (Platform.OS === 'web') {
      trigger?.focus()
    } else {
      const handle = safeFindNodeHandle(trigger)
      if (handle !== null) AccessibilityInfo.setAccessibilityFocus(handle)
    }
  }

  const eventKey = (event: KeyDownEvent) =>
    'key' in event ? event.key : event.nativeEvent.key

  function handleEscape(event: KeyDownEvent) {
    if (eventKey(event) !== 'Escape' || !expanded) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  function change(slot: PlannerTimeSlot) {
    if (onToggle(slot)) {
      setRejectedChanges(0)
    } else if (Platform.OS === 'web') {
      setRejectedChanges((count) => count + 1)
    } else {
      dispatchMobileAnnouncement(instruction, 'polite')
    }
  }

  return (
    <View style={styles.timesControl}>
      <Pressable
        ref={triggerRef}
        accessibilityRole="button"
        accessibilityLabel={accessibleLabel}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        {...(Platform.OS === 'web'
          ? {
              onKeyDown: handleEscape,
              'aria-controls': expanded ? optionsId : undefined,
              'aria-describedby': allSelected ? selectedNamesId : undefined,
            }
          : {})}
        onPress={() => (expanded ? close() : setExpanded(true))}
        style={[styles.secondaryButton, styles.timesTrigger, tone.button]}
        testID="planner-time-of-day"
      >
        <Text style={styles.timesLabel}>{label}</Text>
        <Text style={styles.timesLabel}>
          {summary} {expanded ? '▴' : '▾'}
        </Text>
      </Pressable>
      {allSelected && Platform.OS === 'web' && (
        <Text nativeID={selectedNamesId} style={styles.hiddenAnnouncement}>
          {selectedNames}
        </Text>
      )}
      {expanded && (
        <View
          style={styles.timesControl}
          {...(Platform.OS === 'web'
            ? {
                role: 'group' as const,
                'aria-label': label,
                'aria-describedby': instructionId,
              }
            : {})}
          nativeID={optionsId}
          testID="planner-time-of-day-options"
        >
          <Text nativeID={instructionId} style={styles.body}>
            {instruction}
          </Text>
          <View style={styles.timesOptions}>
            {PLANNER_TIME_SLOTS.map((slot) => {
              const checked = slots.includes(slot)
              return (
                <Pressable
                  key={slot}
                  {...(Platform.OS === 'web'
                    ? {
                        tabIndex: 0 as const,
                        onKeyDown: (event: KeyDownEvent) => {
                          handleEscape(event)
                          if (eventKey(event) !== ' ') return
                          event.preventDefault()
                          if (
                            !('repeat' in event ? event.repeat : event.nativeEvent.repeat)
                          )
                            change(slot)
                        },
                      }
                    : {})}
                  accessibilityRole="checkbox"
                  accessibilityLabel={slotLabel(slot)}
                  accessibilityState={{ checked }}
                  aria-checked={checked}
                  onPress={() => change(slot)}
                  testID={`planner-time-of-day-${slot}`}
                  style={[
                    styles.secondaryButton,
                    styles.timesOption,
                    checked ? tone.selectedButton : tone.button,
                  ]}
                >
                  <Text style={[styles.timesLabel, checked && tone.selectedButtonText]}>
                    {checked ? '✓ ' : ''}
                    {slotLabel(slot)}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      )}
      {Platform.OS === 'web' && (
        <View
          role="status"
          aria-atomic="true"
          style={styles.hiddenAnnouncement}
          testID="planner-time-of-day-announcement"
        >
          {rejectedChanges > 0 && <Text key={rejectedChanges}>{instruction}</Text>}
        </View>
      )}
    </View>
  )
}

function PlannerLoading() {
  const { t } = useTranslation()
  return (
    <ActivityIndicator
      accessibilityLabel={t('commerce.premium.planner.loading')}
      testID="planner-loading"
    />
  )
}

function UnavailableTimesStatus({ message }: { message: string }) {
  useEffect(() => {
    if (Platform.OS === 'ios' && message) dispatchMobileAnnouncement(message, 'polite')
  }, [message])

  if (Platform.OS === 'ios') return null
  return (
    <Text
      role="status"
      accessibilityLiveRegion="polite"
      aria-live="polite"
      aria-atomic="true"
      style={styles.hiddenAnnouncement}
      testID="planner-times-unavailable-announcement"
    >
      {message}
    </Text>
  )
}

/** Replaces one date's entry in the seven-item array, keeping every other date as-is. */
function replaceDay(
  days: readonly PlannerDayResult[],
  next: PlannerReadyDay
): PlannerDayResult[] {
  return days.map((day) => (day.planDate === next.planDate ? next : day))
}

function reshuffleFeedbackKey(
  day: PlannerReadyDay,
  result: PlannerReshuffleResponse['data'],
  slots: PlannerTimeSlots
) {
  if (result.unchanged) return 'unchanged'
  return reshuffleChangedOnlyHiddenLooks(day.outfits, result.day.outfits, slots)
    ? 'hiddenUpdated'
    : 'success'
}

/**
 * Story CC-7.12 D10, P4, P5: the free Plan preview for a member without Premium and for a
 * signed-out visitor. The one line and Upgrade (the screen's primary) sit above a sample week of
 * seven days starting today. Upgrade opens Profile's Premium section, or sign-in when signed out;
 * it never calls a purchase or entitlement endpoint.
 */
function FreePlanPreview({ signedOut }: { signedOut: boolean }) {
  const { t, i18n } = useTranslation()
  const { colors, radius, shell, space, type, fontWeight } = useTokens()
  const { fontScale, width } = useWindowDimensions()
  const stackNames = fontScale >= 1.5 && width <= 400
  const locale = i18n.resolvedLanguage ?? i18n.language
  const strings = getGuestPreviewStrings(locale)
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' })
  const today = new Date()
  return (
    <View style={{ gap: space[4] }} testID="plan-free-preview">
      <View style={{ gap: space[3] }}>
        <Text style={styles.body}>{t('looks.freePlan.line')}</Text>
        <Pressable
          accessibilityRole="link"
          testID="plan-upgrade"
          style={[
            styles.upgradeButton,
            {
              minHeight: shell.touchTarget,
              borderRadius: radius.md,
              paddingHorizontal: space[4],
              backgroundColor: colors.primary,
            },
          ]}
          onPress={() => router.push(signedOut ? '/signin' : '/settings')}
        >
          <Text
            style={{
              color: colors.onPrimary,
              fontSize: type.base.fontSize,
              fontWeight: fontWeight.semibold,
            }}
          >
            {t('looks.freePlan.upgrade')}
          </Text>
        </Pressable>
      </View>
      <View style={{ gap: space[1] }}>
        <Text style={[styles.weekLabel, { color: colors.inkMuted }]}>
          {t('looks.freePlan.week')}
        </Text>
        {sampleWeek().map(({ offset, idea }) => {
          const date = new Date(today)
          date.setDate(today.getDate() + offset)
          const garment = idea.garments[0]
          return (
            <View
              key={offset}
              testID={`plan-free-day-${offset}`}
              style={[
                styles.dayRow,
                { gap: space[3], borderBottomColor: colors.line },
                stackNames && styles.dayRowStacked,
              ]}
            >
              {garment ? <SampleGarmentArt garment={garment} size={24} /> : null}
              <View
                style={[
                  styles.dayCopy,
                  { gap: stackNames ? space[1] : space[3] },
                  stackNames && styles.dayCopyStacked,
                ]}
              >
                <Text style={[styles.dayName, { color: colors.ink }]}>
                  {weekday.format(date)}
                </Text>
                <Text
                  style={[
                    styles.dayLook,
                    { color: colors.inkMuted },
                    !stackNames && styles.dayLookInline,
                  ]}
                >
                  {sampleLookText(idea.look, strings).name}
                </Text>
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}

/**
 * The weather line for one ready day.
 *
 * `unavailable` renders its own label and nothing else: no condition, no temperature
 * range, no freshness badge. Rendering any of those next to "weather unavailable" would
 * claim a precision this date does not have (AC 2/7).
 */
function DayWeatherLine({ weather }: { weather: PlannerReadyDay['weather'] }) {
  const { temperatureUnit } = useNativeDisplayPreferences()
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language

  if (weather.confidence === 'unavailable') {
    return (
      <Text style={styles.weatherLine} testID="planner-weather-unavailable">
        {t('commerce.premium.planner.weather.confidence.unavailable')}
      </Text>
    )
  }

  const range =
    weather.temperatureLow !== null && weather.temperatureHigh !== null
      ? `${formatTemperature(weather.temperatureLow, locale, temperatureUnit)}–${formatTemperature(weather.temperatureHigh, locale, temperatureUnit)}`
      : null

  return (
    <Text style={styles.weatherLine}>
      {[
        weather.condition
          ? t(`commerce.premium.planner.conditions.${weather.condition}`)
          : null,
        range,
        t(`commerce.premium.planner.weather.confidence.${weather.confidence}`),
        weather.freshness
          ? t(`commerce.premium.planner.weather.freshness.${weather.freshness}`)
          : null,
      ]
        .filter((part): part is string => Boolean(part))
        .join(' · ')}
    </Text>
  )
}

function DisplayGarmentRow({
  garments,
}: {
  garments: PlannerScenarioOutfit['displayGarments']
}) {
  const { t } = useTranslation()
  return (
    <View style={styles.garmentRow}>
      {garments.map((garment) => (
        <View key={garment.id} style={styles.garmentTile}>
          {garment.imageAccess ? (
            <Image
              source={{ uri: garment.imageAccess.url }}
              accessibilityLabel={
                garment.category
                  ? t(`wardrobe.tagging.options.category.${garment.category}`)
                  : undefined
              }
              style={styles.garmentImage}
            />
          ) : null}
        </View>
      ))}
    </View>
  )
}

function OutfitBlock({ outfit }: { outfit: PlannerScenarioOutfit }) {
  const { t } = useTranslation()
  const { temperatureUnit } = useNativeDisplayPreferences()
  return (
    <View style={styles.outfitBlock} testID={`planner-outfit-${outfit.scenario}`}>
      <Text style={styles.scenarioLabel}>
        {t(`commerce.premium.planner.scenario.${outfit.scenario}`)}
      </Text>
      {outfit.capsuleName ? (
        <Text style={styles.capsuleName}>{outfit.capsuleName}</Text>
      ) : null}
      <Text style={styles.comfortNotes}>
        {formatWeatherTemperatureText(outfit.comfortNotes, temperatureUnit)}
      </Text>
      {outfit.reasoningBadges.length > 0 ? (
        <View style={styles.badgeRow}>
          {outfit.reasoningBadges.map((badge) => (
            <Text key={badge.key} style={styles.badge}>
              {badge.label}
            </Text>
          ))}
        </View>
      ) : null}
      <DisplayGarmentRow garments={outfit.displayGarments} />
    </View>
  )
}

function ErrorDayCard({ onRetry, roomy }: { onRetry: () => void; roomy: boolean }) {
  const { t } = useTranslation()
  const tone = useTone()
  return (
    <View
      style={[styles.card, tone.card, roomy && styles.recoveryCard]}
      testID="planner-day-error"
    >
      <Text style={styles.body} accessibilityRole="alert">
        {t('commerce.premium.planner.day.error.title')}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={[styles.secondaryButton, tone.button]}
        testID="planner-day-error-retry"
        onPress={onRetry}
      >
        <Text style={styles.secondaryButtonText}>
          {t('commerce.premium.planner.day.error.retry')}
        </Text>
      </Pressable>
    </View>
  )
}

function ReadyDayCard({
  day,
  visibleOutfits,
  dayLabel,
  isBusy,
  isReshuffling,
  notice,
  onReshuffle,
}: {
  day: PlannerReadyDay
  visibleOutfits: readonly PlannerScenarioOutfit[]
  dayLabel: string
  isBusy: boolean
  isReshuffling: boolean
  notice: DayNotice | undefined
  onReshuffle: () => void
}) {
  const { t } = useTranslation()
  const palette = useAppTheme().palette
  const tone = useTone()
  // RN Web turns Pressable's disabled state into a native button attribute.
  // Keep the busy button focused and set the assistive state on its web host.
  const reshuffleButtonRef = useCallback(
    (button: ComponentRef<typeof Pressable> | null) => {
      if (Platform.OS !== 'web' || !(button instanceof HTMLElement)) return
      if (isBusy) button.setAttribute('aria-disabled', 'true')
      else if (!isReshuffling) button.removeAttribute('aria-disabled')
    },
    [isBusy, isReshuffling]
  )
  return (
    <ThemeCardSurface
      stops={palette.cardBg}
      style={[styles.card, { borderColor: palette.cardBorder }]}
      testID={`planner-day-${day.planDate}`}
    >
      <Text style={[styles.dayLabel, { color: palette.cardText }]}>{dayLabel}</Text>
      {day.isStarterWardrobe ? (
        <Text style={styles.starterBadge} testID={`planner-starter-${day.planDate}`}>
          {t('commerce.premium.planner.starterWardrobe')}
        </Text>
      ) : null}
      <DayWeatherLine weather={day.weather} />

      {visibleOutfits.length > 0 ? (
        visibleOutfits.map((outfit) => (
          <OutfitBlock key={outfit.scenario} outfit={outfit} />
        ))
      ) : (
        <Text
          style={{ color: palette.cardText }}
          testID={`planner-times-unavailable-${day.planDate}`}
        >
          {t('commerce.premium.planner.selectedTimesUnavailable')}
        </Text>
      )}

      <Pressable
        ref={reshuffleButtonRef}
        accessibilityRole="button"
        aria-busy={isBusy}
        aria-disabled={isReshuffling}
        disabled={isReshuffling && (Platform.OS !== 'web' || !isBusy)}
        style={[
          styles.secondaryButton,
          { borderColor: palette.cardBorder },
          isReshuffling && !isBusy && styles.inactiveReshuffle,
        ]}
        testID={`planner-reshuffle-${day.planDate}`}
        onPress={isReshuffling ? undefined : onReshuffle}
      >
        {isBusy ? (
          <ActivityIndicator
            testID={`planner-reshuffle-loading-${day.planDate}`}
            accessibilityLabel={t('commerce.premium.planner.reshuffle.loading')}
          />
        ) : (
          <Text style={[styles.secondaryButtonText, { color: palette.cardText }]}>
            {t('commerce.premium.planner.reshuffle.cta')}
          </Text>
        )}
      </Pressable>

      {notice ? (
        <Text
          accessibilityRole={notice.isError ? 'alert' : undefined}
          accessibilityLiveRegion={notice.isError ? 'assertive' : 'polite'}
          style={notice.isError ? [styles.errorText, tone.errorText] : styles.body}
          testID={`planner-day-notice-${day.planDate}`}
        >
          {notice.text}
        </Text>
      ) : null}
    </ThemeCardSurface>
  )
}

/** The planner as its own scrolling screen; Looks' Plan segment renders {@link PlannerBody}. */
export function PlannerScreen() {
  const { t } = useTranslation()
  return (
    <ScrollView
      contentContainerStyle={styles.screen}
      testID="planner-screen"
      accessibilityLabel={t('commerce.premium.planner.sectionTitle')}
    >
      <PlannerBody />
    </ScrollView>
  )
}

/** Story CC-7.12 D10: the planner's states without a scroll view, for the Looks Plan segment. */
type PlannerBodyProps = {
  focusPlanTarget?: (target: HostInstance) => void
}

export function PlannerBody({ focusPlanTarget }: PlannerBodyProps) {
  const epoch = useSyncExternalStore(subscribeMobileApplicationUser, mobileIdentityEpoch)
  return (
    <MemberPlannerBody
      key={epoch}
      epoch={epoch}
      owner={mobileApplicationUserId()}
      focusPlanTarget={focusPlanTarget}
    />
  )
}

function useMemberTimeSlotsPreference(epoch: number, owner: string | null) {
  const [preference, setPreference] = useState<PlannerTimeSlotsPreference | null>(null)
  const latestSlots = useRef<PlannerTimeSlots>(DEFAULT_PLANNER_TIME_SLOTS)

  useEffect(() => {
    let active = true
    void loadPlannerTimeSlotsPreference(owner).then((saved) => {
      if (!active || mobileIdentityEpoch() !== epoch) return
      latestSlots.current = saved.slots
      setPreference(saved)
    })
    return () => {
      active = false
    }
  }, [epoch, owner])

  const toggleTimeSlot = (slot: PlannerTimeSlot) => {
    if (!preference || mobileIdentityEpoch() !== epoch) return true
    const next = togglePlannerTimeSlot(latestSlots.current, slot)
    if (next === latestSlots.current) return false
    latestSlots.current = next
    setPreference({ ...preference, slots: next })
    // Keep the selection usable when device storage is unavailable.
    void preference.save?.(next).catch(() => undefined)
    return true
  }

  return { slots: preference?.slots, latestSlots, toggleTimeSlot }
}

function MemberPlannerBody({
  epoch,
  owner,
  focusPlanTarget,
}: PlannerBodyProps & {
  epoch: number
  owner: string | null
}) {
  const { t, i18n } = useTranslation()
  const { palette } = useAppTheme()
  const tone = useTone()
  const activeLocale =
    resolveSupportedLocale(i18n.resolvedLanguage ?? i18n.language) ??
    defaultSupportedLocale

  const [screenState, setScreenState] = useState<ScreenState>('loading')
  const [week, setWeek] = useState<PlannerResponse['data'] | null>(null)
  const { slots, latestSlots, toggleTimeSlot } = useMemberTimeSlotsPreference(
    epoch,
    owner
  )
  const [busyDate, setBusyDate] = useState<string | null>(null)
  const [dayNotices, setDayNotices] = useState<Record<string, DayNotice>>({})

  const writeControllerRef = useRef<AbortController | null>(null)
  const readControllerRef = useRef<AbortController | null>(null)
  useEffect(() => () => writeControllerRef.current?.abort(), [])

  const load = useCallback(
    async (signal: AbortSignal): Promise<void> => {
      try {
        const data = await getPlannerFromMobile({ locale: activeLocale, signal })
        if (signal.aborted) return
        setWeek(data)
        setScreenState('ready')
      } catch (loadError: unknown) {
        if (signal.aborted) return
        switch (plannerFailureReason(loadError)) {
          case 'signed_out':
            setScreenState('signed_out')
            return
          case 'not_entitled':
            setScreenState('locked')
            return
          case 'missing_city':
            setScreenState('missing_city')
            return
          case 'disabled':
            setScreenState('disabled')
            return
          default:
            setScreenState('load_failed')
        }
      }
    },
    [activeLocale]
  )

  const refresh = useCallback(() => {
    readControllerRef.current?.abort()
    const controller = new AbortController()
    readControllerRef.current = controller
    void load(controller.signal)
  }, [load])

  useEffect(() => {
    refresh()
    const unsubscribe = onLocationsChanged(() => {
      writeControllerRef.current?.abort()
      writeControllerRef.current = null
      setBusyDate(null)
      setDayNotices({})
      setScreenState('loading')
      refresh()
    })
    return () => {
      readControllerRef.current?.abort()
      unsubscribe()
    }
  }, [refresh])

  const handleReshuffle = useCallback(
    async (day: PlannerReadyDay): Promise<void> => {
      if (writeControllerRef.current || week === null) return

      const controller = new AbortController()
      writeControllerRef.current = controller
      const current = () => !controller.signal.aborted && mobileIdentityEpoch() === epoch
      setBusyDate(day.planDate)

      try {
        const result = await reshufflePlannerDayFromMobile({
          planDate: day.planDate,
          expectedVersion: day.version,
          locationId: week.locationId,
          locale: activeLocale,
          signal: controller.signal,
        })
        if (!current()) return
        setWeek((current) =>
          current === null
            ? current
            : { ...current, days: replaceDay(current.days, result.day) }
        )
        const feedback = reshuffleFeedbackKey(day, result, latestSlots.current)
        const text = t(`commerce.premium.planner.reshuffle.${feedback}`)
        setDayNotices((prev) => ({
          ...prev,
          [day.planDate]: {
            text,
            isError: false,
          },
        }))
        if (feedback === 'hiddenUpdated' && Platform.OS === 'ios') {
          dispatchMobileAnnouncement(text, 'polite')
        }
      } catch (writeError: unknown) {
        if (!current()) return
        const reason = plannerFailureReason(writeError)
        if (reason === 'version_conflict') {
          setDayNotices((prev) => ({
            ...prev,
            [day.planDate]: {
              text: t('commerce.premium.planner.reshuffle.conflict'),
              isError: false,
            },
          }))
          refresh()
          return
        }
        if (reason === 'signed_out') {
          setScreenState('signed_out')
          return
        }
        if (reason === 'not_entitled') {
          setScreenState('locked')
          return
        }
        if (reason === 'disabled') {
          setScreenState('disabled')
          return
        }
        setDayNotices((prev) => ({
          ...prev,
          [day.planDate]: {
            text: t('commerce.premium.planner.reshuffle.error'),
            isError: true,
          },
        }))
      } finally {
        if (writeControllerRef.current === controller) {
          writeControllerRef.current = null
        }
        if (!controller.signal.aborted) {
          setBusyDate(null)
        }
      }
    },
    [activeLocale, epoch, latestSlots, refresh, t, week]
  )

  const freePreview = screenState === 'signed_out' || screenState === 'locked'
  const readyDays = new Map(
    week?.days.flatMap((day) =>
      day.status === 'ready'
        ? [
            [
              day.planDate,
              {
                date: day.planDate,
                dayLabel: formatPlannerDayLabel(
                  day.planDate,
                  i18n.resolvedLanguage ?? i18n.language
                ),
                outfits: visiblePlannerOutfits(
                  day.outfits,
                  slots ?? DEFAULT_PLANNER_TIME_SLOTS
                ),
              },
            ] as const,
          ]
        : []
    )
  )
  const previewDays = Array.from(readyDays.values()).filter(({ outfits }) =>
    outfits.some(({ garmentIds }) => garmentIds.length > 0)
  )
  const renderPlan = (entry?: ReactNode) => (
    <>
      {screenState === 'missing_city' ? (
        <>
          <Pressable
            accessibilityRole="button"
            style={[styles.secondaryButton, { borderColor: palette.cardText }]}
            testID="planner-set-city"
            onPress={() => router.push('/locations?guided=1')}
          >
            <Text style={[styles.secondaryButtonText, { color: palette.cardText }]}>
              {getGuestPreviewStrings(activeLocale).firstUse.setCity}
            </Text>
          </Pressable>
          {entry}
        </>
      ) : null}

      {screenState === 'ready' &&
        (week && slots ? (
          <>
            <TimesOfDayControl
              slots={slots}
              hasReadyDays={readyDays.size > 0}
              onToggle={toggleTimeSlot}
            />
            {entry}
            {week.days.map((day) => {
              if (day.status === 'ready') {
                const ready = readyDays.get(day.planDate)!
                return (
                  <ReadyDayCard
                    key={day.planDate}
                    day={day}
                    visibleOutfits={ready.outfits}
                    dayLabel={ready.dayLabel}
                    isBusy={busyDate === day.planDate}
                    isReshuffling={busyDate !== null}
                    notice={dayNotices[day.planDate]}
                    onReshuffle={() => {
                      void handleReshuffle(day)
                    }}
                  />
                )
              }
              return (
                <ErrorDayCard
                  key={day.planDate}
                  roomy={Boolean(entry)}
                  onRetry={() => {
                    refresh()
                  }}
                />
              )
            })}
            <PlannerOutfitPreview days={previewDays} />
            <UnavailableTimesStatus
              message={plannerTimesUnavailableAnnouncement(
                readyDays.values(),
                t('commerce.premium.planner.selectedTimesUnavailable'),
                activeLocale
              )}
            />
          </>
        ) : (
          <PlannerLoading />
        ))}
    </>
  )

  return (
    <>
      {/* Story CC-7.9 D6: the top bar or the Looks segment names the section, so the body
        repeats it in no heading of its own. The free preview's line replaces the intro. */}
      {freePreview ? (
        <FreePlanPreview signedOut={screenState === 'signed_out'} />
      ) : (
        <Text style={styles.body}>{t('commerce.premium.planner.intro')}</Text>
      )}

      {screenState === 'loading' && <PlannerLoading />}

      {screenState === 'disabled' ? (
        <Text style={styles.body} testID="planner-disabled">
          {t('commerce.premium.planner.disabled')}
        </Text>
      ) : null}

      {screenState === 'load_failed' ? (
        <>
          <Text
            accessibilityRole="alert"
            style={[styles.errorText, tone.errorText]}
            testID="planner-load-error"
          >
            {t('commerce.premium.planner.errorLoad')}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={[styles.secondaryButton, tone.button]}
            testID="planner-retry"
            onPress={() => {
              setScreenState('loading')
              refresh()
            }}
          >
            <Text style={styles.secondaryButtonText}>
              {t('commerce.premium.planner.retry')}
            </Text>
          </Pressable>
        </>
      ) : null}

      {focusPlanTarget && (screenState === 'ready' || screenState === 'missing_city') ? (
        <TripsSection renderPlan={renderPlan} focusPlanTarget={focusPlanTarget} />
      ) : (
        renderPlan()
      )}
    </>
  )
}

/**
 * Story CC-7.9 D2: the OS-scheme colors for the parts outside a palette card. React Native
 * draws an unset border black, which vanished on the dark page.
 */
const useTone = createSchemeStyles((colors) => ({
  card: { borderColor: colors.line },
  button: { borderColor: colors.lineStrong },
  selectedButton: { backgroundColor: colors.inverse, borderColor: colors.inverse },
  selectedButtonText: { color: colors.onInverse },
  errorText: { color: colors.dangerInk },
}))

const styles = StyleSheet.create({
  screen: { padding: 20, gap: 12 },
  body: { fontSize: 14, lineHeight: 20 },
  timesControl: { gap: 8 },
  timesTrigger: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    minWidth: 44,
    maxWidth: '100%',
    paddingVertical: 8,
  },
  timesLabel: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  timesOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  timesOption: {
    minWidth: 44,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  hiddenAnnouncement: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  upgradeButton: { alignItems: 'center', justifyContent: 'center' },
  weekLabel: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase' },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dayRowStacked: { alignItems: 'flex-start' },
  dayCopy: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  dayCopyStacked: { flexDirection: 'column', alignItems: 'stretch' },
  dayName: { fontSize: 14, fontWeight: '600', minWidth: 96 },
  dayLook: { fontSize: 14 },
  dayLookInline: { flex: 1, minWidth: 0 },
  card: { gap: 8, padding: 12, borderRadius: 8, borderWidth: 1 },
  recoveryCard: { gap: 16, paddingVertical: 32 },
  dayLabel: { fontSize: 16, fontWeight: '700' },
  starterBadge: { fontSize: 12, fontStyle: 'italic' },
  weatherLine: { fontSize: 14 },
  outfitBlock: { gap: 4, paddingVertical: 8 },
  scenarioLabel: { fontSize: 14, fontWeight: '600', textTransform: 'uppercase' },
  capsuleName: { fontSize: 14, fontWeight: '500' },
  comfortNotes: { fontSize: 14, lineHeight: 20 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2 },
  garmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  garmentTile: { width: 48, height: 48 },
  garmentImage: { width: 48, height: 48, borderRadius: 8 },
  secondaryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 8,
  },
  secondaryButtonText: { fontSize: 14 },
  inactiveReshuffle: { opacity: 0.7 },
  errorText: { fontSize: 14 },
})
