import type { Prisma } from '@prisma/client'

export const activeGarmentFilter = {
  upload_status: 'ready',
  retention_status: 'active',
  deletion_requested_at: null,
} satisfies Prisma.GarmentItemWhereInput
