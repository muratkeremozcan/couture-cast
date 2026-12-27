// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 test owner: one member with a row in every table that points at `User`, and the doubles
// for the services that sit outside this database.
import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { vi } from 'vitest'
import {
  buildGarmentObjectPath,
  buildPaletteSelfieObjectPath,
  buildSilhouetteObjectPath,
  buildWardrobeStagingObjectPath,
} from '@couture/utils'
import { AccountDeletionProcessor } from '../../src/modules/account-deletion/account-deletion.processor.js'
import { AccountDeletionService } from '../../src/modules/account-deletion/account-deletion.service.js'
import { AccessTokenIdentityService } from '../../src/modules/auth/access-token-identity.service.js'
import type { SupabaseAuthAdmin } from '../../src/modules/auth/supabase-auth-admin.js'
import { PremiumEntitlementService } from '../../src/modules/commerce/premium-entitlement.service.js'
import { FakeRevenueCatClient } from '../../src/modules/commerce/revenuecat-client.js'
import { FakeStripeBillingClient } from '../../src/modules/commerce/stripe-client.js'
import { CommunityMaintenanceService } from '../../src/modules/community/community-maintenance.service.js'
import { InMemoryCommunityStorage } from '../../src/modules/community/community-storage.fake.js'
import { CommunityRepository } from '../../src/modules/community/community.repository.js'
import { CommunityService } from '../../src/modules/community/community.service.js'
import { WardrobeRetentionService } from '../../src/modules/wardrobe/wardrobe-retention.service.js'
import type { SupabaseWardrobeStorageAdapter } from '../../src/modules/wardrobe/wardrobe-storage.adapter.js'

export const HOUR_MS = 60 * 60 * 1000

/** The wardrobe bucket, in memory. `failures` makes the next removals reject. */
export class InMemoryWardrobeBucket {
  readonly objects = new Set<string>()
  failures = 0
  /** Removals of this member's objects always reject. */
  brokenFor: string | undefined
  /** A listing stops after this many keys, as one does when the worker's time is up. */
  listLimit = Infinity

  keysOf(userId: string): string[] {
    return [...this.objects].filter((path) =>
      ['wardrobe', 'staging', 'held'].some((folder) =>
        path.startsWith(`${folder}/${userId}/`)
      )
    )
  }

  listMemberObjects(userId: string) {
    const paths = this.keysOf(userId)
    return Promise.resolve({
      paths: paths.slice(0, this.listLimit),
      complete: paths.length <= this.listLimit,
    })
  }

  /** The hourly purge also sweeps staging; nothing staged here is old enough to go. */
  listStagedUploads() {
    return Promise.resolve({ objects: [], nextCursor: null })
  }

  remove(paths: string[]): Promise<void> {
    if (this.brokenFor && paths.some((path) => path.includes(`/${this.brokenFor}/`)))
      return Promise.reject(new Error('storage is down'))
    if (this.failures > 0) {
      this.failures -= 1
      return Promise.reject(new Error('storage is down'))
    }
    for (const path of paths) this.objects.delete(path)
    return Promise.resolve()
  }
}

/** The billing doubles, able to stop right before a call that creates something there. */
class StoppableRevenueCat extends FakeRevenueCatClient {
  beforeCreate: () => Promise<void> = () => Promise.resolve()

  override async getSubscriberEntitlement(userId: string) {
    await this.beforeCreate()
    return super.getSubscriberEntitlement(userId)
  }
  override async forwardStripeSubscription(userId: string, subscriptionId: string) {
    await this.beforeCreate()
    return super.forwardStripeSubscription(userId, subscriptionId)
  }
}
class StoppableStripe extends FakeStripeBillingClient {
  beforeCreate: () => Promise<void> = () => Promise.resolve()

  override async createCustomer(userId: string) {
    await this.beforeCreate()
    return super.createCustomer(userId)
  }
}

