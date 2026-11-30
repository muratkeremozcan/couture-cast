/**
 * Deployed lanes spend Vercel CDN requests, so the preview and production configs select only
 * the @deployed-smoke subset and the local config keeps the whole suite (see
 * playwright/config/deployed-smoke.ts). These tests load each environment's real config and pin
 * that split, and cap the tagged titles so the subset cannot grow back into a full run.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { PlaywrightTestConfig } from '@playwright/test'
import { DEPLOYED_SMOKE_GREP, DEPLOYED_SMOKE_TAG } from '../../config/deployed-smoke'

const configDir = resolve(__dirname, '../../config')
const testsDir = resolve(__dirname, '../../tests')

// 21 tagged titles on 2026-11-30 list 30 tests per deployed lane; the environment skips leave
// about 17 running on preview and 23 on production. Raising the cap is a decision about the
// Hobby CDN request allowance, so explain it in the pull request.
const MAX_TAGGED_TITLES = 24

async function loadConfig(file: string): Promise<PlaywrightTestConfig> {
  vi.resetModules()
  const module = (await import(resolve(configDir, file))) as {
    default: PlaywrightTestConfig
  }
  return module.default
}

function specFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return specFiles(full)
    return entry.name.endsWith('.spec.ts') ? [full] : []
  })
}

function taggedTitles(): string[] {
  return specFiles(testsDir).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        line.includes(DEPLOYED_SMOKE_TAG)
          ? [`${relative(testsDir, file)}:${index + 1}`]
          : []
      )
  )
}

describe('deployed smoke selection', () => {
  it.each(['preview.config.ts', 'prod.config.ts'])(
    '%s runs only @deployed-smoke and still drops @local-lane',
    async (file) => {
      const config = await loadConfig(file)

      expect(config.grep).toEqual(DEPLOYED_SMOKE_GREP)
      expect(config.grepInvert).toEqual(/@local-lane/)
    }
  )

  it('the local config runs the full suite', async () => {
    const config = await loadConfig('local.config.ts')

    expect(config.grep).toBeUndefined()
  })

  it('the tag pattern matches only the tag', () => {
    expect(
      DEPLOYED_SMOKE_GREP.test(`returns status and git metadata ${DEPLOYED_SMOKE_TAG}`)
    ).toBe(true)
    expect(DEPLOYED_SMOKE_GREP.test('returns status and git metadata @local-lane')).toBe(
      false
    )
  })

  it(`tags between 1 and ${MAX_TAGGED_TITLES} titles`, () => {
    const titles = taggedTitles()

    expect(titles.length).toBeGreaterThan(0)
    expect(titles.length, titles.join('\n')).toBeLessThanOrEqual(MAX_TAGGED_TITLES)
  })
})
