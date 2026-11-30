import { useState } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  APPEARANCE_OPTIONS,
  TEMPERATURE_OPTIONS,
  type DisplayPreferences,
} from '@couture/utils'
import { Text, View } from '@/components/themed'
import {
  updateNativeDisplayPreferences,
  useNativeDisplayPreferences,
} from '@/src/lib/display-preferences'
import { useTokens } from '@/src/theme/tokens'

export function NativeDisplayControls() {
  const { t } = useTranslation()
  const preferences = useNativeDisplayPreferences()
  const { colors, radius } = useTokens()
  const [failed, setFailed] = useState(false)

  function update(changes: Partial<DisplayPreferences>) {
    setFailed(false)
    void updateNativeDisplayPreferences(changes).then((saved) => setFailed(!saved))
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
      <Text accessibilityRole="header" style={styles.heading}>
        {t('display.appearance')}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('display.appearance')}
        style={styles.row}
      >
        {renderOptions('appearance', APPEARANCE_OPTIONS)}
      </View>
      <Text accessibilityRole="header" style={styles.heading}>
        {t('display.temperature')}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('display.temperature')}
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
