// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { validateShareCardPng } from '@couture/api-client'
import { assertShareCardCacheEmpty } from '../../scripts/lib/share-card-cache.mjs'
import {
  SAVED_CARDS_FILE,
  readSavedCards,
  releaseSavedDigest,
} from '../../scripts/lib/story68-prepared-card.mjs'
import { SHARE_RECEIVER_PACKAGE } from '../../scripts/lib/story69-share-sheet.mjs'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const SAVED_MEDIA_PATTERN = /\/cc68-[a-f0-9-]+\.png$/
const PREVIEW_DIGEST_PATTERN = /(?:^|:id\/)share-card-preview-loaded-([a-f0-9]{64})$/
const PREVIEW_PLAIN_PATTERN = /(?:^|:id\/)share-card-preview-loaded$/
const RECEIVER_MAX_BYTES = 3 * 1024 * 1024 + 1

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const isSha256 = (value) => typeof value === 'string' && SHA256_PATTERN.test(value)

function defaultExec(binary, args) {
  return execFileSync(binary, args, {
    encoding: 'utf8',
    timeout: 60_000,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 30 * 1024 * 1024,
  })
}

/**
 * Finds the loaded share-card preview in a Mobilewright view tree. Debug builds carry the 64-char
 * SHA-256 suffix in the test id; Release standalone builds use the plain id.
 */
export function readPreviewDigestFromTree(nodes) {
  const stack = [...(nodes ?? [])]
  while (stack.length) {
    const node = stack.shift()
    const id = node?.identifier ?? ''
    const withDigest = PREVIEW_DIGEST_PATTERN.exec(id)
    if (withDigest) return { loaded: true, digest: withDigest[1] }
    if (PREVIEW_PLAIN_PATTERN.test(id)) return { loaded: true, digest: null }
    for (const child of node?.children ?? []) stack.push(child)
  }
  return { loaded: false, digest: null }
}

/** Extracts sorted, unique share-card PNG paths from an Android MediaStore query output. */
export function parseAndroidMediaPaths(queryOutput) {
  return [
    ...new Set(
      [...String(queryOutput).matchAll(/_data=([^,\r\n]+)/g)]
        .map((match) => match[1].trim())
        .filter((file) => SAVED_MEDIA_PATTERN.test(file))
    ),
  ].sort()
}

/** Lists share-card PNG paths currently stored in the Android MediaStore image library. */
export function listAndroidSavedShareCards({ adb = 'adb', device, exec = defaultExec }) {
  const output = exec(adb, [
    '-s',
    device,
    'shell',
    'content',
    'query',
    '--uri',
    'content://media/external/images/media',
    '--projection',
    '_id:_data:_display_name',
  ])
  return parseAndroidMediaPaths(output)
}

