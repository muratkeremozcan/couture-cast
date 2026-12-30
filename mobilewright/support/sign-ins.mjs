// Every sign-in a run tried, from the signed-out Home to the confirmed session.
import fs from 'node:fs'
import path from 'node:path'

const file = (directory) => path.join(directory, 'sign-ins.jsonl')

/**
 * Notes that a sign-in started, and returns what notes that it worked.
 * @param {string} directory
 * @param {{ testId: string, retry: number }} test
 */
export function startSignIn(directory, { testId, retry }) {
  const started = Date.now()
  const note = (row) =>
    fs.appendFileSync(
      file(directory),
      JSON.stringify({ id: testId, retry, ...row }) + '\n'
    )
  note({})
  return () => note({ seconds: (Date.now() - started) / 1000 })
}

/**
 * One row for each sign-in that started.
 * @param {string} directory
 * @param {{ id: string, causes: string[] }[]} tests from `testsIn`
 * @returns {{ id: string, retry: number, outcome: 'passed' | 'failed', seconds?: number, cause?: string }[]}
 */
export function readSignIns(directory, tests) {
  if (!fs.existsSync(file(directory))) return []
  const rows = fs
    .readFileSync(file(directory), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  return rows
    .filter((row) => row.seconds === undefined)
    .map(({ id, retry }) => {
      const done = rows.find(
        (row) => row.id === id && row.retry === retry && row.seconds !== undefined
      )
      if (done) return { id, retry, outcome: 'passed', seconds: done.seconds }
      const [cause = ''] = tests.find((test) => test.id === id)?.causes ?? []
      return { id, retry, outcome: 'failed', cause }
    })
}

/**
 * The tests that failed because their sign-in did, with one known cause and nothing else wrong.
 * The sign-in proof counts them; every other failure ends the run.
 */
export function diagnosedFailures(attempts, tests) {
  return new Set(
    attempts
      .filter(({ outcome, cause }) => outcome === 'failed' && cause)
      .map(({ id }) => id)
      .filter((id) => tests.find((test) => test.id === id)?.causes.length === 1)
  )
}
