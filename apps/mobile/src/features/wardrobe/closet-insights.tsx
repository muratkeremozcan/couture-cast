import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { router, useFocusEffect } from 'expo-router'
import { AppState, View } from 'react-native'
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
import { NavRow } from '@/src/components/nav-row'
import { createMobileApiClient } from '@/src/lib/api-client'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  resolveMobileAccessToken,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import { onWardrobeChanged } from '@/src/lib/wardrobe-changes'
import { useTokens } from '@/src/theme/tokens'

type Insights = ClosetInsightsResponse['data']
type Result = { status: 'ready'; data: Insights } | { status: 'denied' | 'failed' }

export function useClosetInsights({
  inventoryKey,
}: {
  inventoryKey?: string
} = {}) {
  const { i18n } = useTranslation()
  const locale = i18n.language
  const epoch = useSyncExternalStore(
    subscribeMobileApplicationUser,
    mobileIdentityEpoch,
    mobileIdentityEpoch
  )
  const hasOwner = mobileApplicationUserId() !== null
  const [settled, setSettled] = useState<{
    epoch: number
    locale: string
    inventoryKey?: string
    result: Result
  }>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((previous) => previous + 1), [])

  useFocusEffect(
    useCallback(() => {
      if (!hasOwner) return
      let pending: AbortController | undefined
      const refresh = async () => {
        pending?.abort()
        // Authorization is checked on every fresh read.
        setSettled((previous) =>
          previous?.result.status === 'ready' ? undefined : previous
        )
        const controller = new AbortController()
        pending = controller
        const isCurrent = () =>
          !controller.signal.aborted && epoch === mobileIdentityEpoch()
        const settle = (result: Result) => {
          if (isCurrent()) setSettled({ epoch, locale, inventoryKey, result })
        }
        try {
          const accessToken = await resolveMobileAccessToken()
          if (!isCurrent()) return
          if (!accessToken) {
            settle({ status: 'denied' })
            return
          }
          const data = await readClosetInsights(
            createMobileApiClient({ accessToken }),
            locale,
            controller.signal
          )
          settle({ status: 'ready', data })
        } catch (error) {
          settle({ status: isClosetInsightsDenied(error) ? 'denied' : 'failed' })
        }
      }
      void refresh()
      const unsubscribe =
        inventoryKey === undefined ? onWardrobeChanged(() => void refresh()) : undefined
      const foreground = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refresh()
      })
      return () => {
        pending?.abort()
        unsubscribe?.()
        foreground.remove()
      }
    }, [attempt, epoch, hasOwner, inventoryKey, locale])
  )

  const result =
    hasOwner &&
    settled?.epoch === epoch &&
    settled.locale === locale &&
    (settled.result.status === 'denied' || settled.inventoryKey === inventoryKey)
      ? settled.result
      : null
  return { result, hasOwner, retry }
}

export function ClosetInsightsSummary({
  garments,
}: {
  garments: readonly GarmentItemContract[]
}) {
  const { t } = useTranslation()
  const { shell } = useTokens()
  const inventoryKey = useMemo(() => closetInsightsInventoryKey(garments), [garments])
  const { result, hasOwner } = useClosetInsights({ inventoryKey })
  if (!hasOwner) return null
  const percent = result?.status === 'ready' ? result.data.usagePercent : undefined
  const label =
    percent === undefined
      ? t('wardrobe.insights.title')
      : percent === null
        ? t('wardrobe.insights.empty')
        : t('wardrobe.insights.summary', { percent })

  return (
    <View testID="closet-insights-slot" style={{ minHeight: shell.touchTarget }}>
      {result && result.status !== 'denied' && (
        <NavRow
          label={label}
          testID="closet-insights-link"
          compact
          onPress={() => router.push('/wardrobe-insights')}
        />
      )}
    </View>
  )
}
