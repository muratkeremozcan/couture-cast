// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
// Learning path Step 132: Build the standalone app once.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-132-build-the-standalone-app-once
//
// Story CC-8.15 (AC1, AC2, AC3, AC7). On 2026-12-02 the repository cache held 10.45 GB against
// its 10 GB cap; open pull requests had saved 0.7 to 1.85 GB each, LRU eviction removed main's
// entries, and new pull requests missed the weekly Ubuntu package cache (a Real-session job spent
// its whole 600 s package install bound on 9a12fced8). scripts/ci/cache-policy.mjs lists every cache key
// family and its rule; this spec holds every cache step under .github to that list, and proves
// the guard fails, naming workflow, job and step, for each way a pull request could save a
// main-only key.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  ACTION_SAVED,
  GRADLE_WRITER,
  GRADLE_WRITERS,
  GRADLE_WRITER_READ_ONLY,
  MAIN_ONLY,
  PR_SAVED,
  cacheFiles,
  cacheSteps,
  classifyKey,
  inventoryMarkdown,
  policyViolations,
  requiresMainRef,
  resolveKey,
  staleFamilies,
} from './cache-policy.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (file) => readFileSync(path.join(root, file), 'utf8')
const repoFiles = cacheFiles(root)

/** The cache records of the repository with `changes` applied (new files included). */
function recordsWith(changes = {}) {
  const files = [...new Set([...repoFiles, ...Object.keys(changes)])].sort()
  return cacheSteps(files, (file) => (file in changes ? changes[file] : read(file)))
}
const baseline = new Set(policyViolations(recordsWith()))
/** The violations `changes` add, so each red case holds before and after the conversion. */
const added = (changes) =>
  policyViolations(recordsWith(changes)).filter((p) => !baseline.has(p))

const PROBE = '.github/workflows/zz-cache-policy-probe.yml'
/** A one-job workflow whose steps are `steps` (YAML text, indented under `steps:`). */
const probe = (steps) =>
  `name: probe\non: pull_request\njobs:\n  probe:\n    runs-on: ubuntu-latest\n    steps:\n${steps}`

