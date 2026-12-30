import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the member fixture seeds and removes its member through the module Maestro uses', () => {
  const source = readFileSync(new URL('./member.ts', import.meta.url), 'utf8')
  const [, names] = source.match(
    /import \{([^}]*)\} from '\.\.\/\.\.\/scripts\/lib\/mobile-e2e-identity\.mjs'/
  )
  assert.match(names, /\bcreateMobileE2EMember\b/)
  assert.match(names, /\bremoveMobileE2EMember\b/)
})
