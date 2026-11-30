import { useNativeDisplayPreferences } from '@/src/lib/display-preferences'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { createTodayWearSelection } from '@couture/api-client'
import type {
  GarmentWithTags,
  RitualResponse,
  ScenarioOutfit,
} from '@couture/api-client/contracts/http'
import {
  applyTodaySlotEdits,
  buildTodaySlots,
  formatPreviewString,
  formatWeatherTemperatureText,
  garmentSubtypeStrings,
  getGuestPreviewStrings,
  getTodayOutfitStrings,
  sampleGarmentText,
  todayLookNameKey,
  todayRitualAnchorDate,
  todayScenarioWeather,
  todaySlotSignature,
  todaySlotCatalogItem,
  todaySwapOptions,
  type TodaySlotEdits,
} from '@couture/utils'
import { trackMobileAffiliateCtaShown } from '@/src/analytics/track-events'
import { useMobileAnalytics } from '@/src/analytics/mobile-analytics'
import { OutfitRecommendationCard } from '@/components/hero/outfit-recommendation-card'
import { useHeroPalette } from '@/components/hero/hero-theme'
import { liveFontMountMarkersEnabled } from '@/components/live-font-mount-marker'
import { WearLogControl } from '@/components/wear-log-control'
import { savedLookRoute } from '@/src/features/looks/looks-routes'
import { PreviewButton } from '@/src/features/preview/guest-preview-parts'
import { useAccessibilityAnnouncer } from '@/src/hooks/use-accessibility-announcer'
import {
  resolveAffiliateLocaleRegion,
  resolveRenderableShopThisLook,
} from '@/src/lib/commerce'
import { formatTemperature } from '@/src/lib/formatters'
import { mobileApplicationUserId, mobileIdentityEpoch } from '@/src/lib/mobile-auth'
import { shareCardFixtureEvidenceEnabled } from '@/src/lib/share-card-native-fixture'
import { traceShareCardOpener } from '@/src/lib/share-card-presentation-trace'
import { TAB_BODY_INSET } from '@/src/theme/tokens'
import { TodayOutfitDetailsFigure, TodayOutfitPicture } from './today-outfit-picture'

