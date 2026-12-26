// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  os: 'ios',
  names: [] as string[],
  deleted: [] as string[],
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
  readDirectoryAsync: () => Promise.resolve(fake.names),
  deleteAsync: (uri: string) => {
    fake.deleted.push(uri)
    return uri.includes('guest-preview')
      ? Promise.reject(new Error('busy'))
      : Promise.resolve()
  },
}))
import { clearAccountFiles } from './account-files'

beforeEach(() => {
  fake.os = 'ios'
  fake.deleted = []
  globalThis.localStorage.clear()
})

describe('clearAccountFiles (Story 8.17 AC14)', () => {
  it('[8.17-NAT-13] deletes account files past one failure and keeps the phone’s settings', async () => {
    fake.names = [
      'couture-cast-guest-preview.json',
      'couture-cast-ritual:member-a:en-US:latest.json',
      'couturecast.planner-time-slots.v2.member-a.txt',
      'couturecast.style-piece.~member-a.json',
      'couture-cast-settings.json',
      'other-library.db',
    ]
    await clearAccountFiles()
    expect(fake.deleted).toEqual([
      'file:///documents/couture-cast-guest-preview.json',
      'file:///documents/couture-cast-ritual%3Amember-a%3Aen-US%3Alatest.json',
      'file:///documents/couturecast.planner-time-slots.v2.member-a.txt',
      'file:///documents/couturecast.style-piece.~member-a.json',
    ])
  })

  it('[8.17-NAT-14] does the same in the web build', async () => {
    fake.os = 'web'
    for (const key of [
      'ritual:member-a:en-US:latest',
      'couturecast.guest-preview',
      'couture-cast-settings.json',
      'other',
    ])
      globalThis.localStorage.setItem(key, 'x')
    await clearAccountFiles()
    expect(Object.keys(globalThis.localStorage).sort()).toEqual([
      'couture-cast-settings.json',
      'other',
    ])
  })
})
