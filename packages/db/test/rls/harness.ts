// The shared seeded-scenario harness behind every spec in this directory.
//
// One database scenario — a teen, a read-only guardian, a full-access guardian, an
// outsider guardian, an unrelated teen, and one row in every table the policies cover —
// seeded and torn down per test by the `scenarioTest` fixture. Splitting the suite by
// story kept this shared, because the actor matrix only means anything if every story
// asserts against the same set of actors.
//
// Adding a table to a story: extend the right category array below, add its ids to
// `SeededScenario`, insert it in `seedScenario`, delete it in `cleanupScenario` before
// the rows it depends on, and put the actor matrix in that story's own spec file.
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Pool, type PoolClient } from 'pg'
import {
  buildLookbookPostCreateInput,
  createLookbookPost,
  type LookbookPostFactoryOverrides,
} from '@couture/testing'

/**
 * Inserts a LookbookPost built by the shared factory, so this suite's fixtures
 * and every other suite's agree on defaults and on the snake_case column
 * mapping. `buildLookbookPostCreateInput` is the single source of that mapping;
 * hand-written column lists here would drift from it silently the first time a
 * column is added.
 *
 * The factory's clock is pinned per call, because the RLS assertions compare
 * rows and a wall-clock default makes two fixtures built in the same test
 * differ by however long the test took.
 */
export const insertLookbookPost = async (
  client: PoolClient,
  overrides: LookbookPostFactoryOverrides & { id: string; userId: string },
  now = new Date('2026-09-05T00:00:00.000Z')
) => {
  const input = buildLookbookPostCreateInput(createLookbookPost(overrides, { now }))
  const entries = Object.entries(input).filter(([, value]) => value !== undefined)
  const columns = entries.map(([column]) => `"${column}"`).join(', ')
  const placeholders = entries.map((_, index) => `$${index + 1}`).join(', ')

  await client.query(
    `INSERT INTO public."LookbookPost" (${columns}) VALUES (${placeholders})`,
    entries.map(([, value]) => value)
  )

  return input
}

const databaseUrl =
  process.env.RLS_TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

export const guardianSharedTables = [
  'UserProfile',
  'ComfortPreferences',
  'GarmentItem',
  'PaletteInsights',
  'OutfitRecommendation',
  'OutfitCapsule',
  'OutfitCapsuleGarment',
  'WardrobeOnboardingState',
  'SilhouetteProfile',
] as const

/**
 * Tables no client role reaches at all: RLS enabled, zero policies, zero grants
 * to `anon` and `authenticated`. Everything here is read and written by the API
 * on `service_role`.
 *
 * Story 6.1 put the whole community surface in this category. There was briefly
 * a `publicReadTables` category holding `LookbookPost` behind a
 * `status = 'published' OR own row` SELECT policy; it is gone, because a
 * row-level policy cannot express what this story needs. Letting an
 * authenticated client SELECT a published row hands it `user_id`,
 * `image_object_path`, `location_key` and `moderation_engine_version` off
 * someone else's row, which ends the pseudonymity the feed depends on, and the
 * owner UPDATE policy inherited from the guardian migration let an author move
 * their own draft to `published` while writing their own
 * `moderation_engine_version`, which is moderation bypass. Postgres RLS is
 * row-scoped, not column-scoped, so no predicate closes either hole; the
 * category has to be "not reachable from a client at all".
 */
export const workerOnlyTables = [
  'AlertDeliveryOutbox',
  'AlertCooldownReservation',
  'LookbookPost',
  // Moved out of `selfOnlyTables` by Story 6.1, and it belongs here for the same
  // reason LookbookPost does. `EngagementEvent.post_id` is a REQUIRED foreign key
  // to LookbookPost, so owner-scoped INSERT rights are a post-existence oracle:
  // proven live, an insert naming another user's DRAFT post SUCCEEDED, while a
  // fabricated id failed with 23503. Two different answers about a row the API
  // deliberately 404s. Both now return the same 42501.
  'EngagementEvent',
  'CommunityChallenge',
  'CommunityModerationOutbox',
  'CommunityAlias',
  'CommunityPostReport',
  'ModerationEvent',
  // Story 6.6: the spotlight invalidator cursor and the per-member read window.
  'CommunitySpotlightCursor',
  'CommunitySpotlightReadWindow',
  // Story 1.2b: the per-member city search window.
  'LocationSearchWindow',
  // Story 6.7b: post-to-offer sponsorship links, written only by the owner's
  // operator command and read only by the API.
  'CommunityPostSponsorship',
  // Story 6.11: moderation decisions and community sanctions, API-only like the queue they serve.
  'ModerationDecision',
  // Story 6.13: the erasure request record, API-only like the decisions it anonymizes.
  'ModerationErasureRequest',
  'CommunitySanction',
  // Story 8.17: account deletion requests, written by the API and its worker only.
  'AccountDeletionRequest',
  'RevokedAuthIdentity',
  // Story 6.14: owner-granted complimentary access, written only by the owner's operator command.
  'ComplimentaryAccessGrant',
  // Production follow-up 2026-11-19: the wardrobe-images deletion outbox, API-only.
  'WardrobeObjectDeletion',
  // Production follow-up round 4: the wardrobe maintenance job's state, API-only.
  'WardrobeMaintenanceState',
  'LookIdeaDailyQuota',
  'LookIdeaBudget',
  'PhotoAiGrant',
  'WearLog',
  'WearLogAction',
  'WearLogSource',
  'Trip',
  'TripDaySelection',
  // See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
  'TripPackingCheck',
] as const

