import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Text, View, useSchemeColors } from '@/components/themed'
import { NavRow } from '@/src/components/nav-row'
import { useMemberSessionState } from '@/src/lib/member-session'
import { TAB_BODY_INSET } from '@/src/theme/tokens'
import { useClosetInsights } from './closet-insights'

type Garment = { garmentId: string; label: string; wearCount?: number }

function InsightsSection({
  title,
  testID,
  garments,
}: {
  title: string
  testID: string
  garments: readonly Garment[]
}) {
  const { t } = useTranslation()
  return (
    <View testID={testID}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {garments.length ? (
        garments.map(({ garmentId, label, wearCount }) => (
          <NavRow
            key={garmentId}
            label={label}
            value={
              wearCount === undefined
                ? undefined
                : t('wardrobe.insights.wears', { count: wearCount })
            }
            testID={`closet-insights-garment-${garmentId}`}
            onPress={() =>
              router.push({ pathname: '/wardrobe-garment', params: { id: garmentId } })
            }
          />
        ))
      ) : (
        <Text>{t('wardrobe.insights.none')}</Text>
      )}
    </View>
  )
}

function InsightsContent() {
  const { t } = useTranslation()
  const { result, hasOwner, retry } = useClosetInsights()
  const [session, retrySession] = useMemberSessionState()

  if ((!hasOwner && session === 'signed-out') || result?.status === 'denied') {
    return (
      <Text accessibilityLiveRegion="polite">{t('wardrobe.insights.unavailable')}</Text>
    )
  }
  if ((!hasOwner && session === 'unavailable') || result?.status === 'failed') {
    return (
      <View>
        <Text accessibilityLiveRegion="polite">{t('wardrobe.insights.failed')}</Text>
        <Pressable
          accessibilityRole="button"
          style={styles.retry}
          onPress={hasOwner ? retry : retrySession}
        >
          <Text style={styles.retryLabel}>{t('wardrobe.insights.retry')}</Text>
        </Pressable>
      </View>
    )
  }
  if (!result || result.status !== 'ready') {
    return <Text accessibilityLiveRegion="polite">{t('wardrobe.insights.loading')}</Text>
  }

  const { usagePercent, mostWorn, notWorn } = result.data
  if (usagePercent === null) return <Text>{t('wardrobe.insights.empty')}</Text>

  return (
    <>
      <Text>{t('wardrobe.insights.summary', { percent: usagePercent })}</Text>
      <InsightsSection
        title={t('wardrobe.insights.mostWorn')}
        testID="closet-insights-most-worn"
        garments={mostWorn}
      />
      <InsightsSection
        title={t('wardrobe.insights.notWorn')}
        testID="closet-insights-not-worn"
        garments={notWorn}
      />
    </>
  )
}

export function ClosetInsightsScreen() {
  const colors = useSchemeColors()
  return (
    <ScrollView
      testID="closet-insights-screen"
      style={{ backgroundColor: colors.page }}
      contentContainerStyle={styles.content}
    >
      <InsightsContent />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 20, padding: TAB_BODY_INSET },
  sectionTitle: { fontSize: 18, fontWeight: '600', marginBottom: 8 },
  retry: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  retryLabel: { textDecorationLine: 'underline' },
})
