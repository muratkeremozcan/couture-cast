// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { command } from './command.mjs'

const node = command(process.execPath, '-e')

test('a slow command leaves the test free to answer mobilecli', async () => {
  let turns = 0
  const timer = setInterval(() => turns++, 10)
  try {
    const answer = await node('setTimeout(() => console.log(process.argv[1]), 500)', 'x')
    assert.equal(answer, 'x')
  } finally {
    clearInterval(timer)
  }
  assert.ok(turns >= 10, `${turns} turns while the command ran`)
})

test('a command that reads its input finds the end of it', async () => {
  const answer = await node(
    `setTimeout(() => process.exit(1), 3000)
     process.stdin.resume().on('end', () => { console.log('no input'); process.exit() })`
  )
  assert.equal(answer, 'no input')
})

test('a failed command throws with what it said', async () => {
  await assert.rejects(node('console.error("no phone"); process.exit(3)'), /no phone/)
})
