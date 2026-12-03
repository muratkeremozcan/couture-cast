import {
  CommunityPostTextEditor,
  type SavedCommunityText,
} from './community-post-text-editor'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import type { ReactionControls } from '@couture/api-client'
import { CommunityReactions } from './community-reactions'
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react'
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { communityPhotoSwipeIntent, communityPhotoSwipeYields } from '@couture/utils'
import { useTranslation } from 'react-i18next'
import type {
  AffiliateCommunitySurface,
  CommunitySponsoredFeedItem as CommunityFeedItem,
} from '@couture/api-client/contracts/http'
import { useHeroPalette } from '@/components/hero/hero-theme'
import { useGlyphBox } from '@/components/glyph-box'
import { resolveRenderableCommunitySponsorship } from '@/src/lib/commerce'
import { useSponsoredCtaShown } from '@/src/features/community/sponsored-cta-shown'
import { CommunitySponsoredShop, withDisclosure } from './community-sponsored-shop'

// Story CC-7.9 D3: the card reads every color from the D2 roles. Withdraw is the destructive
// fill (`danger` with `onDanger`); the highlighted card and the Sponsored pill are markers, so
// they use `inverse` and gold stays with the five gold roles.

/**
 * A signed image URL that is already expired is refreshed by asking the screen to
 * refetch the feed, and a refetch produces new item objects. The first draft ran
 * that from an effect keyed on the whole `item`, so every refetch re-armed the
 * effect: an unbounded loop. The effect now keys on `item.id` and
 * `imageAccess.expiresAt` alone, the attempts are capped, and the card settles
 * into a visible "image unavailable" state with a manual retry once the budget is
 * spent. Only an image that actually loads resets the budget: an unexpired URL
 * can still fail (unreachable host, broken object), and treating it as valid made
 * the budget reset on every refresh, so the card never reached its fallback.
 * A load that settles neither way within IMAGE_LOAD_TIMEOUT_MS counts as a failure:
 * an unanswering host fires no onError on some Android stacks, which otherwise left
 * a blank placeholder forever. A new URL on an unavailable card (a feed refetch from
 * anywhere) is probed with `Image.prefetch` and shown only once reachable, without
 * restoring the budget, so a recovered host needs no manual retry and an unreachable
 * one never flickers back to a placeholder.
 */
const MAX_IMAGE_REFRESH_ATTEMPTS = 2
const IMAGE_REFRESH_BACKOFF_MS = [0, 4000]
/** setTimeout's largest delay (2^31 - 1 ms, about 24.8 days); a longer one fires at once. */
const MAX_TIMER_DELAY_MS = 2_147_483_647
export const IMAGE_LOAD_TIMEOUT_MS = 15_000

interface CommunityCardMediaProps {
  postId: string
  imageUri: string
  label: string
  isUnavailable: boolean
  isLoaded: boolean
  onError: () => void
  onLoad: () => void
  onRetry: () => void
  onOpen: (opener: ComponentRef<typeof Image> | null) => void
  onBrowse?: (direction: 'previous' | 'next') => void
}

