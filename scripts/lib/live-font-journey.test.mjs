// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Step 111 (Story 6.15b AC3): residual entries bind to the React Native version a build bundles.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-103-repair-mobile-nightly-home-and-share-witnesses
//
// F-13, F-16, F-17 (Codex R4-03, R4-06, R4-07): the journey's order, coverage, unit choice and
// verdict, with device IO replaced by a scripted fake that renders a healthy screen.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'

import { parseAllDocuments } from 'yaml'

import {
  probeRecord,
  rectOf,
  withTextProbe,
} from './fixtures/live-font-text-probe-records.mjs'
import {
  aggregateVerdict,
  numericScale,
  runScreenJourney,
  SCALES,
  screenRunSteps,
  touchTarget,
  SCREENS,
} from './live-font-journey.mjs'
import { expectedTextRatio } from './live-font-scale-proof.mjs'

/**
 * A fake device whose screen relayouts correctly at every scale: the 13 sp label's box follows
 * the platform's text scaling, the update adds one line that persists across launches until
 * reverted (as the Settings locale does), and nothing remounts on the live launch. `breakAt` makes one live capture stale or makes a capture throw.
 */
function fakeDevice(
  platform,
  {
    breakAt,
    throwAt,
    dropMountAt,
    remountOnRevert,
    noScreenMount,
    staleColdAt,
    probe,
    staleScale,
  } = {}
) {
  const calls = []
  let launches = 0
  let launch = 'launch-0'
  let scale = SCALES[platform].base
  let updated = false
  const height = (at) =>
    Math.round(
      40 *
        expectedTextRatio({
          platform,
          androidApi: 36,
          sizeSp: 13,
          from: 1,
          to: numericScale(platform, at),
        })
    )
  // The community screen's mount id; remountOnRevert gives it a new one at the first revert.
  let screenMount = 's1'
  const mounts = (stage, at) => {
    const tag = launch.replace(/[^a-z0-9]/g, '')
    const root = `live-font-mount-root-${tag}`
    return noScreenMount || dropMountAt === `${stage}:${at}`
      ? root
      : `live-font-mount-community-${screenMount}${tag},${root}`
  }
  const screen = (stage, at, stale) => {
    const h = stale ? height(staleScale ?? SCALES[platform].base) : height(at)
    const nodes = [
      {
        id: 'community-new-post-label',
        text: 'New post',
        bounds: `[0,100][300,${100 + h}]`,
      },
      // A 44 pt icon button centred over a 38 pt row, the same box at every scale.
      {
        id: 'header-info-modal',
        text: 'About',
        bounds: '[358,59][402,103]',
        parent: '[240,62][402,100]',
      },
      ...(updated
        ? [{ id: '', text: 'Every band', bounds: `[0,300][300,${300 + h}]` }]
        : []),
    ]
    const capture = {
      stage,
      launch,
      fontScale: numericScale(platform, at),
      osScale: platform === 'android' ? String(at) : at,
      jsFontScale: numericScale(platform, at),
      pid: launch === 'live' ? '500' : String(100 + launches),
      identity:
        platform === 'android'
          ? { root: mounts(stage, at), activity: `act-${launch}`, onCreate: 1 }
          : {
              root: mounts(stage, at),
              scene: `scene-${launch}`,
              window: `window-${launch}`,
            },
      nodes,
      controls: [
        ...['tab-home', 'tab-community', 'tab-settings'].map((id, index) => ({
          id,
          bounds: `[${index * 300},2200][${index * 300 + 300},2400]`,
        })),
      ],
      window: '[0,0][1080,2400]',
    }
    // F-00i: the probe answer a healthy screen gives, then any record `probe` changes.
    const probed = withTextProbe(capture, platform)
    return probe ? probe({ stage, at, stale, capture: probed, updated }) : probed
  }
  const step = (name, value) => {
    calls.push(name)
    if (throwAt && throwAt === name) throw new Error('live_font_hierarchy_invalid: fake')
    return value
  }
  return {
    calls,
    io: {
      cold: async (at) => {
        launches += 1
        launch = `cold-${launches}`
        scale = at
        return step(`cold:${at}`, screen('cold', at, staleColdAt === String(at)))
      },
      launch: async () => {
        launch = 'live'
        step('launch')
      },
      setScale: async (at) => {
        scale = at
        step(`setScale:${at}`)
      },
      navigate: async () => step('navigate'),
      capture: async (stage, at) => step(`capture:${stage}:${at}`, screen(stage, at)),
      settle: async (stage, at) =>
        step(
          `settle:${stage}:${at}`,
          screen(stage, at, [breakAt].flat().includes(`${stage}:${at}`))
        ),
      fullText: async (capture) => capture,
      update: async () => {
        updated = true
        step('update')
      },
      revert: async () => {
        updated = false
        if (remountOnRevert && launch === 'live') screenMount = 's2'
        step('revert')
      },
    },
    get scale() {
      return scale
    },
  }
}

