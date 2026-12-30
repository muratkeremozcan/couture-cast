// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
// Learning path Step 49: Native platform sharing.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-49-native-platform-sharing
// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { parse } from 'yaml'
import {
  android36Lanes,
  gateJobName,
  shareCardLaneProblems,
} from './share-card-lanes.mjs'
import { shareCardLaneCondition } from './share-card-job-gate.mjs'
import { runWithStubs as runStepWithStubs } from './workflow-step-stubs.mjs'

const source = parse(
  fs.readFileSync('.github/workflows/pr-share-card-native.yml', 'utf8')
)
// JSON round trip breaks the sharing YAML aliases create, so one lane can be mutated alone.
const fresh = () => JSON.parse(JSON.stringify(source))
const mutate = (change) => {
  const workflow = fresh()
  change(workflow.jobs, workflow)
  return shareCardLaneProblems(workflow)
}
const step = (job, predicate) => job.steps.find(predicate)
const clientKey = '${{ steps.native_key.outputs.key }}'
const native = [
  'android36-native-matrix',
  'android36-original',
  'android36-controls',
  'android36-interaction',
  'android36-release-font',
]
const deviceLanes = Object.keys(android36Lanes).filter(
  (name) => name !== 'browser-acceptance'
)

describe('share-card parallel lane validator', () => {
  test('the committed workflow passes', () => {
    assert.deepEqual(shareCardLaneProblems(source), [])
    assert.deepEqual(
      Object.keys(android36Lanes).sort(),
      [...native, 'browser-acceptance'].sort()
    )
  })

  const controls = [
    [
      'removing any lane job',
      /required parallel job missing/,
      (jobs, name) => delete jobs[name],
    ],
    [
      'serializing any lane behind a dependency',
      /start independently/,
      (jobs, name) => (jobs[name].needs = ['original-resource']),
    ],
    [
      'gating any lane on another condition',
      /device lane must run by manual dispatch only|automatic lane cannot be conditional/,
      (jobs, name) => (jobs[name].if = 'success()'),
    ],
    [
      'running any lane on every event',
      /device lane must run by manual dispatch only/,
      (jobs, name) => delete jobs[name].if,
      deviceLanes,
    ],
    [
      'running any lane on main and nightly',
      /device lane must run by manual dispatch only/,
      (jobs, name) => (jobs[name].if = "github.event_name != 'pull_request'"),
      deviceLanes,
    ],
    [
      'skipping the browser lane on pull requests',
      /automatic lane cannot be conditional/,
      (jobs, name) => (jobs[name].if = "github.event_name != 'pull_request'"),
      ['browser-acceptance'],
    ],
    [
      'running any lane on a non-free runner',
      /free Ubuntu runner/,
      (jobs, name) => (jobs[name]['runs-on'] = 'ubuntu-latest-xl'),
    ],
    [
      'letting any lane failure continue',
      /failures must remain visible/,
      (jobs, name) => (jobs[name]['continue-on-error'] = true),
    ],
    [
      'hiding a step failure in any lane',
      /steps cannot hide failures/,
      (jobs, name) => (jobs[name].steps[3]['continue-on-error'] = true),
    ],
    [
      'enabling fail-fast in any lane',
      /preserve sibling evidence/,
      (jobs, name) => (jobs[name].strategy['fail-fast'] = true),
    ],
    [
      'changing any lane API',
      /exact API36 partition/,
      (jobs, name) => (jobs[name].strategy.matrix.include[0].api = 32),
    ],
    [
      'changing any lane suite',
      /exact API36 partition/,
      (jobs, name) => (jobs[name].strategy.matrix.include[0].suite = 'all'),
    ],
    [
      'raising any lane past 90 minutes',
      /within 90 minutes/,
      (jobs, name) => (jobs[name]['timeout-minutes'] = 91),
    ],
    [
      'removing any lane limit',
      /within 90 minutes/,
      (jobs, name) => delete jobs[name]['timeout-minutes'],
    ],
    [
      're-enabling the shared database reset in any lane',
      /database reset must remain disabled/,
      (jobs, name) => (jobs[name].env.PLAYWRIGHT_SKIP_DB_RESET = 'false'),
    ],
    [
      'dropping local services from any lane',
      /own local services/,
      (jobs, name) =>
        (jobs[name].steps = jobs[name].steps.filter(
          (row) => row.uses !== './.github/actions/start-local-supabase'
        )),
    ],
    [
      'dropping the UUID runtime from any lane',
      /own UUID database, auth and API/,
      (jobs, name) => (step(jobs[name], (row) => row.id === 'runtime').run = 'true'),
    ],
    [
      'dropping cleanup from any lane',
      /owned cleanup must always run/,
      (jobs, name) =>
        (jobs[name].steps = jobs[name].steps.filter(
          (row) => row.run !== 'node scripts/e2e-share-card/cleanup.mjs'
        )),
    ],
    [
      'making cleanup conditional in any lane',
      /owned cleanup must always run/,
      (jobs, name) =>
        (step(
          jobs[name],
          (row) => row.run === 'node scripts/e2e-share-card/cleanup.mjs'
        ).if = '${{ success() }}'),
    ],
    [
      'dropping evidence selection from any lane',
      /closed evidence must always be selected/,
      (jobs, name) =>
        (jobs[name].steps = jobs[name].steps.filter(
          (row) => row.run !== 'node scripts/e2e-share-card/public-evidence.mjs'
        )),
    ],
    [
      'letting any upload tolerate missing files',
      /evidence upload must fail closed/,
      (jobs, name) =>
        (step(jobs[name], (row) => row.uses === 'actions/upload-artifact@v4').with[
          'if-no-files-found'
        ] = 'warn'),
    ],
    [
      'skipping the upload after failure in any lane',
      /evidence upload must fail closed/,
      (jobs, name) =>
        (step(jobs[name], (row) => row.uses === 'actions/upload-artifact@v4').if =
          'success()'),
    ],
  ]
  for (const [title, expected, change, lanes = Object.keys(android36Lanes)] of controls)
    for (const name of lanes)
      test(`${title}: ${name}`, () => {
        const problems = mutate((jobs) => change(jobs, name))
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
        // The control is attributed to the mutated lane or the aggregate, never silently dropped.
        assert.ok(problems.length >= 1)
      })

  test('colliding artifact names across lanes is rejected', () => {
    const problems = mutate((jobs) => {
      step(
        jobs['android36-original'],
        (row) => row.uses === 'actions/upload-artifact@v4'
      ).with.name = 'share-card-${{ matrix.platform }}-${{ matrix.api }}'
      step(
        jobs['android36-interaction'],
        (row) => row.uses === 'actions/upload-artifact@v4'
      ).with.name = 'share-card-${{ matrix.platform }}-${{ matrix.api }}'
    })
    assert.ok(
      problems.some((problem) => /artifact name must be unique/.test(problem)),
      problems.join('\n')
    )
  })

  describe('aggregate gate', () => {
    test('uses a name distinct from the required ruleset context gate', () => {
      assert.equal(gateJobName, 'share-card-lanes-gate')
      assert.equal(source.jobs.gate, undefined)
      assert.equal(source.jobs[gateJobName].name, gateJobName)
      assert.equal(
        Object.values(source.jobs).some((job) => job.name === 'gate'),
        false
      )
    })

    for (const [title, change] of [
      [
        'a job id named gate',
        (jobs) => (jobs.gate = { 'runs-on': 'ubuntu-latest', steps: [] }),
      ],
      [
        'renaming the aggregate job back to gate by id',
        (jobs) => {
          jobs.gate = jobs[gateJobName]
          delete jobs[gateJobName]
        },
      ],
      ['a job whose display name is gate', (jobs) => (jobs[gateJobName].name = 'gate')],
      [
        'any other job whose display name is gate',
        (jobs) => (jobs['android36-original'].name = 'gate'),
      ],
    ])
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => /required ruleset context/.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })

    describe('workflow triggers', () => {
      const mutateOn = (change) => {
        const workflow = fresh()
        change(workflow.on)
        return shareCardLaneProblems(workflow)
      }
      for (const [title, expected, change] of [
        ['no pull_request trigger', /must trigger on/, (on) => delete on.pull_request],
        ['no push trigger', /must trigger on/, (on) => delete on.push],
        [
          'a push trigger beyond main',
          /must trigger on/,
          (on) => (on.push.branches = ['*']),
        ],
        ['no dispatch trigger', /must trigger on/, (on) => delete on.workflow_dispatch],
        ['no nightly schedule', /nightly schedule/, (on) => delete on.schedule],
        ['an empty schedule', /nightly schedule/, (on) => (on.schedule = [])],
        [
          'a malformed cron',
          /nightly schedule/,
          (on) => (on.schedule = [{ cron: 'nightly' }]),
        ],
      ])
        test(`${title} is rejected`, () => {
          const problems = mutateOn(change)
          assert.ok(
            problems.some((problem) => expected.test(problem)),
            problems.join('\n') || 'no problem raised'
          )
        })

      test('the committed triggers are pull_request, main, nightly and dispatch', () => {
        assert.deepEqual(Object.keys(source.on).sort(), [
          'pull_request',
          'push',
          'schedule',
          'workflow_dispatch',
        ])
        // The browser lane's only condition is its lane plan, which runs it on every event but a
        // pull request whose diff touches nothing it builds, runs or reads.
        assert.equal(
          source.jobs['browser-acceptance'].if,
          "fromJSON(needs.lanes.outputs.plan)['share-card']"
        )
        assert.equal(source.jobs['browser-acceptance'].if, shareCardLaneCondition)
        assert.equal(source.jobs['browser-acceptance'].needs, 'lanes')
      })
    })

    for (const [title, expected, change] of [
      [
        'running the browser lane without its plan',
        /automatic lane cannot be conditional beyond its lane plan/,
        (jobs) => delete jobs['browser-acceptance'].if,
      ],
      [
        'gating the browser lane on another lane',
        /automatic lane cannot be conditional beyond its lane plan/,
        (jobs) =>
          (jobs['browser-acceptance'].if =
            "fromJSON(needs.lanes.outputs.plan)['web-e2e']"),
      ],
      [
        'dropping the plan job from the browser lane',
        /browser-acceptance: partitions must start independently/,
        (jobs) => delete jobs['browser-acceptance'].needs,
      ],
      [
        'dropping the plan job from the gate',
        /require every browser and native partition/,
        (jobs) =>
          (jobs[gateJobName].needs = jobs[gateJobName].needs.filter(
            (n) => n !== 'lanes'
          )),
      ],
      [
        'not giving the gate the lane plan',
        /read the lane plan/,
        (jobs) => delete jobs[gateJobName].steps.at(-1).env.CC68_LANE_PLAN,
      ],
      [
        'giving the gate a constant plan',
        /read the lane plan/,
        (jobs) =>
          (jobs[gateJobName].steps.at(-1).env.CC68_LANE_PLAN = '{"share-card":false}'),
      ],
    ])
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })

    test('a missing aggregate job is rejected', () => {
      const problems = mutate((jobs) => delete jobs[gateJobName])
      assert.ok(problems.some((problem) => /run after failure/.test(problem)))
    })

    test('the gate receives the triggering event', () => {
      const gateStep = source.jobs[gateJobName].steps.at(-1)
      assert.equal(gateStep.env.CC68_EVENT_NAME, '${{ github.event_name }}')
    })

    for (const [title, expected, change] of [
      [
        'not telling the script which event triggered it',
        /triggering event/,
        (jobs) => delete jobs[gateJobName].steps.at(-1).env.CC68_EVENT_NAME,
      ],
      [
        'telling the script a constant event',
        /triggering event/,
        (jobs) => (jobs[gateJobName].steps.at(-1).env.CC68_EVENT_NAME = 'push'),
      ],
      [
        'dropping a lane from needs',
        /require every browser and native partition/,
        (jobs) => (jobs[gateJobName].needs = jobs[gateJobName].needs.slice(1)),
      ],
      [
        'dropping the legacy lane from needs',
        /require every browser and native partition/,
        (jobs) =>
          (jobs[gateJobName].needs = jobs[gateJobName].needs.filter(
            (n) => n !== 'original-resource'
          )),
      ],
      [
        'adding an unknown dependency',
        /require every browser and native partition/,
        (jobs) => jobs[gateJobName].needs.push('unknown-job'),
      ],
      [
        'running only on success',
        /run after failure and cancellation/,
        (jobs) => delete jobs[gateJobName].if,
      ],
      [
        'continuing on error',
        /cannot hide failure/,
        (jobs) => (jobs[gateJobName]['continue-on-error'] = true),
      ],
      [
        'skipping the results script',
        /actual dependency results/,
        (jobs) =>
          (jobs[gateJobName].steps = jobs[gateJobName].steps.filter((row) => !row.run)),
      ],
      [
        'feeding the script a constant',
        /actual dependency results/,
        (jobs) => (jobs[gateJobName].steps.at(-1).env.CC68_JOB_RESULTS = '{}'),
      ],
      [
        'bypassing the script step',
        /actual dependency results/,
        (jobs) => (jobs[gateJobName].steps.at(-1)['continue-on-error'] = true),
      ],
      [
        'conditioning the script step',
        /actual dependency results/,
        (jobs) => (jobs[gateJobName].steps.at(-1).if = 'false'),
      ],
    ])
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
  })

  describe('browser lane', () => {
    const browser = (jobs) => jobs['browser-acceptance']
    for (const [title, expected, change] of [
      [
        'provisioning only Chromium',
        /all three pinned browsers/,
        (jobs) =>
          (step(browser(jobs), (row) => row.id === 'browser_deps').run =
            'node scripts/ci/share-card-browser-deps.mjs --chromium-only'),
      ],
      [
        'adding an emulator',
        /avoid native preparation/,
        (jobs) =>
          browser(jobs).steps.push({ uses: 'reactivecircus/android-emulator-runner@v2' }),
      ],
      [
        'adding Java',
        /avoid native preparation/,
        (jobs) => browser(jobs).steps.push({ uses: 'actions/setup-java@v4' }),
      ],
      [
        'adding the Android SDK',
        /avoid native preparation/,
        (jobs) => browser(jobs).steps.push({ uses: 'android-actions/setup-android@v3' }),
      ],
      [
        'adding a native build',
        /avoid native preparation/,
        (jobs) =>
          browser(jobs).steps.push({
            run: 'node scripts/run-story68-native.mjs build --platform android',
          }),
      ],
      [
        'adding Metro to the runtime',
        /avoid native preparation/,
        (jobs) =>
          (step(browser(jobs), (row) => row.id === 'runtime').run +=
            '\nnode scripts/run-story68-native.mjs metro > /tmp/cc68-metro.log'),
      ],
      [
        'dropping the matrix validator',
        /complete browser matrix validator/,
        (jobs) =>
          (step(browser(jobs), (row) => row.run?.includes('npx playwright test')).run =
            'npx playwright test --config playwright/share-card.config.ts'),
      ],
      [
        'dropping the production build',
        /complete browser matrix validator/,
        (jobs) =>
          (step(browser(jobs), (row) => row.run?.includes('npx playwright test')).run =
            step(browser(jobs), (row) =>
              row.run?.includes('npx playwright test')
            ).run.replace('web.mjs build', 'web.mjs dev')),
      ],
      [
        'dropping the browser matrix',
        /complete browser matrix validator/,
        (jobs) =>
          (browser(jobs).steps = browser(jobs).steps.filter(
            (row) => !row.run?.includes('npx playwright test')
          )),
      ],
    ])
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
  })

  describe('native lanes', () => {
    for (const name of native)
      for (const [title, expected, change] of [
        [
          'provisioning every browser engine',
          /Chromium bridge prerequisite/,
          (job) =>
            (step(job, (row) => row.id === 'browser_deps').run =
              'node scripts/ci/share-card-browser-deps.mjs'),
        ],
        [
          'dropping Metro and Maestro',
          /own Metro and Maestro/,
          (job) =>
            (step(job, (row) => row.id === 'runtime').run = step(
              job,
              (row) => row.id === 'runtime'
            ).run.replace(/.*(metro|maestro).*\n?/g, '')),
        ],
        [
          'dropping the native build',
          /native build and accessibility bridge/,
          (job) =>
            (job.steps = job.steps.filter(
              (row) => !row.run?.includes('run-story68-native.mjs build')
            )),
        ],
        [
          'dropping the accessibility bridge',
          /native build and accessibility bridge/,
          (job) =>
            (job.steps = job.steps.filter(
              (row) => !row.run?.includes('bridge-a11y.mjs')
            )),
        ],
        [
          'dropping the suite environment',
          /exact API, suite and free-runner emulator/,
          (job) =>
            delete step(job, (row) => row.uses?.startsWith('reactivecircus/')).env
              .CC68_ANDROID_SUITE,
        ],
        [
          'running a different journey script',
          /exact API, suite and free-runner emulator/,
          (job) =>
            (step(job, (row) => row.uses?.startsWith('reactivecircus/')).with.script =
              'bash scripts/ci/other.sh'),
        ],
        [
          'using a non-Play image',
          /actual TalkBack system image/,
          (job) => (job.strategy.matrix.include[0].target = 'google_apis'),
        ],
        [
          'removing the journey limit',
          /leave preparation and cleanup budget/,
          (job) =>
            delete step(job, (row) => row.uses?.startsWith('reactivecircus/'))[
              'timeout-minutes'
            ],
        ],
        [
          'crowding preparation out of the job limit',
          /leave preparation and cleanup budget/,
          (job) =>
            (job.strategy.matrix.include[0].journey_timeout =
              job['timeout-minutes'] - 10),
        ],
        [
          'running the browser matrix natively',
          /browser matrix belongs to its independent job/,
          (job) =>
            job.steps.push({
              run: 'npx playwright test --config playwright/share-card.config.ts',
            }),
        ],
      ])
        test(`${title} in ${name} is rejected`, () => {
          const problems = mutate((jobs) => change(jobs[name]))
          assert.ok(
            problems.some((problem) => expected.test(problem)),
            problems.join('\n') || 'no problem raised'
          )
        })
  })

  test('the API32 shards stay Android API32 rows of the full Google APIs image', () => {
    for (const change of [
      (rows) =>
        rows.push({ os: 'macos-15-intel', platform: 'ios', api: 0, suite: 'all-3' }),
      (rows) => (rows[0].platform = 'ios'),
      (rows) => (rows[1].target = 'google_apis_playstore'),
    ]) {
      const problems = mutate((jobs) =>
        change(jobs['original-resource'].strategy.matrix.include)
      )
      assert.ok(
        problems.some((problem) => /original-resource: exact API32 shards/.test(problem)),
        problems.join('\n')
      )
    }
  })

  describe('Android client cache', () => {
    const rejected = (title, expected, change) =>
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
    // android36 lanes share one step list through the YAML alias; original-resource keeps its own.
    for (const name of ['original-resource', 'android36-native-matrix']) {
      const byId = (jobs, id) => step(jobs[name], (row) => row.id === id)
      rejected(
        `${name} building on a hit`,
        new RegExp(
          `${name}: restore the client of its native key and build only on a miss`
        ),
        (jobs) => {
          byId(jobs, 'native_build').if =
            "${{ !cancelled() && steps.prebuild.outcome == 'success' }}"
        }
      )
      rejected(
        `${name} caching an unscanned client`,
        new RegExp(`${name}: cache only a built, tested and scanned client`),
        (jobs) => {
          const steps = jobs[name].steps
          steps.splice(
            steps.findIndex((row) => row.id === 'apk_scan'),
            1
          )
        }
      )
      rejected(
        `${name} scanning before the module test passed`,
        new RegExp(`${name}: cache only a built, tested and scanned client`),
        (jobs) => {
          byId(jobs, 'apk_scan').if =
            "${{ !cancelled() && steps.native_build.outcome == 'success' }}"
        }
      )
      rejected(
        `${name} running the journey without a client`,
        new RegExp(`${name}: run the journey only on a built or restored client`),
        (jobs) => {
          step(
            jobs[name],
            (row) => row.uses === 'reactivecircus/android-emulator-runner@v2'
          ).if = "${{ !cancelled() && steps.kvm.outcome == 'success' }}"
        }
      )
    }
  })

  describe('share-receive APK cache', () => {
    const rejected = (title, expected, change) =>
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
    const name = 'android36-interaction'
    const byId = (jobs, id) => step(jobs[name], (row) => row.id === id)
    const journeyOf = (jobs) =>
      step(jobs[name], (row) => row.uses === 'reactivecircus/android-emulator-runner@v2')
    const keyed = new RegExp(
      `${name}: key the share-receive APKs of the share-sheet lane and build them only on a miss`
    )
    const scanned = new RegExp(`${name}: cache only built and scanned share-receive APKs`)
    const gated = new RegExp(
      `${name}: run share-sheet only on restored or scanned share-receive APKs`
    )

    test('the key step keys only the interaction suite, by the client key and the harness', () => {
      const key = step(source.jobs[name], (row) => row.id === 'share_receive_key')
      assert.equal(key.env.CC68_SHARE_RECEIVE_KEY.startsWith(clientKey), true)
      for (const [suite, keyed] of [
        ['interaction', true],
        ['release-font', false],
        ['controls', false],
        ['matrix-1', false],
      ]) {
        const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'share-receive-key-'))
        try {
          const output = path.join(scratch, 'output')
          const result = spawnSync('bash', ['-e', '-c', key.run], {
            encoding: 'utf8',
            env: {
              PATH: process.env.PATH,
              GITHUB_OUTPUT: output,
              CC68_ANDROID_SUITE: suite,
              CC68_SHARE_RECEIVE_KEY: 'cc68-native-android-v1-abc-share-receive-def',
            },
          })
          assert.equal(result.status, 0, result.stderr)
          const written = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
          assert.equal(
            written,
            keyed ? 'key=cc68-native-android-v1-abc-share-receive-def\n' : '',
            suite
          )
        } finally {
          fs.rmSync(scratch, { recursive: true, force: true })
        }
      }
    })

    rejected('a key that ignores the harness', keyed, (jobs) => {
      byId(jobs, 'share_receive_key').env.CC68_SHARE_RECEIVE_KEY = clientKey
    })
    rejected('keying every lane', keyed, (jobs) => {
      byId(jobs, 'share_receive_key').run =
        'echo "key=$CC68_SHARE_RECEIVE_KEY" >> "$GITHUB_OUTPUT"'
    })
    rejected('keying before the development client is restored', keyed, (jobs) => {
      const steps = jobs[name].steps
      const [key] = steps.splice(
        steps.findIndex((row) => row.id === 'share_receive_key'),
        1
      )
      steps.splice(
        steps.findIndex((row) => row.id === 'native_key'),
        0,
        key
      )
    })
    rejected('caching only one of the four files', keyed, (jobs) => {
      byId(jobs, 'share_receive_cache').with.path = byId(jobs, 'share_receive_cache')
        .with.path.split('\n')
        .slice(0, 1)
        .join('\n')
    })
    rejected('building on a hit', keyed, (jobs) => {
      byId(jobs, 'share_receive_build').if =
        "${{ !cancelled() && steps.share_receive_cache.outcome == 'success' }}"
    })
    rejected('caching unscanned APKs', scanned, (jobs) => {
      const steps = jobs[name].steps
      steps.splice(
        steps.findIndex((row) => row.id === 'share_receive_scan'),
        1
      )
    })
    rejected('scanning without the harness directory', scanned, (jobs) => {
      byId(jobs, 'share_receive_scan').run = byId(jobs, 'share_receive_scan').run.replace(
        ' "$CC68_HARNESS_DIR"',
        ''
      )
    })
    rejected('scanning only one APK', scanned, (jobs) => {
      byId(jobs, 'share_receive_scan').run = byId(jobs, 'share_receive_scan')
        .run.split('\n')
        .filter((line) => !line.includes('test-receiver-debug.apk'))
        .join('\n')
    })
    rejected('saving what the scan did not pass', scanned, (jobs) => {
      byId(jobs, 'share_receive_save').if =
        "${{ !cancelled() && steps.share_receive_build.outcome == 'success' }}"
    })
    rejected('saving other paths than it restores', scanned, (jobs) => {
      byId(jobs, 'share_receive_save').with.path = 'apps/mobile/modules'
    })
    rejected('a journey that ignores the share-receive APKs', gated, (jobs) => {
      journeyOf(jobs).if =
        "${{ !cancelled() && (steps.native_build.outcome == 'success' || steps.native_cache.outputs.cache-hit == 'true') && steps.kvm.outcome == 'success' }}"
    })
    rejected('a journey that always claims prebuilt APKs', gated, (jobs) => {
      journeyOf(jobs).env.CC68_SHARE_RECEIVE_PREBUILT = '1'
    })
  })

  describe('the accessibility test APK of the controls lane', () => {
    const name = 'android36-controls'
    const expected =
      /android36-controls: build the accessibility test APK before the emulator/
    const rejected = (title, change) =>
      test(`${title} is rejected`, () => {
        const problems = mutate((jobs) => change(jobs[name].steps))
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
    const at = (steps) => steps.findIndex((step) => step.id === 'accessibility_build')
    rejected('a lane without the build', (steps) => steps.splice(at(steps), 1))
    rejected('a build after the journey', (steps) =>
      steps.push(...steps.splice(at(steps), 1))
    )
    rejected('a build for another suite', (steps) => {
      const build = steps[at(steps)]
      build.run = build.run.replace('= controls', '= original')
    })
    rejected('a journey that starts without it', (steps) => {
      const journey = steps.find((step) => step.uses?.includes('android-emulator-runner'))
      journey.if = journey.if.replace(
        "steps.accessibility_build.outcome == 'success' && ",
        ''
      )
    })
  })

  describe('uploads and Metro starts', () => {
    const rejected = (title, expected, change) =>
      test(`${title} is rejected`, () => {
        const problems = mutate(change)
        assert.ok(
          problems.some((problem) => expected.test(problem)),
          problems.join('\n') || 'no problem raised'
        )
      })
    for (const path of [
      '_bmad-output/test-artifacts/story-6-8/runtime/native-ios-startup-private.json',
      '_bmad-output/test-artifacts/story-6-8/runtime/native-ios-sampler-private.json',
      '_bmad-output/test-artifacts/story-6-8/runtime/native-host-snapshot-private.json',
      '_bmad-output/test-artifacts/story-6-8/runtime/native-ios-device.json',
      '/tmp/cc68-metro.log',
      '_bmad-output/test-artifacts/story-6-8/runtime/owned-env.json',
    ])
      for (const name of ['original-resource', 'android36-original'])
        rejected(
          `uploading ${path.split('/').pop()} from ${name}`,
          /may not name a private/,
          (jobs) => {
            jobs[name].steps.push({
              uses: 'actions/upload-artifact@v4',
              with: { name: 'extra', path },
            })
          }
        )
    for (const name of ['original-resource', 'android36-native-matrix'])
      rejected(
        `a Metro start without --platform in ${name}`,
        /Metro start must pass --platform/,
        (jobs) => {
          jobs[name].steps.push({
            run: 'node scripts/run-story68-native.mjs metro > /tmp/m.log',
          })
        }
      )
  })

  // Each sharded Android lane: its job, its evidence job, the row suite prefix and the API.
  for (const [shardJob, evidenceJob, prefix, api] of [
    ['android36-native-matrix', 'android36-matrix-evidence', 'matrix', 36],
    ['original-resource', 'original-resource-evidence', 'all', 32],
  ])
    describe(`${shardJob} shards`, () => {
      const rejected = (title, expected, change) =>
        test(`${title} is rejected`, () => {
          const problems = mutate(change)
          assert.ok(
            problems.some((problem) => expected.test(problem)),
            problems.join('\n') || 'no problem raised'
          )
        })
      const rows = (jobs) => jobs[shardJob].strategy.matrix.include
      const mergeStep = (jobs) =>
        step(jobs[evidenceJob], (row) => row.run?.includes('native-matrix-shards.mjs'))
      const evidence = new RegExp(
        `${evidenceJob}: every shard must report its exact cases`
      )

      test('the job runs one row per shard and the evidence job merges them all', () => {
        assert.deepEqual(
          source.jobs[shardJob].strategy.matrix.include.map((row) => row.suite),
          [`${prefix}-1`, `${prefix}-2`, `${prefix}-3`]
        )
        assert.deepEqual(source.jobs[evidenceJob].needs, shardJob)
        assert.ok(
          mergeStep(source.jobs).run.includes(
            `native-matrix-shards.mjs merge android-${api} `
          )
        )
        assert.ok(
          source.jobs[gateJobName].needs.includes(evidenceJob),
          'the lanes gate requires the evidence job'
        )
      })

      rejected(`removing ${evidenceJob}`, /required job missing/, (jobs) => {
        delete jobs[evidenceJob]
      })
      rejected('a single shard', /one row per shard/, (jobs) => {
        rows(jobs).pop()
      })
      rejected('the unsharded suite', /one row per shard/, (jobs) => {
        rows(jobs).splice(0, 2, { ...rows(jobs)[0], suite: prefix })
      })
      rejected(
        'two rows for the same shard',
        /one row per shard|artifact name must be unique/,
        (jobs) => {
          rows(jobs)[1].suite = `${prefix}-1`
        }
      )
      rejected('a third shard', /one row per shard/, (jobs) => {
        rows(jobs).push({ ...rows(jobs)[1], suite: `${prefix}-3` })
      })
      rejected('a shard on another API', /one row per shard/, (jobs) => {
        rows(jobs)[1].api = api === 32 ? 36 : 32
      })
      rejected(
        'a shard without a journey budget',
        /preparation and cleanup budget/,
        (jobs) => {
          delete rows(jobs)[1].journey_timeout
        }
      )
      rejected(
        'a journey budget that crowds out preparation',
        /preparation and cleanup budget/,
        (jobs) => {
          rows(jobs)[0].journey_timeout = jobs[shardJob]['timeout-minutes'] - 10
        }
      )
      rejected('an unbounded journey step', /preparation and cleanup budget/, (jobs) => {
        delete step(
          jobs[shardJob],
          (row) => row.uses === 'reactivecircus/android-emulator-runner@v2'
        )['timeout-minutes']
      })
      rejected(
        'an evidence job skipped after a failed shard',
        new RegExp(`${evidenceJob} must run after`),
        (jobs) => {
          jobs[evidenceJob].if = "github.event_name != 'pull_request'"
        }
      )
      rejected(
        'an evidence job that also runs on pull_request',
        new RegExp(`${evidenceJob} must run after`),
        (jobs) => {
          jobs[evidenceJob].if = 'always()'
        }
      )
      rejected(
        'an evidence job that waits on another job',
        new RegExp(`${evidenceJob} must run after`),
        (jobs) => {
          jobs[evidenceJob].needs = ['android36-original']
        }
      )
      rejected(
        'an evidence job that does not check the shard result',
        evidence,
        (jobs) => {
          const row = mergeStep(jobs)
          row.run = row.run.replace('test "$CC68_SHARD_RESULT" = success', 'true')
        }
      )
      rejected('an evidence job that merges another plan', evidence, (jobs) => {
        const row = mergeStep(jobs)
        row.run = row.run.replace(`merge android-${api} `, 'merge ios ')
      })
      rejected('an evidence job that reads the other job result', evidence, (jobs) => {
        mergeStep(jobs).env.CC68_SHARD_RESULT = '${{ needs.android36-original.result }}'
      })
      rejected(
        'an evidence job that downloads other artifacts',
        new RegExp(`${evidenceJob}: download every shard artifact`),
        (jobs) => {
          step(
            jobs[evidenceJob],
            (row) => row.uses === 'actions/download-artifact@v4'
          ).with.pattern = 'share-card-android-*'
        }
      )
      rejected(
        'an evidence job that hides a failure',
        new RegExp(`${evidenceJob}: failures must remain visible`),
        (jobs) => {
          jobs[evidenceJob]['continue-on-error'] = true
        }
      )
      rejected(
        'an evidence job on another runner',
        new RegExp(`${evidenceJob}: free ubuntu-latest runner required`),
        (jobs) => {
          jobs[evidenceJob]['runs-on'] = 'macos-15'
        }
      )
    })

  test('raising the API32 90 minute limit is rejected', () => {
    const problems = mutate(
      (jobs) => (jobs['original-resource']['timeout-minutes'] = 120)
    )
    assert.ok(
      problems.some((problem) => /keeps its 90 minute limit/.test(problem)),
      problems.join('\n')
    )
  })

  test('the Android36 native lanes share one step list yet never mutate each other', () => {
    assert.deepEqual(
      source.jobs['android36-original'].steps,
      source.jobs['android36-interaction'].steps
    )
    assert.deepEqual(
      source.jobs['android36-native-matrix'].steps,
      source.jobs['android36-interaction'].steps
    )
    assert.deepEqual(
      source.jobs['android36-controls'].steps,
      source.jobs['android36-interaction'].steps
    )
    assert.deepEqual(
      source.jobs['android36-release-font'].steps,
      source.jobs['android36-interaction'].steps
    )
    const problems = mutate(
      (jobs) => (jobs['android36-original'].steps[0].id = 'changed')
    )
    assert.deepEqual(problems, [])
  })
})

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
// XCTest's own summary; with skips it reads "with S tests skipped and F failures".
const swiftSummary = (count, failures = 0, skipped = 0) =>
  `echo "Test Suite 'All tests' passed."; echo "\t Executed ${plural(count, 'test')}, with ${skipped ? `${plural(skipped, 'test')} skipped and ` : ''}${plural(failures, 'failure')} (0 unexpected) in 0.1 (0.1) seconds"; exit ${failures ? 1 : 0}`

