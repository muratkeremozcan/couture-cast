// Story 5.4 owns these selfie rules and Story 8.17 shares them. They stay apart from the palette
// service so the wardrobe worker can erase a selfie without loading the billing clients.
import type { PaletteProfile } from '@prisma/client'
import type { interactiveTransaction } from '../../prisma/prisma-client.js'
import {
  ambiguousPublicationHorizon,
  type PublicationClaim,
} from '../wardrobe/wardrobe-publication.js'
import { ownSessionObjectsToRemove } from '../wardrobe/wardrobe-upload-paths.js'

/**
 * Every object a replaced or erased selfie can leave: the member's own final selfie and the
 * session's staging key, each only when the row's ids can vouch for it.
 */
export function selfieObjectsToRemove(profile: PaletteProfile | null): string[] {
  if (!profile) return []
  return ownSessionObjectsToRemove({
    kind: 'palette',
    rowId: profile.id,
    userId: profile.user_id,
    uploadSessionId: profile.selfie_upload_session_id,
    mimeType: profile.selfie_mime_type,
    storedObjectPath: profile.selfie_object_path,
  })
}

/**
 * Serializes every selfie lifecycle change of one member: allocation, replacement and erasure.
 * The profile row is locked too: a commit claims its publication with a row update, so that
 * claim either landed before the caller reads the row (and is seen) or waits until the caller's
 * transaction ends.
 */
export async function lockPaletteProfile(
  tx: Parameters<Parameters<typeof interactiveTransaction>[1]>[0],
  userId: string
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('palette_profile:' || ${userId}))`
  await tx.$queryRaw`SELECT 1 FROM "PaletteProfile" WHERE user_id = ${userId} FOR UPDATE`
}

export function selfiePublicationClaim(profile: PaletteProfile): PublicationClaim {
  return {
    attemptId: profile.selfie_publish_attempt_id,
    startedAt: profile.selfie_publish_started_at,
    cleanupUntil: profile.selfie_publish_cleanup_until,
    committable:
      profile.status === 'pending_upload' || profile.status === 'bytes_uploaded',
  }
}

/**
 * Until when the keys of a selfie session that a commit may still be publishing must be removed
 * again and again (see `ambiguousPublicationHorizon`), or null when no publication is in flight.
 */
export function selfieRemovalHorizon(profile: PaletteProfile | null): Date | null {
  if (!profile) return null
  return ambiguousPublicationHorizon(selfiePublicationClaim(profile))
}
