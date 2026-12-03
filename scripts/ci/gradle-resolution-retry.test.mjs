// Learning path Step 58: Production status and nightly health.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-58-production-status-and-nightly-health
// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { describe } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  GRADLE_RETRY_DELAYS_MS,
  parseArgs,
  MAVEN_CENTRAL_MIRROR_INIT_SCRIPT,
  gradleAttempt,
  runGradleWithResolutionRetry,
} from './gradle-resolution-retry.mjs'
import { EXPECTED_TESTS, NEED_OS_REPORT } from './check-accessibility-focus-results.mjs'
import {
  RESOLUTION_RETRY_DELAYS_MS,
  missingArtifactFailure,
  runWithResolutionRetry,
  transientResolutionFailure,
} from '../lib/transient-resolution-retry.cjs'

const cli = fileURLToPath(new URL('./gradle-resolution-retry.mjs', import.meta.url))

// The lines run 43767969866 printed, and a real test failure for contrast.
const RATE_LIMITED =
  "Could not GET 'https://repo.maven.apache.org/maven2/com/google/code/gson/gson/2.9.1/gson-2.9.1.pom'. Received status code 429 from server: Too Many Requests"
const TEST_FAILED =
  'ModalSystemBarsTest > appliesLightBarsOnApi33 FAILED\n    java.lang.AssertionError at ModalSystemBarsTest.kt:61'
// Gradle's closing lines when the test task fails.
const TEST_TASK_FAILED = [
  '> Task :modal-system-bars:testDebugUnitTest FAILED',
  '* What went wrong:',
  "Execution failed for task ':modal-system-bars:testDebugUnitTest'.",
  '> There were failing tests. See the report at: file:///build/reports/tests/index.html',
  'BUILD FAILED in 41s',
].join('\n')
// Robolectric's own runtime download, which fails inside the test task.
const ROBOLECTRIC_RATE_LIMITED =
  'java.io.IOException: Server returned HTTP response code: 429 for URL: https://repo1.maven.org/maven2/org/robolectric/android-all-instrumented/13-robolectric-9030017-i6/android-all-instrumented-13-robolectric-9030017-i6.jar'

/**
 * A stand-in for Gradle: attempt N plays outcomes[N - 1] ('rate-limit', 'test-failure' or
 * 'pass'), printing to stderr, and records each attempt in a counter file.
 */
function fakeGradle(t, outcomes) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gradle-retry-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const counter = path.join(directory, 'attempts')
  const script = path.join(directory, 'gradle.cjs')
  fs.writeFileSync(
    script,
    `const fs = require('node:fs')
const counter = ${JSON.stringify(counter)}
const attempt = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0) + 1
fs.writeFileSync(counter, String(attempt))
const outcome = ${JSON.stringify(outcomes)}[attempt - 1]
if (outcome === 'pass') { console.log('BUILD SUCCESSFUL'); process.exit(0) }
console.error(outcome === 'rate-limit' ? ${JSON.stringify(RATE_LIMITED)} : ${JSON.stringify(TEST_FAILED)})
console.error('BUILD FAILED')
process.exit(outcome === 'rate-limit' ? 1 : 3)
`
  )
  return {
    command: ['--', process.execPath, script],
    attempts: () => Number(fs.readFileSync(counter, 'utf8')),
  }
}

// PR 347 run 46890081060's rerun: Maven Central answered 429 on every attempt, and the retry
// only reached the mirror after a not-found. Every retry now asks the mirror first; only a miss
// adds --refresh-dependencies.
test('every retry routes a Gradle run through the mirror; only a miss refreshes', () => {
  const gradlew = ['./gradlew', ':m:testDebugUnitTest']
  assert.deepEqual(gradleAttempt(gradlew), gradlew)
  assert.deepEqual(gradleAttempt(gradlew, { retry: true }), [
    ...gradlew,
    '--init-script',
    MAVEN_CENTRAL_MIRROR_INIT_SCRIPT,
  ])
  assert.deepEqual(gradleAttempt(gradlew, { refreshDependencies: true, retry: true }), [
    ...gradlew,
    '--refresh-dependencies',
    '--init-script',
    MAVEN_CENTRAL_MIRROR_INIT_SCRIPT,
  ])
  assert.deepEqual(gradleAttempt(['npx', 'expo'], { retry: true }), ['npx', 'expo'])
  const init = fs.readFileSync(MAVEN_CENTRAL_MIRROR_INIT_SCRIPT, 'utf8')
  assert.match(init, /repositories\.addFirst\(repository\)/)
  assert.doesNotMatch(init, /mirrorFirst\(settings\.pluginManagement\.repositories\)/)
  for (const list of [
    'settings.dependencyResolutionManagement.repositories',
    'buildscript.repositories',
  ])
    assert.ok(init.includes(`mirrorFirst(${list})`), list)
})

test('the command comes after --, with nothing before it', () => {
  assert.deepEqual(parseArgs(['--', './gradlew', ':m:test', '--console=plain']), [
    './gradlew',
    ':m:test',
    '--console=plain',
  ])
  for (const argv of [[], ['--'], ['./gradlew'], ['--project', 'x', '--', './gradlew']])
    assert.throws(() => parseArgs(argv), /Usage: gradle-resolution-retry\.mjs/)
})

test('a rate-limited Gradle run is retried, each retry logged, until it passes', (t) => {
  const gradle = fakeGradle(t, ['rate-limit', 'rate-limit', 'rate-limit', 'pass'])
  const waits = []
  const logs = []
  const status = runGradleWithResolutionRetry(gradle.command, {
    wait: (ms) => waits.push(ms),
    log: (message) => logs.push(message),
  })
  assert.equal(status, 0)
  assert.equal(gradle.attempts(), 4)
  // Story 8.8 PR 344 run 46845171663: a 429 window outlasted 20 s + 40 s.
  assert.deepEqual(waits, [30000, 60000, 120000])
  assert.deepEqual(logs, [
    'Attempt 1/4 hit a transient download error (status code 429); retrying in 30 s.',
    'Attempt 2/4 hit a transient download error (status code 429); retrying in 60 s.',
    'Attempt 3/4 hit a transient download error (status code 429); retrying in 120 s.',
  ])
})

