// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13 and D15): android-native.yml's android-test-store
// and android-upgrade jobs. Each control below breaks one rule and must be rejected; the committed
// workflow passes all of them.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { androidNativeProblems, readAndroidNative } from './android-native-workflow.mjs'
import {
  ARTIFACTS,
  KEY_CHECK,
  MEMORY_RUN,
  SECRET_STEPS,
  TEST_STORE_JOB,
  TEST_STORE_RUN,
  UPGRADE_JOB,
  UPGRADE_RUN,
} from './android-upgrade-workflow.mjs'
import { TEST_STORE_LEGS } from './android-test-store-legs.mjs'

const source = readAndroidNative()
const fresh = () => JSON.parse(JSON.stringify(source.workflow))
const problemsOf = (workflow) =>
  androidNativeProblems(workflow, source.script, source.googleScript)
const rejected = (title, expected, change) =>
  test(`${title} is rejected`, () => {
    const workflow = fresh()
    change(workflow)
    const problems = problemsOf(workflow)
    assert.ok(
      problems.some((problem) => expected.test(problem)),
      problems.join('\n') || 'no problem raised'
    )
  })
const store = (w) => w.jobs[TEST_STORE_JOB]
const upgrade = (w) => w.jobs[UPGRADE_JOB]
const row = (job, id) => job.steps.find((item) => item.id === id)
const move = (job, id, beforeId) => {
  const [moved] = job.steps.splice(
    job.steps.findIndex((item) => item.id === id),
    1
  )
  job.steps.splice(
    job.steps.findIndex((item) => item.id === beforeId),
    0,
    moved
  )
}

test('the committed workflow passes', () => {
  assert.deepEqual(problemsOf(source.workflow), [])
})