const run = (platform, fake, extra = {}) =>
  runScreenJourney({
    io: fake.io,
    platform,
    androidApi: 36,
    name: 'community',
    reactNativeVersion: '0.88.1',
    androidDensity: () => 420,
    timezone: 'America/Chicago',
    weatherBanner: 'none',
    ...extra,
  })

describe('runScreenJourney', () => {
  test('the iOS Home journey accounts for the compact figure in its cold control', async () => {
    const figureName = 'Preview outfit'
    const fake = fakeDevice('ios', {
      probe: ({ capture, updated }) => {
        const compact = capture.fontScale >= 1.5
        const height = Math.round(24 * capture.fontScale)
        const nodes = [
          { id: 'current-temperature', text: '57°', top: 100 },
          { id: 'current-condition', text: 'Cloudy', top: 200 },
          { id: 'today-outfit-weather-reason', text: 'A light layer', top: 300 },
          ...(updated ? [{ id: 'test-updated', text: 'Hourly forecast', top: 400 }] : []),
        ].map(({ id, text, top }) => ({
          id,
          text,
          bounds: `[0,${top}][300,${top + height}]`,
        }))
        const fullText = nodes.map(({ id, text }) => JSON.stringify([id, text]))
        if (!compact) fullText.push(JSON.stringify(['outfit-figure', figureName]))
        return withTextProbe(
          {
            ...capture,
            identity: {
              ...capture.identity,
              root: capture.identity.root.replace('-community-', '-home-'),
            },
            nodes,
            fullText,
            reachedBottom: true,
            textProbe: undefined,
            homeFigure: { placement: compact ? 'details' : 'inline', name: figureName },
          },
          'ios'
        )
      },
    })

    const result = await run('ios', fake, { name: 'home' })
    assert.deepEqual(result.controls, [
      { scale: 'extra-extra-extra-large', pass: true },
      { scale: 'accessibility-medium', pass: true },
    ])
  })

  test('iOS walks every category and back on one live launch, cold references apart (F-17)', async () => {
    const fake = fakeDevice('ios')
    const result = await run('ios', fake)
    assert.deepEqual(
      result.legs.map((leg) => [leg.from, leg.to]),
      [
        ['large', 'extra-extra-extra-large'],
        ['extra-extra-extra-large', 'accessibility-medium'],
        ['accessibility-medium', 'large'],
      ]
    )
    const live = fake.calls.slice(fake.calls.indexOf('launch'))
    assert.equal(live.filter((call) => call === 'launch').length, 1)
    assert.ok(
      !live.some((call) => call.startsWith('cold:')),
      'no cold launch inside the live journey'
    )
    assert.deepEqual(
      fake.calls.filter((call) => call.startsWith('cold:')),
      ['cold:large', 'cold:extra-extra-extra-large', 'cold:accessibility-medium']
    )
    // Each cold reference's update is reverted before the next launch, so none inherits it.
    const coldPhase = fake.calls.slice(0, fake.calls.indexOf('launch'))
    for (const [index, call] of coldPhase.entries())
      if (call === 'update')
        assert.equal(coldPhase[index + 2], 'revert', coldPhase.join(' '))
    assert.ok(
      result.controls.every((control) => control.pass),
      JSON.stringify(result.controls)
    )
    assert.ok(
      result.legs.every((leg) => leg.pass),
      JSON.stringify(result.legs.map((l) => l.message))
    )
    assert.deepEqual(aggregateVerdict([result], 'ios'), { pass: true, reasons: [] })
  })

  test('Android goes 1.0 to 1.5 and back on the same launch', async () => {
    const fake = fakeDevice('android')
    const result = await run('android', fake)
    assert.deepEqual(
      result.legs.map((leg) => [leg.from, leg.to]),
      [
        ['1', '1.5'],
        ['1.5', '1'],
      ]
    )
    assert.ok(result.legs.every((leg) => leg.pass))
    assert.equal(aggregateVerdict([result], 'android').pass, true)
  })

  test('Step 4 requires the cold growth control on the requested scale', async () => {
    const result = await run('android', fakeDevice('android'))
    assert.equal(aggregateVerdict([result], 'android').pass, true)
    for (const controls of [
      [],
      [{ scale: '1', pass: true }],
      [...result.controls, ...result.controls],
    ]) {
      assert.equal(aggregateVerdict([{ ...result, controls }], 'android').pass, false)
    }
  })

  test('Step 4 refuses a post-update capture from a different launch', async () => {
    const result = await run(
      'android',
      fakeDevice('android', {
        probe({ stage, at, capture }) {
          return stage === 'updated' && at === '1.5'
            ? { ...capture, launch: 'another-launch' }
            : capture
        },
      })
    )
    assert.equal(result.legs[0].pass, false)
    assert.equal(aggregateVerdict([result], 'android').pass, false)
  })

  test('a stale leg fails the run (F-13 oracle failure)', async () => {
    const fake = fakeDevice('android', { breakAt: 'settled:1.5' })
    const result = await run('android', fake)
    assert.equal(result.legs[0].pass, false)
    assert.equal(result.legs[0].error, 'live_font_fix_missing')
    const verdict = aggregateVerdict([result], 'android')
    assert.equal(verdict.pass, false)
    assert.match(verdict.reasons.join(' '), /1->1\.5 live_font_fix_missing/)
  })

  // Antigravity handover R1 (P2-1): the screen's own marker is required in every capture, and
  // its id is compared across the legs of one launch.
  test('a capture without the screen marker fails its leg', async () => {
    const fake = fakeDevice('android', { dropMountAt: 'immediate:1.5' })
    const result = await run('android', fake)
    assert.equal(result.legs[0].pass, false)
    assert.equal(result.legs[0].checks.identity.rootKnown, false)
    assert.equal(result.legs[1].pass, true)
    assert.equal(aggregateVerdict([result], 'android').pass, false)
  })

  test('a screen that never shows its own marker fails every leg', async () => {
    const result = await run('ios', fakeDevice('ios', { noScreenMount: true }))
    assert.ok(result.legs.length > 0)
    for (const leg of result.legs) {
      assert.equal(leg.pass, false)
      assert.equal(leg.checks.identity.rootKnown, false)
    }
  })

  test('a screen remounted by the revert between legs fails the later leg', async () => {
    const fake = fakeDevice('ios', { remountOnRevert: true })
    const result = await run('ios', fake)
    assert.equal(result.legs[0].pass, true)
    assert.equal(result.legs[1].pass, false)
    assert.equal(result.legs[1].checks.identity.rootKept, false)
    assert.equal(aggregateVerdict([result], 'ios').pass, false)
  })

  test('stale geometry is rejected even with a carried baseline entry', async () => {
    const result = await run(
      'android',
      fakeDevice('android', { breakAt: 'settled:1.5' }),
      { residualBaselines: [{ screen: 'community', reactNativeVersion: '0.88.1' }] }
    )
    assert.equal(result.legs[0].error, 'live_font_fix_missing')
    assert.equal(result.legs[0].verdict, 'known-residual')
    assert.equal(aggregateVerdict([result], 'android').pass, false)
  })

  test('a stale cold control fails the whole run', async () => {
    const result = await run('android', fakeDevice('android', { staleColdAt: '1.5' }))
    assert.ok(result.controls.some((control) => !control.pass))
    const verdict = aggregateVerdict([result], 'android')
    assert.equal(verdict.pass, false)
    assert.match(verdict.reasons.join(' '), /control/)
  })

  test('a capture failure fails the run and reports the missing legs (F-13)', async () => {
    const fake = fakeDevice('android', { throwAt: 'capture:immediate:1.5' })
    const result = await run('android', fake)
    assert.equal(result.error.error, 'live_font_hierarchy_invalid')
    const verdict = aggregateVerdict([result], 'android')
    assert.equal(verdict.pass, false)
    assert.match(verdict.reasons.join(' '), /visited nothing of 1\.5,1/)
  })

  // CC-6.15b (iOS run 46815842473, community): a failed flow left no screen in the report.
  test('a journey stopped by an error records what the device showed there', async () => {
    const fake = fakeDevice('ios', { throwAt: 'cold:large' })
    const witnessed = []
    fake.io.witness = async () => {
      witnessed.push(fake.calls.at(-1))
      return {
        image: 'community-failure.png',
        hierarchy: 'community-failure-hierarchy.json',
        appRunning: true,
      }
    }
    const result = await run('ios', fake)
    assert.deepEqual(witnessed, ['cold:large'], 'once, right where the journey stopped')
    assert.deepEqual(result.error, {
      error: 'live_font_hierarchy_invalid',
      message: 'live_font_hierarchy_invalid: fake',
      witness: {
        image: 'community-failure.png',
        hierarchy: 'community-failure-hierarchy.json',
        appRunning: true,
      },
    })
    assert.equal(aggregateVerdict([result], 'ios').pass, false)
  })

  test('a witness that fails itself keeps the journey error and records its own', async () => {
    const fake = fakeDevice('ios', { throwAt: 'cold:large' })
    fake.io.witness = async () => {
      throw new Error('maestro hierarchy failed')
    }
    const result = await run('ios', fake)
    assert.equal(result.error.error, 'live_font_hierarchy_invalid')
    assert.deepEqual(result.error.witness, { error: 'maestro hierarchy failed' })
  })

  test('a passing journey never calls the witness, and one without a witness keeps its shape', async () => {
    const passing = fakeDevice('ios')
    passing.io.witness = async () => assert.fail('no witness on a journey that finishes')
    assert.equal((await run('ios', passing)).error, undefined)
    const plain = fakeDevice('ios', { throwAt: 'cold:large' })
    assert.deepEqual(Object.keys((await run('ios', plain)).error), ['error', 'message'])
  })

  test('no screen is a failed run', () => {
    assert.equal(aggregateVerdict([], 'android').pass, false)
  })
})