test('a failing test fails at once, with its own exit status and no retry', (t) => {
  const gradle = fakeGradle(t, ['test-failure', 'pass'])
  const logs = []
  const status = runGradleWithResolutionRetry(gradle.command, {
    wait: () => assert.fail('a real failure must not wait'),
    log: (message) => logs.push(message),
  })
  assert.equal(status, 3)
  assert.equal(gradle.attempts(), 1)
  assert.deepEqual(logs, [])
})

test('the attempts are bounded: a rate limit that outlasts them fails the step', (t) => {
  const gradle = fakeGradle(t, [
    'rate-limit',
    'rate-limit',
    'rate-limit',
    'rate-limit',
    'pass',
  ])
  const logs = []
  const status = runGradleWithResolutionRetry(gradle.command, {
    wait: () => undefined,
    log: (message) => logs.push(message),
  })
  assert.equal(status, 1)
  assert.equal(gradle.attempts(), 4)
  assert.equal(logs.length, 4)
  assert.match(logs[3], /^Attempt 4\/4 hit a transient download error .*; giving up\.$/)
})

test('the CLI streams the command output and exits with its status', (t) => {
  const passing = fakeGradle(t, ['pass'])
  const passed = spawnSync(process.execPath, [cli, ...passing.command], {
    encoding: 'utf8',
  })
  assert.equal(passed.status, 0, passed.stderr)
  assert.match(passed.stdout, /BUILD SUCCESSFUL/)
  assert.doesNotMatch(passed.stdout, /::warning::/)

  // Gradle's stderr reaches the step log through the same stream the retry reads.
  const failing = fakeGradle(t, ['test-failure'])
  const failed = spawnSync(process.execPath, [cli, ...failing.command], {
    encoding: 'utf8',
  })
  assert.equal(failed.status, 3)
  assert.match(failed.stdout, /AssertionError at ModalSystemBarsTest\.kt:61/)
  assert.equal(failing.attempts(), 1)

  const usage = spawnSync(process.execPath, [cli], { encoding: 'utf8' })
  assert.equal(usage.status, 2)
  assert.match(usage.stderr, /Usage: gradle-resolution-retry\.mjs -- <command>/)
})

test('the retry waits are frozen, so no caller can change the attempt bound', () => {
  assert.ok(Object.isFrozen(RESOLUTION_RETRY_DELAYS_MS))
  assert.deepEqual(RESOLUTION_RETRY_DELAYS_MS, [20000, 40000])
  assert.throws(() => RESOLUTION_RETRY_DELAYS_MS.push(60000), TypeError)
})

test('a real 429 resolution failure still retries', () => {
  const resolution = [
    '> Could not resolve com.google.code.gson:gson:2.9.1.',
    `   > ${RATE_LIMITED}`,
    'BUILD FAILED in 12s',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: resolution }),
    'status code 429'
  )
})

test('a signal-killed run is not retried, even after printing a transient error', () => {
  const killed = { status: null, signal: 'SIGTERM', stdout: RATE_LIMITED, stderr: '' }
  assert.equal(transientResolutionFailure(killed), undefined)
  let runs = 0
  const result = runWithResolutionRetry(
    () => {
      runs += 1
      return killed
    },
    { wait: () => assert.fail('a killed run must not wait'), log: () => undefined }
  )
  assert.equal(result, killed)
  assert.equal(runs, 1)
})

test('a failing test is not retried when its output only mentions a timeout or a 429', () => {
  for (const noise of [
    'java.net.SocketTimeoutException: Read timed out',
    'expected status code 429 but was 200',
    'Too Many Requests',
  ])
    for (const failure of [
      `${TEST_FAILED}\n    ${noise}`,
      `${noise}\n${TEST_TASK_FAILED}`,
    ])
      assert.equal(
        transientResolutionFailure({ status: 1, signal: null, stdout: failure }),
        undefined,
        failure
      )
})

test('a failing test whose failure is a rate-limited artifact download still retries', () => {
  // Robolectric fetches its runtime inside the test JVM, so its exception sits in the case's
  // output; Gradle's own download failure sits in its failure report.
  const robolectric = `${TEST_FAILED}\n    ${ROBOLECTRIC_RATE_LIMITED}\n${TEST_TASK_FAILED}`
  const gradleReport = [
    TEST_FAILED,
    'FAILURE: Build failed with an exception.',
    '* What went wrong:',
    "Execution failed for task ':modal-system-bars:testDebugUnitTest'.",
    "> Could not resolve all files for configuration ':modal-system-bars:debugUnitTestRuntimeClasspath'.",
    '   > Could not resolve com.google.code.gson:gson:2.9.1.',
    `      > ${RATE_LIMITED}`,
    '* Try:',
    'BUILD FAILED in 41s',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: robolectric }),
    'HTTP response code: 429'
  )
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: gradleReport }),
    'status code 429'
  )
  // A download nested under a cause that is not itself a download (an artifact transform) is
  // still Gradle's: it sits in the column-0 tree.
  const transform = [
    TEST_FAILED,
    '* What went wrong:',
    "Execution failed for task ':modal-system-bars:testDebugUnitTest'.",
    '> Failed to transform core-1.13.1.aar (androidx.core:core:1.13.1) to match attributes {artifactType=android-classes-jar}.',
    '   > Could not download core-1.13.1.aar (androidx.core:core:1.13.1)',
    "      > Could not GET 'https://dl.google.com/dl/android/maven2/androidx/core/core/1.13.1/core-1.13.1.aar'.",
    '         > Read timed out',
    'BUILD FAILED in 41s',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: transform }),
    'Read timed out'
  )
})

