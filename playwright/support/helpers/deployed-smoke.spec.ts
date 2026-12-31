/**
 * Deployed lanes spend Vercel CDN requests, so the preview and production configs select only
 * the @deployed-smoke subset and the local config keeps the whole suite (see
 * playwright/config/deployed-smoke.ts). These tests load each environment's real config, then
 * list what each deployed lane would run: a tagged describe or loop can select many cases, so
 * the cap applies to the expanded list. Listing makes no network requests.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { PlaywrightTestConfig } from '@playwright/test'
import { DEPLOYED_SMOKE_GREP, DEPLOYED_SMOKE_TAG } from '../../config/deployed-smoke'

const repoRoot = resolve(__dirname, '../../..')
const configDir = resolve(repoRoot, 'playwright/config')

// 37 listed tests per deployed lane on 2026-11-30; environment skips leave about 19 running on
// preview and 27 on production. Raising the cap is a decision about the Hobby CDN request
// allowance, so explain it in the pull request.
const MAX_LISTED_TESTS = 40

// Checks only a deployment can make: build metadata, the API behind it, storage uploads past
// the Vercel body cap, and the production synthetic member.
const REQUIRED_SPECS = [
  'web-health-sha.spec.ts',
  'api/api-health.spec.ts',
  'wardrobe-upload-deployed.spec.ts',
  'prod-synthetic-member.prod.spec.ts',
]

async function loadConfig(file: string): Promise<PlaywrightTestConfig> {
  vi.resetModules()
  const module = (await import(resolve(configDir, file))) as {
    default: PlaywrightTestConfig
  }
  return module.default
}

function listDeployedLane(testEnv: 'preview' | 'prod') {
  const listed = spawnSync('npx', ['playwright', 'test', '--list'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      TEST_ENV: testEnv,
      WEB_E2E_BASE_URL: 'https://web.invalid',
      API_BASE_URL: 'https://api.invalid',
    },
  })
  expect(listed.status, listed.stderr).toBe(0)
  const total = /Total: (\d+) tests? in \d+ files?/.exec(listed.stdout)
  expect(total, listed.stdout).not.toBeNull()
  return { count: Number(total?.[1]), stdout: listed.stdout }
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

  // Playwright records an assertion message as the step's title on a passing run too, so it
  // reaches the HTML report, where the artifact scan refuses a JWT. A signed storage URL
  // carries one.
  it.each(['allocationBody', 'commitBody'])(
    'the deployed upload case redacts %s before it becomes a message',
    (body) => {
      const source = readFileSync(
        resolve(repoRoot, 'playwright/tests/wardrobe-upload-deployed.spec.ts'),
        'utf8'
      )
      const uses = source.match(new RegExp(`JSON\\.stringify\\(${body}\\)`, 'g'))

      expect(uses).toHaveLength(1)
      expect(source).toContain(`redactSecrets(JSON.stringify(${body}), [])`)
    }
  )

  it.each(['preview', 'prod'] as const)(
    `the %s lane lists between 1 and ${MAX_LISTED_TESTS} tests, the required checks among them`,
    (testEnv) => {
      const { count, stdout } = listDeployedLane(testEnv)

      expect(count).toBeGreaterThan(0)
      expect(count, stdout).toBeLessThanOrEqual(MAX_LISTED_TESTS)
      for (const spec of REQUIRED_SPECS) expect(stdout).toContain(`› ${spec}:`)
    },
    120_000
  )
})
