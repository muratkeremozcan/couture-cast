// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { describe, test } from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { GRADLE_WRITER } from './gradle-cache-writer.mjs'
import {
  cacheGroup,
  cachesToPrune,
  closedPullRequestCaches,
  closedPullRequestNumber,
  deleteClosedPullRequestCaches,
  githubCacheClient,
  PROTECTED_KEY_PREFIXES,
  pullRequestRef,
  STALE_AFTER_MS,
} from './prune-actions-cache.mjs'

const now = Date.parse('2026-11-12T14:00:00Z')
const at = (msAgo) => new Date(now - msAgo).toISOString()
const cache = (id, ref, key, msAgo) => ({
  id,
  ref,
  key,
  size_in_bytes: 1,
  last_accessed_at: at(msAgo),
})

test('closed pull requests and keys nobody reads go; live keys stay', () => {
  const caches = [
    cache(1, 'refs/heads/main', 'avd-Linux--34', 60_000),
    cache(2, 'refs/heads/main', 'Linux-npm-old-lockfile', STALE_AFTER_MS + 60_000),
    cache(3, 'refs/heads/main', 'Linux-npm-current-lockfile', 3_600_000),
    cache(4, 'refs/pull/205/merge', 'node-cache', 60_000),
    cache(5, 'refs/pull/211/merge', 'node-cache', 60_000),
    cache(6, 'refs/pull/211/merge', 'playwright-old', STALE_AFTER_MS + 1),
  ]
  const pruned = cachesToPrune(caches, new Set([207, 211]), now)
  assert.deepEqual(
    pruned.map(({ id, reason }) => [id, reason]),
    [
      [2, 'not read for 48 hours'],
      [4, 'pull request #205 is closed'],
      [6, 'not read for 48 hours'],
    ]
  )
})

test('an entry read within the window stays even on a closed branch name it does not match', () => {
  assert.deepEqual(
    cachesToPrune(
      [cache(1, 'refs/heads/feature', 'key', STALE_AFTER_MS - 1)],
      new Set(),
      now
    ),
    []
  )
})

test('a native client handed between jobs is never pruned, however long it sat unread', () => {
  // Codex review of PR 211: a prune listed an iOS client as idle for 48 hours, ios-build
  // then found it and skipped its build, the prune deleted it, and both downstream
  // restores (fail-on-cache-miss) failed. A handoff cache stays; GitHub's 7-day eviction
  // of unused entries still removes it once no job reads it.
  const caches = [
    cache(
      1,
      'refs/heads/main',
      'cc68-native-ios-v1-0123456789abcdef',
      STALE_AFTER_MS * 3
    ),
    cache(
      2,
      'refs/pull/205/merge',
      'cc68-native-android-v1-0123456789',
      STALE_AFTER_MS * 3
    ),
    cache(3, 'refs/heads/main', 'Linux-npm-old', STALE_AFTER_MS * 3),
  ]
  assert.deepEqual(
    cachesToPrune(caches, new Set(), now).map(({ id }) => id),
    [3]
  )
})

test('every restore that fails on a miss reads a protected handoff key', () => {
  const root = new URL('../../', import.meta.url)
  const workflows = readdirSync(new URL('.github/workflows/', root)).filter((name) =>
    /\.ya?ml$/.test(name)
  )
  const handoff = []
  for (const name of workflows) {
    const workflow = parse(
      readFileSync(new URL(`.github/workflows/${name}`, root), 'utf8')
    )
    for (const job of Object.values(workflow.jobs ?? {}))
      for (const step of job.steps ?? [])
        if (step.with?.['fail-on-cache-miss'] === true) handoff.push(step.with.key)
  }
  assert.ok(handoff.length >= 3, handoff.join(', '))
  // Each such key comes from scripts/ci/native-build-cache.mjs, directly or through
  // ios-build's output, and that script names its keys under the protected prefix.
  for (const key of handoff)
    assert.match(
      key,
      /^\$\{\{ (steps\.native_key\.outputs\.key|needs\.ios-build\.outputs\.app-key) \}\}$/
    )
  const source = readFileSync(new URL('scripts/ci/native-build-cache.mjs', root), 'utf8')
  assert.ok(
    PROTECTED_KEY_PREFIXES.some((prefix) => source.includes(`\`${prefix}\${platform}-`)),
    'native-build-cache.mjs keys start with a protected prefix'
  )
})

