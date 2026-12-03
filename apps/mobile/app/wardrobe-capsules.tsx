// Story 4.3 Task 6 step 2 owner: implement the mobile capsule screen in apps/mobile/app/wardrobe-capsules.tsx
// Story CC-7.9 D6: the root stack's AppTopBar carries the title (set in app/_layout.tsx) and the
// back control; D9: every member-facing string comes from the catalogs.
// Story CC-7.12 D6, P7: a Looks capsule tile opens this screen with `capsule=<id>`; the id is
// matched by equality against the loaded capsules, and that card scrolls into view and takes
// focus. An unknown id does nothing. Back goes to Looks (PARENT_TAB).
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
} from 'react'
import { useLocalSearchParams } from 'expo-router'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import type {
  CapsuleOccasion,
  CreateOutfitCapsuleInput,
  GarmentItemContract,
  OutfitCapsuleContract,
} from '@couture/api-client/contracts/http'
import {
  MobileCapsuleBuilderModal,
  type MobileCapsuleSaveOptions,
} from '@/components/wardrobe/capsule-builder-modal'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { onWardrobeChanged } from '@/src/lib/wardrobe-changes'
import { createSchemeStyles, useSchemeColors } from '@/components/themed'
import {
  mobileIdentityEpoch,
  resolveMobileAccessToken,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import {
  capsuleETag,
  createCapsuleFromMobile,
  deleteCapsuleFromMobile,
  favoriteCapsuleFromMobile,
  getCapsuleFromMobile,
  listCapsulesFromMobile,
  listGarmentsFromMobile,
  resolveOwnerUserId,
  updateCapsuleFromMobile,
} from '@/src/lib/wardrobe'

const SEARCH_DEBOUNCE_MS = 250

const OCCASION_FILTERS: (CapsuleOccasion | 'all')[] = [
  'all',
  'work',
  'casual',
  'formal',
  'sport',
  'travel',
  'evening',
  'outdoor',
  'home',
]

/**
 * Mobile capsule management: list, search, filter, create, edit, favorite,
 * repair, and delete.
 *
 * The builder component previously existed with no caller at all, so none of
 * these flows were reachable on mobile.
 */
export default function WardrobeCapsulesScreen() {
  const epoch = useSyncExternalStore(subscribeMobileApplicationUser, mobileIdentityEpoch)
  return <MemberCapsulesScreen key={epoch} epoch={epoch} />
}

function MemberCapsulesScreen({ epoch }: { epoch: number }) {
  const { t } = useTranslation()
  const { capsule: capsuleParam } = useLocalSearchParams<{ capsule?: string }>()
  const colors = useSchemeColors()
  const themed = useThemedStyles()
  const insets = useSafeAreaInsets()
  const [ownerUserId, setOwnerUserId] = useState('')
  const [capsules, setCapsules] = useState<OutfitCapsuleContract[]>([])
  const [total, setTotal] = useState(0)
  const [garments, setGarments] = useState<GarmentItemContract[]>([])
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [occasionFilter, setOccasionFilter] = useState<CapsuleOccasion | 'all'>('all')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const [isBuilderOpen, setIsBuilderOpen] = useState(false)
  const [editingCapsule, setEditingCapsule] = useState<OutfitCapsuleContract | null>(null)
  const [createNodeHandle, setCreateNodeHandle] = useState<number | null>(null)

  // D6: the capsule a Looks tile asked for, focused once its card has laid out.
  const focusTargetRef = useRef(typeof capsuleParam === 'string' ? capsuleParam : null)
  // Codex #4: that capsule, read on its own and listed first while it is outside the first
  // page; cleared by a search or filter of the member's own, a 404 or a failed read.
  const pinnedIdRef = useRef(focusTargetRef.current)
  const unpin = () => {
    pinnedIdRef.current = null
  }
  const listRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const cardRefs = useRef(new Map<string, ComponentRef<typeof View>>())
  const titleRefs = useRef(new Map<string, ComponentRef<typeof Text>>())
  const cardOffsets = useRef(new Map<string, number>())
  const focusCapsule = useCallback((capsuleId: string) => {
    const target = focusTargetRef.current
    // P7: equality against a loaded id only; the raw value never builds a selector.
    if (target === null || target !== capsuleId) return
    const y = cardOffsets.current.get(capsuleId)
    const card = cardRefs.current.get(capsuleId)
    const title = titleRefs.current.get(capsuleId)
    if (y === undefined || !card) return
    focusTargetRef.current = null
    listRef.current?.scrollTo({ y, animated: false })
    requestAnimationFrame(() => {
      if (Platform.OS === 'web') {
        ;(card as unknown as { focus?: () => void }).focus?.()
        return
      }
      // Native screen readers land on the card's name, its first readable element.
      const node = safeFindNodeHandle(title ?? card)
      if (node != null) AccessibilityInfo.setAccessibilityFocus(node)
    })
  }, [])
  const inFlightRef = useRef<AbortController | null>(null)
  const mountRef = useRef<AbortController | null>(null)
  const current = useCallback(
    (signal: AbortSignal) => !signal.aborted && mobileIdentityEpoch() === epoch,
    [epoch]
  )

  useLayoutEffect(() => {
    const controller = new AbortController()
    mountRef.current = controller
    return () => {
      controller.abort()
      inFlightRef.current?.abort()
    }
  }, [])

  const memberToken = useCallback(
    async (signal: AbortSignal) => {
      if (!current(signal)) return null
      const token = await resolveMobileAccessToken()
      return current(signal) ? token : null
    },
    [current]
  )

  useEffect(() => {
    const signal = mountRef.current?.signal
    if (!signal) return
    void (async () => {
      try {
        const token = await memberToken(signal)
        if (!current(signal)) return
        if (!token) throw new Error(t('wardrobe.capsules.signIn'))
        const owner = await resolveOwnerUserId(token)
        if (!current(signal)) return
        setOwnerUserId(owner)
      } catch (error: unknown) {
        if (!current(signal)) return
        setErrorMessage(
          error instanceof Error ? error.message : t('wardrobe.capsules.signIn')
        )
        setIsLoading(false)
      }
    })()
  }, [current, memberToken, t])

  /** Debounce keystrokes into one query instead of a request per character. */
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchInput])

  /**
   * Codex #4: the page with the asked-for capsule first when the page lacks it. A failed read
   * (gone, another member's or unreachable) unpins it, so nothing is focused.
   */
  const withPinnedCapsule = useCallback(
    async (token: string, items: OutfitCapsuleContract[], signal: AbortSignal) => {
      const pinnedId = pinnedIdRef.current
      if (pinnedId === null || items.some((item) => item.id === pinnedId)) return items
      try {
        const pinned = await getCapsuleFromMobile(token, ownerUserId, pinnedId, signal)
        return [pinned, ...items.filter((item) => item.id !== pinned.id)]
      } catch {
        if (signal.aborted) return items
        pinnedIdRef.current = null
        if (focusTargetRef.current === pinnedId) focusTargetRef.current = null
        return items
      }
    },
    [ownerUserId]
  )

  const loadCapsules = useCallback(async () => {
    const signal = mountRef.current?.signal
    if (!ownerUserId || !signal || !current(signal)) {
      return
    }

    inFlightRef.current?.abort()
    const controller = new AbortController()
    inFlightRef.current = controller
    const reading = () => !controller.signal.aborted && current(signal)

    setIsLoading(true)
    setErrorMessage(null)
    try {
      const token = await memberToken(controller.signal)
      if (!reading()) return
      if (!token) throw new Error(t('wardrobe.capsules.signIn'))
      const [page, garmentList] = await Promise.all([
        listCapsulesFromMobile(
          token,
          ownerUserId,
          {
            limit: 20,
            offset: 0,
            q: searchQuery || undefined,
            occasion: occasionFilter !== 'all' ? occasionFilter : undefined,
            isFavorite: favoriteOnly ? true : undefined,
          },
          controller.signal
        ),
        listGarmentsFromMobile(token, controller.signal),
      ])
      if (!reading()) return
      const items = await withPinnedCapsule(token, page.items, controller.signal)
      if (!reading()) return
      setCapsules(items)
      setTotal(page.total)
      setGarments(garmentList)
    } catch (error: unknown) {
      if (!reading()) return
      setErrorMessage(
        error instanceof Error ? error.message : t('wardrobe.capsules.errors.load')
      )
    } finally {
      if (reading()) {
        setIsLoading(false)
      }
    }
  }, [
    current,
    memberToken,
    ownerUserId,
    searchQuery,
    occasionFilter,
    favoriteOnly,
    t,
    withPinnedCapsule,
  ])

  useEffect(() => {
    void loadCapsules()
  }, [loadCapsules])

  // Story CC-7.6: a garment change this member's Closet confirmed while Capsules is open (a
  // delete that landed, a tag save) reads the capsules again, so a capsule that lost a piece
  // stops showing Ready. `loadCapsules` reads nothing for another account.
  useEffect(() => onWardrobeChanged(() => void loadCapsules()), [loadCapsules])

  const handleSave = async (
    input: CreateOutfitCapsuleInput,
    options: MobileCapsuleSaveOptions
  ) => {
    const signal = mountRef.current?.signal
    if (!signal || !ownerUserId) return
    const token = await memberToken(signal)
    if (!current(signal)) return
    if (!token) throw new Error(t('wardrobe.capsules.signIn'))
    if (editingCapsule && options.ifMatch) {
      await updateCapsuleFromMobile(
        token,
        ownerUserId,
        editingCapsule.id,
        input,
        options.ifMatch,
        signal
      )
    } else {
      await createCapsuleFromMobile(
        token,
        ownerUserId,
        input,
        options.idempotencyKey,
        signal
      )
    }
    if (!current(signal)) return
    setStatusMessage(
      t(
        editingCapsule && options.ifMatch
          ? 'wardrobe.capsules.updated'
          : 'wardrobe.capsules.created'
      )
    )
    await loadCapsules()
  }

  const handleToggleFavorite = async (capsule: OutfitCapsuleContract) => {
    const signal = mountRef.current?.signal
    if (!signal || !ownerUserId) return
    try {
      const token = await memberToken(signal)
      if (!current(signal)) return
      if (!token) throw new Error(t('wardrobe.capsules.signIn'))
      await favoriteCapsuleFromMobile(
        token,
        ownerUserId,
        capsule.id,
        !capsule.isFavorite,
        capsuleETag(capsule.id, capsule.revision),
        signal
      )
      if (!current(signal)) return
      setStatusMessage(t('wardrobe.capsules.favoriteUpdated'))
      await loadCapsules()
    } catch (error: unknown) {
      if (!current(signal)) return
      setErrorMessage(
        error instanceof Error ? error.message : t('wardrobe.capsules.errors.save')
      )
    }
  }

  const confirmDelete = (capsule: OutfitCapsuleContract) => {
    const signal = mountRef.current?.signal
    if (!signal || !ownerUserId || !current(signal)) return
    Alert.alert(
      t('wardrobe.capsules.deleteConfirmTitle'),
      t('wardrobe.capsules.deleteConfirmBody'),
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        {
          text: t('wardrobe.capsules.delete'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                const token = await memberToken(signal)
                if (!current(signal)) return
                if (!token) throw new Error(t('wardrobe.capsules.signIn'))
                await deleteCapsuleFromMobile(
                  token,
                  ownerUserId,
                  capsule.id,
                  capsuleETag(capsule.id, capsule.revision),
                  signal
                )
                if (!current(signal)) return
                setStatusMessage(t('wardrobe.capsules.deleted'))
                await loadCapsules()
              } catch (error: unknown) {
                if (!current(signal)) return
                setErrorMessage(
                  error instanceof Error
                    ? error.message
                    : t('wardrobe.capsules.errors.delete')
                )
              }
            })()
          },
        },
      ]
    )
  }

  const hiddenCount = Math.max(0, total - capsules.length)

  return (
    <View style={[styles.screen, themed.screen]}>
      {/* Polite status so success does not interrupt a screen reader mid-sentence. */}
      <Text
        accessibilityLiveRegion="polite"
        style={styles.visuallyHidden}
        testID="capsule-status-region"
      >
        {statusMessage ?? ''}
      </Text>

      <View style={styles.toolbar}>
        <TextInput
          value={searchInput}
          onChangeText={(value) => {
            unpin()
            setSearchInput(value)
          }}
          placeholder={t('wardrobe.capsules.searchPlaceholder')}
          accessibilityLabel={t('wardrobe.capsules.searchLabel')}
          placeholderTextColor={colors.inkMuted}
          style={[styles.searchInput, themed.field]}
          testID="capsule-search-input"
        />
        <Pressable
          // The ref is resolved through `safeFindNodeHandle`, never cast.
          //
          // This used to be `node as unknown as number`, which asserted to the
          // type system that a host component instance was a reactTag and then
          // stored it. `MobileCapsuleBuilderModal` feeds that value straight to
          // `AccessibilityInfo.setAccessibilityFocus`, so on close it crossed
          // the JSI bridge as a non-number and took the whole process down with
          // `Exception in HostFunction: Unsupported jsi::Value kind` -- no red
          // box, no recovery. It is the same defect as the eight raw
          // `findNodeHandle` call sites already routed through this helper; this
          // site was missed because it never called `findNodeHandle` at all.
          ref={(node) => {
            setCreateNodeHandle(safeFindNodeHandle(node))
          }}
          onPress={() => {
            setEditingCapsule(null)
            setIsBuilderOpen(true)
          }}
          accessibilityRole="button"
          accessibilityLabel={t('wardrobe.capsules.create')}
          disabled={!ownerUserId}
          style={[styles.primaryButton, themed.primaryButton]}
          testID="create-capsule-button"
        >
          <Text style={[styles.primaryButtonText, themed.primaryButtonText]}>
            {t('wardrobe.capsules.create')}
          </Text>
        </Pressable>
      </View>

      {/* flexGrow 0: a ScrollView grows by default, and this one stretched every chip down
          to the bottom of the screen and pushed the empty state under the gesture bar. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroller}
        contentContainerStyle={styles.filterRow}
      >
        {OCCASION_FILTERS.map((occasion) => {
          const selected = occasionFilter === occasion
          return (
            <Pressable
              key={occasion}
              onPress={() => {
                unpin()
                setOccasionFilter(occasion)
              }}
              accessibilityRole="radio"
              aria-checked={selected}
              accessibilityLabel={
                occasion === 'all'
                  ? t('wardrobe.capsules.filterAll')
                  : t(`wardrobe.capsules.occasions.${occasion}`)
              }
              style={[
                styles.filterChip,
                themed.filterChip,
                selected && themed.filterChipSelected,
              ]}
              testID={`capsule-occasion-filter-${occasion}`}
            >
              <Text
                style={[
                  styles.filterText,
                  themed.filterText,
                  selected && themed.filterTextSelected,
                ]}
              >
                {occasion === 'all'
                  ? t('wardrobe.capsules.filterAll')
                  : t(`wardrobe.capsules.occasions.${occasion}`)}
              </Text>
            </Pressable>
          )
        })}
        <Pressable
          onPress={() => {
            unpin()
            setFavoriteOnly((value) => !value)
          }}
          accessibilityRole="checkbox"
          aria-checked={favoriteOnly}
          accessibilityLabel={t('wardrobe.capsules.filterFavorites')}
          style={[
            styles.filterChip,
            themed.filterChip,
            favoriteOnly && themed.filterChipSelected,
          ]}
          testID="capsule-favorite-filter"
        >
          <Text
            style={[
              styles.filterText,
              themed.filterText,
              favoriteOnly && themed.filterTextSelected,
            ]}
          >
            ★ {t('wardrobe.capsules.filterFavorites')}
          </Text>
        </Pressable>
      </ScrollView>

      {errorMessage && (
        <View
          style={[styles.errorBox, themed.errorBox]}
          accessibilityLiveRegion="assertive"
          accessibilityRole="alert"
          testID="capsule-error-banner"
        >
          <Text style={[styles.errorText, themed.errorText]}>{errorMessage}</Text>
        </View>
      )}

      {isLoading ? (
        <ActivityIndicator
          color={colors.ink}
          style={styles.loader}
          testID="capsule-loading-state"
        />
      ) : capsules.length === 0 ? (
        <View style={styles.emptyState} testID="capsule-empty-state">
          <Text style={[styles.emptyTitle, themed.text]}>
            {t('wardrobe.capsules.emptyTitle')}
          </Text>
          <Text style={[styles.emptyBody, themed.mutedText]}>
            {t('wardrobe.capsules.emptyBody')}
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={listRef}
          contentContainerStyle={[styles.list, { paddingBottom: 16 + insets.bottom }]}
        >
          {capsules.map((capsule) => (
            <View
              key={capsule.id}
              ref={(node) => {
                if (node) cardRefs.current.set(capsule.id, node)
                else cardRefs.current.delete(capsule.id)
              }}
              onLayout={(event) => {
                cardOffsets.current.set(capsule.id, event.nativeEvent.layout.y)
                focusCapsule(capsule.id)
              }}
              // D6: only the asked-for card takes focus, so it alone joins the tab order.
              focusable={focusTargetRef.current === capsule.id}
              style={[styles.card, themed.card]}
              testID={`capsule-card-${capsule.id}`}
            >
              <View style={styles.cardHeader}>
                <Text
                  ref={(node) => {
                    if (node) titleRefs.current.set(capsule.id, node)
                    else titleRefs.current.delete(capsule.id)
                  }}
                  style={[styles.cardTitle, themed.text]}
                >
                  {capsule.name}
                </Text>
                <Pressable
                  onPress={() => void handleToggleFavorite(capsule)}
                  accessibilityRole="button"
                  // ARIA allows aria-selected only on option/tab/row/gridcell/treeitem,
                  // so the web side uses aria-pressed.
                  accessibilityState={{ selected: capsule.isFavorite }}
                  aria-pressed={capsule.isFavorite}
                  accessibilityLabel={`${t('wardrobe.capsules.favoriteLabel')}: ${capsule.name}`}
                  style={styles.iconButton}
                  testID={`favorite-button-${capsule.id}`}
                >
                  <Text style={[styles.iconText, themed.text]}>
                    {capsule.isFavorite ? '★' : '☆'}
                  </Text>
                </Pressable>
              </View>

              {capsule.description ? (
                <Text style={[styles.cardBody, themed.mutedText]}>
                  {capsule.description}
                </Text>
              ) : null}

              <Text style={[styles.cardMeta, themed.mutedText]}>
                {t('wardrobe.capsules.garmentCount', { count: capsule.garments.length })}{' '}
                ·{' '}
                {capsule.availabilityStatus === 'ready'
                  ? t('wardrobe.capsules.status.ready')
                  : t('wardrobe.capsules.status.needsRepair')}
              </Text>

              {capsule.unavailableGarmentCount > 0 && (
                <Text
                  style={[styles.repairText, themed.repairText]}
                  testID={`capsule-unavailable-count-${capsule.id}`}
                >
                  {capsule.unavailableGarmentCount === 1
                    ? t('wardrobe.capsules.unavailableCount', {
                        count: capsule.unavailableGarmentCount,
                      })
                    : t('wardrobe.capsules.unavailableCount', {
                        count: capsule.unavailableGarmentCount,
                      })}
                </Text>
              )}

              <View style={styles.cardActions}>
                <Pressable
                  onPress={() => {
                    setEditingCapsule(capsule)
                    setIsBuilderOpen(true)
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('wardrobe.capsules.edit')}: ${capsule.name}`}
                  style={[styles.secondaryButton, themed.secondaryButton]}
                  testID={`edit-capsule-button-${capsule.id}`}
                >
                  <Text style={[styles.secondaryButtonText, themed.text]}>
                    {t('wardrobe.capsules.edit')}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => confirmDelete(capsule)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('wardrobe.capsules.delete')}: ${capsule.name}`}
                  style={[styles.destructiveButton, themed.destructiveButton]}
                  testID={`delete-capsule-button-${capsule.id}`}
                >
                  <Text style={[styles.destructiveButtonText, themed.errorText]}>
                    {t('wardrobe.capsules.delete')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))}

          {hiddenCount > 0 && (
            <Text
              style={[styles.truncation, themed.mutedText]}
              testID="capsule-truncation-notice"
            >
              {t('wardrobe.capsules.truncation', { shown: capsules.length, total })}
            </Text>
          )}
        </ScrollView>
      )}

      <MobileCapsuleBuilderModal
        visible={isBuilderOpen}
        onClose={() => setIsBuilderOpen(false)}
        onSave={handleSave}
        availableGarments={garments}
        initialCapsule={editingCapsule}
        invokingNodeHandle={createNodeHandle}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  visuallyHidden: { height: 0, opacity: 0, width: 0 },
  toolbar: { flexDirection: 'row', gap: 12, padding: 16 },
  searchInput: {
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 8,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: 16,
  },
  primaryButtonText: { fontWeight: '600' },
  filterScroller: { flexGrow: 0 },
  filterRow: { gap: 8, paddingBottom: 8, paddingHorizontal: 16 },
  filterChip: {
    alignItems: 'center',
    borderRadius: 9999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
  },
  filterText: { fontSize: 14, textTransform: 'capitalize' },
  errorBox: { margin: 16, padding: 12 },
  errorText: { fontSize: 14 },
  loader: { marginTop: 40 },
  emptyState: { alignItems: 'center', marginTop: 48, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptyBody: { marginTop: 4, textAlign: 'center' },
  list: { gap: 12, padding: 16 },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '600' },
  cardBody: { fontSize: 14 },
  cardMeta: { fontSize: 12 },
  repairText: { fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  // Story CC-7.9 D3: a favorite is a selected state, so the star is `ink`, never gold.
  iconText: { fontSize: 20 },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
  },
  secondaryButtonText: { fontSize: 14 },
  destructiveButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
  },
  destructiveButtonText: { fontSize: 14 },
  truncation: { fontSize: 12, textAlign: 'center' },
})

/** The OS light/dark colors for the layout above. */
const useThemedStyles = createSchemeStyles((colors) => ({
  screen: { backgroundColor: colors.page },
  text: { color: colors.ink },
  mutedText: { color: colors.inkMuted },
  field: { borderColor: colors.lineStrong, color: colors.ink },
  primaryButton: { backgroundColor: colors.inverse },
  primaryButtonText: { color: colors.onInverse },
  filterChip: { borderColor: colors.lineStrong },
  filterChipSelected: {
    backgroundColor: colors.inverse,
    borderColor: colors.inverse,
  },
  filterText: { color: colors.ink },
  filterTextSelected: { color: colors.onInverse },
  errorBox: { backgroundColor: colors.dangerSurface },
  errorText: { color: colors.dangerInk },
  card: { backgroundColor: colors.card, borderColor: colors.line },
  secondaryButton: { borderColor: colors.lineStrong },
  destructiveButton: { borderColor: colors.dangerLine },
  repairText: { color: colors.noticeInk },
}))
