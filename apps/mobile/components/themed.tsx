/**
 * Learn more about Light and Dark modes:
 * https://docs.expo.io/guides/color-schemes/
 */

import type { ComponentProps } from 'react'
import {
  Text as DefaultText,
  View as DefaultView,
  StyleSheet,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native'

import Colors, { type SchemeColors } from '@/constants/colors'
import { useAppColorScheme } from '@/src/lib/display-preferences'

type ThemeProps = {
  lightColor?: string
  darkColor?: string
}

export type TextProps = ThemeProps & ComponentProps<typeof DefaultText>
export type ViewProps = ThemeProps & ComponentProps<typeof DefaultView>

export function useThemeColor(
  props: { light?: string; dark?: string },
  colorName: keyof SchemeColors
) {
  const theme = useAppColorScheme()
  const colorFromProps = props[theme]

  if (colorFromProps) {
    return colorFromProps
  } else {
    return Colors[theme][colorName]
  }
}

/** The OS scheme's color roles (Story CC-7.9 D2), for styles a themed View or Text cannot carry. */
export function useSchemeColors(): SchemeColors {
  return Colors[useAppColorScheme()]
}

/**
 * A stylesheet per OS scheme, created once at module load: the returned hook hands back the
 * active scheme's sheet, so a screen keeps its layout in one static sheet and its colors here.
 */
export function createSchemeStyles<
  T extends { [Key in keyof T]: ViewStyle | TextStyle | ImageStyle },
>(factory: (colors: SchemeColors) => T) {
  const light = StyleSheet.create(factory(Colors.light))
  const dark = StyleSheet.create(factory(Colors.dark))
  return function useSchemeStyles() {
    return useAppColorScheme() === 'dark' ? dark : light
  }
}

export function Text(props: TextProps) {
  const { style, lightColor, darkColor, ...otherProps } = props
  const color = useThemeColor({ light: lightColor, dark: darkColor }, 'ink')

  return <DefaultText style={[{ color }, style]} {...otherProps} />
}

export function View(props: ViewProps) {
  const { style, lightColor, darkColor, ...otherProps } = props
  const backgroundColor = useThemeColor({ light: lightColor, dark: darkColor }, 'page')

  return <DefaultView style={[{ backgroundColor }, style]} {...otherProps} />
}
