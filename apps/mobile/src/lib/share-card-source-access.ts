import { useSyncExternalStore } from 'react'

const initialShareCardSourceAccess = Object.freeze({
  available: true,
  revision: 0,
})
export const unobservedShareCardAccess = () => initialShareCardSourceAccess
const subscribeUnobservedShareCardAccess = () => () => undefined

export function useShareCardSourceAccess(
  sourceAccess: ShareCardSourceAccess | undefined
) {
  return useSyncExternalStore(
    sourceAccess?.subscribe ?? subscribeUnobservedShareCardAccess,
    sourceAccess?.snapshot ?? unobservedShareCardAccess
  )
}

/** The invoking Community visit publishes access changes before React renders. */
export class ShareCardSourceAccess {
  private value: { available: boolean; revision: number }
  private readonly listeners = new Set<() => void>()
  private retired = false

  constructor(available: boolean) {
    this.value = { available, revision: 0 }
  }

  snapshot = () => this.value

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  update(available: boolean) {
    if (this.retired || this.value.available === available) return
    this.value = { available, revision: this.value.revision + 1 }
    this.listeners.forEach((listener) => listener())
  }

  retire() {
    this.update(false)
    this.retired = true
  }
}
