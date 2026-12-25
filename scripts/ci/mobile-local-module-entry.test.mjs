// Metro picks `index.native.ts` over `index.ts` only when it chooses the directory's entry
// itself. A package.json whose `main` names a file wins over the platform file: with
// `"main": "index.ts"`, modal-system-bars shipped its web stub to Android from Story 6.8 on, so
// its native status bar code never ran and the share-card night mode check failed on every run.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const modules = path.resolve(import.meta.dirname, '../../apps/mobile/modules')
const withNativeEntry = fs
  .readdirSync(modules)
  .filter((name) => fs.existsSync(path.join(modules, name, 'index.native.ts')))

test('the local modules with a native entry are found', () => {
  assert.ok(withNativeEntry.includes('modal-system-bars'))
})

for (const name of withNativeEntry)
  test(`${name} leaves the entry choice to Metro`, () => {
    const manifest = path.join(modules, name, 'package.json')
    if (!fs.existsSync(manifest)) return
    assert.equal(JSON.parse(fs.readFileSync(manifest, 'utf8')).main, undefined)
  })
