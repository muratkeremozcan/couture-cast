// Owner rule, 2026-12-29: no pull request, push or schedule starts a job that installs or runs
// Maestro. scripts/ci/maestro-dispatch-only.mjs reads every workflow and follows the scripts each
// step calls. These tests hold the repository to the rule and prove the reader on planted breaks.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import {
  MAESTRO_FREE_COMMANDS,
  loadWorkflows,
  maestroDispatchProblems,
  maestroSteps,
  repository,
  requiresDispatch,
} from './maestro-dispatch-only.mjs'

const BY_HAND = "github.event_name == 'workflow_dispatch'"
const committed = loadWorkflows()
const repo = repository()
// JSON round trip breaks the sharing YAML aliases create, so one job can be changed alone.
const fresh = (file) => JSON.parse(JSON.stringify(committed[file]))
/** The problems of one committed workflow after a change to it. */
const afterChange = (file, change) => {
  const workflow = fresh(file)
  change(workflow)
  return maestroDispatchProblems({ [file]: workflow }, repo)
}
/** A pull request workflow with one job of these steps, read against extra repository files. */
const planted = (steps, files = {}, job = {}, workflow = {}) =>
  maestroDispatchProblems(
    {
      'planted.yml': {
        ...workflow,
        on: { pull_request: null },
        jobs: { check: { ...job, steps } },
      },
    },
    repository(undefined, files)
  )

describe('the committed workflows', () => {
  test('no pull request, push or schedule starts a step that installs or runs Maestro', () => {
    assert.deepEqual(maestroDispatchProblems(committed, repo), [])
  })

  // A reader that stopped seeing Maestro would pass the test above, so every job it must see is
  // named here. Remove a job from the list when its Mobilewright story deletes it.
  test('the reader sees every Maestro job of the repository', () => {
    const jobs = new Set(maestroSteps(committed, repo).map(({ job }) => job))
    assert.deepEqual([...jobs].sort(), [
      'android-native.yml:android-google-sign-in',
      'android-native.yml:android-live-font',
      'android-native.yml:android-network-timeout',
      'android-native.yml:android-test-store',
      'android-native.yml:android-upgrade',
      'ios-native-jobs.yml:ios-app-build',
      'ios-native-jobs.yml:ios-build',
      'ios-native-jobs.yml:ios-expo-go',
      // It launches no Maestro: its build script reads the runner that does.
      'ios-native-jobs.yml:ios-legacy-build',
      'ios-native-jobs.yml:ios-live-font',
      'ios-native-jobs.yml:ios-shard',
      'ios-native-jobs.yml:ios-story65',
      'ios-native-jobs.yml:ios-test-store',
      'ios-native-jobs.yml:ios-upgrade',
      'pr-apple-native.yml:ios-flow-syntax',
      'pr-mobile-e2e.yml:mobile-e2e-android',
      'pr-share-card-native.yml:android36-controls',
      'pr-share-card-native.yml:android36-interaction',
      'pr-share-card-native.yml:android36-native-matrix',
      'pr-share-card-native.yml:android36-original',
      'pr-share-card-native.yml:android36-release-font',
      'pr-share-card-native.yml:original-resource',
      'story65-acceptance.yml:android-notifications',
    ])
  })
})

