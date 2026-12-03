export function shareCardStatusBarSnapshot(
  dump: string,
  appId: string
): {
  focusedId: string | null
  dialogId: string | null
  dialogDarkIcons: boolean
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
    restored?: ReturnType<typeof shareCardStatusBarSnapshot>
  }) => void
}): Promise<void>
