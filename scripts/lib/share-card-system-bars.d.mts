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