// U-HARNESS-PR-WORKFLOW: the share native unit lane runs on every PR that touches either native
// share-card module, each test step fails on zero tests, and no job outlives the PR budget.
describe('share native unit workflow', () => {
  const unit = parse(
    fs.readFileSync('.github/workflows/pr-share-native-unit.yml', 'utf8')
  )
  // Story CC-8.15: Gradle runs through the resolution retry, so its files rebuild the lane too.
  const paths = [
    'apps/mobile/modules/share-card-native-share/**',
    'apps/mobile/modules/share-card-photo-save/**',
    'scripts/ci/gradle-resolution-retry.mjs',
    'scripts/lib/transient-resolution-retry.cjs',
    'scripts/ci/gradle/**',
    '.github/workflows/pr-share-native-unit.yml',
  ]
  const testSteps = Object.values(unit.jobs).flatMap((job) =>
    job.steps.filter((row) => /swift test|testDebugUnitTest/.test(row.run ?? ''))
  )

  /** One JUnit XML report per entry: a test count, or [tests, skipped]. */
  const gradleReports = (counts, status = 0) =>
    [
      'dir=apps/mobile/modules/share-card-native-share/android/unit-tests/build/test-results/testDebugUnitTest',
      'mkdir -p "$dir"',
      ...counts.map((entry, index) => {
        const [count, skipped] = Array.isArray(entry) ? entry : [entry, 0]
        return `echo '<?xml version="1.0"?><testsuite name="S${index}" tests="${count}" skipped="${skipped}" failures="0" errors="0" timestamp="2026-10-30T12:00:00"></testsuite>' > "$dir/TEST-S${index}.xml"`
      }),
      `exit ${status}`,
    ].join('\n')

  test('runs on pull requests, main, nightly and on demand for both modules', () => {
    // The YAML `on` key parses as the string "on".
    const on = unit.on
    assert.deepEqual(on.pull_request.paths, paths)
    assert.deepEqual(on.push.paths, paths)
    assert.deepEqual(on.push.branches, ['main'])
    assert.equal(on.schedule.length, 1)
    assert.ok('workflow_dispatch' in on)
  })

  // Swift needs macOS, which runs nightly and on demand only (owner rule, 2026-11-13).
  test('Robolectric runs on pull requests, Swift nightly and on demand; both visible on failure and within 20 minutes', () => {
    const jobs = Object.entries(unit.jobs)
    assert.deepEqual(jobs.map(([name]) => name).sort(), ['robolectric', 'swift'])
    const expected = {
      robolectric: undefined,
      swift:
        "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'",
    }
    for (const [name, job] of jobs) {
      assert.ok(job['timeout-minutes'] > 0 && job['timeout-minutes'] <= 20, name)
      assert.equal(job.if, expected[name], `${name} condition`)
      assert.notEqual(job['continue-on-error'], true, name)
      // Story CC-8.15: only a main cache save may continue on error (a lost save race must not
      // fail main); every step that tests or builds still fails its job.
      assert.ok(
        job.steps.every(
          (row) =>
            row['continue-on-error'] !== true ||
            (String(row.uses).startsWith('actions/cache/save@') &&
              /github\.ref == 'refs\/heads\/main'/.test(String(row.if)))
        ),
        name
      )
    }
  })

  test('tests both Swift packages and the standalone Robolectric project', () => {
    const swift = unit.jobs.swift.steps.filter((row) => /swift test/.test(row.run ?? ''))
    assert.deepEqual(
      swift.map((row) => row['working-directory']),
      [
        'apps/mobile/modules/share-card-native-share/ios',
        'apps/mobile/modules/share-card-photo-save/ios',
      ]
    )
    const gradle = unit.jobs.robolectric.steps.filter((row) =>
      /testDebugUnitTest/.test(row.run ?? '')
    )
    assert.equal(gradle.length, 1)
    assert.match(
      gradle[0].run,
      /apps\/mobile\/modules\/share-card-native-share\/android\/unit-tests/
    )
    assert.equal(
      unit.jobs.robolectric.steps.find((row) =>
        row.uses?.startsWith('actions/setup-java')
      ).with['java-version'],
      '21'
    )
    assert.equal(testSteps.length, 3)
  })

  // Story CC-8.15: the Gradle step calls `node scripts/ci/gradle-resolution-retry.mjs -- gradle
  // ...`. This stand-in for the retry runs the command it wraps once and marks it as wrapped; the
  // gradle stand-in refuses to run without that mark, and any other node call fails. So a step
  // that runs Gradle bare, under any wrapper (`env gradle ...`), fails its pass case.
  const retryStub = [
    '[ "$1" = scripts/ci/gradle-resolution-retry.mjs ] && [ "$2" = -- ] ||',
    '  { echo "unexpected node $*" >&2; exit 98; }',
    'shift 2',
    'CC_GRADLE_RETRY_ACTIVE=1 exec "$@"',
  ].join('\n')
  const insideRetry = (body) =>
    [
      '[ "${CC_GRADLE_RETRY_ACTIVE:-}" = 1 ] ||',
      '  { echo "gradle ran outside gradle-resolution-retry.mjs" >&2; exit 97; }',
      body,
    ].join('\n')
  const gradleStubs = (stubs) =>
    Object.fromEntries(
      Object.entries(stubs).map(([name, body]) => [
        name,
        name === 'gradle' ? insideRetry(body) : body,
      ])
    )

  test('a Gradle step that runs gradle outside the retry fails its pass case', () => {
    const [gradleStep] = testSteps.filter((row) => /testDebugUnitTest/.test(row.run))
    assert.ok(gradleStep, 'the share module Robolectric step runs Gradle')
    const bare = {
      ...gradleStep,
      run: gradleStep.run.replace(
        /node scripts\/ci\/gradle-resolution-retry\.mjs -- \\\n\s*gradle/,
        // Any wrapper will do; macOS runners have no `timeout`.
        'env gradle'
      ),
    }
    assert.notEqual(bare.run, gradleStep.run, 'the fixture rewrote the Gradle call')
    const stubs = gradleStubs({ gradle: gradleReports([4, 11]), node: retryStub })
    assert.equal(runStepWithStubs(bare, stubs), 97)
    assert.equal(runStepWithStubs(gradleStep, stubs), 0)
  })

  test('each test step passes with tests and fails on zero tests, all skipped or a failure', () => {
    for (const row of testSteps) {
      const swift = /swift test/.test(row.run)
      const tool = swift ? 'swift' : 'gradle'
      const runWithStubs = (step, stubs) =>
        runStepWithStubs(step, swift ? stubs : gradleStubs({ ...stubs, node: retryStub }))
      const pass = swift ? swiftSummary(21) : gradleReports([4, 11])
      assert.equal(runWithStubs(row, { [tool]: pass }), 0, `${row.name} passes`)
      if (swift) assert.equal(runWithStubs(row, { swift: swiftSummary(1) }), 0, row.name)
      const zero = swift
        ? [swiftSummary(0), 'echo "no summary"', 'exit 0']
        : [gradleReports([]), gradleReports([0, 0]), 'exit 0']
      for (const body of zero) {
        assert.notEqual(runWithStubs(row, { [tool]: body }), 0, `${row.name}: zero tests`)
      }
      // Skipped tests did not run: an all-skipped run is a zero-test run, a partial one passes.
      const allSkipped = swift
        ? [swiftSummary(21, 0, 21), swiftSummary(1, 0, 1)]
        : [
            gradleReports([
              [4, 4],
              [11, 11],
            ]),
            gradleReports([[1, 1]]),
          ]
      for (const body of allSkipped) {
        assert.notEqual(
          runWithStubs(row, { [tool]: body }),
          0,
          `${row.name}: all skipped`
        )
      }
      const partlySkipped = swift
        ? swiftSummary(21, 0, 20)
        : gradleReports([
            [4, 4],
            [11, 10],
          ])
      assert.equal(
        runWithStubs(row, { [tool]: partlySkipped }),
        0,
        `${row.name}: one test ran`
      )
      const failing = swift ? swiftSummary(21, 1) : gradleReports([4], 1)
      assert.notEqual(runWithStubs(row, { [tool]: failing }), 0, `${row.name}: failure`)
    }
  })
})