// Story CC-8.15 (AC4). On 2026-12-02 open pull requests held 0.7 to 1.85 GB of cache each and
// LRU eviction removed main's entries; nothing deleted a pull request's caches when it closed.
// `--closed-pr <n>` now deletes exactly the entries scoped to refs/pull/<n>/merge.
describe('closed pull request cleanup', () => {
  const entry = (id, ref, key, size = 1000) => ({ id, ref, key, size_in_bytes: size })

  /** A fake cache API: `entries` per ref, `statuses` per id for DELETE (204 by default). */
  function fakeClient(byRef, statuses = {}) {
    const listed = []
    const removed = []
    return {
      listed,
      removed,
      async list(ref) {
        listed.push(ref)
        return byRef[ref] ?? []
      },
      async remove(id) {
        removed.push(id)
        return statuses[id] ?? 204
      },
    }
  }

  test('the pull request number must be a positive whole number', () => {
    assert.equal(closedPullRequestNumber('348'), 348)
    assert.equal(closedPullRequestNumber(348), 348)
    for (const bad of [
      '',
      '0',
      '-1',
      '1.5',
      '01',
      'abc',
      '348; rm -rf /',
      ' ',
      null,
      undefined,
    ])
      assert.throws(
        () => closedPullRequestNumber(bad),
        /closed_pr_number_required/,
        String(bad)
      )
    assert.equal(pullRequestRef(348), 'refs/pull/348/merge')
  })

  test('selects exactly the merge ref of that pull request', () => {
    const caches = [
      entry(1, 'refs/pull/348/merge', 'node-modules-v1-a'),
      entry(2, 'refs/heads/main', 'node-modules-v1-a'),
      entry(3, 'refs/pull/348/head', 'node-modules-v1-a'),
      entry(4, 'refs/pull/3480/merge', 'node-modules-v1-a'),
      entry(5, 'refs/pull/34/merge', 'node-modules-v1-a'),
      entry(6, 'refs/heads/feat/348', 'node-modules-v1-a'),
      entry(7, 'refs/pull/348/merge', 'psp-history-v2-x'),
    ]
    assert.deepEqual(
      closedPullRequestCaches(caches, 348).map(({ id }) => id),
      [1, 7]
    )
  })

  test('deletes every entry of the closed pull request and logs count and bytes freed', async () => {
    const client = fakeClient({
      'refs/pull/348/merge': [
        entry(11, 'refs/pull/348/merge', 'node-modules-v1-a', 1_000_000_000),
        entry(12, 'refs/pull/348/merge', 'cc68-native-android-v1-b', 250_000_000),
      ],
    })
    const lines = []
    const result = await deleteClosedPullRequestCaches('348', {
      client,
      log: (line) => lines.push(line),
    })
    assert.deepEqual(client.listed, ['refs/pull/348/merge'], 'lists only that ref')
    assert.deepEqual(client.removed, [11, 12])
    assert.deepEqual(result, { deleted: 2, gone: 0, freed: 1_250_000_000 })
    assert.equal(
      lines.at(-1),
      'Deleted 2 cache entries of pull request #348 (refs/pull/348/merge), 1.25 GB (1250000000 bytes) freed; 0 already gone.'
    )
  })

  test('main entries stay even when the API hands them back for the pull request ref', async () => {
    const client = fakeClient({
      'refs/pull/348/merge': [
        entry(21, 'refs/heads/main', 'playwright-Linux-a'),
        entry(22, 'refs/pull/349/merge', 'node-modules-v1-b'),
        entry(23, 'refs/pull/348/merge', 'node-modules-v1-c'),
      ],
    })
    await deleteClosedPullRequestCaches(348, { client, log: () => undefined })
    assert.deepEqual(client.removed, [23])
  })

  test('an entry already gone (404) counts as done; the summary says how many', async () => {
    const client = fakeClient(
      {
        'refs/pull/348/merge': [
          entry(31, 'refs/pull/348/merge', 'node-modules-v1-a', 500),
          entry(32, 'refs/pull/348/merge', 'playwright-b', 700),
        ],
      },
      { 31: 404 }
    )
    const lines = []
    const result = await deleteClosedPullRequestCaches(348, {
      client,
      log: (line) => lines.push(line),
    })
    assert.deepEqual(result, { deleted: 1, gone: 1, freed: 700 })
    assert.match(
      lines.at(-1),
      /Deleted 1 cache entries .*\(700 bytes\) freed; 1 already gone\./
    )
  })

  test('a 403 fails with an error naming the permission; another failure names its status', async () => {
    const forbidden = fakeClient(
      { 'refs/pull/348/merge': [entry(41, 'refs/pull/348/merge', 'node-modules-v1-a')] },
      { 41: 403 }
    )
    await assert.rejects(
      deleteClosedPullRequestCaches(348, { client: forbidden, log: () => undefined }),
      /^Error: ::error::Deleting cache 41 of pull request #348 returned 403: the workflow token needs actions: write\.$/
    )
    const broken = fakeClient(
      { 'refs/pull/348/merge': [entry(42, 'refs/pull/348/merge', 'node-modules-v1-a')] },
      { 42: 500 }
    )
    await assert.rejects(
      deleteClosedPullRequestCaches(348, { client: broken, log: () => undefined }),
      /returned 500/
    )
  })

  test('a bad number is refused before any API call', async () => {
    const client = fakeClient({})
    await assert.rejects(
      deleteClosedPullRequestCaches('0', { client, log: () => undefined }),
      /closed_pr_number_required/
    )
    assert.deepEqual(client.listed, [])
    assert.deepEqual(client.removed, [])
  })

  describe('the GitHub cache client', () => {
    /** A fetch stand-in that serves `pages` for list calls and `deleteStatus` for DELETE. */
    function fakeFetch({ pages = [], listStatus = 200, deleteStatus = 204 } = {}) {
      const calls = []
      const fetchImpl = async (url, init = {}) => {
        calls.push({
          url: String(url),
          method: init.method ?? 'GET',
          headers: init.headers,
        })
        if (init.method === 'DELETE')
          return { status: deleteStatus, ok: deleteStatus < 300 }
        const page = Number(new URL(url).searchParams.get('page'))
        return {
          status: listStatus,
          ok: listStatus < 300,
          json: async () => ({ actions_caches: pages[page - 1] ?? [] }),
        }
      }
      return { calls, fetchImpl }
    }
    const ids = (from, count) =>
      Array.from({ length: count }, (_, index) =>
        entry(from + index, 'refs/pull/348/merge', `k${from + index}`)
      )

    test('reads every page of one ref, with the token and API version', async () => {
      const { calls, fetchImpl } = fakeFetch({ pages: [ids(1, 3), ids(4, 3), ids(7, 1)] })
      const client = githubCacheClient({
        repository: 'owner/repo',
        token: 'test-token',
        fetchImpl,
        perPage: 3,
      })
      const listed = await client.list('refs/pull/348/merge')
      assert.equal(listed.length, 7)
      assert.deepEqual(
        calls.map(({ url }) => url),
        [1, 2, 3].map(
          (page) =>
            `https://api.github.com/repos/owner/repo/actions/caches?per_page=3&page=${page}&ref=refs%2Fpull%2F348%2Fmerge`
        )
      )
      assert.equal(calls[0].headers.authorization, 'Bearer test-token')
      assert.equal(calls[0].headers['x-github-api-version'], '2022-11-28')
    })

    test('a full last page asks once more and stops on the empty one', async () => {
      const { calls, fetchImpl } = fakeFetch({ pages: [ids(1, 2)] })
      const client = githubCacheClient({
        repository: 'o/r',
        token: 't',
        fetchImpl,
        perPage: 2,
      })
      assert.equal((await client.list('refs/pull/1/merge')).length, 2)
      assert.equal(calls.length, 2)
    })

    test('a 403 on listing names the read permission; remove returns the DELETE status', async () => {
      const denied = githubCacheClient({
        repository: 'o/r',
        token: 't',
        fetchImpl: fakeFetch({ listStatus: 403 }).fetchImpl,
      })
      await assert.rejects(
        denied.list('refs/pull/1/merge'),
        /403: the workflow token needs actions: read/
      )
      const { calls, fetchImpl } = fakeFetch({ deleteStatus: 404 })
      const client = githubCacheClient({ repository: 'o/r', token: 't', fetchImpl })
      assert.equal(await client.remove(55), 404)
      assert.deepEqual(
        calls.map(({ url, method }) => [method, url]),
        [['DELETE', 'https://api.github.com/repos/o/r/actions/caches/55']]
      )
    })

    test('refuses a missing or malformed repository and a missing token', () => {
      for (const repository of [undefined, '', 'owner', 'owner/repo/extra', 'o/r?x=1'])
        assert.throws(
          () => githubCacheClient({ repository, token: 't' }),
          /GITHUB_REPOSITORY/
        )
      assert.throws(() => githubCacheClient({ repository: 'o/r', token: '' }), /GH_TOKEN/)
    })
  })

  test('the CLI refuses a bad number with an ::error:: and makes no request', () => {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('./prune-actions-cache.mjs', import.meta.url)),
        '--closed-pr',
        '0',
      ],
      {
        encoding: 'utf8',
        // An unroutable API would hang or fail differently; the refusal comes first.
        env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 'not-a-token' },
      }
    )
    assert.equal(result.status, 1)
    assert.match(result.stdout, /^::error::closed_pr_number_required: "0"$/m)
  })
})

