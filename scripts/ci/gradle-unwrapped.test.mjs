// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// Story CC-8.15 (carry item 4 from PR 347): every Gradle run in CI goes through
// scripts/ci/gradle-resolution-retry.mjs, whose retries put Google's Maven Central mirror first.
// PR 347 head e8be95a47 lost the text layout job (143528037371) to a Maven Central 429 for
// robolectric 4.16.1 because that workflow called Gradle bare, so the mirror retry never ran.
//
// The search is plain text over the files CI runs: workflow and composite action `run:` blocks,
// shell and Node scripts under scripts/, and package.json scripts. A Gradle launcher (`gradle`,
// `gradlew`, `./gradlew`, a path ending in `/gradlew`) at a shell command position, or as a quoted
// string in a Node script, is wrapped only when the retry command comes right before it. Anything
// else fails until it is wrapped or reviewed into ALLOWLIST with a reason.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const RETRY = 'scripts/ci/gradle-resolution-retry.mjs'

/**
 * Reviewed Gradle calls that do not go through the retry, keyed by `file` then the call as the
 * inventory prints it. Each entry must still match, so the list stays exact.
 */
const ALLOWLIST = {
  [RETRY]: {
    "if (!['gradlew', 'gradle'].includes(launcher)) return command":
      'the retry itself: it recognises the launcher it was handed',
  },
  'scripts/ci/stop-gradle-daemons.sh': {
    '(cd "$project" && ./gradlew --stop)': '--stop resolves no dependency',
  },
  'scripts/ci/fetch-gradle-wrapper.sh': {
    './gradlew --version 2>&1 | tee "$fetch_log"':
      'downloads only the wrapper distribution, inside its own transient-error retry loop',
  },
  'scripts/ci/node-test-gate.mjs': {
    "probe: 'apps/mobile/android/gradlew',":
      'a file-existence probe for the generated Android project; nothing runs it',
    "command: 'gradle',":
      'the name a local run looks up with command -v; nothing runs it',
    "const CHECKOUT_SKIPS = ['prebuild', 'packages', 'runtime', 'gradle']":
      'names of missing setup a checkout run may skip; nothing runs it',
  },
  'apps/mobile/package.json': {
    'scripts.test:accessibility-focus:android':
      'a local developer command; no workflow or CI script runs it (asserted below)',
  },
}

const tracked = () =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repository,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)

// A launcher at a shell command position: line start, after a control operator or `(`, or after a
// keyword that runs the next word. `~/.gradle` and `gradle.properties` are not launchers.
// A launcher word anywhere on a shell line: after a wrapper (`timeout 300`, `env`, `VAR=val`,
// `if`, `!`, `sudo`), quoted (`"$project/gradlew"`) or bare. `~/.gradle`, `gradle.properties` and
// `gradle-resolution-retry.mjs` are not launchers (8.15-review.md H4.1).
const SHELL_LAUNCHER =
  /(?<=^|[\s;&|(!=])["']?((?:[^\s;&|()"']*\/)?gradlew?)["']?(?=$|[\s;&|)])/g
