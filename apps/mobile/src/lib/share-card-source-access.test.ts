// Step 101: the original authorizing Community visit owns the editor's access generation.
import { describe, expect, it, vi } from 'vitest'
import {
  ShareCardSourceAccess,
  unobservedShareCardAccess,
} from './share-card-source-access'

describe('Community share source access', () => {
  it('publishes only meaningful access changes and retirement fences every subsequent update', () => {
    const access = new ShareCardSourceAccess(true)
    const updates: ReturnType<ShareCardSourceAccess['snapshot']>[] = []
    const first = access.snapshot()
    const unsubscribe = access.subscribe(() => updates.push(access.snapshot()))

    access.update(true)
    expect(access.snapshot()).toBe(first)
    access.recheckPresentation()
    access.update(false)
    access.update(false)
    access.update(true)
    access.retire()
    const retired = access.snapshot()
    access.update(true)
    access.recheckPresentation()
    access.retire()

    expect(updates).toEqual([
      { available: true, revision: 1, retired: false },
      { available: false, revision: 2, retired: false },
      { available: true, revision: 3, retired: false },
      { available: false, revision: 4, retired: true },
    ])
    expect(access.snapshot()).toBe(retired)
    unsubscribe()
  })

  it('holds inactivity only for the latest permission owner and unsubscribes listeners', () => {
    const access = new ShareCardSourceAccess(true)
    const listener = vi.fn()
    const unsubscribe = access.subscribe(listener)
    const previous = access.holdSavePermission()
    const current = access.holdSavePermission()

    previous()
    access.suspendAfterInactive()
    expect(access.snapshot().available).toBe(true)
    expect(listener).not.toHaveBeenCalled()
    current()
    access.suspendAfterInactive()
    expect(access.snapshot()).toEqual({ available: false, revision: 1, retired: false })
    expect(listener).toHaveBeenCalledOnce()
    unsubscribe()
    access.update(true)
    expect(listener).toHaveBeenCalledOnce()
    expect(access.snapshot()).toEqual({ available: true, revision: 2, retired: false })
    expect(unobservedShareCardAccess()).toBe(unobservedShareCardAccess())
  })
})
