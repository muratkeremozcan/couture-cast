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
import {
  bulkAdvisoryFindings,
  evaluateFindings,
  npmAuditFindings,
  validateExceptions,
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

  for (const field of ['id', 'package', 'reason', 'upstreamFix']) {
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

  test('an exception reported in either scope is not stale', () => {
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
    assert.deepEqual(verdict.stale, [])
    assert.deepEqual(verdict.blocking, [])
  })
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
