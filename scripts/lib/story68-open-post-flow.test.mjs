// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { parseAllDocuments } from 'yaml'

const flow = fs.readFileSync(
  fileURLToPath(new URL('../../maestro/story68/open-post.yaml', import.meta.url)),
  'utf8'
)
const PHOTO = 'community-card-open-${MAESTRO_POST_ID}'
const TITLE = 'community-card-title-${MAESTRO_POST_ID}'
const repeats = [...flow.matchAll(/- repeat:[\s\S]*?times:\s*(\d+)/g)].map((m) => ({
  at: m.index,
  times: Number(m[1]),
  target: /id:\s*(\S+)/.exec(m[0])?.[1],
}))

test('every way the post can be missing fails with its own named reason', () => {
  for (const reason of [
    'community_feed_list_absent',
    'feed_skeleton_still_showing',
    'feed_error_state',
    'feed_unavailable_state',
    'feed_empty_state',
    'owned_post_not_reached_through_latest',
    'owned_post_title_not_reachable',
    'share_card_preview_not_loaded',
  ])
    assert.match(flow, new RegExp(`label: '${reason}'`), reason)
})

test('the bounded Latest walk uses Next and stops when the owned photo is visible', () => {
  const [walk] = repeats
  assert.equal(repeats.length, 1)
  assert.equal(walk.target, PHOTO)
  assert.equal(walk.times, 2)
  const waitAt = flow.indexOf('- extendedWaitUntil:', walk.at)
  const navigation = flow.slice(walk.at, waitAt)
  assert.match(navigation, /- tapOn:\n\s+id: community-feed-next/)
  assert.doesNotMatch(navigation, /- swipe:|- scrollUntilVisible:/)
})

test('iOS restores the visible Latest navigation before the bounded walk', () => {
  const restore = flow.slice(0, repeats[0].at)
  assert.match(
    restore,
    /platform: iOS\n\s+commands:\n\s+- scrollUntilVisible:\n\s+element:\n\s+id: community-feed-next\n\s+direction: UP\n\s+timeout: 12000\n\s+centerElement: true\n\s+label: 'latest_navigation_not_reachable'/
  )
  assert.doesNotMatch(restore, /- swipe:|- retry:/)
})

test('the selected post title opens detail before the Share control is reached', () => {
  const [, document] = parseAllDocuments(flow)
  const commands = document.toJS()
  const tap = commands.findIndex((step) => step.tapOn?.id === TITLE)
  assert.ok(tap >= 3)
  const positions = commands.slice(tap - 3, tap).map((step) => step.runFlow)
  const search = (centerElement) => ({
    scrollUntilVisible: {
      element: { id: TITLE },
      direction: 'DOWN',
      timeout: 12000,
      centerElement,
      label: 'owned_post_title_not_reachable',
    },
  })
  // Run 51869140041, iOS shard 1: the title was fully visible at the feed's end, and centering it
  // swiped four more times without moving it until the 12 s ran out.
  const lift = [
    { swipe: { start: '50%, 70%', end: '50%, 55%', duration: 1000 } },
    'waitForAnimationToEnd',
  ]
  for (const [appId, platform, expected] of [
    ['host.exp.exponent', 'Android', [search(false)]],
    ['host.exp.exponent', 'iOS', [search(false)]],
    ['com.couturecast.story68', 'Android', [search(true)]],
    ['com.couturecast.story68', 'iOS', [search(false), ...lift]],
  ]) {
    const selected = positions.filter(
      ({ when }) =>
        (when.platform ?? platform) === platform &&
        runInNewContext(when.true.slice(2, -1), { MAESTRO_APP_ID: appId })
    )
    assert.equal(selected.length, 1, `${appId} ${platform}`)
    assert.deepEqual(selected[0].commands, expected, `${appId} ${platform}`)
  }
  assert.match(
    flow,
    /- tapOn:\n\s+id: community-card-title-\$\{MAESTRO_POST_ID\}\n- extendedWaitUntil:\n\s+visible:\n\s+id: community-post-detail\n\s+timeout: \d+\n- scrollUntilVisible:\n\s+element:\n\s+id: community-share-card-open-\$\{MAESTRO_POST_ID\}/
  )
})

test('the walk waits for settled feed content before reaching Next', () => {
  const checks = [
    'community-feed-list',
    'community-feed-skeleton',
    'community-feed-error',
    'community-feed-unavailable',
    'community-feed-empty',
  ].map((id) => flow.indexOf(`id: ${id}`))
  const firstNavigation = flow.indexOf('id: community-feed-next')
  assert.ok(
    checks.every((at, index) => at > (checks[index - 1] ?? 0) && at < firstNavigation)
  )
})

