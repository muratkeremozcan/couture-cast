// Learning path Step 110: contract and integration test reliability (schema gate guard).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-110-contract-and-integration-test-reliability
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isExpressionStatement,
  isFunctionExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isSourceFile,
  isStringLiteralLike,
  isVariableDeclaration,
  type ArrowFunction,
  type CallExpression,
  type Expression,
  type FunctionExpression,
  type Node,
  type Statement,
} from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * 8.7-UNIT-004 and 8.7-UNIT-005: the integration tier has one way to stop a test for a missing
 * dependency, `createSchemaGate` in `integration/helpers/schema-gate.ts`, and that way fails by
 * default.
 *
 * Before CC-8.7, 28 suites carried a private `probeSchema`/`requireSchema`/`schemaReady` copy
 * (plus `databaseReady` and `redisReady` variants) that turned a missing schema into a green run
 * with no assertion executed (deferred-work.md L400). These checks read the source, so a new
 * private copy or a new unexplained skip fails here before it can hide a suite.
 *
 * Opt-in lanes that skip on purpose are listed in ALLOWED_SKIPS with the reason. A listed file
 * that no longer skips fails too, so the list cannot go stale and quietly widen.
 */

const apiRoot = resolve(__dirname, '../..')
const repoRoot = resolve(apiRoot, '../..')
const integrationRoot = join(apiRoot, 'integration')

/** The gate and its own unit spec are the only files allowed to talk about skipping freely. */
const GATE_FILES = new Set(['helpers/schema-gate.ts', 'helpers/schema-gate.spec.ts'])

const ALLOWED_SKIPS: Record<string, string> = {
  'community-comments-measurement.integration.spec.ts':
    'opt-in resource measurement; community-screening sets RUN_COMMENT_RESOURCE_MEASUREMENT',
  'community-storage-capability.integration.spec.ts':
    'opt-in hosted storage proof; npm run test:community-storage sets COMMUNITY_REAL_STORAGE_TEST',
  'install-dependencies.spec.ts': 'POSIX-only installer retries; skipped on win32',
  'location-preferences.integration.spec.ts':
    'real-database lane; pr-checks sets LOCATION_PREFERENCES_REAL_DB_INTEGRATION for every job',
  'helpers/location-capture-harness.ts':
    'real-database lane; pr-checks sets LOCATION_PREFERENCES_REAL_DB_INTEGRATION for every job',
  'weather.integration.spec.ts':
    'real-database lane; pr-checks sets WEATHER_REAL_DB_INTEGRATION for every job (CC-8.7 AC5)',
}

/**
 * The flags that open the allowlisted lanes in CI. A lane whose flag no workflow sets never runs,
 * which is the hollow green this file exists to stop: until CC-8.7 AC5 nothing set
 * WEATHER_REAL_DB_INTEGRATION. COMMUNITY_REAL_STORAGE_TEST is absent on purpose: it needs the
 * hosted storage project and runs only through `npm run test:community-storage`.
 */
const CI_LANE_FLAGS: Record<string, string> = {
  LOCATION_PREFERENCES_REAL_DB_INTEGRATION: 'pr-checks.yml',
  WEATHER_REAL_DB_INTEGRATION: 'pr-checks.yml',
  RUN_COMMENT_RESOURCE_MEASUREMENT: 'pr-checks.yml',
}

const PRIVATE_PROBE =
  /\b(?:requireSchema|probeSchema|schemaReady|databaseReady|redisReady)\b/
const SKIP = /\b(?:context|ctx)\.skip\s*\(|\.(?:skip|skipIf|runIf)\b/

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(?:ts|mts)$/.test(entry) ? [path] : []
  })
}