/** Pulls one file from Android into a temporary host folder and returns its raw bytes. */
export function pullAndroidFile({ adb = 'adb', device, remotePath, exec = defaultExec }) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-share-pull-'))
  const localPath = path.join(tempDir, 'card.png')
  try {
    exec(adb, ['-s', device, 'pull', remotePath, localPath])
    return fs.readFileSync(localPath)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

/** Clears the harness's recorded Release save list before a new Save attempt starts. */
export function clearSavedCardRecord(harnessDir) {
  fs.rmSync(path.join(harnessDir, SAVED_CARDS_FILE), { force: true })
}

/** Reads the single approved outfit digest recorded by the local API on Save. */
export function readApprovedReleaseDigest(harnessDir) {
  return releaseSavedDigest(readSavedCards(path.join(harnessDir, SAVED_CARDS_FILE)))
}

/**
 * Verifies a saved share card against the pre-save baseline, PNG structure, approved SHA-256
 * digest, and empty feature cache. Each defect fails with a distinct closed error code.
 */
export async function verifySavedShareCard({
  beforePaths,
  afterPaths,
  expectedSha256,
  readFile,
  checkCache,
  validatePng = validateShareCardPng,
}) {
  if (!Array.isArray(beforePaths) || !Array.isArray(afterPaths))
    throw new Error('pre_save_resource_baseline_required')
  if (!isSha256(expectedSha256)) throw new Error('approved_preview_digest_required')
  const beforeSet = new Set(beforePaths)
  const fresh = afterPaths.filter((file) => !beforeSet.has(file))
  if (fresh.length === 0) throw new Error('saved_share_card_missing')
  if (fresh.length > 1) throw new Error('saved_share_card_multiple_new_pictures')
  const bytes = Buffer.from(await readFile(fresh[0]))
  try {
    validatePng(bytes)
  } catch (cause) {
    throw new Error('saved_share_card_invalid_png', { cause })
  }
  if (sha256(bytes) !== expectedSha256)
    throw new Error('saved_share_card_digest_mismatch')
  await checkCache()
  return {
    path: fresh[0],
    sha256: expectedSha256,
    bytes: bytes.length,
    exactOneNewAsset: true,
    featureCacheEmpty: true,
  }
}

/** Verifies a saved share card on an Android emulator via MediaStore, adb pull and cache check. */
export async function verifyAndroidSavedShareCard({
  adb = 'adb',
  device,
  appId = 'com.couturecast.story68',
  release = true,
  beforePaths,
  expectedSha256,
  exec = defaultExec,
}) {
  const afterPaths = listAndroidSavedShareCards({ adb, device, exec })
  return verifySavedShareCard({
    beforePaths,
    afterPaths,
    expectedSha256,
    readFile: (remotePath) => pullAndroidFile({ adb, device, remotePath, exec }),
    checkCache: () =>
      assertShareCardCacheEmpty({
        shell: (...args) => exec(adb, ['-s', device, 'shell', ...args]),
        appId,
        release,
      }),
  })
}

/** Removes any prior received PNG from the synthetic receiver app's cache before sharing. */
export function clearAndroidReceiverArtifact({
  adb = 'adb',
  device,
  receiverPackage = SHARE_RECEIVER_PACKAGE,
  exec = defaultExec,
}) {
  exec(adb, [
    '-s',
    device,
    'shell',
    'run-as',
    receiverPackage,
    'rm',
    '-f',
    'cache/received.png',
  ])
}

/** Reads `cache/received.png` from the synthetic receiver app, or null when nothing arrived. */
export function readAndroidReceiverArtifact({
  adb = 'adb',
  device,
  receiverPackage = SHARE_RECEIVER_PACKAGE,
  spawn = spawnSync,
}) {
  // adb exec-out does not always propagate remote exit codes and mixes stderr into stdout.
  // Checking `-s` inside the shell emits zero bytes when no file arrived.
  const result = spawn(
    adb,
    [
      '-s',
      device,
      'exec-out',
      'run-as',
      receiverPackage,
      'sh',
      '-c',
      'if [ -s cache/received.png ]; then cat cache/received.png; fi',
    ],
    { timeout: 15_000, maxBuffer: RECEIVER_MAX_BYTES }
  )
  if (result.error || result.status !== 0 || !result.stdout || result.stdout.length === 0)
    return null
  return Buffer.from(result.stdout)
}

/**
 * Verifies the PNG bytes received by the share target app against the approved preview digest.
 * Fails with distinct closed error codes when nothing arrived, PNG is invalid, or digest differs.
 */
export async function verifyReceivedShareCard({
  readBytes,
  expectedSha256,
  validatePng = validateShareCardPng,
}) {
  if (!isSha256(expectedSha256)) throw new Error('approved_preview_digest_required')
  const raw = await readBytes()
  if (!raw || raw.length === 0) throw new Error('share_receiver_received_nothing')
  const bytes = Buffer.from(raw)
  try {
    validatePng(bytes)
  } catch (cause) {
    throw new Error('share_receiver_invalid_png', { cause })
  }
  if (sha256(bytes) !== expectedSha256) throw new Error('share_receiver_digest_mismatch')
  return {
    sha256: expectedSha256,
    bytes: bytes.length,
  }
}

/** Verifies the received PNG on Android from `ShareCardTestReceiverActivity`'s cache. */
export async function verifyAndroidReceivedShareCard({
  adb = 'adb',
  device,
  receiverPackage = SHARE_RECEIVER_PACKAGE,
  expectedSha256,
  spawn = spawnSync,
}) {
  return verifyReceivedShareCard({
    expectedSha256,
    readBytes: () => readAndroidReceiverArtifact({ adb, device, receiverPackage, spawn }),
  })
}
