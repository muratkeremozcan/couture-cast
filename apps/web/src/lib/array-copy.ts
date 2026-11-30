/** Copying methods are native on modern engines. Keep the fallback for older browsers. */
export function sortedCopy<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  return typeof items.toSorted === 'function'
    ? items.toSorted(compare)
    : [...items].sort(compare)
}

export function reversedCopy<T>(items: readonly T[]): T[] {
  return typeof items.toReversed === 'function'
    ? items.toReversed()
    : [...items].reverse()
}