const SHELL_WRAPPED = /gradle-resolution-retry\.mjs["']?\s+--\s+["']?$/

// A quoted launcher in a Node script: './gradlew', 'gradlew', 'gradle', or a path ending in
// /gradlew. Wrapped when the argument list before it is the retry script and '--'.
// A string literal (one line) and, inside it, a launcher word: './gradlew', a path ending in
// /gradlew, or gradle/gradlew as a word of a command string ('gradle -p app test').
const NODE_STRING = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g
// The launcher opens the command string, follows a shell operator, or ends a path: prose such as
// 'the resolved gradle properties' is no call.
const LAUNCHER_WORD = /(?:^|[;&|]\s*|\/)gradlew?(?=\s|$)/
const STRING_WRAPPED = /gradle-resolution-retry\.mjs['"]?\s+--\s+\S*gradlew?(?:\s|$)/
const NODE_WRAPPED =
  /(?:RESOLUTION_RETRY|gradle-resolution-retry\.mjs['"`]?)[^,\n]*,\s*['"`]--['"`]\s*,\s*(?:path\.join\([^)]*?)?$/

/** Shell text with `\` continuations joined and comment lines dropped, one logical line each. */
function shellLines(text) {
  const out = []
  let pending = ''
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!pending && (line === '' || line.startsWith('#'))) continue
    if (line.endsWith('\\')) {
      pending += `${line.slice(0, -1).trim()} `
      continue
    }
    out.push(`${pending}${line}`)
    pending = ''
  }
  if (pending) out.push(pending.trim())
  return out
}

function shellHits(text) {
  const hits = []
  for (const line of shellLines(text)) {
    // A quoted string with spaces is an argument or a message (`echo "after gradlew --stop"`),
    // unless it is a command a shell runs (`bash -c "gradle ..."`).
    const words = line.replace(/(?<!-c\s)(["'])[^"']*\s[^"']*\1/g, '""')
    for (const match of words.matchAll(SHELL_LAUNCHER)) {
      const before = words.slice(0, match.index + match[0].indexOf(match[1]))
      if (!SHELL_WRAPPED.test(before.replace(/["']$/, ''))) hits.push(line)
    }
  }
  return hits
}

/** Node source with comments blanked line by line, so a comment that names gradlew is no call. */
function nodeCode(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n')
}

function nodeHits(text) {
  const code = nodeCode(text)
  const hits = []
  for (const match of code.matchAll(NODE_STRING)) {
    const content = match[2]
    if (!LAUNCHER_WORD.test(content)) continue
    // A command string that runs the launcher through the retry itself.
    if (STRING_WRAPPED.test(content)) continue
    // An argument list whose entries before the launcher are the retry and '--'.
    const before = code
      .slice(Math.max(0, match.index - 400), match.index)
      .replace(/\s+/g, ' ')
    if (NODE_WRAPPED.test(before)) continue
    const lineStart = code.lastIndexOf('\n', match.index) + 1
    const lineEnd = code.indexOf('\n', match.index)
    hits.push(code.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim())
  }
  return hits
}

/** Every `run:` block (and emulator-runner `script:`) in a workflow or composite action. */
function yamlRuns(text) {
  const document = parse(text) ?? {}
  const steps = [
    ...Object.values(document.jobs ?? {}).flatMap((job) => job?.steps ?? []),
    ...(document.runs?.steps ?? []),
  ]
  return steps
    .flatMap((step) => [step?.run, step?.with?.script].filter(Boolean))
    .join('\n')
}

/**
 * Every Gradle call outside the retry, as `file: call`, minus the allowlist; and every allowlist
 * entry that no longer matches.
 *
 * @param {string[]} files
 * @param {(file: string) => string} read
 */
function inventory(files, read) {
  const found = []
  for (const file of files) {
    if (file.includes('node_modules/')) continue
    if (/\.test\.mjs$|\.spec\.(?:mjs|ts)$/.test(file)) continue
    if (/(?:^|\/)package\.json$/.test(file)) {
      for (const [name, body] of Object.entries(JSON.parse(read(file)).scripts ?? {}))
        if (shellHits(String(body)).length) found.push({ file, call: `scripts.${name}` })
      continue
    }
    let calls = []
    if (/^\.github\/(?:workflows\/[^/]+|actions\/[^/]+\/action)\.ya?ml$/.test(file))
      calls = shellHits(yamlRuns(read(file)))
    else if (/^scripts\/.+\.(?:sh|bash)$/.test(file)) calls = shellHits(read(file))
    else if (/^scripts\/.+\.(?:mjs|cjs|js)$/.test(file)) calls = nodeHits(read(file))
    for (const call of calls) found.push({ file, call })
  }
  const matched = new Set()
  const hits = []
  // A workflow whose jobs share steps through YAML anchors repeats the same call; report it once.
  const seen = new Set()
  for (const { file, call } of found) {
    if (seen.has(`${file}\u0000${call}`)) continue
    seen.add(`${file}\u0000${call}`)
    if (ALLOWLIST[file]?.[call] !== undefined) matched.add(`${file}\u0000${call}`)
    else hits.push(`${file}: ${call}`)
  }
  const stale = Object.entries(ALLOWLIST).flatMap(([file, calls]) =>
    Object.keys(calls)
      .filter((call) => !matched.has(`${file}\u0000${call}`))
      .map((call) => `${file}: ${call}`)
  )
  return { hits, stale }
}

/** The repository with `changes` applied (a file set to null is removed). */
function repoWith(changes = {}) {
  const files = [...new Set([...tracked(), ...Object.keys(changes)])].filter(
    (file) => changes[file] !== null
  )
  const read = (file) =>
    file in changes ? changes[file] : readFileSync(path.join(repository, file), 'utf8')
  return inventory(files, read)
}

/** The hits `changes` add to the repository as it stands, so red cases hold before and after the fix. */
const baseline = new Set(repoWith().hits)
const added = (changes) => repoWith(changes).hits.filter((hit) => !baseline.has(hit))

const original = (file) => readFileSync(path.join(repository, file), 'utf8')

describe('every CI Gradle run goes through gradle-resolution-retry.mjs', () => {
  test('no Gradle call outside the retry, except the reviewed allowlist', () => {
    const { hits } = repoWith()
    assert.deepEqual(
      hits,
      [],
      `Gradle calls that skip the mirror retry:\n${hits.join('\n')}`
    )
  })

  test('every allowlist entry still matches, so the list stays exact', () => {
    assert.deepEqual(repoWith().stale, [])
  })

  test('the allowlisted package.json command is run by no workflow or CI script', () => {
    const callers = tracked().filter(
      (file) =>
        /^(?:\.github|scripts)\//.test(file) &&
        !/\.test\.mjs$/.test(file) &&
        original(file).includes('test:accessibility-focus:android')
    )
    assert.deepEqual(callers, [])
  })
})

describe('the guard catches each way a bare Gradle call is written', () => {
  const workflow = '.github/workflows/pr-modal-system-bars.yml'
  const withStep = (run) =>
    original(workflow).replace(
      /\njobs:\n/,
      `\njobs:\n  probe:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n${run
        .split('\n')
        .map((line) => `          ${line}`)
        .join('\n')}\n`
    )

  test('a bare gradle -p line in a workflow fails', () => {
    const hits = added({
      [workflow]: withStep('gradle -p "$project" testDebugUnitTest --console=plain'),
    })
    assert.deepEqual(hits, [
      `${workflow}: gradle -p "$project" testDebugUnitTest --console=plain`,
    ])
  })

  test('a bare ./gradlew after cd && and on a continuation line fails', () => {
    const hits = added({
      [workflow]: withStep(
        'cd apps/mobile/android && ./gradlew \\\n  :app:assembleDebug'
      ),
    })
    assert.deepEqual(hits, [
      `${workflow}: cd apps/mobile/android && ./gradlew :app:assembleDebug`,
    ])
  })

  test('the same call through the retry passes, also split across lines', () => {
    for (const run of [
      'node ../../../scripts/ci/gradle-resolution-retry.mjs -- ./gradlew :app:assembleDebug',
      'node "$here/gradle-resolution-retry.mjs" -- \\\n  ./gradlew --console=plain "$@"',
      'node scripts/ci/gradle-resolution-retry.mjs -- gradle -p "$project" testDebugUnitTest',
    ])
      assert.deepEqual(added({ [workflow]: withStep(run) }), [])
  })

  test('a bare call in a composite action and in a shell script fails', () => {
    const action = '.github/actions/setup-node-env/action.yml'
    const script = 'scripts/ci/probe-gradle.sh'
    const hits = added({
      [action]: `${original(action)}\n    - shell: bash\n      run: ./gradlew :app:test\n`,
      [script]:
        '#!/usr/bin/env bash\nset -eu\n(cd apps/mobile/android && ./gradlew :app:test)\n',
    })
    assert.deepEqual(hits.sort(), [
      `${action}: ./gradlew :app:test`,
      `${script}: (cd apps/mobile/android && ./gradlew :app:test)`,
    ])
  })

  test('a Node spawn of the wrapper or of a path ending in /gradlew fails', () => {
    const script = 'scripts/lib/probe-gradle.mjs'
    const hits = added({
      [script]: [
        "import { spawnSync } from 'node:child_process'",
        "spawnSync('./gradlew', [':app:test'])",
        "run(path.join(root, 'apps/mobile/android/gradlew'), ['-p', dir, ':app:test'])",
      ].join('\n'),
    })
    assert.deepEqual(hits, [
      `${script}: spawnSync('./gradlew', [':app:test'])`,
      `${script}: run(path.join(root, 'apps/mobile/android/gradlew'), ['-p', dir, ':app:test'])`,
    ])
  })

  test('a Node argument list that runs the launcher through the retry passes', () => {
    const script = 'scripts/lib/probe-gradle.mjs'
    const hits = added({
      [script]: [
        'const GRADLE_RESOLUTION_RETRY = "x"',
        'spawnSync(process.execPath, [',
        '  GRADLE_RESOLUTION_RETRY,',
        "  '--',",
        "  './gradlew',",
        "  ':app:test',",
        '])',
      ].join('\n'),
    })
    assert.deepEqual(hits, [])
  })

  test('comments, ~/.gradle and gradle.properties are not calls', () => {
    const hits = added({
      [workflow]: withStep(
        '# ./gradlew :app:test runs later\nmkdir -p ~/.gradle\necho "x" >> gradle.properties'
      ),
      'scripts/lib/probe-gradle.mjs':
        "// spawnSync('./gradlew')\nconst file = 'gradle.properties'\n",
    })
    assert.deepEqual(hits, [])
  })

  test('a package.json script that runs gradlew bare fails', () => {
    const file = 'package.json'
    const json = JSON.parse(original(file))
    json.scripts['probe:gradle'] = 'cd apps/mobile/android && ./gradlew :app:test'
    const hits = added({ [file]: JSON.stringify(json) })
    assert.deepEqual(hits, [`${file}: scripts.probe:gradle`])
  })

  // 8.15-review.md H4.1: each of these ran Gradle bare and passed the first version of this guard.
  test('a launcher behind a wrapper, an env prefix, a condition or quotes fails', () => {
    for (const run of [
      'timeout --kill-after=10 300 ./gradlew :app:testDebugUnitTest',
      'JAVA_HOME=/opt/java ./gradlew :app:testDebugUnitTest',
      'env GRADLE_OPTS=-Xmx2g gradle -p "$project" testDebugUnitTest',
      'if ./gradlew :app:testDebugUnitTest; then echo ok; fi',
      '! gradle -p "$project" testDebugUnitTest',
      '"$project/gradlew" testDebugUnitTest',
      'sudo -E ./gradlew :app:test',
      'bash -c "gradle -p app testDebugUnitTest"',
    ])
      assert.equal(added({ [workflow]: withStep(run) }).length, 1, run)
  })

  test('the same calls through the retry pass', () => {
    for (const run of [
      'timeout 300 node scripts/ci/gradle-resolution-retry.mjs -- ./gradlew :app:test',
      'JAVA_HOME=/opt/java node scripts/ci/gradle-resolution-retry.mjs -- "$project/gradlew" test',
      'if node scripts/ci/gradle-resolution-retry.mjs -- gradle -p "$project" test; then echo ok; fi',
      'echo "Still running after gradlew --stop"',
    ])
      assert.deepEqual(added({ [workflow]: withStep(run) }), [], run)
  })

  test('a Node command string that runs Gradle bare fails; through the retry it passes', () => {
    const script = 'scripts/lib/probe-gradle.mjs'
    assert.deepEqual(
      added({
        [script]: [
          "execSync('./gradlew :app:testDebugUnitTest')",
          "spawnSync('bash', ['-c', 'cd app && gradle -p . testDebugUnitTest'])",
          "const note = 'the resolved gradle properties'",
          "execSync('node scripts/ci/gradle-resolution-retry.mjs -- ./gradlew :app:test')",
        ].join('\n'),
      }),
      [
        `${script}: execSync('./gradlew :app:testDebugUnitTest')`,
        `${script}: spawnSync('bash', ['-c', 'cd app && gradle -p . testDebugUnitTest'])`,
      ]
    )
  })

  test('an allowlisted call that is removed makes its entry stale', () => {
    const file = 'scripts/ci/stop-gradle-daemons.sh'
    const { stale } = repoWith({
      [file]: original(file).replace('(cd "$project" && ./gradlew --stop)', 'true'),
    })
    assert.deepEqual(stale, [`${file}: (cd "$project" && ./gradlew --stop)`])
  })
})

// 8.15-review.md H4.1: a workflow that reaches the retry only through a helper script
// (worklets-staged-gradle.mjs, accessibility-focus-device-tests.sh, share-card-android.sh) needs
// the same path filters as one that names it.
/** Every script under scripts/ that runs the retry itself or through scripts it calls or imports. */
function scriptsReachingRetry() {
  const scripts = tracked().filter(
    (file) =>
      /^scripts\/.+\.(?:mjs|cjs|js|sh)$/.test(file) &&
      !/\.test\.mjs$|\.spec\.mjs$/.test(file) &&
      !file.includes('/fixtures/')
  )
  const code = new Map(
    scripts.map((file) => {
      const text = original(file)
      return [
        file,
        file.endsWith('.sh')
          ? text
              .split('\n')
              .filter((line) => !line.trim().startsWith('#'))
              .join('\n')
          : nodeCode(text),
      ]
    })
  )
  const reaching = new Set(
    scripts.filter((file) =>
      /gradle-resolution-retry\.mjs|RESOLUTION_RETRY/.test(code.get(file))
    )
  )
  let grew = true
  while (grew) {
    grew = false
    for (const file of scripts) {
      if (reaching.has(file)) continue
      const text = code.get(file)
      if ([...reaching].some((target) => text.includes(path.posix.basename(target)))) {
        reaching.add(file)
        grew = true
      }
    }
  }
  return reaching
}

describe('each workflow that runs Gradle rebuilds when the retry changes', () => {
  const RETRY_FILES = [
    RETRY,
    'scripts/lib/transient-resolution-retry.cjs',
    'scripts/ci/gradle/**',
  ]
  const reaching = [...scriptsReachingRetry()].filter((file) => file !== RETRY)
  const workflows = tracked().filter((file) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)
  )

  test('the helper scripts that reach the retry are found', () => {
    for (const helper of [
      'scripts/ci/worklets-staged-gradle.mjs',
      'scripts/ci/accessibility-focus-device-tests.sh',
      'scripts/lib/story69-share-sheet.mjs',
      'scripts/lib/story68-native-build.mjs',
    ])
      assert.ok(reaching.includes(helper), `${helper} reaches the retry`)
  })

  for (const file of workflows) {
    const runs = yamlRuns(original(file))
    const via = runs.includes('gradle-resolution-retry.mjs')
      ? 'the retry'
      : reaching.find((helper) => runs.includes(path.posix.basename(helper)))
    if (!via) continue
    const document = parse(original(file))
    for (const event of ['pull_request', 'push']) {
      const paths = document.on?.[event]?.paths
      if (!paths) continue
      test(`${file} ${event} paths (runs Gradle through ${via})`, () => {
        const missing = RETRY_FILES.filter((wanted) => !paths.includes(wanted))
        assert.deepEqual(
          missing,
          [],
          `${file} on.${event}.paths lacks ${missing.join(', ')}`
        )
      })
    }
  }
})