describe('an automatic trigger on a committed Maestro job is refused', () => {
  for (const [event, value] of [
    ['pull_request', null],
    ['push', { branches: ['main'] }],
    ['schedule', [{ cron: '17 3 * * *' }]],
    ['workflow_call', null],
  ])
    test(`${event} on the workflow that has only Maestro jobs`, () => {
      const problems = afterChange('pr-mobile-e2e.yml', ({ on }) => (on[event] = value))
      assert.ok(
        problems.some((line) => line.includes('mobile-e2e-android "Run Maestro suite"')),
        problems.join('\n')
      )
    })

  for (const [file, job] of [
    ['pr-apple-native.yml', 'ios-flow-syntax'],
    ['pr-share-card-native.yml', 'original-resource'],
    ['story65-acceptance.yml', 'android-notifications'],
    ['android-native.yml', 'android-upgrade'],
    ['ios-native-jobs.yml', 'ios-live-font'],
  ])
    test(`${file} ${job} without its dispatch condition`, () => {
      const problems = afterChange(file, ({ jobs }) => delete jobs[job].if)
      // Every Maestro step of the job is named, and no step of another job.
      const steps = maestroSteps({ [file]: committed[file] }, repo)
        .filter((row) => row.job === `${file}:${job}`)
        .map(({ step }) => `${file}:${job} "${step}"`)
      assert.notDeepEqual(steps, [])
      assert.deepEqual(
        problems.map((line) => line.slice(0, line.indexOf(' uses Maestro'))),
        steps
      )
    })

  test('the Release launch step of the nightly iOS app build without its own condition', () => {
    const problems = afterChange('ios-native-jobs.yml', ({ jobs }) => {
      const launch = jobs['ios-app-build'].steps.find((row) => row.id === 'latest_ios')
      launch.if = '${{ !cancelled() }}'
    })
    assert.equal(problems.length, 1)
    assert.match(
      problems[0],
      /^ios-native-jobs\.yml:ios-app-build "Launch the Release app .* through scripts\/ci\/ios-compat\.mjs,/
    )
  })
})

/** A module that starts a flow. */
const runner = "run('maestro', ['test', flow])\n"
/** A package.json with these scripts. */
const manifest = (scripts) => JSON.stringify({ scripts })
/** A composite action with one step that runs `run`. */
const action = (run) => `runs:\n  steps:\n    - run: ${run}\n`
/** A step named Journeys that runs `run`, or whatever `rest` says. */
const journeys = (run, rest = {}) => [
  { name: 'Journeys', ...(run ? { run } : {}), ...rest },
]

// Many jobs never name Maestro in their YAML. Each case hides it behind one more kind of step.
describe('a job that reaches Maestro without naming it is refused', () => {
  for (const [title, steps, files, through] of [
    [
      'a committed shell runner',
      journeys('bash scripts/ci/story65-android.sh'),
      {},
      /through scripts\/ci\/story65-android\.sh > /,
    ],
    [
      'an emulator script',
      journeys(null, {
        uses: 'reactivecircus/android-emulator-runner@v2',
        with: { script: 'bash scripts/ci/story65-android.sh' },
      }),
      {},
      /through scripts\/ci\/story65-android\.sh > /,
    ],
    [
      'a shell script that starts a sibling',
      journeys('bash scripts/planted/start.sh'),
      {
        'scripts/planted/start.sh': 'exec node "$(dirname "$0")/drive.mjs"\n',
        'scripts/planted/drive.mjs': runner,
      },
      /through scripts\/planted\/start\.sh > scripts\/planted\/drive\.mjs,/,
    ],
    [
      'a module that imports the runner',
      journeys('node scripts/planted/a.mjs'),
      {
        'scripts/planted/a.mjs': "import { drive } from './lib/b.mjs'\ndrive()\n",
        'scripts/planted/lib/b.mjs': runner,
      },
      /> scripts\/planted\/lib\/b\.mjs,/,
    ],
    [
      'a module that joins the path of the runner',
      journeys('node scripts/planted/a.mjs'),
      {
        'scripts/planted/a.mjs':
          "spawnSync('node', [path.join(root, 'scripts', 'other', 'b.mjs')])\n",
        'scripts/other/b.mjs': runner,
      },
      /> scripts\/other\/b\.mjs,/,
    ],
    [
      'a script named from its working directory',
      journeys('node b.mjs', { 'working-directory': 'scripts/planted' }),
      { 'scripts/planted/b.mjs': runner },
      /through scripts\/planted\/b\.mjs,/,
    ],
    [
      'an npm script',
      journeys('npm run test:mobile:e2e:android'),
      {},
      /through npm run maestro:install/,
    ],
    ...['pre', 'post'].map((hook) => [
      `the ${hook} hook of an npm script`,
      journeys('npm run journeys'),
      {
        'package.json': manifest({
          journeys: 'node --version',
          [`${hook}journeys`]: 'node scripts/planted/b.mjs',
        }),
        'scripts/planted/b.mjs': runner,
      },
      /through node scripts\/planted\/b\.mjs > scripts\/planted\/b\.mjs,/,
    ]),
    [
      'a hook of a script that gets --ignore-scripts as its own argument',
      journeys('npm run journeys -- --ignore-scripts'),
      {
        'package.json': manifest({
          journeys: 'node --version',
          prejourneys: 'node scripts/planted/b.mjs',
        }),
        'scripts/planted/b.mjs': runner,
      },
      /through node scripts\/planted\/b\.mjs > scripts\/planted\/b\.mjs,/,
    ],
    [
      'an npm script named after the double dash',
      journeys('npm run -- test:mobile:e2e:android'),
      {},
      /through npm run maestro:install/,
    ],
    ...['"', "'"].map((quote) => [
      `an npm script named inside ${quote}`,
      journeys(`npm run ${quote}test:mobile:e2e:android${quote}`),
      {},
      /through npm run maestro:install/,
    ]),
    ...['action.yml', 'action.yaml'].map((name) => [
      `a local composite action named ${name}`,
      journeys(null, { uses: './.github/actions/planted' }),
      {
        [`.github/actions/planted/${name}`]: action('node scripts/planted/b.mjs'),
        'scripts/planted/b.mjs': runner,
      },
      new RegExp(
        `through \\.github/actions/planted/${name.replace('.', '\\.')} > scripts/planted/b\\.mjs,`
      ),
    ]),
    [
      'a published Maestro action',
      journeys(null, { uses: 'mobile-dev-inc/action-maestro-cloud@v1' }),
      {},
      /through mobile-dev-inc\/action-maestro-cloud@v1,/,
    ],
    [
      'a runner command that drives a device',
      journeys('node scripts/run-story68-native.mjs signin --platform ios'),
      {},
      /through scripts\/run-story68-native\.mjs,/,
    ],
    [
      'a runner command held in a variable',
      journeys('node scripts/run-story68-native.mjs "$command" --platform ios'),
      {},
      /through scripts\/run-story68-native\.mjs,/,
    ],
    [
      'a runner that a module starts with a device command',
      journeys('node scripts/planted/a.mjs'),
      {
        'scripts/planted/a.mjs':
          "const native = 'scripts/run-story68-native.mjs'\nstart([native, 'serve'])\nstart([native, 'signin'])\n",
      },
      /> scripts\/run-story68-native\.mjs,/,
    ],
  ]) {
    test(title, () => {
      const problems = planted(steps, files)
      assert.equal(problems.length, 1, problems.join('\n'))
      assert.match(problems[0], /^planted\.yml:check "Journeys" uses Maestro/)
      assert.match(problems[0], through)
    })

    test(`${title}, allowed behind a dispatch condition`, () => {
      assert.deepEqual(planted(steps, files, { if: BY_HAND }), [])
    })
  }
})

