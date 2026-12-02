// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Story 8.8 AC2: the dependency audit gate for the API production tree and the pruned
// community worker tree. The gate reads severities from the advisory JSON, never from an exit
// code, fails closed on anything it cannot read, and keeps its exceptions honest: each one names
// one advisory in one package, says why it stays and where the upstream fix is, and fails as
// stale once the scan stops reporting it.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { spawnSync } from 'node:child_process'
import {
  apiProductionInventory,
  assertAuditRunCompleted,
  AUDIT_OPTIONS,
  parseAuditArgs,
  productionFindings,
  satisfiesAdvisoryRange,
  bulkAdvisoryFindings,
  evaluateFindings,
  npmAuditFindings,
  validateExceptions,
  withinInventory,
  workerPackageSet,
} from './dependency-audit.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

// The shape `npm audit --json` (auditReportVersion 2) printed for apps/api on 2026-12-01:
// advisory objects sit in `via`; a string in `via` only points at another vulnerable package.
const npmAudit = (vulnerabilities) =>
  JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities,
    metadata: { vulnerabilities: {} },
  })

const advisory = (name, ghsa, severity, source = 1) => ({
  source,
  name,
  dependency: name,
  title: `${name} advisory`,
  url: `https://github.com/advisories/${ghsa}`,
  severity,
  range: '<9.9.9',
})

const CROSS_SPAWN = {
  name: 'cross-spawn',
  severity: 'critical',
  isDirect: false,
  via: [advisory('cross-spawn', 'GHSA-ghv9-86vm-4v8m', 'critical', 1250823)],
  effects: [],
  nodes: ['node_modules/cross-spawn'],
  fixAvailable: true,
}
// A transitive entry: its own severity is inherited from `ws`, and it carries no advisory.
const ENGINE_IO_CLIENT = {
  name: 'engine.io-client',
  severity: 'high',
  isDirect: false,
  via: ['ws'],
  effects: ['socket.io-client'],
  nodes: ['node_modules/engine.io-client'],
  fixAvailable: { name: 'socket.io-client', version: '4.2.0', isSemVerMajor: true },
}
const WS = {
  name: 'ws',
  severity: 'high',
  isDirect: false,
  via: [advisory('ws', 'GHSA-3h5v-q93c-6h6q', 'high', 1098392)],
  effects: ['engine.io-client'],
  nodes: ['node_modules/engine.io-client/node_modules/ws'],
  fixAvailable: true,
}
const MODERATE = {
  name: 'some-moderate',
  severity: 'moderate',
  isDirect: true,
  via: [advisory('some-moderate', 'GHSA-mmmm-mmmm-mmmm', 'moderate')],
  effects: [],
  nodes: ['node_modules/some-moderate'],
  fixAvailable: true,
}

const exception = (overrides = {}) => ({
  id: 'GHSA-3h5v-q93c-6h6q',
  package: 'ws',
  reason:
    'Only socket.io-client 5 drops the vulnerable ws; a major is out of scope for CC-8.8.',
  upstreamFix: 'https://github.com/socketio/socket.io/releases (socket.io-client 5.0.0)',
  scope: 'api',
  ...overrides,
})

const ids = (findings) => findings.map((f) => `${f.package}:${f.id}`).sort()