function CommunityCardMedia({
  postId,
  imageUri,
  label,
  isUnavailable,
  isLoaded,
  onError,
  onLoad,
  onRetry,
  onOpen,
  onBrowse,
}: CommunityCardMediaProps) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  const imageRef = useRef<ComponentRef<typeof Image>>(null)
  const browseRef = useRef(onBrowse)
  browseRef.current = onBrowse
  const yielded = useRef(false)
  const beforeGrant = useRef({ dx: 0, dy: 0 })
  const [swipe] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponderCapture: (_event, { numberActiveTouches }) => {
        yielded.current = numberActiveTouches !== 1
        return false
      },
      onMoveShouldSetPanResponderCapture: (_event, gesture) => {
        if (!browseRef.current || yielded.current) return false
        const { dx, dy, numberActiveTouches } = gesture
        yielded.current = numberActiveTouches !== 1 || communityPhotoSwipeYields(dx, dy)
        if (yielded.current || Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 2)
          return false
        // PanResponder starts a new displacement origin when it grants ownership.
        beforeGrant.current = { dx, dy }
        return true
      },
      onPanResponderStart: (_event, { numberActiveTouches }) => {
        if (numberActiveTouches > 1) yielded.current = true
      },
      onPanResponderMove: (_event, { numberActiveTouches }) => {
        if (numberActiveTouches > 1) yielded.current = true
      },
      onPanResponderRelease: (_event, { dx, dy }) => {
        if (yielded.current) return
        const direction = communityPhotoSwipeIntent(
          beforeGrant.current.dx + dx,
          beforeGrant.current.dy + dy
        )
        if (direction) browseRef.current?.(direction)
      },
    })
  )

  return (
    <View
      style={[styles.imageContainer, { backgroundColor: palette.cardMuted }]}
      {...(onBrowse ? swipe.panHandlers : undefined)}
    >
      {isUnavailable ? (
        <View
          style={styles.imageFallback}
          testID={`community-card-image-unavailable-${postId}`}
        >
          <Text style={[styles.imageFallbackText, { color: palette.ink }]}>
            {t('community.card.imageUnavailable')}
          </Text>
          <TouchableOpacity
            testID={`community-card-image-retry-${postId}`}
            accessibilityRole="button"
            accessibilityLabel={t('community.card.imageRetry')}
            onPress={onRetry}
            style={[styles.secondaryButton, { borderColor: palette.inkMuted }]}
          >
            <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>
              {t('community.card.imageRetry')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        /*
         * The open affordance is the photo, not the whole card, and the wrapper is
         * explicitly NOT `accessible`. A pressable that grouped the card, or even
         * just its media, would make iOS announce one element and swallow both the
         * alt text below and the moderation controls further down.
         *
         * VoiceOver activates the element it is focused on, which is the image, so
         * the open has to be reachable from the image itself as well as from the
         * touch target wrapping it. `onAccessibilityTap` is that second path; it is
         * native-only, so no DOM assertion can observe it.
         */
        <Pressable
          testID={`community-card-open-${postId}`}
          accessible={false}
          style={styles.image}
          onPress={() => onOpen(imageRef.current)}
        >
          <Image
            ref={imageRef}
            testID={`community-card-image-${postId}`}
            source={{ uri: imageUri }}
            style={styles.image}
            resizeMode={onBrowse ? 'contain' : 'cover'}
            // Without `accessible`, iOS VoiceOver skips the image entirely and the
            // alt text the author was made to confirm is never announced.
            accessible
            accessibilityRole="image"
            accessibilityLabel={label}
            onAccessibilityTap={() => onOpen(imageRef.current)}
            onError={onError}
            onLoad={onLoad}
          />
          {isLoaded ? (
            // UI automation marker: the image element exists before it loads, so only
            // this proves a load completed. It has no label and takes no touches.
            <View
              testID={`community-card-image-loaded-${postId}`}
              collapsable={false}
              style={styles.loadedMarker}
            />
          ) : null}
        </Pressable>
      )}
    </View>
  )
}

interface CommunityCardActionsProps {
  item: CommunityFeedItem
  isReported: boolean
  onReport: (item: CommunityFeedItem) => void | Promise<void>
  onWithdraw: (item: CommunityFeedItem) => void | Promise<void>
}

