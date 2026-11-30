import { useSyncExternalStore } from 'react'

const initialShareCardSourceAccess = Object.freeze({
  available: true,
  revision: 0,
  retired: false,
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
  private value: Readonly<{ available: boolean; revision: number; retired: boolean }>
  private readonly listeners = new Set<() => void>()
  private pendingPermission: object | null = null

  constructor(available: boolean) {
    this.value = { available, revision: 0, retired: false }
  }

  snapshot = () => this.value

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  update(available: boolean) {
    if (this.value.retired || this.value.available === available) return
    this.publish(available)
  }

  suspendAfterInactive() {
    if (!this.pendingPermission) this.update(false)
  }

  holdSavePermission() {
    const owner = {}
    this.pendingPermission = owner
    return () => {
      if (this.pendingPermission === owner) this.pendingPermission = null
    }
  }

  recheckPresentation() {
    if (!this.value.retired) this.publish(this.value.available)
  }

  private publish(available: boolean, retired = false) {
    this.value = { available, revision: this.value.revision + 1, retired }
    this.listeners.forEach((listener) => listener())
  }

  retire() {
    if (!this.value.retired) this.publish(false, true)
  }
}