// Codex review 7 of PR 256: Gradle indents a test's own output under its case line, so a
// multiline assertion message or fixture diff that prints whole download lines, a nested `>`
// tree included, is the test's text, not Gradle's. Before this, any line that started with
// `Could not GET` after optional spaces counted, and these retried.
test('a failing test is not retried by download lines its own multiline output prints', () => {
  for (const printed of [
    [`    ${RATE_LIMITED}`],
    [
      "    > Could not GET 'https://repo.maven.apache.org/maven2/com/example/fixture/1.0/fixture-1.0.pom'.",
      '       > Read timed out',
    ],
    [
      '    java.io.IOException: Server returned HTTP response code: 429 for URL: https://example.test/fixture.json',
    ],
  ]) {
    const output = [
      'ArtifactFixtureTest > printsTheFixtureLog FAILED',
      '    org.opentest4j.AssertionFailedError: expected the log to read:',
      ...printed,
      '    but it was empty',
      TEST_TASK_FAILED,
    ].join('\n')
    assert.equal(
      transientResolutionFailure({ status: 1, signal: null, stdout: output }),
      undefined,
      output
    )
  }
  // A `> Task` header is not a cause, so a test's standard output printed under it is not
  // Gradle's either.
  const underHeader = [
    '> Task :modal-system-bars:testDebugUnitTest',
    "    > Could not GET 'https://repo.maven.apache.org/maven2/com/example/fixture/1.0/fixture-1.0.pom'.",
    '       > Read timed out',
    TEST_FAILED,
    TEST_TASK_FAILED,
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: underHeader }),
    undefined
  )
})

test('a test task that failed resolving before its tests ran retries on a nested transient cause', () => {
  // The old classifier read the task's FAILED line as a failing test and needed the transient
  // word on the download's own line, so this failed on the first attempt.
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: UTP_READ_TIMED_OUT }),
    'Read timed out'
  )
})

// Story CC-8.15, PR 348 f80616e3e (Text layout records, job 143674910969): Maven Central answered
// 429 for robolectric 4.16.1 and kotlinx-coroutines, Gradle printed each unresolved module with a
// `Required by:` block, and the classifier closed the cause tree at the first one, so the run
// failed on its first attempt without the mirror retry. The output below is that run's, trimmed.
const REQUIRED_BY_429 = [
  '> Task :generateDebugRFile',
  '> Task :checkDebugUnitTestAarMetadata FAILED',
  '',
  'FAILURE: Build failed with an exception.',
  '',
  '* What went wrong:',
  "Execution failed for task ':checkDebugUnitTestAarMetadata'.",
  "> Could not resolve all files for configuration ':debugUnitTestRuntimeClasspath'.",
  '   > Could not resolve org.robolectric:robolectric:4.16.1.',
  '     Required by:',
  '         root project :',
  '      > Could not resolve org.robolectric:robolectric:4.16.1.',
  "         > Could not get resource 'https://repo.maven.apache.org/maven2/org/robolectric/robolectric/4.16.1/robolectric-4.16.1.pom'.",
  "            > Could not GET 'https://repo.maven.apache.org/maven2/org/robolectric/robolectric/4.16.1/robolectric-4.16.1.pom'. Received status code 429 from server: Too Many Requests",
  '   > Could not resolve org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm:1.7.1.',
  '     Required by:',
  '         root project : > androidx.test:core:1.6.1',
  '      > Could not resolve org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm:1.7.1.',
  "         > Could not GET 'https://repo.maven.apache.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.7.1/kotlinx-coroutines-core-jvm-1.7.1.pom'. Received status code 429 from server: Too Many Requests",
  '',
  '* Try:',
  '> Run with --stacktrace option to get the stack trace.',
  '',
  'BUILD FAILED in 41s',
].join('\n')

test('a 429 under a Required by block in the cause tree retries', () => {
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: REQUIRED_BY_429 }),
    'status code 429'
  )
})

test('a failed case whose own output carries an indented Required by block and a 429 still runs once', () => {
  const quoted = [
    'TextLayoutWireTest > rejectsRateLimitedFixture FAILED',
    '    java.lang.AssertionError: expected the fixture to say',
    '     Required by:',
    "      > Could not GET 'https://repo.maven.apache.org/x.pom'. Received status code 429 from server",
    '',
    '1 test completed, 1 failed',
    '> Task :testDebugUnitTest FAILED',
    'There were failing tests. See the report at: file:///tmp/index.html',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: quoted }),
    undefined
  )
})

// Codex review 6: with a failed case in the output, a download failure counts only as Gradle or
// Robolectric prints it, never quoted inside an assertion's message.
test('a failing test is not retried by an assertion that quotes a rate-limited download', () => {
  const quoted = [
    'ArtifactFixtureTest > reportsRateLimit FAILED',
    `    java.lang.AssertionError: expected the fixture "${RATE_LIMITED}" to be reported`,
    TEST_TASK_FAILED,
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: quoted }),
    undefined
  )
})

test('a failing test retries on a real download whose transient cause is nested under it', () => {
  // The cause sits only on the nested line, so this retries only through nested-cause reading.
  const nested = [
    TEST_FAILED,
    '> Could not resolve org.robolectric:android-all-instrumented:13-robolectric-9030017-i6.',
    "   > Could not GET 'https://repo1.maven.org/maven2/org/robolectric/android-all-instrumented/13-robolectric-9030017-i6/android-all-instrumented-13-robolectric-9030017-i6.pom'.",
    '      > Read timed out',
    TEST_TASK_FAILED,
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: nested }),
    'Read timed out'
  )
})

test('a crashed test task is not retried when its timeout sits under no failed download', () => {
  // The test JVM died (exit 137) and a test's own output named a timeout. No artifact download
  // failed, so a rerun would only turn a crash that passes the second time green.
  const crashed = [
    '> Task :app:testDebugUnitTest FAILED',
    "Process 'Gradle Test Executor 1' finished with non-zero exit value 137",
    'java.net.SocketTimeoutException: Read timed out',
    'FAILURE: Build failed with an exception.',
    '* What went wrong:',
    "Execution failed for task ':app:testDebugUnitTest'.",
    'BUILD FAILED in 1m 3s',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: crashed }),
    undefined
  )
})

