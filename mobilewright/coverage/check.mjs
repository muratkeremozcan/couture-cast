// Every Maestro flow in the root of `maestro/` is replaced by a spec, pending, or retained. A test
// names what it replaces in its `replaces` annotations, and only a test Playwright really selects
// counts. A test with no Maestro flow behind it says why it exists in an `adds` annotation. A story
// that has not ported its flows yet lists them in `pending/<story>.json`, and a flow or journey that
// stays is in `retained/`, each as { "flow": "reason" }. Every spec that the pull request gate runs,
// which is all of `mobilewright/tests/` but `ios/**`, has a complete acceptance record under
// `accepted/<story>.json`. So no two stories edit the same file.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAllDocuments } from 'yaml'
import { listTests } from '../support/tests.mjs'

const files = (directory, pattern) =>
  fs.existsSync(directory)
    ? fs
        .readdirSync(directory, { recursive: true })
        .filter((name) => pattern.test(name))
        .sort()
    : []

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0

/** Every claim on a flow, as [flow, claimed by], with the problems found on the way. */
function readClaims(root, tests) {
  const claims = []
  const problems = []
  const bySpec = Map.groupBy(tests, (test) => test.file)
  for (const spec of files(path.join(root, 'mobilewright/tests'), /\.spec\.ts$/)) {
    if (!bySpec.has(spec)) problems.push(`tests/${spec}: Playwright does not select it`)
  }
  for (const [spec, selected] of bySpec) {
    const replaced = new Set(
      selected
        .flatMap((test) => test.annotations)
        .filter((annotation) => annotation.type === 'replaces')
        .map((annotation) => path.posix.normalize(annotation.description ?? ''))
    )
    const adds = selected
      .flatMap((test) => test.annotations)
      .some((annotation) => annotation.type === 'adds' && annotation.description?.trim())
    if (!replaced.size && !adds)
      problems.push(
        `tests/${spec}: no 'replaces' annotation, and no 'adds' with a reason`
      )
    for (const flow of replaced) claims.push([flow, `tests/${spec}`])
  }
  const coverage = path.join(root, 'mobilewright/coverage')
  for (const name of files(coverage, /^(?:pending|retained)\/.*\.json$/)) {
    const list = JSON.parse(fs.readFileSync(path.join(coverage, name), 'utf8'))
    for (const [flow, reason] of Object.entries(list)) {
      claims.push([path.posix.normalize(flow), `coverage/${name}`])
      if (typeof reason !== 'string' || !reason.trim())
        problems.push(`${flow}: no reason in coverage/${name}`)
    }
  }
  return { claims, problems, bySpec }
}

const isCount = (value) => Number.isInteger(value) && value > 0
const isList = (value, isEntry) =>
  Array.isArray(value) && value.length > 0 && value.every(isEntry)

/** The run ids are GitHub Actions runs of the Mobilewright workflow, one fresh emulator a job. */
const provesTenOfTen = ({ passed, total, emulators }) =>
  isCount(total) &&
  total >= 10 &&
  passed === total &&
  isCount(emulators) &&
  emulators >= 2

/** What is missing from one acceptance record. */
function acceptanceRecordProblems(spec, record, source, countingRuns) {
  if (!isPlainObject(record)) return [`${spec}: invalid acceptance record in ${source}`]
  const burnIn = isPlainObject(record.burnIn) ? record.burnIn : {}
  // The run that produces the numbers has none yet. Numbers that are there have to hold.
  const uncounted = countingRuns && record.burnIn === undefined
  return [
    [isList(record.assertions, isNonEmptyString), 'no list of checked assertions'],
    [
      isList(
        record.negativeControls,
        (control) => isNonEmptyString(control?.fault) && isNonEmptyString(control?.fails)
      ),
      'no negative control with its fault and the check that fails',
    ],
    [uncounted || provesTenOfTen(burnIn), 'no 10 of 10 on two or more fresh emulators'],
    [
      uncounted ||
        (isList(burnIn.runs, isCount) && new Set(burnIn.runs).size === burnIn.runs.length),
      'no list of the CI runs behind its burn-in',
    ],
  ]
    .filter(([ok]) => !ok)
    .map(([, problem]) => `${spec}: ${problem} in ${source}`)
}

