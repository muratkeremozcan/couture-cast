// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  os: 'ios',
  names: [] as string[],
  cards: [] as string[],
  deleted: [] as string[],
  stuck: '',
}))
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return fake.os
    },
  },
}))
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  cacheDirectory: 'file:///cache/',
  getInfoAsync: (uri: string) =>
    Promise.resolve({ exists: !uri.endsWith('share-cards/') || fake.cards.length > 0 }),
  readDirectoryAsync: (uri: string) =>
    Promise.resolve(uri.endsWith('share-cards/') ? fake.cards : fake.names),
  deleteAsync: (uri: string) => {
    fake.deleted.push(uri)
    return fake.stuck && uri.includes(fake.stuck)
      ? Promise.reject(new Error('busy'))
      : Promise.resolve()
  },
}))
import { clearAccountFiles } from './account-files'

beforeEach(() => {
  fake.os = 'ios'
  fake.deleted = []
  fake.cards = []
  fake.stuck = ''
  globalThis.localStorage.clear()
})

const MINE = [
  'couture-cast-guest-preview.json',
  'couture-cast-ritual:member:member-a:en-US:latest.json',
  'couturecast.planner-time-slots.v2.member-a.txt',
  'couturecast.style-piece.~member-a.json',
]
const KEPT = [
  'couture-cast-ritual:member:member-b:en-US:latest.json',
  'couturecast.planner-time-slots.v2.member-ab.txt',
  'couture-cast-settings.json',
  'other-library.db',
]
const uris = (names: string[]) =>
  names.map((name) => `file:///documents/${encodeURIComponent(name)}`)

describe('clearAccountFiles (Story 8.17 AC14)', () => {
  it('[8.17-NAT-13] deletes one member’s files and share cards, and nobody else’s', async () => {
    fake.names = [...MINE, ...KEPT]
    fake.cards = [
      'cc68-0a~member-a.png',
      'cc69-share-0b~member-a',
      'cc68-0c~member-b.png',
      'cc69-share-0d~member-ab',
      'cc69-share-0e',
    ]
    await expect(clearAccountFiles('member-a')).resolves.toBe(true)
    expect(fake.deleted).toEqual([
      ...uris(MINE),
      'file:///cache/share-cards/cc68-0a~member-a.png',
      'file:///cache/share-cards/cc69-share-0b~member-a',
    ])
  })

  it('[8.17-NAT-21] goes past a file that will not go, and reports it', async () => {
    fake.names = MINE
    fake.cards = ['cc68-0a~member-a.png']
    for (const stuck of ['planner-time-slots', 'share-cards']) {
      fake.deleted = []
      fake.stuck = stuck
      await expect(clearAccountFiles('member-a')).resolves.toBe(false)
      expect(fake.deleted).toHaveLength(MINE.length + 1)
    }
  })

  it('[8.17-NAT-14] does the same in the web build', async () => {
    fake.os = 'web'
    for (const key of ['ritual:member:member-a:en-US:latest', ...KEPT])
      globalThis.localStorage.setItem(key, 'x')
    await clearAccountFiles('member-a')
    expect(Object.keys(globalThis.localStorage).sort()).toEqual([...KEPT].sort())
  })
})