describe('touchTarget (F-16)', () => {
  test('iOS uses 44 pt as captured and never asks for an Android density', () => {
    let asked = 0
    assert.equal(
      touchTarget('ios', () => {
        asked += 1
        return 420
      }),
      44
    )
    assert.equal(asked, 0)
  })

  test('Android converts 48 dp to pixels at the device density', () => {
    assert.equal(
      touchTarget('android', () => 420),
      126
    )
    assert.throws(() => touchTarget('android', () => undefined), {
      message: 'live_font_density_required',
    })
  })
})

describe('screenRunSteps', () => {
  test('a config-change run reads the installed React Native version first (review P2-2b)', () => {
    assert.deepEqual(screenRunSteps({ configChange: 'locale', versionKnown: false }), [
      'read-version',
      'config-change',
    ])
    assert.deepEqual(screenRunSteps({ configChange: 'locale', versionKnown: true }), [
      'config-change',
    ])
  })

  test('a journey run reads it once, before the first journey', () => {
    assert.deepEqual(screenRunSteps({ versionKnown: false }), ['read-version', 'journey'])
    assert.deepEqual(screenRunSteps({ versionKnown: true }), ['journey'])
  })
})

// Antigravity r28 (P3, mutant M6): a proposed entry names its proof dir only when the dir sits
// inside the repository, judged on real paths.
// F-00i (TD-01, TEA review of 2026-11-14) through the journey: the cold control,
// the report's clip evidence and strict live rejection.
describe('runScreenJourney with the text layout probe', () => {
  const NEW_POST = JSON.stringify(['community-new-post-label', 'New post'])
  /** Every capture's records with `change(record, context)` applied to each. */
  const editRecords =
    (change) =>
    ({ capture, ...context }) => ({
      ...capture,
      textProbe: {
        ...capture.textProbe,
        records: capture.textProbe.records.map((record) =>
          change({ ...record }, context)
        ),
      },
    })

  test('an ellipsis every cold launch shows passes and is listed per scale for review', async () => {
    const probe = editRecords((record) =>
      record.text === 'About' ? { ...record, ellipsized: 1 } : record
    )
    const result = await run('android', fakeDevice('android', { probe }))
    assert.ok(
      result.legs.every((leg) => leg.pass),
      JSON.stringify(result.legs.map((l) => l.message))
    )
    for (const scale of ['1', '1.5'])
      for (const stage of ['reference', 'updated'])
        assert.deepEqual(result.coldTextProbe[scale][stage].ellipsized, [
          {
            key: '["header-info-modal","About"]#0',
            via: 'text',
            text: 'About',
            ellipsized: 1,
          },
        ])
    assert.equal(aggregateVerdict([result], 'android').pass, true)
  })

  test('an ellipsis only the live screen shows fails its leg', async () => {
    const probe = editRecords((record, { stage, at }) =>
      record.text === 'About' && stage === 'settled' && at === '1.5'
        ? { ...record, ellipsized: 1 }
        : record
    )
    const result = await run('android', fakeDevice('android', { probe }))
    assert.equal(result.legs[0].error, 'live_font_fix_missing')
    assert.match(result.legs[0].message, /failing clipping/)
    assert.equal(result.legs[1].pass, true)
  })

  test('a layout clip at a cold launch fails the F-01 control and the run', async () => {
    const probe = editRecords((record, { stage, at }) =>
      record.text === 'New post' && stage === 'cold' && at === '1.5'
        ? {
            ...record,
            contentRect: [...record.contentRect.slice(0, 3), record.contentRect[3] + 30],
          }
        : record
    )
    const result = await run('android', fakeDevice('android', { probe }))
    assert.equal(result.controls[0].pass, false)
    assert.equal(result.controls[0].error, 'live_font_control_clipped_by_layout')
    const verdict = aggregateVerdict([result], 'android')
    assert.equal(verdict.pass, false)
    assert.match(
      verdict.reasons.join(' '),
      /control 1\.5 live_font_control_clipped_by_layout/
    )
  })

  // iOS: the New post label is an accessibility group over two text views, "New" and "post".
  // On a stale settled or updated screen "post" draws at the new scale inside its stale box.
  const splitNewPost = ({ stage, stale, capture }) => {
    const label = capture.nodes.find((node) => node.id === 'community-new-post-label')
    const [left, top, right, bottom] = rectOf(label.bounds)
    const post = probeRecord('ios', 'post', [left + 150, top, right, bottom])
    if (['settled', 'updated'].includes(stage) && stale)
      post.contentRect = [left + 150, top, right, bottom + 20]
    return {
      ...capture,
      textProbe: {
        ...capture.textProbe,
        records: [
          ...capture.textProbe.records.filter((record) => record.text !== 'New post'),
          probeRecord('ios', 'New', [left, top, left + 140, bottom]),
          post,
        ],
      },
    }
  }
  const groupBreaking = () =>
    fakeDevice('ios', { breakAt: 'settled:extra-extra-extra-large', probe: splitNewPost })

  // TEA ruling 2026-11-14: the iOS leg from extra-extra-extra-large keeps that scale's box, and
  // its clip is the stale box's own, judged against the cold launch it starts from.
  test('a stale clip on a leg that starts above the base keeps the starting-scale box', async () => {
    const xxxl = 'extra-extra-extra-large'
    const fake = () =>
      fakeDevice('ios', {
        breakAt: ['settled:accessibility-medium', 'updated:accessibility-medium'],
        staleScale: xxxl,
        probe: splitNewPost,
      })
    const result = await run('ios', fake())
    const leg = result.legs[1]
    assert.deepEqual([leg.from, leg.to], [xxxl, 'accessibility-medium'])
    assert.equal(leg.error, 'live_font_fix_missing', leg.message)
    const clips = ['clipping', 'postUpdateClipping'].map((check) =>
      leg.checks[check].clipped.find(({ text }) => text === 'post')
    )
    assert.ok(clips.every((clip) => clip?.face === 'staleBox'))
    assert.ok(clips.every((clip) => clip.key === `${NEW_POST}#0>["","post"]#0`))
    assert.equal(leg.pass, false)
  })

  // TEA ruling r49 (ii), iOS 6c85bbb4 Home: a box that kept the base launch's height through the
  // first leg keeps it through the second, so the second leg's clip is stale since the first.
  test('a box stale since an earlier leg of the launch keeps its face on the next leg', async () => {
    const xxxl = 'extra-extra-extra-large'
    const fake = () =>
      fakeDevice('ios', {
        breakAt: [
          `settled:${xxxl}`,
          `updated:${xxxl}`,
          'settled:accessibility-medium',
          'updated:accessibility-medium',
        ],
        probe: splitNewPost,
      })
    const result = await run('ios', fake())
    const leg = result.legs[1]
    assert.deepEqual([leg.from, leg.to], [xxxl, 'accessibility-medium'])
    const clips = ['clipping', 'postUpdateClipping'].flatMap((name) =>
      leg.checks[name].clipped.filter((clip) => clip.text === 'post')
    )
    assert.deepEqual(
      clips.map((clip) => [clip.staleChain, clip.face]),
      [
        [true, 'staleBox'],
        [true, 'staleBox'],
      ]
    )
  })

  // The 6.8 bug's second face (TEA ruling 2026-11-14, Android Release 791123d1, Home and
  // Settings 1.5 to 1.0): the box resizes to 1.0 while the text keeps its 1.5 layout. The fake
  // leg back to 1.0 shows it on New post: a fresh box (the cold 1.0 launch's) whose content is
  // the cold 1.5 launch's height.
  const tall = Math.round(
    40 *
      expectedTextRatio({
        platform: 'android',
        androidApi: 36,
        sizeSp: 13,
        from: 1,
        to: 1.5,
      })
  )
  const secondFace = (change) =>
    editRecords((record, { stage, at }) =>
      record.text === 'New post' && stage === 'settled' && at === '1'
        ? change(record)
        : record
    )
  const staleContent = (record) => ({
    ...record,
    contentRect: [...record.contentRect.slice(0, 3), record.contentRect[1] + tall],
  })

  test('the second face: stale content in a fresh box fails the return leg', async () => {
    const fake = () => fakeDevice('android', { probe: secondFace(staleContent) })
    const result = await run('android', fake())
    const back = result.legs[1]
    assert.deepEqual([back.from, back.to], ['1.5', '1'])
    assert.equal(back.error, 'live_font_fix_missing', back.message)
    const clip = back.checks.clipping.clipped[0]
    assert.deepEqual(
      [clip.face, clip.stale, clip.staleContent, clip.height],
      ['staleContent', false, true, 40]
    )
    assert.equal(back.checks.coldParity.pass, true)
    assert.equal(back.pass, false)
  })

  test('a clipped record names its page screenshot', async () => {
    const named = (probe) => (context) =>
      Object.defineProperty(probe(context), 'file', {
        value: `community-${context.stage}-${context.at}`,
      })
    const result = await run(
      'android',
      fakeDevice('android', { probe: named(secondFace(staleContent)) })
    )
    const back = result.legs[1]
    assert.deepEqual(back.checks.clipping.clipped[0].images, ['community-settled-1.png'])
    assert.equal(back.error, 'live_font_fix_missing')
  })

  test('a fresh box with fresh content that clips is neither face and fails', async () => {
    const cut = (record) => ({
      ...record,
      clipRect: [...record.clipRect.slice(0, 3), record.clipRect[1] + 20],
    })
    const result = await run('android', fakeDevice('android', { probe: secondFace(cut) }))
    assert.equal(result.legs[1].error, 'live_font_fix_missing')
    assert.equal(result.legs[1].checks.clipping.clipped[0].face, null)
  })

  test('stale content in a box that is not the target cold box fails', async () => {
    const grown = (record) => {
      const stale = staleContent(record)
      const viewRect = [...record.viewRect.slice(0, 3), record.viewRect[3] + 10]
      return { ...stale, viewRect, clipRect: viewRect, visibleRect: viewRect }
    }
    const result = await run(
      'android',
      fakeDevice('android', { probe: secondFace(grown) })
    )
    assert.equal(result.legs[1].error, 'live_font_fix_missing')
    const [clip] = result.legs[1].checks.clipping.clipped
    assert.deepEqual([clip.staleContent, clip.staleBox, clip.face], [false, false, null])
  })

  test('a clipped record inside an iOS group is keyed and fails its leg', async () => {
    const result = await run('ios', groupBreaking())
    const [leg] = result.legs
    assert.equal(leg.error, 'live_font_fix_missing')
    assert.deepEqual(leg.checks.textProbe.stages.settled.groups, [
      { node: NEW_POST, records: ['New', 'post'] },
    ])
    const clip = leg.checks.clipping.clipped.find(({ text }) => text === 'post')
    assert.equal(clip?.key, `${NEW_POST}#0>["","post"]#0`)
    assert.equal(leg.pass, false)
  })
})

