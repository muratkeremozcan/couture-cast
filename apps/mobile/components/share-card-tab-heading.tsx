import React, { useLayoutEffect, useRef, type ComponentRef } from 'react'
import { Text, type ColorValue } from 'react-native'
import { useTheme } from 'expo-router/react-navigation'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import {
  registerShareCardHeading,
  type ShareCardHeadingScope,
} from '@/src/lib/share-card-focus'
import { useTokens } from '@/src/theme/tokens'

/** Keep the existing tab title visible and addressable by native accessibility focus. */
export function ShareCardTabHeading({
  children,
  tintColor,
  scope,
  wrapTitle = false,
}: {
  children: string
  tintColor?: ColorValue
  scope: ShareCardHeadingScope
  wrapTitle?: boolean
}) {
  const title = useRef<ComponentRef<typeof Text>>(null)
  // No headerTintColor is set, so React Navigation passes no tint; its own default title
  // falls back to the theme's text color, and so must this one, or a plain Text paints
  // near-black on the dark header.
  const { colors } = useTheme()
  // Story CC-7.9 D6: the same title style as AppTopBar's plain title on every tab.
  const { type, fontWeight } = useTokens()
  useLayoutEffect(
    () => registerShareCardHeading(scope, () => safeFindNodeHandle(title.current)),
    [scope]
  )
  return (
    <Text
      ref={title}
      testID="app-top-bar-title"
      accessibilityRole="header"
      numberOfLines={wrapTitle ? undefined : 1}
      style={{
        color: tintColor ?? colors.text,
        fontSize: type.lg.fontSize,
        lineHeight: type.lg.lineHeight,
        fontWeight: fontWeight.semibold,
      }}
    >
      {children}
    </Text>
  )
}
