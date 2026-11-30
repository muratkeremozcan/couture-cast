// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
// Learning path Step 58: Production status and nightly health.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-58-production-status-and-nightly-health
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-103-repair-mobile-nightly-home-and-share-witnesses
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { parse } from 'yaml'

const dir = fileURLToPath(new URL('../../maestro/story68/', import.meta.url))
const read = (name) => fs.readFileSync(`${dir}${name}`, 'utf8')

test('an owned proof requires the committed Details row before making a press', () => {
  const subflow = read('../subflows/open-today-outfit-details.yaml')
  assert.match(
    subflow,
    /scrollUntilVisible:\s+element:\s+id: 'today-outfit-details'[\s\S]*MAESTRO_CC68_REQUIRE_TODAY_DETAILS === '1'[\s\S]*assertVisible:\s+id: today-outfit-details-\(collapsed\|expanded\)\s+label: today_outfit_details_committed_state_required\s+- runFlow:\s+when:\s+visible:\s+id: today-outfit-details-collapsed/
  )
  assert.match(
    subflow,
    /visible:\s+id: today-outfit-details-collapsed\s+commands:\s+- tapOn:\s+id: today-outfit-details\s+retryTapIfNoChange: false\s+- assertVisible:\s+id: today-outfit-details-expanded/
  )
})

test('guarded Details expands once and legacy Details still uses the comfort-note witness', () => {
  const [, , guarded, legacy] = parse(
    read('../subflows/open-today-outfit-details.yaml').split(/^---$/m)[1]
  )
  const cases = [
    { name: 'guarded collapsed', visible: ['today-outfit-details-collapsed'], taps: 1 },
    {
      name: 'guarded expanded with notes offscreen',
      visible: ['today-outfit-details-expanded'],
      taps: 0,
    },
    { name: 'legacy collapsed', visible: [], taps: 1 },
    {
      name: 'legacy expanded with notes visible',
      visible: ['outfit-comfort-notes'],
      taps: 0,
    },
  ]
  for (const { name, visible, taps } of cases) {
    const shown = (selector) =>
      visible.some((id) => new RegExp(`^(?:${selector.id})$`).test(id))
    const tapCommands = [guarded.runFlow, legacy.runFlow]
      .filter(({ when }) =>
        when.visible ? shown(when.visible) : !shown(when.notVisible)
      )
      .flatMap(({ commands }) =>
        commands.flatMap(({ tapOn }) => (tapOn ? [tapOn.id] : []))
      )
    assert.deepEqual(tapCommands, Array(taps).fill('today-outfit-details'), name)
  }
})

// Runs 26 and 27: the Home ScrollView has a sticky chip bar over its content, and the iOS scroll
// (centerElement true) left the opener under it, so the tap hit a chip. On iOS the opener is never
// centred: the flows go back to scroll offset 0 and only scroll when it is below the fold.
const POSITIONING = [
  'open-outfit.yaml',
  'preparing-cancel.yaml',
  'expo-go-unavailable.yaml',
  'rapid-ready-outfit.yaml',
]
// The held flow taps the opener where rapid-ready-outfit.yaml left it and may not contain a
// runFlow: its tests pin its exact command list.
const POSITIONED_BY_PREVIOUS_FLOW = ['rapid-watermark-held.yaml']

test('every iOS flow that opens the outfit card positions the opener without centring it', () => {
  for (const name of POSITIONING) {
    const flow = read(name)
    const [ios, android] = flow.split(/when:\s+platform: Android/)
    assert.match(
      ios,
      /when:\s+platform: iOS\s+file: position-outfit-open\.yaml/,
      `${name} positions on iOS`
    )
    assert.doesNotMatch(ios, /centerElement: true/, `${name}: iOS never centres`)
    assert.doesNotMatch(
      flow,
      /header-info-modal/,
      `${name}: the header is not the reference`
    )
    assert.match(
      android,
      /scrollUntilVisible:[\s\S]*centerElement: true/,
      `${name}: Android keeps its scroll`
    )
  }
})

test('the positioning subflow returns to offset 0 and only scrolls when the opener is below the fold', () => {
  const subflow = read('position-outfit-open.yaml')
  assert.match(
    subflow,
    /repeat:\s+times: 3\s+commands:\s+- swipe:\s+start: 50%, 30%\s+end: 50%, 85%/,
    'three swipes down reach the top'
  )
  assert.match(
    subflow,
    /when:\s+notVisible:\s+id: outfit-share-card-open\s+above:\s+id: tab-home/,
    'the scroll runs only when the opener is not above the tab bar at offset 0'
  )
  assert.match(subflow, /centerElement: false/)
  assert.doesNotMatch(subflow, /centerElement: true/)
  assert.match(subflow, /start: 50%, 60%\s+end: 50%, 48%/, 'a 105 pt lift')
  assert.match(
    subflow,
    /assertVisible:\s+id: outfit-share-card-open\s+above:\s+id: tab-home\s+label: outfit_opener_clear_of_tab_bar/
  )
})

test('no story68 flow centres the outfit opener on iOS or taps it past a header reference', () => {
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.yaml'))) {
    if (name === 'release-open-outfit.yaml') continue // Android Release only
    const flow = read(name)
    assert.doesNotMatch(flow, /header-info-modal/, name)
    if (POSITIONED_BY_PREVIOUS_FLOW.includes(name)) continue
    // The two subflows position and tap the opener for the flows that run them.
    if (
      !/outfit-share-card-open/.test(flow) ||
      ['position-outfit-open.yaml', 'tap-outfit-open.yaml'].includes(name)
    )
      continue
    assert.match(flow, /file: position-outfit-open\.yaml/, `${name} positions the opener`)
  }
})
