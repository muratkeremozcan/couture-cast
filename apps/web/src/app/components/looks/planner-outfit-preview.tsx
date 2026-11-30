'use client'

import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlannerScenarioOutfit } from '@couture/api-client/contracts/http'
import { plannerOutfitFigurePieces } from '@couture/utils'
import { AccessibleModal } from '../accessible-modal'
import { OutfitFigure } from '../outfit-figure'

type PreviewDay = {
  date: string
  dayLabel: string
  outfits: readonly PlannerScenarioOutfit[]
}

export function PlannerOutfitPreview({ days }: { days: readonly PreviewDay[] }) {
  const { t } = useTranslation()
  const titleId = useId()
  const invoker = useRef<HTMLButtonElement>(null)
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
  const label = t('looks.outfitPreview')
  const buttonClass =
    'min-h-11 rounded-md border border-line-strong px-3 text-sm font-semibold'

  return (
    <>
      <button
        ref={invoker}
        type="button"
        className="min-h-11 rounded-md px-3 text-sm font-semibold text-theme-card-text underline underline-offset-4"
        aria-haspopup="dialog"
        data-testid={`planner-preview-outfit-${firstDay.date}`}
        onClick={() => setSelection({ date: firstDay.date })}
      >
        {label}
      </button>
      <AccessibleModal
        isOpen={selection !== null}
        onClose={() => setSelection(null)}
        title={t('looks.dayOutfitPreview', { day: day.dayLabel })}
        titleId={titleId}
        invokingElementRef={invoker}
        testId="planner-outfit-preview"
      >
        <div className="space-y-3">
          {days.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {days.map(({ date, dayLabel }) => (
                <button
                  key={date}
                  type="button"
                  className={`${buttonClass} aria-pressed:bg-inverse aria-pressed:text-on-inverse`}
                  aria-pressed={day.date === date}
                  data-testid={`planner-preview-date-${date}`}
                  onClick={() => {
                    if (day.date !== date) setSelection({ date })
                  }}
                >
                  {dayLabel}
                </button>
              ))}
            </div>
          )}
          {available.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {available.map(({ scenario }) => (
                <button
                  key={scenario}
                  type="button"
                  className={`${buttonClass} aria-pressed:bg-inverse aria-pressed:text-on-inverse`}
                  aria-pressed={selected.scenario === scenario}
                  data-testid={`planner-preview-scenario-${scenario}`}
                  onClick={() => setSelection({ date: day.date, scenario })}
                >
                  {t(`commerce.premium.planner.scenario.${scenario}`)}
                </button>
              ))}
            </div>
          )}
          {selection !== null && <OutfitFigure pieces={pieces} label={label} />}
          <ol className="space-y-1 text-sm">
            {pieces.map(({ category, itemId }, index) => (
              <li
                key={index}
                data-garment-id={itemId}
                data-testid={`planner-preview-piece-${index}`}
              >
                {category
                  ? t(`wardrobe.tagEditor.category.${category}`)
                  : t('looks.unnamedGarment')}
              </li>
            ))}
          </ol>
        </div>
      </AccessibleModal>
    </>
  )
}
