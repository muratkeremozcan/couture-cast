import { spawnSync } from 'node:child_process'

const JAVA_CLASS = '[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*'
const EXCEPTION = new RegExp(`^(?:Caused by: )?(${JAVA_CLASS})(?=:|$)`)
const FRAME = new RegExp(`^at (${JAVA_CLASS}\\.(?:[\\w$]+|<init>|<clinit>))\\(`)

function androidRuntimeMessages(logcat, pid) {
  return String(logcat ?? '')
    .split(/\r?\n/)
    .flatMap((line) => {
      const row = /^E\/AndroidRuntime\(\s*(\d+)\):\s*(.*)$/.exec(line)
      return row && Number(row[1]) === pid ? [row[2].trim()] : []
    })
}

/** Project only identifiers from the exact crashing process, never its messages or raw frames. */
export function startupCrashSignature(logcat, appId, pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null
  const lines = androidRuntimeMessages(logcat, pid)
  const anchor = lines.lastIndexOf(`Process: ${appId}, PID: ${pid}`)
  if (anchor < 0) return null
  let exceptionClass = null
  let frame = null
  for (const line of lines.slice(anchor + 1)) {
    if (line.startsWith('FATAL EXCEPTION') || line.startsWith('Process:')) break
    const exception = EXCEPTION.exec(line)?.[1]
    if (
      exception &&
      /(?:Exception|Error|Throwable)$/.test(exception) &&
      (!exceptionClass || line.startsWith('Caused by: '))
    ) {
      exceptionClass = exception
      frame = null
    } else if (exceptionClass && !frame) {
      frame = FRAME.exec(line)?.[1] ?? null
    }
  }
  return exceptionClass ? { exceptionClass, frame } : null
}

/** Read the active window once. The PTY lets UI Automator write to stdout without a file. */
export function readStartupTabHome({ adb, device, appId, spawn = spawnSync }) {
  const result = spawn(
    adb,
    ['-s', device, 'shell', '-n', '-tt', 'uiautomator', 'dump', '/dev/tty'],
    {
      encoding: 'utf8',
      timeout: 12_000,
      maxBuffer: 512 * 1024,
      killSignal: 'SIGKILL',
    }
  )
  if (result.error || result.status !== 0) return 'unavailable'

  // Use only package and resource ID attributes from the complete AOSP hierarchy.
  const hierarchy =
    /^\s*(?:<\?xml[^>]*\?>\s*)?<hierarchy rotation="[0-3]">([\s\S]+)<\/hierarchy>(?:\s*UI hierchary dumped to: \/dev\/tty)?\s*$/.exec(
      result.stdout ?? ''
    )?.[1]
  if (!hierarchy) return 'unavailable'
  const nodeTag = /<\/node>|<node\s[^<>]*>/g
  const nodes = hierarchy.match(nodeTag)
  if (!nodes || hierarchy.replace(nodeTag, '').trim()) return 'unavailable'

  let depth = 0
  let present = false
  for (const [index, node] of nodes.entries()) {
    if (node === '</node>') {
      if (--depth < 0) return 'unavailable'
      continue
    }
    const fields = [...node.matchAll(/\s([\w-]+)="([^"]*)"/g)]
    const { package: owner, 'resource-id': id } = Object.fromEntries(
      fields.map((match) => match.slice(1))
    )
    if (depth === 0 && (index !== 0 || owner !== appId)) return 'unavailable'
    if (!node.endsWith('/>')) depth++
    if (owner === appId && (id === 'tab-home' || id === `${appId}:id/tab-home`))
      present = true
  }
  if (depth !== 0) return 'unavailable'
  return present ? 'present' : 'absent'
}

function ownsTimedOutActivity(sample) {
  const startup = sample.startup
  return (
    startup?.launch?.status === 'timeout' &&
    startup.launch.activity === 'expected' &&
    startup.focusedActivity === 'app' &&
    Number.isSafeInteger(sample.appPid) &&
    sample.appPid > 0 &&
    sample.exitHistoryAvailable === true &&
    startup.exit === null
  )
}

/** Launch once and capture a bounded observation of the expected Activity and new exits. */
export async function collectStartupEvidence({
  launch,
  observe,
  readCrash,
  readTabHome,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  settleMs = 30_000,
}) {
  let commandFailed = false
  try {
    await launch()
  } catch {
    commandFailed = true
  }
  const deadline = now() + settleMs
  let sample
  for (;;) {
    sample = await observe()
    if (sample.startup?.exit || commandFailed || now() >= deadline) break
    await sleep(Math.max(0, Math.min(1000, deadline - now())))
  }
  const launchPassed =
    !commandFailed &&
    !sample.startup?.exit &&
    sample.startup?.launch?.status === 'ok' &&
    sample.startup?.focusedActivity === 'app' &&
    Number.isSafeInteger(sample.appPid) &&
    sample.appPid > 0

  let tabHome
  if (!commandFailed && readTabHome && ownsTimedOutActivity(sample)) {
    let reading
    try {
      reading = await readTabHome()
    } catch {
      reading = 'unavailable'
    }
    const after = await observe()
    const sameActivity = ownsTimedOutActivity(after) && sample.appPid === after.appPid
    tabHome =
      sameActivity && (reading === 'present' || reading === 'absent')
        ? reading
        : 'unavailable'
    sample = after
  }
  const { startup, appPid } = sample
  const exit = startup?.exit
  const signature = exit ? await readCrash(exit.pid) : null
  return {
    startup,
    appPid,
    ...(tabHome && { tabHome }),
    signature,
    pass: launchPassed || tabHome === 'present',
  }
}
