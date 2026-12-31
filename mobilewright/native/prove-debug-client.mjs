// Proves the native half of the suite on the debug app, whose JavaScript comes from Metro.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
//
//   node mobilewright/native/prove-debug-client.mjs emulator-5576 <debug apk> <receiver apk> [runs]
//
// Each run clears the app, opens it by its development link, signs a new member in and opens every
// tab. Then one share card is saved, cancelled and sent, and three planted faults have to fail. One
// device connection serves all of it, with `adb` work between the steps. The emulator is an owned
// one with root (a google_apis image). Every run counts: nothing is tried again.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { crc32 } from 'node:zlib'
import { createRequire } from 'node:module'
import path from 'node:path'
import { expect } from '@mobilewright/test'
import { cleanup } from '../../scripts/e2e-share-card/cleanup.mjs'
import { androidReversePorts } from '../../scripts/lib/story68-native-safety.mjs'
import { SHARE_RECEIVER_PACKAGE } from '../../scripts/lib/story69-share-sheet.mjs'
import { openTab } from '../support/actions/navigation.ts'
import { attemptAll } from '../support/attempts.mjs'
import { openBackend } from '../support/local-backend.mjs'
import { createMember } from '../support/member.mjs'
import { DEVICE_PORTS, hostPorts } from '../support/ports.mjs'
import { poll } from '../support/poll.mjs'
import { redact } from '../support/public-text.mjs'
import { beginRun, endRun } from '../support/recovery.mjs'
import { connectNativeDevice } from './connect.mjs'
import {
  adbFor,
  emptyReceiver,
  libraryPictures,
  removeAddedPictures,
  removePicture,
  verifyReceivedCard,
  verifySavedCard,
} from './evidence.mjs'
import { shownCard, stepsOn } from './steps.mjs'

const [serial, apk, receiverApk, count = '20'] = process.argv.slice(2)
const runs = Number(count)
if (
  !/^emulator-\d{4}$/.test(serial ?? '') ||
  ![apk, receiverApk].every((file) => file && fs.existsSync(file)) ||
  !Number.isInteger(runs) ||
  runs < 1
)
  throw new Error(
    'Usage: prove-debug-client.mjs <emulator-NNNN> <debug apk> <receiver apk> [runs]'
  )
const [appApk, otherApk] = [apk, receiverApk].map((file) => path.resolve(file))
const root = path.resolve(import.meta.dirname, '../..')
process.chdir(root)
process.umask(0o077)
const output = path.join(root, 'test-results/mobilewright')
fs.mkdirSync(output, { recursive: true })
const directory = fs.mkdtempSync(path.join(output, 'private-'))
beginRun(directory)
const adb = adbFor(serial)
const ports = { ...hostPorts(serial), metro: 8089 }
const env = {
  ...process.env,
  CC68_HARNESS_DIR: directory,
  CC68_MEMBERS: 'per-test',
  CC68_API_PORT: String(ports.api),
  CC68_WEATHER_PORT: String(ports.weather),
  CC68_AUTH_PROXY_PORT: String(ports.auth),
}
const { cleanupCommunityCommentFixtures } = createRequire(import.meta.url)(
  '@couture/testing'
)
/** What this proof started or changed, each with the step that undoes it. The last one goes first. */
const undo = [
  // A setup that failed before its first resource leaves nothing to remove.
  () => fs.existsSync(path.join(directory, 'resources.json')) && cleanup(directory),
]
const say = (row) => console.log(JSON.stringify(row))
const reason = (error) => redact(String(error?.message ?? error), directory).slice(0, 300)

function start(name, args, more = {}) {
  const log = fs.openSync(path.join(directory, `${name}.log`), 'wx')
  const service = spawn(process.execPath, args, {
    env: { ...env, ...more },
    stdio: ['ignore', log, log],
  })
  undo.push(() => stop(service))
  fs.closeSync(log)
}

async function answers(url, options = {}) {
  await poll(
    () =>
      fetch(url, { signal: AbortSignal.timeout(2000), ...options }).then(
        ({ ok }) => ok,
        () => false
      ),
    (ok) => ok,
    { timeout: 90_000, interval: 500, error: `no_answer: ${url}` }
  )
}

