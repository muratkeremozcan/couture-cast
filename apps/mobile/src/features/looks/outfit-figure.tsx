import { Image } from 'expo-image'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import {
  OUTFIT_FIGURE_FORM,
  OUTFIT_FIGURE_HEIGHT,
  OUTFIT_FIGURE_VIEWBOX,
  OUTFIT_FIGURE_WIDTH,
  outfitFigureLayers,
  type OutfitFigurePiece,
} from '@couture/utils'
import { SampleGarmentArt } from '@/src/features/preview/guest-preview-parts'
import { usePhotoBeforeExpiry } from '@/src/hooks/use-photo-before-expiry'
import { useTokens } from '@/src/theme/tokens'

type Layer = ReturnType<typeof outfitFigureLayers>[number]

export function OutfitPieceArt({
  piece,
  index,
  frame,
  size = 72,
  photoPosition,
  today = false,
}: {
  piece: Pick<Layer, 'category' | 'art'> & Pick<OutfitFigurePiece, 'imageAccess'>
  index?: number
  frame?: Layer['position']
  size?: number
  photoPosition?: 'top'
  today?: boolean
}) {
  const access = piece.imageAccess
  const beforeExpiry = usePhotoBeforeExpiry(
    access ? Date.parse(access.expiresAt) : undefined
  )
  const [loadedUrl, setLoadedUrl] = useState<string>()
  const [unavailableUrl, setUnavailableUrl] = useState<string>()
  const url =
    access && beforeExpiry && unavailableUrl !== access.url ? access.url : undefined
  const loaded = url !== undefined && loadedUrl === url
  const tileSize = size + 12

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={today ? `today-outfit-${loaded ? 'photo' : 'catalog'}-${index}` : undefined}
      style={frame ? StyleSheet.absoluteFill : { width: tileSize, height: tileSize }}
    >
      {!loaded && (
        <View testID={frame ? `outfit-figure-fallback-${index}` : undefined}>
          <SampleGarmentArt garment={piece} frame={frame} size={size} />
        </View>
      )}
      {url && (
        <Image
          key={url}
          source={{ uri: url }}
          contentFit="contain"
          contentPosition={photoPosition}
          cachePolicy="none"
          recyclingKey={url}
          accessible={false}
          testID={loaded && frame ? `outfit-figure-photo-${index}` : undefined}
          style={[StyleSheet.absoluteFill, !loaded && styles.loading]}
          onLoad={() => setLoadedUrl(url)}
          onError={() => setUnavailableUrl(url)}
        />
      )}
    </View>
  )
}

export function OutfitFigure({
  pieces,
  label,
  today = false,
}: {
  pieces: readonly OutfitFigurePiece[]
  label: string
  today?: boolean
}) {
  const {
    colors: { cardMuted, line, lineStrong },
    radius,
  } = useTokens()
  const layers = outfitFigureLayers(pieces)
  if (layers.length === 0) return null
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={label}
      accessible
      testID="outfit-figure"
      style={[styles.figure, { borderRadius: radius.lg }]}
    >
      <Svg viewBox={OUTFIT_FIGURE_VIEWBOX} width="100%" height="100%" accessible={false}>
        <Rect width="100%" height="100%" fill={cardMuted} />
        <Path d={OUTFIT_FIGURE_FORM} fill={line} stroke={lineStrong} />
      </Svg>
      {layers.map(({ index, ...layer }) => (
        <View
          key={`${index}:${layer.itemId}`}
          nativeID={`outfit-figure-garment-${layer.itemId}`}
          testID={`outfit-figure-piece-${index}`}
          style={[styles.layer, layer.position]}
        >
          <OutfitPieceArt
            piece={{
              ...layer,
              imageAccess: layer.imageAccess?.cutout ? layer.imageAccess : null,
            }}
            index={index}
            frame={layer.position}
            photoPosition={layer.photoAlignTop ? 'top' : undefined}
            today={today && (!layer.imageAccess || Boolean(layer.imageAccess.cutout))}
          />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  figure: {
    width: OUTFIT_FIGURE_WIDTH,
    height: OUTFIT_FIGURE_HEIGHT,
    alignSelf: 'center',
    flexShrink: 0,
    overflow: 'hidden',
  },
  layer: { position: 'absolute' },
  loading: { opacity: 0 },
})
