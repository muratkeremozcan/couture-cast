import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { bundle, digest, verifyArtifact } from './device.mjs'

const validEnv = {
  EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4088',
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:23068',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
}
const validJs = Buffer.from(Object.values(validEnv).join(' '), 'utf8')
const validBytes = Buffer.from('standalone-release-binary', 'utf8')
const validHash = digest(validBytes)

describe('verifyArtifact fail-closed negative controls', () => {
  test('accepts a matching non-debuggable local release bundle', () => {
    assert.doesNotThrow(() =>
      verifyArtifact({
        bytes: validBytes,
        hash: validHash,
        appId: bundle,
        debuggable: false,
        js: validJs,
        env: validEnv,
      })
    )
  })

  test('rejects wrong app ID, debuggable build, hash mismatch, and missing local endpoints', () => {
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: 'com.couturecast.wrong',
          debuggable: false,
          js: validJs,
          env: validEnv,
        }),
      /invalid_release/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: true,
          js: validJs,
          env: validEnv,
        }),
      /invalid_release/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: '0'.repeat(64),
          appId: bundle,
          debuggable: false,
          js: validJs,
          env: validEnv,
        }),
      /invalid_release/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: false,
          js: Buffer.from('https://prod.example.com', 'utf8'),
          env: validEnv,
        }),
      /local_bundle_required/
    )
  })
})
