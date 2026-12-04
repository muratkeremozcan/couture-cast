import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { passesCleanHoldoutGate, wilsonInterval } from './community-text-corpus-gate.js'
import {
  parseActiveHoldout,
  requireEligibleHoldout,
} from './community-text-holdout-eligibility-core.mjs'
import {
  describeCleanGates,
  loadActiveHoldouts,
} from './community-text-holdout-selection.mjs'

// Synthetic figures for two locales gated on two different holdout versions.
const seal = (version: string, hex: string) => ({
  corpusVersion: version,
  sealedAt: '2026-10-26T08:05:04.440Z',
  corpusSha256: hex.repeat(64),
})
const holdouts = {
  de: { version: 'holdout-v50', seal: seal('holdout-v50', 'a') },
  pt: { version: 'holdout-v52', seal: seal('holdout-v52', 'b') },
}

describe('per-locale clean gate', () => {
  it('gates each locale on its own figures and records both versions and seals', () => {
    const results = {
      de: { withheld: 0, total: 1000 },
      pt: { withheld: 14, total: 2000 },
    }
    expect(passesCleanHoldoutGate(results.de.withheld, results.de.total)).toBe(true)
    expect(passesCleanHoldoutGate(results.pt.withheld, results.pt.total)).toBe(false)
    expect(wilsonInterval(results.pt.withheld, results.pt.total)[1]).toBeGreaterThan(0.01)
    expect(describeCleanGates(holdouts)).toEqual({
      cleanGatedOn: { de: 'holdout-v50', pt: 'holdout-v52' },
      cleanSeals: { de: 'a'.repeat(64), pt: 'b'.repeat(64) },
    })
  })
})

describe('checked-in selector', () => {
  const corpusDir = path.resolve(
    __dirname,
    '../../../test/fixtures/community-text-corpus'
  )

  const LOCALES = ['de', 'en', 'es', 'fr', 'it', 'pt', 'tr'] as const
  const ledger = JSON.parse(
    fs.readFileSync(path.join(corpusDir, 'holdout-retirements.json'), 'utf8')
  ) as { eligible: Record<string, unknown> }

  it('requires a registered seal for every active locale when a cohort is released', () => {
    const active = parseActiveHoldout(
      JSON.parse(fs.readFileSync(path.join(corpusDir, 'active-holdout.json'), 'utf8'))
    )
    if (Object.keys(ledger.eligible).length === 0) {
      expect(() => loadActiveHoldouts(corpusDir)).toThrow(/is retired for [a-z]{2}/)
      for (const locale of LOCALES) {
        expect(() =>
          requireEligibleHoldout(active[locale] as string, ledger, locale)
        ).toThrow(new RegExp(`is retired for ${locale}`))
      }
      return
    }
    const { holdouts } = loadActiveHoldouts(corpusDir)
    for (const locale of LOCALES) {
      expect(holdouts[locale]?.version).toBe(active[locale])
    }
  })

  it('keeps the production tuning cohorts retired and their disclosure recorded', () => {
    for (const locale of LOCALES) {
      const version = locale === 'pt' ? 'holdout-v8' : 'holdout-v6'
      expect(() => requireEligibleHoldout(version, ledger, locale)).toThrow(
        new RegExp(`${version} is retired for ${locale}: .*tuned the allow list`)
      )
    }
  })

  it('keeps the spent Portuguese holdouts retired', () => {
    for (const version of ['holdout-v6', 'holdout-v7', 'holdout-v8']) {
      expect(() => requireEligibleHoldout(version, ledger, 'pt')).toThrow(
        new RegExp(`${version} is retired for pt`)
      )
    }
  })
})
