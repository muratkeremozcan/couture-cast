import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { signupResponseSchema } from '@couture/api-client/contracts/http'
import { isWardrobePathSegment } from '@couture/utils'
import type { Page } from '@playwright/test'
import { realSessionSkipReason as harnessSkipReason } from '../../../scripts/e2e-real-session/harness.mjs'
import {
  recordCreatedIdentity,
  recordPendingIdentity,
} from '../../../scripts/e2e-real-session/identities.mjs'
import type { ApiRequestFixture } from './api-test'
import { localMailpitUrl } from '../../../scripts/lib/local-supabase-ports.mjs'
import { syntheticEmail } from '../../../scripts/lib/synthetic-account.mjs'

export type RealCommunityAccount = {
  /** Null when the probe deliberately has no single canonical app account. */
  appUserId: string | null
  authUserId: string
  email: string
  mapping:
    | 'metadata'
    | 'email'
    | 'metadata-without-role'
    | 'metadata-invalid-role'
    | 'no-app-account'
    | 'ambiguous-email'
  issueMode: 'generated' | 'real-email'
  label: string
}

/**
 * Real-session acceptance needs an owned harness: an isolated UUID database, the local Auth
 * proxy and a web build without fixture auth. Normal Playwright runs have none of these, so
 * the specs skip with this reason instead of failing. Under the harness
 * (STORY65_REAL_SESSION_REQUIRED=true) a reason throws instead, so a drifted harness fails
 * the run. The rule lives in `scripts/e2e-real-session/harness.mjs`, where it is unit tested.
 */
export function realSessionSkipReason(): string | undefined {
  return harnessSkipReason(process.env)
}

/**
 * How the first web account receives its sign-in code. The harness passes the mode
 * it resolved in STORY65_REAL_SESSION_OTP_MODE (`real-email` when Mailpit is up);
 * without it, a directory that already holds a real-mail proof uses generated codes.
 */
export function realSessionMailIssueMode(
  directory: string,
  env: NodeJS.ProcessEnv = process.env
): RealCommunityAccount['issueMode'] {
  const mode = env.STORY65_REAL_SESSION_OTP_MODE
  if (mode === 'generated' || mode === 'real-email') return mode
  return fs.existsSync(path.join(directory, 'real-mail-proof.json'))
    ? 'generated'
    : 'real-email'
}

function harnessDirectory() {
  const directory = process.env.STORY65_REAL_SESSION_DIR
  if (!directory) throw new Error('An owned real-session harness is required.')
  const database = new URL(process.env.DATABASE_URL ?? '')
  if (!/^\/tea_community_[a-f0-9]{32}$/.test(database.pathname))
    throw new Error('Real-session fixtures require an isolated UUID database.')
  return directory
}

