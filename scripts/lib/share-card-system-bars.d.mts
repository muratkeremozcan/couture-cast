export function shareCardStatusBarSnapshot(
  dump: string,
  appId: string
): {
  focusedId: string | null
  dialogId: string | null
  dialogDarkIcons: boolean
  activityId: string | null
  activityDarkIcons: boolean | null
}
export function assertShareCardDialogStatusBar(dump: string, appId: string): true
export function proveShareCardDialogAppearance(options: {
  appId: string
  readNightMode: () => string
  setNightMode: (mode: 'auto' | 'yes' | 'no') => void
  windowDump: () => string
  observe: (record: {
    mode: 'auto' | 'yes' | 'no'
    before: ReturnType<typeof shareCardStatusBarSnapshot>
    changed?: ReturnType<typeof shareCardStatusBarSnapshot>
    changedMode?: 'auto' | 'yes' | 'no'
    restored?: ReturnType<typeof shareCardStatusBarSnapshot>
    restoredMode?: 'auto' | 'yes' | 'no'
  }) => void
}): Promise<ReturnType<typeof shareCardStatusBarSnapshot>>
export function proveShareCardParentAppearance(options: {
  appId: string
  windowDump: () => string
  expected: ReturnType<typeof shareCardStatusBarSnapshot>
  observe: (record: {
    expected: ReturnType<typeof shareCardStatusBarSnapshot>
    after: ReturnType<typeof shareCardStatusBarSnapshot>
  }) => void
}): Promise<void>
