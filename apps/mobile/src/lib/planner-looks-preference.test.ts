// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  files: new Map<string, string>(),
  blockedReads: new Set<string>(),
  blockedWrites: new Set<string>(),
  open: vi.fn(),
  read: vi.fn(),
}))

vi.mock('expo-file-system', () => ({
  File: class {
    uri: string

    constructor(directory: string, name: string) {
      this.uri = `${directory}/${name}`
      native.open(this.uri)
    }

    get exists() {
      return native.files.has(this.uri)
    }

    get size() {
      return new TextEncoder().encode(native.files.get(this.uri) ?? '').byteLength
    }

    textSync() {
      native.read(this.uri)
      if (native.blockedReads.has(this.uri)) throw new Error('read blocked')
      return native.files.get(this.uri) ?? ''
    }

    write(value: string) {
      if (native.blockedWrites.has(this.uri)) throw new Error('write blocked')
      native.files.set(this.uri, value)
    }
  },
  Paths: { document: 'file:///docs' },
}))

import { loadPlannerLooksPreference } from './planner-looks-preference'

const KEY_A = 'couturecast.planner-looks-per-day.v1.member%2Fa'
const KEY_B = 'couturecast.planner-looks-per-day.v1.member%252Fa'
const FILE_A = `file:///docs/${KEY_A}.txt`
const FILE_B = `file:///docs/${KEY_B}.txt`
const OWNER_A = 'member/a'
const OWNER_B = 'member%2Fa'
const originalPlatform = Object.getOwnPropertyDescriptor(Platform, 'OS')!

function useIosStorage() {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
}

describe('Planner looks-per-day storage', () => {
  beforeEach(() => {
    native.files.clear()
    native.blockedReads.clear()
    native.blockedWrites.clear()
    native.open.mockClear()
    native.read.mockClear()
  })

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', originalPlatform)
    vi.restoreAllMocks()
    window.localStorage.removeItem(KEY_A)
    window.localStorage.removeItem(KEY_B)
  })

  it('keeps native preferences in separate document files for different members', async () => {
    useIosStorage()
    expect(await loadPlannerLooksPreference(null)).toEqual({ count: 1 })
    expect(native.open).not.toHaveBeenCalled()

    const first = await loadPlannerLooksPreference(OWNER_A)
    expect(first.count).toBe(1)
    expect(native.read).not.toHaveBeenCalled()
    first.save?.(3)
    expect(native.files.get(FILE_A)).toBe('3')
    expect((await loadPlannerLooksPreference(OWNER_A)).count).toBe(3)

    const other = await loadPlannerLooksPreference(OWNER_B)
    expect(other.count).toBe(1)
    other.save?.(2)
    expect(native.files.get(FILE_B)).toBe('2')
    expect((await loadPlannerLooksPreference(OWNER_B)).count).toBe(2)
    expect((await loadPlannerLooksPreference(OWNER_A)).count).toBe(3)
  })

  it('defaults on malformed, oversized, or unreadable native data', async () => {
    useIosStorage()
    native.files.set(FILE_A, '4')
    expect((await loadPlannerLooksPreference(OWNER_A)).count).toBe(1)
    expect(native.read).toHaveBeenCalledWith(FILE_A)

    native.read.mockClear()
    native.files.set(FILE_A, '33')
    const oversized = await loadPlannerLooksPreference(OWNER_A)
    expect(oversized.count).toBe(1)
    expect(native.read).not.toHaveBeenCalled()
    oversized.save?.(2)
    expect(native.files.get(FILE_A)).toBe('2')

    native.blockedReads.add(FILE_A)
    expect(await loadPlannerLooksPreference(OWNER_A)).toEqual({ count: 1 })
    native.files.set(FILE_B, '3')
    const other = await loadPlannerLooksPreference(OWNER_B)
    expect(other.count).toBe(3)
    native.blockedWrites.add(FILE_B)
    expect(() => other.save?.(2)).toThrow('write blocked')
    expect(native.files.get(FILE_B)).toBe('3')
    expect(native.files.get(FILE_A)).toBe('2')
  })

  it('recovers a malformed browser value and defaults when reads are blocked', async () => {
    window.localStorage.setItem(KEY_A, 'invalid')
    const first = await loadPlannerLooksPreference(OWNER_A)
    expect(first.count).toBe(1)
    first.save?.(2)
    expect((await loadPlannerLooksPreference(OWNER_A)).count).toBe(2)
    expect((await loadPlannerLooksPreference(OWNER_B)).count).toBe(1)

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('read blocked')
    })
    expect(await loadPlannerLooksPreference(OWNER_A)).toEqual({ count: 1 })
  })
})
