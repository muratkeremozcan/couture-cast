// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { describe, test } from 'node:test'

import { CAPTURE_HASHES, captureHashes } from './live-font-capture-hashes.mjs'

describe('captureHashes', () => {
  test('hashes only captures registered by the current invocation under the verified head', () => {
    const files = {
      'community-001-cold-1.json': '{"stage":"cold"}',
      'community-005-before-1.json': '{"stage":"before"}',
      'settings-090-cold-1.json': '{"stage":"cold"}',
      'community-005-before-1-pages.json': '[]',
      'community-005-before-1-not-restored.json': '[]',
      'community-005-before-1.png': 'png',
      'live-font-report.json': '{}',
      [CAPTURE_HASHES]: '{}',
    }
    const fs = {
      lstatSync: () => ({ isFile: () => true }),
      readFileSync: (file) => Buffer.from(files[path.basename(file)]),
    }
    const sha = 'a'.repeat(40)
    const hash = (text) => createHash('sha256').update(text).digest('hex')
    const names = new Set(['community-005-before-1', 'community-001-cold-1'])
    assert.deepEqual(captureHashes({ dir: '/run', sha, names, fs }), {
      version: 1,
      leg: 'live-font',
      sha,
      captures: {
        'community-001-cold-1': hash('{"stage":"cold"}'),
        'community-005-before-1': hash('{"stage":"before"}'),
      },
    })
  })

  test('rejects invalid revisions and capture names before reading their files', () => {
    const dir = '/run'
    const sha = 'a'.repeat(40)
    const fs = { lstatSync: () => assert.fail('unexpected file lookup') }
    assert.throws(() => captureHashes({ dir, sha: 'HEAD', names: [], fs }), /sha_invalid/)
    for (const name of [
      '../etc/passwd',
      'community-001-cold-1-pages',
      'other-001-cold-1',
    ])
      assert.throws(() => captureHashes({ dir, sha, names: [name], fs }), /name_invalid/)
  })
})