/** Validates every PR-gated spec (all but `ios/**`) against `accepted/`. */
function checkAcceptedRecords(root, bySpec, countingRuns) {
  const problems = []
  const coverage = path.join(root, 'mobilewright/coverage')
  const selectedGated = new Set(
    [...bySpec.keys()]
      .filter((spec) => !spec.startsWith('ios/'))
      .map((spec) => path.posix.normalize(`tests/${spec}`))
  )
  const acceptedEntries = []
  for (const name of files(coverage, /^accepted\/.*\.json$/)) {
    const source = `coverage/${name}`
    const records = JSON.parse(fs.readFileSync(path.join(coverage, name), 'utf8'))
    if (!isPlainObject(records)) {
      problems.push(`${source}: acceptance file must be a JSON object`)
      continue
    }
    for (const [rawSpec, record] of Object.entries(records)) {
      const spec = path.posix.normalize(rawSpec)
      acceptedEntries.push([spec, source])
      if (spec.startsWith('tests/ios/'))
        problems.push(`${spec}: iOS spec cannot be in ${source}`)
      else if (!selectedGated.has(spec))
        problems.push(`${spec}: missing spec, accepted by ${source}`)
      else
        problems.push(...acceptanceRecordProblems(spec, record, source, countingRuns))
    }
  }
  const acceptedBy = Map.groupBy(acceptedEntries, ([spec]) => spec)
  for (const [spec, entries] of acceptedBy) {
    if (entries.length > 1)
      problems.push(
        `${spec}: accepted twice, by ${entries.map(([, source]) => source).join(' and ')}`
      )
  }
  for (const spec of [...selectedGated].sort()) {
    if (!acceptedBy.has(spec))
      problems.push(`${spec}: missing acceptance record in coverage/accepted/`)
  }
  return problems
}

/** Whether a claimed file is a Maestro flow: its settings, then a list of steps. */
function isFlow(file) {
  try {
    const documents = parseAllDocuments(fs.readFileSync(file, 'utf8'))
    return (
      documents.every((document) => document.errors.length === 0) &&
      Array.isArray(documents.at(-1)?.toJS()) &&
      documents.at(-1).toJS().length > 0
    )
  } catch {
    return false
  }
}

/**
 * @param {string} root the repository
 * @param {{ file: string, annotations: { type: string, description?: string }[] }[]} tests
 * @param {{ countingRuns?: boolean }} [options] a run started by hand on chosen specs produces the
 *   numbers of a record's burn-in, so it cannot ask for them
 * @returns {string[]} the problems, empty when all is mapped and accepted
 */
export function checkCoverage(root, tests, { countingRuns = false } = {}) {
  const { claims, problems, bySpec } = readClaims(root, tests)
  const claimedBy = Map.groupBy(claims, ([flow]) => flow)
  for (const [flow, entries] of claimedBy) {
    const by = entries.map(([, name]) => name).join(' and ')
    if (!flow.startsWith('maestro/') || !fs.existsSync(path.join(root, flow)))
      problems.push(`${flow}: missing file, named by ${by}`)
    else if (!isFlow(path.join(root, flow)))
      problems.push(`${flow}: not a readable Maestro flow, named by ${by}`)
    if (entries.length > 1) problems.push(`${flow}: claimed twice, by ${by}`)
  }
  for (const flow of fs.readdirSync(path.join(root, 'maestro')).sort())
    if (/\.ya?ml$/.test(flow) && !claimedBy.has(`maestro/${flow}`))
      problems.push(`maestro/${flow}: not mapped to a spec, pending or retained`)
  problems.push(...checkAcceptedRecords(root, bySpec, countingRuns))
  return problems
}

/**
 * A run of the workflow started by hand on chosen specs, which counts them for their records.
 * `GITHUB_EVENT_NAME` is GitHub's own, and `SPECS` is the workflow's input. The required `gate`
 * status leaves such a run out, so a pull request still needs the burn-in of every record.
 */
const isCountingRun = ({ GITHUB_EVENT_NAME, SPECS = '' }) =>
  GITHUB_EVENT_NAME === 'workflow_dispatch' && SPECS.trim() !== ''

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
) {
  const root = path.resolve(import.meta.dirname, '../..')
  const problems = checkCoverage(root, listTests(path.join(root, 'mobilewright')), {
    countingRuns: isCountingRun(process.env),
  })
  for (const problem of problems) console.error(problem)
  if (problems.length) process.exitCode = 1
  else console.log('Every Maestro root flow is mapped and every gated spec is accepted.')
}
