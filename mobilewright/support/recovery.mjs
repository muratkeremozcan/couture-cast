// A run that was killed leaves its members, database and Redis behind. Each run notes its process
// in its private directory, and the next run removes what a dead one left.
import fs from 'node:fs'
import path from 'node:path'

const note = (directory) => path.join(directory, 'run.json')
const write = (directory, row) =>
  fs.writeFileSync(note(directory), JSON.stringify(row), { mode: 0o600 })

export const beginRun = (directory) => write(directory, { pid: process.pid })
/** Nothing of the run is left, so no later run looks at it again. */
export const endRun = (directory) => write(directory, { pid: process.pid, removed: true })

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Takes over a dead run's directory. Of two runs that try at once, only one can rename the note. */
function claim(directory) {
  let row
  try {
    row = JSON.parse(fs.readFileSync(note(directory), 'utf8'))
  } catch {
    return false
  }
  if (row.removed || alive(row.pid)) return false
  try {
    fs.renameSync(note(directory), `${note(directory)}.${row.pid}`)
  } catch {
    return false
  }
  beginRun(directory)
  return true
}

/**
 * Runs `remove` for every directory of a dead run. A directory whose removal fails stays, and the
 * next run tries it again.
 * @param {string} output the folder with one private directory per run
 * @param {(directory: string) => Promise<void>} remove throws unless all is gone
 * @returns {Promise<{ removed: number, left: string[] }>} `left` holds the reasons
 */
export async function recoverRuns(output, remove) {
  const result = { removed: 0, left: [] }
  for (const name of fs.readdirSync(output)) {
    const directory = path.join(output, name)
    if (!name.startsWith('private-') || !claim(directory)) continue
    try {
      // eslint-disable-next-line no-await-in-loop -- one run at a time
      await remove(directory)
      endRun(directory)
      result.removed++
    } catch (error) {
      result.left.push(error.message)
    }
  }
  return result
}
