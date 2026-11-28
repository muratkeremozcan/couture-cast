import { wearLogTimeZoneSchema } from '@couture/api-client/contracts/http'
import type { Prisma } from '@prisma/client'

export async function resolveWearTimeZone(
  db: Prisma.TransactionClient,
  userId: string,
  deviceTimeZone: string
): Promise<string> {
  const owner = await db.user.findUnique({
    where: { id: userId },
    select: {
      notification_preference: { select: { timezone: true, timezone_configured: true } },
      saved_locations: {
        where: { is_primary: true },
        take: 1,
        select: { timezone: true },
      },
    },
  })
  const preference = owner?.notification_preference
  for (const candidate of [
    preference?.timezone_configured ? preference.timezone : undefined,
    owner?.saved_locations[0]?.timezone,
  ]) {
    if (candidate && wearLogTimeZoneSchema.safeParse(candidate).success) return candidate
  }
  return deviceTimeZone
}
