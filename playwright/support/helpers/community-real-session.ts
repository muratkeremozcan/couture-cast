import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import {
  guardianInvitationResponseSchema,
  signupResponseSchema,
} from '@couture/api-client/contracts/http'
import { isWardrobePathSegment } from '@couture/utils'
import type { Page } from '@playwright/test'
import { realSessionSkipReason as harnessSkipReason } from '../../../scripts/e2e-real-session/harness.mjs'
import {
  readIdentities,
  recordCreatedIdentity,
  recordPendingIdentity,
  writeIdentities,
} from '../../../scripts/e2e-real-session/identities.mjs'
import type { ApiRequestFixture } from './api-test'
import { finishSignup } from './verified-signup'
import {
  acceptGuardianInvitationAs,
  inviteGuardianAsTeen,
  type GuardianCallResult,
} from './guardian-consent'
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

const REAL_SESSION_API = 'http://127.0.0.1:4077'

/** The Auth user id this run already recorded for `email`, when one exists. */
function recordedAuthUserId(directory: string, email: string): string | undefined {
  const row = readIdentities(directory).find(
    (candidate) => candidate.pending !== true && candidate.email === email
  )
  return typeof row?.authUserId === 'string' ? row.authUserId : undefined
}

/** Replaces the created row for `account.email` in place, so cleanup sees one row per user. */
function replaceRecordedIdentity(directory: string, account: RealCommunityAccount) {
  const rows = readIdentities(directory)
  const index = rows.findIndex(
    (row) => row.pending !== true && row.email === account.email
  )
  if (index === -1) rows.push(account)
  else rows[index] = account
  writeIdentities(directory, rows)
}

/**
 * A real signed session for an Auth user this run created, minted from Node: Auth Admin issues
 * a magic link token hash and `verifyOtp` exchanges it, so the bearer is a genuine verified
 * identity. It goes straight to Supabase, so the harness proxy records no OTP for it.
 */
