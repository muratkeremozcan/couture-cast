'use client'

import {
  defaultSupportedLocale,
  resolveSupportedLocale,
} from '@couture/api-client/contracts/http'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { hasAppHistoryBelow } from '../../../lib/app-history'
import { APPEARANCE_OPTIONS, TEMPERATURE_OPTIONS } from '@couture/utils'
import { usePageTranslation } from '../../../i18n'
import {
  updateDisplayPreferences,
  useDisplayPreferences,
} from '../../../lib/display-preferences'
import { SettingsHelp } from '../../components/settings-help'
import {
  listenForProfileDisplayReturn,
  requestProfileDisplayFocus,
} from '../profile-display-focus'
import { SettingsDestination } from '../settings-destination'

export default function LanguagePage() {
  const { t, locale: language } = usePageTranslation()
  const preferences = useDisplayPreferences()
  const router = useRouter()
  const [failed, setFailed] = useState(false)
  useEffect(listenForProfileDisplayReturn, [])
  const locale = resolveSupportedLocale(language) ?? defaultSupportedLocale
  return (
    <SettingsDestination
      topic="language"
      titleKey="display.title"
      onBack={() => {
        if (hasAppHistoryBelow()) router.back()
        else {
          requestProfileDisplayFocus()
          router.replace('/settings')
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid min-w-0 gap-2 font-semibold">
          {t('display.appearance')}
          <select
            className="min-h-touch w-full min-w-0 rounded-lg border border-line-strong bg-page px-3 font-normal text-ink"
            value={preferences.appearance}
            onChange={(event) => {
              const appearance = APPEARANCE_OPTIONS.find(
                (value) => value === event.target.value
              )
              if (appearance) setFailed(!updateDisplayPreferences({ appearance }))
            }}
          >
            {APPEARANCE_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {t(`display.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-2 font-semibold">
          {t('display.temperature')}
          <select
            className="min-h-touch w-full min-w-0 rounded-lg border border-line-strong bg-page px-3 font-normal text-ink"
            value={preferences.temperatureUnit}
            onChange={(event) => {
              const temperatureUnit = TEMPERATURE_OPTIONS.find(
                (value) => value === event.target.value
              )
              if (temperatureUnit)
                setFailed(!updateDisplayPreferences({ temperatureUnit }))
            }}
          >
            {TEMPERATURE_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {t(`display.${value}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && <p role="alert">{t('feedback.failed')}</p>}
      <h2 className="mt-5 font-semibold">{t('settings.profile.language')}</h2>
      <p>{t(`settings.profile.languages.${locale}`)}</p>
      <SettingsHelp summary={t('settings.profile.languageHelp')}>
        <p>{t('settings.profile.browserLanguageHelp')}</p>
      </SettingsHelp>
    </SettingsDestination>
  )
}
