import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { allowsTestOnlySecrets } from '../../config/runtime-environment.js'
import {
  SIGNED_UPLOAD_LIFETIME_MS,
  signedUploadExpiry as readSignedUploadExpiry,
} from '../../common/signed-upload-expiry.js'

export const COMMUNITY_IMAGES_BUCKET = 'community-images'

export interface CommunityUploadSession {
  uploadUrl: string
  uploadToken: string
  expiresAt: string
}

/**
 * How long a signed upload token lets a request start; see `SIGNED_UPLOAD_LIFETIME_MS`.
 */
export const COMMUNITY_SIGNED_UPLOAD_LIFETIME_MS = SIGNED_UPLOAD_LIFETIME_MS

/**
 * Storage checks the token once and does not cut a request already running, so this process ends its
 * own. A frozen process cannot run this timer; erasure's delete window does not rely on it.
 */
export const COMMUNITY_SIGNED_UPLOAD_REQUEST_TIMEOUT_MS = 5 * 60 * 1000

/**
 * The expiry in the token itself. Erasure's delete window is sized for this lifetime, so a deployment
 * that signs longer tokens, or a token this cannot read, fails closed.
 */
function signedUploadExpiry(token: string): Date {
  const expiresAt = readSignedUploadExpiry(token)
  if (!expiresAt) throw storageUnavailable()
  return expiresAt
}

const fetchWithUploadTimeout = (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> =>
  fetch(input, {
    ...init,
    signal: AbortSignal.timeout(COMMUNITY_SIGNED_UPLOAD_REQUEST_TIMEOUT_MS),
  })

export interface CommunityOverwriteCapability {
  objectPath: string
  token: string
  expiresAt: Date
}

/** One stored object as a bucket listing reports it. A timestamp storage did not give is null. */
export interface CommunityStoredObject {
  path: string
  createdAt: Date | null
  updatedAt: Date | null
}

export interface CommunityObjectListing {
  objects: CommunityStoredObject[]
  /** Pass back as `cursor` for the next page; null when this was the last page. */
  nextCursor: string | null
}

export interface CommunityStorage {
  signReadUrl(objectPath: string, expiresInSeconds: number): Promise<string>
  /** One round trip for a whole feed page. Resolves to a path -> URL map. */
  signReadUrls(
    objectPaths: string[],
    expiresInSeconds: number
  ): Promise<Map<string, string>>
  createUploadSession(
    objectPath: string,
    expiresInSeconds?: number
  ): Promise<CommunityUploadSession>
  download(objectPath: string): Promise<Buffer>
  downloadBounded(
    objectPath: string,
    maxBytes: number,
    signal: AbortSignal
  ): Promise<Buffer>
  /**
   * Authority to overwrite one object, which storage itself stops honoring when it expires. Mint it
   * before the reservation it serves: a pause can follow any check this process makes, so only
   * storage refusing the request bounds when that write can start.
   */
  createOverwriteCapability(objectPath: string): Promise<CommunityOverwriteCapability>
  /** Overwrites an object in place, used by the re-encode step. */
  upload(
    objectPath: string,
    bytes: Buffer,
    mimeType: string,
    capability: CommunityOverwriteCapability
  ): Promise<void>
  remove(objectPaths: string[]): Promise<void>
  /**
   * Story 8.3: one page of a flat listing of every object under `prefix`, for the orphan
   * reconciliation sweep. A listing error throws, so a caller never mistakes a failed page for an
   * empty bucket.
   */
  listObjects(options: {
    prefix: string
    cursor?: string
    limit?: number
  }): Promise<CommunityObjectListing>
}

function listedTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function storageUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException('STORAGE_PERMISSION_DENIED')
}

/** Carries the object-level outcome without changing existing export error responses. */
export class CommunityObjectDownloadError extends ServiceUnavailableException {
  constructor(readonly reason: 'missing' | 'too-large') {
    super('STORAGE_PERMISSION_DENIED')
  }
}

async function readBoundedObject(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  signal: AbortSignal
): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (!done) parts.push(value)
      if (signal.aborted) throw storageUnavailable()
      if (done) return Buffer.concat(parts, size)
      size += value.byteLength
      if (size > maxBytes) throw new CommunityObjectDownloadError('too-large')
    }
  } finally {
    for (const part of parts) part.fill(0)
  }
}