/** The first bundle takes Metro longer than the app waits for it, so it is built here. */
async function warmMetro() {
  const manifest = {
    headers: { 'expo-platform': 'android', accept: 'application/expo+json' },
  }
  const url = `http://127.0.0.1:${ports.metro}`
  await answers(url, manifest)
  const { launchAsset } = await (await fetch(url, manifest)).json()
  const bundle = await fetch(launchAsset.url)
  assert.ok(bundle.ok, 'metro_bundle_failed')
  await bundle.arrayBuffer()
}

/** Leads the ports built into the app to this run's own, and installs both apps. */
async function prepareDevice() {
  const hosts = { [DEVICE_PORTS.api]: ports.api, [DEVICE_PORTS.auth]: ports.auth }
  for (const port of androidReversePorts([...Object.values(DEVICE_PORTS), ports.metro])) {
    await adb('reverse', `tcp:${port}`, `tcp:${hosts[port] ?? port}`)
    undo.push(() => adb('reverse', '--remove', `tcp:${port}`))
  }
  for (const [file, name] of [
    [appApk, 'com.couturecast.story68'],
    [otherApk, SHARE_RECEIVER_PACKAGE],
  ]) {
    await adb('install', '-r', '-t', file)
    undo.push(() => adb('uninstall', name))
  }
}

async function signInAndOpenTabs(app, backend, member) {
  const step = stepsOn(app)
  await adb('shell', 'pm', 'clear', app.bundleId)
  await app.openDevClient()
  await step('maestro/story65/open-app.yaml')
  await step('maestro/story65/set-locale.yaml', { locale: 'en-US' })
  const since = Date.now()
  await step('maestro/story65/signin-request.yaml', { email: member.email })
  await poll(
    async () => backend.signInCode(member.email, since) !== undefined,
    (issued) => issued,
    { timeout: 30_000, interval: 500, error: 'sign_in_code_missing' }
  )
  await step('maestro/story65/signin-verify.yaml', {
    code: backend.signInCode(member.email, since),
  })
  await step('maestro/story65/open-app.yaml')
  // The signup made one session, and this sign-in the other.
  assert.equal((await backend.sessions(member)).length, 2, 'session_not_new')
  for (const tab of ['wardrobe', 'looks', 'community', 'settings'])
    await openTab(app.screen, tab)
  await app.screen.getByTestId('tab-home').tap()
  await expect(app.screen.getByTestId('outfit-recommendation-card')).toBeVisible({
    timeout: 30_000,
  })
}

/** Saves, cancels and sends one card, and plants a fault after each proof. */
async function exportCard(app, before) {
  const step = stepsOn(app)
  await step('maestro/story68/open-outfit.yaml')
  await step('maestro/story68/watermark.yaml')
  const { digest } = await shownCard(app)
  const expected = { before, digest, appId: app.bundleId, release: false }
  await step('maestro/story68/save.yaml')
  const saved = await verifySavedCard(adb, expected)
  say({ export: 'saved picture is the approved card', digest })

  const copy = saved.replace(/[^/]+$/, 'cc68-ffff.png')
  const scan = () =>
    adb(
      'shell',
      'content call --uri content://media --method scan_volume --arg external_primary'
    )
  await adb('shell', `cp ${saved} ${copy}`)
  await scan()
  await assert.rejects(verifySavedCard(adb, expected), /^Error: saved_card_not_alone/)
  await removePicture(adb, copy)
  say({ fault: 'second new picture', failed: 'saved_card_not_alone' })

  // One byte inside the picture's own data. The PNG keeps its shape, and its checksum is made right.
  await adb('push', withChangedByte(await adb('exec-out', 'cat', saved)), saved)
  await assert.rejects(
    verifySavedCard(adb, expected),
    /^Error: saved_card_digest_mismatch$/
  )
  await removePicture(adb, saved)
  assert.deepEqual(await libraryPictures(adb), before)
  say({ fault: 'changed picture byte', failed: 'saved_card_digest_mismatch' })

  await step('maestro/story68/share-sheet.yaml')
  say({ export: 'share sheet cancelled' })
  await emptyReceiver(adb)
  await step('maestro/story68/share-chosen.yaml')
  await verifyReceivedCard(adb, digest)
  say({ export: 'receiver has the approved card' })
  await emptyReceiver(adb)
  await assert.rejects(verifyReceivedCard(adb, digest), /receiver_got_nothing/)
  say({ fault: 'receiver that got nothing', failed: 'receiver_got_nothing' })
  await step('maestro/story68/cancel.yaml')

  // The details stay open on Home, so the card opens a second time from there.
  await step('maestro/story68/open-outfit.yaml')
  await step('maestro/story68/cancel.yaml')
  say({ export: 'card opened again' })
}

