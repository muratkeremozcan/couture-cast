import { setTimeout as delay } from 'node:timers/promises'
import { test } from '@playwright/test'
import { MobilecliDriver } from '@mobilewright/driver-mobilecli'

const flatten = (nodes) => nodes.flatMap((node) => [node, ...flatten(node.children)])
const byId = (nodes, id) => nodes.find((node) => node.identifier === `android:id/${id}`)

/**
 * The "isn't responding" dialog of another app, such as System UI, or undefined. The same dialog
 * for the app under test is a product failure, so it stays on screen and fails the test.
 */
export function foreignNotRespondingDialog(roots, appLabel) {
  const nodes = flatten(roots)
  const wait = byId(nodes, 'aerr_wait')
  const titleNode = byId(nodes, 'alertTitle')
  const title = titleNode?.text || titleNode?.label || ''
  if (!wait || !title || title.includes(appLabel)) return undefined
  const { x, y, width, height } = wait.bounds
  return { title, x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
}

/** An app that starts on a slow phone needs seconds. Between two windows of one app it is a moment. */
const WINDOW_MS = 30_000
const SYSTEM_UI = 'com.android.systemui:id/'

/** The names under one root of the tree. Android gives a window a root of its own. */
const namesIn = (root) => flatten([root]).flatMap(({ identifier }) => identifier || [])

/** Whether Android lists nothing, or only its own status bar. */
function noWindow(roots) {
  const windows = roots.map(namesIn)
  if (!windows.length) return true
  // A window without any name is still a window, also next to the status bar.
  const system = (names) =>
    names.length && names.every((name) => name.startsWith(SYSTEM_UI))
  return windows.every(system) && windows.flat().includes(`${SYSTEM_UI}status_bar`)
}

/**
 * Reads the screen until a window is on it. Between two windows, such as a closing sheet and the page
 * under it, Android has none for a moment. That read would pass every check that something is gone, and
 * a scroll that starts then goes past an element that is there already.
 * @template Node
 * @param {() => Promise<Node[]>} read
 * @param {{ pause?: (ms: number) => Promise<unknown>, now?: () => number }} [clock]
 */
export async function shownScreen(read, { pause = delay, now = Date.now } = {}) {
  const deadline = now() + WINDOW_MS
  for (;;) {
    const roots = await read()
    if (!noWindow(roots)) return roots
    if (now() >= deadline) throw new Error('no_window_on_screen')
    await pause(50)
  }
}

/**
 * Mobilewright's driver, with two additions. It waits out the moment between two windows. And a dialog
 * about another app that appears during a test is answered with Wait. Every action and assertion reads
 * the screen here first, so each one sees the app again. The test report lists every answered dialog.
 */
export class Driver extends MobilecliDriver {
  /** @param {{ port: number, appLabel: string }} options */
  constructor({ port, appLabel }) {
    // Each run has its own mobilecli server. On a shared port, the first run to end would stop the
    // server under the other run.
    super({ url: `ws://localhost:${port}/ws` })
    this.appLabel = appLabel
  }

  /** @returns {ReturnType<MobilecliDriver['getViewHierarchy']>} */
  async getViewHierarchy() {
    const read = () => shownScreen(() => super.getViewHierarchy())
    const roots = await read()
    const dialog = foreignNotRespondingDialog(roots, this.appLabel)
    if (!dialog) return roots
    // Locators read this same method, so the driver can only touch the button by its position.
    // The position comes from the tree just read, on any screen size.
    await this.tap(dialog.x, dialog.y)
    test.info().annotations.push({ type: 'answered-dialog', description: dialog.title })
    return read()
  }
}
