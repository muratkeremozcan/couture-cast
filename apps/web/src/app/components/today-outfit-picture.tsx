'use client'

import { useId, useRef, useState, useSyncExternalStore } from 'react'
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
import { useTranslation } from 'react-i18next'
import { AccessibleModal } from './accessible-modal'
import { OutfitFigure, OutfitPieceArt } from './outfit-figure'
import {
  SampleSwapRows,
  type SampleSwapOptionFocus,
} from './guest-preview/sample-swap-rows'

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

const compactPictureQuery = '(max-width: 359px)'

function subscribeToCompactPicture(onChange: () => void) {
  const query = window.matchMedia?.(compactPictureQuery)
  query?.addEventListener?.('change', onChange)
  const root = document.documentElement
  const observer = new MutationObserver(onChange)
  observer.observe(root, { attributeFilter: ['class', 'style'] })
  observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  const resize =
    typeof ResizeObserver === 'function' ? new ResizeObserver(onChange) : null
  resize?.observe(root)
  return () => {
    query?.removeEventListener?.('change', onChange)
    observer.disconnect()
    resize?.disconnect()
  }
}

function currentPictureEnvironment() {
  if (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22) {
    return 'enlarged'
  }
  return window.matchMedia?.(compactPictureQuery).matches ? 'narrow' : 'standard'
}

function usePictureLayout(count: number) {
  const environment = useSyncExternalStore(
    subscribeToCompactPicture,
    currentPictureEnvironment,
    () => 'standard'
  )
  return {
    compact: environment !== 'standard' || count > 4,
    enlarged: environment === 'enlarged',
    narrow: environment === 'narrow',
  }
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
  const unplaced = slots.flatMap((slot, index) =>
    slot.unplacedItemId ? [{ index, id: slot.unplacedItemId }] : []
  )
  if (!compact && unplaced.length === 0) return null
  return (
    <div className="space-y-2">
      {compact && <OutfitFigure pieces={slots} label={label} />}
      {unplaced.map(({ index, id }) => (
        <p
          key={index}
          data-testid={`outfit-figure-unplaced-${index}`}
          data-garment-id={id}
        >
          {t('looks.unnamedGarment')}
        </p>
      ))}
    </div>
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
  const { compact, enlarged, narrow } = usePictureLayout(slots.length)
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null)
  const invoker = useRef<HTMLButtonElement | null>(null)
  const firstOption = useRef<HTMLButtonElement | null>(null)
  const titleId = useId()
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
    focus?: SampleSwapOptionFocus
  ) => (
    <button
      type="button"
      key={slot.itemId}
      ref={index === 0 ? firstOption : undefined}
      data-testid={`today-outfit-swap-option-${index}`}
      data-garment-id={slot.itemId}
      role="radio"
      aria-checked={selected}
      {...focus}
      className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-line-strong px-2 py-1 text-start text-sm hover:border-ink"
      onClick={() => {
        if (swappingIndex !== null && !selected) onChoose(swappingIndex, slot)
        setSwappingIndex(null)
      }}
    >
      <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-card-muted">
        <OutfitPieceArt key={slot.itemId} piece={slot} />
      </span>
      <span>{name}</span>
      {selected && (
        <span className="text-xs text-ink-muted">{strings.outfit.current}</span>
      )}
    </button>
  )

  return (
    <>
      <div
        data-testid="today-outfit-picture"
        className={`flex items-center gap-2 rounded-lg bg-page p-1 ${enlarged ? 'min-h-[176px]' : 'h-[176px]'}`}
      >
        {!compact && <OutfitFigure pieces={slots} label={figureLabel} today />}
        <div
          className={`grid min-w-0 flex-1 gap-2 ${enlarged ? 'grid-cols-2' : `h-full auto-rows-[80px] overflow-y-auto ${compact ? 'grid-cols-3' : 'grid-cols-2'} ${slots.length <= (compact ? 3 : 2) ? 'content-center' : 'content-start'}`}`}
        >
          {slots.map((slot, index) => {
            const name = slotName(slot, strings, locale)
            const category = strings.values.category[slot.category]
            const ownPhoto = slot.imageAccess && !slot.imageAccess.cutout
            const pictureSlot =
              compact || ownPhoto ? slot : { ...slot, imageAccess: null }
            return (
              <button
                type="button"
                key={index}
                data-testid={`today-outfit-slot-${index}`}
                aria-label={`${formatPreviewString(strings.outfit.swap, { category })}: ${name}`}
                aria-haspopup="dialog"
                className="relative flex min-h-touch min-w-touch flex-col items-center justify-center gap-1 rounded-md border border-line bg-card-muted px-1 text-xs font-semibold text-ink hover:border-ink"
                onClick={(event) => {
                  invoker.current = event.currentTarget
                  setSwappingIndex(index)
                }}
              >
                {!enlarged && (compact || ownPhoto) && (
                  <span
                    aria-hidden="true"
                    className="relative block h-9 w-9 shrink-0 overflow-hidden rounded-sm"
                  >
                    <OutfitPieceArt
                      key={slot.itemId}
                      piece={pictureSlot}
                      index={index}
                      today
                    />
                  </span>
                )}
                <span aria-hidden="true" className="max-w-full [overflow-wrap:anywhere]">
                  {t(`wardrobe.tagEditor.category.${slot.category}`)}
                  {!narrow && ' ↔'}
                </span>
                {narrow && <span aria-hidden="true">↔</span>}
              </button>
            )
          })}
        </div>
      </div>
      <AccessibleModal
        isOpen={current !== undefined}
        onClose={() => setSwappingIndex(null)}
        titleId={titleId}
        title={title}
        invokingElementRef={invoker}
        initialFocusRef={firstOption}
        closeLabel={strings.chrome.close}
      >
        {sampleOptions ? (
          <SampleSwapRows
            options={sampleOptions}
            label={title}
            strings={strings}
            testId="today-outfit-swap"
            showMoreTestId="today-outfit-swap-show-more"
            renderOption={(garment, index, selected, focus) =>
              renderOption(
                todayCatalogSlot(garment),
                index,
                selected,
                sampleGarmentText(garment, strings).name,
                focus
              )
            }
          />
        ) : (
          <div
            data-testid="today-outfit-swap"
            role="radiogroup"
            aria-labelledby={titleId}
            className="space-y-2"
          >
            {options.map((slot, index) => renderOption(slot, index, index === 0))}
            {options.length === 1 && (
              <p className="text-sm text-ink-muted">
                {strings.outfit.noSuitableAlternative}
              </p>
            )}
          </div>
        )}
      </AccessibleModal>
    </>
  )
}
