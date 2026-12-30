import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { bundle, digest, verifyArtifact, waitButton } from './device.mjs'
import { hermesBundle } from './hermes-bundle.fixture.mjs'

const validEnv = {
  EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4088',
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:23068',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'local-anon-key',
}

const validJs = hermesBundle(['first', ...Object.values(validEnv), '0last'])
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
      /app_hash_mismatch/
    )
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: false,
          js: hermesBundle(['https://prod.example.com']),
          env: validEnv,
        }),
      /local_bundle_required/
    )
  })
})

for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_SUPABASE_URL'])
  test(`rejects a bundle whose ${key} only starts like the local one`, () => {
    // Port 4088 is also the start of 40880.
    const env = { ...validEnv, [key]: `${validEnv[key]}0` }
    assert.throws(
      () =>
        verifyArtifact({
          bytes: validBytes,
          hash: validHash,
          appId: bundle,
          debuggable: false,
          js: hermesBundle(Object.values(env)),
          env: validEnv,
        }),
      /local_bundle_required/
    )
  })

test('finds Wait on a not-responding dialog and leaves other dialogs alone', () => {
  const button = (id, bounds) =>
    `<node index="1" text="x" resource-id="android:id/${id}" class="android.widget.Button" bounds="${bounds}" />`
  const dialog =
    button('aerr_close', '[90,1200][990,1330]') +
    button('aerr_wait', '[90,1330][990,1460]')
  assert.deepEqual(waitButton(dialog), ['540', '1395'])
  assert.equal(waitButton(button('button1', '[90,1330][990,1460]')), null)
  assert.equal(waitButton(''), null)
})