/** Code only: block comments and whole-line `//` comments removed, string URLs left intact. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
}

function matchingLines(source: string, pattern: RegExp): string[] {
  return code(source)
    .split('\n')
    .filter((line) => pattern.test(line))
    .map((line) => line.trim())
}

const files = sourceFiles(integrationRoot).map((path) => ({
  name: relative(integrationRoot, path).split('\\').join('/'),
  source: readFileSync(path, 'utf8'),
}))

describe('integration schema gate guard (8.7-UNIT-004)', () => {
  it('finds the integration tree it guards', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it('leaves no private schema probe copy in any integration file', () => {
    const offenders = files
      .filter((file) => !GATE_FILES.has(file.name))
      .flatMap((file) =>
        matchingLines(file.source, PRIVATE_PROBE).map((line) => `${file.name}: ${line}`)
      )

    expect(
      offenders,
      'Use createSchemaGate from integration/helpers/schema-gate.ts: a private probe copy can ' +
        'turn a missing schema into a green suite.'
    ).toEqual([])
  })

  it('skips only through the gate or a listed opt-in lane', () => {
    const offenders = files
      .filter((file) => !GATE_FILES.has(file.name) && !(file.name in ALLOWED_SKIPS))
      .flatMap((file) =>
        matchingLines(file.source, SKIP).map((line) => `${file.name}: ${line}`)
      )

    expect(
      offenders,
      'A skip outside the gate hides a suite. Probe through createSchemaGate, or add the file ' +
        'to ALLOWED_SKIPS with the lane that runs it.'
    ).toEqual([])
  })

  it('keeps every allowlist entry live', () => {
    const stale = Object.keys(ALLOWED_SKIPS).filter((name) => {
      const file = files.find((candidate) => candidate.name === name)
      return !file || matchingLines(file.source, SKIP).length === 0
    })

    expect(stale, 'remove allowlist entries whose file no longer skips').toEqual([])
  })

  it('opens the migrated suites through the gate', () => {
    const gated = files.filter(
      (file) =>
        !GATE_FILES.has(file.name) && /\bcreateSchemaGate\s*\(/.test(code(file.source))
    )

    // 28 suites moved in CC-8.7. The floor sits under that so deleting one suite does not trip
    // it, while a regex that stopped matching (an empty list) cannot pass.
    expect(gated.length).toBeGreaterThanOrEqual(25)
  })

  it('checks the gate in every test of a gated suite (review finding 8)', () => {
    const unchecked = files
      .filter(
        (file) =>
          !GATE_FILES.has(file.name) && /\bcreateSchemaGate\s*\(/.test(code(file.source))
      )
      .flatMap((file) => ungatedTests(file.name, file.source))

    expect(
      unchecked,
      'start each test with `if (!gate.check(context)) return`, cover it with a beforeEach ' +
        `that calls gate.check, or mark it "${NO_DATABASE_MARKER} <reason>" when it reads no database`
    ).toEqual([])
  })
})

/**
 * Review finding 8: one `gate.check(context)` anywhere in a file let a test that read
 * `schema.ready` directly fail an opted-out run. Every `it`/`test` callback (including
 * `it.each(...)`) in a gated file must either start with a gate check, sit under a `beforeEach`
 * that runs one, or carry the no-database marker on the line above with its reason.
 */
const NO_DATABASE_MARKER = 'schema-gate: no database'

function isTestCall(expression: Expression): boolean {
  if (isIdentifier(expression))
    return expression.text === 'it' || expression.text === 'test'
  if (isPropertyAccessExpression(expression)) return isTestCall(expression.expression)
  if (isCallExpression(expression)) return isTestCall(expression.expression)
  return false
}

function isFunction(node: Node): node is ArrowFunction | FunctionExpression {
  return isArrowFunction(node) || isFunctionExpression(node)
}

export function ungatedTests(fileName: string, source: string): string[] {
  const file = createSourceFile(fileName, source, ScriptTarget.Latest, true)
  const lines = source.split('\n')
  const gates = new Set<string>()
  const collectGates = (node: Node) => {
    if (
      isVariableDeclaration(node) &&
      isIdentifier(node.name) &&
      node.initializer &&
      isCallExpression(node.initializer) &&
      isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === 'createSchemaGate'
    ) {
      gates.add(node.name.text)
    }
    forEachChild(node, collectGates)
  }
  collectGates(file)

  const callsCheck = (root: Node): boolean => {
    let found = false
    const visit = (node: Node) => {
      if (
        isCallExpression(node) &&
        isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'check' &&
        isIdentifier(node.expression.expression) &&
        gates.has(node.expression.expression.text)
      ) {
        found = true
      }
      if (!found) forEachChild(node, visit)
    }
    visit(root)
    return found
  }

  const coveredByBeforeEach = (statements: readonly Statement[]) =>
    statements.some(
      (statement) =>
        isExpressionStatement(statement) &&
        isCallExpression(statement.expression) &&
        isIdentifier(statement.expression.expression) &&
        statement.expression.expression.text === 'beforeEach' &&
        statement.expression.arguments.some(
          (argument) => isFunction(argument) && callsCheck(argument)
        )
    )

  const offenders: string[] = []
  const inspectTest = (node: CallExpression, covered: boolean) => {
    const callback = [...node.arguments].reverse().find(isFunction)
    if (!callback || covered) return
    const line = file.getLineAndCharacterOfPosition(node.getStart()).line
    const marked = [lines[line], lines[line - 1]].some((text) =>
      text?.includes(NO_DATABASE_MARKER)
    )
    const first = isBlock(callback.body) ? callback.body.statements[0] : callback.body
    if (marked || (first && callsCheck(first))) return
    const title = node.arguments[0]
    const label =
      title && isStringLiteralLike(title) ? title.text : (title?.getText(file) ?? '')
    offenders.push(`${fileName}:${line + 1} ${label}`)
  }
  const walk = (node: Node, covered: boolean) => {
    const scopeCovered =
      covered ||
      ((isSourceFile(node) || isBlock(node)) && coveredByBeforeEach(node.statements))
    if (isCallExpression(node) && isTestCall(node.expression)) {
      inspectTest(node, scopeCovered)
      return
    }
    forEachChild(node, (child) => walk(child, scopeCovered))
  }
  walk(file, false)
  return offenders
}

