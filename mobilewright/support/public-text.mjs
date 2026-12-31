// The one place that decides what a run may publish. Logs and artifacts of this repository are
// public, so they carry no address, sign-in code, token, credential or private path.
import fs from 'node:fs'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { readCodes, readOwned } from './owned.mjs'

const PRIVATE = Object.entries({
  token: /eyJ[\w-]+\.[\w-]+\.[\w-]+/g,
  url: /(?:postgres(?:ql)?|rediss?):\/\/[^\s"']+/gi,
  email: /[\w.%+-]+(?:@|%40)[a-z0-9.-]+\.[a-z]{2,}/gi,
  path: /\/[^\s"']+\/private-[A-Za-z0-9]+[^\s"']*/g,
  // The digits after a decimal point, as in a time or a position, are no code.
  code: /(?<!\d|\d\.)\d{6,10}(?!\d)/g,
})

const addresses = (directory) =>
  directory
    ? readOwned(directory)
        .filter((row) => row.kind === 'address')
        .map((row) => row.id)
    : []

function environment(directory) {
  if (!directory) return []
  try {
    const owned = JSON.parse(
      fs.readFileSync(path.join(directory, 'owned-env.json'), 'utf8')
    )
    return Object.values(owned).filter((value) => typeof value === 'string')
  } catch {
    // A run that failed before it had an environment has none to hide.
    return []
  }
}

/** The values as they are and as a URL holds them, longest first. */
const spellings = (values) =>
  values
    .filter((value) => value.length >= 12)
    .flatMap((value) => [value, encodeURIComponent(value)])
    .sort((a, b) => b.length - a.length)

/** The text with the content of every attachment a Playwright report holds in base64. */
function withAttachments(text) {
  const layers = [text]
  try {
    JSON.parse(text, (_key, value) => {
      if (typeof value?.contentType === 'string' && typeof value.body === 'string')
        layers.push(withAttachments(Buffer.from(value.body, 'base64').toString('utf8')))
      return value
    })
  } catch {
    // Not a report.
  }
  return layers.join('\n')
}

/** Reads the run's own values once, for a caller that looks at many texts. */
function finder(directory, { skip = [] } = {}) {
  const runValues = spellings(environment(directory))
  const ownAddresses = spellings(addresses(directory))
  const issued = new Set(directory ? readCodes(directory) : [])
  return (raw) => {
    const text = withAttachments(stripVTControlCharacters(String(raw ?? '')))
    const kinds = PRIVATE.filter(([, pattern]) => text.search(pattern) >= 0).map(
      ([kind]) => kind
    )
    const holds = (values) => values.some((value) => text.includes(value))
    if (holds(runValues)) kinds.push('run value')
    if (holds(ownAddresses)) kinds.push('own address')
    if ([...text.matchAll(PRIVATE.at(-1)[1])].some(([code]) => issued.has(code)))
      kinds.push('issued code')
    return kinds.filter((kind) => !skip.includes(kind))
  }
}

/**
 * What a text holds that may not be published, by kind. Never the value itself.
 * @param {unknown} raw
 * @param {string} [directory] the run whose own values count too
 * @param {{ skip?: string[] }} [options] Kinds to leave out. A text full of other numbers skips
 *   `code`; a code the run really issued is still found there, as `issued code`. The same holds for
 *   `email` and `own address`.
 */
export const privateFindings = (raw, directory, options) =>
  finder(directory, options)(raw)

/** Every single value in a JSON text with its path, or every line of another text. */
function* parts(text) {
  function* walk(value, at) {
    if (value === null || typeof value !== 'object') return yield [at, value]
    for (const [key, child] of Object.entries(value)) {
      const next = Array.isArray(value) ? `${at}[${key}]` : `${at}.${key}`
      yield [`${at} (a key)`, key]
      if (key === 'body' && typeof value.contentType === 'string')
        yield [next, Buffer.from(String(child), 'base64').toString('utf8')]
      else yield* walk(child, next)
    }
  }
  let json
  try {
    json = JSON.parse(text)
  } catch {
    for (const [index, line] of text.split('\n').entries())
      yield [`line ${index + 1}`, line]
    return
  }
  yield* walk(json, '$')
}

/**
 * Throws `private_value_in_report` with the name of the text, the kinds it holds and the first
 * places that hold them. Never the value.
 */
export function refusePrivate(name, raw, directory, options) {
  const find = finder(directory, options)
  const found = find(raw)
  if (!found.length) return
  const places = []
  for (const [place, value] of parts(stripVTControlCharacters(String(raw)))) {
    if (places.length === 3) break
    if (find(value).length) places.push(redact(place, directory))
  }
  const where = places.length ? ` at ${places.join(', ')}` : ''
  throw new Error(`private_value_in_report: ${name} (${found.join(', ')})${where}`)
}

/** The text with everything `privateFindings` would name taken out. */
export function redact(raw, directory) {
  let text = stripVTControlCharacters(String(raw ?? 'unknown'))
  for (const value of spellings([...environment(directory), ...addresses(directory)]))
    text = text.replaceAll(value, '[redacted]')
  for (const [kind, pattern] of PRIVATE)
    text = text.replace(pattern, `[redacted-${kind}]`)
  return text
}
