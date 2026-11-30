// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-100-finish-scheduled-share-card-verification.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { parseAllDocuments } from 'yaml'

const root = new URL('../../', import.meta.url)
const postDetail = 'community-post-detail'
const postShare = 'community-share-card-open-${MAESTRO_POST_ID}'
const back = 'app-top-bar-back'
const todayTab = 'tab-home'

function read(path) {
  return fs.readFileSync(new URL(path, root), 'utf8')
}

function flow(name) {
  const [, commands] = parseAllDocuments(read(`maestro/story68/${name}.yaml`))
  return commands.toJS()
}

function subflow(step) {
  return step.runFlow?.file ?? step.runFlow
}

test('real Community Save extracts the original before leaving detail for the next matrix flow', () => {
  const runner = read('scripts/run-story68-native.mjs')
  const lines = runner.split('\n').map((line) => line.trim())
  const matrix = lines.indexOf("if (inMatrixSection(plan, shard, 'pre-locale')) {")
  const post = lines.indexOf("open('post')", matrix)
  const today = lines.indexOf("open('outfit')", post)
  assert.ok(matrix >= 0 && post > matrix && today > post, 'Community Save to Today')
  const transition = lines.slice(post - 1, today + 1)
  assert.deepEqual(
    transition.filter((line) => line && !line.startsWith('//')),
    [
      "fixture('real')",
      "open('post')",
      'captureApproved()',
      "maestro('maestro/story68/save.yaml')",
      "extract('post')",
      "mark('M-POST M-SAVE')",
      'await proveEditedCommunitySave(extract, mark)',
      "maestro('maestro/story68/close-post-share.yaml')",
      'const detector = await runNativeFaceDetectorProbe({',
      'root,',
      'device,',
      'platform,',
      'appId,',
      'adb,',
      'run,',
      'openUrl,',
      '})',
      'console.log(JSON.stringify({ osLocalFaceDetector: detector }))',
      "if (platform === 'ios') {",
      "maestro('maestro/story68/community-draft-background-ios.yaml')",
      "mark('M-A11Y:community-draft-native-host-foreground')",
      '}',
      "open('outfit')",
    ]
  )
})

test('Community detail exposes the exact saved post before Back restores the Today tab', () => {
  // Android API36 and API32 run 46375641230 showed Back and the fixture Share control
  // after real Save. The failed Today tap had no tab to select on that screen.
  const [, dismiss, detail, fixture, leave, gone, tab, ...extra] =
    flow('close-post-share')
  assert.deepEqual(extra, [], 'one Back and no recovery commands')
  assert.equal(subflow(dismiss), 'dismiss-share-card.yaml')
  assert.equal(detail.extendedWaitUntil.visible.id, postDetail)
  assert.equal(fixture.scrollUntilVisible.element.id, postShare)
  assert.deepEqual(leave.tapOn, { id: back, retryTapIfNoChange: false })
  assert.equal(gone.extendedWaitUntil.notVisible.id, postDetail)
  assert.equal(tab.extendedWaitUntil.visible.id, todayTab)
  for (const step of [detail, fixture, leave, gone, tab]) {
    assert.equal(step.optional, undefined)
    assert.equal(Object.values(step)[0].optional, undefined)
  }
  const [today, outfit] = flow('open-outfit')
  assert.deepEqual(today.tapOn, { id: todayTab })
  assert.equal(subflow(outfit), '../subflows/open-today-outfit-details.yaml')
})

test('Step 101 receiver return dismisses only a visible composer before checking its owned post', () => {
  const [{ runFlow: receiver }, { runFlow: ordinary }, { extendedWaitUntil: detail }] =
    flow('close-post-share')
  const [dismiss, closed] = receiver.commands
  assert.equal(receiver.commands.length, 2)
  assert.equal(subflow(dismiss), 'dismiss-share-card.yaml')
  const selector = dismiss.runFlow.when.visible.id
  assert.equal(selector, 'share-card-(title|save|cancel|preview-loaded-.*)')
  assert.deepEqual(closed, { assertNotVisible: { id: selector } })
  assert.equal(detail.visible.id, postDetail)

  const enabled = (branch, env) => runInNewContext(branch.when.true.slice(2, -1), env)
  const receiverEnv = { MAESTRO_CC101_RECEIVER_RETURN: '1' }
  assert.equal(enabled(receiver, receiverEnv), true)
  assert.equal(enabled(ordinary, receiverEnv), false)
  assert.equal(enabled(receiver, {}), false)
  assert.equal(enabled(ordinary, {}), true)

  const composerIsVisible = (elements) =>
    elements.some((id) => new RegExp(`^${selector}$`).test(id))
  assert.equal(composerIsVisible([postDetail, 'share-card-title']), true)
  assert.equal(composerIsVisible([back, postDetail, postShare]), false)
})

test('Step 101 real chooser waits for the composer or its exact owned post', () => {
  const receipt = flow('share-covered-community-android')
  assert.deepEqual(receipt.at(-2), { tapOn: { text: 'CC69 Receiver' } })
  const { extendedWaitUntil: returned } = receipt.at(-1)
  assert.equal(returned.timeout, 20_000)
  const fixtureId = 'cc68-native-00000000-0000-4000-8000-000000000101'
  const opener = postShare.replace('${MAESTRO_POST_ID}', fixtureId)
  const selector = new RegExp(
    returned.visible.id.replace('${MAESTRO_POST_ID}', fixtureId)
  )
  assert.equal(selector.test('share-card-title'), true)
  assert.equal(selector.test(opener), true)
  for (const unrelated of [postDetail, back, 'chooser', opener + '-other']) {
    assert.equal(selector.test(unrelated), false)
  }
})

test('ordinary iOS cancellation still requires a restored tab', () => {
  const steps = flow('cancel')
  assert.equal(subflow(steps[0]), 'dismiss-share-card.yaml')
  const ios = steps.find((step) => step.runFlow?.when?.platform === 'iOS')
  assert.ok(ios, 'ordinary iOS cancel branch')
  assert.deepEqual(ios.runFlow.commands.at(-1), { assertVisible: { id: todayTab } })
})
