'use client'

import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlannerScenarioOutfit } from '@couture/api-client/contracts/http'
import { getGuestPreviewStrings, plannerOutfitFigurePieces } from '@couture/utils'
import { AccessibleModal } from '../accessible-modal'
import { OutfitFigure } from '../outfit-figure'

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
  const titleId = useId()
  const invoker = useRef<HTMLButtonElement>(null)
  const [scenario, setScenario] = useState<PlannerScenarioOutfit['scenario'] | null>(null)
  const available = outfits.filter(({ garmentIds }) => garmentIds.length > 0)
  const first = available[0]
  if (!first) return null
  const selected = available.find((outfit) => outfit.scenario === scenario) ?? first
  const pieces = plannerOutfitFigurePieces(selected)
  const categories = getGuestPreviewStrings(i18n.language).values.category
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
        aria-label={t('looks.dayOutfitPreview', { day: dayLabel })}
        data-testid={`planner-preview-outfit-${date}`}
        onClick={() => setScenario(first.scenario)}
      >
        {label}
      </button>
      <AccessibleModal
        isOpen={scenario !== null}
        onClose={() => setScenario(null)}
        title={label}
        titleId={titleId}
        descriptionId={`${titleId}-day`}
        description={dayLabel}
        invokingElementRef={invoker}
        testId="planner-outfit-preview"
      >
        <div className="space-y-3">
          {available.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {available.map(({ scenario }) => (
                <button
                  key={scenario}
                  type="button"
                  className={`${buttonClass} aria-pressed:bg-inverse aria-pressed:text-on-inverse`}
                  aria-pressed={selected.scenario === scenario}
                  data-testid={`planner-preview-scenario-${scenario}`}
                  onClick={() => setScenario(scenario)}
                >
                  {t(`commerce.premium.planner.scenario.${scenario}`)}
                </button>
              ))}
            </div>
          )}
          {scenario !== null && <OutfitFigure pieces={pieces} label={label} />}
          <ol className="space-y-1 text-sm">
            {pieces.map(({ category, itemId }, index) => (
              <li
                key={index}
                data-garment-id={itemId}
                data-testid={`planner-preview-piece-${index}`}
              >
                {category ? categories[category] : t('looks.unnamedGarment')}
              </li>
            ))}
          </ol>
        </div>
      </AccessibleModal>
    </>
  )
}
