// What a failed open of the Story 6.5 app left on screen, as closed values only.
//
// The open flows' Maestro output stays private (it can show a signed-in account), so a failed
// `open` published nothing that said whether the app was still loading, covered by a developer
// menu or behind a system alert (ios-native 51730259885). This record holds the commands' closed
// trace, which of a fixed list of product ids and developer or system controls were on the failed
// step's screen, whether the app ran, and the host load. No other text is copied.
import fs from 'node:fs'
import path from 'node:path'
import { privateFlowFailure } from './maestro-closed-trace.mjs'

export const OPEN_FAILURE_FILE = 'failed-open.json'

export const IDS = ['app-root-mounted', 'tab-home', 'app-top-bar', 'app-top-bar-back']
// The developer texts are the ones in the installed native sources: expo-dev-menu and
// expo-dev-launcher ios/SwiftUI, React/CoreModules/RCTRedBox*Controller.mm (whose simulator
// buttons carry their key on a second line) and RCTJavaScriptLoader.mm.
const TEXTS = Object.freeze({
  'open-in-alert': /^Open in /,
  open: /^Open$/,
  cancel: /^Cancel$/,
  'developer-menu-intro': /^This is the developer menu/,
  continue: /^Continue$/,
  close: /^Close$/,
  'developer-menu': /^Connected to:/,
  'performance-monitor': /^(?:Toggle p|P)erformance monitor$/,
  'launcher-servers': /^Development servers$/i,
  bundling: /^(?:Bundling|Downloading|Loading)\b/,
  'load-error': /^There was a problem loading the project/,
  'red-box': /^(?:Reload JS$|Reload\n|Dismiss(?:\n|$))/,
  allow: /^Allow$/,
})

export function screenHierarchies(directory) {
  if (!fs.existsSync(directory)) return []
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return screenHierarchies(file)
    return path.basename(directory) === 'screen-hierarchy' && /\.json$/.test(entry.name)
      ? [file]
      : []
  })
}

/** The known ids and controls on one Maestro hierarchy, and how many nodes it has. */
export function closedOpenScreen(tree, known = IDS) {
  const ids = new Set()
  const controls = new Set()
  let nodeCount = 0
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    nodeCount += 1
    const attributes = node.attributes ?? {}
    if (known.includes(attributes['resource-id'])) ids.add(attributes['resource-id'])
    for (const text of [attributes.text, attributes.accessibilityText])
      for (const [name, pattern] of Object.entries(TEXTS))
        if (typeof text === 'string' && pattern.test(text)) controls.add(name)
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree)
  return { nodeCount, ids: [...ids].sort(), controls: [...controls].sort() }
}

/** The record of one failed open; `screen` is null when Maestro saved no readable hierarchy. */
export function openFailure({ flow, label, status, output, appRunning, load1 }) {
  let screen = null
  const file = screenHierarchies(output).sort().at(-1)
  try {
    if (file) screen = closedOpenScreen(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    // An unreadable hierarchy leaves the trace, the process and the load to read.
  }
  return {
    ...privateFlowFailure({ flow, label, status, output }),
    screen,
    appRunning: appRunning === true,
    hostLoad1: Number.isFinite(load1) ? Math.round(load1) : null,
  }
}