test('the card is found on the feed surface, not through the highlighted deep-link copy', () => {
  assert.doesNotMatch(flow, /highlighted-community-card|openLink|source=notification/)
  assert.doesNotMatch(flow, /community-card-author-/)
  assert.match(flow, /community-card-open-\$\{MAESTRO_POST_ID\}/)
})

const OPENER = 'community-share-card-open-${MAESTRO_POST_ID}'
const guardHead =
  /^\s+- runFlow:\n\s+when:\n\s+notVisible:\n\s+id: share-card-title\n\s+commands:\n/

/** The retry body of the opener attempt: its top-level commands, in order. */
function attemptCommands(text) {
  const retry =
    /- retry:\n\s+maxRetries: 2\n\s+commands:\n([\s\S]*?)\n- extendedWaitUntil:\n\s+visible:\n\s+id: share-card-preview-loaded/.exec(
      text
    )
  return retry ? retry[1].split(/\n(?= {6}- )/) : null
}

/** Everything wrong with the attempt: the lift and the tap are only reachable while the title is absent. */
function openerAttemptProblems(text) {
  const items = attemptCommands(text)
  if (!items || items.length !== 2) return ['retry holds a guard and the strict wait']
  const [guard, wait] = items
  const problems = []
  if (!guardHead.test(guard)) problems.push('attempt not guarded on the title')
  const inner = guard.replace(guardHead, '').split(/\n(?= {12}- )/)
  if (inner.length !== 2) problems.push('guard holds the lift and the guarded tap')
  const [lift = '', tap = ''] = inner
  if (!/platform: iOS/.test(lift) || !/- swipe:/.test(lift) || /- tapOn:/.test(lift))
    problems.push('the lift is an iOS-only swipe without a tap')
  if (
    !guardHead.test(tap) ||
    tap.replace(guardHead, '').trim() !== `- tapOn:\n                      id: ${OPENER}`
  )
    problems.push('the opener tap is alone inside its own title guard')
  if (/- swipe:|- tapOn:/.test(wait)) problems.push('nothing acts after the guard')
  if (
    !/^\s+- extendedWaitUntil:\n\s+visible:\n\s+id: share-card-title\n\s+timeout: 5000\n\s+label: 'share_card_press_not_received'$/.test(
      wait
    )
  )
    problems.push('the strict wait names share_card_press_not_received')
  return problems
}

test('the opener tap is guarded twice: attempt and tap, then a strict wait for the composer title', () => {
  assert.deepEqual(openerAttemptProblems(flow), [])
  assert.equal([...flow.matchAll(/^\s*- retry:/gm)].length, 1)
  // The only tapOn of the opener sits inside the retry.
  const taps = [...flow.matchAll(/- tapOn:\n\s+id: community-share-card-open/g)]
  assert.equal(taps.length, 1)
  assert.ok(flow.indexOf('- retry:') < taps[0].index)
})

test('the opener attempt check rejects a swipe or tap that sits outside its guards', () => {
  const guarded = attemptCommands(flow)[0]
  const tapBlock = guarded.slice(guarded.lastIndexOf('            - runFlow:'))
  const mutations = {
    'a tap after the outer guard': flow.replace(
      '      - extendedWaitUntil:\n          visible:\n            id: share-card-title',
      `      - tapOn:\n          id: ${OPENER}\n      - extendedWaitUntil:\n          visible:\n            id: share-card-title`
    ),
    'a swipe after the outer guard': flow.replace(
      '      - extendedWaitUntil:\n          visible:\n            id: share-card-title',
      '      - swipe:\n          start: 50%, 70%\n          end: 50%, 55%\n      - extendedWaitUntil:\n          visible:\n            id: share-card-title'
    ),
    'a tap outside the inner guard': flow.replace(
      tapBlock,
      `            - tapOn:\n                id: ${OPENER}\n`
    ),
    'no outer guard': flow.replace(
      / {6}- runFlow:\n\s+when:\n\s+notVisible:\n\s+id: share-card-title\n\s+commands:\n/,
      '      - runFlow:\n          when:\n            platform: iOS\n          commands:\n'
    ),
    'a weaker wait': flow.replace("label: 'share_card_press_not_received'", ''),
  }
  for (const [name, mutated] of Object.entries(mutations)) {
    assert.notEqual(mutated, flow, `${name} must change the flow`)
    assert.notDeepEqual(openerAttemptProblems(mutated), [], name)
  }
})