describe('npm audit JSON', () => {
  test('one finding per advisory, keyed by GHSA id and the vulnerable package', () => {
    const findings = npmAuditFindings(
      npmAudit({
        'cross-spawn': CROSS_SPAWN,
        'engine.io-client': ENGINE_IO_CLIENT,
        ws: WS,
      }),
      'api'
    )
    assert.deepEqual(ids(findings), [
      'cross-spawn:GHSA-ghv9-86vm-4v8m',
      'ws:GHSA-3h5v-q93c-6h6q',
    ])
    const crossSpawn = findings.find((f) => f.package === 'cross-spawn')
    assert.equal(crossSpawn.severity, 'critical')
    assert.equal(crossSpawn.scope, 'api')
    assert.equal(crossSpawn.url, 'https://github.com/advisories/GHSA-ghv9-86vm-4v8m')
    assert.equal(typeof crossSpawn.title, 'string')
  })

  test('the advisory severity counts, not the severity the package inherited', () => {
    const inheritedOnly = {
      ...MODERATE,
      severity: 'critical',
      via: [advisory('some-moderate', 'GHSA-mmmm-mmmm-mmmm', 'moderate')],
    }
    const [finding] = npmAuditFindings(
      npmAudit({ 'some-moderate': inheritedOnly }),
      'api'
    )
    assert.equal(finding.severity, 'moderate')
  })

  test('the same advisory reached through two vulnerable entries is one finding', () => {
    const findings = npmAuditFindings(
      npmAudit({ ws: WS, 'ws-copy': { ...WS, name: 'ws-copy', via: [...WS.via] } }),
      'api'
    )
    assert.equal(findings.length, 1)
  })

  test('a clean report has no findings', () => {
    assert.deepEqual(npmAuditFindings(npmAudit({}), 'api'), [])
  })

  for (const [name, text] of [
    ['empty output', ''],
    ['non-JSON output', 'npm ERR! code ENOTFOUND registry.npmjs.org'],
    [
      'an error key',
      JSON.stringify({ error: { code: 'ENOTFOUND', summary: 'offline' } }),
    ],
    ['no vulnerabilities object', JSON.stringify({ auditReportVersion: 2 })],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
  ]) {
    test(`fails closed on ${name}`, () => {
      assert.throws(() => npmAuditFindings(text, 'api'))
    })
  }
})

describe('bulk advisory JSON (worker tree)', () => {
  test('one finding per advisory with its package and severity', () => {
    const findings = bulkAdvisoryFindings(
      {
        'cross-spawn': [
          {
            id: 1104664,
            url: 'https://github.com/advisories/GHSA-3xgq-45jj-v275',
            title: 'ReDoS in cross-spawn',
            severity: 'high',
            vulnerable_versions: '>=7.0.0 <7.0.5',
          },
          {
            id: 1250823,
            url: 'https://github.com/advisories/GHSA-ghv9-86vm-4v8m',
            title: 'Command injection on Windows',
            severity: 'critical',
            vulnerable_versions: '>=7.0.0 <7.1.0',
          },
        ],
      },
      'community-worker'
    )
    assert.deepEqual(ids(findings), [
      'cross-spawn:GHSA-3xgq-45jj-v275',
      'cross-spawn:GHSA-ghv9-86vm-4v8m',
    ])
    assert.ok(findings.every((f) => f.scope === 'community-worker'))
    assert.deepEqual(findings.map((f) => f.severity).sort(), ['critical', 'high'])
  })

  test('a clean response has no findings', () => {
    assert.deepEqual(bulkAdvisoryFindings({}, 'community-worker'), [])
  })

  for (const [name, json] of [
    ['null', null],
    ['an array', []],
    ['a string', 'Service Unavailable'],
    ['an error key', { error: 'Too many requests' }],
    ['a package whose value is not a list', { ws: { id: 1 } }],
  ]) {
    test(`fails closed on ${name}`, () => {
      assert.throws(() => bulkAdvisoryFindings(json, 'community-worker'))
    })
  }
})

