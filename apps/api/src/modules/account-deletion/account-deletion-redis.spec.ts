// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17: a deletion never edits Redis, so nothing that stays there longer than a deletion takes
// may name a member. BullMQ keeps finished jobs; every other key with a member's id (the ritual
// cache) expires within 15 minutes, and a deletion takes more than two hours.
import { describe, expect, it } from 'vitest'
import { paletteAnalysisProcessingJobSchema } from '../commerce/palette-analysis-processing.queue.js'
import {
  communityCommentJobSchema,
  communityModerationJobSchema,
} from '../community/community-moderation.queue.js'
import { spotlightSnapshotSchema } from '../community/community-spotlight-cache.js'
import { silhouettePhotoProcessingJobSchema } from '../wardrobe/silhouette-photo-processing.queue.js'
import { garmentColorProcessingJobSchema } from '../wardrobe/wardrobe-processing.queue.js'

describe('what Redis keeps (Story 8.17 AC8)', () => {
  it.each([
    ['palette analysis', paletteAnalysisProcessingJobSchema],
    ['garment color', garmentColorProcessingJobSchema],
    ['My Form photo', silhouettePhotoProcessingJobSchema],
    ['post screening', communityModerationJobSchema],
    ['comment screening', communityCommentJobSchema],
    ['spotlight snapshot', spotlightSnapshotSchema],
  ])('[8.17-UNIT-40] %s has no field for a member', (_label, schema) => {
    const fields = Object.keys(schema.shape)
    expect(fields.length).toBeGreaterThan(0)
    expect(
      fields.filter((field) =>
        /user|member|owner|author|email|teen|guardian/i.test(field)
      )
    ).toEqual([])
  })
})
