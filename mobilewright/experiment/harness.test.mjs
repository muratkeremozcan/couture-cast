import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { nativeFlowRecovery } from '../../scripts/lib/story68-native-safety.mjs'
import { runMobileE2EFlow } from '../../scripts/lib/mobile-e2e-flow-retry.mjs'
import { bundle, digest, DRIVER_PATTERN, verifyArtifact } from './device.mjs'
import {
  planPairs,
  planTrial,
  renderCsv,
  renderMarkdown,
  summarizeAttempts,
  validateRunSet,
  wilsonInterval,
} from './schedule.mjs'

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

describe('experiment schedule, validation, and aggregation', () => {
  test('alternates cold-boot first arm across batches even for even repeats', () => {
    const plan = planPairs({
      arms: ['B', 'C'],
      batches: 2,
      repeatsPerBatch: 2,
      platform: 'android',
    })
    assert.equal(plan.length, 8)
    assert.deepEqual(
      plan.map((item) => `${item.batch}.${item.attempt}:${item.arm}:${item.cold}`),
      [
        '1.1:B:true',
        '1.1:C:false',
        '1.2:C:false',
        '1.2:B:false',
        '2.1:C:true',
        '2.1:B:false',
        '2.2:B:false',
        '2.2:C:false',
      ]
    )
    const iosPlan = planPairs({
      arms: ['B', 'C'],
      batches: 1,
      repeatsPerBatch: 2,
      platform: 'ios',
    })
    assert.ok(iosPlan.every((item) => item.cold === true))
  })

  test('wilsonInterval matches protocol bound for 0/30 failures (~11.4% upper bound)', () => {
    const ci = wilsonInterval(0, 30)
    assert.equal(ci.low, 0)
    assert.ok(ci.high > 0.113 && ci.high < 0.115, `got ${ci.high}`)
  })

  test('validateRunSet fails closed on empty set, duplicates, unknown failureClass, drift, extra records, missing cells, and masked leaks', () => {
    assert.throws(() => validateRunSet([]), /empty_run_set/)
    const base = {
      platform: 'android',
      arm: 'C',
      scope: 'member',
      batch: 1,
      attempt: 1,
      hash: 'a'.repeat(64),
      revision: 'e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51',
      passed: true,
      cleanup: true,
    }
    assert.throws(() => validateRunSet([base, { ...base }]), /duplicate_attempt/)
    assert.throws(
      () => validateRunSet([{ ...base, cleanup: false }]),
      /cleanup_leak_masked/
    )
    assert.throws(
      () =>
        validateRunSet([{ ...base, passed: false, failureClass: 'driverconnection' }]),
      /unknown_failure_class:driverconnection/
    )
    assert.throws(
      () =>
        validateRunSet([base], {
          platform: 'android',
          scope: 'member',
          arms: ['B', 'C'],
          batches: 1,
          repeatsPerBatch: 1,
        }),
      /missing_planned_attempt:android\|B\|member\|1\|1/
    )
    assert.throws(
      () =>
        validateRunSet([base, { ...base, arm: 'B', hash: 'b'.repeat(64) }], {
          platform: 'android',
          scope: 'member',
          arms: ['B', 'C'],
          batches: 1,
          repeatsPerBatch: 1,
        }),
      /artifact_hash_drift/
    )
    assert.throws(
      () =>
        validateRunSet([base, { ...base, arm: 'B' }, { ...base, arm: 'B', attempt: 2 }], {
          platform: 'android',
          scope: 'member',
          arms: ['B', 'C'],
          batches: 1,
          repeatsPerBatch: 1,
        }),
      /unexpected_extra_attempt/
    )
  })

  test('summarizeAttempts computes paired discordances, failure classes, and renders CSV/Markdown', () => {
    const records = [
      {
        start: '2026-12-29T18:00:00.000Z',
        end: '2026-12-29T18:01:00.000Z',
        platform: 'android',
        arm: 'B',
        scope: 'member',
        scored: true,
        cold: true,
        batch: 1,
        attempt: 1,
        order: 'BC',
        passed: false,
        cleanup: true,
        stage: 'signin',
        failureClass: 'driver_or_input',
        error: 'native_flow_failed',
        capture: { status: 'captured', screenshot: true, viewTree: false, logs: true },
        setupMs: 5000,
        uiMs: 90000,
        teardownMs: 1000,
        durationMs: 96000,
      },
      {
        start: '2026-12-29T18:02:00.000Z',
        end: '2026-12-29T18:03:00.000Z',
        platform: 'android',
        arm: 'C',
        scope: 'member',
        scored: true,
        cold: true,
        batch: 1,
        attempt: 1,
        order: 'BC',
        passed: true,
        cleanup: true,
        stage: 'evidence',
        setupMs: 6000,
        uiMs: 38000,
        teardownMs: 1000,
        durationMs: 45000,
      },
    ]
    validateRunSet(records, {
      platform: 'android',
      scope: 'member',
      arms: ['B', 'C'],
      batches: 1,
      repeatsPerBatch: 1,
    })
    const summary = summarizeAttempts(records)
    assert.equal(summary.cells.length, 2)
    assert.equal(summary.cells[0].arm, 'B')
    assert.equal(summary.cells[0].confirmedNonProductFailures, 1)
    assert.equal(summary.cells[0].evidenceComplete, 1)
    assert.equal(summary.cells[1].arm, 'C')
    assert.equal(summary.cells[1].unconditionalPass, 1)
    assert.deepEqual(summary.discordances, [
      {
        platform: 'android',
        scope: 'member',
        paired: 1,
        bothPass: 0,
        bothFail: 0,
        bPassCFail: 0,
        cPassBFail: 1,
      },
    ])
    const csv = renderCsv(records)
    assert.match(csv, /driver_or_input/)
    const md = renderMarkdown(summary, records)
    assert.match(md, /Paired discordances/)
    assert.match(md, /Cold vs warm timings/)
    assert.match(md, /\| android \| C \| member \| 1\/1/)
  })
})