// npm 11.19.1 runs these when a job installs, measured with a hook of every name in a scratch project.
describe('the hooks npm runs when a job installs', () => {
  const through =
    /^planted\.yml:check "Install" uses Maestro through node scripts\/planted\/b\.mjs > /
  const hooked = (file, hook) => ({
    [file]: manifest({ [hook]: 'node scripts/planted/b.mjs' }),
    'scripts/planted/b.mjs': runner,
    [`${file.replace('package.json', '')}scripts/planted/b.mjs`]: runner,
  })
  const install = (run, rest = {}) => [{ name: 'Install', run, ...rest }]
  const refused = (steps, files) => {
    const problems = planted(steps, files)
    assert.equal(problems.length, 1, problems.join('\n'))
    assert.match(problems[0], through)
  }

  for (const hook of [
    'preinstall',
    'install',
    'postinstall',
    'prepublish',
    'preprepare',
    'prepare',
    'postprepare',
    'predependencies',
    'dependencies',
    'postdependencies',
  ])
    test(`the root ${hook} hook is followed`, () => {
      refused(install('npm ci'), hooked('package.json', hook))
    })

  for (const run of [
    'npm install',
    'npm i --no-audit',
    'npm clean-install',
    'npm ci --ignore-scripts=false',
    'npm --loglevel warn ci',
    'npm install picocolors',
    'bash -c "npm ci"',
    '${INSTALL_COMMAND:-npm ci}',
  ])
    test(`${run} runs them`, () => {
      refused(install(run), hooked('package.json', 'postinstall'))
    })

  test('a root install runs the hooks of each workspace', () => {
    refused(install('npm ci'), hooked('apps/mobile/package.json', 'prepare'))
  })

  test('an install in a folder of a package finds the package above it', () => {
    refused(
      install('npm ci', { 'working-directory': 'scripts/ci' }),
      hooked('package.json', 'prepare')
    )
  })

  for (const run of [
    'npm --prefix tools/planted ci',
    'npm ci --prefix=tools/planted',
    'npm ci -C tools/planted',
  ])
    test(`${run} runs the hooks of that package`, () => {
      refused(install(run), hooked('tools/planted/package.json', 'postinstall'))
    })

  test('an install script a step calls runs them', () => {
    const files = {
      ...hooked('package.json', 'postinstall'),
      'scripts/planted/install.sh': 'npm ci\n',
    }
    const problems = planted(install('bash scripts/planted/install.sh'), files)
    assert.equal(problems.length, 1, problems.join('\n'))
    assert.match(problems[0], /through scripts\/planted\/install\.sh > node scripts/)
  })

  // npm works in the folder the command runs in. A file's own folder only places the files it names.
  test('a script in another folder installs in the folder the step runs in', () => {
    const files = {
      ...hooked('package.json', 'postinstall'),
      'tools/planted/package.json': manifest({}),
      'tools/planted/scripts/install.sh': 'npm ci\n',
    }
    const problems = planted(install('bash tools/planted/scripts/install.sh'), files)
    assert.equal(problems.length, 1, problems.join('\n'))
    const inside = { 'working-directory': 'tools/planted' }
    assert.deepEqual(planted(install('bash scripts/install.sh', inside), files), [])
  })

  test('a script in another folder resolves --prefix from the folder the step runs in', () => {
    const files = {
      ...hooked('tools/planted/package.json', 'postinstall'),
      'scripts/ci/install.sh': 'npm --prefix tools/planted ci\n',
    }
    const problems = planted(install('bash scripts/ci/install.sh'), files)
    assert.equal(problems.length, 1, problems.join('\n'))
  })

  // `mobilewright` is no workspace, so an install at the root runs none of its hooks.
  describe('in a package that is no workspace', () => {
    const files = {
      'mobilewright/package.json': manifest({
        postinstall: 'node scripts/planted/b.mjs',
        planted: 'bash tools/install.sh',
      }),
      'mobilewright/scripts/planted/b.mjs': runner,
      'mobilewright/tools/install.sh': 'npm ci\n',
    }
    const chain = (steps, extra) => {
      const problems = planted(steps, { ...files, ...extra })
      assert.equal(problems.length, 1, problems.join('\n'))
      return / through (.*?),/.exec(problems[0])[1]
    }
    const hook = 'node scripts/planted/b.mjs > mobilewright/scripts/planted/b.mjs'

    test('an npm script that calls a file keeps the folder of its package', () => {
      const inside = { 'working-directory': 'mobilewright' }
      assert.equal(
        chain(install('npm run planted', inside)),
        `bash tools/install.sh > mobilewright/tools/install.sh > ${hook}`
      )
      assert.deepEqual(planted(install('npm ci'), files), [])
    })

    for (const run of [
      'npm --prefix mobilewright ci',
      'cd mobilewright && npm ci',
      'cd ./mobilewright/tools && cd .. && npm ci',
      '(cd mobilewright && npm ci)',
    ]) {
      test(`${run} runs its hooks`, () => {
        assert.equal(chain(install(run)), hook)
      })
      test(`${run} runs its hooks from a script`, () => {
        const script = { 'mobilewright/planted.sh': `${run}\n` }
        assert.equal(
          chain(install('bash mobilewright/planted.sh'), script),
          `mobilewright/planted.sh > ${hook}`
        )
      })
    }

    test('a file called after cd runs in that folder', () => {
      const run = 'cd mobilewright && bash tools/install.sh'
      assert.equal(chain(install(run)), `mobilewright/tools/install.sh > ${hook}`)
    })

    // The rule reads every directory a `cd` could lead to, so it reports too much in odd cases and
    // misses none.
    for (const run of [
      'cd "mobilewright" && npm ci',
      'cd mobilewright && (cd tools && ls) && npm ci',
      '(cd scripts && ls); cd mobilewright && npm ci',
      '(cd mobilewright && ls) && npm ci',
    ])
      test(`${run} is read in that folder`, () => {
        assert.equal(chain(install(run)), hook)
      })

    for (const run of [
      'echo "cd mobilewright"; npm ci',
      "echo 'then cd mobilewright' && npm ci",
      '(cd mobilewright && ls) && npm ci',
    ])
      test(`${run} is still read at the root`, () => {
        const plain = { 'mobilewright/package.json': manifest({}) }
        const problems = planted(install(run), {
          ...hooked('package.json', 'postinstall'),
          ...plain,
        })
        assert.equal(problems.length, 1, problems.join('\n'))
      })

    test(
      'files that name each other and change directory come to an end',
      { timeout: 5000 },
      () => {
        const loop = {
          'mobilewright/package.json': manifest({}),
          'scripts/planted/setup.sh':
            'cd mobilewright && npm ci\ncd .. && cd tools\necho scripts/planted/setup.sh\n',
        }
        assert.deepEqual(planted(install('bash scripts/planted/setup.sh'), loop), [])
      }
    )
  })

  for (const [title, run, files] of [
    ['--ignore-scripts', 'npm ci --ignore-scripts', hooked('package.json', 'prepare')],
    [
      '--ignore-scripts=true',
      'npm install --ignore-scripts=true',
      hooked('package.json', 'prepare'),
    ],
    [
      'an install of another package',
      'npm --prefix tools/planted ci',
      {
        ...hooked('package.json', 'prepare'),
        'tools/planted/package.json': manifest({}),
      },
    ],
    ['a hook of publishing', 'npm ci', hooked('package.json', 'prepublishOnly')],
    ['a script that npm run names', 'npm run ci', hooked('package.json', 'prepare')],
  ])
    test(`${title} runs none of them`, () => {
      assert.deepEqual(planted(install(run), files), [])
    })
})