describe('exceptions file', () => {
  test('a complete entry is accepted', () => {
    assert.doesNotThrow(() => validateExceptions([exception()]))
  })

  for (const field of ['id', 'package', 'reason', 'upstreamFix', 'scope']) {
    test(`an entry without ${field} is rejected`, () => {
      const entry = exception()
      delete entry[field]
      assert.throws(() => validateExceptions([entry]), new RegExp(field))
    })
    test(`an entry with a blank ${field} is rejected`, () => {
      assert.throws(
        () => validateExceptions([exception({ [field]: '  ' })]),
        new RegExp(field)
      )
    })
  }

  test('a wildcard or package-wide entry is rejected: one entry is one advisory', () => {
    assert.throws(() => validateExceptions([exception({ id: '*' })]))
    assert.throws(() => validateExceptions([exception({ package: '*' })]))
  })

  test('a duplicate entry is rejected', () => {
    assert.throws(() => validateExceptions([exception(), exception()]), /duplicate/i)
  })

  test('an expiry field is not part of the contract (no calendar-triggered reds)', () => {
    const file = path.join(root, 'scripts/ci/dependency-audit-exceptions.json')
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const entries = Array.isArray(raw) ? raw : raw.exceptions
    assert.ok(Array.isArray(entries), 'the exceptions file holds a list')
    assert.doesNotThrow(() => validateExceptions(entries))
    for (const entry of entries) {
      for (const key of Object.keys(entry)) {
        assert.doesNotMatch(
          key,
          /expir|until|review.?by|deadline/i,
          `${entry.id}: ${key}`
        )
      }
      assert.match(entry.id, /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/, entry.id)
      assert.ok(['api', 'community-worker'].includes(entry.scope), `${entry.id}: scope`)
    }
  })
})

describe('gate verdict', () => {
  const findings = (...list) =>
    list.map((f) => ({ scope: 'api', title: 't', url: 'u', ...f }))

  test('an unlisted high blocks', () => {
    const verdict = evaluateFindings(
      findings({ id: 'GHSA-aaaa-aaaa-aaaa', package: 'tar', severity: 'high' }),
      []
    )
    assert.deepEqual(ids(verdict.blocking), ['tar:GHSA-aaaa-aaaa-aaaa'])
  })

  test('an unlisted critical blocks', () => {
    const verdict = evaluateFindings(
      findings({
        id: 'GHSA-ghv9-86vm-4v8m',
        package: 'cross-spawn',
        severity: 'critical',
      }),
      []
    )
    assert.equal(verdict.blocking.length, 1)
  })

  test('moderate and low never block and are never stale-checked against exceptions', () => {
    const verdict = evaluateFindings(
      findings(
        { id: 'GHSA-mmmm-mmmm-mmmm', package: 'm', severity: 'moderate' },
        { id: 'GHSA-llll-llll-llll', package: 'l', severity: 'low' }
      ),
      []
    )
    assert.deepEqual(verdict.blocking, [])
    assert.deepEqual(verdict.stale, [])
  })

  test('a listed high is excepted, not blocking', () => {
    const verdict = evaluateFindings(
      findings({ id: 'GHSA-3h5v-q93c-6h6q', package: 'ws', severity: 'high' }),
      [exception()]
    )
    assert.deepEqual(verdict.blocking, [])
    assert.deepEqual(ids(verdict.excepted), ['ws:GHSA-3h5v-q93c-6h6q'])
  })

  test('an exception covers only its own package: same advisory id elsewhere still blocks', () => {
    const verdict = evaluateFindings(
      findings({ id: 'GHSA-3h5v-q93c-6h6q', package: 'not-ws', severity: 'high' }),
      [exception()]
    )
    assert.deepEqual(ids(verdict.blocking), ['not-ws:GHSA-3h5v-q93c-6h6q'])
    // ...and the ws exception that matched nothing is stale.
    assert.equal(verdict.stale.length, 1)
  })

  test('an exception covers only its own advisory: another advisory in the package blocks', () => {
    const verdict = evaluateFindings(
      findings(
        { id: 'GHSA-3h5v-q93c-6h6q', package: 'ws', severity: 'high' },
        { id: 'GHSA-bbbb-bbbb-bbbb', package: 'ws', severity: 'high' }
      ),
      [exception()]
    )
    assert.deepEqual(ids(verdict.blocking), ['ws:GHSA-bbbb-bbbb-bbbb'])
  })

  test('a listed advisory the scan no longer reports is stale', () => {
    const verdict = evaluateFindings([], [exception()])
    assert.equal(verdict.stale.length, 1)
    assert.equal(verdict.stale[0].id, 'GHSA-3h5v-q93c-6h6q')
    assert.equal(verdict.stale[0].package, 'ws')
  })

  // Review M2: an exception's rationale is about one tree. The tar exceptions rest on the worker
  // image not shipping tar, so the same advisory appearing in the worker output must block.
  test('an api exception does not clear the same advisory in the worker tree', () => {
    const verdict = evaluateFindings(
      [
        {
          scope: 'api',
          id: 'GHSA-3h5v-q93c-6h6q',
          package: 'ws',
          severity: 'high',
          title: 't',
          url: 'u',
        },
        {
          scope: 'community-worker',
          id: 'GHSA-3h5v-q93c-6h6q',
          package: 'ws',
          severity: 'high',
          title: 't',
          url: 'u',
        },
      ],
      [exception()]
    )
    assert.deepEqual(
      verdict.blocking.map((f) => f.scope),
      ['community-worker']
    )
    assert.deepEqual(
      verdict.excepted.map((f) => f.scope),
      ['api']
    )
    assert.deepEqual(verdict.stale, [])
  })

  test('an api exception reported only by the worker scan is stale and the finding blocks', () => {
    const verdict = evaluateFindings(
      [
        {
          scope: 'community-worker',
          id: 'GHSA-3h5v-q93c-6h6q',
          package: 'ws',
          severity: 'high',
          title: 't',
          url: 'u',
        },
      ],
      [exception()]
    )
    assert.equal(verdict.blocking.length, 1)
    assert.equal(verdict.stale.length, 1)
  })

  test('a worker exception clears the worker finding only', () => {
    const verdict = evaluateFindings(
      [
        {
          scope: 'community-worker',
          id: 'GHSA-3h5v-q93c-6h6q',
          package: 'ws',
          severity: 'high',
          title: 't',
          url: 'u',
        },
      ],
      [exception({ scope: 'community-worker' })]
    )
    assert.deepEqual(verdict.blocking, [])
    assert.deepEqual(verdict.stale, [])
  })

  test('one advisory may carry one exception per scope, never two in one scope', () => {
    assert.doesNotThrow(() =>
      validateExceptions([exception(), exception({ scope: 'community-worker' })])
    )
    assert.throws(() => validateExceptions([exception(), exception()]), /duplicate/i)
  })

  test('an unknown scope is rejected', () => {
    for (const scope of ['root', 'both', '*', 'API']) {
      assert.throws(() => validateExceptions([exception({ scope })]), /scope/, scope)
    }
  })
})

