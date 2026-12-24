import { randomUUID } from 'node:crypto'
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { PrismaClient, type Prisma } from '@prisma/client'
import sharp from 'sharp'
import {
  CLOSET_IMPORT_LIFETIME_MS,
  CLOSET_IMPORT_MAX_MATCHES,
  CLOSET_IMPORT_MAX_PHOTO_BYTES,
  CLOSET_IMPORT_MIN_PHOTO_EDGE,
  type ClosetImportConfirmation,
  type ClosetImportResult,
  type ClosetImportReview,
  type ClosetImportSelection,
  type ClosetImportSourceId,
  type ClosetImportSources,
} from '@couture/api-client/contracts/http'
import type { RequestAuthContext } from '../auth/security.types'
import { GuardianService } from '../guardian/guardian.service'
import {
  ClosetImportFixtureSource,
  type ClosetImportCandidate,
  type ClosetImportSource,
} from './closet-import-fixture.source'
import {
  digest,
  issueReviewToken,
  readReviewToken,
  reviewSigningKey,
} from './review-token'
import { WardrobeService, type ClosetImportPiece } from './wardrobe.service'

const TOKEN_NAMESPACE = 'couture/wardrobe/closet-import/v1'
const MAX_PHOTO_PIXELS = 4096 ** 2
const SAVED_PHOTO_EDGE = 1024

type CandidateGrant = {
  draftId: string
  itemId: string
  sourceId: ClosetImportSourceId
  ref: string
  /** Digest of the source image the member saw; null when the source has none. */
  sha256: string | null
  consent: string
  expiresAt: number
}

type VerifiedItem = {
  id: string
  grant: CandidateGrant
  photo: Buffer | null
  tags: ClosetImportPiece['tags']
}

type ResolvedImage = Pick<
  ClosetImportPiece,
  'bytes' | 'confirmedSha256' | 'widthPx' | 'heightPx'
>

function invalid(): never {
  throw new BadRequestException('IMPORT_INVALID')
}

/** The member's own photo, bounded, upright and without its metadata. Null when it is unusable. */
async function preparePhoto(photo: Buffer): Promise<ResolvedImage | null> {
  try {
    const image = sharp(photo, { limitInputPixels: MAX_PHOTO_PIXELS, failOn: 'error' })
    const { format, pages, width, height } = await image.metadata()
    if (
      !['jpeg', 'png', 'webp'].includes(format ?? '') ||
      (pages ?? 1) !== 1 ||
      Math.min(width ?? 0, height ?? 0) < CLOSET_IMPORT_MIN_PHOTO_EDGE
    )
      return null
    const { data, info } = await image
      .rotate()
      .resize(SAVED_PHOTO_EDGE, SAVED_PHOTO_EDGE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true })
    return {
      bytes: data,
      confirmedSha256: digest(photo),
      widthPx: info.width,
      heightPx: info.height,
    }
  } catch {
    return null
  }
}

async function sourceImage(
  candidate: ClosetImportCandidate | undefined,
  { sha256 }: CandidateGrant
): Promise<ResolvedImage | null> {
  const bytes = candidate?.image
  if (!bytes || digest(bytes) !== sha256) return null
  const { width, height } = await sharp(bytes).metadata()
  return { bytes, confirmedSha256: sha256, widthPx: width, heightPx: height }
}

