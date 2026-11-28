'use client'

import { useTranslation } from 'react-i18next'
import { getI18n } from '../../../i18n'
import { useMemberSession } from '../../../lib/use-web-session'
import { APP_MAIN_NARROW_CLASS, AppPage } from '../../components/app-page'
import { AppTopBar } from '../../components/app-top-bar'
import { NavRow } from '../../components/nav-row'
import { StickyBottomNav } from '../../components/sticky-bottom-nav'
import { useClosetInsights } from '../closet-insights'

type Garment = { garmentId: string; label: string; wearCount?: number }

function InsightsSection({
  title,
  testId,
  garments,
}: {
  title: string
  testId: string
  garments: readonly Garment[]
}) {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  return (
    <section data-testid={testId} aria-labelledby={`${testId}-heading`}>
      <h2 id={`${testId}-heading`} className="text-lg font-semibold">
        {title}
      </h2>
      {garments.length ? (
        <ul>
          {garments.map(({ garmentId, label, wearCount }) => (
            <li key={garmentId}>
              <NavRow
                href={`/wardrobe?garment=${encodeURIComponent(garmentId)}`}
                label={label}
                value={
                  wearCount === undefined
                    ? undefined
                    : t('wardrobe.insights.wears', { count: wearCount })
                }
                testId={`closet-insights-garment-${garmentId}`}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-muted">{t('wardrobe.insights.none')}</p>
      )}
    </section>
  )
}

function InsightsContent() {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  const { result, scope, retry } = useClosetInsights()
  const session = useMemberSession()

  if (!scope && session.status === 'unavailable') {
    return <InsightsRetry retry={session.retry} />
  }
  if ((!scope && session.status === 'signed_out') || result?.status === 'denied') {
    return <p role="status">{t('wardrobe.insights.unavailable')}</p>
  }
  if (!result) return <p role="status">{t('wardrobe.insights.loading')}</p>
  if (result.status !== 'ready') return <InsightsRetry retry={retry} />

  const { usagePercent, mostWorn, notWorn } = result.data
  if (usagePercent === null) return <p>{t('wardrobe.insights.empty')}</p>

  return (
    <div className="space-y-5">
      <p>{t('wardrobe.insights.summary', { percent: usagePercent })}</p>
      <InsightsSection
        title={t('wardrobe.insights.mostWorn')}
        testId="closet-insights-most-worn"
        garments={mostWorn}
      />
      <InsightsSection
        title={t('wardrobe.insights.notWorn')}
        testId="closet-insights-not-worn"
        garments={notWorn}
      />
    </div>
  )
}

function InsightsRetry({ retry }: { retry: () => void }) {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  return (
    <div>
      <p role="status">{t('wardrobe.insights.failed')}</p>
      <button
        type="button"
        className="min-h-touch min-w-touch text-sm underline"
        onClick={retry}
      >
        {t('wardrobe.insights.retry')}
      </button>
    </div>
  )
}

export default function ClosetInsightsPage() {
  return (
    <AppPage>
      <AppTopBar titleKey="wardrobe.insights.title" parentHref="/wardrobe" wrapTitle />
      <main
        id="main-content"
        tabIndex={-1}
        className={APP_MAIN_NARROW_CLASS}
        data-testid="closet-insights-screen"
      >
        <InsightsContent />
      </main>
      <StickyBottomNav />
    </AppPage>
  )
}