// Review M3: the API scan can return a valid, empty report without reading the registry (npm in
// offline mode), or be killed after printing JSON. A report whose `via` names a package with no
// entry of its own lost the advisory behind it. All three fail closed.
describe('incomplete API scans', () => {
  test('a via reference with no entry of its own fails closed', () => {
    assert.throws(
      () => npmAuditFindings(npmAudit({ 'engine.io-client': ENGINE_IO_CLIENT }), 'api'),
      /ws/
    )
  })

  test('a complete chain still parses', () => {
    assert.doesNotThrow(() =>
      npmAuditFindings(npmAudit({ 'engine.io-client': ENGINE_IO_CLIENT, ws: WS }), 'api')
    )
  })

  test('a run that found nothing or something completed', () => {
    assert.doesNotThrow(() =>
      assertAuditRunCompleted({ status: 0, signal: null, offline: false })
    )
    assert.doesNotThrow(() =>
      assertAuditRunCompleted({ status: 1, signal: null, offline: false })
    )
  })

  for (const [name, run] of [
    ['killed by a signal', { status: null, signal: 'SIGTERM', offline: false }],
    ['killed after exiting 0', { status: 0, signal: 'SIGKILL', offline: false }],
    ['no exit status', { status: null, signal: null, offline: false }],
    ['an npm crash status', { status: 2, signal: null, offline: false }],
    ['offline mode', { status: 0, signal: null, offline: true }],
  ]) {
    test(`a run ${name} fails closed`, () => {
      assert.throws(() => assertAuditRunCompleted(run))
    })
  }
})

