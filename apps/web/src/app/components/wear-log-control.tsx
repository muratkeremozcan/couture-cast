'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createWearLogControl } from '@couture/api-client'
import {
  wearLogSelectionKey,
  type WearLogSelection,
} from '@couture/api-client/contracts/http'
import { getTodayOutfitStrings, UNDO_NOTICE_HANDLED } from '@couture/utils'
import { createWebApiClient } from '../../lib/api-client'
import { notifySavedLooksChanged } from '../../lib/saved-looks'
import {
  captureWebStyleBearer,
  currentWebSessionOwner,
  currentWebStyleScope,
  useWebStyleScope,
} from '../../lib/use-web-session'
import { SaveActionButton } from './save-feedback'

type Props = {
  owner: string
  locale: string
  selection: WearLogSelection
  canLog?: boolean
  onView?: (savedLookId: string) => void
  onSnapshotRemoved?: () => void
}

export function WearLogControl(props: Props) {
  const scope = useWebStyleScope()
  return (
    <SelectionWearLogControl
      key={JSON.stringify([scope, props.owner, wearLogSelectionKey(props.selection)])}
      {...props}
      scope={scope}
    />
  )
}

function SelectionWearLogControl({
  scope,
  owner,
  locale,
  selection,
  canLog = true,
  onView,
  onSnapshotRemoved,
}: Props & { scope: string | null }) {
  const selected = useRef(selection)
  selected.current = selection
  const isCurrent = () =>
    scope !== null &&
    currentWebStyleScope() === scope &&
    currentWebSessionOwner() === owner
  const [control] = useState(() =>
    createWearLogControl({
      getSelection: () => selected.current,
      getApi: () => {
        const accessToken = scope ? captureWebStyleBearer(scope) : null
        return accessToken ? createWebApiClient({ accessToken }) : null
      },
      isCurrent,
    })
  )
  const { status, dayRevision, loading, unavailable, writing } = useSyncExternalStore(
    control.subscribe,
    control.getSnapshot,
    control.getServerSnapshot
  )
  useEffect(() => {
    if (!scope) return
    const isVisible = () => document.visibilityState !== 'hidden'
    const stop = control.start(isVisible)
    const refresh = () => {
      if (isVisible()) void control.refresh()
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      stop()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [control, scope])

  const copy = getTodayOutfitStrings(locale)
  const today = selection.kind === 'today'
  const canView = onView && status?.data.savedLookId
  return (
    <SaveActionButton
      data-testid={today ? 'today-primary-action' : 'saved-look-wear-action'}
      data-primary-action="true"
      data-gold={today ? 'primary' : undefined}
      primary={today}
      requiresNetwork
      persistentActions={{
        saved: status?.data.logged ?? false,
        undoTestId: 'wear-log-undo',
        view: canView
          ? {
              testId: 'wear-log-view',
              onPress: () => {
                const latest = control.getSnapshot().status?.data
                if (isCurrent() && latest?.logged && latest.savedLookId)
                  onView(latest.savedLookId)
              },
            }
          : undefined,
      }}
      ownerKey={scope}
      resetKey={dayRevision}
      initialSaved={status?.data.logged}
      disabled={
        !scope || loading || unavailable || writing || (!canLog && !status?.data.logged)
      }
      idleLabel={copy.wearThis}
      labels={{ saved: copy.wornToday, savedMessage: copy.wornToday }}
      onSave={async () => {
        if (!canLog) return false
        const result = await control.mutate('log', status)
        if (!result || !result.logged || !isCurrent()) return false
        if (today) notifySavedLooksChanged(owner)
        return { undoable: false }
      }}
      onUndo={async () => {
        const result = await control.mutate('undo', status)
        if (!result || result.logged || !isCurrent()) return false
        if (today || result.savedLookId === null) notifySavedLooksChanged(owner)
        if (result.savedLookId === null && onSnapshotRemoved) {
          onSnapshotRemoved()
          return UNDO_NOTICE_HANDLED
        }
        return true
      }}
    />
  )
}