describe('a dispatch condition inside a local composite action', () => {
  const uses = journeys(null, { uses: './.github/actions/planted' })
  const composite = (...steps) => ({
    '.github/actions/planted/action.yml': JSON.stringify({ runs: { steps } }),
    'scripts/planted/b.mjs': runner,
  })
  const flow = { name: 'Flow', run: 'node scripts/planted/b.mjs' }
  const through =
    /through \.github\/actions\/planted\/action\.yml > scripts\/planted\/b\.mjs,/

  test('allows the step that has it', () => {
    assert.deepEqual(planted(uses, composite({ ...flow, if: BY_HAND })), [])
  })

  for (const [title, steps] of [
    ['after it', [{ ...flow, if: BY_HAND }, flow]],
    ['before it', [flow, { ...flow, if: BY_HAND }]],
  ])
    test(`does not cover a sibling ${title}`, () => {
      const problems = planted(uses, composite(...steps))
      assert.equal(problems.length, 1, problems.join('\n'))
      assert.match(problems[0], through)
    })

  test('that another event can satisfy allows nothing', () => {
    const loose = { ...flow, if: `${BY_HAND} || github.event_name == 'push'` }
    assert.equal(planted(uses, composite(loose)).length, 1)
  })

  test('on the step that calls a second action covers that action', () => {
    const files = {
      ...composite(flow),
      '.github/actions/outer/action.yml': JSON.stringify({
        runs: { steps: [{ uses: './.github/actions/planted', if: BY_HAND }] },
      }),
    }
    const outer = journeys(null, { uses: './.github/actions/outer' })
    assert.deepEqual(planted(outer, files), [])
  })

  test('keeps the step in the list of Maestro steps', () => {
    const workflow = { on: { pull_request: null }, jobs: { check: { steps: uses } } }
    const rows = maestroSteps(
      { 'planted.yml': workflow },
      repository(undefined, composite({ ...flow, if: BY_HAND }))
    )
    assert.deepEqual(
      rows.map(({ step, dispatchOnly }) => ({ step, dispatchOnly })),
      [{ step: 'Journeys', dispatchOnly: true }]
    )
  })
})

