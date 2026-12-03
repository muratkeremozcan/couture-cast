import { useNativeDisplayPreferences } from '@/src/lib/display-preferences'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
  type ComponentRef,
} from 'react'
import { router, useFocusEffect } from 'expo-router'
import {
  AppState,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type HostInstance,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  abortError,
  createTripsClient,
  ResponseError,
  TripsPlan,
} from '@couture/api-client'
import {
  tripDateTimestamp,
  type CreateTripInput,
} from '@couture/api-client/contracts/http'
import { getGuestPreviewStrings, SAMPLE_CATALOG, sampleGarmentText } from '@couture/utils'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import { createMobileApiClient } from '@/src/lib/api-client'
import { formatTemperature } from '@/src/lib/formatters'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  resolveMobileAccessToken,
} from '@/src/lib/mobile-auth'
import { useTokens } from '@/src/theme/tokens'
import { LooksCollage, savedLookCells, useSavedLookName } from './looks-tile'

type TripsSectionProps = {
  renderPlan?: (entry?: ReactNode) => ReactNode
  focusPlanTarget?: (target: HostInstance) => void
}

export function TripsSection({ renderPlan, focusPlanTarget }: TripsSectionProps) {
  const owner = mobileApplicationUserId()
  const epoch = mobileIdentityEpoch()
  return owner ? (
    <MemberTrips
      key={epoch}
      owner={owner}
      epoch={epoch}
      renderPlan={renderPlan}
      focusPlanTarget={focusPlanTarget}
    />
  ) : (
    (renderPlan?.() ?? null)
  )
}