@Injectable()
export class ClosetImportService {
  private readonly registered: readonly ClosetImportSource[]

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(GuardianService) private readonly guardian: GuardianService,
    @Inject(WardrobeService) private readonly wardrobe: WardrobeService,
    @Inject(ClosetImportFixtureSource) fixture: ClosetImportFixtureSource
  ) {
    this.registered = [fixture]
  }

  private openSources() {
    return this.registered.filter((source) => source.isOpen())
  }

  private requireSource(id: ClosetImportSourceId) {
    const source = this.openSources().find((open) => open.id === id)
    if (!source) throw new ServiceUnavailableException('IMPORT_DISABLED')
    return source
  }

  assertOpen() {
    if (!this.openSources().length)
      throw new ServiceUnavailableException('IMPORT_DISABLED')
  }

  async sources(auth: RequestAuthContext): Promise<ClosetImportSources> {
    const sources = this.openSources().map(({ id, kind }) => ({ id, kind }))
    if (!sources.length) return { sources }
    try {
      await this.guardian.assertWardrobeUploadAllowed(auth.userId, auth.role)
    } catch (error) {
      if (error instanceof ForbiddenException) return { sources: [] }
      throw error
    }
    return { sources }
  }

  /**
   * Changes whenever guardian consent is granted, revoked or granted again, so a draft reviewed
   * under one consent never works under a later one.
   */
  private async consentDigest(
    userId: string,
    db: Prisma.TransactionClient = this.prisma
  ) {
    const consents = await db.guardianConsent.findMany({
      where: { teen_id: userId },
      select: { id: true, status: true, consent_granted_at: true, revoked_at: true },
      orderBy: { id: 'asc' },
    })
    return digest(JSON.stringify(consents))
  }

  async review(
    userId: string,
    sourceId: ClosetImportSourceId
  ): Promise<ClosetImportReview> {
    const source = this.requireSource(sourceId)
    // Read before the source runs, so a consent change during the load also ends the draft.
    const consent = await this.consentDigest(userId)
    const candidates = await source.load(userId)
    const pieces = candidates.map((candidate) => ({
      candidate,
      sha256: candidate.image && digest(candidate.image),
    }))
    const matches = await this.wardrobe.findImportMatches(
      userId,
      pieces.map(({ candidate, sha256 }) => ({
        ...candidate.tags,
        colorFamily: candidate.colorFamily,
        sha256,
      })),
      CLOSET_IMPORT_MAX_MATCHES
    )
    await this.guardian.assertWardrobeUploadAllowed(userId)

    const key = reviewSigningKey(TOKEN_NAMESPACE)
    const draftId = randomUUID()
    const expiresAt = Date.now() + CLOSET_IMPORT_LIFETIME_MS
    return {
      draftId,
      sourceKind: source.kind,
      expiresAt: new Date(expiresAt).toISOString(),
      candidates: pieces.map(({ candidate, sha256 }, index) => {
        const itemId = randomUUID()
        const grant: CandidateGrant = {
          draftId,
          itemId,
          sourceId,
          ref: candidate.ref,
          sha256,
          consent,
          expiresAt,
        }
        return {
          id: itemId,
          token: issueReviewToken(key, userId, grant),
          label: candidate.label,
          brand: candidate.brand,
          colorFamily: candidate.colorFamily,
          tags: candidate.tags,
          preview: candidate.image?.toString('base64') ?? null,
          possibleMatches: matches[index] ?? [],
        }
      }),
    }
  }

  async confirm(
    auth: RequestAuthContext,
    input: ClosetImportSelection
  ): Promise<ClosetImportConfirmation> {
    const items = this.verify(auth.userId, input)
    const { draftId, sourceId, expiresAt, consent } = items[0]!.grant
    const source = this.requireSource(sourceId)
    if (consent !== (await this.consentDigest(auth.userId))) invalid()

    // A piece an earlier attempt saved is answered from its garment, whatever the source says now.
    const saved = await this.wardrobe.findSavedClosetImports(
      auth.userId,
      draftId,
      items.map(({ id, grant, photo, tags }) => ({
        id,
        tags,
        confirmedSha256: photo ? digest(photo) : (grant.sha256 ?? invalid()),
      }))
    )
    const results = new Map(saved.map((result) => [result.id, result]))
    const unsaved = items.filter(({ id }) => !results.has(id))
    if (unsaved.length) {
      const { pieces, refused } = await this.resolveImages(auth.userId, source, unsaved)
      const committed = pieces.length
        ? await this.wardrobe.commitClosetImport(auth.userId, auth.role, {
            draftId,
            expiresAt: new Date(expiresAt),
            pieces,
            authorizeSave: async (tx) => {
              await this.guardian.assertWardrobeUploadAllowed(auth.userId, auth.role, tx)
              if (consent !== (await this.consentDigest(auth.userId, tx))) invalid()
            },
          })
        : []
      for (const result of [...committed, ...refused]) results.set(result.id, result)
    }
    return { results: items.map(({ id }) => results.get(id)!) }
  }

  /** The bytes to save for each piece, and an answer for each piece without usable bytes. */
  private async resolveImages(
    userId: string,
    source: ClosetImportSource,
    items: readonly VerifiedItem[]
  ) {
    const byRef = new Map(
      (await source.load(userId)).map((candidate) => [candidate.ref, candidate])
    )
    const pieces: ClosetImportPiece[] = []
    const refused: ClosetImportResult[] = []
    for (const { id, grant, photo, tags } of items) {
      const candidate = byRef.get(grant.ref)
      const image = photo
        ? candidate && (await preparePhoto(photo))
        : await sourceImage(candidate, grant)
      if (image) pieces.push({ id, tags, ...image })
      else
        refused.push({
          id,
          status: 'failed',
          code: photo && candidate ? 'IMPORT_PHOTO_INVALID' : 'IMPORT_UNAVAILABLE',
        })
    }
    return { pieces, refused }
  }

  /** Every item must be signed for this member, belong to one live draft and appear once. */
  private verify(userId: string, input: ClosetImportSelection): VerifiedItem[] {
    const key = reviewSigningKey(TOKEN_NAMESPACE)
    const now = Date.now()
    const items = input.items.map(({ id, token, tags, photo }) => {
      const grant = readReviewToken<CandidateGrant>(key, userId, token) ?? invalid()
      const bytes = photo === undefined ? null : Buffer.from(photo, 'base64')
      if (
        grant.itemId !== id ||
        grant.expiresAt <= now ||
        // A piece takes the member's photo exactly when its source has no image.
        (grant.sha256 === null) !== (bytes !== null) ||
        (bytes &&
          (bytes.length > CLOSET_IMPORT_MAX_PHOTO_BYTES ||
            photo !== bytes.toString('base64')))
      )
        invalid()
      return {
        id,
        grant,
        photo: bytes,
        tags: {
          category: tags.category,
          subtype: tags.subtype ?? null,
          material: tags.material ?? null,
          comfortRange: tags.comfortRange ?? null,
        },
      }
    })
    const draftId = items[0]?.grant.draftId
    if (
      new Set(items.map(({ id }) => id)).size !== items.length ||
      items.some(({ grant }) => grant.draftId !== draftId)
    )
      invalid()
    return items
  }
}
