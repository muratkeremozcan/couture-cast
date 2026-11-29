import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { PlannerScenarioOutfit } from '@couture/api-client/contracts/http'
import { getGuestPreviewStrings, plannerOutfitFigurePieces } from '@couture/utils'
import {
  EdgeToEdgeModal,
  LayerSwipeHandle,
  useModalInsets,
} from '@/components/edge-to-edge-modal'
import { Text, View } from '@/components/themed'
import { useAppTheme } from '@/src/theme/theme-context'
import { useTokens } from '@/src/theme/tokens'
import { OutfitFigure } from './outfit-figure'

export function PlannerOutfitPreview({
  date,
  dayLabel,
  outfits,
}: {
  date: string
  dayLabel: string
  outfits: readonly PlannerScenarioOutfit[]
}) {
  const { t, i18n } = useTranslation()
  const { colors, scrim } = useTokens()
  const { palette } = useAppTheme()
  const { bottom } = useModalInsets()
  const invoker = useRef<ComponentRef<typeof Pressable>>(null)
  const [scenario, setScenario] = useState<PlannerScenarioOutfit['scenario'] | null>(null)
  const available = outfits.filter(({ garmentIds }) => garmentIds.length > 0)
  const first = available[0]
  if (!first) return null
  const selected = available.find((outfit) => outfit.scenario === scenario) ?? first
  const pieces = plannerOutfitFigurePieces(selected)
  const copy = getGuestPreviewStrings(i18n.language)
  const categories = copy.values.category
  const label = t('looks.outfitPreview')
  const close = () => setScenario(null)

  return (
    <>
      <Pressable
        ref={invoker}
        accessibilityRole="button"
        accessibilityLabel={t('looks.dayOutfitPreview', { day: dayLabel })}
        accessibilityState={{ expanded: scenario !== null }}
        testID={`planner-preview-outfit-${date}`}
        style={styles.button}
        onPress={() => setScenario(first.scenario)}
      >
        <Text style={[styles.trigger, { color: palette.cardText }]}>{label}</Text>
      </Pressable>
      <EdgeToEdgeModal
        visible={scenario !== null}
        animationType="slide"
        onRequestClose={close}
        returnFocusRef={invoker}
        scrim={scrim}
      >
        <View style={styles.overlay}>
          <View
            testID="planner-outfit-preview"
            role="dialog"
            aria-modal
            accessibilityViewIsModal
            accessibilityLabel={label}
            style={[
              styles.sheet,
              { paddingBottom: 16 + bottom, backgroundColor: colors.page },
            ]}
          >
            <LayerSwipeHandle>
              <Text accessibilityRole="header" style={styles.title}>
                {label}
              </Text>
              <Text>{dayLabel}</Text>
            </LayerSwipeHandle>
            <ScrollView contentContainerStyle={styles.content}>
              {available.length > 1 && (
                <View style={styles.choices}>
                  {available.map(({ scenario }) => {
                    const active = selected.scenario === scenario
                    return (
                      <Pressable
                        key={scenario}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        testID={`planner-preview-scenario-${scenario}`}
                        style={[
                          styles.button,
                          styles.choice,
                          {
                            borderColor: colors.lineStrong,
                            backgroundColor: active ? colors.inverse : colors.page,
                          },
                        ]}
                        onPress={() => setScenario(scenario)}
                      >
                        <Text style={{ color: active ? colors.onInverse : colors.ink }}>
                          {t(`commerce.premium.planner.scenario.${scenario}`)}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              )}
              {scenario !== null && <OutfitFigure pieces={pieces} label={label} />}
              {pieces.map(({ category, itemId }, index) => (
                <Text
                  key={index}
                  nativeID={`planner-preview-garment-${itemId}`}
                  testID={`planner-preview-piece-${index}`}
                >
                  {category ? categories[category] : t('looks.unnamedGarment')}
                </Text>
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              testID="planner-outfit-preview-close"
              style={[styles.button, styles.choice, { borderColor: colors.lineStrong }]}
              onPress={close}
            >
              <Text>{copy.chrome.close}</Text>
            </Pressable>
          </View>
        </View>
      </EdgeToEdgeModal>
    </>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  trigger: { textDecorationLine: 'underline', fontWeight: '600' },
  choice: { borderRadius: 8, borderWidth: 1, alignSelf: 'flex-start' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    gap: 12,
  },
  content: { gap: 8, paddingBottom: 8 },
})
