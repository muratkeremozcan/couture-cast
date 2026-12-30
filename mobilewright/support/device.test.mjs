import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  bundle,
  digest,
  installDriverAgent,
  verifyArtifact,
  waitButton,
} from './device.mjs'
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

describe('the driver agent of a new simulator', () => {
  const outage = Object.assign(new Error('Command failed'), {
    stderr: 'failed to download agent: download returned status 503',
  })
  /** Installs with these results in turn, and lists the waits between them. */
  const attempt = async (...results) => {
    const waits = []
    const install = () => {
      const result = results.shift()
      if (result) throw result
    }
    const outcome = await installDriverAgent('sim', {
      install,
      wait: async (ms) => waits.push(ms),
    }).catch((error) => error.message)
    return { outcome, waits, left: results.length }
  }

  test('is asked for again after a failed download', async () => {
    assert.deepEqual(await attempt(outage, outage, null), {
      outcome: 3,
      waits: [10_000, 20_000],
      left: 0,
    })
  })

  test('names an outage that lasts, after three downloads', async () => {
    const { outcome, left } = await attempt(outage, outage, outage, null)
    assert.match(outcome, /^driver_agent_not_installed: .*status 503$/)
    assert.equal(left, 1)
  })

  test('is not tried again after any other error', async () => {
    const { outcome, waits } = await attempt(new Error('no such device'), null)
    assert.equal(outcome, 'driver_agent_not_installed: no such device')
    assert.deepEqual(waits, [])
  })
})