export const selfOnlyTables = [
  'SavedLocation',
  'AlertRule',
  'NotificationPreference',
  'PushToken',
  // Story 5.1: commerce preference and click trail are owner-only on purpose.
  // A purchase-intent trail is not something story 5.1 has a mandate to expose
  // to a guardian, so these sit here rather than in guardianSharedTables and
  // both consent levels are denied by the actor matrix below.
  'CommercePreference',
  'AffiliateClick',
  // Story 5.3: the premium palette choice is a cosmetic preference, not
  // privilege-bearing state, so it sits here beside CommercePreference rather
  // than with the worker-only billing tables. Guardians are denied for the same
  // reason as above: nothing in this story mandates exposing it.
  'PremiumThemePreference',
  // Story 5.4: a derived skin-tone/depth characteristic. Guardian consent
  // already gates WHETHER an under-16 account may upload at all (unchanged
  // WardrobeUploadGuard); exposing the derived body characteristic itself to
  // a guardian is a different mandate no planning document grants, unlike the
  // adjacent guardian-shared PaletteInsights (garment colour, not skin).
  'PaletteProfile',
  'AdvisorRecommendationState',
  // Story 5.5: a planner day is a personal, derived recommendation cache row
  // (same reasoning as PaletteProfile above), not something a guardian has a
  // mandate to read or write.
  'PlannerDayPlan',
] as const

export const ownerOrGlobalReadTables = ['EventEnvelope'] as const

/**
 * Tables a member reads under the category policies above and never writes (production
 * follow-up 2026-11-19, migration 20261119120000_revoke_member_wardrobe_upload_writes). They
 * hold the storage paths the API's service role reads, moves and deletes, so a member writing
 * their own row could point a path at another member's object. Members keep the SELECT policy;
 * INSERT, UPDATE, DELETE and TRUNCATE are revoked from `anon` and `authenticated`, and the
 * write policies are gone. The API writes them on the database owner role.
 */
export const memberReadOnlyTables = [
  'GarmentItem',
  'SilhouetteProfile',
  'PaletteProfile',
] as const

/** The write privileges no client role holds on `memberReadOnlyTables`. */
export const memberWritePrivileges = ['DELETE', 'INSERT', 'TRUNCATE', 'UPDATE'] as const

/**
 * Asserts a statement is refused for lack of privilege (SQLSTATE 42501) without aborting the
 * caller's transaction: the statement runs inside a savepoint that is rolled back afterwards,
 * so the test can keep querying in the same role session.
 */
export const expectPermissionDenied = async (
  client: PoolClient,
  sql: string,
  params: unknown[] = []
) => {
  await client.query('SAVEPOINT expect_permission_denied')
  try {
    await expect(client.query(sql, params)).rejects.toMatchObject({ code: '42501' })
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT expect_permission_denied')
  }
}

export const adminPool = new Pool({
  connectionString: databaseUrl,
  max: 8,
})

export type SeededScenario = {
  teenId: string
  teenEmail: string
  guardianReadOnlyId: string
  guardianReadOnlyEmail: string
  guardianFullAccessId: string
  guardianFullAccessEmail: string
  outsiderGuardianId: string
  outsiderGuardianEmail: string
  garmentId: string
  profileId: string
  comfortId: string
  paletteId: string
  outfitId: string
  postId: string
  eventId: string
  savedLocationId: string
  alertRuleId: string
  notificationPreferenceId: string
  pushTokenId: string
  pushToken: string
  eventEnvelopeId: string
  otherTeenId: string
  otherTeenEmail: string
  otherGarmentId: string
  otherSavedLocationId: string
  otherAlertRuleId: string
  otherNotificationPreferenceId: string
  otherPushTokenId: string
  otherPushToken: string
  otherEventEnvelopeId: string
  globalEventEnvelopeId: string
  consentReadOnlyId: string
  consentFullId: string
  capsuleId: string
  capsuleGarmentId: string
  onboardingStateId: string
  silhouetteProfileId: string
  commercePartnerId: string
  affiliateOfferId: string
  commercePreferenceId: string
  affiliateClickId: string
  affiliateConversionId: string
  otherCommercePreferenceId: string
  otherAffiliateClickId: string
  premiumEntitlementId: string
  billingEventId: string
  billingCustomerId: string
  premiumThemePreferenceId: string
  otherPremiumThemePreferenceId: string
  paletteProfileId: string
  otherPaletteProfileId: string
  advisorRecommendationStateId: string
  otherAdvisorRecommendationStateId: string
  plannerDayPlanId: string
  otherPlannerDayPlanId: string
  communityAliasId: string
  communityAlias: string
  communityPostReportId: string
  communityModerationEventId: string
}