// Learning path Step 119 (Story 6.15c, PR 350 run 46983005357): Gradle's short test format prints
// Robolectric's runtime fetch as the fetcher's AssertionError with an IOException among its causes,
// without the URL or the status. That pair is a download; anything else is a test failure.
describe("Robolectric's runtime fetch in Gradle's short test format", () => {
  const fetchFailed = (causes) =>
    [
      'AccessibilityFocusObserverTest > classMethod FAILED',
      '    java.lang.AssertionError at MavenArtifactFetcher.java:129',
      ...causes,
      TEST_TASK_FAILED,
    ].join('\n')
  const classify = (stdout) =>
    transientResolutionFailure({ status: 1, signal: null, stdout })

  test('the fetcher failing on an IOException retries', () => {
    assert.equal(
      classify(
        fetchFailed([
          '        Caused by: java.util.concurrent.ExecutionException at AbstractFuture.java:292',
          '            Caused by: java.io.IOException at HttpURLConnection.java:2059',
        ])
      ),
      'Robolectric runtime fetch IOException'
    )
  })

  test('the fetcher failing on any other cause does not retry', () => {
    assert.equal(
      classify(
        fetchFailed([
          '        Caused by: java.lang.IllegalStateException at MavenArtifactFetcher.java:140',
        ])
      ),
      undefined
    )
  })

  test('a plain test assertion does not retry, even with an IOException beside it', () => {
    assert.equal(classify(`${TEST_FAILED}\n${TEST_TASK_FAILED}`), undefined)
    // The IOException belongs to another case, not to a fetcher failure.
    assert.equal(
      classify(
        [
          TEST_FAILED,
          '        Caused by: java.io.IOException at HttpURLConnection.java:2059',
          TEST_TASK_FAILED,
        ].join('\n')
      ),
      undefined
    )
  })

  test('an IOException after the fetcher, but not nested under it, does not retry', () => {
    assert.equal(
      classify(
        [
          'AccessibilityFocusObserverTest > classMethod FAILED',
          '    java.lang.AssertionError at MavenArtifactFetcher.java:129',
          'OtherTest > reads FAILED',
          '    Caused by: java.io.IOException at HttpURLConnection.java:2059',
          TEST_TASK_FAILED,
        ].join('\n')
      ),
      undefined
    )
  })
})

test('a failing test is not retried by a transient word beside, not under, a failed download', () => {
  // A case's own output: the timeout is not a nested cause of the download line above it.
  const assertion = [
    'AccessibilityFocusTalkBackTest > reportsFocus[emulator-5554] FAILED',
    "    java.lang.AssertionError: Could not GET 'https://example.test/fixture.json' in the stub",
    '    Read timed out',
    '> There were failing tests. See the report.',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: assertion }),
    undefined
  )
  // A failed download whose nested cause is not transient (a 404) retries nothing either.
  const missing = [
    '> Could not resolve com.example:absent:1.0.0.',
    "   > Could not GET 'https://repo.maven.apache.org/maven2/com/example/absent/1.0.0/absent-1.0.0.pom'.",
    '      > Received status code 404 from server: Not Found',
    'BUILD FAILED in 4s',
  ].join('\n')
  assert.equal(
    transientResolutionFailure({ status: 1, signal: null, stdout: missing }),
    undefined
  )
})

// PR 256 dispatch 44523800625, Android app build: Maven Central answered "not found" for two
// artifacts it serves, after their modules' metadata had resolved; the same restored Gradle cache
// built green on the PR run 22 minutes earlier. Gradle 8.14.3 keeps a missing-artifact result for
// 24 h (DefaultCachePolicy), so the retry asks Gradle to re-check (--refresh-dependencies)
// instead of rerunning into its own cached miss.
const MISSING_ARTIFACT = [
  '> Task :accessibility-focus:checkDebugAndroidTestDuplicateClasses FAILED',
  'FAILURE: Build failed with an exception.',
  '* What went wrong:',
  "Execution failed for task ':accessibility-focus:checkDebugAndroidTestDuplicateClasses'.",
  "> Could not resolve all files for configuration ':accessibility-focus:debugAndroidTestRuntimeClasspath'.",
  '   > Failed to transform junit-4.13.2.jar (junit:junit:4.13.2) to match attributes {artifactType=enumerated-runtime-classes}.',
  '      > Could not find junit-4.13.2.jar (junit:junit:4.13.2).',
  '        Searched in the following locations:',
  '            https://repo.maven.apache.org/maven2/junit/junit/4.13.2/junit-4.13.2.jar',
  '   > Failed to transform hamcrest-core-1.3.jar (org.hamcrest:hamcrest-core:1.3) to match attributes {artifactType=enumerated-runtime-classes}.',
  '      > Could not find hamcrest-core-1.3.jar (org.hamcrest:hamcrest-core:1.3).',
  'BUILD FAILED in 6m 30s',
].join('\n')

