// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import { createHash } from 'node:crypto'
import nodeFs from 'node:fs'
import path from 'node:path'

const CAPTURE_NAME =
  /^(home|community|settings|composer)-\d{3,}-(before|immediate|settled|updated|cold)-(1|1\.5|large|extra-extra-extra-large|accessibility-medium)$/
export const CAPTURE_HASHES = 'capture-hashes.json'
export const GIT_SHA = /^[a-f0-9]{40}$/
export const CAPTURE_DIGEST = /^[a-f0-9]{64}$/

export function parseCaptureName(name) {
  if (typeof name !== 'string') return null
  const match = CAPTURE_NAME.exec(name)
  return match ? { screen: match[1], stage: match[2], scale: match[3] } : null
}

export const captureDigest = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Hash only raw capture files successfully written by this invocation. */
export function captureHashes({ dir, sha, names, fs = nodeFs }) {
  if (!GIT_SHA.test(sha ?? '')) throw new Error('live_font_capture_sha_invalid')
  const captures = {}
  for (const name of [...names].sort()) {
    if (!parseCaptureName(name)) throw new Error('live_font_capture_name_invalid')
    const file = path.join(dir, `${name}.json`)
    if (!fs.lstatSync(file).isFile()) throw new Error('live_font_capture_file_invalid')
    captures[name] = captureDigest(fs.readFileSync(file))
  }
  return { version: 1, leg: 'live-font', sha, captures }
}
