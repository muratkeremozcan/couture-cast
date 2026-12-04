import type { SavedCommunityText } from '@/components/community/community-post-text-editor'
// Story 6.7 mobile destination owner: intent copy, outcomes and the focused notice in `apps/mobile/src/features/community/community-screen.tsx`, with handled-request retirement in `apps/mobile/src/features/community/use-community-spotlight.ts`
// Step 58 step 7 owner: searchable owner anchor
import { useAndroidSpotlightDetailPresentation } from '@/components/android-spotlight-detail-presentation'
import {
  ScreenShareCardComposer,
  useAndroidPresentationRoot,
  useShareCardPresentationOpener,
} from '@/components/android-share-card-presentation'
import { focusShareCardElement, shareCardHeadingNode } from '@/src/lib/share-card-focus'
import {
  reopenDetailShareCardPresentation,
  retireShareCardPresentation,
  shareCardPresentationSnapshot,
} from '@/src/lib/share-card-presentation'
import { ShareCardSourceAccess } from '@/src/lib/share-card-source-access'
import {
  type ShareCardSource,
  abortError,
  ResponseError,
  withRequestDeadline,
  CommunityCommentsState,
  CommunityReactionState,
  CommunitySyncState,
  CommunityRequestSuperseded,
  CommunityVerification,
} from '@couture/api-client'
import { onLocationsChanged } from '@/src/lib/locations'
import { resolveMobileApiBaseUrl } from '@/src/lib/api-client'
import {
  resolveMobileAccessToken,
  mobileApplicationUserId,
  subscribeMobileApplicationUser,
} from '@/src/lib/mobile-auth'
import { CommunityCommentsSheet } from '@/components/community/community-comments-sheet'
import { CommunityBannedNotice } from './community-banned-notice'
import { useCommunityScrollRestore } from './use-community-scroll-restore'
import { CommunityCommentDrafts } from './community-comment-drafts'
import { CommunityExampleInspiration } from './community-example-inspiration'
import {
  communityCommentsSessionFromMobile,
  communitySyncFromMobile,
  communityCommentsRootsFromMobile,
  communityCommentsRepliesFromMobile,
  communityCommentsSubmissionsFromMobile,
  communityCommentsCreateFromMobile,
  communityCommentsDeleteFromMobile,
  communityCommentsReportFromMobile,
  CommunityRequestError,
  communityFailureReason,
  communityPhotoTargetDenial,
  isCommunityFeedReadDenied,
  generateIdempotencyKey,
  setCommunityReactionFromMobile,
  communitySanctionOf,
  getCommunityFeedFromMobile,
  getCommunityPostFromMobile,
  recordCommunityCardOpenedFromMobile,
  recordCommunitySpotlightOpenedFromMobile,
  reportCommunityPostFromMobile,
  withdrawCommunityPostFromMobile,
} from '@/src/lib/community'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
  type ComponentRef,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  AccessibilityInfo,
  AppState,
  FlatList,
  type Image,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import {
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from 'expo-router'
import {
  appendedCommunityPhoto,
  communityFeedClimate,
  hasDeepLinkIntent,
  isPublishedCommunityPhoto,
  mergeCommunityLooks,
  parseDeepLink,
  selectCommunityPhoto,
  space,
} from '@couture/utils'
import {
  type CommunityBannedError,
  CommunityPostTextLedger,
  communityModerationReasonCategories,
  reconcileCommunityPostText,
  type CommunityReactionSummary,
  type ClimateBand,
  type CommunityAuthorPostState,
  type CommunityBandUnresolvedReason,
  type CommunityExperimentVariant,
  type CommunitySponsoredFeedItem as CommunityFeedItem,
  type CommunityFeedMode,
  type CommunityReactionSpotlightItem,
  type CommunityReportReason,
  type EmbeddedCommunityChallenge,
} from '@couture/api-client/contracts/http'
import { InfoBanner } from '@/components/info-banner'
import { useMobileAnalytics } from '@/src/analytics/mobile-analytics'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { observeAccessibilityFocus } from '@/modules/accessibility-focus'
import { useEdgeToEdgeModalOpen } from '@/components/edge-to-edge-modal'
import { useHeroPalette } from '@/components/hero/hero-theme'
import { TAB_BODY_INSET } from '@/src/theme/tokens'
import { CommunityFilterChips } from '@/components/community/community-filter-chips'
import { CommunityChallengeBanner } from '@/components/community/community-challenge-banner'
import { CommunityCard } from '@/components/community/community-card'
import { CommunityReportModal } from '@/components/community/community-report-modal'
import { CommunitySpotlightDetail } from '@/components/community/community-spotlight-detail'
import { SponsoredCtaImpressions } from '@/src/features/community/sponsored-cta-impressions'
import { LiveCommunitySponsorships } from '@/src/features/community/live-sponsorships'
import { LiveFontMountMarker } from '@/components/live-font-mount-marker'
import { ScreenGate } from '@/src/components/screen-gate'
import { useStatusBar } from '@/components/save-feedback'
import {
  useCommunitySpotlight,
  type CommunitySpotlightView,
  type SpotlightStatus,
} from '@/src/features/community/use-community-spotlight'
import {
  CommunityPostSheet,
  communityErrorTranslation,
  useResolvedCommunityLocale,
} from '@/components/community/community-post-sheet'

// Story CC-7.9 D3: New post is the screen's one main action, so it alone is `primary` (gold).
// Retry and the empty state's Share are neutral outline buttons, the new-looks pill is
// `inverse`, pull-to-refresh spins in `ink`, and an action error is the danger panel.

const FEED_PAGE_SIZE = 12
/**
 * Least time left in which a notification target attempt may start: one bearer read, one
 * request and its answer. Below it the attempt would leave after the 10 s operation bound.
 */
const MINIMUM_TARGET_ATTEMPT_MS = 250
/** Story 6.7: how long a teaser focus intent waits for a loading spotlight module. */
export const SPOTLIGHT_FOCUS_WAIT_MS = 10_000

/** Story 6.7: a Home teaser activation, copied out of the route params once per token. */
interface SpotlightFocusIntent {
  cardId: string
  focusToken: string
  receivedAt: number
}

type SpotlightNoticeKey =
  | 'community.spotlight.targetUnavailable'
  | 'community.spotlight.destinationUnavailable'

/** The four terminal states the `community.removed.*` tree explains. */
const EXPLAINED_AUTHOR_STATES = new Set([
  'flagged',
  'review_failed',
  'withdrawn',
  'consent_suspended',
])

function notificationFailureIsRetryable(error: unknown) {
  if (
    error instanceof CommunityRequestError &&
    ['signed_out', 'age_gate', 'not_found', 'disabled'].includes(error.reason)
  )
    return false
  const status =
    error instanceof CommunityRequestError
      ? error.httpStatus
      : error instanceof ResponseError
        ? error.response.status
        : undefined
  return status === undefined || status === 408 || status === 429 || status >= 500
}

export type FeedState = 'loading' | 'ready' | 'error'

function isInitialFeedRequest(cursor: string | undefined, refresh: boolean): boolean {
  return cursor === undefined && !refresh
}

/**
 * What the author reads about a held post. A stable pipeline code such as
 * `text_policy_match` becomes localized copy that says what to change; only a
 * moderator's free-text takedown reason is shown as written. Mirrors the web
 * author-states section, which reads the same shared category map.
 */
function moderationReasonText(
  reason: string,
  t: ReturnType<typeof useTranslation>['t']
): string {
  const categories = communityModerationReasonCategories(reason)
  if (categories === null) {
    return t('community.status.reason', { reason })
  }
  return categories
    .map((category) => t(`community.moderationReason.${category}`))
    .join(' ')
}

/**
 * R48: the open post outlives a blur, and access can return while another tab is on
 * screen. The comments sheet mounts, and gives back composer focus, only while verified
 * content shows on a focused Community screen.
 */
function sheetPostId(
  postId: string | null,
  available: boolean,
  focused: boolean
): string | null {
  return available && focused ? postId : null
}

/** Story CC-7.11 D16: the Community top bar's New post action, the screen's one primary. */
function CommunityNewPostButton({
  buttonRef,
  onPress,
}: {
  buttonRef: RefObject<ComponentRef<typeof View> | null>
  onPress: () => void
}) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  return (
    <View style={styles.topBarAction}>
      <TouchableOpacity
        ref={buttonRef}
        testID="community-new-post-button"
        style={[styles.primaryButton, { backgroundColor: palette.primary }]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t('community.calm.post')}
      >
        <Text
          style={[styles.primaryButtonText, { color: palette.onPrimary }]}
          testID="community-new-post-label"
        >
          {t('community.calm.post')}
        </Text>
      </TouchableOpacity>
    </View>
  )
}

function isRankedLook(post: CommunityFeedItem): post is CommunityReactionSpotlightItem {
  return 'rank' in post
}

/** Story CC-7.11 P5: the test id of Community's first own content, on the block that leads. */
function firstContentId(leads: boolean): string | undefined {
  return leads ? 'community-first-content' : undefined
}

function spotlightDetailForVisit<T>(
  item: T | null,
  available: boolean,
  currentVisit: boolean
) {
  return available && currentVisit ? item : null
}

/** Story CC-7.11 D12: the open feed detail's post as the feed holds it now, or null once gone. */
function liveFeedPost(
  shown: CommunityFeedItem | null,
  items: readonly CommunityFeedItem[],
  deepLinkPost: CommunityFeedItem | null
): CommunityFeedItem | null {
  if (!shown) return null
  const listed = items.find((post) => post.id === shown.id)
  if (listed) return listed
  return deepLinkPost?.id === shown.id ? deepLinkPost : null
}

type CommunityActionError = { error: unknown; fallbackKey: string }

/**
 * A feed read that failed after the first page spoke up beside the feed
 * (`community.error.load`). A later read that answers, a pull or a realtime rebuild, makes that
 * message stale, so it goes; an unrelated action's failure (a withdraw, a report) stays.
 */
function withoutStaleLoadError(
  current: CommunityActionError | null
): CommunityActionError | null {
  return current?.fallbackKey === 'community.error.load' ? null : current
}