describe('an artifact the repository did not serve for a resolved module', () => {
  test('retries and asks Gradle to re-check its cached missing result', () => {
    const result = { status: 1, signal: null, stdout: MISSING_ARTIFACT }
    assert.equal(
      transientResolutionFailure(result),
      'Could not find junit-4.13.2.jar (junit:junit:4.13.2)'
    )
    assert.equal(missingArtifactFailure(result), true)
  })

  // PR 342 run 46797169465: the modal system bars module failed in 17 s on a gson version Maven
  // Central serves; the same job passed on the branch's two previous heads.
  const MISSING_MODULE = [
    '* Where:',
    "Settings file '/home/runner/work/couture-cast/couture-cast/apps/mobile/android/settings.gradle' line: 21",
    '* What went wrong:',
    "Error resolving plugin [id: 'com.facebook.react.settings']",
    "> Could not resolve all artifacts for configuration 'classpath'.",
    '   > Could not find com.google.code.gson:gson:2.9.1.',
    '     Searched in the following locations:',
    '       - https://repo.maven.apache.org/maven2/com/google/code/gson/gson/2.9.1/gson-2.9.1.pom',
    '       - https://dl.google.com/dl/android/maven2/com/google/code/gson/gson/2.9.1/gson-2.9.1.pom',
    'BUILD FAILED in 17s',
  ].join('\n')

  test('a module miss with its searched locations retries with a refresh', () => {
    const result = { status: 1, signal: null, stdout: MISSING_MODULE }
    assert.equal(
      transientResolutionFailure(result),
      'Could not find com.google.code.gson:gson:2.9.1'
    )
    assert.equal(missingArtifactFailure(result), true)
  })

  test('a Gradle plugin marker miss before Robolectric retries with a refresh', () => {
    // PR 354, job 144663573313. Gradle 9.4.1 prints this outside a dependency cause tree.
    const plugin = 'org.gradle.toolchains.foojay-resolver-convention'
    const failure = {
      status: 1,
      signal: null,
      stdout: [
        '* What went wrong:',
        `Plugin [id: '${plugin}', version: '1.0.0'] was not found in any of the following sources:`,
        '',
        "- Gradle Core Plugins (plugin is not in 'org.gradle' namespace)",
        '- Included Builds (No included builds contain this plugin)',
        `- Plugin Repositories (could not resolve plugin artifact '${plugin}:${plugin}.gradle.plugin:1.0.0')`,
        '  Searched in the following repositories:',
        '    MavenRepo',
        '    Google',
        '    Gradle Central Plugin Repository',
      ].join('\n'),
    }
    assert.equal(
      transientResolutionFailure({
        ...failure,
        stdout: failure.stdout.replace('  Searched in the following repositories:', ''),
      }),
      undefined
    )

    const success = { status: 0 }
    const attempts = []
    const result = runWithResolutionRetry(
      (options) => {
        attempts.push(options)
        return attempts.length === 1 ? failure : success
      },
      { wait: () => undefined, log: () => undefined }
    )
    assert.equal(result, success)
    assert.deepEqual(attempts, [
      { refreshDependencies: false, retry: false },
      { refreshDependencies: true, retry: true },
    ])
  })

  test('a version that does not exist still fails once the bounded retries run out', () => {
    const missingVersion = {
      status: 1,
      signal: null,
      stdout: MISSING_MODULE.replace(/2\.9\.1/g, '9.99'),
    }
    const calls = []
    const waits = []
    const logs = []
    const result = runWithResolutionRetry(
      (options) => {
        calls.push(options)
        return missingVersion
      },
      { wait: (ms) => waits.push(ms), log: (message) => logs.push(message) }
    )
    assert.equal(result, missingVersion)
    assert.deepEqual(waits, [20000, 40000])
    assert.deepEqual(
      calls.map((options) => options?.refreshDependencies ?? false),
      [false, true, true]
    )
    assert.ok(
      logs.filter((message) => message.includes('com.google.code.gson:gson:9.99'))
        .length >= 2,
      logs.join('\n')
    )
  })

  test("a module miss without Gradle's searched-locations line, or outside its cause tree, fails at once", () => {
    const bare = [
      '* What went wrong:',
      "> Could not resolve all files for configuration ':app:debugRuntimeClasspath'.",
      '   > Could not find junit:junit:9.99.',
      'BUILD FAILED in 9s',
    ].join('\n')
    const quoted = [
      'FixtureTest > reportsMissingModule FAILED',
      '    java.lang.AssertionError: expected',
      '      > Could not find junit:junit:9.99.',
      '        Searched in the following locations:',
      TEST_TASK_FAILED,
    ].join('\n')
    const quotedInTree = (coordinate) =>
      [
        '* What went wrong:',
        "> Could not resolve all files for configuration ':app:debugRuntimeClasspath'.",
        `   > Could not find ${coordinate}.`,
        '     Searched in the following locations:',
        '       - https://repo.maven.apache.org/maven2/junit/junit/9.99/junit-9.99.pom',
        'BUILD FAILED in 9s',
      ].join('\n')
    for (const stdout of [
      bare,
      quoted,
      quotedInTree("'junit:junit:9.99'"),
      quotedInTree('"junit:junit:9.99"'),
      quotedInTree('`junit:junit:9.99`'),
    ]) {
      const result = { status: 1, signal: null, stdout }
      assert.equal(transientResolutionFailure(result), undefined)
      assert.equal(missingArtifactFailure(result), false)
    }
  })

  test("a failing test's own output naming a missing jar does not retry", () => {
    const quoted = [
      'FixtureTest > reportsMissingJar FAILED',
      '    java.lang.AssertionError: expected',
      '      > Could not find junit-4.13.2.jar (junit:junit:4.13.2).',
      TEST_TASK_FAILED,
    ].join('\n')
    const result = { status: 1, signal: null, stdout: quoted }
    assert.equal(transientResolutionFailure(result), undefined)
    assert.equal(missingArtifactFailure(result), false)
  })

  test('the retry loop tells each later attempt to refresh, and logs why', () => {
    const outcomes = [
      { status: 1, signal: null, stdout: MISSING_ARTIFACT },
      { status: 0, signal: null, stdout: 'BUILD SUCCESSFUL' },
    ]
    const calls = []
    const logs = []
    const result = runWithResolutionRetry(
      (options) => {
        calls.push(options)
        return outcomes.shift()
      },
      { wait: () => undefined, log: (message) => logs.push(message) }
    )
    assert.equal(result.status, 0)
    assert.deepEqual(calls, [
      { refreshDependencies: false, retry: false },
      { refreshDependencies: true, retry: true },
    ])
    assert.deepEqual(logs, [
      'Attempt 1/3 hit a transient download error (Could not find junit-4.13.2.jar (junit:junit:4.13.2)); retrying in 20 s with --refresh-dependencies.',
    ])
  })

  test('the CLI adds --refresh-dependencies to the Gradle wrapper on the retry', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gradle-missing-artifact-'))
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const record = path.join(directory, 'calls')
    const failure = path.join(directory, 'failure.txt')
    const gradlew = path.join(directory, 'gradlew')
    fs.writeFileSync(failure, MISSING_ARTIFACT)
    fs.writeFileSync(
      gradlew,
      `#!/usr/bin/env bash
echo "$*" >> "${record}"
if [ "$(wc -l < "${record}")" -ge 2 ]; then echo 'BUILD SUCCESSFUL'; exit 0; fi
cat "${failure}"
exit 1
`
    )
    fs.chmodSync(gradlew, 0o755)
    const logs = []
    const status = runGradleWithResolutionRetry(['--', gradlew, 'assembleDebug'], {
      wait: () => undefined,
      log: (message) => logs.push(message),
    })
    assert.equal(status, 0)
    assert.deepEqual(fs.readFileSync(record, 'utf8').trim().split('\n'), [
      'assembleDebug',
      `assembleDebug --refresh-dependencies --init-script ${MAVEN_CENTRAL_MIRROR_INIT_SCRIPT}`,
    ])
    // PR 347 run 46888312533: Maven Central said "not found" on every attempt on one runner, so
    // the retry also asks Google's mirror of it, after the build's own repositories.
    const init = fs.readFileSync(MAVEN_CENTRAL_MIRROR_INIT_SCRIPT, 'utf8')
    assert.match(
      init,
      /'https:\/\/maven-central\.storage-download\.googleapis\.com\/maven2\/'/
    )
    assert.match(
      init,
      /beforeSettings \{ settings ->[\s\S]*dependencyResolutionManagement\.repositories/
    )
    assert.match(
      init,
      /allprojects \{[\s\S]*buildscript\.repositories[\s\S]*repositories/
    )
    assert.equal(logs.length, 1)
    assert.match(
      logs[0],
      /^Attempt 1\/4 .*retrying in 30 s with --refresh-dependencies\.$/
    )
  })

  test('a command that is not a Gradle launcher is retried unchanged', (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gradle-missing-artifact-'))
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const record = path.join(directory, 'calls')
    const failure = path.join(directory, 'failure.txt')
    const tool = path.join(directory, 'build-tool')
    fs.writeFileSync(failure, MISSING_ARTIFACT)
    fs.writeFileSync(
      tool,
      `#!/usr/bin/env bash
echo "$*" >> "${record}"
if [ "$(wc -l < "${record}")" -ge 2 ]; then exit 0; fi
cat "${failure}"
exit 1
`
    )
    fs.chmodSync(tool, 0o755)
    const status = runGradleWithResolutionRetry(['--', tool, 'build'], {
      wait: () => undefined,
      log: () => undefined,
    })
    assert.equal(status, 0)
    assert.deepEqual(fs.readFileSync(record, 'utf8').trim().split('\n'), [
      'build',
      'build',
    ])
  })
})

test('the modal system bars workflow runs its Gradle build through the retry', () => {
  const workflow = fs.readFileSync(
    fileURLToPath(
      new URL('../../.github/workflows/pr-modal-system-bars.yml', import.meta.url)
    ),
    'utf8'
  )
  assert.match(
    workflow,
    /node \.\.\/\.\.\/\.\.\/scripts\/ci\/gradle-resolution-retry\.mjs -- \.\/gradlew /
  )
  assert.doesNotMatch(workflow, /^\s+\.\/gradlew /m)
  // Story CC-8.15: Setup Gradle only reads here, on every ref; one job on main writes Gradle's
  // cache (scripts/ci/cache-policy.mjs GRADLE_WRITER). The Robolectric runtimes are restored on
  // every ref and saved only on main after a miss.
  assert.match(workflow, /^ {10}cache-read-only: true$/m)
  assert.doesNotMatch(workflow, /cache-read-only: \$\{\{/)
  assert.doesNotMatch(workflow, /uses: actions\/cache@/)
  assert.match(workflow, /id: robolectric_cache\n {8}uses: actions\/cache\/restore@v4\n/)
  const save = workflow.match(
    /- name: Save Robolectric Android runtimes\n {8}if: (.+)\n {8}uses: actions\/cache\/save@v4\n/
  )
  assert.ok(save, 'the Robolectric runtimes are saved by actions/cache/save@v4')
  assert.equal(
    save[1],
    "${{ !cancelled() && github.ref == 'refs/heads/main' && steps.robolectric_cache.outputs.cache-hit != 'true' && steps.robolectric_tests.outcome == 'success' }}"
  )
  assert.equal(workflow.split('uses: actions/cache/').length - 1, 2)
  for (const file of [
    'scripts/ci/gradle-resolution-retry.mjs',
    'scripts/lib/transient-resolution-retry.cjs',
  ])
    assert.equal(
      workflow.split(`- '${file}'`).length - 1,
      2,
      `${file} must be in both path filters`
    )
})

// Scheduled run 44311237727 failed the accessibility-focus Robolectric job before any test ran:
// both registries answered 429 for gson, the foojay toolchain resolver plugin's dependency, the
// same failure the modal system bars job retries above.
describe('the accessibility focus workflow', () => {
  const read = (file) =>
    fs.readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8')
  const workflow = parse(read('.github/workflows/pr-accessibility-focus.yml'))
  const { jobs } = workflow
  const retry =
    /^node \.\.\/\.\.\/\.\.\/scripts\/ci\/gradle-resolution-retry\.mjs -- \.\/gradlew /
  const gradleRuns = (job) =>
    job.steps.filter((step) =>
      /\.\/gradlew|npm run test:accessibility-focus/.test(step.run ?? '')
    )
  // The device script's code lines: comments dropped and indentation trimmed, so a comment that
  // names a command or a re-indent cannot change what these checks read.
  const deviceCode = read('scripts/ci/accessibility-focus-device-tests.sh')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))

  test('runs every Gradle build through the retry', () => {
    // The app build and the Robolectric tests call Gradle in their own steps; both retry.
    for (const id of ['android', 'android-robolectric']) {
      const runs = gradleRuns(jobs[id])
      assert.equal(runs.length, 1, `${id} runs Gradle in one step`)
      assert.match(runs[0].run, retry, `${id}: Gradle goes through the retry`)
      assert.equal(runs[0]['working-directory'], 'apps/mobile/android')
    }
    // The TalkBack job builds and runs inside its device script, whose every Gradle call goes
    // through the retry (the run itself is proved by the device-script test below).
    assert.deepEqual(gradleRuns(jobs['android-talkback']), [])
    const gradlewCalls = deviceCode.filter((line) => line.includes('./gradlew'))
    assert.equal(gradlewCalls.length, 1, 'one Gradle call site, inside gradle_retry')
    const retryCall = deviceCode.indexOf('node "$here/gradle-resolution-retry.mjs" -- \\')
    assert.notEqual(retryCall, -1, 'gradle_retry calls the retry command')
    assert.match(deviceCode[retryCall + 1], /^\.\/gradlew /)
    assert.deepEqual(
      deviceCode.flatMap(
        (line) => line.match(/^gradle\w* :accessibility-focus:\w+/) ?? []
      ),
      [
        'gradle_retry :accessibility-focus:connectedDebugAndroidTest',
        'gradle_retry :accessibility-focus:assembleDebugAndroidTest',
      ]
    )
  })

  // Story CC-8.15: these jobs only read Gradle's cache; the one writer is GRADLE_WRITER in
  // scripts/ci/cache-policy.mjs (android-native release builds, on main).
  test("restores Gradle's cache read-only in every Android job, before generation", () => {
    for (const id of ['android', 'android-robolectric', 'android-talkback']) {
      const steps = jobs[id].steps
      const setup = steps.findIndex((step) =>
        String(step.uses ?? '').startsWith('gradle/actions/setup-gradle@')
      )
      assert.notEqual(setup, -1, `${id} sets up Gradle's cache`)
      assert.equal(
        steps[setup].with['cache-read-only'],
        true,
        `${id}: reads Gradle's cache and never writes it`
      )
      const generate = steps.findIndex(
        (step) => step.name === 'Generate the Android project'
      )
      assert.ok(
        setup < generate,
        `${id}: Gradle's cache is set up before the project is generated`
      )
    }
  })

  test('lists the retry files in both path filters', () => {
    const filters = {
      pull_request: workflow.on.pull_request.paths,
      push: workflow.on.push.paths,
    }
    for (const file of [
      'scripts/ci/gradle-resolution-retry.mjs',
      'scripts/lib/transient-resolution-retry.cjs',
    ])
      assert.deepEqual(
        Object.fromEntries(
          Object.entries(filters).map(([event, paths]) => [event, paths.includes(file)])
        ),
        { pull_request: true, push: true },
        `${file} must be in both path filters`
      )
  })
})

// Codex review of 384b830d: each connected run resolves AGP's UTP test-runner artifacts when it
// starts, after the APK build, so a 429 there failed the lane past the build's retry. This runs
// the real device script with a stand-in Gradle and adb: the build passes, the TalkBack run's
// first start is rate-limited, and the suppressed-focus control fails on its assertion.
// Codex review 4: a connected run whose UTP resolution fails before any test runs marks its task
// FAILED and prints the transient cause on a nested line, not beside the download.
const UTP_READ_TIMED_OUT = [
  '> Task :accessibility-focus:connectedDebugAndroidTest FAILED',
  'FAILURE: Build failed with an exception.',
  '* What went wrong:',
  "Execution failed for task ':accessibility-focus:connectedDebugAndroidTest'.",
  "> Could not resolve all files for configuration ':accessibility-focus:_internal-unified-test-platform-android-device-provider-ddmlib'.",
  '   > Could not resolve com.android.tools.utp:android-device-provider-ddmlib:31.11.0.',
  "      > Could not get resource 'https://dl.google.com/dl/android/maven2/com/android/tools/utp/android-device-provider-ddmlib/31.11.0/android-device-provider-ddmlib-31.11.0.pom'.",
  "         > Could not GET 'https://dl.google.com/dl/android/maven2/com/android/tools/utp/android-device-provider-ddmlib/31.11.0/android-device-provider-ddmlib-31.11.0.pom'.",
  '            > Read timed out',
  'BUILD FAILED in 31s',
].join('\n')

function runDeviceScript(t, firstConnectedFailure) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-focus-device-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const android = path.join(root, 'apps/mobile/android')
  fs.mkdirSync(android, { recursive: true })
  const calls = path.join(root, 'gradle-calls.jsonl')
  const waits = path.join(root, 'waits.jsonl')
  const testcase = (name, failing) =>
    failing
      ? `<testcase name="${name}" classname="AccessibilityFocusTalkBackTest"><failure message="focus">java.lang.AssertionError: the OS reported focus on nothing</failure></testcase>`
      : `<testcase name="${name}" classname="AccessibilityFocusTalkBackTest" />`
  const xml = (failing) =>
    `<?xml version="1.0"?><testsuite name="AccessibilityFocusTalkBackTest">${EXPECTED_TESTS.map(
      (name) => testcase(name, failing.includes(name))
    ).join('')}</testsuite>`
  fs.writeFileSync(
    path.join(android, 'gradlew'),
    `#!${process.execPath}
const fs = require('node:fs')
const path = require('node:path')
const calls = ${JSON.stringify(calls)}
const args = process.argv.slice(2)
const task = args.find((arg) => arg.startsWith(':accessibility-focus:'))
const suppressed = args.some((arg) => arg.endsWith('suppressFocus=true'))
const prior = fs.existsSync(calls)
  ? fs.readFileSync(calls, 'utf8').trim().split('\\n').map((line) => JSON.parse(line))
  : []
fs.appendFileSync(calls, JSON.stringify({ task, suppressed }) + '\\n')
if (task === ':accessibility-focus:assembleDebugAndroidTest') {
  console.log('BUILD SUCCESSFUL')
  process.exit(0)
}
const earlier = prior.filter((call) => call.task === task && call.suppressed === suppressed)
if (!suppressed && earlier.length === 0) {
  console.error(${JSON.stringify(firstConnectedFailure)})
  process.exit(1)
}
const raw = '../modules/accessibility-focus/android/build/outputs/androidTest-results/connected'
fs.mkdirSync(raw, { recursive: true })
fs.writeFileSync(
  path.join(raw, 'TEST-emulator.xml'),
  suppressed ? ${JSON.stringify(xml(NEED_OS_REPORT))} : ${JSON.stringify(xml([]))}
)
if (!suppressed) {
  console.log('BUILD SUCCESSFUL')
  process.exit(0)
}
console.error('> Task :accessibility-focus:connectedDebugAndroidTest FAILED')
console.error('> There were failing tests. See the report.')
process.exit(1)
`,
    { mode: 0o755 }
  )
  const settings = path.join(root, 'touch-exploration')
  const adb = path.join(root, 'adb')
  fs.writeFileSync(
    adb,
    `#!${process.execPath}
const fs = require('node:fs')
const settings = ${JSON.stringify(settings)}
const args = process.argv.slice(2).join(' ')
if (args === 'shell getprop ro.product.cpu.abi') console.log('x86_64')
if (args === 'shell settings put secure accessibility_enabled 1') fs.writeFileSync(settings, '1')
if (args === 'shell settings put secure accessibility_enabled 0') fs.writeFileSync(settings, '0')
if (args === 'shell settings get secure touch_exploration_enabled')
  console.log(fs.existsSync(settings) ? fs.readFileSync(settings, 'utf8') : '0')
if (args === 'shell dumpsys accessibility')
  console.log('  A11yWindow[AccessibilityWindowInfo[title=Settings, id=12, type=TYPE_APPLICATION, active=true]]')
`,
    { mode: 0o755 }
  )
  // The retry's waits are recorded and skipped, so the test does not sleep 30 s.
  const noWait = path.join(root, 'no-wait.cjs')
  fs.writeFileSync(
    noWait,
    `const fs = require('node:fs')
Atomics.wait = (array, index, value, ms) => {
  fs.appendFileSync(${JSON.stringify(waits)}, JSON.stringify(ms) + '\\n')
  return 'timed-out'
}
`
  )
  const device = fileURLToPath(
    new URL('./accessibility-focus-device-tests.sh', import.meta.url)
  )
  const result = spawnSync('bash', [device], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60000,
    env: {
      ...process.env,
      ADB: adb,
      NODE_OPTIONS: `--require ${noWait}`,
      ACCESSIBILITY_FOCUS_WINDOW_WAIT: '1',
    },
  })
  return {
    result,
    calls: fs
      .readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
    waits: fs.existsSync(waits)
      ? fs.readFileSync(waits, 'utf8').trim().split('\n').map(Number)
      : [],
  }
}

