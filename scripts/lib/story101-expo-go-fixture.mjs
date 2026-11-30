// Step 101: one per-member synthetic post for the standard Expo Go editor flow.
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'

export const EXPO_GO_FACE_COVER_FLOW = 'maestro/community-share-card-face-cover.yaml'

const source = new URL(
  '../../playwright/support/fixtures/share-card-worker-portraits.png',
  import.meta.url
)
const pathOf = (id) => `community/${id}/synthetic-portrait.png`

export function expoGoFaceCoverFixture(storage) {
  const fixtures = new Map()
  const after = async (prisma, userId) => {
    const id = fixtures.get(userId)
    if (!id) return
    await prisma.lookbookPost.deleteMany({ where: { id, user_id: userId } })
    if ((await storage().remove([pathOf(id)])).error)
      throw new Error('expo_go_face_cover_fixture_cleanup_failed')
    fixtures.delete(userId)
  }
  return {
    after,
    before: async (prisma, userId) => {
      await after(prisma, userId)
      const id = 'story101-expo-' + randomUUID().replaceAll('-', '')
      fixtures.set(userId, id)
      const image = await fs.readFile(source)
      const checksum = createHash('sha256').update(image).digest('hex')
      const objectPath = pathOf(id)
      const response = await storage().upload(objectPath, image, {
        contentType: 'image/png',
        upsert: false,
      })
      if (response.error) throw new Error('expo_go_face_cover_fixture_upload_failed')
      const now = new Date()
      try {
        await prisma.lookbookPost.create({
          data: {
            id,
            user_id: userId,
            status: 'published',
            caption: 'Synthetic photo for native face cover verification.',
            alt_text: 'Two synthetic portraits.',
            alt_text_confirmed_at: now,
            submitted_at: now,
            published_at: now,
            image_object_path: objectPath,
            image_content_type: 'image/png',
            image_checksum: checksum,
            image_byte_size: image.byteLength,
            climate_band: 'temperate_dry',
            locale: 'en-US',
          },
        })
      } catch (error) {
        await after(prisma, userId)
        throw error
      }
    },
  }
}
