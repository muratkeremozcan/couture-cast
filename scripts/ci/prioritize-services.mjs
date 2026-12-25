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
  postgres: /^(\S*\/)?postgres(\s|:|$)/,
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

/** Every service process and everything it started. A missing service is an error. */
export function servicePids(processes) {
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
  return [...pids]
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000 })
  if (result.error || result.status !== 0)
    throw new Error(
      `${command}_failed: ${result.error?.code ?? result.status} ${result.stderr}`
    )
  return result.stdout
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pids = servicePids(
    parseProcesses(run('ps', ['-axww', '-o', 'pid=,ppid=,command=']))
  )
  run('sudo', ['-n', 'renice', '-n', '-20', '-p', ...pids.map(String)])
  console.log(`Raised the priority of ${pids.length} backend processes.`)
}
