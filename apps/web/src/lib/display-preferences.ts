'use client'

import { useMemo, useSyncExternalStore } from 'react'
import {
  DEFAULT_DISPLAY_PREFERENCES,
  resolveDisplayPreferences,
  type DisplayPreferences,
} from '@couture/utils'
import { readStorage } from './browser-persistence'
import { DISPLAY_PREFERENCES_KEY } from './display-appearance'

const CHANGE_EVENT = 'couture:display-preferences'

function parse(raw: string | null): DisplayPreferences {
  if (!raw) return DEFAULT_DISPLAY_PREFERENCES
  try {
    return resolveDisplayPreferences(JSON.parse(raw))
  } catch {
    return DEFAULT_DISPLAY_PREFERENCES
  }
}

function read() {
  return readStorage('local', DISPLAY_PREFERENCES_KEY)
}

function subscribe(update: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, update)
  window.addEventListener('storage', update)
  return () => {
    window.removeEventListener(CHANGE_EVENT, update)
    window.removeEventListener('storage', update)
  }
}

function apply() {
  const { appearance } = parse(read())
  if (appearance === 'system') delete document.documentElement.dataset.appearance
  else document.documentElement.dataset.appearance = appearance
}

export function syncDisplayAppearance(): () => void {
  const unsubscribe = subscribe(apply)
  apply()
  return unsubscribe
}

export function updateDisplayPreferences(changes: Partial<DisplayPreferences>): boolean {
  try {
    window.localStorage.setItem(
      DISPLAY_PREFERENCES_KEY,
      JSON.stringify({ ...parse(read()), ...changes })
    )
    window.dispatchEvent(new Event(CHANGE_EVENT))
    return true
  } catch {
    return false
  }
}

export function useDisplayPreferences(): DisplayPreferences {
  const raw = useSyncExternalStore(subscribe, read, () => null)
  return useMemo(() => parse(raw), [raw])
}
