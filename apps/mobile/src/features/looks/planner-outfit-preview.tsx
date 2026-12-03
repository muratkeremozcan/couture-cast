import { useRef, useState, type ComponentRef } from 'react'
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import type { PlannerScenarioOutfit } from '@couture/api-client/contracts/http'
import { getGuestPreviewStrings, plannerOutfitFigurePieces } from '@couture/utils'
import {
  EdgeToEdgeModal,
  LayerSwipeHandle,
  useModalInsets,
} from '@/components/edge-to-edge-modal'
import { Text, View } from '@/components/themed'
import { useModalAnimation } from '@/src/hooks/use-modal-animation'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { useAppTheme } from '@/src/theme/theme-context'
import { useTokens } from '@/src/theme/tokens'
import { OutfitFigure } from './outfit-figure'

type PreviewDay = {
  date: string
  dayLabel: string
  outfits: readonly PlannerScenarioOutfit[]
}

export function PlannerOutfitPreview({ days }: { days: readonly PreviewDay[] }) {
  const { t, i18n } = useTranslation()
  const { colors, scrim } = useTokens()
  const { palette } = useAppTheme()
  const { bottom } = useModalInsets()
  const animation = useModalAnimation('slide')
  const invoker = useRef<ComponentRef<typeof Pressable>>(null)
  const heading = useRef<ComponentRef<typeof NativeText>>(null)
  const [selection, setSelection] = useState<{
    date: string
    scenario?: PlannerScenarioOutfit['scenario']
  } | null>(null)
  const firstDay = days[0]
  const day = days.find(({ date }) => date === selection?.date) ?? firstDay
  if (!firstDay || !day) return null
  const available = day.outfits.filter(({ garmentIds }) => garmentIds.length > 0)
  const selected =
    available.find(({ scenario }) => scenario === selection?.scenario) ?? available[0]
  if (!selected) return null
  const pieces = plannerOutfitFigurePieces(selected)
  const copy = getGuestPreviewStrings(i18n.language)
  const label = t('looks.outfitPreview')
  const title = t('looks.dayOutfitPreview', { day: day.dayLabel })
  const close = () => setSelection(null)

  return (
    <>
      <Pressable
        ref={invoker}
        accessibilityRole="button"
        accessibilityState={{ expanded: selection !== null }}
        testID={`planner-preview-outfit-${firstDay.date}`}
        style={styles.button}
        onPress={() => setSelection({ date: firstDay.date })}
      >
        <Text style={[styles.trigger, { color: palette.cardText }]}>{label}</Text>
      </Pressable>
      <EdgeToEdgeModal
        visible={selection !== null}
        animationType={animation}
        onShow={() => {
          requestAnimationFrame(() => {
            heading.current?.focus()
            const node = safeFindNodeHandle(heading.current)
            if (node) AccessibilityInfo.setAccessibilityFocus(node)
          })
        }}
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
            accessibilityLabel={title}
            style={[
              styles.sheet,
              { paddingBottom: 16 + bottom, backgroundColor: colors.page },
            ]}
          >
            <LayerSwipeHandle>
              <NativeText
                ref={(node) => {
                  heading.current = node
                  if (Platform.OS === 'web' && node instanceof HTMLElement) {
                    node.tabIndex = -1
                  }
                }}
                accessibilityRole="header"
                style={[styles.title, { color: colors.ink }]}
              >
                {title}
              </NativeText>
            </LayerSwipeHandle>
            <ScrollView contentContainerStyle={styles.content}>
              {days.length > 1 && (
                <View style={styles.choices}>
                  {days.map(({ date, dayLabel }) => {
                    const active = day.date === date
                    return (
                      <Pressable
                        key={date}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        aria-pressed={active}
                        testID={`planner-preview-date-${date}`}
                        style={[
                          styles.button,
                          styles.choice,
                          {
                            borderColor: colors.lineStrong,
                            backgroundColor: active ? colors.inverse : colors.page,
                          },
                        ]}
                        onPress={() => {
                          if (!active) setSelection({ date })
                        }}
                      >
                        <Text style={{ color: active ? colors.onInverse : colors.ink }}>
                          {dayLabel}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              )}
              {available.length > 1 && (
                <View style={styles.choices}>
                  {available.map(({ scenario }) => {
                    const active = selected.scenario === scenario
                    return (
                      <Pressable
                        key={scenario}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        aria-pressed={active}
                        testID={`planner-preview-scenario-${scenario}`}
                        style={[
                          styles.button,
                          styles.choice,
                          {
                            borderColor: colors.lineStrong,
                            backgroundColor: active ? colors.inverse : colors.page,
                          },
                        ]}
                        onPress={() => setSelection({ date: day.date, scenario })}
                      >
                        <Text style={{ color: active ? colors.onInverse : colors.ink }}>
                          {t(`commerce.premium.planner.scenario.${scenario}`)}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              )}
              {selection !== null && <OutfitFigure pieces={pieces} label={label} />}
              {pieces.map(({ category, itemId }, index) => (
                <Text
                  key={index}
                  nativeID={`planner-preview-garment-${itemId}`}
                  testID={`planner-preview-piece-${index}`}
                >
                  {category
                    ? t(`wardrobe.tagging.options.category.${category}`)
                    : t('looks.unnamedGarment')}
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