// Supabase can wrap an object 404 in HTTP 400. Bucket and proxy 404s are outages.
async function isMissingCommunityObject(
  response: globalThis.Response,
  reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
  signal: AbortSignal
) {
  const maxBytes = 4 * 1024
  if (!reader || ![400, 404].includes(response.status)) return false
  if (Number(response.headers.get('content-length')) > maxBytes) return false
  let raw: Buffer | undefined
  try {
    raw = await readBoundedObject(reader, maxBytes, signal)
    const body = JSON.parse(raw.toString('utf8')) as {
      error?: unknown
      code?: unknown
      message?: unknown
    } | null
    if (typeof body?.message === 'string' && /bucket not found/i.test(body.message)) {
      return false
    }
    return body?.error === 'not_found' || body?.code === 'NoSuchKey'
  } catch {
    return false
  } finally {
    raw?.fill(0)
  }
}

/**
 * Fails closed at construction rather than degrading to placeholders.
 *
 * The previous shape kept a `null` client and answered every method with a
 * usable-looking fake: `download()` returned the literal bytes
 * `mock-community-image-bytes`, which the moderation processor screened,
 * passed, and published. A missing environment variable therefore auto-published
 * content that was never screened. `signReadUrl()` handed out an unsigned
 * `https://storage.local/...` URL for the same reason.
 *
 * The project rule is to fail closed when environment or resource identity is
 * ambiguous, so an absent `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` outside
 * the test environment is now a startup error. Specs inject
 * `InMemoryCommunityStorage` explicitly instead of relying on the degraded
 * branch, which is what makes "an image was screened" mean the same thing in a
 * test and in production.
 */
@Injectable()
export class SupabaseCommunityStorageAdapter implements CommunityStorage {
  private readonly client: SupabaseClient | null
  /** Its own client, because storage-js takes no abort signal on a signed upload. */
  private readonly uploadClient: SupabaseClient | null

  constructor() {
    const url = process.env.SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

    if (!url || !serviceRoleKey) {
      if (!allowsTestOnlySecrets()) {
        throw new Error(
          'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for community storage'
        )
      }
      this.client = null
      this.uploadClient = null
      return
    }

    const auth = { autoRefreshToken: false, persistSession: false }
    this.client = createClient(url, serviceRoleKey, { auth })
    this.uploadClient = createClient(url, serviceRoleKey, {
      auth,
      global: { fetch: fetchWithUploadTimeout },
    })
  }

  private storage() {
    if (!this.client) {
      throw storageUnavailable()
    }
    return this.client.storage.from(COMMUNITY_IMAGES_BUCKET)
  }

  async signReadUrl(objectPath: string, expiresInSeconds: number): Promise<string> {
    const { data, error } = await this.storage().createSignedUrl(
      objectPath,
      expiresInSeconds
    )

    if (error || !data?.signedUrl) {
      throw storageUnavailable()
    }

    return data.signedUrl
  }

  /**
   * Signs a whole feed page in one call. The previous shape signed each item
   * individually, which cost up to thirty storage round trips per page.
   *
   * A path that fails to sign is simply absent from the returned map, so the
   * caller renders an explicit unavailable state for that item instead of
   * failing the entire feed for one bad object.
   */
  async signReadUrls(
    objectPaths: string[],
    expiresInSeconds: number
  ): Promise<Map<string, string>> {
    const signed = new Map<string, string>()
    if (objectPaths.length === 0) {
      return signed
    }

    const { data, error } = await this.storage().createSignedUrls(
      objectPaths,
      expiresInSeconds
    )

    if (error || !data) {
      throw storageUnavailable()
    }

    for (const entry of data) {
      if (entry.signedUrl && entry.path) {
        signed.set(entry.path, entry.signedUrl)
      }
    }

    return signed
  }

  async createUploadSession(
    objectPath: string,
    expiresInSeconds = 900
  ): Promise<CommunityUploadSession> {
    const { data, error } = await this.storage().createSignedUploadUrl(objectPath)

    if (error || !data?.signedUrl) {
      throw storageUnavailable()
    }
    // `expiresAt` is the client's upload window and publish enforces it. It is normally the shorter
    // of the two, and a slow mint can leave the token shorter, which the client must then be told.
    const tokenExpiresAt = signedUploadExpiry(data.token).getTime()
    const plannedExpiresAt = Date.now() + expiresInSeconds * 1000

    return {
      uploadUrl: data.signedUrl,
      uploadToken: data.token,
      // From after the mint, so a slow mint cannot leave a live token behind an old expiry.
      expiresAt: new Date(Math.min(plannedExpiresAt, tokenExpiresAt)).toISOString(),
    }
  }