describe('every cache step under .github follows scripts/ci/cache-policy.mjs', () => {
  const records = recordsWith()

  test('the scan finds the cache steps it must see', () => {
    const seen = new Set(records.map((record) => `${record.file}|${record.action}`))
    for (const expected of [
      '.github/actions/setup-playwright-browsers/action.yml|actions/cache/restore',
      '.github/actions/node-dependencies/action.yml|actions/cache/save',
      '.github/actions/start-local-supabase/action.yml|actions/cache/restore',
      '.github/workflows/android-native.yml|gradle/actions/setup-gradle',
    ])
      assert.ok(seen.has(expected), `the scan misses ${expected}`)
  })

  test('no step breaks the policy', () => {
    const problems = policyViolations(records)
    assert.deepEqual(problems, [], problems.join('\n'))
  })

  test('every family in MAIN_ONLY and PR_SAVED is used by a step, so the lists stay exact', () => {
    assert.deepEqual(staleFamilies(records), [])
  })

  test('the CLI check passes on the repository', () => {
    const result = spawnSync(process.execPath, ['scripts/ci/cache-policy.mjs', 'check'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
  })

  test('the CLI refuses an unknown command', () => {
    const result = spawnSync(process.execPath, ['scripts/ci/cache-policy.mjs', 'nope'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(result.status, 2)
    assert.match(result.stderr, /usage:/)
  })
})

describe('AC2: main saves every main-only family and pull requests save none', () => {
  const records = recordsWith()

  test('each main-only family has a saver that runs on main', () => {
    const savedOnMain = new Set(
      records
        .filter((record) => record.saves && record.key)
        .filter((record) => classifyKey(record.key)?.kind === 'main-only')
        .filter((record) =>
          record.action === 'gradle/actions/setup-gradle'
            ? record.readOnly === GRADLE_WRITER_READ_ONLY
            : record.action === 'actions/cache/save'
              ? requiresMainRef(record.if)
              : record.action.startsWith('actions/setup-')
        )
        .map((record) => classifyKey(record.key).family.prefix)
    )
    const missing = MAIN_ONLY.map((family) => family.prefix).filter(
      (prefix) => !savedOnMain.has(prefix)
    )
    assert.deepEqual(missing, [], `main-only families nothing saves on main: ${missing}`)
  })

  // Two writers, each on main only: the app's Gradle 9 caches (android-native release builds)
  // and the Gradle 8.14.3 Robolectric unit-test projects (the Monday refresh). Every other
  // setup-gradle step reads.
  test('the setup-gradle writers are exactly GRADLE_WRITERS, each only on main', () => {
    const gradle = records.filter(
      (record) => record.action === 'gradle/actions/setup-gradle'
    )
    assert.ok(gradle.length > 2, 'the scan sees the setup-gradle steps')
    const writers = gradle.filter(
      (record) => record.readOnly !== true && record.readOnly !== 'true'
    )
    const byPlace = (a, b) => `${a.file}|${a.job}`.localeCompare(`${b.file}|${b.job}`)
    assert.deepEqual(
      writers
        .map((record) => ({
          file: record.file,
          job: record.job,
          readOnly: record.readOnly,
        }))
        .sort(byPlace),
      GRADLE_WRITERS.map(({ file, job }) => ({
        file,
        job,
        readOnly: GRADLE_WRITER_READ_ONLY,
      })).sort(byPlace)
    )
    assert.equal(GRADLE_WRITERS.length, 2)
    assert.deepEqual(GRADLE_WRITER, GRADLE_WRITERS[0])
  })

  test('the Robolectric readers restore the Robolectric writer entry by its cache key job', () => {
    const robolectric = GRADLE_WRITERS.find(
      (writer) => writer.job === 'robolectric-gradle'
    )
    assert.ok(robolectric, 'the Robolectric writer is listed')
    const jobEnv = (file, job) => parse(read(file)).jobs[job]?.env ?? {}
    const writerEnv = jobEnv(robolectric.file, robolectric.job)
    assert.equal(writerEnv.GRADLE_BUILD_ACTION_CACHE_KEY_JOB, robolectric.cacheKeyJob)
    for (const file of [
      '.github/workflows/pr-share-native-unit.yml',
      '.github/workflows/pr-task-manager-migration.yml',
      '.github/workflows/pr-text-layout-probe.yml',
    ]) {
      const env = jobEnv(file, 'robolectric')
      assert.equal(
        env.GRADLE_BUILD_ACTION_CACHE_KEY_JOB,
        writerEnv.GRADLE_BUILD_ACTION_CACHE_KEY_JOB,
        file
      )
      assert.equal(
        env.GRADLE_BUILD_ACTION_CACHE_KEY_JOB_INSTANCE,
        writerEnv.GRADLE_BUILD_ACTION_CACHE_KEY_JOB_INSTANCE,
        file
      )
    }
  })

  describe('the Monday refresh puts the weekly keys on main before pull requests ask', () => {
    const file = '.github/workflows/actions-cache-refresh.yml'
    let workflow
    try {
      workflow = parse(read(file))
    } catch {
      workflow = undefined
    }

    test('it exists, runs on a schedule early on Monday UTC and by dispatch', () => {
      assert.ok(workflow, `${file} exists`)
      assert.ok('workflow_dispatch' in (workflow.on ?? {}), 'it can be dispatched')
      const crons = (workflow.on?.schedule ?? []).map((entry) =>
        entry.cron.trim().split(/\s+/)
      )
      assert.ok(crons.length > 0, 'it has a schedule')
      // ubuntu-package-cache.mjs keys by ISO week (Monday start, UTC); a run early on Monday
      // saves the new week's key before the working day's pull requests restore it.
      for (const [minute, hour, dayOfMonth, month, dayOfWeek] of crons) {
        assert.match(minute, /^\d+$/)
        assert.ok(Number(hour) <= 6, `hour ${hour} UTC is early on Monday`)
        assert.equal(dayOfMonth, '*')
        assert.equal(month, '*')
        assert.ok(
          ['1', 'MON', 'mon'].includes(dayOfWeek),
          `day of week ${dayOfWeek} is Monday`
        )
      }
      assert.equal(workflow.on?.pull_request, undefined, 'a pull request never runs it')
    })

    test('it runs the composite action that saves the Ubuntu package files', () => {
      assert.ok(workflow, `${file} exists`)
      const uses = Object.values(workflow.jobs ?? {}).flatMap((job) =>
        (job.steps ?? []).map((step) => String(step.uses ?? ''))
      )
      assert.ok(
        uses.includes('./.github/actions/setup-playwright-browsers'),
        uses.join(', ')
      )
    })
  })
})

describe('AC3: branch-content keys are PR-saved and named with their reason', () => {
  test('node-modules-v1 is PR-saved, and every family carries a reason', () => {
    assert.equal(classifyKey('node-modules-v1-Linux-X64-abc').kind, 'pr-saved')
    for (const family of [...MAIN_ONLY, ...PR_SAVED, ...ACTION_SAVED]) {
      assert.ok(family.reason.length > 20, `${family.prefix} names its reason`)
      assert.ok(family.producers.length > 0, `${family.prefix} names its producer`)
    }
  })

  test('no prefix is listed twice or shadowed by a shorter prefix in another list', () => {
    const all = [...MAIN_ONLY, ...PR_SAVED, ...ACTION_SAVED].map(
      (family) => family.prefix
    )
    for (const prefix of all) {
      const owners = all.filter((other) => prefix.startsWith(other))
      assert.deepEqual(owners, [prefix], `${prefix} is also matched by ${owners}`)
    }
  })

  test('an unlisted key is unclassified', () => {
    assert.equal(classifyKey('brand-new-cache-Linux'), null)
  })
})

describe('AC7: the guard fails, naming workflow, job and step, for each pull-request save', () => {
  test('actions/cache/save of a main-only key with no main guard', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          '      - name: Save browsers\n        uses: actions/cache/save@v4\n        with:\n          path: ~/.cache/ms-playwright\n          key: playwright-${{ runner.os }}-x\n'
        ),
      }),
      [
        `${PROBE} job probe step "Save browsers": saves main-only key playwright- without github.ref == 'refs/heads/main' in its if`,
      ]
    )
  })

  test('combined actions/cache of a main-only key, even when its key is a step output', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          [
            '      - id: ubuntu_packages_key',
            '        run: node scripts/ci/ubuntu-package-cache.mjs --playwright webkit >> "$GITHUB_OUTPUT"',
            '      - name: Cache packages',
            '        uses: actions/cache@v4',
            '        with:',
            '          path: /tmp/debs',
            '          key: ${{ steps.ubuntu_packages_key.outputs.key }}',
            '',
          ].join('\n')
        ),
      }),
      [
        `${PROBE} job probe step "Cache packages": main-only key ubuntu-packages-v1- under combined actions/cache, which saves on every ref`,
      ]
    )
  })

  test('a save whose main guard is ORed with anything else', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          "      - name: Save images\n        if: ${{ github.ref == 'refs/heads/main' || github.event_name == 'pull_request' }}\n        uses: actions/cache/save@v4\n        with:\n          path: /tmp/images\n          key: supabase-images-v2-${{ runner.os }}\n"
        ),
      }),
      [
        `${PROBE} job probe step "Save images": saves main-only key supabase-images-v2- without github.ref == 'refs/heads/main' in its if`,
      ]
    )
  })

  test('setup-gradle with no cache-read-only, or with it false', () => {
    for (const extra of ['', '\n        with:\n          cache-read-only: false'])
      assert.deepEqual(
        added({
          [PROBE]: probe(
            `      - name: Gradle\n        uses: gradle/actions/setup-gradle@v4${extra}\n`
          ),
        }),
        [`${PROBE} job probe step "Gradle": setup-gradle must set cache-read-only: true`]
      )
  })

  test("setup-gradle with the writer's main guard outside the named writer", () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          "      - name: Gradle\n        uses: gradle/actions/setup-gradle@v4\n        with:\n          cache-read-only: ${{ github.ref != 'refs/heads/main' }}\n"
        ),
      }),
      [`${PROBE} job probe step "Gradle": setup-gradle must set cache-read-only: true`]
    )
  })

  test('setup-node with an npm cache on every ref', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          '      - name: Node\n        uses: actions/setup-node@v4\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n'
        ),
      }),
      [
        `${PROBE} job probe step "Node": actions/setup-node cache input saves node-cache- off main`,
      ]
    )
  })

  test('the same breach inside a composite action names the action file', () => {
    const action = '.github/actions/zz-cache-policy-probe/action.yml'
    assert.deepEqual(
      added({
        [action]:
          'name: probe\nruns:\n  using: composite\n  steps:\n    - name: Save model\n      uses: actions/cache/save@v4\n      with:\n        path: /tmp/model\n        key: fashion-clip-${{ runner.os }}\n',
      }),
      [
        `${action} job (composite) step "Save model": saves main-only key fashion-clip- without github.ref == 'refs/heads/main' in its if`,
      ]
    )
  })

  test('a key no list names fails, as does a step output nothing resolves', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          [
            '      - name: Restore new',
            '        uses: actions/cache/restore@v4',
            '        with:',
            '          path: /tmp/x',
            '          key: brand-new-cache-x',
            '      - id: made_up',
            '        run: echo key=whatever >> "$GITHUB_OUTPUT"',
            '      - name: Restore made up',
            '        uses: actions/cache/restore@v4',
            '        with:',
            '          path: /tmp/y',
            '          key: ${{ steps.made_up.outputs.key }}',
            '',
          ].join('\n')
        ),
      }),
      [
        `${PROBE} job probe step "Restore new": key brand-new-cache-x is in no list of scripts/ci/cache-policy.mjs`,
        `${PROBE} job probe step "Restore made up": key ${'$'}{{ steps.made_up.outputs.key }} is in no list of scripts/ci/cache-policy.mjs`,
      ]
    )
  })

  test('the converted shape passes: restore everywhere, save ANDed with the main guard', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          [
            '      - id: browsers',
            '        uses: actions/cache/restore@v4',
            '        with:',
            '          path: ~/.cache/ms-playwright',
            '          key: playwright-x',
            '      - name: Save browsers',
            "        if: ${{ !cancelled() && github.ref == 'refs/heads/main' && steps.browsers.outputs.cache-hit != 'true' }}",
            '        uses: actions/cache/save@v4',
            '        with:',
            '          path: ~/.cache/ms-playwright',
            '          key: playwright-x',
            '      - name: Save the dependency tree',
            '        uses: actions/cache/save@v4',
            '        with:',
            '          path: node_modules',
            '          key: node-modules-v1-x',
            '',
          ].join('\n')
        ),
      }),
      []
    )
  })
})

