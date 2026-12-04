import React, { useRef, useState, type ReactNode, type ComponentRef } from 'react'
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import { SHARE_CARD_FACE_COVER_COLOR } from '@couture/utils'
import {
  faceCoverBetween,
  MAX_FACE_COVERS,
  pointInSharePhoto,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_PHOTO,
  SHARE_CARD_WIDTH,
  type FaceCover,
  type FaceCoverPoint,
} from '@/src/lib/share-card-face-cover'
import { tokensFor } from '@/src/theme/tokens'

const photo = SHARE_CARD_PHOTO
// The composer uses a fixed light surface in both system appearances.
const { colors, radius, space, type } = tokensFor('light')
const markerSize = space[3]
const initialMarker = { x: photo.x + photo.width / 2, y: photo.y + photo.height / 2 }
const moves = [
  { name: 'left', key: 'ArrowLeft', x: -1, y: 0 },
  { name: 'right', key: 'ArrowRight', x: 1, y: 0 },
  { name: 'up', key: 'ArrowUp', x: 0, y: -1 },
  { name: 'down', key: 'ArrowDown', x: 0, y: 1 },
] as const
const across = (x: number) => (100 * (x - photo.x)) / photo.width
const down = (y: number) => (100 * (y - photo.y)) / photo.height

export function ShareCardPrivacyButton({
  children,
  target,
  testID,
  disabled = false,
  expanded,
  onPress,
}: {
  children: string
  target?: React.Ref<ComponentRef<typeof View>>
  testID: string
  disabled?: boolean
  expanded?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      ref={target}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={styles.buttonText}>{children}</Text>
    </Pressable>
  )
}

export function ShareCardFaceEditor({
  covers,
  loaded,
  rendering,
  failed,
  retryTarget,
  onCoversChange,
  onReview,
  onFocus,
  preview,
}: {
  covers: readonly FaceCover[]
  loaded: boolean
  rendering: boolean
  failed: boolean
  retryTarget: React.Ref<ComponentRef<typeof View>>
  onCoversChange: (covers: readonly FaceCover[]) => void
  onReview: () => void
  onFocus: (node: ComponentRef<typeof View> | null) => void
  preview: (overlays: ReactNode) => ReactNode
}) {
  const { t } = useTranslation()
  const area = useRef<ComponentRef<typeof View>>(null)
  const [marker, setMarker] = useState<FaceCoverPoint>(initialMarker)
  const [corner, setCorner] = useState<FaceCoverPoint | null>(null)
  const [invalidCorner, setInvalidCorner] = useState(false)
  const [showMarker, setShowMarker] = useState(false)
  const canPlace = loaded && !rendering && covers.length < MAX_FACE_COVERS
  const position = (point: FaceCoverPoint) =>
    t('shareCardPrivacy.position', {
      horizontal: Math.round(across(point.x)),
      vertical: Math.round(down(point.y)),
    })
  const announce = (message: string) => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message)
  }
  const coverCount = (count: number) => t('shareCardPrivacy.coverCount', { count })
  const place = (point: FaceCoverPoint) => {
    if (!canPlace) return
    setMarker(point)
    if (corner === null) {
      setCorner(point)
      setInvalidCorner(false)
      announce(t('shareCardPrivacy.secondCorner'))
      return
    }
    const cover = faceCoverBetween(corner, point)
    if (!cover) {
      setInvalidCorner(true)
      announce(t('shareCardPrivacy.oppositeCorner'))
      return
    }
    setCorner(null)
    setInvalidCorner(false)
    onCoversChange([...covers, cover])
    announce(coverCount(covers.length + 1))
  }
  const move = (direction: (typeof moves)[number]) => {
    const next = pointInSharePhoto({
      x: marker.x + (direction.x * photo.width) / 20,
      y: marker.y + (direction.y * photo.height) / 20,
    })
    setMarker(next)
    announce(position(next))
  }
  const undo = () => {
    setInvalidCorner(false)
    if (corner) setCorner(null)
    else onCoversChange(covers.slice(0, -1))
    const remaining = corner ? covers.length : covers.length - 1
    announce(coverCount(remaining))
    if (remaining === 0) onFocus(area.current)
  }
  const cornerStatus = () => {
    if (invalidCorner) return t('shareCardPrivacy.oppositeCorner')
    if (corner) return t('shareCardPrivacy.secondCorner')
    return coverCount(covers.length)
  }
  const renderReviewControls = () => (
    <>
      <View style={styles.row}>
        {(corner !== null || covers.length > 0) && (
          <ShareCardPrivacyButton
            testID="share-card-undo-cover"
            disabled={rendering}
            onPress={undo}
          >
            {t('shareCardPrivacy.undo')}
          </ShareCardPrivacyButton>
        )}
        <ShareCardPrivacyButton
          target={failed ? retryTarget : undefined}
          testID={failed ? 'share-card-retry-preview' : 'share-card-review-covers'}
          disabled={!loaded || !covers.length || !!corner || rendering}
          onPress={onReview}
        >
          {t(failed ? 'shareCardPrivacy.retryPreview' : 'shareCardPrivacy.review')}
        </ShareCardPrivacyButton>
      </View>
      {(rendering || failed) && (
        <Text
          accessibilityRole={failed ? 'alert' : undefined}
          accessibilityLiveRegion={failed ? 'assertive' : 'polite'}
          style={failed ? styles.error : styles.text}
        >
          {t(failed ? 'shareCardPrivacy.renderFailed' : 'shareCardPrivacy.rendering')}
        </Text>
      )}
    </>
  )
  return (
    <View style={styles.block}>
      {preview(
        <CoverArea
          target={area}
          covers={covers}
          corner={corner}
          marker={marker}
          showMarker={showMarker}
          canPlace={canPlace}
          place={place}
        />
      )}
      <Text style={styles.text}>{t('shareCardPrivacy.instructions')}</Text>
      <Text
        style={styles.text}
        accessibilityLiveRegion="polite"
        testID="share-card-cover-status"
      >
        {cornerStatus()}
      </Text>
      <ShareCardPrivacyButton
        testID="share-card-move-marker"
        expanded={showMarker}
        disabled={!canPlace}
        onPress={() => setShowMarker((value) => !value)}
      >
        {t('shareCardPrivacy.moveMarker')}
      </ShareCardPrivacyButton>
      {showMarker && (
        <>
          <Text style={styles.text} accessibilityLiveRegion="polite">
            {position(marker)}
          </Text>
          <View style={styles.row}>
            {moves.map((direction) => (
              <ShareCardPrivacyButton
                key={direction.key}
                testID={`share-card-marker-${direction.name}`}
                disabled={!canPlace}
                onPress={() => move(direction)}
              >
                {t(`shareCardPrivacy.${direction.key}`)}
              </ShareCardPrivacyButton>
            ))}
          </View>
          <ShareCardPrivacyButton
            testID="share-card-mark-corner"
            disabled={!canPlace}
            onPress={() => place(marker)}
          >
            {t('shareCardPrivacy.markCorner')}
          </ShareCardPrivacyButton>
        </>
      )}
      {renderReviewControls()}
    </View>
  )
}

