'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  closetInsightsInventoryKey,
  isClosetInsightsDenied,
  readClosetInsights,
} from '@couture/api-client'
import type {
  ClosetInsightsResponse,
  GarmentItemContract,
} from '@couture/api-client/contracts/http'
import { getI18n } from '../../i18n'
import { createWebApiClient } from '../../lib/api-client'
import {
  captureWebStyleBearer,
  currentWebSessionOwner,
  currentWebStyleScope,
  readAsMember,
  useWebStyleScope,
} from '../../lib/use-web-session'
import { NavRow } from '../components/nav-row'

type Insights = ClosetInsightsResponse['data']
type Result = { status: 'ready'; data: Insights } | { status: 'denied' | 'failed' }

export function useClosetInsights({
  enabled = true,
  inventoryKey,
}: { enabled?: boolean; inventoryKey?: string } = {}) {
  const { i18n } = useTranslation('translation', { i18n: getI18n() })
  const locale = i18n.language
  const scope = useWebStyleScope()
  const [settled, setSettled] = useState<{
    scope: string
    locale: string
    attempt: number
    inventoryKey?: string
    result: Result
  }>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((previous) => previous + 1), [])

  useEffect(() => {
    const owner = currentWebSessionOwner()
    if (!enabled || !scope || !owner) return
    const controller = new AbortController()
    const isCurrent = () => !controller.signal.aborted && scope === currentWebStyleScope()
    const settle = (result: Result) => {
      if (isCurrent()) setSettled({ scope, locale, attempt, inventoryKey, result })
    }

    void readAsMember(
      owner,
      async () => {
        const accessToken = captureWebStyleBearer(scope)
        if (!accessToken || !isCurrent()) throw new Error('Session changed')
        return readClosetInsights(
          createWebApiClient({ accessToken }),
          locale,
          controller.signal
        )
      },
      isClosetInsightsDenied,
      controller.signal
    ).then(
      (data) => settle({ status: 'ready', data }),
      (error: unknown) =>
        settle({ status: isClosetInsightsDenied(error) ? 'denied' : 'failed' })
    )
    return () => controller.abort()
  }, [attempt, enabled, inventoryKey, locale, scope])

  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) retry()
    }
    const show = () => {
      if (document.visibilityState === 'visible') retry()
    }
    window.addEventListener('focus', retry)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', show)
    return () => {
      window.removeEventListener('focus', retry)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', show)
    }
  }, [retry])

  const result =
    settled?.scope === scope &&
    settled.locale === locale &&
    (settled.result.status === 'denied' ||
      (settled.attempt === attempt && settled.inventoryKey === inventoryKey))
      ? settled.result
      : null
  return { result, scope, retry }
}

export function ClosetInsightsSummary({
  enabled,
  garments,
}: {
  enabled: boolean
  garments: readonly GarmentItemContract[]
}) {
  const { t } = useTranslation('translation', { i18n: getI18n() })
  // Use the committed inventory, which still contains pieces during their Undo window.
  const inventoryKey = useMemo(() => closetInsightsInventoryKey(garments), [garments])
  const { result, scope } = useClosetInsights({ enabled, inventoryKey })
  if (!scope) return null
  const percent = result?.status === 'ready' ? result.data.usagePercent : undefined
  const label =
    percent === undefined
      ? t('wardrobe.insights.title')
      : percent === null
        ? t('wardrobe.insights.empty')
        : t('wardrobe.insights.summary', { percent })

  return (
    <div className="min-h-touch" data-testid="closet-insights-slot">
      {result && result.status !== 'denied' && (
        <NavRow
          href="/wardrobe/insights"
          label={label}
          testId="closet-insights-link"
          compact
        />
      )}
    </div>
  )
}
