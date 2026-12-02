// Story CC-8.5 AC5 owner: a palette card's background on native, solid or gradient.
//
// `cardBg` is a stop list (`@couture/utils` `CardBackgroundStops`). One stop is a plain View in
// that color; two or more paint `expo-linear-gradient` at the CSS angle web uses
// (`linear-gradient(135deg, ...)`), so Winter Metallic light shows the same Glacier-to-Ice card
// on both surfaces. Dark schemes are one stop, so they never draw a gradient.
import { useCallback, useState } from 'react'
import { View, type LayoutChangeEvent, type ViewProps } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { CARD_BACKGROUND_ANGLE_DEG, type CardBackgroundStops } from '@couture/utils'

type Point = { x: number; y: number }

const CORNER_TO_CORNER: { start: Point; end: Point } = Object.freeze({
  start: Object.freeze({ x: 0, y: 0 }),
  end: Object.freeze({ x: 1, y: 1 }),
})

/**
 * The unit start and end points that reproduce CSS `linear-gradient(<angleDeg>deg, ...)` on a
 * `width` x `height` box. CSS draws the gradient line through the center in the angle's direction
 * (0deg points up, clockwise), `(sin a, -cos a)` in screen coordinates, with length
 * `L = w*|sin a| + h*|cos a|` so the corners sit on the first and last stops. Start and end are
 * the center minus and plus `L/2` along it, divided by the box size. A square at 135deg is corner
 * to corner; a wide card's points leave the unit square, which `expo-linear-gradient` accepts.
 * An unmeasured box (zero width or height) gets corner to corner.
 */
export function gradientPointsForCssAngle(
  angleDeg: number,
  width: number,
  height: number
): { start: Point; end: Point } {
  if (!(width > 0) || !(height > 0)) return CORNER_TO_CORNER
  const radians = (angleDeg * Math.PI) / 180
  const dirX = Math.sin(radians)
  const dirY = -Math.cos(radians)
  const half = (width * Math.abs(dirX) + height * Math.abs(dirY)) / 2
  const offsetX = (half * dirX) / width
  const offsetY = (half * dirY) / height
  return {
    start: { x: 0.5 - offsetX, y: 0.5 - offsetY },
    end: { x: 0.5 + offsetX, y: 0.5 + offsetY },
  }
}

export type ThemeCardSurfaceProps = ViewProps & {
  stops: CardBackgroundStops
  /** The CSS gradient angle. Default 135, the angle every palette card uses. */
  angleDeg?: number
}

/**
 * A card surface painted with a palette's `cardBg`. Every View prop goes to the root, which is
 * the `LinearGradient` itself on the gradient path (no wrapper), so `testID`, `style` and
 * `onLayout` behave as on a View. The caller's `onLayout` runs after the surface's own
 * measurement on both paths; the caller's `style` is merged after the stop color, so it wins.
 */
export function ThemeCardSurface({
  stops,
  angleDeg = CARD_BACKGROUND_ANGLE_DEG,
  style,
  onLayout,
  children,
  ...rest
}: ThemeCardSurfaceProps) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const gradient = stops.length > 1
  const measure = useCallback(
    (event: LayoutChangeEvent) => {
      if (gradient) {
        const { width, height } = event.nativeEvent.layout
        setSize((previous) =>
          previous.width === width && previous.height === height
            ? previous
            : { width, height }
        )
      }
      onLayout?.(event)
    },
    [gradient, onLayout]
  )

  if (!gradient) {
    return (
      <View {...rest} onLayout={measure} style={[{ backgroundColor: stops[0] }, style]}>
        {children}
      </View>
    )
  }
  const { start, end } = gradientPointsForCssAngle(angleDeg, size.width, size.height)
  return (
    <LinearGradient
      {...rest}
      colors={stops as unknown as readonly [string, string, ...string[]]}
      start={start}
      end={end}
      onLayout={measure}
      style={style}
    >
      {children}
    </LinearGradient>
  )
}