describe('android-test-store', () => {
  test('runs every leg, checks the keys first and uploads the scanned evidence', () => {
    const job = store(source.workflow)
    assert.deepEqual(job.strategy.matrix.leg, Object.keys(TEST_STORE_LEGS))
    const keys = job.steps.findIndex((item) => item.id === 'test_store_keys')
    assert.equal(job.steps[keys].run, KEY_CHECK)
    assert.equal(job.steps[keys + 1].uses, './.github/actions/install')
    assert.equal(row(job, 'test_store_journey').with.script, TEST_STORE_RUN)
    assert.deepEqual(
      job.steps.find((item) => item.with?.name === ARTIFACTS.testStore.name).with,
      ARTIFACTS.testStore
    )
  })

  test('only the four key steps see a key, and none builds', () => {
    const readers = Object.values(fresh().jobs)
      .flatMap((job) => job.steps)
      .filter((item) => /\$\{\{[^}]*secrets\./.test(JSON.stringify(item)))
      .map((item) => item.id)
    assert.deepEqual(readers.sort(), Object.keys(SECRET_STEPS).sort())
  })

  // The keys, where they may not go.
  rejected('a key at the job level', /no secret at the job level/, (w) => {
    store(w).env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY =
      '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}'
  })
  rejected('a key at the workflow level', /no secret at the workflow level/, (w) => {
    w.env = {
      REVENUECAT_SECRET_API_KEY: '${{ secrets.REVENUECAT_TEST_STORE_SECRET_API_KEY }}',
    }
  })
  rejected('a key in the debuggable build', /may not read a secret/, (w) => {
    row(store(w), 'test_store_build').env = {
      REVENUECAT_TEST_STORE_API_KEY: '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}',
    }
  })
  rejected('a key in the prebuild', /may not read a secret/, (w) => {
    store(w).steps.find((item) => String(item.run).includes('expo prebuild')).env.KEY =
      '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}'
  })
  rejected(
    'a key in a Release build of android-release-builds',
    /may not read a secret/,
    (w) => {
      row(w.jobs['android-release-builds'], 'android_build').env.KEY =
        '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}'
    }
  )
  rejected('the public key handed to the API', /may not read a secret/, (w) => {
    row(store(w), 'api').env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY =
      '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}'
  })
  rejected('a key read inside a command', /may not read a secret/, (w) => {
    row(store(w), 'test_store_keys').run =
      'KEY=${{ secrets.REVENUECAT_TEST_STORE_API_KEY }} node scripts/ci/test-store-ci-keys.mjs check'
  })
  rejected('a key step that also builds a Release app', /must build nothing/, (w) => {
    row(store(w), 'test_store_secrets_env').run +=
      '\nnode scripts/run-story68-native.mjs build --platform android --configuration Release'
  })
  rejected('a Release build in the job', /debuggable apps only/, (w) => {
    row(store(w), 'test_store_build').run =
      './gradlew :app:assembleRelease --console=plain'
  })

  // The key check.
  rejected('no key check', /the key check must exist/, (w) => {
    store(w).steps = store(w).steps.filter((item) => item.id !== 'test_store_keys')
  })
  rejected('a key check whose failure is ignored', /the key check must exist/, (w) => {
    row(store(w), 'test_store_keys').run = `${KEY_CHECK} || true`
  })
  rejected(
    'a key check before the runner disk is freed',
    /right before the install/,
    (w) => {
      const steps = store(w).steps
      const [keys] = steps.splice(
        steps.findIndex((item) => item.id === 'test_store_keys'),
        1
      )
      steps.splice(2, 0, keys)
    }
  )
  rejected('a key check after the install', /before anything is installed/, (w) => {
    const steps = store(w).steps
    const [keys] = steps.splice(
      steps.findIndex((item) => item.id === 'test_store_keys'),
      1
    )
    steps.splice(
      steps.findIndex((item) => item.uses === './.github/actions/install') + 1,
      0,
      keys
    )
  })

  // The API, the legs, the journey and the evidence.
  rejected('an API without TEST_ENV=local', /TEST_ENV=local/, (w) => {
    delete row(store(w), 'api').env.TEST_ENV
  })
  rejected('a leg dropped', /one leg each/, (w) => {
    store(w).strategy.matrix.leg = store(w).strategy.matrix.leg.filter(
      (leg) => leg !== 'debug-upgrade'
    )
  })
  rejected('legs that cancel each other', /none cancelling another/, (w) => {
    store(w).strategy['fail-fast'] = true
  })
  rejected('a shallow checkout', /whole history/, (w) => {
    delete store(w).steps[0].with
  })
  rejected(
    'the previous step built on every leg',
    /previous step's commit must exist/,
    (w) => {
      row(store(w), 'upgrade_base').if = undefined
    }
  )
  rejected(
    'the previous step built at another commit',
    /at the commit upgrade-base/,
    (w) => {
      row(store(w), 'base_build').env.UPGRADE_BASE_SHA = '${{ github.sha }}'
    }
  )
  rejected(
    'the journey before the key file',
    /write the key file, run the journey/,
    (w) => move(store(w), 'test_store_secrets_env', 'test_store_scan')
  )
  rejected('the journey on another emulator', /on an API 36 emulator/, (w) => {
    row(store(w), 'test_store_journey').with['api-level'] = 34
  })
  rejected('evidence uploaded unscanned', /only once the scan cleared it/, (w) => {
    store(w).steps.find((item) => item.with?.name === ARTIFACTS.testStore.name).if =
      'always()'
  })
  // CodeRabbit on PR 343.
  rejected(
    'Test Store evidence without its run attempt',
    /must name its run attempt/,
    (w) => {
      const item = store(w).steps.find(
        (entry) => entry.with?.name === ARTIFACTS.testStore.name
      )
      item.with.name = 'android-test-store-${{ matrix.leg }}'
    }
  )
  rejected(
    'a scan that skips the secret key',
    /the evidence scan does not execute/,
    (w) => {
      row(store(w), 'test_store_scan').run = row(store(w), 'test_store_scan').run.replace(
        ',REVENUECAT_TEST_STORE_SECRET_API_KEY',
        ''
      )
    }
  )
})

describe('android-upgrade', () => {
  test('builds both steps and runs the journey on the emulator', () => {
    const job = upgrade(source.workflow)
    assert.equal(row(job, 'upgrade').with.script, UPGRADE_RUN)
    assert.equal(
      row(job, 'upgrade_base').run,
      'node scripts/ci/upgrade-base.mjs >> "$GITHUB_OUTPUT"'
    )
  })

  // Story 6.15c T11 (spec-6-15 D12): the Release memory run after the journey.
  test('measures Release memory after the journey, on its own emulator', () => {
    const job = upgrade(source.workflow)
    assert.equal(row(job, 'memory').with.script, MEMORY_RUN)
    const ids = job.steps.map((item) => item.id)
    assert.ok(ids.indexOf('upgrade') < ids.indexOf('memory'))
    assert.ok(ids.indexOf('memory') < ids.indexOf('memory_scan'))
  })
  rejected(
    'a job limit under its step limits (review L3)',
    /must exceed the sum of its step limits/,
    (w) => {
      upgrade(w)['timeout-minutes'] = 230
    }
  )
  rejected('no memory run', /measure Release memory on an API 36 emulator/, (w) => {
    upgrade(w).steps = upgrade(w).steps.filter((item) => item.id !== 'memory')
  })
  rejected(
    'a memory run skipped when the journey fails',
    /measure Release memory/,
    (w) => {
      row(upgrade(w), 'memory').if = undefined
    }
  )
  rejected('a memory run with another script', /measure Release memory/, (w) => {
    row(upgrade(w), 'memory').with.script = MEMORY_RUN.replace(
      '--control-debug',
      '--debug'
    )
  })
  rejected(
    'memory evidence uploaded without its scan',
    /the memory evidence scan/,
    (w) => {
      upgrade(w).steps = upgrade(w).steps.filter((item) => item.id !== 'memory_scan')
    }
  )
  rejected(
    'the memory run before the upgrade journey',
    /after the upgrade evidence, measure memory/,
    (w) => {
      move(upgrade(w), 'memory', 'upgrade')
    }
  )
  rejected(
    'a missing memory upload',
    /after the upgrade evidence, measure memory/,
    (w) => {
      upgrade(w).steps = upgrade(w).steps.filter(
        (item) => item.with?.name !== ARTIFACTS.memory.name
      )
    }
  )

  rejected('a secret in the upgrade job', /may not read a secret/, (w) => {
    row(upgrade(w), 'upgrade_builds').env = {
      KEY: '${{ secrets.REVENUECAT_TEST_STORE_API_KEY }}',
    }
  })
  rejected('a shallow checkout', /whole history/, (w) => {
    delete upgrade(w).steps[0].with
  })
  rejected('no previous step', /previous step's commit must exist/, (w) => {
    upgrade(w).steps = upgrade(w).steps.filter((item) => item.id !== 'upgrade_base')
  })
  rejected(
    'the previous step at another commit',
    /check out the commit upgrade-base/,
    (w) => {
      row(upgrade(w), 'base_checkout').env.UPGRADE_BASE_SHA = '${{ github.sha }}'
    }
  )
  rejected('no builds', /the builds must exist/, (w) => {
    upgrade(w).steps = upgrade(w).steps.filter((item) => item.id !== 'upgrade_builds')
  })
  rejected(
    "this head's Metro for the previous step's client",
    /previous step's Metro/,
    (w) => {
      const services = upgrade(w).steps.find((item) =>
        String(item.run).includes('run-story68-native.mjs serve')
      )
      services.run = services.run.replace('cd "$RUNNER_TEMP/upgrade-base" && ', '')
    }
  )
  rejected('the journey before the builds', /check out and build both/, (w) =>
    move(upgrade(w), 'upgrade', 'upgrade_builds')
  )
  rejected('a journey without the previous step', /run the upgrade journey/, (w) => {
    row(upgrade(w), 'upgrade').with.script = UPGRADE_RUN.replace(
      '--base "$RUNNER_TEMP/upgrade/base-story68-release.apk" ',
      ''
    )
  })
  rejected('evidence uploaded unscanned', /upload the scanned upgrade evidence/, (w) => {
    upgrade(w).steps.find((item) => item.with?.name === ARTIFACTS.upgrade.name).if =
      'always()'
  })
  // CodeRabbit on PR 343.
  for (const name of [ARTIFACTS.upgrade.name, ARTIFACTS.upgradeHost.name])
    rejected(`${name} without its run attempt`, /must name its run attempt/, (w) => {
      const item = upgrade(w).steps.find((entry) => entry.with?.name === name)
      item.with.name = name.replace('-${{ github.run_attempt }}', '')
    })
  rejected(
    'upgrade host evidence uploaded before it is selected',
    /select and scan the host evidence/,
    (w) => {
      const rows = upgrade(w).steps
      const at = rows.findIndex(
        (item) => item.run === 'node scripts/e2e-share-card/public-evidence.mjs'
      )
      const [select] = rows.splice(at, 1)
      rows.push(select)
    }
  )
  rejected('a scan of another directory', /the evidence scan does not execute/, (w) => {
    row(upgrade(w), 'upgrade_scan').run =
      'node scripts/ci/native-ios-app-secret-scan.mjs "$RUNNER_TEMP" "$CC68_HARNESS_DIR"'
  })
})
