import { ServiceUnavailableException } from '@nestjs/common'
import {
  CommunityObjectDownloadError,
  COMMUNITY_SIGNED_UPLOAD_LIFETIME_MS,
  type CommunityObjectListing,
  type CommunityOverwriteCapability,
  type CommunityStorage,
  type CommunityUploadSession,
} from './community-storage.adapter.js'

/**
 * The explicit test double that replaced the Supabase adapter's old
 * "no client configured" degraded branch.
 *
 * That branch made an unconfigured environment indistinguishable from a working
 * one: `download()` answered with placeholder bytes that screened clean, so a
 * post could reach `published` without any image ever being examined. Making the
 * fake a separate object means a spec has to opt into it, and production has no
 * path that reaches it at all.
 *
 * Objects are held in memory keyed by path, so a spec can assert what was
 * uploaded, what was signed, and what was removed.
 */
export class InMemoryCommunityStorage implements CommunityStorage {
  readonly objects = new Map<string, Buffer>()
  readonly removed: string[] = []
  /** Listing timestamps per path. A path put without times lists both as null. */
  readonly objectTimes = new Map<
    string,
    { createdAt: Date | null; updatedAt: Date | null }
  >()
  /** Set to make every `listObjects` call reject, as a storage outage would. */
  listError: Error | null = null

  constructor(private readonly options: { signPrefix?: string } = {}) {}

  put(
    objectPath: string,
    bytes: Buffer,
    times?: { createdAt?: Date | null; updatedAt?: Date | null }
  ): void {
    this.objects.set(objectPath, bytes)
    if (times) {
      this.objectTimes.set(objectPath, {
        createdAt: times.createdAt ?? null,
        updatedAt: times.updatedAt ?? null,
      })
    }
  }

  /** Pages in path order; the cursor is the last path of the previous page. */
  listObjects({
    prefix,
    cursor,
    limit = 1000,
  }: {
    prefix: string
    cursor?: string
    limit?: number
  }): Promise<CommunityObjectListing> {
    if (this.listError) return Promise.reject(this.listError)
    const paths = [...this.objects.keys()]
      .filter(
        (path) => path.startsWith(prefix) && (cursor === undefined || path > cursor)
      )
      .sort()
    const page = paths.slice(0, limit)
    return Promise.resolve({
      objects: page.map((path) => ({
        path,
        createdAt: this.objectTimes.get(path)?.createdAt ?? null,
        updatedAt: this.objectTimes.get(path)?.updatedAt ?? null,
      })),
      nextCursor: paths.length > limit ? (page[page.length - 1] ?? null) : null,
    })
  }

  signReadUrl(objectPath: string, expiresInSeconds: number): Promise<string> {
    const prefix = this.options.signPrefix ?? 'https://storage.test/community'
    return Promise.resolve(
      `${prefix}/${encodeURIComponent(objectPath)}?expires=${expiresInSeconds}`
    )
  }

  async signReadUrls(
    objectPaths: string[],
    expiresInSeconds: number
  ): Promise<Map<string, string>> {
    const signed = new Map<string, string>()
    for (const objectPath of objectPaths) {
      signed.set(objectPath, await this.signReadUrl(objectPath, expiresInSeconds))
    }
    return signed
  }

  createUploadSession(
    objectPath: string,
    expiresInSeconds = 900
  ): Promise<CommunityUploadSession> {
    return Promise.resolve({
      uploadUrl: `https://storage.test/community/upload/${encodeURIComponent(objectPath)}`,
      uploadToken: `test-upload-token-${objectPath}`,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    })
  }

  download(objectPath: string): Promise<Buffer> {
    const bytes = this.objects.get(objectPath)
    if (!bytes) {
      return Promise.reject(new ServiceUnavailableException('STORAGE_PERMISSION_DENIED'))
    }
    return Promise.resolve(bytes)
  }

  async downloadBounded(objectPath: string, maxBytes: number, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!this.objects.has(objectPath)) throw new CommunityObjectDownloadError('missing')
    const bytes = await this.download(objectPath)
    if (bytes.length > maxBytes) throw new CommunityObjectDownloadError('too-large')
    return bytes
  }

  createOverwriteCapability(objectPath: string): Promise<CommunityOverwriteCapability> {
    return Promise.resolve({
      objectPath,
      token: `overwrite:${objectPath}`,
      expiresAt: new Date(Date.now() + COMMUNITY_SIGNED_UPLOAD_LIFETIME_MS),
    })
  }

  upload(
    objectPath: string,
    bytes: Buffer,
    _mimeType: string,
    _capability: CommunityOverwriteCapability
  ): Promise<void> {
    this.objects.set(objectPath, bytes)
    const times = this.objectTimes.get(objectPath)
    if (times) this.objectTimes.set(objectPath, { ...times, updatedAt: new Date() })
    return Promise.resolve()
  }

  remove(objectPaths: string[]): Promise<void> {
    for (const objectPath of objectPaths) {
      this.objects.delete(objectPath)
      this.objectTimes.delete(objectPath)
      this.removed.push(objectPath)
    }
    return Promise.resolve()
  }
}
