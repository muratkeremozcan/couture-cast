/**
 * The synthetic member every mobile end-to-end runner signs in as: created through the real API,
 * seeded, and removed. `scripts/run-maestro.mjs` and the Mobilewright `member` fixture both use it,
 * so one change to the seed reaches both. Callers pass a context, because the Prisma client and the
 * shared packages exist only after the caller has prepared them.
 *
 * It calls the API with `fetch`, because the Maestro runner is a plain Node script and cannot use
 * the playwright-utils fixtures the specs use.
 *
 * @typedef {{
 *   apiBaseUrl: string,
 *   auth: () => { url: string, anonKey: string, serviceRoleKey: string },
 *   withPrisma: <T>(work: (prisma: any) => Promise<T>) => Promise<T>,
 *   cleanupComments: (tx: any, commentIds: string[]) => Promise<void>,
 *   newEmail?: () => string,
 *   onOwned?: (resource: { kind: string, id: string, bucket?: string }) => void,
 *   deadline?: number,
 * }} MobileE2EContext
 *   `newEmail` and `onOwned` let a caller list everything this module creates, as soon as its id is
 *   known. `deadline` ends the whole seed, requests and database writes included; without it the
 *   seed has five minutes.
 *
 * @typedef {{
 *   accessToken: string,
 *   userId: string,
 *   authUserId?: string,
 *   email?: string,
 *   garmentIds?: string[],
 * }} MobileE2EMember
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { CLEANUP_REQUEST_MS, cleanupFetch } from './cleanup-fetch.mjs'
import {
  mobileE2EBaselineLocationRequestBody,
  removeMobileE2EPremiumRows,
} from './mobile-e2e-flow-state.mjs'
import { buildMobileE2EAccessToken } from './mobile-e2e-token.mjs'
import { syntheticEmail } from './synthetic-account.mjs'
import {
  VerifiedSignupError,
  createVerifiedIdentity,
  deleteAuthUser,
  findAuthUserId,
  finishSignup,
} from './verified-signup.mjs'

/**
 * The bucket and path behind a signed upload address, as a resource to record. Wardrobe and
 * community uploads share the shape.
 *
 * @param {string} uploadUrl
 */
export const uploadedFile = (uploadUrl) => {
  const match = new URL(uploadUrl).pathname.match(
    /\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/
  )
  if (!match) throw new Error('Mobile E2E upload address could not be read')
  return { kind: 'file', bucket: match[1], id: decodeURIComponent(match[2]) }
}

const SEED_LIMIT_MS = 300_000
/** The cleanup of the rows. Longer than one request, because it deletes the Auth user too. */
const CLEANUP_ROWS_MS = 10_000

const timeLeft = (deadline, what) => {
  const left = deadline - Date.now()
  if (left <= 0) throw new Error(`Mobile E2E ${what} deadline passed`)
  return left
}

/**
 * One transaction that is committed before the deadline or not at all. The time is read again once
 * the transaction has started, and Postgres cancels a statement that would outlast it.
 */
const transactionUntil = ({ withPrisma }, deadline, what, work) =>
  withPrisma((prisma) => {
    const left = timeLeft(deadline, what)
    return prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `SET LOCAL statement_timeout = ${timeLeft(deadline, what)}`
        )
        const result = await work(tx)
        timeLeft(deadline, what)
        return result
      },
      { maxWait: left, timeout: left }
    )
  })

/**
 * The only two ways the seed reaches the backend. Both end at its deadline, in flight or not, and
 * both note the step, so an error can say where the seed stopped.
 */
