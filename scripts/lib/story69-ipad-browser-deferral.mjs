// The browser PR harness may report an inherited stale anchor while device proof is deferred.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { IPAD_ANCHOR_SOURCES, IPAD_EVIDENCE_DIRECTORY } from './story69-ipad-evidence.mjs'

const SHA = /^[a-f0-9]{40}$/
const paths = [...IPAD_ANCHOR_SOURCES, IPAD_EVIDENCE_DIRECTORY]
const browserContext = {
  CC69_PR_BROWSER_IPAD_INHERITED: '1',
  GITHUB_ACTIONS: 'true',
  GITHUB_JOB: 'browser-acceptance',
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_BASE_REF: 'main',
}

function pullRequestMerge(env) {
  if (
    !Object.entries(browserContext).every(([key, value]) => env[key] === value) ||
    !env.GITHUB_REPOSITORY ||
    !SHA.test(env.GITHUB_SHA)
  )
    return null
  const { number, pull_request: request } = JSON.parse(
    fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')
  )
  const { base, head } = request
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    env.GITHUB_REF !== `refs/pull/${number}/merge` ||
    base.ref !== 'main' ||
    base.repo.full_name !== env.GITHUB_REPOSITORY ||
    !SHA.test(base.sha) ||
    !SHA.test(head.sha) ||
    base.sha === head.sha
  )
    return null
  return { merge: env.GITHUB_SHA, base: base.sha, head: head.sha }
}

function gitReader(root) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  )
  return (...args) => {
    const result = spawnSync('git', ['--no-replace-objects', ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 5000,
      killSignal: 'SIGKILL',
    })
    if (result.error || result.status !== 0)
      throw new Error('ipad_browser_git_unavailable')
    return result.stdout
  }
}

function anchorTree(git, revision) {
  const entries = git('ls-tree', '-z', '--full-tree', revision, '--', ...paths)
  const types = new Map(
    entries
      .split('\0')
      .filter(Boolean)
      .map((entry) => {
        const [metadata, file] = entry.split('\t')
        const [, type] = metadata.split(' ')
        return [file, type]
      })
  )
  if (
    types.get(IPAD_EVIDENCE_DIRECTORY) !== 'tree' ||
    IPAD_ANCHOR_SOURCES.some((file) => types.get(file) !== 'blob')
  )
    return null
  return entries
}

/** Accept only the sole inherited stale anchor on GitHub's verified PR merge checkout. */
export function inheritedIpadAnchorDeferral(root, problems, env = process.env) {
  if (problems.length !== 1 || problems[0] !== 'ipad_evidence_anchor_changed')
    return false
  try {
    const request = pullRequestMerge(env)
    if (!request) return false
    const git = gitReader(root)
    const { merge, base, head } = request
    if (
      git('show', '-s', '--format=%H %P', 'HEAD').trim() !== `${merge} ${base} ${head}` ||
      git('cat-file', '-t', base).trim() !== 'commit'
    )
      return false
    if (
      git(
        'status',
        '--porcelain',
        '--untracked-files=all',
        '--ignored=matching',
        '--',
        ...paths
      )
    )
      return false
    const baseTree = anchorTree(git, base)
    return baseTree !== null && baseTree === anchorTree(git, merge)
  } catch {
    return false
  }
}
