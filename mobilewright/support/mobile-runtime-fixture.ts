import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test as base } from '@playwright/test'
import { loadFixture } from './local-backend.mjs'

export type MobilePlatform = 'android' | 'ios'
export type GarmentMaterial = 'cotton' | 'wool'

export interface MobileRuntime {
  readonly platform: MobilePlatform
  readonly deviceId: string
  readonly bundleId: string
  readonly apiBaseUrl: string
  readonly email: string
  readonly shoesId: string | undefined
  readFreshOtp(since: number): string | undefined
  mark(step: string, data?: Record<string, number | boolean>): void
  saveEvidenceScreenshot(name: string, png: Buffer): void
  assertShoesMaterial(expected: GarmentMaterial): Promise<void>
}

const BUNDLE_ID = 'com.couturecast.story68'
const OTP_PATTERN = /^\d{6,10}$/

interface HarnessFixtures {
  identities: { label: string; pending: boolean; email: string }[]
}

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T
}

export function createMobileRuntime(env: NodeJS.ProcessEnv = process.env): MobileRuntime {
  const directory = env.CC68_HARNESS_DIR
  if (!directory) throw new Error('Missing local mobile runtime directory')
  const platform: MobilePlatform = env.MW_PLATFORM === 'ios' ? 'ios' : 'android'
  const deviceId = env.MW_DEVICE ?? ''
  const { identities } = readJson<HarnessFixtures>(join(directory, 'fixtures.json'))
  const account = identities.find((row) => row.label === 'cc68-primary' && !row.pending)
  if (!account) throw new Error('Missing owned synthetic member identity')
  const { otpDir } = readJson<{ otpDir: string }>(join(directory, 'auth-harness.json'))
  const publicBuildEnv = readJson<{ EXPO_PUBLIC_API_BASE_URL: string }>(
    join(directory, 'public-build-env.json')
  )
  const otpFile = join(
    otpDir,
    createHash('sha256').update(account.email).digest('hex') + '.json'
  )
  const shoesId = env.MW_SHOES_ID
  const dbFixture = loadFixture(directory)

  return {
    platform,
    deviceId,
    bundleId: BUNDLE_ID,
    apiBaseUrl: publicBuildEnv.EXPO_PUBLIC_API_BASE_URL,
    email: account.email,
    shoesId,
    readFreshOtp(since: number) {
      try {
        const { code, issuedAt } = readJson<{ code: string; issuedAt: number }>(otpFile)
        if (issuedAt >= since && issuedAt <= Date.now() && OTP_PATTERN.test(code))
          return code
      } catch {
        // The owned auth proxy writes the code file asynchronously after /auth/v1/otp.
      }
      return undefined
    },
    mark(step: string, data: Record<string, number | boolean> = {}) {
      appendFileSync(
        join(directory, 'candidate.jsonl'),
        JSON.stringify({ step, at: Date.now(), ...data }) + '\n',
        { mode: 0o600 }
      )
    },
    saveEvidenceScreenshot(name: string, png: Buffer) {
      writeFileSync(join(directory, `C-${platform}-${name}.png`), png, { mode: 0o600 })
    },
    async assertShoesMaterial(expected: GarmentMaterial) {
      if (!shoesId) throw new Error('Missing seeded MW_SHOES_ID for member flow')
      await dbFixture.material(shoesId, expected)
    },
  }
}

export const test = base.extend<{ mobileRuntime: MobileRuntime }>({
  mobileRuntime: async ({}, use) => {
    await use(createMobileRuntime())
  },
})
