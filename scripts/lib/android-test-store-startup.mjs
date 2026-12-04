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

/** Launch once and capture a bounded observation of the expected Activity and new exits. */
export async function collectStartupEvidence({
  launch,
  observe,
  readCrash,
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
  const exit = sample.startup?.exit
  const signature = exit ? await readCrash(exit.pid) : null
  const pass =
    !commandFailed &&
    !exit &&
    sample.startup?.launch?.status === 'ok' &&
    sample.startup?.focusedActivity === 'app' &&
    Number.isSafeInteger(sample.appPid) &&
    sample.appPid > 0
  return { ...sample, signature, pass }
}
