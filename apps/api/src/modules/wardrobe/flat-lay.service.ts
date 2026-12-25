import { randomUUID } from 'node:crypto'
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common'
import sharp from 'sharp'
import {
  FLAT_LAY_MAX_MASK_BYTES,
  FLAT_LAY_MAX_PIECES,
  FLAT_LAY_REVIEW_LIFETIME_MS,
  type FlatLayConfirmation,
  type FlatLayReview,
  type FlatLaySelection,
} from '@couture/api-client/contracts/http'
import type { RequestAuthContext } from '../auth/security.types'
import { FlatLayDetector, type FlatLayDetection } from './flat-lay-detector'
import {
  digest,
  issueReviewToken,
  readReviewToken,
  reviewSigningKey,
} from './review-token'
import { WardrobeService } from './wardrobe.service'

type MaskGrant = {
  reviewId: string
  reviewItems: string[]
  itemId: string
  expiresAt: number
  sha256: string
}

const TOKEN_NAMESPACE = 'couture/wardrobe/flat-lay-mask/v1'

function invalid(): never {
  throw new BadRequestException('FLAT_LAY_INVALID')
}

function reviewBusy(): never {
  const statusCode = HttpStatus.TOO_MANY_REQUESTS
  throw new HttpException(
    { statusCode, message: 'FLAT_LAY_BUSY', error: 'Too Many Requests' },
    statusCode
  )
}

async function maskDimensions(bytes: Buffer) {
  const metadata = await sharp(bytes, { limitInputPixels: 700 ** 2 })
    .metadata()
    .catch(invalid)
  if (
    metadata.format !== 'webp' ||
    (metadata.pages ?? 1) !== 1 ||
    !metadata.hasAlpha ||
    metadata.exif ||
    metadata.iptc ||
    metadata.icc ||
    metadata.xmp ||
    !metadata.width ||
    !metadata.height
  )
    invalid()
  return { widthPx: metadata.width, heightPx: metadata.height }
}

@Injectable()
export class FlatLayService {
  private readonly activeReviews = new Set<string>()

  constructor(
    @Inject(FlatLayDetector) private readonly detector: FlatLayDetector,
    @Inject(WardrobeService) private readonly wardrobe: WardrobeService
  ) {}

  async review(userId: string, photo: Buffer): Promise<FlatLayReview> {
    if (this.activeReviews.has(userId)) reviewBusy()
    this.activeReviews.add(userId)
    try {
      return this.buildReview(userId, await this.detector.detect(photo))
    } finally {
      this.activeReviews.delete(userId)
    }
  }

  private buildReview(userId: string, result: FlatLayDetection): FlatLayReview {
    if (result.kind === 'busy') reviewBusy()
    if (result.kind === 'person')
      throw new UnprocessableEntityException('FLAT_LAY_PERSON')
    if (
      result.kind === 'uncertain' ||
      result.items.length < 2 ||
      result.items.length > FLAT_LAY_MAX_PIECES ||
      result.items.some(
        ({ bytes }) => bytes.length === 0 || bytes.length > FLAT_LAY_MAX_MASK_BYTES
      )
    )
      throw new UnprocessableEntityException('FLAT_LAY_UNCERTAIN')

    const key = reviewSigningKey(TOKEN_NAMESPACE)
    const reviewId = randomUUID()
    const reviewItems = result.items.map(() => randomUUID())
    const expiresAt = Date.now() + FLAT_LAY_REVIEW_LIFETIME_MS
    return {
      expiresAt: new Date(expiresAt).toISOString(),
      items: result.items.map(({ bytes, category }, index) => {
        const itemId = reviewItems[index]!
        return {
          id: itemId,
          mask: bytes.toString('base64'),
          category,
          token: issueReviewToken(key, userId, {
            reviewId,
            reviewItems,
            itemId,
            expiresAt,
            sha256: digest(bytes),
          }),
        }
      }),
    }
  }

  async confirm(
    auth: RequestAuthContext,
    input: FlatLaySelection
  ): Promise<FlatLayConfirmation> {
    const key = reviewSigningKey(TOKEN_NAMESPACE)
    const seen = new Set<string>()
    const now = Date.now()
    const verified = input.items.map(({ id, mask, token, tags }) => {
      const grant = readReviewToken<MaskGrant>(key, auth.userId, token) ?? invalid()
      const bytes = Buffer.from(mask, 'base64')
      if (
        grant.itemId !== id ||
        !grant.reviewItems.includes(id) ||
        grant.expiresAt <= now ||
        seen.has(id) ||
        bytes.length === 0 ||
        bytes.length > FLAT_LAY_MAX_MASK_BYTES ||
        mask !== bytes.toString('base64') ||
        grant.sha256 !== digest(bytes)
      )
        invalid()
      seen.add(id)
      return {
        id,
        grant,
        bytes,
        tags: {
          category: tags.category,
          subtype: tags.subtype ?? null,
          material: tags.material ?? null,
          comfortRange: tags.comfortRange ?? null,
        },
      }
    })

    const review = verified[0]?.grant
    if (!review || verified.some(({ grant }) => grant.reviewId !== review.reviewId))
      invalid()
    const pieces = await Promise.all(
      verified.map(async ({ grant, ...piece }) => ({
        ...piece,
        sha256: grant.sha256,
        ...(await maskDimensions(piece.bytes)),
      }))
    )
    return this.wardrobe.commitFlatLay(auth.userId, auth.role, {
      reviewId: review.reviewId,
      reviewItems: review.reviewItems,
      expiresAt: new Date(review.expiresAt),
      pieces,
    })
  }
}
