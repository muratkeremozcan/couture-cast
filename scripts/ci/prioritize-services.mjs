// Gives this job's own backend the CPU before the simulator on a hosted Mac. Both share three cores
// there. In run 51780432824 the 1-minute load was 163, Community reads took 1.9 to 2.9 s against the
// API's 2 s limit, and the app showed Community as unavailable. No member's phone shares a machine
// with the API, so the limit stays and the backend goes first.
//
//   node scripts/ci/prioritize-services.mjs     after the services start, before the simulator boots
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** What answers an app request: each service and how its command line starts or names its script. */
export const SERVICES = {
  api: /run-story68-native\.mjs serve(\s|$)/,
  auth: /e2e-share-card\/auth\.mjs(\s|$)/,
  // The server only. Its connections (`postgres: user ...`) come and go, and are its children.
  postgres: /^(\S*\/)?postgres(\s|$)/,
  redis: /^(\S*\/)?redis-server(\s|$)/,
}

/** Rows of `ps -axww -o pid=,ppid=,command=`. */
export const parseProcesses = (table) =>
  table.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
    return match
      ? [{ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] }]
      : []
  })

/** The service processes, and everything they started. A missing service is an error. */
export function serviceProcesses(processes) {
  const roots = []
  for (const [name, pattern] of Object.entries(SERVICES)) {
    const found = processes.filter((process) => pattern.test(process.command))
    if (found.length === 0) throw new Error(`service_not_running: ${name}`)
    roots.push(...found.map((process) => process.pid))
  }
  // A child started later inherits the priority. The ones already running are listed here.
  const pids = new Set(roots)
  for (const pid of pids)
    for (const process of processes) if (process.ppid === pid) pids.add(process.pid)
  return { roots, children: [...pids].filter((pid) => !roots.includes(pid)) }
}

function run(command, args) {
  return spawnSync(command, args, { encoding: 'utf8', timeout: 30_000 })
}

function failure(command, result) {
  return new Error(
    `${command}_failed: ${result.error?.code ?? result.status} ${result.stderr}`
  )
}

/** Raises every process. A child may have ended since the listing, as a database connection does. */
export function raisePriority({ roots, children }, execute = run) {
  const renice = (pids) =>
    execute('sudo', ['-n', 'renice', '-n', '-20', '-p', ...pids.map(String)])
  const raised = renice(roots)
  if (raised.error || raised.status !== 0) throw failure('renice', raised)
  if (children.length === 0) return
  const result = renice(children)
  const problems = String(result.stderr ?? '')
    .split('\n')
    .filter((line) => line.trim() && !/No such process/.test(line))
  if (
    result.error ||
    problems.length > 0 ||
    (result.status !== 0 && !/No such process/.test(result.stderr))
  )
    throw failure('renice', result)
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const listing = run('ps', ['-axww', '-o', 'pid=,ppid=,command='])
  if (listing.error || listing.status !== 0) throw failure('ps', listing)
  const services = serviceProcesses(parseProcesses(listing.stdout))
  raisePriority(services)
  console.log(
    `Raised the priority of ${services.roots.length} services and ${services.children.length} processes they started.`
  )
}
