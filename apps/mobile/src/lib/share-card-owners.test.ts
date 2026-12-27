// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => new Set<string>())
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: (uri: string) => Promise.resolve(void disk.add(uri)),
  writeAsStringAsync: (uri: string) => Promise.resolve(void disk.add(uri)),
  deleteAsync: (uri: string) => Promise.resolve(void disk.delete(uri)),
  getInfoAsync: (uri: string) => Promise.resolve({ exists: disk.has(uri) }),
  readDirectoryAsync: (directory: string) =>
    Promise.resolve(
      [...disk]
        .filter((uri) => uri.startsWith(directory) && uri !== directory)
        .map((uri) => decodeURIComponent(uri.slice(directory.length)))
    ),
}))
import { markShareCardOwner, sweepShareCardOwners } from './share-card-owners'

const marks = () => [...disk].filter((uri) => uri.includes('~'))
beforeEach(() => disk.clear())

it('[8.17-NAT-33] forgets the owner of a card that is gone and of no other', async () => {
  for (const card of ['cc68-1', 'cc68-2', 'cc68-3', 'cc69-share-4', 'cc69-share-5'])
    await markShareCardOwner(card, 'member-a')
  disk.add('file:///cache/share-cards/cc68-1.png')
  disk.add('file:///cache/share-cards/cc69-share-4')
  // Marked, and its card is about to be written.
  await sweepShareCardOwners(
    new Set([
      'file:///cache/share-cards/cc68-2.png',
      'file:///cache/share-cards/cc69-share-5/couturecast-card.png',
    ])
  )
  expect(marks().map((uri) => uri.split('/').at(-1))).toEqual([
    'cc68-1~member-a',
    'cc68-2~member-a',
    'cc69-share-4~member-a',
    'cc69-share-5~member-a',
  ])
})

it('[8.17-NAT-34] has nothing to sweep before the first card', async () => {
  await expect(sweepShareCardOwners(new Set())).resolves.toBeUndefined()
})
