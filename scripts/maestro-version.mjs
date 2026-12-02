/**
 * The one place the Maestro version is pinned.
 *
 * `scripts/maestro-install.mjs` installs this version and `scripts/run-maestro.mjs`
 * falls back to it when no installed binary can be found. Holding the number in
 * both is how a pin drifts: one gets bumped in a reviewable commit and the other
 * quietly keeps running whatever it ran before.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Bump deliberately, in a reviewable commit. Never let this float.
export const MAESTRO_PINNED_VERSION = process.env.MAESTRO_VERSION ?? '2.8.0'

/** Where the official installer puts the binary on macOS and Linux. */
export const MAESTRO_BIN = path.join(os.homedir(), '.maestro', 'bin', 'maestro')

/** The default filesystem check: an existing regular file or a symlink to one. */
const isFile = (file) => {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

/** A tool the runner needs is not installed where the job said it would be. */
export class MissingToolError extends Error {
  constructor(tool, tried) {
    super(`${tool} not found; looked in ${tried.join(', ') || 'nothing'}`)
    this.name = 'MissingToolError'
    this.tool = tool
    this.tried = tried
  }
}

/** Each PATH entry joined with `binary`, labelled for the error message. */
const onPath = (env, binary) =>
  String(env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory) => [`PATH (${directory})`, path.resolve(directory, binary)])

function firstExisting(tool, candidates, exists) {
  for (const [, file] of candidates) if (exists(file)) return file
  throw new MissingToolError(
    tool,
    candidates.map(([label, file]) => `${label}: ${file}`)
  )
}

/**
 * The adb binary: ANDROID_HOME, then ANDROID_SDK_ROOT, then PATH. A hosted runner sets the SDK
 * variables; a developer machine usually has adb on PATH. No machine path is assumed.
 *
 * @param {Record<string, string | undefined>} env
 * @param {(file: string) => boolean} [exists]
 */
export function resolveAdb(env = process.env, exists = isFile) {
  const candidates = [
    ...['ANDROID_HOME', 'ANDROID_SDK_ROOT']
      .filter((name) => env[name])
      .map((name) => [name, path.resolve(env[name], 'platform-tools', 'adb')]),
    ...onPath(env, 'adb'),
  ]
  if (candidates.length === 0)
    throw new MissingToolError('adb', [
      'ANDROID_HOME, ANDROID_SDK_ROOT and PATH are unset',
    ])
  return firstExisting('adb', candidates, exists)
}

/**
 * The Maestro binary: MAESTRO_BIN from the environment, then the installer's location, then
 * PATH. An explicit MAESTRO_BIN that does not exist is an error: falling back could run a
 * different Maestro than the pinned one the job installed.
 *
 * @param {Record<string, string | undefined>} env
 * @param {(file: string) => boolean} [exists]
 */
export function resolveMaestroBin(env = process.env, exists = isFile) {
  if (env.MAESTRO_BIN) {
    const explicit = path.resolve(env.MAESTRO_BIN)
    if (exists(explicit)) return explicit
    throw new MissingToolError('maestro', [`MAESTRO_BIN: ${explicit}`])
  }
  return firstExisting(
    'maestro',
    [['installer location', MAESTRO_BIN], ...onPath(env, 'maestro')],
    exists
  )
}
