// Step 101: the browser mock exports are fixed at import, so this boundary has its own file.
import { expect, it, vi } from 'vitest'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'

const cache = vi.hoisted(() => ({ mkdir: vi.fn(), write: vi.fn() }))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: null,
  makeDirectoryAsync: cache.mkdir,
  writeAsStringAsync: cache.write,
}))
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: (algorithm: string, data: BufferSource) =>
    crypto.subtle.digest(algorithm, data),
}))
vi.mock('./share-card-native-fixture', () => ({ shareCardFixtureMode: () => 'real' }))

import { writeVerifiedShareCardFile } from './share-card-file'

it('rejects a valid edited capture when the native cache root is unavailable', async () => {
  await expect(writeVerifiedShareCardFile(card, 'cc69-share')).rejects.toThrow('storage')
  expect(cache.mkdir).not.toHaveBeenCalled()
  expect(cache.write).not.toHaveBeenCalled()
})
