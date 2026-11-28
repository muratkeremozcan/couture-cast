import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { createWearLogControl } from '@couture/api-client'
import {
  wearLogSelectionKey,
  type WearLogSelection,
} from '@couture/api-client/contracts/http'
import { getTodayOutfitStrings, UNDO_NOTICE_HANDLED } from '@couture/utils'
import { SaveActionButton } from '@/components/save-feedback'
import { createMobileApiClient } from '@/src/lib/api-client'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  resolveMobileAccessToken,
} from '@/src/lib/mobile-auth'
import { notifyMobileSavedLooksChanged } from '@/src/lib/saved-looks'

type Props = {
  owner: string | null
  epoch: number
  locale: string
  selection: WearLogSelection
  canLog?: boolean
  onView?: (savedLookId: string) => void
  onSnapshotRemoved?: () => void
}

export function WearLogControl(props: Props) {
  return (
    <SelectionWearLogControl
      key={JSON.stringify([
        props.owner,
        props.epoch,
        wearLogSelectionKey(props.selection),
      ])}
      {...props}
    />
  )
}

function SelectionWearLogControl({
  owner,
  epoch,
  locale,
  selection,
  canLog = true,
  onView,
  onSnapshotRemoved,
}: Props) {
  const selected = useRef(selection)
  selected.current = selection
  const focused = useRef(false)
  const isCurrent = () =>
    owner !== null &&
    mobileApplicationUserId() === owner &&
    mobileIdentityEpoch() === epoch
  const [control] = useState(() =>
    createWearLogControl({
      getSelection: () => selected.current,
      getApi: async () => {
        const accessToken = await resolveMobileAccessToken()
        return accessToken ? createMobileApiClient({ accessToken }) : null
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
    if (!owner) return
    const stop = control.start(
      () => focused.current && AppState.currentState === 'active'
    )
    const subscription = AppState.addEventListener('change', (state) => {
      if (focused.current && state === 'active') void control.refresh()
    })
    return () => {
      stop()
      subscription.remove()
    }
  }, [control, owner])
  useFocusEffect(
    useCallback(() => {
      focused.current = true
      void control.refresh()
      return () => {
        focused.current = false
      }
    }, [control])
  )

  const copy = getTodayOutfitStrings(locale)
  const today = selection.kind === 'today'
  const canView = onView && status?.data.savedLookId
  return (
    <SaveActionButton
      testID={today ? 'today-primary-action' : 'saved-look-wear-action'}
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
      ownerKey={`${owner ?? ''}:${epoch}`}
      resetKey={dayRevision}
      initialSaved={status?.data.logged}
      disabled={
        !owner || loading || unavailable || writing || (!canLog && !status?.data.logged)
      }
      idleLabel={copy.wearThis}
      labels={{ saved: copy.wornToday, savedMessage: copy.wornToday }}
      onSave={async () => {
        if (!canLog) return false
        const result = await control.mutate('log', status)
        if (!result || !result.logged || !isCurrent()) return false
        if (today) notifyMobileSavedLooksChanged(owner)
        return { undoable: false }
      }}
      onUndo={async () => {
        const result = await control.mutate('undo', status)
        if (!result || result.logged || !isCurrent()) return false
        if (today || result.savedLookId === null) notifyMobileSavedLooksChanged(owner)
        if (result.savedLookId === null && onSnapshotRemoved) {
          onSnapshotRemoved()
          return UNDO_NOTICE_HANDLED
        }
        return true
      }}
    />
  )
}
