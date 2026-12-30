/** A Hermes bundle that holds these strings end to end, as a real one does. */
export function hermesBundle(strings) {
  const header = Buffer.alloc(128)
  Buffer.from('c61fbc03c103191f', 'hex').copy(header)
  header.writeUInt32LE(98, 8)
  header.writeUInt32LE(strings.length, 52)
  header.writeUInt32LE(strings.join('').length, 60)
  const entries = Buffer.alloc(4 * strings.length)
  let offset = 0
  strings.forEach((text, index) => {
    entries.writeUInt32LE((text.length * 2 ** 24 + offset * 2) >>> 0, 4 * index)
    offset += text.length
  })
  const bundle = Buffer.concat([
    header,
    entries,
    Buffer.from(strings.join(''), 'latin1'),
    Buffer.alloc(20),
  ])
  bundle.writeUInt32LE(bundle.length, 32)
  return bundle
}