/**
 * Story 8.1 AC5: `private.current_app_user_id()` binds the app user to the Auth identity
 * through `User.auth_user_id`, with no verified-email lookup. Each seeded actor's `sub` is
 * derived from its address, and `insertUser` stores the same value, so `buildClaims(email,
 * role)` still acts as that seeded user and every matrix assertion stays unchanged. An address
 * with no seeded row yields a `sub` bound to nothing.
 */
export const authUserIdFor = (email: string) => {
  const hex = createHash('sha256').update(email.toLowerCase()).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export const buildClaims = (email: string, role: string) => ({
  sub: authUserIdFor(email),
  email,
  email_verified: true,
  role: 'authenticated',
  app_metadata: {
    role,
  },
})

export const withRole = async <T>(
  role: 'authenticated' | 'anon' | 'service_role',
  claims: Record<string, unknown> | null,
  run: (client: PoolClient) => Promise<T>
) => {
  const client = await adminPool.connect()

  try {
    await client.query('BEGIN')
    await client.query(`SET LOCAL ROLE ${role}`)

    if (claims) {
      await client.query('SELECT set_config($1, $2, true)', [
        'request.jwt.claims',
        JSON.stringify(claims),
      ])
    }

    return await run(client)
  } finally {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Ignore rollback failures so the pooled client is still released.
    }
    client.release()
  }
}

const insertUser = async (client: PoolClient, id: string, email: string) => {
  await client.query(
    'INSERT INTO public."User" ("id", "email", "auth_user_id", "updated_at") VALUES ($1, $2, $3, NOW())',
    [id, email, authUserIdFor(email)]
  )
}