// The screen owns the feed, member lifecycle and the existing action layers.
// eslint-disable-next-line complexity
export function CommunityScreen() {
  const { t, i18n } = useTranslation()
  const palette = useHeroPalette()
  const locale = useResolvedCommunityLocale(i18n.language)
  const analytics = useMobileAnalytics()
  const { source, type, cardId, commentId, parentId, expiresAt, focus, focusToken } =
    useLocalSearchParams()
  const router = useRouter()
  const targetRef = useRef<ComponentRef<typeof View>>(null)
  const climateTriggerRef = useRef<ComponentRef<typeof View>>(null)
  type CommentTarget = {
    commentId: string
    parentId: string | null
    pageCursor: string | null
    parentPageCursor: string | null
  }
  const pendingNotificationFocus = useRef<{
    postId: string
    intent: number
    scope: string
    comment?: CommentTarget
  } | null>(null)
  const [notificationFocusSerial, setNotificationFocusSerial] = useState(0)
  const newPostButtonRef = useRef<ComponentRef<typeof View>>(null)
  const cardRefs = useRef(new Map<string, ComponentRef<typeof View>>())
  const [deepLinkPost, setDeepLinkPost] = useState<CommunityFeedItem | null>(null)
  const [notificationPhotoId, setNotificationPhotoId] = useState<string | null>(null)
  const [commentTarget, setCommentTarget] = useState<CommentTarget>()
  const [isInvalidDeepLink, setIsInvalidDeepLink] = useState(false)
  // Story 6.7: the teaser focus intent and the notice that reports an outcome
  // other than the entry itself. The serial re-focuses a repeated notice.
  const [teaserTarget, setTeaserTarget] = useState<string | null>(null)
  const [dismissedChallenges, setDismissedChallenges] = useState<Set<string>>(new Set())
  const [spotlightIntent, setSpotlightIntent] = useState<SpotlightFocusIntent | null>(
    null
  )
  const seenFocusTokensRef = useRef(new Set<string>())
  const [spotlightNotice, setSpotlightNotice] = useState<{
    key: SpotlightNoticeKey
    serial: number
  } | null>(null)
  const spotlightNoticeSerialRef = useRef(0)
  const noticeRef = useRef<ComponentRef<typeof View>>(null)

  // Feed state
  const [mode, setMode] = useState<CommunityFeedMode>('auto')
  const rollbackMode = useRef<CommunityFeedMode | null>(null)
  const modeRef = useRef(mode)
  modeRef.current = mode
  /**
   * The mode the SERVER served, which is not always the one that was requested:
   * the beta experiment resolves a request for `auto` to whichever arm the viewer
   * is assigned. The chip strip and the feed heading read this, so the `all` arm
   * no longer sees the `auto` chip pressed and labelled "Your climate: ..." over a
   * feed carrying every region. Requests keep using `mode`; the server binds the
   * cursor to the effective mode either way.
   */
  const [servedMode, setServedMode] = useState<CommunityFeedMode>('auto')
  const [experimentVariant, setExperimentVariant] =
    useState<CommunityExperimentVariant | null>(null)
  const shareCardInvoker = useRef<{
    node: (() => number | null) | null
    member: string | null
    resumeDetail?: () => boolean
    access?: ShareCardSourceAccess
    postId?: string
  }>({
    node: null,
    member: null,
  })
  const updateShareCardAccess = useCallback(
    (
      available: boolean,
      removedPost?: string,
      transition: 'regular' | 'inactive' | 'denied' = 'regular'
    ) => {
      const member = mobileApplicationUserId()
      const local = shareCardInvoker.current
      const android = shareCardPresentationSnapshot().draft
      const apply = (
        access: ShareCardSourceAccess | undefined,
        postId: string | undefined
      ) => {
        if (removedPost !== undefined) {
          if (postId === removedPost) access?.retire()
        } else if (transition === 'denied') {
          access?.retire()
        } else if (transition === 'inactive') {
          access?.suspendAfterInactive()
        } else {
          access?.update(available)
        }
      }
      if (local.member === member) apply(local.access, local.postId)
      if (
        android?.open &&
        android.member === member &&
        android.source.kind === 'community_post'
      )
        apply(android.sourceAccess, android.source.postId)
    },
    []
  )
  const [realtimeAvailable, setCommunityAvailable] = useState(true)
  const [feedReadDenied, setFeedReadDeniedState] = useState(false)
  const feedReadDeniedRef = useRef(false)
  const setFeedReadDenied = useCallback(
    (denied: boolean) => {
      if (denied) updateShareCardAccess(false, undefined, 'denied')
      feedReadDeniedRef.current = denied
      setFeedReadDeniedState(denied)
    },
    [updateShareCardAccess]
  )
  // Story 6.11: everything that follows availability closes with a ban.
  const [bannedSanction, setBannedSanctionState] = useState<
    CommunityBannedError['sanction'] | null
  >(null)
  const setBannedSanction = useCallback(
    (sanction: CommunityBannedError['sanction'] | null) => {
      if (sanction) updateShareCardAccess(false, undefined, 'denied')
      setBannedSanctionState(sanction)
    },
    [updateShareCardAccess]
  )
  const bannedRef = useRef(false)
  // A denial stops the sync for good, so an authorized read has to start a new one.
  const syncDeniedRef = useRef(false)
  const realtimeHealthy = useRef(false)
  const [syncEpoch, setSyncEpoch] = useState(0)
  const communityAvailable = realtimeAvailable && !bannedSanction && !feedReadDenied
  // Undefined until the first identity resolution, so the spotlight can tell a
  // later sign-in apart from the first one.
  const [sessionScope, setSessionScope] = useState<string | null | undefined>(undefined)
  const sessionScopeRef = useRef<string | null | undefined>(undefined)
  const actionGenerationRef = useRef(0)
  const actionControllerRef = useRef<AbortController | null>(null)
  const [newLooks, setNewLooks] = useState<CommunityFeedItem[]>([])
  const newLooksRef = useRef(newLooks)
  newLooksRef.current = newLooks
  // Advances whenever the feed's scope (filter or session) changes. Buffered looks and an
  // insertion under way belong to the scope they started in.
  const feedScopeRef = useRef(0)
  const [isInsertingLooks, setIsInsertingLooks] = useState(false)

  const [items, setItems] = useState<CommunityFeedItem[]>([])
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null)
  const activePhotoRef = useRef<string | null>(null)
  const photoNavigation = useRef(0)
  const previousPhotoRows = useRef<CommunityFeedItem[]>([])
  const selectPhoto = useCallback((id: string | null) => {
    activePhotoRef.current = id
    setActivePhotoId(id)
  }, [])
  const acceptedFeed = useRef<{
    mode: CommunityFeedMode
    climate: ClimateBand | null
  } | null>(null)
  const [spotlightOpen, setSpotlightOpen] = useState(false)
  const spotlightEntryRef = useRef<ComponentRef<typeof View>>(null)
  const spotlightHeadingRef = useRef<ComponentRef<typeof Text>>(null)
  const pendingSpotlightHeading = useRef(false)
  const returningToLatest = useRef(false)
  const latestScroll = useRef(0)
  const scrollOffset = useRef(0)
  const activeCardRef = useRef<ComponentRef<typeof View>>(null)
  const emptyFeedTitle = useRef<ComponentRef<typeof Text>>(null)
  const previousPhotoControl = useRef<ComponentRef<typeof View>>(null)
  const nextPhotoControl = useRef<ComponentRef<typeof View>>(null)
  const photoBrowserFocus = useRef<'card' | 'control' | null>(null)
  const newLooksPill = useRef<ComponentRef<typeof View>>(null)
  const newLooksPillFocused = useRef(false)
  const newLooksFocus = useRef<{ id: string | null; navigation: number } | null>(null)
  const modalOpen = useEdgeToEdgeModalOpen()
  const modalOpenRef = useRef(modalOpen)
  modalOpenRef.current = modalOpen
  const realtimeDeepLink = useRef(deepLinkPost)
  realtimeDeepLink.current = deepLinkPost
  const realtimeItems = useRef(items)
  realtimeItems.current = items
  const realtimeOpenPost = useRef<string | null>(null)
  // Story 6.6: spotlight copies reconcile through the same reaction owner.
  const spotlightReactionRef = useRef<
    CommunitySpotlightView['applyReactionChange'] | null
  >(null)
  const handleReactionChange = useCallback(
    (postId: string, summary: CommunityReactionSummary | null | undefined) => {
      spotlightReactionRef.current?.(postId, summary)
      const update = (post: CommunityFeedItem | null): CommunityFeedItem | null => {
        if (!post || post.id !== postId) return post
        if (summary === null) return null
        if (summary === undefined) return { ...post, reactions: undefined }
        if (post.status !== 'published') return post
        if (
          post.reactions &&
          (post.reactions.revision > summary.revision ||
            post.reactions.generation > summary.generation)
        )
          return post
        return { ...post, reactions: summary }
      }
      setItems((previous) =>
        previous.flatMap((post) => {
          const next = update(post)
          return next ? [next] : []
        })
      )
      setDeepLinkPost(update)
    },
    []
  )
  const translationRef = useRef(t)
  translationRef.current = t
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null)
  realtimeOpenPost.current = commentsPostId
  // R46: the member's own unsent comments outlive an unverified-access hide.
  const [commentDrafts] = useState(() => new CommunityCommentDrafts())
  const [comments] = useState(
    () =>
      new CommunityCommentsState(
        {
          locate: (input, signal) => communitySyncFromMobile().resolve(input, signal),
          roots: communityCommentsRootsFromMobile,
          replies: communityCommentsRepliesFromMobile,
          submissions: communityCommentsSubmissionsFromMobile,
          create: communityCommentsCreateFromMobile,
          delete: communityCommentsDeleteFromMobile,
          report: communityCommentsReportFromMobile,
        },
        generateIdempotencyKey,
        communityFailureReason,
        (postId) => setCommentsPostId((current) => (current === postId ? null : current))
      )
  )
  const [reactionState] = useState(
    () =>
      new CommunityReactionState({
        mutate: setCommunityReactionFromMobile,
        newId: generateIdempotencyKey,
        failureReason: communityFailureReason,
        onChange: handleReactionChange,
        onAnnounce: (key, success) => {
          AccessibilityInfo.announceForAccessibility(translationRef.current(key))
          if (success)
            void import('expo-haptics')
              .then((haptics) => haptics.selectionAsync())
              .catch(() => undefined)
        },
      })
  )
  useSyncExternalStore(
    reactionState.subscribe,
    reactionState.getVersion,
    reactionState.getVersion
  )
  // Story 6.7b: the latest live sponsorship answer per post, for every copy.
  const [sponsorships] = useState(() => new LiveCommunitySponsorships())
  const [postTextLedger] = useState(() => new CommunityPostTextLedger())
  // Story CC-7.7 D4: a Spotlight refresh that failed over shown cards reports in the root
  // status bar, a floating slot, so the row and the feed below it stay where they are.
  const statusBar = useStatusBar()
  const spotlight = useCommunitySpotlight({
    sessionScope: feedReadDenied ? null : sessionScope,
    reactionState,
    sponsorships,
    postTextLedger,
    onBanned: setBannedSanction,
    visiblePage: (page) => {
      if (!communityAvailable || feedState !== 'ready') return []
      return mergeCommunityLooks(page, [], climate, teaserTarget)
    },
    onRefreshFailed: (retry) => {
      statusBar.showNotice({
        id: 'community-spotlight-refresh-failed',
        message: t('community.spotlight.error'),
        tone: 'error',
        actions: [
          {
            id: 'community-spotlight-refresh-retry',
            kind: 'retry',
            label: t('community.spotlight.retry'),
            onPress: retry,
          },
        ],
      })
    },
  })
  // Every live read (feed page, rebuild, single post, spotlight) applies its
  // sponsorship answers to the copies already on screen.
  useEffect(
    () =>
      sponsorships.subscribe(() => {
        setItems((previous) => sponsorships.applyAll(previous))
        newLooksRef.current = sponsorships.applyAll(newLooksRef.current)
        setNewLooks(newLooksRef.current)
        setDeepLinkPost((item) => (item ? sponsorships.apply(item) : item))
      }),
    [sponsorships]
  )
  spotlightReactionRef.current = spotlight.applyReactionChange
  // Read by the realtime callbacks, which outlive any one render.
  const spotlightRef = useRef(spotlight)
  spotlightRef.current = spotlight

  /**
   * Story 6.7: a teaser intent belongs to the visit that received it. Leaving
   * Community (the Home tab, Android back) retires the intent and any targeted
   * focus not yet carried out, so nothing resolves, announces or moves focus on
   * a screen the member has left. Declared before the intent effects, so their
   * first run already sees this visit as focused. The state re-runs them when
   * focus arrives after an intent the router delivered first; the ref guards
   * their timers and frames.
   */
  const openAndroidShareCard = useShareCardPresentationOpener()
  const androidPresentationRoot = useAndroidPresentationRoot()
  const feedDetailShare = useRef<{
    postId: string
    access: ShareCardSourceAccess
  } | null>(null)
  const [shareCardSource, setShareCardSource] = useState<ShareCardSource | null>(null)
  const [shareCardOpen, setShareCardOpen] = useState(false)
  const [webShareCardVisit, setWebShareCardVisit] = useState(0)
  useEffect(() => {
    setShareCardSource(null)
    setShareCardOpen(false)
    restoringFeedExport.current = false
  }, [sessionScope])
  const openShareCard = (
    postId: string,
    opener: () => number | null,
    resumeDetail?: () => boolean
  ) => {
    if (!communityAvailable) return
    const access = new ShareCardSourceAccess(true)
    if (
      openAndroidShareCard(
        { kind: 'community_post', postId },
        'community',
        opener,
        access
      )
    )
      return access
    shareCardInvoker.current = {
      node: opener,
      member: mobileApplicationUserId(),
      resumeDetail,
      access,
      postId,
    }
    // RN Web's modal portals share a z-index. Append the composer portal
    // after the active detail on each open, then keep it through dismissal.
    if (Platform.OS === 'web') setWebShareCardVisit((visit) => visit + 1)
    setShareCardSource({ kind: 'community_post', postId })
    setShareCardOpen(true)
  }
  const screenFocusedRef = useRef(false)
  const [screenFocused, setScreenFocused] = useState(false)
  useFocusEffect(
    useCallback(() => {
      screenFocusedRef.current = true
      setScreenFocused(true)
      return () => {
        shareCardInvoker.current.access?.retire()
        setShareCardSource(null)
        setShareCardOpen(false)
        screenFocusedRef.current = false
        setScreenFocused(false)
        setSpotlightIntent(null)
        setTeaserTarget(null)
        pendingSpotlightFocus.current = null
        photoNavigation.current++
        setDismissedChallenges(new Set())
        const request = spotlightRef.current.focusRequest
        if (request?.kind === 'targeted')
          spotlightRef.current.acknowledgeFocusRequest(request.serial)
      }
    }, [])
  )
  const retainedSpotlight = useAndroidSpotlightDetailPresentation()
  const [spotlightDetail, setSpotlightDetail] =
    useState<CommunityReactionSpotlightItem | null>(null)
  const spotlightRankRefs = useRef(new Map<string, ComponentRef<typeof View>>())
  const pendingSpotlightFocus = useRef<string | null>(null)
  /** Where focus returns when a report opened from the spotlight closes. */
  const spotlightReturnRef = useRef<ComponentRef<typeof View> | null>(null)
  /** A report or comments action chosen inside the detail, run once it has closed. */
  const pendingSpotlightActionRef = useRef<(() => void) | null>(null)
  // Story CC-7.11 D12: a regular feed card opens the same full-height detail as Spotlight.
  const [feedDetail, setFeedDetail] = useState<CommunityFeedItem | null>(null)
  // Story CC-7.11 D13: each layer's opener, recorded when it opens; EdgeToEdgeModal hands
  // accessibility focus back to it on close.
  const feedDetailOpenerRef = useRef<ComponentRef<typeof View> | null>(null)
  const feedExportButton = useRef<ComponentRef<typeof View>>(null)
  const restoringFeedExport = useRef(false)
  const spotlightDetailOpenerRef = useRef<ComponentRef<typeof View> | null>(null)
  const reportOpenerRef = useRef<ComponentRef<typeof View> | null>(null)
  const postSheetOpenerRef = useRef<ComponentRef<typeof View> | null>(null)
  const highlightedTargetRef = useRef<string | null>(null)
  const detailGenerationRef = useRef(0)
  const notificationIntentRef = useRef(0)
  const realtimeSyncRef = useRef<CommunitySyncState | null>(null)
  const [authorStates, setAuthorStates] = useState<CommunityAuthorPostState[]>([])
  const [nextCursor, setNextCursorState] = useState<string | null>(null)
  // The load-more control and onEndReached can both act on a render whose cursor a page
  // that just landed has already consumed. The ref holds the latest cursor, so a stale
  // handler cannot re-request a page that is already in the feed.
  const nextCursorRef = useRef<string | null>(null)
  const setNextCursor = useCallback((value: string | null) => {
    nextCursorRef.current = value
    setNextCursorState(value)
  }, [])
  const [viewerBand, setViewerBand] = useState<ClimateBand | null>(null)
  const [bandResolved, setBandResolved] = useState(true)
  const [bandUnresolvedReason, setBandUnresolvedReason] =
    useState<CommunityBandUnresolvedReason | null>(null)
  const [activeChallenge, setActiveChallenge] =
    useState<EmbeddedCommunityChallenge | null>(null)
  const [feedState, setFeedState] = useState<FeedState>('loading')
  const [feedError, setFeedError] = useState<unknown>(null)
  const [edgeError, setEdgeError] = useState<unknown>(null)
  const [edgeStalled, setEdgeStalled] = useState(false)
  const visitedCursors = useRef(new Set<string>())
  const [feedReadSerial, setFeedReadSerial] = useState(0)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isLoadingMore, setIsLoadingMoreState] = useState(false)
  // A second Next press can arrive before the disabled state renders.
  // The ref holds the request until it settles or a reset releases it.
  const loadingMoreRef = useRef(false)
  const setIsLoadingMore = useCallback((value: boolean) => {
    loadingMoreRef.current = value
    setIsLoadingMoreState(value)
  }, [])

  // Action state
  const [reportingPost, setReportingPost] = useState<CommunityFeedItem | null>(null)
  const [reportError, setReportError] = useState<unknown>(null)
  const [isSubmittingReport, setIsSubmittingReport] = useState(false)
  const [reportedPostIds, setReportedPostIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [isPostSheetVisible, setIsPostSheetVisible] = useState(false)
  const [challengeOptIn, setChallengeOptIn] = useState(false)
  const [noticeKey, setNoticeKey] = useState<string | null>(null)
  /**
   * A failed action, carrying the copy to fall back to when the failure cannot be
   * classified. Without the key travelling alongside the error, every unclassified
   * action failure borrowed the withdraw string, so a next page that 500'd told the
   * reader "We could not withdraw this look. It is still in the feed."
   */
  const [actionError, setActionError] = useState<CommunityActionError | null>(null)

  useEffect(() => {
    highlightedTargetRef.current = null
    pendingNotificationFocus.current = null
    setNotificationPhotoId(null)
    if (!sessionScope) return
    // Story 6.7: an in-app spotlight focus intent is resolved by its own effect
    // and never reaches the notification path or its invalid-link banner.
    if (source === 'app' && (focus !== undefined || focusToken !== undefined)) return
    const rawParams = { source, type, cardId, commentId, parentId, expiresAt }
    const fail = (_reason: string) => {
      setIsInvalidDeepLink(true)
      analytics.capture('deep_link_invalid', {
        rawUrl: 'community-notification',
        reason: 'target_unavailable',
        surface: 'mobile',
      })
    }
    if (!hasDeepLinkIntent(rawParams)) {
      return
    }

    const parsed = parseDeepLink(rawParams)
    if (
      !parsed.valid ||
      parsed.payload?.source !== 'notification' ||
      parsed.payload.type !== 'community' ||
      !parsed.payload.cardId
    ) {
      fail(parsed.errorReason ?? 'Invalid community deep link parameters')
      return
    }

    const payload = parsed.payload
    const targetPostId = parsed.payload.cardId
    highlightedTargetRef.current = targetPostId
    const intent = notificationIntentRef.current
    let detailGeneration = ++detailGenerationRef.current
    const readTicket = reactionState.beginRead()
    let active = true
    const controller = new AbortController()
    const operationTimer = setTimeout(() => controller.abort(), 10_000)
    /*
     * Resolved against the community API rather than assembled from the
     * notification's own payload. The synthetic card carried no image, no alt
     * text and no moderation controls, and it could only ever find a post whose
     * `lookbook:new` event was still inside the event-poll window, so a link to
     * anything older failed for a post that was still on the feed. The API is
     * also the only thing that knows whether THIS viewer may see the post: it
     * answers 404 for everything they may not.
     */
    const deadline = performance.now() + 10_000
    // The bearer is read first, so the admission check sees the time it took: an attempt
    // that can no longer dispatch and answer inside the 10 s bound is never started.
    // A live read: stamped as it starts, so an answer that lands after a newer
    // read of the same post cannot overwrite it.
    const readTargetPost = (timeout: number, token: string) => {
      const stamp = sponsorships.begin()
      return getCommunityPostFromMobile(
        targetPostId,
        controller.signal,
        timeout,
        token
      ).then((post) => {
        sponsorships.record([post], stamp)
        return post
      })
    }
    const requestTarget = async () => {
      const token = (await resolveMobileAccessToken()) ?? ''
      const remaining = deadline - performance.now()
      if (remaining < MINIMUM_TARGET_ATTEMPT_MS) throw new CommunityRequestSuperseded()
      const timeout = Math.min(2000, Math.floor(remaining))
      const textStamp = postTextLedger.begin()
      const target = payload.commentId
        ? await withRequestDeadline(timeout, [controller.signal], (signal) =>
            communitySyncFromMobile(token).resolve(
              {
                targets: [
                  {
                    key: 'notification',
                    postId: targetPostId,
                    ...(payload.commentId ? { commentId: payload.commentId } : {}),
                    ...(payload.parentId ? { parentId: payload.parentId } : {}),
                  },
                ],
              },
              signal
            )
          ).then((result) => result.targets[0])
        : await readTargetPost(timeout, token).then((post) => ({
            status: 'available' as const,
            post,
            comment: null,
            parent: null,
            pageCursor: null,
            parentPageCursor: null,
          }))
      return { target, textStamp }
    }
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const targetRequest = async () => {
      do {
        detailGeneration = detailGenerationRef.current
        try {
          const attempt = await requestTarget()
          if (
            !active ||
            intent !== notificationIntentRef.current ||
            detailGeneration === detailGenerationRef.current
          )
            return attempt
        } catch (error) {
          // A member who acts on the feed meanwhile (opens the card's comments) still gets the
          // highlight from a read that lands later, so a retryable failure keeps retrying inside
          // the deadline after the intent moved on too; only the focus waits on the intent.
          if (
            !notificationFailureIsRetryable(error) ||
            controller.signal.aborted ||
            !active
          )
            throw error
          await new Promise<void>((resolve) => {
            retryTimer = setTimeout(
              resolve,
              Math.min(250, Math.max(0, deadline - performance.now()))
            )
          })
        }
      } while (
        active &&
        !controller.signal.aborted &&
        deadline - performance.now() >= MINIMUM_TARGET_ATTEMPT_MS
      )
      throw new CommunityRequestSuperseded()
    }
    let abortOperation: () => void = () => undefined
    const aborted = new Promise<never>((_resolve, reject) => {
      abortOperation = () => reject(abortError('Target verification is unavailable.'))
      controller.signal.addEventListener('abort', abortOperation, { once: true })
    })
    const reportHandled = () => {
      if (intent === notificationIntentRef.current)
        analytics.capture('deep_link_handled', {
          source: 'notification',
          type: 'community',
          surface: 'mobile',
        })
    }
    /** The target post is gone for this viewer: every copy and its state leave. */
    const forgetTarget = () => {
      if (realtimeOpenPost.current === targetPostId) realtimeOpenPost.current = null
      if (realtimeDeepLink.current?.id === targetPostId) realtimeDeepLink.current = null
      newLooksRef.current = newLooksRef.current.filter((item) => item.id !== targetPostId)
      setNewLooks(newLooksRef.current)
      postTextLedger.evict(targetPostId)
      reactionState.evict(targetPostId)
      comments.evict(targetPostId)
    }
    void Promise.race([targetRequest(), aborted])
      .then(({ target, textStamp }) => {
        if (!active || detailGeneration !== detailGenerationRef.current) return
        if (!target || target.status === 'unavailable') {
          if (target?.status === 'unavailable') forgetTarget()
          setDeepLinkPost(null)
          if (intent === notificationIntentRef.current) setIsInvalidDeepLink(true)
          return
        }
        // A comment target resolves through the sync route, which carries no
        // sponsorship answer; the latest live one applies.
        const post = reactionState.read(target.post, readTicket)
        setDeepLinkPost((current) =>
          post
            ? postTextLedger.reconcile(sponsorships.apply(post), textStamp, current)
            : post
        )
        if (!post) return
        if (isPublishedCommunityPhoto(post)) {
          setItems((current) =>
            current.map((row) =>
              row.id === post.id
                ? postTextLedger.reconcile(sponsorships.apply(post), textStamp, row)
                : row
            )
          )
        }
        setIsInvalidDeepLink(false)
        reportHandled()
        setNoticeKey((previous) =>
          previous === 'community.realtime.unavailable' ? null : previous
        )
        if (intent !== notificationIntentRef.current) return
        if (!isPublishedCommunityPhoto(post)) {
          feedDetailOpenerRef.current = null
          setFeedDetail(post)
          return
        }
        setNotificationPhotoId(post.id)
        const focus = target.comment ?? target.parent
        const comment = focus
          ? {
              commentId: focus.id,
              parentId: target.comment?.parentId ?? null,
              pageCursor: target.comment ? target.pageCursor : target.parentPageCursor,
              parentPageCursor: target.parentPageCursor,
            }
          : undefined
        pendingNotificationFocus.current = {
          postId: post.id,
          intent,
          scope: sessionScope,
          comment,
        }
        setNotificationFocusSerial((serial) => serial + 1)
      })
      .catch((error: unknown) => {
        if (!active || detailGeneration !== detailGenerationRef.current) {
          return
        }
        setDeepLinkPost(null)
        if (communityFailureReason(error) === 'not_found' && payload?.cardId) {
          reactionState.evict(targetPostId)
          comments.evict(targetPostId)
        }
        if (intent !== notificationIntentRef.current) return
        if (notificationFailureIsRetryable(error)) {
          setIsInvalidDeepLink(false)
          setNoticeKey('community.realtime.unavailable')
          return
        }
        fail(
          communityFailureReason(error) === 'not_found'
            ? 'Community card target was not found'
            : 'Community card target could not be loaded'
        )
      })
      .finally(() => {
        clearTimeout(operationTimer)
        clearTimeout(retryTimer)
        controller.signal.removeEventListener('abort', abortOperation)
      })
    return () => {
      active = false
      clearTimeout(operationTimer)
      controller.abort()
    }
  }, [
    source,
    type,
    sessionScope,
    cardId,
    commentId,
    parentId,
    expiresAt,
    focus,
    focusToken,
    analytics,
    postTextLedger,
    reactionState,
    comments,
  ])

  /**
   * Story 6.7: the first sight of a new token copies the intent into screen
   * state, then the spotlight params clear. Clearing never cancels the copy,
   * and a token already seen moves no focus.
   */
  useEffect(() => {
    if (source !== 'app' || (focus === undefined && focusToken === undefined)) return
    const parsed = parseDeepLink({ source, type, cardId, focus, focusToken })
    const payload = parsed.valid ? parsed.payload : undefined
    if (
      payload?.focus === 'spotlight' &&
      payload.cardId &&
      payload.focusToken &&
      !seenFocusTokensRef.current.has(payload.focusToken)
    ) {
      seenFocusTokensRef.current.add(payload.focusToken)
      setSpotlightNotice(null)
      setSpotlightIntent({
        cardId: payload.cardId,
        focusToken: payload.focusToken,
        receivedAt: Date.now(),
      })
    }
    router.setParams({
      source: undefined,
      type: undefined,
      cardId: undefined,
      focus: undefined,
      focusToken: undefined,
    })
  }, [source, type, cardId, focus, focusToken, router])

  const focusNode = useCallback(
    (node: ComponentRef<typeof View> | null, isCurrent?: () => boolean) => {
      if (!node) return
      requestAnimationFrame(() => {
        if (isCurrent && !isCurrent()) return
        if (Platform.OS === 'web') {
          ;(node as unknown as { focus?: () => void }).focus?.()
          return
        }
        const handle = safeFindNodeHandle(node)
        if (handle) {
          AccessibilityInfo.setAccessibilityFocus(handle)
        }
      })
    },
    []
  )

  /**
   * One in-flight feed request at a time, guarded twice: the `AbortController`
   * cancels the transport, and the generation counter drops any response that
   * outlived the filter it was issued for. Without both, rapidly changing chips
   * let a late response overwrite the current one.
   */
  const requestGenerationRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  /** Server-rejected cursors restart the page even if an earlier render still carries one. */
  const rejectedCursorsRef = useRef(new Set<string>())

  const revalidateHighlighted = useCallback(
    async (
      target: string | null,
      readTicket: number,
      signal: AbortSignal,
      generation: number
    ) => {
      if (!target) return
      const detailGeneration = ++detailGenerationRef.current
      const isCurrent = () =>
        generation === requestGenerationRef.current &&
        detailGeneration === detailGenerationRef.current
      try {
        const stamp = sponsorships.begin()
        const textStamp = postTextLedger.begin()
        const post = await getCommunityPostFromMobile(target, signal)
        if (isCurrent()) sponsorships.record([post], stamp)
        if (isCurrent()) {
          const read = reactionState.read(post, readTicket)
          // Normalized as the state commits, so a newer answer recorded in the
          // meantime wins over this response's own block.
          setDeepLinkPost((current) =>
            read
              ? postTextLedger.reconcile(sponsorships.apply(read), textStamp, current)
              : read
          )
        }
      } catch (error: unknown) {
        if (isCurrent() && communityFailureReason(error) === 'not_found') {
          postTextLedger.evict(target)
          reactionState.evict(target)
          comments.evict(target)
          setIsInvalidDeepLink(true)
        }
      }
    },
    [postTextLedger, reactionState]
  )

  const reportFeedFailure = useCallback(
    (error: unknown, isFirstPage: boolean) => {
      const sanction = communitySanctionOf(error)
      const denied = isCommunityFeedReadDenied(error)
      if (denied) {
        requestGenerationRef.current++
        detailGenerationRef.current++
        notificationIntentRef.current++
        actionGenerationRef.current++
        controllerRef.current?.abort()
        actionControllerRef.current?.abort()
        pendingNotificationFocus.current = null
        highlightedTargetRef.current = null
        setNotificationPhotoId(null)
        realtimeDeepLink.current = null
        realtimeOpenPost.current = null
        newLooksRef.current = []
        setNewLooks([])
        setAuthorStates([])
        setActiveChallenge(null)
        setViewerBand(null)
        setBandResolved(true)
        setBandUnresolvedReason(null)
        setNoticeKey(null)
        setIsRefreshing(false)
        setIsLoadingMore(false)
        setEdgeError(null)
        setEdgeStalled(false)
        setReportingPost(null)
        setIsSubmittingReport(false)
        pendingSpotlightActionRef.current = null
        setIsPostSheetVisible(false)
        setCommentTarget(undefined)
        setFeedReadDenied(true)
        realtimeItems.current = []
        acceptedFeed.current = null
        previousPhotoRows.current = []
        photoNavigation.current++
        setItems([])
        selectPhoto(null)
        setNextCursor(null)
        setDeepLinkPost(null)
        setSpotlightOpen(false)
        setFeedDetail(null)
        setSpotlightDetail(null)
        setCommentsPostId(null)
        setShareCardOpen(false)
      }
      if (sanction) {
        setBannedSanction(sanction)
        setFeedError(null)
        setFeedState('ready')
        return
      }
      if (isFirstPage || denied) {
        setFeedError(error)
        setFeedState('error')
      } else {
        setActionError({ error, fallbackKey: 'community.error.load' })
      }
    },
    [selectPhoto, setIsLoadingMore, setNextCursor, setFeedReadDenied, setBannedSanction]
  )

  const announcePhoto = useCallback((post: CommunityFeedItem, atEnd = false) => {
    const t = translationRef.current
    const message = t('community.photoBrowser.announce', {
      title:
        post.title ||
        t('community.card.label', {
          author: post.author.isSelf
            ? t('community.card.authorSelf')
            : post.author.displayName,
        }),
    })
    AccessibilityInfo.announceForAccessibility(
      atEnd ? `${message} ${t('community.photoBrowser.end')}` : message
    )
  }, [])

  const evictPhotos = useCallback(
    (evicted: ReadonlySet<string>) => {
      if (!evicted.size) return
      for (const id of evicted) {
        postTextLedger.evict(id)
        reactionState.evict(id)
        comments.evict(id)
        spotlightRef.current.evict(id)
      }
      realtimeItems.current = realtimeItems.current.filter(
        (post) => !evicted.has(post.id)
      )
      setItems((previous) => previous.filter((post) => !evicted.has(post.id)))

      setDeepLinkPost((post) => (post && evicted.has(post.id) ? null : post))
    },
    [comments, postTextLedger, reactionState]
  )

  /** Revalidate the selected off-page photo and cached rows a disconnected manual refresh cannot trust. */
  const refreshSelectedPhoto = useCallback(
    async (
      page: CommunityFeedItem[],
      mode: CommunityFeedMode,
      signal: AbortSignal | undefined,
      isCurrent: () => boolean,
      options: { realtime?: boolean; verifyCached?: boolean } = {}
    ) => {
      const activeId = activePhotoRef.current
      const pageIds = new Set(page.map((post) => post.id))
      const ids = realtimeItems.current
        .filter(
          (post) =>
            (options.verifyCached || post.id === activeId) && !pageIds.has(post.id)
        )
        .map((post) => post.id)
      if (!ids.length) return page

      const ticket = reactionState.beginRead()
      const refreshed: CommunityFeedItem[] = []
      const evicted = new Set<string>()
      const unverified: string[] = []
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50)
        try {
          const { targets } = await communitySyncFromMobile().resolve(
            { targets: batch.map((id) => ({ key: id, postId: id })) },
            signal
          )
          if (!isCurrent()) return page
          for (const target of targets) {
            const post =
              target.status === 'available'
                ? reactionState.read(target.post, ticket)
                : null
            if (post && isPublishedCommunityPhoto(post)) refreshed.push(post)
            else evicted.add(target.key)
          }
        } catch (error) {
          const denial = await communityPhotoTargetDenial(error, mode, signal)
          if (!isCurrent()) return page
          if (denial?.scope === 'feed') {
            if (options.realtime) {
              reportFeedFailure(denial.error, false)
              throw error
            }
            throw denial.error
          }
          if (denial) batch.forEach((id) => evicted.add(id))
          else unverified.push(...batch)
        }
      }
      for (const id of evicted) updateShareCardAccess(false, id)
      // A transient batch failure protects whichever photo the member is reading now.
      unverified
        .filter((id) => id !== activePhotoRef.current)
        .forEach((id) => evicted.add(id))
      evictPhotos(evicted)
      return [...page, ...refreshed]
    },
    [evictPhotos, reactionState, reportFeedFailure, updateShareCardAccess]
  )

  const loadFeed = useCallback(
    // The same request settles paging, refreshed data, access and detail for this generation.
    // eslint-disable-next-line complexity
    async (
      targetMode: CommunityFeedMode,
      {
        cursor,
        refresh = false,
        verifyCached = false,
        edge,
      }: {
        cursor?: string
        refresh?: boolean
        verifyCached?: boolean
        edge?: {
          anchor: string | null
          navigation: number
          prior: readonly CommunityFeedItem[]
          restart?: boolean
        }
      } = {}
    ): Promise<void> => {
      const readTicket = reactionState.beginRead()
      setEdgeError(null)
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      const generation = requestGenerationRef.current + 1
      requestGenerationRef.current = generation
      const scope = feedScopeRef.current
      const isCurrent = () =>
        !controller.signal.aborted &&
        generation === requestGenerationRef.current &&
        scope === feedScopeRef.current
      const ownsEdge = () =>
        edge &&
        photoNavigation.current === edge.navigation &&
        activePhotoRef.current === edge.anchor
      const previous = realtimeItems.current

      const isFirstPage = isInitialFeedRequest(cursor, refresh)
      if (refresh) {
        setIsRefreshing(true)
      } else if (cursor) {
        setIsLoadingMore(true)
      } else {
        setFeedState('loading')
      }

      let pageCursor =
        edge?.restart || (cursor && rejectedCursorsRef.current.has(cursor))
          ? undefined
          : cursor
      try {
        // Runs at most twice. The retry goes out with no cursor at all, and only a
        // cursor can be rejected as stale, so the loop cannot come round again.
        for (;;) {
          try {
            const stamp = sponsorships.begin()
            const textStamp = postTextLedger.begin()
            const feed = await getCommunityFeedFromMobile({
              mode: targetMode,
              cursor: pageCursor,
              limit: FEED_PAGE_SIZE,
              signal: controller.signal,
            })
            if (!isCurrent()) {
              return
            }
            const isAppend = pageCursor !== undefined
            const restarted = cursor !== undefined && !isAppend
            const nextClimate = communityFeedClimate(
              feed.mode,
              feed.viewerBand,
              feed.bandResolved
            )
            const sameMode = acceptedFeed.current?.mode === targetMode
            const keepDeepLink = sameMode || acceptedFeed.current === null
            const inPlace =
              sameMode &&
              acceptedFeed.current?.climate === nextClimate &&
              previous.length > 0
            const candidates =
              sameMode && !isAppend
                ? await refreshSelectedPhoto(
                    feed.items,
                    targetMode,
                    controller.signal,
                    isCurrent,
                    { verifyCached: verifyCached && !realtimeHealthy.current }
                  )
                : feed.items
            if (!isCurrent()) return
            sponsorships.record(feed.items, stamp)
            const page = candidates.flatMap((post) => {
              const current = reactionState.read(post, readTicket)
              return current &&
                (feed.items.includes(post) ||
                  nextClimate === null ||
                  current.climateBand === nextClimate)
                ? [current]
                : []
            })
            const latest = realtimeItems.current
            const previousById = new Map(latest.map((post) => [post.id, post]))
            const freshById = new Map(page.map((post) => [post.id, post]))
            const updated = latest.map((post) => freshById.get(post.id) ?? post)
            const upstream = page.filter((post) => !previousById.has(post.id))
            const acceptedRows = isAppend
              ? [...updated, ...page]
              : !inPlace
                ? page
                : restarted
                  ? [...page, ...updated]
                  : [...upstream, ...updated]
            const rows = mergeCommunityLooks([], acceptedRows, null, null).map((post) =>
              postTextLedger.reconcile(
                sponsorships.apply(reactionState.current(post)),
                textStamp,
                previousById.get(post.id)
              )
            )
            if (!sameMode) {
              previousPhotoRows.current = []
              selectPhoto(null)
            }
            realtimeItems.current = rows
            setItems(rows)
            setDeepLinkPost((post) =>
              keepDeepLink && post
                ? sponsorships.apply(reactionState.current(post))
                : null
            )
            await revalidateHighlighted(
              refresh ? highlightedTargetRef.current : null,
              readTicket,
              controller.signal,
              generation
            )
            if (!isCurrent()) {
              return
            }
            setAuthorStates(feed.authorStates)
            const tail = nextCursorRef.current
            const resetStalledTail =
              !isAppend && tail !== null && visitedCursors.current.has(tail)
            if (isAppend || restarted || !inPlace || tail === null || resetStalledTail) {
              if (restarted || !isAppend) visitedCursors.current.clear()
              if (edge?.restart) rejectedCursorsRef.current.clear()
              if (cursor !== undefined && !edge?.restart)
                visitedCursors.current.add(cursor)
              setNextCursor(feed.nextCursor)
              setEdgeStalled(
                feed.nextCursor !== null && visitedCursors.current.has(feed.nextCursor)
              )
            }
            acceptedFeed.current = { mode: targetMode, climate: nextClimate }
            if (edge && ownsEdge()) {
              const externalAnchor =
                realtimeDeepLink.current?.id === edge.anchor
                  ? realtimeDeepLink.current
                  : null
              const browsable =
                externalAnchor && !rows.some((row) => row.id === externalAnchor.id)
                  ? [externalAnchor, ...rows]
                  : rows
              const successor = appendedCommunityPhoto(edge.prior, browsable, edge.anchor)
              const post = browsable.find((row) => row.id === successor)
              const lastId = browsable.at(-1)?.id ?? null
              if (post) {
                selectPhoto(post.id)
                announcePhoto(post, feed.nextCursor === null && post.id === lastId)
              } else if (feed.nextCursor === null && edge.anchor === lastId) {
                AccessibilityInfo.announceForAccessibility(
                  translationRef.current('community.photoBrowser.end')
                )
              }
            }
            if (!edge) setFeedReadSerial((serial) => serial + 1)
            setServedMode(feed.mode)
            setExperimentVariant(feed.experimentVariant)
            setViewerBand(feed.viewerBand)
            setBandResolved(feed.bandResolved)
            setBandUnresolvedReason(feed.bandUnresolvedReason)
            setActiveChallenge(feed.activeChallenge)
            setFeedError(null)
            setFeedReadDenied(false)
            setActionError(withoutStaleLoadError)
            setBannedSanction(null)
            if (syncDeniedRef.current) {
              syncDeniedRef.current = false
              setCommunityAvailable(true)
              updateShareCardAccess(true)
              setSyncEpoch((epoch) => epoch + 1)
            }
            setFeedState('ready')
            return
          } catch (error: unknown) {
            if (!isCurrent()) {
              return
            }
            if (
              pageCursor !== undefined &&
              communityFailureReason(error) === 'cursor_invalid'
            ) {
              /*
               * Ordinary operation, not a fault, so it is recovered from silently.
               * The cursor carries the band it was minted under, and under `auto`
               * that band is recomputed per request from weather guaranteed fresh
               * for only 60 minutes; a snapshot going stale mid-scroll is enough to
               * invalidate it. The contract's stated remedy is to restart paging,
               * which is what dropping the cursor here does.
               */
              rejectedCursorsRef.current.add(pageCursor)
              pageCursor = undefined
              continue
            }
            const denied = isCommunityFeedReadDenied(error)
            if (edge && !denied) {
              if (ownsEdge()) setEdgeError(error)
            } else if (
              !edge &&
              acceptedFeed.current &&
              acceptedFeed.current.mode !== targetMode &&
              !denied
            ) {
              rollbackMode.current = acceptedFeed.current.mode
              setMode(acceptedFeed.current.mode)
              setFeedState('ready')
              reportFeedFailure(error, false)
            } else {
              reportFeedFailure(error, isFirstPage)
            }
            return
          }
        }
      } finally {
        if (generation === requestGenerationRef.current) {
          setIsRefreshing(false)
          setIsLoadingMore(false)
        }
      }
    },
    [
      announcePhoto,
      postTextLedger,
      reactionState,
      refreshSelectedPhoto,
      reportFeedFailure,
      revalidateHighlighted,
      selectPhoto,
      setIsLoadingMore,
      setNextCursor,
      sponsorships,
    ]
  )

  useEffect(() => {
    let active = true
    let syncing = false
    const assignIdentity = (identity: string | null) => {
      const previous = sessionScopeRef.current
      sessionScopeRef.current = identity
      comments.setSession(identity)
      setSessionScope(identity)
      if (previous === undefined || previous === identity) return
      // A sanction names one member's ban, so it leaves with that member.
      setBannedSanction(null)
      // An action error names what the previous member tried; it leaves with them too.
      setActionError(null)
      // A block is per viewer: a new member starts with no live answers.
      sponsorships.clear()
      postTextLedger.clear()
      commentDrafts.forgetAll()
      feedScopeRef.current++
      requestGenerationRef.current++
      detailGenerationRef.current++
      actionGenerationRef.current++
      controllerRef.current?.abort()
      actionControllerRef.current?.abort()
      reactionState.reset()
      setItems([])
      setFeedReadDenied(false)
      realtimeItems.current = []
      acceptedFeed.current = null
      previousPhotoRows.current = []
      rejectedCursorsRef.current.clear()
      photoNavigation.current++
      selectPhoto(null)
      setSpotlightOpen(false)
      newLooksRef.current = []
      setNewLooks([])
      setAuthorStates([])
      setNextCursor(null)
      setEdgeError(null)
      setEdgeStalled(false)
      // The band and its no-location notice describe the previous member. Web
      // clears them the same way in clearScope.
      setViewerBand(null)
      setBandResolved(true)
      setBandUnresolvedReason(null)
      setDeepLinkPost(null)
      setCommentsPostId(null)
      setCommentTarget(undefined)
      setReportingPost(null)
      setSpotlightDetail(null)
      setFeedDetail(null)
      pendingSpotlightActionRef.current = null
      // A teaser intent belongs to the member who tapped it.
      setSpotlightIntent(null)
      setTeaserTarget(null)
      pendingSpotlightFocus.current = null
      setDismissedChallenges(new Set())
      setActiveChallenge(null)
      setSpotlightNotice(null)
      setReportedPostIds(new Set())
      setIsSubmittingReport(false)
      setIsPostSheetVisible(false)
      if (identity) void loadFeed(modeRef.current)
    }
    const sync = async () => {
      if (syncing) return
      syncing = true
      try {
        const identity = await communityCommentsSessionFromMobile()
        if (active) assignIdentity(identity)
      } catch {
        /* Transient token/storage failure retains permitted same-owner drafts. */
        // A failed first resolution leaves no member to read the spotlight for, so
        // it idles as signed out until a later sync resolves one. The ref stays
        // undefined, so that later sync counts as the first resolution and keeps
        // the feed and drafts.
        if (active && sessionScopeRef.current === undefined)
          setSessionScope((current) => current ?? null)
      } finally {
        syncing = false
      }
    }
    void sync()
    const unsubscribeIdentity = subscribeMobileApplicationUser(() => {
      assignIdentity(mobileApplicationUserId())
      void sync()
    })
    const timer = setInterval(() => {
      void sync()
    }, 1000)
    return () => {
      active = false
      unsubscribeIdentity()
      clearInterval(timer)
      comments.reset()
    }
  }, [commentDrafts, comments, postTextLedger, reactionState, loadFeed, selectPhoto])

  useEffect(() => {
    if (rollbackMode.current === mode) {
      rollbackMode.current = null
      return
    }
    void loadFeed(mode)
    return () => controllerRef.current?.abort()
  }, [loadFeed, mode])

  const insertNewLooks = async () => {
    if (isInsertingLooks) return
    const navigation = ++photoNavigation.current
    const focusedPill = newLooksPillFocused.current
    const retainsPillFocus = () => focusedPill && newLooksPillFocused.current
    const scope = feedScopeRef.current
    const current = (generation: number) =>
      generation === detailGenerationRef.current && scope === feedScopeRef.current
    const generation = detailGenerationRef.current
    const ticket = reactionState.beginRead()
    const textStamp = postTextLedger.begin()
    const buffered = newLooksRef.current
    const bufferedById = new Map(buffered.map((post) => [post.id, post]))
    setIsInsertingLooks(true)
    try {
      const fresh: CommunityFeedItem[] = []
      for (let offset = 0; offset < buffered.length; offset += 50) {
        const result = await withRequestDeadline(2000, [], (signal) =>
          communitySyncFromMobile().resolve(
            {
              targets: buffered
                .slice(offset, offset + 50)
                .map((post) => ({ key: post.id, postId: post.id })),
            },
            signal
          )
        )
        if (!current(generation)) return
        for (const target of result.targets)
          if (target.status === 'available') {
            const post = reactionState.read(target.post, ticket)
            if (post && isPublishedCommunityPhoto(post)) fresh.push(post)
          }
      }
      const previous = realtimeItems.current
      const loaded = new Set(previous.map((post) => post.id))
      const inserted = fresh
        .filter((post) => !loaded.has(post.id))
        .map((post) =>
          postTextLedger.reconcile(
            sponsorships.apply(post),
            textStamp,
            bufferedById.get(post.id)
          )
        )
      const prepend = (rows: CommunityFeedItem[]) =>
        mergeCommunityLooks([], [...inserted, ...rows], null, null)
      realtimeItems.current = prepend(previous)
      setItems(prepend)
      newLooksRef.current = newLooksRef.current.filter(
        (post) => !bufferedById.has(post.id)
      )
      setNewLooks(newLooksRef.current)
      if (navigation !== photoNavigation.current) return
      const first = inserted[0]
      if (!newLooksRef.current.length && retainsPillFocus())
        newLooksFocus.current = { id: first?.id ?? activePhotoRef.current, navigation }
      if (first) {
        setEdgeError(null)
        selectPhoto(first.id)
        announcePhoto(first)
      }
    } catch {
      if (current(generation)) realtimeSyncRef.current?.recover()
    } finally {
      setIsInsertingLooks(false)
    }
  }

  useEffect(() => {
    if (!sessionScope) return
    let active = true
    const refreshFeed = async (signal?: AbortSignal) => {
      const generation = requestGenerationRef.current
      const stamp = sponsorships.begin()
      const textStamp = postTextLedger.begin()
      const page = await getCommunityFeedFromMobile({
        mode,
        limit: FEED_PAGE_SIZE,
        signal,
      })
      if (!active) return
      const isCurrent = () =>
        active && !signal?.aborted && generation === requestGenerationRef.current
      if (!isCurrent()) throw new CommunityRequestSuperseded()
      const nextClimate = communityFeedClimate(
        page.mode,
        page.viewerBand,
        page.bandResolved
      )
      const sameMode = acceptedFeed.current?.mode === mode
      const inPlace =
        sameMode &&
        acceptedFeed.current?.climate === nextClimate &&
        realtimeItems.current.length > 0
      const candidates = sameMode
        ? await refreshSelectedPhoto(page.items, mode, signal, isCurrent, {
            realtime: true,
          })
        : page.items
      if (!isCurrent()) throw new CommunityRequestSuperseded()
      const fresh = candidates.filter(
        (post) =>
          page.items.includes(post) ||
          nextClimate === null ||
          post.climateBand === nextClimate
      )
      // Story 6.7b: the rebuild is a live read, so it is the latest word on the
      // block of every post it carries, including posts already on screen.
      sponsorships.record(page.items, stamp)
      setAuthorStates(page.authorStates)
      if (!inPlace || nextCursorRef.current === null) {
        setNextCursor(page.nextCursor)
        visitedCursors.current.clear()
        setEdgeStalled(false)
      }
      if (!sameMode) {
        previousPhotoRows.current = []
        selectPhoto(null)
        if (acceptedFeed.current) setDeepLinkPost(null)
      }
      acceptedFeed.current = { mode, climate: nextClimate }
      setServedMode(page.mode)
      setViewerBand(page.viewerBand)
      setBandResolved(page.bandResolved)
      setBandUnresolvedReason(page.bandUnresolvedReason)
      setActiveChallenge(page.activeChallenge)
      setIsLoadingMore(false)
      setIsRefreshing(false)
      // A realtime rebuild that answered is the same recovery as a pull that answered.
      setFeedReadDenied(false)
      setActionError(withoutStaleLoadError)
      setFeedState('ready')

      const ids = new Set(realtimeItems.current.map((item) => item.id))
      const incoming = fresh.filter((item) => !ids.has(item.id))
      const byId = new Map(fresh.map((item) => [item.id, item]))
      const rebuilt = mergeCommunityLooks(
        [],
        inPlace ? realtimeItems.current.map((item) => byId.get(item.id) ?? item) : fresh,
        null,
        null
      ).map((item) =>
        postTextLedger.reconcile(
          sponsorships.apply(reactionState.current(item)),
          textStamp
        )
      )
      realtimeItems.current = rebuilt
      setItems(rebuilt)
      if (inPlace && incoming.length) {
        const existingBufferById = new Map(
          newLooksRef.current.map((item) => [item.id, item])
        )
        const reconciledIncoming = incoming.map((item) =>
          postTextLedger.reconcile(
            sponsorships.apply(item),
            textStamp,
            existingBufferById.get(item.id)
          )
        )
        const buffered = [
          ...new Map(
            [
              ...reconciledIncoming,
              ...newLooksRef.current.map((item) => sponsorships.apply(item)),
            ].map((item) => [item.id, item])
          ).values(),
        ]
        newLooksRef.current = buffered
        setNewLooks(buffered)
        AccessibilityInfo.announceForAccessibility(
          translationRef.current('community.realtime.newLooks', {
            count: buffered.length,
          })
        )
      }
    }
    // D3: shown content outlives a reconnect only while access was verified recently.
    let wentToBackground = AppState.currentState === 'background'
    let resumingFromInactive = false
    const verification = new CommunityVerification(() => {
      if (!active) return
      setCommunityAvailable(false)
      updateShareCardAccess(false)
    })
    const sync = new CommunitySyncState(communitySyncFromMobile(), mode, {
      rendered: () => [
        ...realtimeItems.current.map((item) => item.id),
        ...(realtimeOpenPost.current ? [realtimeOpenPost.current] : []),
        ...newLooksRef.current.map((item) => item.id),
        ...(realtimeDeepLink.current ? [realtimeDeepLink.current.id] : []),
        // Spotlight posts can sit outside every feed page, and a hidden or
        // erased one must still leave the module.
        ...spotlightRef.current.items.map((item) => item.id),
      ],
      rebuild: refreshFeed,
      reconcile: async (signal) => {
        const post = realtimeOpenPost.current
        if (post) await comments.refresh(post, signal)
      },
      apply: (target) => {
        if (!active) return
        if (target.status === 'unavailable' || !isPublishedCommunityPhoto(target.post)) {
          updateShareCardAccess(false, target.key)
          requestGenerationRef.current++
          detailGenerationRef.current++
          if (realtimeOpenPost.current === target.key) realtimeOpenPost.current = null
          if (realtimeDeepLink.current?.id === target.key) realtimeDeepLink.current = null
          controllerRef.current?.abort()
          setIsLoadingMore(false)
          setIsRefreshing(false)
          newLooksRef.current = newLooksRef.current.filter(
            (item) => item.id !== target.key
          )
          setNewLooks(newLooksRef.current)
          postTextLedger.evict(target.key)
          reactionState.evict(target.key)
          comments.evict(target.key)
          setItems((previous) => previous.filter((item) => item.id !== target.key))
          setDeepLinkPost((item) => (item?.id === target.key ? null : item))
          setCommentsPostId((current) => (current === target.key ? null : current))
          // Leaving the spotlight also closes its detail when it shows this post.
          spotlightRef.current.evict(target.key)
        } else {
          const updated = reactionState.read(target.post, reactionState.beginRead())
          if (!updated) return
          const merged = postTextLedger.reconcile(
            sponsorships.apply(updated),
            postTextLedger.begin()
          )
          postTextLedger.record(merged)
          // Story 6.7b: a resolved copy carries no sponsorship answer (the route
          // takes no opt-in), so each copy takes the latest live answer.
          const replace = <T extends CommunityFeedItem>(item: T) =>
            item.id === target.post.id
              ? reconcileCommunityPostText(merged as T, item)
              : item
          newLooksRef.current = newLooksRef.current.map(replace)
          setNewLooks(newLooksRef.current)
          setItems((previous) => previous.map(replace))
          setDeepLinkPost((item) => (item ? replace(item) : item))
          spotlightRef.current.applyPost(merged)
        }
      },
      changed: async (events, signal) => {
        requestGenerationRef.current++
        detailGenerationRef.current++
        controllerRef.current?.abort()
        setIsLoadingMore(false)
        setIsRefreshing(false)
        if (events.some((event) => event.kind === 'post.published'))
          await refreshFeed(signal)
      },
      availability: (state, realtime) => {
        if (!active) return
        realtimeHealthy.current = state === 'connected' && Boolean(realtime)
        comments.setRealtimeHealthy(realtimeHealthy.current)
        // Only unverified or denied access hides content (D3/D9). While recovering, the
        // feed, drafts and focus stay for at most 8 s after the last successful
        // authorization, so routine reconnects and HTTP polling do not flicker. Content
        // hidden as unverified stays hidden until a catch-up reports 'connected'.
        const { visible, verify } = verification.update(state, realtime)
        if (state === 'connected') {
          setCommunityAvailable(true)
          if (!feedReadDeniedRef.current) updateShareCardAccess(true)
        } else if (!visible) {
          setCommunityAvailable(false)
          updateShareCardAccess(
            false,
            undefined,
            state === 'recovering' && resumingFromInactive ? 'inactive' : 'regular'
          )
        }
        if (verify) void realtimeSyncRef.current?.catchUp()
        if (state !== 'connected' && state !== 'recovering') {
          requestGenerationRef.current++
          detailGenerationRef.current++
          setIsLoadingMore(false)
          setIsRefreshing(false)
          controllerRef.current?.abort()
        }
        if (state === 'connected' && !feedReadDeniedRef.current) {
          setFeedState('ready')
          setFeedError(null)
          // The socket authorized this member, so any ban has ended.
          setBannedSanction(null)
        }
        if (state === 'denied') {
          updateShareCardAccess(false, undefined, 'denied')
          syncDeniedRef.current = true
          setIsPostSheetVisible(false)
          actionControllerRef.current?.abort()
          pendingSpotlightActionRef.current = null
          setIsSubmittingReport(false)
          actionGenerationRef.current++
          comments.reset()
          reactionState.reset()
          postTextLedger.clear()
          setItems([])
          realtimeItems.current = []
          acceptedFeed.current = null
          previousPhotoRows.current = []
          photoNavigation.current++
          selectPhoto(null)
          setSpotlightOpen(false)
          setNewLooks([])
          setCommentsPostId(null)
          // A denied socket says nothing about why. One read asks, so a member banned while
          // the screen was open sees the notice.
          if (!bannedRef.current) {
            const scope = feedScopeRef.current
            void getCommunityFeedFromMobile({ mode, limit: 1 }).catch(
              (error: unknown) => {
                const sanction = communitySanctionOf(error)
                if (active && scope === feedScopeRef.current && sanction)
                  setBannedSanction(sanction)
              }
            )
          }
        }
      },
    })
    realtimeSyncRef.current = sync
    sync.start(resolveMobileApiBaseUrl(), resolveMobileAccessToken)
    const lifecycle = AppState.addEventListener('change', (state) => {
      if (state === 'background') wentToBackground = true
      if (state !== 'active') return
      // Revalidate before restoring anything shown before the app went to background.
      resumingFromInactive = !wentToBackground
      wentToBackground = false
      verification.foreground()
      sync.foreground()
      resumingFromInactive = false
    })
    return () => {
      active = false
      verification.stop()
      sync.stop()
      if (realtimeSyncRef.current === sync) realtimeSyncRef.current = null
      realtimeHealthy.current = false
      comments.setRealtimeHealthy(false)
      lifecycle.remove()
    }
  }, [
    comments,
    mode,
    postTextLedger,
    reactionState,
    refreshSelectedPhoto,
    selectPhoto,
    sessionScope,
    setIsLoadingMore,
    setNextCursor,
    sponsorships,
    syncEpoch,
    updateShareCardAccess,
  ])

  const modeLabel = useMemo(
    () =>
      servedMode === 'auto' && viewerBand
        ? t('community.filters.mode.autoWithBand', {
            band: t(`community.band.${viewerBand}`),
          })
        : t(`community.filters.mode.${servedMode}`),
    [servedMode, t, viewerBand]
  )

  const announcedFeedRead = useRef(0)
  useEffect(() => {
    if (feedState !== 'ready' || announcedFeedRead.current === feedReadSerial) return
    announcedFeedRead.current = feedReadSerial
    AccessibilityInfo.announceForAccessibility(
      t('community.feed.announceLoaded', { filter: modeLabel, count: items.length })
    )
  }, [feedReadSerial, feedState, items.length, modeLabel, t])

  const handleSelectMode = useCallback(
    (next: CommunityFeedMode) => {
      if (modeRef.current === next) return
      modeRef.current = next
      feedScopeRef.current++
      requestGenerationRef.current++
      detailGenerationRef.current++
      notificationIntentRef.current++
      photoNavigation.current++
      controllerRef.current?.abort()
      pendingNotificationFocus.current = null
      highlightedTargetRef.current = null
      setNotificationPhotoId(null)
      pendingSpotlightFocus.current = null
      newLooksRef.current = []
      setNewLooks([])
      rejectedCursorsRef.current.clear()
      setTeaserTarget(null)
      setFeedState('loading')
      setIsLoadingMore(false)
      setIsRefreshing(false)
      setActionError(null)
      setEdgeError(null)
      setMode(next)
    },
    [setIsLoadingMore]
  )

  const reloadSpotlight = spotlight.reload
  const handleRefresh = useCallback(() => {
    void loadFeed(mode, { refresh: true, verifyCached: true })
  }, [loadFeed, mode])

  const handleRetry = useCallback(() => {
    void loadFeed(mode, { verifyCached: true })
  }, [loadFeed, mode])

  // Story 1.2b: a saved or switched location changes the viewer's band and
  // spotlight area, so the feed and spotlight reload when any screen reports it.
  const refreshRef = useRef(() => {
    handleRefresh()
    reloadSpotlight()
  })
  refreshRef.current = () => {
    handleRefresh()
    reloadSpotlight()
  }
  useEffect(() => onLocationsChanged(() => refreshRef.current()), [])

  const handleOpenCard = useCallback(
    (post: CommunityFeedItem, photoOpener?: ComponentRef<typeof Image> | null) => {
      photoNavigation.current++
      feedDetailOpenerRef.current =
        photoOpener ??
        cardRefs.current.get(post.id) ??
        (deepLinkPost?.id === post.id ? targetRef.current : null)
      setFeedDetail(post)
      if (!experimentVariant) {
        // The arm is server-assigned and arrives on the feed response. An open
        // recorded before the first read would be filed under an arm the client
        // guessed, and the beta gate compares the two arms against each other.
        return
      }
      // Measurement only: a failure here costs one data point and must never
      // interrupt someone reading the feed.
      void recordCommunityCardOpenedFromMobile(post.id, experimentVariant).catch(
        () => undefined
      )
    },
    [deepLinkPost, experimentVariant]
  )

  /**
   * Story 6.6: a spotlight open records only the spotlight event with the
   * card's rank, then opens the detail. The feed's card open never fires here.
   */
  const spotlightLevel = spotlight.level
  const handleOpenSpotlight = useCallback(
    (post: CommunityReactionSpotlightItem) => {
      // The open carries the level the cards were served at; a `none` level
      // serves no cards, so there is nothing to record.
      if (spotlightLevel !== 'none')
        void recordCommunitySpotlightOpenedFromMobile(
          post.id,
          post.rank,
          spotlightLevel
        ).catch(() => undefined)
      spotlightDetailOpenerRef.current = spotlightRankRefs.current.get(post.id) ?? null
      retainedSpotlight.setPostId(post.id)
      setSpotlightDetail(post)
    },
    [spotlightLevel, retainedSpotlight.setPostId]
  )

  // A look that left the spotlight (hidden, erased, withdrawn or the member
  // changed) cannot stay open in its detail. While it stays, the detail shows the
  // live copy, so a refreshed image or realtime update reaches it too.
  const spotlightItems = spotlight.items
  useEffect(() => {
    if (!retainedSpotlight.managed) return
    if (!retainedSpotlight.active || !retainedSpotlight.postId) {
      setSpotlightDetail(null)
      return
    }
    if (spotlight.status === 'ready') {
      const fresh = spotlightItems.find((post) => post.id === retainedSpotlight.postId)
      setSpotlightDetail(fresh ?? null)
      if (!fresh) retainedSpotlight.setPostId(null)
    } else if (spotlight.status === 'disabled') {
      retainedSpotlight.setPostId(null)
      setSpotlightDetail(null)
    }
  }, [
    retainedSpotlight.managed,
    retainedSpotlight.active,
    retainedSpotlight.postId,
    retainedSpotlight.setPostId,
    spotlight.status,
    spotlightItems,
  ])
  const spotlightDetailItem = spotlightDetail
    ? (spotlightItems.find((post) => post.id === spotlightDetail.id) ?? null)
    : null
  useEffect(() => {
    if (spotlightDetail && !spotlightItems.some((post) => post.id === spotlightDetail.id))
      setSpotlightDetail(null)
  }, [spotlightDetail, spotlightItems])

  const focusSpotlightTitle = useCallback((postId: string) => {
    requestAnimationFrame(() => {
      if (!screenFocusedRef.current || pendingSpotlightFocus.current !== postId) return
      const handle = safeFindNodeHandle(spotlightRankRefs.current.get(postId) ?? null)
      if (!handle) return
      pendingSpotlightFocus.current = null
      AccessibilityInfo.setAccessibilityFocus(handle)
    })
  }, [])

  const registerSpotlightTitle = useCallback(
    (postId: string, node: ComponentRef<typeof View> | null) => {
      if (node) {
        spotlightRankRefs.current.set(postId, node)
        if (pendingSpotlightFocus.current === postId) focusSpotlightTitle(postId)
      } else {
        spotlightRankRefs.current.delete(postId)
      }
    },
    [focusSpotlightTitle]
  )

  const runPendingSpotlightAction = useCallback(() => {
    const action = pendingSpotlightActionRef.current
    pendingSpotlightActionRef.current = null
    action?.()
  }, [])

  const closeSpotlightDetail = useCallback(
    (action?: () => void) => {
      retainedSpotlight.setPostId(null)
      setSpotlightDetail(null)
      if (action) {
        // The action's own layer takes focus, so the rank does not.
        spotlightDetailOpenerRef.current = null
        pendingSpotlightActionRef.current = action
        // iOS cannot present a second modal while this one is still leaving, so
        // the action waits for its dismissal there; other platforms run it now.
        if (Platform.OS !== 'ios') runPendingSpotlightAction()
      }
    },
    [runPendingSpotlightAction, retainedSpotlight.setPostId]
  )

  /** Closes a feed post's detail; an action from inside it runs once the layer has gone. */
  const closeFeedDetail = useCallback(
    (action?: () => void) => {
      // The root Share dialog can sit behind this screen-local detail after a chooser
      // return. Back retires only the still-open draft launched by this detail.
      const share = feedDetailShare.current
      if (androidPresentationRoot && share && share.postId === feedDetail?.id) {
        feedDetailShare.current = null
        retireShareCardPresentation(androidPresentationRoot, share.access)
      }
      setFeedDetail(null)
      if (!action) return
      feedDetailOpenerRef.current = null
      pendingSpotlightActionRef.current = action
      if (Platform.OS !== 'ios') runPendingSpotlightAction()
    },
    [androidPresentationRoot, feedDetail?.id, runPendingSpotlightAction]
  )
  const feedDetailItem = liveFeedPost(feedDetail, items, deepLinkPost)

  const markReported = useCallback((postId: string) => {
    setReportedPostIds((previous) => new Set(previous).add(postId))
  }, [])

  const handleReportPost = useCallback(
    (post: CommunityFeedItem, opener?: ComponentRef<typeof View> | null) => {
      // A report from the Spotlight returns to its rank, any other to the reported card.
      reportOpenerRef.current =
        opener ?? spotlightReturnRef.current ?? cardRefs.current.get(post.id) ?? null
      spotlightReturnRef.current = null
      setReportError(null)
      setReportingPost(post)
    },
    []
  )

  const closeReportModal = useCallback(() => {
    setReportingPost(null)
    setReportError(null)
  }, [])

  const handleSubmitReport = useCallback(
    async (postId: string, reason: CommunityReportReason, details?: string) => {
      if (!communityAvailable) return
      const generation = actionGenerationRef.current
      const controller = new AbortController()
      actionControllerRef.current?.abort()
      actionControllerRef.current = controller
      setIsSubmittingReport(true)
      setReportError(null)
      try {
        await reportCommunityPostFromMobile(postId, reason, details, controller.signal)
        if (controller.signal.aborted || generation !== actionGenerationRef.current)
          return
        markReported(postId)
        setNoticeKey('community.report.success')
        closeReportModal()
      } catch (error: unknown) {
        if (controller.signal.aborted || generation !== actionGenerationRef.current)
          return
        setReportError(error)
      } finally {
        if (!controller.signal.aborted) setIsSubmittingReport(false)
      }
    },
    [closeReportModal, markReported, communityAvailable]
  )

  const handleWithdrawPost = useCallback(
    async (post: CommunityFeedItem) => {
      if (!communityAvailable) return
      const generation = actionGenerationRef.current
      const controller = new AbortController()
      actionControllerRef.current?.abort()
      actionControllerRef.current = controller
      setActionError(null)
      try {
        await withdrawCommunityPostFromMobile(post.id, controller.signal)
        if (controller.signal.aborted || generation !== actionGenerationRef.current)
          return
      } catch (error: unknown) {
        if (controller.signal.aborted || generation !== actionGenerationRef.current)
          return
        // No optimistic removal, and no silent swallow: a failed withdraw leaves
        // the look in the feed and says so.
        setActionError({ error, fallbackKey: 'community.error.withdraw' })
        return
      }
      setNoticeKey('community.removed.withdrawn')
      // The spotlight ranks public posts only and never serves a withdrawn one
      // again, so its copy and any detail showing it leave now.
      spotlightRef.current.evict(post.id)
      postTextLedger.evict(post.id)
      reactionState.evict(post.id)
      comments.evict(post.id)
      realtimeItems.current = realtimeItems.current.filter((item) => item.id !== post.id)
      setItems(realtimeItems.current)
      setDeepLinkPost((item) => (item?.id === post.id ? null : item))
      // The server moves the row into `authorStates`; the client just re-reads.
      await loadFeed(mode, { refresh: true })
    },
    [comments, communityAvailable, loadFeed, mode, postTextLedger, reactionState]
  )

  const handleImageExpiry = useCallback(() => {
    void loadFeed(mode, { refresh: true })
  }, [loadFeed, mode])

  const openPostSheet = useCallback(
    (optIntoChallenge: boolean, opener?: ComponentRef<typeof View> | null) => {
      postSheetOpenerRef.current = opener ?? newPostButtonRef.current
      setChallengeOptIn(optIntoChallenge)
      setIsPostSheetVisible(true)
    },
    []
  )

  const closePostSheet = useCallback(() => {
    setIsPostSheetVisible(false)
  }, [])

  // Story CC-7.11 D16: New post sits in the Community top bar's trailing slot, as the Closet's
  // Add does, so no row above the first content holds a lone button. A banned member has
  // nothing to post to (Story 6.11), so the slot stays empty.
  const navigation = useNavigation()
  const canPost = bannedSanction === null
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: canPost
        ? () => (
            <CommunityNewPostButton
              buttonRef={newPostButtonRef}
              onPress={() => openPostSheet(false)}
            />
          )
        : undefined,
    })
  }, [canPost, navigation, openPostSheet])

  const handlePostPublished = useCallback(() => {
    setNoticeKey('community.compose.success')
    // A freshly published look enters screening, so the server files it under
    // `authorStates` until moderation clears it. Re-read rather than guess where
    // it belongs; the acknowledgement the sheet hands back is not a feed row.
    void loadFeed(mode, { refresh: true })
  }, [loadFeed, mode])

  const actionErrorMessage = useMemo(() => {
    if (!actionError) {
      return null
    }
    const { key, options } = communityErrorTranslation(
      actionError.error,
      actionError.fallbackKey,
      locale
    )
    return t(key, options)
  }, [actionError, locale, t])

  const reportErrorMessage = useMemo(() => {
    if (!reportError) {
      return null
    }
    const { key, options } = communityErrorTranslation(
      reportError,
      'community.error.report',
      locale
    )
    return t(key, options)
  }, [locale, reportError, t])

  const climate = communityFeedClimate(servedMode, viewerBand, bandResolved)
  const latestRows = useMemo(() => {
    const target =
      deepLinkPost &&
      isPublishedCommunityPhoto(deepLinkPost) &&
      (climate === null ||
        deepLinkPost.climateBand === climate ||
        notificationPhotoId === deepLinkPost.id)
        ? deepLinkPost
        : null
    return target && !items.some((post) => post.id === target.id)
      ? [target, ...items]
      : items
  }, [climate, deepLinkPost, items, notificationPhotoId])
  const rankedRows = useMemo(
    () => mergeCommunityLooks(spotlightItems, [], climate, teaserTarget),
    [climate, spotlightItems, teaserTarget]
  )
  const activeId = selectCommunityPhoto(
    latestRows,
    activePhotoId,
    previousPhotoRows.current
  )
  const activeIndex = latestRows.findIndex((post) => post.id === activeId)
  const activePhoto = latestRows[activeIndex]
  const latestModeReady =
    communityAvailable && feedState === 'ready' && acceptedFeed.current?.mode === mode
  const feedRows = useMemo(() => {
    if (!communityAvailable) return []
    if (spotlightOpen) return rankedRows
    return latestModeReady && activePhoto ? [activePhoto] : []
  }, [activePhoto, communityAvailable, latestModeReady, rankedRows, spotlightOpen])

  const pendingPhotoRemoval = useRef<{
    scope: number
    focus: 'card' | 'control' | 'detail' | null
  } | null>(null)
  const mayRecoverPhotoFocus = latestModeReady && !spotlightOpen && screenFocused
  const photoWasRemoved =
    activePhotoId !== null &&
    activeId !== activePhotoId &&
    !latestRows.some((post) => post.id === activePhotoId)
  const removedDetail = photoWasRemoved && feedDetail?.id === activePhotoId

  useLayoutEffect(() => {
    if (!mayRecoverPhotoFocus) {
      pendingPhotoRemoval.current = null
      return
    }
    if (photoWasRemoved && pendingPhotoRemoval.current === null) {
      const androidShare = shareCardPresentationSnapshot().draft
      const shareOwnsFocus =
        shareCardOpen || (androidShare?.open && androidShare.scope === 'community')
      pendingPhotoRemoval.current = {
        scope: feedScopeRef.current,
        focus: shareOwnsFocus
          ? null
          : removedDetail
            ? 'detail'
            : photoBrowserFocus.current,
      }
      if (removedDetail) {
        feedDetailOpenerRef.current = null
        setFeedDetail(null)
      }
    }
  }, [mayRecoverPhotoFocus, photoWasRemoved, removedDetail, shareCardOpen])

  useLayoutEffect(() => {
    const pending = pendingPhotoRemoval.current
    if (!pending || modalOpen) return
    pendingPhotoRemoval.current = null
    if (pending.scope !== feedScopeRef.current) return
    if (activePhoto) announcePhoto(activePhoto)
    else if (nextCursorRef.current === null) {
      AccessibilityInfo.announceForAccessibility(
        translationRef.current(
          climate === null ? 'community.feed.emptyTitle' : 'community.calm.climateEmpty'
        )
      )
    }
    if (
      pending.focus === 'card' ||
      pending.focus === 'detail' ||
      (pending.focus === 'control' && !activePhoto && !nextCursorRef.current)
    ) {
      photoBrowserFocus.current = null
      const target = activePhoto
        ? (cardRefs.current.get(activePhoto.id) ?? nextPhotoControl.current)
        : nextCursorRef.current
          ? nextPhotoControl.current
          : emptyFeedTitle.current
      focusNode(
        target,
        () => screenFocusedRef.current && activePhotoRef.current === activeId
      )
    }
  }, [activeId, activePhoto, announcePhoto, climate, focusNode, modalOpen])

  useLayoutEffect(() => {
    if (!latestModeReady) return
    previousPhotoRows.current = latestRows
    const pending = pendingNotificationFocus.current
    if (
      pending &&
      pending.intent === notificationIntentRef.current &&
      pending.scope === sessionScopeRef.current &&
      latestRows.some((post) => post.id === pending.postId)
    ) {
      if (activePhotoRef.current !== pending.postId) {
        photoNavigation.current++
        selectPhoto(pending.postId)
      }
      setSpotlightOpen(false)
    } else if (activeId !== activePhotoRef.current) {
      selectPhoto(activeId)
    }
  }, [activeId, latestModeReady, latestRows, notificationFocusSerial, selectPhoto])

  useEffect(() => {
    if (!screenFocused) return
    return (
      observeAccessibilityFocus(({ tags }) => {
        const focusedWithin = (node: ComponentRef<typeof View> | null) => {
          const handle = safeFindNodeHandle(node)
          return handle !== null && tags.includes(handle)
        }
        newLooksPillFocused.current = focusedWithin(newLooksPill.current)
        if (focusedWithin(activeCardRef.current)) photoBrowserFocus.current = 'card'
        else if (
          focusedWithin(previousPhotoControl.current) ||
          focusedWithin(nextPhotoControl.current)
        ) {
          photoBrowserFocus.current = 'control'
        } else photoBrowserFocus.current = null
      }) ?? undefined
    )
  }, [screenFocused])

  const browsePhoto = (direction: 'previous' | 'next') => {
    if (!latestModeReady || spotlightOpen) return
    const anchor = activePhotoRef.current
    const index = latestRows.findIndex((post) => post.id === anchor)
    const post =
      index === -1 ? undefined : latestRows[index + (direction === 'next' ? 1 : -1)]
    if (post) {
      photoNavigation.current++
      setEdgeError(null)
      selectPhoto(post.id)
      announcePhoto(
        post,
        nextCursorRef.current === null && post.id === latestRows.at(-1)?.id
      )
    } else if (
      direction === 'next' &&
      nextCursorRef.current &&
      !isRefreshing &&
      !loadingMoreRef.current
    ) {
      void loadFeed(mode, {
        cursor: nextCursorRef.current,
        edge: {
          anchor,
          navigation: ++photoNavigation.current,
          prior: latestRows,
          restart: edgeStalled,
        },
      })
    }
  }

  const climateEmpty =
    climate !== null &&
    latestRows.length === 0 &&
    Boolean(sessionScope) &&
    nextCursor === null
  // The authorized feed and Spotlight settle before the initial body is revealed.
  const communityGateReady = communityGateSettled({
    available: communityAvailable,
    feedState,
    sessionScope,
    spotlightStatus: spotlight.status,
  })
  const feedScroll = useCommunityScrollRestore<CommunityFeedItem>({
    available: communityAvailable,
    data: feedRows,
    scope: feedScopeRef,
  })

  /**
   * Story 6.7: resolves a teaser focus intent against the spotlight module. A
   * loading module is awaited for at most 10 seconds. The entry, when shown,
   * takes focus with one announcement; every other outcome focuses one notice.
   * Either way the intent is consumed, so a later recovery moves no focus.
   * Story CC-7.7 D3: the module sits inside the screen gate, which stays closed until the
   * first feed page settles too. A ready Spotlight behind a closed gate is still waiting, so
   * the intent is consumed only once the entry is on screen and can take focus.
   */
  const spotlightStatus = spotlight.status
  const focusSpotlightEntry = spotlight.focusEntry
  const feedListRef = feedScroll.listRef
  useLayoutEffect(() => {
    const pending = newLooksFocus.current
    if (!pending) return
    newLooksFocus.current = null
    const canFocus = () =>
      screenFocusedRef.current &&
      AppState.currentState === 'active' &&
      !modalOpenRef.current &&
      pending.navigation === photoNavigation.current
    if (pending.id !== activeId || !canFocus()) return
    feedListRef.current?.scrollToOffset({ offset: 0, animated: false })
    const destination = pending.id ? cardRefs.current.get(pending.id) : null
    focusNode(destination ?? nextPhotoControl.current ?? emptyFeedTitle.current, canFocus)
  }, [activeId, feedListRef, focusNode, newLooks.length])
  useEffect(() => {
    if (!spotlightIntent || !screenFocused) return
    const report = (key: SpotlightNoticeKey) => {
      if (!screenFocusedRef.current) return
      setSpotlightIntent(null)
      spotlightNoticeSerialRef.current += 1
      setSpotlightNotice({ key, serial: spotlightNoticeSerialRef.current })
    }
    if (!communityAvailable || spotlightStatus === 'idle') {
      report('community.spotlight.destinationUnavailable')
      return
    }
    if (spotlightStatus === 'loading' || !communityGateReady) {
      const timer = setTimeout(
        () => report('community.spotlight.destinationUnavailable'),
        Math.max(0, spotlightIntent.receivedAt + SPOTLIGHT_FOCUS_WAIT_MS - Date.now())
      )
      return () => clearTimeout(timer)
    }
    if (
      spotlightStatus === 'ready' &&
      spotlightLevel !== 'none' &&
      spotlightItems.some((post) => post.id === spotlightIntent.cardId)
    ) {
      setSpotlightIntent(null)
      setTeaserTarget(spotlightIntent.cardId)
      pendingSpotlightHeading.current = false
      setEdgeError(null)
      photoNavigation.current++
      latestScroll.current = scrollOffset.current
      setSpotlightOpen(true)
      focusSpotlightEntry(spotlightIntent.cardId)
      return
    }
    report('community.spotlight.targetUnavailable')
  }, [
    communityAvailable,
    communityGateReady,
    focusSpotlightEntry,
    screenFocused,
    spotlightIntent,
    spotlightItems,
    spotlightLevel,
    spotlightStatus,
  ])

  const focusedNoticeSerialRef = useRef<number | null>(null)
  // Story CC-7.7 D3: the notice sits in the list header, inside the screen gate. It is focused
  // only once the gate actually shows it, the gate's deadline opening included, so an intent
  // that timed out behind the placeholder still focuses its notice when the body appears.
  const [communityGateOpen, setCommunityGateOpen] = useState(false)
  useLayoutEffect(() => {
    if (!communityAvailable || !communityGateOpen || !screenFocused) return
    if (spotlightOpen && pendingSpotlightHeading.current) {
      pendingSpotlightHeading.current = false
      feedListRef.current?.scrollToOffset({ offset: 0, animated: false })
      focusNode(spotlightHeadingRef.current, () => screenFocusedRef.current)
    } else if (returningToLatest.current) {
      returningToLatest.current = false
      feedListRef.current?.scrollToOffset({
        offset: latestScroll.current,
        animated: false,
      })
      focusNode(
        spotlightEntryRef.current ?? climateTriggerRef.current,
        () => screenFocusedRef.current
      )
    }
  }, [
    communityAvailable,
    communityGateOpen,
    feedListRef,
    focusNode,
    screenFocused,
    spotlightOpen,
  ])

  // The direct read can beat the feed and the gate. Keep focus pending until its title mounts.
  const focusNotificationTitle = useCallback(() => {
    const pending = pendingNotificationFocus.current
    if (!pending) return
    const stillCurrent = () =>
      pending.intent === notificationIntentRef.current &&
      pending.scope === sessionScopeRef.current
    if (!stillCurrent() || commentsPostId !== null) {
      pendingNotificationFocus.current = null
      return
    }
    if (
      !communityAvailable ||
      !communityGateOpen ||
      !screenFocused ||
      activeId !== pending.postId ||
      spotlightOpen ||
      !targetRef.current
    )
      return
    pendingNotificationFocus.current = null
    feedListRef.current?.scrollToIndex({ index: 0, viewPosition: 0.25, animated: false })
    if (pending.comment) {
      setCommentTarget(pending.comment)
      setCommentsPostId(pending.postId)
      return
    }
    AccessibilityInfo.announceForAccessibility(t('community.feed.announceFocused'))
    const title = targetRef.current
    focusNode(
      title,
      () => screenFocusedRef.current && stillCurrent() && targetRef.current === title
    )
  }, [
    commentsPostId,
    communityAvailable,
    communityGateOpen,
    activeId,
    feedListRef,
    focusNode,
    screenFocused,
    spotlightOpen,
    t,
  ])

  useEffect(() => {
    focusNotificationTitle()
  }, [feedRows, focusNotificationTitle, notificationFocusSerial])

  // Focusing the notice is its single announcement: the list returns to its
  // top, then focus moves to the message. No live region repeats it.
  useEffect(() => {
    if (!spotlightNotice || !screenFocused || !communityGateOpen) return
    // Focused once: a later visit leaves focus where the member puts it.
    if (focusedNoticeSerialRef.current === spotlightNotice.serial) return
    focusedNoticeSerialRef.current = spotlightNotice.serial
    feedListRef.current?.scrollToOffset({ offset: 0, animated: false })
    requestAnimationFrame(() => {
      if (!screenFocusedRef.current) return
      if (Platform.OS === 'web') {
        ;(noticeRef.current as unknown as { focus?: () => void } | null)?.focus?.()
        return
      }
      const handle = safeFindNodeHandle(noticeRef.current)
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle)
    })
  }, [communityGateOpen, feedListRef, screenFocused, spotlightNotice])

  // A read still in flight was authorized before the ban, so its answer can never land.
  useEffect(() => {
    bannedRef.current = bannedSanction !== null
    if (!bannedSanction) return
    setFeedReadDenied(true)
    requestGenerationRef.current++
    detailGenerationRef.current++
    controllerRef.current?.abort()
    actionControllerRef.current?.abort()
    pendingSpotlightActionRef.current = null
    setItems([])
    realtimeItems.current = []
    acceptedFeed.current = null
    previousPhotoRows.current = []
    photoNavigation.current++
    selectPhoto(null)
    setSpotlightOpen(false)
    setNewLooks([])
    setAuthorStates([])
    setActiveChallenge(null)
    setNextCursor(null)
    setEdgeError(null)
    setEdgeStalled(false)
    setIsPostSheetVisible(false)
    setCommentsPostId(null)
    setIsSubmittingReport(false)
    setIsLoadingMore(false)
    setIsRefreshing(false)
    comments.reset()
    reactionState.reset()
    postTextLedger.clear()
  }, [
    bannedSanction,
    comments,
    postTextLedger,
    reactionState,
    selectPhoto,
    setIsLoadingMore,
    setNextCursor,
  ])

  const feedErrorMessage = useMemo(() => {
    const { key, options } = communityErrorTranslation(
      feedError,
      'community.error.load',
      locale
    )
    return t(key, options)
  }, [feedError, locale, t])

  /**
   * The surface's single polite live region. `InfoBanner` owns it, so the invalid
   * deep-link notice and every success confirmation share one channel; failures
   * go to the assertive alert panel below instead of competing for it.
   */
  const bannerMessage = spotlightNotice
    ? t(spotlightNotice.key)
    : isInvalidDeepLink
      ? t('community.deepLink.invalid')
      : noticeKey
        ? t(noticeKey)
        : null

  const dismissBanner = useCallback(() => {
    setIsInvalidDeepLink(false)
    setNoticeKey(null)
    setSpotlightNotice(null)
  }, [])

  const spotlightFocusRequest = spotlight.focusRequest
  const acknowledgeSpotlightFocus = spotlight.acknowledgeFocusRequest
  const focusedSpotlightSerial = useRef<number | null>(null)
  useEffect(() => {
    if (
      !spotlightFocusRequest ||
      !spotlightOpen ||
      !communityGateOpen ||
      !screenFocused ||
      focusedSpotlightSerial.current === spotlightFocusRequest.serial
    )
      return
    const { firstId, kind, serial } = spotlightFocusRequest
    const index = feedRows.findIndex((item) => item.id === firstId && isRankedLook(item))
    focusedSpotlightSerial.current = serial
    acknowledgeSpotlightFocus(serial)
    if (kind !== 'refreshed' && index === -1) return
    const message =
      kind === 'appended'
        ? t('community.spotlight.announceLoadedMore', {
            count: spotlightFocusRequest.count,
          })
        : t(
            kind === 'targeted'
              ? 'community.feed.announceFocused'
              : 'community.spotlight.announceRefreshed'
          )
    AccessibilityInfo.announceForAccessibility(message)
    if (index === -1 || !firstId) return
    pendingSpotlightFocus.current = firstId
    feedListRef.current?.scrollToIndex({ index, viewPosition: 0.25, animated: false })
    focusSpotlightTitle(firstId)
  }, [
    acknowledgeSpotlightFocus,
    communityGateOpen,
    feedListRef,
    feedRows,
    focusSpotlightTitle,
    screenFocused,
    spotlightFocusRequest,
    spotlightOpen,
    t,
  ])

  const renderEmptyComponent = () => {
    if (bannedSanction)
      return (
        <CommunityBannedNotice
          sanction={bannedSanction}
          locale={locale}
          textColor={palette.ink}
          mutedColor={palette.inkMuted}
        />
      )
    if (!communityAvailable && !feedReadDenied)
      return (
        <View style={styles.stateContainer} testID="community-feed-unavailable">
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.stateBody, { color: palette.inkMuted }]}
          >
            {t('community.realtime.unavailable')}
          </Text>
        </View>
      )

    if (
      feedState === 'loading' ||
      (feedState === 'ready' && spotlight.status === 'loading')
    ) {
      return (
        <View
          style={styles.skeletonsContainer}
          accessibilityLabel={t('community.feed.loading')}
        >
          {[1].map((index) => (
            <View
              key={index}
              style={[
                styles.skeletonCard,
                { backgroundColor: palette.card, borderColor: palette.line },
              ]}
              testID="community-feed-skeleton"
            >
              <View
                style={[styles.skeletonHeader, { backgroundColor: palette.cardMuted }]}
              />
              <View
                style={[styles.skeletonImage, { backgroundColor: palette.cardMuted }]}
              />
              <View
                style={[styles.skeletonFooter, { backgroundColor: palette.cardMuted }]}
              />
            </View>
          ))}
        </View>
      )
    }

    if (feedState === 'error') {
      return (
        <View style={styles.stateContainer} testID="community-feed-error">
          <Text style={[styles.stateTitle, { color: palette.ink }]}>
            {t('community.feed.errorTitle')}
          </Text>
          <Text
            style={[styles.stateBody, styles.centeredText, { color: palette.inkMuted }]}
          >
            {feedErrorMessage}
          </Text>
          <TouchableOpacity
            testID="community-feed-retry"
            style={[
              styles.primaryButton,
              {
                backgroundColor: palette.page,
                borderColor: palette.lineStrong,
                borderWidth: 1,
              },
            ]}
            onPress={handleRetry}
            accessibilityRole="button"
            accessibilityLabel={t('community.feed.retry')}
          >
            <Text style={[styles.primaryButtonText, { color: palette.ink }]}>
              {t('community.feed.retry')}
            </Text>
          </TouchableOpacity>
        </View>
      )
    }

    return (
      <View style={styles.stateContainer} testID="community-feed-empty">
        <Text
          ref={emptyFeedTitle}
          accessible
          accessibilityRole="header"
          style={[styles.stateTitle, { color: palette.ink }]}
        >
          {t(climateEmpty ? 'community.calm.climateEmpty' : 'community.feed.emptyTitle')}
        </Text>
        {!climateEmpty && (
          <Text
            style={[styles.stateBody, styles.centeredText, { color: palette.inkMuted }]}
          >
            {t('community.feed.emptyBody')}
          </Text>
        )}
        {climateEmpty ? (
          <TouchableOpacity
            testID="community-clear-filters"
            accessibilityRole="button"
            style={[styles.outlineButton, { borderColor: palette.inkMuted }]}
            onPress={() => handleSelectMode('all')}
          >
            <Text style={[styles.outlineButtonText, { color: palette.ink }]}>
              {t('community.calm.seeAllClimates')}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            testID="community-feed-empty-cta"
            style={[
              styles.primaryButton,
              {
                backgroundColor: palette.page,
                borderColor: palette.lineStrong,
                borderWidth: 1,
              },
            ]}
            onPress={(event) =>
              openPostSheet(
                false,
                event.currentTarget as unknown as ComponentRef<typeof View> | null
              )
            }
            accessibilityRole="button"
            accessibilityLabel={t('community.share')}
          >
            <Text style={[styles.primaryButtonText, { color: palette.ink }]}>
              {t('community.share')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }

  const renderAuthorStates = () => {
    if (!communityAvailable || authorStates.length === 0) {
      return null
    }
    return (
      <View
        style={[
          styles.authorStates,
          { backgroundColor: palette.card, borderColor: palette.line },
        ]}
        testID="community-author-states"
      >
        <Text style={[styles.authorStatesTitle, { color: palette.ink }]}>
          {t('community.feed.yourPostsTitle')}
        </Text>
        <Text style={[styles.stateBody, { color: palette.inkMuted }]}>
          {t('community.feed.yourPostsBody')}
        </Text>
        {authorStates.map((authorState) => (
          <View
            key={authorState.id}
            testID={`community-author-state-${authorState.id}`}
            accessible
            accessibilityRole="summary"
            style={[styles.authorStateRow, { borderColor: palette.line }]}
          >
            <Text
              testID={`community-author-state-status-${authorState.id}`}
              style={[styles.authorStateStatus, { color: palette.ink }]}
            >
              {t(`community.status.${authorState.status}`)}
            </Text>
            {EXPLAINED_AUTHOR_STATES.has(authorState.status) ? (
              <Text
                testID={`community-author-state-explanation-${authorState.id}`}
                style={[styles.stateBody, { color: palette.inkMuted }]}
              >
                {t(`community.removed.${authorState.status}`)}
              </Text>
            ) : null}
            {authorState.title ? (
              <Text
                testID={`community-author-state-title-${authorState.id}`}
                style={[styles.authorStateStatus, { color: palette.ink }]}
              >
                {authorState.title}
              </Text>
            ) : null}
            {authorState.moderationReason ? (
              <Text
                testID={`community-author-state-reason-${authorState.id}`}
                style={[styles.stateBody, { color: palette.inkMuted }]}
              >
                {moderationReasonText(authorState.moderationReason, t)}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    )
  }

  /**
   * The spotlight reuses the feed card with every control. Inside the detail,
   * comments and report first close the sheet and return focus to the card's
   * rank in the module when they finish.
   */
  const updateSavedText = (postId: string, text: SavedCommunityText) => {
    postTextLedger.record({ id: postId, ...text, status: 'published' })
    const update = (post: CommunityFeedItem | null) =>
      post?.id === postId && (post.textRevision ?? 0) <= text.textRevision
        ? { ...post, ...text }
        : post
    newLooksRef.current = newLooksRef.current.map((item) => update(item)!)
    setNewLooks(newLooksRef.current)
    setItems((previous) => previous.map((item) => update(item)!))
    setDeepLinkPost(update)
    spotlight.applyText(postId, text)
  }

  const exportFeedPhoto = (postId: string, opener: () => number | null) => {
    const eligiblePost = () => {
      const post =
        realtimeItems.current.find((row) => row.id === postId) ??
        (realtimeDeepLink.current?.id === postId ? realtimeDeepLink.current : null)
      return post?.author.isSelf && isPublishedCommunityPhoto(post) ? post : null
    }
    if (Platform.OS !== 'ios') {
      const getOpener = () => (eligiblePost() ? opener() : null)
      const share = feedDetailShare.current
      if (
        androidPresentationRoot &&
        share?.postId === postId &&
        reopenDetailShareCardPresentation(
          androidPresentationRoot,
          share.access,
          getOpener
        )
      )
        return
      const access = openShareCard(postId, getOpener)
      if (access) feedDetailShare.current = { postId, access }
      return
    }
    const detailOpener = feedDetailOpenerRef.current
    closeFeedDetail(() =>
      openShareCard(postId, opener, () => {
        const post = eligiblePost()
        if (!post) return false
        feedDetailOpenerRef.current = detailOpener
        restoringFeedExport.current = true
        setFeedDetail(post)
        return true
      })
    )
  }

  const restoreFeedExportFocus = () => {
    if (!restoringFeedExport.current) return false
    restoringFeedExport.current = false
    const target = safeFindNodeHandle(feedExportButton.current)
    if (!target) return false
    focusShareCardElement(target)
    return true
  }

  const renderFeedDetailCard = (post: CommunityFeedItem) => (
    <CommunityCard
      exportButtonRef={feedExportButton}
      onExport={exportFeedPhoto}
      onComments={(target) => {
        notificationIntentRef.current++
        closeFeedDetail(() => setCommentsPostId(target.id))
      }}
      reactionControls={reactionState.controls(post.id)}
      item={post}
      onTextSaved={updateSavedText}
      textEditingEnabled={communityAvailable && screenFocused}
      isReported={reportedPostIds.has(post.id)}
      onReport={(target) => closeFeedDetail(() => handleReportPost(target))}
      onWithdraw={(target) => closeFeedDetail(() => void handleWithdrawPost(target))}
      onImageExpiry={handleImageExpiry}
    />
  )

  const renderSpotlightCard = (
    post: CommunityReactionSpotlightItem,
    inDetail: boolean,
    highlighted = false
  ) => {
    const viaDetail = (action: () => void) =>
      inDetail ? closeSpotlightDetail(action) : action()
    return (
      <CommunityCard
        feedCard={!inDetail}
        isHighlighted={highlighted}
        feedTitleRef={
          inDetail
            ? undefined
            : (node) => {
                registerSpotlightTitle(post.id, node)
                if (highlighted) {
                  targetRef.current = node
                  focusNotificationTitle()
                }
              }
        }
        onExport={
          inDetail
            ? (postId, opener) => viaDetail(() => openShareCard(postId, opener))
            : undefined
        }
        onComments={
          inDetail
            ? (target) => {
                notificationIntentRef.current++
                viaDetail(() => setCommentsPostId(target.id))
              }
            : undefined
        }
        reactionControls={reactionState.controls(post.id)}
        item={reactionState.current(post)}
        shopSurface="community_spotlight"
        isReported={reportedPostIds.has(post.id)}
        onReport={(target, opener) =>
          viaDetail(() => {
            spotlightReturnRef.current = spotlightRankRefs.current.get(target.id) ?? null
            handleReportPost(target, opener)
          })
        }
        onWithdraw={(target) => viaDetail(() => void handleWithdrawPost(target))}
        onTextSaved={updateSavedText}
        textEditingEnabled={communityAvailable && screenFocused}
        // Only this post is re-read, so every loaded page and the reader's place
        // survive a fresh signed image URL.
        onImageExpiry={(target) => spotlight.refreshItem(target.id)}
        onOpen={inDetail ? undefined : () => handleOpenSpotlight(post)}
      />
    )
  }

  const renderLeadNotices = () => (
    <View>
      {bannerMessage ? (
        <InfoBanner
          ref={noticeRef}
          message={bannerMessage}
          onDismiss={dismissBanner}
          liveRegion={!spotlightNotice}
        />
      ) : null}
      {actionErrorMessage ? (
        <View
          testID="community-action-error"
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[
            styles.errorPanel,
            { backgroundColor: palette.dangerSurface, borderColor: palette.dangerLine },
          ]}
        >
          <Text style={[styles.errorText, { color: palette.dangerInk }]}>
            {actionErrorMessage}
          </Text>
        </View>
      ) : null}
      {renderAuthorStates()}
    </View>
  )

  const unresolvedClimateNotice =
    servedMode === 'auto' && !bandResolved && bandUnresolvedReason ? (
      <View
        testID="community-band-unresolved"
        style={[
          styles.infoPanel,
          { backgroundColor: palette.card, borderColor: palette.line },
        ]}
      >
        <Text style={[styles.stateBody, { color: palette.ink }]}>
          {t(`community.band.unresolved.${bandUnresolvedReason}`)}
        </Text>
        {bandUnresolvedReason === 'no_location' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/locations?guided=1')}
            style={[
              styles.outlineButton,
              styles.bandAction,
              { borderColor: palette.inkMuted },
            ]}
            testID="community-add-location"
          >
            <Text style={[styles.outlineButtonText, { color: palette.ink }]}>
              {t('locations.guided.add')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    ) : null

  const spotlightEntryShown =
    communityAvailable &&
    Boolean(sessionScope) &&
    (rankedRows.length > 0 || spotlight.status === 'error' || spotlight.hasMore)
  const showPhotoBrowser =
    latestModeReady && (activePhoto !== undefined || nextCursor !== null)
  const atLastLoaded = activeIndex >= latestRows.length - 1
  const previousPhotoDisabled = activeIndex <= 0
  const nextPhotoDisabled =
    atLastLoaded && (nextCursor === null || isLoadingMore || isRefreshing)
  // React Native Web overwrites Pressable's aria-disabled from its disabled prop.
  // Set the web host's assistive state while the live controls keep keyboard focus.
  // Only a host that has the DOM attribute methods: React Native 0.83 defines a global
  // HTMLElement that native host nodes pass without having them (PR 347, Android Expo Go render
  // error on the Community tab), so the methods themselves are the check.
  useLayoutEffect(() => {
    const syncDisabled = (node: ComponentRef<typeof View> | null, disabled: boolean) => {
      const host = node as unknown as Partial<
        Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>
      > | null
      if (
        typeof host?.setAttribute !== 'function' ||
        typeof host.removeAttribute !== 'function'
      )
        return
      if (disabled) host.setAttribute('aria-disabled', 'true')
      else host.removeAttribute('aria-disabled')
    }
    syncDisabled(previousPhotoControl.current, previousPhotoDisabled)
    syncDisabled(nextPhotoControl.current, nextPhotoDisabled)
  }, [nextPhotoDisabled, previousPhotoDisabled, showPhotoBrowser, spotlightOpen])
  const edgeErrorMessage = edgeError
    ? communityErrorTranslation(edgeError, 'community.error.load', locale)
    : edgeStalled && atLastLoaded
      ? { key: 'community.error.load', options: {} }
      : null
  const edgeErrorText = edgeErrorMessage
    ? t(edgeErrorMessage.key, edgeErrorMessage.options)
    : null
  const spokenEdgeError = useRef<unknown>(null)
  const edgeErrorOwner = edgeError ?? (edgeStalled && atLastLoaded ? nextCursor : null)
  useEffect(() => {
    if (!edgeErrorOwner) spokenEdgeError.current = null
    if (Platform.OS !== 'ios' || !edgeErrorText || !screenFocused || spotlightOpen) return
    if (spokenEdgeError.current === edgeErrorOwner) return
    spokenEdgeError.current = edgeErrorOwner
    AccessibilityInfo.announceForAccessibility(edgeErrorText)
  }, [edgeErrorOwner, edgeErrorText, screenFocused, spotlightOpen])

  const renderPhotoControl = (direction: 'previous' | 'next', disabled: boolean) => {
    const label = t(
      direction === 'next' && atLastLoaded && edgeStalled
        ? 'community.feed.retry'
        : `community.photoBrowser.${direction}`
    )
    // iOS can expose the Next button's paragraph as a second element after live font scaling.
    const labelButton = Platform.OS === 'ios' && direction === 'next'
    return (
      <Pressable
        testID={`community-feed-${direction}`}
        ref={direction === 'previous' ? previousPhotoControl : nextPhotoControl}
        accessible
        focusable
        accessibilityRole="button"
        accessibilityLabel={labelButton ? label : undefined}
        accessibilityState={{ disabled }}
        style={[
          styles.outlineButton,
          styles.photoControl,
          { borderColor: palette.inkMuted },
        ]}
        onPress={() => browsePhoto(direction)}
      >
        <Text
          accessible={labelButton ? false : undefined}
          style={[
            styles.outlineButtonText,
            { color: disabled ? palette.inkMuted : palette.ink },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    )
  }

  const renderPhotoHeader = () => (
    <View style={styles.photoHeader}>
      <Text
        accessibilityRole="header"
        style={[styles.stateTitle, { color: palette.ink }]}
      >
        {t('community.photoBrowser.latest')}
      </Text>
      <View style={styles.photoControls}>
        {renderPhotoControl('previous', previousPhotoDisabled)}
        {renderPhotoControl('next', nextPhotoDisabled)}
      </View>
      {isLoadingMore && (
        <Text style={[styles.stateBody, { color: palette.inkMuted }]}>
          {t('community.feed.loadingMore')}
        </Text>
      )}
      {edgeErrorText && (
        <Text
          testID="community-feed-next-error"
          accessibilityRole="alert"
          accessibilityLiveRegion={Platform.OS === 'android' ? 'assertive' : undefined}
          style={[styles.stateBody, { color: palette.dangerInk }]}
        >
          {edgeErrorText}
        </Text>
      )}
      {atLastLoaded && nextCursor === null && activePhoto && (
        <Text style={[styles.stateBody, { color: palette.inkMuted }]}>
          {t('community.photoBrowser.end')}
        </Text>
      )}
    </View>
  )

  const renderHeaderComponent = () => {
    if (spotlightOpen && !bannedSanction) {
      return (
        <View style={styles.photoHeader}>
          <Pressable
            testID="community-spotlight-back"
            accessible
            focusable
            accessibilityRole="button"
            style={[
              styles.outlineButton,
              styles.photoControl,
              { borderColor: palette.inkMuted },
            ]}
            onPress={() => {
              returningToLatest.current = true
              pendingSpotlightHeading.current = false
              pendingSpotlightFocus.current = null
              if (spotlight.focusRequest)
                spotlight.acknowledgeFocusRequest(spotlight.focusRequest.serial)
              setSpotlightOpen(false)
            }}
          >
            <Text style={[styles.outlineButtonText, { color: palette.ink }]}>
              {t('community.spotlight.back')}
            </Text>
          </Pressable>
          <Text
            ref={spotlightHeadingRef}
            accessible
            accessibilityRole="header"
            style={[styles.stateTitle, { color: palette.ink }]}
          >
            {t('community.spotlight.eyebrow')}
          </Text>
          {spotlightNotice && renderLeadNotices()}
        </View>
      )
    }
    return (
      <View>
        {communityAvailable &&
          activeChallenge &&
          !dismissedChallenges.has(activeChallenge.id) && (
            <CommunityChallengeBanner
              challenge={activeChallenge}
              onParticipate={(opener) => openPostSheet(true, opener)}
              onDismiss={() => {
                setDismissedChallenges((previous) =>
                  new Set(previous).add(activeChallenge.id)
                )
                focusNode(climateTriggerRef.current)
              }}
            />
          )}
        {spotlightNotice && renderLeadNotices()}
        {spotlightEntryShown && (
          <View style={styles.spotlightEntry}>
            <Pressable
              ref={spotlightEntryRef}
              testID="community-spotlight-entry"
              accessible
              focusable
              accessibilityRole="button"
              style={[
                styles.outlineButton,
                styles.photoControl,
                { borderColor: palette.inkMuted },
              ]}
              onPress={() => {
                photoNavigation.current++
                latestScroll.current = scrollOffset.current
                pendingSpotlightHeading.current = true
                setEdgeError(null)
                setSpotlightOpen(true)
              }}
            >
              <Text style={[styles.outlineButtonText, { color: palette.ink }]}>
                {t('community.spotlight.eyebrow')}
              </Text>
            </Pressable>
          </View>
        )}
        {showPhotoBrowser && renderPhotoHeader()}
        {latestModeReady && !showPhotoBrowser && (
          <Text
            accessibilityRole="header"
            style={[styles.stateTitle, { color: palette.ink }]}
          >
            {t('community.photoBrowser.latest')}
          </Text>
        )}
      </View>
    )
  }

  const renderFeedRow = (item: CommunityFeedItem, index: number) => {
    const ranked = isRankedLook(item)
    const highlighted = item.id === deepLinkPost?.id
    return (
      <View>
        <View testID={firstContentId(index === 0)}>
          {ranked ? (
            <View testID={`community-spotlight-item-${item.id}`}>
              {renderSpotlightCard(item, false, highlighted)}
            </View>
          ) : (
            <View
              ref={activeCardRef}
              collapsable={false}
              testID={highlighted ? `highlighted-community-card-${item.id}` : undefined}
              style={highlighted ? styles.highlightSection : undefined}
            >
              <CommunityCard
                feedCard
                reactionControls={reactionState.controls(item.id)}
                item={item}
                isHighlighted={highlighted}
                isReported={reportedPostIds.has(item.id)}
                feedTitleRef={(node) => {
                  if (node) cardRefs.current.set(item.id, node)
                  else cardRefs.current.delete(item.id)
                  if (highlighted) {
                    targetRef.current = node
                    focusNotificationTitle()
                  }
                }}
                onReport={handleReportPost}
                onWithdraw={handleWithdrawPost}
                onImageExpiry={handleImageExpiry}
                onOpen={handleOpenCard}
                onBrowse={browsePhoto}
              />
            </View>
          )}
        </View>
        {index === 0 && !spotlightOpen && !spotlightNotice ? renderLeadNotices() : null}
      </View>
    )
  }

  const renderExampleInspiration = () => {
    if (
      communityAvailable &&
      !bannedSanction &&
      feedState === 'ready' &&
      !climateEmpty &&
      latestRows.every((post) => post.author.isSelf)
    ) {
      return (
        <CommunityExampleInspiration
          band={
            servedMode === 'auto' ? viewerBand : servedMode === 'all' ? null : servedMode
          }
          locale={locale}
          palette={palette}
        />
      )
    }
    return null
  }

  const renderSpotlightPaging = () => {
    if (spotlight.status !== 'error' && !spotlight.hasMore) return null
    const retryFirst = spotlight.status === 'error'
    const retry = retryFirst || spotlight.loadMoreFailed
    const id = retryFirst
      ? 'retry'
      : spotlight.loadMoreFailed
        ? 'more-retry'
        : 'view-more'
    const label = t(retry ? 'community.spotlight.retry' : 'community.spotlight.viewMore')
    return (
      <View style={styles.loadingMoreContainer}>
        {retry && (
          <Text
            accessibilityRole="alert"
            style={[styles.stateBody, { color: palette.dangerInk }]}
            testID={
              retryFirst ? 'community-spotlight-error' : 'community-spotlight-more-error'
            }
          >
            {t('community.spotlight.error')}
          </Text>
        )}
        <TouchableOpacity
          testID={`community-spotlight-${id}`}
          accessibilityRole="button"
          disabled={spotlight.isLoadingMore || spotlight.isReplacing}
          style={[styles.outlineButton, { borderColor: palette.inkMuted }]}
          onPress={retryFirst ? spotlight.reload : spotlight.loadMore}
        >
          <Text style={[styles.outlineButtonText, { color: palette.ink }]}>
            {spotlight.isLoadingMore ? t('community.spotlight.loadingMore') : label}
          </Text>
        </TouchableOpacity>
      </View>
    )
  }

  const renderNewLooksOverlay = () => {
    if (newLooks.length === 0 || !communityAvailable || spotlightOpen) return null
    return (
      <View pointerEvents="box-none" style={styles.newLooksOverlay}>
        <TouchableOpacity
          ref={newLooksPill}
          testID="community-new-looks-pill"
          accessibilityRole="button"
          onFocus={() => {
            newLooksPillFocused.current = true
          }}
          onBlur={() => {
            newLooksPillFocused.current = false
          }}
          style={[styles.primaryButton, { backgroundColor: palette.inverse }]}
          disabled={isInsertingLooks}
          onPress={() => {
            void insertNewLooks()
          }}
        >
          <Text style={{ color: palette.onInverse }}>
            {t('community.realtime.showNewLooks', { count: newLooks.length })}
          </Text>
        </TouchableOpacity>
      </View>
    )
  }

  const feedSurfaceTestId = spotlightOpen
    ? communityAvailable
      ? 'community-spotlight-surface'
      : undefined
    : showPhotoBrowser
      ? 'community-feed-photo-browser'
      : undefined
  const showEmptyFeed = !communityAvailable || (!spotlightOpen && !showPhotoBrowser)
  const renderFeedViewport = () => (
    <>
      {!bannedSanction && !spotlightOpen && (
        <CommunityFilterChips
          selectedMode={servedMode}
          triggerRef={climateTriggerRef}
          onSelectMode={handleSelectMode}
          viewerBand={bandResolved ? viewerBand : null}
          active={screenFocused}
        >
          {unresolvedClimateNotice}
        </CommunityFilterChips>
      )}

      <ScreenGate
        screen="community"
        ready={communityGateReady}
        style={styles.feedArea}
        onOpenChange={setCommunityGateOpen}
      >
        <View
          style={styles.feedArea}
          testID={feedSurfaceTestId}
          pointerEvents={modalOpen ? 'none' : 'auto'}
        >
          <FlatList
            ref={feedScroll.listRef}
            testID="community-feed-list"
            data={feedRows}
            onScroll={(event) => {
              scrollOffset.current = event.nativeEvent.contentOffset.y
              feedScroll.onScroll(event)
            }}
            onScrollBeginDrag={feedScroll.onScrollBeginDrag}
            onContentSizeChange={feedScroll.onContentSizeChange}
            scrollEventThrottle={16}
            keyExtractor={(item) => item.id}
            renderItem={({ item, index }) => renderFeedRow(item, index)}
            onScrollToIndexFailed={({ averageItemLength, index }) =>
              feedListRef.current?.scrollToOffset({
                offset: averageItemLength * index,
                animated: false,
              })
            }
            refreshControl={
              <RefreshControl
                refreshing={spotlightOpen ? spotlight.isReplacing : isRefreshing}
                onRefresh={spotlightOpen ? reloadSpotlight : handleRefresh}
                tintColor={palette.ink}
              />
            }
            ListHeaderComponent={renderHeaderComponent()}
            // Elements keep the empty state and the load-more control mounted across
            // renders; a fresh function per render would remount them and drop focus.
            // Story CC-7.11 P5: with no cards, the empty state is the first own content.
            ListEmptyComponent={
              <View>
                {showEmptyFeed && (
                  <View testID={firstContentId(true)}>{renderEmptyComponent()}</View>
                )}
                {!spotlightOpen && !spotlightNotice && renderLeadNotices()}
              </View>
            }
            ListFooterComponent={
              <>
                {communityAvailable && spotlightOpen && renderSpotlightPaging()}
                {!spotlightOpen && renderExampleInspiration()}
                <View style={styles.footerSpacing} />
              </>
            }
            contentContainerStyle={styles.listContent}
          />
        </View>
        {renderNewLooksOverlay()}
      </ScreenGate>
    </>
  )

  const renderDialogs = () => (
    <>
      <CommunityReportModal
        suspended={!communityAvailable}
        visible={reportingPost !== null}
        post={reportingPost}
        errorMessage={reportErrorMessage}
        isSubmitting={isSubmittingReport}
        onClose={closeReportModal}
        onSubmit={handleSubmitReport}
        returnFocusRef={reportOpenerRef}
      />

      <CommunityCommentsSheet
        postId={sheetPostId(commentsPostId, communityAvailable, screenFocused)}
        target={commentsPostId === deepLinkPost?.id ? commentTarget : undefined}
        state={comments}
        drafts={commentDrafts}
        member={sessionScope ?? null}
        locale={locale}
        onClose={() => {
          const intent = ++notificationIntentRef.current
          setCommentTarget(undefined)
          setCommentsPostId(null)
          if (!commentsPostId) return
          comments.retireFocus(commentsPostId)
          // Resolve after the modal closes. Verification or a ranked promotion can remount the
          // title while the thread is open, so use the current host node for the same post.
          requestAnimationFrame(() => {
            if (
              !screenFocusedRef.current ||
              sessionScopeRef.current !== sessionScope ||
              notificationIntentRef.current !== intent
            )
              return
            const title =
              cardRefs.current.get(commentsPostId) ??
              spotlightRankRefs.current.get(commentsPostId)
            const node = safeFindNodeHandle(title)
            if (node) AccessibilityInfo.setAccessibilityFocus(node)
          })
        }}
      />
      <CommunitySpotlightDetail
        item={spotlightDetailForVisit(
          spotlightDetailItem,
          communityAvailable,
          retainedSpotlight.active
        )}
        onClose={() => closeSpotlightDetail()}
        onDismissed={runPendingSpotlightAction}
        renderCard={(post) => renderSpotlightCard(post, true)}
        fallbackTitle={t('community.spotlight.eyebrow')}
        returnFocusRef={spotlightDetailOpenerRef}
      />
      <CommunitySpotlightDetail
        testID="community-post-detail"
        item={spotlightDetailForVisit(feedDetailItem, communityAvailable, screenFocused)}
        onClose={() => closeFeedDetail()}
        onDismissed={runPendingSpotlightAction}
        renderCard={renderFeedDetailCard}
        restoreActionFocus={restoreFeedExportFocus}
        fallbackTitle={t('community.feed.detailTitle')}
        returnFocusRef={feedDetailOpenerRef}
      />
      <ScreenShareCardComposer
        key={webShareCardVisit}
        source={shareCardSource}
        sourceAccess={shareCardInvoker.current.access}
        open={
          shareCardOpen && shareCardInvoker.current.member === mobileApplicationUserId()
        }
        onClose={() => setShareCardOpen(false)}
        onRestoreFocus={() => {
          if (
            !screenFocusedRef.current ||
            shareCardInvoker.current.member !== mobileApplicationUserId()
          )
            return
          if (shareCardInvoker.current.resumeDetail?.()) return
          const node =
            shareCardInvoker.current.node?.() ?? shareCardHeadingNode('community')
          focusShareCardElement(node)
        }}
      />
      <CommunityPostSheet
        key={sessionScope ?? 'anonymous'}
        suspended={!communityAvailable}
        visible={isPostSheetVisible}
        challenge={activeChallenge}
        defaultChallengeOptIn={challengeOptIn}
        onClose={closePostSheet}
        onPublished={handlePostPublished}
        returnFocusRef={postSheetOpenerRef}
      />
    </>
  )

  return (
    <SponsoredCtaImpressions focused={screenFocused}>
      <View
        style={[styles.container, { backgroundColor: palette.page }]}
        testID="community-screen"
      >
        <LiveFontMountMarker scope="community" />
        {renderFeedViewport()}
        {renderDialogs()}
      </View>
    </SponsoredCtaImpressions>
  )
}

/** Story CC-7.7 D3: whether the Community gate's reads (first feed page, Spotlight) settled. */
export function communityGateSettled({
  available,
  feedState,
  sessionScope,
  spotlightStatus,
}: {
  available: boolean
  feedState: FeedState
  sessionScope: string | null | undefined
  spotlightStatus: SpotlightStatus
}): boolean {
  // Lost access or a ban owns the screen: there is nothing more to wait for.
  if (!available) return true
  if (feedState === 'loading' || sessionScope === undefined) return false
  // Signed out, the Spotlight idles and renders nothing.
  if (sessionScope === null) return true
  return spotlightStatus !== 'loading' && spotlightStatus !== 'idle'
}

const styles = StyleSheet.create({
  spotlightEntry: { paddingHorizontal: space[4], marginBottom: space[2] },
  photoHeader: { gap: 8, marginBottom: space[3], paddingHorizontal: space[4] },
  photoControls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photoControl: {
    alignSelf: 'flex-start',
    minHeight: 44,
    minWidth: 44,
    maxWidth: '100%',
  },
  container: {
    flex: 1,
  },
  topBarAction: {
    flexShrink: 1,
    paddingEnd: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    flexShrink: 1,
  },
  listContent: {
    paddingBottom: 24,
  },
  feedArea: {
    flex: 1,
  },
  newLooksOverlay: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1,
  },
  primaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 9999,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  outlineButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  highlightSection: {
    marginTop: 12,
  },
  bandAction: {
    alignSelf: 'flex-start',
    marginTop: 12,
  },
  infoPanel: {
    marginHorizontal: TAB_BODY_INSET,
    marginTop: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorPanel: {
    marginHorizontal: TAB_BODY_INSET,
    marginTop: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 14,
    fontWeight: '600',
  },
  authorStates: {
    marginHorizontal: TAB_BODY_INSET,
    marginTop: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  authorStatesTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  authorStateRow: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 8,
    gap: 4,
  },
  authorStateStatus: {
    fontSize: 14,
    fontWeight: '700',
  },
  skeletonsContainer: {
    paddingHorizontal: TAB_BODY_INSET,
    gap: 16,
    marginTop: 12,
  },
  skeletonCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  skeletonHeader: {
    height: 32,
    width: '50%',
    borderRadius: 8,
    marginBottom: 12,
  },
  skeletonImage: {
    height: 240,
    borderRadius: 12,
    marginBottom: 12,
  },
  skeletonFooter: {
    height: 24,
    width: '70%',
    borderRadius: 8,
  },
  stateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
    gap: 12,
  },
  stateTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  centeredText: {
    textAlign: 'center',
  },
  loadingMoreContainer: {
    paddingVertical: 16,
    alignItems: 'center',
    gap: 8,
  },
  footerSpacing: {
    height: 16,
  },
})
