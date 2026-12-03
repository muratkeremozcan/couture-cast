// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import { afterEach, expect, it, vi } from 'vitest'
import {
  assertShareCardDialogStatusBar,
  proveShareCardDialogAppearance,
  shareCardStatusBarSnapshot,
} from '../../../scripts/lib/share-card-system-bars.mjs'

afterEach(() => {
  vi.useRealTimers()
})
const id = 'com.couturecast.story68'
const dump = (dialog: string, activity = 'LIGHT_STATUS_BARS') =>
  `WINDOW MANAGER\n  mCurrentFocus=Window{abc u0 ${id}/${id}.MainActivity}\n  Window #8 Window{abc u0 ${id}/${id}.MainActivity}:\n    ty=APPLICATION\n    apr=${dialog}\n  Window #9 Window{def u0 ${id}/${id}.MainActivity}:\n    ty=BASE_APPLICATION\n    apr=${activity}\n`
it('checks the focused Dialog appearance separately from the Activity copied at show', () => {
  expect(assertShareCardDialogStatusBar(dump('LIGHT_STATUS_BARS', ''), id)).toBe(true)
  expect(() => assertShareCardDialogStatusBar(dump('', 'LIGHT_STATUS_BARS'), id)).toThrow(
    'dark_status_icons_required'
  )
  expect(() =>
    assertShareCardDialogStatusBar(
      dump('LIGHT_STATUS_BARS').replace('ty=APPLICATION', 'ty=BASE_APPLICATION'),
      id
    )
  ).toThrow('dark_status_icons_required')
})
it('refuses missing or foreign focus and a missing focused window section', () => {
  expect(() => assertShareCardDialogStatusBar('', id)).toThrow('not_focused')
  expect(() =>
    assertShareCardDialogStatusBar(dump('LIGHT_STATUS_BARS'), 'foreign.app')
  ).toThrow('not_focused')
  expect(() =>
    assertShareCardDialogStatusBar(dump('LIGHT_STATUS_BARS').split('  Window #8')[0]!, id)
  ).toThrow('dark_status_icons_required')
})
it('records an Activity style change separately from stable Dialog focus', () => {
  expect(shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id)).toEqual({
    focusedId: 'abc',
    dialogId: 'abc',
    dialogDarkIcons: true,
    activityDarkIcons: true,
  })
  expect(shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS', ''), id)).toEqual({
    focusedId: 'abc',
    dialogId: 'abc',
    dialogDarkIcons: true,
    activityDarkIcons: false,
  })
})

it('waits for the Activity style to change, then restores the original mode and style', async () => {
  vi.useFakeTimers()
  let mode = 'auto'
  let windows = dump('LIGHT_STATUS_BARS')
  const observe = vi.fn()
  const setNightMode = vi.fn((next: string) => {
    mode = next
    setTimeout(() => {
      windows = dump('LIGHT_STATUS_BARS', mode === 'yes' ? '' : 'LIGHT_STATUS_BARS')
    }, 500)
  })
  const proof = proveShareCardDialogAppearance({
    appId: id,
    readNightMode: () => `Night mode: ${mode}`,
    setNightMode,
    windowDump: () => windows,
    observe,
  })
  await vi.advanceTimersByTimeAsync(1000)
  await proof
  expect(setNightMode.mock.calls).toEqual([['yes'], ['auto']])
  expect(observe).toHaveBeenCalledWith({
    mode: 'auto',
    before: shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id),
    changed: shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS', ''), id),
    restored: shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id),
  })
})

it.each(['unchanged Activity', 'replacement Dialog'])(
  'fails the transition and restores night mode for %s',
  async (failure) => {
    vi.useFakeTimers()
    let mode = 'no'
    const setNightMode = vi.fn((next: string) => {
      mode = next
    })
    const initial = dump('LIGHT_STATUS_BARS')
    const replacement = dump('LIGHT_STATUS_BARS', '').replaceAll('abc', 'defa')
    const proof = proveShareCardDialogAppearance({
      appId: id,
      readNightMode: () => `Night mode: ${mode}`,
      setNightMode,
      windowDump: () =>
        mode === 'yes' && failure === 'replacement Dialog' ? replacement : initial,
      observe: vi.fn(),
    })
    const rejected = expect(proof).rejects.toThrow(
      'share_card_activity_dialog_transition_not_observed'
    )
    await vi.advanceTimersByTimeAsync(10_000)
    await rejected
    expect(setNightMode.mock.calls).toEqual([['yes'], ['no']])
  }
)

it('requires a backing Activity before writing night mode', async () => {
  const setNightMode = vi.fn()
  await expect(
    proveShareCardDialogAppearance({
      appId: id,
      readNightMode: () => 'Night mode: auto',
      setNightMode,
      windowDump: () => dump('LIGHT_STATUS_BARS').split('  Window #9')[0]!,
      observe: vi.fn(),
    })
  ).rejects.toThrow('share_card_activity_status_icons_missing')
  expect(setNightMode).not.toHaveBeenCalled()
})