const seedClient = (context, deadline) => {
  const progress = { step: 'start' }
  const enter = (step) => {
    progress.step = step
    return timeLeft(deadline, 'seed')
  }
  /** @type {typeof fetch} */
  const request = (url, init = {}) => {
    // A signup that fails deletes its Auth user, also when the deadline is what failed it.
    if (init.method === 'DELETE') return cleanupFetch(url, init)
    const left = enter(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
    return fetch(url, { ...init, signal: AbortSignal.timeout(left) })
  }
  const write = (step, work) => {
    enter(step)
    return transactionUntil(context, deadline, 'seed', work)
  }
  const requestJson = async (url, init) => {
    const response = await request(url, init)
    const text = await response.text()
    if (!response.ok)
      throw new Error(
        `Mobile E2E setup request failed (${response.status} ${url}): ${text}`
      )
    return text ? JSON.parse(text) : undefined
  }
  return { progress, enter, request, requestJson, write, deadline }
}

/**
 * Seed the one event `deep-link-handling.yaml` needs.
 *
 * That flow opens `?source=notification&type=severe_weather&alertId=alert-777`
 * and expects the Home screen to focus the matching alert. The app resolves the
 * target from `GET /api/v1/events/poll`, matching on the event id, so an
 * `alert:weather` envelope with exactly that id has to exist for the fixture
 * user. Nothing produced one: real envelopes come from the weather-alert fanout
 * worker, which needs a live alert to process, and `alert-777` was only ever a
 * fixture id in the mobile unit tests. The flow was asserting against data that
 * has never existed on a real server.
 *
 * Seeding it here rather than in `packages/db/prisma/seeds` keeps it attached to
 * the fixture user the runner creates and tears down, so it cannot leak into
 * another flow or outlive the run. The payload matches `alertWeatherEventSchema`
 * in `packages/api-client`; if that contract changes, `safeParse` in
 * `resolveWeatherAlertDeepLinkTarget` drops the event and this flow fails loudly.
 */
/**
 * The envelope id is per user, not a fixed literal.
 *
 * `alert-777` was a single hardcoded primary key, so two runners seeding at the
 * same time would `upsert` the same row and the second would re-own the first
 * shard's alert. `deep-link-handling.yaml` reads the id from `WEATHER_ALERT_ID`
 * rather than hardcoding it, for the same reason the capsule id became
 * per-user.
 *
 * @param {string} userId
 * @returns {string}
 */
export const mobileE2EWeatherAlertId = (userId) => `alert-777-${userId}`

const seedMobileE2EWeatherAlert = ({ write }, identity) =>
  write('weather alert', async (prisma) => {
    const payload = {
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      userId: identity.userId,
      data: {
        alertType: 'severe',
        location: 'Chicago',
        message: 'Severe winter storm warning for the Chicago area.',
        severity: 'critical',
      },
    }

    await prisma.eventEnvelope.upsert({
      where: { id: mobileE2EWeatherAlertId(identity.userId) },
      update: { channel: 'alert:weather', payload, user_id: identity.userId },
      create: {
        id: mobileE2EWeatherAlertId(identity.userId),
        channel: 'alert:weather',
        payload,
        user_id: identity.userId,
      },
    })
  })

/**
 * Give the fixture user a small wardrobe, through the real upload path.
 *
 * The capsule flows need garments to select and the fixture user owns none.
 * Garments only ever appeared because `garment-capture-flow` and
 * `garment-smart-tagging-flow` create them, and both sort AFTER
 * `garment-capsule-*` alphabetically, so in the suite's own stable order the
 * capsule builder always opened on "Garments (0 of 10 selected)" and reported
 * `garment-checkbox-.*` "not found" on a screen that was working perfectly.
 * That is exactly the sibling-ordering dependency this runner's flow-discovery
 * comment forbids.
 *
 * This deliberately drives the same three public endpoints the app itself uses
 * -- declare, upload bytes, commit -- rather than inserting `GarmentItem` rows
 * with Prisma. Inserting rows directly produced garments whose `object_path`
 * pointed at storage objects that did not exist, and `toResponse` in
 * `wardrobe.service.ts` signs a read URL for every garment with no fallback, so
 * `GET /api/v1/wardrobe/garments` answered 503 STORAGE_PERMISSION_DENIED for
 * the whole list. A fixture that cannot survive the app's own read path is not
 * a fixture, and weakening that signing behaviour to accommodate one would have
 * hidden a genuine failure mode.
 *
 * The bundled silhouette fixture is reused as the image: it is a real PNG and
 * clears the contract's 256px minimum.
 */
const MOBILE_E2E_GARMENT_COUNT = 4
// Members of the `GarmentCategory` enum in packages/db/prisma/schema.prisma.
const MOBILE_E2E_GARMENT_CATEGORIES = ['top', 'bottom', 'outerwear', 'shoes']
const MOBILE_E2E_GARMENT_FIXTURE = new URL(
  '../../apps/mobile/assets/images/silhouette-my-form-fixture.png',
  import.meta.url
)

const readPngDimensions = (bytes) => {
  if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Mobile E2E garment fixture is not a PNG')
  }
  return { widthPx: bytes.readUInt32BE(16), heightPx: bytes.readUInt32BE(20) }
}

