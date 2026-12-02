// Learning path Step 45: Client location capture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-45-client-location-capture
// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
/**
 * Story 1.2b R24: the runner endpoint Android flows open Expo Go deep links
 * through, so every launch carries the extra that turns Expo Go's developer-menu
 * onboarding off. See scripts/lib/expo-go-link-endpoint.mjs.
 */
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DISABLE_ONBOARDING_EXTRA,
  expoGoDevMenuArgs,
  expoGoOpenLinkArgs,
  listAdbDevices,
  startExpoGoLinkEndpoint,
} from '../../../scripts/lib/expo-go-link-endpoint.mjs'

const LINK = 'exp://127.0.0.1:8081/--/(tabs)?source=widget&size=small'
let close: (() => Promise<void>) | undefined

afterEach(async () => {
  await close?.()
  close = undefined
})

async function endpoint(
  run = vi.fn(() => Promise.resolve({ code: 0, output: 'Status: ok' })),
  disableOnboarding = true
) {
  const started = await startExpoGoLinkEndpoint({
    adbBinary: '/sdk/adb',
    devices: ['emulator-5554', 'emulator-5556'],
    disableOnboarding,
    run,
  })
  close = started.close
  const post = (body: unknown) =>
    fetch(started.url, { method: 'POST', body: JSON.stringify(body) })
  return { run, post, url: started.url }
}

