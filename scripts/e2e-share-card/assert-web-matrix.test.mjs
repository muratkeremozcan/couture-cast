import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BROWSERS,
  LOCALE_BEHAVIORS,
  SHARED_BEHAVIORS,
  SHARE_BEHAVIORS,
  SHARE_SPEC_FILE,
  SHARE_TITLE_BUDGET,
  SPEC_FILE,
  assertWebMatrix,
  expectedWebMatrix,
  specCases,
} from './assert-web-matrix.mjs'
import { passingReport } from './web-matrix-fixture.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const spec = fs.readFileSync(path.join(root, SPEC_FILE), 'utf8')
const shareSpec = fs.readFileSync(path.join(root, SHARE_SPEC_FILE), 'utf8')
const expected = expectedWebMatrix()

const report = () => passingReport(expected)
const locale = (value, name) => value.suites[0].suites.find((row) => row.title === name)

describe('expected web matrix from the spec', () => {
  test('every locale proves each locale behavior once and the shared behaviors run once', () => {
    assert.deepEqual(
      expected.perLocale.map((title) =>
        LOCALE_BEHAVIORS.find((p) => title.startsWith(p))
      ),
      LOCALE_BEHAVIORS
    )
    assert.deepEqual(
      SHARED_BEHAVIORS.filter((p) =>
        expected.shared.some((title) => title.startsWith(p))
      ),
      SHARED_BEHAVIORS
    )
    // Each shared behavior's case count, so losing one of several cases fails here.
    assert.deepEqual(
      SHARED_BEHAVIORS.map(
        (p) => expected.shared.filter((title) => title.startsWith(p)).length
      ),
      [1, 1, 1, 1, 2, 1, 1, 2, 1, 1, 1]
    )
    assert.deepEqual(
      SHARE_BEHAVIORS.map(
        (p) => expected.shared.filter((title) => title.startsWith(p)).length
      ),
      [1, 1, 1, 1, 1]
    )
    assert.equal(expected.shared.length, 18)
    // The matrix runs four cases in each of ten locales and eighteen shared cases per browser.
    const perBrowser =
      expected.perLocale.length * expected.locales.length + expected.shared.length
    assert.deepEqual([expected.locales.length, perBrowser, perBrowser * 3], [10, 58, 174])
  })

  test('U-HARNESS-WEB-MATRIX: Web Share stays at five shared titles and never runs per locale', () => {
    const shareTitles = expected.shared.filter((title) => title.startsWith('P-SHARE-'))
    assert.equal(shareTitles.length, SHARE_TITLE_BUDGET)
    assert.equal(SHARE_TITLE_BUDGET, 5)
    assert.equal(
      expected.perLocale.filter((title) => title.startsWith('P-SHARE-')).length,
      0
    )
    assert.throws(
      () =>
        specCases(
          spec,
          `${shareSpec}\ntest('P-SHARE-EXTRA: a sixth share case', async () => {})\n`
        ),
      /web_matrix_spec_share_budget/
    )
    assert.throws(
      () =>
        specCases(
          spec.replace(
            "    test('P-A11Y:",
            "    test('P-SHARE-LOCALE: per locale', async () => {})\n    test('P-A11Y:"
          ),
          shareSpec
        ),
      /web_matrix_spec_share_per_locale/
    )
    const withoutDismiss = shareSpec
      .split('\n')
      .filter((line) => !line.startsWith("test('P-SHARE-DISMISS:"))
      .join('\n')
    assert.throws(
      () => specCases(spec, withoutDismiss),
      /web_matrix_spec_behavior_missing: P-SHARE-DISMISS:/
    )
  })

  test('U-HARNESS-WEB-MATRIX: Web Share cases live only in the share spec, at top level', () => {
    assert.ok(
      expected.shared.slice(-SHARE_TITLE_BUDGET).every((t) => t.startsWith('P-SHARE-'))
    )
    const dismiss = shareSpec
      .split('\n')
      .find((line) => line.startsWith("test('P-SHARE-DISMISS:"))
    assert.ok(dismiss)
    // Moved back into the export spec, a share case is refused there.
    assert.throws(
      () => specCases(`${spec}\n${dismiss} async () => {})\n`, shareSpec),
      /web_matrix_spec_share_misplaced: P-SHARE-DISMISS:/
    )
    // A non-share case or a nested case in the share spec is refused.
    assert.throws(
      () =>
        specCases(
          spec,
          `${shareSpec}\ntest('P-OFFLINE-COPY: drifted', async () => {})\n`
        ),
      /web_matrix_spec_share_misplaced: P-OFFLINE-COPY:/
    )
    assert.throws(
      () =>
        specCases(
          spec,
          shareSpec.replace("test('P-SHARE-DISMISS:", "  test('P-SHARE-DISMISS:")
        ),
      /web_matrix_spec_share_misplaced: P-SHARE-DISMISS:/
    )
    assert.throws(
      () =>
        specCases(
          spec,
          shareSpec.replace("test('P-SHARE-DISMISS:", "test.only('P-SHARE-DISMISS:")
        ),
      /web_matrix_spec_unsupported_declaration/
    )
  })

  test('the expectation follows the spec, so a split body adds a required case', () => {
    const split = spec.replace(
      "    test('P-A11Y:",
      "    test('P-A11Y-SPLIT: a separated half', async () => {})\n    test('P-A11Y:"
    )
    assert.equal(
      specCases(split, shareSpec).perLocale.length,
      expected.perLocale.length + 1
    )
  })

  test('a spec without a required behavior, with a duplicate or a skipped case is refused', () => {
    const offline = spec
      .split('\n')
      .filter((line) => !line.startsWith("test('P-OFFLINE:"))
      .join('\n')
    assert.throws(
      () => specCases(offline, shareSpec),
      /web_matrix_spec_behavior_missing: P-OFFLINE:/
    )
    assert.throws(
      () =>
        specCases(
          spec.replace("    test('P-WATERMARK:", "    test('P-DOWNLOAD-BYTES: copy"),
          shareSpec
        ),
      /web_matrix_spec_behavior_missing: P-(WATERMARK|DOWNLOAD-BYTES):/
    )
    assert.throws(
      () =>
        specCases(`${spec}\ntest('${expected.shared[1]}', async () => {})\n`, shareSpec),
      /web_matrix_spec_duplicate_title/
    )
    const [community] = expected.shared.filter((title) => title.startsWith('P-OFFLINE:'))
    assert.throws(
      () => specCases(`${spec}\ntest('${community}', async () => {})\n`, shareSpec),
      /web_matrix_spec_duplicate_title/
    )
    assert.throws(
      () =>
        specCases(spec.replace("test('P-OFFLINE:", "test.skip('P-OFFLINE:"), shareSpec),
      /web_matrix_spec_unsupported_declaration/
    )
    assert.throws(
      () =>
        specCases(spec.replace('for (const locale of supportedLocales)', ''), shareSpec),
      /web_matrix_spec_locale_block_missing/
    )
  })
})