describe('requiresMainRef reads the step condition as GitHub evaluates it', () => {
  const cases = [
    ["github.ref == 'refs/heads/main'", true],
    ["${{ github.ref == 'refs/heads/main' }}", true],
    ["'refs/heads/main' == github.ref", true],
    [
      "!cancelled() && (github.ref == 'refs/heads/main') && steps.x.outcome == 'success'",
      true,
    ],
    ["github.ref == 'refs/heads/main' && (a || b)", true],
    ["(github.ref == 'refs/heads/main' && a)", true],
    ["github.ref != 'refs/heads/main'", false],
    ["!(github.ref == 'refs/heads/main')", false],
    ["!(github.ref == 'refs/heads/main' && a)", false],
    ["github.ref == 'refs/heads/main' || a", false],
    ["a || github.ref == 'refs/heads/main'", false],
    ["github.ref_name == 'main'", false],
    ["github.ref == 'refs/heads/main-old'", false],
    ["contains(github.ref, 'refs/heads/main')", false],
    ["a && 'github.ref == ''refs/heads/main'''", false],
    ['', false],
    [undefined, false],
  ]
  for (const [condition, expected] of cases)
    test(`${JSON.stringify(condition)} is ${expected ? '' : 'not '}main only`, () => {
      assert.equal(requiresMainRef(condition), expected)
    })
})