/** A session token as Auth signs it; `codeAt` is when its emailed code was entered. */
export function sessionToken(codeAt: Date | null, method = 'otp', sub?: string): string {
  const amr = codeAt
    ? [{ method, timestamp: Math.floor(codeAt.getTime() / 1000) }]
    : [{ method: 'oauth', timestamp: Math.floor(Date.now() / 1000) }]
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'none' })}.${part({ amr, jti: randomUUID(), sub })}.${part('signature')}`
}

/** Every collaborator of one deletion. Postgres and the services on it are real. */
export function deletionHarness(prisma: PrismaClient) {
  const bucket = new InMemoryWardrobeBucket()
  const communityStorage = new InMemoryCommunityStorage()
  const revenueCat = new StoppableRevenueCat()
  const stripe = new StoppableStripe()
  const sessions = new Map<string, { id: string; email: string; staffId?: string }>()
  const deletedIdentities: string[] = []
  const authAdmin = {
    deleteUser: vi.fn((id: string) => {
      deletedIdentities.push(id)
      for (const [token, session] of sessions)
        if (session.id === id) sessions.delete(token)
      return Promise.resolve()
    }),
    replacePassword: vi.fn().mockResolvedValue(undefined),
    signOutOtherSessions: vi.fn().mockResolvedValue(undefined),
  }
  /** Answers `GET /auth/v1/user` as Supabase Auth does: 403 once the identity is deleted. */
  const authServer = (_url: unknown, init?: RequestInit) => {
    const bearer = new Headers(init?.headers)
      .get('authorization')
      ?.slice('Bearer '.length)
    const session = bearer ? sessions.get(bearer) : undefined
    return Promise.resolve(
      session
        ? Response.json({
            id: session.id,
            email: session.email,
            email_confirmed_at: '2026-01-01T00:00:00.000Z',
            app_metadata: session.staffId
              ? { app_user_id: session.staffId, app_role: 'moderator' }
              : {},
          })
        : Response.json({ error_code: 'user_not_found' }, { status: 403 })
    )
  }

  const storage = bucket as unknown as SupabaseWardrobeStorageAdapter
  const retention = new WardrobeRetentionService(prisma, storage, {
    invalidateUserCache: () => Promise.resolve(true),
  })
  const entitlements = new PremiumEntitlementService(prisma, revenueCat, stripe, {
    isActive: () => Promise.resolve(false),
    check: () => Promise.resolve('not_granted' as const),
  })
  const identities = new AccessTokenIdentityService(
    prisma,
    authAdmin as unknown as SupabaseAuthAdmin
  )
  const unused = {} as never
  const community = new CommunityService(
    new CommunityRepository(prisma),
    unused,
    unused,
    unused,
    unused,
    unused
  )
  const deps = { prisma, authAdmin, billing: entitlements, retention, storage }

  return {
    authAdmin,
    authServer,
    bucket,
    community,
    communityStorage,
    deletedIdentities,
    deps,
    entitlements,
    identities,
    revenueCat,
    retention,
    sessions,
    stripe,
    service: new AccountDeletionService(
      prisma,
      identities,
      community,
      entitlements,
      authAdmin
    ),
    processor: new AccountDeletionProcessor(deps),
    sweepCommunity: (now: Date) =>
      new CommunityMaintenanceService(prisma, communityStorage).sweepErasureRequests(now),
  }
}

export type DeletionHarness = ReturnType<typeof deletionHarness>

async function seedCatalog(prisma: PrismaClient, run: string) {
  const partner = await prisma.commercePartner.create({
    data: {
      slug: `partner-${run}`,
      display_name: 'Partner',
      allowed_host: 'partner.test',
      webhook_secret_ref: 'COMMERCE_PARTNER_TEST_WEBHOOK_SECRET',
    },
  })
  return prisma.affiliateOffer.create({
    data: {
      partner_id: partner.id,
      garment_category: 'top',
      comfort_range: 'mild',
      locale_region: 'US',
      title: 'Offer',
      deep_link_template: 'https://partner.test/{clickToken}',
      effective_from: new Date('2026-01-01T00:00:00.000Z'),
    },
  })
}

/**
 * A member with rows in every table that has a foreign key to `User`, a photo behind every kind of
 * storage key, and one planted text in each free-text column. `other` is the second person in the
 * rows that take two.
 */
export async function seedWholeMember(
  prisma: PrismaClient,
  harness: DeletionHarness,
  label: string,
  at: Date
) {
  const run = randomUUID().slice(0, 8)
  const planted = `planted-${label}-${run}`
  const address = `${label}-${run}@synthetic.test`
  const authUserId = randomUUID()
  const makeUser = (name: string) =>
    prisma.user.create({ data: { email: `${name}-${run}@synthetic.test` } })
  const member = await prisma.user.create({
    data: {
      email: address,
      auth_user_id: authUserId,
      profile: {
        create: {
          display_name: `name-${label}-${run}`,
          birthdate: new Date('1990-05-05T00:00:00.000Z'),
          preferences: { note: planted },
        },
      },
      comfort_profile: { create: {} },
      style_profile: { create: {} },
      look_idea_daily_quota: { create: { utc_day: at, dispatch_count: 1 } },
      commerce_preference: { create: {} },
      premium_theme_preference: { create: { theme: 'jewel_radiance' } },
      wardrobe_onboarding_state: { create: {} },
      location_search_window: { create: { window_start: at, searches: 1 } },
      community_spotlight_read_window: { create: { window_start: at, reads: 1 } },
      community_alias: { create: { alias: `alias-${label}-${run}` } },
      community_comment_analytics_subject: { create: { actor: `actor-${run}` } },
      premium_entitlement: {
        create: {
          status: 'active',
          store: 'stripe',
          product_id: 'premium_monthly',
          will_renew: true,
          current_period_end: new Date(at.getTime() + 24 * HOUR_MS),
          synced_at: at,
          last_event_occurred_at: at,
          last_event_id: `event-${run}`,
        },
      },
      billing_customer: { create: { stripe_customer_id: `cus_${run}` } },
    },
  })
  const userId = member.id
  const [teen, guardian, other] = [
    await makeUser('teen'),
    await makeUser('guardian'),
    await makeUser('other'),
  ]

  const garmentId = randomUUID()
  const formSession = randomUUID()
  const selfieSession = randomUUID()
  const pendingSession = randomUUID()
  const keys = {
    garment: buildGarmentObjectPath(userId, garmentId, 'jpg'),
    myForm: buildSilhouetteObjectPath(userId, formSession, 'jpg'),
    selfie: buildPaletteSelfieObjectPath(userId, selfieSession, 'jpg'),
    unfinished: buildWardrobeStagingObjectPath(userId, 'garment', pendingSession, 'jpg'),
    orphan: buildGarmentObjectPath(userId, randomUUID(), 'png'),
  }
  for (const key of Object.values(keys)) harness.bucket.objects.add(key)

  await prisma.garmentItem.create({
    data: {
      id: garmentId,
      user_id: userId,
      object_path: keys.garment,
      mime_type: 'image/jpeg',
      upload_status: 'ready',
      category: 'top',
      comfort_range: 'mild',
      tag_suggestions: { note: planted },
    },
  })
  const pendingId = randomUUID()
  await prisma.garmentItem.create({
    data: {
      id: pendingId,
      user_id: userId,
      object_path: buildGarmentObjectPath(userId, pendingId, 'jpg'),
      upload_session_id: pendingSession,
      mime_type: 'image/jpeg',
      upload_status: 'pending_upload',
    },
  })
  await prisma.silhouetteProfile.create({
    data: {
      user_id: userId,
      my_form_object_path: keys.myForm,
      my_form_upload_session_id: formSession,
      my_form_mime_type: 'image/jpeg',
      my_form_status: 'ready',
    },
  })
  await prisma.paletteProfile.create({
    data: {
      user_id: userId,
      selfie_object_path: keys.selfie,
      selfie_upload_session_id: selfieSession,
      selfie_mime_type: 'image/jpeg',
      status: 'processing',
      source: 'selfie',
    },
  })
  const insight = await prisma.paletteInsights.create({
    data: { user_id: userId, garment_item_id: garmentId, undertone: planted },
  })
  const capsule = await prisma.outfitCapsule.create({
    data: { user_id: userId, name: planted, description: planted, occasions: ['work'] },
  })
  await prisma.outfitCapsuleGarment.create({
    data: {
      user_id: userId,
      capsule_id: capsule.id,
      garment_id: garmentId,
      garment_order: 0,
    },
  })
  await prisma.outfitRecommendation.create({
    data: {
      user_id: userId,
      scenario: 'work',
      capsule_id: capsule.id,
      reasoning_badges: [planted],
    },
  })
  await prisma.capsuleTelemetryClaim.create({
    data: {
      user_id: userId,
      capsule_id: capsule.id,
      revision: 1,
      event_name: 'capsule_created',
      mutation_key: randomUUID(),
      payload: { userId },
    },
  })
  const look = await prisma.savedLook.create({
    data: {
      user_id: userId,
      source: 'today',
      look_id: 'look',
      weather: 'mild',
      title: planted,
      composition: [],
      swaps: [],
    },
  })
  const wornOn = new Date('2026-12-01T00:00:00.000Z')
  await prisma.wearLog.create({
    data: { user_id: userId, garment_id: garmentId, worn_on: wornOn },
  })
  await prisma.wearLogAction.create({
    data: { user_id: userId, worn_on: wornOn, source_key: 'key', saved_look_id: look.id },
  })
  await prisma.wearLogSource.create({
    data: { user_id: userId, garment_id: garmentId, worn_on: wornOn, source_key: 'key' },
  })
  const place = await prisma.savedLocation.create({
    data: {
      user_id: userId,
      label: planted,
      location_key: 'new-york-ny',
      latitude: 40.1,
      longitude: -73.98,
      timezone: 'America/New_York',
    },
  })
  await prisma.plannerDayPlan.create({
    data: {
      user_id: userId,
      location_id: place.id,
      plan_date: wornOn,
      locale: 'en-US',
      dependency_fingerprint: run,
      plan_payload: { note: planted },
    },
  })
  const trip = await prisma.trip.create({
    data: {
      user_id: userId,
      destination_label: planted,
      location_key: place.location_key,
      time_zone: 'UTC',
      start_date: wornOn,
      end_date: wornOn,
      packing_checks: {
        create: { kind: 'garment', item_id: garmentId, checked: true, revision: 1 },
      },
    },
  })
  await prisma.tripDaySelection.create({
    data: { trip_id: trip.id, user_id: userId, date: wornOn, saved_look_id: look.id },
  })
  await prisma.advisorRecommendationState.create({
    data: { user_id: userId, slot: 'blush', item_key: planted, action: 'saved' },
  })
  await prisma.alertRule.create({
    data: { user_id: userId, rule_type: 'temperature', threshold: 5 },
  })
  await prisma.pushToken.create({
    data: { user_id: userId, token: `ExponentPushToken[${run}]`, permission: 'granted' },
  })

  const cooldownKey = `weather-alert-fingerprint-${run}`
  await prisma.alertCooldownReservation.create({
    data: { deduplication_key: cooldownKey, next_eligible_at: at },
  })
  const [ownEvent, ownAsGuardian, ownAsTeen, sharedEvent, invitationMail] =
    await Promise.all([
      prisma.eventEnvelope.create({
        data: {
          channel: 'alert:weather',
          user_id: userId,
          payload: { userId, planted },
          alert_delivery_outbox: {
            create: { deduplication_key: cooldownKey, reservation_started_at: at },
          },
        },
      }),
      // This member's own mail about a teen they agreed for, as `GuardianService` writes it.
      prisma.eventEnvelope.create({
        data: {
          channel: 'email.guardian-consent-confirmation',
          user_id: userId,
          payload: {
            to: address,
            teenId: teen.id,
            teenEmail: teen.email,
            guardianId: userId,
            consentLevel: 'full',
            grantedAt: at.toISOString(),
            recipientRole: 'guardian',
          },
        },
      }),
      // The same mail about their own consent, which names the guardian who gave it.
      prisma.eventEnvelope.create({
        data: {
          channel: 'email.guardian-consent-confirmation',
          user_id: userId,
          payload: {
            to: address,
            teenId: userId,
            guardianId: guardian.id,
            guardianEmail: guardian.email,
            consentLevel: 'full',
            grantedAt: at.toISOString(),
            recipientRole: 'teen',
          },
        },
      }),
      // A batch row with no owner that names this member and a second one.
      prisma.eventEnvelope.create({
        data: {
          channel: 'batch',
          payload: { members: [userId, other.id], first: userId, second: other.id },
        },
      }),
      // Another member's queued mail to this member's address.
      prisma.eventEnvelope.create({
        data: {
          channel: 'email.guardian-invitation',
          user_id: teen.id,
          payload: {
            to: address,
            teenId: teen.id,
            invitationLink: 'https://web.test/guardian/accept?token=encoded',
            template: { subject: `Hello ${address}`, kept: 'kept' },
          },
        },
      }),
    ])
  await prisma.telemetryEvent.createMany({
    data: [
      { user_id: userId, event_type: 'profile_completed', properties: { userId } },
      { user_id: null, event_type: 'orphaned', properties: { userId } },
      {
        id: `telemetry-shared-${run}`,
        user_id: userId,
        event_type: 'shared',
        properties: { userId, planted, second: other.id, count: 2 },
      },
    ],
  })
  await prisma.jobFailure.create({
    data: {
      queue_name: 'alert-fanout',
      job_id: run,
      job_data: { userId },
      error_message: 'failed',
      attempts: 1,
    },
  })

  // Both sides of a guardian link, and invitations to, from and accepted by this member.
  const consent = await prisma.guardianConsent.create({
    data: { guardian_id: userId, teen_id: teen.id, status: 'granted' },
  })
  await prisma.guardianConsent.create({
    data: { guardian_id: guardian.id, teen_id: userId, status: 'granted' },
  })
  await prisma.guardianInvitation.createMany({
    data: [
      { teen_id: userId, guardian_email: guardian.email, expires_at: at },
      { teen_id: teen.id, guardian_email: address.toUpperCase(), expires_at: at },
      {
        teen_id: teen.id,
        guardian_email: `earlier-${address}`,
        expires_at: at,
        accepted_guardian_id: userId,
      },
    ],
  })
  await prisma.photoAiGrant.create({
    data: {
      user_id: userId,
      feature: 'flat-lay-garments',
      input_class: 'flat-lay-photo',
      provider: 'provider',
      policy_version: '1',
      granted_at: at,
      expires_at: new Date(at.getTime() + HOUR_MS),
    },
  })
  await prisma.auditLog.create({
    data: {
      user_id: userId,
      event_type: 'consent_granted',
      event_data: { guardian_id: userId, teen_id: teen.id },
      ip_address: '203.0.113.7',
    },
  })

  const offer = await seedCatalog(prisma, run)
  await prisma.affiliateClick.create({
    data: {
      user_id: userId,
      token: randomUUID(),
      offer_id: offer.id,
      partner_id: offer.partner_id,
      recommendation_id: planted,
      scenario: 'work',
      surface: 'web',
      locale_region: 'US',
    },
  })
  const receipt = await prisma.billingEvent.create({
    data: {
      provider: 'stripe',
      external_event_id: `evt_${run}`,
      event_type: 'customer.subscription.created',
      user_id: userId,
      store: 'stripe',
      payload: { fetchToken: `sub_${run}`, stripeSubscriptionId: `sub_${run}` },
      occurred_at: at,
      forward_due: true,
    },
  })
  for (const grant of [
    { member_id: userId, granted_by_id: other.id },
    { member_id: other.id, granted_by_id: userId },
  ])
    await prisma.complimentaryAccessGrant.create({ data: { ...grant, reason: 'family' } })

  const community = await seedCommunity(prisma, harness, {
    userId,
    otherId: other.id,
    offerId: offer.id,
    insightId: insight.id,
    planted,
    run,
    at,
  })

  const token = sessionToken(at)
  harness.sessions.set(token, { id: authUserId, email: address })
  return {
    userId,
    address,
    authUserId,
    token,
    planted,
    displayName: `name-${label}-${run}`,
    alias: `alias-${label}-${run}`,
    teenId: teen.id,
    guardianId: guardian.id,
    otherId: other.id,
    garmentId,
    pendingId,
    consentId: consent.id,
    receiptId: receipt.id,
    ownEventId: ownEvent.id,
    ownAsGuardianId: ownAsGuardian.id,
    ownAsTeenId: ownAsTeen.id,
    ownSharedTelemetryId: `telemetry-shared-${run}`,
    cooldownKey,
    stripeSubscriptionId: `sub_${run}`,
    sharedEventId: sharedEvent.id,
    invitationMailId: invitationMail.id,
    stripeCustomerId: `cus_${run}`,
    keys,
    ...community,
  }
}

export type SeededMember = Awaited<ReturnType<typeof seedWholeMember>>

async function seedCommunity(
  prisma: PrismaClient,
  harness: DeletionHarness,
  {
    userId,
    otherId,
    offerId,
    insightId,
    planted,
    run,
    at,
  }: {
    userId: string
    otherId: string
    offerId: string
    insightId: string
    planted: string
    run: string
    at: Date
  }
) {
  const published = {
    status: 'published' as const,
    published_at: at,
    alt_text_confirmed_at: at,
  }
  const postPhoto = `community/post-${run}/${run}.jpg`
  harness.communityStorage.put(postPhoto, Buffer.from('photo'))
  const post = await prisma.lookbookPost.create({
    data: {
      id: `post-${run}`,
      user_id: userId,
      caption: planted,
      image_object_path: postPhoto,
      palette_insight_id: insightId,
      ...published,
    },
  })
  const otherPost = await prisma.lookbookPost.create({
    data: { user_id: otherId, caption: 'kept', ...published },
  })
  for (const [author, target] of [
    [userId, otherPost.id],
    [otherId, post.id],
  ] as const) {
    await prisma.engagementEvent.create({
      data: { user_id: author, post_id: target, event_type: 'opened' },
    })
    await prisma.communityReaction.create({
      data: { user_id: author, post_id: target, selection: 'love' },
    })
  }
  await prisma.communityReactionReceipt.create({
    data: {
      user_id: userId,
      mutation_id: randomUUID(),
      post_id: otherPost.id,
      base_revision: 0,
    },
  })
  await prisma.communityReactionOutbox.create({
    data: {
      id: randomUUID(),
      user_id: userId,
      post_id: otherPost.id,
      event_type: 'community_reaction_added',
      payload: {},
    },
  })
  const comment = await prisma.communityComment.create({
    data: {
      post_id: otherPost.id,
      user_id: userId,
      body: planted,
      locale: 'en-US',
      platform: 'web',
    },
  })
  await prisma.communityCommentReceipt.create({
    data: {
      user_id: userId,
      mutation_id: randomUUID(),
      payload_hash: run,
      comment_id: comment.id,
    },
  })
  const routed = {
    routed_at: at,
    accepted_at: at,
    sla_due_at: new Date(at.getTime() + 24 * HOUR_MS),
  }
  const otherComment = await prisma.communityComment.create({
    data: {
      post_id: post.id,
      user_id: otherId,
      body: 'kept',
      locale: 'en-US',
      platform: 'web',
    },
  })
  await prisma.communityCommentReport.createMany({
    data: [
      {
        comment_id: comment.id,
        reporter_id: otherId,
        comment_author_id: userId,
        reason: 'spam',
        ...routed,
      },
      {
        comment_id: otherComment.id,
        reporter_id: userId,
        comment_author_id: otherId,
        reason: 'spam',
        ...routed,
      },
    ],
  })
  await prisma.communityPostReport.create({
    data: {
      post_id: otherPost.id,
      reporter_id: userId,
      reason: 'spam',
      details: planted,
      sla_due_at: at,
    },
  })
  await prisma.moderationEvent.create({
    data: {
      post_id: post.id,
      flagged_by_id: userId,
      reviewed_by_id: userId,
      action: 'flagged',
      reason: 'unsafe_class',
    },
  })
  const decision = (data: Partial<Prisma.ModerationDecisionUncheckedCreateInput>) =>
    prisma.moderationDecision.create({
      data: {
        case_key: `post.${randomUUID()}`,
        sequence: 1,
        source: 'post',
        action: 'ban',
        reason: 'A rationale written by the moderator.',
        moderator_role: 'moderator',
        mutation_id: randomUUID(),
        payload_hash: 'seeded',
        response: {},
        is_terminal: true,
        decided_at: at,
        ...data,
      },
    })
  const ban = await decision({ subject_user_id: userId, moderator_id: otherId })
  // This member is staff as well: they decided a case, sponsored a post and erased another account.
  const decided = await decision({ subject_user_id: otherId, moderator_id: userId })
  await prisma.communitySanction.create({
    data: {
      user_id: userId,
      decision_id: ban.id,
      case_key: ban.case_key,
      kind: 'permanent',
      created_at: at,
    },
  })
  const sponsorship = await prisma.communityPostSponsorship.create({
    data: {
      post_id: otherPost.id,
      offer_id: offerId,
      starts_at: at,
      created_by_id: userId,
      create_reason: 'owner_pick',
      ended_at: at,
      ended_by_id: userId,
      end_reason: 'campaign_ended',
    },
  })
  await prisma.moderationErasureRequest.create({
    data: { id: randomUUID(), requested_by: userId, requested_at: at, completed_at: at },
  })
  return {
    postId: post.id,
    postPhoto,
    otherPostId: otherPost.id,
    otherCommentId: otherComment.id,
    decisionId: decided.id,
    banId: ban.id,
    sponsorshipId: sponsorship.id,
  }
}

export type UserReference = { table: string; column: string; rule: string }

/** Every foreign key to `User` in the live catalog, with its delete action. */
export function userReferences(prisma: PrismaClient): Promise<UserReference[]> {
  return prisma.$queryRaw<UserReference[]>`
    SELECT c.conrelid::regclass::text AS "table", a.attname AS "column",
           c.confdeltype::text AS rule
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass
     ORDER BY 1, 2`
}

/** Which of these columns hold the member's id in at least one row, as `table.column`. */
export async function columnsNaming(
  prisma: PrismaClient,
  references: readonly UserReference[],
  userId: string
): Promise<string[]> {
  const naming: string[] = []
  for (const { table, column } of references) {
    const [row] = await prisma.$queryRawUnsafe<{ hit: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM ${table} WHERE "${column}" = $1) AS hit`,
      userId
    )
    if (row?.hit) naming.push(`${table.replaceAll('"', '')}.${column}`)
  }
  return naming
}
