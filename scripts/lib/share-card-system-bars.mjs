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

/** Prove the Activity style changes while the same focused Dialog keeps dark icons. */
export async function proveShareCardDialogAppearance({
  appId,
  readNightMode,
  setNightMode,
  windowDump,
  observe,
}) {
  const mode = /^Night mode: (auto|yes|no)$/.exec(readNightMode().trim())?.[1]
  if (!mode) throw new Error('share_card_night_mode_unknown')
  const initialDump = windowDump()
  assertShareCardDialogStatusBar(initialDump, appId)
  const before = shareCardStatusBarSnapshot(initialDump, appId)
  if (before.activityDarkIcons === null)
    throw new Error('share_card_activity_status_icons_missing')

  const matches = (snapshot, activityDarkIcons) =>
    snapshot.activityDarkIcons === activityDarkIcons &&
    snapshot.dialogId === before.dialogId &&
    snapshot.dialogDarkIcons
  const waitFor = async (activityDarkIcons) => {
    const deadline = Date.now() + 10_000
    for (;;) {
      const snapshot = shareCardStatusBarSnapshot(windowDump(), appId)
      if (matches(snapshot, activityDarkIcons) || Date.now() >= deadline) return snapshot
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }

  let changed
  let restored
  try {
    setNightMode(before.activityDarkIcons ? 'yes' : 'no')
    changed = await waitFor(!before.activityDarkIcons)
  } finally {
    try {
      setNightMode(mode)
      restored = await waitFor(before.activityDarkIcons)
    } finally {
      observe({ mode, before, changed, restored })
    }
  }
  if (!matches(changed, !before.activityDarkIcons))
    throw new Error('share_card_activity_dialog_transition_not_observed')
  if (
    !matches(restored, before.activityDarkIcons) ||
    readNightMode().trim() !== `Night mode: ${mode}`
  )
    throw new Error('share_card_activity_dialog_style_not_restored')
}