describe('resolveKey follows a dynamic key to the script that makes it', () => {
  test('a step output from ubuntu-package-cache.mjs resolves to its family', () => {
    const steps = [
      {
        id: 'k',
        run: 'node scripts/ci/ubuntu-package-cache.mjs --playwright webkit >> "$GITHUB_OUTPUT"',
      },
    ]
    assert.equal(
      resolveKey('${{ steps.k.outputs.key }}', { steps })?.prefix,
      'ubuntu-packages-v1-'
    )
  })

  test('a matrix whose values send the script to two families resolves to none', () => {
    const steps = [
      {
        id: 'k',
        run: 'node scripts/ci/native-build-cache.mjs --platform ${{ matrix.platform }} >> "$GITHUB_OUTPUT"',
      },
    ]
    const matrix = { platform: ['android', 'ios'] }
    assert.equal(resolveKey('${{ steps.k.outputs.key }}', { steps, matrix }), null)
  })

  test('a reference cycle resolves to none instead of looping', () => {
    const steps = [
      { id: 'a', env: { KEY: '${{ steps.b.outputs.key }}' }, run: 'echo' },
      { id: 'b', env: { KEY: '${{ steps.a.outputs.key }}' }, run: 'echo' },
    ]
    assert.equal(resolveKey('${{ steps.a.outputs.key }}', { steps }), null)
  })
})

