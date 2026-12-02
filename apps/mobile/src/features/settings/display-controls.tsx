import { useState } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  APPEARANCE_OPTIONS,
  TEMPERATURE_OPTIONS,
  type DisplayPreferences,
} from '@couture/utils'
import {
  defaultSupportedLocale,
  resolveSupportedLocale,
  type SupportedLocale,
} from '@couture/api-client/contracts/http'
import { Text, View } from '@/components/themed'
import {
  updateNativeDisplayPreferences,
  useNativeDisplayPreferences,
} from '@/src/lib/display-preferences'
import { useTokens } from '@/src/theme/tokens'
import { mobileApplicationUserId, mobileIdentityEpoch } from '@/src/lib/mobile-auth'
import { readLatestRitualCache, ritualCacheOwner } from '@/src/lib/ritual-cache'
import { shareWidgetData } from '@/src/lib/widget-share'

async function updateWidgetUnit(locale: SupportedLocale) {
  const owner = mobileApplicationUserId()
  const epoch = mobileIdentityEpoch()
  if (!owner) return
  const entry = await readLatestRitualCache(ritualCacheOwner(owner), locale)
  if (!entry || mobileApplicationUserId() !== owner || mobileIdentityEpoch() !== epoch) {
    return
  }
  await shareWidgetData(entry.data, locale, entry.timestamp, entry.alertPreferences)
}

/**
 * Each radio group takes its name from the visible heading above it. A second copy of the heading
 * as the group's own accessibilityLabel is a label VoiceOver never reads (React Native gives the
 * non-accessible container no container type) while XCUITest still lists it as a labelled element
 * with no text drawn, which the iOS live font-scale proof cannot pair with any text (CC-6.15b).
 */
const APPEARANCE_HEADING = 'display-appearance-heading'
const TEMPERATURE_HEADING = 'display-temperature-heading'

export function NativeDisplayControls() {
  const { t, i18n } = useTranslation()
  const preferences = useNativeDisplayPreferences()
  const { colors, radius } = useTokens()
  const [failed, setFailed] = useState(false)

  function update(changes: Partial<DisplayPreferences>) {
    setFailed(false)
    void updateNativeDisplayPreferences(changes).then((saved) => {
      setFailed(!saved)
      if (saved && changes.temperatureUnit !== undefined) {
        const locale = resolveSupportedLocale(i18n.language) ?? defaultSupportedLocale
        void updateWidgetUnit(locale).catch(() => {
          // Widget publication is best effort. The device preference is already saved.
        })
      }
    })
  }

  function renderOptions<K extends keyof DisplayPreferences>(
    key: K,
    options: readonly DisplayPreferences[K][]
  ) {
    return options.map((option) => {
      const selected = preferences[key] === option
      return (
        <Pressable
          key={option}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected }}
          onPress={() => update({ [key]: option })}
          style={[
            styles.option,
            {
              borderColor: colors.lineStrong,
              borderRadius: radius.md,
              backgroundColor: selected ? colors.inverse : colors.page,
            },
          ]}
        >
          <Text style={{ color: selected ? colors.onInverse : colors.ink }}>
            {t(`display.${option}`)}
          </Text>
        </Pressable>
      )
    })
  }

  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        nativeID={APPEARANCE_HEADING}
        style={styles.heading}
      >
        {t('display.appearance')}
      </Text>
      <View
        accessibilityRole="radiogroup"
        aria-labelledby={APPEARANCE_HEADING}
        style={styles.row}
      >
        {renderOptions('appearance', APPEARANCE_OPTIONS)}
      </View>
      <Text
        accessibilityRole="header"
        nativeID={TEMPERATURE_HEADING}
        style={styles.heading}
      >
        {t('display.temperature')}
      </Text>
      <View
        accessibilityRole="radiogroup"
        aria-labelledby={TEMPERATURE_HEADING}
        style={styles.row}
      >
        {renderOptions('temperatureUnit', TEMPERATURE_OPTIONS)}
      </View>
      {failed && <Text accessibilityRole="alert">{t('feedback.failed')}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { gap: 8, marginBottom: 16 },
  heading: { fontWeight: '600', fontSize: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
})