for (const [cause, failure, error] of [
  [
    'a 429 beside the download',
    [
      '> Could not resolve com.android.tools.utp:android-test-plugin-host-retention:31.11.0.',
      `   > ${RATE_LIMITED}`,
      'BUILD FAILED in 9s',
    ].join('\n'),
    'status code 429',
  ],
  [
    'a read timeout nested under the download, with the task FAILED',
    UTP_READ_TIMED_OUT,
    'Read timed out',
  ],
])
  test(`the TalkBack device script retries a connected run that failed resolving (${cause}) and never the control`, (t) => {
    const { result, calls, waits } = runDeviceScript(t, failure)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    // The build once; the TalkBack run twice, its first start failed resolving; the control once.
    assert.deepEqual(calls, [
      { task: ':accessibility-focus:assembleDebugAndroidTest', suppressed: false },
      { task: ':accessibility-focus:connectedDebugAndroidTest', suppressed: false },
      { task: ':accessibility-focus:connectedDebugAndroidTest', suppressed: false },
      { task: ':accessibility-focus:connectedDebugAndroidTest', suppressed: true },
    ])
    assert.deepEqual(waits, [GRADLE_RETRY_DELAYS_MS[0]])
    assert.ok(
      result.stdout
        .split('\n')
        .includes(
          `::warning::Attempt 1/4 hit a transient download error (${error}); retrying in 30 s.`
        ),
      result.stdout
    )
    assert.match(
      result.stdout,
      /^TalkBack run: 5 passed\. Suppressed-focus control: the 4 tests that need the OS focus report failed on it, the rest passed\.$/m
    )
  })

test('the Gradle wrapper waits longer than the shared default, within its callers budgets', () => {
  assert.ok(Object.isFrozen(GRADLE_RETRY_DELAYS_MS))
  assert.deepEqual(GRADLE_RETRY_DELAYS_MS, [30000, 60000, 120000])
  // The shared default other callers keep (story68 builds, the share-card merger proof).
  assert.deepEqual(RESOLUTION_RETRY_DELAYS_MS, [20000, 40000])
  // Every job that runs the wrapper can hold all the waits plus four failed attempts.
  const waitMinutes = GRADLE_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) / 60000
  for (const file of ['pr-modal-system-bars.yml', 'pr-accessibility-focus.yml']) {
    const workflow = parse(
      fs.readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8')
    )
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps ?? []
      const step = steps.find((s) =>
        String(s.run ?? '').includes('gradle-resolution-retry.mjs')
      )
      if (!step) continue
      const budget = step['timeout-minutes'] ?? job['timeout-minutes']
      assert.ok(
        budget >= waitMinutes + 5,
        `${file} ${id}: ${budget} min holds ${waitMinutes} min of waits`
      )
    }
  }
})