/** A file with the PNG after one byte of its picture data changed, and with the checksum made right. */
function withChangedByte(png) {
  const at = png.indexOf('IDAT')
  const end = at + 4 + png.readUInt32BE(at - 4)
  png[end - 1] ^= 1
  png.writeUInt32BE(crc32(png.subarray(at, end)), end)
  const file = path.join(directory, 'changed.png')
  fs.writeFileSync(file, png)
  return file
}

async function prove() {
  const setup = ['scripts/e2e-share-card/prepare.mjs']
  execFileSync(process.execPath, setup, { env, stdio: ['ignore', 'ignore', 'inherit'] })
  const native = 'scripts/run-story68-native.mjs'
  const harness = ['--harness', directory, '--platform', 'android']
  start('auth', ['scripts/e2e-share-card/auth.mjs'])
  start('api-server', [native, 'serve', ...harness])
  start('metro-server', [native, 'metro', ...harness])
  await answers(`http://127.0.0.1:${ports.api}/api/health`)
  // A new member's garments wait for the first worker, and the Community tab for the second.
  const owned = JSON.parse(
    fs.readFileSync(path.join(directory, 'owned-env.json'), 'utf8')
  )
  for (const worker of ['wardrobe', 'community'])
    start(`${worker}-worker`, [`apps/api/dist/src/workers/${worker}.bootstrap.js`], owned)
  await warmMetro()
  await prepareDevice()
  const backend = openBackend(directory)
  const app = await connectNativeDevice(serial)
  let passed = 0
  let shareCard = 'not run'
  try {
    for (let run = 1; run <= runs; run++) {
      const { seeded, remove } = await createMember(
        backend,
        `debug client, run ${run}`,
        cleanupCommunityCommentFixtures
      )
      try {
        const signedIn = await attempt(app, `run ${run}`, () =>
          signInAndOpenTabs(app, backend, seeded)
        )
        if (signedIn) passed++
        if (signedIn && run === runs) {
          const before = await libraryPictures(adb)
          undo.push(() => removeAddedPictures(adb, before))
          const exported = await attempt(app, 'share card', () => exportCard(app, before))
          shareCard = exported ? 'passed' : 'failed'
        }
      } finally {
        await remove()
      }
    }
  } finally {
    say({ passed, of: runs, shareCard, answeredDialogs: app.answeredDialogs })
    await app.close()
  }
}

/** Says how one part went. A failure is counted, its screen is kept, and the proof goes on. */
async function attempt(app, part, work) {
  const started = Date.now()
  const result = (more) => say({ part, seconds: (Date.now() - started) / 1000, ...more })
  try {
    await work()
    result({ passed: true })
    return true
  } catch (error) {
    process.exitCode = 1
    result({ passed: false, error: reason(error) })
    const file = path.join(directory, `failed ${part}`)
    // A phone that is gone shows no screen. The next run still counts.
    await attemptAll([
      async () =>
        fs.writeFileSync(`${file}.png`, await app.screen.screenshot({ format: 'png' })),
      async () =>
        fs.writeFileSync(`${file}.json`, JSON.stringify(await app.screen.viewTree())),
    ])
    return false
  }
}

async function stop(service) {
  if (service.exitCode !== null || service.signalCode !== null) return
  const ended = new Promise((resolve) => service.once('exit', resolve))
  service.kill('SIGTERM')
  await ended
}

try {
  await prove()
} catch (error) {
  process.exitCode = 1
  say({ error: reason(error) })
} finally {
  const errors = await attemptAll(undo.toReversed())
  for (const error of errors) say({ cleanup: reason(error) })
  if (errors.length) process.exitCode = 1
  else endRun(directory)
  if (!process.exitCode) fs.rmSync(directory, { recursive: true })
  else say({ privateDiagnostics: directory })
}