function CommunityCardActions({
  item,
  isReported,
  onReport,
  onWithdraw,
}: CommunityCardActionsProps) {
  const { t } = useTranslation()
  const palette = useHeroPalette()

  if (item.author.isSelf) {
    return (
      <TouchableOpacity
        testID={`community-card-withdraw-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={t('community.card.withdraw')}
        style={[styles.withdrawButton, { backgroundColor: palette.danger }]}
        onPress={() => {
          void onWithdraw(item)
        }}
      >
        <Text style={[styles.withdrawButtonText, { color: palette.onDanger }]}>
          {t('community.card.withdraw')}
        </Text>
      </TouchableOpacity>
    )
  }

  // The label carries the reason the control is dead, so a screen reader hears
  // "Reported, dimmed" rather than an unexplained button.
  const label = isReported ? t('community.card.reported') : t('community.card.report')

  // A Pressable: this control is disabled once reported, and react-native-web's
  // disabled TouchableOpacity hands its View a deprecated `pointerEvents` prop.
  return (
    <Pressable
      testID={`community-card-report-${item.id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={isReported}
      disabled={isReported}
      style={({ pressed }) => [
        styles.secondaryButton,
        { borderColor: palette.inkMuted },
        isReported && styles.secondaryButtonSettled,
        pressed && styles.pressed,
      ]}
      onPress={() => {
        void onReport(item)
      }}
    >
      <Text
        style={[
          styles.secondaryButtonText,
          { color: isReported ? palette.inkMuted : palette.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

function CommunityFeedCardSummary({
  item,
  authorName,
  onOpen,
  nearYou,
  titleRef,
  onReport,
  ...actions
}: Omit<CommunityCardActionsProps, 'onReport'> & {
  authorName: string
  onOpen: () => void
  nearYou: boolean
  titleRef?: React.Ref<ComponentRef<typeof View>>
  onReport: CommunityCardProps['onReport']
}) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  const [actionsOpen, setActionsOpen] = useState(false)
  const actionsButton = useRef<ComponentRef<typeof View>>(null)
  const closeActions =
    (action: CommunityCardActionsProps['onReport']) => (post: CommunityFeedItem) => {
      setActionsOpen(false)
      return action(post)
    }
  return (
    <View style={styles.feedSummary}>
      <View style={styles.feedSummaryRow}>
        <View style={styles.feedTitleGroup}>
          {nearYou && (
            <Text
              testID={`community-card-near-you-${item.id}`}
              style={[styles.nearYou, { color: palette.inkMuted }]}
            >
              {t('community.calm.nearYou')}
            </Text>
          )}
          <Pressable
            ref={titleRef}
            accessibilityRole="button"
            onPress={() => onOpen()}
            style={styles.feedOpenTitle}
            testID={`community-card-title-${item.id}`}
          >
            <Text style={[styles.feedTitle, { color: palette.ink }]}>
              {item.title || t('community.card.label', { author: authorName })}
            </Text>
          </Pressable>
          <CommunityCardAuthorMeta item={item} authorName={authorName} />
        </View>
        <Pressable
          ref={actionsButton}
          testID="community-card-actions"
          accessibilityRole="button"
          accessibilityLabel={t('community.calm.cardActions')}
          accessibilityState={{ expanded: actionsOpen }}
          style={styles.moreActions}
          onPress={() => setActionsOpen(!actionsOpen)}
        >
          <Text style={[styles.moreGlyph, { color: palette.ink }]}>⋯</Text>
        </Pressable>
      </View>
      {actionsOpen && (
        <View style={styles.feedActions}>
          <CommunityCardActions
            item={item}
            isReported={actions.isReported}
            onReport={closeActions((post) => onReport(post, actionsButton.current))}
            onWithdraw={closeActions(actions.onWithdraw)}
          />
        </View>
      )}
    </View>
  )
}

export interface CommunityCardProps {
  feedCard?: boolean
  onBrowse?: CommunityCardMediaProps['onBrowse']
  feedTitleRef?: React.Ref<ComponentRef<typeof View>>
  onTextSaved?: (postId: string, text: SavedCommunityText) => void
  textEditingEnabled?: boolean
  onExport?: (postId: string, opener: () => number | null) => void
  exportButtonRef?: React.RefObject<ComponentRef<typeof View> | null>
  onComments?: (item: CommunityFeedItem) => void
  commentsButtonRef?: React.Ref<ComponentRef<typeof View>>
  reactionControls?: ReactionControls
  item: CommunityFeedItem
  /** Settles the report control into its disabled "Reported" state. */
  isReported?: boolean
  /**
   * Story 6.7b: the affiliate surface a sponsored card's click and shown event
   * report. Module and detail cards of the City Spotlight pass
   * `community_spotlight`; every card reached from the feed keeps the default.
   */
  shopSurface?: Extract<
    AffiliateCommunitySurface,
    'community_feed' | 'community_spotlight'
  >
  /** Emphasises the look a notification deep link landed on. Mirrors web's `isHighlighted`. */
  isHighlighted?: boolean
  /** Lets the screen return accessibility focus here when a modal closes. */
  containerRef?: React.Ref<ComponentRef<typeof View>>
  onReport: (
    item: CommunityFeedItem,
    opener?: ComponentRef<typeof View> | null
  ) => void | Promise<void>
  onWithdraw: (item: CommunityFeedItem) => void | Promise<void>
  onImageExpiry?: (item: CommunityFeedItem) => void | Promise<void>
  onOpen?: (
    item: CommunityFeedItem,
    photoOpener?: ComponentRef<typeof Image> | null
  ) => void
}

function CommunityShareAction({
  item,
  onExport,
  exportButtonRef,
}: Pick<CommunityCardProps, 'item' | 'onExport' | 'exportButtonRef'>) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  const localOpener = useRef<ComponentRef<typeof View>>(null)
  const opener = exportButtonRef ?? localOpener
  if (
    !item.author.isSelf ||
    item.status !== 'published' ||
    !item.publishedAt ||
    !onExport
  )
    return null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('shareCard.launcher')}
      testID={`community-share-card-open-${item.id}`}
      ref={opener}
      style={{
        minHeight: 48,
        padding: 12,
        borderColor: palette.lineStrong,
        borderWidth: 1,
      }}
      onPress={() => onExport(item.id, () => safeFindNodeHandle(opener.current))}
    >
      <Text style={{ color: palette.ink }}>{t('shareCard.launcher')}</Text>
    </Pressable>
  )
}

function CommunityCardText({
  item,
  onTextSaved,
  textEditingEnabled,
}: Pick<CommunityCardProps, 'item' | 'onTextSaved' | 'textEditingEnabled'>) {
  const palette = useHeroPalette()
  return (
    <>
      {item.title ? (
        <Text
          accessibilityRole="header"
          style={[styles.caption, { color: palette.ink, fontWeight: '700' }]}
          testID={`community-card-title-${item.id}`}
        >
          {item.title}
        </Text>
      ) : null}
      {item.caption ? (
        <Text
          style={[styles.caption, { color: palette.ink }]}
          testID={`community-card-caption-${item.id}`}
        >
          {item.caption}
        </Text>
      ) : null}
      {onTextSaved && (
        <CommunityPostTextEditor
          key={item.id}
          item={item}
          enabled={Boolean(textEditingEnabled)}
          onSaved={onTextSaved}
        />
      )}
    </>
  )
}

function CommunityCardAuthorMeta({
  item,
  authorName,
}: {
  item: CommunityFeedItem
  authorName: string
}) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  return (
    <View style={styles.authorMeta}>
      <Text
        style={[styles.authorName, { color: palette.ink }]}
        testID={`community-card-author-${item.id}`}
      >
        {authorName}
      </Text>
      {item.status !== 'published' && (
        <Text
          style={[styles.statusBadge, { color: palette.inkMuted }]}
          testID={`community-card-status-${item.id}`}
        >
          {t(`community.status.${item.status}`)}
        </Text>
      )}
      {(item.textRevision ?? 0) > 0 && (
        <Text
          style={[styles.statusBadge, { color: palette.inkMuted }]}
          testID={`community-card-edited-${item.id}`}
        >
          {t('community.card.edited')}
        </Text>
      )}
    </View>
  )
}

export function CommunityCard({
  feedCard = false,
  onBrowse,
  feedTitleRef,
  onTextSaved,
  textEditingEnabled,
  onExport,
  exportButtonRef,
  onComments,
  commentsButtonRef,
  reactionControls,
  item,
  isReported = false,
  shopSurface = 'community_feed',
  isHighlighted = false,
  containerRef,
  onReport,
  onWithdraw,
  onImageExpiry,
  onOpen,
}: CommunityCardProps) {
  const { t } = useTranslation()
  const palette = useHeroPalette()
  const avatarBox = useGlyphBox(32, true)

  const itemId = item.id
  const expiresAt = item.imageAccess.expiresAt
  const imageUrl = item.imageAccess.url

  const [imageState, setImageState] = useState<'ok' | 'unavailable'>('ok')
  const [refreshTick, setRefreshTick] = useState(0)
  const attemptsRef = useRef(0)
  // Whether the rendered image has fired onLoad or onError since its load timer armed.
  const loadSettledRef = useRef(false)
  const [imageLoaded, setImageLoaded] = useState(false)

  // Kept out of the expiry effect's dependency array on purpose: reading the
  // latest item and callback through a ref is what stops a refetch from
  // re-arming the timer with a brand new object identity.
  const latestRef = useRef({ item, onImageExpiry, onOpen })
  useLayoutEffect(() => {
    // A ranked result can reuse an ordinary row. Its next tap belongs to the newly committed card.
    latestRef.current = { item, onImageExpiry, onOpen }
  }, [item, onImageExpiry, onOpen])

  const requestImageRefresh = useCallback(() => {
    if (attemptsRef.current >= MAX_IMAGE_REFRESH_ATTEMPTS) {
      setImageState('unavailable')
      return
    }
    attemptsRef.current += 1
    setRefreshTick((tick) => tick + 1)
    void latestRef.current.onImageExpiry?.(latestRef.current.item)
  }, [])

  const handleImageLoad = useCallback(() => {
    // The image rendered, so the bounded retry budget starts over.
    loadSettledRef.current = true
    attemptsRef.current = 0
    setImageLoaded(true)
  }, [])

  const handleImageError = useCallback(() => {
    loadSettledRef.current = true
    setImageLoaded(false)
    requestImageRefresh()
  }, [requestImageRefresh])

  const handleRetryImage = useCallback(() => {
    attemptsRef.current = 0
    setImageState('ok')
    setRefreshTick((tick) => tick + 1)
  }, [])

  const handleOpen = useCallback((opener?: ComponentRef<typeof Image> | null) => {
    latestRef.current.onOpen?.(latestRef.current.item, opener)
  }, [])

  const shownUrlRef = useRef(imageUrl)
  useEffect(() => {
    if (shownUrlRef.current === imageUrl) return
    shownUrlRef.current = imageUrl
    setImageLoaded(false)
    if (imageState !== 'unavailable') return
    let active = true
    Image.prefetch(imageUrl).then(
      (reachable) => {
        if (active && reachable) setImageState('ok')
      },
      () => undefined
    )
    return () => {
      active = false
    }
  }, [imageUrl, imageState])

  useEffect(() => {
    if (imageState !== 'ok') return
    loadSettledRef.current = false
    const timer = setTimeout(() => {
      if (loadSettledRef.current) return
      loadSettledRef.current = true
      requestImageRefresh()
    }, IMAGE_LOAD_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [imageUrl, imageState, refreshTick, requestImageRefresh])

  useEffect(() => {
    const expiresAtMs = Date.parse(expiresAt)
    if (Number.isNaN(expiresAtMs)) {
      setImageState('unavailable')
      return
    }

    const msUntilExpiry = expiresAtMs - Date.now()
    if (msUntilExpiry > 0) {
      // An unexpired URL is not proof the image loads (the host can be unreachable or
      // the object broken), so only a completed load restores the budget (onLoad).
      // A delay above the 32-bit timer limit fires at once and loops the refresh, so a URL
      // that outlives the limit schedules nothing; the next feed read re-signs it anyway.
      if (msUntilExpiry > MAX_TIMER_DELAY_MS) return
      const timer = setTimeout(requestImageRefresh, msUntilExpiry)
      return () => clearTimeout(timer)
    }

    if (attemptsRef.current >= MAX_IMAGE_REFRESH_ATTEMPTS) {
      setImageState('unavailable')
      return
    }

    const delay =
      IMAGE_REFRESH_BACKOFF_MS[attemptsRef.current] ??
      IMAGE_REFRESH_BACKOFF_MS[IMAGE_REFRESH_BACKOFF_MS.length - 1]
    const timer = setTimeout(requestImageRefresh, delay)
    return () => clearTimeout(timer)
  }, [expiresAt, itemId, refreshTick, requestImageRefresh])

  const authorName = item.author.isSelf
    ? t('community.card.authorSelf')
    : item.author.displayName.trim() || t('community.card.authorFallback')

  const climateLabel = item.climateBand
    ? t(`community.band.${item.climateBand}`)
    : t('community.band.unclassified')

  // Derived from the item alone: only a live, opted-in read carries a block, and
  // the disclosure and the CTA render from the same answer.
  const sponsorship = resolveRenderableCommunitySponsorship(item)
  useSponsoredCtaShown(shopSurface, item.id, sponsorship)
  const sponsoredAnnounce = sponsorship
    ? t('community.card.sponsoredAnnounce', { partner: sponsorship.partnerDisplayName })
    : null

  const cardLabel = sponsoredAnnounce
    ? withDisclosure(t('community.card.label', { author: authorName }), sponsoredAnnounce)
    : t('community.card.label', { author: authorName })

  const imageLabel =
    item.altText?.trim() ||
    item.title?.trim() ||
    item.caption?.trim() ||
    t('community.card.label', { author: authorName })

  const disclosure = sponsoredAnnounce && (
    <View
      testID={`community-card-partnered-${item.id}`}
      accessible
      accessibilityLabel={sponsoredAnnounce}
      style={[styles.sponsoredPill, { backgroundColor: palette.inverse }]}
    >
      <Text style={[styles.sponsoredPillText, { color: palette.onInverse }]}>
        {t('community.card.sponsored')}
      </Text>
    </View>
  )

  const renderHeader = () => (
    <>
      {!feedCard && (
        <View style={styles.header}>
          <View style={styles.authorRow}>
            <View
              style={[
                styles.avatarPlaceholder,
                avatarBox,
                { backgroundColor: palette.cardMuted },
              ]}
            >
              <Text style={[styles.avatarText, { color: palette.ink }]}>
                {authorName.charAt(0).toUpperCase()}
              </Text>
            </View>
            <CommunityCardAuthorMeta item={item} authorName={authorName} />
          </View>

          <View style={styles.headerTags}>
            {disclosure}
            <View
              style={[styles.climatePill, { borderColor: palette.inkMuted }]}
              testID={`community-card-climate-pill-${item.id}`}
            >
              <Text style={[styles.climatePillText, { color: palette.ink }]}>
                {climateLabel}
              </Text>
            </View>
          </View>
        </View>
      )}
    </>
  )
  const renderBody = () => (
    <>
      {feedCard ? (
        <View>
          {disclosure && <View style={styles.feedDisclosure}>{disclosure}</View>}
          <CommunityFeedCardSummary
            item={item}
            authorName={authorName}
            nearYou={shopSurface === 'community_spotlight'}
            titleRef={feedTitleRef}
            onOpen={handleOpen}
            isReported={isReported}
            onReport={onReport}
            onWithdraw={onWithdraw}
          />
        </View>
      ) : (
        <CommunityCardText
          item={item}
          onTextSaved={onTextSaved}
          textEditingEnabled={textEditingEnabled}
        />
      )}

      {sponsorship ? (
        // A sibling of the photo's open target.
        <CommunitySponsoredShop
          postId={item.id}
          sponsorship={sponsorship}
          surface={shopSurface}
          testID={`community-card-shop-${item.id}`}
          errorTestID={`community-card-shop-error-${item.id}`}
          opensTestID={`community-card-shop-opens-${item.id}`}
          style={styles.shop}
        />
      ) : null}

      {reactionControls && <CommunityReactions item={item} controls={reactionControls} />}
      {!feedCard && (
        <>
          <CommunityShareAction
            item={item}
            onExport={onExport}
            exportButtonRef={exportButtonRef}
          />
          <View style={styles.actionsRow}>
            {onComments && (
              <TouchableOpacity
                ref={commentsButtonRef}
                accessibilityRole="button"
                accessibilityLabel={t('community.comments.title')}
                testID={`community-card-comments-${item.id}`}
                style={[styles.secondaryButton, { borderColor: palette.inkMuted }]}
                onPress={() => onComments(item)}
              >
                <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>
                  {t('community.comments.title')}
                </Text>
              </TouchableOpacity>
            )}
            <CommunityCardActions
              item={item}
              isReported={isReported}
              onReport={onReport}
              onWithdraw={onWithdraw}
            />
          </View>
        </>
      )}
    </>
  )

  return (
    <View
      ref={containerRef}
      testID={`community-post-card-${item.id}`}
      // Deliberately NOT `accessible`. On iOS that collapses the card into one
      // element, so VoiceOver announces `cardLabel` and stops: the alt text the
      // author was made to confirm is never read and the Report and Withdraw
      // controls stop being focusable. Web is unaffected either way, which is why
      // the DOM assertions below could not catch it.
      accessibilityRole="summary"
      accessibilityLabel={cardLabel}
      style={[
        styles.card,
        { backgroundColor: palette.card, borderColor: palette.line },
        isHighlighted && { borderColor: palette.inverse, borderWidth: 2 },
      ]}
    >
      {renderHeader()}
      <CommunityCardMedia
        postId={item.id}
        imageUri={item.imageAccess.url}
        label={imageLabel}
        isUnavailable={imageState === 'unavailable'}
        isLoaded={imageLoaded}
        onError={handleImageError}
        onLoad={handleImageLoad}
        onRetry={handleRetryImage}
        onOpen={handleOpen}
        onBrowse={onBrowse}
      />

      {renderBody()}
    </View>
  )
}

const styles = StyleSheet.create({
  feedSummary: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, gap: 4 },
  feedSummaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  feedTitleGroup: { flex: 1 },
  feedOpenTitle: { minHeight: 44, justifyContent: 'center' },
  feedTitle: { fontSize: 16, fontWeight: '700' },
  feedActions: { alignItems: 'flex-end' },
  feedDisclosure: { alignSelf: 'flex-start', marginHorizontal: 16, marginTop: 8 },
  nearYou: { fontSize: 12, fontWeight: '600' },
  moreActions: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  moreGlyph: { fontSize: 24 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    marginHorizontal: 16,
    marginVertical: 8,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    // Story 6.7b: a narrow spotlight card cannot fit the author, the Partnered
    // pill and the climate pill on one line, so the pills wrap onto a second
    // line and the name keeps a readable width.
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 150,
  },
  authorMeta: {
    flexShrink: 1,
  },
  avatarPlaceholder: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
  },
  authorName: {
    fontSize: 14,
    fontWeight: '600',
  },
  statusBadge: {
    fontSize: 12,
    fontWeight: '500',
  },
  // Story 6.15 F-00i: at the largest text sizes the climate pill alone is wider than a spotlight
  // card, so the pills wrap and a pill wraps its own text instead of running past the card edge.
  headerTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    alignItems: 'center',
    gap: 8,
  },
  sponsoredPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  sponsoredPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  climatePill: {
    flexShrink: 1,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  climatePillText: {
    fontSize: 12,
    fontWeight: '500',
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 1,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  loadedMarker: {
    position: 'absolute',
    pointerEvents: 'none',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
  },
  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 16,
  },
  imageFallbackText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  shop: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  caption: {
    paddingHorizontal: 16,
    paddingTop: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pressed: {
    // TouchableOpacity's default `activeOpacity`.
    opacity: 0.2,
  },
  secondaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: 'center',
  },
  secondaryButtonSettled: {
    borderStyle: 'dashed',
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  withdrawButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  withdrawButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
})
