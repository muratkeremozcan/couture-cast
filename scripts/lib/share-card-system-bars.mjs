const lightStatusBars = (window) => /\bapr=[^\n]*\bLIGHT_STATUS_BARS\b/.test(window)

export function shareCardStatusBarSnapshot(dump, appId) {
  const component = `${appId}/${appId}.MainActivity`
  const focused = dump.match(/mCurrentFocus=Window\{([a-f0-9]+) u\d+ ([^}]+)\}/)
  const focusedId = focused?.[2] === component ? focused[1] : null
  const windows = dump
    .split(/\n {2}Window #/)
    .slice(1)
    .filter((block) => {
      const identity = /^\d+ Window\{[a-f0-9]+ u\d+ ([^}]+)\}:/.exec(block)?.[1]
      const owner = /^ {4}mOwnerUid=\d+ [^\n]*\bpackage=(\S+)/m.exec(block)?.[1]
      return identity === component && owner === appId
    })
  const dialog = windows.find(
    (block) => block.match(/^\d+ Window\{([a-f0-9]+) /)?.[1] === focusedId
  )
  const activity = windows.find((block) => /\bty=BASE_APPLICATION\b/.test(block))
  const isDialog = /\bty=APPLICATION\b/.test(dialog ?? '')
  return {
    focusedId,
    dialogId: isDialog ? focusedId : null,
    dialogDarkIcons: isDialog && lightStatusBars(dialog),
    activityId: activity?.match(/^\d+ Window\{([a-f0-9]+) /)?.[1] ?? null,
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

async function waitForSnapshot(windowDump, appId, matches) {
  const deadline = Date.now() + 10_000
  for (;;) {
    const snapshot = shareCardStatusBarSnapshot(windowDump(), appId)
    if (matches(snapshot) || Date.now() >= deadline) return snapshot
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** Prove the Activity style changes while the same focused Dialog keeps dark icons. */
export async function proveShareCardDialogAppearance({
  appId,
  readNightMode,
  setNightMode,
  windowDump,
  observe,
}) {
  const readMode = () => /^Night mode: (auto|yes|no)$/.exec(readNightMode().trim())?.[1]
  const mode = readMode()
  if (!mode) throw new Error('share_card_night_mode_unknown')
  const initialDump = windowDump()
  assertShareCardDialogStatusBar(initialDump, appId)
  const before = shareCardStatusBarSnapshot(initialDump, appId)
  if (before.activityDarkIcons === null)
    throw new Error('share_card_activity_status_icons_missing')

  const matches = (snapshot, activityDarkIcons) =>
    snapshot.activityDarkIcons === activityDarkIcons &&
    snapshot.activityId === before.activityId &&
    snapshot.dialogId === before.dialogId &&
    snapshot.dialogDarkIcons
  const waitFor = (activityDarkIcons) =>
    waitForSnapshot(windowDump, appId, (snapshot) => matches(snapshot, activityDarkIcons))

  let changed
  let changedMode
  let restored
  let restoredMode
  const targetMode = before.activityDarkIcons ? 'yes' : 'no'
  try {
    setNightMode(targetMode)
    changed = await waitFor(!before.activityDarkIcons)
    changedMode = readMode()
  } finally {
    try {
      setNightMode(mode)
      restored = await waitFor(before.activityDarkIcons)
      restoredMode = readMode()
    } finally {
      observe({ mode, before, changed, changedMode, restored, restoredMode })
    }
  }
  if (changedMode !== targetMode)
    throw new Error('share_card_night_mode_change_not_observed')
  if (!matches(changed, !before.activityDarkIcons))
    throw new Error('share_card_activity_dialog_transition_not_observed')
  if (!matches(restored, before.activityDarkIcons) || restoredMode !== mode)
    throw new Error('share_card_activity_dialog_style_not_restored')
  return restored
}

/** Prove closing the Dialog returns focus and icon styling to the same backing Activity. */
export async function proveShareCardParentAppearance({
  appId,
  windowDump,
  expected,
  observe,
}) {
  const matches = (snapshot) =>
    snapshot.focusedId === expected.activityId &&
    snapshot.activityId === expected.activityId &&
    snapshot.dialogId === null &&
    snapshot.activityDarkIcons === expected.activityDarkIcons
  const after = await waitForSnapshot(windowDump, appId, matches)
  observe({ expected, after })
  if (!expected.activityId || !matches(after))
    throw new Error('share_card_parent_activity_style_not_restored')
}
