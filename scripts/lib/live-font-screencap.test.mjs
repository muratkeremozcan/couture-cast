// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pngProblem, screencapPng } from './live-font-screencap.mjs'

/** A minimal PNG head: signature, then an IHDR chunk of `width` x `height`. */
function png(width = 1080, height = 2400) {
  const head = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head)
  head.writeUInt32BE(13, 8)
  head.write('IHDR', 12, 'latin1')
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return head
}

test('a whole PNG from a screencap that exited 0 is kept', () => {
  const bytes = png()
  assert.equal(pngProblem(bytes), undefined)
  assert.equal(screencapPng({ status: 0, stdout: bytes }, 'home-001'), bytes)
})

for (const [what, result, reason] of [
  ['an empty stdout', { status: 0, stdout: Buffer.alloc(0) }, 'too_short'],
  ['a missing stdout', { status: 0, stdout: null }, 'too_short'],
  [
    'an error message',
    { status: 0, stdout: Buffer.from('error: device offline\n'.repeat(3)) },
    'no_png_signature',
  ],
  ['a zero-height image', { status: 0, stdout: png(1080, 0) }, 'empty_image'],
  [
    'a PNG without IHDR first',
    {
      status: 0,
      stdout: Buffer.concat([
        png().subarray(0, 12),
        Buffer.from('IDAT'),
        png().subarray(16),
      ]),
    },
    'no_ihdr',
  ],
  ['a nonzero exit', { status: 1, stdout: png() }, 'exit_1'],
  [
    'a timeout',
    { status: null, error: { code: 'ETIMEDOUT' }, stdout: png() },
    'ETIMEDOUT',
  ],
  ['a kill', { status: null, signal: 'SIGKILL', stdout: png() }, 'SIGKILL'],
])
  test(`${what} fails the capture`, () => {
    assert.throws(
      () => screencapPng(result, 'home-001-before-1-p0.png'),
      new RegExp(
        `^Error: live_font_screencap_failed:home-001-before-1-p0\\.png:${reason}$`
      )
    )
  })