describe('worker package set', () => {
  const write = (dir, rel, json) => {
    mkdirSync(path.join(dir, rel), { recursive: true })
    writeFileSync(path.join(dir, rel, 'package.json'), JSON.stringify(json))
  }

  test('reads every installed package, nested and scoped, with each distinct version', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-prune-'))
    try {
      write(dir, '.', {
        name: 'couture-community-worker',
        version: '0.0.0',
        private: true,
      })
      write(dir, 'node_modules/ws', { name: 'ws', version: '8.21.3' })
      write(dir, 'node_modules/engine.io-client/node_modules/ws', {
        name: 'ws',
        version: '8.17.1',
      })
      write(dir, 'node_modules/engine.io-client', {
        name: 'engine.io-client',
        version: '6.6.3',
      })
      write(dir, 'node_modules/@prisma/client', {
        name: '@prisma/client',
        version: '6.19.3',
      })
      // A package's own nested fixture package.json files are not installed packages.
      write(dir, 'node_modules/ws/lib/fixture', {
        name: 'not-a-dependency',
        version: '1.0.0',
      })

      const set = workerPackageSet(dir)
      assert.deepEqual(set.ws.slice().sort(), ['8.17.1', '8.21.3'])
      assert.deepEqual(set['engine.io-client'], ['6.6.3'])
      assert.deepEqual(set['@prisma/client'], ['6.19.3'])
      assert.equal(set['not-a-dependency'], undefined)
      assert.equal(
        set['couture-community-worker'],
        undefined,
        'the worker root is not a dependency'
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('an empty or missing tree fails closed instead of scanning nothing', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-prune-empty-'))
    try {
      assert.throws(() => workerPackageSet(dir))
      assert.throws(() => workerPackageSet(path.join(dir, 'missing')))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// Review L4: npm's workspace audit keeps the API's dev-only packages when another workspace
// installs them for production. The gate holds API findings to the lockfile paths the API's own
// production edges reach, through workspace links.
describe('API production inventory', () => {
  const lockfile = {
    packages: {
      '': { name: 'couture-cast', workspaces: ['apps/*', 'packages/*'] },
      'apps/api': {
        name: 'api',
        dependencies: { ws: '^8', '@couture/utils': '*', 'engine.io-client': '^6' },
        devDependencies: { 'source-map-support': '*' },
        optionalDependencies: { 'not-installed-optional': '*' },
      },
      'apps/web': { name: 'web', dependencies: { 'source-map-support': '*' } },
      'packages/utils': { name: '@couture/utils', dependencies: { 'cross-spawn': '^7' } },
      'node_modules/@couture/utils': { link: true, resolved: 'packages/utils' },
      'node_modules/ws': { version: '8.23.1' },
      'node_modules/cross-spawn': { version: '7.1.2' },
      'node_modules/engine.io-client': {
        version: '6.6.3',
        dependencies: { ws: '~8.17.1' },
      },
      'node_modules/engine.io-client/node_modules/ws': { version: '8.17.1' },
      'node_modules/source-map-support': { version: '0.5.21' },
    },
  }

  test('follows production edges, workspace links and nested installs', () => {
    const inventory = apiProductionInventory(lockfile)
    for (const location of [
      'node_modules/ws',
      'node_modules/cross-spawn',
      'node_modules/engine.io-client',
      'node_modules/engine.io-client/node_modules/ws',
    ]) {
      assert.ok(inventory.has(location), location)
    }
  })

  test('leaves out an API dev-only package another workspace ships', () => {
    assert.equal(
      apiProductionInventory(lockfile).has('node_modules/source-map-support'),
      false
    )
  })

  test('a missing optional dependency is fine; a missing required one fails closed', () => {
    assert.doesNotThrow(() => apiProductionInventory(lockfile))
    const broken = structuredClone(lockfile)
    delete broken.packages['node_modules/ws']
    assert.throws(() => apiProductionInventory(broken), /ws/)
  })

  test('a lockfile without the workspace fails closed', () => {
    assert.throws(() => apiProductionInventory({ packages: {} }), /apps\/api/)
    assert.throws(() => apiProductionInventory({}), /apps\/api/)
  })

  test('findings outside the inventory drop; findings with no node stay (fail safe)', () => {
    const inventory = apiProductionInventory(lockfile)
    const finding = (pkg, nodes) => ({
      scope: 'api',
      id: `GHSA-${pkg.slice(0, 4).padEnd(4, 'x')}-aaaa-bbbb`,
      package: pkg,
      severity: 'high',
      title: 't',
      url: 'u',
      nodes,
    })
    const kept = withinInventory(
      [
        finding('source-map-support', ['node_modules/source-map-support']),
        finding('ws', ['node_modules/engine.io-client/node_modules/ws']),
        finding('mystery', []),
      ],
      inventory
    )
    assert.deepEqual(
      kept.map((f) => f.package),
      ['ws', 'mystery']
    )
  })

  test('the real lockfile yields an API inventory without the web-only packages', () => {
    const real = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
    const inventory = apiProductionInventory(real)
    assert.ok(inventory.size > 50, `inventory has ${inventory.size} paths`)
    assert.equal(inventory.has('node_modules/next'), false, 'next is web, not API')
  })
})

// Review M3: the CLI end to end, offline, through saved scan output. Each scan's failure shape
// must exit 1; a clean pair exits 0.
describe('dependency audit CLI', () => {
  const script = path.join(root, 'scripts/ci/dependency-audit.mjs')
  const lockfile = {
    packages: {
      '': { name: 'couture-cast' },
      'apps/api': { name: 'api', dependencies: { ws: '^8', tar: '^7' } },
      'apps/web': { name: 'web', dependencies: { 'source-map-support': '*' } },
      'node_modules/ws': { version: '8.17.1' },
      'node_modules/tar': { version: '7.5.24' },
      'node_modules/source-map-support': { version: '0.5.21' },
    },
  }
  const auditEntry = (name, ghsa, severity) => ({
    name,
    severity,
    isDirect: true,
    via: [advisory(name, ghsa, severity)],
    effects: [],
    nodes: [`node_modules/${name}`],
    fixAvailable: true,
  })

  function cli({ api, worker, exceptions = [] }) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cc88-audit-cli-'))
    try {
      const file = (name, text) => {
        writeFileSync(path.join(dir, name), text)
        return path.join(dir, name)
      }
      const result = spawnSync(
        process.execPath,
        [
          script,
          '--api-audit-json',
          file('api.json', typeof api === 'string' ? api : npmAudit(api)),
          '--worker-advisories-json',
          file(
            'worker.json',
            typeof worker === 'string' ? worker : JSON.stringify(worker)
          ),
          '--lockfile',
          file('lock.json', JSON.stringify(lockfile)),
          '--exceptions',
          file('exceptions.json', JSON.stringify({ exceptions })),
        ],
        { encoding: 'utf8', env: { PATH: process.env.PATH } }
      )
      return { status: result.status, out: `${result.stdout}${result.stderr}` }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const workerAdvisory = (severity) => ({
    'cross-spawn': [
      {
        id: 1,
        url: 'https://github.com/advisories/GHSA-ghv9-86vm-4v8m',
        title: 'x',
        severity,
        vulnerable_versions: '<7.1.0',
      },
    ],
  })

  test('clean scans pass', () => {
    assert.equal(cli({ api: {}, worker: {} }).status, 0)
  })

  test('an unlisted API high fails and names it', () => {
    const run = cli({
      api: { ws: auditEntry('ws', 'GHSA-3h5v-q93c-6h6q', 'high') },
      worker: {},
    })
    assert.equal(run.status, 1)
    assert.match(run.out, /GHSA-3h5v-q93c-6h6q/)
  })

  test('an unlisted worker critical fails and names it', () => {
    const run = cli({ api: {}, worker: workerAdvisory('critical') })
    assert.equal(run.status, 1)
    assert.match(
      run.out,
      /::error::unlisted critical cross-spawn GHSA-ghv9-86vm-4v8m \[community-worker\]/
    )
  })

  test('an API-scoped exception does not clear the worker finding', () => {
    const run = cli({
      api: {},
      worker: workerAdvisory('high'),
      exceptions: [
        exception({ id: 'GHSA-ghv9-86vm-4v8m', package: 'cross-spawn', scope: 'api' }),
      ],
    })
    assert.equal(run.status, 1)
    // The worker finding is the one named as unlisted, and the API exception is stale.
    assert.match(
      run.out,
      /::error::unlisted high cross-spawn GHSA-ghv9-86vm-4v8m \[community-worker\]/
    )
    assert.match(run.out, /stale exception: api cross-spawn GHSA-ghv9-86vm-4v8m/)
  })

  test('a listed finding in its own scope passes', () => {
    const run = cli({
      api: { ws: auditEntry('ws', 'GHSA-3h5v-q93c-6h6q', 'high') },
      worker: {},
      exceptions: [exception()],
    })
    assert.equal(run.status, 0, run.out)
  })

  test('a stale exception fails', () => {
    assert.equal(cli({ api: {}, worker: {}, exceptions: [exception()] }).status, 1)
  })

  test('an API dev-only finding outside the production inventory passes (L4 negative fixture)', () => {
    const run = cli({
      api: {
        'source-map-support': auditEntry(
          'source-map-support',
          'GHSA-ssss-mmmm-pppp',
          'critical'
        ),
      },
      worker: {},
    })
    assert.equal(run.status, 0, run.out)
  })

  for (const [name, api, worker] of [
    ['an API error report', JSON.stringify({ error: { code: 'ENOTFOUND' } }), {}],
    ['non-JSON API output', 'npm ERR! offline', {}],
    ['a dangling API via reference', { 'engine.io-client': ENGINE_IO_CLIENT }, {}],
    ['a worker error body', {}, { error: 'Too many requests' }],
    ['non-JSON worker output', {}, '<html>502</html>'],
  ]) {
    test(`${name} fails closed`, () => {
      assert.equal(cli({ api, worker }).status, 1)
    })
  }
})

// CodeRabbit PR 344: a high or critical advisory blocks only when a production copy of the
// package is inside that advisory's own range; anything the gate cannot read fails it.
describe('advisory ranges on production versions', () => {
  for (const [version, range, inside] of [
    ['7.0.5', '>=7.0.0 <7.1.0', true],
    ['7.1.2', '>=7.0.0 <7.1.0', false],
    ['8.17.1', '<8.17.1', false],
    ['8.17.1', '<=8.17.1', true],
    ['8.17.2', '>8.17.1', true],
    ['1.2.3', '1.2.3', true],
    ['1.2.3', '=1.2.4', false],
    ['1.0.0', '*', true],
    ['2.0.0', '<1.0.0 || >=2.0.0', true],
    ['1.5.0', '<1.0.0 || >=2.0.0', false],
    ['7.5.24', '>=7.5.22 <8.0.0', true],
    ['8.0.2', '<8.0.2', false],
  ]) {
    test(`${version} ${inside ? 'is' : 'is not'} in ${range}`, () => {
      assert.equal(satisfiesAdvisoryRange(version, range), inside)
    })
  }

  for (const [name, version, range] of [
    ['an unreadable version', 'latest', '<1.0.0'],
    ['a missing version', undefined, '<1.0.0'],
    ['an empty range', '1.0.0', ''],
    ['a missing range', '1.0.0', undefined],
    ['an unreadable bound', '1.0.0', '>=abc'],
    ['an empty alternative', '1.0.0', '<1.0.0 ||'],
  ]) {
    test(`${name} throws`, () => {
      assert.throws(() => satisfiesAdvisoryRange(version, range))
    })
  }

  describe('production findings', () => {
    const lockfile = {
      packages: {
        'node_modules/ws': { version: '8.23.1' },
        'node_modules/engine.io-client/node_modules/ws': { version: '8.17.1' },
        'node_modules/dev-only/node_modules/ws': { version: '8.0.0' },
        'node_modules/no-version': {},
      },
    }
    const inventory = new Set([
      'node_modules/ws',
      'node_modules/engine.io-client/node_modules/ws',
      'node_modules/no-version',
    ])
    const finding = (nodes, range = '<8.17.2', severity = 'high', pkg = 'ws') => ({
      scope: 'api',
      id: 'GHSA-3h5v-q93c-6h6q',
      package: pkg,
      severity,
      title: 't',
      url: 'u',
      nodes,
      range,
    })
    const kept = (findings) => productionFindings(findings, { inventory, lockfile })

    test('a production copy inside the range blocks', () => {
      assert.equal(
        kept([
          finding(['node_modules/ws', 'node_modules/engine.io-client/node_modules/ws']),
        ]).length,
        1
      )
    })

    test('production copies all outside the range do not, even if a dev copy is inside', () => {
      assert.deepEqual(
        kept([
          finding(
            ['node_modules/ws', 'node_modules/dev-only/node_modules/ws'],
            '<8.17.0'
          ),
        ]),
        []
      )
    })

    test('a high finding with no installed path fails the scan', () => {
      assert.throws(() => kept([finding([])]), /incomplete scan/)
      assert.throws(() => kept([finding(undefined)]), /incomplete scan/)
    })

    test('a production copy with no readable version fails the scan', () => {
      assert.throws(
        () =>
          kept([finding(['node_modules/no-version'], '<1.0.0', 'high', 'no-version')]),
        /incomplete scan/
      )
    })

    test('an unreadable advisory range on a production copy fails the scan', () => {
      assert.throws(
        () => kept([finding(['node_modules/ws'], 'garbage')]),
        /incomplete scan/
      )
    })

    test('moderate findings keep the package-level inventory check', () => {
      assert.equal(kept([finding(['node_modules/ws'], undefined, 'moderate')]).length, 1)
      assert.equal(
        kept([finding(['node_modules/dev-only/node_modules/ws'], undefined, 'moderate')])
          .length,
        0
      )
    })
  })
})

// CodeRabbit PR 344: an option whose value is lost must never fall back to a default input.
describe('audit arguments', () => {
  test('reads every option once', () => {
    assert.deepEqual(
      parseAuditArgs([
        '--exceptions',
        'e.json',
        '--lockfile',
        'l.json',
        '--worker-tree',
        't',
      ]),
      { exceptions: 'e.json', lockfile: 'l.json', 'worker-tree': 't' }
    )
    assert.deepEqual(parseAuditArgs([]), {})
    assert.deepEqual([...AUDIT_OPTIONS].sort(), [
      'api-audit-json',
      'exceptions',
      'lockfile',
      'worker-advisories-json',
      'worker-tree',
    ])
  })

  for (const [name, argv, message] of [
    ['an unknown option', ['--lock-file', 'l.json'], /unknown argument --lock-file/],
    ['a stray argument', ['l.json'], /unknown argument l\.json/],
    [
      'a repeated option',
      ['--lockfile', 'a', '--lockfile', 'b'],
      /--lockfile is given twice/,
    ],
    ['a missing value', ['--lockfile'], /--lockfile needs a value/],
    ['an empty value', ['--lockfile', ''], /--lockfile needs a value/],
    [
      'an option as the value',
      ['--lockfile', '--exceptions', 'e'],
      /--lockfile needs a value/,
    ],
  ]) {
    test(`${name} throws`, () => {
      assert.throws(() => parseAuditArgs(argv), message)
    })
  }

  test('the CLI exits 1 on a bad option before reading anything', () => {
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'scripts/ci/dependency-audit.mjs'), '--lockfile'],
      { encoding: 'utf8', env: { PATH: process.env.PATH } }
    )
    assert.equal(result.status, 1)
    assert.match(result.stderr, /--lockfile needs a value/)
  })
})
