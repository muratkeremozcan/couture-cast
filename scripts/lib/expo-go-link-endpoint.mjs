/**
 * Opens deep links in Expo Go on Android with its developer-menu onboarding off.
 *
 * Expo Go 54 (`DevMenuManager.maybeShowWithOnboarding`, expo/expo sdk-54) shows
 * its developer menu by itself two seconds after an experience finishes loading
 * whenever the `is_onboarding_finished` preference is false. Maestro's
 * `clearState: true` wipes that preference before every flow, so every flow's
 * first launch raised the sheet over the app. Its surface is added inside the
 * app's own window, and on CI it sometimes never animated in: a full-screen dim
 * stayed up with the sheet parked below the screen, invisible to Maestro, and
 * swallowed every tap for the rest of the flow (CI job 120258320163).
 *
 * The kernel skips that onboarding for the whole process when a launch intent
 * carries the boolean extra `EXKernelDisableNuxDefaultsKey`
 * (`Kernel.handleIntent`). Only the deep-link entry point passes intents to the
 * kernel, and Maestro's `openLink` cannot add extras, so flows ask this
 * endpoint to send the VIEW intent over adb instead
 * (`maestro/subflows/open-link.yaml`). Maestro injects `MAESTRO_DEVICE_UDID`,
 * which is the adb serial, so a run that drives several emulators opens each
 * link on the device that asked.
 *
 * `POST /dev-menu` opens Expo Go's developer menu with the Android menu key. Expo
 * Go 55 shows a floating Tools button over the top right of every screen, and the
 * flows switch it off from that menu (`maestro/subflows/close-expo-go-sheet.yaml`).
 * The button cannot be tapped reliably: on an API 36 emulator its touch area sits
 * about 63 px below where it is drawn, so a tap on its accessibility node opens
 * nothing (PR 347, Expo Go 55.0.7).
 */
import { spawn } from 'node:child_process'
import http from 'node:http'

export const EXPO_GO_PACKAGE = 'host.exp.exponent'
export const DISABLE_ONBOARDING_EXTRA = 'EXKernelDisableNuxDefaultsKey'

/**
 * Single-quotes a value for the device shell `adb shell` hands its arguments to.
 *
 * @param {string} value
 */
const quoteForDeviceShell = (value) => `'${value.replaceAll("'", "'\\''")}'`

/**
 * The adb arguments that open `url` in Expo Go on `device`.
 *
 * @param {string} device adb serial
 * @param {string} url an exp:// or exps:// link
 * @param {{ disableOnboarding?: boolean }} [options]
 * @returns {string[]}
 */
export function expoGoOpenLinkArgs(device, url, { disableOnboarding = true } = {}) {
  return [
    '-s',
    device,
    'shell',
    'am',
    'start',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    quoteForDeviceShell(url),
    ...(disableOnboarding ? ['--ez', DISABLE_ONBOARDING_EXTRA, 'true'] : []),
    EXPO_GO_PACKAGE,
  ]
}

/**
 * @param {string} binary
 * @param {string[]} args
 * @param {AbortSignal} [signal] kills the child when aborted
 * @returns {Promise<{ code: number | null, output: string }>}
 */
const runCommand = (binary, args, signal) =>
  new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], signal })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('error', (error) => resolve({ code: null, output: String(error) }))
    child.on('close', (code) => resolve({ code, output }))
  })

/**
 * How long one `am start` may take. Delivering the intent takes well under a
 * second; without a bound a wedged adb or device held the flow until Maestro's
 * own HTTP timeout, minutes later, with nothing naming the cause.
 *
 * No `-W`: like Maestro's `openLink`, this returns once the intent is delivered
 * and leaves readiness to the flow's own waits. `-W` waits for the launched
 * activity to draw, and on CI Android sometimes kills Expo Go's fresh process
 * right after `clearState` ("Destroy timeout of remove-task"), so the launch
 * never draws and `-W` never returns, where `open-app.yaml`'s retry recovers by
 * opening the link again (CI job 120315875135).
 */
export const OPEN_LINK_TIMEOUT_MS = 30_000

/**
 * @param {import('node:http').IncomingMessage} request
 * @returns {Promise<string>}
 */
const readBody = async (request) => {
  let body = ''
  for await (const chunk of request) body += chunk
  return body
}

/**
 * The adb arguments that open Expo Go's developer menu on `device`: the menu key
 * (KEYCODE_MENU) toggles it in the foreground experience.
 *
 * @param {string} device adb serial
 * @returns {string[]}
 */
export function expoGoDevMenuArgs(device) {
  return ['-s', device, 'shell', 'input', 'keyevent', '82']
}