// GitHub reads the working directory from the step, then the job's defaults, then the workflow's.
describe('a default working directory', () => {
  const files = { 'scripts/planted/b.mjs': runner }
  const runIn = (directory) => ({ defaults: { run: { 'working-directory': directory } } })
  const through =
    /^planted\.yml:check "Journeys" uses Maestro through scripts\/planted\/b\.mjs,/

  for (const [title, job, workflow] of [
    ['of the job', runIn('scripts/planted'), {}],
    ['of the workflow', {}, runIn('scripts/planted')],
    ['of the job, ahead of the workflow', runIn('scripts/planted'), runIn('apps/api')],
  ])
    test(`${title} finds the runner a step names`, () => {
      const problems = planted(journeys('node b.mjs'), files, job, workflow)
      assert.equal(problems.length, 1, problems.join('\n'))
      assert.match(problems[0], through)
    })

  test('gives way to the directory of the step', () => {
    const steps = journeys('node b.mjs', { 'working-directory': 'apps/api' })
    assert.deepEqual(planted(steps, files, runIn('scripts/planted')), [])
  })

  test('does not reach the steps of a composite action', () => {
    const steps = journeys(null, { uses: './.github/actions/planted' })
    const withAction = {
      ...files,
      '.github/actions/planted/action.yml': action('node b.mjs'),
    }
    assert.deepEqual(planted(steps, withAction, runIn('scripts/planted')), [])
  })
})

