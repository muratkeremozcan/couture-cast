// scripts/ci/standalone-app.mjs on the CC-10.2 branch has the same reader. Keep one of them once
// both stories are on main.
const MAGIC = 'c61fbc03c103191f'

/**
 * The strings of a Hermes bundle, each whole. Hermes stores them end to end, so a search of the
 * bytes also finds a value that is only the start of a longer one, such as port 4088 in 40880.
 * @param {Buffer} bundle
 */
export function hermesStrings(bundle) {
  if (
    bundle.length < 148 ||
    bundle.subarray(0, 8).toString('hex') !== MAGIC ||
    bundle.readUInt32LE(32) !== bundle.length
  )
    throw new Error('hermes_bundle_required')
  const [functions, kinds, identifiers, count, overflows] = [40, 44, 48, 52, 56].map(
    (at) => bundle.readUInt32LE(at)
  )
  const entries = 128 + 12 * functions + 4 * (kinds + identifiers)
  const overflow = entries + 4 * count
  const storage = overflow + 8 * overflows
  const strings = new Set()
  for (let entry = entries; entry < overflow; entry += 4) {
    const record = bundle.readUInt32LE(entry)
    let offset = (record >>> 1) & 0x7fffff
    let length = record >>> 24
    if (length === 255) {
      const long = overflow + 8 * offset
      offset = bundle.readUInt32LE(long)
      length = bundle.readUInt32LE(long + 4)
    }
    const wide = record & 1
    const start = storage + offset
    strings.add(
      bundle.toString(wide ? 'utf16le' : 'latin1', start, start + length * (wide ? 2 : 1))
    )
  }
  return strings
}
