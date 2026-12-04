import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { inheritedIpadAnchorDeferral } from './story69-ipad-browser-deferral.mjs'
import {
  IPAD_ANCHOR_SOURCES,
  IPAD_EVIDENCE_DIRECTORY,
  IPAD_EVIDENCE_RECORD,
  ipadEvidenceProblems,
  writeIpadEvidence,
} from './story69-ipad-evidence.mjs'

const inherited = ['ipad_evidence_anchor_changed']
const evidenceRecord = `${IPAD_EVIDENCE_DIRECTORY}/${IPAD_EVIDENCE_RECORD}`
const evidenceImage = `${IPAD_EVIDENCE_DIRECTORY}/ipad-anchor.png`
const repository = 'test-owner/test-repo'

function fixture(t, { branchFiles = {}, merge = true } = {}) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cc69-ipad-pr-browser-'))
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }))
  const root = path.join(scratch, 'checkout')
  fs.mkdirSync(root)
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim()
  const write = (name, body) => {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
  }
  const commit = (files, message) => {
    for (const [name, body] of Object.entries(files)) write(name, body)
    git('add', '.')
    git('commit', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '--initial-branch=main')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  const older = commit(
    {
      ...Object.fromEntries(
        IPAD_ANCHOR_SOURCES.map((file) => [file, 'original anchor\n'])
      ),
      [evidenceImage]: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      '.gitignore': '*.ignored\n',
    },
    'Original evidence'
  )
  writeIpadEvidence(path.join(root, IPAD_EVIDENCE_DIRECTORY), {
    screenshot: 'ipad-anchor.png',
    osVersion: '26.1',
    environment: 'simulator',
    commit: older,
    recordedAt: '2026-12-04T04:00:00Z',
  })
  const base = commit(
    { [IPAD_ANCHOR_SOURCES[0]]: 'stale base anchor\n' },
    'Anchor already stale on main'
  )
  git('checkout', '-b', 'feature')
  const head = commit(
    { 'unrelated.txt': 'PR change\n', ...branchFiles },
    'Feature change'
  )
  if (merge) {
    git('checkout', 'main')
    git('merge', '--no-ff', '-m', 'Synthetic PR merge', head)
  }
  const eventPath = path.join(scratch, 'event.json')
  const event = {
    number: 358,
    pull_request: {
      base: { ref: 'main', sha: base, repo: { full_name: repository } },
      head: { sha: head },
    },
  }
  const updateEvent = (update) => {
    const next = structuredClone(event)
    update?.(next)
    fs.writeFileSync(eventPath, JSON.stringify(next))
  }
  updateEvent()
  return {
    root,
    older,
    write,
    updateEvent,
    env: {
      CC69_PR_BROWSER_IPAD_INHERITED: '1',
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_BASE_REF: 'main',
      GITHUB_REF: 'refs/pull/358/merge',
      GITHUB_REPOSITORY: repository,
      GITHUB_JOB: 'browser-acceptance',
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_SHA: git('rev-parse', 'HEAD'),
    },
  }
}

test('allows only the sole inherited stale anchor on the exact browser PR merge', (t) => {
  const { root, env } = fixture(t)
  const directory = path.join(root, IPAD_EVIDENCE_DIRECTORY)
  assert.deepEqual(ipadEvidenceProblems(directory), inherited)
  assert.equal(inheritedIpadAnchorDeferral(root, inherited, env), true)
  assert.deepEqual(ipadEvidenceProblems(directory), inherited)
  for (const problems of [
    [],
    ['ipad_evidence_screenshot_digest'],
    ['ipad_evidence_anchor_changed', 'ipad_evidence_screenshot_digest'],
    ['ipad_evidence_anchor_changed', 'ipad_evidence_anchor_changed'],
  ]) {
    assert.equal(
      inheritedIpadAnchorDeferral(root, problems, env),
      false,
      problems.join(',')
    )
  }
})

test('refuses non-browser, non-PR and non-exact workflow coordinates', (t) => {
  const { root, env } = fixture(t)
  for (const overrides of [
    { CC69_PR_BROWSER_IPAD_INHERITED: undefined },
    { GITHUB_ACTIONS: 'false' },
    { GITHUB_JOB: 'android36-native-matrix' },
    { GITHUB_JOB: 'android36-release-font' },
    { GITHUB_EVENT_NAME: 'schedule' },
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_EVENT_NAME: 'pull_request_target' },
    { GITHUB_BASE_REF: 'release' },
    { GITHUB_REF: 'refs/pull/359/merge' },
    { GITHUB_REF: 'refs/pull/358/head' },
    { GITHUB_SHA: '0'.repeat(40) },
    { GITHUB_EVENT_PATH: '/no-such-event-fixture' },
  ]) {
    assert.equal(
      inheritedIpadAnchorDeferral(root, inherited, { ...env, ...overrides }),
      false,
      JSON.stringify(overrides)
    )
  }
})

test('refuses wrong, missing or unverifiable merge parents', (t) => {
  const { root, env, older, updateEvent } = fixture(t)
  for (const update of [
    (event) => {
      event.pull_request.base.sha = older
    },
    (event) => {
      event.pull_request.base.sha = 'f'.repeat(40)
    },
    (event) => {
      delete event.pull_request.base.sha
    },
    (event) => {
      event.pull_request.head.sha = older
    },
    (event) => {
      event.pull_request.base.repo.full_name = 'other-owner/test-repo'
    },
    (event) => {
      event.pull_request.base.ref = 'release'
    },
    (event) => {
      delete event.number
    },
  ]) {
    updateEvent(update)
    assert.equal(inheritedIpadAnchorDeferral(root, inherited, env), false)
  }
  const branch = fixture(t, { merge: false })
  assert.equal(inheritedIpadAnchorDeferral(branch.root, inherited, branch.env), false)
})

test('requires the exact base object in a shallow PR checkout', (t) => {
  const { root, env } = fixture(t)
  for (const depth of [1, 2]) {
    const clone = path.join(path.dirname(root), `depth-${depth}`)
    execFileSync('git', [
      'clone',
      '--quiet',
      `--depth=${depth}`,
      pathToFileURL(root).href,
      clone,
    ])
    assert.equal(inheritedIpadAnchorDeferral(clone, inherited, env), depth === 2)
  }
})

test('refuses committed changes to the anchor sources or evidence tree', (t) => {
  for (const name of [...IPAD_ANCHOR_SOURCES, evidenceRecord, evidenceImage]) {
    const { root, env } = fixture(t, { branchFiles: { [name]: 'PR changed bytes\n' } })
    assert.equal(inheritedIpadAnchorDeferral(root, inherited, env), false, name)
  }
})

test('refuses modified, untracked and ignored files within the protected paths', (t) => {
  const { root, env, write } = fixture(t)
  for (const name of [
    IPAD_ANCHOR_SOURCES[0],
    evidenceRecord,
    `${IPAD_EVIDENCE_DIRECTORY}/new-untracked.json`,
    `${IPAD_EVIDENCE_DIRECTORY}/new-file.ignored`,
  ]) {
    const file = path.join(root, name)
    const original = fs.existsSync(file) ? fs.readFileSync(file) : undefined
    write(name, 'dirty bytes\n')
    assert.equal(inheritedIpadAnchorDeferral(root, inherited, env), false, name)
    if (original === undefined) fs.unlinkSync(file)
    else write(name, original)
    assert.equal(inheritedIpadAnchorDeferral(root, inherited, env), true)
  }
})
