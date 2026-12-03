const lightStatusBars = (window) => /\bapr=[^\n]*\bLIGHT_STATUS_BARS\b/.test(window)

export function shareCardStatusBarSnapshot(dump, appId) {
  const component = `${appId}/${appId}.MainActivity`
  const focused = dump.match(/mCurrentFocus=Window\{([a-f0-9]+) u\d+ ([^}]+)\}/)
  const focusedId = focused?.[2] === component ? focused[1] : null
  const windows = dump.split(/\n {2}Window #/).slice(1)
  const dialog = windows.find(
    (block) => block.match(/^\d+ Window\{([a-f0-9]+) /)?.[1] === focusedId
  )
  const activity = windows.find(
    (block) =>
      block.match(/^\d+ Window\{[a-f0-9]+ u\d+ ([^}]+)\}/)?.[1] === component &&
      /\bty=BASE_APPLICATION\b/.test(block)
  )
  const isDialog = /\bty=APPLICATION\b/.test(dialog ?? '')
  return {
    focusedId,
    dialogId: isDialog ? focusedId : null,
    dialogDarkIcons: isDialog && lightStatusBars(dialog),
    activityDarkIcons: activity ? lightStatusBars(activity) : null,
  }
}

/** Verify the focused RN Dialog window, independently of the backing Activity. */
export function assertShareCardDialogStatusBar(dump, appId) {
  const { focusedId, dialogDarkIcons } = shareCardStatusBarSnapshot(dump, appId)
  if (!focusedId) throw new Error('share_card_dialog_not_focused')
  if (!dialogDarkIcons) throw new Error('share_card_dialog_dark_status_icons_required')
  return true
}
