// What a failed run publishes: the step that failed, the screen, its element tree and the device's
// own log. public-text.mjs decides what each text may hold.
import fs from 'node:fs'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { privateFindings, redact, refusePrivate } from './public-text.mjs'
import { testsIn } from './tests.mjs'

const attached = (test, name) =>
  test.attachments.findLast((attachment) => attachment.name === name && attachment.body)

/** The steps that led to the error, from the outermost to the one that threw. */
function failedSteps(steps = []) {
  const failed = steps.findLast((step) => step.error)
  return failed ? [failed.title, ...failedSteps(failed.steps)] : []
}

/** The source line that threw, since a step only says which matcher or action it was. */
function failedLine({ location, snippet } = {}) {
  const code = stripVTControlCharacters(snippet ?? '').match(/^>\s*\d+ \|\s*(.*)$/m)?.[1]
  if (!location || !code) return []
  const file = path.relative(path.dirname(import.meta.dirname), location.file)
  return [`${file}:${location.line}: ${code}`]
}

function readReport(directory) {
  const file = path.join(directory, 'report.json')
  if (!fs.existsSync(file)) return []
  return testsIn(JSON.parse(fs.readFileSync(file, 'utf8'))).filter(
    (test) => test.errors.length
  )
}

const decoded = (attachment) =>
  attachment ? Buffer.from(attachment.body, 'base64').toString('utf8') : ''

/**
 * The public evidence of a failed run: one text, and a picture per failed test. A picture cannot be
 * redacted, and the app may change screens around it. So it is published only when the element trees
 * read just before and just after it both exist and show nothing private. Else the text says so.
 */
export function failureEvidence({ directory, stage, error, deviceLog }) {
  const section = (name, body) => `===== ${name} =====\n${redact(body, directory)}`
  const tail = (name) => {
    const text = fs.readFileSync(path.join(directory, name), 'utf8')
    return text.split('\n').slice(-120).join('\n')
  }
  const parts = [`stage=${stage} error=${redact(error, directory)}`]
  for (const name of new Set([`${stage}.log`, 'doctor.log', 'tests.log']))
    if (fs.existsSync(path.join(directory, name))) parts.push(section(name, tail(name)))
  const pictures = []
  const failed = readReport(directory)
  for (const test of failed) {
    const steps = [...failedSteps(test.steps), ...failedLine(test.errors[0])]
    const text = decoded(attached(test, 'view-tree-on-failure'))
    const before = decoded(attached(test, 'view-tree-before-picture'))
    const picture = attached(test, 'screenshot-on-failure')
    const shown =
      picture &&
      [before, text].every((tree) => tree && !privateFindings(tree, directory).length)
    if (shown) pictures.push(Buffer.from(picture.body, 'base64'))
    let screen = 'no picture'
    if (shown) screen = `picture ${pictures.length}`
    else if (picture)
      screen = 'picture withheld: the screen may show an address or a code'
    parts.push(
      section(
        'step at failure',
        [test.title, ...steps.map((step) => `> ${step}`)].join('\n')
      ),
      section('screen at failure', screen),
      section('element tree at failure', text || 'no element tree')
    )
    const launch = decoded(attached(test, 'launch-at-failure'))
    if (launch) parts.push(section('launch at failure', launch))
  }
  if (!failed.length) parts.push('no failed test in the report')
  parts.push(section('device at failure', deviceLog || 'no device log'))
  return { text: parts.join('\n\n') + '\n', pictures }
}

/**
 * Deletes every log in the folder CI uploads that holds something private, with the pictures of the
 * same name, and then throws `private_value_in_report`.
 */
export function withdrawPrivate(published, directory) {
  if (!fs.existsSync(published)) return
  const errors = []
  for (const name of fs.readdirSync(published).filter((file) => file.endsWith('.log')))
    try {
      refusePrivate(name, fs.readFileSync(path.join(published, name)), directory)
    } catch (error) {
      errors.push(error.message)
      for (const file of fs.readdirSync(published))
        if (file.startsWith(path.basename(name, '.log')))
          fs.rmSync(path.join(published, file))
    }
  if (errors.length) throw new Error(errors.join('; '))
}
