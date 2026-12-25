// Whether an iOS simulator app kept its data across an install, judged by the data itself.
//
// Every simctl install, an over-install included, ends with iOS giving the app's data container a
// new UUID (MobileInstallation logs it as `_refreshUUIDForContainer: Data container for <app> is
// now at <path>`), so its path says nothing about its contents. The driver leaves a file holding a
// random token in the container before the install and reads it back from wherever the container
// is afterwards: kept data still holds the token, and a cleared or new container cannot.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MARKER = 'Documents/.couturecast-retention-marker'

const isContainer = (directory) =>
  path.isAbsolute(directory) &&
  Boolean(fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory())

/** Marks the data container at `container` (simctl's output) and returns what to look for later. */
export function markIosContainer(container) {
  const directory = String(container ?? '').trim()
  if (!isContainer(directory)) throw new Error('ios_data_container_missing')
  const token = randomUUID()
  const file = path.join(directory, MARKER)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, token, { mode: 0o600 })
  return { directory, token }
}

/**
 * What became of the marked data, read from the container the app has now:
 *   retained   the token is there, unchanged; `moved` tells whether the path changed
 *   replaced   another container, with no marker in it
 *   cleared    the same container without the marker
 *   changed    a marker that does not hold the token
 *   missing    no data container
 */
export function iosContainerFate(marked, container) {
  const directory = String(container ?? '').trim()
  if (!marked?.token || !isContainer(directory)) return { fate: 'missing' }
  const moved = directory !== marked.directory
  let token
  try {
    token = fs.readFileSync(path.join(directory, MARKER), 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return { fate: moved ? 'replaced' : 'cleared', moved }
  }
  return { fate: token === marked.token ? 'retained' : 'changed', moved }
}
