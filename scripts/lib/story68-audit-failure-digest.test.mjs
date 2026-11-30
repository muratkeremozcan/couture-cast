// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-100-finish-scheduled-share-card-verification
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, test } from 'node:test'
import {
  closedShareCardAuditReport,
  readAuditResult,
  failedAuditContext,
  failedAuditIssues,
  failedAuditTestDigest,
  xcodebuildFailureReport,
} from './share-card-audit-report.mjs'

const log = [
  "Test Case '-[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testAllLocales]' started.",
  '<unknown>:0: error: -[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testAllLocales] : Missing trait',
  "Test Case '-[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testAllLocales]' passed (9.0 seconds).",
  "Test Case '-[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testOpenSave]' started.",
  '    t =    19.72s Tap "tab-home" Any',
  '    t =    21.91s Performing accessibility audit',
  '',
  '/Users/runner/work/x/ShareCardAccessibilityUITests.swift:282: error: -[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testOpenSave] : Contrast failed',
  '    t =    22.00s Tear Down',
  "Test Case '-[ShareCardAccessibilityUITests.ShareCardAccessibilityUITests testOpenSave]' failed (22.1 seconds).",
].join('\n')

describe('failed audit test digest', () => {
  test('keeps only the failed test, its steps and its first assertion', () => {
    const [digest, ...rest] = failedAuditTestDigest(log)
    assert.equal(rest.length, 0)
    assert.equal(digest.test, 'testOpenSave')
    assert.deepEqual(digest.lines.slice(0, 2), [
      't =    19.72s Tap "tab-home" Any',
      't =    21.91s Performing accessibility audit',
    ])
    assert.match(digest.lines[2], /^ShareCardAccessibilityUITests\.swift:282: error: /)
    assert.ok(digest.lines.every((line) => !line.includes('/Users/')))
  })

  test('is empty when every test passed', () => {
    assert.deepEqual(failedAuditTestDigest(log.split('\n').slice(0, 3).join('\n')), [])
  })

  test('caps the digest size', () => {
    const noisy = [
      "Test Case '-[A.B testX]' started.",
      // Short words, so no token mask can shrink a line below the cap (agy re-check P3-1).
      ...Array.from({ length: 200 }, (_, i) => `    t = ${i}s ${'step '.repeat(180)}`),
      '/a/b/C.swift:1: error: boom',
      ...Array.from({ length: 200 }, () => 'wait '.repeat(180)),
      "Test Case '-[A.B testX]' failed (1.0 seconds).",
    ].join('\n')
    const [digest] = failedAuditTestDigest(noisy)
    assert.ok(digest.lines.length <= 24)
    assert.ok(digest.lines.every((line) => line.length <= 300))
    assert.ok(digest.lines.some((line) => line.length === 300))
  })

  test('the runner prints the digest before it throws', () => {
    const source = fs.readFileSync('scripts/run-story68-native.mjs', 'utf8')
    const print = source.indexOf(
      '...xcodebuildFailureReport(auditText, summary, closed.failedTestIDs)'
    )
    const thrown = source.indexOf("throw new Error('ios_accessibility_audit_failed')")
    assert.ok(print > 0 && print < thrown)
    // A run with no failed test case still says why (dispatch 43393273500 shard 3 printed three
    // empty arrays): the exit code and the xcresult counts sit beside the log tail.
    const failure = source.slice(source.lastIndexOf('iosAuditFailure: {', print), print)
    assert.match(failure, /exitCode: code,/)
    assert.match(failure, /counts: closed\.counts,/)
    assert.match(failure, /resultError,/)
    // Antigravity audit-diag P1: the log is read before the result bundle, which may be absent.
    const log = source.indexOf('const auditText = fs.readFileSync(auditLog)')
    const bundle = source.indexOf('readAuditResult({')
    assert.ok(log > 0 && bundle > log)
    assert.equal(
      source.includes("JSON.parse(\n      run('xcrun', ['xcresulttool'"),
      false
    )
  })

  test('keeps one sanitized xcresult failure per known failed test even without its log footer', () => {
    const missing =
      'ShareCardAccessibilityUITests/testOpenSaveCancelAndFailureTraversal()'
    const logged = 'ShareCardAccessibilityUITests/testPreparingCancelAndRetryTraversal()'
    const result = (testIdentifierString, failureText) => ({
      testIdentifierString,
      failureText,
    })
    const summary = {
      testFailures: [
        null,
        result('UnknownTests/testOutsideAudit()', 'Do not project unknown test'),
        result(missing, false),
        result(
          missing,
          'Duplicate heading from /Users/runner/build/source and a@b.example.'
        ),
        result(missing, 'A second failure for the same test'),
        result(logged, 'Authorization: Bearer example'),
      ],
    }
    const report = xcodebuildFailureReport(log, summary, [missing, logged])
    assert.deepEqual(report.resultFailures, [
      { test: missing, message: 'Duplicate heading from <path> and <email>' },
      { test: logged, message: '[withheld: secret-shaped line]' },
    ])
    assert.deepEqual(
      xcodebuildFailureReport(log, { testFailures: {} }, [missing]).resultFailures,
      []
    )
  })

  test('a missing or unreadable result bundle still yields a failing report', () => {
    const read = (text) => () => text
    const missing = readAuditResult({
      result: '/r.xcresult',
      exists: () => false,
      read: read('{}'),
    })
    assert.deepEqual(missing, { summary: {}, tree: {}, resultError: 'missing' })
    const broken = readAuditResult({
      result: '/r.xcresult',
      exists: () => true,
      read: () => {
        throw new Error('owned_command_failed:xcrun:64')
      },
    })
    assert.equal(broken.resultError, 'unreadable')
    const ok = readAuditResult({
      result: '/r.xcresult',
      exists: () => true,
      read: read('{"result":"Passed"}'),
    })
    assert.deepEqual(ok, {
      summary: { result: 'Passed' },
      tree: { result: 'Passed' },
      resultError: null,
    })
    for (const { summary, tree } of [missing, broken]) {
      const closed = closedShareCardAuditReport(summary, tree, '')
      assert.equal(closed.passed, false)
      assert.equal(closed.counts.total, 0)
    }
  })

  test('lists the audit issues the Swift handler refused, in order', () => {
    const issues = failedAuditIssues(
      [
        'CC68_STATE_PASS en-US open on',
        'CC68_AUDIT_ISSUE home|3|outfit-card|Today|Contrast failed',
        '    t = 1s Tear Down',
        'CC68_AUDIT_ISSUE open|2|none|none|Potentially inaccessible text',
        'x'.repeat(10) + ' CC68_AUDIT_ISSUE not-at-line-start|1|a|b|c',
      ].join('\n')
    )
    assert.deepEqual(issues, [
      'home|3|outfit-card|Today|Contrast failed',
      'open|2|none|none|Potentially inaccessible text',
    ])
  })

  test('screen context lines stay out of the issue list and have their own cap', () => {
    const text = [
      'CC68_AUDIT_ISSUE home|2|none|none|Potentially inaccessible text',
      ...Array.from(
        { length: 50 },
        (_, i) => `CC68_AUDIT_ISSUE home-context|staticText|id${i}|Label ${i}|1,2,3,4`
      ),
      'CC68_AUDIT_ISSUE open|3|card|Today|Contrast failed',
    ].join('\n')
    assert.deepEqual(failedAuditIssues(text), [
      'home|2|none|none|Potentially inaccessible text',
      'open|3|card|Today|Contrast failed',
    ])
    const context = failedAuditContext(text)
    assert.equal(context.length, 40)
    assert.equal(context[0], 'home-context|staticText|id0|Label 0|1,2,3,4')
    assert.deepEqual(xcodebuildFailureReport(text).context, context)
  })

  test('caps the issue list and each issue line', () => {
    const issues = failedAuditIssues(
      Array.from({ length: 100 }, () => `CC68_AUDIT_ISSUE ${'zone '.repeat(180)}`).join(
        '\n'
      )
    )
    assert.equal(issues.length, 40)
    assert.ok(issues.every((line) => line.length === 400))
  })

  test('the Swift issue line keeps the CC68_AUDIT_ISSUE prefix and five pipe separated fields', () => {
    const swift = fs.readFileSync(
      'apps/mobile/native-tests/ShareCardHeaderQuery.swift',
      'utf8'
    )
    // Interpolations carry their own quotes, so take the whole return line.
    const returned = (from) =>
      /return "(CC68_AUDIT_ISSUE .*)"$/m.exec(swift.slice(swift.indexOf(from)))[1]
    const line = returned('func shareCardAuditIssueLine')
    assert.match(line, /^CC68_AUDIT_ISSUE \\\(scope\)\|/)
    // scope, audit type, identifier, label and description: four separators.
    assert.equal(line.replace(/\\\([^)]*\)\)?/g, 'x').split('|').length, 5)
    // Field text may not smuggle a separator or a line break into the record.
    const compact = /func compactAuditText[\s\S]*?\n}/.exec(swift)[0]
    assert.match(compact, /\.newlines/)
    assert.match(compact, /replacingOccurrences\(of: "\|", with: "\/"\)/)
    assert.match(compact, /prefix\(120\)/)
    const context = returned('func shareCardAuditContextLines')
    assert.match(context, /^CC68_AUDIT_ISSUE \\\(scope\)-context\|/)
    assert.equal(context.replace(/\\\([^)]*\)\)?/g, 'x').split('|').length, 5)
  })

  test('the Swift audits name every refused issue and still fail on it', () => {
    const swift = fs.readFileSync(
      'apps/mobile/native-tests/ShareCardAccessibilityUITests.swift',
      'utf8'
    )
    const audits = [...swift.matchAll(/performAccessibilityAudit\(for: \.all\)/g)]
    const handled = [
      ...swift.matchAll(/performAccessibilityAudit\(for: \.all\) \{ issue in/g),
    ]
    assert.equal(audits.length, handled.length)
    assert.match(
      swift,
      /performAccessibilityAudit\(for: \.all\) \{ issue in\n\s+print\(shareCardAuditIssueLine\("home", issue\)\)\n\s+shareCardAuditContextLines\("home", self\.app\)\.forEach \{ print\(\$0\) \}\n\s+return false\n/
    )
    assert.match(
      swift,
      /element\("tab-home"\)\.tap\(\)\n\s+try settleHome\(\)\n\s+try app\.performAccessibilityAudit/
    )
    // Runs 43740466527 and 43746880534: preparing was audited while the composer still slid in.
    // Every audit waits for the composer to settle, then takes the screen it judges.
    assert.match(
      swift,
      /settleComposer\(state\)\n(\s+\/\/ [^\n]+\n)+\s+let composerShown = element\("share-card-title"\)\.exists\n\s+XCTAssertTrue\(composerShown, "Composer on screen before the audit: \\\(state\)"\)\n\s+\/\/ [^\n]+\n\s+let judged = app\.screenshot\(\)\.pngRepresentation\n\s+try app\.performAccessibilityAudit\(for: \.all\) \{ issue in\n/
    )
    const settle = /func settleComposer\(_ state: String\) \{\n([\s\S]*?)\n {2}\}\n/.exec(
      swift
    )?.[1]
    assert.ok(settle, 'settleComposer')
    for (const rule of [
      'let opener = element("outfit-share-card-open")',
      'let title = element("share-card-title")',
      'let deadline = Date().addingTimeInterval(10)',
      'if let frame, frame == previous, !(opener.exists && opener.isHittable) { return }',
      'RunLoop.current.run(until: Date().addingTimeInterval(0.5))',
      'XCTFail("Composer still moving 10 s before the audit: \\(state)")',
    ])
      assert.ok(settle.includes(rule), rule)
    // iOS 26.5 canary shard 3 failed preparing with no screenshot: every refused issue keeps the
    // screen the audit judged, named with the state, past a passing run's cleanup.
    const refused = /if !allowed \{\n([\s\S]*?)\n\s+\}\n\s+return allowed\n/.exec(
      swift
    )?.[1]
    assert.ok(refused, 'the refused-issue block')
    assert.match(refused, /^\s+print\(shareCardAuditIssueLine\(state, issue\)\)\n/)
    assert.match(
      refused,
      /let composerKept = composerShown && self\.element\("share-card-title"\)\.exists\n\s+XCTAssertTrue\(composerKept, "Composer on screen beside the refused issue: \\\(state\)"\)\n\s+if composerKept \{\n\s+let screen = XCTAttachment\(data: judged, uniformTypeIdentifier: "public\.png"\)\n\s+screen\.name = "audit-failure-\\\(state\)"\n\s+screen\.lifetime = \.keepAlways\n\s+self\.add\(screen\)\n\s+\}\n/
    )
    // The screen after the audit is kept too, under a name the export never publishes.
    assert.match(
      refused,
      /let after = XCTAttachment\(data: self\.app\.screenshot\(\)\.pngRepresentation, uniformTypeIdentifier: "public\.png"\)\n\s+after\.name = "audit-after-\\\(state\)"\n\s+after\.lifetime = \.keepAlways\n\s+self\.add\(after\)$/
    )
    // A PNG named audit-failure-<state> is what share-card-audit-screens.mjs exports and the
    // public evidence publishes as audit-failure-<state>.png.
    assert.equal([...swift.matchAll(/"audit-failure-/g)].length, 1)
  })

  test('the failure report falls back to the log tail when no test case failed', () => {
    const report = xcodebuildFailureReport(
      Array.from(
        { length: 30 },
        (_, i) => `line ${i} /Users/runner/x/A.swift:3: boom`
      ).join('\n')
    )
    assert.deepEqual(report.tests, [])
    assert.equal(report.tail.length, 12)
    assert.ok(report.tail.every((line) => !line.includes('/Users/')))
    assert.equal(xcodebuildFailureReport(log).tail.length, 0)
    assert.equal(xcodebuildFailureReport(log).tests[0].test, 'testOpenSave')
  })

  test('the fallback XCUITest names every refused issue through the shared helper', () => {
    const swift = fs.readFileSync(
      'apps/mobile/native-tests/ShareCardFallbackUITests.swift',
      'utf8'
    )
    assert.match(
      swift,
      /performAccessibilityAudit\(for: \.all\) \{ issue in\n\s+print\(shareCardAuditIssueLine\("fallback", issue\)\)\n\s+return false\n/
    )
    assert.equal([...swift.matchAll(/performAccessibilityAudit/g)].length, 1)
    const query = fs.readFileSync(
      'apps/mobile/native-tests/ShareCardHeaderQuery.swift',
      'utf8'
    )
    assert.match(query, /func shareCardAuditIssueLine\(/)
  })
})

// Antigravity audit-diag P3: xcodebuild footers carry runner paths, DerivedData, simulator UDIDs and
// can echo a token; the public job log gets the line with each masked, or withheld.
// Antigravity re-check P2-1 and P3-1: each 5-field record is masked field by field, a secret
// line is withheld before any mask, and long camelCase test names stay readable.
test('public log lines mask each record field and withhold secrets first', () => {
  assert.deepEqual(
    failedAuditIssues(
      [
        'CC68_AUDIT_ISSUE open|1|/Users/murat/project/x.png|Today|Contrast',
        'CC68_AUDIT_ISSUE open|2|none|a@b.example|Contrast',
        'CC68_AUDIT_ISSUE open|3|[/private/var/x]|id:AFA0777F-372A-445A-B8D4-08C287947144|Label',
        'CC68_AUDIT_ISSUE home|4|share-card-cancel|testAllLocalesAndWatermarkOFFFullLabelsAndMore|Trait',
      ].join('\n')
    ),
    [
      'open|1|<path>|Today|Contrast',
      'open|2|none|<email>|Contrast',
      'open|3|[<path>]|id:<uuid>|Label',
      'home|4|share-card-cancel|testAllLocalesAndWatermarkOFFFullLabelsAndMore|Trait',
    ]
  )
  const { tail } = xcodebuildFailureReport(
    [
      'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH',
      'token abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH|end',
      '\tresult path:/Users/runner/x.xcresult; DerivedData=/tmp/dd',
    ].join('\n')
  )
  assert.deepEqual(tail, [
    '[withheld: secret-shaped line]',
    'token <token>|end',
    'result path:<path>; DerivedData=<path>',
  ])
})

test('a public failure report masks paths, UDIDs, emails and tokens in every section', () => {
  const log = [
    'CC68_AUDIT_ISSUE open|1|/Users/runner/work/couture-cast/couture-cast/x.png|a@b.example|Contrast',
    "Test Case '-[ShareCardAccessibilityUITests testOpen]' started.",
    '    /Users/runner/work/couture-cast/couture-cast/apps/mobile/native-tests/ShareCardAccessibilityUITests.swift:42: error: -[ShareCardAccessibilityUITests testOpen] : failed',
    "Test Case '-[ShareCardAccessibilityUITests testOpen]' failed (3.1 seconds).",
  ].join('\n')
  const failed = xcodebuildFailureReport(log)
  assert.equal(failed.tests[0].test, 'testOpen')
  assert.ok(
    failed.tests[0].lines.some((line) =>
      line.startsWith('ShareCardAccessibilityUITests.swift:42: error:')
    )
  )
  const footer = [
    'Ineligible destinations for the "ShareCardAccessibility" scheme:',
    '\t{ platform:iOS Simulator, id:AFA0777F-372A-445A-B8D4-08C287947144, OS:26.5, name:cc68-startup-probe }',
    'Testing failed:',
    '\tShareCardAccessibilityUITests encountered an error (Failed to install or launch the test runner. If you believe this error represents a bug, please attach the result bundle at /Users/runner/work/couture-cast/couture-cast/_bmad-output/test-artifacts/story-6-8/runtime/accessibility-ios-1731500000000.xcresult)',
    'Writing result bundle at path: /Users/runner/Library/Developer/Xcode/DerivedData/ShareCardAccessibility-abcdef/Logs/Test/Run.xcresult',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0',
    'owner contact ops@couturecast.example in file:///private/var/folders/x/y',
    '** TEST FAILED **',
  ].join('\n')
  const report = xcodebuildFailureReport(footer)
  const text = JSON.stringify(report)
  for (const leaked of [
    /\/Users\//,
    /DerivedData/,
    /AFA0777F/,
    /@couturecast/,
    /eyJ/,
    /file:\/\//,
    /\/private\//,
  ])
    assert.doesNotMatch(text, leaked, String(leaked))
  assert.ok(report.tail.includes('** TEST FAILED **'))
  assert.ok(report.tail.some((line) => line.includes('<uuid>')))
  assert.ok(report.tail.some((line) => line.includes('<path>')))
  assert.ok(report.tail.includes('[withheld: secret-shaped line]'))
  for (const section of [failed.issues, failed.context])
    assert.doesNotMatch(JSON.stringify(section), /\/Users\/|@b\.example/)
})