describe('the daily prune keeps one Gradle writer on main', () => {
  const home = (job, sha = 'abc') =>
    `gradle-home-v1|Linux-X64|${job}[e9490c29e4e74637a8e90caa860554ab]-${sha}`

  test("main's Gradle home of any job but the writer goes; the writer's stays", () => {
    const caches = [
      cache(1, 'refs/heads/main', home(GRADLE_WRITER.job), 60_000),
      cache(2, 'refs/heads/main', home('android'), 60_000),
      cache(3, 'refs/heads/main', home('android-robolectric'), 60_000),
      cache(4, 'refs/pull/350/merge', home('android'), 60_000),
      cache(
        5,
        'refs/heads/main',
        'gradle-dependencies-v1-35526eace5d629ab8f6b7223e6709b87',
        60_000
      ),
      cache(6, 'refs/heads/main', home(`${GRADLE_WRITER.job}-extra`), 60_000),
    ]
    const pruned = cachesToPrune(caches, new Set([350]), now)
    assert.deepEqual(
      pruned.map(({ id, reason }) => [id, reason]),
      [
        [
          2,
          `Gradle home of job android; only ${GRADLE_WRITER.job} writes Gradle's cache on main`,
        ],
        [
          3,
          `Gradle home of job android-robolectric; only ${GRADLE_WRITER.job} writes Gradle's cache on main`,
        ],
        [
          6,
          `Gradle home of job ${GRADLE_WRITER.job}-extra; only ${GRADLE_WRITER.job} writes Gradle's cache on main`,
        ],
      ]
    )
  })

  test('the writer is the job cache-policy.mjs names', async () => {
    const policy = await import('./cache-policy.mjs')
    assert.equal(policy.GRADLE_WRITER.job, GRADLE_WRITER.job)
    assert.equal(policy.GRADLE_WRITER.file, GRADLE_WRITER.file)
    const workflow = parse(
      readFileSync(new URL(`../../${GRADLE_WRITER.file}`, import.meta.url), 'utf8')
    )
    assert.ok(
      workflow.jobs[GRADLE_WRITER.job],
      `${GRADLE_WRITER.file} has job ${GRADLE_WRITER.job}`
    )
  })
})