describe('assertWebMatrix', () => {
  test('accepts the full passed matrix and emits only the closed summary', () => {
    assert.deepEqual(assertWebMatrix(report(), expected), {
      passed: true,
      cases: 174,
      projects: BROWSERS.map((browser) => ({
        browser,
        passed: 58,
        locales: expected.locales,
      })),
    })
  })

  test('rejects a missing locale case, a duplicate, an absent P-OFFLINE case and failed runs', () => {
    const offline = expected.shared.findIndex((title) => title.startsWith('P-OFFLINE:'))
    for (const [change, code] of [
      [
        (r) => {
          locale(r, 'fr-CA').specs.pop()
        },
        /web_matrix_incomplete/,
      ],
      [
        (r) => {
          const row = locale(r, 'de-DE').specs[1]
          locale(r, 'de-DE').specs.push({ ...row, id: 'de-DE-duplicate' })
        },
        /web_matrix_incomplete/,
      ],
      [
        (r) => {
          r.suites[0].specs.splice(offline, 1)
        },
        /web_matrix_incomplete/,
      ],
      [
        (r) => {
          const [moved] = r.suites[0].specs.splice(offline, 1)
          locale(r, 'tr-TR').specs.push({ ...moved, id: 'tr-TR-moved' })
        },
        /web_matrix_behavior_missing/,
      ],
      [
        (r) => {
          const outfit = r.suites[0].specs.findLastIndex((row) =>
            row.title.startsWith('P-OFFLINE:')
          )
          r.suites[0].specs[outfit].title = r.suites[0].specs[offline].title
        },
        /web_matrix_behavior_missing/,
      ],
      [
        (r) => {
          r.suites[0].specs[offline].title = 'P-OFFLINE-RENAMED: drifted'
        },
        /web_matrix_behavior_missing/,
      ],
      [
        (r) => {
          r.suites[0].specs[0].tests[0].results[0].status = 'skipped'
        },
        /web_matrix_case_failed/,
      ],
      [
        (r) => {
          r.suites[0].specs[0].tests[0].status = 'unexpected'
        },
        /web_matrix_case_failed/,
      ],
      [
        (r) => {
          r.suites[0].suites[0].title = 'unsupported'
        },
        /web_matrix_locale_missing/,
      ],
    ]) {
      const value = report()
      change(value)
      assert.throws(() => assertWebMatrix(value, expected), code)
    }
  })

  test('rejects reporter errors and a case from an extra project', () => {
    const errored = report()
    errored.errors = [{ message: 'global setup failed' }]
    assert.throws(() => assertWebMatrix(errored, expected), /web_matrix_errors/)
    const extra = report()
    extra.suites[0].specs[0].tests.push({
      projectName: 'mobile-chrome',
      expectedStatus: 'passed',
      status: 'expected',
      results: [{ status: 'passed' }],
    })
    assert.throws(() => assertWebMatrix(extra, expected), /web_matrix_unexpected_cases/)
  })
})