function CoverArea({
  target,
  covers,
  corner,
  marker,
  showMarker,
  canPlace,
  place,
}: {
  target: React.Ref<ComponentRef<typeof View>>
  covers: readonly FaceCover[]
  corner: FaceCoverPoint | null
  marker: FaceCoverPoint
  showMarker: boolean
  canPlace: boolean
  place: (point: FaceCoverPoint) => void
}) {
  const { t } = useTranslation()
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const tap = ({ nativeEvent: { locationX, locationY } }: GestureResponderEvent) => {
    if (
      frame.width <= 0 ||
      frame.height <= 0 ||
      !Number.isFinite(locationX) ||
      !Number.isFinite(locationY) ||
      locationX < 0 ||
      locationX > frame.width ||
      locationY < 0 ||
      locationY > frame.height
    )
      return
    place(
      pointInSharePhoto({
        x: photo.x + (locationX / frame.width) * photo.width,
        y: photo.y + (locationY / frame.height) * photo.height,
      })
    )
  }
  return (
    <View
      style={styles.photo}
      onLayout={({ nativeEvent }) => {
        const { width, height } = nativeEvent.layout
        setFrame({ width, height })
      }}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {covers.map((cover, index) => (
          <View
            key={index}
            testID={`share-card-cover-${index + 1}`}
            style={[
              styles.cover,
              {
                left: `${across(cover.x)}%`,
                top: `${down(cover.y)}%`,
                width: `${(100 * cover.width) / photo.width}%`,
                height: `${(100 * cover.height) / photo.height}%`,
              },
            ]}
          />
        ))}
        {corner && <Marker point={corner} filled />}
        {showMarker && <Marker point={marker} />}
      </View>
      <Pressable
        ref={target}
        testID="share-card-cover-area"
        accessibilityRole="button"
        accessibilityLabel={t('shareCardPrivacy.coverArea')}
        accessibilityHint={t('shareCardPrivacy.markerInstructions', {
          markCorner: t('shareCardPrivacy.markCorner'),
        })}
        accessibilityState={{ disabled: !canPlace }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'activate') place(marker)
        }}
        onAccessibilityTap={() => place(marker)}
        disabled={!canPlace}
        onPress={tap}
        style={StyleSheet.absoluteFill}
      />
    </View>
  )
}

function Marker({ point, filled = false }: { point: FaceCoverPoint; filled?: boolean }) {
  return (
    <View
      style={[
        styles.marker,
        {
          left: `${across(point.x)}%`,
          top: `${down(point.y)}%`,
          backgroundColor: filled ? SHARE_CARD_FACE_COVER_COLOR : colors.onInverse,
        },
      ]}
    />
  )
}

const styles = StyleSheet.create({
  block: { gap: space[3] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  button: {
    minHeight: space[12],
    justifyContent: 'center',
    padding: space[3],
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    flexShrink: 1,
  },
  buttonText: { textAlign: 'center', color: colors.ink, fontSize: type.base.fontSize },
  pressed: { backgroundColor: colors.cardMuted },
  disabled: { opacity: 0.55 },
  text: { color: colors.ink, fontSize: type.base.fontSize },
  error: { color: colors.merlotInk, fontSize: type.base.fontSize },
  photo: {
    position: 'absolute',
    left: `${(100 * photo.x) / SHARE_CARD_WIDTH}%`,
    top: `${(100 * photo.y) / SHARE_CARD_HEIGHT}%`,
    width: `${(100 * photo.width) / SHARE_CARD_WIDTH}%`,
    height: `${(100 * photo.height) / SHARE_CARD_HEIGHT}%`,
  },
  cover: { position: 'absolute', backgroundColor: SHARE_CARD_FACE_COVER_COLOR },
  marker: {
    position: 'absolute',
    width: markerSize,
    height: markerSize,
    transform: [{ translateX: -markerSize / 2 }, { translateY: -markerSize / 2 }],
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radius.full,
  },
})