describe('per-test gate analysis (review finding 8)', () => {
  const header = "const schema = createSchemaGate('fixture')\n"

  it('flags a test that skips the gate beside one that checks it', () => {
    const source =
      header +
      "it('checked', (context) => {\n  if (!schema.check(context)) return\n  expect(1).toBe(1)\n})\n" +
      "it('reads ready directly', () => {\n  expect(schema.ready).toBe(true)\n})\n"

    expect(ungatedTests('fixture.spec.ts', source)).toEqual([
      'fixture.spec.ts:6 reads ready directly',
    ])
  })

  it('flags a check that comes after the first statement', () => {
    const source =
      header +
      "it('late', async (context) => {\n  await seed()\n  if (!schema.check(context)) return\n})\n"

    expect(ungatedTests('fixture.spec.ts', source)).toEqual(['fixture.spec.ts:2 late'])
  })

  it('flags an it.each callback and a check on something that is not a gate', () => {
    const source =
      header +
      'const other = { check: () => true }\n' +
      "it.each([[1]])('row %i', (_row) => {\n  if (!other.check(_row)) return\n})\n"

    expect(ungatedTests('fixture.spec.ts', source)).toEqual(['fixture.spec.ts:3 row %i'])
  })

  it('accepts a beforeEach that checks the gate for its describe', () => {
    const source =
      header +
      "describe('suite', () => {\n  beforeEach((context) => {\n    if (!schema.check(context)) return\n  })\n" +
      "  it('covered', () => {\n    expect(1).toBe(1)\n  })\n})\n" +
      "it('outside the describe', () => {\n  expect(1).toBe(1)\n})\n"

    expect(ungatedTests('fixture.spec.ts', source)).toEqual([
      'fixture.spec.ts:10 outside the describe',
    ])
  })

  it('accepts a marked no-database test', () => {
    const source =
      header +
      `// ${NO_DATABASE_MARKER}: reads Nest metadata only\n` +
      "it('metadata', () => {\n  expect(1).toBe(1)\n})\n"

    expect(ungatedTests('fixture.spec.ts', source)).toEqual([])
  })
})

describe('integration schema opt-out in CI (8.7-UNIT-005)', () => {
  const workflowDirectory = join(repoRoot, '.github/workflows')
  const workflows = readdirSync(workflowDirectory)
    .filter((entry) => /\.ya?ml$/.test(entry))
    .map((entry) => ({
      name: entry,
      source: readFileSync(join(workflowDirectory, entry), 'utf8'),
    }))

  it('is set by no workflow, so CI can never skip a suite for a missing schema', () => {
    const setters = workflows
      .filter((workflow) => workflow.source.includes('INTEGRATION_SCHEMA_OPTIONAL'))
      .map((workflow) => workflow.name)

    expect(setters).toEqual([])
  })

  it.each(Object.entries(CI_LANE_FLAGS))(
    'turns on the %s lane in %s',
    (flag, workflowName) => {
      const workflow = workflows.find((candidate) => candidate.name === workflowName)
      expect(workflow?.source ?? '').toMatch(
        new RegExp(`^\\s+${flag}: '?true'?\\s*$`, 'm')
      )
    }
  )

  it('runs the integration tier only after PostgreSQL is up and migrated', () => {
    const prChecks = workflows.find((workflow) => workflow.name === 'pr-checks.yml')
    expect(prChecks, 'pr-checks.yml runs the integration tier').toBeDefined()

    const lines = prChecks!.source.split('\n')
    const start = lines.findIndex((line) => /^ {2}tests-shard:\s*$/.test(line))
    expect(start, 'tests-shard job').toBeGreaterThanOrEqual(0)
    const end = lines.findIndex(
      (line, index) => index > start && /^ {2}[a-z0-9-]+:\s*$/.test(line)
    )
    const job = lines.slice(start, end === -1 ? undefined : end).join('\n')

    expect(job).toMatch(/image:\s*postgres:17/)
    const migrate = job.indexOf('prisma-migrate-deploy.mjs')
    const tests = job.indexOf('npm run test:coverage')
    expect(migrate, 'migrations run in tests-shard').toBeGreaterThanOrEqual(0)
    expect(tests, 'tests-shard runs the coverage suites').toBeGreaterThan(migrate)
  })
})