describe('AC1: the inventory names each family, its size per ref and its restorers', () => {
  test('sizes are summed per family and ref from a cache listing', () => {
    const listing = [
      ['1', 'refs/heads/main', 'playwright-Linux-a-false', '300000000'],
      ['2', 'refs/heads/main', 'playwright-Linux-b-false', '100000000'],
      ['3', 'refs/pull/9/merge', 'node-modules-v1-Linux-X64-c', '1000000000'],
    ]
      .map((row) => [...row, '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z'].join('\t'))
      .join('\n')
    const table = inventoryMarkdown(recordsWith(), listing)
    const row = (prefix) =>
      table.split('\n').find((line) => line.startsWith(`| \`${prefix}\``))
    assert.match(row('playwright-'), /\| main-only \| refs\/heads\/main 0\.40 GB \|/)
    assert.match(
      row('node-modules-v1-'),
      /\| PR-saved \| refs\/pull\/9\/merge 1\.00 GB \|/
    )
    // AC1 asks for the jobs that restore each key: every one, no "and N more" cut.
    assert.match(row('node-modules-v1-'), /pr-checks\.yml:/)
    assert.doesNotMatch(table, /and \d+ more/)
    for (const family of [...MAIN_ONLY, ...PR_SAVED, ...ACTION_SAVED])
      assert.ok(row(family.prefix), `the inventory has a row for ${family.prefix}`)
  })
})

// Antigravity review of CC-8.15 (8.15-review.md H4.4, M4, M5).
describe('review follow-ups', () => {
  const records = recordsWith()

  // actions/setup-go caches by default (`cache: true` unless set), unlike setup-node and
  // setup-java, so a setup-go step with no cache input saves on every ref.
  test('setup-go with no cache input counts as a save of setup-go-', () => {
    assert.deepEqual(
      added({
        [PROBE]: probe(
          '      - name: Go\n        uses: actions/setup-go@v5\n        with:\n          go-version-file: go.mod\n'
        ),
      }),
      [
        `${PROBE} job probe step "Go": actions/setup-go cache input saves setup-go- off main`,
      ]
    )
    assert.deepEqual(
      added({
        [PROBE]: probe(
          '      - name: Go\n        uses: actions/setup-go@v5\n        with:\n          go-version-file: go.mod\n          cache: false\n'
        ),
      }),
      []
    )
  })

  // A main save that loses a race for its key, or meets a cache service error, must not turn a
  // green main job red; the refresh workflow's own lookup steps still fail when an entry is missing.
  test('every save of a main-only key continues on error', () => {
    const steps = new Map()
    for (const file of repoFiles) {
      const document = parse(read(file)) ?? {}
      const jobs = document.jobs
        ? Object.entries(document.jobs)
        : [['(composite)', { steps: document.runs?.steps ?? [] }]]
      for (const [job, body] of jobs)
        (body?.steps ?? []).forEach((step, index) =>
          steps.set(
            `${file}|${job}|${step?.name ?? step?.id ?? `step ${index + 1}`}`,
            step
          )
        )
    }
    const strict = records
      .filter((record) => record.action === 'actions/cache/save' && record.key)
      .filter((record) => classifyKey(record.key)?.kind === 'main-only')
      .filter(
        (record) =>
          steps.get(`${record.file}|${record.job}|${record.step}`)?.[
            'continue-on-error'
          ] !== true
      )
      .map((record) => `${record.file} job ${record.job} step "${record.step}"`)
    assert.deepEqual(strict, [])
  })

  // AC8: the policy spec and every workflow or action it governs carry the Step 118 cross-link.
  test('every workflow and action with a cache step carries the Step 118 cross-link', () => {
    const link =
      '# See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget'
    const files = [
      ...new Set(records.filter((record) => !record.composite).map((r) => r.file)),
    ]
    assert.deepEqual(
      files.filter((file) => !read(file).includes(link)),
      []
    )
  })
})

