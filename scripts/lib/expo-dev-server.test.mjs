import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  METRO_RUNNING,
  expoStatusUrl,
  waitForExpoStatus,
  warmLaunchBundle,
} from './expo-dev-server.mjs'

test('the readiness probe asks /status and never renders the web page', async (t) => {
  const paths = []
  const server = createServer((req, res) => {
    paths.push(req.url)
    if (req.url === '/status') res.end(METRO_RUNNING)
    else setTimeout(() => res.end('<html>'), 5_000)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const started = Date.now()
  await waitForExpoStatus(base, 5_000, 100)
  assert.ok(Date.now() - started < 1_000)
  assert.deepEqual(paths, ['/status'])
  assert.equal(expoStatusUrl(`${base}/`), `${base}/status`)
})

test('a server that answers something else is not Metro, and the wait ends', async (t) => {
  const server = createServer((_req, res) => res.end('not metro'))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await assert.rejects(
    waitForExpoStatus(`http://127.0.0.1:${server.address().port}`, 300, 100),
    /not running before 300 ms/
  )
})

test('the Maestro runner asks the dev server only through /status', () => {
  const runner = readFileSync(new URL('../run-maestro.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(runner, /waitForHealth\(pair\.health/)
  assert.equal(runner.match(/waitForExpoStatus\(pair\.health/g)?.length, 2)
})

test('a response cut off mid-body settles: retried, then rejected at the one deadline', async (t) => {
  // Codex review of PR 211: an aborted response emitted neither end nor a request error,
  // so the wait never settled.
  let requests = 0
  const server = createServer((_req, res) => {
    requests += 1
    res.writeHead(200, { 'content-length': '100' })
    res.write('packager-')
    setTimeout(() => res.socket.destroy(), 20)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const started = Date.now()
  const outcome = await Promise.race([
    waitForExpoStatus(`http://127.0.0.1:${server.address().port}`, 600, 100).then(
      () => 'resolved',
      (error) => error.message
    ),
    new Promise((resolve) => setTimeout(() => resolve('never settled'), 3_000)),
  ])
  assert.match(outcome, /not running before 600 ms/)
  assert.ok(Date.now() - started < 1_500, `took ${Date.now() - started} ms`)
  assert.ok(requests >= 2, `retried ${requests} times`)
})

test('a server that accepts and never answers is cut at the deadline', async (t) => {
  // Accepts the request and never writes a response.
  const server = createServer((req) => req.resume())
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const started = Date.now()
  await assert.rejects(
    waitForExpoStatus(`http://127.0.0.1:${server.address().port}`, 500, 100),
    /not running before 500 ms/
  )
  assert.ok(Date.now() - started < 1_500, `took ${Date.now() - started} ms`)
})

// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
const ENTRY =
  '/.expo/.virtual-metro-entry.bundle?platform=android&dev=true&hot=false&lazy=true'

/** A dev server whose manifest names ENTRY on another host and whose bundle takes `buildMs`. */
async function devServer(
  t,
  { buildMs = 0, bundle = 'bundle', status = 200, manifest } = {}
) {
  const requests = []
  const server = createServer((req, res) => {
    requests.push({ url: req.url, platform: req.headers['expo-platform'] })
    if (req.url === '/') {
      res.setHeader('content-type', 'application/expo+json')
      return res.end(
        manifest ??
          JSON.stringify({ launchAsset: { url: `http://10.0.2.2:8081${ENTRY}` } })
      )
    }
    if (req.url === ENTRY)
      return setTimeout(() => {
        res.statusCode = status
        res.end(bundle)
      }, buildMs)
    res.statusCode = 404
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { base: `http://127.0.0.1:${server.address().port}`, requests }
}

test('the warm-up builds the bundle the manifest names, on the dev server, before it resolves', async (t) => {
  const { base, requests } = await devServer(t, {
    buildMs: 400,
    bundle: 'x'.repeat(2048),
  })
  const started = Date.now()
  const warm = await warmLaunchBundle(base, 'android')
  // It waited for the build: the bundle's answer, not Metro's first byte, ends the warm-up.
  assert.ok(Date.now() - started >= 400)
  assert.equal(warm.bytes, 2048)
  assert.ok(warm.seconds >= 0.4)
  assert.deepEqual(requests, [
    { url: '/', platform: 'android' },
    { url: ENTRY, platform: undefined },
  ])
})

test('a bundle that fails to build, an empty bundle or no launch asset each reject the warm-up', async (t) => {
  const failing = await devServer(t, { status: 500, bundle: 'SyntaxError' })
  await assert.rejects(
    warmLaunchBundle(failing.base, 'android'),
    /expo_launch_bundle_unavailable:500/
  )
  const empty = await devServer(t, { bundle: '' })
  await assert.rejects(
    warmLaunchBundle(empty.base, 'android'),
    /expo_launch_bundle_unavailable:200/
  )
  const bare = await devServer(t, { manifest: '{}' })
  await assert.rejects(
    warmLaunchBundle(bare.base, 'android'),
    /expo_manifest_no_launch_asset_url/
  )
})

test('a bundle slower than the bound rejects at the bound', async (t) => {
  const { base } = await devServer(t, { buildMs: 1_500 })
  await assert.rejects(
    warmLaunchBundle(base, 'ios', { timeoutMs: 300 }),
    (error) => error.name === 'TimeoutError'
  )
})
