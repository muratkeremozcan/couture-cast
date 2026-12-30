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

/**
 * Mobilewright's driver, with one addition: a dialog about another app that appears during a test
 * is answered with Wait. Every action and assertion reads the screen here first, so each one sees
 * the app again. The test report lists every answered dialog.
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
    const roots = await super.getViewHierarchy()
    const dialog = foreignNotRespondingDialog(roots, this.appLabel)
    if (!dialog) return roots
    // Locators read this same method, so the driver can only touch the button by its position.
    // The position comes from the tree just read, on any screen size.
    await this.tap(dialog.x, dialog.y)
    test.info().annotations.push({ type: 'answered-dialog', description: dialog.title })
    return super.getViewHierarchy()
  }
}
