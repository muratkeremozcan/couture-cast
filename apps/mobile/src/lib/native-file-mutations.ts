const pending = new Map<string, Promise<void>>()

/** A newly opened handle reads after outstanding writes to the same document. */
export function waitForNativeFileMutation(key: string): Promise<void> | undefined {
  return pending.get(key)
}

/** Keep document mutations ordered across handles, including after a rejected write. */
export function queueNativeFileMutation(
  key: string,
  mutate: () => Promise<void> | void
): Promise<void> {
  const result = (pending.get(key) ?? Promise.resolve()).then(mutate)
  const settled = result.catch(() => undefined)
  pending.set(key, settled)
  void settled.then(() => {
    if (pending.get(key) === settled) pending.delete(key)
  })
  return result
}
