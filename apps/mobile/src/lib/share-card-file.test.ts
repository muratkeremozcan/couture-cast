// Step 101: both native adapters share this immutable, verified file boundary.
import { Buffer } from 'buffer'
import { PNG } from 'pngjs/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'

const cache = vi.hoisted(() => ({
  mode: 'real',
  digest: vi.fn<typeof crypto.subtle.digest>(),
  mkdir: vi.fn(),
  write: vi.fn(),
  remove: vi.fn(),
}))
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: cache.digest,
  randomUUID: () => '00000000-0000-4000-8000-000000000101',
}))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  makeDirectoryAsync: cache.mkdir,
  writeAsStringAsync: cache.write,
  deleteAsync: cache.remove,
}))
vi.mock('./share-card-native-fixture', () => ({
  shareCardFixtureMode: () => cache.mode,
}))

import { writeVerifiedShareCardFile } from './share-card-file'
import { liveShareCardFiles } from './share-card-save-operations'
import { setMobileApplicationUserId } from './mobile-auth'

beforeEach(() => {
  cache.mode = 'real'
  cache.digest.mockReset().mockImplementation((...args) => crypto.subtle.digest(...args))
  cache.mkdir.mockReset().mockResolvedValue(undefined)
  cache.write.mockReset().mockResolvedValue(undefined)
  cache.remove.mockReset().mockResolvedValue(undefined)
})

describe('verified share-card file boundary', () => {
  it('owns exactly the file with the verified preview bytes until the caller releases it', async () => {
    const result = await writeVerifiedShareCardFile(card, 'cc68')
    try {
      expect(liveShareCardFiles()).toContain(result.fileUri)
      expect(cache.write).toHaveBeenCalledExactlyOnceWith(
        result.fileUri,
        card.pngBase64,
        {
          encoding: 'base64',
        }
      )
    } finally {
      result.releaseFile()
    }
    expect(liveShareCardFiles()).not.toContain(result.fileUri)
  })

  it('[8.17-NAT-31] keeps the member out of the card name and in a private marker written first', async () => {
    setMobileApplicationUserId('member-a')
    try {
      const save = writeVerifiedShareCardFile(card, 'cc68')
      const share = writeVerifiedShareCardFile(card, 'cc69-share')
      // Whoever signs in meanwhile, the card belongs to the member who asked for it.
      setMobileApplicationUserId('member-b')
      const files = await Promise.all([save, share])
      for (const { releaseFile } of files) releaseFile()
      const id = '00000000-0000-4000-8000-000000000101'
      expect(files.map(({ fileUri }) => fileUri)).toEqual([
        `file:///cache/share-cards/cc68-${id}.png`,
        `file:///cache/share-cards/cc69-share-${id}/couturecast-card.png`,
      ])
      const written = cache.write.mock.calls.map(([uri]) => uri as string)
      for (const [marker, { fileUri }] of [
        [`file:///cache/share-card-owners/cc68-${id}~member-a`, files[0]] as const,
        [`file:///cache/share-card-owners/cc69-share-${id}~member-a`, files[1]] as const,
      ]) {
        expect(written).toContain(marker)
        expect(written.indexOf(marker)).toBeLessThan(written.indexOf(fileUri))
      }
    } finally {
      setMobileApplicationUserId(null)
    }
  })

  it('rejects a mismatched approval or already stale authority before hashing or disk access', async () => {
    await expect(
      writeVerifiedShareCardFile(card, 'cc68', 'f'.repeat(64))
    ).rejects.toThrow('render')
    await expect(
      writeVerifiedShareCardFile(card, 'cc68', card.sha256, () => false)
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(cache.digest).not.toHaveBeenCalled()
    expect(cache.mkdir).not.toHaveBeenCalled()
    expect(cache.write).not.toHaveBeenCalled()
  })

  it('rejects malformed PNG bytes before hashing or touching the cache', async () => {
    const incorrect = { ...card, pngBase64: 'aW5jb3JyZWN0' }
    await expect(writeVerifiedShareCardFile(incorrect, 'cc69-share')).rejects.toThrow(
      'invalid_png'
    )
    expect(cache.digest).not.toHaveBeenCalled()
    expect(cache.mkdir).not.toHaveBeenCalled()
    expect(cache.write).not.toHaveBeenCalled()
    expect(cache.remove).not.toHaveBeenCalled()
  })

  it('rejects a different valid PNG for the approved digest before touching the cache', async () => {
    const raster = PNG.sync.read(Buffer.from(card.pngBase64, 'base64'))
    raster.data[0] = raster.data[0]! ^ 255
    const bytes = PNG.sync.write(raster, { colorType: 2, deflateLevel: 1 })
    const incorrect = { ...card, pngBase64: bytes.toString('base64') }
    await expect(writeVerifiedShareCardFile(incorrect, 'cc69-share')).rejects.toThrow(
      'render'
    )
    expect(cache.digest).toHaveBeenCalledExactlyOnceWith(
      'SHA-256',
      Uint8Array.from(bytes)
    )
    expect(cache.mkdir).not.toHaveBeenCalled()
    expect(cache.write).not.toHaveBeenCalled()
    expect(cache.remove).not.toHaveBeenCalled()
  })

  it('cancels cleanly after hashing and before reserving a path', async () => {
    const current = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
    await expect(
      writeVerifiedShareCardFile(card, 'cc69-share', card.sha256, current)
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(cache.digest).toHaveBeenCalledOnce()
    expect(cache.mkdir).not.toHaveBeenCalled()
    expect(cache.write).not.toHaveBeenCalled()
  })

  it('cleans the reserved share entry when ownership lapses after mkdir', async () => {
    let current = true
    cache.mkdir.mockImplementation(() => {
      current = false
      return Promise.resolve()
    })
    await expect(
      writeVerifiedShareCardFile(card, 'cc69-share', card.sha256, () => current)
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(cache.remove).toHaveBeenCalledExactlyOnceWith(
      'file:///cache/share-cards/cc69-share-00000000-0000-4000-8000-000000000101',
      { idempotent: true }
    )
    expect(cache.write).not.toHaveBeenCalled()
    expect(liveShareCardFiles().size).toBe(0)
  })

  it('cleans the reserved share entry if the isolated storage fixture rejects', async () => {
    cache.mode = 'cache_failure'
    await expect(writeVerifiedShareCardFile(card, 'cc69-share')).rejects.toThrow(
      'storage'
    )
    expect(cache.write).not.toHaveBeenCalled()
    expect(cache.mkdir).not.toHaveBeenCalled()
    expect(cache.remove).toHaveBeenCalledOnce()
    expect(liveShareCardFiles().size).toBe(0)
  })
})
