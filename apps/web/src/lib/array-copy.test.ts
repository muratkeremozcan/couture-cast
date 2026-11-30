import { expect, it } from 'vitest'
import { reversedCopy, sortedCopy } from './array-copy'

it.each(['native', 'fallback'])(
  'preserves the original array using the %s launcher',
  (kind) => {
    const source = Object.freeze([3, 1, 2])
    const items =
      kind === 'native'
        ? source
        : Object.defineProperties([...source], {
            toSorted: { value: undefined },
            toReversed: { value: undefined },
          })
    expect(sortedCopy(items, (a, b) => a - b)).toEqual([1, 2, 3])
    expect(reversedCopy(items)).toEqual([2, 1, 3])
    expect([...items]).toEqual([3, 1, 2])
  }
)
