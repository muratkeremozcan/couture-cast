// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import { afterEach, expect, it, vi } from 'vitest'
import {
  assertShareCardDialogStatusBar,
  proveShareCardDialogAppearance,
  proveShareCardParentAppearance,
  shareCardStatusBarSnapshot,
} from '../../../scripts/lib/share-card-system-bars.mjs'

afterEach(() => {
  vi.useRealTimers()
})
const id = 'com.couturecast.story68'
const dump = (dialog: string, activity = 'LIGHT_STATUS_BARS') => `WINDOW MANAGER
  mCurrentFocus=Window{abc u0 ${id}/${id}.MainActivity}
  Window #8 Window{abc u0 ${id}/${id}.MainActivity}:
    mOwnerUid=10149 showForAllUsers=false package=${id} appop=NONE
    ty=APPLICATION
    apr=${dialog}
  Window #9 Window{def u0 ${id}/${id}.MainActivity}:
    mOwnerUid=10149 showForAllUsers=false package=${id} appop=NONE
    ty=BASE_APPLICATION
    apr=${activity}
`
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
  expect(() =>
    assertShareCardDialogStatusBar(
      dump('LIGHT_STATUS_BARS').replace(`package=${id} `, `package=${id}.other `),
      id
    )
  ).toThrow('dark_status_icons_required')
})
it('records an Activity style change separately from stable Dialog focus', () => {
  expect(shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id)).toEqual({
    focusedId: 'abc',
    dialogId: 'abc',
    dialogDarkIcons: true,
    activityId: 'def',
    activityDarkIcons: true,
  })
  expect(shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS', ''), id)).toEqual({
    focusedId: 'abc',
    dialogId: 'abc',
    dialogDarkIcons: true,
    activityId: 'def',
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
    changedMode: 'yes',
    restored: shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id),
    restoredMode: 'auto',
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

it.each([
  ['yes', 'share_card_night_mode_change_not_observed', 'no', 'no'],
  ['no', 'share_card_activity_dialog_style_not_restored', 'yes', 'yes'],
])(
  'fails if system night mode cannot reach %s even when the icons agree',
  async (blockedMode, reason, changedMode, restoredMode) => {
    let windows = dump('LIGHT_STATUS_BARS')
    let appliedMode = 'no'
    const observe = vi.fn()
    await expect(
      proveShareCardDialogAppearance({
        appId: id,
        readNightMode: () => `Night mode: ${appliedMode}`,
        setNightMode: (mode) => {
          if (mode !== blockedMode) appliedMode = mode
          windows = dump('LIGHT_STATUS_BARS', mode === 'yes' ? '' : 'LIGHT_STATUS_BARS')
        },
        windowDump: () => windows,
        observe,
      })
    ).rejects.toThrow(reason)
    expect(observe).toHaveBeenCalledWith(
      expect.objectContaining({ changedMode, restoredMode })
    )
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

const focusParent = (window: string) =>
  window.replace('mCurrentFocus=Window{abc', 'mCurrentFocus=Window{def')

it('waits after dismissal for focus and the original style on the backing Activity', async () => {
  vi.useFakeTimers()
  let windows = dump('LIGHT_STATUS_BARS')
  const expected = shareCardStatusBarSnapshot(windows, id)
  const observe = vi.fn()
  setTimeout(() => {
    windows = focusParent(dump('LIGHT_STATUS_BARS'))
  }, 500)
  const proof = proveShareCardParentAppearance({
    appId: id,
    windowDump: () => windows,
    expected,
    observe,
  })
  await vi.advanceTimersByTimeAsync(500)
  await proof
  expect(observe).toHaveBeenCalledWith({
    expected,
    after: shareCardStatusBarSnapshot(windows, id),
  })
})

it.each([
  ['Dialog still in focus', dump('LIGHT_STATUS_BARS')],
  ['different Activity', focusParent(dump('LIGHT_STATUS_BARS')).replaceAll('def', 'dea')],
  [
    'foreign window owner',
    focusParent(
      dump('LIGHT_STATUS_BARS').replaceAll(`package=${id} `, 'package=foreign.app ')
    ),
  ],
  ['wrong icon style', focusParent(dump('LIGHT_STATUS_BARS', ''))],
])('rejects a dismissal with %s', async (_reason, windows) => {
  vi.useFakeTimers()
  const proof = proveShareCardParentAppearance({
    appId: id,
    windowDump: () => windows,
    expected: shareCardStatusBarSnapshot(dump('LIGHT_STATUS_BARS'), id),
    observe: vi.fn(),
  })
  const rejected = expect(proof).rejects.toThrow(
    'share_card_parent_activity_style_not_restored'
  )
  await vi.advanceTimersByTimeAsync(10_000)
  await rejected
})
