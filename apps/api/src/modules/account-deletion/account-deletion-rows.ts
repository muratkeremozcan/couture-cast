// Story 8.17 owner: which rows go with a deleted account.
import type { Prisma } from '@prisma/client'
import { removeOwnedRows } from './account-deletion-mentions.js'

type Tx = Prisma.TransactionClient

/**
 * Takes the exclusive privacy guards that deleting these rows, and then the `User` row, needs: the
 * member, the teens of consents they gave, and every post their cascades reach. The database
 * function takes them in one fixed order, so two deletions cannot deadlock.
 */
export async function guardMemberDeletion(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`
    SELECT community_privacy_guards(
      ARRAY(SELECT ${userId}::text
            UNION SELECT teen_id FROM "GuardianConsent" WHERE guardian_id = ${userId}),
      ARRAY(SELECT id FROM "LookbookPost" WHERE user_id = ${userId}
            UNION SELECT post_id FROM "CommunityComment" WHERE user_id = ${userId}),
      true)`
}

/**
 * A cooldown's key is a hash that includes the member's id, and nothing else ties it to them than
 * the deliveries of their own alerts, so it goes while those are still there.
 */
async function deleteAlertCooldowns(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`
    DELETE FROM "AlertCooldownReservation" WHERE deduplication_key IN (
      SELECT delivery.deduplication_key FROM "AlertDeliveryOutbox" AS delivery
        JOIN "EventEnvelope" AS event ON event.id = delivery.event_id
       WHERE event.user_id = ${userId})`
  await tx.alertDeliveryOutbox.deleteMany({ where: { event: { user_id: userId } } })
}

/**
 * Deletes every row the member owns except their garments, the photo rows (which first hand their
 * keys to the deletion outbox) and the community rows the erasure sweep owns. It is safe to
 * repeat, and it runs again in the last transaction, because a request that was in flight at
 * acceptance, or a late garment purge, can still write a row.
 *
 * JSON that names the member in a row nobody or somebody else owns is not found here:
 * `scanMentions` reads for that outside any long transaction.
 *
 * `User` cascades would remove most of these. They go here too, because an account whose garment
 * is under legal hold keeps its bare `User` row. `account-deletion.integration.spec.ts` reads the
 * catalog and fails when a new table points at `User` and is not covered.
 */
export async function deleteMemberRows(tx: Tx, userId: string): Promise<void> {
  const where = { user_id: userId }
  // Before the capsules they name: that key has no delete action.
  await tx.outfitRecommendation.deleteMany({ where })
  await tx.paletteInsights.deleteMany({ where })
  await tx.plannerDayPlan.deleteMany({ where })
  await tx.trip.deleteMany({ where })
  await tx.wearLogAction.deleteMany({ where })
  await tx.wearLog.deleteMany({ where })
  await tx.savedLook.deleteMany({ where })
  await tx.outfitCapsuleGarment.deleteMany({ where })
  await tx.outfitCapsule.deleteMany({ where })
  await tx.capsuleTelemetryClaim.deleteMany({ where })
  await tx.advisorRecommendationState.deleteMany({ where })
  await tx.wardrobeOnboardingState.deleteMany({ where })
  await tx.styleProfile.deleteMany({ where })
  await tx.comfortPreferences.deleteMany({ where })
  await tx.lookIdeaDailyQuota.deleteMany({ where })
  await tx.photoAiGrant.deleteMany({ where })
  await tx.savedLocation.deleteMany({ where })
  await tx.locationSearchWindow.deleteMany({ where })
  await tx.alertRule.deleteMany({ where })
  await tx.notificationPreference.deleteMany({ where })
  await deleteAlertCooldowns(tx, userId)
  await tx.commercePreference.deleteMany({ where })
  await tx.affiliateClick.deleteMany({ where })
  await tx.premiumEntitlement.deleteMany({ where })
  await tx.premiumThemePreference.deleteMany({ where })
  // A trigger drops the Stripe subscription ids of the event in the same update.
  await tx.billingEvent.updateMany({ where, data: { user_id: null } })
  await tx.pushToken.deleteMany({ where })
  await tx.engagementEvent.deleteMany({ where })
  await tx.communityReaction.deleteMany({ where })
  await tx.communityReactionReceipt.deleteMany({ where })
  await tx.communityReactionOutbox.deleteMany({ where })
  await tx.communityCommentReceipt.deleteMany({ where })
  await tx.communityCommentAnalyticsSubject.deleteMany({ where })
  await tx.communityNotificationPreference.deleteMany({ where })
  await tx.communitySpotlightReadWindow.deleteMany({ where })
  await tx.communitySubject.deleteMany({ where: { member_id: userId } })
  await tx.communityPostSponsorship.updateMany({
    where: { created_by_id: userId },
    data: { created_by_id: null },
  })
  await tx.communityPostSponsorship.updateMany({
    where: { ended_by_id: userId },
    data: { ended_by_id: null },
  })
  await tx.complimentaryAccessGrant.deleteMany({ where: { member_id: userId } })
  await tx.complimentaryAccessGrant.updateMany({
    where: { granted_by_id: userId },
    data: { granted_by_id: null },
  })
  await tx.complimentaryAccessGrant.updateMany({
    where: { revoked_by_id: userId },
    data: { revoked_by_id: null },
  })
  await tx.guardianConsent.deleteMany({
    where: { OR: [{ guardian_id: userId }, { teen_id: userId }] },
  })
  await tx.guardianInvitation.deleteMany({
    where: { OR: [{ teen_id: userId }, { accepted_guardian_id: userId }] },
  })
  await removeOwnedRows(tx, userId)
  await tx.userProfile.deleteMany({ where })
}
