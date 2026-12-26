import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { diffDocuments, readBase, SPEC } from './optic-diff.mjs'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const published = fs.readFileSync(path.join(repository, SPEC), 'utf8')

/** The published contract without one operation. */
function withoutOperation(route, method) {
  const document = JSON.parse(published)
  assert.ok(document.paths[route][method])
  delete document.paths[route][method]
  return JSON.stringify(document, null, 2)
}

function repositoryWith(text) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'optic-base-'))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      {
        cwd: directory,
      }
    )
  git('init', '-q')
  fs.writeFileSync(path.join(directory, 'spec.json'), text)
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return directory
}

describe('contract diff against main', () => {
  test('reads a base document over 1 MB whole', () => {
    assert.ok(Buffer.byteLength(published) > 1024 * 1024)
    const cwd = repositoryWith(published)
    try {
      assert.equal(readBase('HEAD', { cwd, spec: 'spec.json' }), published)
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true })
    }
  })

  test('a missing or empty base is an error, never a pass', () => {
    const cwd = repositoryWith(
      '{"openapi":"3.1.0","paths":{"/api/health":{"summary":"health"}}}'
    )
    try {
      assert.throws(
        () => readBase('HEAD', { cwd, spec: 'spec.json' }),
        /optic_base_has_no_operations/
      )
      assert.throws(
        () => readBase('HEAD', { cwd, spec: 'absent.json' }),
        /optic_base_unreadable/
      )
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true })
    }
  })

  test('fails when an operation is removed and passes when nothing changed', () => {
    const removed = diffDocuments(published, withoutOperation('/api/health', 'get'), {
      stdio: 'pipe',
    })
    assert.equal(removed.status, 1, removed.stdout + removed.stderr)
    assert.match(removed.stdout + removed.stderr, /cannot remove an operation/)
    const same = diffDocuments(published, published, { stdio: 'pipe' })
    assert.equal(same.status, 0, same.stdout + same.stderr)
  })
})