export const seedScenario = async (): Promise<SeededScenario> => {
  const suffix = randomUUID()

  const seeded: SeededScenario = {
    teenId: `teen-${suffix}`,
    teenEmail: `teen-${suffix}@synthetic.test`,
    guardianReadOnlyId: `guardian-read-${suffix}`,
    guardianReadOnlyEmail: `guardian-read-${suffix}@synthetic.test`,
    guardianFullAccessId: `guardian-full-${suffix}`,
    guardianFullAccessEmail: `guardian-full-${suffix}@synthetic.test`,
    outsiderGuardianId: `guardian-outsider-${suffix}`,
    outsiderGuardianEmail: `guardian-outsider-${suffix}@synthetic.test`,
    garmentId: `garment-${suffix}`,
    profileId: `profile-${suffix}`,
    comfortId: `comfort-${suffix}`,
    paletteId: `palette-${suffix}`,
    outfitId: `outfit-${suffix}`,
    postId: `post-${suffix}`,
    eventId: `event-${suffix}`,
    savedLocationId: `saved-location-${suffix}`,
    alertRuleId: `alert-rule-${suffix}`,
    notificationPreferenceId: `notification-preference-${suffix}`,
    pushTokenId: `push-token-${suffix}`,
    pushToken: `ExponentPushToken[owner-${suffix}]`,
    eventEnvelopeId: `event-envelope-${suffix}`,
    otherTeenId: `other-teen-${suffix}`,
    otherTeenEmail: `other-teen-${suffix}@synthetic.test`,
    otherGarmentId: `other-garment-${suffix}`,
    otherSavedLocationId: `other-saved-location-${suffix}`,
    otherAlertRuleId: `other-alert-rule-${suffix}`,
    otherNotificationPreferenceId: `other-notification-preference-${suffix}`,
    otherPushTokenId: `other-push-token-${suffix}`,
    otherPushToken: `ExponentPushToken[other-${suffix}]`,
    otherEventEnvelopeId: `other-event-envelope-${suffix}`,
    globalEventEnvelopeId: `global-event-envelope-${suffix}`,
    consentReadOnlyId: `consent-read-${suffix}`,
    consentFullId: `consent-full-${suffix}`,
    capsuleId: `capsule-${suffix}`,
    capsuleGarmentId: `capsule-garment-${suffix}`,
    onboardingStateId: `onboarding-${suffix}`,
    silhouetteProfileId: `silhouette-${suffix}`,
    commercePartnerId: `commerce-partner-${suffix}`,
    affiliateOfferId: `affiliate-offer-${suffix}`,
    commercePreferenceId: `commerce-preference-${suffix}`,
    affiliateClickId: `affiliate-click-${suffix}`,
    affiliateConversionId: `affiliate-conversion-${suffix}`,
    otherCommercePreferenceId: `other-commerce-preference-${suffix}`,
    otherAffiliateClickId: `other-affiliate-click-${suffix}`,
    premiumEntitlementId: `premium-entitlement-${suffix}`,
    billingEventId: `billing-event-${suffix}`,
    billingCustomerId: `billing-customer-${suffix}`,
    premiumThemePreferenceId: `premium-theme-preference-${suffix}`,
    otherPremiumThemePreferenceId: `other-premium-theme-preference-${suffix}`,
    paletteProfileId: `palette-profile-${suffix}`,
    otherPaletteProfileId: `other-palette-profile-${suffix}`,
    advisorRecommendationStateId: `advisor-recommendation-${suffix}`,
    otherAdvisorRecommendationStateId: `other-advisor-recommendation-${suffix}`,
    plannerDayPlanId: `planner-day-plan-${suffix}`,
    otherPlannerDayPlanId: `other-planner-day-plan-${suffix}`,
    communityAliasId: `community-alias-${suffix}`,
    communityAlias: `driftwood-${suffix.slice(0, 8)}`,
    communityPostReportId: `community-report-${suffix}`,
    communityModerationEventId: `community-moderation-${suffix}`,
  }

  const client = await adminPool.connect()

  try {
    await client.query('BEGIN')

    await insertUser(client, seeded.teenId, seeded.teenEmail)
    await insertUser(client, seeded.guardianReadOnlyId, seeded.guardianReadOnlyEmail)
    await insertUser(client, seeded.guardianFullAccessId, seeded.guardianFullAccessEmail)
    await insertUser(client, seeded.outsiderGuardianId, seeded.outsiderGuardianEmail)
    await insertUser(client, seeded.otherTeenId, seeded.otherTeenEmail)

    await client.query(
      `INSERT INTO public."UserProfile"
        ("id", "user_id", "display_name", "preferences", "updated_at")
       VALUES ($1, $2, $3, $4::jsonb, NOW())`,
      [
        seeded.profileId,
        seeded.teenId,
        'Teen Wardrobe Owner',
        JSON.stringify({
          compliance: {
            accountStatus: 'active',
            guardianConsentRequired: false,
          },
        }),
      ]
    )

    await client.query(
      `INSERT INTO public."ComfortPreferences"
        ("id", "user_id", "runs_cold_warm", "wind_tolerance", "precip_preparedness", "updated_at")
       VALUES ($1, $2, 'neutral', 'medium', 'medium', NOW())`,
      [seeded.comfortId, seeded.teenId]
    )

    await client.query(
      `INSERT INTO public."GarmentItem"
        ("id", "user_id", "category", "updated_at")
       VALUES ($1, $2, $3, NOW())`,
      [seeded.garmentId, seeded.teenId, 'top']
    )
    await client.query(
      `INSERT INTO public."GarmentItem"
        ("id", "user_id", "category", "updated_at")
       VALUES ($1, $2, $3, NOW())`,
      [seeded.otherGarmentId, seeded.otherTeenId, 'dress']
    )

    await client.query(
      `INSERT INTO public."PaletteInsights"
        ("id", "garment_item_id", "user_id", "undertone", "updated_at")
       VALUES ($1, $2, $3, $4, NOW())`,
      [seeded.paletteId, seeded.garmentId, seeded.teenId, 'cool']
    )

    await client.query(
      `INSERT INTO public."OutfitRecommendation"
        ("id", "user_id", "scenario", "updated_at")
       VALUES ($1, $2, $3, NOW())`,
      [seeded.outfitId, seeded.teenId, 'school']
    )

    await client.query(
      `INSERT INTO public."OutfitCapsule"
        ("id", "user_id", "name", "occasions", "updated_at")
       VALUES ($1, $2, $3, $4::"CapsuleOccasion"[], NOW())`,
      [seeded.capsuleId, seeded.teenId, 'Spring Outfit', ['casual']]
    )

    await client.query(
      `INSERT INTO public."OutfitCapsuleGarment"
        ("id", "user_id", "capsule_id", "garment_id", "garment_order")
       VALUES ($1, $2, $3, $4, 0)`,
      [seeded.capsuleGarmentId, seeded.teenId, seeded.capsuleId, seeded.garmentId]
    )

    await client.query(
      `INSERT INTO public."WardrobeOnboardingState"
        ("id", "user_id", "status", "current_step", "updated_at")
       VALUES ($1, $2, 'in_progress', 'silhouette', NOW())`,
      [seeded.onboardingStateId, seeded.teenId]
    )

    await client.query(
      `INSERT INTO public."SilhouetteProfile"
        ("id", "user_id", "height_slider", "build_slider", "updated_at")
       VALUES ($1, $2, 50, 50, NOW())`,
      [seeded.silhouetteProfileId, seeded.teenId]
    )

    await insertLookbookPost(client, {
      id: seeded.postId,
      userId: seeded.teenId,
      status: 'draft',
      caption: 'private lookbook draft',
      publishedAt: null,
      submittedAt: null,
      imageObjectPath: `community/${seeded.postId}/${suffix.replace(/-/g, '')}.jpg`,
    })

    // Story 6.1. A pseudonym for the author and a report filed against their
    // post by an unrelated member, so the actor matrix has real rows to prove
    // the API-only categories against rather than asserting on an empty table.
    await client.query(
      `INSERT INTO public."CommunityAlias" ("id", "user_id", "alias")
       VALUES ($1, $2, $3)`,
      [seeded.communityAliasId, seeded.teenId, seeded.communityAlias]
    )

    await client.query(
      `INSERT INTO public."CommunityPostReport"
        ("id", "post_id", "reporter_id", "reason", "details", "sla_due_at")
       VALUES ($1, $2, $3, 'harassment', 'seeded report fixture', NOW() + interval '24 hours')`,
      [seeded.communityPostReportId, seeded.postId, seeded.otherTeenId]
    )

    await client.query(
      `INSERT INTO public."ModerationEvent"
        ("id", "post_id", "flagged_by_id", "action", "reason", "subject_alias")
       VALUES ($1, $2, $3, 'report', 'seeded moderation fixture', $4)`,
      [
        seeded.communityModerationEventId,
        seeded.postId,
        seeded.otherTeenId,
        seeded.communityAlias,
      ]
    )

    await client.query(
      `INSERT INTO public."EngagementEvent"
        ("id", "user_id", "post_id", "event_type")
       VALUES ($1, $2, $3, $4)`,
      [seeded.eventId, seeded.teenId, seeded.postId, 'liked']
    )

    await client.query(
      `INSERT INTO public."SavedLocation"
        (
          "id",
          "user_id",
          "label",
          "location_key",
          "latitude",
          "longitude",
          "timezone",
          "city",
          "region",
          "country",
          "is_primary",
          "sort_order",
          "updated_at"
        )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, 0, NOW())`,
      [
        seeded.savedLocationId,
        seeded.teenId,
        'Home',
        `home-${suffix}`,
        41.878,
        -87.63,
        'America/Chicago',
        'Chicago',
        'IL',
        'US',
      ]
    )

    await client.query(
      `INSERT INTO public."SavedLocation"
        (
          "id",
          "user_id",
          "label",
          "location_key",
          "latitude",
          "longitude",
          "timezone",
          "city",
          "region",
          "country",
          "is_primary",
          "sort_order",
          "updated_at"
        )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, 0, NOW())`,
      [
        seeded.otherSavedLocationId,
        seeded.otherTeenId,
        'Other Home',
        `other-home-${suffix}`,
        40.713,
        -74.006,
        'America/New_York',
        'New York',
        'NY',
        'US',
      ]
    )

    // Story 5.5. The owner's row and the unrelated user's row each reference
    // their own SavedLocation, proving the composite FK (location_id, user_id)
    // as well as ordinary owner isolation.
    await client.query(
      `INSERT INTO public."PlannerDayPlan"
        ("id", "user_id", "location_id", "plan_date", "locale",
         "dependency_fingerprint", "plan_payload", "updated_at")
       VALUES ($1, $2, $3, CURRENT_DATE, 'en-US', 'fingerprint-owner', '{}'::jsonb, NOW()),
              ($4, $5, $6, CURRENT_DATE, 'en-US', 'fingerprint-other', '{}'::jsonb, NOW())`,
      [
        seeded.plannerDayPlanId,
        seeded.teenId,
        seeded.savedLocationId,
        seeded.otherPlannerDayPlanId,
        seeded.otherTeenId,
        seeded.otherSavedLocationId,
      ]
    )

    await client.query(
      `INSERT INTO public."AlertRule"
        ("id", "user_id", "rule_type", "threshold", "updated_at")
       VALUES
        ($1, $2, 'temperature', 8, NOW()),
        ($3, $4, 'temperature', 12, NOW())`,
      [seeded.alertRuleId, seeded.teenId, seeded.otherAlertRuleId, seeded.otherTeenId]
    )

    await client.query(
      `INSERT INTO public."NotificationPreference"
        (
          "id",
          "user_id",
          "quiet_hours_enabled",
          "push_enabled",
          "quiet_hours_start",
          "quiet_hours_end",
          "timezone",
          "updated_at"
        )
       VALUES
        ($1, $2, TRUE, TRUE, '22:00', '07:00', 'America/Chicago', NOW()),
        ($3, $4, FALSE, TRUE, '23:00', '06:00', 'America/New_York', NOW())`,
      [
        seeded.notificationPreferenceId,
        seeded.teenId,
        seeded.otherNotificationPreferenceId,
        seeded.otherTeenId,
      ]
    )

    await client.query(
      `INSERT INTO public."PushToken"
        ("id", "user_id", "token", "platform", "updated_at")
       VALUES
        ($1, $2, $3, 'ios', NOW()),
        ($4, $5, $6, 'android', NOW())`,
      [
        seeded.pushTokenId,
        seeded.teenId,
        seeded.pushToken,
        seeded.otherPushTokenId,
        seeded.otherTeenId,
        seeded.otherPushToken,
      ]
    )

    await client.query(
      `INSERT INTO public."EventEnvelope"
        ("id", "channel", "payload", "user_id", "updated_at")
       VALUES
        ($1, 'alert:weather', $2::jsonb, $3, NOW()),
        ($4, 'alert:weather', $5::jsonb, $6, NOW()),
        ($7, 'alert:weather', $8::jsonb, NULL, NOW())`,
      [
        seeded.eventEnvelopeId,
        JSON.stringify({ audience: 'owner' }),
        seeded.teenId,
        seeded.otherEventEnvelopeId,
        JSON.stringify({ audience: 'other-owner' }),
        seeded.otherTeenId,
        seeded.globalEventEnvelopeId,
        JSON.stringify({ audience: 'global' }),
      ]
    )

    await client.query(
      `INSERT INTO public."GuardianConsent"
        ("id", "guardian_id", "teen_id", "consent_level", "status", "ip_address")
       VALUES ($1, $2, $3, 'read_only', 'granted', '127.0.0.1')`,
      [seeded.consentReadOnlyId, seeded.guardianReadOnlyId, seeded.teenId]
    )

    await client.query(
      `INSERT INTO public."GuardianConsent"
        ("id", "guardian_id", "teen_id", "consent_level", "status", "ip_address")
       VALUES ($1, $2, $3, 'full_access', 'granted', '127.0.0.1')`,
      [seeded.consentFullId, seeded.guardianFullAccessId, seeded.teenId]
    )

    // Story 5.1 commerce fixtures. The catalog rows exist so the click rows
    // below can satisfy their foreign keys; the AC 5 matrix asserts the
    // `authenticated` role cannot reach the catalog at all.
    await client.query(
      `INSERT INTO public."CommercePartner"
        ("id", "slug", "display_name", "allowed_host", "status", "webhook_secret_ref", "updated_at")
       VALUES ($1, $2, 'RLS Fixture Partner', 'partner.couturecast.test', 'active',
               'COMMERCE_PARTNER_RLS_FIXTURE_WEBHOOK_SECRET', NOW())`,
      [seeded.commercePartnerId, `rls-fixture-${suffix}`]
    )

    await client.query(
      `INSERT INTO public."AffiliateOffer"
        ("id", "partner_id", "garment_category", "comfort_range", "locale_region",
         "title", "deep_link_template", "priority", "status", "effective_from", "updated_at")
       VALUES ($1, $2, 'top', NULL, '*', 'RLS Fixture Offer',
               'https://partner.couturecast.test/shop?cc={clickToken}', 0, 'active',
               NOW() - INTERVAL '1 day', NOW())`,
      [seeded.affiliateOfferId, seeded.commercePartnerId]
    )

    await client.query(
      `INSERT INTO public."CommercePreference"
        ("id", "user_id", "affiliate_ctas_enabled", "updated_at")
       VALUES ($1, $2, TRUE, NOW()), ($3, $4, TRUE, NOW())`,
      [
        seeded.commercePreferenceId,
        seeded.teenId,
        seeded.otherCommercePreferenceId,
        seeded.otherTeenId,
      ]
    )

    // Story 5.3. The owner's row carries a chosen palette and the unrelated
    // user's carries NULL (Default), so the actor matrix below proves both a
    // set value and the reset value are equally invisible across users.
    await client.query(
      `INSERT INTO public."PremiumThemePreference"
        ("id", "user_id", "theme", "updated_at")
       VALUES ($1, $2, 'jewel_radiance', NOW()), ($3, $4, NULL, NOW())`,
      [
        seeded.premiumThemePreferenceId,
        seeded.teenId,
        seeded.otherPremiumThemePreferenceId,
        seeded.otherTeenId,
      ]
    )

    // Story 5.4. The owner's row carries a consented, ready wardrobe-sourced
    // palette; the unrelated user's row carries no consent at all, so the
    // actor matrix below proves both a filled and an empty profile are
    // equally invisible across users.
    await client.query(
      `INSERT INTO public."PaletteProfile"
        ("id", "user_id", "consent_granted_at", "source", "undertone", "depth",
         "confidence", "analysis_version", "analyzed_at", "status", "updated_at")
       VALUES ($1, $2, NOW(), 'wardrobe', 'warm', NULL, 0.8, 'v1', NOW(), 'ready', NOW()),
              ($3, $4, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NOW())`,
      [
        seeded.paletteProfileId,
        seeded.teenId,
        seeded.otherPaletteProfileId,
        seeded.otherTeenId,
      ]
    )

    await client.query(
      `INSERT INTO public."AdvisorRecommendationState"
        ("id", "user_id", "slot", "item_key", "action", "updated_at")
       VALUES ($1, $2, 'foundation', 'advisor:foundation:warm', 'saved', NOW()),
              ($3, $4, 'blush', 'advisor:blush:cool', 'dismissed', NOW())`,
      [
        seeded.advisorRecommendationStateId,
        seeded.teenId,
        seeded.otherAdvisorRecommendationStateId,
        seeded.otherTeenId,
      ]
    )

    await client.query(
      `INSERT INTO public."AffiliateClick"
        ("id", "token", "user_id", "offer_id", "partner_id", "recommendation_id",
         "scenario", "surface", "locale_region")
       VALUES ($1, $2, $3, $4, $5, $6, 'school', 'mobile_hero', 'US'),
              ($7, $8, $9, $4, $5, $10, 'school', 'mobile_hero', 'US')`,
      [
        seeded.affiliateClickId,
        `click-token-owner-${suffix}`,
        seeded.teenId,
        seeded.affiliateOfferId,
        seeded.commercePartnerId,
        `recommendation-owner-${suffix}`,
        seeded.otherAffiliateClickId,
        `click-token-other-${suffix}`,
        seeded.otherTeenId,
        `recommendation-other-${suffix}`,
      ]
    )

    await client.query(
      `INSERT INTO public."AffiliateConversion"
        ("id", "partner_id", "external_event_id", "affiliate_click_id", "status",
         "order_value_minor_units", "currency", "occurred_at")
       VALUES ($1, $2, $3, $4, 'confirmed', 12900, 'USD', NOW())`,
      [
        seeded.affiliateConversionId,
        seeded.commercePartnerId,
        `external-event-${suffix}`,
        seeded.affiliateClickId,
      ]
    )

    // Story 5.2 billing fixtures. Rows exist for the teen so the worker-only
    // matrix below can prove an authenticated client cannot reach even its own
    // entitlement state: a client-forgeable entitlement row is free Premium.
    await client.query(
      `INSERT INTO public."PremiumEntitlement"
        ("id", "user_id", "status", "store", "product_id", "will_renew",
         "current_period_end", "synced_at", "last_event_occurred_at",
         "last_event_id", "updated_at")
       VALUES ($1, $2, 'active', 'stripe', 'premium_monthly', TRUE,
               NOW() + INTERVAL '30 days', NOW(), NOW(), $3, NOW())`,
      [seeded.premiumEntitlementId, seeded.teenId, `rls-fixture-event-${suffix}`]
    )

    await client.query(
      `INSERT INTO public."BillingEvent"
        ("id", "provider", "external_event_id", "event_type", "user_id",
         "store", "product_id", "payload", "occurred_at")
       VALUES ($1, 'revenuecat', $2, 'INITIAL_PURCHASE', $3,
               'stripe', 'premium_monthly', $4::jsonb, NOW())`,
      [
        seeded.billingEventId,
        `rls-fixture-billing-${suffix}`,
        seeded.teenId,
        JSON.stringify({ eventType: 'INITIAL_PURCHASE', store: 'stripe' }),
      ]
    )

    await client.query(
      `INSERT INTO public."BillingCustomer"
        ("id", "user_id", "stripe_customer_id", "updated_at")
       VALUES ($1, $2, $3, NOW())`,
      [seeded.billingCustomerId, seeded.teenId, `cus_rls_fixture_${suffix}`]
    )

    await client.query('COMMIT')
    return seeded
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export const cleanupScenario = async (seeded: SeededScenario | undefined) => {
  if (!seeded) {
    return
  }

  const client = await adminPool.connect()

  try {
    await client.query('BEGIN')
    // Story 5.2 billing fixtures, deleted before the users they hang off:
    // events -> entitlements -> customers.
    await client.query('DELETE FROM public."BillingEvent" WHERE "id" = $1', [
      seeded.billingEventId,
    ])
    await client.query('DELETE FROM public."PremiumEntitlement" WHERE "id" = $1', [
      seeded.premiumEntitlementId,
    ])
    await client.query('DELETE FROM public."BillingCustomer" WHERE "id" = $1', [
      seeded.billingCustomerId,
    ])
    // Story 5.1 commerce fixtures, deleted in reverse dependency order:
    // conversions -> clicks -> offers -> partners, before the users they hang
    // off are removed below.
    await client.query('DELETE FROM public."AffiliateConversion" WHERE "id" = $1', [
      seeded.affiliateConversionId,
    ])
    await client.query('DELETE FROM public."AffiliateClick" WHERE "id" IN ($1, $2)', [
      seeded.affiliateClickId,
      seeded.otherAffiliateClickId,
    ])
    // Story 5.3 theme preferences, deleted before the users they hang off.
    await client.query(
      'DELETE FROM public."PremiumThemePreference" WHERE "id" IN ($1, $2)',
      [seeded.premiumThemePreferenceId, seeded.otherPremiumThemePreferenceId]
    )
    // Story 5.4 palette advisor fixtures, deleted before the users they hang off.
    await client.query(
      'DELETE FROM public."AdvisorRecommendationState" WHERE "id" IN ($1, $2)',
      [seeded.advisorRecommendationStateId, seeded.otherAdvisorRecommendationStateId]
    )
    await client.query('DELETE FROM public."PaletteProfile" WHERE "id" IN ($1, $2)', [
      seeded.paletteProfileId,
      seeded.otherPaletteProfileId,
    ])
    await client.query('DELETE FROM public."CommercePreference" WHERE "id" IN ($1, $2)', [
      seeded.commercePreferenceId,
      seeded.otherCommercePreferenceId,
    ])
    await client.query('DELETE FROM public."AffiliateOffer" WHERE "id" = $1', [
      seeded.affiliateOfferId,
    ])
    await client.query('DELETE FROM public."CommercePartner" WHERE "id" = $1', [
      seeded.commercePartnerId,
    ])
    await client.query('DELETE FROM public."EventEnvelope" WHERE "id" IN ($1, $2, $3)', [
      seeded.eventEnvelopeId,
      seeded.otherEventEnvelopeId,
      seeded.globalEventEnvelopeId,
    ])
    await client.query('DELETE FROM public."PushToken" WHERE "id" IN ($1, $2)', [
      seeded.pushTokenId,
      seeded.otherPushTokenId,
    ])
    await client.query(
      'DELETE FROM public."NotificationPreference" WHERE "id" IN ($1, $2)',
      [seeded.notificationPreferenceId, seeded.otherNotificationPreferenceId]
    )
    await client.query('DELETE FROM public."AlertRule" WHERE "id" IN ($1, $2)', [
      seeded.alertRuleId,
      seeded.otherAlertRuleId,
    ])
    await client.query('DELETE FROM public."EngagementEvent" WHERE "id" = $1', [
      seeded.eventId,
    ])
    // Story 5.5. Deleted before SavedLocation, which its composite FK
    // references.
    await client.query('DELETE FROM public."PlannerDayPlan" WHERE "id" IN ($1, $2)', [
      seeded.plannerDayPlanId,
      seeded.otherPlannerDayPlanId,
    ])
    await client.query('DELETE FROM public."SavedLocation" WHERE "id" IN ($1, $2)', [
      seeded.savedLocationId,
      seeded.otherSavedLocationId,
    ])
    // Story 6.1. The report and the moderation event both reference the post
    // with ON DELETE SET NULL, so leaving them behind would orphan rows rather
    // than fail; they are removed explicitly, before the post, for that reason.
    await client.query('DELETE FROM public."CommunityPostReport" WHERE "id" = $1', [
      seeded.communityPostReportId,
    ])
    await client.query('DELETE FROM public."ModerationEvent" WHERE "id" = $1', [
      seeded.communityModerationEventId,
    ])
    await client.query('DELETE FROM public."CommunityAlias" WHERE "id" = $1', [
      seeded.communityAliasId,
    ])
    await client.query('DELETE FROM public."LookbookPost" WHERE "id" = $1', [
      seeded.postId,
    ])
    await client.query('DELETE FROM public."SilhouetteProfile" WHERE "id" = $1', [
      seeded.silhouetteProfileId,
    ])
    await client.query('DELETE FROM public."WardrobeOnboardingState" WHERE "id" = $1', [
      seeded.onboardingStateId,
    ])
    await client.query('DELETE FROM public."OutfitRecommendation" WHERE "id" = $1', [
      seeded.outfitId,
    ])
    await client.query('DELETE FROM public."OutfitCapsuleGarment" WHERE "id" = $1', [
      seeded.capsuleGarmentId,
    ])
    await client.query('DELETE FROM public."OutfitCapsule" WHERE "id" = $1', [
      seeded.capsuleId,
    ])
    await client.query('DELETE FROM public."PaletteInsights" WHERE "id" = $1', [
      seeded.paletteId,
    ])
    await client.query('DELETE FROM public."GarmentItem" WHERE "id" = $1', [
      seeded.garmentId,
    ])
    await client.query('DELETE FROM public."GarmentItem" WHERE "id" = $1', [
      seeded.otherGarmentId,
    ])
    await client.query('DELETE FROM public."ComfortPreferences" WHERE "id" = $1', [
      seeded.comfortId,
    ])
    await client.query('DELETE FROM public."UserProfile" WHERE "id" = $1', [
      seeded.profileId,
    ])
    await client.query('DELETE FROM public."GuardianConsent" WHERE "id" IN ($1, $2)', [
      seeded.consentReadOnlyId,
      seeded.consentFullId,
    ])
    await client.query('DELETE FROM public."User" WHERE "id" IN ($1, $2, $3, $4, $5)', [
      seeded.teenId,
      seeded.guardianReadOnlyId,
      seeded.guardianFullAccessId,
      seeded.outsiderGuardianId,
      seeded.otherTeenId,
    ])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export const scenarioTest = it.extend<{ scenario: SeededScenario }>({
  scenario: async ({}, use) => {
    const seeded = await seedScenario()
    try {
      await use(seeded)
    } finally {
      await cleanupScenario(seeded)
    }
  },
})

let lifecycleRegistrations = 0

/**
 * Registers the per-file database lifecycle. Call it once inside each spec file's
 * top-level `describe`.
 *
 * The pool is module state, and `packages/db/vitest.config.ts` sets
 * `fileParallelism: false` so every suite in this workspace shares one process. Vitest's
 * default `isolate: true` still gives each spec file its own module registry, and
 * therefore its own `adminPool`, so one file ending its pool cannot strand the files
 * that run after it.
 *
 * That is a load-bearing assumption rather than an incidental one, so it is checked.
 * A second registration means two spec files reached the same module instance, which
 * only happens when isolation is off: the first file to finish would call
 * `adminPool.end()` and every later file would fail on a pool it never opened. The
 * counter turns that into one legible error instead of a cascade of
 * `Cannot use a pool after calling end` failures pointing at innocent specs.
 */
export const useRlsDatabase = () => {
  lifecycleRegistrations += 1

  if (lifecycleRegistrations > 1) {
    throw new Error(
      'Two spec files share one rls/harness.ts module instance, so the first suite to finish would close the pool the rest still need. Restore `isolate: true` in packages/db/vitest.config.ts.'
    )
  }

  beforeAll(async () => {
    let client: PoolClient | undefined

    try {
      client = await adminPool.connect()
      await client.query('SELECT 1 FROM public."GuardianInvitation" LIMIT 1')
    } catch (error) {
      throw new Error(
        'Guardian-aware RLS tests require a migrated target database. Run `npx prisma migrate deploy --schema packages/db/prisma/schema.prisma` against the RLS test DB before running this suite.',
        { cause: error }
      )
    } finally {
      client?.release()
    }
  })

  afterAll(async () => {
    await adminPool.end()
  })
}
