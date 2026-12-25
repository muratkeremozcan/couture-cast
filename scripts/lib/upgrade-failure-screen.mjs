// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// What a failed observation of the iOS upgrade journey left on screen, as closed values only: the
// product ids of a fixed list, system and developer controls, whether the app ran and the host
// load. The upgrade report kept only the tail of Maestro's text, so run 51749104521 said that
// tab-home was not visible and not that the app stood on a screen without a tab bar.
import fs from 'node:fs'
import { IDS, closedOpenScreen, screenHierarchies } from './story65-open-failure.mjs'

/** The screens and controls the journey's flows stand on or wait for. */
export const UPGRADE_IDS = Object.freeze([
  ...IDS,
  'tab-settings',
  'weather-header',
  'notification-settings-screen',
  'notification-settings-retry',
  'settings-language-screen',
  'outfit-share-card-open',
  'today-outfit-details-collapsed',
  'today-outfit-details-expanded',
  'share-card-title',
  'share-card-preview-loaded',
])

/** The newest hierarchy Maestro saved since the observation began, reduced to closed values. */
export function upgradeFailureScreen({ directories, since, appRunning, load1 }) {
  const newest = directories
    .flatMap(screenHierarchies)
    .map((file) => ({ file, savedAt: fs.statSync(file).mtimeMs }))
    .filter(({ savedAt }) => savedAt >= since)
    .sort((a, b) => a.savedAt - b.savedAt || a.file.localeCompare(b.file))
    .at(-1)
  let screen = null
  try {
    if (newest)
      screen = closedOpenScreen(
        JSON.parse(fs.readFileSync(newest.file, 'utf8')),
        UPGRADE_IDS
      )
  } catch {
    // An unreadable hierarchy leaves the process and the load to read.
  }
  return {
    screen,
    appRunning: appRunning === true,
    hostLoad1: Number.isFinite(load1) ? Math.round(load1) : null,
  }
}