function adminClient() {
  const origin = new URL(process.env.SUPABASE_URL ?? '')
  if (!['localhost', '127.0.0.1'].includes(origin.hostname))
    throw new Error('Real-session fixtures require local Supabase Auth.')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error('The local Auth Admin fixture credential is unavailable.')
  return createClient(origin.href, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** The app database is disposable. The wardrobe bucket lives on the shared local Auth stack. */
export async function removeRealSessionGarmentObjects(userId: string): Promise<void> {
  harnessDirectory()
  if (!isWardrobePathSegment(userId)) throw new Error('Invalid garment fixture owner.')
  const bucket = adminClient().storage.from('wardrobe-images')
  for (const prefix of [
    `wardrobe/${userId}`,
    `staging/${userId}/garment`,
    `held/${userId}`,
  ]) {
    const { data, error } = await bucket.list(prefix)
    if (error) throw new Error('Could not list the real-session garment fixture objects.')
    // The journey creates a single garment. Directory placeholders carry no object id.
    const paths = data
      .filter((object) => object.id)
      .map((object) => `${prefix}/${object.name}`)
    if (!paths.length) continue
    const removed = await bucket.remove(paths)
    if (removed.error)
      throw new Error('Could not remove the real-session garment fixture objects.')
  }
}

export const realCommunityEmail = () => syntheticEmail('story65-real-')

/** Creates an eligible adult app account through the product signup endpoint. */
export async function signupRealCommunityAppUser(
  apiRequest: ApiRequestFixture,
  email: string
): Promise<string> {
  harnessDirectory()
  const response = await apiRequest({
    method: 'POST',
    baseUrl: 'http://127.0.0.1:4077',
    path: '/api/v1/auth/signup',
    body: { email, birthdate: '1990-06-15' },
  })
  if (response.status !== 201) throw new Error('Owned eligible app signup failed.')
  return signupResponseSchema.parse(response.body).userId
}

/**
 * Node-only local Auth account creation. Admin credentials never enter application code or
 * bundles. Every identity is recorded write-ahead (`scripts/e2e-real-session/identities.mjs`):
 * a pending row before the Auth Admin call, so a worker stopped mid-call still leaves the
 * address for cleanup to resolve, then the full account, which the Auth harness issues OTPs for.
 */
export async function createRealCommunityAuthAccount(options: {
  email: string
  appUserId: string | null
  appMetadata?: Record<string, string>
  mapping: RealCommunityAccount['mapping']
  issueMode?: RealCommunityAccount['issueMode']
  label: string
}): Promise<RealCommunityAccount> {
  const directory = harnessDirectory()
  const admin = adminClient()
  const pending = {
    appUserId: options.appUserId,
    email: options.email,
    mapping: options.mapping,
    issueMode: options.issueMode ?? 'generated',
    label: options.label,
  }
  recordPendingIdentity(directory, pending)
  const { data, error } = await admin.auth.admin.createUser({
    email: options.email,
    email_confirm: true,
    ...(options.appMetadata ? { app_metadata: options.appMetadata } : {}),
  })
  // A failed call leaves the pending row: cleanup finds no user for it and drops it.
  if (error || !data.user) throw new Error('Owned local Auth account creation failed.')
  const account: RealCommunityAccount = { ...pending, authUserId: data.user.id }
  recordCreatedIdentity(directory, account)
  if (data.user.id === options.appUserId)
    throw new Error('The auth/app identity mismatch is required.')
  return account
}

/** An eligible app account whose local Auth sub deliberately differs from the app User.id. */
export async function provisionRealCommunityAccount(
  apiRequest: ApiRequestFixture,
  options: {
    mapping: 'metadata' | 'email'
    issueMode?: RealCommunityAccount['issueMode']
    label: string
  }
): Promise<RealCommunityAccount & { appUserId: string }> {
  const email = realCommunityEmail()
  const userId = await signupRealCommunityAppUser(apiRequest, email)
  const account = await createRealCommunityAuthAccount({
    email,
    appUserId: userId,
    appMetadata:
      options.mapping === 'metadata'
        ? { app_user_id: userId, app_role: 'guardian' }
        : undefined,
    mapping: options.mapping,
    issueMode: options.issueMode,
    label: options.label,
  })
  return { ...account, appUserId: userId }
}

/**
 * Real local Auth OTP issuance and verifyOtp from Node, through the owned harness proxy.
 * Used for identity-mapping probes that need a genuine signed bearer outside the UI.
 */
export async function verifyRealCommunityOtp(
  account: RealCommunityAccount
): Promise<string> {
  const config = JSON.parse(
    fs.readFileSync(path.join(harnessDirectory(), 'auth-harness.json'), 'utf8')
  ) as { proxyUrl: string }
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('The public Auth configuration is unavailable.')
  const auth = createClient(config.proxyUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth
  const issued = await auth.signInWithOtp({
    email: account.email,
    options: { shouldCreateUser: false },
  })
  if (issued.error) throw new Error('Owned OTP issuance failed.')
  const { data, error } = await auth.verifyOtp({
    email: account.email,
    token: readGeneratedCommunityCode(account),
    type: 'email',
  })
  if (error || !data.session) throw new Error('Owned OTP verification failed.')
  if (data.session.user.id !== account.authUserId)
    throw new Error('The verified Auth subject does not match the owned account.')
  return data.session.access_token
}

/**
 * Revokes every refresh token of the session `accessToken` belongs to, server side, through the
 * owned Auth proxy (GoTrue logout, scope global). The browser keeps its stored copy, which is
 * the stale session a closed laptop or a password change leaves behind.
 */
export async function revokeRealSessions(accessToken: string): Promise<void> {
  const config = JSON.parse(
    fs.readFileSync(path.join(harnessDirectory(), 'auth-harness.json'), 'utf8')
  ) as { proxyUrl: string }
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('The public Auth configuration is unavailable.')
  const response = await fetch(`${config.proxyUrl}/auth/v1/logout?scope=global`, {
    method: 'POST',
    headers: { apikey: anonKey, authorization: `Bearer ${accessToken}` },
  })
  if (response.status !== 204)
    throw new Error(`Session revocation failed: ${response.status}`)
}

export function readGeneratedCommunityCode(account: RealCommunityAccount): string {
  const config = JSON.parse(
    fs.readFileSync(path.join(harnessDirectory(), 'auth-harness.json'), 'utf8')
  ) as { otpDir: string }
  const filename = `${createHash('sha256').update(account.email).digest('hex')}.json`
  const value = JSON.parse(
    fs.readFileSync(path.join(config.otpDir, filename), 'utf8')
  ) as {
    code: string
    issuedAt: number
  }
  if (!/^\d{6,10}$/.test(value.code) || Date.now() - value.issuedAt > 120_000)
    throw new Error('A fresh owned OTP is required.')
  return value.code
}

/** Mailpit is a harness dependency; message bodies and codes stay out of test logs. */
export async function readCommunityMailCode(email: string): Promise<string | undefined> {
  // playwright-utils deviation: secret mail content must bypass response-body logging.
  const response = await fetch(`${localMailpitUrl()}/api/v1/messages`)
  if (!response.ok) throw new Error('The local mail catcher is unavailable.')
  const data = (await response.json()) as {
    messages: { ID: string; To: { Address: string }[] }[]
  }
  const message = data.messages.find((row) =>
    row.To.some((recipient) => recipient.Address.toLowerCase() === email.toLowerCase())
  )
  if (!message) return undefined
  const body = await fetch(`${localMailpitUrl()}/api/v1/message/${message.ID}`)
  if (!body.ok) throw new Error('The owned sign-in message could not be read.')
  const content = (await body.json()) as { Text?: string; HTML?: string }
  return `${content.Text ?? ''}\n${content.HTML ?? ''}`.match(/\b(\d{6,10})\b/)?.[1]
}

/** Run the product sign-in UI and its real verifyOtp; no bearer/storage injection. */
export async function signInRealCommunityWeb(
  page: Page,
  account: RealCommunityAccount,
  code: () => Promise<string>
) {
  // playwright-utils deviation: the standard provider issues bypass tokens; this lane proves real OTP UI.
  await page.goto('/signin')
  await page.locator('input[name="email"]').fill(account.email)
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="code"]').waitFor({ state: 'visible' })
  const secret = await code()
  await page.locator('input[name="code"]').fill(secret)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL('http://127.0.0.1:3077/')
}

/**
 * Story 6.17 D10: an address the Google stand-in signs in with. GoTrue creates the Auth user
 * during the OAuth flow, so the address is recorded write-ahead as pending and the run's cleanup
 * deletes whatever user carries it, as it does for a stopped `createUser` call.
 */
export function recordStandInIdentity(email: string, label: string) {
  recordPendingIdentity(harnessDirectory(), {
    appUserId: null,
    email,
    mapping: 'no-app-account',
    issueMode: 'generated',
    label,
  })
}

/**
 * The local Auth users carrying `email` (case-insensitive) with their identity providers. The
 * Admin listing omits identities, so each match is read again by id.
 */
export async function localAuthUsersByEmail(email: string) {
  harnessDirectory()
  const admin = adminClient()
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error('Local Auth Admin listing failed.')
  const matches = data.users.filter(
    (user) => user.email?.toLowerCase() === email.toLowerCase()
  )
  return Promise.all(
    matches.map(async (match) => {
      const read = await admin.auth.admin.getUserById(match.id)
      if (read.error || !read.data.user) throw new Error('Local Auth Admin read failed.')
      return {
        id: match.id,
        providers: (read.data.user.identities ?? [])
          .map((identity) => identity.provider)
          .sort(),
      }
    })
  )
}
