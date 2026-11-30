import React from 'react'

// Garment previews use react-native-svg. Vitest browser mode renders plain DOM
// SVG because the native module is absent, with accessibility props mapped to ARIA.
export function Path({ d, fill, stroke, strokeWidth }) {
  return <path d={d} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
}

export function Rect({ width, height, fill }) {
  return <rect width={width} height={height} fill={fill} />
}

export default function Svg({
  children,
  viewBox,
  width,
  height,
  testID,
  accessibilityLabel,
  accessible,
}) {
  const labelled = accessible !== false && accessibilityLabel
  return (
    <svg
      viewBox={viewBox}
      width={width}
      height={height}
      data-testid={testID}
      role={labelled ? 'img' : undefined}
      aria-label={labelled ? accessibilityLabel : undefined}
      aria-hidden={labelled ? undefined : true}
    >
      {children}
    </svg>
  )
}
