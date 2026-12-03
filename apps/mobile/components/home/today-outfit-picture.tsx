import { useId, useRef, useState, type ComponentRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import {
  formatPreviewString,
  garmentSubtypeStrings,
  sampleGarmentText,
  todayCatalogSlot,
  todaySlotCatalogItem,
  type GuestPreviewStrings,
  type SampleSwapOptions,
  type TodaySlot,
} from '@couture/utils'
import {
  EdgeToEdgeModal,
  LayerSwipeHandle,
  useModalInsets,
} from '@/components/edge-to-edge-modal'
import { useHeroPalette } from '@/components/hero/hero-theme'
import { useModalAnimation } from '@/src/hooks/use-modal-animation'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { PreviewSampleSwapRows } from '@/src/features/preview/guest-preview-parts'
import { useTokens } from '@/src/theme/tokens'
import { OutfitFigure, OutfitPieceArt } from '@/src/features/looks/outfit-figure'

type Button = ComponentRef<typeof Pressable>
const pictureHeight = 176

function slotName(
  slot: TodaySlot,
  strings: GuestPreviewStrings,
  locale: string | undefined
) {
  const item = todaySlotCatalogItem(slot)
  return item
    ? sampleGarmentText(item, strings).name
    : slot.subtype
      ? garmentSubtypeStrings(locale).values[slot.subtype]
      : strings.values.category[slot.category]
}

function usePictureLayout(count: number) {
  const { width, fontScale } = useWindowDimensions()
  const enlarged = fontScale >= 1.5
  return { compact: width < 360 || enlarged || count > 4, enlarged }
}

export function TodayOutfitDetailsFigure({
  slots,
  label,
}: {
  slots: readonly TodaySlot[]
  label: string
}) {
  const { t } = useTranslation()
  const { compact } = usePictureLayout(slots.length)
  return (
    <>
      {compact && <OutfitFigure pieces={slots} label={label} />}
      {slots.map(({ unplacedItemId }, index) =>
        unplacedItemId ? (
          <Text
            key={index}
            testID={`outfit-figure-unplaced-${index}`}
            nativeID={`outfit-figure-garment-${unplacedItemId}`}
          >
            {t('looks.unnamedGarment')}
          </Text>
        ) : null
      )}
    </>
  )
}

export function TodayOutfitPicture({
  slots,
  strings,
  locale,
  figureLabel,
  getOptions,
  getSampleOptions,
  onChoose,
}: {
  slots: readonly TodaySlot[]
  strings: GuestPreviewStrings
  locale?: string
  figureLabel: string
  getOptions?: (index: number) => readonly TodaySlot[]
  getSampleOptions?: (index: number) => SampleSwapOptions | undefined
  onChoose: (index: number, slot: TodaySlot) => void
}) {
  const { t } = useTranslation()
  const { compact, enlarged } = usePictureLayout(slots.length)
  const palette = useHeroPalette()
  const { scrim } = useTokens()
  const { bottom } = useModalInsets()
  const animation = useModalAnimation('slide')
  const titleId = useId()
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null)
  const buttons = useRef(new Map<number, Button>())
  const invoker = useRef<Button | null>(null)
  const firstOption = useRef<Button | null>(null)
  const current = swappingIndex !== null ? slots[swappingIndex] : undefined
  const category = current ? strings.values.category[current.category] : ''
  const options = swappingIndex !== null ? (getOptions?.(swappingIndex) ?? []) : []
  const sampleOptions =
    swappingIndex !== null ? getSampleOptions?.(swappingIndex) : undefined
  const title = formatPreviewString(strings.outfit.swapTitle, { category })

  const renderOption = (
    slot: TodaySlot,
    index: number,
    selected: boolean,
    name = slotName(slot, strings, locale),
    ref?: React.Ref<Button>
  ) => (
    <Pressable
      key={slot.itemId}
      ref={index === 0 ? firstOption : ref}
      testID={`today-outfit-swap-option-${index}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      style={[styles.option, { borderColor: palette.line }]}
      onPress={() => {
        if (swappingIndex !== null && !selected) onChoose(swappingIndex, slot)
        setSwappingIndex(null)
      }}
    >
      <View style={styles.optionArt}>
        <OutfitPieceArt key={slot.itemId} piece={slot} size={32} />
      </View>
      <Text style={[styles.optionLabel, { color: palette.ink }]}>{name}</Text>
      {selected && (
        <Text style={{ color: palette.inkMuted }}>{strings.outfit.current}</Text>
      )}
    </Pressable>
  )

  const slotButtons = slots.map((slot, index) => {
    const category = strings.values.category[slot.category]
    const ownPhoto = slot.imageAccess && !slot.imageAccess.cutout
    const pictureSlot = compact || ownPhoto ? slot : { ...slot, imageAccess: null }
    return (
      <Pressable
        key={index}
        ref={(node) => {
          if (node) buttons.current.set(index, node)
          else buttons.current.delete(index)
        }}
        testID={`today-outfit-slot-${index}`}
        accessibilityRole="button"
        accessibilityLabel={`${formatPreviewString(strings.outfit.swap, { category })}: ${slotName(slot, strings, locale)}`}
        style={[
          styles.slot,
          compact && !enlarged ? styles.compactTile : styles.splitTile,
          enlarged ? styles.enlargedTile : styles.fixedTile,
          { backgroundColor: palette.cardMuted, borderColor: palette.line },
        ]}
        onPress={() => {
          invoker.current = buttons.current.get(index) ?? null
          setSwappingIndex(index)
        }}
      >
        {!enlarged && (compact || ownPhoto) && (
          <View style={styles.tilePhoto}>
            <OutfitPieceArt
              key={slot.itemId}
              piece={pictureSlot}
              index={index}
              size={26}
              today
            />
          </View>
        )}
        <Text style={[styles.category, { color: palette.ink }]}>
          {t(`wardrobe.tagging.options.category.${slot.category}`)} ↔
        </Text>
      </Pressable>
    )
  })

  return (
    <>
      <View
        testID="today-outfit-picture"
        style={[
          styles.picture,
          enlarged ? styles.enlargedPicture : styles.fixedPicture,
          { backgroundColor: palette.page },
        ]}
      >
        {!compact && <OutfitFigure pieces={slots} label={figureLabel} today />}
        {enlarged ? (
          <View style={styles.pictureContent}>{slotButtons}</View>
        ) : (
          <ScrollView
            style={styles.slotArea}
            contentContainerStyle={[
              styles.pictureContent,
              slots.length <= (compact ? 3 : 2) && styles.singleRow,
            ]}
            nestedScrollEnabled
            scrollEnabled={compact && slots.length > 6}
          >
            {slotButtons}
          </ScrollView>
        )}
      </View>
      <EdgeToEdgeModal
        visible={current !== undefined}
        animationType={animation}
        onShow={() => {
          requestAnimationFrame(() => {
            const option = firstOption.current
            option?.focus()
            const node = safeFindNodeHandle(option)
            if (node) AccessibilityInfo.setAccessibilityFocus(node)
          })
        }}
        onRequestClose={() => setSwappingIndex(null)}
        returnFocusRef={invoker}
        scrim={scrim}
      >
        <View style={styles.overlay}>
          <View
            testID="today-outfit-swap"
            role="dialog"
            aria-modal
            aria-labelledby={titleId}
            accessibilityViewIsModal
            accessibilityLabel={title}
            style={[
              styles.sheet,
              { backgroundColor: palette.page, paddingBottom: 16 + bottom },
            ]}
          >
            <LayerSwipeHandle>
              <Text
                nativeID={titleId}
                accessibilityRole="header"
                style={[styles.title, { color: palette.ink }]}
              >
                {title}
              </Text>
            </LayerSwipeHandle>
            {sampleOptions ? (
              <ScrollView style={styles.sampleSwapScroll}>
                <PreviewSampleSwapRows
                  options={sampleOptions}
                  label={title}
                  strings={strings}
                  palette={palette}
                  showMoreTestId="today-outfit-swap-show-more"
                  renderOption={(garment, index, selected, ref) =>
                    renderOption(
                      todayCatalogSlot(garment),
                      index,
                      selected,
                      sampleGarmentText(garment, strings).name,
                      ref
                    )
                  }
                />
              </ScrollView>
            ) : (
              <ScrollView accessibilityRole="radiogroup" aria-labelledby={titleId}>
                {options.map((slot, index) => renderOption(slot, index, index === 0))}
                {options.length === 1 && (
                  <Text style={{ color: palette.inkMuted }}>
                    {strings.outfit.noSuitableAlternative}
                  </Text>
                )}
              </ScrollView>
            )}
            <Pressable
              accessibilityRole="button"
              style={[styles.close, { borderColor: palette.lineStrong }]}
              onPress={() => setSwappingIndex(null)}
            >
              <Text style={{ color: palette.ink }}>{strings.chrome.close}</Text>
            </Pressable>
          </View>
        </View>
      </EdgeToEdgeModal>
    </>
  )
}

const styles = StyleSheet.create({
  picture: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  fixedPicture: { height: pictureHeight },
  enlargedPicture: {
    minHeight: pictureHeight,
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  slotArea: { height: pictureHeight, flex: 1 },
  pictureContent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 4 },
  singleRow: { minHeight: pictureHeight, alignContent: 'center' },
  compactTile: { width: '31%' },
  splitTile: { width: '46%' },
  slot: {
    minWidth: 44,
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixedTile: { height: 80 },
  enlargedTile: { width: '100%', minHeight: 80, paddingVertical: 8 },
  tilePhoto: { position: 'relative' },
  category: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 2,
    textAlign: 'center',
    maxWidth: '100%',
  },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    gap: 8,
    maxHeight: '72%',
  },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  sampleSwapScroll: { flexGrow: 0, flexShrink: 1 },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    paddingVertical: 4,
  },
  optionArt: { position: 'relative', borderRadius: 8, overflow: 'hidden' },
  optionLabel: { flex: 1, minWidth: 0 },
  close: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
  },
})
