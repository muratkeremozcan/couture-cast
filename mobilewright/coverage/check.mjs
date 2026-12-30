// Every Maestro flow in the root of `maestro/` is replaced by a spec, pending, or retained. A spec
// names what it replaces in its `replaces` annotations. A story that has not ported its flows yet
// lists them in `pending/<story>.json`, and a flow or journey that stays is in `retained/`, each as
// { "flow": "reason" }. So no two stories edit the same file.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const files = (directory, pattern) =>
  fs.existsSync(directory)
    ? fs
        .readdirSync(directory, { recursive: true })
        .filter((name) => pattern.test(name))
        .sort()
    : []

/** The files a spec replaces, read from its source. */
export function replacedBy(source) {
  const named = [
    ...source.matchAll(/type:\s*'replaces',\s*description:\s*'([^']+)'/g),
  ].map((match) => match[1])
  const written = source.match(/['"]replaces['"]/g)?.length ?? 0
  return { named, readable: written > 0 && written === named.length }
}

/** Every claim on a flow, as [flow, claimed by], with the problems found on the way. */
function readClaims(root) {
  const claims = []
  const problems = []
  const tests = path.join(root, 'mobilewright/tests')
  for (const spec of files(tests, /\.spec\.ts$/)) {
    const { named, readable } = replacedBy(
      fs.readFileSync(path.join(tests, spec), 'utf8')
    )
    if (!readable) problems.push(`tests/${spec}: no readable 'replaces' annotation`)
    for (const flow of named) claims.push([flow, `tests/${spec}`])
  }
  const coverage = path.join(root, 'mobilewright/coverage')
  for (const name of files(coverage, /^(?:pending|retained)\/.*\.json$/)) {
    const list = JSON.parse(fs.readFileSync(path.join(coverage, name), 'utf8'))
    for (const [flow, reason] of Object.entries(list)) {
      claims.push([flow, `coverage/${name}`])
      if (typeof reason !== 'string' || !reason.trim())
        problems.push(`${flow}: no reason in coverage/${name}`)
    }
  }
  return { claims, problems }
}

/** @param {string} root the repository @returns {string[]} the problems, empty when all is mapped */
export function checkCoverage(root) {
  const { claims, problems } = readClaims(root)
  const claimedBy = Map.groupBy(claims, ([flow]) => flow)
  for (const [flow, entries] of claimedBy) {
    const by = entries.map(([, name]) => name).join(' and ')
    if (!flow.startsWith('maestro/') || !fs.existsSync(path.join(root, flow)))
      problems.push(`${flow}: missing file, named by ${by}`)
    if (entries.length > 1) problems.push(`${flow}: claimed twice, by ${by}`)
  }
  for (const flow of fs.readdirSync(path.join(root, 'maestro')).sort())
    if (/\.ya?ml$/.test(flow) && !claimedBy.has(`maestro/${flow}`))
      problems.push(`maestro/${flow}: not mapped to a spec, pending or retained`)
  return problems
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
) {
  const problems = checkCoverage(path.resolve(import.meta.dirname, '../..'))
  for (const problem of problems) console.error(problem)
  if (problems.length) process.exitCode = 1
  else console.log('Every Maestro root flow is mapped.')
}