/**
 * Poll the wardrobe list until a garment has left analysis.
 *
 * `awaiting_tags` means the worker has produced suggestions and the tags PATCH
 * will be accepted; `ready` means someone already confirmed them. Anything else
 * is still in flight.
 */
const waitForGarmentAnalysis = async (
  { requestJson, deadline },
  apiBaseUrl,
  authorization,
  garmentId
) => {
  let lastStatus = 'unknown'
  while (Date.now() < deadline) {
    const listed = await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
      headers: { authorization },
    })
    const garment = (listed?.data ?? []).find((item) => item?.id === garmentId)
    lastStatus = garment?.status ?? 'missing'
    if (lastStatus === 'awaiting_tags' || lastStatus === 'ready') {
      return lastStatus
    }
    if (lastStatus === 'failed') {
      throw new Error(`Mobile E2E garment ${garmentId} failed analysis`)
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(
    `Mobile E2E garment ${garmentId} never left analysis (last status: ${lastStatus})`
  )
}

const seedMobileE2EGarments = async (client, { apiBaseUrl, onOwned }, identity) => {
  const { request, requestJson } = client
  const createdGarmentIds = []
  const bytes = fs.readFileSync(MOBILE_E2E_GARMENT_FIXTURE)
  const { widthPx, heightPx } = readPngDimensions(bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const authorization = `Bearer ${identity.accessToken}`

  for (let index = 0; index < MOBILE_E2E_GARMENT_COUNT; index += 1) {
    const session = await requestJson(`${apiBaseUrl}/api/v1/wardrobe/upload-url`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({
        fileSizeBytes: bytes.length,
        mimeType: 'image/png',
        sha256,
        widthPx,
        heightPx,
      }),
    })

    const { garmentId, uploadSessionId, uploadUrl, uploadToken } = session?.data ?? {}
    if (!garmentId || !uploadSessionId || !uploadUrl || !uploadToken) {
      throw new Error('Mobile E2E upload session response was missing fields')
    }

    onOwned?.({ kind: 'garment', id: garmentId })
    onOwned?.(uploadedFile(uploadUrl))

    // The storage signed upload URL, used as given, with the headers the apps send.
    const uploadResponse = await request(uploadUrl, {
      method: 'PUT',
      headers: {
        authorization,
        'content-type': 'image/png',
        'x-upload-token': uploadToken,
      },
      body: bytes,
    })
    if (!uploadResponse.ok) {
      throw new Error(
        `Mobile E2E garment upload failed (${uploadResponse.status} ${await uploadResponse.text()})`
      )
    }

    await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({
        garmentId,
        uploadSessionId,
        hasCropping: false,
        hasBgCleanup: false,
      }),
    })

    // Wait for analysis to finish before confirming tags.
    //
    // The commit kicks off the tagging worker, and `PATCH .../tags` answers 409
    // GARMENT_ANALYSIS_PENDING until it has produced suggestions. The mobile app
    // polls for exactly this (`pollGarmentUntilSettled`), so the seed does too
    // rather than sleeping a hopeful fixed interval.
    await waitForGarmentAnalysis(client, apiBaseUrl, authorization, garmentId)

    // Confirm tags, which is what moves a garment to `ready`.
    //
    // A committed-but-untagged garment is not "available": the capsule builder
    // treats it as removed and blocks the save with "N garments are no longer
    // available and have been removed. Choose replacements before saving."
    // Committing alone therefore produced a seeded capsule that could never be
    // saved. This is the same PATCH the tagging modal issues when a user
    // confirms the suggestions.
    await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments/${garmentId}/tags`, {
      method: 'PATCH',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({
        category:
          MOBILE_E2E_GARMENT_CATEGORIES[index % MOBILE_E2E_GARMENT_CATEGORIES.length],
        material: 'cotton',
        comfortRange: 'mild',
      }),
    })

    createdGarmentIds.push(garmentId)
  }

  return createdGarmentIds
}

/**
 * Give the fixture user one saved capsule.
 *
 * `garment-capsule-repair-flow` opens the capsule library and edits the first
 * capsule it finds. The fixture user has none: `garment-capsule-create-flow` is
 * the only flow that makes one, and it deletes it again through the UI as its
 * own cleanup, so the repair flow found an empty library and reported
 * `edit-capsule-button-.*` "not found" no matter which order the two ran in.
 *
 * Two garments, matching the flow's premise that a capsule holds a set it can
 * repair. Deleted with the user: `OutfitCapsule` and `OutfitCapsuleGarment`
 * both cascade from `User`, and the runner's teardown removes the user.
 */
/**
 * Namespaced per user, never a fixed constant.
 *
 * A shared id meant each run's upsert re-pointed the SAME capsule row at the new
 * fixture user while its existing `OutfitCapsuleGarment` rows still referenced
 * the previous user's garments. That join's foreign key is composite on
 * (garment_id, user_id), so re-owning the capsule orphaned them and the upsert
 * died on `OutfitCapsuleGarment_garment_id_user_id_fkey`. Per-user ids cannot
 * collide, and they are removed with the user by the existing cascade.
 */
export const mobileE2ECapsuleId = (userId) => `mobile-e2e-capsule-${userId}`

/**
 * The seeded capsule's saved date, fixed. Looks shows it as "Saved <month> <day>" (no year,
 * `useLooksTileStateText`), so a run-day date moved the CC-7.9 Looks baselines every day
 * (PR 347: Saved Nov 26 against Saved Dec 2). Noon UTC keeps the same day in every zone a
 * device runs in. The 2026-12-02 baselines show this date.
 */
const MOBILE_E2E_CAPSULE_CREATED_AT = new Date('2026-12-02T12:00:00.000Z')

const seedMobileE2ECapsule = ({ write }, { onOwned }, identity, garmentIds) =>
  write('capsule', async (prisma) => {
    const capsuleId = mobileE2ECapsuleId(identity.userId)
    onOwned?.({ kind: 'capsule', id: capsuleId })
    await prisma.outfitCapsule.upsert({
      where: { id: capsuleId },
      update: {
        name: 'Maestro seeded capsule',
        user_id: identity.userId,
        occasions: ['casual'],
        created_at: MOBILE_E2E_CAPSULE_CREATED_AT,
      },
      create: {
        id: capsuleId,
        user_id: identity.userId,
        created_at: MOBILE_E2E_CAPSULE_CREATED_AT,
        name: 'Maestro seeded capsule',
        description: 'Seeded so the repair flow has a capsule to open.',
        // Required: `occasions` is a non-nullable `CapsuleOccasion[]`, so
        // omitting it is a null-constraint violation rather than an empty list.
        occasions: ['casual'],
      },
    })

    // Garments are read back from the database rather than taken from the API
    // responses. The join's foreign key is on (garment_id, user_id), so it can
    // only be satisfied by rows this connection can actually see -- reading them
    // back proves that, and fails loudly here rather than as an opaque FK
    // violation if the API ever wrote somewhere else.
    const ownedGarments = await prisma.garmentItem.findMany({
      where: { user_id: identity.userId, retention_status: 'active' },
      select: { id: true },
      orderBy: { created_at: 'asc' },
      take: 2,
    })
    if (ownedGarments.length < 2) {
      throw new Error(
        `Mobile E2E capsule seed expected 2 garments for ${identity.userId}, found ${ownedGarments.length}` +
          ` (seeded ids: ${garmentIds.join(', ') || 'none'})`
      )
    }

    for (const [index, garment] of ownedGarments.entries()) {
      const garmentId = garment.id
      await prisma.outfitCapsuleGarment.upsert({
        where: {
          capsule_id_garment_id: {
            capsule_id: capsuleId,
            garment_id: garmentId,
          },
        },
        update: { garment_order: index },
        create: {
          capsule_id: capsuleId,
          user_id: identity.userId,
          garment_id: garmentId,
          garment_order: index,
        },
      })
    }
  })

/**
 * The community beta arm, as `community-analytics.ts` assigns it:
 * `sha256('community-experiment:' + userId)[0] % 2`, even is `auto`.
 *
 * @param {string} userId
 * @returns {'auto' | 'all'}
 */
const communityExperimentArm = (userId) =>
  createHash('sha256').update(`community-experiment:${userId}`).digest().readUInt8(0) %
    2 ===
  0
    ? 'auto'
    : 'all'

/**
 * A new app user id on the `auto` arm, in the shape the database gives them. Only `auto` serves the
 * viewer's band, so only there can `location-capture.yaml` read the band a saved location resolves,
 * and only there is the no-location notice reachable.
 */
const autoArmUserId = () => {
  for (let tried = 0; tried < 1000; tried += 1) {
    const userId = `c${randomBytes(12).toString('hex')}`
    if (communityExperimentArm(userId) === 'auto') return userId
  }
  throw new Error('None of 1000 random user ids is on the auto arm')
}

/**
 * Signs the member up under an app user id chosen before the signup, so its arm is known.
 *
 * The API finishes a signup on an existing row when the verified address already has one without a
 * birthdate. An accepted guardian invitation leaves such a row. The seed writes that row, and the
 * real signup then binds the Auth user, stores the birthdate and answers with the same id. The API
 * still assigns the arm from the id, as it does for everyone.
 *
 * Story 8.1: a signup is a verified Supabase identity on the local Auth the API verifies against,
 * then the finish step (`scripts/lib/verified-signup.mjs`). The Auth Admin key stays in this process.
 */
const signUpMobileE2EMember = async ({ request, write }, context, identity) => {
  const { userId, email } = identity
  context.onOwned?.({ kind: 'user', id: userId })
  await write('app user row', (tx) => tx.user.create({ data: { id: userId, email } }))
  const { authUserId, accessToken } = await createVerifiedIdentity(
    email,
    context.auth(),
    { fetchImpl: request }
  )
  identity.authUserId = authUserId
  context.onOwned?.({ kind: 'auth', id: authUserId })
  const { status, body } = await finishSignup({
    apiBaseUrl: context.apiBaseUrl,
    accessToken,
    body: { birthdate: '2000-01-15' },
    fetchImpl: request,
  })
  const signup = /** @type {any} */ (body)
  if (status !== 201 || !signup?.userId) throw new VerifiedSignupError('finish', status)
  if (signup.userId === userId) return
  // The answer proves nothing about whose id that is. The cleanup looks by address.
  throw new Error(
    `Mobile E2E signup answered user ${signup.userId} (${communityExperimentArm(signup.userId)} arm)`
  )
}

/**
 * A new member with a location, a ritual, an alert, garments and one capsule. A seed step that
 * throws removes the member before the error leaves here. The error names the step, the time and
 * the member's id.
 *
 * @param {MobileE2EContext} context
 * @returns {Promise<Required<MobileE2EMember>>}
 */
export const createMobileE2EMember = async (context) => {
  const { apiBaseUrl, newEmail = () => syntheticEmail('mobile-e2e-') } = context
  const started = Date.now()
  const client = seedClient(context, context.deadline ?? started + SEED_LIMIT_MS)
  const { requestJson } = client
  const userId = autoArmUserId()
  const accessToken = buildMobileE2EAccessToken(userId)
  const authorization = `Bearer ${accessToken}`
  const identity = {
    userId,
    authUserId: '',
    email: newEmail(),
    accessToken,
    garmentIds: [],
  }

  try {
    await signUpMobileE2EMember(client, context, identity)

    // The same place `restoreMobileE2EBaselineLocation` puts back after a flow
    // that changes it, so every flow reads one baseline whatever ran before it.
    await requestJson(`${apiBaseUrl}/api/v1/locations`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
      },
      body: JSON.stringify(mobileE2EBaselineLocationRequestBody()),
    })

    await requestJson(`${apiBaseUrl}/api/v1/ritual?locale=en-US`, {
      headers: { authorization },
    })

    await seedMobileE2EWeatherAlert(client, identity)
    const garmentIds = await seedMobileE2EGarments(client, context, identity)
    await seedMobileE2ECapsule(client, context, identity, garmentIds)

    // Hand two specific garment ids to the flows, the same way WEATHER_ALERT_ID
    // is handed over. Flows that need "two different garments" were selecting
    // `garment-checkbox-.*` by `index: 0` and `index: 1`, and `index` resolves
    // against what is CURRENTLY RENDERED: with ten seeded garments the list is
    // virtualized, so the second tap was landing somewhere other than the second
    // garment. Nothing caught it, because the flow asserted no count -- the
    // builder sat on `Garments (1 of 10 selected)` while the flow believed it
    // had selected two, and every later step still passed.
    identity.garmentIds = garmentIds
    client.enter('return')

    return identity
  } catch (cause) {
    const facts = `at ${client.progress.step} after ${Date.now() - started} ms, user ${userId}`
    const message = `${cause.message} (${facts})`
    try {
      await removeMobileE2EMember(context, identity)
    } catch (cleanupError) {
      throw new Error(`${message}; its cleanup failed: ${cleanupError.message}`, {
        cause,
      })
    }
    throw new Error(message, { cause })
  }
}

/** The API also has the stored photos deleted. The whole part has the time of one request. */
const deleteGarmentsThroughApi = async (apiBaseUrl, accessToken) => {
  const signal = AbortSignal.timeout(CLEANUP_REQUEST_MS)
  const authorization = `Bearer ${accessToken}`
  const wardrobeResponse = await fetch(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
    headers: { authorization },
    signal,
  })
  if (!wardrobeResponse.ok) return
  const wardrobe = await wardrobeResponse.json()
  const garments = Array.isArray(wardrobe?.data) ? wardrobe.data : []
  for (const garment of garments) {
    if (typeof garment?.id !== 'string') continue
    const deletionResponse = await fetch(
      `${apiBaseUrl}/api/v1/wardrobe/garments/${garment.id}`,
      { method: 'DELETE', headers: { authorization }, signal }
    )
    if (deletionResponse.status !== 204) {
      throw new Error(
        `Mobile E2E garment cleanup failed (${deletionResponse.status} ${garment.id})`
      )
    }
  }
}

/**
 * Deletes from every table that a deleted user would take along through its foreign key, such as
 * capsules. Replica mode turns those keys off, so without this their rows would stay ownerless.
 */
const deleteCascadingRows = async (tx, userId) => {
  const columns = await tx.$queryRawUnsafe(`
    SELECT c.conrelid::regclass::text AS "table", a.attname::text AS "column"
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass AND c.confdeltype = 'c'`)
  for (const { table, column } of columns) {
    // eslint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
    await tx.$executeRawUnsafe(`DELETE FROM ${table} WHERE "${column}" = $1`, userId)
  }
}

/**
 * The app users that are this member: the id it was given and whatever its address has. A caller
 * that knows only an id, such as the guest cleanup, gets that id. Throws when the id belongs to
 * another address or Auth user.
 */
const memberUserIds = async (tx, { userId, email, authUserId }) => {
  if (!email) return [userId]
  const rows = await tx.user.findMany({
    where: { OR: [{ id: userId }, { email }] },
    select: { id: true, email: true, auth_user_id: true },
  })
  for (const row of rows)
    if (row.email !== email || (row.auth_user_id && row.auth_user_id !== authUserId))
      throw new Error(`Mobile E2E user ${row.id} belongs to someone else`)
  return [...new Set([userId, ...rows.map((row) => row.id)])]
}

/**
 * Deletes the Auth user and every row that names the member, under the lock a signup takes for the
 * address (`lockAddress` in `auth.service.ts`). A signup that is still running ends first, so its
 * rows are seen here. One that comes later finds no Auth user, so it creates nothing.
 */
const deleteMember = (context, identity) =>
  transactionUntil(context, Date.now() + CLEANUP_ROWS_MS, 'cleanup', async (tx) => {
    if (identity.email)
      await tx.$executeRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext('user_email:' || $1))",
        identity.email.toLowerCase()
      )
    const userIds = await memberUserIds(tx, identity)
    // A failure is reported by the part that tries again after this one.
    await deleteMemberAuthUser(context, identity).catch(() => undefined)
    for (const userId of userIds) {
      // Rows that refer to the user wait for this lock and then fail, because the user is gone.
      // eslint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
      await tx.$executeRawUnsafe('SELECT id FROM "User" WHERE id = $1 FOR UPDATE', userId)
      // eslint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
      await deleteUserRows(context, tx, userId)
    }
  })

/**
 * Story 8.1: the verified Auth user the member was minted with. A seed that stopped before Auth
 * answered has no id for it, so the address finds it. A guest account's Auth user is deleted by its
 * own cleanup, which passes neither.
 */
const deleteMemberAuthUser = async (context, { authUserId, email }) => {
  const options = { fetchImpl: cleanupFetch }
  const id =
    authUserId || (email && (await findAuthUserId(context.auth(), email, options)))
  if (id) await deleteAuthUser(context.auth(), id, options)
}

/** Deletes every row that names one app user. */
const deleteUserRows = async ({ cleanupComments }, tx, userId) => {
  const garments = await tx.garmentItem.findMany({
    where: { user_id: userId },
    select: { id: true },
  })
  const garmentIds = garments.map((garment) => garment.id)
  const posts = await tx.lookbookPost.findMany({
    where: { user_id: userId },
    select: { id: true },
  })
  const postIds = posts.map((post) => post.id)

  const comments = await tx.communityComment.findMany({
    where: { user_id: userId },
    select: { id: true },
  })
  await cleanupComments(
    tx,
    comments.map((row) => row.id)
  )
  // Replica-mode identity cleanup bypasses FK cascades; remove owned comment identities first.
  await tx.communityCommentAnalyticsSubject.deleteMany({
    where: { user_id: userId },
  })
  await tx.communityCommentReceipt.deleteMany({ where: { user_id: userId } })
  await tx.communityCommentReport.updateMany({
    where: { reporter_id: userId },
    data: { reporter_id: null },
  })
  await tx.moderationEvent.deleteMany({
    where: {
      OR: [
        { flagged_by_id: userId },
        { reviewed_by_id: userId },
        { garment_item_id: { in: garmentIds } },
        { post_id: { in: postIds } },
      ],
    },
  })
  await tx.eventEnvelope.deleteMany({ where: { user_id: userId } })
  await tx.telemetryEvent.deleteMany({
    where: {
      OR: [
        { user_id: userId },
        ...garmentIds.map((garmentId) => ({
          properties: { path: ['garment_id'], equals: garmentId },
        })),
      ],
    },
  })
  await tx.engagementEvent.deleteMany({ where: { user_id: userId } })
  await tx.lookbookPost.deleteMany({ where: { user_id: userId } })
  await tx.pushToken.deleteMany({ where: { user_id: userId } })
  await tx.alertRule.deleteMany({ where: { user_id: userId } })
  await tx.notificationPreference.deleteMany({
    where: { user_id: userId },
  })
  await tx.savedLocation.deleteMany({ where: { user_id: userId } })
  await tx.outfitRecommendation.deleteMany({ where: { user_id: userId } })
  await tx.paletteInsights.deleteMany({ where: { user_id: userId } })
  await tx.garmentItem.deleteMany({ where: { user_id: userId } })
  await tx.comfortPreferences.deleteMany({ where: { user_id: userId } })
  await tx.userProfile.deleteMany({ where: { user_id: userId } })
  // Story 8.8: a run that aborted inside a premium theme flow leaves these; replica-mode
  // identity cleanup below would not cascade to them.
  await removeMobileE2EPremiumRows(tx, userId)
  await deleteCascadingRows(tx, userId)

  await tx.$executeRawUnsafe('SAVEPOINT maestro_audit_cleanup')
  let canDeleteImmutableAuditRows = false
  try {
    await tx.$executeRaw`SET LOCAL session_replication_role = 'replica'`
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT maestro_audit_cleanup')
    canDeleteImmutableAuditRows = true
  } catch {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT maestro_audit_cleanup')
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT maestro_audit_cleanup')
    console.warn(
      '[mobile-e2e] Database role cannot disable audit triggers; immutable audit rows and the linked user were retained'
    )
  }
  if (canDeleteImmutableAuditRows) {
    await tx.auditLog.deleteMany({ where: { user_id: userId } })
    await tx.user.deleteMany({ where: { id: userId } })
    // The next user of this transaction needs its cascades again.
    await tx.$executeRaw`SET LOCAL session_replication_role = 'origin'`
  }
}

/**
 * Deletes the member's garments through the API, then its Auth user and rows. Each part has its own
 * time and is tried even when one before it failed.
 *
 * @param {MobileE2EContext} context
 * @param {MobileE2EMember} identity
 */
export const removeMobileE2EMember = async (context, identity) => {
  const errors = []
  for (const part of [
    async () => {
      const deadline = Date.now() + CLEANUP_REQUEST_MS
      // Throws when the id is not this member's.
      await transactionUntil(context, deadline, 'cleanup', (tx) =>
        memberUserIds(tx, identity)
      )
      await deleteGarmentsThroughApi(context.apiBaseUrl, identity.accessToken)
    },
    () => deleteMember(context, identity),
    // Again on its own, for a member whose rows could not be deleted.
    () => deleteMemberAuthUser(context, identity),
  ]) {
    try {
      // eslint-disable-next-line no-await-in-loop -- in this order
      await part()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length)
    throw new Error(errors.map((error) => error.message).join('; '), { cause: errors[0] })
}
