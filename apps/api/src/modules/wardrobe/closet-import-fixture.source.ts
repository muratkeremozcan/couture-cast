import { Injectable } from '@nestjs/common'
import type {
  ClosetImportReview,
  ClosetImportSourceId,
  ClosetImportSourceKind,
  FlatLayTags,
} from '@couture/api-client/contracts/http'
import sharp from 'sharp'
import { allowsTestOnlySecrets } from '../../config/runtime-environment'

/** One piece as its source describes it. The server alone resolves `ref` to an image. */
export type ClosetImportCandidate = Pick<
  ClosetImportReview['candidates'][number],
  'label' | 'brand' | 'colorFamily'
> & { ref: string; tags: Required<FlatLayTags>; image: Buffer | null }

export interface ClosetImportSource {
  readonly id: ClosetImportSourceId
  readonly kind: ClosetImportSourceKind
  /** False keeps the entry hidden and refuses review and confirm. */
  isOpen(): boolean
  load(userId: string): Promise<ClosetImportCandidate[]>
}

type FixturePiece = Omit<ClosetImportCandidate, 'image'> & { drawing: string | null }

const PIECES: readonly FixturePiece[] = [
  {
    ref: 'white-t-shirt',
    label: 'Crew neck T-shirt',
    brand: 'Sample Basics',
    colorFamily: 'white',
    tags: { category: 'top', subtype: null, material: 'cotton', comfortRange: 'mild' },
    drawing:
      '<path fill="#f4f4f2" stroke="#b9b9b4" stroke-width="4" d="M96 48l32-16q32 24 64 0l32 16 40 56-36 24-16-20v164H108V108l-16 20-36-24z"/>',
  },
  {
    ref: 'striped-shirt',
    label: 'Striped linen shirt',
    brand: 'Sample Basics',
    colorFamily: 'blue',
    tags: { category: 'top', subtype: null, material: 'linen', comfortRange: 'warm' },
    drawing:
      '<path fill="#7fa3d6" stroke="#2f5597" stroke-width="4" d="M104 40l36-12 20 20 20-20 36 12 44 120-32 12-24-60v172H116V112l-24 60-32-12z"/><path stroke="#ffffff" stroke-width="8" d="M130 60v220M190 60v220"/>',
  },
  {
    ref: 'blue-jeans',
    label: 'Straight jeans',
    brand: 'Sample Denim',
    colorFamily: 'blue',
    tags: {
      category: 'bottom',
      subtype: null,
      material: 'denim',
      comfortRange: 'mild',
    },
    drawing:
      '<path fill="#34567f" stroke="#1d3350" stroke-width="4" d="M100 32h120l16 256h-56l-20-168-20 168H84z"/>',
  },
  {
    ref: 'black-boots',
    label: 'Black boots',
    brand: null,
    colorFamily: 'black',
    tags: { category: null, subtype: null, material: 'leather', comfortRange: null },
    drawing:
      '<path fill="#2b2b2b" stroke="#777777" stroke-width="4" d="M48 72h72v120l40 24v48H48zM176 72h72v120l40 24v48H176z"/>',
  },
  {
    ref: 'wool-scarf',
    label: 'Wool scarf',
    brand: 'Sample Knits',
    colorFamily: null,
    tags: {
      category: 'accessory',
      subtype: null,
      material: 'wool',
      comfortRange: 'cold',
    },
    drawing: null,
  },
]

function draw(drawing: string) {
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">${drawing}</svg>`
    )
  )
    .webp({ quality: 82 })
    .toBuffer()
}

/**
 * A made-up receipt that proves the import review before a real source exists. It opens only
 * when `CLOSET_IMPORT_FIXTURE=true` is set in a local or test environment.
 */
@Injectable()
export class ClosetImportFixtureSource implements ClosetImportSource {
  readonly id = 'fixture'
  readonly kind = 'receipt'

  isOpen() {
    return process.env.CLOSET_IMPORT_FIXTURE === 'true' && allowsTestOnlySecrets()
  }

  load(_userId: string): Promise<ClosetImportCandidate[]> {
    void _userId
    return Promise.all(
      PIECES.map(async ({ drawing, ...piece }) => ({
        ...piece,
        image: drawing === null ? null : await draw(drawing),
      }))
    )
  }
}
