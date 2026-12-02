// Learning path Step 110: contract and integration test reliability (one locale parity harness).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 8.7-UNIT-013: web and mobile locale specs import the parity harness from
 * `@couture/utils/testing/locale-parity` and keep no private copy of its scaffolding
 * (deferred-work.md L146). The mobile suite runs in a browser with no file system, so this one
 * file reads both apps' i18n folders.
 */

const repoRoot = path.resolve(__dirname, '../../../../..')
const I18N_DIRECTORIES = ['apps/web/src/i18n', 'apps/mobile/src/i18n']

const PRIVATE_COPY = [
  /function\s+flatten\w*\s*\(/,
  /const\s+flatten\w*\s*=/,
  /function\s+placeholders?\w*\s*\(/,
  /const\s+placeholders?\w*\s*=\s*\(/,
  /matchAll\(\s*\/\\\{\\\{/,
]

const localeSpecs = I18N_DIRECTORIES.flatMap((directory) =>
  readdirSync(path.join(repoRoot, directory))
    .filter((entry) => entry.endsWith('-locales.spec.ts'))
    .map((entry) => ({
      name: `${directory}/${entry}`,
      source: readFileSync(path.join(repoRoot, directory, entry), 'utf8'),
    }))
)

describe('locale parity harness has one home (8.7-UNIT-013)', () => {
  it('finds the locale specs of both apps', () => {
    expect(
      localeSpecs.filter((spec) => spec.name.startsWith('apps/web/')).length
    ).toBeGreaterThan(15)
    expect(
      localeSpecs.filter((spec) => spec.name.startsWith('apps/mobile/')).length
    ).toBeGreaterThan(15)
  })

  it('leaves no private flatten or placeholder extractor in any locale spec', () => {
    const copies = localeSpecs
      .filter((spec) => PRIVATE_COPY.some((pattern) => pattern.test(spec.source)))
      .map((spec) => spec.name)

    expect(copies, 'import the helper from @couture/utils/testing/locale-parity').toEqual(
      []
    )
  })

  it('has every locale spec that reads catalogs import the shared harness', () => {
    // A spec reads catalogs through the per-app catalog module, a locale JSON import, or a
    // catalog map of its own. Every one of them must use the shared harness.
    const reading = localeSpecs.filter((spec) =>
      /locale-catalogs|locales\/[a-z]{2}-[A-Z0-9]+\.json|CATALOGS|catalogs/.test(
        spec.source
      )
    )
    expect(reading.length, 'catalog-reading specs found').toBeGreaterThan(30)

    const stragglers = reading
      .filter((spec) => !spec.source.includes('@couture/utils/testing/locale-parity'))
      .map((spec) => spec.name)

    expect(stragglers).toEqual([])
  })
})