async function mintRealSessionBearer(email: string, authUserId: string): Promise<string> {
  const link = await adminClient().auth.admin.generateLink({ type: 'magiclink', email })
  const tokenHash = link.data?.properties?.hashed_token
  if (link.error || !tokenHash) throw new Error('Owned sign-in token issuance failed.')
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('The public Auth configuration is unavailable.')
  const auth = createClient(new URL(process.env.SUPABASE_URL ?? '').href, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth
  const { data, error } = await auth.verifyOtp({
    token_hash: tokenHash,
    type: 'magiclink',
  })
  if (error || !data.session) throw new Error('Owned sign-in token verification failed.')
  if (data.session.user.id !== authUserId)
    throw new Error('The verified Auth subject does not match the owned account.')
  return data.session.access_token
}

/**
 * Creates an app account the way the product does since Story 8.1: a verified Auth identity
 * for the address first (recorded write-ahead like every harness identity), then the finish
 * step `POST /api/v1/auth/signup/federated` with that identity's bearer and the birthdate.
 * The row is bound to the identity, so a later `createRealCommunityAuthAccount` for the same
 * address reuses that Auth user instead of creating a second one.
 *
 * `_apiRequest` stays for the existing call sites. The finish call goes through plain fetch
 * (playwright-utils deviation) so the minted bearer never reaches request logs.
 */
export async function signupRealCommunityAppUser(
  _apiRequest: ApiRequestFixture,
  email: string,
  birthdate = '1990-06-15'
): Promise<string> {
  const directory = harnessDirectory()
  const account = await createRealCommunityAuthAccount({
    email,
    appUserId: null,
    mapping: 'email',
    label: 'verified-signup',
  })
  const bearer = await mintRealSessionBearer(email, account.authUserId)
  const finish = await finishSignup(REAL_SESSION_API, bearer, { birthdate })
  if (finish.status !== 201)
    throw new Error(`Owned verified signup finish answered ${finish.status}.`)
  const appUserId = signupResponseSchema.parse(finish.body).userId
  if (appUserId === account.authUserId)
    throw new Error('The auth/app identity mismatch is required.')
  replaceRecordedIdentity(directory, { ...account, appUserId })
  return appUserId
}

/**
 * Story 8.1 AC7: the teen invites a guardian from Node with the teen's own verified bearer, as
 * the finish step's invite does. Fails unless the API answers 201; returns the invitation link.
 */
export async function inviteGuardianAsRealTeen(
  teen: RealCommunityAccount & { appUserId: string },
  guardianEmail: string
): Promise<string> {
  const bearer = await mintRealSessionBearer(teen.email, teen.authUserId)
  const invitation = await inviteGuardianAsTeen(REAL_SESSION_API, bearer, {
    teenId: teen.appUserId,
    guardianEmail,
    consentLevel: 'full_access',
  })
  if (invitation.status !== 201)
    throw new Error(`Owned guardian invitation answered ${invitation.status}.`)
  return guardianInvitationResponseSchema.parse(invitation.body).invitationLink
}

/**
 * Story 8.1 AC7: the invited guardian accepts from Node with a verified identity for the invited
 * address, which is what the accept screen holds once its email code verifies. The address is
 * recorded write-ahead like every harness identity, so the run's cleanup deletes its Auth user.
 */
export async function acceptGuardianInvitationAsInvitee(
  token: string,
  guardianEmail: string,
  label = 'guardian-invitee'
): Promise<GuardianCallResult> {
  const guardian = await createRealCommunityAuthAccount({
    email: guardianEmail,
    appUserId: null,
    mapping: 'no-app-account',
    label,
  })
  const bearer = await mintRealSessionBearer(guardianEmail, guardian.authUserId)
  return acceptGuardianInvitationAs(REAL_SESSION_API, bearer, token)
}

/**
 * Node-only local Auth account creation. Admin credentials never enter application code or
 * bundles. Every identity is recorded write-ahead (`scripts/e2e-real-session/identities.mjs`):
 * a pending row before the Auth Admin call, so a worker stopped mid-call still leaves the
 * address for cleanup to resolve, then the full account, which the Auth harness issues OTPs for.
 *
 * Story 8.1: an address that already signed up through `signupRealCommunityAppUser` owns a
 * verified Auth user; that user is reused (its app metadata applied) and its row rewritten
 * with this account's mapping and label.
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
  const existing = recordedAuthUserId(directory, options.email)
  if (existing) {
    if (options.appMetadata) {
      const updated = await admin.auth.admin.updateUserById(existing, {
        app_metadata: options.appMetadata,
      })
      if (updated.error) throw new Error('Owned local Auth metadata update failed.')
    }
    const account: RealCommunityAccount = { ...pending, authUserId: existing }
    replaceRecordedIdentity(directory, account)
    if (existing === options.appUserId)
      throw new Error('The auth/app identity mismatch is required.')
    return account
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

/**
 * Story 8.1 AC8: a public-key Auth client through the owned harness proxy, as any visitor (or
 * an attacker) holding the published anon key has. Nothing here is privileged.
 */
export function realSessionPublicAuth() {
  const config = JSON.parse(
    fs.readFileSync(path.join(harnessDirectory(), 'auth-harness.json'), 'utf8')
  ) as { proxyUrl: string }
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('The public Auth configuration is unavailable.')
  return createClient(config.proxyUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth
}

/** Deletes every Mailpit message to `email`, so the next code read is the next one sent. */
export async function discardCommunityMail(email: string): Promise<number> {
  const response = await fetch(`${localMailpitUrl()}/api/v1/messages`)
  if (!response.ok) throw new Error('The local mail catcher is unavailable.')
  const data = (await response.json()) as {
    messages: { ID: string; To: { Address: string }[] }[]
  }
  const ids = data.messages
    .filter((row) =>
      row.To.some((recipient) => recipient.Address.toLowerCase() === email.toLowerCase())
    )
    .map((row) => row.ID)
  if (ids.length === 0) return 0
  const deleted = await fetch(`${localMailpitUrl()}/api/v1/messages`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ IDs: ids }),
  })
  if (!deleted.ok) throw new Error('The local mail catcher refused the delete.')
  return ids.length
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
 * Story 8.1: the signup page's email step. The address proves itself with a real code from the
 * owned Auth proxy (the account must be recorded first, with no app account yet), and the app
 * then routes to the finish step, which asks the birthdate.
 */
export async function proveAddressOnSignup(page: Page, account: RealCommunityAccount) {
  // playwright-utils deviation: the standard provider issues bypass tokens; this lane proves real OTP UI.
  const form = page.getByTestId('signup-email-code-form')
  await form.locator('input[name="email"]').fill(account.email)
  await form.locator('button[type="submit"]').click()
  const code = form.locator('input[name="code"]')
  await code.waitFor({ state: 'visible' })
  await code.fill(readGeneratedCommunityCode(account))
  await form.locator('button[type="submit"]').click()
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
 * Story 8.1: an address that signs up through the app with an email code (the signup screen,
 * a guardian accepting an invitation). The Auth user does not exist until the app's OTP request
 * creates it, so the address is recorded write-ahead as a pending `real-email` row: the Auth
 * harness forwards that request to local Auth, which creates the user and mails the code to
 * Mailpit, and the run's cleanup deletes whatever user carries the address.
 */
export function recordSignupIdentity(email: string, label: string) {
  recordPendingIdentity(harnessDirectory(), {
    appUserId: null,
    email,
    mapping: 'no-app-account',
    issueMode: 'real-email',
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