function TripButton({
  label,
  testID,
  onPress,
  disabled = false,
  primary = false,
}: {
  label: string
  testID?: string
  onPress: () => void
  disabled?: boolean
  primary?: boolean
}) {
  const { colors, space, radius } = useTokens()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={{
        alignSelf: 'flex-start',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: space[3],
        borderWidth: 1,
        borderRadius: radius.md,
        borderColor: primary ? colors.inverse : colors.lineStrong,
        backgroundColor: primary ? colors.inverse : 'transparent',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? colors.onInverse : colors.ink, fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  )
}

function MemberTrips({
  owner,
  epoch,
  renderPlan,
  focusPlanTarget,
}: TripsSectionProps & { owner: string; epoch: number }) {
  const { t } = useTranslation()
  const { colors, space, radius } = useTokens()
  const [plan] = useState(() => {
    const current = () =>
      owner === mobileApplicationUserId() && epoch === mobileIdentityEpoch()
    const resolveApi = async (signal: AbortSignal) => {
      const accessToken = await resolveMobileAccessToken()
      if (signal.aborted || !current()) throw abortError('Trip request superseded')
      if (!accessToken) throw new ResponseError(new Response(null, { status: 401 }))
      return createMobileApiClient({ accessToken })
    }
    const api = createTripsClient(resolveApi)
    return new TripsPlan(api, api.listLocations, api.listLooks, current)
  })
  const state = useSyncExternalStore(plan.subscribe, plan.getSnapshot, plan.getSnapshot)
  const entryRef = useRef<ComponentRef<typeof View>>(null)
  const headingRef = useRef<ComponentRef<typeof Text>>(null)
  const focused = useRef(false)
  const { announce } = useAccessibilityAnnouncer()
  useEffect(() => {
    if (state.saved) {
      announce(
        'feedback',
        t(state.view === 'packing' ? 'trips.packing.saved' : 'trips.lookSaved'),
        {
          stillCurrent: () =>
            focused.current &&
            mobileIdentityEpoch() === epoch &&
            plan.getSnapshot().saved,
        }
      )
    }
  }, [announce, epoch, plan, state.saved, state.view, t])

  useFocusEffect(
    useCallback(() => {
      focused.current = true
      void plan.refresh()
      const listener = AppState.addEventListener('change', (next) => {
        if (next === 'active') void plan.refresh()
      })
      return () => {
        focused.current = false
        listener.remove()
        plan.cancel()
      }
    }, [plan])
  )

  const visible = state.access === 'ready' || state.access === 'failed'
  return (
    <>
      {renderPlan?.(
        state.access === 'loading' && focusPlanTarget ? (
          <View
            aria-hidden
            testID="planner-trips-loading-slot"
            style={{ minHeight: 44 }}
          />
        ) : (
          visible && focusPlanTarget && (
            <Pressable
              ref={entryRef}
              accessibilityRole="button"
              testID="planner-trips-entry"
              onPress={() => {
                if (headingRef.current) focusPlanTarget(headingRef.current)
              }}
              style={{
                minHeight: 44,
                justifyContent: 'center',
                paddingHorizontal: space[3],
                paddingVertical: space[2],
                borderWidth: 1,
                borderColor: colors.lineStrong,
                borderRadius: radius.md,
              }}
            >
              <Text style={{ color: colors.ink, fontWeight: '600' }}>
                {t('trips.title')}
              </Text>
            </Pressable>
          )
        )
      )}
      {visible && (
        <TripsContent
          plan={plan}
          state={state}
          headingRef={(node) => {
            headingRef.current = node
            if (focusPlanTarget && Platform.OS === 'web' && node instanceof HTMLElement) {
              node.tabIndex = -1
            }
          }}
          returnControl={
            focusPlanTarget &&
            renderPlan && (
              <TripButton
                label={t('trips.backToPlan')}
                testID="planner-trips-return"
                onPress={() => {
                  if (entryRef.current) focusPlanTarget(entryRef.current)
                }}
              />
            )
          }
        />
      )}
    </>
  )
}

function TripsContent({
  plan,
  state,
  headingRef,
  returnControl,
}: {
  plan: TripsPlan
  state: ReturnType<TripsPlan['getSnapshot']>
  headingRef: Ref<ComponentRef<typeof Text>>
  returnControl?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const { colors, space, radius, type } = useTokens()
  const locale = i18n.language
  const { busy, picker } = state
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const displayDate = (date: string) => dateFormat.format(tripDateTimestamp(date))
  const span = (start: string, end: string) =>
    start === end ? displayDate(start) : `${displayDate(start)} – ${displayDate(end)}`
  const heading = { color: colors.ink, fontWeight: '600' as const }
  const muted = { color: colors.inkMuted }
  const card = {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
  }

  return (
    <View
      testID="trips-section"
      style={{
        gap: space[3],
        paddingTop: space[4],
        borderTopWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Text
        ref={headingRef}
        accessibilityRole="header"
        testID="trips-heading"
        style={{ ...heading, ...type.lg }}
      >
        {t('trips.title')}
      </Text>
      {returnControl}
      {state.access === 'failed' && (
        <>
          <Text accessibilityRole="alert" style={muted}>
            {t('trips.error')}
          </Text>
          <TripButton label={t('trips.retry')} onPress={() => void plan.refresh()} />
        </>
      )}
      {state.access === 'ready' && state.view === 'list' && (
        <>
          {state.trips.map((trip) => (
            <Pressable
              key={trip.id}
              accessibilityRole="button"
              accessibilityLabel={trip.destination.label}
              accessibilityHint={span(trip.startDate, trip.endDate)}
              onPress={() => void plan.openTrip(trip.id)}
              style={{ ...card, minHeight: 44 }}
            >
              <Text style={heading}>{trip.destination.label}</Text>
              <Text style={muted}>{span(trip.startDate, trip.endDate)}</Text>
            </Pressable>
          ))}
          {state.nextCursor && (
            <TripButton
              label={t('trips.moreTrips')}
              disabled={busy}
              onPress={() => void plan.moreTrips()}
            />
          )}
          <TripButton
            label={t('trips.new')}
            testID="trips-new"
            primary
            onPress={() => void plan.newTrip()}
          />
        </>
      )}
      {state.access === 'ready' && state.view !== 'list' && !picker && (
        <TripButton
          label={t(state.view === 'packing' ? 'trips.packing.back' : 'trips.back')}
          disabled={busy && state.view !== 'packing'}
          onPress={plan.back}
        />
      )}
      {state.view === 'create' && (
        <TripDraft
          locations={state.locations}
          draft={state.draft}
          busy={busy}
          error={state.error}
          plan={plan}
        />
      )}
      {state.view === 'packing' && <TripPacking state={state} plan={plan} />}
      {state.view === 'detail' && (
        <TripDetailView state={state} plan={plan} displayDate={displayDate} span={span} />
      )}
      <TripStatus state={state} />
    </View>
  )
}

function TripStatus({ state }: { state: ReturnType<TripsPlan['getSnapshot']> }) {
  const { t } = useTranslation()
  const { colors } = useTokens()
  const muted = { color: colors.inkMuted }
  if (state.view === 'packing') return null
  return (
    <>
      {state.error && (
        <Text accessibilityRole="alert" style={muted}>
          {t(state.error === 'dates' ? 'trips.dateError' : 'trips.error')}
        </Text>
      )}
      {state.busy && (
        <Text accessibilityLiveRegion="polite" style={muted}>
          {t('trips.loading')}
        </Text>
      )}
      {state.saved && <Text style={muted}>{t('trips.lookSaved')}</Text>}
    </>
  )
}

function TripDetailView({
  state,
  plan,
  displayDate,
  span,
}: {
  state: ReturnType<TripsPlan['getSnapshot']>
  plan: TripsPlan
  displayDate: (date: string) => string
  span: (start: string, end: string) => string
}) {
  const { temperatureUnit } = useNativeDisplayPreferences()
  const { t, i18n } = useTranslation()
  const { colors, space, radius } = useTokens()
  const heading = { color: colors.ink, fontWeight: '600' as const }
  const muted = { color: colors.inkMuted }
  const card = {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
  }
  const lookName = useSavedLookName()
  const locale = i18n.language
  const { busy, detail, picker } = state
  if (!detail) return null

  return (
    <>
      <Text accessibilityRole="header" style={heading}>
        {detail.destination.label}
      </Text>
      <Text style={muted}>{span(detail.startDate, detail.endDate)}</Text>
      {!picker && (
        <TripButton
          label={t('trips.packing.title')}
          testID="trip-open-packing"
          disabled={busy}
          onPress={() => void plan.openPacking()}
        />
      )}
      {detail.days.map(({ date, forecast, savedLookId, savedLook }) => (
        <View key={date} testID={`trip-date-${date}`} style={card}>
          <Text accessibilityRole="header" style={heading}>
            {displayDate(date)}
          </Text>
          <Text style={muted}>
            {forecast
              ? `${t(`commerce.premium.planner.conditions.${forecast.condition}`)} · ${formatTemperature(forecast.lowC, locale, temperatureUnit)}–${formatTemperature(forecast.highC, locale, temperatureUnit)}`
              : t('trips.forecastUnavailable')}
          </Text>
          {savedLookId && (
            <Text style={heading}>
              {savedLook ? lookName(savedLook) : t('trips.lookSaved')}
            </Text>
          )}
          {!picker && (
            <TripButton
              label={t(savedLookId ? 'trips.changeLook' : 'trips.chooseLook')}
              testID={`trip-choose-look-${date}`}
              disabled={busy}
              onPress={() => void plan.openPicker(date)}
            />
          )}
          {picker?.date === date && (
            <View style={{ gap: space[2] }}>
              <Text accessibilityRole="header" style={heading}>
                {t('trips.chooseLook')}
              </Text>
              {picker.looks.map((look) => (
                <Pressable
                  key={look.id}
                  testID={`trip-look-${look.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={lookName(look)}
                  disabled={busy}
                  accessibilityState={{ disabled: busy }}
                  onPress={() => void plan.chooseLook(look.id)}
                  style={{ ...card, flexDirection: 'row', alignItems: 'center' }}
                >
                  <View style={{ width: 56 }}>
                    <LooksCollage cells={savedLookCells(look)} />
                  </View>
                  <Text style={{ ...heading, flex: 1 }}>{lookName(look)}</Text>
                </Pressable>
              ))}
              {!busy && !state.error && picker.looks.length === 0 && (
                <Text style={muted}>{t('trips.noLooks')}</Text>
              )}
              {picker.nextOffset !== null && !busy && (
                <TripButton
                  label={t(picker.nextOffset === 0 ? 'trips.retry' : 'trips.moreLooks')}
                  onPress={() => void plan.moreLooks()}
                />
              )}
              <TripButton label={t('trips.cancel')} disabled={busy} onPress={plan.back} />
            </View>
          )}
        </View>
      ))}
    </>
  )
}

function TripPacking({
  state: { detail, packing, busy, error, saved },
  plan,
}: {
  state: ReturnType<TripsPlan['getSnapshot']>
  plan: TripsPlan
}) {
  const { t, i18n } = useTranslation()
  const samples = getGuestPreviewStrings(i18n.language)
  const { colors, space, radius } = useTokens()
  const heading = { color: colors.ink, fontWeight: '600' as const }
  const muted = { color: colors.inkMuted }
  const errorMessage =
    error === 'packingConflict'
      ? t('trips.packing.conflict')
      : error === 'packingSave'
        ? t('trips.packing.saveError')
        : t('trips.packing.readError')

  if (!detail) return null

  return (
    <View testID="trip-packing" style={{ gap: space[3] }}>
      <Text accessibilityRole="header" style={heading}>
        {t('trips.packing.title')}
      </Text>
      {(['garment', 'catalog'] as const).map((kind) => {
        const items = packing?.filter((item) => item.kind === kind)
        if (!items?.length) return null
        return (
          <View
            key={kind}
            style={{
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: radius.md,
              padding: space[3],
              gap: space[1],
            }}
          >
            <Text accessibilityRole="header" style={heading}>
              {t(kind === 'garment' ? 'trips.packing.closet' : 'trips.packing.catalog')}
            </Text>
            {items.map((item) => {
              const catalogItem =
                kind === 'catalog' &&
                SAMPLE_CATALOG.garments.find(({ id }) => id === item.itemId)
              const label =
                item.label?.trim() ||
                (catalogItem ? sampleGarmentText(catalogItem, samples).name : null)
              const category = t(`wardrobe.tagging.options.category.${item.category}`)
              return (
                <Pressable
                  key={item.itemId}
                  accessibilityRole="checkbox"
                  accessibilityLabel={label || category}
                  accessibilityHint={label ? category : undefined}
                  accessibilityState={{ checked: item.checked, disabled: busy }}
                  aria-checked={item.checked}
                  disabled={busy}
                  onPress={() => void plan.updatePacking(item, !item.checked)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[3],
                    minHeight: 44,
                    opacity: busy ? 0.6 : 1,
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 1,
                      borderColor: colors.lineStrong,
                      borderRadius: radius.sm,
                      backgroundColor: item.checked ? colors.inverse : 'transparent',
                    }}
                  >
                    {item.checked && (
                      <Text style={{ color: colors.onInverse, fontWeight: '700' }}>
                        ✓
                      </Text>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.ink }}>{label || category}</Text>
                    {label && <Text style={muted}>{category}</Text>}
                  </View>
                </Pressable>
              )
            })}
          </View>
        )
      })}
      {packing?.length === 0 && <Text style={muted}>{t('trips.packing.empty')}</Text>}
      {busy && (
        <Text accessibilityLiveRegion="polite" style={muted}>
          {t(packing ? 'trips.packing.saving' : 'trips.packing.loading')}
        </Text>
      )}
      {saved && <Text style={muted}>{t('trips.packing.saved')}</Text>}
      {error && (
        <Text accessibilityRole="alert" style={{ color: colors.ink }}>
          {errorMessage}
        </Text>
      )}
      {error && packing === null && (
        <TripButton label={t('trips.retry')} onPress={() => void plan.openPacking()} />
      )}
    </View>
  )
}

function TripForm({
  locations,
  draft,
  busy,
  plan,
}: {
  locations: { id: string; label: string }[]
  draft: CreateTripInput
  busy: boolean
  plan: TripsPlan
}) {
  const { t } = useTranslation()
  const { colors, radius, space } = useTokens()
  const { locationId, startDate, endDate } = draft
  const field = {
    color: colors.ink,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: space[3],
  }
  return (
    <View style={{ gap: space[2] }}>
      <Text accessibilityRole="header" style={{ color: colors.ink }}>
        {t('trips.destination')}
      </Text>
      {locations.map((location) => (
        <Pressable
          key={location.id}
          accessibilityRole="radio"
          accessibilityLabel={location.label}
          accessibilityState={{ checked: locationId === location.id, disabled: busy }}
          disabled={busy}
          onPress={() => plan.updateDraft({ locationId: location.id })}
          style={{
            ...field,
            justifyContent: 'center',
            borderColor: locationId === location.id ? colors.ink : colors.lineStrong,
          }}
        >
          <Text
            style={{
              color: colors.ink,
              fontWeight: locationId === location.id ? '600' : '400',
            }}
          >
            {location.label}
          </Text>
        </Pressable>
      ))}
      <Text style={{ color: colors.ink }}>{t('trips.startDate')}</Text>
      <TextInput
        accessibilityLabel={t('trips.startDate')}
        testID="trip-start-date"
        style={field}
        placeholder={t('trips.dateFormat')}
        placeholderTextColor={colors.inkMuted}
        autoCorrect={false}
        editable={!busy}
        value={startDate}
        onChangeText={(startDate) => plan.updateDraft({ startDate })}
        maxLength={10}
      />
      <Text style={{ color: colors.ink }}>{t('trips.endDate')}</Text>
      <TextInput
        accessibilityLabel={t('trips.endDate')}
        testID="trip-end-date"
        style={field}
        placeholder={t('trips.dateFormat')}
        placeholderTextColor={colors.inkMuted}
        autoCorrect={false}
        editable={!busy}
        value={endDate}
        onChangeText={(endDate) => plan.updateDraft({ endDate })}
        maxLength={10}
      />
      <TripButton
        label={t('trips.create')}
        testID="trip-create"
        disabled={busy}
        primary
        onPress={() => void plan.createTrip({ locationId, startDate, endDate })}
      />
    </View>
  )
}

function TripDraft({
  locations,
  draft,
  busy,
  error,
  plan,
}: Pick<
  ReturnType<TripsPlan['getSnapshot']>,
  'locations' | 'draft' | 'busy' | 'error'
> & {
  plan: TripsPlan
}) {
  const { t } = useTranslation()
  return (
    <>
      {locations.length > 0 && draft && (
        <TripForm locations={locations} draft={draft} busy={busy} plan={plan} />
      )}
      {!busy && locations.length === 0 && error === 'request' && (
        <TripButton label={t('trips.retry')} onPress={() => void plan.newTrip()} />
      )}
      {!busy && !error && (
        <TripButton
          label={t('trips.addDestination')}
          onPress={() => router.push('/locations?guided=1')}
        />
      )}
    </>
  )
}