// Story CC-10.2: the Release shell of the standalone Mobilewright app joins the cache. The listing
// is main's, read from the Actions API on 2026-12-29 (`id ref key bytes created accessed`).
describe('the standalone app shell fits the 7 GB budget', () => {
  const BUDGET = 7e9
  const PULL_REQUESTS = 7
  /** The shell of a local arm64 build. The x86_64 one CI saves is measured in the first run. */
  const SHELL_BYTES = 43_701_081
  const entries = read('scripts/ci/fixtures/actions-cache-main-2026-12-29.tsv')
    .trim()
    .split('\n')
    .map((line) => {
      const [id, ref, key, bytes, created] = line.split('\t')
      return {
        id: Number(id),
        ref,
        key,
        bytes: Number(bytes),
        created: Date.parse(created),
      }
    })
  const total = (list) => list.reduce((sum, entry) => sum + entry.bytes, 0)
  /** What the newest entry of each family replaced: two Gradle homes, their parts, one browser set. */
  const SUPERSEDED = new Map([
    [
      11697861524,
      'gradle-dependencies-v1- of the Robolectric writer, replaced by 12853429394',
    ],
    [
      11697859677,
      'gradle-groovy-dsl-v1- of the Robolectric writer, replaced by 12853429022',
    ],
    [
      11697859629,
      'gradle-instrumented-jars-v1- of the same writer, replaced by 12853428964',
    ],
    [11697866505, 'gradle-home-v1 of the Robolectric writer, replaced by 12853431436'],
    [
      12818067159,
      'gradle-instrumented-jars-v1- of the release writer, replaced by 12867222740',
    ],
    [12818067314, 'gradle-groovy-dsl-v1- of the release writer, replaced by 12867222798'],
    [12818068243, 'gradle-home-v1 of the release writer, replaced by 12867224307'],
    [12795292635, 'playwright- of an earlier lockfile, replaced by 12953119649'],
  ])

  test('the family is PR-saved, produced by the standalone app script', () => {
    const found = classifyKey('cc68-release-shell-android-v1-abc')
    assert.equal(found.kind, 'pr-saved')
    assert.equal(found.family.prefix, 'cc68-release-shell-android-')
    const savers = recordsWith().filter(
      (record) => record.key === found.family.prefix && record.saves
    )
    assert.deepEqual(
      savers.map((record) => record.file),
      ['.github/actions/standalone-app/action.yml']
    )
  })

  test('every listed entry is on main and belongs to a listed family', () => {
    assert.equal(entries.length, 44)
    assert.deepEqual(
      entries.filter(
        (entry) => entry.ref !== 'refs/heads/main' || !classifyKey(entry.key)
      ),
      []
    )
  })

  test('each superseded entry is older than the entry that replaced it', () => {
    for (const [id, reason] of SUPERSEDED) {
      const old = entries.find((entry) => entry.id === id)
      const next = entries.find((entry) => entry.id === Number(/\d+$/.exec(reason)[0]))
      assert.ok(old && next, `${id} and its successor are listed`)
      assert.ok(!SUPERSEDED.has(next.id), `${next.id} stays`)
      assert.ok(old.created < next.created, `${id} is older than ${next.id}`)
      assert.equal(classifyKey(old.key).family, classifyKey(next.key).family)
    }
  })

  test('main plus seven pull requests fits once the superseded entries are gone', () => {
    const shells = SHELL_BYTES * (1 + PULL_REQUESTS)
    assert.ok(total(entries) + shells > BUDGET, 'the listing alone is over the budget')
    const kept = entries.filter((entry) => !SUPERSEDED.has(entry.id))
    const planned = total(kept) + shells
    assert.ok(planned <= BUDGET, `${(planned / 1e9).toFixed(2)} GB`)
  })
})
