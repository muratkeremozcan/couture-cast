// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// CodeRabbit PR 344: the audit's own prune output is a temporary copy of the worker tree; a
// failed or killed prune must not leave it behind, and a caller's --worker-tree is never touched.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { pruneWorkerTree } from './dependency-audit.mjs'

describe('worker prune temporary output', () => {
  const sandbox = () => mkdtempSync(path.join(os.tmpdir(), 'cc88-prune-tmp-'))

  for (const [name, outcome] of [
    ['a failed prune', { status: 1, signal: null }],
    ['a killed prune', { status: null, signal: 'SIGKILL' }],
  ]) {
    test(`${name} removes its own output and throws`, () => {
      const tmpRoot = sandbox()
      try {
        let out
        const run = (_node, args) => {
          out = args[args.indexOf('--out') + 1]
          writeFileSync(path.join(out, 'partial.json'), '{}')
          return outcome
        }
        assert.throws(
          () => pruneWorkerTree({ run, tmpRoot }),
          /the community worker prune step failed/
        )
        assert.ok(out?.startsWith(tmpRoot), 'the prune wrote under the given temp root')
        assert.equal(existsSync(out), false, 'its output is gone')
        assert.deepEqual(readdirSync(tmpRoot), [])
      } finally {
        rmSync(tmpRoot, { recursive: true, force: true })
      }
    })
  }

  test('a passing prune returns its output for the caller to read', () => {
    const tmpRoot = sandbox()
    try {
      const out = pruneWorkerTree({ run: () => ({ status: 0, signal: null }), tmpRoot })
      assert.ok(existsSync(out))
      assert.ok(out.startsWith(tmpRoot))
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})
