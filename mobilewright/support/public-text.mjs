// The one place that decides what a run may publish. Logs and artifacts of this repository are
// public, so they carry no address, sign-in code, token, credential or private path.
import fs from 'node:fs'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { readOwned } from './owned.mjs'

const PRIVATE = Object.entries({
  token: /eyJ[\w-]+\.[\w-]+\.[\w-]+/g,
  url: /(?:postgres(?:ql)?|rediss?):\/\/[^\s"']+/gi,
  email: /[\w.%+-]+(?:@|%40)[a-z0-9.-]+\.[a-z]{2,}/gi,
  path: /\/[^\s"']+\/private-[A-Za-z0-9]+[^\s"']*/g,
  // The digits after a decimal point, as in a time or a position, are no code.
  code: /(?<!\d|\d\.)\d{6,10}(?!\d)/g,
})

/** The environment values and member addresses of a run, longest first. */
function runValues(directory) {
  if (!directory) return []
  let values = readOwned(directory)
    .filter((row) => row.kind === 'address')
    .map((row) => row.id)
  try {
    const owned = JSON.parse(
      fs.readFileSync(path.join(directory, 'owned-env.json'), 'utf8')
    )
    values = values.concat(
      Object.values(owned).filter((value) => typeof value === 'string')
    )
  } catch {
    // A run that failed before it had an environment has none to hide.
  }
  return values
    .filter((value) => value.length >= 12)
    .flatMap((value) => [value, encodeURIComponent(value)])
    .sort((a, b) => b.length - a.length)
}

/** What a text holds that may not be published, by kind. Never the value itself. */
export function privateFindings(raw, directory) {
  const text = stripVTControlCharacters(String(raw ?? ''))
  const kinds = PRIVATE.filter(([, pattern]) => text.search(pattern) >= 0).map(
    ([kind]) => kind
  )
  if (runValues(directory).some((value) => text.includes(value))) kinds.push('run value')
  return kinds
}

/** The text with everything `privateFindings` would name taken out. */
export function redact(raw, directory) {
  let text = stripVTControlCharacters(String(raw ?? 'unknown'))
  for (const value of runValues(directory)) text = text.replaceAll(value, '[redacted]')
  for (const [kind, pattern] of PRIVATE)
    text = text.replace(pattern, `[redacted-${kind}]`)
  return text
}