describe('Expo Go link endpoint', () => {
  // PR 347 (Expo Go 55): the flows open the developer menu through the runner to switch the
  // floating Tools button off; the button's touch area sits below where it is drawn.
  it('8.15-EXPOGO-01 opens the developer menu with the menu key on the asking device', async () => {
    const { run, url } = await endpoint()

    const response = await fetch(url.replace(/\/open$/, '/dev-menu'), {
      method: 'POST',
      body: JSON.stringify({ device: 'emulator-5556' }),
    })

    expect(response.status).toBe(200)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith(
      '/sdk/adb',
      ['-s', 'emulator-5556', 'shell', 'input', 'keyevent', '82'],
      expect.any(AbortSignal)
    )
    expect(expoGoDevMenuArgs('emulator-5556')).toEqual([
      '-s',
      'emulator-5556',
      'shell',
      'input',
      'keyevent',
      '82',
    ])
  })

  it.each([
    ['an unknown device', JSON.stringify({ device: 'emulator-9999' }), 400],
    ['a body that is not JSON', 'not json', 400],
  ])(
    '8.15-EXPOGO-02 refuses a developer menu request with %s without running adb',
    async (_name, body, status) => {
      const { run, url } = await endpoint()

      const response = await fetch(url.replace(/\/open$/, '/dev-menu'), {
        method: 'POST',
        body,
      })

      expect(response.status).toBe(status)
      expect(run).not.toHaveBeenCalled()
    }
  )

  // CodeRabbit on PR 347 (r4771618838): a client that drops mid-body made readBody reject outside
  // the handler's try, so the rejection escaped the request callback; under Node 24's default
  // policy an unhandled rejection ends the runner and every later flow loses its endpoint.
  it('8.15-EXPOGO-04 survives a client that disconnects mid-body and answers the next request', async () => {
    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => rejections.push(reason)
    process.on('unhandledRejection', onRejection)
    try {
      const { run, url } = await endpoint()
      const { port } = new URL(url)

      await new Promise<void>((resolve, reject) => {
        const socket = net.connect(Number(port), '127.0.0.1', () => {
          socket.write(
            'POST /dev-menu HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"device":'
          )
          // Let the server start reading the body before the client drops.
          setTimeout(() => {
            socket.destroy()
            resolve()
          }, 50)
        })
        socket.on('error', reject)
      })
      // An escaped rejection surfaces on a later turn of the event loop.
      await new Promise((resolve) => setTimeout(resolve, 200))

      expect(rejections).toEqual([])
      expect(run).not.toHaveBeenCalled()
      const response = await fetch(url.replace(/\/open$/, '/dev-menu'), {
        method: 'POST',
        body: JSON.stringify({ device: 'emulator-5556' }),
      })
      expect(response.status).toBe(200)
      expect(run).toHaveBeenCalledTimes(1)
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })

  it('8.15-EXPOGO-03 answers 404 for any other route without running adb', async () => {
    const { run, url } = await endpoint()

    const response = await fetch(url.replace(/\/open$/, '/reboot'), {
      method: 'POST',
      body: JSON.stringify({ device: 'emulator-5556' }),
    })

    expect(response.status).toBe(404)
    expect(run).not.toHaveBeenCalled()
  })

  it('1.2b-R24-01 opens the link on the asking device with onboarding off', async () => {
    const { run, post } = await endpoint()

    const response = await post({ device: 'emulator-5556', url: LINK })

    expect(response.status).toBe(200)
    expect(run).toHaveBeenCalledWith(
      '/sdk/adb',
      [
        '-s',
        'emulator-5556',
        'shell',
        'am',
        'start',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        `'${LINK}'`,
        '--ez',
        DISABLE_ONBOARDING_EXTRA,
        'true',
        'host.exp.exponent',
      ],
      expect.any(AbortSignal)
    )
  })

  it('1.2b-R24-02 leaves the extra off when the run keeps Expo Go defaults', () => {
    expect(
      expoGoOpenLinkArgs('emulator-5554', LINK, { disableOnboarding: false })
    ).not.toContain(DISABLE_ONBOARDING_EXTRA)
  })

  it('1.2b-R24-03 quotes a single quote for the device shell', () => {
    const args = expoGoOpenLinkArgs('emulator-5554', "exp://host/--/a'b")
    expect(args[args.indexOf('-d') + 1]).toBe("'exp://host/--/a'\\''b'")
  })

  it.each([
    ['an unknown device', { device: 'emulator-9999', url: LINK }, 400],
    [
      'a link outside Expo Go',
      { device: 'emulator-5554', url: 'https://evil.example' },
      400,
    ],
    ['a body that is not JSON', 'not json', 400],
  ])('1.2b-R24-04 refuses %s without running adb', async (_name, body, status) => {
    const { run, url } = await endpoint()

    const response = await fetch(url, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })

    expect(response.status).toBe(status)
    expect(run).not.toHaveBeenCalled()
  })

  it.each([
    ['adb exits non-zero', { code: 1, output: 'device offline' }],
    // `am start` reports a refused intent on stdout and still exits 0.
    ['am start reports an error', { code: 0, output: 'Error: Activity not started' }],
  ])('1.2b-R24-05 answers 502 when %s', async (_name, result) => {
    const { post } = await endpoint(vi.fn(() => Promise.resolve(result)))

    const response = await post({ device: 'emulator-5554', url: LINK })

    expect(response.status).toBe(502)
    expect(await response.text()).toBe(result.output)
  })

  it('1.2b-R24-06 lists only devices adb reports ready', async () => {
    const run = vi.fn(() =>
      Promise.resolve({
        code: 0,
        output:
          'List of devices attached\nemulator-5554\tdevice\nemulator-5556\toffline\n\n',
      })
    )

    await expect(listAdbDevices('/sdk/adb', run)).resolves.toEqual(['emulator-5554'])
  })
  it('1.2b-R24-07 answers 504 naming the device and command when adb hangs', async () => {
    let received: AbortSignal | undefined
    const hangs = vi.fn(
      (_binary: string, _args: string[], signal?: AbortSignal) =>
        new Promise<{ code: number | null; output: string }>(() => {
          received = signal
        })
    )
    const started = await startExpoGoLinkEndpoint({
      adbBinary: '/sdk/adb',
      devices: ['emulator-5554'],
      timeoutMs: 50,
      run: hangs,
    })
    close = started.close

    const response = await fetch(started.url, {
      method: 'POST',
      body: JSON.stringify({ device: 'emulator-5554', url: LINK }),
    })

    expect(response.status).toBe(504)
    const body = await response.text()
    expect(body).toContain('emulator-5554')
    expect(body).toContain(
      '/sdk/adb -s emulator-5554 shell am start -a android.intent.action.VIEW'
    )
    expect(received?.aborted).toBe(true)
  })

  it('1.2b-R24-08 kills a real adb process that outlives the timeout', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'expo-go-link-'))
    const pidFile = path.join(directory, 'pid')
    const stuckAdb = path.join(directory, 'adb')
    fs.writeFileSync(stuckAdb, `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 30\n`, {
      mode: 0o755,
    })
    try {
      const started = await startExpoGoLinkEndpoint({
        adbBinary: stuckAdb,
        devices: ['emulator-5554'],
        timeoutMs: 2000,
      })
      close = started.close

      const response = await fetch(started.url, {
        method: 'POST',
        body: JSON.stringify({ device: 'emulator-5554', url: LINK }),
      })

      expect(response.status).toBe(504)
      const pid = Number(fs.readFileSync(pidFile, 'utf8'))
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow())
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})