describe('planTrial bounds', () => {
  const trial = { scope: 'signin', arms: 'B,C', batches: 3, repeats: 10, scored: true }

  test('renders dispatch strings and trial-file values identically', () => {
    const expected =
      'batches=[1,2,3]\nbatch_count=3\nscope=signin\narms=B,C\nrepeats=10\nscored=true'
    assert.equal(planTrial(trial), expected)
    assert.equal(
      planTrial({ ...trial, batches: '3', repeats: '10', scored: 'true' }),
      expected
    )
  })

  test('rejects values outside the bounds', () => {
    assert.throws(() => planTrial({ ...trial, scope: 'x\ny=1' }), /invalid_scope/)
    assert.throws(() => planTrial({ ...trial, arms: 'A' }), /invalid_arms/)
    assert.throws(() => planTrial({ ...trial, batches: 11 }), /invalid_batches/)
    assert.throws(() => planTrial({ ...trial, repeats: 21 }), /invalid_repeats/)
  })
})

test('driver loss is told apart from a failed assertion', () => {
  assert.match(
    'RpcError: keyboard hide failed: inject agent: lldb timed out after 30s',
    DRIVER_PATTERN
  )
  assert.doesNotMatch(
    'ExpectError: Expected element to have text "Wool", but got "Cotton"',
    DRIVER_PATTERN
  )
})

for (const experiment of [false, true]) {
  test(`Maestro driver loss and watchdog recovery, experiment=${experiment}`, async () => {
    if (experiment) process.env.MOBILEWRIGHT_FIRST_ATTEMPT = '1'
    else delete process.env.MOBILEWRIGHT_FIRST_ATTEMPT
    assert.equal(
      nativeFlowRecovery({
        platform: 'android',
        attempt: 0,
        flow: 'maestro/story65/signin-request.yaml',
        result: { status: 1 },
        driverLog: 'io.grpc.StatusRuntimeException',
      }),
      experiment ? null : 'signin'
    )
    const calls = []
    const timeout = Object.assign(new Error('timeout'), { timedOut: true })
    const attempt = runMobileE2EFlow({
      reset: async () => {
        calls.push('reset')
      },
      run: async () => {
        calls.push('run')
        throw timeout
      },
      onRetry: () => calls.push('retry'),
    })
    await assert.rejects(attempt, timeout)
    assert.deepEqual(
      calls,
      experiment ? ['reset', 'run'] : ['reset', 'run', 'retry', 'reset', 'run']
    )
  })
}
