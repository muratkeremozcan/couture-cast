import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The mobile app loads a shared module when a screen first uses one of its exports. An
 * `export * from './x'` has to run `./x` to learn its names, so one such line loads that module at
 * launch, with every zod schema in it. The shared entry points therefore pair
 * `export type * from './x'`, which carries every type, with a list of `./x`'s runtime names.
 */
const packages = path.resolve(__dirname, '../..')
const ENTRY_POINTS = [
  // The generated client re-exports itself with `export *`; its entry file stays the generator's.
  { file: 'api-client/src/index.ts', allowed: ['./generated'] },
  { file: 'api-client/src/contracts/http/index.ts', allowed: [] },
  { file: 'utils/src/index.ts', allowed: [] },
  { file: 'utils/src/sample-wardrobe/index.ts', allowed: [] },
  { file: 'utils/src/closet-styling/index.ts', allowed: [] },
]

const specifiers = (source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].map(([, specifier = '']) => specifier)

describe('shared entry points', () => {
  it.each(ENTRY_POINTS)(
    '$file names every runtime export',
    async ({ file, allowed }) => {
      const entry = path.join(packages, file)
      const source = readFileSync(entry, 'utf8')
      expect(specifiers(source, /^export \* from '([^']+)'/gm)).toEqual(allowed)

      const exported = new Set(
        Object.keys((await import(/* @vite-ignore */ entry)) as object)
      )
      const missing: string[] = []
      for (const specifier of specifiers(source, /^export type \* from '([^']+)'/gm)) {
        const target = path.resolve(path.dirname(entry), specifier)
        const module = (await import(/* @vite-ignore */ target)) as object
        for (const name of Object.keys(module))
          if (name !== 'default' && !exported.has(name))
            missing.push(`${specifier}: ${name}`)
      }
      expect(missing).toEqual([])
    },
    60_000
  )

  it('each contract that calls .openapi() loads the extension itself', () => {
    const contracts = path.join(packages, 'api-client/src/contracts/http')
    const entry = readFileSync(path.join(contracts, 'index.ts'), 'utf8')
    const without = specifiers(entry, /^export type \* from '([^']+)'/gm).filter(
      (specifier) => {
        const source = readFileSync(path.join(contracts, `${specifier}.ts`), 'utf8')
        return source.includes('.openapi(') && !source.includes("import './zod-openapi'")
      }
    )
    expect(without).toEqual([])
  })
})