describe('the prune workflow', () => {
  const workflow = parse(
    readFileSync(
      new URL('../../.github/workflows/actions-cache-prune.yml', import.meta.url),
      'utf8'
    )
  )
  const job = workflow.jobs.prune
  const step = (name) => job.steps.find((one) => one.name === name)

  test('runs when a pull request closes, with the least token it needs and a bound', () => {
    assert.deepEqual(workflow.on.pull_request, { types: ['closed'] })
    assert.equal(workflow.on.pull_request_target, undefined)
    assert.ok('schedule' in workflow.on && 'workflow_dispatch' in workflow.on)
    assert.deepEqual(workflow.permissions, {
      actions: 'write',
      contents: 'read',
      'pull-requests': 'read',
    })
    assert.ok(job['timeout-minutes'] > 0 && job['timeout-minutes'] <= 10)
  })

  test("runs the default branch's script, never the closed pull request's code", () => {
    assert.deepEqual(job.steps[0], {
      uses: 'actions/checkout@v4',
      with: { ref: '${{ github.event.repository.default_branch }}' },
    })
  })

  test('the closed pull request step passes the number through env and runs only on that event', () => {
    const closed = step("Delete the closed pull request's caches")
    assert.equal(closed.if, "github.event_name == 'pull_request'")
    assert.equal(closed.env.PULL_REQUEST, '${{ github.event.pull_request.number }}')
    assert.equal(
      closed.run,
      'node scripts/ci/prune-actions-cache.mjs --closed-pr "$PULL_REQUEST"'
    )
    assert.doesNotMatch(closed.run, /\$\{\{/, 'no expression is spliced into the shell')
    const daily = step('Delete caches no job will read again')
    assert.equal(daily.if, "github.event_name != 'pull_request'")
  })

  // GitHub keeps one pending run per concurrency group and cancels the older pending one, even
  // with cancel-in-progress off. One group for every event would drop the cleanup of a pull
  // request that closed while another closed-PR or daily run held the group.
  test('every closed pull request gets its own concurrency group', () => {
    const group = String(workflow.concurrency?.group ?? '')
    assert.match(group, /github\.event\.pull_request\.number/)
    assert.equal(workflow.concurrency['cancel-in-progress'], false)
  })
})

// Antigravity review of CC-8.15 (8.15-review.md H2, L2) and the implementer's follow-up.
describe('review follow-ups: the prune never strands main or stops on one failure', () => {
  const home = (job, sha = 'abc') =>
    `gradle-home-v1|Linux-X64|${job}[e9490c29e4e74637a8e90caa860554ab]-${sha}`
  const dated = (id, ref, key, createdMsAgo, readMsAgo) => ({
    ...cache(id, ref, key, readMsAgo),
    created_at: at(createdMsAgo),
  })

  test('while main holds no release writer home, the other Gradle homes stay', () => {
    const caches = [
      cache(1, 'refs/heads/main', home('android'), 60_000),
      cache(2, 'refs/heads/main', home('android-robolectric'), 60_000),
    ]
    assert.deepEqual(cachesToPrune(caches, new Set(), now), [])
    const withWriter = [
      ...caches,
      cache(3, 'refs/heads/main', home(GRADLE_WRITER.job), 60_000),
    ]
    assert.deepEqual(
      cachesToPrune(withWriter, new Set(), now).map(({ id }) => id),
      [1, 2]
    )
  })

  test('an idle main-only entry stays when it is the newest of its group; older ones go', () => {
    const idle = STALE_AFTER_MS + 3_600_000
    const caches = [
      // This and last week's WebKit packages: one group, the newer stays though nobody read it.
      dated(
        1,
        'refs/heads/main',
        'ubuntu-packages-v1-Linux-X64-ubuntu26.04-playwright1.64.1-webkit-2026-W48',
        9 * 86_400_000,
        idle
      ),
      dated(
        2,
        'refs/heads/main',
        'ubuntu-packages-v1-Linux-X64-ubuntu26.04-playwright1.64.1-webkit-2026-W49',
        2 * 86_400_000,
        idle
      ),
      // A branch-content key on main is pruned when idle, newest or not.
      dated(
        3,
        'refs/heads/main',
        'node-modules-v1-Linux-X64-f4931ae2981415f409845d49c6ceb22b3c9db63475ad68c93bdd12f492733dc8',
        3 * 86_400_000,
        idle
      ),
      // An idle main-only key on a pull request ref is not main's copy.
      dated(
        4,
        'refs/pull/350/merge',
        'playwright-Linux-55bfe13268c771a56b06b30d3079eb072685427c722084e325f63d556cb87133-false',
        3 * 86_400_000,
        idle
      ),
    ]
    assert.deepEqual(
      cachesToPrune(caches, new Set([350]), now).map(({ id }) => id),
      [1, 3, 4]
    )
  })

  test('cacheGroup drops the content hash and the ISO week, so successive keys share a group', () => {
    assert.equal(
      cacheGroup(
        'ubuntu-packages-v1-Linux-X64-ubuntu26.04-playwright1.64.1-webkit-2026-W49'
      ),
      cacheGroup(
        'ubuntu-packages-v1-Linux-X64-ubuntu26.04-playwright1.64.1-webkit-2026-W48'
      )
    )
    assert.equal(
      cacheGroup('gradle-dependencies-v1-35526eace5d629ab8f6b7223e6709b87'),
      cacheGroup('gradle-dependencies-v1-8782db0950ee4b812cd89dabb9c09461')
    )
    assert.notEqual(
      cacheGroup('gradle-dependencies-v1-35526eace5d629ab'),
      cacheGroup('gradle-transforms-v1-35526eace5d629ab')
    )
  })

  test('a transient delete is retried once; one that keeps failing does not stop the rest', async () => {
    const statuses = { 51: [503, 204], 52: [500, 502], 53: [204] }
    const removed = []
    const client = {
      list: async () =>
        [51, 52, 53].map((id) => ({
          id,
          ref: 'refs/pull/348/merge',
          key: `k${id}`,
          size_in_bytes: 10,
        })),
      remove: async (id) => {
        removed.push(id)
        const next = statuses[id].shift()
        if (next === undefined) throw new Error('fetch failed')
        return next
      },
    }
    const lines = []
    await assert.rejects(
      deleteClosedPullRequestCaches(348, { client, log: (line) => lines.push(line) }),
      /^Error: ::error::Could not delete 1 of 3 cache entries of pull request #348: 52 returned 502\.$/
    )
    assert.deepEqual(removed, [51, 51, 52, 52, 53])
    assert.match(
      lines.at(-1),
      /Deleted 2 cache entries .*\(20 bytes\) freed; 0 already gone; 1 failed\./
    )
  })

  test('a network error reads as transient and is retried once', async () => {
    let calls = 0
    const client = {
      list: async () => [
        { id: 61, ref: 'refs/pull/348/merge', key: 'k', size_in_bytes: 5 },
      ],
      remove: async () => {
        calls += 1
        if (calls === 1) throw new Error('The operation was aborted due to timeout')
        return 204
      },
    }
    const result = await deleteClosedPullRequestCaches(348, {
      client,
      log: () => undefined,
    })
    assert.deepEqual(result, { deleted: 1, gone: 0, freed: 5 })
    assert.equal(calls, 2)
  })

  test('every request carries a timeout signal', async () => {
    const signals = []
    const fetchImpl = async (url, init = {}) => {
      signals.push(init.signal)
      return init.method === 'DELETE'
        ? { status: 204, ok: true }
        : { status: 200, ok: true, json: async () => ({ actions_caches: [] }) }
    }
    const client = githubCacheClient({
      repository: 'o/r',
      token: 't',
      fetchImpl,
      requestTimeoutMs: 1234,
    })
    await client.list('refs/pull/1/merge')
    await client.remove(9)
    assert.equal(signals.length, 2)
    for (const signal of signals) assert.ok(signal instanceof AbortSignal)
  })
})