/**
 * Validates one request into the adb arguments it runs, or the status and message
 * that refuse it before adb runs.
 *
 * @param {'/open' | '/dev-menu'} route
 * @param {string} raw the request body
 * @param {string[]} devices
 * @param {boolean} disableOnboarding
 * @returns {{ args: string[], device: string, action: string } | { status: number, message: string }}
 */
function planRequest(route, raw, devices, disableOnboarding) {
  /** @type {{ device?: unknown, url?: unknown }} */
  let body
  try {
    body = JSON.parse(raw) ?? {}
  } catch {
    const shape = route === '/open' ? '{ "device", "url" }' : '{ "device" }'
    return { status: 400, message: `Body must be JSON: ${shape}` }
  }
  const { device, url } = body
  if (typeof device !== 'string' || !devices.includes(device))
    return { status: 400, message: `Unknown device ${String(device)}` }
  if (route === '/dev-menu')
    return {
      args: expoGoDevMenuArgs(device),
      device,
      action: 'opening the developer menu',
    }
  if (typeof url !== 'string' || !/^exps?:\/\//.test(url))
    return { status: 400, message: 'Only exp:// and exps:// links open in Expo Go' }
  return {
    args: expoGoOpenLinkArgs(device, url, { disableOnboarding }),
    device,
    action: 'opening the link',
  }
}

/**
 * Starts the loopback endpoint `POST /open` with a JSON body `{ device, url }`,
 * and `POST /dev-menu` with a JSON body `{ device }`.
 *
 * Answers 200 once `am start` has delivered the intent, 400 for a body
 * that names an unknown device or a link that is not exp:// or exps://, and 502
 * when adb or the activity manager refuses (`am start` reports some failures on
 * stdout with exit code 0). A launch that has not reported within `timeoutMs`
 * is killed and answered 504, naming the device and the adb command, so the
 * flow fails at once on the real cause.
 *
 * @param {{
 *   adbBinary: string,
 *   devices: string[],
 *   disableOnboarding?: boolean,
 *   timeoutMs?: number,
 *   run?: typeof runCommand,
 * }} options
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startExpoGoLinkEndpoint({
  adbBinary,
  devices,
  disableOnboarding = true,
  timeoutMs = OPEN_LINK_TIMEOUT_MS,
  run = runCommand,
}) {
  /**
   * One request. A body that cannot be read (the client aborted mid-upload) is answered 400.
   *
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  const handle = async (request, response) => {
    const route = request.url
    if (request.method !== 'POST' || (route !== '/open' && route !== '/dev-menu')) {
      response.writeHead(404).end()
      return
    }
    let raw
    try {
      raw = await readBody(request)
    } catch (error) {
      response
        .writeHead(400)
        .end(
          `Could not read the request body: ${error instanceof Error ? error.message : String(error)}`
        )
      return
    }
    const plan = planRequest(route, raw, devices, disableOnboarding)
    if ('status' in plan) {
      response.writeHead(plan.status).end(plan.message)
      return
    }
    const { args, device, action } = plan
    const controller = new AbortController()
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => {
        // Settle first: the abort makes the killed child resolve `run` too.
        resolve(undefined)
        controller.abort()
      }, timeoutMs)
    })
    const result = await Promise.race([run(adbBinary, args, controller.signal), timedOut])
    clearTimeout(timer)
    if (!result) {
      response
        .writeHead(504)
        .end(
          `adb did not finish ${action} on ${device} within ${timeoutMs} ms: ` +
            `${adbBinary} ${args.join(' ')}`
        )
      return
    }
    if (result.code !== 0 || /^Error/m.test(result.output)) {
      response.writeHead(502).end(result.output)
      return
    }
    response.writeHead(200).end(result.output)
  }
  // Learning path Step 118 (CodeRabbit r4771618838 on PR 347): an async handler that throws would
  // leave an unhandled rejection and could stop the runner, so every failure is answered here:
  // 500 while the headers are unsent, else the half-sent response is destroyed.
  // See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
  const server = http.createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (response.headersSent) {
        response.destroy(error instanceof Error ? error : undefined)
        return
      }
      response
        .writeHead(500)
        .end(
          `The Expo Go link endpoint failed: ${error instanceof Error ? error.message : String(error)}`
        )
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(undefined))
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}/open`,
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  }
}

/**
 * Serials of the devices adb currently reports as ready.
 *
 * @param {string} adbBinary
 * @param {typeof runCommand} [run]
 * @returns {Promise<string[]>}
 */
export async function listAdbDevices(adbBinary, run = runCommand) {
  const { output } = await run(adbBinary, ['devices'])
  return output
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial)
}
