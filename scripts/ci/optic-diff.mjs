#!/usr/bin/env node
/**
 * Compares the checked-in HTTP contract with main's and fails on a breaking change.
 *
 * `optic diff <file> --base <ref>` reads the base with a 1 MB output limit. The document passed
 * 1 MB on 2026-11-06, and from then on Optic took main's copy for a missing file, listed every
 * operation as added and passed. Five later changes broke the contract with a green check. This
 * script reads the base itself and gives Optic two files, which have no such limit.
 *
 *   node scripts/ci/optic-diff.mjs [--base <ref>]   (default origin/main)
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repository = fileURLToPath(new URL('../../', import.meta.url))
export const SPEC = 'packages/api-client/docs/http.openapi.json'

const HTTP_METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
])
const operationCount = (document) =>
  Object.values(document.paths ?? {})
    .flatMap((item) => Object.keys(item))
    .filter((key) => HTTP_METHODS.has(key)).length

/** The document at `ref`. A ref without a readable, non-empty contract is an error, never a pass. */
export function readBase(ref, { cwd = repository, spec = SPEC } = {}) {
  const shown = spawnSync('git', ['show', `${ref}:${spec}`], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  if (shown.status !== 0)
    throw new Error(`optic_base_unreadable:${ref}: ${shown.stderr || shown.error}`)
  if (!operationCount(JSON.parse(shown.stdout)))
    throw new Error(`optic_base_has_no_operations:${ref}`)
  return shown.stdout
}

/** Runs Optic on two documents under this repository's rules; its exit status is the verdict. */
export function diffDocuments(base, head, { stdio = 'inherit' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'optic-diff-'))
  try {
    const files = { base, head }
    for (const [name, text] of Object.entries(files))
      fs.writeFileSync(path.join(directory, `${name}.json`), text)
    return spawnSync(
      process.execPath,
      [
        path.join(repository, 'node_modules/@useoptic/optic/build/index.js'),
        'diff',
        path.join(directory, 'base.json'),
        path.join(directory, 'head.json'),
        '--check',
        '--standard',
        path.join(repository, 'optic.dev.yml'),
      ],
      { cwd: repository, encoding: 'utf8', stdio, maxBuffer: 256 * 1024 * 1024 }
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const at = process.argv.indexOf('--base')
  const base = readBase(at < 0 ? 'origin/main' : process.argv[at + 1])
  const head = fs.readFileSync(path.join(repository, SPEC), 'utf8')
  process.exitCode = diffDocuments(base, head).status ?? 1
}