  async download(objectPath: string): Promise<Buffer> {
    const { data, error } = await this.storage().download(objectPath)

    if (error || !data) {
      throw storageUnavailable()
    }

    return Buffer.from(await data.arrayBuffer())
  }

  /** Bounds private image reads before buffering bytes for analysis or export. */
  async downloadBounded(
    objectPath: string,
    maxBytes: number,
    parentSignal: AbortSignal
  ): Promise<Buffer> {
    const base = process.env.SUPABASE_URL?.trim()
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (
      !base ||
      !key ||
      !/^community\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(
        objectPath
      )
    )
      throw storageUnavailable()
    const controller = new AbortController()
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const abort = () => {
      controller.abort()
      void reader?.cancel().catch(() => undefined)
    }
    parentSignal.addEventListener('abort', abort, { once: true })
    if (parentSignal.aborted) controller.abort()
    const timer = setTimeout(abort, 5000)
    try {
      const response = await fetch(
        `${base.replace(/\/+$/, '')}/storage/v1/object/authenticated/${COMMUNITY_IMAGES_BUCKET}/${objectPath}`,
        {
          headers: { Authorization: `Bearer ${key}`, apikey: key },
          signal: controller.signal,
          redirect: 'error',
          cache: 'no-store',
        }
      )
      reader = response.body?.getReader()
      if (!response.ok || !reader) {
        if (await isMissingCommunityObject(response, reader, controller.signal)) {
          throw new CommunityObjectDownloadError('missing')
        }
        throw storageUnavailable()
      }
      if (Number(response.headers.get('content-length')) > maxBytes) {
        throw new CommunityObjectDownloadError('too-large')
      }
      return await readBoundedObject(reader, maxBytes, controller.signal)
    } catch (error) {
      if (error instanceof CommunityObjectDownloadError) throw error
      throw storageUnavailable()
    } finally {
      clearTimeout(timer)
      parentSignal.removeEventListener('abort', abort)
      await reader?.cancel().catch(() => undefined)
    }
  }

  async createOverwriteCapability(
    objectPath: string
  ): Promise<CommunityOverwriteCapability> {
    const { data, error } = await this.storage().createSignedUploadUrl(objectPath, {
      upsert: true,
    })
    if (error || !data?.token) {
      throw storageUnavailable()
    }
    return { objectPath, token: data.token, expiresAt: signedUploadExpiry(data.token) }
  }

  async upload(
    objectPath: string,
    bytes: Buffer,
    mimeType: string,
    capability: CommunityOverwriteCapability
  ): Promise<void> {
    if (!this.uploadClient) {
      throw storageUnavailable()
    }
    const { error } = await this.uploadClient.storage
      .from(COMMUNITY_IMAGES_BUCKET)
      .uploadToSignedUrl(objectPath, capability.token, bytes, {
        cacheControl: 'private, max-age=0',
        contentType: mimeType,
        upsert: true,
      })
    if (error) {
      throw storageUnavailable()
    }
  }

  /**
   * A failed delete is raised, not ignored. Takedown and erasure both depend on
   * the object actually going away, so a silent failure here is the difference
   * between "content removed" and "content still served from a signed URL".
   */
  async remove(objectPaths: string[]): Promise<void> {
    if (objectPaths.length === 0) {
      return
    }

    const { error } = await this.storage().remove(objectPaths)
    if (error) {
      throw storageUnavailable()
    }
  }

  async listObjects({
    prefix,
    cursor,
    limit = 1000,
  }: {
    prefix: string
    cursor?: string
    limit?: number
  }): Promise<CommunityObjectListing> {
    const { data, error } = await this.storage().listV2({
      prefix,
      cursor,
      limit,
      with_delimiter: false,
    })
    if (error || !data) {
      throw storageUnavailable()
    }
    // A page that says more follows but gives no cursor would end the walk early, and an early end
    // reads as "the rest of the bucket is not there".
    if (data.hasNext && !data.nextCursor) {
      throw storageUnavailable()
    }
    return {
      // A flat listV2 page names each object by its full path from the bucket root (checked against
      // storage-api v1.32.0). The path is passed through as given: a key outside `prefix` must stay
      // visibly foreign, so the orphan sweep skips it, and is never rewritten into the prefix.
      objects: data.objects.map((object) => ({
        path: object.key ?? object.name,
        createdAt: listedTimestamp(object.created_at),
        updatedAt: listedTimestamp(object.updated_at),
      })),
      nextCursor: data.hasNext ? (data.nextCursor ?? null) : null,
    }
  }
}