// Today's redesign (CC-7.13) took the temperature from 48 sp to 18 sp. Android leaves 48 sp text
// unscaled at 1.5, so the proof went on expecting no growth from text that grows by a third.
test("Home's probes declare the sizes its weather line is styled with", () => {
  const header = fs.readFileSync(
    new URL('../../apps/mobile/components/hero/weather-header.tsx', import.meta.url),
    'utf8'
  )
  assert.ok(SCREENS.home.probes.length > 0)
  for (const { id, sizeSp } of SCREENS.home.probes) {
    const style = header
      .slice(0, header.indexOf(`testID="${id}"`))
      .match(/style=\{\[styles\.(\w+)/g)
      .at(-1)
      .split('.')[1]
    const size = new RegExp(`^  ${style}: \\{ fontSize: (\\d+)`, 'm').exec(header)?.[1]
    assert.equal(sizeSp, Number(size), id)
  }
})

describe('the Home flow recovers from a refused spotlight read', () => {
  const [, commands] = parseAllDocuments(
    fs.readFileSync(
      new URL(`../../maestro/live-font/${SCREENS.home.flow}.yaml`, import.meta.url),
      'utf8'
    )
  ).map((document) => document.toJS())
  const LINK = 'home-spotlight-teaser-link'
  const ios = commands.find((command) => command.runFlow?.when?.platform === 'iOS')
    .runFlow.commands
  const searches = (list) =>
    list.filter((command) => command.scrollUntilVisible?.element.id === LINK)

  test('a missing card sends the flow away from Home and back, and never passes unseen', () => {
    const [first] = searches(ios)
    assert.equal(first.scrollUntilVisible.optional, true)
    const recovery = ios[ios.indexOf(first) + 1].runFlow
    assert.deepEqual(recovery.when, { notVisible: { id: LINK } })
    const { maxRetries, commands: round } = recovery.commands[0].retry
    assert.ok(maxRetries >= 1, 'the first return can fall inside the 60 s read floor')
    const [away, back, search] = round
    assert.ok(away.tapOn.id.startsWith('tab-') && away.tapOn.id !== 'tab-home')
    assert.deepEqual(back, { tapOn: { id: 'tab-home' } })
    assert.deepEqual(searches([search]), [search])
    assert.notEqual(search.scrollUntilVisible.optional, true)
  })
})