export function TodayLiveOutfit({
  outfit,
  snapshot,
  readAt,
  owner,
  epoch,
  locale,
  wardrobe,
  isCacheServed,
  stale,
  periodPicker,
  onExport,
}: {
  outfit: ScenarioOutfit
  snapshot: RitualResponse['data']['weather']
  readAt: number
  owner: string | null
  epoch: number
  locale: string
  wardrobe: readonly GarmentWithTags[]
  isCacheServed: boolean
  stale: boolean
  periodPicker: ReactNode
  onExport: (recommendationId: string, opener: () => number | null) => void
}) {
  const { temperatureUnit } = useNativeDisplayPreferences()
  const { t } = useTranslation()
  const router = useRouter()
  const palette = useHeroPalette()
  const analytics = useMobileAnalytics()
  const { announce } = useAccessibilityAnnouncer()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [edits, setEdits] = useState<Record<string, TodaySlotEdits>>({})
  const shownOffers = useRef(new Set<string>())
  const visit = useRef<AbortController | null>(null)
  const weather = useMemo(
    () => todayScenarioWeather(snapshot, outfit.scenario, readAt),
    [snapshot, outfit.scenario, readAt]
  )
  const recommendationKey = JSON.stringify([
    snapshot.locationKey,
    todayRitualAnchorDate(snapshot.timezone, readAt),
    outfit.id,
    outfit.garmentIds,
    outfit.recommendationActionsAvailable,
  ])
  const closet = outfit.recommendationActionsAvailable === false ? [] : wardrobe
  const baseSlots = buildTodaySlots(outfit, weather, closet)
  const slots = applyTodaySlotEdits(baseSlots, edits[recommendationKey], closet, weather)
  const signature = todaySlotSignature(slots)
  const copy = getTodayOutfitStrings(locale)
  const title = copy.lookName[todayLookNameKey(weather)]
  const canUseRecommendation =
    !stale &&
    outfit.recommendationActionsAvailable !== false &&
    signature === todaySlotSignature(baseSlots)
  const nativeFixture = shareCardFixtureEvidenceEnabled()
  const observeDetails =
    nativeFixture ||
    (Platform.OS === 'ios' && liveFontMountMarkersEnabled({ dev: false }))
  const traceDetails = nativeFixture && Platform.OS === 'ios' && locale === 'pt-PT'
  const suppressOffer = isCacheServed || !canUseRecommendation
  const offer = resolveRenderableShopThisLook(outfit, suppressOffer)
  const strings = getGuestPreviewStrings(locale)
  const live = () =>
    visit.current !== null &&
    !visit.current.signal.aborted &&
    owner !== null &&
    mobileApplicationUserId() === owner &&
    mobileIdentityEpoch() === epoch

  useEffect(() => {
    const controller = new AbortController()
    visit.current = controller
    return () => controller.abort()
  }, [epoch, owner])

  useEffect(() => {
    if (!traceDetails) return
    const state = detailsOpen ? 'expanded' : 'collapsed'
    const eligibility = canUseRecommendation ? 'eligible' : 'ineligible'
    traceShareCardOpener(`today-details-${state}-${eligibility}`)
  }, [canUseRecommendation, detailsOpen, traceDetails])

  useEffect(() => {
    if (!detailsOpen || !offer || shownOffers.current.has(outfit.id)) return
    shownOffers.current.add(outfit.id)
    trackMobileAffiliateCtaShown(
      analytics,
      analytics.getDistinctId() || 'mobile-anonymous-user',
      {
        partnerId: offer.partnerId,
        scenario: outfit.scenario,
        surface: 'mobile_hero',
        localeRegion: resolveAffiliateLocaleRegion(locale),
        recommendationId: outfit.id,
      }
    )
  }, [analytics, detailsOpen, locale, offer, outfit.id, outfit.scenario])

  return (
    <View
      testID="outfit-recommendation-card"
      style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
        {title}
      </Text>
      <Text testID="today-outfit-weather-reason" style={{ color: palette.inkMuted }}>
        {formatPreviewString(copy.weatherReason, {
          temperature: formatTemperature(weather.temperature, locale, temperatureUnit),
        })}
      </Text>
      <TodayOutfitPicture
        figureLabel={t('looks.outfitPreview')}
        key={recommendationKey}
        slots={slots}
        strings={strings}
        locale={locale}
        getOptions={(index) => todaySwapOptions(slots, index, closet, weather)}
        onChoose={(index, slot) => {
          if (!live()) return
          setEdits((previous) => ({
            ...previous,
            [recommendationKey]: {
              ...previous[recommendationKey],
              [index]: { ...slot, imageAccess: undefined },
            },
          }))
          analytics.capture('hero_interaction', {
            interactionType: 'garment_swap',
            scenario: outfit.scenario,
            itemId: slot.itemId,
          })
          const catalog = todaySlotCatalogItem(slot)
          announce(
            'swap',
            catalog
              ? sampleGarmentText(catalog, strings).name
              : slot.subtype
                ? garmentSubtypeStrings(locale).values[slot.subtype]
                : strings.values.category[slot.category]
          )
        }}
      />
      <View
        style={styles.actions}
        testID={
          observeDetails
            ? `today-outfit-details-${detailsOpen ? 'expanded' : 'collapsed'}`
            : undefined
        }
      >
        <WearLogControl
          owner={owner}
          epoch={epoch}
          locale={locale}
          selection={createTodayWearSelection(outfit.id, weather.condition, title, slots)}
          onView={(id) => router.push(savedLookRoute(id))}
        />
        <PreviewButton
          label={t('home.today.outfitDetails')}
          palette={palette}
          testID="today-outfit-details"
          expanded={detailsOpen}
          onPress={() => {
            if (traceDetails)
              traceShareCardOpener(
                detailsOpen
                  ? 'today-details-press-expanded'
                  : 'today-details-press-collapsed'
              )
            setDetailsOpen((open) => !open)
          }}
        />
      </View>
      {detailsOpen && (
        <>
          <TodayOutfitDetailsFigure slots={slots} label={t('looks.outfitPreview')} />
          {periodPicker}
          <OutfitRecommendationCard
            outfit={{
              ...outfit,
              comfortNotes: formatWeatherTemperatureText(
                outfit.comfortNotes,
                temperatureUnit
              ),
              reasoningBadges: outfit.reasoningBadges.map((badge) => ({
                ...badge,
                bullets: badge.bullets.map((bullet) =>
                  formatWeatherTemperatureText(bullet, temperatureUnit)
                ),
              })),
            }}
            onExport={canUseRecommendation ? onExport : undefined}
            isCacheServed={suppressOffer}
            isCurrent={live}
            nested
          />
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: TAB_BODY_INSET,
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  title: { fontSize: 20, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
})