describe('steps that name Maestro and never use it are allowed', () => {
  for (const [title, step, files] of [
    ['a shell comment', { run: '# maestro test runs elsewhere\nnode --version' }],
    [
      'an npm hook that --ignore-scripts turns off',
      { run: 'npm run check --ignore-scripts' },
      {
        'package.json': manifest({
          check: 'node --version',
          precheck: 'npm run maestro:install',
        }),
      },
    ],
    [
      'a script argument that is also the name of a script',
      { run: 'npm run check -- journeys' },
      {
        'package.json': manifest({
          check: 'node --version',
          journeys: 'npm run maestro:install',
        }),
      },
    ],
    [
      'a flow file that a script reads',
      { run: 'node scripts/planted/a.mjs' },
      { 'scripts/planted/a.mjs': "read(path.join(root, 'maestro', 'home.yaml'))\n" },
    ],
    [
      'the API server the browser lane starts',
      { run: 'node scripts/run-story68-native.mjs serve > /tmp/api.log' },
    ],
    [
      'the API server a module starts',
      { run: 'node scripts/planted/a.mjs' },
      {
        'scripts/planted/a.mjs':
          "const native = 'scripts/run-story68-native.mjs'\nstart([native, 'serve'])\n",
      },
    ],
  ])
    test(title, () => {
      assert.deepEqual(planted([{ name: 'Check', ...step }], files), [])
    })

  // The exemption above holds only while these command bodies start no flow.
  test('each command called Maestro-free exists and calls no helper that drives Maestro', () => {
    for (const [file, commands] of Object.entries(MAESTRO_FREE_COMMANDS)) {
      const source = fs.readFileSync(file, 'utf8')
      for (const command of commands) {
        const start = source.indexOf(`if (command === '${command}') {`)
        assert.ok(start >= 0, `${file} has no ${command} command`)
        const end = source.indexOf('\n} else if (command ===', start)
        assert.ok(end > start, `${file} ${command} has no end`)
        assert.doesNotMatch(
          source.slice(start, end),
          /maestro|\bsignin\(|\bdeleteAccount\(|\brapidWatermarkFlow\(/i,
          `${file} ${command}`
        )
      }
    }
  })
})

describe('the dispatch condition', () => {
  for (const condition of [
    BY_HAND,
    `\${{ ${BY_HAND} }}`,
    `always() && ${BY_HAND}`,
    `\${{ ${BY_HAND} && (!inputs.a || inputs.b) }}`,
    "'workflow_dispatch' == github.event_name",
  ])
    test(`accepts ${condition}`, () => assert.equal(requiresDispatch(condition), true))

  for (const condition of [
    undefined,
    '',
    'always()',
    "github.event_name != 'pull_request'",
    "github.event_name != 'workflow_dispatch'",
    `!(${BY_HAND})`,
    `${BY_HAND} || github.event_name == 'schedule'`,
    `always() || ${BY_HAND}`,
    `inputs.a && (${BY_HAND} || inputs.b)`,
  ])
    test(`refuses ${condition}`, () => assert.equal(requiresDispatch(condition), false))
})
