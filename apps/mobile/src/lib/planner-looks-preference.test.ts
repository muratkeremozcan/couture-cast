// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Learning path Step 92: Looks per day.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-92-looks-per-day
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  files: new Map<string, string>(),
  blockedReads: new Set<string>(),
  blockedWrites: new Set<string>(),
  beforeWrite: vi.fn<(value: string) => Promise<void>>(),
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

    async write(value: string) {
      await native.beforeWrite(value)
      if (native.blockedWrites.has(this.uri)) throw new Error('write blocked')
      native.files.set(this.uri, value)
    }
  },
  Paths: { document: 'file:///docs' },
}))

import { loadPlannerTimeSlotsPreference } from './planner-looks-preference'

const KEY_A = 'couturecast.planner-time-slots.v2.member%2Fa'
const KEY_B = 'couturecast.planner-time-slots.v2.member%252Fa'
const LEGACY_A = 'couturecast.planner-looks-per-day.v1.member%2Fa'
const FILE_A = `file:///docs/${KEY_A}.txt`
const FILE_B = `file:///docs/${KEY_B}.txt`
const LEGACY_FILE_A = `file:///docs/${LEGACY_A}.txt`
const OWNER_A = 'member/a'
const OWNER_B = 'member%2Fa'
const originalPlatform = Object.getOwnPropertyDescriptor(Platform, 'OS')!

function useIosStorage() {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
}

describe('Planner time-of-day storage', () => {
  beforeEach(() => {
    native.files.clear()
    native.blockedReads.clear()
    native.blockedWrites.clear()
    native.beforeWrite.mockReset()
    native.open.mockClear()
    native.read.mockClear()
  })

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', originalPlatform)
    vi.restoreAllMocks()
    for (const key of [KEY_A, KEY_B, LEGACY_A]) window.localStorage.removeItem(key)
  })

  it('writes a new document for each verified member', async () => {
    useIosStorage()
    expect(await loadPlannerTimeSlotsPreference(null)).toEqual({ slots: ['morning'] })
    expect(native.open).not.toHaveBeenCalled()
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual(['morning'])
    expect(native.read).not.toHaveBeenCalled()

    native.files.set(LEGACY_FILE_A, '2')
    const first = await loadPlannerTimeSlotsPreference(OWNER_A)
    expect(first.slots).toEqual(['morning', 'midday'])
    expect(first.save).toBeDefined()
    await first.save?.(['morning', 'evening'])
    expect(native.files.get(FILE_A)).toBe('morning,evening')
    expect(native.files.get(LEGACY_FILE_A)).toBe('2')
    native.read.mockClear()
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual([
      'morning',
      'evening',
    ])
    expect(native.read).toHaveBeenCalledWith(FILE_A)
    expect(native.read).not.toHaveBeenCalledWith(LEGACY_FILE_A)

    const other = await loadPlannerTimeSlotsPreference(OWNER_B)
    expect(other.slots).toEqual(['morning'])
    await other.save?.(['midday'])
    expect(native.files.get(FILE_B)).toBe('midday')
    expect((await loadPlannerTimeSlotsPreference(OWNER_B)).slots).toEqual(['midday'])
    expect(native.files.get(FILE_A)).toBe('morning,evening')
  })

  it('keeps the latest choice when writes from two handles overlap', async () => {
    useIosStorage()
    const first = await loadPlannerTimeSlotsPreference(OWNER_A)
    const second = await loadPlannerTimeSlotsPreference(OWNER_A)
    let notifyStarted: () => void = () => undefined
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve
    })
    let releaseFirstWrite: () => void = () => undefined
    const firstWrite = new Promise<void>((resolve) => {
      releaseFirstWrite = resolve
    })
    native.beforeWrite.mockImplementation((value) => {
      if (value !== 'midday') return Promise.resolve()
      notifyStarted()
      return firstWrite
    })

    const earlier = first.save?.(['midday'])
    await started
    const later = second.save?.(['evening'])
    const reopened = loadPlannerTimeSlotsPreference(OWNER_A)
    await Promise.resolve()
    const writesBeforeRelease = native.beforeWrite.mock.calls.slice()

    releaseFirstWrite()
    await Promise.all([earlier, later])
    expect(writesBeforeRelease).toEqual([['midday']])
    expect(native.beforeWrite.mock.calls).toEqual([['midday'], ['evening']])
    expect(native.files.get(FILE_A)).toBe('evening')
    expect((await reopened).slots).toEqual(['evening'])
  })

  it.each([
    ['1', ['morning']],
    ['2', ['morning', 'midday']],
    ['3', ['morning', 'midday', 'evening']],
    ['33', ['morning']],
    ['4', ['morning']],
  ])('loads legacy native value %j', async (legacy, slots) => {
    useIosStorage()
    native.files.set(LEGACY_FILE_A, legacy)
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual(slots)
  })

  it('defaults malformed, oversized, or unreadable current documents', async () => {
    useIosStorage()
    native.files.set(LEGACY_FILE_A, '3')
    native.files.set(FILE_A, 'garbage')
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual(['morning'])
    expect(native.read).not.toHaveBeenCalledWith(LEGACY_FILE_A)

    native.read.mockClear()
    native.files.set(FILE_A, 'x'.repeat(1024))
    const oversized = await loadPlannerTimeSlotsPreference(OWNER_A)
    expect(oversized.slots).toEqual(['morning'])
    expect(native.read).not.toHaveBeenCalled()
    await oversized.save?.(['evening'])
    expect(native.files.get(FILE_A)).toBe('evening')

    native.blockedReads.add(FILE_A)
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual(['morning'])
    native.files.set(FILE_B, 'midday')
    const other = await loadPlannerTimeSlotsPreference(OWNER_B)
    expect(other.slots).toEqual(['midday'])
    native.blockedWrites.add(FILE_B)
    await expect(other.save?.(['morning', 'evening'])).rejects.toThrow('write blocked')
    expect(native.files.get(FILE_B)).toBe('midday')
    expect(native.files.get(FILE_A)).toBe('evening')
  })

  it('reads the legacy browser key, then prefers the current value and tolerates unavailable storage', async () => {
    window.localStorage.setItem(LEGACY_A, '2')
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual([
      'morning',
      'midday',
    ])
    window.localStorage.setItem(KEY_A, 'invalid')
    const first = await loadPlannerTimeSlotsPreference(OWNER_A)
    expect(first.slots).toEqual(['morning'])
    await first.save?.(['evening'])
    expect((await loadPlannerTimeSlotsPreference(OWNER_A)).slots).toEqual(['evening'])
    expect((await loadPlannerTimeSlotsPreference(OWNER_B)).slots).toEqual(['morning'])

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('read blocked')
    })
    expect(await loadPlannerTimeSlotsPreference(OWNER_A)).toEqual({ slots: ['morning'] })
  })
})
